/**
 * Motivated light motion (P2B-026), the pure part: flicker generators for the living world's lights (a buzzing neon, a
 * vending display with a failing tube, a TV screen, the kitchen's failing tube) and the photosensitive check they pass.
 *
 * Every generator is a function of time only (sim seconds) and a seed: no state, no Math.random, so a held visual clock
 * (`region('visualClock', {at})`) shows the same frame on every run. Values are a fraction of the source's full brightness
 * (1 = fully on). Read as a share of the exposure that is the strictest case (a source that fills the frame).
 *
 * Photosensitive rule (STYLE_BIBLE "Accessibility", the brief's safe rule): no brightness swing over 0.15 at more than 3 Hz.
 * `flashStats` measures it: a swing is a move of at least 0.15 from the last turning point (a zigzag with that
 * threshold), and two swings the same way (two drops, or two rises) must be at least 1/3 s apart. Small fast buzz (under
 * 0.15) is free, big drops come at most about 2.9 times a second.
 */

/** A 32 bit integer hash of (n, seed) to [0, 1). */
export function hashUnit(n: number, seed: number): number {
  let h = Math.imul((n | 0) ^ Math.imul(seed | 0, 0x27d4eb2d), 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** A raised cosine bump: 0 outside [s, s + w], 1 at its middle. */
function bump(t: number, s: number, w: number): number {
  if (t <= s || t >= s + w) return 0;
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * (t - s)) / w);
}

/** A flat drop of length `dur` with smooth edges of `edge` s each (0 outside, 1 inside). */
function plateau(t: number, s: number, dur: number, edge: number): number {
  if (t <= s || t >= s + dur) return 0;
  const a = (t - s) / edge;
  const b = (s + dur - t) / edge;
  const k = Math.min(1, a, b);
  return k * k * (3 - 2 * k);
}

/**
 * Neon: an irregular buzz of small drops (one in most thirds of a second, at a jittered moment, so 2 to 5.5 a second, at
 * most 0.12 deep) and now and then a real drop out (0.35 to 0.65 deep, 0.07 to 0.16 s), sometimes doubled 0.36 s later.
 */
export const NEON = {
  cell: 1 / 3,
  /** A buzz starts within this many seconds of its cell's start (spacing at least cell - jitter: 5.45 Hz at most). */
  jitter: 0.15,
  buzzWidth: 0.05,
  buzzDepth: [0.04, 0.12] as const,
  /** Share of cells without a buzz (the irregular gaps). */
  skip: 0.15,
  dropCell: 2.0,
  dropChance: 0.4,
  doubleChance: 0.3,
  doubleGap: 0.36,
  dropDepth: [0.35, 0.65] as const,
  dropDur: [0.07, 0.16] as const,
  dropEdge: 0.025,
  /** A drop out starts in [lead, dropCell - tail] of its cell, so drops of two cells are at least 0.5 s apart. */
  lead: 0.3,
  tail: 0.6,
  floor: 0.3,
} as const;

/** The buzz events (start times) between t0 and t1: for the rate test. */
export function neonBuzzStarts(t0: number, t1: number, seed: number): number[] {
  const out: number[] = [];
  for (let i = Math.floor(t0 / NEON.cell); i * NEON.cell <= t1; i++) {
    if (hashUnit(i, seed) < NEON.skip) continue;
    const s = i * NEON.cell + hashUnit(i, seed + 1) * NEON.jitter;
    if (s >= t0 && s <= t1) out.push(s);
  }
  return out;
}

export function neonLevel(t: number, seed: number): number {
  let v = 1;
  const i = Math.floor(t / NEON.cell);
  if (hashUnit(i, seed) >= NEON.skip) {
    const s = i * NEON.cell + hashUnit(i, seed + 1) * NEON.jitter;
    v -= lerp(NEON.buzzDepth[0], NEON.buzzDepth[1], hashUnit(i, seed + 2)) * bump(t, s, NEON.buzzWidth);
  }
  const j = Math.floor(t / NEON.dropCell);
  if (hashUnit(j, seed + 3) < NEON.dropChance) {
    const dur = lerp(NEON.dropDur[0], NEON.dropDur[1], hashUnit(j, seed + 4));
    const s = j * NEON.dropCell + NEON.lead + hashUnit(j, seed + 5) * (NEON.dropCell - NEON.lead - NEON.tail);
    const depth = lerp(NEON.dropDepth[0], NEON.dropDepth[1], hashUnit(j, seed + 6));
    let d = plateau(t, s, dur, NEON.dropEdge);
    if (hashUnit(j, seed + 7) < NEON.doubleChance) d = Math.max(d, 0.8 * plateau(t, s + NEON.doubleGap, dur, NEON.dropEdge));
    v -= depth * d;
  }
  return Math.max(NEON.floor, Math.min(1, v));
}

