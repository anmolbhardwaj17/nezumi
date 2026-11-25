import * as THREE from 'three';
import type { BoxColliderDesc, ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { ClimbPole } from '../../../systems/climb';
import type { BalanceLine } from '../../../systems/balance';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { Placement } from '../placement';
import { PartBuilder, hashNoise, type V3 } from '../parts';
import type { PropMatId } from '../propMats';

/**
 * The connector kit (P2-076): the pieces playable connectors between regions are built from. Each piece adds drawn parts
 * (one PartBuilder, so a whole connector merges into a handful of draw calls with baked shade in the vertex colours),
 * its colliders and the traversal data the player reads (poles, balance lines, squeeze gaps). Pieces:
 *
 * - `pipeRun`: a walkable pipe along a path of straights and bends (`bendPath`), seen from inside: rusty liner with seams,
 *   a silt bed, drips, and light from a lit end falling on the outer wall as additive haze (never a glow cap);
 * - `verticalClimb`: an iron pipe standing up a wall with straps and collars, climbed as a P2-062 pole;
 * - `drainGrateExit`: a floor drain seen from below (its pit, the grate, the room's light falling through);
 * - `gutterRun`: a sheet metal gutter channel to walk (or slide) along;
 * - `wallGap`: a ragged gap through a brick wall, walked or squeezed through;
 * - `conduit`: a thin pipe on brackets to balance along (a P2-061 balance line).
 *
 * Every number is meters, world space. Layouts that use the kit live with their region (`regions/connectors/`).
 */

const UP = new THREE.Vector3(0, 1, 0);
const rnd = (i: number, seed: number): number => (hashNoise(i * 1.37 + 0.11, seed * 0.71 + 0.3, 3.3, seed) + 1) / 2;
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0 || 1e-6)));
  return t * t * (3 - 2 * t);
};

export type P2 = [number, number];

/** Collects one connector's parts, colliders and traversal data. */
export class ConnectorKit {
  readonly pb = new PartBuilder();
  readonly colliders: ColliderDesc[] = [];
  readonly poles: ClimbPole[] = [];
  readonly balanceLines: BalanceLine[] = [];
  readonly squeezeGaps: SqueezeGap[] = [];
  /** Small library props (caps, butts, coins) placed through a PropBatch by the region. */
  readonly props: Placement[] = [];

  /** An axis aligned solid: collider plus a drawn box in `mat` (unless `draw` is false). */
  solid(min: V3, max: V3, mat: PropMatId, color: number, o: { tag?: string; surface?: Surface; draw?: boolean; collide?: boolean } = {}): void {
    if (o.collide !== false) this.colliders.push(box(min, max, o.tag, o.surface));
    if (o.draw === false) return;
    this.pb.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
  }

  /** A box collider turned about the vertical by `yaw` (its local z runs along yaw), centred at `c`. */
  yawBox(c: V3, half: V3, yaw: number, tag?: string, surface?: Surface): void {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    this.colliders.push({ shape: 'box', pos: c, half, rot: [q.x, q.y, q.z, q.w], ...(tag ? { tag } : {}), ...(surface ? { surface } : {}) });
  }
}

const box = (min: V3, max: V3, tag?: string, surface?: Surface): BoxColliderDesc => ({
  shape: 'box',
  pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
  half: [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2],
  ...(tag ? { tag } : {}),
  ...(surface ? { surface } : {}),
});

// ---------------------------------------------------------------------------------------------------------------------
// Paths

/**
 * A walk path on the floor plane: straight from `start` along `yaw` (yaw 0 runs +z, forward (sin, cos)), then each leg
 * either a straight `{len}` or a bend `{turn, radius}` (turn in radians: the heading's yaw falls by `turn`, so + turns
 * toward -x when heading +z and toward +z when heading +x).
 * Returns the centre line sampled about every 4 cm, each point with its distance along the path.
 */
export function bendPath(start: P2, yaw: number, legs: ReadonlyArray<{ len: number } | { turn: number; radius: number }>): Array<{ p: P2; s: number; yaw: number }> {
  const out: Array<{ p: P2; s: number; yaw: number }> = [{ p: [start[0], start[1]], s: 0, yaw }];
  let [x, z] = start;
  let h = yaw;
  let s = 0;
  for (const leg of legs) {
    if ('len' in leg) {
      const n = Math.max(1, Math.ceil(leg.len / 0.12));
      for (let k = 1; k <= n; k++) {
        const d = leg.len / n;
        x += Math.sin(h) * d;
        z += Math.cos(h) * d;
        s += d;
        out.push({ p: [x, z], s, yaw: h });
      }
    } else {
      const n = Math.max(3, Math.ceil((Math.abs(leg.turn) * leg.radius) / 0.04));
      // Centre of the arc: to the side the path turns to (a falling yaw moves the heading toward (-cos h, sin h)).
      const side = Math.sign(leg.turn);
      const cx = x - Math.cos(h) * leg.radius * side;
      const cz = z + Math.sin(h) * leg.radius * side;
      const a0 = Math.atan2(x - cx, z - cz);
      for (let k = 1; k <= n; k++) {
        const a = a0 - (leg.turn * k) / n;
        x = cx + Math.sin(a) * leg.radius;
        z = cz + Math.cos(a) * leg.radius;
        s += (Math.abs(leg.turn) * leg.radius) / n;
        out.push({ p: [x, z], s, yaw: h - (leg.turn * k) / n });
      }
      h -= leg.turn;
    }
  }
  return out;
}

/** A sampled path as `bendPath` returns it. */
export type PathSamples = ReadonlyArray<{ p: P2; s: number; yaw: number }>;

/**
 * P2-076 attempt 3: the point of `path` nearest (x, z): its distance along the path `s`, the heading there (yaw of the
 * segment, forward (sin, cos)), how far off the centre line (x, z) is (`d`, m) and on which side (`side`, + to the right
 * of the heading, right being (-cos yaw, sin yaw)).
 */
