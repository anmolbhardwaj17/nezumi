import * as THREE from 'three';
import { createRng } from '../../core/rng';
import type { RatParams } from './params';
import { ellipsoid, polygonize, roundCone, smin, type Sdf, type V3 } from './sdf';
import { EAR, tailRadius, type RatSkeletonDef } from './skeleton';
import { type Bend, BoneTree, chainShares, Influences, type Joint, relaxStretch, uniqueEdges, polylineLengths, polylineParam, smoothSkin, type P3 } from './skinning';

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
  /** Four bone indices and weights per vertex (weights sum to 1). */
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** Rest distance along the tail (m) for tail tube vertices, -1 elsewhere: the fur shader draws the tail rings from it. */
  tail: Float32Array;
  index: Uint32Array;
  /** Vertex ranges [start, end) of the named parts (body, earL, pawFL, footHL, tail ...), for the shape measurements. */
  ranges: Record<string, [number, number]>;
  /** Single vertices worth checking (P2-082: `earBaseL`, `earBaseR`, the rim of each ear where it meets the head). */
  marks?: Record<string, number[]>;
}

export interface RatShape {
  fur: ShapeArrays;
  eyes: ShapeArrays;
  /** Rest positions (model space, lifted) the model hangs sockets and whiskers on, measured on this rat's own field. */
  landmarks: RatLandmarks;
}

export interface RatLandmarks {
  /** Centre of the left eye (the right one mirrors x). */
  eye: V3;
  /** Left eye radius and frame (P2-073): forward `f`, up `u`, out `a` (the head's normal there); the right eye mirrors x. */
  eyeR: number;
  eyeFrame: { f: V3; u: V3; a: V3 };
  /** Left brow tuft (P2-073): centre, long axis (toward the nose), tangent up the head, head normal; half length. */
  brow: { c: V3; d: V3; t: V3; n: V3; len: number };
  /** Top of the skull over the brow (hats and bandanas). */
  headTop: V3;
  /** Front of the mouth, under the nose (toothpick, capsule). */
  mouth: V3;
  /** Left whisker pad on the side of the snout (whisker roots). */
  whiskerPad: V3;
  /** Snout tip (nose). */
  nose: V3;
  /** Distance (model space) from the tail base to the rump edge, where the body stops being thicker than the tail tube. */
  tailExit: number;
  /** Fingers per front paw and whether it has a thumb nub; toes per hind foot. */
  fingers: number;
  thumb: boolean;
  toes: number;
}

export interface ShapeBones {
  /** The anatomy rig (rest heads and tails of every bone, chains). */
  skel: RatSkeletonDef;
  /** Index of a bone by name (its slot in the skeleton). */
  index: (name: string) => number;
}

/** Up to four [bone index, weight] pairs (normalized when written). */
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
  private readonly tl: number[] = [];
  private readonly idx: number[] = [];
  private count = 0;
  private readonly ranges: Record<string, [number, number]> = {};
  private readonly marks: Record<string, number[]> = {};

  /** Marks vertices of the NEXT `add` (local indices) under `tag`. */
  markNext(tag: string, local: number[]): void {
    (this.marks[tag] ??= []).push(...local.map((i) => i + this.count));
  }
  private readonly inf = new Influences();
  private readonly i4 = new Uint16Array(4);
  private readonly w4 = new Float32Array(4);

  /**
   * `normal` null means "compute smooth normals from the triangles". `skin` is per vertex pairs, or precomputed arrays
   * (4 slots per vertex). `tail` gives the rest distance along the tail per vertex (-1 when omitted).
   */
  add(
    position: ArrayLike<number>,
    index: ArrayLike<number>,
    normal: ArrayLike<number> | null,
    skin: Skin | { skinIndex: Uint16Array; skinWeight: Float32Array },
    color: ColorFn,
    tail?: ArrayLike<number>,
    tag?: string,
  ): void {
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
      if (typeof skin === 'function') {
        this.inf.clear();
        for (const [b, w] of skin(x, y, z)) this.inf.add(b, w);
        this.inf.write(this.i4, this.w4, 0);
        for (let k = 0; k < 4; k++) {
          this.si.push(this.i4[k] as number);
          this.sw.push(this.w4[k] as number);
        }
      } else {
        for (let k = 0; k < 4; k++) {
          this.si.push(skin.skinIndex[i * 4 + k] as number);
          this.sw.push(skin.skinWeight[i * 4 + k] as number);
        }
      }
      this.tl.push(tail ? (tail[i] as number) : -1);
    }
    for (let i = 0; i < idx.length; i++) this.idx.push((idx[i] as number) + this.count);
    if (tag) {
      // Parts of one tag are added one after the other, so the range just grows.
      const r = this.ranges[tag];
      this.ranges[tag] = r ? [Math.min(r[0], this.count), this.count + n] : [this.count, this.count + n];
    }
    this.count += n;
  }

  arrays(): ShapeArrays {
    return {
      position: Float32Array.from(this.pos),
      normal: Float32Array.from(this.nor),
      color: Float32Array.from(this.col),
      skinIndex: Uint16Array.from(this.si),
      skinWeight: Float32Array.from(this.sw),
      tail: Float32Array.from(this.tl),
      index: Uint32Array.from(this.idx),
      ranges: { ...this.ranges },
      marks: Object.fromEntries(Object.entries(this.marks).map(([k, v]) => [k, [...v]])),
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

/**
 * An ellipsoid whose long axis (half length `len`) points along `dir`, `w` wide and `h` tall across it (fingers, toes,
 * soles). Rings are spaced by equal turns of the surface normal, not equal angles, so a long thin bead has no sharp
 * band of facets at its tips and its sides stay smooth at a modest segment count.
 */
function orientedEllipsoidMesh(c: V3, dir: V3, len: number, w: number, h: number, wSeg: number, hSeg: number): { position: number[]; index: number[] } {
  const f = new THREE.Vector3(...dir).normalize();
  const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), f).normalize();
  const up = new THREE.Vector3().crossVectors(f, side).normalize();
  const position: number[] = [];
  const index: number[] = [];
  const put = (a: number, x: number, y: number): void => {
    position.push(c[0] + f.x * a + side.x * x + up.x * y, c[1] + f.y * a + side.y * x + up.y * y, c[2] + f.z * a + side.z * x + up.z * y);
  };
  put(len, 0, 0);
  for (let j = 1; j < hSeg; j++) {
    const beta = (j / hSeg) * Math.PI;
    // Equal normal turns along the long axis: the ellipse parameter for the normal angle beta.
    const ph = Math.atan2(Math.sin(beta) * Math.max(w, h), Math.cos(beta) * len);
    const along = len * Math.cos(ph);
    const across = Math.sin(ph);
    for (let i = 0; i < wSeg; i++) {
      const th = (i / wSeg) * Math.PI * 2;
      const t2 = Math.atan2(Math.sin(th) * h, Math.cos(th) * w);
      put(along, w * across * Math.cos(t2), h * across * Math.sin(t2));
    }
  }
  put(-len, 0, 0);
  const south = (hSeg - 1) * wSeg + 1;
  for (let i = 0; i < wSeg; i++) index.push(0, 1 + i, 1 + ((i + 1) % wSeg));
  for (let j = 0; j < hSeg - 2; j++) {
    for (let i = 0; i < wSeg; i++) {
      const a2 = 1 + j * wSeg + i;
      const b2 = 1 + j * wSeg + ((i + 1) % wSeg);
      index.push(a2, a2 + wSeg, b2, b2, a2 + wSeg, b2 + wSeg);
    }
  }
  const last = 1 + (hSeg - 2) * wSeg;
  for (let i = 0; i < wSeg; i++) index.push(south, last + ((i + 1) % wSeg), last + i);
  return { position, index };
}

/**
 * A brow tuft (P2-073): a long soft ridge of fur lying on the head. Like `orientedEllipsoidMesh` but in a given frame
 * (long axis `d` along the head, `n` the head's normal) and bent down at both ends by the head's curvature (`curve`,
 * 1 / radius), so the whole tuft hugs the skull; the inner (front, +d) end is a little fuller than the outer one.
 */
