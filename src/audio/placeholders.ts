/**
 * Procedural ambience placeholders (P2B-012). An ambience loop whose file has not been delivered plays a synthesized
 * loop chosen by the class of its id, never the generic blip: filtered noise for rain, wind and crowds, a low hum with
 * harmonics for fridges, AC units, vending machines and neon, bubbling noise for a simmering pot, sparse clicks for drips.
 * Each loop is made once per id on first use, 2 to 4 s of mono audio at 22.05 kHz (under 400 KB), and loops without a
 * seam. Pure (no Web Audio) except `placeholderBuffer`, so vitest covers the synthesis.
 */
import { hashId } from './blip';

export type PlaceholderClass = 'rain' | 'wind' | 'crowd' | 'hum' | 'simmer' | 'drips' | 'rumble' | 'birds' | 'crackle';
export const PLACEHOLDER_CLASSES: readonly PlaceholderClass[] = ['rain', 'wind', 'crowd', 'hum', 'simmer', 'drips', 'rumble', 'birds', 'crackle'];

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
  // P2B-018: a train's low swell, dawn birds, a candle's soft crackle.
  [/rumble|engine/, 'rumble'],
  [/bird|chirp/, 'birds'],
  // P5-020: typing is sparse clicks too (the koban's keyboard), until its file comes.
  [/candle|crackle|flame|ember|typing|keyboard/, 'crackle'],
  [/drip/, 'drips'],
  [/simmer|boil|bubbl|gurgl|drain|fryer|sizzl/, 'simmer'],
  [/(^|_)rain|drizzle|storm|rush|spray|hose|trickle|gutter|splash|stream|waves/, 'rain'],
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
const SECONDS: Record<PlaceholderClass, number> = { rain: 3, wind: 3, crowd: 3, hum: 2, simmer: 3, drips: 4, rumble: 3, birds: 4, crackle: 3 };