/**
 * Vending display: a faint slow shimmer, and in about 6 of 10 seven second spells a stutter of 2 or 3 dips 0.4 s apart
 * (2.5 Hz), 0.5 to 0.72 deep (a lit display saturates, so a shallow dip would not read): the tube behind the picture is going.
 */
export const VENDING_FLICKER = { cell: 7, chance: 0.6, gap: 0.4, dur: 0.1, edge: 0.025, depth: [0.5, 0.72] as const, lead: 0.5, floor: 0.25 } as const;

export function vendingLevel(t: number, seed: number): number {
  const V = VENDING_FLICKER;
  let v = 1 - 0.03 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.37 * t + seed));
  const j = Math.floor(t / V.cell);
  if (hashUnit(j, seed) < V.chance) {
    const n = hashUnit(j, seed + 1) < 0.5 ? 2 : 3;
    const s = j * V.cell + V.lead + hashUnit(j, seed + 2) * (V.cell - V.lead - 1.6);
    const depth = lerp(V.depth[0], V.depth[1], hashUnit(j, seed + 3));
    let d = 0;
    for (let k = 0; k < n; k++) d = Math.max(d, plateau(t, s + k * V.gap, V.dur, V.edge) * (k === n - 1 ? 0.7 : 1));
    v -= depth * d;
  }
  return Math.max(V.floor, Math.min(1, v));
}

/**
 * P3-024 pachinko machine lamps (the frame strips, the crown, the data lamp on the island top): a slow attract pulse
 * (`pulse` at `pulseHz`), a small fast chase sparkle (`sparkle` at `sparkleHz`, far under the 0.15 swing on its own) and, in
 * about `chance` of the `cell` second spells, a reach: the lamps come full on (`easeIn`), hold lit for `hold` s, blink
 * `cycles` times at `blinkHz` (down to `low`, ending lit) and ease back to the pulse over `easeOut` s. Photosensitive safe:
 * the blinks' same way swings are 1 / `blinkHz` (0.42 s) apart, the lit hold keeps the first blink 0.4 s from any swing the
 * pulse made before it, and the pulse plus sparkle cannot rebound 0.15 within 1/3 s of the burst's end.
 */
export const MACHINE_LAMP = { base: 0.8, pulse: 0.07, pulseHz: 0.45, sparkle: 0.03, sparkleHz: 6.5, cell: 7, chance: 0.45, cycles: [4, 7] as const, blinkHz: 2.4, low: 0.3, easeIn: 0.12, hold: 0.4, easeOut: 0.6, floor: 0.25 } as const;

export function machineLevel(t: number, seed: number): number {
  const M = MACHINE_LAMP;
  const attract = M.base + M.pulse * Math.sin(2 * Math.PI * M.pulseHz * t + hashUnit(1, seed) * 6.283) + M.sparkle * Math.sin(2 * Math.PI * M.sparkleHz * t + hashUnit(2, seed) * 6.283);
  let v = attract;
  const c = Math.floor(t / M.cell);
  for (const k of [c, c - 1]) {
    if (hashUnit(k * 3 + 11, seed) >= M.chance) continue;
    const n = M.cycles[0] + Math.floor(hashUnit(k * 3 + 12, seed) * (M.cycles[1] - M.cycles[0] + 1));
    const blinks = n / M.blinkHz;
    const start = k * M.cell + 0.3 + hashUnit(k * 3 + 13, seed) * (M.cell - M.hold - blinks - M.easeOut - 0.6);
    const end = start + M.hold + blinks;
    if (t < start || t > end + M.easeOut) continue;
    // Lit at whole cycles, dark at half ones, with soft edges (a smoothstep of the cosine); lit through the hold.
    const u = Math.max(0, Math.min(n, (t - start - M.hold) * M.blinkHz));
    const k2 = Math.min(1, Math.max(0, (Math.cos(2 * Math.PI * u) + 0.4) / 0.8));
    const blink = M.low + (1 - M.low) * k2 * k2 * (3 - 2 * k2);
    const ein = Math.min(1, (t - start) / M.easeIn);
    const eout = t <= end ? 1 : 1 - (t - end) / M.easeOut;
    const e = Math.min(ein, eout * eout * (3 - 2 * eout));
    v = attract + (blink - attract) * e;
    break;
  }
  return Math.max(M.floor, Math.min(1, v));
}

