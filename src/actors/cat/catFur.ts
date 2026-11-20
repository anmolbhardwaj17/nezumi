import { LOAF_RIG, rigBone, type CatRigDef } from './catRig';
import type { CatLookDef } from './catLook';

/**
 * P6-077: the coat of a standing cat as real geometry. Each lock is a small thin closed blade grown from one vertex of the
 * body mesh, inside the fur group (no new draw call, no alpha, no sorting). A long lock has a root ring, a middle ring and a
 * point (7 vertices, 9 triangles); a short one a root ring and a point (4 vertices, 3 triangles). A lock copies that
 * vertex's skin, colour, pattern shares and breath, so it rides the bones and the stripes run on.
 *
 * Round 2: a lock is shaded with the surface normal of its root and its root takes the body's own colour, so a lock inside
 * the outline melts into the coat as a faint streak and only the outline breaks up into hair. Where a lock grows, how long
 * and which way it lies is a zone of the body: thin and flat on the face, points of fur round the cheeks, a full ruff on the
 * neck, a soft bib with a rounded hem, thigh feathers, a bob on the tail. A low frequency noise groups lengths into soft
 * tufts. Roots are drawn by weighted sampling up to `maxTris`, so the triangle budget holds. Deterministic: the worker
 * builds the same arrays.
 */
type V = [number, number, number];
type RV = readonly [number, number, number];

export interface FurPiece {
  pos: number[];
  nor: number[];
  col: number[];
  tabby: number[];
  breath: number[];
  eye: number[];
  surf: number[];
  pat: number[];
  si: number[];
  sw: number[];
  idx: number[];
}

export interface FurFrame {
  /** Eye lenses (cat space): no lock may lie over them. */
  eyes: ReadonlyArray<{ center: RV; r: RV; axes: readonly [RV, RV, RV] }>;
  /** The collar band: locks stop at its edges so it stays in sight. */
  collar: { c: RV; axis: RV; half: number } | null;
  /** Tail joints, base to tip. */
  tail: readonly RV[];
  /** Body vertices to grow from: the first `count` of the source piece. */
  count: number;
  /** Triangles the locks may use. */
  maxTris: number;
}

/** Long lock and short lock (under `FUR_SHORT` m): vertices and triangles. */
export const FUR_LOCK = { verts: 7, tris: 9, shortVerts: 4, shortTris: 3 } as const;
const FUR_SHORT = 0.016;

interface Zone {
  len: number;
  wid: number;
  lift: number;
  droop: number;
  flow: V;
  weight: number;
  /** The lowest height (rig space, m) a tip may reach: the bib's soft hem. */
  hem?: number;
  /** Tufts on faces turned down (under the jaw, the bib) take this much of an up normal, so they stay pale, not grey. */
  up?: number;
  /** P7-166: no lock grows here (the muzzle and chin); the coat only takes the `up` lift. */
  bare?: boolean;
}

