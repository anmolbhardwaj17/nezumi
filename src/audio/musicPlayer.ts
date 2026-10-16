/**
 * The music director's Web Audio half (P2B-016, P2B-017). Each director voice that is heard gets a looping (or one-shot)
 * AudioBufferSourceNode into its own gain into the master bus: gain = envelope x voice duck x music x master volume. A
 * delivered file is fetched and decoded once per id (the mixer's own decode path, like the ambience), else the id's
 * procedural stem (`placeholderMusic.ts`) is rendered in idle slices of at most SLICE_MS; an id with neither is silent.
 * A layer of the bed's epoch starts with its playhead on the bed's bar grid (`syncOffset` from the epoch's start in
 * context time); a new bed starts at bar 1. A buffer that arrives after its voice was dropped (music(A) then music(B)
 * before A loaded) is never started: only voices alive when the buffer is ready play.
 * Stingers are one-shots on the music channel (file or placeholder), no duck on themselves.
 */
import { LIMITER, MusicDirector, ceiling, limiterTrim, syncOffset, trackData, type MusicVoice, type StingerPlay } from './music';
import { MUSIC_RATE, STEM_SPECS, StemJob, STINGER_KINDS, barSeconds, isStemId, renderStinger, stingerKindOf, toBuffer, type StemId } from './placeholderMusic';

export interface MusicHost {
  context: () => AudioContext | null;
  output: (ctx: AudioContext) => AudioNode;
  urlFor: (id: string) => string | null;
  /** Music channel volume times master volume. */
  volume: () => number;
}

/** Time a stem render may take in one idle slice (ms). */
const SLICE_MS = 3;
/** Notes per render step inside a slice (a note is 0.05 to 1.5 ms). */
const NOTES_PER_STEP = 2;
/** Gain smoothing time constant (s) for envelope updates. */
const SMOOTH = 0.03;

type BufferState = { state: 'pending' } | { state: 'ready'; buf: AudioBuffer; file: boolean } | { state: 'none' };

interface Entry {
  key: number;
  id: string;
  src: AudioBufferSourceNode;
  g: GainNode;
  /** Context time it started and the offset it started at. */
  startCtx: number;
  offset: number;
  duration: number;
  loop: boolean;
  file: boolean;
  last: number;
}

export interface MusicCpu {
  frames: number;
  /** Mean ms a frame of the music's own work: the per frame sync plus the stem renders spread over the same frames. */
  msMean: number;
  syncMsMean: number;
  /** The longest single frame's sync (ms). */
  syncMsMax: number;
  /** Stem render ms in all and the longest single slice. */
  renderMs: number;
  renderSliceMax: number;
  stemsRendered: number;
}

export class MusicPlayer {
  private readonly buffers = new Map<string, BufferState>();
  private bufCtx: AudioContext | null = null;
  private readonly entries = new Map<number, Entry>();
  private readonly jobs: Array<{ id: StemId; job: StemJob }> = [];
  private jobTimer = false;
  private stingerBufs: Map<string, AudioBuffer> | null = null;
  /** Context time of the current bed epoch's bar 1 (set when its first source starts). */
  private epochKey: number | null = null;
  private epochCtx: number | null = null;
  private readonly cpu = { frames: 0, syncMs: 0, syncMax: 0, renderMs: 0, renderSliceMax: 0, stems: 0 };

  constructor(
    private readonly director: MusicDirector,
    private readonly host: MusicHost,
  ) {}

  /** Once a frame: makes, retunes and stops the sources so they follow the director. */
  sync(): void {
    const t0 = clock();
    this.cpu.frames++;
    const ctx = this.host.context();
    if (!ctx || typeof ctx.createBufferSource !== 'function') return;
    this.ensureCtx(ctx);
    const now = ctx.currentTime;
    const vol = this.host.volume() * this.director.duckGain();
    const voices = this.director.allVoices();
    const alive = new Set<number>();
    // The epoch is the bed's start (director time): a new bed resets the context time of bar 1.
    const epoch = this.director.epoch;
    if (epoch !== this.epochKey) {
      this.epochKey = epoch;
      this.epochCtx = null;
    }
    for (const v of voices) {
      alive.add(v.key);
      const env = this.director.envelope(v);
      const heard = env > 0.0005 || v.target > 0.0005;
      const b = this.buffer(ctx, v.id);
      let e = this.entries.get(v.key);
      if (!e && heard && !v.leaving && b.state === 'ready') e = this.start(ctx, v, b.buf, b.file, now);
      if (!e) continue;
      const g = env * vol;
      if (Math.abs(g - e.last) > 1e-5) {
        e.g.gain.setTargetAtTime(g, now, SMOOTH);
        e.last = g;
      }
      if (!heard) this.stop(e, now);
    }
    for (const e of this.entries.values()) if (!alive.has(e.key)) this.stop(e, now);
    const ms = clock() - t0;
    this.cpu.syncMs += ms;
    if (ms > this.cpu.syncMax) this.cpu.syncMax = ms;
  }

