import * as THREE from 'three';
import { createRng } from '../../core/rng';
import type { RatParams } from './params';
import { ellipsoid, polygonize, roundCone, smin, type Sdf, type V3 } from './sdf';

/**
 * Smooth shape of the rat, built once per look and cached. The torso, head, snout, jaw, legs and tail root are one signed
 * distance field (smooth unions, so the joints blend like clay) meshed with surface nets; normals come from the field,
 * so the shading has no facets. Ears, paws, eyes, nose, teeth, scar, mouth and tail are small separate smooth surfaces.
 * Everything is skinned to the same bones and written as plain arrays so the model can copy them per instance.
 */

export interface ShapeArrays {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  index: Uint32Array;
}

export interface RatShape {
  fur: ShapeArrays;
  eyes: ShapeArrays;
}

export interface ShapeBones {
  /** Rest (bind pose) position of each bone in model space. */
  rest: Record<string, V3>;
  /** Index of a bone by name. */
  index: (name: string) => number;
  tailSegs: number;
  tailBase: V3;
  tailLen: number;
  /** Everything stands this much higher than the sketch coordinates (the legs show under the belly). */
  lift: number;
}

type Skin = (x: number, y: number, z: number) => Array<[number, number]>;
type ColorFn = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => THREE.Color;

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Smooth 3D value noise in 0..1 (hash lattice, smoothstep blend). */
function makeNoise(seed: number): (x: number, y: number, z: number) => number {
  const h = (i: number, j: number, k: number): number => {
    let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 2147483647) + Math.imul(seed, 1274126177)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  return (x, y, z) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const k = Math.floor(z);
    const fx = x - i;
    const fy = y - j;
    const fz = z - k;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const w = fz * fz * (3 - 2 * fz);
    const l = (a: number, b: number, t: number): number => a + (b - a) * t;
    return l(
      l(l(h(i, j, k), h(i + 1, j, k), u), l(h(i, j + 1, k), h(i + 1, j + 1, k), u), v),
      l(l(h(i, j, k + 1), h(i + 1, j, k + 1), u), l(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), u), v),
      w,
    );
  };
}

/** Area weighted vertex normals for an indexed triangle list. */
export function smoothNormals(pos: Float32Array, index: Uint32Array): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < index.length; t += 3) {
    const a = (index[t] as number) * 3;
    const b = (index[t + 1] as number) * 3;
    const c = (index[t + 2] as number) * 3;
    const ux = (pos[b] as number) - (pos[a] as number);
    const uy = (pos[b + 1] as number) - (pos[a + 1] as number);
    const uz = (pos[b + 2] as number) - (pos[a + 2] as number);
    const vx = (pos[c] as number) - (pos[a] as number);
    const vy = (pos[c + 1] as number) - (pos[a + 1] as number);
    const vz = (pos[c + 2] as number) - (pos[a + 2] as number);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      n[i] = (n[i] as number) + nx;
      n[i + 1] = (n[i + 1] as number) + ny;
      n[i + 2] = (n[i + 2] as number) + nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i] as number, n[i + 1] as number, n[i + 2] as number) || 1;
    n[i] = (n[i] as number) / l;
    n[i + 1] = (n[i + 1] as number) / l;
    n[i + 2] = (n[i + 2] as number) / l;
  }
  return n;
}

/** Collects parts (each already smooth) and writes them as one set of arrays. */
class Parts {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly si: number[] = [];
  private readonly sw: number[] = [];
  private readonly idx: number[] = [];
  private count = 0;

