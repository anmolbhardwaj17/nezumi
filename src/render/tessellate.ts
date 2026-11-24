import * as THREE from 'three';

/**
 * Splits a mesh until no triangle wider than `maxEdge / 4` has an edge longer than `maxEdge` (m), every attribute
 * interpolated (P2B-004 spike: the vertex density a per vertex bake needs on big walls and floors, and the option (c)
 * preview of a lightmap's detail). Thin slivers (pipes, ribs, cords) are left as they are unless a neighbour splits them.
 * Stops early when the vertex count passes `maxVerts`. The input is not changed.
 *
 * P2B-006: the region bake runs this at every load, and refines further where the bake asked for it (`Refiner.passMarked`:
 * the triangles a bake file lists, round by round, near contact shadows and light edges). So it is built for speed: open
 * addressing integer tables instead of string or float keyed maps, typed arrays, and only the triangles that can change are
 * looked at (a triangle that holds no marked edge is never touched). The output keeps the input's vertices first, in
 * order, then the new ones in the order they were made; it is deterministic (a bake file is tied to it by vertex order).
 */

/** Position weld resolution (1e-4 m). */
const Q = 1e4;

type Interleaved = { isInterleavedBufferAttribute?: boolean };

/** Open addressing hash table from 2 or 3 int32 keys to an int32 value (-1 = absent). */
export class IntKeyMap {
  private keys: Int32Array;
  private vals: Int32Array;
  private mask: number;
  size = 0;
  constructor(
    private readonly arity: 2 | 3,
    capacity = 1024,
  ) {
    let cap = 16;
    while (cap < capacity * 2) cap *= 2;
    this.keys = new Int32Array(cap * arity);
    this.vals = new Int32Array(cap).fill(-1);
    this.mask = cap - 1;
  }
  private slot(a: number, b: number, c: number): number {
    let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
    h ^= h >>> 15;
    let s = h & this.mask;
    const ar = this.arity;
    for (;;) {
      if (this.vals[s] === -1) return s;
      const o = s * ar;
      if (this.keys[o] === a && this.keys[o + 1] === b && (ar === 2 || this.keys[o + 2] === c)) return s;
      s = (s + 1) & this.mask;
    }
  }
  get(a: number, b: number, c = 0): number {
    return this.vals[this.slot(a, b, c)] ?? -1;
  }
  set(a: number, b: number, c: number, v: number): void {
    const s = this.slot(a, b, c);
    if (this.vals[s] === -1) {
      const o = s * this.arity;
      this.keys[o] = a;
      this.keys[o + 1] = b;
      if (this.arity === 3) this.keys[o + 2] = c;
      this.size++;
    }
    this.vals[s] = v;
    if (this.size * 2 > this.mask) this.grow();
  }
  private grow(): void {
    const ok = this.keys;
    const ov = this.vals;
    const ar = this.arity;
    const cap = (this.mask + 1) * 2;
    this.keys = new Int32Array(cap * ar);
    this.vals = new Int32Array(cap).fill(-1);
    this.mask = cap - 1;
    this.size = 0;
    for (let s = 0; s < ov.length; s++) {
      const v = ov[s] ?? -1;
      if (v === -1) continue;
      this.set(ok[s * ar] ?? 0, ok[s * ar + 1] ?? 0, ar === 3 ? (ok[s * ar + 2] ?? 0) : 0, v);
    }
  }
}

/** True when some triangle of `g` would be split by `tessellate(g, maxEdge)` (a quick test before copying anything). */
export function needsTessellation(g: THREE.BufferGeometry, maxEdge: number): boolean {
  const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) return false;
  if ((pos as unknown as Interleaved).isInterleavedBufferAttribute) return true;
  const idx = g.index ? (g.index.array as ArrayLike<number>) : null;
  const n = idx ? idx.length : pos.count;
  const p = pos.array as ArrayLike<number>;
  for (let t = 0; t + 2 < n; t += 3) {
    const a = (idx ? (idx[t] ?? 0) : t) * 3;
    const b = (idx ? (idx[t + 1] ?? 0) : t + 1) * 3;
    const c = (idx ? (idx[t + 2] ?? 0) : t + 2) * 3;
    if (wide(p, a, b, c, maxEdge) > 0) return true;
  }
  return false;
}

