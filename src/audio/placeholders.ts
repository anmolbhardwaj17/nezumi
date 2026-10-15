/**
 * Procedural ambience placeholders (P2B-012). An ambience loop whose file has not been delivered plays a synthesized
 * loop chosen by the class of its id, never the generic blip: filtered noise for rain, wind and crowds, a low hum with
 * harmonics for fridges, AC units, vending machines and neon, bubbling noise for a simmering pot, sparse clicks for drips.
 * Each loop is made once per id on first use, 2 to 4 s of mono audio at 22.05 kHz (under 400 KB), and loops without a
 * seam. Pure (no Web Audio) except `placeholderBuffer`, so vitest covers the synthesis.
 */
import { hashId } from './blip';

export type PlaceholderClass = 'rain' | 'wind' | 'crowd' | 'hum' | 'simmer' | 'drips';
export const PLACEHOLDER_CLASSES: readonly PlaceholderClass[] = ['rain', 'wind', 'crowd', 'hum', 'simmer', 'drips'];

/** Sample rate of every placeholder (the context resamples): 22.05 kHz keeps the longest loop under 400 KB. */
export const PLACEHOLDER_RATE = 22050;

export interface PlaceholderLoop {
  id: string;
  cls: PlaceholderClass;
  rate: number;
  /** Mono samples, -1..1, loop the whole array. */
  data: Float32Array;
}

/** Keyword rules, first match wins (drips before rain: "roof_drip" is a drip; simmer before hum). */
const RULES: Array<[RegExp, PlaceholderClass]> = [
  [/drip/, 'drips'],
  [/simmer|boil|bubbl|gurgl|drain|fryer|sizzl/, 'simmer'],
  [/(^|_)rain|drizzle|storm|rush|spray|hose|trickle|gutter|splash|stream/, 'rain'],
  [/hum|buzz|fridge|freezer|_ac_|aircon|vending|neon|compressor|fluoresc|grate|transformer|fan/, 'hum'],
  [/crowd|tv|pachinko|chatter|radio|traffic|street|voices|market|station/, 'crowd'],
  [/wind|draught|draft|breeze|room|tone/, 'wind'],
];

/** The placeholder class of an ambience id (an unknown id gets a soft wind bed, never a blip). */
export function placeholderClass(id: string): PlaceholderClass {
  const s = id.toLowerCase();
  for (const [re, cls] of RULES) if (re.test(s)) return cls;
  return 'wind';
}

/** Seconds of each class (2 to 4 s; the noise classes may end up to 0.1 s shorter where the seam is quietest). */
const SECONDS: Record<PlaceholderClass, number> = { rain: 3, wind: 3, crowd: 3, hum: 2, simmer: 3, drips: 4 };

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One-pole low pass in place (cutoff Hz). */
function lowPass(x: Float32Array, hz: number, rate: number): void {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    y += a * ((x[i] as number) - y);
    x[i] = y;
  }
}

/** One-pole high pass in place (cutoff Hz). */
function highPass(x: Float32Array, hz: number, rate: number): void {
  const a = Math.exp((-2 * Math.PI * hz) / rate);
  let px = 0;
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i] as number;
    y = a * (y + v - px);
    px = v;
    x[i] = y;
  }
}

function white(n: number, r: () => number): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = r() * 2 - 1;
  return x;
}

/** A smooth random control signal (0..1) with about `hz` changes a second. */
function smoothRandom(n: number, hz: number, rate: number, r: () => number): Float32Array {
  const x = new Float32Array(n);
  const step = Math.max(1, Math.round(rate / hz));
  let a = r();
  let b = r();
  for (let i = 0; i < n; i++) {
    const k = i % step;
    if (k === 0 && i > 0) {
      a = b;
      b = r();
    }
    const t = k / step;
    const s = t * t * (3 - 2 * t);
    x[i] = a + (b - a) * s;
  }
  return x;
}

/** Seam search window and cross-fade length for the noise classes. */
const SEARCH_SEC = 0.1;
const XFADE_SEC = 0.25;

