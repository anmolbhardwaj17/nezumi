import * as THREE from 'three';
import { type Bind, weightsAt } from './skeleton';

/** Draw group of a part: matte cloth and rubber, glossy leather and wet rubber, and the third effect group. */
export type PartGroup = 'matte' | 'gloss' | 'fx';
export const GROUP_ORDER: readonly PartGroup[] = ['matte', 'gloss', 'fx'];

export type V3 = [number, number, number];

export interface HumanPart {
  group: PartGroup;
  geo: THREE.BufferGeometry;
  color: THREE.Color;
  bind: Bind;
  /** 'shoe' parts are measured for the bounds test. */
  tag?: 'shoe';
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpO = new THREE.Vector3();

/** Flat shaded, non indexed copy with position and normal only. Consumes `geo`. */
export function flatten(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
  g.computeVertexNormals();
  return g;
}

const xf = (at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1], at[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ')), new THREE.Vector3(1, 1, 1));

export function boxGeo(size: V3, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
  g.applyMatrix4(xf(at, rot));
  return flatten(g);
}

export function cylGeo(rTop: number, rBot: number, h: number, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], seg = 8, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  g.applyMatrix4(xf(at, rot));
  return flatten(g);
}

/** A cylinder from point a to point b. */
export function cylBetween(a: V3, b: V3, rA: number, rB: number, seg = 8): THREE.BufferGeometry {
  const d = tmpA.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const g = new THREE.CylinderGeometry(rB, rA, len, seg, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(1, 1, 1)));
  return flatten(g);
}

/** Low poly ellipsoid (icosahedron, detail 1 is 80 triangles). */
export function ballGeo(r: number | V3, at: V3 = [0, 0, 0], detail = 1, rot: V3 = [0, 0, 0]): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const s = typeof r === 'number' ? ([r, r, r] as V3) : r;
  g.applyMatrix4(xf(at, rot).multiply(new THREE.Matrix4().makeScale(s[0], s[1], s[2])));
  return flatten(g);
}

export function tubeGeo(points: V3[], r: number, seg = 40, radial = 6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  return flatten(new THREE.TubeGeometry(curve, seg, r, radial, false));
}

/** Pushes a triangle with the winding that faces `outward`. */
function tri(out: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, outward: THREE.Vector3): void {
  tmpN.crossVectors(tmpB.subVectors(b, a), tmpC.subVectors(c, a));
  if (tmpN.dot(outward) < 0) out.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
  else out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
}

export interface LoftLevel {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
}

export interface LoftOpts {
  /** Segments around the ring. */
  n?: number;
  /** Start angle and length (radians) for an open panel. Angle 0 is +z (front), PI/2 is +x (the human's left). */
  arc?: [number, number];
  capTop?: boolean;
  capBottom?: boolean;
}

