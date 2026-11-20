import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type Bind, weightsAt } from './skeleton';

/** Draw group of a part: matte cloth and rubber, glossy leather and wet rubber, and the third effect group. */
export type PartGroup = 'matte' | 'gloss' | 'fx';
export const GROUP_ORDER: readonly PartGroup[] = ['matte', 'gloss', 'fx'];

export type V3 = [number, number, number];

/** Per vertex colour hook (P2-037): `p` is the rest pose position, `n` the normal; edit `c` in place (creases, stains, stubble). */
export type Shade = (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, aux: { crease: number }) => void;

export interface HumanPart {
  group: PartGroup;
  geo: THREE.BufferGeometry;
  color: THREE.Color;
  bind: Bind;
  /** 'shoe' parts are measured for the bounds test. */
  tag?: 'shoe';
  /** Fine grain strength in the shader: 1 cloth weave (default for matte), 0.25 skin, 0 hard and glossy things. */
  detail: number;
  shade?: Shade;
  /** Cloth that wrinkles at the elbow, knee or hip: the vertex gets a crease strength for the fragment shader. */
  crease: boolean;
  /** P7-170: a wet or rubbery sheen 0..1 (the slicker, the waders, rubber gloves): lowers the roughness in the shader, see `packDetail`. */
  sheen?: number;
}

export interface PartOpts {
  detail?: number;
  shade?: Shade;
  crease?: boolean;
  sheen?: number;
}

/**
 * P7-170: the per part `detail.x` vertex value. Without a sheen it is the grain strength itself (0 to 2). With one, it is
 * `-(steps * 4 + detail)`, `steps` the sheen in tenths (1 to 10): the cloth shader reads a negative value back with `unpackDetail`
 * (same formula in GLSL). Wet cloth keeps its body in one matte material, so no extra draw call.
 */
export function packDetail(detail: number, sheen = 0): number {
  const steps = Math.round(Math.min(1, Math.max(0, sheen)) * 10);
  return steps > 0 ? -(steps * 4 + Math.min(3.99, Math.max(0, detail))) : detail;
}

export function unpackDetail(x: number): { detail: number; sheen: number } {
  if (x >= 0) return { detail: x, sheen: 0 };
  const steps = Math.floor(-x / 4 + 1e-4);
  return { detail: -x - steps * 4, sheen: steps / 10 };
}

/** Build wide changes applied when the arrays are finished: a forward stoop of the upper body and a bowed head. */
export interface FinishOpts {
  /** Forward shift (m) of the shoulders and head, fading to zero at 0.95 m. */
  stoop?: number;
  /** Head pitch (radians, forward positive) about the neck. */
  headPitch?: number;
  /** Head (skull, face, hair, hats) scale about its centre (1.0 = canonical), the top stays at the same height. */
  headScale?: number;
}

/**
 * Smooth surface kit (P2-036). Every primitive here returns an INDEXED geometry with shared vertices and smooth normals
 * (no faceting), built from rings of points: lofts through ellipses, rounded boxes, lathed cylinders, ellipsoids, tubes.
 * Hard creases only appear where a part really ends (a hem, a flat cap), because those use their own vertices.
 */

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

const xf = (at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1], at[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ')), new THREE.Vector3(1, 1, 1));

/** Piecewise cubic Hermite through (x, v) points with PCHIP tangents: smooth, no overshoot. `xs` must be ascending. */
export function pchip(xs: readonly number[], vs: readonly number[]): (x: number) => number {
  const n = xs.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i + 1 < n; i++) {
    h.push((xs[i + 1] as number) - (xs[i] as number));
    d.push(((vs[i + 1] as number) - (vs[i] as number)) / ((h[i] as number) || 1e-9));
  }
  const m: number[] = new Array<number>(n).fill(0);
  if (n === 1) return () => vs[0] as number;
  m[0] = d[0] as number;
  m[n - 1] = d[n - 2] as number;
  for (let i = 1; i + 1 < n; i++) {
    const a = d[i - 1] as number;
    const b = d[i] as number;
    if (a * b <= 0) m[i] = 0;
    else {
      const w1 = 2 * (h[i] as number) + (h[i - 1] as number);
      const w2 = (h[i] as number) + 2 * (h[i - 1] as number);
      m[i] = (w1 + w2) / (w1 / a + w2 / b);
    }
  }
  return (x) => {
    if (x <= (xs[0] as number)) return vs[0] as number;
    if (x >= (xs[n - 1] as number)) return vs[n - 1] as number;
    let i = 0;
    while (i + 2 < n && x > (xs[i + 1] as number)) i++;
    const hh = h[i] as number;
    const t = (x - (xs[i] as number)) / hh;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * (vs[i] as number) + (t3 - 2 * t2 + t) * hh * (m[i] as number) + (-2 * t3 + 3 * t2) * (vs[i + 1] as number) + (t3 - t2) * hh * (m[i + 1] as number);
  };
}

