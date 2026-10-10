import * as THREE from 'three';
import { ellipsoid, polygonize, roundCone, smin, type Sdf, type V3 } from '../rat/sdf';
import { CAT_BONE_NAMES, CAT_TAIL, CAT_TAIL_BONES, catBone, catBoneIndex, tailJoint, type CatV3 } from './catRig';

/**
 * The alley cat's body (P2-023): the same signed distance field approach as the rat (`rat/sdf.ts`). A smooth union of
 * ellipsoids and round cones in the bind pose (the loaf crouch), meshed once with surface nets (normals from the field
 * gradient, so nothing is faceted), skinned by the primitive each vertex lies on (chains split by where the vertex sits
 * along them, neighbours blended by distance). Ears are thin cupped plates meshed on their own finer grid; the eyes are
 * almond ellipsoids with the iris and slit pupil drawn in the eye shader (`eyeLocal`). Pure: no GPU, cached per page.
 *
 * Draw calls: one skinned mesh with two groups (fur, eyes) plus the whiskers (one line mesh) = 3. Under 30k triangles.
 */

/** Cell size of the body grid (m). 5 mm keeps a 45 cm cat near 20k triangles with smooth gradient normals. */
export const CAT_CELL = 0.006;
/** Ears are 4 mm plates: their own grid. */
export const EAR_CELL = 0.0028;
export const CAT_TRIANGLE_BUDGET = 30000;

type Group = 'torso' | 'head' | 'tail' | 'legF' | 'legH' | 'ear';

interface Prim {
  f: Sdf;
  /** Smooth union radius with what came before. */
  k: number;
  group: Group;
  /** Single bone, or a chain the vertex is split along. */
  bone?: string;
  chain?: { joints: CatV3[]; bones: string[] };
  /** Colour region for this primitive. */
  tone?: 'muzzle' | 'nose' | 'chin' | 'paw';
}

const mirror = (v: CatV3): V3 => [-v[0], v[1], v[2]];

/** Torso chain: rump end, hips, spine1, spine2, neck, skull pivot (the segment between two joints belongs to the first's bone). */
const TORSO_CHAIN = {
  joints: [[0, 0.1, -0.215] as CatV3, catBone('hips').head, catBone('spine1').head, catBone('spine2').head, catBone('neck').head, catBone('head').head],
  bones: ['hips', 'hips', 'spine1', 'spine2', 'neck'],
};

function tailChain(): { joints: CatV3[]; bones: string[] } {
  const joints: CatV3[] = [];
  const bones: string[] = [];
  for (let i = 0; i <= CAT_TAIL_BONES; i++) joints.push(tailJoint(i));
  for (let i = 0; i < CAT_TAIL_BONES; i++) bones.push(`tail${i}`);
  return { joints, bones };
}

function legChains(s: 1 | -1): { front: { joints: CatV3[]; bones: string[] }; hind: { joints: CatV3[]; bones: string[] } } {
  const m = (v: CatV3): CatV3 => (s > 0 ? v : (mirror(v) as CatV3));
  const L = s > 0 ? 'L' : 'R';
  return {
    front: { joints: [catBone(`shoulder${L}`).head, catBone(`elbow${L}`).head, catBone(`wrist${L}`).head, m([0.042, 0.014, 0.165])], bones: [`shoulder${L}`, `elbow${L}`, `wrist${L}`] },
    hind: { joints: [catBone(`thigh${L}`).head, catBone(`knee${L}`).head, catBone(`hock${L}`).head, m([0.05, 0.014, -0.085])], bones: [`thigh${L}`, `knee${L}`, `hock${L}`] },
  };
}

