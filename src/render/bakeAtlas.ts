import * as THREE from 'three';

/**
 * P7-145 bake atlas: the baked light of big flat bake targets (floors, walls, ceilings) read from a small texture instead of
 * from split geometry.
 *
 * Why: the vertex bake splits wide triangles so the light has vertices to sit on (`tessellate.ts`). On screen those splits
 * are edges, and a GPU shades pixels in 2 x 2 quads: every quad an edge crosses is shaded by the triangles on both sides
 * (helper pixels). On a heavy surface seen at a grazing angle (the den's wet floor: about 1 ms of fragment work on High)
 * the splits' edges cost 0.06 to 0.12 ms whatever the bake's triangle budget, because the base grid alone puts some 150k
 * px of edges on screen (P7-145: the same splits drawn with a plain unlit material cost nothing; the cost follows the
 * on-screen edge length, not the triangle count). Here the split geometry is only used to rasterize the bake into an atlas
 * once at load: the target draws its own unsplit triangles and reads the same piecewise linear light from the texture.
 *
 * Charts: the target's own (unsplit) triangles are grouped into flat charts (coplanar triangles that share an edge, e.g. a
 * box face), each laid out in its plane at a texel size set per axis by how finely the bake split it (a tenth percentile
 * of the split triangles' extents on that axis over `DENSITY`), with `PAD` texels of linear extrapolation round it so bilinear filtering never reads past it.
 * Each texel takes the value of the split triangle it is inside, or outside the chart the linear extension of the nearest
 * one (the triangle whose smallest barycentric is largest). The values are the bake vertex shader's output (the curve's
 * vertex pow applied), so the fragment shader does what it did with the varying. RGBA8: rgb hold sqrt(bounce) (the faint
 * bounce far from a lamp keeps its precision; the shader squares it), a the AO. Texel (0, 0) to (3, 3) is a neutral block
 * (no AO, no bounce) for meshes that share an atlas material without a bake (and for a missing `bakeUv`, which reads 0, 0).
 *
 * Pure three.js (runs in Node for the tests).
 */

/** Atlas tuning. */
export const BAKE_ATLAS = {
  /** Texels per tenth percentile split triangle extent on each chart axis (4: a crease between splits blurs over a quarter of it). */
  DENSITY: 4,
  /** Finest and coarsest texel (m). */
  minTexel: 0.015,
  maxTexel: 0.5,
  /** Texels of extrapolated border round each chart (1 is what bilinear filtering reads past a vertex at a texel centre). */
  PAD: 1,
  /**
   * Texel budget of one region's atlas (RGBA8: 256k texels = 1 MB; shotengai on Medium sat about 2 MB under its 256 MB GPU
   * budget at the P6 gate). Charts get coarser until they fit.
   */
  maxTexels: 256 * 1024,
  /** Largest side. */
  maxSide: 2048,
  /** Neutral block size (texels) at the origin. */
  NEUTRAL: 4,
} as const;

export interface AtlasTarget {
  /** The unsplit geometry the target will draw. */
  orig: THREE.BufferGeometry;
  /** The split geometry the bake was made on (only positions are read). */
  split: THREE.BufferGeometry;
  /** Per split triangle, the input triangle it came from (`Refiner.origin`). */
  origin: ArrayLike<number>;
  /** Per split vertex, the 4 values the bake vertex shader makes (rgb bounce, a AO), 0..1. */
  values: Float32Array;
}

export interface BakeAtlas {
  width: number;
  height: number;
  /** RGBA8, row 0 first: rgb = sqrt(value), a = value. */
  data: Uint8Array;
  /** Per target: its unsplit geometry with vertices split per chart and a `bakeUv` attribute. */
  geos: THREE.BufferGeometry[];
  charts: number;
  /** Texels in charts (without the neutral block and the packing gaps). */
  used: number;
  /** The scale the chart texels were coarsened by to fit the budget (1: none). */
  coarsen: number;
}