  /** `normal` null means "compute smooth normals from the triangles". */
  add(position: ArrayLike<number>, index: ArrayLike<number>, normal: ArrayLike<number> | null, skin: Skin, color: ColorFn): void {
    const pos = Float32Array.from(position);
    const idx = Uint32Array.from(index);
    const nor = normal ? Float32Array.from(normal) : smoothNormals(pos, idx);
    const n = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3] as number;
      const y = pos[i * 3 + 1] as number;
      const z = pos[i * 3 + 2] as number;
      const c = color(x, y, z, nor[i * 3] as number, nor[i * 3 + 1] as number, nor[i * 3 + 2] as number);
      this.pos.push(x, y, z);
      this.nor.push(nor[i * 3] as number, nor[i * 3 + 1] as number, nor[i * 3 + 2] as number);
      this.col.push(c.r, c.g, c.b);
      const s = skin(x, y, z);
      const a = s[0] as [number, number];
      const b = s[1] ?? [a[0], 0];
      this.si.push(a[0], b[0], 0, 0);
      this.sw.push(a[1], b[1], 0, 0);
    }
    for (let i = 0; i < idx.length; i++) this.idx.push((idx[i] as number) + this.count);
    this.count += n;
  }

  arrays(): ShapeArrays {
    return {
      position: Float32Array.from(this.pos),
      normal: Float32Array.from(this.nor),
      color: Float32Array.from(this.col),
      skinIndex: Uint16Array.from(this.si),
      skinWeight: Float32Array.from(this.sw),
      index: Uint32Array.from(this.idx),
    };
  }
}

/** UV sphere stretched to an ellipsoid, one vertex per pole. Returns plain arrays. */
function ellipsoidMesh(c: V3, r: V3, wSeg: number, hSeg: number): { position: number[]; index: number[] } {
  const position: number[] = [];
  const index: number[] = [];
  position.push(c[0], c[1] + r[1], c[2]);
  for (let j = 1; j < hSeg; j++) {
    const phi = (j / hSeg) * Math.PI;
    for (let i = 0; i < wSeg; i++) {
      const th = (i / wSeg) * Math.PI * 2;
      position.push(c[0] + r[0] * Math.sin(phi) * Math.sin(th), c[1] + r[1] * Math.cos(phi), c[2] + r[2] * Math.sin(phi) * Math.cos(th));
    }
  }
  position.push(c[0], c[1] - r[1], c[2]);
  const south = (hSeg - 1) * wSeg + 1;
  for (let i = 0; i < wSeg; i++) index.push(0, 1 + i, 1 + ((i + 1) % wSeg));
  for (let j = 0; j < hSeg - 2; j++) {
    for (let i = 0; i < wSeg; i++) {
      const a = 1 + j * wSeg + i;
      const b = 1 + j * wSeg + ((i + 1) % wSeg);
      const c2 = a + wSeg;
      const d = b + wSeg;
      index.push(a, c2, b, b, c2, d);
    }
  }
  const last = 1 + (hSeg - 2) * wSeg;
  for (let i = 0; i < wSeg; i++) index.push(south, last + ((i + 1) % wSeg), last + i);
  return { position, index };
}

/** A tube along a polyline with a radius per point; closed ends are rounded by shrinking the radius to zero. */
function tubeMesh(path: V3[], radii: number[], sides: number): { position: number[]; index: number[] } {
  const position: number[] = [];
  const index: number[] = [];
  const up0 = new THREE.Vector3(0, 1, 0);
  for (let p = 0; p < path.length; p++) {
    const a = path[Math.max(0, p - 1)] as V3;
    const b = path[Math.min(path.length - 1, p + 1)] as V3;
    const t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const side = new THREE.Vector3().crossVectors(t, Math.abs(t.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up0).normalize();
    const up = new THREE.Vector3().crossVectors(side, t).normalize();
    const c = path[p] as V3;
    const r = radii[p] as number;
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      position.push(c[0] + (side.x * ca + up.x * sa) * r, c[1] + (side.y * ca + up.y * sa) * r, c[2] + (side.z * ca + up.z * sa) * r);
    }
  }
  for (let p = 0; p < path.length - 1; p++) {
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      const a = p * sides + s;
      const b = p * sides + s2;
      const c = (p + 1) * sides + s;
      const d = (p + 1) * sides + s2;
      index.push(a, c, b, b, c, d);
    }
  }
  // End caps (fans) so the tube is closed.
  const c0 = position.length / 3;
  position.push(...(path[0] as V3));
  const c1 = c0 + 1;
  position.push(...(path[path.length - 1] as V3));
  const lastRing = (path.length - 1) * sides;
  for (let s = 0; s < sides; s++) {
    const s2 = (s + 1) % sides;
    index.push(c0, s, s2);
    index.push(c1, lastRing + s2, lastRing + s);
  }
  return { position, index };
}

