/**
 * P2B-010 colour grade: a grade is a small set of numbers (lift, gamma, gain, saturation, contrast, a shadow and a highlight
 * tint, toe, shoulder) that this module turns into a 32 x 32 x 32 3D LUT, procedurally (no art). The post stack applies the
 * LUT after the ACES tone map (`gradePass.ts`). Grades live in `src/data/grades.json`: one default per time of day plus
 * overrides per `region/time/weather` key (`*` matches any part). Pure: the math, the LUT data, the key resolution and the
 * cross-fade state are unit tested (`grade.test.ts`).
 *
 * The LUT works in display (sRGB encoded) values 0..1, the domain a colourist grades in: the shader encodes the tone mapped
 * linear colour, looks it up and decodes the result, so the effects after it (sepia, vignette, grain) see linear colour as
 * before.
 */
import gradesJson from '../data/grades.json';
import type { RegionVariant, TimeOfDay } from './look';

export type Rgb = [number, number, number];

export interface GradeTint {
  /** sRGB hex (`#rrggbb`); only its hue and strength count: the tint never changes luminance. */
  color: string;
  /** 0 = none. 0.1 pushes the most saturated channel of the tint by 0.1 at full weight. */
  amount: number;
  /**
   * P2B-023: the share of the tint a near grey pixel gets (1, the default: all of it). Below 1 the split tone colours the
   * coloured highs (a lamp's own spill) and leaves white and silver ones nearly as they are: the den's teal highs turned
   * Ginko's silver fur and white paper teal.
   */
  grey?: number;
}

export interface Grade {
  /** Per channel offset of the darks (Resolve lift: y = gain x (x + lift x (1 - x))), about -0.1 to 0.1. */
  lift: Rgb;
  /** Per channel gamma (y^(1 / gamma)); above 1 brightens the mids. */
  gamma: Rgb;
  /** Per channel multiplier. */
  gain: Rgb;
  /** Saturation in linear light round the pixel's luminance (1 = unchanged); the old per time saturation lives here now. */
  saturation: number;
  /** Contrast round mid grey (0.45 encoded), ends fixed (1 = unchanged, 0.6 to 1.4). */
  contrast: number;
  /** Tint of the darks (luminance kept). */
  shadowTint: GradeTint;
  /** Tint of the highlights (luminance kept). */
  highlightTint: GradeTint;
  /** + lifts the darks softly, - crushes them; 0 and 1 stay put (-0.5 to 0.5). */
  toe: number;
  /** + holds the upper range down, - pushes it up; 0 and 1 stay put (-0.5 to 0.5). */
  shoulder: number;
}

export const LUT_SIZE = 32;

export const NEUTRAL_GRADE: Grade = {
  lift: [0, 0, 0],
  gamma: [1, 1, 1],
  gain: [1, 1, 1],
  saturation: 1,
  contrast: 1,
  shadowTint: { color: '#808080', amount: 0 },
  highlightTint: { color: '#808080', amount: 0 },
  toe: 0,
  shoulder: 0,
};

/** Cross-fade lengths (s): a region swap (connector hand over) and a weather or time change in a region. */
export const GRADE_FADE = { region: 1.2, weather: 3 } as const;

/* ---------------------------------------------------------------- colour math */

const LW: Rgb = [0.2126, 0.7152, 0.0722];
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const srgbToLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export const linearToSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
/** Linear light luminance (Rec. 709) of a linear colour. */
export const luminance = (c: Rgb): number => LW[0] * c[0] + LW[1] * c[1] + LW[2] * c[2];

export function hexToRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !m[1]) throw new Error(`grade: bad colour ${hex}`);
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** The tint's direction with its (display) luma taken out, scaled so its largest component is 1. */
export function tintVector(t: GradeTint): Rgb {
  const c = hexToRgb(t.color);
  const l = LW[0] * c[0] + LW[1] * c[1] + LW[2] * c[2];
  const v: Rgb = [c[0] - l, c[1] - l, c[2] - l];
  const m = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]));
  return m < 1e-6 ? [0, 0, 0] : [v[0] / m, v[1] / m, v[2] / m];
}

