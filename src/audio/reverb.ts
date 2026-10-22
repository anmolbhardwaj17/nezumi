/**
 * Reverb per space (P2B-013). Each region declares the kind of space it is (`BuiltRegion.reverb`); the audio bus runs one
 * wet bus: every sfx and ambience source sends a share of its signal (`sendFor`) into it, a ConvolverNode with that space's
 * impulse response (IR) makes the room, and its output joins the master bus at the space's wet level.
 *
 * - IRs are procedural (`reverbIr`): shaped noise that decays 60 dB in the space's RT60, darkened over time by a one pole
 *   damping filter, after a pre-delay, with early reflections and the space's own character (the arcade's flutter between
 *   the shop fronts, the alley's slap echo, the pipe's metallic comb). No DC offset, unit energy per channel.
 * - One IR per space and sample rate, made once on first need (the region build hook, off the swap frame) and cached.
 * - The wet bus keeps one ConvolverNode, plus one fading out: a region swap cross-fades over 1.0 s, a connector over
 *   0.6 s (equal power between the two rooms, the level moving in a straight line from the old wet level to the new).
 * - Low quality: one shared short IR for every space and no cross-fade (the wet level jumps with the region).
 *
 * The IR maths and the fade are pure (vitest); `ReverbBus` drives Web Audio nodes from a host and works with no context.
 */
import { r4 } from './probe';

export type ReverbSpace = 'kitchen' | 'vault' | 'arcade' | 'alley' | 'pipe' | 'rooftop' | 'bath';
export const REVERB_SPACES: readonly ReverbSpace[] = ['kitchen', 'vault', 'arcade', 'alley', 'pipe', 'rooftop', 'bath'];
/** The IR of the Low preset, shared by every space. */
export const LOW_SHARED = 'low_shared' as const;
export type IrKind = ReverbSpace | typeof LOW_SHARED;

export const isReverbSpace = (v: unknown): v is ReverbSpace => typeof v === 'string' && (REVERB_SPACES as readonly string[]).includes(v);

export interface SpaceSpec {
  /** Seconds for the diffuse tail to fall 60 dB. */
  rt60: number;
  /** Seconds of silence before the first reflection. */
  preDelay: number;
  /** One pole damping cutoff (Hz) at the start of the tail and at the RT60: high frequencies die first. */
  damp: readonly [number, number];
  /** Seconds the diffuse tail takes to build up. */
  build: number;
  /** Early reflections after the pre-delay: [seconds, level] (level relative to the tail's opening loudness). */
  early: ReadonlyArray<readonly [number, number]>;
  /** A flutter echo: a train of reflections every `period` s that decays with the tail. */
  flutter?: { period: number; level: number };
  /** A slap echo: the whole response again `delay` s later at `level`. */
  slap?: { delay: number; level: number };
  /** A metallic ring: a feedback comb on the tail (`delay` s, `feedback`). */
  comb?: { delay: number; feedback: number };
  /** Level of the wet bus's return into the master (the room's size and hardness). */
  wet: number;
}

/**
 * The five spaces of Chapter 1, the open air rooftop (P4-020) and the tiled bath hall (P4-025). RT60 from the brief's table;
 * the wet levels make the vault the wettest, then the bath hall, the arcade, the pipe, the kitchen, the open alley and the
 * rooftops.
 */
