import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PROP_MATS, type PropMatDef, type PropMatId } from './propMats';
import { tileMeters } from '../../data/materials';

/** Meters, [x, y, z]. Prefabs are built y up with the origin on the floor. */
export type V3 = [number, number, number];

/** Where a part sits inside its prefab. `rot` is an XYZ euler in radians. */
export interface Xf {
  at?: V3;
  rot?: V3;
  scale?: V3 | number;
}

export interface Part {
  mat: PropMatId;
  geo: THREE.BufferGeometry;
}

const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();

export function xfMatrix(xf: Xf | undefined, out = new THREE.Matrix4()): THREE.Matrix4 {
  const at = xf?.at ?? [0, 0, 0];
  const rot = xf?.rot ?? [0, 0, 0];
  const s = xf?.scale ?? 1;
  tmpP.set(at[0], at[1], at[2]);
  tmpQ.setFromEuler(tmpE.set(rot[0], rot[1], rot[2], 'XYZ'));
  if (typeof s === 'number') tmpS.set(s, s, s);
  else tmpS.set(s[0], s[1], s[2]);
  return out.compose(tmpP, tmpQ, tmpS);
}

/** Unique vertex positions of a geometry as a flat list (for a convex hull collider). Consumes `geo`: it is disposed. */
export function pointsOf(geo: THREE.BufferGeometry, xf?: Xf): number[] {
  const g = geo.clone();
  g.applyMatrix4(xfMatrix(xf));
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const seen = new Set<string>();
  const out: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x, y, z);
  }
  g.dispose();
  geo.dispose();
  return out;
}

/** Triangles of a geometry as a trimesh (vertices plus indices). */
export function trimeshOf(geo: THREE.BufferGeometry, xf?: Xf): { vertices: number[]; indices: number[] } {
  const g = geo.clone();
  g.applyMatrix4(xfMatrix(xf));
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const vertices: number[] = [];
  for (let i = 0; i < pos.count; i++) vertices.push(pos.getX(i), pos.getY(i), pos.getZ(i));
  const indices: number[] = [];
  if (g.index) for (let i = 0; i < g.index.count; i++) indices.push(g.index.getX(i));
  else for (let i = 0; i < pos.count; i++) indices.push(i);
  g.dispose();
  return { vertices, indices };
}

/**
 * Box projected UVs in meters, one axis per triangle (so a smooth surface never stretches a texture across an axis
 * switch). `tile` is meters per texture repeat.
 */
export function projectUV(geo: THREE.BufferGeometry, tile: number): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  let uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv || uv.count !== pos.count) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    geo.setAttribute('uv', uv);
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.crossVectors(b.clone().sub(a), c.clone().sub(a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c;
      if (ax >= ay && ax >= az) uv.setXY(i + k, p.z / tile, p.y / tile);
      else if (ay >= az) uv.setXY(i + k, p.x / tile, p.z / tile);
      else uv.setXY(i + k, p.x / tile, p.y / tile);
    }
  }
  uv.needsUpdate = true;
}

/** Same surface seen from the other side (inner wall of a bowl or canopy): triangles reversed, normals negated. */
export function flipped(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const swap = (a: THREE.BufferAttribute, i: number, j: number): void => {
    for (let c = 0; c < a.itemSize; c++) {
      const t = a.getComponent(i, c);
      a.setComponent(i, c, a.getComponent(j, c));
      a.setComponent(j, c, t);
    }
  };
  for (let i = 0; i + 2 < pos.count; i += 3) {
    swap(pos, i + 1, i + 2);
    swap(nor, i + 1, i + 2);
    if (uv) swap(uv, i + 1, i + 2);
  }
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
  return g;
}

/** Faceted look for crumpled things (paper, bags): one normal per triangle. */
export function flat(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose(); // the indexed original is a temporary once the flat copy exists
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}

/**
 * Smooth shades a polyhedron (icosahedron, dodecahedron) after its vertices were pushed around. Those come non indexed,
 * so computeVertexNormals alone gives one normal per face and a faceted pebble look; this welds the shared corners first.
 */
