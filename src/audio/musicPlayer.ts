/**
 * The music director's Web Audio half (P2B-016, P2B-017). Each director voice that is heard gets a looping (or one-shot)
 * AudioBufferSourceNode into its own gain into the music bus: gain = envelope x music x master volume (P7-195: the voice duck is on the bus). A
 * delivered file is fetched and decoded once per id (the mixer's own decode path, like the ambience), else the id's
 * procedural stem (`placeholderMusic.ts`) is rendered in idle slices of at most SLICE_MS; an id with neither is silent.
 * A layer of the bed's epoch starts with its playhead on the bed's bar grid (`syncOffset` from the epoch's start in
 * context time); a new bed starts at bar 1. A buffer that arrives after its voice was dropped (music(A) then music(B)
 * before A loaded) is never started: only voices alive when the buffer is ready play.
 * Stingers are one-shots on the music channel (file or placeholder), no duck on themselves.
 */
import { LIMITER, MusicDirector, ceiling, limiterTrim, syncOffset, trackData, type MusicVoice, type StingerPlay } from './music';
import { MUSIC_RATE, STEM_PIECE, STEM_SPECS, StemJob, STINGER_KINDS, barSeconds, isStemId, renderStinger, stingerKindOf, toBuffer, type StemId, type StingerKind } from './placeholderMusic';

export interface MusicHost {
  context: () => AudioContext | null;
  output: (ctx: AudioContext) => AudioNode;
  urlFor: (id: string) => string | null;
  /** Music channel volume times master volume. */
  volume: () => number;
  /**
   * P7-195: where a stinger goes (the music bus after its voice duck, so a stinger is never ducked). Default `output`. The
   * stems go to `output`, the music bus before its duck: the voice duck is a gain on the bus (`AudioBus.frame`), not on each stem.
   */
  stingerOutput?: (ctx: AudioContext) => AudioNode;
}

/** Time a stem render may take in one idle slice (ms); the clock is read between pieces. */
const SLICE_MS = 2.5;
/**
 * Work units (samples of a note partial) per render piece inside a slice (P2B-114: long notes are split, a full loop
 * drone was one 5 to 15 ms piece), so a slice ends within a piece of SLICE_MS.
 */
const WORK_PER_STEP = STEM_PIECE;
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
  /**
   * P2B-114: render slices since the reset, the median pieces a slice did, the longest slice's pieces, and the longest
   * single piece (ms). A slice stops at the first piece past 2.5 ms, so a long slice that did fewer pieces than the median
   * was waiting, not working.
   */
  slices: number;
  slicePiecesMedian: number;
  longestSlicePieces: number;
  pieceMsMax: number;
  /**
   * P3-043: which piece the longest slice ended on and which piece was the longest (stem id, the piece's index in its
   * stem's render, whether it finished the stem: then its time includes the AudioBuffer copy). `retimePiece` renders the
   * same piece again: the same work, so a short re-time means the long one was the thread kept off the core.
   */
  longestSliceLast: PieceAt | null;
  pieceMaxAt: PieceAt | null;
}

/** P3-043: one stem render piece (see MusicCpu). */
export interface PieceAt {
  id: StemId;
  index: number;
  finished: boolean;
  ms: number;
}

/**
 * P3-043: renders stem `id` up to piece `index` (untimed), then times that one piece (with the AudioBuffer copy when it
 * finishes the stem and `ctx` is given). The render is deterministic, so this is the same work as the piece measured in
 * play. Returns the fastest of `runs` re-times (noise only ever adds time).
 */
export function retimePiece(id: StemId, index: number, ctx?: BaseAudioContext | null, runs = 3): number {
  let best = Infinity;
  for (let r = 0; r < Math.max(1, runs); r++) {
    const job = new StemJob(id);
    for (let i = 0; i < index && !job.done; i++) job.step(WORK_PER_STEP);
    const t0 = clock();
    const done = job.step(WORK_PER_STEP);
    if (done && ctx) toBuffer(ctx, job.samples, MUSIC_RATE);
    best = Math.min(best, clock() - t0);
  }
  return Math.round(best * 100) / 100;
}

