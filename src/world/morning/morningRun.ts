import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { GuardSystem } from '../../actors/ai/guards';
import type { PhysicsWorld } from '../../physics/world';
import { assets, getTexture, releaseTexture } from '../../assets/registry';
import type { ImageId } from '../../assets/ids.generated';
import type { QualityPreset } from '../../render/quality';
import { createPuddleSet } from '../../render/puddle';
import type { RegionAnchor } from '../region';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';
import { morningSpec, type MorningSpec } from '../../systems/morning';
import { buildMorningDebris } from './morningDebris';

/**
 * P6-038: the washed morning laid over a loaded region (`systems/morning.ts` has the data): the painted sky puddles, leaves,
 * torn umbrellas and brush marks (decals), the storm's flat debris, the puddle films on the roofs, the arcade's crew, the
 * rooftops' washed skyline, the morning's bed and a squeegee at the crew's work. Built in its own group under the region root
 * (the dispose sweep frees it), no light, no static of the region's: the bake's layout hash of the region is unchanged.
 * Staged with `region('morning', {on: true})`; read with `region('morning')`.
 */
export interface MorningHost {
  bus: EventBus<GameEvents>;
  root: THREE.Object3D;
  anchors: Record<string, THREE.Vector3 | RegionAnchor>;
  physics: PhysicsWorld | null;
  guards: GuardSystem | null;
  quality: QualityPreset;
  spawnActors(list: readonly ActorSpawn[]): () => void;
  playerFeet(): Vec3Tuple | null;
  /** The camera's x (the far decal cells are hidden by distance along the region), null when there is none. */
  cameraX(): number | null;
}

/** The squeegee's stroke at the crew's work: once every this many seconds (seeded). */
const SQUEEGEE_EVERY = [6, 11] as const;
/**
 * The decal cells (20 m) farther than `gap` m from the camera past their edge are hidden: the region's far detail rule (a far
 * half's small things are under a pixel), and the Medium draw budget of a full length view.
 */
const FAR_CELL = { gap: 12, half: 10 } as const;
/** A rat faster than this over a morning puddle splashes (m/s). */
const SPLASH_SPEED = 1.3;

const hash = (n: number): number => {
  const s = Math.sin(n * 91.73) * 43758.5453;
  return s - Math.floor(s);
};

export class MorningRun {
  readonly spec: MorningSpec;
  readonly group = new THREE.Group();
  private offActors: () => void = () => undefined;
  private dressing: { group: THREE.Group; dispose(): void } | null = null;
  private readonly owned: Array<THREE.Mesh> = [];
  private backdrop: { mesh: THREE.Mesh; was: THREE.Texture; tex: ImageId } | null = null;
  private clock = 0;
  private nextSqueegee = 3;
  private squeegees = 0;
  private lastFeet: Vec3Tuple | null = null;
  private splashAt = 0;
  private disposed = false;
  private cells: Array<{ mesh: THREE.Object3D; cx: number }> = [];
  private readonly laid: { decals: Record<string, number>; puddles: number; debris: number } = { decals: {}, puddles: 0, debris: 0 };
  private readonly puddleSpots: Array<{ x: number; z: number; y: number; r: number }> = [];