  private ensureCtx(ctx: AudioContext): void {
    if (this.bufCtx === ctx) return;
    this.bufCtx = ctx;
    this.buffers.clear();
    this.stingerBufs = null;
    // Stingers are short (at most 4.5 s): made in an idle moment once the context exists.
    idle(() => this.stingerBuffers(ctx));
  }

  private start(ctx: AudioContext, v: MusicVoice, buf: AudioBuffer, file: boolean, now: number): Entry | undefined {
    try {
      const data = trackData(v.id, file);
      const loop = data.loop;
      // The first source of an epoch (normally its bed) starts at bar 1 and fixes the grid; every later one (a layer, a
      // layer coming back, a bed whose stem was still rendering) locks its playhead onto that grid.
      if (this.epochCtx === null) this.epochCtx = now;
      const offset = syncOffset(now - this.epochCtx, buf.duration, loop);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = loop;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.host.output(ctx));
      src.start(now, offset);
      const e: Entry = { key: v.key, id: v.id, src, g, startCtx: now, offset, duration: buf.duration, loop, file, last: 0 };
      this.entries.set(v.key, e);
      return e;
    } catch {
      return undefined;
    }
  }

  private stop(e: Entry, now: number): void {
    this.entries.delete(e.key);
    try {
      e.g.gain.setTargetAtTime(0, now, 0.02);
      e.src.stop(now + 0.1);
    } catch {
      // Already stopped.
    }
  }

  /** The buffer of an id: a delivered file (decoded once), else its stem (rendered in idle slices), else none. */
  private buffer(ctx: AudioContext, id: string): BufferState {
    const have = this.buffers.get(id);
    if (have) return have;
    const url = this.host.urlFor(id);
    if (url) {
      const st: BufferState = { state: 'pending' };
      this.buffers.set(id, st);
      void fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .then((buf) => {
          if (this.bufCtx === ctx) this.buffers.set(id, { state: 'ready', buf, file: true });
        })
        .catch(() => {
          // A file that fails falls back to the stem (or silence).
          if (this.bufCtx !== ctx) return;
          this.buffers.delete(id);
          this.queueStem(ctx, id);
        });
      return st;
    }
    return this.queueStem(ctx, id);
  }

  private queueStem(ctx: AudioContext, id: string): BufferState {
    if (!isStemId(id)) {
      const none: BufferState = { state: 'none' };
      this.buffers.set(id, none);
      return none;
    }
    const st: BufferState = { state: 'pending' };
    this.buffers.set(id, st);
    this.jobs.push({ id, job: new StemJob(id) });
    this.pump(ctx);
    return st;
  }

  /** Renders queued stems in idle slices of at most SLICE_MS, one job at a time, in request order. */
  private pump(ctx: AudioContext): void {
    if (this.jobTimer || this.jobs.length === 0) return;
    this.jobTimer = true;
    idle(() => {
      this.jobTimer = false;
      if (this.bufCtx !== ctx) {
        this.jobs.length = 0;
        return;
      }
      const t0 = clock();
      while (this.jobs.length > 0 && clock() - t0 < SLICE_MS) {
        const j = this.jobs[0] as { id: StemId; job: StemJob };
        if (j.job.step(NOTES_PER_STEP)) {
          this.jobs.shift();
          this.buffers.set(j.id, { state: 'ready', buf: toBuffer(ctx, j.job.samples, MUSIC_RATE), file: false });
          this.cpu.stems++;
        }
      }
      const ms = clock() - t0;
      this.cpu.renderMs += ms;
      this.cpu.renderSliceMax = Math.max(this.cpu.renderSliceMax, ms);
      this.pump(ctx);
    });
  }

  private stingerBuffers(ctx: AudioContext): Map<string, AudioBuffer> {
    if (this.stingerBufs && this.bufCtx === ctx) return this.stingerBufs;
    const m = new Map<string, AudioBuffer>();
    for (const k of STINGER_KINDS) {
      const t0 = clock();
      const buf = toBuffer(ctx, renderStinger(k), MUSIC_RATE);
      this.cpu.renderMs += clock() - t0;
      m.set(k, buf);
    }
    this.stingerBufs = m;
    return m;
  }

  /** Plays a stinger now: its delivered file, else its placeholder. Returns false when there is no context. */
  playStinger(s: StingerPlay): boolean {
    const ctx = this.host.context();
    if (!ctx || typeof ctx.createBufferSource !== 'function') return false;
    this.ensureCtx(ctx);
    const vol = this.host.volume();
    if (vol <= 0.0005) return true;
    const play = (buf: AudioBuffer): void => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = vol;
      src.connect(g).connect(this.host.output(ctx));
      src.start();
    };
    const url = this.host.urlFor(s.id);
    const b = url ? this.buffer(ctx, s.id) : null;
    if (b && b.state === 'ready') play(b.buf);
    else {
      const kind = stingerKindOf(s.id) ?? s.kind;
      const buf = this.stingerBuffers(ctx).get(kind);
      if (buf) play(buf);
    }
    return true;
  }

  /** The probe's view of one voice's source: where its playhead is (seconds into its loop) and what it plays. */
  sourceOf(key: number): { offset: number; file: boolean; started: number } | null {
    const e = this.entries.get(key);
    const ctx = this.bufCtx;
    if (!e || !ctx) return null;
    const played = ctx.currentTime - e.startCtx + e.offset;
    return { offset: e.loop ? played % e.duration : Math.min(played, e.duration), file: e.file, started: e.offset };
  }

  /** What an id plays from: a delivered file, its placeholder stem, nothing (silent) or still loading. */
  sourceKind(id: string): 'file' | 'placeholder' | 'silent' | 'pending' {
    const b = this.buffers.get(id);
    if (!b) return this.host.urlFor(id) ? 'pending' : isStemId(id) ? 'pending' : 'silent';
    if (b.state === 'ready') return b.file ? 'file' : 'placeholder';
    return b.state === 'none' ? 'silent' : 'pending';
  }

  /** Context seconds since the bed's bar 1 (null: no bed has started yet). */
  epochElapsed(): number | null {
    const ctx = this.bufCtx;
    return ctx && this.epochCtx !== null ? ctx.currentTime - this.epochCtx : null;
  }

  playing(): number {
    return this.entries.size;
  }

  cpuStats(): MusicCpu {
    const f = Math.max(1, this.cpu.frames);
    const r = (v: number): number => Math.round(v * 10000) / 10000;
    return {
      frames: this.cpu.frames,
      msMean: r((this.cpu.syncMs + this.cpu.renderMs) / f),
      syncMsMean: r(this.cpu.syncMs / f),
      syncMsMax: Math.round(this.cpu.syncMax * 100) / 100,
      renderMs: Math.round(this.cpu.renderMs * 100) / 100,
      renderSliceMax: Math.round(this.cpu.renderSliceMax * 100) / 100,
      stemsRendered: this.cpu.stems,
    };
  }

  resetCpu(): void {
    this.cpu.frames = 0;
    this.cpu.syncMs = 0;
    this.cpu.syncMax = 0;
    this.cpu.renderMs = 0;
    this.cpu.renderSliceMax = 0;
  }
}

