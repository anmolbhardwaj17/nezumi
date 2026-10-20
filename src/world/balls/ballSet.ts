import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropSpec } from '../../systems/props';
import { BALLS, BallSim, SlipWatch, boxSpills, type BallHit, type BallKicker, type BallRat, type BallWorld, type V3 } from './balls';

/**
 * P3-009: a region's steel balls, drawn, and the ball boxes they spill from. Every ball of the region is an instance of
 * ONE InstancedMesh (one draw call; `count` is how many are out), written from the `BallSim` each step any ball moves.
 * A ball box is a loose prop (`PropSpec`, a dynamic body the rat pushes) built here: a pale blue plastic tray with a bed
 * of balls in it. The field watches each box's pose: tipped over, or landing after a fall, it spills its balls (`boxSpills`)
 * and its bed goes. No shadow casting from the balls and not a bake occluder (they move).
 */

export interface BallBoxSpec {
  id: string;
  /** Where the box stands: the middle of its bottom face (world). */
  pos: V3;
  yaw?: number;
  /** Balls in it (default `BALLS.spill`). */
  capacity?: number;
}

/** The ball box: a small plastic tray (half extents, m) and its weight. */
export const BALL_BOX = { half: [0.075, 0.0325, 0.05] as V3, mass: 0.12, wall: 0.004 } as const;

/** A box's pose this step, from its physics body. */
export interface BoxPose {
  pos: V3;
  /** Rotation quaternion (x, y, z, w). */
  quat: [number, number, number, number];
  vel: V3;
}

/** What one step of the field did. */
export interface BallFieldStep {
  spills: Array<{ id: string; pos: V3; dir: [number, number]; count: number; how: 'tip' | 'fall'; center: V3 }>;
  hits: BallHit[];
  /** Balls that came under the rat's feet this step, and how many different ones in the slip window. */
  stepped: number;
  underFeet: number;
}

interface BoxState {
  spec: BallBoxSpec;
  capacity: number;
  restY: number;
  prevVy: number;
  spilled: { t: number; how: 'tip' | 'fall'; pos: V3; dir: [number, number]; balls: number } | null;
  fill: THREE.Object3D;
}

const UP = new THREE.Vector3();
const VEL = new THREE.Vector3();

/**
 * Merges parts into one non indexed geometry and disposes every input, the non indexed copies included (P3-024: the copies
 * were left alive, 14 geometries a box per region load, which region_leak_pachinko caught).
 */
function mergeFlat(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(flat);
  for (const g of new Set([...parts, ...flat])) g.dispose();
  return merged;
}

