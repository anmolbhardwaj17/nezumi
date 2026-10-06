import { createRng, hashSeed, type Rng } from '../core/rng';

/** Placeholder hint as written by `assets.mjs add --placeholder "color=#..,pattern=..,scale=.."`. */
export interface PlaceholderHint {
  color: string;
  pattern: string;
  scale: number;
}

export const PLACEHOLDER_PATTERNS = ['noise', 'tiles', 'planks', 'bricks', 'stripes', 'flat'] as const;
export type PlaceholderPattern = (typeof PLACEHOLDER_PATTERNS)[number];

type Rgb = [number, number, number];

/** STYLE_BIBLE palette anchors used to pull every placeholder toward the game's look. */
const NIGHT: Rgb = [0x14, 0x1a, 0x26];
const INK: Rgb = [0x0b, 0x0e, 0x14];

export function parseHex(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0x1f, 0x25, 0x33];
  const n = parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];

/** Desaturate a little and pull toward the night tint so nothing reads as a flat primary. */
export function gradeToPalette(c: Rgb): Rgb {
  const l = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  return mix(mix(c, [l, l, l], 0.14), NIGHT, 0.16);
}

/** Periodic value noise on a wrapping lattice, so the output tiles seamlessly. Returns [0,1]. */
function makeNoise(rng: Rng, periodX: number, periodY: number): (x: number, y: number) => number {
  const lat = new Float32Array(periodX * periodY);
  for (let i = 0; i < lat.length; i++) lat[i] = rng();
  const at = (ix: number, iy: number): number => lat[(((iy % periodY) + periodY) % periodY) * periodX + (((ix % periodX) + periodX) % periodX)] as number;
  return (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
    const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
    return a + (b - a) * sy;
  };
}

