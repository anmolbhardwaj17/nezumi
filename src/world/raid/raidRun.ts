import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { ActorSpawn } from '../../actors/ai/spawn';
import { isHumanSpawn } from '../../actors/ai/spawn';
import type { GuardSystem } from '../../actors/ai/guards';
import type { EscortTarget } from '../../actors/ai/guard';
import type { PhysicsWorld } from '../../physics/world';
import { boxFromBounds } from '../../physics/colliders';
import type { GasCloudSpec } from '../../systems/hazards';
import type { PropSpec, PropWorld } from '../../systems/props';
import { RAID, raidSpec, sirenAim, sirenPatch, sirenPose, sprayGap, type RaidSiren, type RaidSpec } from '../../systems/raid';
import { ensureCardAttributes, lightMotionCalm, quadCard, sweepMaterial } from '../../render/lightMotion';
import { skipInReflections } from '../../render/puddle';
import type { RegionAnchor } from '../region';
import { buildRaidPot, buildRaidTrap, buildRaidVan, disposeGroup, raidPotBox, raidVanBox } from './raidProps';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';
import { assets } from '../../assets/registry';
import type { ImageId } from '../../assets/ids.generated';
import { oathScrollProp } from './oathScroll';

/**
 * P6-011: the raid laid over a loaded region (`systems/raid.ts` has the data): the searchers (spawned through the guard
 * system: exterminators with chest torches and tanks, Mori, the foot officers with torches), the sprayers' drifting clouds
 * (hiding gas), the Kujo trap over the den's drain exit (a collider and a drawn trap), the Kujo van at the arcade's east end
 * (a collider and a drawn van), the siren sweeps (light motion cards: render only, P5-108) and the oath scroll when asked.
 *
 * Built under the region root in a group of its own (the region's dispose sweep frees it if the raid is still on), never a
 * light under the root: the torches are carrier lights the guard system makes in the scene (`CarrierLights.reserve`), so
 * the bake's layout hash of a raided region is the plain region's. Probe and staging: `region('raid')`.
 */
export interface RaidHost {
  bus: EventBus<GameEvents>;
  root: THREE.Object3D;
  anchors: Record<string, THREE.Vector3 | RegionAnchor>;
  physics: PhysicsWorld | null;
  guards: GuardSystem | null;
  props: PropWorld | null;
  spawnActors(list: readonly ActorSpawn[]): () => void;
  spawnGas(spec: GasCloudSpec): string | null;
  /** The stealth light level at a point (the scroll as a curious sight). */
  sampleLight(pos: Vec3Tuple): number;
}

interface SirenCard {
  siren: RaidSiren;
  beam: 0 | 1;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
}

const TRAP_TAG = 'raid_trap';
const VAN_TAG = 'raid_van';
const POT_TAG = 'raid_pot';
const cosDeg = (d: number): number => Math.cos(THREE.MathUtils.degToRad(d));

export class RaidRun {
  readonly spec: RaidSpec;
  readonly group = new THREE.Group();
  private readonly cards: SirenCard[] = [];
  private readonly unskip: Array<() => void> = [];
  private offActors: () => void = () => undefined;
  private readonly sprayAt = new Map<string, { next: number; n: number }>();
  private clock = 0;
  private sirenT = 0;
  private scrollId: string | null = null;
  private scrollMesh: THREE.Mesh | null = null;
  private scrollLight = { at: -1, level: 0 };
  /** Clouds the sprayers left (ids, newest last) and how many. */
  readonly clouds: string[] = [];
  private disposed = false;
  /** P6-048: the floor dressing's decal batch (its own group under the root: it shares one geometry and releases its art). */
  private dressing: { group: THREE.Group; dispose(): void } | null = null;
  /** P6-048: the dressing laid (probe): decals per id and whether the toppled pot is there. */
  private dressed: { decals: Record<string, number>; pot: boolean } = { decals: {}, pot: false };