/** Flat, rounded ear (a lens) with a cup, an outline radius `outline(theta)` and one bone. Face normal `n`, up hint `upHint`. */
function earMesh(
  c: V3,
  n: V3,
  r: number,
  halfThick: number,
  cup: number,
  outline: (theta: number) => number,
  upHint: V3,
): { position: number[]; index: number[]; front: boolean[]; rho: number[]; theta: number[] } {
  const w = new THREE.Vector3(...n).normalize();
  const vUp = new THREE.Vector3(...upHint);
  vUp.addScaledVector(w, -vUp.dot(w)).normalize();
  const u = new THREE.Vector3().crossVectors(vUp, w).normalize();
  const M = 64;
  // Profile from the front centre, out across the flat face, round the rim (a half circle of radius halfThick) and back
  // across the other face: a stadium shape, so the rim is a smooth round edge instead of a few coarse rings.
  const prof: Array<{ rho: number; h: number; front: boolean }> = [];
  const rimR = halfThick / r;
  const flat = 1 - rimR;
  const faceRings = 7;
  const rimRings = 12;
  prof.push({ rho: 0, h: halfThick, front: true });
  for (let k = 1; k <= faceRings; k++) prof.push({ rho: flat * (k / faceRings) ** 0.85, h: halfThick, front: true });
  for (let k = 1; k < rimRings; k++) {
    const phi = (k / rimRings) * Math.PI;
    prof.push({ rho: flat + rimR * Math.sin(phi), h: halfThick * Math.cos(phi), front: k < rimRings / 2 });
  }
  for (let k = faceRings; k >= 1; k--) prof.push({ rho: flat * (k / faceRings) ** 0.85, h: -halfThick, front: false });
  prof.push({ rho: 0, h: -halfThick, front: false });
  const J = prof.length - 1;
  const position: number[] = [];
  const index: number[] = [];
  const front: boolean[] = [];
  const rhoA: number[] = [];
  const thetaA: number[] = [];
  const put = (rho: number, theta: number, h: number, isFront: boolean): void => {
    const rr = r * outline(theta) * rho;
    const cx = Math.cos(theta);
    const sy = Math.sin(theta);
    const hh = h + cup * rho * rho;
    position.push(
      c[0] + (u.x * cx + vUp.x * sy) * rr + w.x * hh,
      c[1] + (u.y * cx + vUp.y * sy) * rr + w.y * hh,
      c[2] + (u.z * cx + vUp.z * sy) * rr + w.z * hh,
    );
    front.push(isFront);
    rhoA.push(rho);
    thetaA.push(theta);
  };
  put(0, 0, halfThick, true);
  for (let j = 1; j < J; j++) {
    const q = prof[j] as { rho: number; h: number; front: boolean };
    for (let i = 0; i < M; i++) put(q.rho, (i / M) * Math.PI * 2, q.h, q.front);
  }
  put(0, 0, -halfThick, false);
  const south = (J - 1) * M + 1;
  for (let i = 0; i < M; i++) index.push(0, 1 + i, 1 + ((i + 1) % M));
  for (let j = 0; j < J - 2; j++) {
    for (let i = 0; i < M; i++) {
      const a = 1 + j * M + i;
      const b = 1 + j * M + ((i + 1) % M);
      const c2 = a + M;
      const d = b + M;
      index.push(a, c2, b, b, c2, d);
    }
  }
  const last = 1 + (J - 2) * M;
  for (let i = 0; i < M; i++) index.push(south, last + ((i + 1) % M), last + i);
  return { position, index, front, rho: rhoA, theta: thetaA };
}

/** Walks a point onto the field's zero surface (Newton steps along the gradient). */
function snapToSurface(f: Sdf, p: V3, offset = 0): V3 {
  let x = p[0];
  let y = p[1];
  let z = p[2];
  const e = 0.0004;
  for (let it = 0; it < 12; it++) {
    const d = f(x, y, z);
    const gx = f(x + e, y, z) - f(x - e, y, z);
    const gy = f(x, y + e, z) - f(x, y - e, z);
    const gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    const k = d - offset;
    x -= (gx / l) * k;
    y -= (gy / l) * k;
    z -= (gz / l) * k;
  }
  return [x, y, z];
}