/** Toe, shoulder, contrast, lift, gamma, gain on one encoded channel value. Monotone inside the documented ranges. */
export function gradeChannel(g: Grade, ch: 0 | 1 | 2, x0: number): number {
  let x = x0;
  // Toe and shoulder: x(1-x)^4 and x^4(1-x) bumps, |slope| at most 1, so |2 toe| <= 1 keeps the curve rising.
  if (g.toe !== 0) x += 2 * g.toe * x * Math.pow(1 - x, 4);
  if (g.shoulder !== 0) x -= 2 * g.shoulder * Math.pow(x, 4) * (1 - x);
  // Contrast: a slope of `contrast` at the pivot that fades to the identity at both ends (4x(1-x) weight).
  if (g.contrast !== 1) {
    const p = 0.45;
    x += (g.contrast - 1) * (x - p) * 4 * x * (1 - x);
  }
  const lift = g.lift[ch];
  const gain = g.gain[ch];
  const gamma = g.gamma[ch];
  let y = gain * (x + lift * (1 - x));
  if (y < 0) y = 0;
  if (gamma !== 1) y = Math.pow(y, 1 / gamma);
  return y;
}

/**
 * The whole grade on one encoded (sRGB) colour: per channel curves, saturation in linear light round the luminance (the
 * old post saturation, exactly), then the split tone in display values (each tint keeps luminance), clamped to 0..1.
 */
export function gradeColor(g: Grade, c: Rgb, tints: { s: Rgb; h: Rgb } = { s: tintVector(g.shadowTint), h: tintVector(g.highlightTint) }): Rgb {
  const out: Rgb = [gradeChannel(g, 0, c[0]), gradeChannel(g, 1, c[1]), gradeChannel(g, 2, c[2])];
  return finishColor(g, out, tints);
}

/** linearToSrgb by a 16k entry table with linear interpolation (error under 1e-5): the LUT build's hot path. */
let encTable: Float64Array | null = null;
const ENC_N = 16384;
function encodeFast(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  if (v <= 0.0031308) return v * 12.92;
  if (!encTable) {
    encTable = new Float64Array(ENC_N + 1);
    for (let i = 0; i <= ENC_N; i++) encTable[i] = linearToSrgb(i / ENC_N);
  }
  const f = v * ENC_N;
  const i = Math.floor(f);
  const a = encTable[i] as number;
  return a + ((encTable[i + 1] as number) - a) * (f - i);
}

function finishColor(g: Grade, c: Rgb, tints: { s: Rgb; h: Rgb }, lin: Rgb | null = null): Rgb {
  let r = c[0];
  let gg = c[1];
  let b = c[2];
  if (g.saturation !== 1) {
    const lr = lin ? lin[0] : srgbToLinear(clamp01(r));
    const lg = lin ? lin[1] : srgbToLinear(clamp01(gg));
    const lb = lin ? lin[2] : srgbToLinear(clamp01(b));
    const y = LW[0] * lr + LW[1] * lg + LW[2] * lb;
    const s = g.saturation;
    r = encodeFast(y + (lr - y) * s);
    gg = encodeFast(y + (lg - y) * s);
    b = encodeFast(y + (lb - y) * s);
  }
  const sa = g.shadowTint.amount;
  const ha = g.highlightTint.amount;
  if (sa !== 0 || ha !== 0) {
    const l = LW[0] * r + LW[1] * gg + LW[2] * b;
    // Shadows: rises over the first 0.04 (true black stays black), falls away from 0.08 to 0.55 (the dark half of a night
    // frame, where the mood is); highlights from 0.35 to 1.
    const ws = sa * smoothstep(0, 0.04, l) * (1 - smoothstep(0.08, 0.55, l));
    let wh = ha * smoothstep(0.35, 1, l);
    const grey = g.highlightTint.grey ?? 1;
    if (grey < 1 && wh > 0) {
      // P2B-023: how coloured the pixel is (HSV saturation of the display value); grey ones keep only `grey` of the tint.
      const mx = Math.max(r, gg, b);
      const sat = mx > 1e-4 ? (mx - Math.min(r, gg, b)) / mx : 0;
      wh *= grey + (1 - grey) * smoothstep(0.04, 0.2, sat);
    }
    r += ws * tints.s[0] + wh * tints.h[0];
    gg += ws * tints.s[1] + wh * tints.h[1];
    b += ws * tints.s[2] + wh * tints.h[2];
  }
  return [clamp01(r), clamp01(gg), clamp01(b)];
}