export const SPACES: Record<ReverbSpace, SpaceSpec> = {
  // Small tiled steel room: short, bright, a dense cluster of early tile reflections.
  kitchen: {
    rt60: 0.7,
    preDelay: 0.008,
    damp: [9500, 6500],
    build: 0.012,
    early: [[0, 1.4], [0.0041, 1.0], [0.0087, 0.9], [0.0132, 0.75], [0.0189, 0.6], [0.0262, 0.45]],
    wet: 0.35,
  },
  // The den: a concrete and brick vault, long and dark.
  vault: { rt60: 1.6, preDelay: 0.02, damp: [2600, 1300], build: 0.03, early: [[0, 1.2], [0.011, 0.9], [0.023, 0.75], [0.037, 0.55]], wet: 0.6 },
  // A long covered hall with a glass roof: a flutter between the shop fronts (7.8 m apart).
  arcade: { rt60: 1.3, preDelay: 0.015, damp: [6500, 3400], build: 0.025, early: [[0, 1.1], [0.017, 0.8]], flutter: { period: 0.0455, level: 1.6 }, wet: 0.5 },
  // Narrow and open to the rain: short, with a slap off the tall apartment wall.
  alley: { rt60: 0.5, preDelay: 0.005, damp: [7500, 4800], build: 0.008, early: [[0, 1.2], [0.0175, 0.8]], slap: { delay: 0.085, level: 0.35 }, wet: 0.28 },
  // P4-020: open air over the roofs: the driest space, a parapet's bounce close by and a faint late slap off the taller
  // blocks across the street (about 15 m away), the sky taking the rest.
  rooftop: { rt60: 0.4, preDelay: 0.004, damp: [7000, 4200], build: 0.006, early: [[0, 1.1], [0.006, 0.7]], slap: { delay: 0.09, level: 0.12 }, wet: 0.14 },
  // P4-025: the sento's bath hall: tile and water on every face under a high boarded ceiling (11 by 7 m, 4.6 m up). Long
  // and bright (tile keeps the highs), a dense run of early tile reflections, a faint flutter between the tiled side walls
  // (11 m apart: 64 ms), wet like a hall.
  bath: {
    rt60: 1.5,
    preDelay: 0.011,
    damp: [8800, 4800],
    build: 0.02,
    early: [[0, 1.3], [0.0047, 1.0], [0.0098, 0.85], [0.0151, 0.75], [0.0213, 0.6], [0.0296, 0.5]],
    flutter: { period: 0.064, level: 0.5 },
    wet: 0.55,
  },
  // The connector pipe: metallic ring, short pre-delay.
  pipe: { rt60: 0.9, preDelay: 0.003, damp: [8500, 5200], build: 0.006, early: [[0, 1.3], [0.0012, 1.0], [0.0025, 0.8]], comb: { delay: 0.0019, feedback: 0.55 }, wet: 0.48 },
};

/** Low: one short neutral room for every space. */
export const LOW_SPEC: SpaceSpec = { rt60: 0.6, preDelay: 0.006, damp: [6000, 4000], build: 0.01, early: [[0, 1.1], [0.009, 0.7]], wet: 0.3 };

export const specOf = (kind: IrKind): SpaceSpec => (kind === LOW_SHARED ? LOW_SPEC : SPACES[kind]);

/** The wet return level of a space (0 for none). */
export const wetOf = (space: ReverbSpace | null): number => (space ? SPACES[space].wet : 0);

/** Cross-fade lengths (s) of the wet bus: a region swap and a connector hand over (into or out of a connector). */
export const REVERB_FADE = { region: 1.0, connector: 0.6 } as const;

/** Tail length past the RT60 (the IR runs to about -75 dB, so a Schroeder fit over -5 to -25 dB is not bent by the cut). */
const TAIL_FACTOR = 1.25;
/** Amplitude decay rate for a 60 dB fall in `rt60`: ln(1000). */
const LN1000 = Math.log(1000);
/** An early reflection's level is relative to the tail's RMS times this (a reflection is one sample, the tail many). */
const IMPULSE_SCALE = 14;
/** Samples between updates of the damping filter's coefficient (1.3 ms at 48 kHz: the slide is slow, no steps heard). */
const COEF_STEP = 64;

export interface IrData {
  kind: IrKind;
  sampleRate: number;
  /** One Float32Array per channel (stereo: two decorrelated tails). */
  channels: Float32Array[];
  /** Samples of silence before the first reflection. */
  preSamples: number;
  /** Sample index of each early reflection (after the pre-delay). */
  earlyAt: number[];
  /** RT60 measured on the result (Schroeder, channel 0). */
  rt60: number;
}