/** Collects rings and caps into one indexed geometry with smooth normals. */
class SurfaceBuilder {
  readonly pos: number[] = [];
  readonly idx: number[] = [];

  private push(p: THREE.Vector3): number {
    this.pos.push(p.x, p.y, p.z);
    return this.pos.length / 3 - 1;
  }

  /** Quads between neighbouring rings. A ring with one point is a pole. `centers` are the axis points for the outward test. */
  grid(rings: readonly THREE.Vector3[][], closed: boolean, centers?: readonly THREE.Vector3[]): void {
    if (rings.length < 2) return;
    let m = 0;
    for (const r of rings) m = Math.max(m, r.length);
    const ids: number[][] = rings.map((r) => {
      const base = this.pos.length / 3;
      for (const p of r) this.push(p);
      return r.length === 1 ? new Array<number>(m).fill(base) : r.map((_, i) => base + i);
    });
    const cen = (i: number): THREE.Vector3 => {
      if (centers?.[i]) return centers[i] as THREE.Vector3;
      const c = new THREE.Vector3();
      const r = rings[i] as THREE.Vector3[];
      for (const p of r) c.add(p);
      return c.multiplyScalar(1 / r.length);
    };
    // Winding: test one quad in the middle against the outward direction (away from the axis).
    let flip = false;
    const mid = Math.floor((rings.length - 1) / 2);
    for (let i = mid; i + 1 < rings.length && i <= mid + 2; i++) {
      const A = rings[i] as THREE.Vector3[];
      const B = rings[i + 1] as THREE.Vector3[];
      if (A.length < 2 || B.length < 2) continue;
      const a = A[0] as THREE.Vector3;
      const b = A[1] as THREE.Vector3;
      const c = B[1] as THREE.Vector3;
      const d = B[0] as THREE.Vector3;
      const nrm = tmpA.subVectors(b, a).cross(tmpB.subVectors(c, a));
      const quad = new THREE.Vector3().add(a).add(b).add(c).add(d).multiplyScalar(0.25);
      const ax = cen(rings.length - 1).clone().sub(cen(0));
      const outward = quad.clone().sub(cen(i).clone().add(cen(i + 1)).multiplyScalar(0.5));
      if (ax.lengthSq() > 1e-10) outward.addScaledVector(ax.normalize(), -outward.dot(ax));
      if (outward.lengthSq() < 1e-14) continue;
      flip = nrm.dot(outward) < 0;
      break;
    }
    const segs = closed ? m : m - 1;
    const tri = (a: number, b: number, c: number): void => {
      if (a === b || b === c || a === c) return;
      if (flip) this.idx.push(a, c, b);
      else this.idx.push(a, b, c);
    };
    for (let i = 0; i + 1 < rings.length; i++) {
      const A = ids[i] as number[];
      const B = ids[i + 1] as number[];
      for (let j = 0; j < segs; j++) {
        const j2 = closed ? (j + 1) % m : j + 1;
        tri(A[j] as number, A[j2] as number, B[j2] as number);
        tri(A[j] as number, B[j2] as number, B[j] as number);
      }
    }
  }

