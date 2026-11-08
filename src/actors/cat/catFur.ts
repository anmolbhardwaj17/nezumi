import { LOAF_RIG, rigBone, type CatRigDef } from './catRig';
import type { CatLookDef } from './catLook';

/**
 * P6-077: the coat of a standing cat as real geometry. Each lock is a small closed blade (a three sided section, a root ring,
 * a middle ring and a point: 7 vertices, 9 triangles) grown from one vertex of the body mesh, inside the fur group (no new
 * draw call, no alpha, no sorting). A lock copies that vertex's skin, colour, pattern shares and breath, so it rides the
 * bones and the stripes run on. Thin locks need no SDF cell: the body grid only carries the surface under them.
 *
 * Where a lock grows, how long and which way it lies is a zone of the body (`zoneAt`): short and flat on the face, points of
 * fur round the cheeks, a thick ruff on the neck and chest, a belly fringe, thigh feathers, a plume on the tail. Roots are
 * drawn by weighted sampling up to `maxLocks`, so the triangle budget holds. Deterministic: the worker builds the same arrays.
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
  maxLocks: number;
}

export const FUR_LOCK = { verts: 7, tris: 9 } as const;

interface Zone {
  len: number;
  wid: number;
  lift: number;
  droop: number;
  flow: V;
  weight: number;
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

function headZone(rig: CatRigDef, p: RV): Zone | null {
  const hs = rig.head.scale;
  const hp = rig.head.pivot;
  const q: V = [LOAF_HEAD[0] + (p[0] - hp[0]) / hs, LOAF_HEAD[1] + (p[1] - hp[1]) / hs, LOAF_HEAD[2] + (p[2] - hp[2]) / hs];
  // The muzzle, pads, nose and chin stay clean: the whiskers grow there.
  if (Math.hypot(q[0] - MUZZLE[0], q[1] - MUZZLE[1], q[2] - MUZZLE[2]) < 0.033) return null;
  const ax = Math.abs(q[0]);
  const sx = q[0] < 0 ? -1 : 1;
  const cheek = smooth(0.03, 0.05, ax) * smooth(0.18, 0.155, q[1]) * smooth(0.15, 0.185, q[2]);
  const crown = smooth(0.195, 0.222, q[1]);
  const back = smooth(0.185, 0.155, q[2]);
  const under = smooth(0.145, 0.128, q[1]);
  const f = norm(sub(q, NOSE));
  const flow: V = norm([f[0] + sx * cheek * 0.7, f[1] * (1 - cheek) + 0.12 * crown - 1.15 * cheek - 0.5 * under, f[2] - 0.35 * cheek - 0.5 * back]);
  const len = (0.011 + 0.004 * crown + 0.012 * back + 0.008 * under + 0.017 * cheek) * hs;
  return { len, wid: Math.max(0.0038, Math.min(0.0098, len * 0.36)), lift: 0.16 + 0.28 * cheek + 0.1 * back, droop: 0.08 + 0.14 * cheek, flow, weight: 3.6 + 3.4 * cheek + back };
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
  const belly = smooth(-0.1, -0.6, n[1]) * (1 - chest);
  // Faces turned right down lie flat along the body: a cat on its belly must not push its coat through the floor. The fringe that shows hangs from the flank's low edge.
  const under = smooth(-0.25, -0.7, n[1]);
  const flank = smooth(0.55, 0.1, Math.abs(n[1]));
  const rump = smooth(hips[2] + 0.02, hips[2] - 0.05, p[2]);
  // What he sits on: the low rump lies flat too, or a seated cat pushes it through the floor.
  const seat = rump * smooth(0.15, -0.15, n[1]);
  const flow: V = norm([
    sx * (0.32 * rump + 0.18 * chest) + rad[0] * 0.55 * neck,
    -0.1 - 0.42 * flank - 0.95 * belly - 0.5 * rump - 1.05 * chest + (-axis[1] * 0.9 + rad[1] * 0.5) * neck,
    -1 * (1 - neck) * (1 - chest) * (1 - 0.55 * belly) + 0.28 * chest + (-axis[2] * 0.9 + rad[2] * 0.5) * neck,
  ]);
  const len = 0.021 + 0.007 * flank + 0.009 * rump + 0.022 * belly + 0.009 * chest + 0.009 * neck;
  return { len, wid: Math.max(0.0058, Math.min(0.0098, len * 0.38)), lift: (0.34 + 0.1 * neck - 0.1 * belly) * (1 - 0.85 * Math.max(under, seat)), droop: (0.22 + 0.16 * belly + 0.12 * chest) * (1 - Math.max(under, seat)), flow: under > 0.5 || seat > 0.5 ? norm([flow[0] * 0.2, 0, -1]) : flow, weight: (1 + 1 * neck + 1.1 * chest + 0.6 * belly + 0.3 * rump) * (1 - 0.6 * under) };
}

function legZone(rig: CatRigDef, p: RV, n: RV): Zone | null {
  if (p[1] < 0.036 || n[1] < -0.35) return null;
  const front = p[2] > (rigBone(rig, 'spine4').head[2] + rigBone(rig, 'hips').head[2]) / 2;
  const knee = rigBone(rig, front ? 'elbowL' : 'kneeL').head[1];
  const up = smooth(knee * 0.42, knee * 1.25, p[1]);
  const behind = front ? 0 : smooth(rigBone(rig, 'thighL').head[2] + 0.01, rigBone(rig, 'thighL').head[2] - 0.05, p[2]);
  const len = 0.012 + 0.016 * up + 0.012 * behind * up;
  return { len, wid: Math.max(0.0036, Math.min(0.0105, len * 0.42)), lift: (0.08 + 0.24 * up) * (1 - 0.85 * behind), droop: (0.03 + 0.11 * up) * (1 - behind), flow: norm([p[0] < 0 ? -0.12 : 0.12, -1, -0.22 - 0.4 * behind]), weight: 0.45 + 1.2 * up };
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
  const len = 0.016 + 0.014 * smooth(0.1, 0.8, u);
  return { len, wid: Math.max(0.006, Math.min(0.0135, len * 0.42)), lift: 0.4, droop: 0.04, flow: norm([dir[0] * 0.75 + rad[0] * 0.75, dir[1] * 0.75 + rad[1] * 0.75, dir[2] * 0.75 + rad[2] * 0.75]), weight: 3.2 };
}

/** Over the opening of a lens? `a` across, `b` up, in lens radii: locks may lie over the lens's lid part, never the almond. */
function overEye(frame: FurFrame, p: RV): boolean {
  for (const e of frame.eyes) {
    const d = sub(p, e.center);
    const a = dot(d, e.axes[0]) / e.r[0];
    const b = dot(d, e.axes[1]) / e.r[1];
    if ((a * a) / 0.98 + (b * b) / 0.6 < 1.05) return true;
  }
  return false;
}