/** Deterministic noise (game code never calls Math.random): mulberry32 from a seed. */
export function rng(seed: number): () => number {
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

function synthRumble(n: number, rate: number, r: () => number): Float32Array {
  // P2B-018: a heavy train's low roll, felt more than heard: noise under 120 Hz with a slow beat of the wheels.
  const len = n + Math.round((SEARCH_SEC + XFADE_SEC) * rate) + 2;
  const x = white(len, r);
  lowPass(x, 120, rate);
  lowPass(x, 160, rate);
  highPass(x, 25, rate);
  const roll = smoothRandom(len, 2.5, rate, r);
  for (let i = 0; i < len; i++) x[i] = (x[i] as number) * (0.65 + 0.35 * (roll[i] as number));
  const out = seamless(x, n, rate);
  normalize(out, 0.09);
  return out;
}

function synthBirds(n: number, rate: number, r: () => number): Float32Array {
  // P2B-018: dawn sparrows: short rising and falling whistles (2.5 to 5 kHz) in little runs, over a faint air bed.
  const out = new Float32Array(n);
  let at = Math.round((0.1 + r() * 0.3) * rate);
  while (at < n) {
    const notes = 2 + Math.floor(r() * 4);
    const f0 = 2500 + r() * 2500;
    for (let j = 0; j < notes; j++) {
      const len = Math.round((0.04 + r() * 0.07) * rate);
      if (at + len >= n - 1) break;
      const ev = new Float32Array(len);
      const up = r() < 0.5;
      const a = 0.35 + r() * 0.5;
      let ph = 0;
      for (let k = 0; k < len; k++) {
        const u = k / len;
        ph += (2 * Math.PI * f0 * (up ? 0.85 + 0.4 * u : 1.2 - 0.4 * u)) / rate;
        ev[k] = a * Math.sin(ph) * Math.sin(Math.PI * u);
      }
      addEvent(out, at, ev);
      at += len + Math.round((0.02 + r() * 0.06) * rate);
    }
    at += Math.round((0.3 + r() * 0.9) * rate);
  }
  const bed = seamless(white(n + Math.round((SEARCH_SEC + XFADE_SEC) * rate) + 2, r), n, rate);
  lowPass(bed, 2000, rate);
  for (let i = 0; i < Math.min(n, bed.length); i++) out[i] = (out[i] as number) + 0.01 * (bed[i] as number);
  normalize(out, 0.06);
  return out;
}

function synthCrackle(n: number, rate: number, r: () => number): Float32Array {
  // P2B-018: a candle: a breathy low flutter of the flame and rare soft wax ticks.
  const len = n + Math.round((SEARCH_SEC + XFADE_SEC) * rate) + 2;
  const x = white(len, r);
  lowPass(x, 250, rate);
  lowPass(x, 400, rate);
  const flutter = smoothRandom(len, 6, rate, r);
  for (let i = 0; i < len; i++) x[i] = (x[i] as number) * (0.3 + 0.7 * (flutter[i] as number));
  const out = seamless(x, n, rate);
  normalize(out, 0.03);
  const tick = Math.round(0.006 * rate);
  for (let at = Math.round(0.2 * rate); at < n - tick - 1; at += Math.round((0.15 + r() * 0.6) * rate)) {
    const ev = new Float32Array(tick);
    const a = 0.05 + r() * 0.1;
    for (let k = 0; k < tick; k++) ev[k] = a * (r() * 2 - 1) * (1 - k / tick);
    addEvent(out, at, ev);
  }
  normalize(out, 0.04);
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
    case 'rumble':
      data = synthRumble(n, rate, r);
      break;
    case 'birds':
      data = synthBirds(n, rate, r);
      break;
    case 'crackle':
      data = synthCrackle(n, rate, r);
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

// ---- Foley placeholders (P2B-015, made soft and dark in P3-048) ----------------------------------------------------

/**
 * A rat foley sound with no delivered file plays a short synthesized one-shot by surface, never the blip:
 * - tile: a short soft tick; metal: a dull tap with a short hollow ring (a pipe, a grate: never a ping); wood: a soft knock;
 * - concrete and gravel: a soft scratch; cloth, cardboard and paper: a rustle; water: a splash.
 * The kind (step, landing, skid, climb, ledge, balance, wade, gnaw, squeeze) shapes the length and the body of it. Each
 * variant (`_a`, `_b`, `_c`) is its own seeded take. Mono at 32 kHz, 50 to 260 ms, made once per timbre, kind and variant
 * and kept (about 60 buffers, under 1.2 MB in all).
 *
 * P3-048 (Anmol: the steps were high pitched and grated after 10 to 20 s of running): every contact starts on a 2 ms
 * raised cosine (6 ms for a rustle), so no click; every band sits under about 2 kHz; the finished take goes through a
 * three stage low pass (2.0, 2.2 or 2.4 kHz by variant) and a 70 Hz high pass. Measured in `placeholders.test.ts`: every
 * take's spectral centroid is under 1.5 kHz and under 2 percent of its energy is above 4 kHz.
 */
export type FoleyTimbre = 'tile' | 'metal' | 'wood' | 'scratch' | 'gravel' | 'cloth' | 'cardboard' | 'paper' | 'splash';
export type FoleyKind = 'step' | 'land' | 'roll' | 'skid' | 'climb' | 'grab' | 'pullup' | 'balance' | 'wade' | 'gnaw' | 'rustle';

export const FOLEY_RATE = 32000;

export interface FoleySpec {
  kind: FoleyKind;
  timbre: FoleyTimbre;
  wet: boolean;
  /** 0, 1, 2 for the variants a, b, c (0 for an id without one). */
  variant: number;
}

/** The timbre of a foley surface (`tile_wet` is tile plus a squelch). */
export function foleyTimbre(surface: string | undefined): FoleyTimbre {
  switch ((surface ?? 'tile').replace(/_wet$/, '')) {
    case 'metal':
      return 'metal';
    case 'wood':
      return 'wood';
    case 'concrete':
      return 'scratch';
    case 'gravel':
      return 'gravel';
    case 'cloth':
      return 'cloth';
    case 'cardboard':
      return 'cardboard';
    case 'paper':
      return 'paper';
    case 'water':
      return 'splash';
    default:
      return 'tile';
  }
}

const FAMILY_TIMBRE: Record<string, FoleyTimbre> = { solid: 'tile', metal: 'metal', soft: 'cloth', water: 'splash', wood: 'wood', cloth: 'cloth' };

/**
 * What a foley id sounds like. The surface (the event's `surface`) wins where the id does not name one (a roll, a hard
 * landing, a balance line); otherwise the id's own family or surface does.
 */
export function foleySpec(id: string, surface?: string): FoleySpec {
  const vm = /_([abc])$/.exec(id);
  const variant = vm ? 'abc'.indexOf(vm[1] as string) : 0;
  const bare = vm ? id.slice(0, -2) : id;
  const wet = /_wet$/.test(bare) || /_wet$/.test(surface ?? '');
  const fromSurface = foleyTimbre(surface);
  let m: RegExpExecArray | null;
  if ((m = /^sfx_rat_step_([a-z]+)(_wet)?$/.exec(bare))) return { kind: 'step', timbre: foleyTimbre(m[1]), wet: !!m[2], variant };
  if ((m = /^sfx_rat_land_(solid|metal|soft|water)$/.exec(bare))) return { kind: 'land', timbre: surface ? fromSurface : (FAMILY_TIMBRE[m[1] as string] as FoleyTimbre), wet, variant };
  if (bare === 'sfx_rat_land_roll') return { kind: 'roll', timbre: fromSurface, wet, variant };
  if (bare === 'sfx_rat_land_hard' || bare === 'sfx_rat_land') return { kind: 'land', timbre: fromSurface, wet, variant };
  if ((m = /^sfx_rat_skid_(solid|metal|soft)$/.exec(bare))) return { kind: 'skid', timbre: surface ? fromSurface : (FAMILY_TIMBRE[m[1] as string] as FoleyTimbre), wet, variant };
  if ((m = /^sfx_rat_climb_(metal|wood|cloth)$/.exec(bare))) return { kind: 'climb', timbre: FAMILY_TIMBRE[m[1] as string] as FoleyTimbre, wet: false, variant };
  if (bare === 'sfx_rat_ledge_grab') return { kind: 'grab', timbre: surface ? fromSurface : 'scratch', wet: false, variant };
  if (bare === 'sfx_rat_ledge_pullup') return { kind: 'pullup', timbre: surface ? fromSurface : 'scratch', wet: false, variant };
  if (bare === 'sfx_rat_balance') return { kind: 'balance', timbre: surface ? fromSurface : 'metal', wet: false, variant };
  if (bare === 'sfx_rat_wade_water') return { kind: 'wade', timbre: 'splash', wet: true, variant };
  if (bare === 'sfx_rat_gnaw_bite') return { kind: 'gnaw', timbre: 'wood', wet: false, variant };
  // P6-051: the chew sets: a fibrous tug, a metal grind, a chip ripped off.
  if (bare === 'sfx_rat_gnaw_tug') return { kind: 'gnaw', timbre: 'cloth', wet: false, variant };
  if (bare === 'sfx_rat_gnaw_grind') return { kind: 'gnaw', timbre: 'metal', wet: false, variant };
  if (bare === 'sfx_rat_gnaw_rip') return { kind: 'gnaw', timbre: 'cardboard', wet: false, variant };
  return { kind: 'rustle', timbre: 'cloth', wet: false, variant };
}

/**
 * Peak level of each take by timbre (cloth is quiet), before the event gain and the foley mix level (`FOLEY_MIX` in
 * `foley.ts`, where P3-048 took the level down).
 */
export const TIMBRE_LEVEL: Record<FoleyTimbre, number> = { tile: 0.5, metal: 0.5, wood: 0.45, scratch: 0.4, gravel: 0.42, cloth: 0.3, cardboard: 0.36, paper: 0.34, splash: 0.45 };

/** A raised cosine onset over `n` samples (0 at k = 0, 1 from k = n). */
const onset = (k: number, n: number): number => (k >= n ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * k) / n));

