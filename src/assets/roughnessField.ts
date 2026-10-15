/**
 * Roughness from albedo (P2B-008). Pure and dependency free: `harness/bin/ingest.mjs` imports this file directly (Node strips
 * the types) to pack a roughness field into the free alpha channel of every ingested normal map, and the asset registry
 * runs it on the procedural placeholders so they get the same field from their pattern.
 *
 * The field: luminance (normalised between its 2nd and 98th percentile, so a dark texture gets the same spread as a pale
 * one), optionally inverted (glazed tile: bright is smooth), plus edge wear (the gradient of the blurred luminance: grout,
 * cracks and chips are rougher with a positive weight, polished edges smoother with a negative one), a contrast about the
 * middle, then a gamma (and a shift where a gamma cannot) that puts the field's mean on the material's own roughness, mapped into the material's range.
 * So on average a surface keeps the roughness it had, and only the variation is new.
 */

/** Per material settings, read from src/data/materials.json (`roughness`, `roughnessRange`, `roughnessInvert`, `roughnessContrast`, `roughnessEdge`). */
export interface RoughnessSpec {
  /** Lowest and highest roughness of the field (0..1). */
  range: [number, number];
  /** True when bright texels are smooth (glazed tile, lacquer), false when bright texels are rough (concrete, asphalt grit). */
  invert: boolean;
  /** Contrast of the field about its middle (1 = as the albedo varies). */
  contrast: number;
  /** Edge wear weight: positive makes grout, cracks and chips rougher, negative makes worn edges smoother. */
  edge: number;
  /** The mean the field is pulled to: the material's dry roughness. */
  target: number;
}

/** The materials.json fields this reads (a texture entry). */
export interface RoughnessEntry {
  roughness: number;
  roughnessRange?: [number, number];
  roughnessInvert?: boolean;
  roughnessContrast?: number;
  roughnessEdge?: number;
}

const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/**
 * Levels of the field inside its range. 16 levels over a typical 0.3 wide range are steps of 0.02 roughness, which no
 * highlight shows, and the quantised field stores in a third of the bytes.
 */
export const ROUGHNESS_LEVELS = 16;

/** Default edge wear weight when a material does not set one. */
export const DEFAULT_ROUGHNESS_EDGE = 0.25;

/** The spec for one texture entry; missing fields get defaults round the entry's roughness. */
export function roughnessSpecFor(e: RoughnessEntry | undefined): RoughnessSpec {
  const r = clamp(e?.roughness ?? 0.85, 0.02, 1);
  const raw = e?.roughnessRange;
  const lo = clamp(raw ? Math.min(raw[0], raw[1]) : r - 0.15, 0.02, 1);
  const hi = clamp(raw ? Math.max(raw[0], raw[1]) : r + 0.1, lo, 1);
  return {
    range: [lo, hi],
    invert: e?.roughnessInvert === true,
    contrast: clamp(e?.roughnessContrast ?? 1, 0.1, 4),
    edge: clamp(e?.roughnessEdge ?? DEFAULT_ROUGHNESS_EDGE, -1, 1),
    target: clamp(r, lo, hi),
  };
}

/** Value of the p-quantile (0..1) of a 0..1 array, from a 1024 bin histogram. */
function quantile(hist: Uint32Array, total: number, p: number): number {
  const want = p * total;
  let acc = 0;
  for (let i = 0; i < hist.length; i++) {
    acc += hist[i] as number;
    if (acc >= want) return (i + 0.5) / hist.length;
  }
  return 1;
}

function histogram(a: Float32Array): Uint32Array {
  const h = new Uint32Array(1024);
  for (let i = 0; i < a.length; i++) {
    const b = Math.min(1023, Math.max(0, Math.floor((a[i] as number) * 1024)));
    h[b] = (h[b] as number) + 1;
  }
  return h;
}

/**
 * The roughness field of an RGBA image (sRGB bytes), one byte per texel (roughness x 255). `wrap` samples across the edges
 * (tileable textures) so the field tiles like the albedo. Deterministic: the same pixels give the same bytes.
 */