/** The body primitives at bind (the loaf crouch), in the order they are smooth-unioned. */
export function catPrims(): Prim[] {
  const P: Prim[] = [];
  const torso = (c: V3, r: V3, k: number): void => void P.push({ f: ellipsoid(c, r), k, group: 'torso', chain: TORSO_CHAIN });
  // A heavy, rounded body: rump, belly, chest, and the neck ruff that carries the head.
  torso([0, 0.094, -0.128], [0.074, 0.07, 0.085], 0.04);
  torso([0, 0.092, -0.035], [0.071, 0.068, 0.1], 0.05);
  torso([0, 0.1, 0.055], [0.062, 0.072, 0.075], 0.05);
  torso([0, 0.128, 0.118], [0.045, 0.054, 0.05], 0.04);
  // Head: a round skull, full cheeks (the cat's wide face), a short muzzle with two whisker pads, a small chin and the nose.
  const head = (c: V3, r: V3, k: number, tone?: Prim['tone']): void => void P.push({ f: ellipsoid(c, r), k, group: 'head', bone: 'head', ...(tone ? { tone } : {}) });
  head([0, 0.177, 0.197], [0.054, 0.049, 0.05], 0.03);
  for (const s of [1, -1]) head([0.029 * s, 0.158, 0.212], [0.036, 0.031, 0.035], 0.025);
  head([0, 0.153, 0.241], [0.022, 0.017, 0.017], 0.012, 'muzzle');
  for (const s of [1, -1]) head([0.0115 * s, 0.1505, 0.2475], [0.0135, 0.0115, 0.0115], 0.008, 'muzzle');
  head([0, 0.1375, 0.234], [0.0145, 0.0095, 0.0135], 0.01, 'chin');
  head([0, 0.1615, 0.2585], [0.0075, 0.0055, 0.0055], 0.006, 'nose');
  // Legs: front upper arm, forearm and a round paw; hind haunch (the big thigh), shin and the long foot along the floor.
  for (const s of [1, -1] as const) {
    const ch = legChains(s);
    const m = (v: V3): V3 => (s > 0 ? v : mirror(v));
    P.push({ f: roundCone(m([0.04, 0.088, 0.07]), m([0.045, 0.034, 0.046]), 0.026, 0.019), k: 0.025, group: 'legF', chain: ch.front });
    P.push({ f: roundCone(m([0.045, 0.03, 0.046]), m([0.042, 0.018, 0.112]), 0.018, 0.016), k: 0.012, group: 'legF', chain: ch.front });
    P.push({ f: ellipsoid(m([0.042, 0.017, 0.136]), [0.019, 0.0145, 0.026]), k: 0.01, group: 'legF', chain: ch.front, tone: 'paw' });
    P.push({ f: ellipsoid(m([0.05, 0.067, -0.122]), [0.043, 0.056, 0.07]), k: 0.035, group: 'legH', chain: ch.hind });
    P.push({ f: roundCone(m([0.058, 0.045, -0.07]), m([0.052, 0.022, -0.18]), 0.017, 0.016), k: 0.015, group: 'legH', chain: ch.hind });
    P.push({ f: roundCone(m([0.052, 0.02, -0.182]), m([0.05, 0.016, -0.1]), 0.017, 0.016), k: 0.012, group: 'legH', chain: ch.hind });
    P.push({ f: ellipsoid(m([0.05, 0.016, -0.093]), [0.019, 0.0145, 0.024]), k: 0.01, group: 'legH', chain: ch.hind, tone: 'paw' });
  }
  // Tail: one tapered tube along its chain, fluffy at the root.
  const tc = tailChain();
  for (let i = 0; i < CAT_TAIL_BONES; i++) {
    const a = tailJoint(i);
    const b = tailJoint(i + 1);
    const ra = CAT_TAIL.rBase + (CAT_TAIL.rTip - CAT_TAIL.rBase) * (i / CAT_TAIL_BONES);
    const rb = CAT_TAIL.rBase + (CAT_TAIL.rTip - CAT_TAIL.rBase) * ((i + 1) / CAT_TAIL_BONES);
    P.push({ f: roundCone(a, b, ra, rb), k: i === 0 ? 0.03 : 0.004, group: 'tail', chain: tc });
  }
  return P;
}

const bodyField = (prims: readonly Prim[]): Sdf => {
  return (x, y, z) => {
    let d = Infinity;
    for (const p of prims) {
      const e = p.f(x, y, z);
      d = d === Infinity ? e : smin(d, e, p.k);
    }
    return d;
  };
};

// ---- Ears: a rounded triangle plate, cupped forward, thinner toward the tip, tilted out from the skull.

export const EAR = { width: 0.044, height: 0.045, sink: 0.014, cup: 0.011, thickBase: 0.0042, thickTip: 0.0024, round: 0.0045, tilt: 0.36, yaw: 0.32, lean: -0.12 } as const;