function browMesh(c: V3, d: V3, n: V3, len: number, w: number, h: number, curve: number, wSeg: number, hSeg: number): { position: number[]; index: number[] } {
  const f = new THREE.Vector3(...d).normalize();
  const up = new THREE.Vector3(...n).addScaledVector(f, -new THREE.Vector3(...n).dot(f)).normalize();
  const side = new THREE.Vector3().crossVectors(up, f).normalize();
  const position: number[] = [];
  const index: number[] = [];
  const put = (a: number, x: number, y: number): void => {
    const k = 1 + 0.18 * (a / len);
    const drop = (a * a * curve) / 2;
    const yy = y * k - drop;
    const xx = x * k;
    position.push(c[0] + f.x * a + side.x * xx + up.x * yy, c[1] + f.y * a + side.y * xx + up.y * yy, c[2] + f.z * a + side.z * xx + up.z * yy);
  };
  put(len, 0, 0);
  for (let j = 1; j < hSeg; j++) {
    const beta = (j / hSeg) * Math.PI;
    const ph = Math.atan2(Math.sin(beta) * Math.max(w, h), Math.cos(beta) * len);
    const along = len * Math.cos(ph);
    const across = Math.sin(ph);
    for (let i = 0; i < wSeg; i++) {
      const th = (i / wSeg) * Math.PI * 2;
      const t2 = Math.atan2(Math.sin(th) * h, Math.cos(th) * w);
      put(along, w * across * Math.cos(t2), h * across * Math.sin(t2));
    }
  }
  put(-len, 0, 0);
  const south = (hSeg - 1) * wSeg + 1;
  for (let i = 0; i < wSeg; i++) index.push(0, 1 + i, 1 + ((i + 1) % wSeg));
  for (let j = 0; j < hSeg - 2; j++) {
    for (let i = 0; i < wSeg; i++) {
      const a2 = 1 + j * wSeg + i;
      const b2 = 1 + j * wSeg + ((i + 1) % wSeg);
      index.push(a2, a2 + wSeg, b2, b2, a2 + wSeg, b2 + wSeg);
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

/**
 * The tail (P2-051): ONE smooth tube straight back from `base` along -z, `length` long, radius `radius(u)` (u 0 at the
 * base, 1 at the tip), closed by a round cap at the tip. Normals are analytic (radial, tilted by the taper), so the
 * surface shades as one smooth taper with no rings of facets. Returns the rest distance `s` along the tail per vertex.
 */
export function tailTubeMesh(base: V3, length: number, radius: (u: number) => number, rings: number, sides: number): { position: number[]; normal: number[]; index: number[]; s: number[] } {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const sArr: number[] = [];
  const eps = 1e-3;
  const ring = (z: number, r: number, nz: number, s: number): void => {
    const nr = Math.sqrt(Math.max(0, 1 - nz * nz));
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      position.push(base[0] + ca * r, base[1] + sa * r, z);
      normal.push(ca * nr, sa * nr, nz);
      sArr.push(s);
    }
  };
  // Body rings: denser toward the tip where the radius changes fastest relative to its size.
  const tipR = radius(1);
  const bodyLen = length - tipR;
  for (let i = 0; i <= rings; i++) {
    const u = (i / rings) * (bodyLen / length);
    const s = u * length;
    const r = radius(u);
    // Slope of the taper: the normal leans toward the tip (-z) by atan(-dr/ds).
    const dr = (radius(Math.min(1, u + eps)) - radius(Math.max(0, u - eps))) / ((Math.min(1, u + eps) - Math.max(0, u - eps)) * length);
    const nz = dr / Math.hypot(1, dr);
    ring(base[2] - s, r, nz, s);
  }
  // Round tip: a quarter circle of the tip radius, then one pole vertex.
  const capRings = 4;
  const zTip0 = base[2] - bodyLen;
  for (let i = 1; i <= capRings; i++) {
    const ph = (i / (capRings + 1)) * (Math.PI / 2);
    ring(zTip0 - Math.sin(ph) * tipR, Math.cos(ph) * tipR, -Math.sin(ph), bodyLen + Math.sin(ph) * tipR);
  }
  const total = rings + 1 + capRings;
  for (let i = 0; i < total - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const k2 = (k + 1) % sides;
      const a = i * sides + k;
      const b = i * sides + k2;
      const c = (i + 1) * sides + k;
      const d = (i + 1) * sides + k2;
      index.push(a, c, b, b, c, d);
    }
  }
  const pole = position.length / 3;
  position.push(base[0], base[1], zTip0 - tipR);
  normal.push(0, 0, -1);
  sArr.push(length);
  const last = (total - 1) * sides;
  for (let k = 0; k < sides; k++) index.push(last + k, pole, last + ((k + 1) % sides));
  // The root end sits inside the rump fillet; close it with a fan so the tube is watertight.
  const root = position.length / 3;
  position.push(base[0], base[1], base[2]);
  normal.push(0, 0, 1);
  sArr.push(0);
  for (let k = 0; k < sides; k++) index.push(root, k, (k + 1) % sides);
  return { position, normal, index, s: sArr };
}

/**
 * Rounded ear (a lens) with a cup, an outline radius `outline(theta)` and one bone. Face normal `n`, up hint `upHint`.
 * P2-052: `form` makes it a real ear rather than a flat disc: thick at the base tapering to a thin top rim (`thickBase`,
 * `thickTip` half thicknesses), and the top rim curling back (`curl`), so it shows a curved profile edge-on.
 */
function earMesh(
  c: V3,
  n: V3,
  r: number,
  halfThick: number,
  cup: number,
  outline: (theta: number) => number,
  upHint: V3,
  form: { thickBase: number; thickTip: number; curl: number; baseCup: number } = { thickBase: halfThick, thickTip: halfThick, curl: 0, baseCup: 1 },
  res: { around: number; face: number; rim: number } = { around: 64, face: 7, rim: 12 },
): { position: number[]; index: number[]; front: boolean[]; rho: number[]; theta: number[] } {
  const w = new THREE.Vector3(...n).normalize();
  const vUp = new THREE.Vector3(...upHint);
  vUp.addScaledVector(w, -vUp.dot(w)).normalize();
  const u = new THREE.Vector3().crossVectors(vUp, w).normalize();
  const M = res.around;
  // Profile from the front centre, out across the flat face, round the rim (a half circle of radius halfThick) and back
  // across the other face: a stadium shape, so the rim is a smooth round edge instead of a few coarse rings.
  const prof: Array<{ rho: number; h: number; front: boolean }> = [];
  const rimR = halfThick / r;
  const flat = 1 - rimR;
  const faceRings = res.face;
  const rimRings = res.rim;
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
    // Thickness: base (theta -PI/2) thick, top thin; blended to a mid value at the centre so the pole stays smooth.
    const bTheta = Math.pow((1 - sy) / 2, 1.3);
    const b = 0.41 + (bTheta - 0.41) * Math.min(1, rho);
    const tk = (form.thickTip + (form.thickBase - form.thickTip) * b) / halfThick;
    // P2-082: the cup closes toward the base (a real ear pinches where it grows out of the head), so the base rim does
    // not flare out away from the skull.
    const cupK = form.baseCup + (1 - form.baseCup) * Math.min(1, Math.max(0, (sy + 0.7) / 1.1));
    const hh = h * tk + cup * rho * rho * cupK - form.curl * rho * rho * rho * Math.max(0, sy) ** 2;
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

/**
 * Merges vertices closer than `tol` (surface nets leaves a few near duplicates a few microns apart; with slightly
 * different skin weights such a sliver edge would stretch hundreds of times its length in a bend) and drops the
 * triangles that collapse.
 */
export function weldMesh<T extends { positions: ArrayLike<number>; normals: ArrayLike<number>; indices: ArrayLike<number> }>(m: T, tol: number): { positions: Float32Array; normals: Float32Array; indices: Uint32Array } {
  const n = m.positions.length / 3;
  const remap = new Uint32Array(n);
  const grid = new Map<string, number[]>();
  const keep: number[] = [];
  const inv = 1 / tol;
  for (let i = 0; i < n; i++) {
    const x = m.positions[i * 3] as number;
    const y = m.positions[i * 3 + 1] as number;
    const z = m.positions[i * 3 + 2] as number;
    const gx = Math.floor(x * inv);
    const gy = Math.floor(y * inv);
    const gz = Math.floor(z * inv);
    let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++) {
      for (let dy = -1; dy <= 1 && found < 0; dy++) {
        for (let dz = -1; dz <= 1 && found < 0; dz++) {
          for (const j of grid.get(`${gx + dx},${gy + dy},${gz + dz}`) ?? []) {
            const o = keep[j] as number;
            if (Math.hypot((m.positions[o * 3] as number) - x, (m.positions[o * 3 + 1] as number) - y, (m.positions[o * 3 + 2] as number) - z) <= tol) {
              found = j;
              break;
            }
          }
        }
      }
    }
    if (found < 0) {
      found = keep.length;
      keep.push(i);
      const key = `${gx},${gy},${gz}`;
      const cellList = grid.get(key);
      if (cellList) cellList.push(found);
      else grid.set(key, [found]);
    }
    remap[i] = found;
  }
  const positions = new Float32Array(keep.length * 3);
  const normals = new Float32Array(keep.length * 3);
  keep.forEach((o, j) => {
    for (let a = 0; a < 3; a++) {
      positions[j * 3 + a] = m.positions[o * 3 + a] as number;
      normals[j * 3 + a] = m.normals[o * 3 + a] as number;
    }
  });
  const idx: number[] = [];
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const a = remap[m.indices[t] as number] as number;
    const b = remap[m.indices[t + 1] as number] as number;
    const c = remap[m.indices[t + 2] as number] as number;
    if (a !== b && b !== c && a !== c) idx.push(a, b, c);
  }
  return { positions, normals, indices: Uint32Array.from(idx) };
}

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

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

/**
 * The torso as ellipsoids (sketch coordinates, unlifted), P2-052: a low slung pear. A flat wide pelvis with two haunch
 * lobes (the wide end, the hips at least 1.4x the shoulders), a belly that hangs low between the legs, a lean narrow
 * chest and a nape that narrows into the wedge of the head. Back top about 0.068 m, belly about 0.018 m (lifted). Shared
 * with the cosmetics (`haunch` lobes scale with `RatParams.haunch`, `nape` with `neck`).
 */