/** Adds a decaying sine (Hz, amplitude, tau s) at `at` s, starting on a soft onset (`atk` s). */
function addRing(x: Float32Array, at: number, hz: number, amp: number, tau: number, rate: number, glide = 0, atk = 0.002): void {
  const i0 = Math.round(at * rate);
  const na = Math.max(1, Math.round(atk * rate));
  let ph = 0;
  for (let k = 0; i0 + k < x.length; k++) {
    const t = k / rate;
    const env = Math.exp(-t / tau);
    if (env < 1e-4) break;
    ph += (2 * Math.PI * hz * (1 + glide * Math.min(1, t / (tau * 3)))) / rate;
    x[i0 + k] = (x[i0 + k] as number) + amp * env * Math.sin(ph) * onset(k, na);
  }
}

/**
 * Adds a burst of filtered noise at `at` s: decay tau s, band between `hp` and `lp` Hz (one-pole stages: 2 each, `soft`
 * 4 low-pass stages). It starts on a raised cosine of 2 ms (`soft` 6 ms, a muffled rustle), never a click.
 */
function addNoise(x: Float32Array, at: number, amp: number, tau: number, hp: number, lp: number, rate: number, r: () => number, len = tau * 6, soft = false): void {
  const n = Math.min(x.length - Math.round(at * rate), Math.round(len * rate));
  if (n <= 0) return;
  const b = white(n, r);
  if (hp > 0) {
    highPass(b, hp, rate);
    highPass(b, hp, rate);
  }
  if (lp > 0) for (let k = 0; k < (soft ? 4 : 2); k++) lowPass(b, lp, rate);
  const i0 = Math.round(at * rate);
  const att = Math.max(1, Math.round((soft ? 0.006 : 0.002) * rate));
  for (let k = 0; k < n; k++) x[i0 + k] = (x[i0 + k] as number) + amp * (b[k] as number) * onset(k, att) * Math.exp(-k / rate / tau);
}

