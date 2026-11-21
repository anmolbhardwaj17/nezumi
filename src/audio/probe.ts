/**
 * The audio probe's pure parts (P2B-011): the event log ring, the master meter maths and the pan of a positioned sound.
 * `AudioBus` owns the live state and `debug.audio(cmd)` reads it (VERIFY.md "Debug API contract", `audio`). Nothing here
 * touches Web Audio, so vitest covers it.
 */
import type { Vec3Tuple } from '../core/events';
import type { OcclusionStats } from './occlusion';
import type { ReverbProbe } from './reverb';

/** The lowest level the meter reports: silence (and a meter with no samples yet) reads this, never -Infinity. */
export const FLOOR_DB = -120;

/** dBFS of a linear amplitude (1 is full scale), floored at `FLOOR_DB`. */
export function toDbfs(amp: number): number {
  if (!(amp > 0)) return FLOOR_DB;
  return Math.max(FLOOR_DB, 20 * Math.log10(amp));
}

/** A fixed size ring of events: `push` drops the oldest past the capacity (and counts it), `drain` returns and clears. */
export class EventRing<T> {
  private readonly items: T[] = [];
  /** Events pushed out by the capacity since the last drain. */
  dropped = 0;

  constructor(readonly capacity = 2000) {}

  push(e: T): void {
    this.items.push(e);
    if (this.items.length > this.capacity) {
      this.items.shift();
      this.dropped++;
    }
  }

  get size(): number {
    return this.items.length;
  }

  /** Every event since the last drain, oldest first; the ring is empty afterwards. */
  drain(): { events: T[]; dropped: number } {
    const out = { events: this.items.splice(0, this.items.length), dropped: this.dropped };
    this.dropped = 0;
    return out;
  }
}

/** One block of master bus samples the meter has seen: its end time (context seconds), sum of squares, count and peak. */
interface MeterChunk {
  t: number;
  sumSq: number;
  n: number;
  peak: number;
}

export interface MeterReading {
  /** RMS over the window, dBFS (floor -120). */
  rmsDb: number;
  /** Highest absolute sample over the window, dBFS (floor -120). */
  peakDb: number;
  /** Seconds of audio the reading covers (up to the window; less right after the context started). */
  sec: number;
  /** Samples in the reading. */
  samples: number;
}

/**
 * Rolling RMS and peak over the last `windowSec` of the master bus. The bus polls an AnalyserNode and adds only the
 * samples that are new since the previous poll (`newSamples`), so overlapping analyser frames are never counted twice.
 */
export class MeterWindow {
  private readonly chunks: MeterChunk[] = [];

  constructor(readonly windowSec = 1) {}