export function smoothBlob(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  const g = mergeVertices(geo);
  if (g !== geo) geo.dispose();
  g.computeVertexNormals();
  return g;
}

/** Deterministic value noise in [-1, 1] from a position, so crumpled shapes are identical every run. */
export function hashNoise(x: number, y: number, z: number, seed = 0): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

/** Normalises a geometry to what the merger needs: non indexed, position + normal + uv + colour only. */
function normalise(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  let g = geo;
  if (g.index) {
    g = g.toNonIndexed();
    geo.dispose();
  }
  // An optional per vertex `shade` (itemSize 1) multiplies the tint: baked AO and light that a helper knows per vertex
  // (a bent tunnel's depth along its path), which a position only `shade()` cannot work out.
  const shadeAttr = g.getAttribute('shade') as THREE.BufferAttribute | undefined;
  const shadeAt = shadeAttr ? Float32Array.from({ length: shadeAttr.count }, (_, i) => shadeAttr.getX(i)) : null;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const n = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = shadeAt ? Math.max(0, shadeAt[i] ?? 1) : 1;
    col[i * 3] = color.r * k;
    col[i * 3 + 1] = color.g * k;
    col[i * 3 + 2] = color.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * P7-235: how a `bevelBox` rounds its edges. The box is a rounded rectangle profile swept along `axis`; the four
 * profile corners are, in the profile plane's (u, v): (-u,-v), (+u,-v), (+u,+v), (-u,+v), where (u, v) is (x, z) for
 * axis y, (z, y) for axis x and (x, y) for axis z. So axis y rounds the four vertical edges, axis x the four edges along x
 * (corner 2 is the top front edge, corner 3 the top back), axis z the four edges along z.
 */
export interface Bevel {
  axis?: 'x' | 'y' | 'z';
  /** Corner radius in meters, one for all corners or one per corner (0 is a sharp corner). */
  r: number | readonly [number, number, number, number];
  /** Segments per corner: 1 is a flat chamfer, more is a smooth round (default 1). */
  seg?: number;
}

/**
 * A box with chamfered or rounded edges along one axis, centred on the origin like `BoxGeometry` (non indexed, flat caps,
 * smooth normals across a round, flat across a chamfer). Triangles: 4 per profile edge (two on the side, one per cap).
 */
export function bevelBoxGeometry(size: V3, bevel: Bevel): THREE.BufferGeometry {
  const axis = bevel.axis ?? 'y';
  const seg = Math.max(1, Math.round(bevel.seg ?? 1));
  const [sx, sy, sz] = size;
  // Half sizes in the profile plane (u, v) and along the sweep (w).
  const [hu, hv, hw] = axis === 'y' ? [sx / 2, sz / 2, sy / 2] : axis === 'x' ? [sz / 2, sy / 2, sx / 2] : [sx / 2, sy / 2, sz / 2];
  const rs = typeof bevel.r === 'number' ? [bevel.r, bevel.r, bevel.r, bevel.r] : bevel.r;
  const cap = Math.min(hu, hv);
  // Profile points counter clockwise in (u, v), each with its corner index and its round normal.
  const pts: Array<{ u: number; v: number; c: number; nu: number; nv: number }> = [];
  const signs: ReadonlyArray<readonly [number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let c = 0; c < 4; c++) {
    const [su, sv] = signs[c] as readonly [number, number];
    const r = Math.max(0, Math.min(cap, rs[c] ?? 0));
    const a0 = Math.PI + (c * Math.PI) / 2;
    if (r <= 1e-6) {
      pts.push({ u: su * hu, v: sv * hv, c, nu: 0, nv: 0 });
      continue;
    }
    const cu = su * (hu - r);
    const cv = sv * (hv - r);
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((Math.PI / 2) * i) / seg;
      pts.push({ u: cu + Math.cos(a) * r, v: cv + Math.sin(a) * r, c, nu: Math.cos(a), nv: Math.sin(a) });
    }
  }
  // Drop repeated points (two radii meeting at a full half round).
  const ring = pts.filter((p, i) => {
    const q = pts[(i + 1) % pts.length] as (typeof pts)[number];
    return Math.hypot(p.u - q.u, p.v - q.v) > 1e-7;
  });
  const toXYZ = (u: number, v: number, w: number): [number, number, number] => (axis === 'y' ? [u, w, v] : axis === 'x' ? [w, v, u] : [u, v, w]);
  const pos: number[] = [];
  const nor: number[] = [];
  const tri = (a: [number, number, number], b: [number, number, number], c: [number, number, number], na: [number, number, number], nb: [number, number, number], nc: [number, number, number]): void => {
    // Wind each triangle so it faces its intended normal (the axis mapping may be left handed).
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const g = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const n = [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]];
    const ok = g[0]! * n[0]! + g[1]! * n[1]! + g[2]! * n[2]! >= 0;
    const list = ok ? [[a, na], [b, nb], [c, nc]] : [[a, na], [c, nc], [b, nb]];
    for (const [p, q] of list) {
      pos.push(...(p as number[]));
      nor.push(...(q as number[]));
    }
  };
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[i] as (typeof ring)[number];
    const q = ring[(i + 1) % n] as (typeof ring)[number];
    const du = q.u - p.u;
    const dv = q.v - p.v;
    const len = Math.hypot(du, dv);
    // Outward normal of a counter clockwise edge; a round's own normals inside one corner.
    const flatN = toXYZ(dv / len, -du / len, 0);
    const round = seg > 1 && p.c === q.c && (p.nu !== 0 || p.nv !== 0) && (q.nu !== 0 || q.nv !== 0);
    const np = round ? toXYZ(p.nu, p.nv, 0) : flatN;
    const nq = round ? toXYZ(q.nu, q.nv, 0) : flatN;
    const a = toXYZ(p.u, p.v, -hw);
    const b = toXYZ(q.u, q.v, -hw);
    const c = toXYZ(q.u, q.v, hw);
    const d = toXYZ(p.u, p.v, hw);
    tri(a, b, c, np, nq, nq);
    tri(a, c, d, np, nq, np);
    // Caps: a fan from the middle (the profile is convex).
    const up = toXYZ(0, 0, 1);
    const down = toXYZ(0, 0, -1);
    tri(toXYZ(0, 0, hw), d, c, up, up, up);
    tri(toXYZ(0, 0, -hw), b, a, down, down, down);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return geo;
}