/** The box's plastic, its finger slots, and the bed of balls on top (all centred on the body's middle, y up). */
function buildBox(mats: { plastic: THREE.Material; slot: THREE.Material; steel: THREE.Material }, geos: THREE.BufferGeometry[]): { group: THREE.Group; fill: THREE.Mesh } {
  const [hx, hy, hz] = BALL_BOX.half;
  const w = BALL_BOX.wall;
  const parts: THREE.BufferGeometry[] = [];
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  };
  // Floor and four walls, a rolled rim round the top, and two low ribs under the floor (it stands on them).
  parts.push(box(2 * hx - 0.004, w, 2 * hz - 0.004, 0, -hy + 0.003 + w / 2, 0));
  parts.push(box(2 * hx, 2 * hy - 0.003, w, 0, 0.0015, hz - w / 2), box(2 * hx, 2 * hy - 0.003, w, 0, 0.0015, -hz + w / 2));
  parts.push(box(w, 2 * hy - 0.003, 2 * hz - 2 * w, hx - w / 2, 0.0015, 0), box(w, 2 * hy - 0.003, 2 * hz - 2 * w, -hx + w / 2, 0.0015, 0));
  const rim = 0.0035;
  parts.push(box(2 * hx + 2 * rim, 0.004, rim + w, 0, hy - 0.002, hz - w / 2 + rim / 2), box(2 * hx + 2 * rim, 0.004, rim + w, 0, hy - 0.002, -hz + w / 2 - rim / 2));
  parts.push(box(rim + w, 0.004, 2 * hz, hx - w / 2 + rim / 2, hy - 0.002, 0), box(rim + w, 0.004, 2 * hz, -hx + w / 2 - rim / 2, hy - 0.002, 0));
  parts.push(box(0.006, 0.003, 2 * hz - 0.012, hx * 0.6, -hy + 0.0015, 0), box(0.006, 0.003, 2 * hz - 0.012, -hx * 0.6, -hy + 0.0015, 0));
  const plasticGeo = mergeFlat(parts);
  // Finger slots in the short ends: dark recesses just proud of the wall face.
  const slots: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) slots.push(box(0.0012, 0.009, 0.034, sx * (hx + 0.0006), hy - 0.014, 0));
  const slotGeo = mergeFlat(slots);
  // The bed: a hex packed top layer of balls just under the rim, over a flat grey fill.
  const bed: THREE.BufferGeometry[] = [];
  const r = BALLS.radius;
  const ix = hx - w - r;
  const iz = hz - w - r;
  const rowStep = r * Math.sqrt(3);
  let row = 0;
  for (let z = -iz; z <= iz + 1e-6; z += rowStep, row++) {
    for (let x = -ix + (row % 2 ? r : 0); x <= ix + 1e-6; x += 2 * r) {
      const s = new THREE.IcosahedronGeometry(r, 1);
      s.translate(x, hy - 0.006 - r * 0.4 * ((row + Math.round(x * 1000)) % 2), z);
      bed.push(s);
    }
  }
  bed.push(box(2 * (hx - w), 0.002, 2 * (hz - w), 0, hy - 0.006 - r, 0));
  const bedGeo = mergeFlat(bed);
  geos.push(plasticGeo, slotGeo, bedGeo);
  const group = new THREE.Group();
  const plastic = new THREE.Mesh(plasticGeo, mats.plastic);
  plastic.castShadow = true;
  plastic.receiveShadow = true;
  const slot = new THREE.Mesh(slotGeo, mats.slot);
  const fill = new THREE.Mesh(bedGeo, mats.steel);
  fill.receiveShadow = true;
  fill.name = 'ball_box_fill';
  group.add(plastic, slot, fill);
  return { group, fill };
}