  /** Adds the last `count` samples of `data` (the newest), ending at context time `t`. */
  add(data: ArrayLike<number>, count: number, t: number): void {
    const n = Math.max(0, Math.min(count, data.length));
    if (n === 0) return;
    let sumSq = 0;
    let peak = 0;
    for (let i = data.length - n; i < data.length; i++) {
      const v = data[i] as number;
      sumSq += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    this.chunks.push({ t, sumSq, n, peak });
    this.prune(t);
  }

  private prune(now: number): void {
    while (this.chunks.length > 0 && (this.chunks[0] as MeterChunk).t <= now - this.windowSec) this.chunks.shift();
  }

  /** The reading over the window that ends at `now` (context seconds); P7-195: `last` reads only the newest `last` seconds of it. */
  read(now: number, sampleRate: number, last = this.windowSec): MeterReading {
    this.prune(now);
    let sumSq = 0;
    let n = 0;
    let peak = 0;
    for (const c of this.chunks) {
      if (c.t <= now - last) continue;
      sumSq += c.sumSq;
      n += c.n;
      if (c.peak > peak) peak = c.peak;
    }
    return { rmsDb: n > 0 ? toDbfs(Math.sqrt(sumSq / n)) : FLOOR_DB, peakDb: toDbfs(peak), sec: sampleRate > 0 ? n / sampleRate : 0, samples: n };
  }

  clear(): void {
    this.chunks.length = 0;
  }
}

/**
 * How many samples of an analyser frame of `frame` samples are new since the last poll: the context time that passed
 * times the rate, at most one frame (a longer gap loses samples, it never counts any twice).
 */
export function newSamples(prevT: number | null, t: number, sampleRate: number, frame: number): number {
  if (prevT === null) return frame;
  return Math.max(0, Math.min(frame, Math.round((t - prevT) * sampleRate)));
}

export interface ListenerPose {
  pos: Vec3Tuple;
  /** Unit vector the listener faces (the camera's view direction). */
  forward: Vec3Tuple;
  up: Vec3Tuple;
}

/** Distance from the listener to `pos` (0 for a sound with no position). */
export function distanceTo(l: ListenerPose, pos: Vec3Tuple | undefined): number {
  if (!pos) return 0;
  return Math.hypot(pos[0] - l.pos[0], pos[1] - l.pos[1], pos[2] - l.pos[2]);
}

/** Stereo pan of a sound at `pos`: -1 hard left, 1 hard right, 0 ahead, behind or on the listener. */
export function panFor(l: ListenerPose, pos: Vec3Tuple | undefined): number {
  if (!pos) return 0;
  const d = [pos[0] - l.pos[0], pos[1] - l.pos[1], pos[2] - l.pos[2]];
  const len = Math.hypot(d[0] as number, d[1] as number, d[2] as number);
  if (len < 1e-6) return 0;
  const [fx, fy, fz] = l.forward;
  const [ux, uy, uz] = l.up;
  // right = forward x up
  const rx = fy * uz - fz * uy;
  const ry = fz * ux - fx * uz;
  const rz = fx * uy - fy * ux;
  const rl = Math.hypot(rx, ry, rz);
  if (rl < 1e-6) return 0;
  const p = ((d[0] as number) * rx + (d[1] as number) * ry + (d[2] as number) * rz) / (len * rl);
  return Math.max(-1, Math.min(1, Math.round(p * 1000) / 1000));
}

/** The context state the probe reports. No context yet (no user gesture) reads `suspended` with `created: false`. */
export type ProbeContextState = 'suspended' | 'running' | 'closed' | 'interrupted';

export interface ProbeLoop {
  id: string;
  /** sfx or ambience (ids that start with `amb_`). */
  channel: 'sfx' | 'ambience';
  gain: number;
  pan: number;
  distance: number;
  /** 0 open air to 1 fully blocked behind walls (P2B-014; the smoothed value it plays with). */
  occlusion: number;
  /** P2B-014: the occlusion low-pass cutoff (Hz, 20000 open) and the gain heard after the occlusion drop (`gain` is before it). */
  cutoff?: number;
  heard?: number;
  /** Reverb send level (P2B-013, `sendFor`). */
  send: number;
  pos: Vec3Tuple | null;
  /** P2B-012 region ambience loops: the loop's key (an id may play at several spots), bed, fade envelope, leaving. */
  key?: string;
  bed?: boolean;
  fade?: number;
  leaving?: boolean;
  region?: string;
  /** P2B-018: base gain x rain x swell (apart from distance and volumes); the rain level of a rain loop (else null). */
  level?: number;
  rain?: number | null;
}

export interface ProbeOneShot {
  id: string;
  /** Sim seconds when it played. */
  t: number;
  /** Final gain after distance, channel and master volume (0 when the volume silenced it). */
  gain: number;
  pos: Vec3Tuple | null;
  surface?: string;
  /** P2B-015: the playback rate (a foley sound's pitch jitter), when it is not 1. */
  rate?: number;
  /** A delivered file (true) or the synthesized blip or foley placeholder (false). */
  file: boolean;
  /** P5-052: the gameplay sound kit class it played (no file), e.g. `chomp`, `crack`. */
  synth?: string;
  /** Below audible after the volumes, so nothing played. */
  skipped?: true;
  /** P2B-014: occlusion tested when it started (positioned one-shots), its low-pass cutoff (Hz); P2B-013: its reverb send. */
  occlusion?: number;
  cutoff?: number;
  send?: number;
}

export interface ProbeState {
  context: {
    state: ProbeContextState;
    created: boolean;
    sampleRate: number | null;
    time: number | null;
    /** The page had a user gesture when the game booted (a player's page: false). */
    gestureAtBoot: boolean;
    /** The context was made after the page's first user gesture (null: no context made yet). */
    afterGesture: boolean | null;
  };
  listener: ListenerPose;
  /** P2B-012: the ambience mixer's region and listener (the camera's position and horizontal view direction). */
  ambience: {
    region: string | null;
    listener: { pos: Vec3Tuple; forward: Vec3Tuple };
    /** P2B-018 (see `audioBus.probeState`). */
    conditions?: { time: string; weather: string; low: boolean; rain: number };
    rain?: { weather: string; target: number; level: number };
    /** P7-355: the rain layers playing, their power sum (trimmed, before the cap and duck), the cap's scale and the voice duck now. */
    rainMix?: { layers: number; sum: number; cap: number; duck: number };
    active?: Array<{ id: string; key: string; inRange: boolean; playing: boolean; level: number }>;
    oneShots?: Array<{ id: string; next: number | null; last: number | null; busyUntil: number; plays: number; skipped: number; min: number; max: number; dur: number }>;
    swells?: Array<{ env: string; start: number; sec: number; peak: number; value: number }>;
    cpu?: { steps: number; msMean: number; msMax: number };
  };
  loops: ProbeLoop[];
  oneShots: ProbeOneShot[];
  /** P5-052: gameplay kit counters: class takes and sfx loop beds started, plays the voice cap dropped, blips, class voices held. */
  kit?: { synth: number; capped: number; blips: number; voices: number };
  /** P2B-013: the wet bus (`ReverbBus.probe`): space, wet level, decay, IR in use, convolvers alive, fade. */
  reverb: ReverbProbe;
  /** P2B-014: the occlusion schedule's rays and CPU cost per frame. */
  occlusion: OcclusionStats;
  /** P2B-016: the music director and player (VERIFY.md "Audio probe"). */
  music: ProbeMusic;
  meter: MeterReading;
  /** P7-195: each mix bus's level (after its trim and duck, before the master limiter) over the last 1 s, its trim (`mixBus.ts`); music and ambience: the voice duck now and the level before it. */
  buses?: Record<'music' | 'sfx' | 'voice' | 'chatter' | 'ambience' | 'reverb', MeterReading & { trim: number; duckDb?: number; preRmsDb?: number; prePeakDb?: number }>;
  muted: boolean;
  /** P7-352: the page-away machine (`awayState.ts`): its phase, what holds it, the master gain now and a held voice file's place. */
  away: { phase: 'active' | 'away' | 'waking'; reasons: string[]; master: number | null; voiceHeld: boolean; voicePos: number | null };
  volumes: Record<'master' | 'music' | 'sfx' | 'voice' | 'chatter' | 'ambience', number>;
  /**
   * P6-001: the procedural chatter. `lines` played, `cut` stopped early, `skipped` at volume 0, `msMax` the worst render of
   * a line, `playing` the one sounding now, `missing` voice ids with no file, `files` voice and sfx files played.
   */
  /** P7-357: the voice clip cache (decoded `ready`, `loading`, `queued`, `evicted` unloaded). */
  voices?: { ready: number; loading: number; queued: number; evicted: number };
  chatter: { lines: number; cut: number; skipped: number; resumed: number; msMax: number; prepared: number; preparedHits: number; playing: { speaker: string; syllables: number; seconds: number; left: number } | null; missing: number; files: number; failed: number };
}

export type AudioLogEvent =
  | { t: number; type: 'sfx:play'; id: string; pos: Vec3Tuple | null; gain: number; surface?: string; rate?: number; synth?: string; skipped?: true; occlusion?: number; cutoff?: number; send?: number }
  | { t: number; type: 'loop:start' | 'loop:stop' | 'ambience:start' | 'ambience:stop'; id: string; pos?: Vec3Tuple | null; gain?: number }
  | { t: number; type: 'music:change'; track: string | null; from: string | null }
  | { t: number; type: 'chatter:start'; speaker: string; line: string | null; emotion: string | null; syllables: number; seconds: number; limit: number; pitch: number; timbre: string; gain: number; skipped?: true }
  | { t: number; type: 'chatter:stop'; speaker: string; left: number }
  | { t: number; type: 'chatter:prepare'; asked: number; made: number; ms: number; context: boolean }
  | { t: number; type: 'chatter:resume'; speaker: string; line: string | null; offset: number }
  /** P7-357: a voice file starts (`ask` is when it was asked for, `ready`: it was decoded then, `line` the line id), stops (`pos` seconds in) or arrives after its line and is dropped. `w` is wall seconds. */
  | { t: number; type: 'voice:start' | 'voice:stop' | 'voice:drop'; id: string; w: number; ask: number; ready: boolean; line?: string; pos?: number | null }
  /** P7-192: a delivered sfx or ambience file started on its mix bus (`loop`: a loop), or would not load or decode and its placeholder plays instead (`fallback`: what played). */
  | { t: number; type: 'file:play'; id: string; bus: string; loop?: true }
  | { t: number; type: 'file:fail'; id: string; bus: string; fallback: string; loop?: true }
  | { t: number; type: 'context'; state: ProbeContextState }
  | { t: number; type: 'away'; phase: 'active' | 'away' | 'waking' }
  /** P2B-026: a one-shot's swell at its peak (the train's rumble at its loudest; `peak` is the exact time, `t` the step). */
  | { t: number; type: 'ambience:peak'; env: string; id: string; peak: number };

/** Rounds a gain or distance for the probe (4 decimals keeps a footstep blip's gain readable). */
export function r4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

/** P2B-016: one music voice as the probe shows it. */
export interface ProbeMusicLayer {
  id: string;
  layer: 'bed' | 'tension' | 'chase' | 'fight';
  /** As it plays: envelope x voice duck x music x master volume. */
  gain: number;
  /** The layer's envelope (0..1) and the target it ramps to. */
  mix: number;
  target: number;
  leaving: boolean;
  source: 'file' | 'placeholder' | 'silent' | 'pending';
  /** A source is playing, and its playhead (seconds into its loop). */
  playing: boolean;
  offset: number | null;
  bar: number;
  loop: boolean;
}

export interface ProbeMusic {
  /** The bed's track (null: none). */
  track: string | null;
  scene: string;
  mood: string;
  chapter: number | null;
  layers: ProbeMusicLayer[];
  /** Context seconds since the bed's bar 1 (null before a source started). */
  elapsed: number | null;
  /** The voice duck now (0 or down to -6 dB) and whether a dialogue line is on. */
  duckDb: number;
  voiceLine: boolean;
  /** The ambience duck under a stinger (0 or down to -3 dB). */
  ambienceDuckDb: number;
  stingers: Array<{ kind: string; id: string; t: number; sec: number }>;
  /**
   * P3-022: the combat state (bus `fight:*` and `chase:*` events): `state` fight, rival_chase or null, the ids on now and
   * the seconds since the last fight or chase ended (null: none yet). A state holds 4 s after its last one ended.
   */
  combat?: { state: 'fight' | 'rival_chase' | null; fights: string[]; chases: string[]; fightEnded: number | null; chaseEnded: number | null };
  /** P4-034: the boss track while a mission's boss state is on (`music:boss`), else null. */
  boss?: string | null;
  /** P6-032: the fight's phase (`boss:phase`, 0 with none) and what it plays (`bossMix`). */
  bossPhase?: number;
  bossMix?: { bed: string; layer: string | null } | null;
  limiter: { threshold: number; ratio: number; trim: number; reduction: number | null };
  cpu: { frames: number; msMean: number; syncMsMean: number; syncMsMax: number; renderMs: number; renderSliceMax: number; stemsRendered: number; slices?: number; slicePiecesMedian?: number; longestSlicePieces?: number; pieceMsMax?: number };
}