export function roughnessField(rgba: ArrayLike<number>, w: number, h: number, spec: RoughnessSpec, wrap = true): Uint8Array {
  const n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = (0.299 * (rgba[i * 4] as number) + 0.587 * (rgba[i * 4 + 1] as number) + 0.114 * (rgba[i * 4 + 2] as number)) / 255;
  const at = (src: Float32Array, x: number, y: number): number => {
    if (wrap) {
      x = (x + w) % w;
      y = (y + h) % h;
    } else {
      x = clamp(x, 0, w - 1);
      y = clamp(y, 0, h - 1);
    }
    return src[y * w + x] as number;
  };
  // Blurred luminance (3 x 3 box) for the edge term: a raw Sobel would turn every grain into "wear".
  const blur = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += at(lum, x + dx, y + dy);
      blur[y * w + x] = s / 9;
    }
  }
  const edge = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = at(blur, x + 1, y - 1) + 2 * at(blur, x + 1, y) + at(blur, x + 1, y + 1) - (at(blur, x - 1, y - 1) + 2 * at(blur, x - 1, y) + at(blur, x - 1, y + 1));
      const gy = at(blur, x - 1, y + 1) + 2 * at(blur, x, y + 1) + at(blur, x + 1, y + 1) - (at(blur, x - 1, y - 1) + 2 * at(blur, x, y - 1) + at(blur, x + 1, y - 1));
      edge[y * w + x] = Math.min(1, Math.sqrt(gx * gx + gy * gy));
    }
  }
  const lh = histogram(lum);
  const l0 = quantile(lh, n, 0.02);
  const l1 = quantile(lh, n, 0.98);
  const eh = histogram(edge);
  const e95 = Math.max(1e-4, quantile(eh, n, 0.95));
  let eMean = 0;
  for (let i = 0; i < n; i++) eMean += Math.min(1, (edge[i] as number) / e95);
  eMean /= n;
  const span = l1 - l0;
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let t = span > 1e-3 ? clamp(((lum[i] as number) - l0) / span, 0, 1) : 0.5;
    if (spec.invert) t = 1 - t;
    t += spec.edge * (Math.min(1, (edge[i] as number) / e95) - eMean);
    v[i] = clamp(0.5 + (t - 0.5) * spec.contrast, 0, 1);
  }
  // A light blur ([1 2 1] each way): roughness changes over a few texels, never per grain, and the lossless alpha the
  // field is stored in compresses about 4 times better (a 1024 px field from 600 KB to under 150 KB).
  const tmp = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) tmp[y * w + x] = (at(v, x - 1, y) + 2 * at(v, x, y) + at(v, x + 1, y)) / 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[y * w + x] = (at(tmp, x, y - 1) + 2 * at(tmp, x, y) + at(tmp, x, y + 1)) / 4;
  // The mean lands on the target: a gamma first (keeps both ends of the range), then a shift for what a gamma cannot reach
  // (a field mostly at 0, glazed tile, stays at 0 under any exponent). Both by bisection over the histogram of v.
  const [lo, hi] = spec.range;
  const want = hi - lo > 1e-4 ? clamp((spec.target - lo) / (hi - lo), 0.02, 0.98) : 0.5;
  const vh = histogram(v);
  const meanAt = (g: number, sh: number): number => {
    let s = 0;
    for (let b = 0; b < vh.length; b++) {
      const c = vh[b] as number;
      if (c) s += c * clamp(Math.pow((b + 0.5) / vh.length, g) + sh, 0, 1);
    }
    return s / n;
  };
  let gLo = Math.log(0.25);
  let gHi = Math.log(4);
  for (let k = 0; k < 40; k++) {
    const mid = (gLo + gHi) / 2;
    // A bigger exponent lowers the mean.
    if (meanAt(Math.exp(mid), 0) > want) gLo = mid;
    else gHi = mid;
  }
  const g = Math.exp((gLo + gHi) / 2);
  let sLo = -1;
  let sHi = 1;
  for (let k = 0; k < 40; k++) {
    const mid = (sLo + sHi) / 2;
    if (meanAt(g, mid) > want) sHi = mid;
    else sLo = mid;
  }
  const sh = Math.abs(meanAt(g, 0) - want) < 1e-3 ? 0 : (sLo + sHi) / 2;
  const out = new Uint8Array(n);
  const steps = ROUGHNESS_LEVELS - 1;
  for (let i = 0; i < n; i++) {
    const q = Math.round(clamp(Math.pow(v[i] as number, g) + sh, 0, 1) * steps) / steps;
    out[i] = Math.round(clamp(lo + (hi - lo) * q, 0, 1) * 255);
  }
  return out;
}

/** Mean and standard deviation (0..1) of a roughness byte field. */
export function fieldStats(bytes: ArrayLike<number>): { mean: number; std: number } {
  let s = 0;
  let s2 = 0;
  const n = bytes.length;
  for (let i = 0; i < n; i++) {
    const r = (bytes[i] as number) / 255;
    s += r;
    s2 += r * r;
  }
  const mean = s / n;
  return { mean, std: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
}