export class BallField {
  readonly sim: BallSim;
  /** Every ball of the region: one InstancedMesh, `count` = balls out. */
  readonly mesh: THREE.InstancedMesh;
  /** The boxes as loose props (the region adds them to its `props`). */
  readonly props: PropSpec[] = [];
  readonly slip = new SlipWatch();
  /** Step cost (ms): last, worst, mean while balls were awake, and while a full spill (every ball out and awake) ran. */
  readonly cost = { last: 0, max: 0, meanAwake: 0, awakeSteps: 0, fullMax: 0, fullMean: 0, fullSteps: 0 };
  readonly hitCount = { push: 0, kick: 0, wall: 0, ball: 0, floor: 0 };
  private readonly boxes: BoxState[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private world: BallWorld | null = null;
  /**
   * Probe counters (reset with `resetFeet`): ball steps under the rat's feet (a ball under them for 3 steps counts 3),
   * different balls under them, the most in the slip window at once.
   */
  readonly feet = { stepped: 0, distinct: 0, maxWindow: 0 };
  private readonly feetIds = new Set<number>();

  constructor(opts: { seed: string; boxes: readonly BallBoxSpec[] }) {
    const capacity = opts.boxes.reduce((n, b) => n + (b.capacity ?? BALLS.spill), 0);
    const steel = new THREE.MeshStandardMaterial({ color: 0xd9dde3, metalness: 0.55, roughness: 0.26 });
    const plastic = new THREE.MeshStandardMaterial({ color: 0x8cc4e6, roughness: 0.42, metalness: 0 });
    const slot = new THREE.MeshStandardMaterial({ color: 0x3d5a70, roughness: 0.6, metalness: 0 });
    this.mats.push(steel, plastic, slot);
    this.sim = new BallSim(capacity, { floorAt: (x, z, y) => this.world?.floorAt(x, z, y) ?? null, blocksAt: (y) => this.world?.blocksAt(y) ?? [] }, opts.seed);
    const sphere = new THREE.IcosahedronGeometry(BALLS.radius, 1);
    this.geos.push(sphere);
    this.mesh = new THREE.InstancedMesh(sphere, steel, Math.max(1, capacity));
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    // Balls roll anywhere in the room: no culling by a stale bounding sphere.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = `balls:x${capacity}`;
    this.mesh.userData['balls'] = true;
    for (const b of opts.boxes) {
      const { group, fill } = buildBox({ plastic, slot, steel }, this.geos);
      group.name = `ball_box:${b.id}`;
      const [, hy] = BALL_BOX.half;
      this.props.push({
        id: b.id,
        shape: 'box',
        half: [...BALL_BOX.half],
        pos: [b.pos[0], b.pos[1] + hy + 0.001, b.pos[2]],
        ...(b.yaw ? { yaw: b.yaw } : {}),
        mass: BALL_BOX.mass,
        mesh: group,
        knockSfx: 'sfx_ball_box_knock',
      });
      this.boxes.push({ spec: b, capacity: b.capacity ?? BALLS.spill, restY: b.pos[1] + hy, prevVy: 0, spilled: null, fill });
    }
  }

  /** The region's floor and solid footprints (call once its colliders and physics exist). */
  setWorld(world: BallWorld): void {
    this.world = world;
  }

  get count(): number {
    return this.sim.capacity;
  }

  /**
   * One fixed step at sim time `t`: a box that tips over or lands after a fall spills; the rat's feet and pushes and the
   * shoes act on the balls; every awake ball moves; the instances are written back. Returns the spills, the clicks and
   * the slip count (the caller plays sounds, makes noises, sends staff and slips the rat).
   */
  step(dt: number, t: number, input: { box: (id: string) => BoxPose | null; rat: BallRat | null; kickers?: readonly BallKicker[] }): BallFieldStep {
    const t0 = performance.now();
    const out: BallFieldStep = { spills: [], hits: [], stepped: 0, underFeet: 0 };
    for (const b of this.boxes) {
      if (b.spilled) continue;
      const p = input.box(b.spec.id);
      if (!p) continue;
      const [qx, qy, qz, qw] = p.quat;
      UP.set(2 * (qx * qy - qw * qz), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz + qw * qx));
      const how = boxSpills({ upY: UP.y, y: p.pos[1], restY: b.restY, vy: p.vel[1], prevVy: b.prevVy });
      const lastVel = VEL.set(p.vel[0], p.vel[1], p.vel[2]);
      b.prevVy = p.vel[1];
      if (!how) continue;
      // The mouth (top face middle); balls pour the way it points when tipped, else the way the box was going.
      const hy = BALL_BOX.half[1];
      const mouth: V3 = [p.pos[0] + UP.x * hy, p.pos[1] + UP.y * hy, p.pos[2] + UP.z * hy];
      const tipH = Math.hypot(UP.x, UP.z);
      const velH = Math.hypot(lastVel.x, lastVel.z);
      const dir: [number, number] = tipH > 0.3 ? [UP.x / tipH, UP.z / tipH] : velH > 0.05 ? [lastVel.x / velH, lastVel.z / velH] : [0, 0];
      const balls = this.sim.spill(mouth, dir, b.capacity);
      b.fill.visible = false;
      b.spilled = { t, how, pos: mouth, dir, balls: balls.length };
      const floor = this.world?.floorAt(mouth[0], mouth[2], mouth[1] + 0.02) ?? p.pos[1] - hy;
      const center: V3 = [mouth[0] + dir[0] * 0.25, floor, mouth[2] + dir[1] * 0.25];
      out.spills.push({ id: b.spec.id, pos: mouth, dir, count: balls.length, how, center });
    }
    const st = this.sim.step(dt, input.rat, input.kickers ?? []);
    out.hits = st.hits;
    out.stepped = st.stepped.length;
    out.underFeet = this.slip.add(st.stepped, t);
    this.feet.stepped += st.stepped.length;
    for (const i of st.stepped) this.feetIds.add(i);
    this.feet.distinct = this.feetIds.size;
    this.feet.maxWindow = Math.max(this.feet.maxWindow, out.underFeet);
    for (const h of st.hits) this.hitCount[h.why]++;
    const awake = this.sim.awake;
    if (awake > 0 || out.spills.length) this.writeBack();
    const ms = performance.now() - t0;
    const c = this.cost;
    c.last = ms;
    c.max = Math.max(c.max, ms);
    if (awake > 0) {
      c.awakeSteps++;
      c.meanAwake += (ms - c.meanAwake) / c.awakeSteps;
    }
    if (awake >= this.sim.capacity && this.sim.capacity > 0) {
      c.fullSteps++;
      c.fullMax = Math.max(c.fullMax, ms);
      c.fullMean += (ms - c.fullMean) / c.fullSteps;
    }
    return out;
  }