export function pathNearest(path: PathSamples, x: number, z: number): { s: number; yaw: number; d: number; side: number } {
  let best = { s: 0, yaw: path[0]?.yaw ?? 0, d: Infinity, side: 0 };
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as PathSamples[number];
    const b = path[i + 1] as PathSamples[number];
    const ex = b.p[0] - a.p[0];
    const ez = b.p[1] - a.p[1];
    const len2 = ex * ex + ez * ez;
    if (len2 < 1e-12) continue;
    const t = Math.max(0, Math.min(1, ((x - a.p[0]) * ex + (z - a.p[1]) * ez) / len2));
    const qx = a.p[0] + ex * t;
    const qz = a.p[1] + ez * t;
    const d = Math.hypot(x - qx, z - qz);
    if (d < best.d - 1e-9) {
      const yaw = Math.atan2(ex, ez);
      const side = (x - qx) * -Math.cos(yaw) + (z - qz) * Math.sin(yaw);
      best = { s: a.s + (b.s - a.s) * t, yaw, d, side: Math.sign(side) * d };
    }
  }
  return best;
}

/** P2-076 attempt 3: the centre line point at distance `s` along `path` (past either end it goes on straight). */
export function pathPointAt(path: PathSamples, s: number): P2 {
  const n = path.length;
  if (n === 0) return [0, 0];
  const first = path[0] as PathSamples[number];
  const last = path[n - 1] as PathSamples[number];
  if (n === 1) return [first.p[0], first.p[1]];
  const along = (q: PathSamples[number], ds: number, yaw: number): P2 => [q.p[0] + Math.sin(yaw) * ds, q.p[1] + Math.cos(yaw) * ds];
  const segYaw = (i: number): number => {
    const a = path[i] as PathSamples[number];
    const b = path[i + 1] as PathSamples[number];
    return Math.atan2(b.p[0] - a.p[0], b.p[1] - a.p[1]);
  };
  if (s <= first.s) return along(first, s - first.s, segYaw(0));
  if (s >= last.s) return along(last, s - last.s, segYaw(n - 2));
  for (let i = 0; i + 1 < n; i++) {
    const a = path[i] as PathSamples[number];
    const b = path[i + 1] as PathSamples[number];
    if (s <= b.s) {
      const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
      return [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t];
    }
  }
  return [last.p[0], last.p[1]];
}

/**
 * A tube swept along `path` (3D centre line), `seg` sides, inward facing (the inside of a pipe) unless `outward`. `shade(s,
 * a)` (s along the path, a the angle round it: -PI/2 is the bottom, 0 and PI the sides) goes into the vertex shade.
 */
export function sweepTube(path: readonly V3[], r: number, seg: number, shade?: (s: number, a: number) => number, outward = false): THREE.BufferGeometry {
  const n = path.length;
  const pos: number[] = [];
  const nor: number[] = [];
  const sh: number[] = [];
  const v = (i: number): THREE.Vector3 => new THREE.Vector3(...(path[Math.max(0, Math.min(n - 1, i))] as V3));
  let s = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) s += v(i).distanceTo(v(i - 1));
    const t = v(i + 1).sub(v(i - 1)).normalize();
    const ref = Math.abs(t.dot(UP)) > 0.95 ? new THREE.Vector3(1, 0, 0) : UP;
    const side = new THREE.Vector3().crossVectors(t, ref).normalize();
    const up = new THREE.Vector3().crossVectors(side, t).normalize();
    const c = v(i);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const rad = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      pos.push(c.x + rad.x * r, c.y + rad.y * r, c.z + rad.z * r);
      const k = outward ? 1 : -1;
      nor.push(rad.x * k, rad.y * k, rad.z * k);
      if (shade) sh.push(shade(s, a > Math.PI ? a - Math.PI * 2 : a));
    }
  }
  const idx: number[] = [];
  const row = seg + 1;
  for (let i = 0; i + 1 < n; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
      if (outward) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (shade) g.setAttribute('shade', new THREE.Float32BufferAttribute(sh, 1));
  g.setIndex(idx);
  return g;
}

