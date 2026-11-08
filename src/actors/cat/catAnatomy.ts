/**
 * P6-062 the cat anatomy measures (GAME.md "Cat anatomy (mentor, 2026-11-08)"), pure math. The probe
 * (`catAnatomyProbe.ts`, `debug.region('catAnatomy', ...)`) poses a cat on the CPU, skins its mesh and hands the
 * vertices and the joints here; vitest drives these with hand built poses (`catAnatomy.test.ts`).
 *
 * Space: the cat stands at the origin facing +z, +x is its left, the floor is y 0, metres (world: the look's scale is in).
 * The side silhouette is the (z, y) projection. Ratios are of the withers height (the top of the shoulder blades over
 * the floor), so one table fits every look.
 */
export type AV3 = readonly [number, number, number];

/** What a vertex is part of (the probe classifies them from the shape's pattern shares, eye and surface codes). */
export const CAT_PART = { torso: 0, head: 1, tail: 2, leg: 3, ear: 4, eye: 5, collar: 6, fur: 7, headFur: 8 } as const;

export interface AnatomyMesh {
  /** World positions, 3 per vertex. */
  pos: Float32Array;
  /** `CAT_PART` per vertex. */
  part: Uint8Array;
  /** The mesh's vertex spacing (m, world): the bands the slices use are a few of these. */
  cell: number;
}

const DEG = 180 / Math.PI;
const r4 = (n: number): number => Math.round(n * 10000) / 10000;

/** Spread (max minus min) of a series; 0 for an empty one. */
export function rangeOf(xs: readonly number[]): number {
  if (!xs.length) return 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (const x of xs) {
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  }
  return hi - lo;
}

/** Highest vertex of a part within a box (z in [z0, z1], |x| at least `xMin` and at most `xMax`). */
function topIn(m: AnatomyMesh, part: number, z0: number, z1: number, xMin: number, xMax: number): { y: number; i: number } {
  let y = -Infinity;
  let at = -1;
  const n = m.pos.length / 3;
  for (let i = 0; i < n; i++) {
    if (m.part[i] !== part) continue;
    const vz = m.pos[i * 3 + 2] as number;
    if (vz < z0 || vz > z1) continue;
    const ax = Math.abs(m.pos[i * 3] as number);
    if (ax > xMax || ax < xMin) continue;
    const vy = m.pos[i * 3 + 1] as number;
    if (vy > y) {
      y = vy;
      at = i;
    }
  }
  return { y, i: at };
}

/** Lowest vertex of a part with z in [z0, z1]. */
function lowIn(m: AnatomyMesh, part: number, z0: number, z1: number): number {
  let y = Infinity;
  const n = m.pos.length / 3;
  for (let i = 0; i < n; i++) {
    if (m.part[i] !== part) continue;
    const vz = m.pos[i * 3 + 2] as number;
    if (vz < z0 || vz > z1) continue;
    y = Math.min(y, m.pos[i * 3 + 1] as number);
  }
  return y;
}

/**
 * The withers: the top of the back at the shoulder joints and just behind them (the highest torso vertex with z from
 * three cells behind their z to their z, within a cell and a half of the midline; the neck rises ahead of it). Its vertex
 * index lets the gait measures follow the same point.
 */
export function withersOf(m: AnatomyMesh, shoulderZ: number): { y: number; z: number; index: number } {
  for (const k of [1, 2, 4]) {
    const t = topIn(m, CAT_PART.torso, shoulderZ - m.cell * 3 * k, shoulderZ, 0, m.cell * 1.5 * k);
    if (t.i >= 0) return { y: t.y, z: m.pos[t.i * 3 + 2] as number, index: t.i };
  }
  return { y: NaN, z: shoulderZ, index: -1 };
}