/** One contact of a timbre at `at` s (a claw tap, a knock, a scrape grain); `s` scales it (0..1), `p` the pitch. */
function contact(x: Float32Array, timbre: FoleyTimbre, at: number, s: number, p: number, rate: number, r: () => number): void {
  switch (timbre) {
    case 'tile':
      addNoise(x, at, 0.8 * s, 0.0022, 220, 1400, rate, r);
      addRing(x, at, 900 * p, 0.2 * s, 0.006, rate);
      break;
    case 'metal':
      // A dull tap on a pipe or a grate: a soft knock and a short hollow ring (about 1.2 kHz, gone in 40 ms).
      addNoise(x, at, 0.55 * s, 0.002, 300, 2200, rate, r);
      addRing(x, at, 1100 * p, 0.32 * s, 0.011, rate);
      addRing(x, at, 1650 * p, 0.1 * s, 0.006, rate);
      break;
    case 'wood':
      addNoise(x, at, 0.5 * s, 0.0028, 120, 1100, rate, r);
      addRing(x, at, 430 * p, 0.5 * s, 0.012, rate);
      addRing(x, at, 900 * p, 0.18 * s, 0.007, rate);
      break;
    case 'scratch':
      addNoise(x, at, 0.7 * s, 0.006, 260, 1300, rate, r, 0.03);
      break;
    case 'gravel':
      for (let g = 0; g < 4; g++) addNoise(x, at + g * (0.004 + r() * 0.006), (0.5 + r() * 0.4) * s, 0.0025, 240, 1400, rate, r, 0.012);
      break;
    case 'cloth':
      addNoise(x, at, 0.7 * s, 0.018, 90, 420, rate, r, 0.07, true);
      break;
    case 'cardboard':
      addNoise(x, at, 0.6 * s, 0.012, 220, 1300, rate, r, 0.05, true);
      addNoise(x, at + 0.004, 0.2 * s, 0.0025, 700, 2000, rate, r, 0.012);
      break;
    case 'paper':
      addNoise(x, at, 0.55 * s, 0.01, 250, 1200, rate, r, 0.045);
      break;
    case 'splash':
      addNoise(x, at, 0.6 * s, 0.02, 280, 1800, rate, r, 0.09);
      addRing(x, at + 0.01, 560 * p, 0.25 * s, 0.03, rate, 0.9);
      addRing(x, at + 0.03, 900 * p, 0.12 * s, 0.02, rate, 0.7);
      break;
  }
}