/** Ear frame: u across (toward the outside), v up the ear, w out of its front (the opening). */
export function earFrame(s: 1 | -1): { base: V3; u: V3; v: V3; w: V3 } {
  const base = catBone(s > 0 ? 'earL' : 'earR').head;
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(EAR.lean, s * EAR.yaw, -s * EAR.tilt, 'YXZ'));
  const u = new THREE.Vector3(s, 0, 0).applyMatrix4(m);
  const v = new THREE.Vector3(0, 1, 0).applyMatrix4(m);
  const w = new THREE.Vector3(0, 0, 1).applyMatrix4(m);
  return { base: [base[0], base[1], base[2]], u: [u.x, u.y, u.z], v: [v.x, v.y, v.z], w: [w.x, w.y, w.z] };
}

/** Signed distance to a 2D triangle (exact, Inigo Quilez). */
function sdTri(px: number, py: number, a: [number, number], b: [number, number], c: [number, number]): number {
  const e0 = [b[0] - a[0], b[1] - a[1]];
  const e1 = [c[0] - b[0], c[1] - b[1]];
  const e2 = [a[0] - c[0], a[1] - c[1]];
  const v0 = [px - a[0], py - a[1]];
  const v1 = [px - b[0], py - b[1]];
  const v2 = [px - c[0], py - c[1]];
  const proj = (v: number[], e: number[]): number[] => {
    const t = Math.min(1, Math.max(0, ((v[0] as number) * (e[0] as number) + (v[1] as number) * (e[1] as number)) / ((e[0] as number) ** 2 + (e[1] as number) ** 2)));
    return [(v[0] as number) - (e[0] as number) * t, (v[1] as number) - (e[1] as number) * t];
  };
  const pq0 = proj(v0, e0);
  const pq1 = proj(v1, e1);
  const pq2 = proj(v2, e2);
  const s = Math.sign((e0[0] as number) * (e2[1] as number) - (e0[1] as number) * (e2[0] as number));
  const d0 = [(pq0[0] as number) ** 2 + (pq0[1] as number) ** 2, s * ((v0[0] as number) * (e0[1] as number) - (v0[1] as number) * (e0[0] as number))];
  const d1 = [(pq1[0] as number) ** 2 + (pq1[1] as number) ** 2, s * ((v1[0] as number) * (e1[1] as number) - (v1[1] as number) * (e1[0] as number))];
  const d2 = [(pq2[0] as number) ** 2 + (pq2[1] as number) ** 2, s * ((v2[0] as number) * (e2[1] as number) - (v2[1] as number) * (e2[0] as number))];
  const dd = Math.min(d0[0] as number, d1[0] as number, d2[0] as number);
  const ss = Math.min(d0[1] as number, d1[1] as number, d2[1] as number);
  return -Math.sqrt(dd) * Math.sign(ss);
}

/** Ear field in its own frame: returns the distance, the 2D triangle distance (inner ear colouring) and the front side. */
function earLocal(u: number, v: number, w: number): { d: number; d2: number; front: number } {
  const hw = EAR.width / 2;
  const d2 = sdTri(u, v, [-hw, -EAR.sink], [hw, -EAR.sink], [hw * 0.18, EAR.height]) - EAR.round;
  const t = Math.min(1, Math.max(0, v / EAR.height));
  const half = EAR.thickBase + (EAR.thickTip - EAR.thickBase) * t;
  // The plate bends forward at its sides (a cup facing out the front).
  const w0 = EAR.cup * (u / hw) * (u / hw) * (0.4 + 0.6 * t);
  const dw = Math.abs(w - w0) - half;
  const outside = Math.hypot(Math.max(d2, 0), Math.max(dw, 0));
  return { d: outside + Math.min(Math.max(d2, dw), 0) - 0.0008, d2, front: w - w0 };
}

function earField(s: 1 | -1): { f: Sdf; local: (x: number, y: number, z: number) => { d2: number; front: number } } {
  const F = earFrame(s);
  const loc = (x: number, y: number, z: number): [number, number, number] => {
    const px = x - F.base[0];
    const py = y - F.base[1];
    const pz = z - F.base[2];
    return [px * F.u[0] + py * F.u[1] + pz * F.u[2], px * F.v[0] + py * F.v[1] + pz * F.v[2], px * F.w[0] + py * F.w[1] + pz * F.w[2]];
  };
  return {
    f: (x, y, z) => {
      const [u, v, w] = loc(x, y, z);
      return earLocal(u * s, v, w).d;
    },
    local: (x, y, z) => {
      const [u, v, w] = loc(x, y, z);
      const r = earLocal(u * s, v, w);
      return { d2: r.d2, front: r.front };
    },
  };
}