/** The torso as ellipsoids (sketch coordinates, unlifted): heavy haunch, lean chest, narrow shoulders. Shared with the cosmetics. */
export const TORSO: ReadonlyArray<{ c: V3; r: V3; bone: string; k: number; long: boolean }> = [
  { c: [0, 0.0505, -0.05], r: [0.033, 0.0415, 0.057], bone: 'hips', k: 0, long: true },
  { c: [0, 0.0425, 0.02], r: [0.0215, 0.029, 0.05], bone: 'chest', k: 0.018, long: true },
  { c: [0, 0.046, 0.054], r: [0.0175, 0.02, 0.024], bone: 'chest', k: 0.012, long: false },
];

/** Builds the smooth rat for `p`. Bone data comes from the model so this stays free of its tables. */
export function buildRatShape(p: RatParams, bones: ShapeBones): RatShape {
  const L = bones.lift;
  const rest = bones.rest;
  const bi = bones.index;
  const bd = p.build;
  const bz = Math.sqrt(bd);
  const rng = createRng(p.seed);
  void rng;
  const noise = makeNoise(p.seed);

  const furC = new THREE.Color(p.fur);
  const bellyC = new THREE.Color(p.belly).lerp(new THREE.Color(0xd2c4b2), 0.05);
  const skinC = new THREE.Color(p.skin);
  const tailC = new THREE.Color(p.tail);
  const darkFur = furC.clone().lerp(new THREE.Color(0x15110f), 0.25);
  const creamC = bellyC.clone().lerp(new THREE.Color(0xe6d8c4), 0.2);
  const padC = skinC.clone().lerp(new THREE.Color(0x4a2a30), 0.2);
  const legFur = furC.clone().lerp(bellyC, 0.35);
  const tmp = new THREE.Color();
  const tmp2 = new THREE.Color();

  // ---------------------------------------------------------------------------------------------------------------
  // The blended body: primitives, each with the bone that moves it.
  interface Prim {
    f: Sdf;
    bone: string;
    /** Blend radius when this primitive is unioned into everything before it. */
    k: number;
    /** Bounding sphere (cx, cy, cz, radius): far from it the primitive cannot matter, so it is not evaluated. */
    bound: [number, number, number, number];
  }
  const at = (x: number, y: number, z: number): V3 => [x, y + L, z];
  const prims: Prim[] = [];
  const P = (f: Sdf, bone: string, k: number, bound: [number, number, number, number]): void => {
    prims.push({ f, bone, k, bound });
  };
  const ell = (c: V3, r: V3, bone: string, k: number): void => P(ellipsoid(c, r), bone, k, [c[0], c[1], c[2], Math.max(r[0], r[1], r[2])]);
  const cone = (a: V3, b: V3, ra: number, rb: number, bone: string, k: number): void =>
    P(roundCone(a, b, ra, rb), bone, k, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2 + Math.max(ra, rb)]);
  // Torso: haunch, chest, nape.
  // Heavy haunches, a lean chest and shoulders, a neck that narrows into the wedge of the head.
  for (const t of TORSO) ell(at(t.c[0], t.c[1], t.c[2]), [t.r[0] * bd, t.r[1] * bd, t.r[2] * (t.long ? bz : 1)], t.bone, t.k);
  // Head: a flat skull, a long tapering snout that points slightly down, a smaller lower jaw under it.
  ell(at(0, 0.0525, 0.085), [0.0185, 0.0182, 0.0335], 'head', 0.014);
  cone(at(0, 0.0505, 0.101), at(0, 0.0455, 0.1495), 0.0112, 0.0034, 'head', 0.014);
  cone(at(0, 0.0402, 0.097), at(0, 0.0372, 0.131), 0.0066, 0.0030, 'head', 0.003);
  // Tail root: a fillet so the tail grows out of the rump.
  cone(at(0, 0.042, -0.075), at(0, 0.0408, -0.102), 0.0125, 0.0092, 'hips', 0.008);
  // Legs.
  for (const side of [1, -1] as const) {
    const f = side === 1 ? 'fl' : 'fr';
    const h = side === 1 ? 'hl' : 'hr';
    const fu = rest[`${f}Up`] as V3;
    const fk = rest[`${f}Low`] as V3;
    cone(fu, fk, 0.0098 * bd, 0.0068, `${f}Up`, 0.007);
    cone(fk, [fk[0], fk[1] - 0.022, fk[2]], 0.0066, 0.005, `${f}Low`, 0.004);
    const hu = rest[`${h}Up`] as V3;
    const hk = rest[`${h}Low`] as V3;
    ell([hu[0] + side * 0.004, hu[1] - 0.007, hu[2] - 0.002], [0.0135 * bd, 0.0215, 0.0185], `${h}Up`, 0.013);
    cone(hk, [hk[0], hk[1] - 0.022, hk[2]], 0.0072, 0.0052, `${h}Low`, 0.004);
  }
  const legPrims = prims.filter((q) => /^(fl|fr|hl|hr)/.test(q.bone));
  const legDist = (x: number, y: number, z: number): number => {
    let d = 1;
    for (const q of legPrims) d = Math.min(d, q.f(x, y, z));
    return d;
  };
  const body: Sdf = (x, y, z) => {
    let d = (prims[0] as Prim).f(x, y, z);
    for (let i = 1; i < prims.length; i++) {
      const q = prims[i] as Prim;
      const b = q.bound;
      // A lower bound on this primitive's distance: when even that cannot reach the blend zone, skip it.
      const lim = d + q.k + b[3];
      const dx = x - b[0];
      const dy = y - b[1];
      const dz = z - b[2];
      if (lim > 0 && dx * dx + dy * dy + dz * dz > lim * lim) continue;
      d = smin(d, q.f(x, y, z), q.k);
    }
    return d;
  };

  // Skin weights: each primitive pulls with exp(-distance), merged per bone, the two strongest win.
  const boneW = new Float32Array(32);
  const WEIGHT_RANGE = 0.0035;
  const bodySkin: Skin = (x, y, z) => {
    boneW.fill(0);
    for (const q of prims) {
      const bb = q.bound;
      const lim = WEIGHT_RANGE * 9 + bb[3];
      const dx = x - bb[0];
      const dy = y - bb[1];
      const dz = z - bb[2];
      if (dx * dx + dy * dy + dz * dz > lim * lim) continue;
      const d = Math.max(0, q.f(x, y, z));
      const b = bi(q.bone);
      boneW[b] = Math.max(boneW[b] as number, Math.exp(-d / WEIGHT_RANGE));
    }
    let b0 = 0;
    let b1 = 0;
    let w0 = -1;
    let w1 = -1;
    for (let b = 0; b < 32; b++) {
      const w = boneW[b] as number;
      if (w > w0) {
        b1 = b0;
        w1 = w0;
        b0 = b;
        w0 = w;
      } else if (w > w1) {
        b1 = b;
        w1 = w;
      }
    }
    const s = w0 + Math.max(0, w1);
    return [
      [b0, w0 / s],
      [b1, Math.max(0, w1) / s],
    ];
  };

  const furColor: ColorFn = (x, y, z, _nx, ny) => {
    // Belly lighter, back a little darker; a cream muzzle and chin; a soft mottle so the coat is not a flat tint.
    const up = smooth(0.022, 0.068, y) * (1 - 0.35 * smooth(0, -0.7, ny));
    tmp.copy(bellyC).lerp(furC, Math.min(1, up));
    const back = smooth(0.078, 0.098, y) * 0.22;
    tmp.lerp(darkFur, back + 0.12 * smooth(0.09, 0.125, z) * 0);
    const muzzle = smooth(0.112, 0.134, z) * smooth(0.0525 + L, 0.0435 + L, y);
    const chin = smooth(0.0465 + L, 0.041 + L, y) * smooth(0.092, 0.112, z);
    tmp.lerp(creamC, Math.max(muzzle * 0.5, chin * 0.8));
    const n1 = noise(x * 170, y * 170, z * 120) - 0.5;
    const n2 = noise(x * 520 + 9, y * 520, z * 380) - 0.5;
    const m = 1 + n1 * 0.14 + n2 * 0.1;
    tmp.multiplyScalar(m);
    return tmp;
  };
  const legColor: ColorFn = (x, y, z, nx, ny, nz) => {
    furColor(x, y, z, nx, ny, nz);
    return tmp.lerp(legFur, smooth(0.004, -0.0005, legDist(x, y, z)) * smooth(0.035 + L, 0.02 + L, y));
  };

  const F = new Parts();
  const E = new Parts();

  // Body mesh (grid cell 1.5 mm; the field only needs sampling near the surface).
  const cell = 0.0019 * Math.min(1.7, Math.max(1, 1 / p.scale));
  const m = polygonize(body, { min: [-0.07, 0.0, -0.125], max: [0.07, 0.105, 0.162], cell });
  F.add(m.positions, m.indices, m.normals, bodySkin, legColor);

  // ---------------------------------------------------------------------------------------------------------------
  // Nose, teeth, mouth, scar (all hug the surface).
  const headSkin: Skin = () => [[bi('head'), 1]];
  const noseC = skinC.clone().lerp(new THREE.Color(0x4a2a30), 0.35);
  {
    const nose = ellipsoidMesh(at(0, 0.0458, 0.1512), [0.0049, 0.0043, 0.0046], 16, 12);
    F.add(nose.position, nose.index, null, headSkin, () => noseC);
  }
  const toothC = p.goldTooth ? new THREE.Color(0xd9a82a) : new THREE.Color(0xe9dfc2);
  for (const side of [1, -1] as const) {
    const tooth = ellipsoidMesh(at(side * 0.0021, 0.0348, 0.1432), [0.0014, 0.0033, 0.0012], 12, 10);
    F.add(tooth.position, tooth.index, null, headSkin, () => (side === 1 && p.goldTooth ? toothC : p.goldTooth ? new THREE.Color(0xe6c14a) : toothC));
  }
  // Mouth: a dark line from under the nose, down the philtrum, then out along each side of the jaw.
  const mouthPts: V3[] = [];
  const mouthSide = (side: 1 | -1): V3[] => {
    const raw: V3[] = [
      at(0, 0.0432, 0.1498),
      at(0, 0.0405, 0.1472),
      at(side * 0.0026, 0.0382, 0.1442),
      at(side * 0.0068, 0.0376, 0.1385),
      at(side * 0.0112, 0.0381, 0.1315),
      at(side * 0.0148, 0.0394, 0.124),
      at(side * 0.0172, 0.0412, 0.1175),
    ];
    const snapped = raw.map((q) => snapToSurface(body, q, -0.0001));
    // A couple of smoothing passes so the line is one clean curve and not the wobble of the blended surface.
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < snapped.length - 1; i++) {
        const a = snapped[i - 1] as V3;
        const b = snapped[i] as V3;
        const c = snapped[i + 1] as V3;
        snapped[i] = snapToSurface(body, [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4, (a[2] + 2 * b[2] + c[2]) / 4], -0.0001);
      }
    }
    return snapped;
  };
  void mouthPts;
  const mouthC = new THREE.Color(0x1e1215);
  for (const side of [1, -1] as const) {
    const path = mouthSide(side);
    const tube = tubeMesh(path, path.map((_, i) => 0.00082 - i * 0.00006), 8);
    F.add(tube.position, tube.index, null, headSkin, () => mouthC);
  }
  if (p.scar) {
    // A long pale, stitched scar from beside the eye down across the snout (portrait_tetsu).
    const scarC = new THREE.Color(0xf0d2c4);
    const raw: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      raw.push(at(0.0115 - t * 0.021, 0.0605 - t * 0.0085, 0.1005 + t * 0.029));
    }
    const path = raw.map((q) => snapToSurface(body, q, -0.00012));
    const tube = tubeMesh(path, path.map(() => 0.00075), 8);
    F.add(tube.position, tube.index, null, headSkin, () => scarC);
    // Stitches across it.
    for (let i = 1; i < path.length - 1; i += 1) {
      const a = path[i] as V3;
      const b = path[i - 1] as V3;
      const tx = a[0] - b[0];
      const tz = a[2] - b[2];
      const l = Math.hypot(tx, tz) || 1;
      const sx = -tz / l;
      const sz = tx / l;
      const s0 = snapToSurface(body, [a[0] - sx * 0.0032, a[1], a[2] - sz * 0.0032], -0.0001);
      const s1 = snapToSurface(body, [a[0] + sx * 0.0032, a[1], a[2] + sz * 0.0032], -0.0001);
      const mid = snapToSurface(body, [a[0], a[1], a[2]], -0.0001);
      const stitch = tubeMesh([s0, mid, s1], [0.0004, 0.0005, 0.0004], 6);
      F.add(stitch.position, stitch.index, null, headSkin, () => scarC);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Ears: lens shaped, cupped, fur outside and pink inside; the bite is cut out of the outline.
  for (const side of [1, -1] as const) {
    const bone = side === 1 ? 'earL' : 'earR';
    const r = 0.0122 * p.earSize;
    const damaged = p.earDamage > 0 && (p.earDamageSide === 'left') === (side === 1);
    // Set well back on the skull, apart from each other and turned out, so the head reads as a wedge and not a ball.
    const nrm: V3 = [side * 0.62, 0.12, 0.77];
    const center: V3 = [side * 0.0208, 0.0605 + L + r * 1.05, 0.0675];
    // Bite direction: top outer rim. Find the polar angle whose in-plane direction points there.
    const w = new THREE.Vector3(...nrm).normalize();
    const vUp = new THREE.Vector3(0, 1, 0).addScaledVector(w, -w.y).normalize();
    const uAx = new THREE.Vector3().crossVectors(vUp, w).normalize();
    const want = new THREE.Vector3(side * 0.75, 1, 0.15).normalize();
    const biteAt = Math.atan2(want.dot(vUp), want.dot(uAx));
    const half = 0.3 + 0.7 * p.earDamage;
    const depth = 0.1 + 0.75 * p.earDamage;
    const outline = (theta: number): number => {
      // An oval, taller than wide, a little narrower at the tip: the tapered ear of a rat.
      const cx = Math.cos(theta) / 0.78;
      const cy = Math.sin(theta) / 1.1;
      let o = 1 / Math.sqrt(cx * cx + cy * cy);
      o *= 1 - 0.05 * Math.sin(theta);
      o += 0.1 * Math.exp(-(((theta - Math.PI / 2) / 0.5) ** 2));
      if (damaged) {
        let dt = Math.atan2(Math.sin(theta - biteAt), Math.cos(theta - biteAt));
        dt = Math.abs(dt) / half;
        if (dt < 1) {
          // Ragged: a torn edge, not a clean scoop.
          const jag = 0.7 + 0.3 * Math.sin(theta * 15 + p.seed);
          o -= depth * Math.pow(1 - dt, 0.55) * jag;
        }
      }
      return o;
    };
    const ear = earMesh(center, nrm, r, 0.0013, 0.0024, outline, [0, 1, 0]);
    const furYoff = (y: number): number => 0.25 + 0.2 * smooth(0.07, 0.1, y);
    const earIdx = ear.index;
    const mesh = { position: ear.position, index: earIdx };
    const boneI = bi(bone);
    let vi = 0;
    F.add(mesh.position, mesh.index, null, () => [[boneI, 1]], (x, y, z) => {
      void x;
      void z;
      const k = vi++;
      const rho = ear.rho[k] as number;
      if (ear.front[k]) {
        // Lining: pink in the middle, a fur coloured rim.
        tmp.copy(skinC).lerp(tmp2.copy(furC), smooth(0.7, 0.95, rho)).multiplyScalar(1 + (noise(x * 300, y * 300, z * 300) - 0.5) * 0.08);
        return tmp;
      }
      tmp.copy(furC).lerp(skinC, furYoff(y));
      return tmp;
    });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Paws and toes: small smooth ellipsoids at the end of every leg.
  for (const side of [1, -1] as const) {
    const f = side === 1 ? 'fl' : 'fr';
    const h = side === 1 ? 'hl' : 'hr';
    const lowF = `${f}Low`;
    const lowH = `${h}Low`;
    const fk = rest[lowF] as V3;
    const hk = rest[lowH] as V3;
    const paw = (bone: string, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, toeZ: number): void => {
      const pm = ellipsoidMesh([cx, cy, cz], [rx, ry, rz], 16, 12);
      F.add(pm.position, pm.index, null, () => [[bi(bone), 1]], () => skinC);
      for (let t = -1; t <= 1; t++) {
        const tm = ellipsoidMesh([cx + t * (rx * 0.72), cy - ry * 0.15, cz + toeZ], [0.0019, 0.0017, 0.0042], 12, 8);
        F.add(tm.position, tm.index, null, () => [[bi(bone), 1]], () => padC);
      }
    };
    paw(lowF, fk[0], fk[1] - 0.022 - 0.001, fk[2] + 0.0035, 0.0058, 0.0029, 0.0066, 0.0066);
    paw(lowH, hk[0], hk[1] - 0.022 - 0.001, hk[2] + 0.0095, 0.0058, 0.0029, 0.0145, 0.0148);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Tail: a tapered tube skinned across the tail bones; a faint ring pattern like the scales of a real tail.
  {
    const sides = 16;
    const ringsPerSeg = 16;
    const rings = bones.tailSegs * ringsPerSeg + 1;
    const total = bones.tailLen * p.tailLength;
    const segLen = (bones.tailLen / bones.tailSegs) * p.tailLength;
    const path: V3[] = [];
    const radii: number[] = [];
    for (let r = 0; r < rings; r++) {
      const u = r / (rings - 1);
      path.push([bones.tailBase[0], bones.tailBase[1], bones.tailBase[2] - u * total]);
      // Thick at the root, long taper, and a faint ring swelling every few mm so the outline reads as scales.
      const bump = 1 + 0.05 * Math.cos(((u * total) / 0.0075) * Math.PI * 2);
      radii.push((0.0098 * Math.pow(1 - u, 0.85) + 0.0024 * u) * bump);
    }
    const tube = tubeMesh(path, radii, sides);
    const skin: Skin = (_x, _y, z) => {
      const u = (bones.tailBase[2] - z) / segLen;
      const fq = Math.min(bones.tailSegs - 1, Math.max(0, u - 0.5));
      const a = Math.floor(fq);
      const t = fq - a;
      const b = Math.min(bones.tailSegs - 1, a + 1);
      return [
        [bi(`tail${a}`), 1 - t],
        [bi(`tail${b}`), t],
      ];
    };
    F.add(tube.position, tube.index, null, skin, (x, y, z) => {
      void x;
      void y;
      const ring = 0.5 + 0.5 * Math.cos(((bones.tailBase[2] - z) / 0.0075) * Math.PI * 2);
      tmp.copy(tailC).multiplyScalar(0.7 + 0.3 * ring * ring + (noise(x * 400, y * 400, z * 300) - 0.5) * 0.08);
      // A little lighter and fleshier at the root.
      return tmp.lerp(furC, 0.35 * smooth(bones.tailBase[2] - 0.03, bones.tailBase[2], z));
    });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Eyes: glossy beads in their own material group.
  for (const side of [1, -1] as const) {
    const cloudy = p.cloudyEye === (side === 1 ? 'left' : 'right');
    const eye = ellipsoidMesh(at(side * 0.0153, 0.0595, 0.1005), [0.0058, 0.0062, 0.0058], 20, 14);
    const col = new THREE.Color(cloudy ? 0x9db0b8 : p.eye);
    E.add(eye.position, eye.index, null, () => [[bi('head'), 1]], () => col);
  }

  return { fur: F.arrays(), eyes: E.arrays() };
}

const cache = new Map<string, RatShape>();

/** Shape for these params, built once and cached (variants and pups with the same look share the arrays). */
export function ratShapeFor(p: RatParams, bones: ShapeBones): RatShape {
  const key = JSON.stringify([p.fur, p.belly, p.skin, p.tail, p.eye, p.build, p.scale, p.earSize, p.earDamage, p.earDamageSide, p.scar, p.cloudyEye, p.goldTooth, p.tailLength, p.seed]);
  let s = cache.get(key);
  if (!s) {
    s = buildRatShape(p, bones);
    cache.set(key, s);
  }
  return s;
}

export function cloneArrays(a: ShapeArrays): ShapeArrays {
  return {
    position: a.position.slice(),
    normal: a.normal.slice(),
    color: a.color.slice(),
    skinIndex: a.skinIndex.slice(),
    skinWeight: a.skinWeight.slice(),
    index: a.index.slice(),
  };
}