/** Grows the coat into `out` from the first `frame.count` vertices of `src`; returns the number of locks. */
export function addCatFur(out: FurPiece, src: FurPiece, L: CatLookDef, frame: FurFrame): number {
  const def = L.fur;
  if (!def) return 0;
  const rig = L.rig;
  const R = rng(0x5e11 + L.id.length * 131);
  const picks: Array<{ v: number; z: Zone; score: number }> = [];
  for (let v = 0; v < frame.count; v++) {
    const p: V = [src.pos[v * 3] as number, src.pos[v * 3 + 1] as number, src.pos[v * 3 + 2] as number];
    const n: V = [src.nor[v * 3] as number, src.nor[v * 3 + 1] as number, src.nor[v * 3 + 2] as number];
    const shares = [src.tabby[v * 5] as number, src.tabby[v * 5 + 1] as number, src.tabby[v * 5 + 2] as number, src.tabby[v * 5 + 3] as number];
    let part = 0;
    for (let k = 1; k < 4; k++) if ((shares[k] as number) > (shares[part] as number)) part = k;
    const z = part === 0 ? bodyZone(rig, p, n) : part === 1 ? tailZone(p, n, frame.tail) : part === 2 ? legZone(rig, p, n) : headZone(rig, p);
    if (!z) continue;
    picks.push({ v, z, score: Math.pow(R(), 1 / z.weight) });
  }
  picks.sort((a, b) => b.score - a.score || a.v - b.v);
  let made = 0;
  for (const { v, z } of picks) {
    if (made >= frame.maxLocks) break;
    const jitter = R();
    const len = z.len * def.len * (0.74 + 0.5 * jitter);
    const wid = z.wid * def.width * (0.85 + 0.3 * R());
    if (growLock(out, src, v, z, len, wid, frame, 0.94 + 0.08 * R())) made++;
  }
  return made;
}