// ---- Eyes: almond ellipsoids set into the face so a few mm stand out.

export const EYE = { r: [0.0128, 0.0102, 0.0085] as V3, rings: 16, segs: 28, proud: 0.0034, slant: 0.2, out: 0.36, up: 0.06 } as const;

export interface CatEyeFrame {
  center: V3;
  /** Rows of the eye's rotation: right, up, forward (the way it looks). */
  axes: [V3, V3, V3];
}

function eyeFrame(s: 1 | -1, field: Sdf): CatEyeFrame {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-EYE.up, s * EYE.out, -s * EYE.slant, 'YXZ'));
  const ax = new THREE.Vector3(1, 0, 0).applyMatrix4(m);
  const ay = new THREE.Vector3(0, 1, 0).applyMatrix4(m);
  const az = new THREE.Vector3(0, 0, 1).applyMatrix4(m);
  const g = catBone(s > 0 ? 'eyeL' : 'eyeR').head;
  // March along the look direction until the eye's front stands `proud` out of the face.
  const c = new THREE.Vector3(g[0], g[1], g[2]);
  for (let i = 0; i < 60; i++) {
    const front = c.clone().addScaledVector(az, EYE.r[2]);
    const d = field(front.x, front.y, front.z);
    const err = d - EYE.proud;
    if (Math.abs(err) < 2e-4) break;
    c.addScaledVector(az, -err * 0.8);
  }
  return { center: [c.x, c.y, c.z], axes: [[ax.x, ax.y, ax.z], [ay.x, ay.y, ay.z], [az.x, az.y, az.z]] };
}

// ---- Skinning helpers.

/** Position along a chain, in segment units (0 at the first joint, n at the last), clamped to the chain. */
function chainParam(joints: readonly CatV3[], x: number, y: number, z: number): number {
  let best = Infinity;
  let bestS = 0;
  for (let i = 0; i < joints.length - 1; i++) {
    const a = joints[i] as CatV3;
    const b = joints[i + 1] as CatV3;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const ez = b[2] - a[2];
    const l2 = ex * ex + ey * ey + ez * ez;
    const t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey + (z - a[2]) * ez) / l2));
    const d = Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t, z - a[2] - ez * t);
    if (d < best) {
      best = d;
      bestS = i + t;
    }
  }
  return bestS;
}

/** Bone shares along a chain: linear between the middles of the segments (each segment is its bone's), so joints bend smoothly. */
function chainShares(chain: { joints: readonly CatV3[]; bones: readonly string[] }, x: number, y: number, z: number, out: Map<number, number>, w: number): void {
  const s = chainParam(chain.joints, x, y, z);
  const n = chain.bones.length;
  const c = Math.min(n - 0.5, Math.max(0.5, s)) - 0.5;
  const i0 = Math.floor(c);
  const f = c - i0;
  const add = (i: number, k: number): void => {
    if (k <= 0 || i < 0 || i >= n) return;
    const bi = catBoneIndex(chain.bones[i] as string);
    out.set(bi, (out.get(bi) ?? 0) + k * w);
  };
  add(i0, 1 - f);
  add(i0 + 1, f);
}

const PRIM_BLEND = 0.0055;

function skinVertex(prims: readonly Prim[], x: number, y: number, z: number, idx: Uint16Array, wt: Float32Array, v: number): void {
  const ds = prims.map((p) => p.f(x, y, z));
  const dmin = Math.min(...ds);
  const acc = new Map<number, number>();
  for (let i = 0; i < prims.length; i++) {
    const p = prims[i] as Prim;
    const w = Math.exp(-((ds[i] as number) - dmin) / PRIM_BLEND);
    if (w < 0.02) continue;
    if (p.chain) chainShares(p.chain, x, y, z, acc, w);
    else if (p.bone) {
      const bi = catBoneIndex(p.bone);
      acc.set(bi, (acc.get(bi) ?? 0) + w);
    }
  }
  writeTop4(acc, idx, wt, v);
}