/**
 * The LUT of a grade as RGBA8 (`size`^3 texels, red fastest, then green, then blue: a `Data3DTexture`'s layout). Node i of
 * an axis is the encoded value i / (size - 1). The per channel curves run once per node and channel, so a build is about
 * 32k saturations and tints (a few ms).
 */
export function buildLut(g: Grade, size = LUT_SIZE, out: Uint8Array<ArrayBuffer> = new Uint8Array(size * size * size * 4)): Uint8Array<ArrayBuffer> {
  const tints = { s: tintVector(g.shadowTint), h: tintVector(g.highlightTint) };
  const curves: [Float64Array, Float64Array, Float64Array] = [new Float64Array(size), new Float64Array(size), new Float64Array(size)];
  for (let i = 0; i < size; i++) {
    const x = i / (size - 1);
    curves[0][i] = gradeChannel(g, 0, x);
    curves[1][i] = gradeChannel(g, 1, x);
    curves[2][i] = gradeChannel(g, 2, x);
  }
  const lin: [Float64Array, Float64Array, Float64Array] = [curves[0].map((v) => srgbToLinear(clamp01(v))), curves[1].map((v) => srgbToLinear(clamp01(v))), curves[2].map((v) => srgbToLinear(clamp01(v)))];
  const c: Rgb = [0, 0, 0];
  const l: Rgb = [0, 0, 0];
  let o = 0;
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        c[0] = curves[0][ri] as number;
        c[1] = curves[1][gi] as number;
        c[2] = curves[2][bi] as number;
        l[0] = lin[0][ri] as number;
        l[1] = lin[1][gi] as number;
        l[2] = lin[2][bi] as number;
        const v = finishColor(g, c, tints, l);
        out[o] = Math.round(v[0] * 255);
        out[o + 1] = Math.round(v[1] * 255);
        out[o + 2] = Math.round(v[2] * 255);
        out[o + 3] = 255;
        o += 4;
      }
    }
  }
  return out;
}

/** `out` = a + (b - a) x t per byte (the cross-fade snapshot when a fade is cut by a new target). */
export function mixLut(a: Uint8Array, b: Uint8Array, t: number, out: Uint8Array<ArrayBuffer> = new Uint8Array(a.length)): Uint8Array<ArrayBuffer> {
  const k = clamp01(t);
  for (let i = 0; i < a.length; i++) out[i] = Math.round((a[i] as number) + ((b[i] as number) - (a[i] as number)) * k);
  return out;
}

/** Trilinear lookup of an encoded colour in RGBA8 LUT data (what the GPU's filtered fetch does), as 0..1 values. */
export function sampleLut(data: Uint8Array, c: Rgb, size = LUT_SIZE): Rgb {
  const n = size - 1;
  const f = [clamp01(c[0]) * n, clamp01(c[1]) * n, clamp01(c[2]) * n];
  const i0 = f.map((v) => Math.min(n - 1, Math.floor(v)));
  const t = f.map((v, k) => v - (i0[k] as number));
  const at = (r: number, g: number, b: number, ch: number): number => data[((b * size + g) * size + r) * 4 + ch] as number;
  const out: Rgb = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    let acc = 0;
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const w = (dx ? (t[0] as number) : 1 - (t[0] as number)) * (dy ? (t[1] as number) : 1 - (t[1] as number)) * (dz ? (t[2] as number) : 1 - (t[2] as number));
          if (w > 0) acc += w * at((i0[0] as number) + dx, (i0[1] as number) + dy, (i0[2] as number) + dz, ch);
        }
    out[ch] = acc / 255;
  }
  return out;
}

/* ---------------------------------------------------------------- the grade book (grades.json) */

export type GradeOverride = Partial<Grade> & { base?: 'time' | 'neutral' };