const FOLEY_SEC: Record<FoleyKind, number> = { step: 0.09, balance: 0.07, land: 0.2, roll: 0.26, skid: 0.24, climb: 0.18, grab: 0.16, pullup: 0.26, wade: 0.2, gnaw: 0.1, rustle: 0.2 };

/** P3-048: the take's final low pass (three one-pole stages) by variant, and its high pass (no rumble, no DC). */
export const FOLEY_TAKE_LP: readonly number[] = [2000, 2200, 2400];
const FOLEY_TAKE_HP = 70;

/** Synthesizes one foley take (mono, `FOLEY_RATE`), peak at the timbre's level. Pure and deterministic per spec. */
export function synthFoley(spec: FoleySpec, rate = FOLEY_RATE): Float32Array {
  const r = rng(hashId(`foley:${spec.kind}:${spec.timbre}:${spec.wet ? 1 : 0}:${spec.variant}`));
  const x = new Float32Array(Math.round(FOLEY_SEC[spec.kind] * rate));
  const p = 1 + (spec.variant - 1) * 0.045 + (r() - 0.5) * 0.02;
  const t = spec.timbre;
  switch (spec.kind) {
    case 'step':
      contact(x, t, 0.002, 1, p, rate, r);
      // A second claw a few ms behind the first (four toes do not land at once).
      contact(x, t, 0.008 + r() * 0.006, 0.35, p * 1.04, rate, r);
      break;
    case 'balance':
      contact(x, t, 0.002, 0.7, p, rate, r);
      break;
    case 'land':
    case 'roll':
      // The body's thump under the floor's own sound, then (a roll) a patter of paws.
      addRing(x, 0.002, 95 * p, 0.7, 0.04, rate, -0.3, 0.003);
      addNoise(x, 0.002, 0.35, 0.015, 60, 600, rate, r, 0.08);
      contact(x, t, 0.004, 1, p * 0.94, rate, r);
      contact(x, t, 0.02, 0.5, p, rate, r);
      if (spec.kind === 'roll') for (let k = 0; k < 4; k++) contact(x, t, 0.07 + k * 0.035, 0.4, p, rate, r);
      break;
    case 'skid':
      // A drag: grains of the surface over 0.2 s, fading out (on metal and tile a faint low ring under it).
      for (let k = 0; k < 14; k++) contact(x, t === 'metal' || t === 'tile' ? 'scratch' : t, 0.004 + k * 0.014, 0.9 * (1 - k / 15), p, rate, r);
      if (t === 'metal') addRing(x, 0.004, 1050 * p, 0.1, 0.06, rate, 0, 0.004);
      if (t === 'tile') addRing(x, 0.004, 900 * p, 0.08, 0.04, rate, 0, 0.004);
      break;
    case 'climb':
      // A scrabble: three or four claw hits on the thing climbed.
      for (let k = 0; k < 4; k++) contact(x, t, 0.004 + k * (0.03 + r() * 0.012), k === 0 ? 1 : 0.6, p * (1 + (r() - 0.5) * 0.06), rate, r);
      break;
    case 'grab':
      contact(x, t, 0.003, 1, p, rate, r);
      contact(x, t, 0.025, 0.7, p, rate, r);
      contact(x, 'cloth', 0.03, 0.5, p, rate, r);
      break;
    case 'pullup':
      for (let k = 0; k < 4; k++) contact(x, t, 0.004 + k * 0.045, 0.8, p, rate, r);
      contact(x, 'cloth', 0.05, 0.8, p, rate, r);
      break;
    case 'wade':
      contact(x, 'splash', 0.002, 1, p, rate, r);
      contact(x, 'splash', 0.05, 0.5, p * 1.2, rate, r);
      break;
    case 'gnaw':
      // A rasp: incisors scraping in short bursts, low and dry. P6-051: a tug drags soft and low, a grind rings thin and
      // quick, a rip is one torn burst.
      if (t === 'cloth') {
        addNoise(x, 0.004, 0.8, 0.03, 220, 1100, rate, r, 0.06, true);
        addNoise(x, 0.05, 0.4, 0.01, 300, 900, rate, r, 0.02);
      } else if (t === 'metal') {
        for (let k = 0; k < 5; k++) addNoise(x, 0.004 + k * 0.012, 0.55, 0.005, 550, 1350, rate, r, 0.008);
        addRing(x, 0.005, 800 * p, 0.08, 0.012, rate);
      } else if (t === 'cardboard') {
        addNoise(x, 0.004, 0.9, 0.012, 500, 2300, rate, r, 0.05, true);
        addRing(x, 0.003, 500 * p, 0.12, 0.012, rate);
      } else {
        for (let k = 0; k < 4; k++) addNoise(x, 0.003 + k * 0.02, 0.7, 0.004, 450, 1700, rate, r, 0.015);
        addRing(x, 0.003, 700 * p, 0.15, 0.01, rate);
      }
      break;
    case 'rustle':
      addNoise(x, 0.005, 0.8, 0.05, 150, 900, rate, r, 0.19, true);
      addNoise(x, 0.04, 0.3, 0.02, 450, 1800, rate, r, 0.1);
      break;
  }
  // The wet squelch of a wet floor: a soft low splash under the step.
  if (spec.wet && spec.kind !== 'wade' && t !== 'splash') {
    addNoise(x, 0.004, 0.25, 0.012, 250, 1300, rate, r, 0.05);
    addRing(x, 0.01, 700 * p, 0.08, 0.015, rate, 0.6);
  }
  // P3-048: take the highs off the whole take, and the rumble under it.
  const lp = FOLEY_TAKE_LP[spec.variant % FOLEY_TAKE_LP.length] as number;
  for (let k = 0; k < 3; k++) lowPass(x, lp, rate);
  highPass(x, FOLEY_TAKE_HP, rate);
  // Fade the last 4 ms so the take ends clean, then set the peak.
  const f = Math.round(0.004 * rate);
  for (let k = 0; k < f; k++) x[x.length - 1 - k] = (x[x.length - 1 - k] as number) * (k / f);
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i] as number));
  const want = TIMBRE_LEVEL[t] * (spec.kind === 'balance' ? 0.8 : 1);
  if (peak > 0) for (let i = 0; i < x.length; i++) x[i] = ((x[i] as number) / peak) * want;
  return x;
}