/** A TV's colours: cold blues and cyans, deep to pale (normalised so the brightest channel is 1). */
export const TV_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [0.3, 0.55, 1.0],
  [0.25, 0.38, 1.0],
  [0.55, 0.75, 1.0],
  [0.4, 0.85, 1.0],
  [0.7, 0.8, 1.0],
  [0.35, 0.45, 0.9],
  [0.5, 0.62, 1.0],
];

/** Relative luminance of a linear colour. */
export function luminance(c: readonly [number, number, number]): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

const TV_LUM_MAX = Math.max(...TV_PALETTE.map(luminance));

export interface TvSample {
  /** Brightness 0..1 (the window and the spill follow it). */
  level: number;
  /** Linear colour, brightest channel 1. */
  color: [number, number, number];
  /** Brightness x the colour's lightness: what the photosensitive check reads. */
  lum: number;
  scene: number;
  /** Sim time of the next cut. */
  nextCut: number;
}

/** TV: scene cuts every 1.5 to 5 s (a new colour and brightness), a slow drift in each scene and a faint fast shimmer. */
export const TV = { cut: [1.5, 5] as const, level: [0.35, 1] as const, drift: 0.08, driftHz: [0.2, 0.6] as const, shimmer: 0.035, steadyLevel: 0.75, steadyColor: [0.55, 0.7, 1.0] as const } as const;

export class TvScreen {
  private readonly starts: number[] = [0];

  constructor(private readonly seed: number) {}