const LOAF_HEAD = LOAF_RIG.head.pivot;
const NOSE: RV = [0, 0.1615, 0.2585];
const MUZZLE: RV = [0, 0.15, 0.242];

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dot = (a: RV, b: RV): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: RV): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: RV, b: RV): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: RV, b: RV): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function headZone(rig: CatRigDef, p: RV, n: RV, fluff: number): Zone | null {
  const hs = rig.head.scale;
  const hp = rig.head.pivot;
  const q: V = [LOAF_HEAD[0] + (p[0] - hp[0]) / hs, LOAF_HEAD[1] + (p[1] - hp[1]) / hs, LOAF_HEAD[2] + (p[2] - hp[2]) / hs];
  // P7-166: the jaw and chin turned down: lifted like the tufts under them, or they read as a grey beard under the whiskers.
  const jaw = smooth(0.168, 0.138, q[1]) * smooth(0.15, -0.45, n[1]);
  // The muzzle, pads, nose and chin stay clean: the whiskers grow there.
  if (Math.hypot(q[0] - MUZZLE[0], q[1] - MUZZLE[1], q[2] - MUZZLE[2]) < 0.033) return jaw > 0.01 ? { len: 0, wid: 0, lift: 0, droop: 0, flow: [0, 0, 1], weight: 1, up: 0.9 * jaw, bare: true } : null;
  const ax = Math.abs(q[0]);
  const sx = q[0] < 0 ? -1 : 1;
  const cheek = smooth(0.03, 0.05, ax) * smooth(0.18, 0.155, q[1]) * smooth(0.15, 0.185, q[2]);
  const crown = smooth(0.195, 0.222, q[1]);
  // P7-166: the top of the head (forehead back over the crown) wears short soft fur, not a bald dome. `tl` groups it into
  // tufts of a few locks, so the outline along the top breaks up while the forehead in front stays a fine streaked coat.
  const top = smooth(0.186, 0.214, q[1]);
  const tl = tuft(q, 0.011, 23);
  const back = smooth(0.185, 0.155, q[2]);
  const under = smooth(0.145, 0.128, q[1]);
  const f = norm(sub(q, NOSE));
  const flow: V = norm([f[0] + sx * cheek * 0.7 + 0.3 * top * (q[0] / 0.07), f[1] * (1 - cheek) + 0.12 * crown - 1.15 * cheek - 0.5 * under, f[2] - 0.35 * cheek - 0.5 * back - 0.45 * top]);
  // Thin and flat on the face: inside the outline a lock must read as a streak in the coat. Tufts at the cheek points, over the crown, the back of the head and under the jaw (the ruff starts there).
  const len = (0.0075 + 0.014 * back + 0.008 * under + 0.015 * cheek * fluff + top * (0.005 + 0.011 * tl) * fluff) * hs;
  return {
    len,
    wid: Math.max(0.0015, Math.min(0.004, len * 0.2)),
    lift: 0.05 + 0.32 * cheek + 0.2 * back + 0.2 * under + top * (0.12 + 0.3 * tl),
    droop: 0.04 + 0.14 * cheek + 0.04 * top,
    flow,
    weight: 1.6 + 5 * cheek + 2 * back + 2.4 * under + 3.2 * top * fluff,
    up: 0.9 * Math.max(cheek, under, jaw),
  };
}