function writeTop4(acc: Map<number, number>, idx: Uint16Array, wt: Float32Array, v: number): void {
  const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  for (let k = 0; k < 4; k++) {
    const e = top[k];
    idx[v * 4 + k] = e ? e[0] : 0;
    wt[v * 4 + k] = e ? e[1] / sum : 0;
  }
}

// ---- Colours (sRGB hex, converted to linear for vertex colours).

export const CAT_COLORS = {
  coat: 0x6c6e73,
  coatWarm: 0x75736f,
  belly: 0xa9a69e,
  muzzle: 0xcdc8be,
  nose: 0xb98382,
  innerEar: 0xa88482,
  paw: 0x8b8b8b,
  stripe: 0x27282c,
} as const;

/**
 * Tabby pattern weights for the fur shader: five floats a vertex, the share of the torso, tail, leg and head patterns (soft
 * by distance to each group's primitives, so a pattern hands over to the next across a joint instead of along one triangle
 * row) and the stripe mask (0 on the pale belly, muzzle, nose and inside the ears). All four shares 0 is an ear.
 */
export const TABBY_STRIDE = 5;
const TABBY_BLEND = 0.007;

export interface CatShape {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  /** Per vertex (`TABBY_STRIDE`): torso, tail, leg and head pattern shares, then the stripe mask 0..1. */
  tabby: Float32Array;
  /** Per vertex 0..1: how much the breathing swells it (ribs and belly). */
  breath: Float32Array;
  /** Per vertex: the eye's own unit sphere coordinates (iris and pupil are drawn from them); zero on fur. */
  eyeLocal: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  indices: Uint32Array;
  /** Index count of the fur group (the eye group follows it). */
  furIndexCount: number;
  eyes: { L: CatEyeFrame; R: CatEyeFrame };
  /** Whisker roots on the whisker pads (cat space) with their outward direction. */
  whiskers: Array<{ root: V3; dir: V3; length: number }>;
  triangles: number;
  bounds: { min: V3; max: V3 };
}

interface Piece {
  pos: number[];
  nor: number[];
  col: number[];
  tabby: number[];
  breath: number[];
  eye: number[];
  si: number[];
  sw: number[];
  idx: number[];
}

const emptyPiece = (): Piece => ({ pos: [], nor: [], col: [], tabby: [], breath: [], eye: [], si: [], sw: [], idx: [] });