  /** A flat cap (its own vertices, so the rim stays a crease) facing `dir`. */
  fan(points: readonly THREE.Vector3[], dir: THREE.Vector3): void {
    const c = new THREE.Vector3();
    for (const p of points) c.add(p);
    c.multiplyScalar(1 / points.length);
    const ci = this.push(c);
    const base = this.pos.length / 3;
    for (const p of points) this.push(p);
    const n = points.length;
    for (let j = 0; j < n; j++) {
      const a = base + j;
      const b = base + ((j + 1) % n);
      const pa = points[j] as THREE.Vector3;
      const pb = points[(j + 1) % n] as THREE.Vector3;
      const nrm = tmpA.subVectors(pa, c).cross(tmpB.subVectors(pb, c));
      if (nrm.dot(dir) >= 0) this.idx.push(ci, a, b);
      else this.idx.push(ci, b, a);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

export interface LoftLevel {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
}

export interface LoftOpts {
  /** Segments around the ring (default 20) or across the arc (default 10). */
  n?: number;
  /** Start angle and length (radians) for an open panel. Angle 0 is +z (front), PI/2 is +x (the human's left). */
  arc?: [number, number];
  /** Flat caps with their own vertices (a crease at the rim). */
  capTop?: boolean;
  capBottom?: boolean;
  /** Rounded end: a quarter ellipse of this height above the highest (top) or below the lowest (bottom) level. */
  domeTop?: number;
  domeBottom?: number;
  /** Rings in a dome (default 5; 3 is enough on small parts). */
  domeN?: number;
  /** Target ring spacing in meters while smoothing between levels (default 0.04; 0 uses the given levels as they are). */
  step?: number;
  /** Radius multiplier by angle (radians) and by t (0 at the first level, 1 at the last): folds in cloth. */
  radial?: (angle: number, t: number) => number;
}

const DOME_RINGS = 5;

/** A smooth surface through ellipses stacked in y (limbs, torso, coat panels, hats, domed ends). Levels may go up or down. */
export function loft(levelsIn: readonly LoftLevel[], o: LoftOpts = {}): THREE.BufferGeometry {
  const arc = o.arc;
  const closed = !arc;
  const n = o.n ?? (arc ? 10 : 20);
  const step = o.step ?? 0.04;
  const asc = [...levelsIn].sort((a, b) => a.y - b.y);
  const reversed = (levelsIn[0] as LoftLevel).y > (levelsIn[levelsIn.length - 1] as LoftLevel).y;
  const ys = asc.map((l) => l.y);
  const fRx = pchip(ys, asc.map((l) => l.rx));
  const fRz = pchip(ys, asc.map((l) => l.rz));
  const fCx = pchip(ys, asc.map((l) => l.cx ?? 0));
  const fCz = pchip(ys, asc.map((l) => l.cz ?? 0));
  // Resample: keep the given levels exactly and add intermediate ones along the smooth curves.
  const L: LoftLevel[] = [];
  const given = levelsIn as readonly LoftLevel[];
  for (let i = 0; i < given.length; i++) {
    const a = given[i] as LoftLevel;
    L.push({ y: a.y, rx: a.rx, rz: a.rz, cx: a.cx ?? 0, cz: a.cz ?? 0 });
    const b = given[i + 1];
    if (!b || step <= 0) continue;
    const k = Math.max(1, Math.ceil(Math.abs(b.y - a.y) / step));
    for (let j = 1; j < k; j++) {
      const y = a.y + ((b.y - a.y) * j) / k;
      L.push({ y, rx: fRx(y), rz: fRz(y), cx: fCx(y), cz: fCz(y) });
    }
  }
  const m = closed ? n : n + 1;
  const ringAt = (lv: LoftLevel, y: number, scale: number, t: number): THREE.Vector3[] => {
    const row: THREE.Vector3[] = [];
    for (let j = 0; j < m; j++) {
      const a = arc ? (arc[0] as number) + ((arc[1] as number) * j) / n : (Math.PI * 2 * j) / n;
      const mod = o.radial ? o.radial(a, t) : 1;
      row.push(new THREE.Vector3((lv.cx ?? 0) + lv.rx * scale * mod * Math.sin(a), y, (lv.cz ?? 0) + lv.rz * scale * mod * Math.cos(a)));
    }
    return row;
  };
  const rings: THREE.Vector3[][] = [];
  const centers: THREE.Vector3[] = [];
  const total = L.length;
  const DN = o.domeN ?? DOME_RINGS;
  const domeFor = (lv: LoftLevel, dir: number, h: number, t: number): { rings: THREE.Vector3[][]; centers: THREE.Vector3[] } => {
    const rs: THREE.Vector3[][] = [];
    const cs: THREE.Vector3[] = [];
    for (let j = 1; j <= DN; j++) {
      const phi = (j / DN) * (Math.PI / 2);
      const y = lv.y + dir * h * Math.sin(phi);
      if (j === DN) rs.push([new THREE.Vector3(lv.cx ?? 0, y, lv.cz ?? 0)]);
      else rs.push(ringAt(lv, y, Math.cos(phi), t));
      cs.push(new THREE.Vector3(lv.cx ?? 0, y, lv.cz ?? 0));
    }
    return { rings: rs, centers: cs };
  };
  const first = L[0] as LoftLevel;
  const last = L[total - 1] as LoftLevel;
  const firstDome = reversed ? o.domeTop : o.domeBottom;
  const lastDome = reversed ? o.domeBottom : o.domeTop;
  if (firstDome && firstDome > 0) {
    const d = domeFor(first, reversed ? 1 : -1, firstDome, 0);
    rings.push(...d.rings.reverse());
    centers.push(...d.centers.reverse());
  }
  L.forEach((lv, i) => {
    rings.push(ringAt(lv, lv.y, 1, total > 1 ? i / (total - 1) : 0));
    centers.push(new THREE.Vector3(lv.cx ?? 0, lv.y, lv.cz ?? 0));
  });
  if (lastDome && lastDome > 0) {
    const d = domeFor(last, reversed ? -1 : 1, lastDome, 1);
    rings.push(...d.rings);
    centers.push(...d.centers);
  }
  const b = new SurfaceBuilder();
  b.grid(rings, closed, centers);
  if (closed) {
    const topIsFirst = reversed;
    const capRing = (lv: LoftLevel, t: number): THREE.Vector3[] => ringAt(lv, lv.y, 1, t);
    if (o.capTop && !(o.domeTop && o.domeTop > 0)) b.fan(topIsFirst ? capRing(first, 0) : capRing(last, 1), new THREE.Vector3(0, 1, 0));
    if (o.capBottom && !(o.domeBottom && o.domeBottom > 0)) b.fan(topIsFirst ? capRing(last, 1) : capRing(first, 0), new THREE.Vector3(0, -1, 0));
  }
  return b.build();
}

export interface LatheOpts {
  /** Segments around (default 32). */
  n?: number;
  /** Depth scale (rz = r * zScale) and the z of the axis. */
  zScale?: number;
  cz?: number;
  /** Target spacing along the profile in meters (default 0.01). */
  step?: number;
}

/** Surface of revolution through (radius, height) points in any order (brims, rims): smooth along the profile. */
export function lathe(points: ReadonlyArray<readonly [number, number]>, o: LatheOpts = {}): THREE.BufferGeometry {
  const n = o.n ?? 32;
  const zs = o.zScale ?? 1;
  const cz = o.cz ?? 0;
  const step = o.step ?? 0.01;
  const s: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as readonly [number, number];
    const b = points[i] as readonly [number, number];
    s.push((s[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const fr = pchip(s, points.map((p) => p[0]));
  const fy = pchip(s, points.map((p) => p[1]));
  const total = s[s.length - 1] as number;
  const m = Math.max(2, Math.ceil(total / step));
  const rings: THREE.Vector3[][] = [];
  const centers: THREE.Vector3[] = [];
  for (let i = 0; i <= m; i++) {
    const t = (total * i) / m;
    const r = fr(t);
    const y = fy(t);
    const row: THREE.Vector3[] = [];
    for (let j = 0; j < n; j++) {
      const a = (Math.PI * 2 * j) / n;
      row.push(new THREE.Vector3(r * Math.sin(a), y, cz + r * zs * Math.cos(a)));
    }
    rings.push(row);
    centers.push(new THREE.Vector3(0, y, cz));
  }
  const b = new SurfaceBuilder();
  b.grid(rings, true, centers);
  return b.build();
}

/** Closed 2D ring for ringLoft: a rounded rectangle (x from -hw to hw, y from y0 to y1), `k` points per corner. */
export function roundRectRing(hw: number, y0: number, y1: number, r: number, k = 3): Array<[number, number]> {
  const rr = Math.max(0.0005, Math.min(r, hw, (y1 - y0) / 2));
  const out: Array<[number, number]> = [];
  const corner = (cx: number, cy: number, a0: number): void => {
    for (let i = 0; i < k; i++) {
      const a = a0 + ((Math.PI / 2) * i) / (k - 1);
      out.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
    }
  };
  corner(hw - rr, y1 - rr, 0);
  corner(-hw + rr, y1 - rr, Math.PI / 2);
  corner(-hw + rr, y0 + rr, Math.PI);
  corner(hw - rr, y0 + rr, Math.PI * 1.5);
  return out;
}

/** Closed ring for a shoe upper: a flat bottom at y0 and a superellipse dome of height H and half width hw. */
export function domeRing(hw: number, y0: number, H: number, e = 2.5, k = 22): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < k; i++) {
    const th = Math.PI * (i / (k - 1));
    const c = Math.cos(th);
    const s = Math.sin(th);
    out.push([hw * Math.sign(c) * Math.abs(c) ** (2 / e), y0 + H * Math.abs(s) ** (2 / e)]);
  }
  return out;
}

export interface RingStation {
  z: number;
  /** Ring points in x, y (a closed loop, the same point count at every station). */
  ring: ReadonlyArray<readonly [number, number]>;
}

/** Stations stacked along z (a shoe): smooth quads between neighbouring rings, both ends closed. `at` shifts everything. */
export function ringLoft(stations: readonly RingStation[], at: V3 = [0, 0, 0]): THREE.BufferGeometry {
  const P = stations.map((s) => s.ring.map((r) => new THREE.Vector3(r[0] + at[0], r[1] + at[1], s.z + at[2])));
  const b = new SurfaceBuilder();
  b.grid(P, true);
  b.fan(P[0] as THREE.Vector3[], new THREE.Vector3(0, 0, -1));
  b.fan(P[P.length - 1] as THREE.Vector3[], new THREE.Vector3(0, 0, 1));
  return b.build();
}

/** Rounded box: smooth corners and edges (radius `r`, default about half the thinnest side), smooth normals. */
export function boxGeo(size: V3, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], r?: number): THREE.BufferGeometry {
  const h: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  const rad = Math.min(r ?? Math.min(h[0], h[1], h[2]) * 0.6, Math.min(h[0], h[1], h[2]) * 0.98);
  const fine = Math.max(size[0], size[1], size[2]) >= 0.09;
  const lines = (hh: number): number[] => {
    const rr = Math.min(rad, hh * 0.98);
    return fine ? [-hh, -hh + rr * 0.29, -hh + rr, hh - rr, hh - rr * 0.29, hh] : [-hh, -hh + rr, hh - rr, hh];
  };
  const lx = lines(h[0]);
  const ly = lines(h[1]);
  const lz = lines(h[2]);
  const g = new THREE.BoxGeometry(2, 2, 2, lx.length - 1, ly.length - 1, lz.length - 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const look = (ls: number[], c: number): number => ls[Math.round(((c + 1) / 2) * (ls.length - 1))] as number;
  for (let i = 0; i < p.count; i++) {
    const x = look(lx, p.getX(i));
    const y = look(ly, p.getY(i));
    const z = look(lz, p.getZ(i));
    const cx = Math.max(-(h[0] - rad), Math.min(h[0] - rad, x));
    const cy = Math.max(-(h[1] - rad), Math.min(h[1] - rad, y));
    const cz = Math.max(-(h[2] - rad), Math.min(h[2] - rad, z));
    tmpC.set(x - cx, y - cy, z - cz);
    const len = tmpC.length();
    if (len > 1e-9 && rad > 0) tmpC.multiplyScalar(rad / len);
    else tmpC.set(0, 0, 0);
    p.setXYZ(i, cx + tmpC.x, cy + tmpC.y, cz + tmpC.z);
  }
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-6);
  g.dispose();
  m.applyMatrix4(xf(at, rot));
  m.computeVertexNormals();
  return m;
}

/** A lathed cylinder (radius rTop at +y to rBot at -y, height h) with a small bevel at both rims. */
export function cylGeo(rTop: number, rBot: number, h: number, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], seg = 16, open = false): THREE.BufferGeometry {
  const b = Math.min(0.004, Math.min(rTop, rBot) * 0.3, h * 0.25);
  const lv: LoftLevel[] = [];
  if (open) {
    lv.push({ y: h / 2, rx: rTop, rz: rTop }, { y: -h / 2, rx: rBot, rz: rBot });
  } else {
    lv.push(
      { y: h / 2, rx: rTop - b * 0.8, rz: rTop - b * 0.8 },
      { y: h / 2 - b * 0.4, rx: rTop - b * 0.2, rz: rTop - b * 0.2 },
      { y: h / 2 - b, rx: rTop, rz: rTop },
      { y: -h / 2 + b, rx: rBot, rz: rBot },
      { y: -h / 2 + b * 0.4, rx: rBot - b * 0.2, rz: rBot - b * 0.2 },
      { y: -h / 2, rx: rBot - b * 0.8, rz: rBot - b * 0.8 },
    );
  }
  const g = loft(lv, { n: seg, step: 0, capTop: !open, capBottom: !open });
  g.applyMatrix4(xf(at, rot));
  g.computeVertexNormals();
  return g;
}

/** A cylinder from point a to point b. */
export function cylBetween(a: V3, b: V3, rA: number, rB: number, seg = 12): THREE.BufferGeometry {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const g = cylGeo(rB, rA, len, [0, 0, 0], [0, 0, 0], seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(1, 1, 1)));
  g.computeVertexNormals();
  return g;
}

/** Smooth ellipsoid with `seg` segments around (the latitude count follows). */
export function ballGeo(r: number | V3, at: V3 = [0, 0, 0], seg = 20, rot: V3 = [0, 0, 0]): THREE.BufferGeometry {
  const s = typeof r === 'number' ? ([r, r, r] as V3) : r;
  const lat = Math.max(4, Math.round(seg * 0.6));
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= lat; i++) {
    const phi = (Math.PI * i) / lat;
    const y = s[1] * Math.cos(phi);
    const rr = Math.sin(phi);
    if (i === 0 || i === lat) rings.push([new THREE.Vector3(0, y, 0)]);
    else {
      const row: THREE.Vector3[] = [];
      for (let j = 0; j < seg; j++) {
        const a = (Math.PI * 2 * j) / seg;
        row.push(new THREE.Vector3(s[0] * rr * Math.sin(a), y, s[2] * rr * Math.cos(a)));
      }
      rings.push(row);
    }
  }
  const b = new SurfaceBuilder();
  b.grid(rings, true, rings.map((_, i) => new THREE.Vector3(0, s[1] * Math.cos((Math.PI * i) / lat), 0)));
  const g = b.build();
  g.applyMatrix4(xf(at, rot));
  g.computeVertexNormals();
  return g;
}