/** Vertical extent of the head in the side silhouette (head vertices: skull, cheeks, muzzle, chin; no ears, no eyes). */
export function headHeight(m: AnatomyMesh): number {
  let lo = Infinity;
  let hi = -Infinity;
  const n = m.pos.length / 3;
  for (let i = 0; i < n; i++) {
    if (m.part[i] !== CAT_PART.head) continue;
    const y = m.pos[i * 3 + 1] as number;
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return hi - lo;
}

/**
 * The neck's narrowest thickness in the side silhouette: slices across the line from the withers `w` to the skull pivot
 * `h` (both (y, z)), from 15% to 85% along it. Each slice takes the vertices (any part but ears, eyes and the collar)
 * within half a cell of the slice line and keeps the run that holds the line's own point (no gap wider than 2.5 cells),
 * so a chest or a leg further along the slice does not count. Returns the narrowest and where (0..1 along the line).
 */
export function neckNarrowest(m: AnatomyMesh, w: { y: number; z: number }, h: { y: number; z: number }): { thick: number; at: number } {
  const ay = h.y - w.y;
  const az = h.z - w.z;
  const len = Math.hypot(ay, az);
  if (len < 1e-6) return { thick: NaN, at: 0 };
  const uy = ay / len;
  const uz = az / len;
  // Across the neck: the axis turned a quarter (up when the neck runs forward).
  const ny = uz;
  const nz = -uy;
  const band = m.cell * 0.6;
  const gap = m.cell * 2.5;
  const n = m.pos.length / 3;
  let best = Infinity;
  let at = 0;
  for (let t = 0.15; t <= 0.851; t += 0.05) {
    const cy = w.y + ay * t;
    const cz = w.z + az * t;
    const s: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = m.part[i];
      if (p === CAT_PART.ear || p === CAT_PART.eye || p === CAT_PART.collar || p === CAT_PART.fur || p === CAT_PART.headFur) continue;
      const dy = (m.pos[i * 3 + 1] as number) - cy;
      const dz = (m.pos[i * 3 + 2] as number) - cz;
      if (Math.abs(dy * uy + dz * uz) > band) continue;
      s.push(dy * ny + dz * nz);
    }
    if (s.length < 2) continue;
    s.sort((a, b) => a - b);
    // Runs of close vertices; the one that holds the axis point (a slice whose point misses the body gives nothing).
    let th = NaN;
    let start = 0;
    for (let i = 1; i <= s.length; i++) {
      if (i < s.length && (s[i] as number) - (s[i - 1] as number) < gap) continue;
      const lo = s[start] as number;
      const hi = s[i - 1] as number;
      if (lo <= gap * 0.5 && hi >= -gap * 0.5) th = hi - lo;
      start = i;
    }
    if (!(th >= 0)) continue;
    if (th < best) {
      best = th;
      at = t;
    }
  }
  return { thick: best === Infinity ? NaN : best, at };
}

/** The neck's carriage: the angle of the line from the withers up to the skull pivot over the horizontal (deg, + up). */
export function neckAngle(w: { y: number; z: number }, h: { y: number; z: number }): number {
  return Math.atan2(h.y - w.y, h.z - w.z) * DEG;
}

/**
 * The trunk in the side view: the chest's lowest point (torso vertices from 30% of the trunk behind the shoulder joints
 * to 10% ahead), the belly under the loin (20% to 45% of the trunk ahead of the hip joints), the tuck between them, and
 * the croup (the top of the rump over the hip joints). Heights in metres.
 */
export function trunkOf(m: AnatomyMesh, shoulderZ: number, hipZ: number): { chestLow: number; loinLow: number; tuck: number; croup: number } {
  const L = shoulderZ - hipZ;
  const chestLow = lowIn(m, CAT_PART.torso, shoulderZ - 0.3 * L, shoulderZ + 0.1 * L);
  const loinLow = lowIn(m, CAT_PART.torso, hipZ + 0.2 * L, hipZ + 0.45 * L);
  let croup = -Infinity;
  for (const k of [2, 4, 8]) {
    const t = topIn(m, CAT_PART.torso, hipZ - m.cell * k, hipZ + m.cell * k, 0, m.cell * 1.5 * (k / 2));
    if (t.i >= 0) {
      croup = t.y;
      break;
    }
  }
  return { chestLow, loinLow, tuck: loinLow - chestLow, croup };
}

/**
 * Trunk length over the withers height's unit: from the most forward torso vertex at chest height (`front`, between the
 * chest's lowest point and half way to the withers) to the rearmost torso vertex at the rump (`rear`, above 40% of the withers).
 */
export function bodyLengthOf(m: AnatomyMesh, chestLow: number, withersY: number): number {
  const lo = chestLow + (withersY - chestLow) * 0.1;
  const hi = chestLow + (withersY - chestLow) * 0.55;
  let front = -Infinity;
  let rear = Infinity;
  for (let i = 0; i * 3 < m.pos.length; i++) {
    if (m.part[i] !== CAT_PART.torso) continue;
    const y = m.pos[i * 3 + 1] as number;
    const z = m.pos[i * 3 + 2] as number;
    if (y >= lo && y <= hi && z > front) front = z;
    if (y >= withersY * 0.4 && z < rear) rear = z;
  }
  return front - rear;
}