/** Deterministic noise (game code never calls Math.random): mulberry32 from a seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * The impulse response of a space at `sampleRate` (stereo). Silent for the pre-delay; then the early reflections and a
 * diffuse tail of filtered noise decaying 60 dB in RT60 (the damping cutoff slides from `damp[0]` to `damp[1]` over the
 * RT60, its loss of level made up so the broadband decay keeps the RT60); the space's flutter, slap or comb on top. The
 * DC is removed along the decay envelope (the pre-delay stays exactly silent) and each channel is scaled to unit energy.
 */
export function reverbIr(kind: IrKind, sampleRate: number): IrData {
  const steps = reverbIrSteps(kind, sampleRate);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * P3-038: `reverbIr` in steps (each channel, the DC and energy pass, the RT60 measure): a build hook runs one step a frame,
 * so the IR (15 ms in one task idle, 60 to 70 ms on a loaded machine) never blocks the trip start in one piece.
 */
export function* reverbIrSteps(kind: IrKind, sampleRate: number): Generator<void, IrData, void> {
  const spec = specOf(kind);
  const sr = sampleRate;
  const pre = Math.round(spec.preDelay * sr);
  const tailN = Math.ceil(spec.rt60 * TAIL_FACTOR * sr);
  const n = pre + tailN;
  const k = LN1000 / spec.rt60;
  const decay = Math.exp(-k / sr);
  const buildN = Math.max(1, Math.round(spec.build * sr));
  const [f0, f1] = spec.damp;
  // The damping cutoff falls geometrically from f0 to f1 over the RT60 (and on, at the same rate).
  const fRatio = Math.pow(f1 / f0, 1 / (spec.rt60 * sr));
  const earlyAt = spec.early.map(([d]) => pre + Math.round(d * sr));
  const channels: Float32Array[] = [];
  const env = new Float32Array(n);
  for (let c = 0; c < 2; c++) {
    const rand = rng(hash(`${kind}:${c}`));
    const x = new Float32Array(n);
    // The diffuse tail.
    // Per sample: the decay times the make up for the damping (a one pole low pass passes power in proportion to its
    // cutoff, so as the cutoff falls the level is raised by sqrt(f0 / fc)); the filter coefficient is updated every
    // `COEF_STEP` samples (an exp per sample cost 3x the whole IR).
    let e = 1;
    const eStep = decay / Math.sqrt(fRatio);
    let y = 0;
    let a = 0;
    for (let i = pre; i < n; i++) {
      const j = i - pre;
      if (j % COEF_STEP === 0) a = Math.exp((-2 * Math.PI * f0 * Math.pow(fRatio, j)) / sr);
      y = (1 - a) * (rand() * 2 - 1) + a * y;
      const w = j < buildN ? (e * j) / buildN : e;
      x[i] = y * w;
      if (c === 0) env[i] = w;
      e *= eStep;
    }
    // The metallic ring: a feedback comb over the tail.
    if (spec.comb) {
      const d = Math.max(1, Math.round(spec.comb.delay * sr));
      const g = spec.comb.feedback;
      for (let i = pre + d; i < n; i++) x[i] = (x[i] as number) + g * (x[i - d] as number);
    }
    // The tail's opening loudness (RMS over its first 20 ms after the build): reflections are scaled to it.
    let s2 = 0;
    const r0 = pre + buildN;
    const r1 = Math.min(n, r0 + Math.round(0.02 * sr));
    for (let i = r0; i < r1; i++) s2 += (x[i] as number) * (x[i] as number);
    const rms = Math.sqrt(s2 / Math.max(1, r1 - r0));
    const imp = (i: number, level: number): void => {
      if (i < pre || i >= n) return;
      // A reflection: a short three sample smear, sign alternating by channel and index (decorrelated stereo).
      const sign = (c + i) % 2 === 0 ? 1 : -1;
      x[i] = (x[i] as number) + sign * level;
      if (i + 1 < n) x[i + 1] = (x[i + 1] as number) - sign * level * 0.35;
      if (i + 2 < n) x[i + 2] = (x[i + 2] as number) + sign * level * 0.1;
    };
    spec.early.forEach(([d, level], idx) => {
      const at = pre + Math.round(d * sr) + (c === 1 && idx > 0 ? 1 : 0);
      imp(at, level * rms * IMPULSE_SCALE * Math.exp((-k * (at - pre)) / sr));
    });
    if (spec.flutter) {
      const step = spec.flutter.period * sr;
      for (let m = 1; pre + m * step < n; m++) {
        const at = pre + Math.round(m * step);
        imp(at, spec.flutter.level * rms * IMPULSE_SCALE * Math.exp((-k * (at - pre)) / sr) * (m % 2 === 0 ? 1 : 0.8));
      }
    }
    if (spec.slap) {
      // The whole response again later (a delayed copy off the far wall), quieter.
      const d = Math.round(spec.slap.delay * sr);
      const g = spec.slap.level;
      for (let i = n - 1; i >= pre + d; i--) x[i] = (x[i] as number) + g * (x[i - d] as number);
    }
    // A short fade over the last 5 percent so the response ends at exactly 0.
    const fadeN = Math.max(1, Math.round(0.05 * tailN));
    for (let i = n - fadeN; i < n; i++) x[i] = (x[i] as number) * (0.5 + 0.5 * Math.cos((Math.PI * (i - (n - fadeN))) / fadeN));
    channels.push(x);
    yield;
  }
  // DC removed along the envelope (x -= k * env with sum zero), so the pre-delay and the end stay at 0; then unit energy.
  let envSum = 0;
  for (let i = pre; i < n; i++) envSum += env[i] as number;
  for (const x of channels) {
    let sum = 0;
    for (let i = pre; i < n; i++) sum += x[i] as number;
    const kdc = envSum > 0 ? sum / envSum : 0;
    let e2 = 0;
    for (let i = pre; i < n; i++) {
      const v = (x[i] as number) - kdc * (env[i] as number);
      x[i] = v;
      e2 += v * v;
    }
    const g = e2 > 0 ? 1 / Math.sqrt(e2) : 1;
    for (let i = pre; i < n; i++) x[i] = (x[i] as number) * g;
  }
  yield;
  return { kind, sampleRate: sr, channels, preSamples: pre, earlyAt, rt60: measureRt60(channels[0] as Float32Array, sr) };
}

/**
 * RT60 of a response (s) from its energy decay: the Schroeder backward integral in dB, a least squares line over -5 to
 * -25 dB (T20), extrapolated to 60 dB. 0 when the response never falls 25 dB.
 */
export function measureRt60(data: ArrayLike<number>, sampleRate: number): number {
  const n = data.length;
  const sch = new Float64Array(n);
  let acc = 0;
  for (let i = n - 1; i >= 0; i--) {
    const v = data[i] as number;
    acc += v * v;
    sch[i] = acc;
  }
  const total = sch[0] as number;
  if (!(total > 0)) return 0;
  const lo = total * Math.pow(10, -5 / 10);
  const hi = total * Math.pow(10, -25 / 10);
  let i0 = -1;
  let i1 = -1;
  for (let i = 0; i < n; i++) {
    const s = sch[i] as number;
    if (i0 < 0 && s <= lo) i0 = i;
    if (s <= hi) {
      i1 = i;
      break;
    }
  }
  if (i0 < 0 || i1 <= i0) return 0;
  // Least squares slope of dB over sample index on [i0, i1].
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let m = 0;
  for (let i = i0; i <= i1; i++) {
    const yv = 10 * Math.log10((sch[i] as number) / total);
    sx += i;
    sy += yv;
    sxx += i * i;
    sxy += i * yv;
    m++;
  }
  const slope = (m * sxy - sx * sy) / (m * sxx - sx * sx);
  if (!(slope < 0)) return 0;
  return -60 / (slope * sampleRate);
}

/** Time (s) the response's Schroeder energy curve takes to fall `db` dB from its start: how long the tail rings. */
export function tailSeconds(data: ArrayLike<number>, sampleRate: number, db = 40): number {
  let total = 0;
  for (let i = 0; i < data.length; i++) total += (data[i] as number) ** 2;
  if (!(total > 0)) return 0;
  const target = total * Math.pow(10, -db / 10);
  let acc = total;
  for (let i = 0; i < data.length; i++) {
    if (acc <= target) return i / sampleRate;
    acc -= (data[i] as number) ** 2;
  }
  return data.length / sampleRate;
}

// ---- Sends ---------------------------------------------------------------------------------------------------------

/** Send levels by kind of source (the share of its signal that goes into the room). */
export const SEND = { step: 0.3, impact: 0.35, voice: 0.15, ambience: 0.1, other: 0.25, none: 0 } as const;

/**
 * The reverb send of a sound id: footsteps 0.3, impacts 0.35 (both in the brief's 0.25 to 0.4), voices and calls 0.15,
 * ambience 0.1, other world sounds 0.25; interface sounds and stingers (not in the room) and music none.
 */
export function sendFor(id: string, channel: 'sfx' | 'ambience' | 'voice' | 'music' = 'sfx'): number {
  if (channel === 'music' || id.startsWith('mus_')) return SEND.none;
  if (channel === 'voice' || id.startsWith('vo_')) return SEND.voice;
  if (channel === 'ambience' || id.startsWith('sfx_amb_') || id.startsWith('amb_')) return SEND.ambience;
  if (/^sfx_(ui_|stinger_)|_stinger$|^sfx_grade_stinger|^sfx_cook_(perfect|miss|beat_tick)/.test(id)) return SEND.none;
  if (/_step_|step_|_claw_/.test(id)) return SEND.step;
  if (/land|knock|clang|slam|snap|drop|break|thud|crash|rip|pounce|lever|gate|roll|bump|wobble|rattle|slide/.test(id)) return SEND.impact;
  if (/squeak|meow|mew|hiss|growl|caw|chirp|purr|whistle|bark|voice/.test(id)) return SEND.voice;
  return SEND.other;
}

// ---- The wet level fade -------------------------------------------------------------------------------------------

/** The wet level over time: a straight line from `from` to `to` over `dur` seconds from `t0` (0: a jump). */
export class WetFade {
  from = 0;
  to = 0;
  t0 = 0;
  dur = 0;

  /** Fade progress 0..1 at `now`. */
  progress(now: number): number {
    if (!(this.dur > 0)) return 1;
    return Math.max(0, Math.min(1, (now - this.t0) / this.dur));
  }

  value(now: number): number {
    return this.from + (this.to - this.from) * this.progress(now);
  }

  /** Starts a fade from wherever the level is now. */
  start(now: number, to: number, dur: number): void {
    this.from = this.value(now);
    this.to = to;
    this.t0 = now;
    this.dur = Math.max(0, dur);
  }
}

// ---- The wet bus (Web Audio) --------------------------------------------------------------------------------------

export interface ReverbHost {
  /** The bus's context (null before the first user gesture: nothing is made, the probe still answers). */
  context(): AudioContext | null;
  /** The master bus input of a context. */
  output(ctx: AudioContext): AudioNode;
  /** Wall seconds (the fades keep their length under any time scale). */
  now(): number;
  /** The Low preset: one shared IR, no cross-fade. */
  low(): boolean;
}

interface Slot {
  kind: IrKind;
  node: ConvolverNode | null;
  gain: GainNode | null;
  /** Updates to wait before making the node (keeps the FFT set up out of the swap frame and the first one after it). */
  wait: number;
  lastGain: number;
}

export interface ReverbProbe {
  /** The region's space ('none' without one). */
  space: string;
  /** The wet return level now (0..1): the straight line between the old and the new space's level during a fade. */
  wet: number;
  /** RT60 (s) of the IR playing (measured on it), 0 with none. */
  decay: number;
  /** The IR in use: the space, `low_shared` (Low) or 'none'. */
  ir: string;
  /** ConvolverNodes alive now, and the most at once since the last `reset`. */
  convolvers: number;
  maxConvolvers: number;
  /** The fade under way (s) and whether it is still running. */
  fadeSec: number;
  fading: boolean;
  quality: 'low' | 'full';
  /** IRs made outside the build hook (at a swap): 0 when every region's IR was ready ahead. */
  lateBuilds: number;
  /** IRs made so far (space at sample rate). */
  cached: string[];
}

/** Updates (frames) between a space change and making its ConvolverNode. */
const NODE_DEFER = 2;

/**
 * The wet bus. `input(ctx)` is where sources send; `setSpace` (each region load) cross-fades to the new room; `update`
 * (each frame) makes the deferred node and drives the two output gains (equal power between the rooms, scaled by the wet
 * level line). At most two ConvolverNodes exist: the current and the one fading out (a third swap drops the oldest).
 */
export class ReverbBus {
  private space: ReverbSpace | null = null;
  private readonly fade = new WetFade();
  private cur: Slot | null = null;
  private out: Slot | null = null;
  private inputNode: { ctx: AudioContext; node: GainNode } | null = null;
  private readonly irs = new Map<string, IrData>();
  private lowMode: boolean | null = null;
  private alive = 0;
  private maxAlive = 0;
  private late = 0;
  /** Debug negative control (P2B-112, `?reverbslow=50`): ms of busy work each time a convolver is made. 0 in play. */
  private debugSlowMs = 0;

  constructor(private readonly host: ReverbHost) {}

  private rate(): number {
    return this.host.context()?.sampleRate ?? 48000;
  }

  /** The IR of `kind` at the context's rate, made now if it is not cached (`late`: outside the build hook). */
  ir(kind: IrKind, late = false, sampleRate = this.rate()): IrData {
    const key = `${kind}@${sampleRate}`;
    let ir = this.irs.get(key);
    if (!ir) {
      ir = reverbIr(kind, sampleRate);
      this.irs.set(key, ir);
      if (late) this.late++;
    }
    return ir;
  }

  /**
   * The region build hook: makes the space's IR ahead (once per space; Low makes the shared one). With `slice` (the hook's
   * next frame) one step of it a frame (P3-038), else now.
   */
  async prepare(space: ReverbSpace | null | undefined, slice?: () => Promise<void>): Promise<void> {
    if (!space) return;
    const kind = this.host.low() ? LOW_SHARED : space;
    if (!slice) {
      this.ir(kind);
      return;
    }
    const sr = this.rate();
    const key = `${kind}@${sr}`;
    if (this.irs.has(key)) return;
    const steps = reverbIrSteps(kind, sr);
    for (;;) {
      const r = steps.next();
      if (r.done) {
        // A late build of the same IR meanwhile (the space was entered first) wins: the same data, already in a node.
        if (!this.irs.has(key)) this.irs.set(key, r.value);
        return;
      }
      await slice();
    }
  }

  /** The send input of a context (sources connect their send gains here); null without Web Audio nodes (tests). */
  input(ctx: AudioContext): AudioNode | null {
    if (this.inputNode?.ctx === ctx) return this.inputNode.node;
    if (typeof ctx.createGain !== 'function' || typeof ctx.createConvolver !== 'function') return null;
    try {
      const node = ctx.createGain();
      node.gain.value = 1;
      if (this.inputNode) {
        // Slots of an older context are gone with it (made again on this one).
        for (const s of [this.cur, this.out]) {
          if (!s) continue;
          s.node = null;
          s.gain = null;
          s.lastGain = -1;
        }
        this.out = null;
        this.alive = 0;
      }
      this.inputNode = { ctx, node };
      return node;
    } catch {
      return null;
    }
  }

  /**
   * The region's space (null: a dry room). Cross-fades over `fadeSec` (0, and always on Low: a jump). The same space
   * again (a checkpoint reload) changes nothing.
   */
  setSpace(space: ReverbSpace | null, fadeSec: number): void {
    const low = this.host.low();
    this.syncMode(low);
    if (space === this.space) return;
    this.space = space;
    const now = this.host.now();
    if (low || !(fadeSec > 0)) {
      this.fade.start(now, wetOf(space), 0);
      if (low) {
        if (space && !this.cur) this.cur = this.newSlot(LOW_SHARED, 0);
        return;
      }
      this.drop(this.out);
      this.out = null;
      this.drop(this.cur);
      this.cur = space ? this.newSlot(space, 0) : null;
      return;
    }
    this.fade.start(now, wetOf(space), fadeSec);
    // A third room while one still fades out: the oldest goes (its level moves to the one leaving now).
    this.drop(this.out);
    this.out = this.cur;
    this.cur = space ? this.newSlot(space, NODE_DEFER) : null;
  }

  private newSlot(kind: IrKind, wait: number): Slot {
    return { kind, node: null, gain: null, wait, lastGain: -1 };
  }

  /** A quality change rebuilds the bus in the new mode (same space, no fade). */
  private syncMode(low: boolean): void {
    if (this.lowMode === low) return;
    const had = this.lowMode !== null;
    this.lowMode = low;
    if (!had) return;
    this.drop(this.out);
    this.out = null;
    this.drop(this.cur);
    this.cur = this.space ? this.newSlot(low ? LOW_SHARED : this.space, 0) : null;
    this.fade.start(this.host.now(), wetOf(this.space), 0);
  }

  /** Stops a slot: its output ramps to 0 over 30 ms and its nodes are freed after. */
  private drop(s: Slot | null): void {
    if (!s?.node || !s.gain) return;
    const ctx = s.gain.context;
    const node = s.node;
    const gain = s.gain;
    s.node = null;
    s.gain = null;
    this.alive = Math.max(0, this.alive - 1);
    try {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.03);
    } catch {
      // A closed context: nothing to ramp.
    }
    setTimeout(() => {
      try {
        this.inputNode?.node.disconnect(node);
      } catch {
        // Already disconnected.
      }
      node.disconnect();
      gain.disconnect();
    }, 120);
  }

  /** Makes a slot's ConvolverNode (normalize off: the IR is unit energy) and its output gain into the master bus. */
  private make(s: Slot): void {
    const ctx = this.host.context();
    if (!ctx) return;
    const input = this.input(ctx);
    if (!input) return;
    if (this.debugSlowMs > 0) {
      const until = performance.now() + this.debugSlowMs;
      while (performance.now() < until) {
        /* busy: the negative control of audio_reverb's audio part check */
      }
    }
    try {
      const ir = this.ir(s.kind, true, ctx.sampleRate);
      const buf = ctx.createBuffer(ir.channels.length, ir.channels[0]?.length ?? 1, ir.sampleRate);
      ir.channels.forEach((ch, i) => buf.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
      const node = ctx.createConvolver();
      node.normalize = false;
      node.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      input.connect(node);
      node.connect(gain);
      gain.connect(this.host.output(ctx));
      s.node = node;
      s.gain = gain;
      this.alive++;
      this.maxAlive = Math.max(this.maxAlive, this.alive);
    } catch {
      // No convolver in this browser: the bus stays dry.
    }
  }

  /** Each frame: the deferred node, the two output gains (equal power by the fade's progress, times the wet level). */
  update(): void {
    const low = this.host.low();
    this.syncMode(low);
    const now = this.host.now();
    const w = this.fade.value(now);
    const p = this.fade.progress(now);
    if (this.out && p >= 1) {
      this.drop(this.out);
      this.out = null;
    }
    const drive = (s: Slot | null, g: number): void => {
      if (!s) return;
      if (!s.node) {
        if (s.wait > 0) {
          s.wait--;
          return;
        }
        this.make(s);
        if (!s.node) return;
      }
      if (Math.abs(g - s.lastGain) < 1e-4 || !s.gain) return;
      s.lastGain = g;
      try {
        s.gain.gain.setTargetAtTime(g, s.gain.context.currentTime, 0.02);
      } catch {
        // A closed context.
      }
    };
    if (low) drive(this.cur, w);
    else {
      drive(this.cur, w * Math.sin((p * Math.PI) / 2));
      drive(this.out, w * Math.cos((p * Math.PI) / 2));
    }
  }

  /** The probe's `reverb` (read only). */
  probe(): ReverbProbe {
    const now = this.host.now();
    const low = this.lowMode ?? this.host.low();
    const kind = this.cur?.kind ?? null;
    const ir = kind ? this.irs.get(`${kind}@${this.rate()}`) : undefined;
    return {
      space: this.space ?? 'none',
      wet: r4(this.fade.value(now)),
      decay: kind ? r4(ir?.rt60 ?? specOf(kind).rt60) : 0,
      ir: kind ?? 'none',
      convolvers: this.alive,
      maxConvolvers: this.maxAlive,
      fadeSec: this.fade.dur,
      fading: this.fade.progress(now) < 1,
      quality: low ? 'low' : 'full',
      lateBuilds: this.late,
      cached: [...this.irs.keys()],
    };
  }

  /** Resets the probe's most-at-once count (scenarios read the footprint over one trip). */
  /** Debug (P2B-112): a busy loop of `ms` in every convolver swap, the negative control; 0 turns it off. */
  setDebugSlowSwap(ms: number): void {
    this.debugSlowMs = Number.isFinite(ms) && ms > 0 ? Math.min(200, ms) : 0;
  }

  resetPeak(): void {
    this.maxAlive = this.alive;
  }
}

/**
 * Offline render check (P2B-013 criterion 3, page side): a click through the IR of `kind` in an OfflineAudioContext.
 * Returns the RT60 and the -40 dB tail length measured on the rendered output.
 */
export async function offlineTail(kind: IrKind, sampleRate = 48000): Promise<{ kind: IrKind; rt60: number; tail40: number; irRt60: number; renderedSec: number }> {
  const Ctor = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
  if (!Ctor) throw new Error('no OfflineAudioContext');
  const ir = reverbIr(kind, sampleRate);
  const irLen = ir.channels[0]?.length ?? 1;
  const lead = Math.round(0.01 * sampleRate);
  const len = lead + irLen + Math.round(0.1 * sampleRate);
  const off = new Ctor(2, len, sampleRate);
  const click = off.createBuffer(1, 32, sampleRate);
  click.getChannelData(0)[0] = 1;
  const src = off.createBufferSource();
  src.buffer = click;
  const buf = off.createBuffer(2, irLen, sampleRate);
  ir.channels.forEach((ch, i) => buf.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
  const conv = off.createConvolver();
  conv.normalize = false;
  conv.buffer = buf;
  src.connect(conv);
  conv.connect(off.destination);
  src.start(lead / sampleRate);
  const out = await off.startRendering();
  const data = out.getChannelData(0).subarray(lead);
  return { kind, rt60: r4(measureRt60(data, sampleRate)), tail40: r4(tailSeconds(data, sampleRate, 40)), irRt60: r4(ir.rt60), renderedSec: r4(out.length / sampleRate) };
}