/** Whether a geometry can go to the atlas at all (layout only; groups are ignored: the caller draws it with one material). */
export function atlasLayoutOk(g: THREE.BufferGeometry): boolean {
  if (Object.keys(g.morphAttributes).length > 0) return false;
  if (g.drawRange.start !== 0 || (Number.isFinite(g.drawRange.count) && g.drawRange.count < (g.index ? g.index.count : g.getAttribute('position').count))) return false;
  for (const a of Object.values(g.attributes)) if ((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return false;
  return !!g.getAttribute('position');
}

interface Chart {
  /** Input triangles (indices into the target's triangle list). */
  tris: number[];
  n: THREE.Vector3;
  u: THREE.Vector3;
  v: THREE.Vector3;
  uMin: number;
  vMin: number;
  uMax: number;
  vMax: number;
  /** Texel size along u and v (m): the chart's extent over a whole number of texels, so a box face's edges sit on texel centres. */
  tu: number;
  tv: number;
  w: number;
  h: number;
  x0: number;
  y0: number;
  /** Split triangles' extents along u and along v (for the texel size on each axis). */
  edges: number[];
  edgesV: number[];
  /** Split triangles in the chart (more than `tris.length` when the bake split it). */
  pieces: number;
}

const triIndex = (g: THREE.BufferGeometry): number[] => {
  if (g.index) return Array.from(g.index.array as ArrayLike<number>).slice(0, g.index.count - (g.index.count % 3));
  const n = g.getAttribute('position').count;
  return Array.from({ length: n - (n % 3) }, (_, i) => i);
};

function find(p: Int32Array, i: number): number {
  let r = i;
  while ((p[r] ?? r) !== r) r = p[r] ?? r;
  let x = i;
  while ((p[x] ?? x) !== r) {
    const nx = p[x] ?? x;
    p[x] = r;
    x = nx;
  }
  return r;
}

/** Groups one geometry's triangles into flat charts (coplanar neighbours that share an edge). */
function chartsOf(g: THREE.BufferGeometry, idx: number[]): Chart[] {
  const P = g.getAttribute('position');
  const nt = idx.length / 3;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const normals: THREE.Vector3[] = [];
  const offsets: number[] = [];
  const areas: number[] = [];
  for (let t = 0; t < nt; t++) {
    a.fromBufferAttribute(P, idx[t * 3] ?? 0);
    b.fromBufferAttribute(P, idx[t * 3 + 1] ?? 0);
    c.fromBufferAttribute(P, idx[t * 3 + 2] ?? 0);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const len = n.length();
    areas.push(len / 2);
    if (len > 1e-12) n.divideScalar(len);
    else n.set(0, 0, 0);
    normals.push(n);
    offsets.push(n.dot(a));
  }
  // Weld corner positions (0.1 mm) so triangles that touch share edges even when their vertices are split (box faces).
  const key = (i: number): string => `${Math.round(P.getX(i) * 1e4)},${Math.round(P.getY(i) * 1e4)},${Math.round(P.getZ(i) * 1e4)}`;
  const parent = new Int32Array(nt).map((_, i) => i);
  const edges = new Map<string, number>();
  for (let t = 0; t < nt; t++) {
    const nrm = normals[t] as THREE.Vector3;
    if (nrm.lengthSq() === 0) continue;
    const k = [key(idx[t * 3] ?? 0), key(idx[t * 3 + 1] ?? 0), key(idx[t * 3 + 2] ?? 0)];
    for (let e = 0; e < 3; e++) {
      const p = k[e] as string;
      const q = k[(e + 1) % 3] as string;
      const ek = p < q ? `${p}|${q}` : `${q}|${p}`;
      const other = edges.get(ek);
      if (other === undefined) {
        edges.set(ek, t);
        continue;
      }
      const on = normals[other] as THREE.Vector3;
      if (on.dot(nrm) > 0.99999 && Math.abs((offsets[other] ?? 0) - (offsets[t] ?? 0)) < 1e-4) parent[find(parent, t)] = find(parent, other);
    }
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) {
    const r = find(parent, t);
    const list = groups.get(r);
    if (list) list.push(t);
    else groups.set(r, [t]);
  }
  const out: Chart[] = [];
  for (const tris of groups.values()) {
    // The chart's normal is its biggest triangle's; its u axis the edge direction (of its first triangles) that gives the
    // smallest bounds (a box face's side, not its diagonal).
    let big = tris[0] ?? 0;
    for (const t of tris) if ((areas[t] ?? 0) > (areas[big] ?? 0)) big = t;
    const n = (normals[big] as THREE.Vector3).clone();
    if (n.lengthSq() === 0) n.set(0, 1, 0);
    const pts: THREE.Vector3[] = [];
    const seen = new Set<number>();
    for (const t of tris)
      for (let k = 0; k < 3; k++) {
        const i = idx[t * 3 + k] ?? 0;
        if (seen.has(i)) continue;
        seen.add(i);
        pts.push(new THREE.Vector3().fromBufferAttribute(P, i));
      }
    let best: { u: THREE.Vector3; v: THREE.Vector3; box: [number, number, number, number]; area: number } | null = null;
    const tryAxis = (dir: THREE.Vector3): void => {
      const u = dir.clone().addScaledVector(n, -dir.dot(n));
      if (u.lengthSq() < 1e-12) return;
      u.normalize();
      const v = new THREE.Vector3().crossVectors(n, u);
      let u0 = Infinity;
      let v0 = Infinity;
      let u1 = -Infinity;
      let v1 = -Infinity;
      for (const p of pts) {
        const pu = p.dot(u);
        const pv = p.dot(v);
        u0 = Math.min(u0, pu);
        u1 = Math.max(u1, pu);
        v0 = Math.min(v0, pv);
        v1 = Math.max(v1, pv);
      }
      const area = (u1 - u0) * (v1 - v0);
      if (!best || area < best.area - 1e-9) best = { u, v, box: [u0, v0, u1, v1], area };
    };
    for (const t of tris.slice(0, 8))
      for (let k = 0; k < 3; k++) {
        a.fromBufferAttribute(P, idx[t * 3 + k] ?? 0);
        b.fromBufferAttribute(P, idx[t * 3 + ((k + 1) % 3)] ?? 0);
        tryAxis(b.clone().sub(a));
      }
    if (!best) {
      tryAxis(Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
    }
    const bb = best as unknown as { u: THREE.Vector3; v: THREE.Vector3; box: [number, number, number, number] };
    // Landscape (u the long side): the skyline packs flat charts tighter.
    if (bb.box[3] - bb.box[1] > bb.box[2] - bb.box[0]) out.push({ tris, n, u: bb.v, v: bb.u, uMin: bb.box[1], vMin: bb.box[0], uMax: bb.box[3], vMax: bb.box[2], tu: 0, tv: 0, w: 0, h: 0, x0: 0, y0: 0, edges: [], edgesV: [], pieces: 0 });
    else out.push({ tris, n, u: bb.u, v: bb.v, uMin: bb.box[0], vMin: bb.box[1], uMax: bb.box[2], vMax: bb.box[3], tu: 0, tv: 0, w: 0, h: 0, x0: 0, y0: 0, edges: [], edgesV: [], pieces: 0 });
  }
  return out;
}

/** The q quantile of a list (0 when empty). */
function quantile(v: number[], q: number): number {
  if (!v.length) return 0;
  const s = [...v].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * q))] ?? 0;
}