/**
 * Makes a loop of about `target` samples out of a longer stream: the head is cross-faded (equal power) with the samples
 * that follow the end, so the last sample runs into the first exactly as two neighbours of the stream did. The end is
 * picked within the search window where that neighbour step is smallest.
 */
function seamless(stream: Float32Array, target: number, rate: number): Float32Array {
  const f = Math.round(XFADE_SEC * rate);
  const w = Math.round(SEARCH_SEC * rate);
  let best = target;
  let bestStep = Infinity;
  for (let n = target - w; n <= target; n++) {
    const s = Math.abs((stream[n] as number) - (stream[n - 1] as number)) + 0.25 * Math.abs(stream[n] as number);
    if (s < bestStep) {
      bestStep = s;
      best = n;
    }
  }
  const out = stream.slice(0, best);
  for (let i = 0; i < f; i++) {
    const t = (i / f) * (Math.PI / 2);
    out[i] = (stream[i] as number) * Math.sin(t) + (stream[best + i] as number) * Math.cos(t);
  }
  return out;
}

/** Scales to an RMS level, then limits the peak to 0.95. */
function normalize(x: Float32Array, rms: number): void {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += (x[i] as number) * (x[i] as number);
  const cur = Math.sqrt(sum / Math.max(1, x.length));
  let k = cur > 0 ? rms / cur : 0;
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i] as number));
  if (peak * k > 0.95) k = 0.95 / peak;
  for (let i = 0; i < x.length; i++) x[i] = (x[i] as number) * k;
}

function synthRain(n: number, rate: number, r: () => number): Float32Array {
  const extra = Math.round((SEARCH_SEC + XFADE_SEC) * rate) + 2;
  const len = n + extra;
  // A hiss band (1.2 to 7 kHz) under a heavier patter: short bright bursts of drops on the glass.
  const x = white(len, r);
  highPass(x, 1200, rate);
  highPass(x, 900, rate);
  lowPass(x, 7000, rate);
  const patter = white(len, r);
  highPass(patter, 1800, rate);
  const env = new Float32Array(len);
  for (let i = 0; i < len; i++) if (r() < 30 / rate) for (let k = 0, a = 0.6 + r() * 0.8; k < 400 && i + k < len; k++) env[i + k] = Math.max(env[i + k] as number, a * Math.exp(-k / 70));
  for (let i = 0; i < len; i++) x[i] = (x[i] as number) * 0.8 + (patter[i] as number) * (env[i] as number);
  const out = seamless(x, n, rate);
  normalize(out, 0.08);
  return out;
}

function synthWind(n: number, rate: number, r: () => number): Float32Array {
  const len = n + Math.round((SEARCH_SEC + XFADE_SEC) * rate) + 2;
  const x = white(len, r);
  lowPass(x, 380, rate);
  lowPass(x, 600, rate);
  const gust = smoothRandom(len, 0.8, rate, r);
  for (let i = 0; i < len; i++) x[i] = (x[i] as number) * (0.45 + 0.55 * (gust[i] as number));
  const out = seamless(x, n, rate);
  normalize(out, 0.07);
  return out;
}

function synthCrowd(n: number, rate: number, r: () => number): Float32Array {
  const len = n + Math.round((SEARCH_SEC + XFADE_SEC) * rate) + 2;
  // Voices behind a wall: a band from 300 Hz to 2.5 kHz, with a syllable rhythm of a few changes a second.
  const x = white(len, r);
  highPass(x, 300, rate);
  lowPass(x, 2500, rate);
  lowPass(x, 2500, rate);
  lowPass(x, 1800, rate);
  const syl = smoothRandom(len, 5, rate, r);
  const phrase = smoothRandom(len, 0.7, rate, r);
  for (let i = 0; i < len; i++) x[i] = (x[i] as number) * (0.25 + 0.75 * (syl[i] as number) * (0.4 + 0.6 * (phrase[i] as number)));
  const out = seamless(x, n, rate);
  normalize(out, 0.06);
  return out;
}