const lin = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function addBody(piece: Piece, prims: Prim[]): void {
  const field = bodyField(prims);
  const mesh = polygonize(field, { min: [-0.115, -0.006, -0.555], max: [0.115, 0.235, 0.275], cell: CAT_CELL });
  const n = mesh.positions.length / 3;
  const base = piece.pos.length / 3;
  const idx = new Uint16Array(4);
  const wt = new Float32Array(4);
  const C = { coat: lin(CAT_COLORS.coat), warm: lin(CAT_COLORS.coatWarm), belly: lin(CAT_COLORS.belly), muzzle: lin(CAT_COLORS.muzzle), nose: lin(CAT_COLORS.nose), paw: lin(CAT_COLORS.paw) };
  for (let v = 0; v < n; v++) {
    const x = mesh.positions[v * 3] as number;
    const y = mesh.positions[v * 3 + 1] as number;
    const z = mesh.positions[v * 3 + 2] as number;
    const ny = mesh.normals[v * 3 + 1] as number;
    piece.pos.push(x, y, z);
    piece.nor.push(mesh.normals[v * 3] as number, ny, mesh.normals[v * 3 + 2] as number);
    skinVertex(prims, x, y, z, idx, wt, 0);
    for (let k = 0; k < 4; k++) {
      piece.si.push(idx[k] as number);
      piece.sw.push(wt[k] as number);
    }
    // Which primitive is this vertex on: its group decides the tabby pattern, its tone the colour.
    let best = Infinity;
    let near: Prim = prims[0] as Prim;
    let nearTone: Prim['tone'] | undefined;
    let toneD = Infinity;
    for (const p of prims) {
      const d = p.f(x, y, z);
      if (d < best) {
        best = d;
        near = p;
      }
      if (p.tone && d < toneD) {
        toneD = d;
        nearTone = p.tone;
      }
    }
    // Pale belly, chest and throat (faces turned down or low on the body), warmer on the back.
    let col = mix3(C.coat, C.warm, smooth(0.12, 0.17, y) * 0.6);
    const under = Math.max(smooth(0.1, -0.6, ny), smooth(0.07, 0.025, y) * (near.group === 'torso' ? 1 : 0));
    col = mix3(col, C.belly, under * 0.85);
    let mask = 1 - under;
    const toneK = smooth(0.006, 0.0, toneD);
    if (nearTone === 'muzzle' || nearTone === 'chin') {
      col = mix3(col, C.muzzle, toneK);
      mask *= 1 - toneK;
    } else if (nearTone === 'nose') {
      col = mix3(col, C.nose, smooth(0.003, 0.0, toneD));
      mask *= 1 - toneK;
    } else if (nearTone === 'paw') {
      col = mix3(col, C.paw, toneK * 0.7);
      mask *= 1 - toneK * 0.8;
    }
    // The throat and chest of a tabby are pale as well.
    if (near.group === 'torso' || near.group === 'head') {
      const throat = smooth(0.06, 0.13, z) * smooth(0.16, 0.12, y) * smooth(0.03, -0.3, ny + 0.25);
      col = mix3(col, C.belly, throat * 0.7);
      mask *= 1 - throat * 0.8;
    }
    piece.col.push(...col);
    const gd = [Infinity, Infinity, Infinity, Infinity];
    for (const p of prims) {
      const k = p.group === 'torso' ? 0 : p.group === 'tail' ? 1 : p.group === 'legF' || p.group === 'legH' ? 2 : 3;
      gd[k] = Math.min(gd[k] as number, p.f(x, y, z));
    }
    const gw = gd.map((d) => Math.exp(-(d - best) / TABBY_BLEND));
    const gs = gw.reduce((a, b) => a + b, 0);
    piece.tabby.push(...gw.map((w) => w / gs), Math.max(0, Math.min(1, mask)));
    // Breathing swells the ribs and belly, not the spine line, the head or the legs.
    const breath = near.group === 'torso' ? smooth(-0.2, -0.1, z) * smooth(0.12, 0.04, z) * (0.35 + 0.65 * smooth(0.6, -0.2, ny)) : 0;
    piece.breath.push(breath);
    piece.eye.push(0, 0, 0);
  }
  for (const i of mesh.indices) piece.idx.push(base + i);
}

function addEar(piece: Piece, s: 1 | -1): void {
  const ear = earField(s);
  const F = earFrame(s);
  const reach = EAR.height + 0.006;
  const lo: V3 = [F.base[0] - reach, F.base[1] - EAR.sink - 0.006, F.base[2] - reach];
  const hi: V3 = [F.base[0] + reach, F.base[1] + reach, F.base[2] + reach];
  const mesh = polygonize(ear.f, { min: lo, max: hi, cell: EAR_CELL });
  const base = piece.pos.length / 3;
  const bone = catBoneIndex(s > 0 ? 'earL' : 'earR');
  const coat = lin(CAT_COLORS.coat);
  const inner = lin(CAT_COLORS.innerEar);
  const n = mesh.positions.length / 3;
  for (let v = 0; v < n; v++) {
    const x = mesh.positions[v * 3] as number;
    const y = mesh.positions[v * 3 + 1] as number;
    const z = mesh.positions[v * 3 + 2] as number;
    piece.pos.push(x, y, z);
    const nx = mesh.normals[v * 3] as number;
    const ny = mesh.normals[v * 3 + 1] as number;
    const nz = mesh.normals[v * 3 + 2] as number;
    piece.nor.push(nx, ny, nz);
    piece.si.push(bone, 0, 0, 0);
    piece.sw.push(1, 0, 0, 0);
    const l = ear.local(x, y, z);
    const facing = nx * F.w[0] + ny * F.w[1] + nz * F.w[2];
    // Inside the cup (front face, in from the rim) the ear is pink grey and unstriped.
    const inside = smooth(0.1, 0.5, facing) * smooth(-0.004, -0.009, l.d2);
    piece.col.push(...mix3(coat, inner, inside));
    piece.tabby.push(0, 0, 0, 0, 1 - inside);
    piece.breath.push(0);
    piece.eye.push(0, 0, 0);
  }
  for (const i of mesh.indices) piece.idx.push(base + i);
}