export const TORSO: ReadonlyArray<{ c: V3; r: V3; bone: string; k: number; long: boolean; part?: 'haunch' | 'nape' }> = [
  { c: [0, 0.0402, -0.047], r: [0.0265, 0.026, 0.05], bone: 'hips', k: 0, long: true },
  { c: [0.0212, 0.0345, -0.055], r: [0.0172, 0.021, 0.032], bone: 'hips', k: 0.012, long: false, part: 'haunch' },
  { c: [-0.0212, 0.0345, -0.055], r: [0.0172, 0.021, 0.032], bone: 'hips', k: 0.012, long: false, part: 'haunch' },
  { c: [0, 0.0285, -0.012], r: [0.0235, 0.0175, 0.042], bone: 'spine', k: 0.016, long: true },
  { c: [0, 0.0355, 0.019], r: [0.0192, 0.0186, 0.046], bone: 'chest', k: 0.018, long: true },
  { c: [0, 0.0432, 0.053], r: [0.0168, 0.0162, 0.024], bone: 'chest', k: 0.012, long: false, part: 'nape' },
];

/** Torso ellipsoid of a rat with these params (build widens and deepens it, haunch and neck size their lobes). */
export function torsoPart(t: (typeof TORSO)[number], p: Pick<RatParams, 'build' | 'haunch' | 'neck'>): { c: V3; r: V3 } {
  const bd = p.build;
  const k = t.part === 'haunch' ? p.haunch : t.part === 'nape' ? p.neck : 1;
  // A heavy rat gets wider much more than taller: it stays low slung (the back of a fat rat is not a ball).
  return { c: [t.c[0] * bd, t.c[1], t.c[2]], r: [t.r[0] * bd * k, t.r[1] * Math.pow(bd, 0.55) * k, t.r[2] * (t.long ? Math.sqrt(bd) : 1)] };
}

/**
 * Ear mound (P2-082): a low swell of fur on each side of the crown, `inset` m in and `drop` m under the bottom of the
 * ear's rim, radii rx / ry / rz plus `rk` times the ear radius, blended into the head with `k`. The ears grow out of it,
 * wide on the sides of the head (portrait_haru), and it stays hidden under the ear base.
 */
export const EAR_MOUND = { inset: 0.005, drop: 0.003, rx: 0.005, ry: 0.006, rz: 0.0055, rk: 0, k: 0.01 };

/**
 * Ear seat (P2-082): the cup closes toward the base (`baseCup`) and the base arc (rim points within `arc` rad of the
 * bottom) must be `depth` m inside the head field; if the mound does not already hold it, the ear moves in and down
 * (`inward` x per y) until it does. The bottom `glue` share of the ear follows the head fur's own skin weights.
 */
export const EAR_SEAT = { baseCup: 0.3, depth: 0.0012, arc: 0.2, inward: 0.5, glue: 0.5, roll: 0.4 };

/**
 * Ear frame (P2-082): face normal, rest centre, in-plane up (tilted out by `EAR_SEAT.roll`, so the top splays out like
 * portrait_haru while the base comes in onto the skull) and the rest bottom of the base rim, for ear size `r` (m).
 */
export function earFrame(side: 1 | -1, r: number, lift: number): { nrm: V3; center: V3; up: V3; side: V3; bottom: V3 } {
  const nrm: V3 = [side * 0.6, 0.1, 0.8];
  const nl = Math.hypot(nrm[0], nrm[1], nrm[2]);
  const w: V3 = [nrm[0] / nl, nrm[1] / nl, nrm[2] / nl];
  // Plain up projected into the ear plane, and the in-plane axis that points away from the head.
  let up: V3 = [-w[1] * w[0], 1 - w[1] * w[1], -w[1] * w[2]];
  let ul = Math.hypot(up[0], up[1], up[2]);
  up = [up[0] / ul, up[1] / ul, up[2] / ul];
  const out: V3 = [side * (up[1] * w[2] - up[2] * w[1]), side * (up[2] * w[0] - up[0] * w[2]), side * (up[0] * w[1] - up[1] * w[0])];
  const ca = Math.cos(EAR_SEAT.roll);
  const sa = Math.sin(EAR_SEAT.roll);
  up = [up[0] * ca + out[0] * sa, up[1] * ca + out[1] * sa, up[2] * ca + out[2] * sa];
  ul = Math.hypot(up[0], up[1], up[2]);
  up = [up[0] / ul, up[1] / ul, up[2] / ul];
  const center: V3 = [side * EAR.x, EAR.y + lift + r * 1.02, EAR.z];
  // The base rim: about 1.09 r below the centre in the plane, pushed along the normal by the cup and the thick base.
  const off = 0.109 * r + 0.0017;
  const bottom: V3 = [center[0] - up[0] * 1.09 * r + w[0] * off, center[1] - up[1] * 1.09 * r + w[1] * off, center[2] - up[2] * 1.09 * r + w[2] * off];
  return { nrm, center, up, side: out, bottom };
}

/** Socket rest positions (sketch coordinates, unlifted) on the torso axis, so a cosmetic scaled by build stays on the fur. */
/**
 * P6-019: the low detail rat (`RatParams.detail`, a prisoner of the mass escort): at most 15k triangles. `cell` is the body grid
 * (m at scale 1, about 1.9 times the full rat's), `segments` the share of the small parts' segments, `ear` the ear's rings.
 */
export const LOW_DETAIL = { cell: 0.0036, segments: 0.5, ear: { around: 24, face: 3, rim: 6 } } as const;

export const TORSO_SOCKETS = { body: [0, 0.038, -0.005] as V3, neck: [0, 0.0435, 0.053] as V3 };

/** Snout (P2-052): where the head's wedge starts (model z) and its length at `snout` 1. Points past the start stretch. */
export const SNOUT = { z0: 0.101, len: 0.0485 } as const;
export const snoutZ = (z: number, snout: number): number => (z <= SNOUT.z0 ? z : SNOUT.z0 + (z - SNOUT.z0) * snout);

/** Skin weight tuning (P2-051), exported for the stretch tests: spine hand over half width in spine bone lengths, relax passes. */
export const SKIN_TUNING = { spineW: 1.5, smoothPasses: 3, linear: false, leanNear: 0, leanFar: 0.03, leanMax: 1, leanHind: 1, narrow: 0.75, bdCap: 1.3, soft: 0.004, legTop: 0.01, armTop: 0, armW: 0.006, range: 0.0035, relaxTarget: 1.8, relaxPasses: 200 };

export type BodyGroup = 'torso' | 'jaw' | 'tailRoot' | 'legFL' | 'legFR' | 'legHL' | 'legHR';
export interface BodyPrim {
  f: Sdf;
  group: BodyGroup;
  /** Blend radius when this primitive is unioned into everything before it. */
  k: number;
  /** Bounding sphere (cx, cy, cz, radius): far from it the primitive cannot matter, so it is not evaluated. */
  bound: [number, number, number, number];
}

/**
 * The blended body field of a rat (model space, lifted): torso, head, snout, jaw, tail root and legs, each primitive in a
 * body part. Shared by the mesher and the cloth cosmetics (`cosmetics.ts` drapes the haori on it, so it follows the
 * haunches and shoulders exactly).
 */
