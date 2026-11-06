/**
 * Procedural placeholders for ambience one-shots (P2B-018): a distant train pass, thunder, a far bicycle bell, an alley
 * cat's mew, a metal clank in a pipe, a dish clink or clatter, a shutter rattling in the wind, an echoing drip. An
 * ambience one-shot whose file has not been delivered plays its take by id class, never the generic blip. Each take is
 * mono at 22.05 kHz, made once per id (deterministic: seeded by the id, never Math.random), with a short fade at both ends.
 * Pure except `oneShotBuffer`, so vitest covers the synthesis.
 */
import { hashId } from './blip';
import { rng } from './placeholders';

export type OneShotClass = 'train' | 'thunder' | 'bell' | 'mew' | 'clank' | 'clink' | 'clatter' | 'rattle' | 'drip' | 'flutter' | 'skitter' | 'tick' | 'scuff';
export const ONE_SHOT_CLASSES: readonly OneShotClass[] = ['train', 'thunder', 'bell', 'mew', 'clank', 'clink', 'clatter', 'rattle', 'drip', 'flutter', 'skitter', 'tick', 'scuff'];

export const ONE_SHOT_RATE = 22050;

/** Length of each class's take (seconds); the scheduler never plays one id again before its take is over. */
export const ONE_SHOT_SECONDS: Record<OneShotClass, number> = {
  train: 7,
  thunder: 4.5,
  bell: 1.2,
  mew: 0.9,
  clank: 1.1,
  clink: 0.5,
  clatter: 1.3,
  rattle: 1.6,
  drip: 0.7,
  flutter: 0.45,
  skitter: 0.5,
  tick: 0.25,
  scuff: 0.25,
};

/** Keyword rules, first match wins (clatter before clink; a drip anywhere is a drip). */
const RULES: Array<[RegExp, OneShotClass]> = [
  [/train/, 'train'],
  // P6-025: the far horn and the rope's groan: low rolls until their files come.
  [/thunder|horn_far|rope_strain/, 'thunder'],
  [/bell/, 'bell'],
  [/mew|meow/, 'mew'],
  [/clatter/, 'clatter'],
  [/clank/, 'clank'],
  [/clink|dish/, 'clink'],
  [/rattle|shutter/, 'rattle'],
  [/drip|plink|plop/, 'drip'],
  // P2B-028: the small creatures (a moth at a lamp, a cockroach running).
  [/flutter/, 'flutter'],
  [/skitter|scuttle/, 'skitter'],
  // P2B-029: loose clutter the rat brushes (a cap or coin ticking away, a receipt or butt scuffing).
  [/clutter.*tick/, 'tick'],
  // P3-009: steel balls: a box spilling (a burst of clinks), one rolling away (ticks), the plastic box knocked over.
  [/steel_ball_spill/, 'clatter'],
  [/steel_ball_roll/, 'tick'],
  [/ball_box_knock/, 'clank'],
  [/clutter.*(scuff|rustle)/, 'scuff'],
];

/** The one-shot class of an ambience one-shot id, or null (then the bus plays its blip). */
export function oneShotClass(id: string): OneShotClass | null {
  const s = id.toLowerCase();
  for (const [re, cls] of RULES) if (re.test(s)) return cls;
  return null;
}

/** One-pole low pass in place. */
export function lowPass(x: Float32Array, hz: number, rate: number): void {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    y += a * ((x[i] as number) - y);
    x[i] = y;
  }
}

/** One-pole high pass in place. */
export function highPass(x: Float32Array, hz: number, rate: number): void {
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

export function noise(n: number, r: () => number): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = r() * 2 - 1;
  return x;
}

/** Adds a decaying sine (Hz, amplitude, decay seconds) at sample `at`, optionally gliding by `glide` of its pitch. */
export function ring(x: Float32Array, at: number, hz: number, amp: number, tau: number, rate: number, glide = 0): void {
  const len = Math.min(x.length - at, Math.round(tau * 6 * rate));
  let ph = 0;
  const att = Math.max(1, Math.round(0.0015 * rate));
  for (let k = 0; k < len; k++) {
    ph += (2 * Math.PI * hz * (1 + (glide * k) / len)) / rate;
    x[at + k] = (x[at + k] as number) + amp * Math.min(1, k / att) * Math.exp(-k / (tau * rate)) * Math.sin(ph);
  }
}