function growLock(out: FurPiece, src: FurPiece, v: number, z: Zone, len0: number, wid: number, frame: FurFrame, shade: number): boolean {
  const p: V = [src.pos[v * 3] as number, src.pos[v * 3 + 1] as number, src.pos[v * 3 + 2] as number];
  const n: V = norm([src.nor[v * 3] as number, src.nor[v * 3 + 1] as number, src.nor[v * 3 + 2] as number]);
  const fn = dot(z.flow, n);
  const tan = norm([z.flow[0] - n[0] * fn, z.flow[1] - n[1] * fn, z.flow[2] - n[2] * fn]);
  const bi = norm(cross(n, tan));
  let len = len0;
  const at = (t: number, l: number): V => {
    const up = l * z.lift * (1 - (1 - t) * (1 - t));
    const dr = l * z.droop * t * t;
    return [p[0] - n[0] * 0.001 + tan[0] * l * t + n[0] * up, p[1] - n[1] * 0.001 + tan[1] * l * t + n[1] * up - dr, p[2] - n[2] * 0.001 + tan[2] * l * t + n[2] * up];
  };
  // The eyes stay open and the collar stays in sight: a lock that would reach them is cut short, or not grown.
  for (let tries = 0; tries < 4; tries++) {
    const tip = at(1, len);
    const mid = at(0.55, len);
    let bad = overEye(frame, tip) || overEye(frame, mid) || overEye(frame, p);
    if (frame.collar && !bad) {
      const a0 = dot(sub(p, frame.collar.c), frame.collar.axis);
      const a1 = dot(sub(tip, frame.collar.c), frame.collar.axis);
      const h = frame.collar.half;
      if (Math.abs(a0) < h) return false;
      if ((a0 > 0 && a1 < h) || (a0 < 0 && a1 > -h)) bad = true;
    }
    if (!bad) break;
    if (tries === 3) return false;
    len *= 0.62;
  }
  const base = out.pos.length / 3;
  const ring = (P: V, w: number, tone: number): void => {
    pushVert(out, src, v, [P[0] - bi[0] * w, P[1] - bi[1] * w, P[2] - bi[2] * w], norm([n[0] * 0.75 - bi[0] * 0.55, n[1] * 0.75 - bi[1] * 0.55, n[2] * 0.75 - bi[2] * 0.55]), tone * shade, p);
    pushVert(out, src, v, [P[0] + n[0] * w * 0.55, P[1] + n[1] * w * 0.55, P[2] + n[2] * w * 0.55], n, Math.min(1, tone * 1.06) * shade, p);
    pushVert(out, src, v, [P[0] + bi[0] * w, P[1] + bi[1] * w, P[2] + bi[2] * w], norm([n[0] * 0.75 + bi[0] * 0.55, n[1] * 0.75 + bi[1] * 0.55, n[2] * 0.75 + bi[2] * 0.55]), tone * shade, p);
  };
  // Dark at the root, so a coat of locks reads as strokes of fur on white, as the art draws it.
  ring(at(0, len), wid, 0.82);
  ring(at(0.52, len), wid * 0.74, 0.95);
  pushVert(out, src, v, at(1, len), n, shade, p);
  // Sides in the order that faces out: a to top, top to c, c to a.
  const sides: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [1, 2],
    [2, 0],
  ];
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
