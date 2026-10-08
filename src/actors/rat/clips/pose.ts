import { chestShares, HEAD_SHARES, BonePose, STANCE_DROP, type RigInfo } from './rig';
import { plantLegs } from './plant';
import { quatFromEuler, rotateVec } from './quat';

const rootQ = new Float64Array(4);
import type { ClipDef, EaseName, PoseDef, TailPose, V3 } from './types';

/**
 * Binding (a clip's poses expanded onto one rig: shorthands resolved, flat feet filled in) and sampling (the pose at
 * time t, eased between keys, as a `BonePose`). Pure.
 */

export const EASE: Record<EaseName, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  inOut: (u) => u * u * (3 - 2 * u),
  hold: (u) => (u < 1 ? 0 : 1),
};

/** Limb names that take an L/R side. */
const SIDED = ['shoulder', 'upperArm', 'forearm', 'paw', 'thigh', 'shin', 'foot', 'toes', 'ear'];

export interface BoundKey {
  t: number;
  ease: (u: number) => number;
  rootEase: (u: number) => number;
  /** Euler per bone (x, y, z), rig bone order. */
  e: Float64Array;
  offset: [number, number, number];
  root: [number, number, number];
  tail: Required<TailPose>;
  whisker: number;
}

export interface BoundClip {
  def: ClipDef;
  rig: RigInfo;
  duration: number;
  keys: BoundKey[];
  pivot: V3;
  additive: boolean;
}

export const DEFAULT_PIVOT: V3 = [0, 0.045, -0.012];

/** Expands one pose onto the rig. Additive poses leave unnamed bones at zero; override poses do too (rest), with flat feet. */
export function bindPose(pose: PoseDef, rig: RigInfo, additive: boolean, pivot: V3 = DEFAULT_PIVOT): Omit<BoundKey, 't' | 'ease' | 'rootEase'> {
  const n = rig.names.length;
  const e = new Float64Array(n * 3);
  const explicit = new Uint8Array(n);
  const add = (i: number, r: readonly number[], k = 1, mirror = false): void => {
    e[i * 3] = (e[i * 3] as number) + (r[0] as number) * k;
    e[i * 3 + 1] = (e[i * 3 + 1] as number) + (r[1] as number) * k * (mirror ? -1 : 1);
    e[i * 3 + 2] = (e[i * 3 + 2] as number) + (r[2] as number) * k * (mirror ? -1 : 1);
  };
  const b = pose.bones ?? {};
  const nS = rig.spine.length;
  // Shorthands first, then explicit names replace.
  for (const [name, r] of Object.entries(b)) {
    if (name === 'spine') rig.spine.forEach((i) => add(i, r, 1 / nS));
    else if (name === 'lumbar') {
      const half = Math.ceil(nS / 2);
      rig.spine.slice(0, half).forEach((i) => add(i, r, 1 / half));
    } else if (name === 'chest') {
      const half = Math.ceil(nS / 2);
      const front = rig.spine.slice(half);
      front.forEach((i) => add(i, r, 1 / Math.max(1, front.length)));
    } else if (name === 'gaitChest') {
      // The gait adapter's chest split (CHEST_SHARES over the front three spine bones), so gait poses convert exactly.
      const sh = chestShares(nS);
      rig.spine.forEach((i, k) => add(i, r, sh[k] ?? 0));
    } else if (name === 'head') rig.head.forEach((i, k) => add(i, r, HEAD_SHARES[k] ?? 0));
    else if (SIDED.includes(name)) {
      const l = rig.index[`${name}L`];
      const rr = rig.index[`${name}R`];
      if (l !== undefined) add(l, r);
      if (rr !== undefined) add(rr, r, 1, true);
    }
  }
  for (const [name, r] of Object.entries(b)) {
    const i = rig.index[name];
    if (i === undefined) continue;
    explicit[i] = 1;
    e[i * 3] = r[0];
    e[i * 3 + 1] = r[1];
    e[i * 3 + 2] = r[2];
  }
  // A heavier belly hangs lower: downward hips offsets shrink for it (rig.lowK), so a splat or crouch stays out of the floor.
  const o0 = pose.offset ?? [0, 0, 0];
  const offset: [number, number, number] = [o0[0], o0[1] < 0 ? o0[1] * rig.lowK : o0[1], o0[2]];
  if (!additive && pose.plant) {
    const off = offset;
    plantLegs(rig, e, [off[0], off[1] - STANCE_DROP, off[2]], pose.root?.[0] ?? 0, pivot, pose.plant);
  }
  if (!additive && !pose.plant?.hind) {
    // A hind foot not given lies flat: it cancels the hips, thigh and shin pitch (the root rotation is not cancelled).
    const hipsX = e[rig.hips * 3] as number;
    for (const s of ['L', 'R']) {
      const f = rig.index[`foot${s}`];
      const th = rig.index[`thigh${s}`];
      const sh = rig.index[`shin${s}`];
      if (f === undefined || th === undefined || sh === undefined) continue;
      if (explicit[f] || b.foot) continue;
      e[f * 3] = -(hipsX + (e[th * 3] as number) + (e[sh * 3] as number));
    }
  }
  const t = pose.tail ?? {};
  return {
    e,
    offset,
    root: [...(pose.root ?? [0, 0, 0])] as [number, number, number],
    tail: { lift: t.lift ?? 0, yaw: t.yaw ?? 0, curlPitch: t.curlPitch ?? 0, curlYaw: t.curlYaw ?? 0, stiffness: t.stiffness ?? 1 },
    whisker: pose.whisker ?? (additive ? 0 : 0.2),
  };
}