/**
 * P7-245: a box with all twelve edges chamfered by `r` (a brick, a block), centred on the origin like `BoxGeometry`,
 * non indexed with flat normals: 6 faces, 12 edge strips and 8 corner triangles, 44 triangles.
 */
export function chamferBoxGeometry(size: V3, r: number): THREE.BufferGeometry {
  const h = [size[0] / 2, size[1] / 2, size[2] / 2] as const;
  const c = Math.max(0, Math.min(r, h[0] * 0.9, h[1] * 0.9, h[2] * 0.9));
  const pos: number[] = [];
  const nor: number[] = [];
  const pt = (a: number, sa: number, ia: boolean, b: number, sb: number, ib: boolean, k: number, sk: number, ik: boolean): THREE.Vector3 => {
    const v = [0, 0, 0];
    v[a] = sa * (h[a]! - (ia ? c : 0));
    v[b] = sb * (h[b]! - (ib ? c : 0));
    v[k] = sk * (h[k]! - (ik ? c : 0));
    return new THREE.Vector3(v[0], v[1], v[2]);
  };
  // A convex polygon in loop order, fanned, each triangle wound to face away from the middle.
  const poly = (ps: THREE.Vector3[]): void => {
    const mid = ps.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / ps.length);
    for (let i = 1; i + 1 < ps.length; i++) {
      let [p, q, s] = [ps[0]!, ps[i]!, ps[i + 1]!];
      const n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(s, p)).normalize();
      if (n.dot(mid) < 0) {
        [q, s] = [s, q];
        n.negate();
      }
      for (const v of [p, q, s]) {
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
      }
    }
  };
  const S = [-1, 1] as const;
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    const k = (a + 2) % 3;
    for (const sa of S) {
      // The face at a = sa * h, inset on its four edges.
      poly([pt(a, sa, false, b, -1, true, k, -1, true), pt(a, sa, false, b, 1, true, k, -1, true), pt(a, sa, false, b, 1, true, k, 1, true), pt(a, sa, false, b, -1, true, k, 1, true)]);
      // The chamfer strips along axis k between face a and face b.
      for (const sb of S) poly([pt(a, sa, false, b, sb, true, k, -1, true), pt(a, sa, false, b, sb, true, k, 1, true), pt(a, sa, true, b, sb, false, k, 1, true), pt(a, sa, true, b, sb, false, k, -1, true)]);
    }
  }
  for (const sx of S) for (const sy of S) for (const sz of S) poly([pt(0, sx, false, 1, sy, true, 2, sz, true), pt(0, sx, true, 1, sy, false, 2, sz, true), pt(0, sx, true, 1, sy, true, 2, sz, false)]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return geo;
}