/**
 * Skyline packing (tallest first, each chart at the lowest spot along the skyline, leftmost on a tie) into a given width;
 * returns the height or Infinity when a chart does not fit. The neutral block sits at the origin.
 */
async function pack(charts: Chart[], width: number, tick: () => Promise<void>): Promise<number> {
  const N: number = BAKE_ATLAS.NEUTRAL;
  const sky = new Int32Array(width);
  for (let x = 0; x < N && x < width; x++) sky[x] = N;
  const order = [...charts].sort((p, q) => q.h - p.h || q.w - p.w);
  const dq = new Int32Array(width);
  let top = N;
  for (const c of order) {
    if (c.w > width) return Infinity;
    // Sliding window maximum of the skyline over every span of c.w columns (a monotonic queue).
    let head = 0;
    let tail = 0;
    let bestX = 0;
    let bestY = Infinity;
    for (let x = 0; x < width; x++) {
      while (tail > head && (sky[dq[tail - 1] ?? 0] ?? 0) <= (sky[x] ?? 0)) tail--;
      dq[tail++] = x;
      if ((dq[head] ?? 0) <= x - c.w) head++;
      const x0 = x - c.w + 1;
      if (x0 < 0) continue;
      const y = sky[dq[head] ?? 0] ?? 0;
      if (y < bestY) {
        bestY = y;
        bestX = x0;
      }
    }
    c.x0 = bestX;
    c.y0 = bestY;
    for (let x = bestX; x < bestX + c.w; x++) sky[x] = bestY + c.h;
    top = Math.max(top, bestY + c.h);
    await tick();
  }
  return top;
}