export class MusicPlayer {
  private readonly buffers = new Map<string, BufferState>();
  private bufCtx: AudioContext | null = null;
  private readonly entries = new Map<number, Entry>();
  private readonly jobs: Array<{ id: StemId; job: StemJob; pieces: number }> = [];
  private jobTimer = false;
  private stingerBufs: Map<string, AudioBuffer> | null = null;
  /** Context time of the current bed epoch's bar 1 (set when its first source starts). */
  private epochKey: number | null = null;
  private epochCtx: number | null = null;
  private readonly cpu = { frames: 0, syncMs: 0, syncMax: 0, renderMs: 0, renderSliceMax: 0, stems: 0, slices: 0, slicePieces: [] as number[], longest: { ms: 0, pieces: 0, last: null as PieceAt | null }, pieceMax: 0, pieceMaxAt: null as PieceAt | null };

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
    // P7-195: the voice duck is on the music bus (`AudioBus.frame`), not here.
    const vol = this.host.volume();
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
    // P3-022: tracks to have ready before a voice asks (queued after the playing ones; a lookup once queued).
    for (const id of this.director.prefetch) this.buffer(ctx, id);
    const ms = clock() - t0;
    this.cpu.syncMs += ms;
    if (ms > this.cpu.syncMax) this.cpu.syncMax = ms;
  }

  private ensureCtx(ctx: AudioContext): void {
    if (this.bufCtx === ctx) return;
    this.bufCtx = ctx;
    this.buffers.clear();
    this.stingerBufs = null;
    // Stingers are short (at most 4.5 s): made once the context exists, one per idle moment (P2B-114: the four at once
    // were one 5 to 10 ms task).
    const warm = (i: number): void => {
      const k = STINGER_KINDS[i];
      if (k === undefined || this.bufCtx !== ctx) return;
      this.stingerBuffer(ctx, k);
      idle(() => warm(i + 1));
    };
    idle(() => warm(0));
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
    this.jobs.push({ id, job: new StemJob(id), pieces: 0 });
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
      let pieces = 0;
      let last = t0;
      let lastPiece: PieceAt | null = null;
      while (this.jobs.length > 0 && last - t0 < SLICE_MS) {
        const j = this.jobs[0] as { id: StemId; job: StemJob; pieces: number };
        pieces++;
        const index = j.pieces++;
        const finished = j.job.step(WORK_PER_STEP);
        if (finished) {
          this.jobs.shift();
          this.buffers.set(j.id, { state: 'ready', buf: toBuffer(ctx, j.job.samples, MUSIC_RATE), file: false });
          this.cpu.stems++;
        }
        const now = clock();
        lastPiece = { id: j.id, index, finished, ms: now - last };
        if (lastPiece.ms > this.cpu.pieceMax) {
          this.cpu.pieceMax = lastPiece.ms;
          this.cpu.pieceMaxAt = lastPiece;
        }
        last = now;
      }
      const ms = last - t0;
      this.cpu.renderMs += ms;
      this.cpu.slices++;
      // P2B-114: each slice's pieces, so a check can tell a slice the page was kept from (few pieces, long wall time:
      // another page or the GPU process had the core) from a slice that did too much work.
      if (this.cpu.slicePieces.length < 4096) this.cpu.slicePieces.push(pieces);
      if (ms > this.cpu.renderSliceMax) {
        this.cpu.renderSliceMax = ms;
        this.cpu.longest = { ms, pieces, last: lastPiece };
      }
      this.pump(ctx);
    });
  }

  /** A stinger's placeholder buffer, rendered on first use (or by the idle warm up). */
  private stingerBuffer(ctx: AudioContext, k: StingerKind): AudioBuffer {
    if (!this.stingerBufs || this.bufCtx !== ctx) this.stingerBufs = new Map();
    let buf = this.stingerBufs.get(k);
    if (!buf) {
      const t0 = clock();
      buf = toBuffer(ctx, renderStinger(k), MUSIC_RATE);
      this.cpu.renderMs += clock() - t0;
      this.stingerBufs.set(k, buf);
    }
    return buf;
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
      src.connect(g).connect((this.host.stingerOutput ?? this.host.output)(ctx));
      src.start();
    };
    const url = this.host.urlFor(s.id);
    const b = url ? this.buffer(ctx, s.id) : null;
    if (b && b.state === 'ready') play(b.buf);
    else {
      const kind = stingerKindOf(s.id) ?? s.kind;
      play(this.stingerBuffer(ctx, kind));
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
      slices: this.cpu.slices,
      slicePiecesMedian: medianOf(this.cpu.slicePieces),
      longestSlicePieces: this.cpu.longest.pieces,
      pieceMsMax: Math.round(this.cpu.pieceMax * 100) / 100,
      longestSliceLast: roundPiece(this.cpu.longest.last),
      pieceMaxAt: roundPiece(this.cpu.pieceMaxAt),
    };
  }

  resetCpu(): void {
    this.cpu.frames = 0;
    this.cpu.syncMs = 0;
    this.cpu.syncMax = 0;
    this.cpu.renderMs = 0;
    this.cpu.renderSliceMax = 0;
    this.cpu.slices = 0;
    this.cpu.slicePieces = [];
    this.cpu.longest = { ms: 0, pieces: 0, last: null };
    this.cpu.pieceMax = 0;
    this.cpu.pieceMaxAt = null;
  }

  /** P3-043: `retimePiece` on this player's context (debug, audio_music_audible). */
  retimePiece(id: StemId, index: number): number {
    return retimePiece(id, index, this.bufCtx);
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

function medianOf(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
}

const roundPiece = (p: PieceAt | null): PieceAt | null => (p ? { ...p, ms: Math.round(p.ms * 100) / 100 } : null);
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