function bodyZone(rig: CatRigDef, p: RV, n: RV): Zone {
  const withers = rigBone(rig, 'spine4').head;
  const hips = rigBone(rig, 'hips').head;
  const nk = rigBone(rig, 'neck1').head;
  const hd = rigBone(rig, 'head').head;
  const axisRaw = sub(hd, nk);
  const nl = Math.hypot(axisRaw[0], axisRaw[1], axisRaw[2]);
  const axis = norm(axisRaw);
  const rel = sub(p, nk);
  const t = dot(rel, axis) / nl;
  const onAxis: V = [nk[0] + axis[0] * t * nl, nk[1] + axis[1] * t * nl, nk[2] + axis[2] * t * nl];
  const rad = norm(sub(p, onAxis));
  const sx = p[0] < 0 ? -1 : 1;
  const neck = smooth(-0.12, 0.12, t);
  const chest = smooth(withers[2] - 0.015, withers[2] + 0.05, p[2]) * smooth(withers[1] + 0.005, withers[1] - 0.06, p[1]) * (1 - 0.4 * neck);
  // P6-077 round 3: the throat under the neck is a short dense bib too: the ruff's length is on the top and sides of the neck.
  const throat = neck * smooth(0.25, -0.65, rad[1]);
  const belly = smooth(-0.1, -0.6, n[1]) * (1 - chest);
  // Faces turned right down lie flat along the body: a cat on its belly must not push its coat through the floor. The fringe that shows hangs from the flank's low edge.
  const under = smooth(-0.25, -0.7, n[1]);
  const flank = smooth(0.55, 0.1, Math.abs(n[1]));
  const rump = smooth(hips[2] + 0.02, hips[2] - 0.05, p[2]);
  // What he sits on: the low rump lies flat too, or a seated cat pushes it through the floor.
  const seat = rump * smooth(0.15, -0.15, n[1]);
  const flow: V = norm([
    sx * (0.32 * rump + 0.32 * chest) + rad[0] * 0.85 * neck,
    -0.1 - 0.42 * flank - 0.95 * belly - 0.5 * rump - 1.05 * chest + (-axis[1] * 0.55 + rad[1] * 0.85) * neck,
    -1 * (1 - neck) * (1 - chest) * (1 - 0.55 * belly) + 0.28 * chest + (-axis[2] * 0.55 + rad[2] * 0.85) * neck,
  ]);
  // The bib's hair shortens toward its hem, so the front ends soft instead of in a cut fringe.
  const bibTaper = 1 - chest * (0.5 - 0.5 * smooth(withers[1] - 0.12, withers[1] - 0.02, p[1]));
  const len = (0.016 + 0.004 * flank + 0.006 * rump + 0.009 * belly + 0.002 * chest + 0.02 * neck * (1 - 0.8 * throat)) * bibTaper * (1 + chest * (tuft(p, 0.012, 7) - 0.5) * 0.3);
  const flat = Math.max(under, seat);
  const zone: Zone = {
    len,
    wid: Math.max(0.0022 + 0.0016 * chest, Math.min(0.0046 + 0.0008 * chest, len * 0.15)),
    lift: (0.2 + 0.34 * neck + 0.01 * chest - 0.06 * belly) * (1 - 0.85 * flat),
    droop: (0.12 + 0.1 * belly + 0.02 * chest) * (1 - flat),
    flow: under > 0.5 || seat > 0.5 ? norm([flow[0] * 0.2, 0, -1]) : flow,
    weight: (1.5 + 3 * neck + 3 * throat + 4 * chest + 0.4 * belly + 1.2 * rump) * (1 - 0.6 * under),
    up: 0.7 * Math.max(neck, chest),
  };
  // The bib ends in a soft hem at the bottom of the chest, not a skirt of points.
  if (chest > 0.15) zone.hem = withers[1] - 0.115 + 0.007 * tuft(p, 0.028, 11);
  return zone;
}

function legZone(rig: CatRigDef, p: RV, n: RV): Zone | null {
  if (p[1] < 0.03 || n[1] < -0.35) return null;
  const front = p[2] > (rigBone(rig, 'spine4').head[2] + rigBone(rig, 'hips').head[2]) / 2;
  const knee = rigBone(rig, front ? 'elbowL' : 'kneeL').head[1];
  const up = smooth(knee * 0.42, knee * 1.25, p[1]);
  const behind = front ? 0 : smooth(rigBone(rig, 'thighL').head[2] + 0.01, rigBone(rig, 'thighL').head[2] - 0.05, p[2]);
  const len = 0.009 + 0.008 * up + 0.012 * behind * up;
  return { len, wid: Math.max(0.0018, Math.min(0.0042, len * 0.2)), lift: (0.08 + 0.22 * up) * (1 - 0.85 * behind), droop: (0.03 + 0.08 * up) * (1 - behind), flow: norm([p[0] < 0 ? -0.12 : 0.12, -1, -0.22 - 0.4 * behind]), weight: 1 + 1.8 * up + 1.5 * behind };
}