/**
 * Builds one atlas for the given targets. Returns null when it cannot fit the budget even at the coarsest texel (the
 * caller keeps the split geometry then). `slice` is awaited every few ms of work (a background build).
 */
export async function buildBakeAtlas(targets: AtlasTarget[], opts: { maxTexels?: number; yieldIfLong?: () => Promise<void> } = {}): Promise<BakeAtlas | null> {
  const { DENSITY, minTexel, maxTexel, PAD, maxSide } = BAKE_ATLAS;
  const NEUTRAL: number = BAKE_ATLAS.NEUTRAL;
  const maxTexels: number = opts.maxTexels ?? BAKE_ATLAS.maxTexels;
  const tick = opts.yieldIfLong ?? (async (): Promise<void> => undefined);
  const perTarget: Array<{ idx: number[]; charts: Chart[]; chartOf: Int32Array }> = [];
  const all: Chart[] = [];
  for (const t of targets) {
    const idx = triIndex(t.orig);
    const charts = chartsOf(t.orig, idx);
    const chartOf = new Int32Array(idx.length / 3);
    charts.forEach((c, ci) => {
      for (const tri of c.tris) chartOf[tri] = ci;
    });
    // Split edge lengths per chart (the texel size follows how finely the bake split each chart).
    const SP = t.split.getAttribute('position');
    const sidx = triIndex(t.split);
    const pa = new THREE.Vector3();
    const pb = new THREE.Vector3();
    const pc = new THREE.Vector3();
    for (let s = 0; s < sidx.length / 3; s++) {
      const c = charts[chartOf[t.origin[s] ?? 0] ?? 0];
      if (!c) continue;
      c.pieces++;
      // The triangle's extent along each chart axis: what a texel has to resolve on that axis (a long sliver needs
      // texels across it, not along it).
      pa.fromBufferAttribute(SP, sidx[s * 3] ?? 0);
      pb.fromBufferAttribute(SP, sidx[s * 3 + 1] ?? 0);
      pc.fromBufferAttribute(SP, sidx[s * 3 + 2] ?? 0);
      const u0 = pa.dot(c.u);
      const u1 = pb.dot(c.u);
      const u2 = pc.dot(c.u);
      const v0 = pa.dot(c.v);
      const v1 = pb.dot(c.v);
      const v2 = pc.dot(c.v);
      const du = Math.max(u0, u1, u2) - Math.min(u0, u1, u2);
      const dv = Math.max(v0, v1, v2) - Math.min(v0, v1, v2);
      if (du > 1e-6) c.edges.push(du);
      if (dv > 1e-6) c.edgesV.push(dv);
    }
    perTarget.push({ idx, charts, chartOf });
    all.push(...charts);
    await tick();
  }
  // Texel sizes, coarsened together until the atlas fits.
  let coarsen = 1;
  let width = 0;
  let height = 0;
  for (let attempt = 0; attempt < 24; attempt++) {
    let texels = NEUTRAL * NEUTRAL;
    let widest: number = NEUTRAL;
    for (const c of all) {
      // The texel goal: a lone triangle or quad the bake did not split holds its light with two texels across (bilinear
      // filtering is exact on a linear function; only a quad's diagonal crease softens), whatever the budget; anything
      // else by how finely it was split (a wall face round an opening has inner vertices of its own).
      const lone = c.pieces <= c.tris.length && c.tris.length <= 2;
      const goalOf = (ext: number[]): number => (lone ? Infinity : Math.min(maxTexel * 4, Math.min(maxTexel, Math.max(minTexel, quantile(ext, 0.1) / DENSITY)) * coarsen));
      // Per axis: a whole number of texels over the extent (at least 2 across), so a rectangle's edges sit on texel
      // centres and filtering inside it never reads the extrapolated border (a 15 cm wall top at a 0.5 m goal had read
      // values extended, and clamped, 35 cm past its edge).
      const eu = c.uMax - c.uMin;
      const ev = c.vMax - c.vMin;
      const nu = Math.max(2, Math.ceil(eu / goalOf(c.edges)));
      const nv = Math.max(2, Math.ceil(ev / goalOf(c.edgesV)));
      c.tu = Math.max(1e-6, eu / nu);
      c.tv = Math.max(1e-6, ev / nv);
      c.w = nu + 1 + 2 * PAD;
      c.h = nv + 1 + 2 * PAD;
      texels += c.w * c.h;
      widest = Math.max(widest, c.w);
    }
    if (texels <= maxTexels && widest <= maxSide) {
      // The squarest power of two width that holds it within the budget (the smallest area wins).
      let bestW = 0;
      let bestH = 0;
      let w0 = 64;
      while (w0 < maxSide && (w0 < widest || w0 * w0 * 4 < texels)) w0 *= 2;
      for (let w = w0; w <= Math.min(maxSide, w0 * 4); w *= 2) {
        const h = await pack(all, w, tick);
        if (h > maxSide) continue;
        if (!bestW || w * Math.ceil(h / 4) < bestW * Math.ceil(bestH / 4)) {
          bestW = w;
          bestH = h;
        }
      }
      if (bestW && bestW * bestH <= maxTexels * 1.25) {
        width = bestW;
        height = await pack(all, bestW, tick);
        break;
      }
    }
    coarsen *= 1.25;
    width = 0;
  }
  if (!width) return null;
  height = Math.max(NEUTRAL, Math.ceil(height / 4) * 4);
  const W = width;
  const H = height;
  const vals = new Float32Array(W * H * 4);
  const score = new Float32Array(W * H).fill(-Infinity);
  // The neutral block: no bounce, full AO light.
  for (let y = 0; y < NEUTRAL; y++)
    for (let x = 0; x < NEUTRAL; x++) {
      vals[(y * W + x) * 4 + 3] = 1;
      score[y * W + x] = Infinity;
    }
  let used = 0;
  for (const c of all) used += c.w * c.h;
  // Rasterize every split triangle into its chart (texel centres at i + 0.5).
  const geos: THREE.BufferGeometry[] = [];
  const pv = new THREE.Vector3();
  let since = 0;
  for (const [ti, t] of targets.entries()) {
    const pt = perTarget[ti] as (typeof perTarget)[number];
    const SP = t.split.getAttribute('position');
    const sidx = triIndex(t.split);
    const tx = (c: Chart, p: THREE.Vector3): number => c.x0 + PAD + 0.5 + (p.dot(c.u) - c.uMin) / c.tu;
    const ty = (c: Chart, p: THREE.Vector3): number => c.y0 + PAD + 0.5 + (p.dot(c.v) - c.vMin) / c.tv;
    for (let s = 0; s < sidx.length / 3; s++) {
      const c = pt.charts[pt.chartOf[t.origin[s] ?? 0] ?? 0];
      if (!c) continue;
      const vi = [sidx[s * 3] ?? 0, sidx[s * 3 + 1] ?? 0, sidx[s * 3 + 2] ?? 0];
      const X: number[] = [];
      const Y: number[] = [];
      for (const v of vi) {
        pv.fromBufferAttribute(SP, v);
        X.push(tx(c, pv));
        Y.push(ty(c, pv));
      }
      const [x0, x1, x2] = X as [number, number, number];
      const [y0, y1, y2] = Y as [number, number, number];
      const det = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (Math.abs(det) < 1e-12) continue;
      const m = PAD + 1;
      const ix0 = Math.max(c.x0, Math.floor(Math.min(x0, x1, x2) - m));
      const ix1 = Math.min(c.x0 + c.w - 1, Math.ceil(Math.max(x0, x1, x2) + m));
      const iy0 = Math.max(c.y0, Math.floor(Math.min(y0, y1, y2) - m));
      const iy1 = Math.min(c.y0 + c.h - 1, Math.ceil(Math.max(y0, y1, y2) + m));
      const va = vi.map((v) => v * 4);
      for (let y = iy0; y <= iy1; y++)
        for (let x = ix0; x <= ix1; x++) {
          const px = x + 0.5;
          const py = y + 0.5;
          const b0 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / det;
          const b1 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / det;
          const b2 = 1 - b0 - b1;
          const sc = Math.min(b0, b1, b2);
          const k = y * W + x;
          if (sc <= (score[k] ?? 0)) continue;
          score[k] = sc;
          for (let ch = 0; ch < 4; ch++) {
            const val = b0 * (t.values[(va[0] ?? 0) + ch] ?? 0) + b1 * (t.values[(va[1] ?? 0) + ch] ?? 0) + b2 * (t.values[(va[2] ?? 0) + ch] ?? 0);
            vals[k * 4 + ch] = val < 0 ? 0 : val > 1 ? 1 : val;
          }
        }
      if (++since >= 256) {
        since = 0;
        await tick();
      }
    }
    // The target's unsplit geometry, its vertices split per chart, with the atlas coordinates.
    geos.push(chartGeometry(t.orig, pt.idx, pt.charts, pt.chartOf, (c, p) => [tx(c, p) / W, ty(c, p) / H]));
    await tick();
  }
  const data = new Uint8Array(W * H * 4);
  for (let k = 0; k < W * H; k++) {
    data[k * 4] = Math.round(Math.sqrt(vals[k * 4] ?? 0) * 255);
    data[k * 4 + 1] = Math.round(Math.sqrt(vals[k * 4 + 1] ?? 0) * 255);
    data[k * 4 + 2] = Math.round(Math.sqrt(vals[k * 4 + 2] ?? 0) * 255);
    data[k * 4 + 3] = Math.round((vals[k * 4 + 3] ?? 0) * 255);
  }
  return { width: W, height: H, data, geos, charts: all.length, used, coarsen: Math.round(coarsen * 1000) / 1000 };
}