/** A smooth tube along a Catmull-Rom curve. */
export function tubeGeo(points: V3[], r: number, seg = 40, radial = 10): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const t = new THREE.TubeGeometry(curve, seg, r, radial, false);
  t.deleteAttribute('normal');
  t.deleteAttribute('uv');
  const g = mergeVertices(t, 1e-6);
  t.dispose();
  g.computeVertexNormals();
  return g;
}

export interface FinishedGroup {
  group: PartGroup;
  /** Vertex range and index range of the group. */
  vStart: number;
  vCount: number;
  iStart: number;
  iCount: number;
}

export interface FinishedHuman {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  /** Per vertex: x = grain strength (see HumanPart.detail, 2 marks the painted face), y = crease strength. */
  detail: Float32Array;
  /** Rest pose positions before the stoop and head bend: the shader paints the face and the cloth grain from these. */
  rest: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** Triangle indices into the vertex arrays (global). */
  index: Uint32Array;
  /** Non empty groups in draw order. */
  groups: FinishedGroup[];
  /** Measured in the canonical (unscaled) rest pose. */
  dims: { height: number; shoeLength: number; shoeWidth: number; triangles: number };
}

const tmpP = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpCol = new THREE.Color();

const smooth01 = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const chainHas = (b: Bind, names: readonly string[]): boolean => ('bone' in b ? names.includes(b.bone) : b.chain.some((c) => names.includes(c)));