/** Interior angle at joint `b` between `a` and `c` (deg): the hock between the shin and the hind foot. */
export function jointAngle(a: AV3, b: AV3, c: AV3): number {
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const lu = Math.hypot(u[0] as number, u[1] as number, u[2] as number);
  const lv = Math.hypot(v[0] as number, v[1] as number, v[2] as number);
  if (lu < 1e-9 || lv < 1e-9) return NaN;
  const d = ((u[0] as number) * (v[0] as number) + (u[1] as number) * (v[1] as number) + (u[2] as number) * (v[2] as number)) / (lu * lv);
  return Math.acos(Math.max(-1, Math.min(1, d))) * DEG;
}

/**
 * The shoulder blades over the back line between them: with z from three cells behind the shoulder joints to their z
 * (as the withers), the top of the torso out to the side (|x| from 35% to 120% of the shoulder joints' x) against the
 * top on the midline (|x| up to 20%). `left` and `right` are each blade's top (for the walk's rise and fall).
 */
export function bladesOf(m: AnatomyMesh, shoulderZ: number, shoulderX: number): { rise: number; left: number; right: number; mid: number } {
  const z0 = shoulderZ - m.cell * 3;
  const mid = topIn(m, CAT_PART.torso, z0, shoulderZ, 0, Math.max(m.cell, shoulderX * 0.2)).y;
  let left = -Infinity;
  let right = -Infinity;
  const n = m.pos.length / 3;
  for (let i = 0; i < n; i++) {
    if (m.part[i] !== CAT_PART.torso) continue;
    const z = m.pos[i * 3 + 2] as number;
    if (z < z0 || z > shoulderZ) continue;
    const x = m.pos[i * 3] as number;
    const ax = Math.abs(x);
    if (ax < shoulderX * 0.35 || ax > shoulderX * 1.2) continue;
    const y = m.pos[i * 3 + 1] as number;
    if (x > 0) left = Math.max(left, y);
    else right = Math.max(right, y);
  }
  return { rise: Math.max(left, right) - mid, left, right, mid };
}

/** The head's bob over the withers' bob through a cycle (both vertical ranges). */
export function bobRatio(head: readonly number[], withers: readonly number[]): number {
  const w = rangeOf(withers);
  return w < 1e-6 ? (rangeOf(head) < 1e-6 ? 0 : Infinity) : rangeOf(head) / w;
}

/**
 * The spine's pitch through a cycle: `series[b][f]` is bone b's own pitch at frame f (rad). The summed pitch's range
 * (deg) and the largest share one bone takes of it (its own range over the summed range).
 */
export function pitchShare(series: readonly (readonly number[])[]): { range: number; maxShare: number; shares: number[] } {
  const frames = series[0]?.length ?? 0;
  const sum: number[] = [];
  for (let f = 0; f < frames; f++) sum.push(series.reduce((s, b) => s + (b[f] ?? 0), 0));
  const total = rangeOf(sum);
  const shares = series.map((b) => (total > 1e-9 ? rangeOf(b) / total : 0));
  return { range: total * DEG, maxShare: shares.length ? Math.max(...shares) : 0, shares };
}

/** How a head look spreads: each bone's yaw change (rad) for the look, the neck bones' share and the upper spine's. */
export function lookSpread(delta: Readonly<Record<string, number>>, neck: readonly string[], upper: readonly string[]): { neck: number; upper: number; total: number } {
  let total = 0;
  for (const v of Object.values(delta)) total += Math.abs(v);
  const sum = (names: readonly string[]): number => names.reduce((s, n) => s + Math.abs(delta[n] ?? 0), 0);
  return { neck: total > 1e-9 ? sum(neck) / total : 0, upper: total > 1e-9 ? sum(upper) / total : 0, total };
}

/**
 * P6-065: the almond opening on the eye lens (the eye shader's own maths, `CAT_EYE_OPENING_GLSL` in catModel.ts): `w`
 * half width, `top` and `bot` lid heights, `shear` lifting the outer corner (x is outward), `pow` the lid curves' power,
 * `lift` opens the eye past calm. Positive inside.
 */
export interface EyeRules {
  w: number;
  top: number;
  bot: number;
  shear: number;
  pow: number;
  lift: number;
}

export function eyeOpeningAt(ex: number, ey: number, r: EyeRules): number {
  const ay = ey - r.shear * ex;
  const u = Math.min(1, Math.max(0, 1 - (ex / r.w) * (ex / r.w)));
  const top = Math.min(0.97, r.top * r.lift) * Math.pow(u, (r.pow + 0.7) / 2);
  const bot = Math.min(0.97, r.bot * r.lift) * Math.pow(u, r.pow);
  return Math.min(top - ay, ay + bot, r.w - Math.abs(ex));
}