/**
 * Collects the parts of one prefab. Every helper bakes its transform into the geometry, so a finished prefab is one
 * merged geometry per surface (`build()`), ready to instance or to merge into a region's static batches.
 */
export class PartBuilder {
  readonly parts: Part[] = [];
  /** P7-448: how many parts the builds so far took (`parts` is emptied by `build()`). */
  private builtParts = 0;
  /** Parts added in all, built or not (a debug count that survives `build()`). */
  get pieces(): number {
    return this.builtParts + this.parts.length;
  }

  /** Any three geometry. `color` is a hex (sRGB) tint baked into the vertices. */
  add(mat: PropMatId, color: number, geo: THREE.BufferGeometry, xf?: Xf): this {
    const g = normalise(geo, new THREE.Color(color));
    g.applyMatrix4(xfMatrix(xf));
    // applyMatrix4 keeps normals right for non uniform scale (it uses the normal matrix).
    this.parts.push({ mat, geo: g });
    return this;
  }

  box(mat: PropMatId, color: number, size: V3, xf?: Xf): this {
    return this.add(mat, color, new THREE.BoxGeometry(size[0], size[1], size[2]), xf);
  }

  /** P7-235: a box with chamfered (seg 1) or rounded edges along one axis (`Bevel`), centred like `box`. */
  bevelBox(mat: PropMatId, color: number, size: V3, bevel: Bevel, xf?: Xf): this {
    return this.add(mat, color, bevelBoxGeometry(size, bevel), xf);
  }

  /** P7-245: a box with all twelve edges chamfered by `r` (`chamferBoxGeometry`, 44 triangles), centred like `box`. */
  chamferBox(mat: PropMatId, color: number, size: V3, r: number, xf?: Xf): this {
    return this.add(mat, color, chamferBoxGeometry(size, r), xf);
  }