/** Adds a short noise burst (decay seconds) through a band, at sample `at`. */
export function burst(x: Float32Array, at: number, amp: number, tau: number, lo: number, hi: number, rate: number, r: () => number): void {
  const len = Math.min(x.length - at, Math.round(tau * 6 * rate));
  if (len <= 0) return;
  const b = noise(len, r);
  highPass(b, lo, rate);
  lowPass(b, hi, rate);
  for (let k = 0; k < len; k++) x[at + k] = (x[at + k] as number) + amp * Math.exp(-k / (tau * rate)) * (b[k] as number);
}

/** Scales the peak to `peak` and fades both ends (5 ms in, 40 ms out) so a take never clicks. */
export function finish(x: Float32Array, peak: number, rate: number): Float32Array {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i] as number));
  const k = m > 0 ? peak / m : 0;
  const fin = Math.round(0.005 * rate);
  const fout = Math.round(0.04 * rate);
  for (let i = 0; i < x.length; i++) {
    let g = k;
    if (i < fin) g *= i / fin;
    const left = x.length - 1 - i;
    if (left < fout) g *= left / fout;
    x[i] = (x[i] as number) * g;
  }
  return x;
}

function synthTrain(n: number, rate: number, r: () => number): Float32Array {
  // A train passing a few streets away: a broad noise swell (rails and air) with the wheels' double clack on the joints,
  // peaking a little after the middle.
  const x = noise(n, r);
  lowPass(x, 900, rate);
  lowPass(x, 1400, rate);
  highPass(x, 40, rate);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.1)), 1.6);
    x[i] = (x[i] as number) * env;
  }
  const clack = 0.32 * rate;
  for (let at = Math.round(0.6 * rate); at < n - rate * 0.3; at += Math.round(clack * (0.95 + r() * 0.1))) {
    const u = at / n;
    const a = 0.45 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.1)), 2);
    burst(x, at, a, 0.012, 200, 1600, rate, r);
    burst(x, at + Math.round(0.09 * rate), a * 0.8, 0.012, 200, 1600, rate, r);
  }
  return finish(x, 0.6, rate);
}

function synthThunder(n: number, rate: number, r: () => number): Float32Array {
  // A far roll: low noise with a crack-less onset, a few swells and a long tail.
  const x = noise(n, r);
  lowPass(x, 180, rate);
  lowPass(x, 260, rate);
  highPass(x, 20, rate);
  const swells = [0.05, 0.22, 0.45];
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let env = 0;
    for (const s of swells) {
      const d = t - s * (n / rate);
      if (d > 0) env += Math.min(1, d / 0.25) * Math.exp(-d / 1.2);
    }
    x[i] = (x[i] as number) * env;
  }
  return finish(x, 0.7, rate);
}

function synthBell(n: number, rate: number, r: () => number): Float32Array {
  // A bicycle bell: two quick strikes, a bright inharmonic ring.
  const x = new Float32Array(n);
  const f = 2600 + r() * 300;
  for (const at of [0.01, 0.13]) {
    const s = Math.round(at * rate);
    ring(x, s, f, 0.6, 0.35, rate);
    ring(x, s, f * 2.76, 0.25, 0.15, rate);
    ring(x, s, f * 1.5, 0.15, 0.2, rate);
  }
  return finish(x, 0.5, rate);
}

function synthMew(n: number, rate: number, r: () => number): Float32Array {
  // A cat far off: a nasal tone gliding up and down (about 600 to 900 Hz) with harmonics, a breathy edge.
  const x = new Float32Array(n);
  const f0 = 560 + r() * 120;
  let ph = 0;
  const air = noise(n, r);
  highPass(air, 1500, rate);
  lowPass(air, 4000, rate);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const f = f0 * (1 + 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.3)) - 0.2 * u);
    ph += (2 * Math.PI * f) / rate;
    const env = Math.sin(Math.PI * u) ** 0.7;
    x[i] = env * (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.3 * Math.sin(3 * ph) + 0.12 * (air[i] as number));
  }
  lowPass(x, 2500, rate);
  return finish(x, 0.5, rate);
}