/**
 * Soft occlusion baked into the colours so the forms read at game distance: undersides, the inside of the legs where
 * they meet, and the armpit. Cheap and the same for every variant.
 */
function ambient(p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, bind: Bind): void {
  let k = 1;
  if (n.y < 0) k *= 1 + 0.2 * n.y;
  const leg = chainHas(bind, ['thighL', 'thighR', 'shinL', 'shinR']);
  if (leg && p.y > 0.2 && p.y < 0.98) {
    const inner = -Math.sign(p.x) * n.x;
    if (inner > 0.2) k *= 1 - 0.28 * inner * smooth01((0.17 - Math.abs(p.x)) / 0.1);
  }
  if (chainHas(bind, ['armL', 'armR']) && p.y > 1.12 && p.y < 1.4) {
    const inner = -Math.sign(p.x) * n.x;
    if (inner > 0.3) k *= 1 - 0.3 * inner * smooth01((p.y - 1.12) / 0.1) * smooth01((1.42 - p.y) / 0.08);
  }
  if (k !== 1) c.multiplyScalar(k);
}

const NECK_Y = 1.46;
const HEAD_C = 1.585;
const aux = { crease: 0 };

/** Wrinkle strength (0..1) of cloth at the elbow (inside of the fold faces front), the knee (back) and the hip (front). */
function creaseAt(p: THREE.Vector3, n: THREE.Vector3, bind: Bind): number {
  const g = (y: number, y0: number, w: number): number => Math.exp(-(((y - y0) / w) ** 2));
  if (chainHas(bind, ['armL', 'armR'])) return g(p.y, 1.12, 0.045) * (0.3 + 0.7 * smooth01(n.z * 2 + 0.2));
  if (chainHas(bind, ['thighL', 'thighR', 'shinL', 'shinR'])) {
    return Math.max(g(p.y, 0.48, 0.055) * (0.3 + 0.7 * smooth01(-n.z * 2 + 0.3)), g(p.y, 0.9, 0.05) * smooth01(n.z * 2) * 0.8);
  }
  return 0;
}