/** Tileable fractal noise: `cells` lattice cells across the texture at the first octave. */
function makeFbm(rng: Rng, cellsX: number, cellsY: number, octaves = 4): (u: number, v: number) => number {
  const layers = Array.from({ length: octaves }, (_, o) => {
    const k = 2 ** o;
    return { k, fx: cellsX * k, fy: cellsY * k, n: makeNoise(rng, cellsX * k, cellsY * k) };
  });
  let norm = 0;
  for (let o = 0; o < octaves; o++) norm += 0.5 ** o;
  return (u, v) => {
    let s = 0;
    for (let o = 0; o < layers.length; o++) {
      const l = layers[o] as (typeof layers)[number];
      s += l.n(u * l.fx, v * l.fy) * 0.5 ** o;
    }
    return s / norm;
  };
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Builds a size x size RGBA tile for a placeholder hint. Pure and deterministic per id (no DOM, no GL),
 * so it runs in vitest and screenshots stay stable. Output is seamless.
 */
export function makePlaceholderPixels(id: string, hint: PlaceholderHint, size = 128): Uint8ClampedArray {
  const rng = createRng(hashSeed(id));
  const base = gradeToPalette(parseHex(hint.color));
  const scale = Number.isFinite(hint.scale) && hint.scale > 0 ? hint.scale : 1;
  const pattern: PlaceholderPattern = (PLACEHOLDER_PATTERNS as readonly string[]).includes(hint.pattern)
    ? (hint.pattern as PlaceholderPattern)
    : 'noise';

  const fbm = makeFbm(rng, 4, 4, 4); // surface variation
  const grime = makeFbm(rng, 2, 2, 3); // large dark blotches
  const fine = makeFbm(rng, 32, 32, 1); // pixel-level grit
  const streak = makeFbm(rng, 6, 1, 2); // vertical drips / streaks
  const grainH = makeFbm(rng, 2, 24, 2); // horizontal wood grain
  const grainV = makeFbm(rng, 24, 2, 2); // vertical brushed grain

  // Pattern layout in whole cells so everything wraps.
  const cells = (n: number): number => Math.max(1, Math.round(n / scale));
  const tilesN = cells(4);
  const plankRows = cells(6);
  const brickRows = cells(8);
  const brickCols = Math.max(1, Math.round(brickRows / 2));
  const stripeN = cells(16);

  const plankTone = Array.from({ length: plankRows }, () => 0.78 + rng() * 0.4);
  const plankShift = Array.from({ length: plankRows }, () => rng());
  const tileTone = Array.from({ length: tilesN * tilesN }, () => 0.9 + rng() * 0.18);
  const brickTone = Array.from({ length: brickRows * brickCols }, () => 0.72 + rng() * 0.5);
  const stripeTone = Array.from({ length: stripeN }, () => 0.9 + rng() * 0.2);

  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let k = 0.88 + 0.28 * fbm(u, v); // base brightness variation
      const tint: Rgb = base;
      let edge = 0; // 0..1 how much this pixel is a seam/grout line

      switch (pattern) {
        case 'tiles': {
          const tx = Math.floor(u * tilesN);
          const ty = Math.floor(v * tilesN);
          k *= tileTone[ty * tilesN + tx] as number;
          const fx = (u * tilesN) % 1;
          const fy = (v * tilesN) % 1;
          const g = 1.6 / (size / tilesN);
          const d = Math.min(fx, 1 - fx, fy, 1 - fy);
          edge = clamp01(1 - d / g);
          break;
        }
        case 'planks': {
          const row = Math.floor(v * plankRows);
          const fy = (v * plankRows) % 1;
          const shift = plankShift[row] as number;
          k *= plankTone[row] as number;
          k *= 0.82 + 0.34 * grainH((u + shift) % 1, v);
          const g = 1.4 / (size / plankRows);
          edge = clamp01(1 - Math.min(fy, 1 - fy) / g);
          const jointU = (u + shift) % 1;
          const jd = Math.min(jointU, 1 - jointU) * size;
          if (jd < 1.2) edge = Math.max(edge, 0.9);
          break;
        }
        case 'bricks': {
          const row = Math.floor(v * brickRows);
          const off = row % 2 === 0 ? 0 : 0.5 / brickCols;
          const uu = (u + off) % 1;
          const col = Math.floor(uu * brickCols);
          k *= brickTone[row * brickCols + col] as number;
          const fx = (uu * brickCols) % 1;
          const fy = (v * brickRows) % 1;
          const gx = 1.8 / (size / brickCols);
          const gy = 1.8 / (size / brickRows);
          edge = clamp01(Math.max(1 - Math.min(fx, 1 - fx) / gx, 1 - Math.min(fy, 1 - fy) / gy));
          break;
        }
        case 'stripes': {
          const s = Math.floor(u * stripeN);
          k *= stripeTone[s] as number;
          const fx = (u * stripeN) % 1;
          k *= 0.86 + 0.28 * Math.sin(fx * Math.PI) ** 0.7; // ridge highlight, like corrugation
          k *= 0.9 + 0.2 * grainV(u, v);
          edge = clamp01(1 - Math.min(fx, 1 - fx) / 0.12) * 0.35;
          break;
        }
        case 'flat':
          k = 0.97 + 0.06 * fbm(u, v);
          break;
        case 'noise':
        default:
          k *= 0.9 + 0.2 * fine(u, v);
          break;
      }

      // Grime: blotches plus slow vertical streaks near the bottom, never on 'flat'.
      if (pattern !== 'flat') {
        const gr = clamp01((grime(u, v) - 0.5) * 2.2);
        k *= 1 - 0.32 * gr;
        const st = clamp01((streak(u, v) - 0.55) * 3) * (0.35 + 0.65 * v);
        k *= 1 - 0.22 * st;
        k *= 0.95 + 0.1 * fine(u, v);
      }

      let c = mul(tint, k);
      if (edge > 0) c = mix(c, mul(mix(tint, INK, 0.7), 0.8), clamp01(edge));
      // Never fully crush to black: placeholders must stay readable under the dim night grade.
      const i = (y * size + x) * 4;
      out[i] = c[0];
      out[i + 1] = c[1];
      out[i + 2] = c[2];
      out[i + 3] = 255;
    }
  }
  // Rare bright speckles (chips, mineral flecks) for the small-detail rule.
  const speckles = Math.round(size * size * 0.0025);
  for (let n = 0; n < speckles; n++) {
    const px = Math.floor(rng() * size);
    const py = Math.floor(rng() * size);
    if (pattern === 'flat') break;
    const i = (py * size + px) * 4;
    const up = 1.18 + rng() * 0.2;
    out[i] = (out[i] as number) * up;
    out[i + 1] = (out[i + 1] as number) * up;
    out[i + 2] = (out[i + 2] as number) * up;
  }
  return out;
}