function addEye(piece: Piece, frame: CatEyeFrame, s: 1 | -1): void {
  const base = piece.pos.length / 3;
  const bone = catBoneIndex(s > 0 ? 'eyeL' : 'eyeR');
  const [ax, ay, az] = frame.axes;
  const R = EYE.r;
  for (let i = 0; i <= EYE.rings; i++) {
    const th = (i / EYE.rings) * Math.PI;
    for (let j = 0; j <= EYE.segs; j++) {
      const ph = (j / EYE.segs) * Math.PI * 2;
      // Unit sphere with its pole on the look axis (+z local), so the rings are finest round the pupil.
      const lx = Math.sin(th) * Math.cos(ph);
      const ly = Math.sin(th) * Math.sin(ph);
      const lz = Math.cos(th);
      const ex = lx * R[0];
      const ey = ly * R[1];
      const ez = lz * R[2];
      piece.pos.push(
        frame.center[0] + ax[0] * ex + ay[0] * ey + az[0] * ez,
        frame.center[1] + ax[1] * ex + ay[1] * ey + az[1] * ez,
        frame.center[2] + ax[2] * ex + ay[2] * ey + az[2] * ez,
      );
      const nx = lx / R[0];
      const ny = ly / R[1];
      const nz = lz / R[2];
      const nl = Math.hypot(nx, ny, nz) || 1;
      piece.nor.push((ax[0] * nx + ay[0] * ny + az[0] * nz) / nl, (ax[1] * nx + ay[1] * ny + az[1] * nz) / nl, (ax[2] * nx + ay[2] * ny + az[2] * nz) / nl);
      piece.si.push(bone, 0, 0, 0);
      piece.sw.push(1, 0, 0, 0);
      piece.col.push(1, 1, 1);
      piece.tabby.push(0, 0, 0, 0, 0);
      piece.breath.push(0);
      piece.eye.push(lx * s, ly, lz);
    }
  }
  const row = EYE.segs + 1;
  for (let i = 0; i < EYE.rings; i++) {
    for (let j = 0; j < EYE.segs; j++) {
      const a = base + i * row + j;
      const b = a + row;
      // Outward winding for a pole on +z (theta grows away from the pole).
      piece.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
}

function whiskerRoots(): CatShape['whiskers'] {
  const out: CatShape['whiskers'] = [];
  for (const s of [1, -1] as const) {
    for (let i = 0; i < 4; i++) {
      const up = 0.004 - i * 0.0028;
      const root: V3 = [s * 0.019, 0.1515 + up, 0.2505 - i * 0.0015];
      const ang = 0.2 - i * 0.16;
      const dir: V3 = [s * Math.cos(0.42), Math.sin(ang) * 0.6, Math.sin(0.42) * 0.55];
      const l = Math.hypot(...dir);
      out.push({ root, dir: [dir[0] / l, dir[1] / l, dir[2] / l], length: 0.068 - Math.abs(i - 1.5) * 0.006 });
    }
  }
  return out;
}

let cached: CatShape | null = null;

/** Builds (once per page) the cat's mesh arrays. About 0.2 s. */
export function catShape(): CatShape {
  if (cached) return cached;
  const prims = catPrims();
  const fur = emptyPiece();
  addBody(fur, prims);
  addEar(fur, 1);
  addEar(fur, -1);
  const furIndexCount = fur.idx.length;
  const field = bodyField(prims);
  const eyes = { L: eyeFrame(1, field), R: eyeFrame(-1, field) };
  addEye(fur, eyes.L, 1);
  addEye(fur, eyes.R, -1);
  const positions = Float32Array.from(fur.pos);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k] as number, positions[i + k] as number);
      max[k] = Math.max(max[k] as number, positions[i + k] as number);
    }
  }
  cached = {
    positions,
    normals: Float32Array.from(fur.nor),
    colors: Float32Array.from(fur.col),
    tabby: Float32Array.from(fur.tabby),
    breath: Float32Array.from(fur.breath),
    eyeLocal: Float32Array.from(fur.eye),
    skinIndex: Uint16Array.from(fur.si),
    skinWeight: Float32Array.from(fur.sw),
    indices: Uint32Array.from(fur.idx),
    furIndexCount,
    eyes,
    whiskers: whiskerRoots(),
    triangles: fur.idx.length / 3,
    bounds: { min, max },
  };
  return cached;
}

/** Bone names in skin index order (the model builds its skeleton in this order). */
export const CAT_SKIN_BONES = CAT_BONE_NAMES;