/** Stoop and head pitch (P2-037), applied to the rest pose vertices of the upper body. P3-012: exported for `lampMount`. */
export function bend(p: THREE.Vector3, n: THREE.Vector3, bind: Bind, fo: FinishOpts): void {
  if (chainHas(bind, ['handL', 'handR', 'footL', 'footR', 'thighL', 'thighR'])) {
    if (!('chain' in bind) || !chainHas(bind, ['armL', 'armR'])) return;
  }
  if ('bone' in bind && bind.bone === 'head' && fo.headScale) {
    const k = fo.headScale;
    p.y = HEAD_C + (p.y - HEAD_C) * k - (k - 1) * 0.09;
    p.x *= k;
    p.z *= k;
  }
  if ('bone' in bind && bind.bone === 'head' && fo.headPitch) {
    const a = fo.headPitch;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const y = p.y - NECK_Y;
    p.y = NECK_Y + y * ca - p.z * sa;
    p.z = y * sa + p.z * ca;
    const ny = n.y * ca - n.z * sa;
    n.z = n.y * sa + n.z * ca;
    n.y = ny;
  }
  if (fo.stoop) {
    const y = 'bone' in bind && bind.bone === 'head' ? 1.7 : p.y;
    p.z += fo.stoop * smooth01((y - 0.95) / 0.5);
  }
}