export function ratBodyField(p: RatParams, skel: RatSkeletonDef): { prims: BodyPrim[]; body: Sdf; legDist: Sdf; sz: (z: number) => number; tipZ: number } {
  const L = skel.lift;
  const bd = p.build;
  const head = (name: string): V3 => {
    const d = skel.bones.find((q) => q.name === name);
    if (!d) throw new Error(`rat skeleton has no bone ${name}`);
    return d.head;
  };
  const at = (x: number, y: number, z: number): V3 => [x, y + L, z];
  const prims: BodyPrim[] = [];
  const P = (f: Sdf, group: BodyGroup, k: number, bound: [number, number, number, number]): void => {
    prims.push({ f, group, k, bound });
  };
  const ell = (c: V3, r: V3, group: BodyGroup, k: number): void => P(ellipsoid(c, r), group, k, [c[0], c[1], c[2], Math.max(r[0], r[1], r[2])]);
  const cone = (a: V3, b: V3, ra: number, rb: number, group: BodyGroup, k: number): void =>
    P(roundCone(a, b, ra, rb), group, k, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2 + Math.max(ra, rb)]);
  // Torso: the pear (TORSO), each ellipsoid sized by build, haunch and neck.
  for (const t of TORSO) {
    const q = torsoPart(t, p);
    ell(at(q.c[0], q.c[1], q.c[2]), q.r, 'torso', t.k);
  }
  // Head: a flat skull, a long tapering snout that points slightly down, a smaller lower jaw under it.
  const sz = (z: number): number => snoutZ(z, p.snout);
  const tipZ = sz(SNOUT.z0 + SNOUT.len);
  ell(at(0, 0.0485, 0.085), [0.0172, 0.0152, 0.032], 'torso', 0.014);
  cone(at(0, 0.0472, SNOUT.z0), at(0, 0.0442, tipZ), 0.0106, 0.0031, 'torso', 0.014);
  cone(at(0, 0.0395, 0.097), at(0, 0.0368, sz(0.131)), 0.0062, 0.0028, 'jaw', 0.003);
  // Ear mounds (P2-082): a low swell of fur on each side of the crown where the ear grows out, so the ears can sit wide
  // on the sides of the head (portrait_haru) and still be seated in the skin.
  // It sits just inside the bottom of the ear's rim (where `earMesh` puts it for this ear size), a little in and down.
  for (const side of [1, -1] as const) {
    const m = EAR_MOUND;
    const r = EAR.r * p.earSize;
    const b = earFrame(side, r, L).bottom;
    ell([b[0] - side * m.inset, b[1] - m.drop, b[2]], [m.rx + m.rk * r, m.ry + m.rk * r, m.rz + m.rk * r], 'torso', m.k);
  }
  // Tail root: a fillet so the tail grows out of the rump (it bends with the first tail bone, so the tube never kinks out of it).
  cone(at(0, 0.042, -0.075), at(0, 0.0408, -0.102), 0.0125, 0.0092, 'tailRoot', 0.008);
  /** Limb girth follows the build, a little less than the body does (Gonzo's legs are thick, Ginko's fine). */
  const limb = Math.pow(bd, 0.75);
  // Legs (rest positions from the skeleton). Slender limbs that come out from under the body, never cones or stumps: the
  // upper arm is mostly inside the chest, the forearm a thin rod to the wrist; the thigh is mostly the haunch (torso), the
  // shin a thin rod to the heel. The hand and the long hind foot are separate smooth parts (below).
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const gf: BodyGroup = side === 1 ? 'legFL' : 'legFR';
    const gh: BodyGroup = side === 1 ? 'legHL' : 'legHR';
    const fu = head(`upperArm${s}`);
    const fk = head(`forearm${s}`);
    const fw = head(`paw${s}`);
    cone(fu, [fk[0], fk[1] + 0.002, fk[2] + 0.001], 0.0063 * bd, 0.0048 * limb, gf, 0.007);
    cone(fk, [fw[0], fw[1] + 0.0028, fw[2] + 0.0008], 0.0043 * limb, 0.0032 * limb, gf, 0.004);
    const hu = head(`thigh${s}`);
    const hk = head(`shin${s}`);
    const heel = head(`foot${s}`);
    ell([hu[0], hu[1] - 0.012, hu[2] - 0.003], [0.0098 * bd, 0.0135, 0.0135], gh, 0.01);
    cone(hk, [heel[0], heel[1] + 0.0028, heel[2]], 0.0055 * limb, 0.0037 * limb, gh, 0.004);
  }
  const legPrims = prims.filter((q) => q.group.startsWith('leg'));
  const legDist = (x: number, y: number, z: number): number => {
    let d = 1;
    for (const q of legPrims) d = Math.min(d, q.f(x, y, z));
    return d;
  };
  const body: Sdf = (x, y, z) => {
    let d = (prims[0] as BodyPrim).f(x, y, z);
    for (let i = 1; i < prims.length; i++) {
      const q = prims[i] as BodyPrim;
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

  return { prims, body, legDist, sz, tipZ };
}

/** Builds the smooth rat for `p`. Bone data comes from the model so this stays free of its tables. */
export function buildRatShape(p: RatParams, bones: ShapeBones): RatShape {
  const L = bones.skel.lift;
  const TAIL_BASE_Z = bones.skel.tailBase[2];
  const bi = bones.index;
  const bd = p.build;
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
  // The blended body: primitives, each in a body part (a chain of bones, see `skinning.ts`).
  const skel = bones.skel;
  const head = (name: string): V3 => {
    const d = skel.bones.find((q) => q.name === name);
    if (!d) throw new Error(`rat skeleton has no bone ${name}`);
    return d.head;
  };
  const tailOf = (name: string): V3 => skel.bones.find((q) => q.name === name)?.tail ?? head(name);
  const { prims, body, legDist, sz, tipZ } = ratBodyField(p, skel);
  type Group = BodyGroup;
  const at = (x: number, y: number, z: number): V3 => [x, y + L, z];

  // Skin weights. Each part is a chain: a centre line, its bones in order and the joints that hand a vertex from one bone to
  // the next. The spine hand overs are wide (1.5 bone lengths, wider on a fat rat) so a 30 degree bend of one spine bone
  // spreads over the whole flank instead of creasing it; legs hand over in a few mm at elbow, knee, wrist and ankle.
  interface Chain {
    line: P3[];
    cum: number[];
    bones: number[];
    joints: Joint[];
    /** Soft projection length (m), see polylineParamSoft. */
    soft?: number;
  }
  const chain = (names: string[], line: P3[], widths: number[], centers?: number[]): Chain => {
    const cum = polylineLengths(line);
    // Joint j sits at the head of bone j (j >= 1), found by its position along the line.
    const joints: Joint[] = [];
    for (let j = 1; j < names.length; j++) {
      const h = head(names[j] as string);
      const c = centers?.[j - 1] ?? polylineParam(line, cum, h[0], h[1], h[2]);
      joints.push({ c, w: widths[j - 1] as number });
    }
    return { line, cum, bones: names.map((n) => bi(n)), joints };
  };
  /** A chain entry that means "the torso's own weights here" instead of one bone. */
  const TORSO_SKIN = -1;
  const spineH = Math.hypot(...(sub3(tailOf('spine0'), head('spine0')) as [number, number, number]));
  const spineW = SKIN_TUNING.spineW * spineH * Math.min(SKIN_TUNING.bdCap, Math.max(1, bd));
  const torsoNames = ['hips', ...skel.spine, ...skel.neck, 'skull'];
  const torsoLine: P3[] = [[0, head('spine0')[1], TAIL_BASE_Z], ...[...skel.spine, ...skel.neck, 'skull'].map((n) => head(n)), tailOf('skull')];
  const torsoChain = chain(torsoNames, torsoLine, [...skel.spine.map(() => spineW), 0.008, 0.006, 0.008]);
  torsoChain.soft = SKIN_TUNING.soft;
  if (SKIN_TUNING.linear) for (let j = 0; j < skel.spine.length; j++) (torsoChain.joints[j] as Joint).linear = true;
  // The tail: hips, then the tail bones. Measured straight back from the tail base (the rest tail is straight).
  const tailNames = ['hips', ...skel.tail];
  const tailJoint0 = { c: 0.006, w: 0.006 };
  const tailJoints: Joint[] = [tailJoint0, ...skel.tail.slice(1).map((_, i) => ({ c: (i + 1) * skel.tailSeg, w: 0.9 * skel.tailSeg }))];
  const tailBonesI = tailNames.map((n) => bi(n));
  const tailShares: number[] = [];
  const tailSkinAt = (s: number, inf: Influences, scale = 1): void => {
    chainShares(s, tailJoints, tailShares);
    for (let k = 0; k < tailShares.length; k++) inf.add(tailBonesI[k] as number, scale * (tailShares[k] as number));
  };
  const legChain = (names: string[]): Chain => {
    const line: P3[] = [...names.map((n) => head(n)), tailOf(names[names.length - 1] as string)];
    const c = chain(names, line, names.slice(1).map((n) => (/^(forearm|shin)/.test(n) ? 0.005 : n.startsWith('upperArm') ? SKIN_TUNING.armW : 0.003)));
    // Front legs: the top of the arm is torso skin (it follows the spine exactly like the chest round it); the hand over to
    // the upper arm sits 8 mm down from the shoulder joint, at the armpit where the leg comes out of the body.
    if (names[0]?.startsWith('shoulder')) {
      (c.joints[0] as Joint).c += SKIN_TUNING.armTop;
      c.bones[0] = TORSO_SKIN;
    }
    return c;
  };
  // Hind legs: the top of the haunch muscle is torso skin too (it is fixed to the pelvis); the thigh takes over 5 mm under
  // the hip joint, so a bend of the lumbar spine never tears the haunch away from the flank.
  const hindChain = (names: string[]): Chain => {
    const h0 = head(names[0] as string);
    const top: P3 = [h0[0], h0[1] + 0.02, h0[2]];
    const line: P3[] = [top, ...names.map((n) => head(n)), tailOf(names[names.length - 1] as string)];
    const cum = polylineLengths(line);
    const joints: Joint[] = [{ c: 0.02 + 0.005, w: SKIN_TUNING.legTop }];
    for (let j = 1; j < names.length; j++) {
      const h = head(names[j] as string);
      joints.push({ c: polylineParam(line, cum, h[0], h[1], h[2]), w: j === 1 ? 0.005 : 0.003 });
    }
    return { line, cum, bones: [TORSO_SKIN, ...names.map((n) => bi(n))], joints };
  };
  const chains: Partial<Record<Group, Chain>> = {
    torso: torsoChain,
    legFL: legChain(skel.frontLeg.L),
    legFR: legChain(skel.frontLeg.R),
    legHL: hindChain(skel.hindLeg.L),
    legHR: hindChain(skel.hindLeg.R),
  };
  const shares: number[] = [];
  const torsoShares: number[] = [];
  /** 0..1: share of a leg's lower bones handed to its upper leg bone (see bodyInfluences). */
  let upperOnly = 0;
  const chainSkinAt = (c: Chain, x: number, y: number, z: number, inf: Influences, scale: number): void => {
    chainShares(polylineParam(c.line, c.cum, x, y, z, c.soft), c.joints, shares);
    if (upperOnly > 0) {
      // The first real leg bone (upper arm or thigh) is index 1; everything after it gives up `upperOnly` of its share.
      for (let k = 2; k < shares.length; k++) {
        const give = (shares[k] as number) * upperOnly;
        shares[k] = (shares[k] as number) - give;
        shares[1] = (shares[1] as number) + give;
      }
    }
    for (let k = 0; k < shares.length; k++) {
      const b = c.bones[k] as number;
      const w = scale * (shares[k] as number);
      if (b === TORSO_SKIN) {
        if (!(w > 0)) continue;
        // Skin that belongs to the torso at that point (the top of a leg, see legChain and hindChain).
        torsoSkinAt(x, y, z, inf, w);
      } else inf.add(b, w);
    }
  };
  // Near a leg the torso skin leans toward the bone the leg hangs off (the shoulders' spine bone, the hips), over about
  // 2.5 cm round the leg: then the leg and the flank round it move together when the spine bends (no tear at the armpit
  // or the haunch), and the lean fades out slowly enough that it makes no crease of its own.
  const near = { front: 0, hind: 0 };
  // Near a leg the spine hand overs narrow (from 1.5 to 1 spine bone length, smoothly over the last 3 cm to the leg), so the
  // flank there is shared by three spine bones at most and the leg bone keeps a slot of the four influence budget: no
  // weight is dropped, so there is no step in the skin where the kept four change.
  const jointsFull = torsoChain.joints.map((j) => ({ ...j }));
  const leanJoints = jointsFull.map((j) => ({ ...j }));
  const torsoSkinAt = (x: number, y: number, z: number, out: Influences, w: number): void => {
    const s0 = polylineParam(torsoChain.line, torsoChain.cum, x, y, z, torsoChain.soft);
    const lam = Math.min(1, Math.max(near.front, near.hind));
    let joints: Joint[] = torsoChain.joints;
    if (lam > 0) {
      for (let j = 0; j < jointsFull.length; j++) {
        const full = jointsFull[j] as Joint;
        const narrow = j < skel.spine.length ? Math.min(full.w, SKIN_TUNING.narrow * spineH) : full.w;
        (leanJoints[j] as Joint).w = full.w + (narrow - full.w) * lam;
      }
      joints = leanJoints;
    }
    chainShares(s0, joints, torsoShares);
    for (let j = 0; j < torsoShares.length; j++) out.add(torsoChain.bones[j] as number, w * (torsoShares[j] as number));
  };
  const GROUPS: Group[] = ['torso', 'jaw', 'tailRoot', 'legFL', 'legFR', 'legHL', 'legHR'];
  const groupW = new Map<Group, number>();
  const WEIGHT_RANGE = SKIN_TUNING.range;
  const tree = new BoneTree(skel.bones.map((b) => (b.parent ? bi(b.parent) : -1)));
  const inf = new Influences(tree);
  /** Influences of a point on the body surface: each part pulls with exp(-distance to its nearest primitive), split along its chain. */
  const LEAN_NEAR = SKIN_TUNING.leanNear;
  const LEAN_FAR = SKIN_TUNING.leanFar;
  const bodyInfluences = (x: number, y: number, z: number): Influences => {
    groupW.clear();
    let dFront = 1;
    let dHind = 1;
    for (const q of prims) {
      const bb = q.bound;
      const lim = WEIGHT_RANGE * 9 + bb[3];
      const dx = x - bb[0];
      const dy = y - bb[1];
      const dz = z - bb[2];
      if (dx * dx + dy * dy + dz * dz > lim * lim) continue;
      const d = Math.max(0, q.f(x, y, z));
      const w = Math.exp(-d / WEIGHT_RANGE);
      groupW.set(q.group, Math.max(groupW.get(q.group) ?? 0, w));
      if (q.group === 'legFL' || q.group === 'legFR') dFront = Math.min(dFront, d);
      else if (q.group === 'legHL' || q.group === 'legHR') dHind = Math.min(dHind, d);
    }
    near.front = SKIN_TUNING.leanMax * smooth(LEAN_FAR, LEAN_NEAR, dFront);
    near.hind = SKIN_TUNING.leanHind * smooth(LEAN_FAR, LEAN_NEAR, dHind);
    inf.clear();
    const gT = groupW.get('torso') ?? 0;
    for (const g of GROUPS) {
      const w = groupW.get(g) ?? 0;
      if (w < 1e-4) continue;
      const c = chains[g];
      if (g === 'torso') torsoSkinAt(x, y, z, inf, w);
      else if (c) {
        // Torso skin that only brushes a forearm or a shin (a fat belly over the elbow) follows the upper leg instead.
        upperOnly = 1 - smooth(0.35, 0.6, w / (w + gT));
        chainSkinAt(c, x, y, z, inf, w);
        upperOnly = 0;
      }
      else if (g === 'jaw') inf.add(bi('jaw'), w);
      else if (g === 'tailRoot') tailSkinAt(TAIL_BASE_Z - z, inf, w);
    }
    if (inf.bones.length === 0) inf.add(bi('hips'), 1);
    return inf;
  };

  /** The stretch test bends: every spine bone 30 degrees up, down and to one side, about its own head. */
  const spineBends = (): Bend[] => {
    const parentOf = skel.bones.map((b2) => (b2.parent ? bi(b2.parent) : -1));
    const out: Bend[] = [];
    for (const name of skel.spine) {
      const k = bi(name);
      const moves = new Uint8Array(skel.bones.length);
      for (let b2 = 0; b2 < skel.bones.length; b2++) {
        for (let q = b2; q >= 0; q = parentOf[q] as number) {
          if (q === k) {
            moves[b2] = 1;
            break;
          }
        }
      }
      const pivot = head(name);
      for (const [axis, angle] of [[[1, 0, 0], Math.PI / 6], [[1, 0, 0], -Math.PI / 6], [[0, 1, 0], Math.PI / 6], [[0, 1, 0], -Math.PI / 6]] as const) {
        out.push({ pivot, axis, angle, moves });
      }
    }
    return out;
  };

  // P2-141 flour dust (Obaa Miso): dusted from above at the front (crown, snout, nape, shoulders), on the chest under the
  // chin and low on the forelegs; soft blotches plus fine specks, never on the eyes (they are their own surface).
  const flourC = new THREE.Color(0xeee8dc);
  const flourAt = (x: number, y: number, z: number, ny: number): number => {
    if (!(p.flour > 0)) return 0;
    // Crown and snout from above (the head starts about z 0.06), the chest under the chin, the forepaws and wrists.
    const head = smooth(0.062, 0.08, z);
    const top = smooth(0.25, 0.85, ny) * head * 0.6;
    const chest = smooth(0.05, 0.075, z) * smooth(-0.2, -0.7, ny) * 0.6;
    const legs = smooth(0.016 + L, 0.006 + L, y) * smooth(0.01, 0.035, z) * 0.8;
    const where = Math.min(1, top + chest + legs);
    if (where <= 0) return 0;
    const blot = smooth(0.46, 0.64, noise(x * 130 + 17, y * 130 + 5, z * 110));
    const speck = smooth(0.66, 0.8, noise(x * 800 + 3, y * 800, z * 700));
    return Math.min(0.8, p.flour * where * Math.min(1, blot * 0.7 + speck * 0.6));
  };
  // P7-169 grizzle (Tetsu the elder): silver white hairs dense on the snout and the chin, frosting the cheeks and round the
  // eyes, ticked over the crown and the nape from above; never low on the forelegs (the face only, above the paws).
  const grizC = new THREE.Color(0xe6e3dc);
  const grizzleAt = (x: number, y: number, z: number, ny: number): number => {
    const g = p.grizzle ?? 0;
    if (!(g > 0)) return 0;
    const high = smooth(0.026 + L, 0.034 + L, y);
    const face = smooth(0.08, 0.102, z) * high;
    const snout = smooth(sz(0.106), sz(0.122), z) * high;
    const crown = smooth(0.045, 0.072, z) * smooth(0.2, 0.75, ny) * 0.55;
    const where = Math.min(1, face * 0.6 + snout * 0.4 + crown);
    if (where <= 0) return 0;
    const hair = smooth(0.32, 0.72, noise(x * 900 + 11, y * 900 + 7, z * 800));
    const soft = smooth(0.3, 0.7, noise(x * 160 + 31, y * 160, z * 140));
    return Math.min(0.9, g * where * (0.45 + 0.35 * hair + 0.2 * soft));
  };
  // P7-216: the grizzle also greys the whole coat: grey hairs ticked over the back, the flanks and the haunches (a
  // salt and pepper frost, densest over the nape and the shoulders), so the old rat reads grey at the ceremony's distance.
  // Grey hairs, not white: the coat greys while the face frosts white, so he never reads as a pale rat.
  const coatGrizC = new THREE.Color(0x868c94);
  const coatGrizzleAt = (x: number, y: number, z: number, ny: number): number => {
    const g = p.grizzle ?? 0;
    if (!(g > 0)) return 0;
    const coat = smooth(0.03 + L, 0.046 + L, y) * smooth(-0.6, 0.1, ny) * smooth(-0.118, -0.095, z);
    if (coat <= 0) return 0;
    const nape = smooth(0.0, 0.03, z) * (1 - smooth(0.07, 0.09, z));
    const hair = smooth(0.4, 0.78, noise(x * 950 + 41, y * 950 + 3, z * 850 + 17));
    const patch = smooth(0.35, 0.75, noise(x * 120 + 5, y * 120 + 13, z * 100));
    return Math.min(0.6, g * coat * (0.05 + 0.45 * hair + 0.06 * patch + 0.15 * nape));
  };
  // P7-216 silver (Ginko as the oyabun): a cool steel cast and dark ticked guard hairs over the pale coat, so the coat reads
  // silver, not white, in the den's warm light (the belly and the face stay pale).
  const steelC = new THREE.Color(0x48515e);
  const coolC = new THREE.Color(0xa9b4c4);
  const silverAt = (x: number, y: number, z: number, ny: number): number => {
    const s = p.silver ?? 0;
    if (!(s > 0)) return 0;
    const coat = smooth(0.032 + L, 0.05 + L, y) * smooth(-0.5, 0.2, ny) * smooth(-0.118, -0.095, z) * (1 - smooth(0.095, 0.115, z));
    if (coat <= 0) return 0;
    const hair = smooth(0.42, 0.8, noise(x * 950 + 23, y * 950 + 9, z * 850 + 5));
    return Math.min(0.75, s * coat * (0.18 + 0.6 * hair));
  };
  const furColor: ColorFn = (x, y, z, _nx, ny) => {
    // Belly lighter, back a little darker; a cream muzzle and chin; a soft mottle so the coat is not a flat tint.
    const up = smooth(0.026, 0.06, y) * (1 - 0.35 * smooth(0, -0.7, ny));
    tmp.copy(bellyC).lerp(furC, Math.min(1, up));
    const back = smooth(0.06, 0.074, y) * 0.2;
    tmp.lerp(darkFur, back);
    const muzzle = smooth(sz(0.112), sz(0.134), z) * smooth(0.0495 + L, 0.0415 + L, y);
    const chin = smooth(0.0445 + L, 0.039 + L, y) * smooth(0.092, 0.112, z);
    tmp.lerp(creamC, Math.max(muzzle * 0.5, chin * 0.8));
    const n1 = noise(x * 170, y * 170, z * 120) - 0.5;
    const n2 = noise(x * 520 + 9, y * 520, z * 380) - 0.5;
    const m = 1 + n1 * 0.14 + n2 * 0.1;
    tmp.multiplyScalar(m);
    const fl = flourAt(x, y, z, ny);
    if (fl > 0) tmp.lerp(flourC, fl);
    const cg = coatGrizzleAt(x, y, z, ny);
    if (cg > 0) tmp.lerp(coatGrizC, cg);
    const gz = grizzleAt(x, y, z, ny);
    if (gz > 0) tmp.lerp(grizC, gz);
    if ((p.silver ?? 0) > 0) {
      tmp.lerp(coolC, 0.2 * (p.silver ?? 0) * smooth(0.026, 0.06, y));
      const sv = silverAt(x, y, z, ny);
      if (sv > 0) tmp.lerp(steelC, sv);
    }
    return tmp;
  };
  const legColor: ColorFn = (x, y, z, nx, ny, nz) => {
    furColor(x, y, z, nx, ny, nz);
    tmp.lerp(legFur, smooth(0.004, -0.0005, legDist(x, y, z)) * smooth(0.035 + L, 0.02 + L, y));
    const fl = flourAt(x, y, z, ny);
    if (fl > 0) tmp.lerp(flourC, fl);
    return tmp;
  };

  const F = new Parts();
  const E = new Parts();
  // P6-019: the low detail rat: a coarser body grid, and the small parts with half their segments (`seg`).
  const low = p.detail === 'low';
  const seg = (n: number): number => (low ? Math.max(4, Math.round(n * LOW_DETAIL.segments)) : n);

  // Body mesh (grid cell 1.5 mm; the field only needs sampling near the surface).
  // A fat build has more surface: a slightly larger cell keeps every rat inside the 60k triangle budget (Gonzo 1.3).
  const cell = (low ? LOW_DETAIL.cell : 0.0019 * Math.min(1.7, Math.max(1, 1 / p.scale))) * Math.max(1, Math.pow(bd, 0.3));
  // Bounds grow with the build so a fat rat's back is not cut flat by the grid (Gonzo's haunch reaches 0.112 m).
  const top = Math.max(0.105, 0.0505 + L + 0.0415 * bd + 0.006);
  const wide = Math.max(0.07, 0.033 * bd + 0.02);
  const m = weldMesh(polygonize(body, { min: [-wide, 0.0, -0.125], max: [wide, top, 0.162], cell }), cell * 0.02);
  {
    const nv = m.positions.length / 3;
    const si = new Uint16Array(nv * 4);
    const sw = new Float32Array(nv * 4);
    for (let v = 0; v < nv; v++) bodyInfluences(m.positions[v * 3] as number, m.positions[v * 3 + 1] as number, m.positions[v * 3 + 2] as number).write(si, sw, v, bi('hips'));
    // Relax the weights over the surface: no hard step is left where two parts of the field meet (no creases in a bend).
    smoothSkin(m.indices, si, sw, SKIN_TUNING.smoothPasses, 0.5, undefined, m.positions, tree);
    // Then the few creases left are relaxed directly against the rig's own test: each spine bone bent 30 degrees (flex,
    // extend, to the side) must stretch no edge to twice its length; aim a little under that.
    if (SKIN_TUNING.relaxTarget > 0) {
      const edges = uniqueEdges(m.indices, nv);
      relaxStretch(m.positions, edges, si, sw, spineBends(), SKIN_TUNING.relaxTarget, SKIN_TUNING.relaxPasses, tree);
    }
    F.add(m.positions, m.indices, m.normals, { skinIndex: si, skinWeight: sw }, legColor, undefined, 'body');
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Nose, teeth, mouth, scar (all hug the surface).
  const headSkin: Skin = () => [[bi('skull'), 1]];
  const noseC = skinC.clone().lerp(new THREE.Color(0x4a2a30), 0.35);
  {
    const nose = ellipsoidMesh(at(0, 0.0446, tipZ + 0.0017), [0.0047, 0.0041, 0.0044], seg(16), seg(12));
    F.add(nose.position, nose.index, null, headSkin, () => noseC, undefined, 'nose');
  }
  const toothC = p.goldTooth ? new THREE.Color(0xd9a82a) : new THREE.Color(0xe9dfc2);
  for (const side of [1, -1] as const) {
    // The incisors hang from the underside of the snout tip (found on the field, so they never float under it).
    const tz = tipZ - 0.0072 * p.snout;
    const under = snapToSurface(body, at(side * 0.0019, 0.036, tz));
    const tooth = ellipsoidMesh([under[0], under[1] - 0.0012, under[2]], [0.0013, 0.0027, 0.0011], seg(12), seg(10));
    F.add(tooth.position, tooth.index, null, headSkin, () => (side === 1 && p.goldTooth ? toothC : p.goldTooth ? new THREE.Color(0xe6c14a) : toothC));
  }
  // Mouth: a dark line from under the nose, down the philtrum, then out along each side of the jaw.
  const mouthPts: V3[] = [];
  const mouthSide = (side: 1 | -1): V3[] => {
    const raw: V3[] = (
      [
        [0, 0.0432, 0.1498],
        [0, 0.0405, 0.1472],
        [side * 0.0026, 0.0382, 0.1442],
        [side * 0.0068, 0.0376, 0.1385],
        [side * 0.0112, 0.0381, 0.1315],
        [side * 0.0148, 0.0394, 0.124],
        [side * 0.0168, 0.0408, 0.1175],
      ] as V3[]
    ).map((q) => at(q[0], q[1] - 0.0012, sz(q[2])));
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
    // Tagged for the face rig (P2-073): the fur shader lifts the corners into a small smile (or drops them in a pout).
    F.add(tube.position, tube.index, null, headSkin, () => mouthC, undefined, 'mouth');
  }
  if (p.scar) {
    // A long pale, stitched scar from beside the eye down across the snout (portrait_tetsu).
    const scarC = new THREE.Color(0xf0d2c4);
    const raw: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      raw.push(at(0.0108 - t * 0.0198, 0.0565 - t * 0.0085, sz(0.1005 + t * 0.029)));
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
    const r = EAR.r * p.earSize;
    const damaged = p.earDamage > 0 && (p.earDamageSide === 'left') === (side === 1);
    // Set well back on the skull, apart from each other and turned out, so the head reads as a wedge and not a ball.
    const frame = earFrame(side, r, L);
    const nrm = frame.nrm;
    const center0 = frame.center;
    // Bite direction: top outer rim. Find the polar angle whose in-plane direction points there.
    const w = new THREE.Vector3(...nrm).normalize();
    const vUp = new THREE.Vector3(...frame.up);
    const uAx = new THREE.Vector3().crossVectors(vUp, w).normalize();
    const want = new THREE.Vector3(side * 0.75, 1, 0.15).normalize();
    const biteAt = Math.atan2(want.dot(vUp), want.dot(uAx));
    const half = 0.3 + 0.7 * p.earDamage;
    const depth = 0.1 + 0.75 * p.earDamage;
    const outline = (theta: number): number => {
      // Big, rounded and a little taller than wide (the portraits), a touch wider at the top than at the base.
      const cx = Math.cos(theta) / 0.86;
      const cy = Math.sin(theta) / 1.04;
      let o = 1 / Math.sqrt(cx * cx + cy * cy);
      o *= 1 - 0.05 * Math.sin(theta);
      o += 0.06 * Math.exp(-(((theta - Math.PI / 2) / 0.6) ** 2));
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
    // P2-082: seat the ear into the head. Its base arc (the bottom of the rim) moves in and down until every point of it
    // is EAR_SEAT.depth inside the body field, so no gap shows from any angle.
    const seatDir = new THREE.Vector3(-side * EAR_SEAT.inward, -1, 0).normalize();
    const earAt = (c: V3): ReturnType<typeof earMesh> => earMesh(c, nrm, r, 0.0013, 0.0055, outline, frame.up, { thickBase: 0.0035, thickTip: 0.0009, curl: 0.0032, baseCup: EAR_SEAT.baseCup }, low ? LOW_DETAIL.ear : undefined);
    const trial = earAt(center0);
    const baseIdx: number[] = [];
    for (let k = 0; k < trial.rho.length; k++) {
      const th = trial.theta[k] as number;
      const dth = Math.abs(Math.atan2(Math.sin(th + Math.PI / 2), Math.cos(th + Math.PI / 2)));
      if ((trial.rho[k] as number) >= 0.999 && dth <= EAR_SEAT.arc) baseIdx.push(k);
    }
    const worstBase = (k: number): number => {
      let m = -Infinity;
      for (const i of baseIdx) m = Math.max(m, body((trial.position[i * 3] as number) + seatDir.x * k, (trial.position[i * 3 + 1] as number) + seatDir.y * k, (trial.position[i * 3 + 2] as number) + seatDir.z * k));
      return m;
    };
    // The first shift (in 0.25 mm steps) that seats the whole base arc: the field is not monotonic along the path (the
    // arc can leave the ear mound on the way down), so no bisection.
    let hi = 0;
    while (hi < 0.03 && worstBase(hi) > -EAR_SEAT.depth) hi += 0.00025;
    (globalThis as { __earDbg?: string[] }).__earDbg?.push(`${p.id} shift ${hi.toFixed(4)}`);
    const center: V3 = [center0[0] + seatDir.x * hi, center0[1] + seatDir.y * hi, center0[2] + seatDir.z * hi];
    // A deep cup (5.5 mm at the rim), a thick base tapering to a thin top rim that curls back (verifier, P2-052).
    const ear = earAt(center);
    // The lowest base rim point, for the skin hand over and the fur root.
    let bottom: V3 = [0, Infinity, 0];
    for (const i of baseIdx) if ((ear.position[i * 3 + 1] as number) < bottom[1]) bottom = [ear.position[i * 3] as number, ear.position[i * 3 + 1] as number, ear.position[i * 3 + 2] as number];
    // Skin: the base follows the head fur under it (its own body weights), the ear bone takes over up the ear, so a big
    // head turn or a neck bend never pulls the ear off the skin (P2-053 verifier) and the ear still swivels.
    const earSkin = (x: number, y: number, z: number): Array<[number, number]> => {
      const hb = (x - bottom[0]) * vUp.x + (y - bottom[1]) * vUp.y + (z - bottom[2]) * vUp.z;
      const k = smooth(EAR_SEAT.glue * r * 0.15, EAR_SEAT.glue * r, hb);
      const fi = bodyInfluences(bottom[0], bottom[1] - 0.001, bottom[2]);
      const out: Array<[number, number]> = fi.bones.map((b2, j) => [b2, (fi.weights[j] as number) * (1 - k)] as [number, number]);
      const sum = fi.weights.reduce((a2, b2) => a2 + b2, 0) || 1;
      for (const o of out) o[1] /= sum;
      out.push([bi(bone), k]);
      return out;
    };
    // No separate fur root: the ear mound in the body field (EAR_MOUND) is the swell of fur the ear grows out of.
    F.markNext(side === 1 ? 'earBaseL' : 'earBaseR', baseIdx);
    const furYoff = (y: number): number => 0.25 + 0.2 * smooth(0.07, 0.1, y);
    const earIdx = ear.index;
    const mesh = { position: ear.position, index: earIdx };
    let vi = 0;
    F.add(mesh.position, mesh.index, null, earSkin, (x, y, z) => {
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
    }, undefined, bone);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Paws (P2-052): hand-like front paws (a palm, four fingers and a thumb nub on the inside) and long hind feet that lie
  // flat from the heel to the toes (a sole and five toes). Skinned along the leg chain like the leg itself.
  const FINGERS = 4;
  const FOOT_TOE_OUT = 0.16;
  const TOES = 5;
  const fingerC = skinC.clone().lerp(new THREE.Color(0xf0c4bf), 0.15);
  for (const side of [1, -1] as const) {
    const sd = side === 1 ? 'L' : 'R';
    const legSkin = (c: Chain): Skin => (x, y, z) => {
      const i2 = new Influences();
      chainSkinAt(c, x, y, z, i2, 1);
      return i2.bones.map((b2, k) => [b2, i2.weights[k] as number] as [number, number]);
    };
    /** A digit: a slim bead that reaches forward and dips to the floor at its tip. `ang` turns it out (+) from straight ahead. */
    const digit = (base: V3, ang: number, len: number, r: number, skin: Skin, tag: string, col: THREE.Color): void => {
      const dir: V3 = [side * Math.sin(ang), -0.22, Math.cos(ang)];
      const dl = Math.hypot(dir[0], dir[1], dir[2]);
      const c: V3 = [base[0] + (dir[0] / dl) * len * 0.5, Math.max(r * 0.75 + 0.0004, base[1] + (dir[1] / dl) * len * 0.5), base[2] + (dir[2] / dl) * len * 0.5];
      const bead = orientedEllipsoidMesh(c, dir, len * 0.5 + r * 0.4, r, r * 0.82, seg(16), seg(10));
      F.add(bead.position, bead.index, null, skin, () => col, undefined, tag);
    };
    // Front hand: the palm sits just ahead of the wrist, fingers fan out forward, the thumb nub on the inner side.
    {
      const c = chains[side === 1 ? 'legFL' : 'legFR'] as Chain;
      const skin = legSkin(c);
      const tag = `pawF${sd}`;
      const w = head(`paw${sd}`);
      const pc: V3 = [w[0], 0.0026, w[2] + 0.0042];
      const palm = orientedEllipsoidMesh(pc, [0, 0, 1], 0.0046, 0.0039, 0.0021, seg(20), seg(12));
      F.add(palm.position, palm.index, null, skin, () => skinC, undefined, tag);
      for (let i = 0; i < FINGERS; i++) {
        const ang = -0.42 + (i * 0.92) / (FINGERS - 1);
        const len = i === 1 || i === 2 ? 0.0056 : 0.0047;
        digit([pc[0] + side * Math.sin(ang) * 0.0031, 0.0022, pc[2] + Math.cos(ang) * 0.0036], ang, len, 0.00108, skin, tag, fingerC);
      }
      const thumb = orientedEllipsoidMesh([pc[0] - side * 0.0037, 0.0021, pc[2] - 0.0012], [-side * 0.5, -0.1, 1], 0.0019, 0.0014, 0.0013, seg(14), seg(8));
      F.add(thumb.position, thumb.index, null, skin, () => fingerC, undefined, tag);
    }
    // Hind foot: a long narrow sole from behind the heel to the ball, then five toes (the inner one short).
    {
      const c = chains[side === 1 ? 'legHL' : 'legHR'] as Chain;
      const skin = legSkin(c);
      const tag = `footH${sd}`;
      const heel = head(`foot${sd}`);
      const ballRaw = head(`toes${sd}`);
      // Toes turn out a little (rats stand slightly splay footed), which also shows the long feet from behind.
      const out = side * FOOT_TOE_OUT;
      const ball: V3 = [heel[0] + Math.sin(out) * (ballRaw[2] - heel[2]), ballRaw[1], heel[2] + Math.cos(out) * (ballRaw[2] - heel[2])];
      const z0 = heel[2] - 0.0045;
      const z1 = ball[2] + 0.0018;
      const sole = orientedEllipsoidMesh([heel[0] + Math.sin(out) * ((z0 + z1) / 2 - heel[2]), 0.0025, heel[2] + Math.cos(out) * ((z0 + z1) / 2 - heel[2])], [Math.sin(out), 0, Math.cos(out)], (z1 - z0) / 2, 0.005, 0.0024, seg(20), seg(16));
      F.add(sole.position, sole.index, null, skin, () => skinC, undefined, tag);
      // The heel pad shows from behind.
      const pad = orientedEllipsoidMesh([heel[0], 0.0027, z0 + 0.0029], [0, 0, 1], 0.0037, 0.0044, 0.0028, seg(16), seg(10));
      F.add(pad.position, pad.index, null, skin, () => padC, undefined, tag);
      for (let i = 0; i < TOES; i++) {
        const ang = -0.5 + i * 0.26 + FOOT_TOE_OUT;
        const len = i === 0 ? 0.0036 : i === TOES - 1 ? 0.0052 : 0.0064;
        digit([ball[0] + side * Math.sin(ang) * 0.0034, 0.0023, ball[2] + Math.cos(ang) * 0.001], ang, len, 0.00112, skin, tag, fingerC);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Tail (P2-046, P2-051): ONE smooth tapered tube, thick at the root, very thin at the tip, one body length at tailLength 1.
  // No swellings: the ring pattern is drawn by the fur shader from the `tail` attribute, so the outline stays smooth.
  {
    const base = skel.tailBase;
    const len = skel.tailLength;
    const tube = tailTubeMesh(base, len, tailRadius, low ? skel.tail.length * 4 : skel.tail.length * 10, seg(16));
    const pink = new THREE.Color(0xd99a98);
    const tubeInf = new Influences();
    const skin: Skin = (_x, _y, z) => {
      tubeInf.clear();
      tailSkinAt(base[2] - z, tubeInf);
      return tubeInf.bones.map((b2, k) => [b2, tubeInf.weights[k] as number] as [number, number]);
    };
    F.add(tube.position, tube.index, tube.normal, skin, (x, y, z, _nx, ny) => {
      // Pinkish skin, a little darker along the top, lighter and furrier at the root; a faint mottle.
      tmp.copy(tailC).lerp(pink, 0.18);
      tmp.multiplyScalar(0.93 + 0.07 * -ny + (noise(x * 400, y * 400, z * 300) - 0.5) * 0.06);
      return tmp.lerp(furC, 0.4 * smooth(base[2] - 0.022, base[2] + 0.004, z));
    }, tube.s, 'tail');
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Eyes: small glossy beads (P2-052) set into the side of the head a little forward of the ears, a third sunk in the fur.
  // P2-073: each eye is one ball the eye shader paints as sclera, iris, pupil and both lids, so its vertex colour is the
  // lid fur (the fur just over the eye). Its frame (forward, up, out) is the head's normal at the eye.
  // Big round dark eyes, set a little forward on the face (Anmol 2026-10-09: a cute, friendly rat, no coloured irises).
  const EYE_R = 0.0058 * p.eyeSize;
  const gradAt = (q: V3): V3 => {
    const e = 0.0004;
    const g: V3 = [body(q[0] + e, q[1], q[2]) - body(q[0] - e, q[1], q[2]), body(q[0], q[1] + e, q[2]) - body(q[0], q[1] - e, q[2]), body(q[0], q[1], q[2] + e) - body(q[0], q[1], q[2] - e)];
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    return [g[0] / l, g[1] / l, g[2] / l];
  };
  const eyeS0 = snapToSurface(body, at(0.0124, 0.0535, sz(0.1025)));
  const eyeA = gradAt(eyeS0);
  // Bigger eyes sit a little deeper, so they bulge about the same amount (a third of the ball under the fur at size 1).
  const sink = EYE_R * (0.42 + 0.08 * (p.eyeSize - 1));
  const eyeL: V3 = [eyeS0[0] - eyeA[0] * sink, eyeS0[1] - eyeA[1] * sink, eyeS0[2] - eyeA[2] * sink];
  const eyeFrame = (() => {
    const a = eyeA;
    let u: V3 = [-a[1] * a[0], 1 - a[1] * a[1], -a[1] * a[2]];
    const ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    // f = a x u (for the left eye, out +x and up +y give forward +z).
    const f: V3 = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
    return { f, u, a };
  })();
  for (const side of [1, -1] as const) {
    const c: V3 = [side * eyeL[0], eyeL[1], eyeL[2]];
    const top = furColor(c[0], c[1] + EYE_R * 1.2, c[2], 0, 1, 0).clone().lerp(darkFur, 0.25);
    const eye = ellipsoidMesh(c, [EYE_R * 0.95, EYE_R * 1.05, EYE_R], seg(30), seg(22));
    E.add(eye.position, eye.index, null, () => [[bi('skull'), 1]], () => top, undefined, side === 1 ? 'eyeL' : 'eyeR');
  }

  // Brow tufts (P2-073): a soft ridge of fur over each eye that the fur shader raises, lowers and tilts. Placed up the head
  // from the eye (1.5 eye radii), lying along it, a third sunk in the fur.
  const browL = (() => {
    const fr = eyeFrame;
    const s = Math.max(0.6, p.browSize);
    const up = 1.22;
    const fw = 0.15;
    const q0: V3 = [eyeL[0] + fr.u[0] * EYE_R * up + fr.f[0] * EYE_R * fw + fr.a[0] * EYE_R * 0.3, eyeL[1] + fr.u[1] * EYE_R * up + fr.f[1] * EYE_R * fw + fr.a[1] * EYE_R * 0.3, eyeL[2] + fr.u[2] * EYE_R * up + fr.f[2] * EYE_R * fw + fr.a[2] * EYE_R * 0.3];
    const onS = snapToSurface(body, q0);
    const n = gradAt(onS);
    // Long axis: the eye's forward direction laid onto the head, turned a little so the inner end runs in over the eye.
    const fd: V3 = [fr.f[0] - 0.18, fr.f[1] - 0.08, fr.f[2]];
    const dn = fd[0] * n[0] + fd[1] * n[1] + fd[2] * n[2];
    let d: V3 = [fd[0] - n[0] * dn, fd[1] - n[1] * dn, fd[2] - n[2] * dn];
    const dl = Math.hypot(d[0], d[1], d[2]) || 1;
    d = [d[0] / dl, d[1] / dl, d[2] / dl];
    // Tangent up the head (n x d or d x n, whichever points up).
    let t: V3 = [n[1] * d[2] - n[2] * d[1], n[2] * d[0] - n[0] * d[2], n[0] * d[1] - n[1] * d[0]];
    if (t[1] < 0) t = [-t[0], -t[1], -t[2]];
    // A low wide ridge (a third of it under the fur), so it reads as a tuft of the coat and never as a bead on it.
    const h = 0.00065 * Math.pow(s, 0.8);
    const c: V3 = [onS[0] + n[0] * h * 0.3, onS[1] + n[1] * h * 0.3, onS[2] + n[2] * h * 0.3];
    return { c, d, t, n, len: 0.0042 * Math.pow(s, 0.35) * Math.max(0.85, p.eyeSize), w: 0.0014 * s, h };
  })();
  const browC = p.browColor ? new THREE.Color(p.browColor) : furC.clone().lerp(new THREE.Color(0x15110f), 0.28);
  for (const side of [1, -1] as const) {
    const m = (v: V3): V3 => [side * v[0], v[1], v[2]];
    const tuft = browMesh(m(browL.c), m(browL.d), m(browL.n), browL.len, browL.w, browL.h, 1 / 0.018, seg(18), seg(14));
    const bc = m(browL.c);
    const bd = m(browL.d);
    F.add(tuft.position, tuft.index, null, headSkin, (x, y, z, nx, ny, nz) => {
      // The tuft's colour fades into the coat toward its ends and its lower edge, so it reads as part of the fur.
      const a = Math.abs((x - bc[0]) * bd[0] + (y - bc[1]) * bd[1] + (z - bc[2]) * bd[2]) / browL.len;
      const k = 0.9 * (1 - smooth(0.45, 1.0, a));
      furColor(x, y, z, nx, ny, nz);
      tmp2.copy(tmp);
      tmp.copy(browC).multiplyScalar(0.92 + (noise(x * 600, y * 600, z * 600) - 0.5) * 0.25);
      return tmp2.lerp(tmp, k);
    }, undefined, side === 1 ? 'browL' : 'browR');
  }

  // Landmarks for the model: sockets and whiskers sit on this rat's own surface.
  const brow = snapToSurface(body, at(0, 0.07, 0.082));
  const padZ = sz(0.1355);
  const pad = snapToSurface(body, at(0.009, 0.0452, padZ));
  // Rump edge: walk back along the tail from its base until the body over it is no thicker than 1.25x the tube.
  let tailExit = 0;
  {
    const tb = skel.tailBase;
    for (let sAlong = 0; sAlong < skel.tailLength * 0.5; sAlong += 0.0005) {
      const z = tb[2] - sAlong;
      let lo = 0;
      let hi = 0.05;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2;
        if (body(tb[0], tb[1] + mid, z) < 0) lo = mid;
        else hi = mid;
      }
      tailExit = sAlong;
      if (lo <= 1.25 * tailRadius(sAlong / skel.tailLength)) break;
    }
  }
  const landmarks: RatLandmarks = {
    tailExit,
    eye: eyeL,
    eyeR: EYE_R,
    eyeFrame,
    brow: { c: browL.c, d: browL.d, t: browL.t, n: browL.n, len: browL.len },
    headTop: [0, brow[1] + 0.0018, 0.082],
    mouth: [0, 0.0362 + L, sz(0.139)],
    whiskerPad: pad,
    nose: at(0, 0.0446, tipZ + 0.0017),
    fingers: FINGERS,
    thumb: true,
    toes: TOES,
  };

  return { fur: F.arrays(), eyes: E.arrays(), landmarks };
}

const cache = new Map<string, RatShape>();

/** P7-008 debug: the looks meshed on this thread (not adopted from the worker) and their wall ms (`loadProfile.ratShapeMs`). */
export const ratShapeStats = { built: 0, ms: 0 };

/** Shape for these params, built once and cached (variants and pups with the same look share the arrays). */
export function ratShapeFor(p: RatParams, bones: ShapeBones): RatShape {
  const key = ratShapeKey(p);
  let s = cache.get(key);
  if (!s) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    s = buildRatShape(p, bones);
    cache.set(key, s);
    ratShapeStats.built++;
    if (typeof performance !== 'undefined') ratShapeStats.ms += performance.now() - t0;
  }
  return s;
}

/** The cache key of a look: every param the shape reads (the skeleton's too: build, ear size, tail length). */
export function ratShapeKey(p: RatParams): string {
  return JSON.stringify([p.fur, p.belly, p.skin, p.tail, p.eye, p.build, p.scale, p.earSize, p.earDamage, p.earDamageSide, p.scar, p.cloudyEye, p.goldTooth, p.tailLength, p.snout, p.neck, p.haunch, p.eyeSize, p.browSize, p.browColor, p.flour, p.grizzle ?? 0, p.silver ?? 0, p.seed, p.detail ?? 'full']);
}

/** P4-050: whether this look's shape is built on this page. */
export function hasRatShape(p: RatParams): boolean {
  return cache.has(ratShapeKey(p));
}

/** P4-050: takes a shape built elsewhere (the rat shape worker, `ratShapeAhead.ts`) as the look's, unless built meanwhile. */
export function adoptRatShape(key: string, shape: RatShape): void {
  if (!cache.has(key)) cache.set(key, shape);
}

/** Drops the cached shapes (tests that change SKIN_TUNING). */
export function clearRatShapeCache(): void {
  cache.clear();
}

export function cloneArrays(a: ShapeArrays): ShapeArrays {
  return {
    position: a.position.slice(),
    normal: a.normal.slice(),
    color: a.color.slice(),
    skinIndex: a.skinIndex.slice(),
    skinWeight: a.skinWeight.slice(),
    tail: a.tail.slice(),
    index: a.index.slice(),
    ranges: { ...a.ranges },
    ...(a.marks ? { marks: Object.fromEntries(Object.entries(a.marks).map(([k, v]) => [k, [...v]])) } : {}),
  };
}
