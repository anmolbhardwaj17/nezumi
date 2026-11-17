import * as THREE from 'three';
import { floorFootprint, type FootCollider, type Footprint } from '../creatures/creatures';
import type { PropKit } from '../prefabs/propKit';
import type { Placement } from '../prefabs/placement';
import { ClutterSim, type ClutterHit, type ClutterLanding, type ClutterRat } from './clutter';

/**
 * P2B-029: a region's reactive clutter, drawn. Every reactive scatter prop (`splitClutter`) is an instance of one
 * InstancedMesh per prefab surface (and per `groupOf` key: the arcade's halves), like a `PropBatch` instanced prop, so
 * the draw calls stay what the batch spent on them. A `ClutterSim` promotes instances near the rat to live bodies (at most
 * 24) and the set writes each moved body's matrix back into its instances. No shadow casting (the batch's small props
 * cast none either) and not a bake occluder (they move, so a baked contact shadow would stay behind).
 */
export interface ClutterSetOptions {
  seed: string;
  /** Splits the meshes into groups (default one group 'all'): `groups` holds one THREE.Group per key. */
  groupOf?: (p: Placement) => string;
  /** Floor the bodies keep off besides the solid footprints (an open drain pit the floor plane spans). */
  keepOut?: Footprint[];
}

interface Slot {
  mesh: THREE.InstancedMesh;
  at: number;
}

const tmpM = new THREE.Matrix4();
const tint = new THREE.Color();

export class ClutterSet {
  readonly sim: ClutterSim;
  readonly groups = new Map<string, THREE.Group>();
  readonly meshes: THREE.InstancedMesh[] = [];
  /** Per item index, its instances (one per prefab surface). */
  private readonly slots: Slot[][] = [];
  /** Geometry copies this set made (P7-257: the cans' per instance designs). */
  private readonly ownGeos: THREE.BufferGeometry[] = [];
  private colliders: readonly FootCollider[] = [];
  /** Step cost (ms): last, worst and a running mean while bodies were live, and the worst with a full pool. */
  readonly cost = { last: 0, max: 0, meanLive: 0, liveSteps: 0, fullMax: 0, fullMean: 0, fullSteps: 0 };
  readonly hitCount = { push: 0, land: 0, wall: 0, settle: 0 };

  constructor(kit: PropKit, placements: readonly Placement[], opts: ClutterSetOptions) {
    const keepOut = opts.keepOut ?? [];
    this.sim = new ClutterSim(placements, { seed: opts.seed, blocksAt: (y) => [...floorFootprint(this.colliders, y), ...keepOut] });
    const groupOf = opts.groupOf ?? (() => 'all');
    // Placements per (group, prefab), in placement order.
    const lists = new Map<string, Array<{ p: Placement; index: number }>>();
    placements.forEach((p, index) => {
      const k = `${groupOf(p)}|${p.id}`;
      const l = lists.get(k) ?? [];
      l.push({ p, index });
      lists.set(k, l);
      this.slots[index] = [];
    });
    for (const [k, list] of lists) {
      const g = k.slice(0, k.indexOf('|'));
      const id = k.slice(k.indexOf('|') + 1);
      let group = this.groups.get(g);
      if (!group) {
        group = new THREE.Group();
        group.name = `clutter:${g}`;
        this.groups.set(g, group);
      }
      const built = kit.prefab(id);
      for (const [mat, geo] of built.geos) {
        // P7-257: a can's print carries each instance's design, picked where it was placed (it keeps it as it rolls).
        const draw = kit.instanced(id, mat, geo, list.map(({ p }) => p.pos));
        if (draw.owned) this.ownGeos.push(draw.geo);
        const mesh = new THREE.InstancedMesh(draw.geo, draw.material, list.length);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        list.forEach(({ p, index }, i) => {
          mesh.setMatrixAt(i, this.sim.matrixOf(index, tmpM));
          mesh.setColorAt(i, tint.set(kit.tintOf(p.id, p.tint, mat) ?? 0xffffff));
          (this.slots[index] as Slot[]).push({ mesh, at: i });
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        // A body never travels a metre before it sleeps: the sphere grows by that so culling stays right.
        if (mesh.boundingSphere) mesh.boundingSphere.radius += 1;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.name = `clutter:${id}:${mat}:x${list.length}`;
        mesh.userData['clutter'] = true;
        group.add(mesh);
        this.meshes.push(mesh);
      }
    }
  }

  /** The region's solid colliders (their floor footprints stop the bodies). Call once the region's colliders are known. */
  setColliders(colliders: readonly FootCollider[]): void {
    this.colliders = colliders;
  }

  get count(): number {
    return this.sim.items.length;
  }

  /** One fixed step; returns the reactions (the runtime plays their ticks and emits their noises). */
  step(dt: number, rat: ClutterRat | null, landings: readonly ClutterLanding[] = []): ClutterHit[] {
    const t0 = performance.now();
    const hits = this.sim.step(dt, rat, landings);
    const dirty = this.sim.takeDirty();
    if (dirty.length) {
      const touched = new Set<THREE.InstancedMesh>();
      for (const i of dirty) {
        this.sim.matrixOf(i, tmpM);
        for (const s of this.slots[i] ?? []) {
          s.mesh.setMatrixAt(s.at, tmpM);
          touched.add(s.mesh);
        }
      }
      for (const m of touched) m.instanceMatrix.needsUpdate = true;
    }
    for (const h of hits) this.hitCount[h.why]++;
    const ms = performance.now() - t0;
    const c = this.cost;
    c.last = ms;
    c.max = Math.max(c.max, ms);
    const live = this.sim.live;
    if (live > 0) {
      c.liveSteps++;
      c.meanLive += (ms - c.meanLive) / c.liveSteps;
    }
    if (live >= 24) {
      c.fullSteps++;
      c.fullMax = Math.max(c.fullMax, ms);
      c.fullMean += (ms - c.fullMean) / c.fullSteps;
    }
    return hits;
  }

  resetCost(): void {
    Object.assign(this.cost, { last: 0, max: 0, meanLive: 0, liveSteps: 0, fullMax: 0, fullMean: 0, fullSteps: 0 });
  }

  /** The instance matrix of an item as drawn now (probes: the write back is finite and matches the sim). */
  drawnMatrix(index: number, out = new THREE.Matrix4()): THREE.Matrix4 | null {
    const s = this.slots[index]?.[0];
    if (!s) return null;
    s.mesh.getMatrixAt(s.at, out);
    return out;
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose();
    }
    for (const g of this.ownGeos) g.dispose();
    this.ownGeos.length = 0;
  }
}