export interface GradeBook {
  times: Record<TimeOfDay, Grade>;
  /** `region/time/weather` (each part may be `*`) to a partial grade over the time's default (or neutral). */
  overrides: Record<string, GradeOverride>;
}

const TIME_KEYS: readonly TimeOfDay[] = ['night', 'dusk', 'dawn', 'day'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRgb = (v: unknown): v is Rgb => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isTint = (v: unknown): v is GradeTint => {
  if (!v || typeof v !== 'object') return false;
  const t = v as GradeTint;
  return typeof t.color === 'string' && /^#[0-9a-f]{6}$/i.test(t.color) && isNum(t.amount);
};

/** Problems with a (partial) grade: wrong types or values outside the ranges that keep the curves monotone. */
export function gradeProblems(g: Partial<Grade>, where: string): string[] {
  const out: string[] = [];
  const range = (k: string, v: unknown, lo: number, hi: number): void => {
    if (!isNum(v) || v < lo || v > hi) out.push(`${where}: ${k} ${JSON.stringify(v)} is outside ${lo} to ${hi}`);
  };
  const rgbRange = (k: keyof Grade, lo: number, hi: number): void => {
    const v = g[k];
    if (v === undefined) return;
    if (!isRgb(v)) out.push(`${where}: ${k} must be [r, g, b]`);
    else v.forEach((x, i) => range(`${k}[${i}]`, x, lo, hi));
  };
  rgbRange('lift', -0.2, 0.2);
  rgbRange('gamma', 0.6, 1.6);
  rgbRange('gain', 0.6, 1.4);
  if (g.saturation !== undefined) range('saturation', g.saturation, 0, 1.6);
  if (g.contrast !== undefined) range('contrast', g.contrast, 0.6, 1.4);
  if (g.toe !== undefined) range('toe', g.toe, -0.5, 0.5);
  if (g.shoulder !== undefined) range('shoulder', g.shoulder, -0.5, 0.5);
  for (const k of ['shadowTint', 'highlightTint'] as const) {
    const t = g[k];
    if (t === undefined) continue;
    if (!isTint(t)) out.push(`${where}: ${k} must be {color: "#rrggbb", amount}`);
    else {
      range(`${k}.amount`, t.amount, 0, 0.25);
      if (t.grey !== undefined) range(`${k}.grey`, t.grey, 0, 1);
    }
  }
  return out;
}

/** Fills a partial grade over a base. */
export function mergeGrade(base: Grade, over: Partial<Grade>): Grade {
  return {
    lift: over.lift ? [...over.lift] : [...base.lift],
    gamma: over.gamma ? [...over.gamma] : [...base.gamma],
    gain: over.gain ? [...over.gain] : [...base.gain],
    saturation: over.saturation ?? base.saturation,
    contrast: over.contrast ?? base.contrast,
    shadowTint: over.shadowTint ? { ...over.shadowTint } : { ...base.shadowTint },
    highlightTint: over.highlightTint ? { ...over.highlightTint } : { ...base.highlightTint },
    toe: over.toe ?? base.toe,
    shoulder: over.shoulder ?? base.shoulder,
  };
}

/**
 * P7-097: a lift layered on a grade (a dim cutscene shot, the end card's scene): the region's own grade keeps its tints,
 * saturation and contrast, and the lift opens the darks with the toe and the gain, so the night mood stays (not a flat
 * grey). `toe` and `lift` add to the base's, `gain` and `gamma` multiply it.
 */
export interface GradeLift {
  gain?: Rgb;
  toe?: number;
  lift?: Rgb;
  gamma?: Rgb;
}

/** Problems with a lift: the combined values must stay in the grade's monotone ranges over any base near neutral. */
export function gradeLiftProblems(l: GradeLift, where: string): string[] {
  const keys = Object.keys(l).filter((k) => !['gain', 'toe', 'lift', 'gamma'].includes(k));
  const out = keys.map((k) => `${where}: ${k} is not a lift field (gain, toe, lift, gamma)`);
  return out.concat(gradeProblems({ ...(l.gain ? { gain: l.gain } : {}), ...(l.toe !== undefined ? { toe: l.toe } : {}), ...(l.lift ? { lift: l.lift } : {}), ...(l.gamma ? { gamma: l.gamma } : {}) }, where));
}

const clampTo = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** `base` with `lift` layered on (clamped to the documented ranges, so the curves stay monotone). */
export function liftGrade(base: Grade, lift: GradeLift): Grade {
  const out = mergeGrade(base, {});
  const each = (a: Rgb, b: Rgb, op: (x: number, y: number) => number, lo: number, hi: number): Rgb => [clampTo(op(a[0], b[0]), lo, hi), clampTo(op(a[1], b[1]), lo, hi), clampTo(op(a[2], b[2]), lo, hi)];
  if (lift.gain) out.gain = each(base.gain, lift.gain, (x, y) => x * y, 0.6, 1.4);
  if (lift.gamma) out.gamma = each(base.gamma, lift.gamma, (x, y) => x * y, 0.6, 1.6);
  if (lift.lift) out.lift = each(base.lift, lift.lift, (x, y) => x + y, -0.2, 0.2);
  if (lift.toe !== undefined) out.toe = clampTo(base.toe + lift.toe, -0.5, 0.5);
  return out;
}

/**
 * P7-097: the lift on the scene behind the mission end card (the results screen over the paused frame), so the place the
 * mission ended reads through the backdrop. Toe and gain only: the region's tints stay.
 */
export const END_CARD_LIFT: GradeLift = { gain: [1.22, 1.22, 1.22], toe: 0.18 };

/** A short stable key for a lift (the LUT cache key part). */
export function liftKey(l: GradeLift): string {
  const r = (v: number): string => String(Math.round(v * 1000) / 1000);
  const parts: string[] = [];
  if (l.gain) parts.push(`g${l.gain.map(r).join(',')}`);
  if (l.toe !== undefined) parts.push(`t${r(l.toe)}`);
  if (l.lift) parts.push(`l${l.lift.map(r).join(',')}`);
  if (l.gamma) parts.push(`y${l.gamma.map(r).join(',')}`);
  return parts.join(' ');
}

/** Reads grades.json: each time default is filled over neutral, overrides are checked. Throws on any problem. */
export function parseGradeBook(raw: unknown): GradeBook {
  const doc = raw as { times?: Record<string, Partial<Grade>>; overrides?: Record<string, GradeOverride> };
  const problems: string[] = [];
  const times = {} as Record<TimeOfDay, Grade>;
  for (const t of TIME_KEYS) {
    const g = doc.times?.[t];
    if (!g) {
      problems.push(`times.${t} is missing`);
      continue;
    }
    problems.push(...gradeProblems(g, `times.${t}`));
    times[t] = mergeGrade(NEUTRAL_GRADE, g);
  }
  const overrides: Record<string, GradeOverride> = {};
  for (const [key, g] of Object.entries(doc.overrides ?? {})) {
    if (key.startsWith('_')) continue;
    const parts = key.split('/');
    if (parts.length !== 3 || parts.some((p) => !p)) problems.push(`overrides: key ${key} is not region/time/weather`);
    else if (parts[1] !== '*' && !TIME_KEYS.includes(parts[1] as TimeOfDay)) problems.push(`overrides: key ${key} has an unknown time`);
    if (g.base !== undefined && g.base !== 'time' && g.base !== 'neutral') problems.push(`overrides.${key}: base must be time or neutral`);
    problems.push(...gradeProblems(g, `overrides.${key}`));
    overrides[key] = g;
  }
  if (problems.length) throw new Error(`grades.json: ${problems.join('; ')}`);
  return { times, overrides };
}

export const GRADE_BOOK: GradeBook = parseGradeBook(gradesJson);

/** The key of the neutral grade (no region look: the title, plain scenes) and of the flashback (the sepia does the look). */
export const NEUTRAL_KEY = 'neutral';
export const FLASHBACK_KEY = 'flashback';

export interface ResolvedGrade {
  /** What the probe reports: the override key that matched (`den/night/*`), `time:<time>` for a default, or neutral. */
  key: string;
  grade: Grade;
}

/**
 * The grade for a region and variant: the most specific override (`region/time/weather`, then `region/time/*`,
 * `region/*\/weather`, `region/*\/*`), else the time of day's default. A missing key never fails: it falls back.
 * No region (null) is neutral; the past era is the flashback's neutral (the sepia grade does that look).
 */
export function resolveGrade(region: string | null, variant: RegionVariant, book: GradeBook = GRADE_BOOK): ResolvedGrade {
  if (region === null) return { key: NEUTRAL_KEY, grade: NEUTRAL_GRADE };
  if (variant.era === 'past') return { key: FLASHBACK_KEY, grade: NEUTRAL_GRADE };
  const { time, weather } = variant;
  const tries = [`${region}/${time}/${weather}`, `${region}/${time}/*`, `${region}/*/${weather}`, `${region}/*/*`];
  const timeGrade = book.times[time] ?? NEUTRAL_GRADE;
  for (const k of tries) {
    const o = book.overrides[k];
    if (o) {
      const { base, ...rest } = o;
      return { key: k, grade: mergeGrade(base === 'neutral' ? NEUTRAL_GRADE : timeGrade, rest) };
    }
  }
  return { key: `time:${time}`, grade: timeGrade };
}

/** Every grade the book can produce, by key (each time default and each override over its own time, `*` as night). */
export function allGrades(book: GradeBook = GRADE_BOOK): Array<{ key: string; grade: Grade }> {
  const out: Array<{ key: string; grade: Grade }> = TIME_KEYS.map((t) => ({ key: `time:${t}`, grade: book.times[t] }));
  for (const [k, o] of Object.entries(book.overrides)) {
    const t = k.split('/')[1];
    const { base, ...rest } = o;
    const timeGrade = book.times[(TIME_KEYS.includes(t as TimeOfDay) ? t : 'night') as TimeOfDay];
    out.push({ key: k, grade: mergeGrade(base === 'neutral' ? NEUTRAL_GRADE : timeGrade, rest) });
  }
  return out;
}

/* ---------------------------------------------------------------- cross-fade */

/** Token for "what was on screen when a fade was cut short" (the runtime keeps that LUT as a snapshot). */
export const SNAPSHOT_KEY = '~snapshot';

/**
 * The grade cross-fade: `from` blends to `to` linearly over `dur` seconds (linear, so a frame at 60 fps moves the LUT by at
 * most 1 / (60 dur) of the difference: 0.014 for a 1.2 s fade). A new target during a fade first freezes what is on screen
 * (`cut` returns true: the runtime stores mix(from, to, t) as the snapshot), then fades from that, so it never pops.
 */
export class GradeFader {
  from = NEUTRAL_KEY;
  to = NEUTRAL_KEY;
  t = 1;
  dur = 0;

  get fading(): boolean {
    return this.t < 1;
  }

  /** Targets `key`; 0 s (or less) cuts straight to it. Returns true when the caller must snapshot the current mix first. */
  set(key: string, fadeSec: number): boolean {
    if (key === this.to) {
      if (fadeSec <= 0 && this.fading) {
        this.from = key;
        this.t = 1;
      }
      return false;
    }
    if (fadeSec <= 0) {
      this.from = key;
      this.to = key;
      this.t = 1;
      this.dur = 0;
      return false;
    }
    const cut = this.fading;
    this.from = cut ? SNAPSHOT_KEY : this.to;
    this.to = key;
    this.t = 0;
    this.dur = fadeSec;
    return cut;
  }

  /** Advances by `dt` seconds (negative or huge steps are clamped: a paused frame never jumps a fade). */
  step(dt: number): void {
    if (!this.fading) return;
    const d = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
    this.t = Math.min(1, this.t + d / Math.max(1e-6, this.dur));
    if (this.t >= 1) this.from = this.to;
  }

  /** What to draw: LUT a, LUT b and the mix of b (0 when no fade runs: then only a is sampled). */
  get draw(): { a: string; b: string; mix: number } {
    return this.fading ? { a: this.from, b: this.to, mix: this.t } : { a: this.to, b: this.to, mix: 0 };
  }
}