/** A faceted surface through ellipses stacked in y (limbs, torso, coat panels, hats). Levels may go up or down. */
export function loft(levels: readonly LoftLevel[], o: LoftOpts = {}): THREE.BufferGeometry {
  const n = o.n ?? 8;
  const arc = o.arc;
  const closed = !arc;
  const m = closed ? n : n + 1;
  const pts: THREE.Vector3[][] = levels.map((lv) => {
    const row: THREE.Vector3[] = [];
    for (let j = 0; j < m; j++) {
      const a = arc ? (arc[0] as number) + ((arc[1] as number) * j) / n : (Math.PI * 2 * j) / n;
      row.push(new THREE.Vector3((lv.cx ?? 0) + lv.rx * Math.sin(a), lv.y, (lv.cz ?? 0) + lv.rz * Math.cos(a)));
    }
    return row;
  });
  const out: number[] = [];
  for (let i = 0; i + 1 < levels.length; i++) {
    const A = pts[i] as THREE.Vector3[];
    const B = pts[i + 1] as THREE.Vector3[];
    const la = levels[i] as LoftLevel;
    const lb = levels[i + 1] as LoftLevel;
    for (let j = 0; j < (closed ? n : n); j++) {
      const j2 = closed ? (j + 1) % n : j + 1;
      const a = A[j] as THREE.Vector3;
      const b = A[j2] as THREE.Vector3;
      const c = B[j2] as THREE.Vector3;
      const d = B[j] as THREE.Vector3;
      const mid = tmpO.set((a.x + b.x + c.x + d.x) / 4, 0, (a.z + b.z + c.z + d.z) / 4);
      const axis = new THREE.Vector3(((la.cx ?? 0) + (lb.cx ?? 0)) / 2, 0, ((la.cz ?? 0) + (lb.cz ?? 0)) / 2);
      const outward = mid.clone().sub(axis);
      tri(out, a, b, c, outward);
      tri(out, a, c, d, outward);
    }
  }
  const capAt = (idx: number, up: number): void => {
    const row = pts[idx] as THREE.Vector3[];
    const lv = levels[idx] as LoftLevel;
    const centre = new THREE.Vector3(lv.cx ?? 0, lv.y, lv.cz ?? 0);
    const dir = new THREE.Vector3(0, up, 0);
    for (let j = 0; j < (closed ? n : n); j++) {
      const j2 = closed ? (j + 1) % n : j + 1;
      tri(out, centre, row[j] as THREE.Vector3, row[j2] as THREE.Vector3, dir);
    }
  };
  if (o.capTop) capAt(levels[0] && levels[levels.length - 1] && (levels[0] as LoftLevel).y > (levels[levels.length - 1] as LoftLevel).y ? 0 : levels.length - 1, 1);
  if (o.capBottom) capAt(levels[0] && levels[levels.length - 1] && (levels[0] as LoftLevel).y > (levels[levels.length - 1] as LoftLevel).y ? levels.length - 1 : 0, -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

export interface RingStation {
  z: number;
  /** Ring points in x, y (a closed loop, any start). */
  ring: ReadonlyArray<readonly [number, number]>;
}

/** Stations stacked along z (a shoe): quads between neighbouring rings, both ends closed. `at` shifts everything. */
export function ringLoft(stations: readonly RingStation[], at: V3 = [0, 0, 0]): THREE.BufferGeometry {
  const out: number[] = [];
  const P = stations.map((s) => s.ring.map((r) => new THREE.Vector3(r[0] + at[0], r[1] + at[1], s.z + at[2])));
  const centreOf = (row: THREE.Vector3[]): THREE.Vector3 => {
    const c = new THREE.Vector3();
    for (const v of row) c.add(v);
    return c.multiplyScalar(1 / row.length);
  };
  for (let i = 0; i + 1 < P.length; i++) {
    const A = P[i] as THREE.Vector3[];
    const B = P[i + 1] as THREE.Vector3[];
    const ca = centreOf(A).add(centreOf(B)).multiplyScalar(0.5);
    const n = A.length;
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      const a = A[j] as THREE.Vector3;
      const b = A[j2] as THREE.Vector3;
      const c = B[j2] as THREE.Vector3;
      const d = B[j] as THREE.Vector3;
      const mid = new THREE.Vector3().add(a).add(b).add(c).add(d).multiplyScalar(0.25).sub(ca);
      mid.z = 0;
      tri(out, a, b, c, mid);
      tri(out, a, c, d, mid);
    }
  }
  const cap = (row: THREE.Vector3[], dirZ: number): void => {
    const c = centreOf(row);
    const dir = new THREE.Vector3(0, 0, dirZ);
    for (let j = 0; j < row.length; j++) tri(out, c, row[j] as THREE.Vector3, row[(j + 1) % row.length] as THREE.Vector3, dir);
  };
  cap(P[0] as THREE.Vector3[], -1);
  cap(P[P.length - 1] as THREE.Vector3[], 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

export interface FinishedHuman {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** Non empty groups in draw order with their vertex ranges. */
  groups: Array<{ group: PartGroup; start: number; count: number }>;
  /** Measured in the canonical (unscaled) rest pose. */
  dims: { height: number; shoeLength: number; shoeWidth: number; triangles: number };
}

/** Collects the parts of one human and turns them into skinned arrays. */
export class HumanParts {
  readonly parts: HumanPart[] = [];

  add(group: PartGroup, color: number, geo: THREE.BufferGeometry, bind: Bind, tag?: 'shoe'): this {
    const g = geo.index || geo.getAttribute('normal') === undefined ? flatten(geo) : geo;
    this.parts.push({ group, geo: g, color: new THREE.Color(color), bind, tag });
    return this;
  }

  finish(): FinishedHuman {
    const order = GROUP_ORDER.filter((g) => this.parts.some((p) => p.group === g));
    let total = 0;
    for (const p of this.parts) total += p.geo.getAttribute('position').count;
    const position = new Float32Array(total * 3);
    const normal = new Float32Array(total * 3);
    const color = new Float32Array(total * 3);
    const skinIndex = new Uint16Array(total * 4);
    const skinWeight = new Float32Array(total * 4);
    const groups: FinishedHuman['groups'] = [];
    const idx: number[] = [];
    const wts: number[] = [];
    const shoeBox = new THREE.Box3();
    let height = 0;
    let at = 0;
    for (const g of order) {
      const start = at;
      for (const p of this.parts) {
        if (p.group !== g) continue;
        const pos = p.geo.getAttribute('position') as THREE.BufferAttribute;
        const nor = p.geo.getAttribute('normal') as THREE.BufferAttribute;
        const vc = p.geo.getAttribute('color') as THREE.BufferAttribute | undefined;
        for (let i = 0; i < pos.count; i++) {
          const o = at + i;
          position[o * 3] = pos.getX(i);
          position[o * 3 + 1] = pos.getY(i);
          position[o * 3 + 2] = pos.getZ(i);
          normal[o * 3] = nor.getX(i);
          normal[o * 3 + 1] = nor.getY(i);
          normal[o * 3 + 2] = nor.getZ(i);
          // A part may carry its own per vertex fade (the flashlight beam); it multiplies the part colour.
          const k = vc ? vc.getX(i) : 1;
          color[o * 3] = p.color.r * k;
          color[o * 3 + 1] = p.color.g * k;
          color[o * 3 + 2] = p.color.b * k;
          weightsAt(pos.getY(i), p.bind, idx, wts);
          for (let k = 0; k < 4; k++) {
            skinIndex[o * 4 + k] = idx[k] ?? 0;
            skinWeight[o * 4 + k] = wts[k] ?? 0;
          }
          if (g !== 'fx') height = Math.max(height, pos.getY(i));
          if (p.tag === 'shoe' && pos.getX(i) > 0) shoeBox.expandByPoint(tmpA.set(pos.getX(i), pos.getY(i), pos.getZ(i)));
        }
        at += pos.count;
      }
      groups.push({ group: g, start, count: at - start });
    }
    for (const p of this.parts) p.geo.dispose();
    this.parts.length = 0;
    return {
      position, normal, color, skinIndex, skinWeight, groups,
      dims: { height, shoeLength: shoeBox.max.z - shoeBox.min.z, shoeWidth: shoeBox.max.x - shoeBox.min.x, triangles: total / 3 },
    };
  }
}