/** Collects the parts of one human and turns them into skinned arrays (indexed, smooth normals). */
export class HumanParts {
  readonly parts: HumanPart[] = [];

  add(group: PartGroup, color: number, geo: THREE.BufferGeometry, bind: Bind, tag?: 'shoe', opts: PartOpts = {}): this {
    if (geo.getAttribute('normal') === undefined) geo.computeVertexNormals();
    this.parts.push({ group, geo, color: new THREE.Color(color), bind, tag, detail: opts.detail ?? (group === 'matte' ? 1 : 0), shade: opts.shade, crease: opts.crease ?? false, sheen: opts.sheen });
    return this;
  }

  finish(fo: FinishOpts = {}): FinishedHuman {
    const order = GROUP_ORDER.filter((g) => this.parts.some((p) => p.group === g));
    let total = 0;
    let indexTotal = 0;
    for (const p of this.parts) {
      total += p.geo.getAttribute('position').count;
      indexTotal += p.geo.index ? p.geo.index.count : p.geo.getAttribute('position').count;
    }
    const position = new Float32Array(total * 3);
    const normal = new Float32Array(total * 3);
    const color = new Float32Array(total * 3);
    const detail = new Float32Array(total * 2);
    const rest = new Float32Array(total * 3);
    const skinIndex = new Uint16Array(total * 4);
    const skinWeight = new Float32Array(total * 4);
    const index = new Uint32Array(indexTotal);
    const groups: FinishedHuman['groups'] = [];
    const idx: number[] = [];
    const wts: number[] = [];
    const shoeBox = new THREE.Box3();
    let height = 0;
    let at = 0;
    let ia = 0;
    for (const g of order) {
      const start = at;
      const iStart = ia;
      for (const p of this.parts) {
        if (p.group !== g) continue;
        const pos = p.geo.getAttribute('position') as THREE.BufferAttribute;
        const nor = p.geo.getAttribute('normal') as THREE.BufferAttribute;
        const vc = p.geo.getAttribute('color') as THREE.BufferAttribute | undefined;
        for (let i = 0; i < pos.count; i++) {
          const o = at + i;
          tmpP.set(pos.getX(i), pos.getY(i), pos.getZ(i));
          tmpN.set(nor.getX(i), nor.getY(i), nor.getZ(i));
          // A part may carry its own per vertex fade (the flashlight beam); it multiplies the part colour.
          const k = vc ? vc.getX(i) : 1;
          tmpCol.copy(p.color).multiplyScalar(k);
          aux.crease = p.crease ? creaseAt(tmpP, tmpN, p.bind) : 0;
          if (p.shade) p.shade(tmpP, tmpN, tmpCol, aux);
          if (g !== 'fx') ambient(tmpP, tmpN, tmpCol, p.bind);
          color[o * 3] = tmpCol.r;
          color[o * 3 + 1] = tmpCol.g;
          color[o * 3 + 2] = tmpCol.b;
          detail[o * 2] = packDetail(p.detail, p.sheen);
          detail[o * 2 + 1] = aux.crease;
          rest[o * 3] = tmpP.x;
          rest[o * 3 + 1] = tmpP.y;
          rest[o * 3 + 2] = tmpP.z;
          weightsAt(tmpP.y, p.bind, idx, wts);
          if (fo.stoop || fo.headPitch || fo.headScale) bend(tmpP, tmpN, p.bind, fo);
          position[o * 3] = tmpP.x;
          position[o * 3 + 1] = tmpP.y;
          position[o * 3 + 2] = tmpP.z;
          normal[o * 3] = tmpN.x;
          normal[o * 3 + 1] = tmpN.y;
          normal[o * 3 + 2] = tmpN.z;
          for (let k2 = 0; k2 < 4; k2++) {
            skinIndex[o * 4 + k2] = idx[k2] ?? 0;
            skinWeight[o * 4 + k2] = wts[k2] ?? 0;
          }
          if (g !== 'fx') height = Math.max(height, tmpP.y);
          if (p.tag === 'shoe' && tmpP.x > 0) shoeBox.expandByPoint(tmpA.copy(tmpP));
        }
        if (p.geo.index) for (let i = 0; i < p.geo.index.count; i++) index[ia++] = at + p.geo.index.getX(i);
        else for (let i = 0; i < pos.count; i++) index[ia++] = at + i;
        at += pos.count;
      }
      groups.push({ group: g, vStart: start, vCount: at - start, iStart, iCount: ia - iStart });
    }
    for (const p of this.parts) p.geo.dispose();
    this.parts.length = 0;
    return {
      position, normal, color, detail, rest, skinIndex, skinWeight, index, groups,
      dims: { height, shoeLength: shoeBox.max.z - shoeBox.min.z, shoeWidth: shoeBox.max.x - shoeBox.min.x, triangles: indexTotal / 3 },
    };
  }
}