function synthClank(n: number, rate: number, r: () => number): Float32Array {
  // Metal knocking far down a pipe: a dull hit and a ringing pipe (a few inharmonic partials), echoed once.
  const x = new Float32Array(n);
  const f = 180 + r() * 80;
  for (const [at, a] of [[0.005, 1], [0.21, 0.35]] as const) {
    const s = Math.round(at * rate);
    burst(x, s, 0.5 * a, 0.01, 100, 2000, rate, r);
    ring(x, s, f, 0.5 * a, 0.35, rate);
    ring(x, s, f * 2.63, 0.3 * a, 0.22, rate);
    ring(x, s, f * 4.9, 0.15 * a, 0.12, rate);
  }
  lowPass(x, 3000, rate);
  return finish(x, 0.55, rate);
}

function addClink(x: Float32Array, at: number, a: number, rate: number, r: () => number): void {
  const f = 1800 + r() * 1600;
  ring(x, at, f, 0.5 * a, 0.08, rate);
  ring(x, at, f * 2.3, 0.25 * a, 0.04, rate);
  burst(x, at, 0.2 * a, 0.004, 2000, 8000, rate, r);
}

function synthClink(n: number, rate: number, r: () => number): Float32Array {
  // A plate set on a plate: one or two bright short rings.
  const x = new Float32Array(n);
  addClink(x, Math.round(0.005 * rate), 1, rate, r);
  if (r() < 0.6) addClink(x, Math.round((0.08 + r() * 0.08) * rate), 0.5, rate, r);
  return finish(x, 0.45, rate);
}

function synthClatter(n: number, rate: number, r: () => number): Float32Array {
  // Pans and bowls set down overhead: a run of clinks and one low knock.
  const x = new Float32Array(n);
  let at = 0.01;
  for (let k = 0; k < 5 && at < 0.8; k++) {
    addClink(x, Math.round(at * rate), 0.5 + r() * 0.5, rate, r);
    at += 0.07 + r() * 0.15;
  }
  ring(x, Math.round(0.05 * rate), 140 + r() * 60, 0.4, 0.12, rate);
  return finish(x, 0.5, rate);
}

function synthRattle(n: number, rate: number, r: () => number): Float32Array {
  // A steel shutter shaken by a gust: a run of fast metallic knocks swelling and dying away.
  const x = new Float32Array(n);
  let at = 0.01;
  while (at < (n / rate) * 0.8) {
    const u = at / (n / rate);
    const a = Math.sin(Math.PI * Math.min(1, u * 1.25)) * (0.6 + r() * 0.4);
    burst(x, Math.round(at * rate), 0.6 * a, 0.006, 300, 3500, rate, r);
    ring(x, Math.round(at * rate), 420 + r() * 180, 0.2 * a, 0.03, rate);
    at += 0.03 + r() * 0.05;
  }
  return finish(x, 0.5, rate);
}

function synthDrip(n: number, rate: number, r: () => number): Float32Array {
  // One fat drop in a tunnel: a falling plink and its two echoes.
  const x = new Float32Array(n);
  const f = 1100 + r() * 900;
  for (const [at, a] of [[0.005, 1], [0.16, 0.35], [0.33, 0.15]] as const) ring(x, Math.round(at * rate), f, a, 0.03, rate, -0.3);
  return finish(x, 0.45, rate);
}

function synthFlutter(n: number, rate: number, r: () => number): Float32Array {
  // A moth's wings against a lamp: soft papery beats about 30 a second, swelling and fading, with a dry tap on the glass.
  const x = new Float32Array(n);
  const beat = 1 / (26 + r() * 8);
  for (let at = 0.01; at < (n / rate) * 0.9; at += beat * (0.9 + r() * 0.2)) {
    const u = at / (n / rate);
    const a = Math.sin(Math.PI * Math.min(1, u * 1.15)) * (0.6 + r() * 0.4);
    burst(x, Math.round(at * rate), 0.5 * a, 0.004, 700, 4200, rate, r);
  }
  burst(x, Math.round((0.1 + r() * 0.2) * rate), 0.35, 0.002, 2500, 7000, rate, r);
  return finish(x, 0.35, rate);
}