function tailZone(p: RV, n: RV, J: readonly RV[]): Zone | null {
  if (n[1] < -0.45) return null;
  let best = Infinity;
  let u = 0;
  let dir: V = [0, 0, -1];
  let at: V = [p[0], p[1], p[2]];
  let total = 0;
  for (let i = 0; i + 1 < J.length; i++) total += Math.hypot(...sub(J[i + 1] as RV, J[i] as RV));
  let run = 0;
  for (let i = 0; i + 1 < J.length; i++) {
    const a = J[i] as RV;
    const d = sub(J[i + 1] as RV, a);
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    const k = Math.min(1, Math.max(0, dot(sub(p, a), d) / (l * l)));
    const c: V = [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
    const e = Math.hypot(...sub(p, c));
    if (e < best) {
      best = e;
      u = (run + l * k) / (total || 1);
      dir = norm(d);
      at = c;
    }
    run += l;
  }
  const rad = norm(sub(p, at));
  // A bob (a short tail) is a full puff on a slim visible root; a long tail stays a furry tube.
  const bob = total < 0.12;
  const plume = bob ? smooth(0.25, 0.62, u) : smooth(0.1, 0.8, u);
  const len = bob ? 0.007 + 0.015 * plume : 0.012 + 0.012 * plume;
  const out = bob ? 0.2 + 0.55 * plume : 0.6;
  return { len, wid: Math.max(0.002, Math.min(0.0042, len * 0.18)), lift: bob ? 0.2 + 0.25 * plume : 0.32, droop: 0.02, flow: norm([dir[0] * 0.75 + rad[0] * out, dir[1] * 0.75 + rad[1] * out, dir[2] * 0.75 + rad[2] * out]), weight: bob ? 2 + 5 * plume : 3 };
}

/** Smooth value noise in 0..1 with cells of `size` m: groups the locks' lengths into soft tufts. */
function tuft(p: RV, size: number, seed: number): number {
  const hash = (i: number, j: number, k: number): number => {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 2147483647) + seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const x = p[0] / size;
  const y = p[1] / size;
  const z = p[2] / size;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const f = (t: number): number => t * t * (3 - 2 * t);
  const u = f(x - i);
  const v = f(y - j);
  const w = f(z - k);
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  return lerp(
    lerp(lerp(hash(i, j, k), hash(i + 1, j, k), u), lerp(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
    lerp(lerp(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), lerp(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v),
    w,
  );
}

/** Over the opening of a lens? `a` across, `b` up, in lens radii: locks may lie over the lens's lid part, never the almond. */
function overEye(frame: FurFrame, p: RV): boolean {
  for (const e of frame.eyes) {
    const d = sub(p, e.center);
    const a = dot(d, e.axes[0]) / e.r[0];
    const b = dot(d, e.axes[1]) / e.r[1];
    if ((a * a) / 0.98 + (b * b) / 0.72 < 1.05) return true;
  }
  return false;
}

/** 1 on the socket round a lens (within 1.25 lens radii), 0 from 2.1 radii out: how much of the dent's shade to lift. */
function socketShade(frame: FurFrame, p: RV): number {
  let best = 0;
  for (const e of frame.eyes) {
    const d = sub(p, e.center);
    const a = dot(d, e.axes[0]) / e.r[0];
    const b = dot(d, e.axes[1]) / e.r[1];
    best = Math.max(best, smooth(2.1, 1.25, Math.hypot(a, b)));
  }
  return best;
}

/** Grows the coat into `out` from the first `frame.count` vertices of `src`; returns the number of locks. */
export function addCatFur(out: FurPiece, src: FurPiece, L: CatLookDef, frame: FurFrame): number {
  const def = L.fur;
  if (!def) return 0;
  const rig = L.rig;
  const R = rng(0x5e11 + L.id.length * 131);
  const picks: Array<{ v: number; z: Zone; score: number }> = [];
  // P7-166: the coat under the locks takes their lifted normal too, or it shows between them as grey blotches.
  const lifts: Array<[number, number]> = [];
  for (let v = 0; v < frame.count; v++) {
    const p: V = [src.pos[v * 3] as number, src.pos[v * 3 + 1] as number, src.pos[v * 3 + 2] as number];
    const n: V = [src.nor[v * 3] as number, src.nor[v * 3 + 1] as number, src.nor[v * 3 + 2] as number];
    const shares = [src.tabby[v * 5] as number, src.tabby[v * 5 + 1] as number, src.tabby[v * 5 + 2] as number, src.tabby[v * 5 + 3] as number];
    let part = 0;
    for (let k = 1; k < 4; k++) if ((shares[k] as number) > (shares[part] as number)) part = k;
    const z = part === 0 ? bodyZone(rig, p, n) : part === 1 ? tailZone(p, n, frame.tail) : part === 2 ? legZone(rig, p, n) : headZone(rig, p, n, def.crown ?? 1);
    // P7-166: the socket wall over and round each eye faces down into the dent: lifted too, or it reads as a grey ring.
    const sock = part === 3 ? socketShade(frame, p) * smooth(0.5, -0.2, n[1]) : 0;
    const up = Math.max(z?.up ?? 0, 0.75 * sock);
    if (up > 0) lifts.push([v, up]);
    if (!z) continue;
    if (z.bare) continue;
    picks.push({ v, z, score: Math.pow(R(), 1 / z.weight) });
  }
  picks.sort((a, b) => b.score - a.score || a.v - b.v);
  let made = 0;
  let tris = 0;
  for (const { v, z } of picks) {
    if (tris + FUR_LOCK.tris > frame.maxTris) break;
    const p: V = [src.pos[v * 3] as number, src.pos[v * 3 + 1] as number, src.pos[v * 3 + 2] as number];
    // Lengths come in soft tufts (a low frequency noise) with a little of each lock's own.
    const len = z.len * def.len * (0.68 + 0.5 * tuft(p, 0.022, 3) + 0.22 * R());
    const wid = z.wid * def.width * (0.8 + 0.4 * R());
    const before = out.idx.length;
    if (growLock(out, src, v, z, len, wid, frame, 0.985 + 0.05 * R(), R)) {
      made++;
      tris += (out.idx.length - before) / 3;
    }
  }
  // After the locks grew (they lie along the plain normal): the same lift as a lock's `m` in `growLock`.
  for (const [v, up] of lifts) {
    const n = norm([src.nor[v * 3] as number, src.nor[v * 3 + 1] as number, src.nor[v * 3 + 2] as number]);
    const m = norm([n[0], n[1] + up * Math.max(0, 1 - n[1]) * 0.7, n[2]]);
    src.nor[v * 3] = m[0];
    src.nor[v * 3 + 1] = m[1];
    src.nor[v * 3 + 2] = m[2];
  }
  return made;
}

function growLock(out: FurPiece, src: FurPiece, v: number, z: Zone, len0: number, wid: number, frame: FurFrame, shade: number, R: () => number): boolean {
  const p: V = [src.pos[v * 3] as number, src.pos[v * 3 + 1] as number, src.pos[v * 3 + 2] as number];
  const n: V = norm([src.nor[v * 3] as number, src.nor[v * 3 + 1] as number, src.nor[v * 3 + 2] as number]);
  // Each hair lies a little off the zone's flow, so a coat never reads as rows.
  const flow = norm([z.flow[0] + (R() - 0.5) * 0.34, z.flow[1] + (R() - 0.5) * 0.34, z.flow[2] + (R() - 0.5) * 0.34]);
  const fn = dot(flow, n);
  const tan = norm([flow[0] - n[0] * fn, flow[1] - n[1] * fn, flow[2] - n[2] * fn]);
  const bi = norm(cross(n, tan));
  let len = len0;
  const at = (t: number, l: number): V => {
    const up = l * z.lift * (1 - (1 - t) * (1 - t));
    const dr = l * z.droop * t * t;
    return [p[0] - n[0] * 0.001 + tan[0] * l * t + n[0] * up, p[1] - n[1] * 0.001 + tan[1] * l * t + n[1] * up - dr, p[2] - n[2] * 0.001 + tan[2] * l * t + n[2] * up];
  };
  // The eyes stay open and the collar stays in sight: a lock that would reach them is cut short, or not grown.
  for (let tries = 0; tries < 4; tries++) {
    let tip = at(1, len);
    if (z.hem !== undefined && tip[1] < z.hem) {
      const room = p[1] - z.hem;
      const drop = p[1] - tip[1];
      if (room <= 0.003) return false;
      len *= Math.min(1, room / drop);
      tip = at(1, len);
    }
    const mid = at(0.55, len);
    let bad = overEye(frame, tip) || overEye(frame, mid) || overEye(frame, p);
    if (frame.collar && !bad) {
      const a0 = dot(sub(p, frame.collar.c), frame.collar.axis);
      const a1 = dot(sub(tip, frame.collar.c), frame.collar.axis);
      const h = frame.collar.half;
      if (Math.abs(a0) < h) return false;
      // Locks above the collar may lie over its top edge (the ruff), the band stays in sight below that.
      if ((a0 > 0 && a1 < h * 0.3) || (a0 < 0 && a1 > -h)) bad = true;
    }
    if (!bad) break;
    if (tries === 3) return false;
    len *= 0.62;
  }
  const base = out.pos.length / 3;
  // Every vertex takes the root's normal (a tilt toward the side at the rim only), so a lock shades as the coat under it.
  // Lifted toward up where the coat turns down, or the tufts under the jaw and on the bib go grey.
  const m: V = z.up ? norm([n[0], n[1] + z.up * Math.max(0, 1 - n[1]) * 0.7, n[2]]) : n;
  const ring = (P: V, w: number, tone: number): void => {
    pushVert(out, src, v, [P[0] - bi[0] * w, P[1] - bi[1] * w, P[2] - bi[2] * w], norm([m[0] - bi[0] * 0.14, m[1] - bi[1] * 0.14, m[2] - bi[2] * 0.14]), tone * shade, p);
    pushVert(out, src, v, [P[0] + n[0] * w * 0.5, P[1] + n[1] * w * 0.5, P[2] + n[2] * w * 0.5], m, tone * shade, p);
    pushVert(out, src, v, [P[0] + bi[0] * w, P[1] + bi[1] * w, P[2] + bi[2] * w], norm([m[0] + bi[0] * 0.14, m[1] + bi[1] * 0.14, m[2] + bi[2] * 0.14]), tone * shade, p);
  };
  // The body's own colour at the root, a little lighter toward the tip: no dark seams between locks.
  const sides: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [1, 2],
    [2, 0],
  ];
  ring(at(0, len), wid, 1);
  if (len < FUR_SHORT) {
    pushVert(out, src, v, at(1, len), m, 1.04 * shade, p);
    for (const [a, b] of sides) out.idx.push(base + a, base + 3, base + b);
    return true;
  }
  ring(at(0.55, len), wid * 0.62, 1.02);
  pushVert(out, src, v, at(1, len), m, 1.05 * shade, p);
  // Sides in the order that faces out: a to top, top to c, c to a.
  for (const [a, b] of sides) {
    out.idx.push(base + a, base + 3 + a, base + b, base + b, base + 3 + a, base + 3 + b);
    out.idx.push(base + 3 + a, base + 6, base + 3 + b);
  }
  return true;
}

function pushVert(out: FurPiece, src: FurPiece, v: number, q: V, n: V, tone: number, root: V): void {
  out.pos.push(q[0], q[1], q[2]);
  out.nor.push(n[0], n[1], n[2]);
  out.col.push((src.col[v * 3] as number) * tone, (src.col[v * 3 + 1] as number) * tone, (src.col[v * 3 + 2] as number) * tone);
  for (let k = 0; k < 5; k++) out.tabby.push(src.tabby[v * 5 + k] as number);
  out.breath.push(src.breath[v] as number);
  // The offset from the root (the wet coat folds the locks back toward the body with it).
  out.eye.push(q[0] - root[0], q[1] - root[1], q[2] - root[2]);
  out.surf.push(0);
  if (src.pat.length) out.pat.push(src.pat[v * 3] as number, src.pat[v * 3 + 1] as number, src.pat[v * 3 + 2] as number);
  for (let k = 0; k < 4; k++) {
    out.si.push(src.si[v * 4 + k] as number);
    out.sw.push(src.sw[v * 4 + k] as number);
  }
}