/** A copy of `g` whose vertices are split per chart (a vertex two charts share gets one copy each), with `bakeUv`. */
function chartGeometry(g: THREE.BufferGeometry, idx: number[], charts: Chart[], chartOf: Int32Array, uvOf: (c: Chart, p: THREE.Vector3) => [number, number]): THREE.BufferGeometry {
  const map = new Map<number, number>();
  const src: number[] = [];
  const chartOfVert: number[] = [];
  const nidx: number[] = [];
  const nv = g.getAttribute('position').count;
  for (let t = 0; t < idx.length / 3; t++) {
    const c = chartOf[t] ?? 0;
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k] ?? 0;
      const key = c * nv + v;
      let n = map.get(key);
      if (n === undefined) {
        n = src.length;
        map.set(key, n);
        src.push(v);
        chartOfVert.push(c);
      }
      nidx.push(n);
    }
  }
  const out = new THREE.BufferGeometry();
  out.name = g.name;
  for (const [name, a0] of Object.entries(g.attributes)) {
    const a = a0 as THREE.BufferAttribute;
    const arr = a.array as THREE.TypedArray;
    const Ctor = arr.constructor as new (n: number) => THREE.TypedArray;
    const dst = new Ctor(src.length * a.itemSize);
    for (let i = 0; i < src.length; i++) for (let k = 0; k < a.itemSize; k++) dst[i * a.itemSize + k] = arr[(src[i] ?? 0) * a.itemSize + k] ?? 0;
    out.setAttribute(name, new THREE.BufferAttribute(dst, a.itemSize, a.normalized));
  }
  const P = g.getAttribute('position');
  const uv = new Float32Array(src.length * 2);
  const p = new THREE.Vector3();
  for (let i = 0; i < src.length; i++) {
    p.fromBufferAttribute(P, src[i] ?? 0);
    const [u, v] = uvOf(charts[chartOfVert[i] ?? 0] as Chart, p);
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  out.setAttribute('bakeUv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(src.length > 65535 ? new Uint32Array(nidx) : new Uint16Array(nidx), 1));
  return out;
}

/** The atlas as a texture (linear filtering, no mips, clamped). */
export function atlasTexture(a: BakeAtlas): THREE.DataTexture {
  const tex = new THREE.DataTexture(a.data, a.width, a.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'bake_atlas';
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Reads the atlas as the shader does (bilinear, rgb squared), for tests and the debug sample: the 4 values at atlas
 * coordinates (u, v).
 */
export function sampleAtlas(a: BakeAtlas, u: number, v: number): [number, number, number, number] {
  const x = u * a.width - 0.5;
  const y = v * a.height - 0.5;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const at = (xx: number, yy: number, ch: number): number => {
    const cx = Math.min(a.width - 1, Math.max(0, xx));
    const cy = Math.min(a.height - 1, Math.max(0, yy));
    return (a.data[(cy * a.width + cx) * 4 + ch] ?? 0) / 255;
  };
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let ch = 0; ch < 4; ch++) {
    const val = at(xi, yi, ch) * (1 - fx) * (1 - fy) + at(xi + 1, yi, ch) * fx * (1 - fy) + at(xi, yi + 1, ch) * (1 - fx) * fy + at(xi + 1, yi + 1, ch) * fx * fy;
    out[ch] = ch < 3 ? val * val : val;
  }
  return out;
}