/** Squared lengths of a triangle's edges ab, bc, ca (offsets into `p`). */
function edges2(p: ArrayLike<number>, a: number, b: number, c: number, out: Float64Array): void {
  const ax = p[a] ?? 0;
  const ay = p[a + 1] ?? 0;
  const az = p[a + 2] ?? 0;
  const bx = p[b] ?? 0;
  const by = p[b + 1] ?? 0;
  const bz = p[b + 2] ?? 0;
  const cx = p[c] ?? 0;
  const cy = p[c + 1] ?? 0;
  const cz = p[c + 2] ?? 0;
  out[0] = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
  out[1] = (bx - cx) ** 2 + (by - cy) ** 2 + (bz - cz) ** 2;
  out[2] = (cx - ax) ** 2 + (cy - ay) ** 2 + (cz - az) ** 2;
}

const E2 = new Float64Array(3);

/** Which edge is the longest: 1 (ab), 2 (bc) or 3 (ca); ties go to the first. */
function longestEdge(p: ArrayLike<number>, a: number, b: number, c: number): number {
  edges2(p, a, b, c, E2);
  const ab = E2[0] ?? 0;
  const bc = E2[1] ?? 0;
  const ca = E2[2] ?? 0;
  const long = Math.max(ab, bc, ca);
  return long === ab ? 1 : long === bc ? 2 : 3;
}

/** 0 when the triangle (offsets into `p`) stays; else 1, 2 or 3: which edge is the longest (ab, bc, ca). */
function wide(p: ArrayLike<number>, a: number, b: number, c: number, maxEdge: number): number {
  const ax = p[a] ?? 0;
  const ay = p[a + 1] ?? 0;
  const az = p[a + 2] ?? 0;
  const ux = (p[b] ?? 0) - ax;
  const uy = (p[b + 1] ?? 0) - ay;
  const uz = (p[b + 2] ?? 0) - az;
  const vx = (p[c] ?? 0) - ax;
  const vy = (p[c + 1] ?? 0) - ay;
  const vz = (p[c + 2] ?? 0) - az;
  const lab = Math.sqrt(ux * ux + uy * uy + uz * uz);
  const lca = Math.sqrt(vx * vx + vy * vy + vz * vz);
  const wx = vx - ux;
  const wy = vy - uy;
  const wz = vz - uz;
  const lbc = Math.sqrt(wx * wx + wy * wy + wz * wz);
  const long = Math.max(lab, lbc, lca);
  if (long <= maxEdge) return 0;
  // Slivers (pipes, ribs, cords, trim) keep their own density: only triangles wider than a quarter of the edge length
  // are split, so the vertex count follows surface area, not length.
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  if (Math.sqrt(cx * cx + cy * cy + cz * cz) / long < maxEdge * 0.25) return 0;
  return long === lab ? 1 : long === lbc ? 2 : 3;
}

/** A growable float array for one attribute. */
class Grow {
  arr: Float64Array;
  len: number;
  constructor(
    init: ArrayLike<number>,
    readonly size: number,
  ) {
    this.arr = new Float64Array(Math.max(16, Math.ceil(init.length * 1.25)));
    this.arr.set(init as ArrayLike<number>);
    this.len = init.length;
  }
  /** Appends the mean of items i and j. */
  mid(i: number, j: number): void {
    if (this.len + this.size > this.arr.length) {
      const next = new Float64Array(this.arr.length * 2);
      next.set(this.arr);
      this.arr = next;
    }
    const s = this.size;
    for (let c = 0; c < s; c++) this.arr[this.len + c] = ((this.arr[i * s + c] ?? 0) + (this.arr[j * s + c] ?? 0)) / 2;
    this.len += s;
  }
}