/** Where the eye shows: the front half of the lens, inside the almond opening. */
export function eyeShows(ex: number, ey: number, ez: number, r: EyeRules): boolean {
  if (ez < 0) return false;
  return eyeOpeningAt(ex, ey, r) > 0;
}

/**
 * The eye's opening from points that show (world positions with each one's outward coordinate `ex`): its width (extent
 * along `across`, a unit vector from the inner to the outer side) over its height (extent along `up`), and the tilt of the
 * line from the inner corner (the least `ex`) to the outer corner (the most), + when the outer corner is higher (deg).
 */
export function eyeOpening(pts: ReadonlyArray<{ p: AV3; ex: number }>, across: AV3, up: AV3): { aspect: number; width: number; height: number; tilt: number } {
  if (pts.length < 3) return { aspect: NaN, width: 0, height: 0, tilt: NaN };
  const dot = (a: AV3, b: AV3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let aLo = Infinity;
  let aHi = -Infinity;
  let uLo = Infinity;
  let uHi = -Infinity;
  let inner = pts[0] as { p: AV3; ex: number };
  let outer = inner;
  for (const q of pts) {
    const a = dot(q.p, across);
    const u = dot(q.p, up);
    aLo = Math.min(aLo, a);
    aHi = Math.max(aHi, a);
    uLo = Math.min(uLo, u);
    uHi = Math.max(uHi, u);
    if (q.ex < inner.ex) inner = q;
    if (q.ex > outer.ex) outer = q;
  }
  const width = aHi - aLo;
  const height = uHi - uLo;
  const dy = outer.p[1] - inner.p[1];
  const dh = Math.hypot(outer.p[0] - inner.p[0], outer.p[2] - inner.p[2]);
  return { aspect: height > 1e-9 ? width / height : NaN, width, height, tilt: Math.atan2(dy, dh) * DEG };
}

/**
 * How far the eye's front stands out of the fur round it: `ring` is the depth (along the eye's look axis, from its
 * centre, m) of each fur vertex in a ring just outside the eye; the median ring depth against the eye's front depth.
 */
export function eyeProud(front: number, ring: readonly number[]): number {
  if (!ring.length) return NaN;
  const s = [...ring].sort((a, b) => a - b);
  const med = s[Math.floor(s.length / 2)] as number;
  return front - med;
}

/** Width of the head across (x) among head vertices within a height band. */
export function headWidthIn(m: AnatomyMesh, y0: number, y1: number, withFur = false): number {
  let lo = Infinity;
  let hi = -Infinity;
  const n = m.pos.length / 3;
  for (let i = 0; i < n; i++) {
    if (m.part[i] !== CAT_PART.head && !(withFur && m.part[i] === CAT_PART.headFur)) continue;
    const y = m.pos[i * 3 + 1] as number;
    if (y < y0 || y > y1) continue;
    const x = m.pos[i * 3] as number;
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  }
  return hi > lo ? hi - lo : NaN;
}

/** A front paw's length (z) over its width (x): leg vertices of one side under `yTop`, forward of `zFrom`. */
export function pawAspect(m: AnatomyMesh, side: 1 | -1, yTop: number, zFrom: number): number {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  const n = m.pos.length / 3;
  for (let i = 0; i < n; i++) {
    if (m.part[i] !== CAT_PART.leg) continue;
    const x = m.pos[i * 3] as number;
    if (x * side <= 0) continue;
    const y = m.pos[i * 3 + 1] as number;
    const z = m.pos[i * 3 + 2] as number;
    if (y > yTop || z < zFrom) continue;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return x1 > x0 ? (z1 - z0) / (x1 - x0) : NaN;
}

/** Longest stretch of a triangle edge against its rest length over a mesh (`rest` and `posed` world positions). */
export function maxEdgeStretch(rest: Float32Array, posed: Float32Array, index: ArrayLike<number>, count = index.length): number {
  let worst = 1;
  const len = (P: Float32Array, a: number, b: number): number => Math.hypot((P[a * 3] as number) - (P[b * 3] as number), (P[a * 3 + 1] as number) - (P[b * 3 + 1] as number), (P[a * 3 + 2] as number) - (P[b * 3 + 2] as number));
  for (let t = 0; t + 2 < count; t += 3) {
    const a = index[t] as number;
    const b = index[t + 1] as number;
    const c = index[t + 2] as number;
    for (const [i, j] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const r = len(rest, i, j);
      if (r < 1e-5) continue;
      worst = Math.max(worst, len(posed, i, j) / r);
    }
  }
  return r4(worst);
}