  /** The scene index at time t (cuts are drawn lazily from the seed, the same on every run). */
  private sceneAt(t: number): number {
    const s = this.starts;
    while ((s[s.length - 1] as number) <= t) {
      const k = s.length - 1;
      s.push((s[k] as number) + lerp(TV.cut[0], TV.cut[1], hashUnit(k, this.seed)));
      if (s.length > 200000) break;
    }
    let lo = 0;
    let hi = s.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if ((s[mid] as number) <= t) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  at(t: number): TvSample {
    const tt = Math.max(0, t);
    const k = this.sceneAt(tt);
    const t0 = this.starts[k] as number;
    const base = lerp(TV.level[0], TV.level[1], hashUnit(k, this.seed + 1));
    const hz = lerp(TV.driftHz[0], TV.driftHz[1], hashUnit(k, this.seed + 2));
    const drift = TV.drift * Math.sin(2 * Math.PI * hz * (tt - t0) + 6.283 * hashUnit(k, this.seed + 3));
    const shimmer = TV.shimmer * Math.sin(2 * Math.PI * 9.3 * tt) * Math.sin(2 * Math.PI * 1.3 * tt);
    const level = clamp01(base * (1 + drift) + shimmer);
    const pal = TV_PALETTE[Math.floor(hashUnit(k, this.seed + 4) * TV_PALETTE.length) % TV_PALETTE.length] as readonly [number, number, number];
    const color: [number, number, number] = [pal[0], pal[1], pal[2]];
    return { level, color, lum: (level * luminance(color)) / TV_LUM_MAX, scene: k, nextCut: this.starts[k + 1] as number };
  }
}

/**
 * The kitchen's failing tube (P2B-020), photosensitive safe: every 5.9 s a 0.7 s stutter of two drops to 0.28 (0.37 s
 * apart: 2.7 Hz) and once a cycle a single dip to 0.55, under a faint 19 Hz hum (0.06). The old stutter flickered at 9.7 Hz;
 * its formula stays as `tubeStutterStealth`, which the light gem keeps reading (the gem never changes).
 */
export function tubeStutter(t: number): number {
  const phase = (t * 0.17) % 1;
  let f = 1;
  if (phase > 0.88) {
    const w = (phase - 0.88) / 0.17;
    if ((w > 0.06 && w < 0.17) || (w > 0.43 && w < 0.55)) f = 0.28;
  } else if (phase > 0.4 && phase < 0.42) f = 0.55;
  return f * (0.97 + 0.03 * Math.sin(t * 120));
}

/** The kitchen tube's stutter before P2B-026: what the light gem reads (its numbers stay exactly as they were). */
export function tubeStutterStealth(t: number): number {
  const phase = (t * 0.17) % 1;
  let f = 1;
  if (phase > 0.88) f = Math.sin(t * 61) > -0.2 ? 1 : 0.28;
  else if (phase > 0.4 && phase < 0.42) f = 0.55;
  return f * (0.97 + 0.03 * Math.sin(t * 120));
}

/** The den candles' flutter (P1-007): three sines per flame (safe: no swing over 0.15 of its brightness). */
export function candleFlicker(t: number, phase: number): number {
  return 1 + 0.1 * Math.sin(t * 9.1 + phase * 3) + 0.06 * Math.sin(t * 23.7 + phase * 7) + 0.03 * Math.sin(t * 41.3 + phase);
}

/** The alley TV's light before P2B-026: what the light gem reads (unchanged numbers). */
export function tvStealth(t: number): number {
  return 0.7 + 0.2 * Math.sin(t * 0.7) + 0.12 * Math.sign(Math.sin(t * 5.3 + Math.sin(t * 1.7) * 3)) * Math.abs(Math.sin(t * 11.0));
}

export interface FlashStats {
  min: number;
  max: number;
  /** Swings of at least the threshold (each a drop or a rise). */
  swings: number;
  /** The highest rate of same way swings (1 / the shortest time between two drops or two rises), Hz. */
  maxRate: number;
  /** The most swings in any 1 s window. */
  maxPerSecond: number;
}

/**
 * Photosensitive check of a sampled brightness (0..1 of full), `dt` apart: a zigzag with `threshold` (a swing is a move
 * of at least that much from the last turning point, timed when it is confirmed) and the rate of same way swings.
 */
export function flashStats(values: readonly number[], dt: number, threshold = 0.15): FlashStats {
  let min = Infinity;
  let max = -Infinity;
  const times: number[] = [];
  const dirs: number[] = [];
  // P3-024: before the first swing the highest and the lowest value so far are tracked apart (one shared turning point
  // followed a smooth signal both ways, so a gradual first move never confirmed a swing and a smooth flicker read as 0).
  let dir = 0;
  let ext = values[0] ?? 0;
  let hi = ext;
  let lo = ext;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    if (v < min) min = v;
    if (v > max) max = v;
    if (dir === 0) {
      if (v > hi) hi = v;
      if (v < lo) lo = v;
      if (hi - v >= threshold || v - lo >= threshold) {
        dir = hi - v >= threshold ? -1 : 1;
        times.push(i * dt);
        dirs.push(dir);
        ext = v;
      }
      continue;
    }
    if (dir > 0) {
      if (v > ext) ext = v;
      if (ext - v >= threshold) {
        times.push(i * dt);
        dirs.push(-1);
        dir = -1;
        ext = v;
      }
      continue;
    }
    if (v < ext) ext = v;
    if (v - ext >= threshold) {
      times.push(i * dt);
      dirs.push(1);
      dir = 1;
      ext = v;
    }
  }
  let shortest = Infinity;
  for (let i = 2; i < times.length; i++) if (dirs[i] === dirs[i - 2]) shortest = Math.min(shortest, (times[i] as number) - (times[i - 2] as number));
  let perSecond = 0;
  let a = 0;
  for (let b = 0; b < times.length; b++) {
    while ((times[b] as number) - (times[a] as number) >= 1) a++;
    perSecond = Math.max(perSecond, b - a + 1);
  }
  return { min, max, swings: times.length, maxRate: Number.isFinite(shortest) ? 1 / shortest : 0, maxPerSecond: perSecond };
}

/**
 * A sweep's schedule (car headlights): passes `min` to `max` s apart from a seed, the first within the first interval.
 * Pure and lazy: the same starts on every run.
 */