function readAttribute(a: THREE.BufferAttribute): ArrayLike<number> {
  if (!(a as unknown as Interleaved).isInterleavedBufferAttribute && !a.normalized) return a.array as ArrayLike<number>;
  const out = new Float64Array(a.count * a.itemSize);
  for (let i = 0, o = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[o++] = a.getComponent(i, c);
  return out;
}

/**
 * Conforming longest edge refinement (red-green) of one geometry, pass by pass: each pass marks edges (the longest edge of
 * each chosen triangle), then every triangle holding marked edges splits: 1 marked edge bisects, 2 split in three, 3 split
 * four ways, so neighbours always agree and no T junction opens. Vertices are welded by position (0.1 mm), so hard edges
 * (split vertices) refine the same on both sides. A split triangle keeps its slot (first piece) and appends the others.
 */
export class Refiner {
  private readonly names: string[];
  private readonly grows: Grow[];
  private readonly pg: Grow;
  /** Triangle vertex indices, 3 per triangle. */
  idx: number[];
  /** Vertex count of the input. */
  readonly inputVerts: number;
  /** Welded id per vertex (-1 until asked). */
  private pids: Int32Array;
  private readonly weld = new IntKeyMap(3, 4096);
  private nextPid = 0;
  /** Triangles that may still split by the wide rule (offsets into idx). */
  private live: number[] | null = null;

  constructor(private readonly src: THREE.BufferGeometry) {
    this.names = Object.keys(src.attributes);
    this.grows = this.names.map((k) => {
      const a = src.getAttribute(k) as THREE.BufferAttribute;
      return new Grow(readAttribute(a), a.itemSize);
    });
    this.pg = this.grows[this.names.indexOf('position')] as Grow;
    this.inputVerts = this.pg.len / 3;
    if (src.index) {
      const s = src.index.array as ArrayLike<number>;
      this.idx = new Array<number>(src.index.count);
      for (let i = 0; i < this.idx.length; i++) this.idx[i] = s[i] ?? 0;
    } else {
      this.idx = new Array<number>(this.inputVerts);
      for (let i = 0; i < this.inputVerts; i++) this.idx[i] = i;
    }
    this.idx.length -= this.idx.length % 3;
    this.pids = new Int32Array(Math.max(16, this.inputVerts * 2)).fill(-1);
  }

  get vertexCount(): number {
    return this.pg.len / 3;
  }

  get triangleCount(): number {
    return this.idx.length / 3;
  }

  /** Positions (x, y, z per vertex, the live array: read only). */
  get positions(): Float64Array {
    return this.pg.arr;
  }

  /** The live values of one attribute (read only; new normals are means, not yet normalized), or null. */
  attribute(name: string): Float64Array | null {
    const i = this.names.indexOf(name);
    return i < 0 ? null : (this.grows[i] as Grow).arr;
  }

  private pidOf(v: number): number {
    if (v >= this.pids.length) {
      const next = new Int32Array(Math.max(v + 1, this.pids.length * 2)).fill(-1);
      next.set(this.pids);
      this.pids = next;
    }
    const have = this.pids[v] ?? -1;
    if (have >= 0) return have;
    const P = this.pg.arr;
    const xi = Math.round((P[v * 3] ?? 0) * Q);
    const yi = Math.round((P[v * 3 + 1] ?? 0) * Q);
    const zi = Math.round((P[v * 3 + 2] ?? 0) * Q);
    let id = this.weld.get(xi, yi, zi);
    if (id < 0) {
      id = this.nextPid++;
      this.weld.set(xi, yi, zi, id);
    }
    this.pids[v] = id;
    return id;
  }

  /** One pass of the wide rule (`tessellate`). Returns false when nothing split. */
  passWide(maxEdge: number): boolean {
    const P = this.pg.arr;
    const idx = this.idx;
    if (!this.live) {
      // A triangle with every edge at most maxEdge never splits by this rule, and never holds a marked edge (a marked edge is
      // a wide triangle's longest, so longer than maxEdge): it is never looked at.
      this.live = [];
      const m2 = maxEdge * maxEdge;
      for (let t = 0; t < idx.length; t += 3) {
        edges2(P, (idx[t] ?? 0) * 3, (idx[t + 1] ?? 0) * 3, (idx[t + 2] ?? 0) * 3, E2);
        if (Math.max(E2[0] ?? 0, E2[1] ?? 0, E2[2] ?? 0) > m2) this.live.push(t);
      }
    }
    const marks: number[] = [];
    for (const t of this.live) {
      const w = wide(P, (idx[t] ?? 0) * 3, (idx[t + 1] ?? 0) * 3, (idx[t + 2] ?? 0) * 3, maxEdge);
      if (w) marks.push(t, w);
    }
    if (!marks.length) return false;
    const m2 = maxEdge * maxEdge;
    const nextLive: number[] = [];
    const seen = new Set<number>();
    this.split(marks, this.live, (t) => {
      if (seen.has(t)) return;
      seen.add(t);
      edges2(this.pg.arr, (idx[t] ?? 0) * 3, (idx[t + 1] ?? 0) * 3, (idx[t + 2] ?? 0) * 3, E2);
      if (Math.max(E2[0] ?? 0, E2[1] ?? 0, E2[2] ?? 0) > m2) nextLive.push(t);
    });
    this.live = nextLive;
    return true;
  }

  /** One pass that splits the longest edge of each listed triangle (indices in the current triangle list), with closure. */
  passMarked(tris: ArrayLike<number>): void {
    if (!tris.length) return;
    const P = this.pg.arr;
    const idx = this.idx;
    const marks: number[] = [];
    for (let i = 0; i < tris.length; i++) {
      const t = (tris[i] ?? 0) * 3;
      if (t < 0 || t + 2 >= idx.length) continue;
      marks.push(t, longestEdge(P, (idx[t] ?? 0) * 3, (idx[t + 1] ?? 0) * 3, (idx[t + 2] ?? 0) * 3));
    }
    this.split(marks, null, null);
    this.live = null;
  }

  /**
   * Every split of every pass so far, when recording (`record()`): per pass, pairs of (triangle index, edge mask: 1 = ab,
   * 2 = bc, 4 = ca) in the order they were made. `replay` repeats a pass exactly from such a list without measuring or
   * welding anything (the runtime bake: the file carries the bake tool's passes).
   */
  passes: number[][] | null = null;

  /**
   * P7-145: the input triangle each triangle came from (index into the input's triangle list), when tracked
   * (`trackOrigin()` before any split): the bake atlas rasterizes each split triangle into its input triangle's chart.
   */
  origin: number[] | null = null;

  /** Starts tracking each triangle's input triangle (`origin`). Call before the first split. */
  trackOrigin(): this {
    this.origin = Array.from({ length: this.idx.length / 3 }, (_, i) => i);
    return this;
  }

  /** Starts recording the passes (bake tool). */
  record(): this {
    this.passes = [];
    return this;
  }

  /** Repeats one recorded pass (pairs of triangle index and edge mask). */
  replay(pass: ArrayLike<number>): void {
    const mids = new IntKeyMap(2, pass.length);
    for (let k = 0; k + 1 < pass.length; k += 2) {
      const mask = pass[k + 1] ?? 0;
      this.splitTri((pass[k] ?? 0) * 3, (mask & 1) !== 0, (mask & 2) !== 0, (mask & 4) !== 0, mids, null);
    }
  }

  /** Splits triangle offset `t` by its marked edges (in place plus appended pieces); new mid vertices are keyed by vertex pair. */
  private splitTri(t: number, mab: boolean, mbc: boolean, mca: boolean, mids: IntKeyMap, onTri: ((t: number) => void) | null): void {
    const idx = this.idx;
    const a = idx[t] ?? 0;
    const b = idx[t + 1] ?? 0;
    const c = idx[t + 2] ?? 0;
    const mid = (i: number, j: number): number => {
      const lo = i < j ? i : j;
      const hi = i < j ? j : i;
      const have = mids.get(lo, hi);
      if (have >= 0) return have;
      const nv = this.pg.len / 3;
      for (const g of this.grows) g.mid(i, j);
      mids.set(lo, hi, 0, nv);
      return nv;
    };
    const from = this.origin ? (this.origin[t / 3] ?? 0) : 0;
    const put = (at0: number, x: number, y: number, z: number): void => {
      let at = at0;
      if (at < 0) {
        at = idx.length;
        idx.push(x, y, z);
        this.origin?.push(from);
      } else {
        idx[at] = x;
        idx[at + 1] = y;
        idx[at + 2] = z;
      }
      onTri?.(at);
    };
    if (mab && mbc && mca) {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      put(t, a, ab, ca);
      put(-1, ab, b, bc);
      put(-1, ca, bc, c);
      put(-1, ab, bc, ca);
    } else if (mab && mbc) {
      const m1 = mid(a, b);
      const m2 = mid(b, c);
      put(t, m1, b, m2);
      put(-1, a, m1, m2);
      put(-1, a, m2, c);
    } else if (mbc && mca) {
      const m1 = mid(b, c);
      const m2 = mid(c, a);
      put(t, m1, c, m2);
      put(-1, b, m1, m2);
      put(-1, b, m2, a);
    } else if (mca && mab) {
      const m1 = mid(c, a);
      const m2 = mid(a, b);
      put(t, m1, a, m2);
      put(-1, c, m1, m2);
      put(-1, c, m2, b);
    } else if (mab) {
      const m = mid(a, b);
      put(t, a, m, c);
      put(-1, m, b, c);
    } else if (mbc) {
      const m = mid(b, c);
      put(t, a, b, m);
      put(-1, a, m, c);
    } else if (mca) {
      const m = mid(c, a);
      put(t, a, b, m);
      put(-1, m, b, c);
    } else onTri?.(t);
  }

  /**
   * Marks the given edges (`marks`: triangle offset, edge 1..3 pairs) and splits every triangle that holds one. `among`:
   * only these triangles can hold a marked edge (the wide rule's live list), else every triangle is checked (fast reject by
   * a touched flag per welded vertex). `onTri` hears every triangle written (kept or new).
   */
  private split(marks: number[], among: number[] | null, onTri: ((t: number) => void) | null): void {
    const idx = this.idx;
    const marked = new IntKeyMap(2, marks.length);
    let touched = new Uint8Array(Math.max(16, this.nextPid + marks.length));
    const touch = (p: number): void => {
      if (p >= touched.length) {
        const n = new Uint8Array(Math.max(p + 1, touched.length * 2));
        n.set(touched);
        touched = n;
      }
      touched[p] = 1;
    };
    for (let k = 0; k < marks.length; k += 2) {
      const t = marks[k] ?? 0;
      const w = marks[k + 1] ?? 1;
      const i = idx[t + (w === 1 ? 0 : w === 2 ? 1 : 2)] ?? 0;
      const j = idx[t + (w === 1 ? 1 : w === 2 ? 2 : 0)] ?? 0;
      const p = this.pidOf(i);
      const q = this.pidOf(j);
      marked.set(Math.min(p, q), Math.max(p, q), 0, 1);
      touch(p);
      touch(q);
    }
    const isMarked = (i: number, j: number): boolean => {
      const a = this.pidOf(i);
      const b = this.pidOf(j);
      if (!touched[a] || !touched[b]) return false;
      return a < b ? marked.get(a, b) === 1 : marked.get(b, a) === 1;
    };
    const mids = new IntKeyMap(2, marks.length * 2);
    const rec = this.passes ? [] as number[] : null;
    if (rec) this.passes?.push(rec);
    const visit = (t: number): void => {
      const a = idx[t] ?? 0;
      const b = idx[t + 1] ?? 0;
      const c = idx[t + 2] ?? 0;
      const mab = isMarked(a, b);
      const mbc = isMarked(b, c);
      const mca = isMarked(c, a);
      if (rec && (mab || mbc || mca)) rec.push(t / 3, (mab ? 1 : 0) | (mbc ? 2 : 0) | (mca ? 4 : 0));
      this.splitTri(t, mab, mbc, mca, mids, onTri);
    };
    if (among) for (const t of among) visit(t);
    else {
      const n = idx.length;
      for (let t = 0; t < n; t += 3) {
        // Fast reject: a triangle with fewer than two touched vertices holds no marked edge.
        const ta = touched[this.pidOf(idx[t] ?? 0)] ?? 0;
        const tb = touched[this.pidOf(idx[t + 1] ?? 0)] ?? 0;
        const tc = touched[this.pidOf(idx[t + 2] ?? 0)] ?? 0;
        if (ta + tb + tc >= 2) visit(t);
      }
    }
  }

  /** The refined geometry (new arrays; the input is not changed). */
  build(): THREE.BufferGeometry {
    const out = new THREE.BufferGeometry();
    this.names.forEach((k, n) => {
      const srcAttr = this.src.getAttribute(k) as THREE.BufferAttribute;
      const g = this.grows[n] as Grow;
      const data = g.arr.subarray(0, g.len);
      out.setAttribute(k, new THREE.BufferAttribute(srcAttr.normalized ? normalizedArray(srcAttr, data) : new Float32Array(data), g.size, srcAttr.normalized));
    });
    const nrm = out.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (nrm) {
      const a = nrm.array as Float32Array;
      // Only the new vertices are means of two normals; the input's own keep their values.
      for (let i = this.inputVerts * 3; i < a.length; i += 3) {
        const l = Math.sqrt((a[i] ?? 0) ** 2 + (a[i + 1] ?? 0) ** 2 + (a[i + 2] ?? 0) ** 2) || 1;
        a[i] = (a[i] ?? 0) / l;
        a[i + 1] = (a[i + 1] ?? 0) / l;
        a[i + 2] = (a[i + 2] ?? 0) / l;
      }
    }
    out.setIndex(new THREE.BufferAttribute(this.vertexCount > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    return out;
  }
}

export function tessellate(src: THREE.BufferGeometry, maxEdge: number, maxVerts = 400_000): THREE.BufferGeometry {
  const r = new Refiner(src);
  for (let pass = 0; pass < 16; pass++) {
    if (r.vertexCount > maxVerts) break;
    if (!r.passWide(maxEdge)) break;
  }
  return r.build();
}

/** A normalized attribute (vertex colours as bytes) keeps its type: the interpolated values are written back normalized. */
function normalizedArray(a: THREE.BufferAttribute, d: ArrayLike<number>): THREE.TypedArray {
  const Ctor = (a.array as THREE.TypedArray).constructor as new (n: number) => THREE.TypedArray;
  const out = new Ctor(d.length);
  const tmp = new THREE.BufferAttribute(out, a.itemSize, true);
  for (let i = 0; i < d.length; i++) tmp.setComponent(Math.floor(i / a.itemSize), i % a.itemSize, d[i] ?? 0);
  return out;
}