const bindCache = new WeakMap<ClipDef, Map<string, BoundClip>>();

export function bindClip(def: ClipDef, rig: RigInfo): BoundClip {
  let m = bindCache.get(def);
  if (!m) {
    m = new Map();
    bindCache.set(def, m);
  }
  const hit = m.get(rig.key);
  if (hit) return hit;
  const additive = def.mode === 'additive';
  const pivot = def.pivot ?? DEFAULT_PIVOT;
  const keys = def.keys.map((k) => ({ t: k.t, ease: EASE[k.ease ?? 'inOut'], rootEase: EASE[k.rootEase ?? k.ease ?? 'inOut'], ...bindPose(k.pose, rig, additive, pivot) }));
  const last = keys[keys.length - 1];
  const bound: BoundClip = { def, rig, duration: last ? last.t : 0, keys, pivot, additive };
  m.set(rig.key, bound);
  return bound;
}

/** Clip time for a play time: wraps a loop, clamps everything else. */
export function clipTime(c: BoundClip, t: number): number {
  if (c.duration <= 0) return 0;
  if (c.def.end === 'loop') return ((t % c.duration) + c.duration) % c.duration;
  return Math.min(c.duration, Math.max(0, t));
}

/** Samples the clip at clip time t into `out` (a full pose: rotations, the hips offset with the stance and pivot, tail). */
export function sampleClip(c: BoundClip, t: number, out: BonePose): BonePose {
  const keys = c.keys;
  const tt = clipTime(c, t);
  let i = 0;
  while (i < keys.length - 2 && (keys[i + 1] as BoundKey).t <= tt) i++;
  const a = keys[i] as BoundKey;
  const b = (keys[i + 1] ?? a) as BoundKey;
  const span = b.t - a.t;
  const raw = span > 1e-9 ? Math.min(1, Math.max(0, (tt - a.t) / span)) : 1;
  const u = b.ease(raw);
  const ur = b.rootEase(raw);
  const n = c.rig.names.length;
  for (let j = 0; j < n * 3; j++) out.e[j] = (a.e[j] as number) + ((b.e[j] as number) - (a.e[j] as number)) * u;
  const lerp = (p: number, q: number): number => p + (q - p) * u;
  const rx = a.root[0] + (b.root[0] - a.root[0]) * ur;
  const ry = a.root[1] + (b.root[1] - a.root[1]) * ur;
  const rz = a.root[2] + (b.root[2] - a.root[2]) * ur;
  out.root[0] = rx;
  out.root[1] = ry;
  out.root[2] = rz;
  const off: [number, number, number] = [lerp(a.offset[0], b.offset[0]), lerp(a.offset[1], b.offset[1]), lerp(a.offset[2], b.offset[2])];
  if (!c.additive) {
    off[1] -= STANCE_DROP;
    // The root turns about the pivot, not the hips joint: move the hips where that rotation puts them.
    const h = c.rig.hipsRest;
    const pv = c.pivot;
    const rel: [number, number, number] = [h[0] - pv[0], h[1] - pv[1], h[2] - pv[2]];
    quatFromEuler(rx, ry, rz, rootQ, 0);
    const r = rotateVec(rootQ, 0, rel);
    off[0] += r[0] - rel[0];
    off[1] += r[1] - rel[1];
    off[2] += r[2] - rel[2];
  }
  out.offset[0] = off[0];
  out.offset[1] = off[1];
  out.offset[2] = off[2];
  const tl = out.tail;
  tl.lift = lerp(a.tail.lift, b.tail.lift);
  tl.yaw = lerp(a.tail.yaw, b.tail.yaw);
  tl.curlPitch = lerp(a.tail.curlPitch, b.tail.curlPitch);
  tl.curlYaw = lerp(a.tail.curlYaw, b.tail.curlYaw);
  tl.stiffness = lerp(a.tail.stiffness, b.tail.stiffness);
  // Off the floor (hanging, swinging, mid air) the tail hangs free instead of lying on the plane of the feet.
  tl.floor = c.additive ? 0 : groundedAt(c.def, tt) ? 1 : 0;
  out.whisker = lerp(a.whisker, b.whisker);
  out.look = c.def.look ?? 1;
  return out;
}

/** Is the clip on the floor at clip time t (for the ground check)? */
export function groundedAt(def: ClipDef, t: number): boolean {
  const g = def.grounded;
  if (typeof g === 'boolean') return g;
  return t >= g[0] - 1e-9 && t <= g[1] + 1e-9;
}