/** A flat strip along a floor path (`halfW` each side), at height y, facing up; `shade(s, u)` with u -1..1 across. */
export function floorRibbon(path: ReadonlyArray<{ p: P2; s: number }>, y: number, halfW: number, shade?: (s: number, u: number) => number, across = 2): THREE.BufferGeometry {
  const pos: number[] = [];
  const sh: number[] = [];
  const n = path.length;
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)] as { p: P2 };
    const b = path[Math.min(n - 1, i + 1)] as { p: P2 };
    const dx = b.p[0] - a.p[0], dz = b.p[1] - a.p[1];
    const l = Math.hypot(dx, dz) || 1;
    const sx = dz / l, sz = -dx / l;
    const c = path[i] as { p: P2; s: number };
    for (let k = 0; k <= across; k++) {
      const u = -1 + (2 * k) / across;
      pos.push(c.p[0] + sx * halfW * u, y, c.p[1] + sz * halfW * u);
      if (shade) sh.push(shade(c.s, u));
    }
  }
  const row = across + 1;
  const idx: number[] = [];
  for (let i = 0; i + 1 < n; i++) {
    for (let k = 0; k < across; k++) {
      const a = i * row + k, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (shade) g.setAttribute('shade', new THREE.Float32BufferAttribute(sh, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Make sure it faces up whatever the path's turning direction.
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  if (nrm.count > 0 && nrm.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2] as number, idx[i + 1] as number];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

// ---------------------------------------------------------------------------------------------------------------------
// Pieces

export interface PipeRunOpts {
  /** Centre line on the floor plane (from `bendPath`). */
  path: ReadonlyArray<{ p: P2; s: number; yaw: number }>;
  /** Inner radius and the axis height over the silt floor (y 0 is the floor the rat walks on). */
  r: number;
  cy: number;
  seed: number;
  /** Liner surface and tint. */
  mat?: PropMatId;
  color?: number;
  /** P2B-023: the silt bed's tint (default 0x8a7660, a warm brown). */
  bedColor?: number;
  /** Light coming in at an end: haze on the outer wall of the last bend toward it. */
  glow?: Array<{ end: 'start' | 'end'; color: number; peak: number; reach: number }>;
  /** Ceiling of the walkable box inside (collider), default the axis height plus 0.8 r. */
  ceiling?: number;
  /** Half width of the walkable box (collider walls), default the floor chord. */
  halfWidth?: number;
  /** Skip colliders on the first or last `cap` m (where the pipe opens into a room). */
  openStart?: number;
  openEnd?: number;
  tag?: string;
  /** Seams (flanged joints) every this many m (0: none). */
  seams?: number;
}

/**
 * A walkable pipe seen from inside (pipe straight and pipe bend pieces): the rusty liner fading darker away from its lit
 * ends and toward the bottom, a damp silt bed, flanged seams, rust drips on the crown, and haze where light comes in from
 * an end. Colliders are a box section inside the round liner (floor at y 0, flat walls, flat ceiling) so the camera and
 * the rat never touch the curve. Returns the path length.
 */
export function pipeRun(k: ConnectorKit, o: PipeRunOpts): number {
  const { r, cy, seed } = o;
  const total = (o.path[o.path.length - 1] as { s: number }).s;
  const centre: V3[] = o.path.map(({ p }) => [p[0], cy, p[1]]);
  const glowAt = (s: number): number => {
    let g = 0;
    for (const gl of o.glow ?? []) {
      const d = gl.end === 'start' ? s : total - s;
      g = Math.max(g, 1 - smoothstep(0, gl.reach, d));
    }
    return g;
  };
  // The liner: darker toward the bottom (wet) and away from the lit ends, with a rusty mottle.
  const liner = sweepTube(centre, r, 28, (s, a) => {
    const low = (Math.sin(a) + 1) / 2;
    const mottle = 0.86 + 0.14 * hashNoise(s * 9, a * 3, 1.7, seed);
    return (0.62 + 0.38 * glowAt(s)) * (0.6 + 0.4 * low) * mottle;
  });
  k.pb.add(o.mat ?? 'pipe', o.color ?? 0xf0d8c0, liner);
  // The silt bed the rat walks on: a flat strip at y 0, tucked into the curve, darker and wet down the middle.
  const floorHalf = Math.sqrt(Math.max(0, r * r - cy * cy));
  const bed = floorRibbon(o.path, 0.001, floorHalf + 0.004, (s, u) => (0.65 + 0.35 * glowAt(s)) * (0.75 + 0.25 * Math.abs(u)) * (0.9 + 0.1 * hashNoise(s * 13, u * 4, 0.2, seed)), 4);
  k.pb.add('concrete', o.bedColor ?? 0x8a7660, bed);
  // Light from a lit end: additive haze just inside the liner on the walls and crown (not the floor), rising toward the end.
  for (const gl of o.glow ?? []) {
    const hz = sweepTube(centre, r * 0.985, 28, (s, a) => {
      const d = gl.end === 'start' ? s : total - s;
      const along = 1 - smoothstep(0, gl.reach, d);
      const wall = Math.min(1, 0.65 * Math.max(0, Math.sin(a) + 0.5));
      return gl.peak * along * along * wall;
    });
    k.pb.add('haze', gl.color, hz);
  }
  // Seams: a flanged joint ring every few metres, proud of the liner by a few mm.
  const every = o.seams ?? 0.9;
  if (every > 0) {
    for (let s = every * 0.6; s < total - 0.1; s += every) {
      const i = o.path.findIndex((q) => q.s >= s);
      const q = o.path[Math.max(0, i)] as { p: P2; yaw: number };
      const ring = new THREE.TorusGeometry(r - 0.004, 0.007, 4, 28);
      k.pb.add('rust', 0x9a7a64, ring, { at: [q.p[0], cy, q.p[1]], rot: [0, q.yaw, 0] });
    }
  }
  // Rust drips on the crown and a few hanging water beads; grit and flakes on the bed.
  for (let i = 0; i < Math.round(total / 0.22); i++) {
    const s = (i + 0.3 + 0.4 * rnd(i, seed)) * 0.22;
    const q = o.path[Math.min(o.path.length - 1, o.path.findIndex((x) => x.s >= s))] as { p: P2; yaw: number } | undefined;
    if (!q) continue;
    const a = Math.PI / 2 + (rnd(i + 20, seed) - 0.5) * 1.2;
    const sx = Math.cos(q.yaw), sz = -Math.sin(q.yaw);
    const ox = Math.cos(a) * (r - 0.006), oy = Math.sin(a) * (r - 0.006);
    const at: V3 = [q.p[0] + sx * ox, cy + oy, q.p[1] + sz * ox];
    if (i % 3 === 0) k.pb.sphere('glass', 0xa8c0c4, 0.0035, { at: [at[0], at[1] - 0.004, at[2]], scale: [1, 1.5, 1] }, 6);
    else k.pb.box('rust', 0x5a3a26, [0.006, 0.0015, 0.03 + 0.03 * rnd(i + 40, seed)], { at, rot: [0, q.yaw, 0] });
    const g = o.path[Math.min(o.path.length - 1, o.path.findIndex((x) => x.s >= s + 0.1))] as { p: P2; yaw: number } | undefined;
    if (g) {
      const u = (rnd(i + 60, seed) - 0.5) * floorHalf * 1.4;
      k.pb.box(i % 2 ? 'rust' : 'concrete', i % 2 ? 0x6a4028 : 0x8c8478, [0.006 + 0.006 * rnd(i + 70, seed), 0.003, 0.005 + 0.006 * rnd(i + 80, seed)], { at: [g.p[0] + Math.cos(g.yaw) * u, 0.0025, g.p[1] - Math.sin(g.yaw) * u], rot: [0, rnd(i + 90, seed) * 3, 0] });
    }
  }
  // Colliders: a box section along each stretch of the path (floor, two walls, ceiling), lengthened a little so the
  // segments of a bend overlap at the joints. The ground round the pipe is `solidGround`'s job.
  const ceil = o.ceiling ?? cy + r * 0.8;
  const halfW = o.halfWidth ?? floorHalf;
  const wallT = 0.06;
  for (let i = 0; i + 1 < o.path.length; i++) {
    const a = o.path[i] as { p: P2; s: number };
    const b = o.path[i + 1] as { p: P2; s: number };
    if (a.s < (o.openStart ?? -1) || b.s > total - (o.openEnd ?? -1)) continue;
    const dx = b.p[0] - a.p[0], dz = b.p[1] - a.p[1];
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const mx = (a.p[0] + b.p[0]) / 2, mz = (a.p[1] + b.p[1]) / 2;
    const sx = Math.cos(yaw), sz = -Math.sin(yaw);
    const hl = len / 2 + 0.015;
    for (const side of [-1, 1]) k.yawBox([mx + sx * side * (halfW + wallT), (ceil - 0.04) / 2, mz + sz * side * (halfW + wallT)], [wallT, (ceil + 0.04) / 2, hl], yaw, o.tag, 'metal');
    k.yawBox([mx, ceil + wallT, mz], [halfW + 2 * wallT, wallT, hl], yaw, o.tag, 'metal');
    k.yawBox([mx, -0.3, mz], [halfW + 2 * wallT, 0.3, hl], yaw, o.tag, 'metal');
  }
  return total;
}

/**
 * The broken end of a pipe where it pokes out of a wall into a room: a jagged rim of rusty iron, a few flakes, and the
 * outside of the last stretch. `at` is the centre of the end on the floor plane, `yaw` the direction the pipe runs out.
 */
export function pipeEnd(k: ConnectorKit, o: { at: P2; yaw: number; r: number; cy: number; seed: number; stub?: number }): void {
  const segs = 18;
  for (let i = 0; i < segs; i++) {
    if (i === 4 || i === 11) continue;
    const a0 = (i / segs) * Math.PI * 2;
    const len = 0.012 + 0.03 * rnd(i, o.seed);
    const arc = new THREE.TorusGeometry(o.r + 0.004, 0.006 + 0.003 * rnd(i + 9, o.seed), 4, 2, (Math.PI * 2) / segs + 0.02);
    arc.rotateZ(a0);
    k.pb.add('rust', 0x8a6a54, arc, { at: [o.at[0] - Math.sin(o.yaw) * len * 0.3, o.cy, o.at[1] - Math.cos(o.yaw) * len * 0.3], rot: [0, o.yaw, 0] });
  }
  const stub = o.stub ?? 0.06;
  const outer = new THREE.CylinderGeometry(o.r + 0.012, o.r + 0.012, stub, 24, 1, true);
  outer.rotateX(Math.PI / 2);
  k.pb.add('rust', 0x9a7a62, outer, { at: [o.at[0] - Math.sin(o.yaw) * stub * 0.5, o.cy, o.at[1] - Math.cos(o.yaw) * stub * 0.5], rot: [0, o.yaw, 0] });
  for (let i = 0; i < 8; i++) {
    const u = (rnd(i + 30, o.seed) - 0.5) * 0.3;
    const f = 0.04 + 0.15 * rnd(i + 40, o.seed);
    k.pb.box('rust', [0x6a4028, 0x7a5038, 0x5a3420][i % 3] as number, [0.008, 0.0015, 0.006], { at: [o.at[0] + Math.sin(o.yaw) * f + Math.cos(o.yaw) * u, 0.001, o.at[1] + Math.cos(o.yaw) * f - Math.sin(o.yaw) * u], rot: [0, rnd(i + 50, o.seed) * 3, 0] });
  }
}

/**
 * An iron pipe standing up a wall (vertical climb piece): a P2-062 pole from `foot` to `top` (its climbable stretch), drawn
 * on to `drawTop` (the ceiling it runs into), with a collar at each joint and straps to the wall behind it (`wall`: the
 * horizontal direction from the pipe to the wall). Adds the collider and the pole; `exit` mantles the rat onto a ledge.
 */
export function verticalClimb(k: ConnectorKit, o: { id: string; foot: V3; top: V3; drawTop: number; r: number; wall: P2; exit?: V3; arc?: { mid: number; half: number }; lagging?: boolean; seed: number }): ClimbPole {
  const [x, , z] = o.foot;
  const h = o.drawTop - o.foot[1];
  k.pb.cyl('rust', 0xb08e78, o.r, o.r, h, { at: [x, o.foot[1] + h / 2, z] }, 18);
  // P2-171: old hessian lagging wound round the climbable part (foot to top), so the way up reads fibrous and grippy at rat
  // height, not as a smooth black pipe: hand wrapped bands (each a little askew, two tones), loose fibres at their ends.
  if (o.lagging) {
    const band = 0.075;
    let i = 0;
    for (let y = o.foot[1] + 0.02; y + band <= o.top[1] - 0.01; y += band + 0.006, i++) {
      const tone = [0x9a7c56, 0x8a6c4a, 0xa4865e][i % 3] as number;
      k.pb.cyl('burlap', tone, o.r + 0.0035, o.r + 0.0032, band, { at: [x, y + band / 2, z], rot: [(rnd(i + 31, o.seed) - 0.5) * 0.08, rnd(i + 37, o.seed) * Math.PI, (rnd(i + 41, o.seed) - 0.5) * 0.08] }, 18);
      // A tuft of loose fibres off the band's lower edge, on the side the rat sees.
      const a = Math.PI + (rnd(i + 43, o.seed) - 0.5) * 2.2;
      const len = 0.012 + 0.012 * rnd(i + 47, o.seed);
      k.pb.box('burlap', 0xb09068, [0.0016, len, 0.0012], { at: [x + Math.sin(a) * (o.r + 0.004), y - len * 0.35, z + Math.cos(a) * (o.r + 0.004)], rot: [0.25, a, 0.15] });
    }
  }
  // Collars at the joints and the strap brackets bolted to the wall.
  for (let y = o.foot[1] + 0.32; y < o.drawTop - 0.08; y += 0.42) {
    k.pb.cyl('rust', 0x8a6a56, o.r + 0.008, o.r + 0.008, 0.035, { at: [x, y, z] }, 18);
  }
  const wallD = 0.07;
  for (let y = o.foot[1] + 0.18; y < o.drawTop - 0.1; y += 0.5) {
    const ring = new THREE.TorusGeometry(o.r + 0.004, 0.004, 4, 18);
    ring.rotateX(Math.PI / 2);
    k.pb.add('steel', 0x7a7e82, ring, { at: [x, y, z] });
    k.pb.box('steel', 0x6a6e72, [0.012, 0.012, wallD], { at: [x + o.wall[0] * (o.r + wallD / 2), y, z + o.wall[1] * (o.r + wallD / 2)], rot: [0, Math.atan2(o.wall[0], o.wall[1]), 0] });
  }
  // Rust runs down the pipe from each collar and a wet stain at the foot.
  for (let i = 0; i < 6; i++) {
    const a = rnd(i, o.seed) * Math.PI * 2;
    const len = 0.08 + 0.14 * rnd(i + 5, o.seed);
    const y = o.foot[1] + 0.1 + (h - 0.3) * rnd(i + 11, o.seed);
    k.pb.box('rust', 0x5a3420, [0.006, len, 0.0015], { at: [x + Math.sin(a) * (o.r + 0.0008), y, z + Math.cos(a) * (o.r + 0.0008)], rot: [0, a, 0] });
  }
  k.colliders.push({ shape: 'cylinder', pos: [x, o.foot[1] + h / 2, z], halfHeight: h / 2, radius: o.r, tag: o.id, surface: 'metal' });
  const pole: ClimbPole = { id: o.id, kind: 'pipe', foot: [...o.foot], top: [...o.top], radius: o.r, ...(o.exit ? { exit: [...o.exit] as V3 } : {}), ...(o.arc ? { arc: o.arc } : {}) };
  k.poles.push(pole);
  return pole;
}

/**
 * A floor drain seen from below (drain grate exit piece): the square pit rising from the ceiling at `y` into the floor
 * above, concrete walls lit brighter toward the top, the grate's bars against the room's light, a broken lip round the
 * opening. The region adds the light itself (a spot down through the grate).
 */
export function drainGrateExit(k: ConnectorKit, o: { x: number; z: number; y: number; w: number; depth: number; light: number; seed: number; glow?: number }): void {
  /** P2B-023: a factor on the haze on the pit walls and on the lit ceiling seen through the bars (the exit's glow). */
  const glow = o.glow ?? 1;
  const hw = o.w / 2;
  const from = k.pb.parts.length;
  const wall = (w: number, x: number, z: number, ry: number): void => {
    k.pb.add('concrete', 0x9a9488, new THREE.PlaneGeometry(w, o.depth), { at: [x, o.y + o.depth / 2, z], rot: [0, ry, 0] });
  };
  wall(o.w, o.x, o.z - hw, 0);
  wall(o.w, o.x, o.z + hw, Math.PI);
  wall(o.w, o.x - hw, o.z, Math.PI / 2);
  wall(o.w, o.x + hw, o.z, -Math.PI / 2);
  k.pb.shade(from, (_x, y) => 0.35 + 0.65 * smoothstep(o.y, o.y + o.depth, y));
  // Light on the pit walls from above (additive), strongest at the top.
  const hzFrom = k.pb.parts.length;
  const hz = (w: number, x: number, z: number, ry: number): void => {
    k.pb.add('haze', o.light, new THREE.PlaneGeometry(w * 0.98, o.depth), { at: [x, o.y + o.depth / 2, z], rot: [0, ry, 0] });
  };
  hz(o.w, o.x, o.z - hw + 0.002, 0);
  hz(o.w, o.x, o.z + hw - 0.002, Math.PI);
  hz(o.w, o.x - hw + 0.002, o.z, Math.PI / 2);
  hz(o.w, o.x + hw - 0.002, o.z, -Math.PI / 2);
  k.pb.shade(hzFrom, (_x, y) => 0.45 * glow * smoothstep(o.y + o.depth * 0.2, o.y + o.depth, y));
  // The grate at the top: frame and bars (one bent down into the pit), seen against the room's light.
  const gy = o.y + o.depth - 0.006;
  const bars = Math.max(5, Math.round(o.w / 0.04));
  for (let i = 0; i < bars; i++) {
    const bx = o.x - hw + ((i + 0.5) * o.w) / bars;
    if (i === 1) {
      k.pb.tube('rust', 0x4a4440, [[bx, gy, o.z - hw], [bx, gy - 0.01, o.z - hw * 0.3], [bx + 0.006, gy - 0.04, o.z + hw * 0.2], [bx + 0.01, gy - 0.06, o.z + hw * 0.6]], 0.006, undefined, 5, 10);
      continue;
    }
    k.pb.box('rust', 0x4a4440, [0.01, 0.012, o.w], { at: [bx, gy, o.z] });
  }
  for (const [w, d, x, z] of [[o.w + 0.03, 0.016, o.x, o.z - hw], [o.w + 0.03, 0.016, o.x, o.z + hw], [0.016, o.w, o.x - hw, o.z], [0.016, o.w, o.x + hw, o.z]] as const) {
    k.pb.box('rust', 0x4a4440, [w, 0.012, d], { at: [x, gy, z] });
  }
  // The room above seen through the bars: its ceiling far up, lit (a soft haze sheet, brighter in the middle, never a disc).
  const sky = new THREE.PlaneGeometry(o.w * 1.6, o.w * 1.6, 6, 6);
  sky.rotateX(Math.PI / 2);
  const skyFrom = k.pb.parts.length;
  k.pb.add('haze', o.light, sky, { at: [o.x, o.y + o.depth + 0.12, o.z] });
  k.pb.shade(skyFrom, (x, _y, z) => 0.55 * glow * (1 - smoothstep(0, o.w * 0.75, Math.hypot(x - o.x, z - o.z))));
  // The broken lip round the opening on the ceiling: chipped concrete chunks still stuck to the slab's underside along the
  // four edges, outside the opening (P2-171: a ring of chunks at 1.15 half widths put the corner ones under the open pit,
  // floating in the air). Flat ones, barely tilted, their tops sunk into the slab.
  for (let i = 0; i < 16; i++) {
    const side = i % 4;
    const along = (rnd(i, o.seed) * 2 - 1) * hw * 1.05;
    const c = 0.01 + 0.01 * rnd(i + 7, o.seed);
    const out = hw + c * 0.9 + 0.025 * rnd(i + 3, o.seed);
    const [dx, dz] = side === 0 ? [along, -out] : side === 1 ? [along, out] : side === 2 ? [-out, along] : [out, along];
    const yaw = (side < 2 ? 0 : Math.PI / 2) + (rnd(i + 13, o.seed) - 0.5) * 0.6;
    k.pb.box('concrete', 0x8a8478, [c * 1.7, c * 0.7, c * 1.2], { at: [o.x + dx, o.y - c * 0.15, o.z + dz], rot: [(rnd(i + 9, o.seed) - 0.5) * 0.2, yaw, (rnd(i + 11, o.seed) - 0.5) * 0.2] });
  }
}

/**
 * A thin pipe on brackets to balance along (conduit piece): a P2-061 balance line from `a` to `b` (centre line), drawn with
 * its couplings and the brackets that hold it to the walls at both ends.
 */
export function conduit(k: ConnectorKit, o: { id: string; a: V3; b: V3; r: number; surface?: Surface; seed: number }): BalanceLine {
  const va = new THREE.Vector3(...o.a);
  const vb = new THREE.Vector3(...o.b);
  const d = vb.clone().sub(va);
  const len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  const g = new THREE.CylinderGeometry(o.r, o.r, len, 12, 1);
  g.applyQuaternion(q);
  g.translate(mid.x, mid.y, mid.z);
  k.pb.add('steel', 0x9ca0a2, g);
  for (let i = 1; i < 3; i++) {
    const c = va.clone().addScaledVector(d, i / 3);
    const cg = new THREE.CylinderGeometry(o.r + 0.004, o.r + 0.004, 0.03, 12);
    cg.applyQuaternion(q);
    cg.translate(c.x, c.y, c.z);
    k.pb.add('steel', 0x7c8084, cg);
  }
  // Grime and rust spots along it.
  for (let i = 0; i < 6; i++) {
    const c = va.clone().addScaledVector(d, 0.1 + 0.8 * rnd(i, o.seed));
    k.pb.sphere('rust', 0x6a4a34, o.r * 0.55, { at: [c.x, c.y - o.r * 0.6, c.z], scale: [1.4, 0.5, 1.4] }, 6);
  }
  const mq = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
  k.colliders.push({ shape: 'cylinder', pos: [mid.x, mid.y, mid.z], halfHeight: len / 2, radius: o.r, rot: [mq.x, mq.y, mq.z, mq.w], tag: o.id, surface: o.surface ?? 'metal' });
  const line: BalanceLine = { id: o.id, points: [[...o.a], [...o.b]], radius: o.r, surface: o.surface ?? 'metal' };
  k.balanceLines.push(line);
  return line;
}

/**
 * A sheet metal gutter to walk along (gutter run piece): a U channel `w` wide inside with lips `lip` high, from `a` to `b`
 * (the floor of the channel; it may slope), grit, leaves and a wet line in it, brackets underneath. Colliders: the floor
 * plate and both lips, turned with the run.
 */
export function gutterRun(k: ConnectorKit, o: { id: string; a: V3; b: V3; w: number; lip: number; seed: number }): void {
  const va = new THREE.Vector3(...o.a);
  const vb = new THREE.Vector3(...o.b);
  const d = vb.clone().sub(va);
  const len = d.length();
  const yaw = Math.atan2(d.x, d.z);
  const pitch = -Math.asin(d.y / len);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  const t = 0.004;
  const part = (size: V3, off: V3, color: number, mat: PropMatId = 'steel'): void => {
    const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
    g.translate(off[0], off[1], off[2]);
    g.applyQuaternion(q);
    g.translate(mid.x, mid.y, mid.z);
    k.pb.add(mat, color, g);
  };
  part([o.w + 2 * t, t, len], [0, -t / 2, 0], 0x8a9094);
  for (const s of [-1, 1]) part([t, o.lip, len], [s * (o.w / 2 + t / 2), o.lip / 2 - t, 0], 0x9aa0a4);
  // A rolled bead on each lip, a wet line and grit down the middle.
  for (const s of [-1, 1]) {
    const bead = new THREE.CylinderGeometry(0.004, 0.004, len, 6);
    bead.rotateX(Math.PI / 2);
    bead.translate(s * (o.w / 2 + t / 2), o.lip - t, 0);
    bead.applyQuaternion(q);
    bead.translate(mid.x, mid.y, mid.z);
    k.pb.add('steel', 0xa8aeb2, bead);
  }
  part([o.w * 0.4, 0.001, len * 0.96], [0, 0.0006, 0], 0x2a2a22, 'glue');
  for (let i = 0; i < Math.round(len / 0.08); i++) {
    const f = (i + rnd(i, o.seed)) / Math.round(len / 0.08) - 0.5;
    part([0.012 + 0.01 * rnd(i + 3, o.seed), 0.002, 0.01 + 0.01 * rnd(i + 5, o.seed)], [(rnd(i + 7, o.seed) - 0.5) * o.w * 0.7, 0.001, f * len], [0x5a4a2a, 0x6a5a30, 0x3e4a2a][i % 3] as number, 'paper');
  }
  for (let f = -0.4; f <= 0.41; f += 0.4) part([o.w + 0.04, 0.01, 0.02], [0, -0.012, f * len], 0x5a5e62);
  const box3 = (half: V3, off: V3): void => {
    const c = new THREE.Vector3(...off).applyQuaternion(q).add(mid);
    k.colliders.push({ shape: 'box', pos: [c.x, c.y, c.z], half, rot: [q.x, q.y, q.z, q.w], tag: o.id, surface: 'metal' });
  };
  box3([o.w / 2 + t, 0.01, len / 2], [0, -0.01, 0]);
  for (const s of [-1, 1]) box3([t / 2 + 0.005, o.lip / 2, len / 2], [s * (o.w / 2 + t / 2 + 0.005), o.lip / 2, 0]);
}

/**
 * A ragged gap through a brick wall (wall gap piece): the wall `thick` m deep on the plane through `at` facing `yaw`
 * (the way through), a gap `w` wide and `h` high from the floor, its sides chipped brick, crumbs at both mouths. Draws and
 * collides the wall either side of the gap and above it (`wallW` wide, `wallH` high). A gap 9 cm high or less is a
 * squeeze (P2-071): it is added as a squeeze gap.
 */
export function wallGap(k: ConnectorKit, o: { id: string; at: V3; yaw: number; w: number; h: number; thick: number; wallW: number; wallH: number; seed: number }): SqueezeGap | null {
  const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
  const sx = Math.cos(o.yaw), sz = -Math.sin(o.yaw);
  const [x0, y0, z0] = o.at;
  const side = (o.wallW - o.w) / 2;
  const q = new THREE.Quaternion().setFromAxisAngle(UP, o.yaw);
  const piece = (u: number, y: number, size: V3, color: number): void => {
    const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
    g.applyQuaternion(q);
    g.translate(x0 + sx * u, y0 + y, z0 + sz * u);
    k.pb.add('brick', color, g);
    k.colliders.push({ shape: 'box', pos: [x0 + sx * u, y0 + y, z0 + sz * u], half: [size[0] / 2, size[1] / 2, size[2] / 2], rot: [q.x, q.y, q.z, q.w], tag: o.id, surface: 'concrete' });
  };
  for (const s of [-1, 1]) piece(s * (o.w / 2 + side / 2), o.wallH / 2, [side, o.wallH, o.thick], 0xc8b8a8);
  piece(0, o.h + (o.wallH - o.h) / 2, [o.w, o.wallH - o.h, o.thick], 0xc8b8a8);
  // Chipped brick round the gap: loose half bricks and crumbs at both mouths.
  for (let i = 0; i < 16; i++) {
    const s = i % 2 ? 1 : -1;
    const u = s * (o.w / 2 - 0.004 + 0.012 * rnd(i, o.seed));
    const y = o.h * rnd(i + 3, o.seed);
    const f = (rnd(i + 5, o.seed) - 0.5) * o.thick;
    const c = 0.008 + 0.01 * rnd(i + 7, o.seed);
    k.pb.box('clay', [0x9a5a44, 0xa86a50, 0x8a4a36][i % 3] as number, [c, c * 0.7, c * 1.3], { at: [x0 + sx * u + fx * f, y0 + y, z0 + sz * u + fz * f], rot: [rnd(i + 9, o.seed), rnd(i + 11, o.seed) * 3, 0] });
  }
  for (let i = 0; i < 12; i++) {
    const m = i % 2 ? 1 : -1;
    const f = m * (o.thick / 2 + 0.02 + 0.08 * rnd(i + 20, o.seed));
    const u = (rnd(i + 30, o.seed) - 0.5) * o.w * 1.4;
    const c = 0.004 + 0.005 * rnd(i + 40, o.seed);
    k.pb.box('concrete', [0x8c857a, 0x9a5a44, 0xb4ab9c][i % 3] as number, [c, c * 0.6, c], { at: [x0 + sx * u + fx * f, y0 + c * 0.3, z0 + sz * u + fz * f], rot: [0, rnd(i + 50, o.seed) * 3, 0] });
  }
  if (o.h > 0.0905) return null;
  const inset = 0.04;
  const a: V3 = [x0 - fx * (o.thick / 2 + inset), y0, z0 - fz * (o.thick / 2 + inset)];
  const b: V3 = [x0 + fx * (o.thick / 2 + inset), y0, z0 + fz * (o.thick / 2 + inset)];
  const gap: SqueezeGap = { id: o.id, a, b, height: o.h, width: o.w };
  k.squeezeGaps.push(gap);
  return gap;
}

// ---------------------------------------------------------------------------------------------------------------------
// Solid ground

/** An open space of a connector: a capsule (a pipe's inside, along its centre line) or a box (a cavity, a pit). */
export type OpenSpace = { kind: 'capsule'; a: V3; b: V3; r: number } | { kind: 'box'; min: V3; max: V3 };

/** Signed distance from `p` to an open space (negative inside). */
export function openDistance(o: OpenSpace, p: V3): number {
  if (o.kind === 'capsule') {
    const ab = [o.b[0] - o.a[0], o.b[1] - o.a[1], o.b[2] - o.a[2]];
    const ap = [p[0] - o.a[0], p[1] - o.a[1], p[2] - o.a[2]];
    const ll = ab[0]! * ab[0]! + ab[1]! * ab[1]! + ab[2]! * ab[2]!;
    const t = ll > 0 ? Math.min(1, Math.max(0, (ap[0]! * ab[0]! + ap[1]! * ab[1]! + ap[2]! * ab[2]!) / ll)) : 0;
    return Math.hypot(ap[0]! - ab[0]! * t, ap[1]! - ab[1]! * t, ap[2]! - ab[2]! * t) - o.r;
  }
  const q = [0, 1, 2].map((i) => Math.max(o.min[i]! - p[i]!, p[i]! - o.max[i]!));
  const out = Math.hypot(Math.max(0, q[0]!), Math.max(0, q[1]!), Math.max(0, q[2]!));
  return out > 0 ? out : Math.max(q[0]!, q[1]!, q[2]!);
}

/**
 * Fills everything inside `min`..`max` that is at least `margin` from every open space with box colliders (cells of
 * `cell` m merged greedily into big boxes). A connector lies in solid ground: the tight space camera may stand beyond
 * any obstacle in a tunnel where the spot is free (P2-071), so there must be no free space round a pipe or behind a
 * cavity wall for it to find. The region's own walls (drawn, thin) cover the margin. Returns the number of boxes.
 */
/**
 * P7-442: `solidGround`'s boxes per input, kept for the page (the same connector built again on the next trip skips the
 * grid: 35 to 47 ms of a background build's stretch on a phone at 4x). Shallow copies go into the kit.
 */
const groundMemo = new Map<string, ReturnType<typeof box>[]>();

export function solidGround(k: ConnectorKit, o: { min: V3; max: V3; cell: number; open: readonly OpenSpace[]; margin: number; tag?: string }): number {
  const key = JSON.stringify(o);
  const hit = groundMemo.get(key);
  if (hit) {
    for (const d of hit) k.colliders.push({ ...d });
    return hit.length;
  }
  const first = k.colliders.length;
  const n = solidGroundGrid(k, o);
  groundMemo.set(key, k.colliders.slice(first).map((d) => ({ ...d })) as ReturnType<typeof box>[]);
  return n;
}

function solidGroundGrid(k: ConnectorKit, o: { min: V3; max: V3; cell: number; open: readonly OpenSpace[]; margin: number; tag?: string }): number {
  const c = o.cell;
  const nx = Math.ceil((o.max[0] - o.min[0]) / c);
  const ny = Math.ceil((o.max[1] - o.min[1]) / c);
  const nz = Math.ceil((o.max[2] - o.min[2]) / c);
  const half = (c * Math.sqrt(3)) / 2;
  const solid = new Uint8Array(nx * ny * nz).fill(1);
  const at = (i: number, j: number, l: number): number => (l * ny + j) * nx + i;
  // A cell is solid when every open space is more than `limit` away from its centre. P7-098: each open space clears only
  // the cells inside its own box grown by `limit` (no point outside it can be that close), not the whole grid against
  // every space (90 ms of the connector's build, all in the frame a trip started).
  const limit = half + o.margin;
  const p: V3 = [0, 0, 0];
  for (const sp of o.open) {
    const lo = sp.kind === 'box' ? sp.min.map((v) => v - limit) : [0, 1, 2].map((k) => Math.min(sp.a[k] as number, sp.b[k] as number) - sp.r - limit);
    const hi = sp.kind === 'box' ? sp.max.map((v) => v + limit) : [0, 1, 2].map((k) => Math.max(sp.a[k] as number, sp.b[k] as number) + sp.r + limit);
    // Cell centres min + (n + 0.5) c inside [lo, hi], one cell of slack each side (the exact test below decides).
    const from = (k: number): number => Math.max(0, Math.floor(((lo[k] as number) - o.min[k]!) / c - 0.5) - 1);
    const to = (k: number, n: number): number => Math.min(n - 1, Math.ceil(((hi[k] as number) - o.min[k]!) / c - 0.5) + 1);
    for (let l = from(2); l <= to(2, nz); l++) {
      for (let j = from(1); j <= to(1, ny); j++) {
        for (let i = from(0); i <= to(0, nx); i++) {
          const idx = at(i, j, l);
          if (solid[idx] === 0) continue;
          p[0] = o.min[0] + (i + 0.5) * c;
          p[1] = o.min[1] + (j + 0.5) * c;
          p[2] = o.min[2] + (l + 0.5) * c;
          if (!(openDistance(sp, p) > limit)) solid[idx] = 0;
        }
      }
    }
  }
  // Greedy merge: grow each unclaimed solid cell along x, then z, then y.
  let boxes = 0;
  for (let l = 0; l < nz; l++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (solid[at(i, j, l)] !== 1) continue;
        let w = 1;
        while (i + w < nx && solid[at(i + w, j, l)] === 1) w++;
        let dz = 1;
        grow: while (l + dz < nz) {
          for (let x = 0; x < w; x++) if (solid[at(i + x, j, l + dz)] !== 1) break grow;
          dz++;
        }
        let h = 1;
        up: while (j + h < ny) {
          for (let z = 0; z < dz; z++) for (let x = 0; x < w; x++) if (solid[at(i + x, j + h, l + z)] !== 1) break up;
          h++;
        }
        for (let y = 0; y < h; y++) for (let z = 0; z < dz; z++) for (let x = 0; x < w; x++) solid[at(i + x, j + y, l + z)] = 2;
        const min: V3 = [o.min[0] + i * c, o.min[1] + j * c, o.min[2] + l * c];
        k.colliders.push(box(min, [min[0] + w * c, min[1] + h * c, min[2] + dz * c], o.tag ?? 'ground', 'concrete'));
        boxes++;
      }
    }
  }
  return boxes;
}

/** The open capsules along a walk path (one per stretch) at axis height `cy`, radius `r`. */
export function pathCapsules(path: ReadonlyArray<{ p: P2 }>, cy: number, r: number, every = 4): OpenSpace[] {
  const out: OpenSpace[] = [];
  for (let i = 0; i + 1 < path.length; i += every) {
    const a = path[i] as { p: P2 };
    const b = path[Math.min(path.length - 1, i + every)] as { p: P2 };
    out.push({ kind: 'capsule', a: [a.p[0], cy, a.p[1]], b: [b.p[0], cy, b.p[1]], r });
  }
  return out;
}