/** Hum voicing per kind: fundamental (Hz, a multiple of 0.5 so it repeats every 2 s), harmonic amplitudes, a rattle. */
function humVoice(id: string): { f0: number; harm: number[]; rattle: number; tick: number } {
  if (/neon|fluoresc|buzz/.test(id)) return { f0: 120, harm: [1, 0.45, 0.28, 0.18, 0.12, 0.08], rattle: 0, tick: 0 };
  if (/vending/.test(id)) return { f0: 60, harm: [1, 0.55, 0.3, 0.15, 0.08], rattle: 0.12, tick: 0 };
  if (/_ac_|aircon|fan/.test(id)) return { f0: 45, harm: [1, 0.6, 0.35, 0.2, 0.1], rattle: 0.18, tick: 8 };
  if (/grate/.test(id)) return { f0: 100, harm: [1, 0.35, 0.15], rattle: 0.06, tick: 0 };
  return { f0: 50, harm: [1, 0.5, 0.3, 0.16, 0.08], rattle: 0.15, tick: 0 };
}

function synthHum(id: string, n: number, rate: number, r: () => number): Float32Array {
  // Every partial is a cosine with a whole number of cycles in the loop, so it repeats exactly (and starts with no slope).
  const sec = n / rate;
  const cyc = (hz: number): number => Math.max(1, Math.round(hz * sec)) / sec;
  const v = humVoice(id);
  const f0 = cyc(v.f0 * (1 + ((hashId(id) % 5) - 2) * 0.01));
  const out = new Float32Array(n);
  const tw = 2 * Math.PI;
  const beat = cyc(0.5);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let s = 0;
    v.harm.forEach((a, k) => {
      s += a * Math.cos(tw * f0 * (k + 1) * t);
    });
    // A slow beat (two motors a hair apart) and a faint metal rattle near 4 times the fundamental, swelling with it.
    s *= 0.85 + 0.15 * Math.cos(tw * beat * t);
    if (v.rattle > 0) s += v.rattle * Math.cos(tw * cyc(f0 * 4.0) * t) * (0.5 + 0.5 * Math.cos(tw * cyc(f0 / 2) * t));
    out[i] = s;
  }
  // AC fan: soft ticks at a fixed rate (whole number per loop).
  if (v.tick > 0) {
    const count = Math.round(v.tick * sec);
    for (let c = 0; c < count; c++) {
      const at = Math.round(((c + 0.5) / count) * n);
      for (let k = 0; k < 120 && at + k < n - 1; k++) out[at + k] = (out[at + k] as number) + 0.25 * Math.sin(tw * 900 * (k / rate)) * Math.exp(-k / 25) * (r() * 0.4 + 0.8);
    }
  }
  normalize(out, 0.08);
  return out;
}

/** A short event added in place: never across the loop's end (so the seam stays clean). */
function addEvent(out: Float32Array, at: number, ev: Float32Array): void {
  for (let k = 0; k < ev.length && at + k < out.length - 1; k++) out[at + k] = (out[at + k] as number) + (ev[k] as number);
}

function synthSimmer(n: number, rate: number, r: () => number): Float32Array {
  const len = n + Math.round((SEARCH_SEC + XFADE_SEC) * rate) + 2;
  // A low rumble of the boil under bubbles: little rising sine pops, about 20 a second in loose clusters.
  const bed = white(len, r);
  lowPass(bed, 500, rate);
  highPass(bed, 80, rate);
  const out = seamless(bed, n, rate);
  normalize(out, 0.03);
  const cluster = smoothRandom(out.length, 1.5, rate, r);
  const bubLen = Math.round(0.05 * rate);
  for (let i = 0; i < out.length - bubLen; i++) {
    if (r() >= (8 + 30 * (cluster[i] as number)) / rate) continue;
    const f = 280 + r() * 700;
    const tau = (0.006 + r() * 0.012) * rate;
    const a = 0.08 + r() * 0.12;
    const ev = new Float32Array(bubLen);
    let ph = 0;
    for (let k = 0; k < bubLen; k++) {
      ph += (2 * Math.PI * f * (1 + (0.8 * k) / bubLen)) / rate;
      const attack = Math.min(1, k / (0.002 * rate));
      const tail = Math.min(1, (bubLen - k) / (0.008 * rate));
      ev[k] = a * Math.sin(ph) * attack * Math.exp(-k / tau) * tail;
    }
    addEvent(out, i, ev);
  }
  normalize(out, 0.07);
  return out;
}