function synthSkitter(n: number, rate: number, r: () => number): Float32Array {
  // A cockroach running on hard floor: a fast patter of tiny dry ticks, quick then dying away.
  const x = new Float32Array(n);
  let at = 0.005;
  while (at < (n / rate) * 0.85) {
    const u = at / (n / rate);
    const a = Math.pow(1 - u, 1.5) * (0.5 + r() * 0.5);
    burst(x, Math.round(at * rate), 0.6 * a, 0.0015, 2200, 9000, rate, r);
    at += 0.012 + r() * 0.014;
  }
  return finish(x, 0.3, rate);
}

function synthTick(n: number, rate: number, r: () => number): Float32Array {
  // A cap or coin knocked over a hard floor: one bright tick, two or three faint ones as it rolls away.
  const x = new Float32Array(n);
  ring(x, Math.round(0.004 * rate), 3800 + r() * 1400, 0.7, 0.012, rate);
  burst(x, Math.round(0.004 * rate), 0.5, 0.002, 2500, 10000, rate, r);
  let at = 0.05 + r() * 0.03;
  for (let k = 0; k < 3 && at < 0.2; k++) {
    ring(x, Math.round(at * rate), 4200 + r() * 1600, 0.25 / (k + 1), 0.008, rate);
    at += 0.035 + r() * 0.04;
  }
  return finish(x, 0.3, rate);
}

function synthScuff(n: number, rate: number, r: () => number): Float32Array {
  // A receipt or butt nudged over a floor: a soft dry paper scuff, a little brighter at its start.
  const x = new Float32Array(n);
  burst(x, Math.round(0.004 * rate), 0.8, 0.03, 1200, 6000, rate, r);
  burst(x, Math.round(0.03 * rate), 0.4, 0.02, 900, 4000, rate, r);
  return finish(x, 0.25, rate);
}

/** Synthesizes the take of a one-shot id (null when it has no class). Pure and deterministic per id. */
export function synthOneShot(id: string, rate = ONE_SHOT_RATE): Float32Array | null {
  const cls = oneShotClass(id);
  if (!cls) return null;
  const r = rng(hashId(id) ^ 0x5bd1e995);
  const n = Math.round(ONE_SHOT_SECONDS[cls] * rate);
  switch (cls) {
    case 'train':
      return synthTrain(n, rate, r);
    case 'thunder':
      return synthThunder(n, rate, r);
    case 'bell':
      return synthBell(n, rate, r);
    case 'mew':
      return synthMew(n, rate, r);
    case 'clank':
      return synthClank(n, rate, r);
    case 'clink':
      return synthClink(n, rate, r);
    case 'clatter':
      return synthClatter(n, rate, r);
    case 'rattle':
      return synthRattle(n, rate, r);
    case 'drip':
      return synthDrip(n, rate, r);
    case 'flutter':
      return synthFlutter(n, rate, r);
    case 'skitter':
      return synthSkitter(n, rate, r);
    case 'tick':
      return synthTick(n, rate, r);
    case 'scuff':
      return synthScuff(n, rate, r);
  }
}

const takes = new Map<string, Float32Array | null>();

/** The take of an id, made on first use and kept. */
export function oneShotTake(id: string): Float32Array | null {
  if (!takes.has(id)) takes.set(id, synthOneShot(id));
  return takes.get(id) ?? null;
}

const buffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

/** The take of an id as an AudioBuffer of a context (null: no class). */
export function oneShotBuffer(ctx: BaseAudioContext, id: string): AudioBuffer | null {
  let m = buffers.get(ctx);
  if (!m) {
    m = new Map();
    buffers.set(ctx, m);
  }
  const have = m.get(id);
  if (have) return have;
  const data = oneShotTake(id);
  if (!data) return null;
  const b = ctx.createBuffer(1, data.length, ONE_SHOT_RATE);
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  m.set(id, b);
  return b;
}