  constructor(
    readonly region: string,
    private readonly host: RaidHost,
  ) {
    const spec = raidSpec(region);
    if (!spec) throw new Error(`raid: ${region} is never raided`);
    this.spec = spec;
    this.group.name = 'raid';
    host.root.add(this.group);
    // The raid's anchors (its routes, lanes and staging spots) join the region's.
    for (const [name, a] of Object.entries(spec.anchors)) if (!(name in host.anchors)) host.anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw };
    // P6-048: the floor dressing first (its floor heights must not see the men's bodies).
    this.dress();
    // One light count change for every torch, then the men.
    const lit = spec.humans.filter((h) => isHumanSpawn(h) && h.flashlight).length;
    host.guards?.carriers.reserve(lit);
    this.offActors = host.spawnActors(spec.humans);
    spec.sprayers.forEach((id, i) => this.sprayAt.set(id, { next: 1.5 + i * 2.7, n: 0 }));
    if (spec.trap) {
      const t = spec.trap;
      this.group.add(buildRaidTrap(t));
      host.physics?.addStatics([boxFromBounds([...t.min], [...t.max], { tag: TRAP_TAG, surface: 'metal' })]);
      host.bus.emit('sfx:play', { id: 'sfx_kujo_trap_clamp', pos: [t.mouth.x, t.mouth.y + 0.2, t.mouth.z - 0.3], gain: 0.8 });
    }
    if (spec.van) {
      this.group.add(buildRaidVan(spec.van));
      const b = raidVanBox(spec.van);
      host.physics?.addStatics([boxFromBounds(b.min, b.max, { tag: VAN_TAG, surface: 'metal' })]);
    }
    for (const s of spec.sirens) this.addSiren(s);
    this.updateSirens(0);
    host.bus.emit('raid:state', { region, on: true, humans: spec.humans.map((h) => h.id) });
  }

  /**
   * P6-048: the raid's floor dressing (`RaidSpec.decals`, `pot`): the delivered decal art laid on the floor under each point
   * (the floor height from the physics, so the den's drain bed takes its prints 0.1 m down), only art that is delivered (a
   * placeholder is an opaque square). The decals never write depth and draw under the siren cards; render only, never baked.
   */
  private dress(): void {
    const spec = this.spec;
    const list: DecalPlacement[] = [];
    const counts: Record<string, number> = {};
    for (const d of spec.decals ?? []) {
      if (!assets.hasFile(d.id as ImageId)) continue;
      const y = this.host.physics?.groundHeight(d.x, d.z, 0.12) ?? 0;
      list.push({ id: d.id, pos: [d.x, y + 0.0005, d.z], yaw: d.yaw, orient: 'ground', ...(d.scale !== undefined ? { scale: d.scale } : {}), ...(d.opacity !== undefined ? { opacity: d.opacity } : {}), ...(d.bright !== undefined ? { brightness: d.bright } : {}), ...(d.tint !== undefined ? { tint: d.tint } : {}) });
      counts[d.id] = (counts[d.id] ?? 0) + 1;
    }
    if (list.length > 0) {
      const xs = list.map((p) => p.pos[0]);
      const zs = list.map((p) => p.pos[2]);
      const batch = new DecalBatch(20, [Math.floor(Math.min(...xs)), Math.floor(Math.min(...zs))]).addAll(list);
      const built = batch.build();
      built.group.name = 'raid_dressing';
      this.host.root.add(built.group);
      this.dressing = built;
    }
    if (spec.pot) {
      this.group.add(buildRaidPot(spec.pot));
      const b = raidPotBox(spec.pot);
      this.host.physics?.addStatics([boxFromBounds(b.min, b.max, { tag: POT_TAG, surface: 'metal' })]);
    }
    this.dressed = { decals: counts, pot: !!spec.pot };
  }

  private addSiren(s: RaidSiren): void {
    const geo = quadCard(s.quads);
    ensureCardAttributes(geo);
    for (const beam of [0, 1] as const) {
      // Each beam its own card (the shader draws one lamp): the two share the geometry.
      const mat = sweepMaterial();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `siren:${s.id}:${beam === 0 ? 'red' : 'blue'}`;
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      mesh.userData['reflectCard'] = false;
      this.group.add(mesh);
      this.unskip.push(skipInReflections(mesh));
      const u = mat.uniforms;
      u['uMode']!.value = s.aperture ? 1 : 0;
      (u['uCone']!.value as THREE.Vector3).set(cosDeg(s.cone[0]), cosDeg(s.cone[1]), 0);
      if (s.aperture) {
        const a = s.aperture;
        (u['uApC']!.value as THREE.Vector3).set(...a.center);
        (u['uApX']!.value as THREE.Vector3).set(...a.x);
        (u['uApZ']!.value as THREE.Vector3).set(...a.z);
        (u['uApH']!.value as THREE.Vector3).set(a.half[0], a.half[1], a.soft);
        (u['uBars']!.value as THREE.Vector4).set(0, 1, 0, 0);
        (u['uBand']!.value as THREE.Vector4).set(0, 1, s.reach, 0);
      } else (u['uBars']!.value as THREE.Vector4).set(0, 1, 0, s.reach);
      (u['uColor']!.value as THREE.Color).setHex(beam === 0 ? RAID.siren.red : RAID.siren.blue).multiplyScalar(s.gain);
      this.cards.push({ siren: s, beam, mesh });
    }
  }

  /** Staging (a same page A/B of the siren cards): false hides them. */
  showSirens(on: boolean): void {
    for (const c of this.cards) c.mesh.visible = on;
  }

  /** Debug (stills, the gem check): where each beam's lit patch is on the floor at time t (s): one entry per card. */
  patchesAt(t: number, floorY = 0): Array<{ id: string; beam: string; at: Vec3Tuple | null }> {
    return this.cards.map((c) => ({ id: c.siren.id, beam: c.beam === 0 ? 'red' : 'blue', at: sirenPatch(c.siren, t, c.beam, floorY)?.map((n) => Math.round(n * 1000) / 1000) as Vec3Tuple | null ?? null }));
  }

  /** The sirens' clock now (s): their turn follows it (held still while calm). */
  get sirenClock(): number {
    return this.sirenT;
  }

  /**
   * Per frame (the region's visual clock): the beacons turn. With the no flashing setting or reduced motion they hold still
   * half lit (no sweep, no pulse).
   */
  updateSirens(t: number): void {
    this.sirenT = t;
    const calm = lightMotionCalm.force ?? lightMotionCalm.on;
    for (const c of this.cards) {
      const pose = sirenPose(c.siren, calm ? 0.35 : t, c.beam);
      const u = c.mesh.material.uniforms;
      (u['uLamp']!.value as THREE.Vector3).set(...pose.lamp);
      (u['uDir']!.value as THREE.Vector3).set(...pose.dir);
      (u['uColor']!.value as THREE.Color).setHex(c.beam === 0 ? RAID.siren.red : RAID.siren.blue).multiplyScalar(c.siren.gain * (calm ? 0.5 : 1));
    }
  }

  /** Per fixed step: the sprayers' tanks leave their drifting clouds. */
  step(dt: number): void {
    if (this.disposed) return;
    this.clock += dt;
    for (const [id, s] of this.sprayAt) {
      if (this.clock < s.next) continue;
      s.n++;
      s.next = this.clock + sprayGap(id, s.n);
      const g = this.host.guards?.get(id);
      if (!g) continue;
      const fx = Math.sin(g.yaw);
      const fz = Math.cos(g.yaw);
      const G = RAID.gas;
      const pos: Vec3Tuple = [g.pos[0] - fx * G.behind, g.pos[1] + G.lift, g.pos[2] - fz * G.behind];
      const gid = this.host.spawnGas({ pos, radius: G.radius, drift: [fx * G.drift, 0, fz * G.drift], life: G.life, source: `sprayer:${id}`, hides: true });
      if (!gid) continue;
      this.clouds.push(gid);
      if (this.clouds.length > 32) this.clouds.shift();
      this.host.bus.emit('raid:gas', { by: id, id: gid, pos });
    }
  }

  /** Lays the oath scroll at a point (default the spec's spot); returns its prop id, or null with no prop world. */
  placeScroll(at?: Vec3Tuple, yaw?: number): string | null {
    const props = this.host.props;
    if (!props) return null;
    this.removeScroll();
    const spot = at ?? this.spec.scroll?.pos;
    if (!spot) return null;
    const spec: PropSpec = oathScrollProp(spot, yaw ?? this.spec.scroll?.yaw ?? 0);
    props.add(spec);
    this.scrollId = spec.id;
    this.scrollMesh = spec.mesh as THREE.Mesh;
    return spec.id;
  }

  private removeScroll(): void {
    if (!this.scrollId) return;
    this.host.props?.remove(this.scrollId);
    this.scrollMesh?.geometry.dispose();
    (this.scrollMesh?.material as THREE.Material | undefined)?.dispose();
    this.scrollId = null;
    this.scrollMesh = null;
  }

  /**
   * The lying scroll as the guards' eyes see it (`GuardEnv.curios`): a still thing on the floor with the light where it lies
   * (sampled every 0.25 s). None while it is carried or gone.
   */
  curios(): EscortTarget[] {
    if (!this.scrollId) return [];
    const p = this.host.props?.get(this.scrollId);
    if (!p || p.carried || p.delivered) return [];
    const t = p.body.translation();
    const pos: Vec3Tuple = [t.x, t.y - p.halfHeight, t.z];
    if (this.clock - this.scrollLight.at >= 0.25 || this.scrollLight.at < 0) this.scrollLight = { at: this.clock, level: this.host.sampleLight(pos) };
    return [{ id: this.scrollId, pos, movement: 'still', scale: 1, hidden: false, light: this.scrollLight.level }];
  }

  /** The probe (`region('raid')`). */
  info(): { region: string; on: boolean; humans: string[]; sprayers: string[]; clouds: number; sirens: Array<{ id: string; beam: string; lamp: Vec3Tuple; dir: Vec3Tuple; aim: Vec3Tuple; shown: boolean }>; t: number; trap: boolean; van: boolean; scroll: string | null; dressing: { decals: Record<string, number>; pot: boolean } } {
    return {
      region: this.region,
      on: !this.disposed,
      humans: this.spec.humans.map((h) => h.id),
      sprayers: [...this.spec.sprayers],
      clouds: this.clouds.length,
      sirens: this.cards.map((c) => {
        const u = c.mesh.material.uniforms;
        const l = u['uLamp']!.value as THREE.Vector3;
        const d = u['uDir']!.value as THREE.Vector3;
        const r = (n: number): number => Math.round(n * 1000) / 1000;
        const aim = sirenAim(c.siren, this.sirenT, c.beam).map(r) as Vec3Tuple;
        return { id: c.siren.id, beam: c.beam === 0 ? 'red' : 'blue', lamp: [r(l.x), r(l.y), r(l.z)], dir: [r(d.x), r(d.y), r(d.z)], aim, shown: c.mesh.visible };
      }),
      t: Math.round(this.sirenT * 1000) / 1000,
      trap: !!this.spec.trap,
      van: !!this.spec.van,
      scroll: this.scrollId,
      dressing: { decals: { ...this.dressed.decals }, pot: this.dressed.pot },
    };
  }

  /** Takes the raid off the region (its men, its clouds stay to drift out, its trap, van, sirens and scroll). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offActors();
    this.removeScroll();
    this.host.physics?.removeStatics(TRAP_TAG);
    this.host.physics?.removeStatics(VAN_TAG);
    this.host.physics?.removeStatics(POT_TAG);
    this.dressing?.group.removeFromParent();
    this.dressing?.dispose();
    this.dressing = null;
    for (const u of this.unskip) u();
    this.unskip.length = 0;
    // The cards share one geometry per siren: disposeGroup frees each mesh's (a second dispose is a no-op).
    disposeGroup(this.group);
    this.cards.length = 0;
    this.host.bus.emit('raid:state', { region: this.region, on: false, humans: [] });
  }
}