function synthDrips(id: string, n: number, rate: number, r: () => number): Float32Array {
  // Plinks: a falling damped sine at 1.5 to 4 kHz with a tiny noise tick, sparse and irregular; puddles drip faster.
  const out = new Float32Array(n);
  const perSec = /puddle|roof/.test(id) ? 3.5 : 1.6;
  const evLen = Math.round(0.08 * rate);
  let at = Math.round((0.05 + r() * 0.2) * rate);
  while (at < n - evLen) {
    const f = 1500 + r() * 2500;
    const tau = (0.008 + r() * 0.01) * rate;
    const a = 0.3 + r() * 0.7;
    const ev = new Float32Array(evLen);
    let ph = 0;
    for (let k = 0; k < evLen; k++) {
      ph += (2 * Math.PI * f * (1 - (0.35 * k) / evLen)) / rate;
      const tail = Math.min(1, (evLen - k) / (0.01 * rate));
      ev[k] = a * (Math.sin(ph) * Math.exp(-k / tau) + (k < 30 ? (r() * 2 - 1) * 0.3 * (1 - k / 30) : 0)) * tail;
    }
    addEvent(out, at, ev);
    at += Math.round(((0.3 + r() * 1.4) / perSec) * rate);
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i] as number));
  if (peak > 0) for (let i = 0; i < n; i++) out[i] = ((out[i] as number) / peak) * 0.5;
  return out;
}

/** Synthesizes the placeholder loop of an id (deterministic per id). Pure; prefer the cached `placeholderLoop`. */
export function synthPlaceholder(id: string, rate = PLACEHOLDER_RATE): PlaceholderLoop {
  const cls = placeholderClass(id);
  const r = rng(hashId(id));
  const n = Math.round(SECONDS[cls] * rate);
  let data: Float32Array;
  switch (cls) {
    case 'rain':
      data = synthRain(n, rate, r);
      break;
    case 'wind':
      data = synthWind(n, rate, r);
      break;
    case 'crowd':
      data = synthCrowd(n, rate, r);
      break;
    case 'hum':
      data = synthHum(id, n, rate, r);
      break;
    case 'simmer':
      data = synthSimmer(n, rate, r);
      break;
    case 'drips':
      data = synthDrips(id, n, rate, r);
      break;
  }
  return { id, cls, rate, data };
}

const loops = new Map<string, PlaceholderLoop>();

/** The placeholder loop of an id, made on first use and kept (one per id). */
export function placeholderLoop(id: string): PlaceholderLoop {
  let p = loops.get(id);
  if (!p) {
    p = synthPlaceholder(id);
    loops.set(id, p);
  }
  return p;
}

/** Placeholder loops made so far (tests and the probe). */
export function placeholderCount(): number {
  return loops.size;
}

const buffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

/** The placeholder as an AudioBuffer of a context (made once per id and context). */
export function placeholderBuffer(ctx: BaseAudioContext, id: string): AudioBuffer {
  let m = buffers.get(ctx);
  if (!m) {
    m = new Map();
    buffers.set(ctx, m);
  }
  let b = m.get(id);
  if (!b) {
    const p = placeholderLoop(id);
    b = ctx.createBuffer(1, p.data.length, p.rate);
    b.copyToChannel(p.data as Float32Array<ArrayBuffer>, 0);
    m.set(id, b);
  }
  return b;
}