/**
 * The master limiter chain (P2B-016): a DynamicsCompressorNode (threshold -3 dB, ratio 12, hard knee), the trim that takes
 * its makeup gain back out, then a soft ceiling (a WaveShaper: the identity under -3 dBFS, a tanh knee above it that
 * never passes `CEILING`), so a transient the compressor's attack lets through still cannot reach -1 dBFS.
 */
export function buildLimiter(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode; limiter: DynamicsCompressorNode } {
  const c = ctx.createDynamicsCompressor();
  c.threshold.value = LIMITER.threshold;
  c.ratio.value = LIMITER.ratio;
  c.knee.value = LIMITER.knee;
  c.attack.value = LIMITER.attack;
  c.release.value = LIMITER.release;
  const trim = ctx.createGain();
  trim.gain.value = limiterTrim();
  c.connect(trim);
  if (typeof ctx.createWaveShaper !== 'function') return { input: c, output: trim, limiter: c };
  const shaper = ctx.createWaveShaper();
  shaper.curve = ceilingCurve();
  shaper.oversample = 'none';
  trim.connect(shaper);
  return { input: c, output: shaper, limiter: c };
}

let curve: Float32Array<ArrayBuffer> | null = null;
function ceilingCurve(): Float32Array<ArrayBuffer> {
  if (curve) return curve;
  const n = 4097;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = ceiling(-1 + (2 * i) / (n - 1));
  curve = c;
  return c;
}