export class SweepSchedule {
  private readonly starts: number[] = [];

  constructor(
    private readonly seed: number,
    readonly min: number,
    readonly max: number,
    readonly dur: number,
    first: [number, number] = [0.15, 1],
  ) {
    this.starts.push(min * lerp(first[0], first[1], hashUnit(0, seed)));
  }

  private grow(t: number): void {
    const s = this.starts;
    while ((s[s.length - 1] as number) <= t + this.max && s.length < 100000) s.push((s[s.length - 1] as number) + lerp(this.min, this.max, hashUnit(s.length, this.seed)));
  }

  /** The pass running at t (start and progress 0..1), or null. */
  at(t: number): { start: number; u: number; index: number } | null {
    this.grow(t);
    for (let i = this.starts.length - 1; i >= 0; i--) {
      const s = this.starts[i] as number;
      if (s > t) continue;
      return t - s < this.dur ? { start: s, u: (t - s) / this.dur, index: i } : null;
    }
    return null;
  }

  /** The next start after t. */
  next(t: number): number {
    this.grow(t);
    for (const s of this.starts) if (s > t) return s;
    return Infinity;
  }

  /** Starts in [t0, t1] (for tests). */
  between(t0: number, t1: number): number[] {
    this.grow(t1);
    return this.starts.filter((s) => s >= t0 && s <= t1);
  }
}

/** A sweep's strength over its pass (0..1, a smooth bump peaking at the middle). */
export function sweepEnvelope(u: number): number {
  if (!(u > 0) || !(u < 1)) return 0;
  const s = Math.sin(Math.PI * u);
  return s * s;
}

export type FlickerKind = 'neon' | 'vending' | 'tv' | 'tube' | 'candle' | 'machine';

export interface FlickerSample {
  /** Brightness, 0..1 of full (the candle's flutter goes a little over 1). */
  level: number;
  /** The TV's colour (linear, brightest channel 1); null for one colour sources. */
  color: [number, number, number] | null;
  /** What the photosensitive check reads (brightness x lightness for the TV, else the level). */
  lum: number;
}

/** Steady values with the no flashing setting or reduced motion: near each source's mean, never moving. */
export const STEADY: Record<FlickerKind, number> = { neon: 0.95, vending: 0.985, tv: TV.steadyLevel, tube: 0.97, candle: 1, machine: MACHINE_LAMP.base };

/**
 * One flickering source: its kind and seed (the candle's seed is its phase). `sample(t, calm)` is what the region draws;
 * calm (no flashing setting or reduced motion) gives a constant.
 */
export class Flicker {
  private readonly tv: TvScreen | null;

  constructor(
    readonly kind: FlickerKind,
    readonly seed: number,
  ) {
    this.tv = kind === 'tv' ? new TvScreen(seed) : null;
  }

  sample(t: number, calm: boolean): FlickerSample {
    if (calm) {
      const level = STEADY[this.kind];
      if (this.kind === 'tv') {
        const c: [number, number, number] = [TV.steadyColor[0], TV.steadyColor[1], TV.steadyColor[2]];
        return { level, color: c, lum: (level * luminance(c)) / TV_LUM_MAX };
      }
      return { level, color: null, lum: level };
    }
    switch (this.kind) {
      case 'neon': {
        const v = neonLevel(t, this.seed);
        return { level: v, color: null, lum: v };
      }
      case 'vending': {
        const v = vendingLevel(t, this.seed);
        return { level: v, color: null, lum: v };
      }
      case 'tube': {
        const v = tubeStutter(t);
        return { level: v, color: null, lum: v };
      }
      case 'machine': {
        const v = machineLevel(t, this.seed);
        return { level: v, color: null, lum: v };
      }
      case 'candle': {
        const v = candleFlicker(t, this.seed);
        return { level: v, color: null, lum: v / 1.19 };
      }
      case 'tv': {
        const s = (this.tv as TvScreen).at(t);
        return { level: s.level, color: s.color, lum: s.lum };
      }
    }
  }

  /** The TV's next cut (sim s), or null for other kinds. */
  nextChange(t: number): number | null {
    return this.tv ? this.tv.at(t).nextCut : null;
  }
}