  constructor(
    readonly region: string,
    private readonly host: MorningHost,
  ) {
    const spec = morningSpec(region);
    if (!spec) throw new Error(`morning: ${region} has no morning`);
    this.spec = spec;
    this.group.name = 'morning';
    host.root.add(this.group);
    for (const [name, a] of Object.entries(spec.anchors)) if (!(name in host.anchors)) host.anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw };
    this.dress();
    if (spec.humans.length > 0) this.offActors = host.spawnActors(spec.humans);
    host.bus.emit('morning:state', { region, on: true, humans: spec.humans.map((h) => h.id) });
  }

  private ground(x: number, z: number, from: number): number | null {
    return this.host.physics?.groundHeight(x, z, from) ?? null;
  }

  private dress(): void {
    const spec = this.spec;
    const list: DecalPlacement[] = [];
    for (const d of spec.decals) {
      if (!assets.hasFile(d.id)) continue;
      const y = this.ground(d.x, d.z, (d.y ?? 0) + 0.5) ?? d.y ?? 0;
      list.push({ id: d.id, pos: [d.x, y + 0.0006, d.z], yaw: d.yaw, orient: 'ground', ...(d.scale !== undefined ? { scale: d.scale } : {}), ...(d.opacity !== undefined ? { opacity: d.opacity } : {}), ...(d.tint !== undefined ? { tint: d.tint } : {}) });
      this.laid.decals[d.id] = (this.laid.decals[d.id] ?? 0) + 1;
      if (d.id === 'decal_puddle_sky_morning') this.puddleSpots.push({ x: d.x, z: d.z, y, r: 0.35 * (d.scale ?? 1) });
    }
    if (list.length > 0) {
      const xs = list.map((p) => p.pos[0]);
      const zs = list.map((p) => p.pos[2]);
      const built = new DecalBatch(20, [Math.floor(Math.min(...xs)), Math.floor(Math.min(...zs))]).addAll(list).build();
      built.group.name = 'morning_dressing';
      this.host.root.add(built.group);
      this.dressing = built;
      // Each cell's centre on x (its instances' mean): the far cull below.
      const m4 = new THREE.Matrix4();
      const v = new THREE.Vector3();
      built.group.traverse((o) => {
        const inst = o as THREE.InstancedMesh;
        if (!inst.isInstancedMesh || inst.count === 0) return;
        let sum = 0;
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, m4);
          sum += v.setFromMatrixPosition(m4).x;
        }
        this.cells.push({ mesh: inst, cx: sum / inst.count });
      });
    }
    for (const set of spec.puddles) {
      const m = createPuddleSet({ ...this.host.quality, planarPuddles: false }, set.spots, { y: set.y + 0.003, opacity: 0.55, reflectTint: 0xcfe2f4, tint: 0x4a6e8e });
      m.name = 'morning_puddles';
      this.group.add(m);
      this.owned.push(m);
      this.laid.puddles += set.spots.length;
      for (const p of set.spots) this.puddleSpots.push({ x: p.x, z: p.z, y: set.y, r: Math.max(p.rx, p.rz) });
    }
    const debris = buildMorningDebris(spec.debris, (x, z, from) => this.ground(x, z, from));
    if (debris) {
      this.group.add(debris);
      this.owned.push(debris);
      this.laid.debris = spec.debris.length;
    }
    if (spec.backdrop && assets.hasFile(spec.backdrop)) {
      const mesh = this.host.root.getObjectByName('rooftops_backdrop') as THREE.Mesh | undefined;
      const mat = mesh?.material as THREE.MeshBasicMaterial | undefined;
      if (mesh && mat?.map) {
        this.backdrop = { mesh, was: mat.map, tex: spec.backdrop };
        mat.map = getTexture(spec.backdrop);
        mat.needsUpdate = true;
        // The day skyline's GPU copy goes while it is not drawn (23 MB; the roofs have 12 MB left at Medium). Back on at dispose.
        this.backdrop.was.dispose();
      }
    }
  }

  /** The crew's squeegee and the rat's splashes. */
  step(dt: number): void {
    if (this.disposed) return;
    this.clock += dt;
    const camX = this.host.cameraX();
    if (camX !== null) for (const c of this.cells) c.mesh.visible = Math.abs(camX - c.cx) - FAR_CELL.half <= FAR_CELL.gap;
    if (this.clock >= this.nextSqueegee && this.spec.humans.length > 0) {
      const info = this.host.guards?.info('morning_shopkeeper')[0];
      if (info) this.host.bus.emit('sfx:play', { id: 'sfx_squeegee_wipe', pos: [...info.pos], gain: 0.6 });
      this.squeegees++;
      const [a, b] = SQUEEGEE_EVERY;
      this.nextSqueegee = this.clock + a + hash(this.squeegees) * (b - a);
    }
    const feet = this.host.playerFeet();
    if (feet && this.lastFeet && dt > 0) {
      const speed = Math.hypot(feet[0] - this.lastFeet[0], feet[2] - this.lastFeet[2]) / dt;
      if (speed >= SPLASH_SPEED && this.clock - this.splashAt > 0.45) {
        for (const p of this.puddleSpots) {
          if (Math.abs(feet[1] - p.y) < 0.2 && Math.hypot(feet[0] - p.x, feet[2] - p.z) <= p.r) {
            this.splashAt = this.clock;
            this.host.bus.emit('sfx:play', { id: 'sfx_puddle_splash_run', pos: [...feet], gain: 0.7 });
            break;
          }
        }
      }
    }
    this.lastFeet = feet ? [...feet] : null;
  }

  info(): { region: string; decals: Record<string, number>; puddles: number; debris: number; humans: string[]; cameos: Array<{ id: string; anchor: string; pos: Vec3Tuple | null; floor: number | null }>; backdrop: string | null; squeegees: number } {
    return { region: this.region, ...this.laid, humans: this.spec.humans.map((h) => h.id), cameos: this.spec.cameos.map((c) => this.cameoInfo(c.id, c.anchor)), backdrop: this.backdrop?.tex ?? null, squeegees: this.squeegees };
  }

  /** Where a cameo anchor stands and the floor under it (the scenarios check it is on a floor). */
  private cameoInfo(id: string, anchor: string): { id: string; anchor: string; pos: Vec3Tuple | null; floor: number | null } {
    const a = this.host.anchors[anchor];
    const v = a instanceof THREE.Vector3 ? a : a?.pos;
    if (!v) return { id, anchor, pos: null, floor: null };
    return { id, anchor, pos: [v.x, v.y, v.z], floor: this.ground(v.x, v.z, v.y + 0.5) };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offActors();
    if (this.backdrop) {
      const mat = this.backdrop.mesh.material as THREE.MeshBasicMaterial;
      mat.map = this.backdrop.was;
      mat.needsUpdate = true;
      releaseTexture(this.backdrop.tex);
    }
    this.dressing?.dispose();
    this.dressing?.group.removeFromParent();
    for (const m of this.owned) {
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
    }
    this.group.removeFromParent();
    this.host.bus.emit('morning:state', { region: this.region, on: false, humans: [] });
  }
}