  /** Cylinder along local Y: `rTop`, `rBottom`, height. */
  cyl(mat: PropMatId, color: number, rTop: number, rBottom: number, h: number, xf?: Xf, seg = 14, open = false): this {
    return this.add(mat, color, new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open), xf);
  }

  sphere(mat: PropMatId, color: number, r: number, xf?: Xf, seg = 12): this {
    return this.add(mat, color, new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7))), xf);
  }

  /** Ring in the local XY plane (rotate it flat with `rot: [PI / 2, 0, 0]`). */
  torus(mat: PropMatId, color: number, R: number, r: number, xf?: Xf, radial = 6, tubular = 18): this {
    return this.add(mat, color, new THREE.TorusGeometry(R, r, radial, tubular), xf);
  }

  /** Surface of revolution around local Y from (radius, y) points, bottom to top. */
  lathe(mat: PropMatId, color: number, profile: Array<[number, number]>, xf?: Xf, seg = 16): this {
    return this.add(mat, color, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg), xf);
  }

  /** Round tube along a smooth path through `points`. */
  tube(mat: PropMatId, color: number, points: V3[], r: number, xf?: Xf, radial = 6, segments = 24): this {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    return this.add(mat, color, new THREE.TubeGeometry(curve, segments, r, radial, false), xf);
  }

  /** Applies one transform to everything added by `fn` (a tilted assembly). */
  group(xf: Xf, fn: () => void): this {
    const from = this.parts.length;
    fn();
    const m = xfMatrix(xf);
    for (let i = from; i < this.parts.length; i++) this.parts[i]?.geo.applyMatrix4(m);
    return this;
  }

  /**
   * Multiplies the vertex colours of every part added since `from` (a `parts.length` taken before) by `fn(x, y, z)`:
   * baked ambient occlusion for tunnel insides, pits and corners (P2-048).
   */
  shade(from: number, fn: (x: number, y: number, z: number) => number): this {
    for (let i = from; i < this.parts.length; i++) {
      const g = this.parts[i]?.geo;
      if (!g) continue;
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const col = g.getAttribute('color') as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const f = Math.max(0, fn(pos.getX(k), pos.getY(k), pos.getZ(k)));
        col.setXYZ(k, col.getX(k) * f, col.getY(k) * f, col.getZ(k) * f);
      }
    }
    return this;
  }

  /** Merged geometry per surface, with ground shadow baked into the vertex colours (darker near y = 0). */
  build(): Map<PropMatId, THREE.BufferGeometry> {
    const bounds = new THREE.Box3();
    for (const p of this.parts) {
      p.geo.computeBoundingBox();
      if (p.geo.boundingBox) bounds.union(p.geo.boundingBox);
    }
    const height = Math.max(0.001, bounds.max.y);
    const reach = Math.min(0.09, height * 0.5);
    const byMat = new Map<PropMatId, THREE.BufferGeometry[]>();
    for (const p of this.parts) {
      const def: PropMatDef = PROP_MATS[p.mat];
      // Overlays (haze, dust, scratch) and atlas prints (P7-241 labels) keep the UVs their helper gave them.
      if (!def.overlay && !def.atlas) projectUV(p.geo, def.texture ? (def.tile ?? tileMeters(def.texture)) : (def.tile ?? 1));
      const pos = p.geo.getAttribute('position') as THREE.BufferAttribute;
      const col = p.geo.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const k = 0.72 + 0.28 * Math.min(1, Math.max(0, pos.getY(i) / reach));
        col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
      }
      const list = byMat.get(p.mat) ?? [];
      list.push(p.geo);
      byMat.set(p.mat, list);
    }
    const out = new Map<PropMatId, THREE.BufferGeometry>();
    for (const [mat, list] of byMat) {
      const merged = list.length === 1 ? (list[0] as THREE.BufferGeometry) : mergeGeometries(list, false);
      if (!merged) throw new Error(`prefab part merge failed for ${mat}`);
      if (list.length > 1) list.forEach((g) => g.dispose());
      out.set(mat, merged);
    }
    // P7-448: the part geometries are merged; a region's closures (a flicker's apply, an interactable's use) keep the
    // builder's scope alive for the region's life, and with it every part (thousands of geometries a region, about a third
    // of the live heap). A built builder starts empty.
    this.builtParts += this.parts.length;
    this.parts.length = 0;
    return out;
  }
}

/** Bounding box of a built prefab (all surfaces). */
export function boundsOf(geos: Iterable<THREE.BufferGeometry>): THREE.Box3 {
  const box = new THREE.Box3();
  for (const g of geos) {
    g.computeBoundingBox();
    if (g.boundingBox) box.union(g.boundingBox);
  }
  return box;
}

export function triangleCount(geos: Iterable<THREE.BufferGeometry>): number {
  let n = 0;
  for (const g of geos) n += g.getAttribute('position').count / 3;
  return n;
}