const clock = (): number => (typeof performance !== 'undefined' ? performance.now() : 0);

/** Runs `fn` in an idle moment (requestIdleCallback with a timeout, else a timer). */
function idle(fn: () => void): void {
  const w = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }) : undefined;
  if (w && typeof w.requestIdleCallback === 'function') w.requestIdleCallback(fn, { timeout: 200 });
  else setTimeout(fn, 0);
}

/**
 * Offline render (P2B-016/017 checks, page side): the placeholder stems `ids` (each at its gain, looping from bar 1 for
 * `loops` of the longest) summed in an OfflineAudioContext, once dry and once through the master limiter chain (the same
 * DynamicsCompressor settings and trim as the live master bus). Resolves to the peaks, RMS and mean of both, plus each
 * stem's own loop length in samples at the render rate and whether its second loop repeats its first.
 */
export async function offlineMusicMix(
  ids: readonly string[],
  o: { gains?: readonly number[]; loops?: number; sampleRate?: number } = {},
): Promise<{ seconds: number; rate: number; dry: OfflineLevels; limited: OfflineLevels; stems: Array<{ id: string; loopSamples: number; gridSamples: number; repeatDiff: number }> }> {
  const Ctor = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
  if (!Ctor) throw new Error('no OfflineAudioContext');
  const rate = o.sampleRate ?? 48000;
  const stems = ids.filter(isStemId).map((id) => ({ id, data: new StemJob(id) }));
  for (const s of stems) s.data.step();
  const longest = Math.max(1, ...stems.map((s) => s.data.samples.length / MUSIC_RATE));
  const seconds = longest * (o.loops ?? 1);
  const render = async (limit: boolean): Promise<Float32Array> => {
    const ctx = new Ctor(1, Math.ceil(seconds * rate), rate);
    let out: AudioNode = ctx.destination;
    if (limit) {
      const chain = buildLimiter(ctx);
      chain.output.connect(ctx.destination);
      out = chain.input;
    }
    stems.forEach((s, i) => {
      const src = ctx.createBufferSource();
      src.buffer = toBuffer(ctx, s.data.samples, MUSIC_RATE);
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = o.gains?.[i] ?? 1;
      src.connect(g).connect(out);
      src.start(0);
    });
    const buf = await ctx.startRendering();
    return buf.getChannelData(0);
  };
  const dry = await render(false);
  const limited = await render(true);
  // Each stem alone at the render rate: its loop length against the bar grid, and loop 2 against loop 1.
  const stemInfo = [] as Array<{ id: string; loopSamples: number; gridSamples: number; repeatDiff: number }>;
  for (const s of stems) {
    const spec = STEM_SPECS[s.id];
    const grid = spec.bars * barSeconds(spec) * rate;
    const n = Math.round((s.data.samples.length / MUSIC_RATE) * rate);
    const ctx = new Ctor(1, n * 2, rate);
    const src = ctx.createBufferSource();
    src.buffer = toBuffer(ctx, s.data.samples, MUSIC_RATE);
    src.loop = true;
    src.connect(ctx.destination);
    src.start(0);
    const d = (await ctx.startRendering()).getChannelData(0);
    let diff = 0;
    // Skip the first and last few ms (the resampler's edges).
    const edge = Math.round(0.01 * rate);
    for (let i = edge; i < n - edge; i++) diff = Math.max(diff, Math.abs((d[i + n] as number) - (d[i] as number)));
    stemInfo.push({ id: s.id, loopSamples: n, gridSamples: Math.round(grid * 1000) / 1000, repeatDiff: Math.round(diff * 1e6) / 1e6 });
  }
  return { seconds, rate, dry: levels(dry), limited: levels(limited), stems: stemInfo };
}

export interface OfflineLevels {
  peakDb: number;
  rmsDb: number;
  mean: number;
}

function levels(x: Float32Array): OfflineLevels {
  let peak = 0;
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i] as number;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sum += v;
    sq += v * v;
  }
  const db = (v: number): number => (v > 0 ? Math.round(Math.max(-120, 20 * Math.log10(v)) * 100) / 100 : -120);
  return { peakDb: db(peak), rmsDb: db(Math.sqrt(sq / Math.max(1, x.length))), mean: Math.round((sum / Math.max(1, x.length)) * 1e7) / 1e7 };
}