  private writeBack(): void {
    this.sim.writeMatrices(this.mesh.instanceMatrix.array as Float32Array);
    this.mesh.count = this.sim.spilled;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * A cost probe (debug): a copy of this field's sim on the same world spills every ball at `at` toward `dir` and runs
   * `steps` steps (with the matrix write); returns the worst and mean step ms over the steps every ball was awake. The live
   * balls are not touched.
   */
  bench(at: V3, dir: [number, number], steps = 120, dt = 1 / 60): { balls: number; steps: number; fullSteps: number; meanMs: number; maxMs: number; meanAllMs: number } {
    const sim = new BallSim(this.sim.capacity, { floorAt: (x, z, y) => this.world?.floorAt(x, z, y) ?? null, blocksAt: (y) => this.world?.blocksAt(y) ?? [] }, 'bench');
    sim.spill(at, dir, sim.capacity);
    const arr = new Float32Array(this.sim.capacity * 16);
    let full = 0;
    let sumFull = 0;
    let max = 0;
    let sum = 0;
    for (let i = 0; i < steps; i++) {
      const t0 = performance.now();
      sim.step(dt, null);
      sim.writeMatrices(arr);
      const ms = performance.now() - t0;
      sum += ms;
      if (sim.awake >= sim.capacity) {
        full++;
        sumFull += ms;
        max = Math.max(max, ms);
      }
    }
    const r4 = (n: number): number => Math.round(n * 10000) / 10000;
    return { balls: sim.spilled, steps, fullSteps: full, meanMs: r4(full ? sumFull / full : 0), maxMs: r4(max), meanAllMs: r4(sum / steps) };
  }

  resetFeet(): void {
    this.feetIds.clear();
    Object.assign(this.feet, { stepped: 0, distinct: 0, maxWindow: 0 });
  }

  resetCost(): void {
    Object.assign(this.cost, { last: 0, max: 0, meanAwake: 0, awakeSteps: 0, fullMax: 0, fullMean: 0, fullSteps: 0 });
  }

  /** Debug: the boxes (spilled or not) and the balls (out, awake, inside a solid, positions with `balls: true`). */
  info(withBalls = false): Record<string, unknown> {
    const r4 = (n: number): number => Math.round(n * 10000) / 10000;
    const out: Record<string, unknown> = {
      capacity: this.sim.capacity,
      spilled: this.sim.spilled,
      awake: this.sim.awake,
      inside: this.sim.insideCount(),
      drawCount: this.mesh.count,
      boxes: this.boxes.map((b) => ({ id: b.spec.id, capacity: b.capacity, spilled: b.spilled ? { ...b.spilled, pos: b.spilled.pos.map(r4), dir: b.spilled.dir.map(r4) } : null })),
      slipWindow: this.slip.count,
      feet: { ...this.feet },
      hits: { ...this.hitCount },
      stats: { ...this.sim.stats },
      cost: Object.fromEntries(Object.entries(this.cost).map(([k, v]) => [k, r4(v)])),
    };
    if (withBalls) {
      const list: number[][] = [];
      for (let i = 0; i < this.sim.spilled; i++) {
        const b = this.sim.balls[i];
        if (b) list.push([r4(b.x), r4(b.y), r4(b.z), b.awake ? 1 : 0]);
      }
      out['balls'] = list;
    }
    return out;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