const foleyTakes = new Map<string, Float32Array>();
const foleyKey = (s: FoleySpec): string => `${s.kind}|${s.timbre}|${s.wet ? 1 : 0}|${s.variant}`;

/** The foley take of an id and surface, made on first use and kept. */
export function foleyTake(id: string, surface?: string): Float32Array {
  const spec = foleySpec(id, surface);
  const key = foleyKey(spec);
  let d = foleyTakes.get(key);
  if (!d) {
    d = synthFoley(spec);
    foleyTakes.set(key, d);
  }
  return d;
}

const foleyBuffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
/** The take key of an id and surface (the regex parse once per pair, not per sound). */
const specKeys = new Map<string, string>();

/** The foley take as an AudioBuffer of a context (made once per take and context). */
export function foleyBuffer(ctx: BaseAudioContext, id: string, surface?: string): AudioBuffer {
  let m = foleyBuffers.get(ctx);
  if (!m) {
    m = new Map();
    foleyBuffers.set(ctx, m);
  }
  const ref = `${id}|${surface ?? ''}`;
  let key = specKeys.get(ref);
  if (key === undefined) {
    key = foleyKey(foleySpec(id, surface));
    specKeys.set(ref, key);
  }
  let b = m.get(key);
  if (!b) {
    const d = foleyTake(id, surface);
    b = ctx.createBuffer(1, d.length, FOLEY_RATE);
    b.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
    m.set(key, b);
  }
  return b;
}
