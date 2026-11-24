import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import { windRainGainAt } from '../render/wind';
import { AmbienceMixer, bedGain, webAudioBackend, type AmbienceSource } from './ambience';
import { OneShotScheduler, type OneShotDef, type OneShotPlay } from './oneShots';
import { oneShotBuffer, oneShotClass, oneShotTake } from './oneShotSynth';
import { placeholderBuffer, placeholderLoop } from './placeholders';
import { blipFor } from './blip';
import { AwayState, type AwayAction, type AwayContextState, type AwaySource } from './awayState';
import { Sfx_IDS } from '../assets/ids.generated';
import { SFX_LOOP_MIX, SFX_RATE, SFX_SYNTH_MIX, SfxVoiceCap, placeholderRoute, playJitter, sfxClassBuffer, type SfxClass } from './sfxSynth';
import { FOLEY_FILE_CUTOFF, foleyBases, foleyPlayGain, isFoleyId, VARIANTS } from './foley';
import { foleyBuffer } from './placeholders';
import { SURFACES } from '../systems/noise';
import { OPEN, OcclusionTracker, type OcclusionRay, type OcclusionValue } from './occlusion';
import { CHATTER_RATE, chatterLength, planChatter, renderChatter, warmChatter, type ChatterLine } from './chatter';
import { ReverbBus, SEND, sendFor } from './reverb';
import { LIMITER, MUSIC_LAYERS, MusicDirector, SCENE_FADE_IN, bossMix, limiterTrim, trackData, type MusicLayer, type MusicUpdate } from './music';
import { MusicPlayer, buildLimiter } from './musicPlayer';
import { isStemId, stingerKindOf } from './placeholderMusic';
import { noiseWindowSync } from '../systems/noiseWindows';
import { BUS_TRIM, MIX_BUSES, gainDb, type MixBus } from './mixBus';
import {
  EventRing,
  MeterWindow,
  distanceTo,
  newSamples,
  panFor,
  r4,
  type AudioLogEvent,
  type ListenerPose,
  type MeterReading,
  type ProbeContextState,
  type ProbeLoop,
  type ProbeOneShot,
  type ProbeState,
} from './probe';

export type AudioChannel = 'master' | 'music' | 'sfx' | 'voice' | 'chatter' | 'ambience';

/** Minimal slice of a Howl we use, so tests can fake it. */
export interface SoundLike {
  play(id?: number): number | void;
  stop(id?: number): void;
  volume(v?: number): unknown;
  duration(): number;
  loop(v?: boolean): unknown;
  /** P2B-015: playback rate (Howler's `rate`), for a foley file's pitch jitter. */
  rate?(v: number): unknown;
  once(event: string, fn: () => void): unknown;
  unload(): void;
  /** P7-263: Howler's `pause` and `playing`, so a pause holds a voice file where it is (a fake without them is stopped instead). */
  pause?(id?: number): unknown;
  playing?(id?: number): boolean;
  /** P7-357: Howler's `fade(from, to, ms, id)`, for the short fade when a voice is stopped. */
  fade?(from: number, to: number, ms: number, id?: number): unknown;
  /** P7-352: Howler's `seek(id)`: where the play is, in seconds (for the probe). */
  seek?(id?: number): unknown;
}

export interface AudioDeps {
  /** URL of a delivered file, or null when there is none yet (then sfx blip and a voice line chatters). */
  urlFor: (id: string) => string | null;
  /** Creates a sound for a URL that plays into mix bus `opts.bus` (P7-380). Default: Howler for the voice bus, buffers (`fileSound.ts`) for the rest. */
  createSound?: (url: string, opts: { loop: boolean; volume: number; bus: MixBus }) => Promise<SoundLike | null>;
  /** Audio context for blips. Default: a lazily created AudioContext once the user has interacted with the page. */
  context?: () => AudioContext | null;
  /** Sim seconds, for the probe's one-shots and log (P2B-011). Default: wall seconds. */
  now?: () => number;
  /** Polls the master meter (debug pages only, P2B-011). The analyser on the master bus exists either way. */
  meter?: boolean;
  /** P3-048: fetches and decodes a delivered foley file into a buffer of the context. Default: fetch and decodeAudioData. */
  decode?: (ctx: AudioContext, url: string) => Promise<AudioBuffer | null>;
  /** Seconds for the ambience fades (P2B-012). Default: wall seconds, so fades keep their length under any time scale. */
  wallNow?: () => number;
}

/**
 * P7-195: one mix bus of the context: the trim gain (where sources play in), on the ducked buses (music, ambience) the duck
 * gain after it, and on debug pages the meter after the duck (`post`) and, on a ducked bus, before it (`pre`).
 */
interface BusTap {
  analyser: AnalyserNode;
  win: MeterWindow;
  prevT: number | null;
  buf: Float32Array<ArrayBuffer> | null;
}
interface BusNode {
  gain: GainNode;
  duck: GainNode | null;
  post: BusTap | null;
  pre: BusTap | null;
}

/** One loop that is playing, for the probe. */
interface LoopEntry {
  stop: () => void;
  pos: Vec3Tuple | null;
  /** The event's own gain (before distance and volumes). */
  base: number;
  /** The gain it plays at now. */
  gain: number;
  channel: 'sfx' | 'ambience';
  /** P2B-012: a file loop follows distance and volume (set each `update`). */
  refresh?: () => void;
  /** P2B-014: the occlusion it plays with (positional loops), and its reverb send. */
  occ: OcclusionValue;
  send: number;
}

/** P5-052: the gameplay ids whose class takes are made ahead in idle callbacks (fights, the rat, pickups, keypads, throws). */
const SYNTH_PREWARM = /^sfx_(combat_|rat_|takedown_|parry_|shield_|keypad_|coin_|throw_|pellet_|swim_|pup_|kobu_|ui_)/;

/** One-shots the probe keeps (sim seconds). */
const ONE_SHOT_SEC = 5;
const ONE_SHOT_MAX = 400;
/** Analyser frame on the master bus (170 ms at 48 kHz) and how often the debug meter reads it. */
const METER_FRAME = 8192;
const METER_POLL_MS = 50;
/** P7-195: the bus meters' analyser frame (85 ms at 48 kHz, longer than the 50 ms poll, so no sample is lost). */
const BUS_METER_FRAME = 4096;
/** P7-195: the buses with a voice duck gain. */
const DUCKED: ReadonlySet<MixBus> = new Set<MixBus>(['music', 'ambience']);
/** P7-195: a bus meter reading (after the duck), its trim, and on a ducked bus the duck now (dB) and the level before it. */
export type BusReading = MeterReading & { trim: number; duckDb?: number; preRmsDb?: number; prePeakDb?: number };

/** P7-352: the master fades to 0 over this long when the page leaves, and back up over `AWAY_FADE_IN` on return. */
const AWAY_FADE_OUT = 0.2;
const AWAY_FADE_IN = 0.15;

import { VoiceCache } from './voiceCache';
import { createFileSound } from './fileSound';

/** P7-357: a voice that is stopped fades out over this long (s), so a cut never clicks. */
export const VOICE_STOP_FADE = 0.06;

export interface VoiceHandle {
  /** Playing a real file. False for a missing file (silent; subtitles use their estimated time). */
  readonly real: boolean;
  /** Length of the file in seconds once known, null when there is no file. */
  duration: Promise<number | null>;
  /** Stops the file (and drops it if it has not arrived yet: a late clip never plays). `fadeSec` 0 cuts at once. */
  stop(fadeSec?: number): void;
  /** P7-357: the file is decoded and playing starts at once (false: the line is waiting for the network). */
  readonly ready?: boolean;
  /** P7-263: holds a playing file where it is (false when nothing was playing or the file has no pause). */
  pause(): boolean;
  /** P7-263: plays the rest of a file `pause` held. */
  resume(): boolean;
  /** P7-352: a file `pause` is holding now, and where it is (seconds; null when unknown), for the probe. */
  readonly held?: boolean;
  position?(): number | null;
}

/** How one foley sound plays: the occlusion low pass, the reverb send, the pitch jitter and the floor under it. */
interface FoleyPlay {
  cutoff?: number;
  send?: number;
  rate?: number;
  surface?: string;
}

/** P3-048: fetches and decodes a delivered foley file (null on any failure, so the placeholder plays). */
function decodeFile(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  if (typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') return Promise.resolve(null);
  return fetch(url)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then((b) => ctx.decodeAudioData(b))
    .catch(() => null);
}

/** P7-305: how many lines of chatter `prepareChatter` keeps rendered ahead. */
const PREPARED_MAX = 8;

/** P7-305: the fields that make a line's chatter (`planChatter`), so a prepared buffer is only used for the same sound. */
function chatterKey(line: ChatterLine): string {
  return `${line.speaker}|${line.emotion ?? ''}|${line.seconds}|${line.key ?? ''}|${line.text}`;
}

const SILENT_VOICE: VoiceHandle = { real: false, duration: Promise.resolve(null), stop: () => undefined, pause: () => false, resume: () => false };

/** A spoken line for `AudioBus.speak` (P6-001). */
export interface SpokenLine extends ChatterLine {
  /** The line's voice id, which may have no file yet. */
  voice?: string | undefined;
}

/**
 * Game audio. Channels: master, music, sfx, voice, chatter, ambience (0..1 volumes). Ids refer to delivered files in the asset
 * manifest. A missing sfx file plays its placeholder (P5-052: a gameplay class take, `sfxSynth.ts`; foley, ambience takes
 * and stingers have their own; the soft blip only for an id nothing covers), a missing voice file plays nothing, music and ambience
 * with no file are silent. Nothing here ever requests a file that is not in the manifest, so no network error and no
 * console output.
 */
export class AudioBus {
  private readonly volumes: Record<AudioChannel, number> = { master: 0.8, music: 0.6, sfx: 0.9, voice: 1, chatter: 0.7, ambience: 0.7 };
  private ctx: AudioContext | null = null;
  private readonly listener: ListenerPose = { pos: [0, 0, 0], forward: [0, 0, -1], up: [0, 1, 0] };
  private readonly cache = new Map<string, Promise<SoundLike | null>>();
  private readonly loops = new Map<string, LoopEntry>();
  private currentVoice: VoiceHandle | null = null;
  /** P7-357: the voice clips loaded ahead (the mission's and the cutscene's lines) and kept for a while. */
  private readonly voiceCache = new VoiceCache((url) => this.makeSound(url, false, this.volumes.voice * this.volumes.master));
  /** P6-001: the chatter sounding now, and what it has played (`speak`). */
  private chatterNow: { src: AudioBufferSourceNode; gain: GainNode; end: number; start: number; buf: AudioBuffer; line: SpokenLine; speaker: string; syllables: number; seconds: number } | null = null;
  /** P7-154: the chatter a pause cut short, with how far it had played; `resumeChatter` plays the rest. Any other speak or hush drops it. */
  private heldChatter: { line: SpokenLine; buf: AudioBuffer; offset: number; syllables: number; seconds: number } | null = null;
  private readonly chatterStats = { lines: 0, cut: 0, skipped: 0, resumed: 0, msMax: 0, prepared: 0, preparedHits: 0 };
  /** P7-305: chatter rendered ahead (`prepareChatter`, under a cover) by the line's sound key; `startChatter` takes it. */
  private readonly preparedChatter = new Map<string, { buf: AudioBuffer; plan: ReturnType<typeof planChatter> }>();
  /**
   * P2B-016: the music director (scene tracks, stealth layers, ducks, stingers) and its Web Audio player. main.ts feeds
   * the director once a frame (`frame(music)`); `music(id, {layer})` puts a track on a layer by hand.
   */
  readonly musicDirector: MusicDirector;
  private readonly musicPlayer: MusicPlayer;
  /** Counters for tests and the debug overlay. */
  readonly stats = { blips: 0, files: 0, fileFailed: 0, voiceMissing: 0, voiceFailed: 0, foley: 0, ambienceShots: 0, synth: 0, synthCapped: 0 };
  /** P5-052: the gameplay class voices sounding (for the cap's steals) and the cap itself; `synthPlays` numbers the plays (jitter). */
  private readonly synthCap = new SfxVoiceCap();
  private readonly synthVoices = new Map<number, { src: AudioBufferSourceNode; gain: GainNode; end: number }>();
  private synthPlays = 0;
  /**
   * P2B-018: the region's random one-shots (train, bell, thunder...), scheduled on sim time each step; they play on the
   * ambience channel with the camera's distance and pan, like the mixer's loops.
   */
  readonly ambienceShots: OneShotScheduler;
  /** P2B-018: ms of ambience work (mixer and one-shots) in the steps since the last `takeStepMs`, and stats. */
  private stepMs = 0;
  private readonly ambCpu = { steps: 0, ms: 0, max: 0 };
  private prewarmGen = 0;
  // P2B-011 probe: the master bus (input gain, analyser), the event log, recent one-shots and the meter window.
  private master: { ctx: AudioContext; input: AudioNode; gain: GainNode | null; analyser: AnalyserNode | null; limiter: DynamicsCompressorNode | null } | null = null;
  private muted = false;
  private readonly log = new EventRing<AudioLogEvent>(2000);
  private readonly oneShots: ProbeOneShot[] = [];
  private readonly meterWin = new MeterWindow(1);
  private meterBuf: Float32Array<ArrayBuffer> | null = null;
  private meterPrevT: number | null = null;
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  /** P7-195: the mix buses of the context (`busInput`): gain at the trim, the debug analyser and its meter window. */
  private readonly buses = new Map<MixBus, BusNode>();
  private busCtx: AudioContext | null = null;
  /** P2B-013/P2B-014: the Low preset (one shared reverb, loops re-tested every 0.5 s). */
  private low = false;

  /**
   * P2B-011: had the page a user gesture when this module loaded (boot), and when the context was made. The probe reports
   * both so a scenario can show the deferral holds: no gesture at boot, the context only after one. (Playwright's
   * page.evaluate counts as a gesture, so "no context yet" alone cannot be read from a script.)
   */
  private readonly gestureAtBoot = GESTURE_AT_LOAD === true;
  private ctxAfterGesture: boolean | null = null;

  /**
   * P2B-012: the region ambience (positional loops, beds, cross-fades), fed by `setAmbience` on each region load and
   * `update` each step. Its loops are on the ambience channel and in the probe's `loops`.
   */
  readonly ambience: AmbienceMixer;
  /**
   * P2B-013: the wet bus (one ConvolverNode per space, cross-fading on region swaps). Sources send into `reverb.input`;
   * main.ts sets the region's space on each load and the build hook makes its IR ahead.
   */
  readonly reverb: ReverbBus;
  /** P2B-014: occlusion of positioned sounds by the world between the camera and the source (what the player hears only). */
  readonly occlusion: OcclusionTracker;

  constructor(private readonly deps: AudioDeps) {
    const wall = deps.wallNow ?? ((): number => (typeof performance !== 'undefined' ? performance.now() / 1000 : 0));
    this.reverb = new ReverbBus({ context: () => this.getContext(), output: (ctx) => this.output(ctx, 'reverb'), now: wall, low: () => this.low });
    this.occlusion = new OcclusionTracker({ now: wall, low: () => this.low, clock: () => (typeof performance !== 'undefined' ? performance.now() / 1000 : 0) });
    this.ambience = new AmbienceMixer({
      backend: webAudioBackend({ context: () => this.getContext(), output: (ctx) => this.output(ctx, 'ambience'), urlFor: (id) => deps.urlFor(id), send: (ctx) => this.reverb.input(ctx) }),
      // P2B-016: the ambience ducks 3 dB under a stinger.
      volume: () => this.volumes.ambience * this.volumes.master * this.musicDirector.ambienceDuckGain(),
      now: wall,
      log: (e) => this.log.push({ t: this.now(), ...e }),
      occlusion: this.occlusion,
      // P3-008: a noise window's rumble (`window:<zone>`) comes from the region's noise windows.
      envelope: (name) => (name.startsWith('window:') ? (noiseWindowSync.envelope?.(name) ?? 0) : this.ambienceShots.envelope(name)),
      // P2B-027: rain swells and dips with the region's wind gusts (sim time, as the cloth sways).
      gust: (region) => windRainGainAt(region, this.now()),
      // P7-195 (P7-355: the rain layers): every ambience loop ducks under a voice or chatter line.
      voiceDuck: () => this.musicDirector.ambienceVoiceDuckGain(),
    });
    // P2B-026: a swell's peak goes in the log (the arcade's train light sweep peaks on it).
    this.ambienceShots = new OneShotScheduler(
      (p) => this.ambienceShot(p),
      (p) => this.log.push({ t: p.t, type: 'ambience:peak', env: p.env, id: p.id, peak: p.peak }),
    );
    this.musicDirector = new MusicDirector({
      now: wall,
      onTrack: (track, from) => this.log.push({ t: this.now(), type: 'music:change', track, from }),
      onStinger: (st) => void this.musicPlayer.playStinger(st),
    });
    this.musicPlayer = new MusicPlayer(this.musicDirector, {
      context: () => this.getContext(),
      output: (ctx) => this.output(ctx, 'music'),
      stingerOutput: (ctx) => this.musicAfterDuck(ctx),
      urlFor: (id) => deps.urlFor(id),
      volume: () => this.volumes.music * this.volumes.master,
    });
  }

  /** P2B-013/P2B-014: the Low preset (one shared short reverb, no cross-fade; loops re-tested every 0.5 s). */
  setLowQuality(on: boolean): void {
    this.low = on;
  }

  /** P2B-014: the world's sound ray (the region runtime's `soundRay`), or null when no region is loaded. */
  setSoundRay(ray: OcclusionRay | null): void {
    this.occlusion.setRay(ray);
  }

  /**
   * Once per rendered frame (P2B-013, P2B-014): the occlusion schedule (budget, loop re-tests, smoothing) and the wet bus
   * (the deferred convolver, the cross-fade gains).
   */
  frame(music?: MusicUpdate): void {
    this.occlusion.frame();
    this.reverb.update();
    // P2B-016: the director reads the scene and the AI states in view; the player follows it.
    this.musicDirector.update(music);
    this.musicPlayer.sync();
    this.applyBusDucks();
  }

  /**
   * P2B-012: the active region's ambience sources (cross-fades from the loops playing now); P2B-018: and its random
   * one-shots. The placeholders the region needs are made ahead in idle moments (one per idle callback).
   */
  setAmbience(region: string, sources: readonly AmbienceSource[], oneShots: readonly OneShotDef[] = []): void {
    this.ambience.setRegion(region, sources);
    this.ambienceShots.setRegion(region, oneShots);
    this.prewarmAmbience([...new Set(sources.map((s) => s.id))], [...new Set(oneShots.map((o) => o.id))]);
  }

  /** P2B-018: the time of day, weather and quality the region's ambience is judged by (each step). */
  setAmbienceConditions(time: string, weather: string, low: boolean): void {
    this.ambience.setConditions(time, weather, low);
  }

  /**
   * P2B-012: quit to title: every ambience loop stops. P7-380: and every sfx loop a region or a mission started (the drains'
   * flood rush): quitting does not leave the region, so nothing else would stop them.
   */
  stopAmbience(): void {
    this.ambience.stopAll();
    this.ambienceShots.setRegion(null, []);
    this.stopAllLoops();
  }

  /** P7-380: every `sfx:play` loop stops (the same path as a loop `stop`: logged, its occlusion released). Returns the ids. */
  stopAllLoops(): string[] {
    const ids = [...this.loops.keys()];
    for (const id of ids) this.stopLoop(id);
    return ids;
  }

  /**
   * P2B-018: ms of ambience work (the mixer and the one-shot schedule, run in the sim steps) since the last call; main.ts
   * moves it from a frame's `advance` part into its `audio` part.
   */
  takeStepMs(): number {
    const ms = this.stepMs;
    this.stepMs = 0;
    return ms;
  }

  /** P2B-018: a random ambience one-shot: distance (bed curve over its radius) and pan from the camera, the ambience volume. */
  private ambienceShot(p: OneShotPlay): void {
    const cam = this.ambience.listenerPose();
    const d = Math.hypot(p.pos[0] - cam.pos[0], p.pos[1] - cam.pos[1], p.pos[2] - cam.pos[2]);
    const gain = p.gain * bedGain(d, p.radius) * this.volumes.ambience * this.volumes.master * this.musicDirector.ambienceDuckGain();
    const skipped = gain <= 0.0005;
    const occ = skipped ? OPEN : this.occlusion.oneShot(p.pos);
    const send = SEND.ambience;
    this.recordShot(p.id, gain, p.pos, undefined, skipped, occ, send);
    if (skipped) return;
    this.stats.ambienceShots++;
    const heard = gain * occ.gain;
    const url = this.deps.urlFor(p.id);
    if (url) {
      this.stats.files++;
      void this.sound(url, false, heard, 'ambience').then((snd) => {
        if (!snd) {
          // P7-192: a listed file that would not load or decode: its placeholder take plays instead.
          this.fileFailed(p.id, 'ambience', this.playTake(p.id, heard, occ.cutoff, send, p.pos, 'ambience') ? 'take' : (this.blip(p.id, heard, { cutoff: occ.cutoff, send, bus: 'ambience' }), 'blip'));
          return;
        }
        snd.volume(heard);
        snd.play();
        this.filePlayed(p.id, 'ambience');
      });
      return;
    }
    if (!this.playTake(p.id, heard, occ.cutoff, send, p.pos, 'ambience')) this.blip(p.id, heard, { cutoff: occ.cutoff, send, bus: 'ambience' });
  }

  /** P7-192: the probe's record of a delivered file that started on its bus. */
  private filePlayed(id: string, bus: MixBus, loop = false): void {
    this.log.push({ t: this.now(), type: 'file:play', id, bus, ...(loop ? { loop: true as const } : {}) });
  }

  /** P7-192: a delivered file that would not load or decode (cached as failed, so every later play of it takes its placeholder). */
  private fileFailed(id: string, bus: MixBus, fallback: string, loop = false): void {
    this.stats.fileFailed++;
    this.log.push({ t: this.now(), type: 'file:fail', id, bus, fallback, ...(loop ? { loop: true as const } : {}) });
  }

  /**
   * P2B-018 (P2B-025: also the drips' `sfx_drip_*`): a one-shot's placeholder take (`oneShotBuffer`) through the occlusion
   * low-pass, panned from the camera, with its reverb send. False when there is no take or the context cannot play
   * buffers (the caller plays the blip).
   */
  private playTake(id: string, heard: number, cutoff: number, send: number, pos: Vec3Tuple | null | undefined, bus: MixBus = 'sfx'): boolean {
    const ctx = this.getContext();
    if (!ctx) return true;
    const buf = oneShotClass(id) && typeof ctx.createBufferSource === 'function' && typeof ctx.createBuffer === 'function' ? oneShotBuffer(ctx, id) : null;
    if (!buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = Math.min(1.5, heard);
    let head: AudioNode = src;
    if (cutoff < 19000 && typeof ctx.createBiquadFilter === 'function') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = cutoff;
      lp.Q.value = 0.5;
      src.connect(lp);
      head = lp;
    }
    head.connect(g);
    let out: AudioNode = g;
    if (pos && typeof ctx.createStereoPanner === 'function') {
      const cam = this.ambience.listenerPose();
      const pan = ctx.createStereoPanner();
      pan.pan.value = panFor({ pos: cam.pos, forward: cam.forward, up: [0, 1, 0] }, pos);
      g.connect(pan);
      out = pan;
    }
    out.connect(this.output(ctx, bus));
    const sg = this.sharedSend(ctx, send);
    if (sg) g.connect(sg);
    src.start();
    return true;
  }

  /**
   * P3-043: synthesizes a region's placeholder loops and one-shot takes (the samples only, no AudioContext) in its build
   * hook, so the frames after a region load only copy them into buffers. A first placeholder synthesized at a voice start
   * took 3 to 10 ms (17 to 24 ms on a loaded machine) in each of a region's first frames. With `slice` (a connector trip's
   * background build) one take a step; without it (under the loading screen) all now. Ids with a delivered file are skipped.
   */
  async prepareAmbience(loopIds: readonly string[], shotIds: readonly string[], slice?: () => Promise<void>): Promise<void> {
    const work: Array<() => void> = [
      ...[...new Set(loopIds)].filter((id) => this.deps.urlFor(id) === null).map((id) => () => void placeholderLoop(id)),
      ...[...new Set(shotIds)].filter((id) => this.deps.urlFor(id) === null && oneShotClass(id)).map((id) => () => void oneShotTake(id)),
    ];
    for (const w of work) {
      try {
        w();
      } catch {
        return; // the voice start makes it (or the blip) as before; a region load never fails on a sound
      }
      if (slice) await slice();
    }
  }

  /** P2B-018: makes a region's placeholder loops and one-shot takes in idle moments, one per callback. */
  private prewarmAmbience(loopIds: string[], shotIds: string[]): void {
    const gen = ++this.prewarmGen;
    const work: Array<(ctx: AudioContext) => void> = [
      ...loopIds.filter((id) => this.deps.urlFor(id) === null).map((id) => (ctx: AudioContext) => void placeholderBuffer(ctx, id)),
      ...shotIds.filter((id) => this.deps.urlFor(id) === null && oneShotClass(id)).map((id) => (ctx: AudioContext) => void oneShotBuffer(ctx, id)),
    ];
    const idle = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback : undefined;
    const next = (i: number): void => {
      if (gen !== this.prewarmGen || i >= work.length) return;
      const run = (): void => {
        if (gen !== this.prewarmGen) return;
        const ctx = this.getContext();
        if (!ctx || typeof ctx.createBuffer !== 'function') return;
        try {
          (work[i] as (c: AudioContext) => void)(ctx);
        } catch {
          return;
        }
        next(i + 1);
      };
      if (typeof idle === 'function') idle(run, { timeout: 1000 });
      else if (typeof setTimeout === 'function') setTimeout(run, 0);
    };
    next(0);
  }

  /**
   * P2B-012: once per step. The ambience listener is the camera (position and yaw); file loops started by `sfx:play`
   * follow distance and volume like the blip loops do.
   */
  update(camPos?: Vec3Tuple, camForward?: Vec3Tuple): void {
    const t0 = clockMs();
    if (camPos && camForward) {
      this.ambience.setListener(camPos, camForward);
      // P2B-014: occlusion rays start at the camera; sounds at the rat's feet (its own) stay open.
      this.occlusion.setListener(camPos, this.listener.pos);
    }
    // P2B-018: the one-shots first (they set the swell envelopes the mixer reads), on sim time, near the rat.
    this.ambienceShots.setConditions(this.ambience.conditions());
    this.ambienceShots.update(this.now(), camPos ? this.listener.pos : null);
    this.ambience.update();
    for (const [id, e] of this.loops) {
      if (e.pos) e.occ = this.occlusion.track(`sfx:${id}`, e.pos);
      e.refresh?.();
    }
    const ms = clockMs() - t0;
    this.stepMs += ms;
    this.ambCpu.steps++;
    this.ambCpu.ms += ms;
    if (ms > this.ambCpu.max) this.ambCpu.max = ms;
  }

  /** P2B-018: the ambience step CPU (mixer and one-shots) since the last reset. */
  ambienceCpu(reset = false): { steps: number; msMean: number; msMax: number } {
    const out = { steps: this.ambCpu.steps, msMean: r4(this.ambCpu.ms / Math.max(1, this.ambCpu.steps)), msMax: r4(this.ambCpu.max) };
    if (reset) {
      this.ambCpu.steps = 0;
      this.ambCpu.ms = 0;
      this.ambCpu.max = 0;
    }
    return out;
  }

  private now(): number {
    if (this.deps.now) return this.deps.now();
    return typeof performance !== 'undefined' ? performance.now() / 1000 : 0;
  }

  /** Plays the bus's `sfx:play` events. Returns the unsubscribe. */
  attach(bus: EventBus<GameEvents>): () => void {
    this.warmOnGesture();
    const offs = [
      bus.on('sfx:play', (e) => {
        if (e.loop === 'stop') return this.stopLoop(e.id);
        this.sfx(e.id, { pos: e.pos, ...(e.gain !== undefined ? { gain: e.gain } : {}), ...(e.loop === 'start' ? { loop: true } : {}), ...(e.surface ? { surface: e.surface } : {}), ...(e.rate !== undefined ? { rate: e.rate } : {}) });
      }),
      bus.on('sfx:move', (e) => this.moveLoop(e.id, e.pos)),
      // P2B-016: music ducks 6 dB while a dialogue line plays; a completed mission plays the complete stinger.
      bus.on('dialogue:line', (e) => this.musicDirector.voiceLine(true, e.seconds ?? 4)),
      bus.on('dialogue:end', () => this.musicDirector.voiceLine(false)),
      bus.on('mission:results', (r) => {
        if (r.outcome === 'complete') this.musicDirector.stinger('complete');
      }),
      // P3-022: fights and rival chases (the fight and rival chase music states, the win stinger), the knock out
      // stinger, and a mission start or checkpoint restart ends any fight or chase still on.
      bus.on('fight:start', (e) => this.musicDirector.combat('fight', e.id, true)),
      bus.on('fight:end', (e) => this.musicDirector.combat('fight', e.id, false, e.outcome)),
      bus.on('chase:start', (e) => this.musicDirector.combat('chase', e.id, true)),
      bus.on('chase:end', (e) => this.musicDirector.combat('chase', e.id, false, e.outcome)),
      bus.on('player:knockout', (e) => this.musicDirector.knockout(e.cause)),
      bus.on('mission:event', (e) => {
        if (e.type === 'start' || e.type === 'restart') this.musicDirector.clearCombat();
        // P4-034: a mission start begins without a boss state (its script raises it on its boss phases).
        if (e.type === 'start') this.musicDirector.setBoss(null);
      }),
      // P4-034: a boss fight's music state (M30's white cat).
      bus.on('music:boss', (e) => this.musicDirector.setBoss(e.track)),
      bus.on('boss:phase', (e) => this.musicDirector.setBossPhase(e.n)),
    ];
    return () => {
      for (const off of offs) off();
    };
  }

  /** Silences the master bus (URL `mute=1`, the probe's negative control): everything still runs, nothing is heard. */
  setMuted(on: boolean): void {
    this.muted = on;
    const g = this.master?.gain;
    if (g && !this.away.silenced) g.gain.value = on ? 0 : 1;
  }

  /** P7-352: the page left (tab hidden, app switched, bfcache) or came back; the machine says what to do (`awayState.ts`). */
  readonly away = new AwayState();
  private awayTimer: ReturnType<typeof setTimeout> | null = null;
  /** P7-352: called once the sound is back (context running, master faded in). */
  onAwayEnd: (() => void) | null = null;

  get isAway(): boolean {
    return this.away.phase === 'away';
  }

  setAway(on: boolean, source: AwaySource): void {
    const was = this.away.phase;
    this.runAway(on ? this.away.away(source) : this.away.back(source));
    if (was !== this.away.phase) this.log.push({ t: this.now(), type: 'away', phase: this.away.phase });
  }

  /** A tap or key while the sound waits to come back: ask the context again. */
  nudge(): void {
    this.runAway(this.away.gesture());
  }

  private runAway(actions: AwayAction[]): void {
    for (const a of actions) {
      const ctx = this.ctx ?? (this.deps.context ? this.deps.context() : null);
      const g = this.master?.gain?.gain;
      if (a === 'holdVoice') this.pauseChatter();
      else if (a === 'fadeOut') {
        if (ctx && g) {
          const t = ctx.currentTime;
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
          g.linearRampToValueAtTime(0, t + AWAY_FADE_OUT);
        }
      } else if (a === 'suspend') {
        if (this.awayTimer !== null) clearTimeout(this.awayTimer);
        // After the fade (wall clock; the audio thread runs the ramp by itself). Still away then: suspend.
        this.awayTimer = setTimeout(() => {
          this.awayTimer = null;
          if (this.away.phase === 'away') void ctx?.suspend?.().catch(() => undefined);
        }, AWAY_FADE_OUT * 1000 + 20);
      } else if (a === 'resume') {
        if (this.awayTimer !== null) {
          clearTimeout(this.awayTimer);
          this.awayTimer = null;
        }
        if (!ctx || ctx.state === 'running') this.runAway(this.away.context('running'));
        else void ctx.resume().then(() => this.runAway(this.away.context(ctx.state as AwayContextState)), () => undefined);
      } else if (a === 'fadeIn') {
        if (ctx && g) {
          const t = ctx.currentTime;
          g.cancelScheduledValues(t);
          g.setValueAtTime(0, t);
          g.linearRampToValueAtTime(this.muted ? 0 : 1, t + AWAY_FADE_IN);
        }
        this.onAwayEnd?.();
      }
    }
  }

  setVolume(channel: AudioChannel, v: number): void {
    this.volumes[channel] = Math.min(1, Math.max(0, v));
  }

  volume(channel: AudioChannel): number {
    return this.volumes[channel];
  }

  /**
   * Where the listener (the rat) is; sounds with a position get quieter with distance. `forward` and `up` (the camera's
   * view) set the probe's pan.
   */
  setListener(pos: Vec3Tuple, forward?: Vec3Tuple, up?: Vec3Tuple): void {
    this.listener.pos = pos;
    if (forward) this.listener.forward = forward;
    if (up) this.listener.up = up;
  }

  /** Distance falloff: full volume within 1 m, then 1 / (1 + 0.5 d) so a rat sized world still carries sound. */
  private attenuate(pos?: Vec3Tuple | null): number {
    if (!pos) return 1;
    const d = distanceTo(this.listener, pos);
    return d <= 1 ? 1 : 1 / (1 + 0.5 * (d - 1));
  }

  private channelOf(id: string): 'sfx' | 'ambience' {
    return id.startsWith('amb_') ? 'ambience' : 'sfx';
  }

  private gainFor(id: string, base: number, pos?: Vec3Tuple | null): number {
    return base * this.attenuate(pos) * this.volumes[this.channelOf(id)] * this.volumes.master;
  }

  sfx(id: string, opts: { pos?: Vec3Tuple; gain?: number; loop?: boolean; surface?: string; rate?: number } = {}): void {
    // P2B-016: stingers (caught, complete, detected, chapter) are music: the music channel, no distance, the director's
    // placeholder when there is no file (never the blip), and the ambience ducks under them.
    const sting = opts.loop ? null : stingerKindOf(id);
    if (sting) {
      const g = (opts.gain ?? 1) * this.volumes.music * this.volumes.master;
      this.recordShot(id, g, opts.pos ?? null, undefined, g <= 0.0005, OPEN, 0);
      this.musicDirector.stinger(sting);
      return;
    }
    const gain = this.gainFor(id, opts.gain ?? 1, opts.pos);
    const skipped = gain <= 0.0005;
    // P2B-014: a positioned one-shot is tested for walls between the camera and it when it starts; P2B-013: its send.
    const occ = !opts.loop && !skipped && opts.pos ? this.occlusion.oneShot(opts.pos) : OPEN;
    const send = sendFor(id);
    const rate = opts.rate !== undefined && Number.isFinite(opts.rate) && opts.rate > 0 ? opts.rate : 1;
    const url = this.deps.urlFor(id);
    // P5-052: the placeholder class an id with no file plays (the probe's `synth`); a delivered file always wins.
    const route = url ? null : placeholderRoute(id);
    const synth = route?.kind === 'gameplay' ? route.cls : undefined;
    if (!opts.loop) this.recordShot(id, gain, opts.pos ?? null, opts.surface, skipped, occ, send, rate, synth);
    if (skipped) return;
    if (opts.loop) return this.startLoop(id, opts.gain ?? 1, opts.pos ?? null);
    if (url && isFoleyId(id)) {
      // P3-048: a delivered foley file plays through the foley chain (level, low pass, occlusion, send), not Howler.
      this.stats.files++;
      this.foleyFile(id, url, gain * occ.gain, { cutoff: occ.cutoff, send, rate, ...(opts.surface ? { surface: opts.surface } : {}) });
    } else if (url) {
      this.stats.files++;
      const bus = this.channelOf(id);
      void this.sound(url, false, gain, bus).then((s) => {
        if (!s) {
          // P7-192: a listed file that would not load or decode plays its placeholder, as if it had never been delivered.
          const fb = placeholderRoute(id);
          this.fileFailed(id, bus, this.placeholderShot(id, gain * occ.gain, occ.cutoff, send, rate, opts.pos, opts.surface, fb.kind === 'gameplay' ? fb.cls : undefined));
          return;
        }
        s.volume(gain * occ.gain);
        s.rate?.(rate);
        s.play();
        this.filePlayed(id, bus);
      });
    } else this.placeholderShot(id, gain * occ.gain, occ.cutoff, send, rate, opts.pos, opts.surface, synth);
  }

  /**
   * An sfx one-shot with no file (or a file that failed, P7-192): its placeholder. Returns what played (foley, class, take,
   * blip). P5-052: a gameplay id plays its class take; an id with a fitting ambience one-shot take (drips, creatures, clutter,
   * steel balls, a far train, a bell, a mew) plays that; only an id nothing covers (or a test context) blips.
   */
  private placeholderShot(id: string, heard: number, cutoff: number, send: number, rate: number, pos: Vec3Tuple | null | undefined, surface: string | undefined, synth: SfxClass | undefined): string {
    if (isFoleyId(id) && this.foley(id, heard, { cutoff, send, rate, ...(surface ? { surface } : {}) })) return 'foley';
    if (synth && this.playClass(id, synth, heard, cutoff, send, pos)) return 'class';
    if (this.playTake(id, heard, cutoff, send, pos, this.channelOf(id))) return 'take';
    this.blip(id, heard, { cutoff, send, bus: this.channelOf(id) });
    return 'blip';
  }

  /**
   * P5-052: a gameplay sfx's class take (`sfxSynth.ts`) at `SFX_SYNTH_MIX` under its gain, with this play's pitch and
   * level jitter, through the occlusion low pass, panned from the camera, with its reverb send. The voice cap drops a
   * repeat of the id inside 30 ms and steals the oldest voice of a full class (a 15 ms fade). False when the context
   * cannot play buffers (test fakes: the caller falls through to the blip).
   */
  private playClass(id: string, cls: SfxClass, heard: number, cutoff: number, send: number, pos: Vec3Tuple | null | undefined): boolean {
    const ctx = this.getContext();
    if (!ctx) return true;
    if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBuffer !== 'function') return false;
    const buf = sfxClassBuffer(ctx, id);
    if (!buf) return false;
    const j = playJitter(id, this.synthPlays++);
    const now = ctx.currentTime;
    const dur = Number.isFinite(buf.duration) ? buf.duration : buf.length / SFX_RATE;
    const end = now + dur / j.rate;
    for (const [k, v] of this.synthVoices) if (v.end <= now) this.synthVoices.delete(k);
    const adm = this.synthCap.admit(cls, id, now, end - now);
    if (!adm) {
      this.stats.synthCapped++;
      return true;
    }
    for (const k of adm.steal) {
      const v = this.synthVoices.get(k);
      this.synthVoices.delete(k);
      if (!v) continue;
      try {
        v.gain.gain.setTargetAtTime(0, now, 0.005);
        v.src.stop(now + 0.03);
      } catch {
        // already ended
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = j.rate;
    const g = ctx.createGain();
    // P5-033: a non-finite level, cutoff or pan (a cutscene camera's listener pose) would throw on the AudioParam: kept finite.
    const level = Math.min(1.5, heard) * SFX_SYNTH_MIX * j.gain;
    g.gain.value = Number.isFinite(level) ? level : 0;
    let head: AudioNode = src;
    if (cutoff < 19000 && typeof ctx.createBiquadFilter === 'function') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Number.isFinite(cutoff) ? cutoff : 19000;
      lp.Q.value = 0.5;
      src.connect(lp);
      head = lp;
    }
    head.connect(g);
    let out: AudioNode = g;
    if (pos && typeof ctx.createStereoPanner === 'function') {
      const cam = this.ambience.listenerPose();
      const pan = ctx.createStereoPanner();
      const p = panFor({ pos: cam.pos, forward: cam.forward, up: [0, 1, 0] }, pos);
      pan.pan.value = Number.isFinite(p) ? p : 0;
      g.connect(pan);
      out = pan;
    }
    out.connect(this.output(ctx, 'sfx'));
    const sg = this.sharedSend(ctx, send);
    if (sg) g.connect(sg);
    src.start();
    this.synthVoices.set(adm.key, { src, gain: g, end });
    this.stats.synth++;
    return true;
  }

  private recordShot(id: string, gain: number, pos: Vec3Tuple | null, surface: string | undefined, skipped: boolean, occ: OcclusionValue, send: number, rate = 1, synth?: SfxClass): void {
    const t = this.now();
    const file = this.deps.urlFor(id) !== null;
    const occFields = pos && !skipped ? { occlusion: r4(occ.occlusion), cutoff: Math.round(occ.cutoff) } : {};
    const rateField = rate !== 1 ? { rate: r4(rate) } : {};
    const synthField = synth ? { synth } : {};
    const shot: ProbeOneShot = { id, t, gain: r4(gain), pos, file, ...(surface ? { surface } : {}), ...rateField, ...synthField, ...(skipped ? { skipped: true as const } : {}), ...occFields, send };
    this.oneShots.push(shot);
    while (this.oneShots.length > ONE_SHOT_MAX || (this.oneShots.length > 0 && (this.oneShots[0] as ProbeOneShot).t < t - ONE_SHOT_SEC)) this.oneShots.shift();
    this.log.push({ t, type: 'sfx:play', id, pos, gain: r4(gain), ...(surface ? { surface } : {}), ...rateField, ...synthField, ...(skipped ? { skipped: true as const } : {}), ...occFields, send });
  }

  /**
   * P2B-015: a rat foley sound with no file: the surface placeholder take (`placeholders.ts` `foleyBuffer`) at its pitch,
   * through the occlusion low-pass and the reverb send like a blip. False when the context cannot play buffers (test
   * fakes): the caller plays the blip instead.
   */
  private foley(id: string, gain: number, o: FoleyPlay): boolean {
    const ctx = this.getContext();
    if (!ctx) return true;
    if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBuffer !== 'function') return false;
    this.playFoleyBuffer(ctx, foleyBuffer(ctx, id, o.surface), foleyPlayGain(gain), o, o.cutoff);
    return true;
  }

  /**
   * P3-048: a delivered foley file: decoded once per context and URL, then played like a placeholder take but at the
   * file trim and through two low passes at `FOLEY_FILE_CUTOFF` (or the occlusion's, when lower). A file that does not
   * decode plays the placeholder take instead.
   */
  private foleyFile(id: string, url: string, gain: number, o: FoleyPlay): void {
    const ctx = this.getContext();
    if (!ctx || typeof ctx.createBufferSource !== 'function') return;
    let m = this.foleyFiles.get(ctx);
    if (!m) {
      m = new Map();
      this.foleyFiles.set(ctx, m);
    }
    let p = m.get(url);
    if (!p) {
      const decode = this.deps.decode ?? decodeFile;
      p = decode(ctx, url).catch(() => null);
      m.set(url, p);
    }
    const cutoff = Math.min(FOLEY_FILE_CUTOFF, o.cutoff ?? 20000);
    void p.then((buf) => {
      if (buf) this.playFoleyBuffer(ctx, buf, foleyPlayGain(gain, true), o, cutoff, true);
      else this.foley(id, gain, o);
    });
  }

  private readonly foleyFiles = new WeakMap<AudioContext, Map<string, Promise<AudioBuffer | null>>>();

  /** One foley buffer through its low pass (when under 19 kHz; `twoStage` for a file), its gain and the shared send. */
  private playFoleyBuffer(ctx: AudioContext, buf: AudioBuffer, level: number, o: FoleyPlay, cutoff: number | undefined, twoStage = false): void {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const g = ctx.createGain();
    g.gain.value = level;
    let head: AudioNode = src;
    if (cutoff !== undefined && cutoff < 19000 && typeof ctx.createBiquadFilter === 'function') {
      for (let k = 0; k < (twoStage ? 2 : 1); k++) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = cutoff;
        lp.Q.value = 0.5;
        head.connect(lp);
        head = lp;
      }
    }
    head.connect(g).connect(this.output(ctx, 'sfx'));
    // The send goes through one shared gain per level (a node less per sound: the graph is most of a step's cost).
    const sg = o.send && o.send > 0 ? this.sharedSend(ctx, o.send) : null;
    if (sg) g.connect(sg);
    src.start();
    this.stats.foley++;
  }

  /** P2B-015: one send gain per level into the reverb input, made once per context (null when there is no wet bus). */
  private readonly sends = new WeakMap<AudioContext, Map<number, GainNode>>();
  private sharedSend(ctx: AudioContext, level: number): GainNode | null {
    const input = this.reverb.input(ctx);
    if (!input) return null;
    let m = this.sends.get(ctx);
    if (!m) {
      m = new Map();
      this.sends.set(ctx, m);
    }
    let g = m.get(level);
    if (!g) {
      g = ctx.createGain();
      g.gain.value = level;
      g.connect(input);
      m.set(level, g);
    }
    return g;
  }

  /**
   * P2B-015: makes every foley placeholder take of a context in an idle moment after the context exists, so the first step
   * on a surface does not synthesize its take in the frame it plays (about 2 ms for all of them).
   */
  private prewarmFoley(ctx: AudioContext): void {
    const run = (): void => {
      try {
        for (const base of foleyBases()) for (const v of VARIANTS) foleyBuffer(ctx, `${base}_${v}`);
        for (const s of SURFACES) for (const id of ['sfx_rat_land_roll', 'sfx_rat_land_hard', 'sfx_rat_balance_a', 'sfx_rat_balance_b', 'sfx_rat_balance_c']) foleyBuffer(ctx, id, s);
      } catch {
        // A context that cannot make buffers plays blips instead.
      }
    };
    const idle = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback : undefined;
    if (typeof idle === 'function') idle(run, { timeout: 2000 });
    else setTimeout(run, 0);
  }

  /**
   * P5-052: makes the class takes of the sounds a fight, a pickup or a keypad plays first (`SYNTH_PREWARM`), one per idle
   * callback after the context exists, so the first bite's hit stop never waits on a synthesis (about 0.5 to 2 ms a take).
   * Other gameplay ids are made on first use.
   */
  private prewarmSynth(ctx: AudioContext): void {
    const ids = Sfx_IDS.filter((id) => SYNTH_PREWARM.test(id) && placeholderRoute(id).kind === 'gameplay' && this.deps.urlFor(id) === null);
    const idle = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback : undefined;
    let i = 0;
    const next = (): void => {
      const id = ids[i++];
      if (!id) return;
      try {
        sfxClassBuffer(ctx, id);
      } catch {
        return; // a context that cannot make buffers blips instead
      }
      if (typeof idle === 'function') idle(next, { timeout: 2000 });
      else setTimeout(next, 0);
    };
    if (typeof idle === 'function') idle(next, { timeout: 2000 });
    else setTimeout(next, 0);
  }

  /** `noFile` (P7-192): the id's file failed, so its placeholder takes over the loop (no second start in the log). */
  private startLoop(id: string, base: number, pos: Vec3Tuple | null, noFile = false): void {
    if (this.loops.has(id)) return;
    const channel = this.channelOf(id);
    const gain = this.gainFor(id, base, pos);
    if (!noFile) this.log.push({ t: this.now(), type: channel === 'ambience' ? 'ambience:start' : 'loop:start', id, pos, gain: r4(gain) });
    const url = noFile ? null : this.deps.urlFor(id);
    if (url) {
      let stopped = false;
      let snd: SoundLike | null = null;
      let heard = gain;
      const entry: LoopEntry = {
        stop: () => {
          stopped = true;
          snd?.stop();
        },
        pos,
        base,
        gain,
        channel,
        occ: OPEN,
        send: sendFor(id, channel),
        refresh: () => {
          const g = this.gainFor(id, base, entry.pos);
          entry.gain = g;
          const h = g * entry.occ.gain;
          if (Math.abs(h - heard) < 1e-4) return;
          heard = h;
          snd?.volume(h);
        },
      };
      void this.sound(url, true, gain, channel).then((s) => {
        snd = s;
        if (!s) {
          // P7-192: the file would not load or decode: the placeholder bed plays the loop instead, where the loop is now.
          if (stopped || this.loops.get(id) !== entry) return;
          this.loops.delete(id);
          this.startLoop(id, base, entry.pos, true);
          this.fileFailed(id, channel, 'bed', true);
          return;
        }
        if (stopped) return s.stop();
        s.loop(true);
        s.volume(entry.gain);
        s.play();
        this.filePlayed(id, channel, true);
      });
      this.loops.set(id, entry);
      return;
    }
    const send = sendFor(id, channel);
    // P5-052: no file: the placeholder bed of the id's class (`placeholders.ts`, the ambience loops' synth) loops at the
    // volumes, distance and occlusion of each step, started once a context exists. A context that cannot play buffers
    // (test fakes) keeps the old slow blip train.
    const ctx0 = this.getContext();
    const canBuffer = (c: AudioContext): boolean => typeof c.createBufferSource === 'function' && typeof c.createBuffer === 'function';
    if (!ctx0 || canBuffer(ctx0)) {
      let node: { src: AudioBufferSourceNode; gain: GainNode; lp: BiquadFilterNode | null } | null = null;
      const entry: LoopEntry = {
        stop: () => {
          try {
            node?.src.stop();
          } catch {
            // never started
          }
          node = null;
        },
        pos,
        base,
        gain,
        channel,
        occ: OPEN,
        send,
        refresh: () => {
          entry.gain = this.gainFor(id, base, entry.pos);
          if (!node) {
            const ctx = this.getContext();
            if (ctx && canBuffer(ctx)) node = this.startBed(ctx, id, send, channel);
          }
          if (!node) return;
          node.gain.gain.value = Math.min(1.5, entry.gain * entry.occ.gain) * SFX_LOOP_MIX;
          if (node.lp) node.lp.frequency.value = Math.min(20000, entry.occ.cutoff);
        },
      };
      this.loops.set(id, entry);
      entry.refresh?.();
      return;
    }
    // No buffers: a slow soft blip train stands in for the loop (each blip at the volumes, distance and occlusion of its moment).
    this.blip(id, gain, { send, bus: channel });
    const entry: LoopEntry = { stop: () => clearInterval(timer), pos, base, gain, channel, occ: OPEN, send };
    const timer = setInterval(() => {
      entry.gain = this.gainFor(id, base, entry.pos);
      if (entry.gain > 0.0005) this.blip(id, entry.gain * entry.occ.gain, { cutoff: entry.occ.cutoff, send, bus: channel });
    }, 280);
    this.loops.set(id, entry);
  }

  /** P5-052: an sfx loop's placeholder bed: the looping buffer, a low pass for occlusion, its gain and the reverb send. */
  private startBed(ctx: AudioContext, id: string, send: number, bus: MixBus): { src: AudioBufferSourceNode; gain: GainNode; lp: BiquadFilterNode | null } {
    const src = ctx.createBufferSource();
    src.buffer = placeholderBuffer(ctx, id);
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    let head: AudioNode = src;
    let lp: BiquadFilterNode | null = null;
    if (typeof ctx.createBiquadFilter === 'function') {
      lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 20000;
      lp.Q.value = 0.5;
      src.connect(lp);
      head = lp;
    }
    head.connect(gain).connect(this.output(ctx, bus));
    const sg = this.sharedSend(ctx, send);
    if (sg) gain.connect(sg);
    src.start();
    this.stats.synth++;
    return { src, gain, lp };
  }

  /** P6-020: a playing loop moves (the rain's one sound follows the rat through the rain rooms). The gain follows on the next `update`. */
  moveLoop(id: string, pos: Vec3Tuple): void {
    const e = this.loops.get(id);
    if (e) e.pos = pos;
  }

  stopLoop(id: string): void {
    const e = this.loops.get(id);
    if (!e) return;
    e.stop();
    this.loops.delete(id);
    this.occlusion.release(`sfx:${id}`);
    this.log.push({ t: this.now(), type: e.channel === 'ambience' ? 'ambience:stop' : 'loop:stop', id });
  }

  /** Check staging only (P7-351): voice files count as not delivered, so every line takes the procedural chatter path. */
  voiceFilesOff = false;

  /** The URL of a voice id's delivered file (null: none, or check staging has them off). */
  private voiceUrl(id: string): string | null {
    return this.voiceFilesOff ? null : this.deps.urlFor(id);
  }

  /**
   * P7-357: asks for these voice clips ahead (a mission's opening lines under its loading screen, a cutscene's lines before it
   * plays, the lines after the one being said). `urgent` goes before everything queued. Resolves with how many are ready when
   * all are, or after `waitMs` (never rejects), so a caller can wait under a cover for a short while and go on.
   */
  preloadVoices(ids: readonly string[], opts: { urgent?: boolean; waitMs?: number } = {}): Promise<number> {
    const urls: string[] = [];
    for (const id of ids) {
      const u = this.voiceUrl(id);
      if (u && !urls.includes(u)) urls.push(u);
    }
    if (urls.length === 0) return Promise.resolve(0);
    const all = this.voiceCache.want(urls, opts.urgent ?? false);
    const count = (): number => urls.filter((u) => this.voiceCache.ready(u)).length;
    if (opts.waitMs === undefined) return all.then(count);
    return Promise.race([all, new Promise<void>((r) => setTimeout(r, opts.waitMs))]).then(count);
  }

  /** P7-357: a line's voice file is decoded and plays at once (true too when there is no file: nothing to wait for). */
  voiceReady(id: string | undefined): boolean {
    if (!id) return true;
    const u = this.voiceUrl(id);
    return !u || this.voiceCache.ready(u);
  }

  /** P7-357: stops the voice file now sounding or still loading, with a short fade: its line ended, a new line starts, the screen changed. */
  stopVoice(fadeSec = VOICE_STOP_FADE): void {
    const v = this.currentVoice;
    this.currentVoice = null;
    v?.stop(fadeSec);
  }

  /** Plays a voice line by id. Silent (and quiet in the console) when the file has not been delivered. */
  voice(id: string, onFail?: () => void, key?: string): VoiceHandle {
    this.stopVoice();
    const url = this.voiceUrl(id);
    if (!url) {
      this.stats.voiceMissing++;
      return SILENT_VOICE;
    }
    this.stats.files++;
    let stopped = false;
    let held = false;
    let playId: number | undefined;
    let snd: SoundLike | null = null;
    let started = false;
    const gain = this.volumes.voice * this.volumes.master;
    const readyAtAsk = this.voiceCache.ready(url);
    const askedAt = clockMs();
    const logVoice = (type: 'voice:start' | 'voice:stop' | 'voice:drop', extra: { pos?: number | null } = {}): void => {
      this.log.push({ t: this.now(), type, id, w: r4(clockMs() / 1000), ask: r4(askedAt / 1000), ready: readyAtAsk, ...(key ? { line: key } : {}), ...extra });
    };
    const duration = this.voiceCache.get(url).then((s) => {
      snd = s;
      if (!s) {
        // P7-154: the file is listed but would not load or decode. The caller may fall back (`speak` plays the chatter).
        if (!stopped) {
          this.stats.voiceFailed++;
          onFail?.();
        }
        return null;
      }
      if (stopped) {
        // P7-357: a clip that arrives after its line ended is dropped, never played late.
        logVoice('voice:drop');
        return null;
      }
      s.volume(gain);
      const pid = s.play();
      if (typeof pid === 'number') playId = pid; // Howler resumes a paused play only by its id
      started = true;
      logVoice('voice:start');
      const d = s.duration();
      return Number.isFinite(d) && d > 0 ? d : null;
    });
    const handle: VoiceHandle = {
      real: true,
      duration,
      get ready() {
        return readyAtAsk;
      },
      stop: (fadeSec = 0) => {
        if (stopped) return;
        stopped = true;
        const wasHeld = held;
        held = false;
        const s = snd;
        if (!s || !started) return;
        const pos = s.seek ? Number(s.seek(playId)) : NaN;
        logVoice('voice:stop', { pos: Number.isFinite(pos) ? r4(pos) : null });
        const id2 = playId;
        if (fadeSec > 0 && !wasHeld && s.fade && id2 !== undefined && s.playing?.(id2) !== false) {
          s.fade(gain, 0, fadeSec * 1000, id2);
          setTimeout(() => s.stop(id2), fadeSec * 1000 + 20);
        } else {
          s.stop(id2);
        }
      },
      pause: () => {
        if (stopped || held || !snd || !snd.pause || snd.playing?.(playId) === false) return false;
        snd.pause(playId);
        held = true;
        return true;
      },
      resume: () => {
        if (stopped || !held || !snd) return false;
        held = false;
        snd.play(playId);
        return true;
      },
      get held() {
        return held;
      },
      position: () => {
        const p = snd?.seek ? Number(snd.seek(playId)) : NaN;
        return Number.isFinite(p) ? p : null;
      },
    };
    this.currentVoice = handle;
    return handle;
  }

  /**
   * P6-001: says a line. A delivered voice file plays and the chatter stands aside; with no file (or no voice id) the
   * speaker's procedural chatter plays under the subtitle. The handle is the file's (`real: false`: chatter or nothing).
   */
  speak(line: SpokenLine): VoiceHandle {
    this.hushChatter();
    this.musicDirector.speech(line.seconds); // P7-355, P7-195: music and ambience duck under the line
    if (line.voice) {
      // P7-154: a delivered file that fails to load must not leave the line silent: the chatter takes over, unless another line has started.
      const v: VoiceHandle = this.voice(line.voice, () => {
        if (this.currentVoice === v && !this.chatterNow) this.startChatter(line);
      }, line.key);
      if (v.real) return v;
    } else {
      this.stopVoice();
    }
    this.startChatter(line);
    return SILENT_VOICE;
  }

  /** P6-001: stops the chatter with a short fade (the line ended early, was skipped, or the game paused). */
  hushChatter(): void {
    this.heldChatter = null;
    const c = this.chatterNow;
    if (!c) return;
    this.chatterNow = null;
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now >= c.end) return;
    try {
      c.gain.gain.setTargetAtTime(0, now, 0.012);
      c.src.stop(now + 0.06);
    } catch {
      // already ended
    }
    this.chatterStats.cut++;
    this.log.push({ t: this.now(), type: 'chatter:stop', speaker: c.speaker, left: r4(c.end - now) });
  }

  /**
   * P7-154: the game paused. Stops the chatter like `hushChatter` but remembers how far it had played, so `resumeChatter`
   * can go on where the subtitle goes on.
   */
  pauseChatter(): void {
    this.currentVoice?.pause(); // P7-263: a delivered voice file is held the same way
    const c = this.chatterNow;
    if (!c && this.heldChatter) return; // P7-352: already held (the pause menu and an away page both ask): keep what was held
    const ctx = c ? this.getContext() : null;
    const left = c && ctx ? c.end - ctx.currentTime : 0;
    const held = c && ctx && left > 0.05 ? { line: c.line, buf: c.buf, offset: Math.max(0, ctx.currentTime - c.start), syllables: c.syllables, seconds: c.seconds } : null;
    this.hushChatter();
    this.heldChatter = held;
  }

  /** P7-154: plays the rest of the chatter a pause cut (nothing if none was cut, or the Chatter volume is 0 now). */
  resumeChatter(): boolean {
    const voiceBack = this.currentVoice?.resume() ?? false; // P7-263
    const h = this.heldChatter;
    this.heldChatter = null;
    if (!h) return voiceBack;
    const level = this.volumes.chatter * this.volumes.master;
    if (level < 0.0005) return false;
    const ctx = this.getContext();
    if (!ctx || typeof ctx.createBufferSource !== 'function') return false;
    const src = ctx.createBufferSource();
    src.buffer = h.buf;
    const g = ctx.createGain();
    g.gain.value = level;
    src.connect(g);
    g.connect(this.output(ctx, 'chatter'));
    const send = this.sharedSend(ctx, SEND.voice);
    if (send) g.connect(send);
    src.start(0, h.offset);
    this.chatterNow = { src, gain: g, end: ctx.currentTime + (h.seconds - h.offset), start: ctx.currentTime - h.offset, buf: h.buf, line: h.line, speaker: h.line.speaker, syllables: h.syllables, seconds: h.seconds };
    this.chatterStats.resumed++;
    this.log.push({ t: this.now(), type: 'chatter:resume', speaker: h.line.speaker, line: h.line.key ?? null, offset: r4(h.offset) });
    return true;
  }

  /**
   * P7-305: renders the chatter of lines about to be said into buffers now (a cutscene's opening lines under the loading
   * screen), so saying them later makes no samples on a seen frame. At most PREPARED_MAX kept; the oldest go first.
   */
  prepareChatter(lines: readonly SpokenLine[]): number {
    const ctx = this.getContext();
    const t0 = performance.now();
    if (!ctx || typeof ctx.createBuffer !== 'function') {
      this.log.push({ t: this.now(), type: 'chatter:prepare', asked: lines.length, made: 0, ms: 0, context: false });
      return 0;
    }
    let n = 0;
    for (const line of lines) {
      const k = chatterKey(line);
      if (this.preparedChatter.has(k)) continue;
      const plan = planChatter(line);
      if (plan.syllables.length === 0) continue;
      const samples = new Float32Array(chatterLength(plan));
      renderChatter(plan, samples);
      const buf = ctx.createBuffer(1, samples.length, CHATTER_RATE);
      buf.copyToChannel(samples, 0);
      this.preparedChatter.set(k, { buf, plan });
      while (this.preparedChatter.size > PREPARED_MAX) this.preparedChatter.delete(this.preparedChatter.keys().next().value as string);
      this.chatterStats.prepared++;
      n++;
    }
    this.log.push({ t: this.now(), type: 'chatter:prepare', asked: lines.length, made: n, ms: r4(performance.now() - t0), context: true });
    return n;
  }

  private startChatter(line: SpokenLine): void {
    const level = this.volumes.chatter * this.volumes.master;
    const ready = this.preparedChatter.get(chatterKey(line));
    if (ready) this.preparedChatter.delete(chatterKey(line));
    const plan = ready?.plan ?? planChatter(line);
    const count = plan.syllables.length;
    if (count === 0) return;
    const entry = { t: this.now(), type: 'chatter:start' as const, speaker: line.speaker, line: line.key ?? null, emotion: line.emotion ?? null, syllables: count, seconds: r4(plan.end), limit: r4(line.seconds), pitch: Math.round(plan.pitch), timbre: plan.voice.timbre, gain: r4(level * plan.nudge.gain) };
    if (level < 0.0005) {
      this.chatterStats.skipped++;
      this.log.push({ ...entry, skipped: true });
      return;
    }
    const ctx = this.getContext();
    if (!ctx || typeof ctx.createBufferSource !== 'function' || typeof ctx.createBuffer !== 'function') return;
    const t0 = performance.now();
    let buf: AudioBuffer;
    if (ready) {
      buf = ready.buf;
      this.chatterStats.preparedHits++;
    } else {
      const samples = new Float32Array(chatterLength(plan));
      renderChatter(plan, samples);
      buf = ctx.createBuffer(1, samples.length, CHATTER_RATE);
      buf.copyToChannel(samples, 0);
    }
    this.chatterStats.msMax = Math.max(this.chatterStats.msMax, performance.now() - t0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = level;
    src.connect(g);
    g.connect(this.output(ctx, 'chatter'));
    const send = this.sharedSend(ctx, SEND.voice);
    if (send) g.connect(send);
    src.start();
    this.chatterNow = { src, gain: g, end: ctx.currentTime + plan.end, start: ctx.currentTime, buf, line, speaker: line.speaker, syllables: count, seconds: plan.end };
    this.chatterStats.lines++;
    this.log.push(entry);
  }

  /**
   * P2B-016: puts music track `id` on a layer (`bed`, `tension`, `chase` or `fight`, or 0, 1, 2, 3) at `gain` (0..1, the layer's own
   * gain under the music volume), reached in `fade` seconds. The same track on its layer only retargets its gain; another
   * cross-fades. The director's scene logic uses the same layers; a track set here holds until the scene changes. A
   * delivered file plays through the mixer's decode path, else the id's procedural stem, else silence.
   */
  music(id: string, opts: { layer?: MusicLayer | number; gain?: number; fade?: number } = {}): void {
    const layer = typeof opts.layer === 'number' ? (MUSIC_LAYERS[opts.layer] ?? 'bed') : (opts.layer ?? 'bed');
    this.musicDirector.setLayer(layer, id, opts.gain ?? 1, opts.fade ?? SCENE_FADE_IN, { manual: true });
  }

  stopMusic(): void {
    this.musicDirector.stopAll();
  }

  /** P2B-016: the music CPU stats (the probe's `music.cpu`); `reset` starts a new window. */
  musicCpu(reset = false): ReturnType<MusicPlayer['cpuStats']> {
    const s = this.musicPlayer.cpuStats();
    if (reset) this.musicPlayer.resetCpu();
    return s;
  }

  /** P3-043: times one stem render piece again (debug, `audio('retimePiece', {id, index})`); null for an unknown stem. */
  retimeMusicPiece(id: string, index: number): number | null {
    if (!isStemId(id) || !Number.isInteger(index) || index < 0) return null;
    return this.musicPlayer.retimePiece(id, index);
  }

  private sound(url: string, loop: boolean, volume: number, bus: MixBus): Promise<SoundLike | null> {
    const key = `${url}|${loop}|${bus}`;
    let p = this.cache.get(key);
    if (!p) {
      p = this.makeSound(url, loop, volume, bus);
      this.cache.set(key, p);
    }
    return p;
  }

  /**
   * Makes the sound of a file for mix bus `bus`; null on any failure. P7-380: Howler has one master gain, so it plays the voice
   * lines (into the voice bus); every other file (sfx, ambience) is decoded and played by `fileSound.ts` into its own bus.
   */
  private makeSound(url: string, loop: boolean, volume: number, bus: MixBus = 'voice'): Promise<SoundLike | null> {
    if (this.deps.createSound) return this.deps.createSound(url, { loop, volume, bus }).catch(() => null);
    const fileCtx = bus !== 'voice' ? this.getContext() : null;
    if (fileCtx && typeof fileCtx.createBufferSource === 'function') {
      return createFileSound(fileCtx, url, { loop, volume }, { input: this.output(fileCtx, bus), send: this.reverb.input(fileCtx), sendGain: 0.25, decode: this.deps.decode ?? decodeFile }).catch(() => null);
    }
    // P7-195: Howler's one master gain plays into the voice bus.
    const live = this.master && !this.deps.context ? this.master.ctx : null;
    const route = live ? { ctx: live, input: this.output(live, 'voice'), send: this.reverb.input(live) } : undefined;
    return defaultCreateSound(url, { loop, volume }, route).catch(() => null);
  }

  /**
   * A soft synthesized blip. Skipped quietly until the page has had a user gesture (browsers block audio before).
   * P2B-014: a cutoff under 20 kHz puts a low-pass after it (behind a wall); P2B-013: `send` feeds the reverb's input.
   */
  private blip(id: string, gain: number, o: { cutoff?: number; send?: number; bus?: MixBus } = {}): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const p = blipFor(id);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = p.wave;
    osc.frequency.setValueAtTime(p.freq, now);
    osc.frequency.exponentialRampToValueAtTime(p.freq * Math.pow(2, p.glide / 12), now + p.duration);
    const peak = Math.min(0.2, p.gain * gain);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + p.duration);
    let head: AudioNode = osc;
    if (o.cutoff !== undefined && o.cutoff < 19000 && typeof ctx.createBiquadFilter === 'function') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = o.cutoff;
      lp.Q.value = 0.5;
      osc.connect(lp);
      head = lp;
    }
    head.connect(g).connect(this.output(ctx, o.bus ?? 'sfx'));
    const sendIn = o.send && o.send > 0 ? this.reverb.input(ctx) : null;
    if (sendIn && o.send) {
      const sg = ctx.createGain();
      sg.gain.value = o.send;
      g.connect(sg).connect(sendIn);
    }
    osc.start(now);
    osc.stop(now + p.duration + 0.02);
    this.stats.blips++;
  }

  /**
   * The master bus of a context (P2B-011): every blip (and Howler, when we made its context) goes into a gain (0 when
   * muted), then an AnalyserNode for the probe's meter, then the speakers. Made once per context; a fake context in tests
   * without these nodes plays straight to its destination.
   */
  private output(ctx: AudioContext, bus?: MixBus): AudioNode {
    const master = this.masterInput(ctx);
    return bus ? this.busInput(ctx, bus, master) : master;
  }

  /**
   * P7-195: a mix bus of the context: a gain at the bus trim into the master bus, and on debug pages an analyser for the
   * probe's bus meter. A fake context without gain nodes plays straight into the master.
   */
  private busInput(ctx: AudioContext, bus: MixBus, master: AudioNode): AudioNode {
    if (this.busCtx !== ctx) {
      this.buses.clear();
      this.busCtx = ctx;
    }
    const have = this.buses.get(bus);
    if (have) return have.gain;
    try {
      if (typeof ctx.createGain !== 'function') return master;
      const gain = ctx.createGain();
      gain.gain.value = BUS_TRIM[bus];
      // The voice duck of the music and the ambience is one gain on the bus (`frame` sets it), after the trim.
      const duck = DUCKED.has(bus) ? ctx.createGain() : null;
      if (duck) gain.connect(duck).connect(master);
      else gain.connect(master);
      const tap = (node: AudioNode): BusTap | null => {
        if (!this.deps.meter || typeof ctx.createAnalyser !== 'function') return null;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = BUS_METER_FRAME;
        node.connect(analyser);
        return { analyser, win: new MeterWindow(1), prevT: null, buf: null };
      };
      this.buses.set(bus, { gain, duck, post: tap(duck ?? gain), pre: duck ? tap(gain) : null });
      return gain;
    } catch {
      return master;
    }
  }

  /** P7-195: the music bus after its voice duck (stingers are never ducked). */
  private musicAfterDuck(ctx: AudioContext): AudioNode {
    this.output(ctx, 'music');
    const b = this.busCtx === ctx ? this.buses.get('music') : undefined;
    return b?.duck ?? b?.gain ?? this.output(ctx);
  }

  /** P7-195: the voice ducks of the music and ambience buses follow the director (once a frame; a 10 ms smoothing, no zipper). */
  private applyBusDucks(): void {
    const ctx = this.busCtx;
    if (!ctx) return;
    const set = (bus: MixBus, g: number): void => {
      const d = this.buses.get(bus)?.duck;
      if (!d) return;
      if (typeof d.gain.setTargetAtTime === 'function') d.gain.setTargetAtTime(g, ctx.currentTime, 0.01);
      else d.gain.value = g;
    };
    set('music', this.musicDirector.duckGain());
    set('ambience', this.musicDirector.ambienceVoiceDuckGain());
  }

  private masterInput(ctx: AudioContext): AudioNode {
    if (this.master?.ctx === ctx) return this.master.input;
    try {
      if (typeof ctx.createAnalyser !== 'function') throw new Error('no analyser');
      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : 1;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = METER_FRAME;
      // P2B-016: the master limiter (threshold -3 dB, ratio 12), the trim that takes its makeup gain back out and the
      // soft ceiling under -1 dBFS (`buildLimiter`).
      let limiter: DynamicsCompressorNode | null = null;
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const chain = buildLimiter(ctx);
        limiter = chain.limiter;
        gain.connect(chain.input);
        chain.output.connect(analyser);
      } else gain.connect(analyser);
      analyser.connect(ctx.destination);
      this.master = { ctx, input: gain, gain, analyser, limiter };
      this.meterWin.clear();
      this.meterPrevT = null;
      this.startMeter();
    } catch {
      this.master = { ctx, input: ctx.destination, gain: null, analyser: null, limiter: null };
    }
    return this.master.input;
  }

  private startMeter(): void {
    if (!this.deps.meter || this.meterTimer !== null || typeof setInterval !== 'function') return;
    this.meterTimer = setInterval(() => this.pollMeter(), METER_POLL_MS);
  }

  /** Reads the analyser's newest samples into the 1 s window (only the ones new since the last poll); P7-195: each bus's too. */
  private pollMeter(): void {
    const m = this.master;
    if (!m?.analyser || m.ctx.state !== 'running') return;
    const buf = (this.meterBuf ??= new Float32Array(m.analyser.fftSize));
    m.analyser.getFloatTimeDomainData(buf);
    const t = m.ctx.currentTime;
    const n = newSamples(this.meterPrevT, t, m.ctx.sampleRate, buf.length);
    this.meterPrevT = t;
    this.meterWin.add(buf, n, t);
    if (this.busCtx !== m.ctx) return;
    const poll = (tp: BusTap | null): void => {
      if (!tp) return;
      const bb = (tp.buf ??= new Float32Array(tp.analyser.fftSize));
      tp.analyser.getFloatTimeDomainData(bb);
      const k = newSamples(tp.prevT, t, m.ctx.sampleRate, bb.length);
      tp.prevT = t;
      tp.win.add(bb, k, t);
    };
    for (const b of this.buses.values()) {
      poll(b.post);
      poll(b.pre);
    }
  }

  /**
   * P7-195: RMS and peak dBFS of each mix bus (after its trim, before the master limiter) over the last `windowSec` (at most
   * 1 s; floor -120), and its trim. A bus nothing has played into yet reads the floor.
   */
  busMeters(windowSec = 1): Record<MixBus, BusReading> {
    const m = this.master;
    const running = !!m?.analyser && m.ctx.state === 'running';
    if (m && running) this.pollMeter();
    const read = (tp: BusTap | null | undefined): MeterReading => (m && running && tp ? tp.win.read(m.ctx.currentTime, m.ctx.sampleRate, windowSec) : { rmsDb: -120, peakDb: -120, sec: 0, samples: 0 });
    const out = {} as Record<MixBus, BusReading>;
    for (const name of MIX_BUSES) {
      const b = this.busCtx === m?.ctx ? this.buses.get(name) : undefined;
      const r = read(b?.post);
      const row: BusReading = { ...r, rmsDb: r4(r.rmsDb), peakDb: r4(r.peakDb), sec: r4(r.sec), trim: r4(b ? b.gain.gain.value : BUS_TRIM[name]) };
      if (b?.duck) {
        const p = read(b.pre);
        row.duckDb = r4(gainDb(b.duck.gain.value));
        row.preRmsDb = r4(p.rmsDb);
        row.prePeakDb = r4(p.peakDb);
      }
      out[name] = row;
    }
    return out;
  }

  /** RMS and peak dBFS of the master bus over the last 1 s (floor -120: no context, suspended, or silence). */
  meter(): MeterReading & { running: boolean } {
    const m = this.master;
    const running = !!m?.analyser && m.ctx.state === 'running';
    if (!m || !running) return { rmsDb: -120, peakDb: -120, sec: 0, samples: 0, running };
    this.pollMeter();
    return { ...this.meterWin.read(m.ctx.currentTime, m.ctx.sampleRate), running };
  }

  /** The probe's view of the mix (`debug.audio('state')`). Read only. */
  probeState(): ProbeState {
    const ctx = this.ctx ?? (this.deps.context ? this.deps.context() : null);
    const now = this.now();
    const loops: ProbeLoop[] = [
      ...[...this.loops.entries()].map(([id, e]) => ({
        id,
        channel: e.channel,
        gain: r4(e.gain),
        pan: panFor(this.listener, e.pos ?? undefined),
        distance: r4(distanceTo(this.listener, e.pos ?? undefined)),
        occlusion: r4(e.occ.occlusion),
        cutoff: Math.round(e.occ.cutoff),
        heard: r4(e.gain * e.occ.gain),
        send: e.send,
        pos: e.pos,
      })),
      // P2B-012: the region ambience (distance and pan from the camera, the mixer's listener).
      ...this.ambience.probeLoops(),
    ];
    return {
      context: {
        state: ctx ? (ctx.state as ProbeContextState) : 'suspended',
        created: ctx !== null,
        sampleRate: ctx?.sampleRate ?? null,
        time: ctx ? r4(ctx.currentTime) : null,
        gestureAtBoot: this.gestureAtBoot,
        afterGesture: this.ctxAfterGesture,
      },
      listener: { pos: [...this.listener.pos], forward: [...this.listener.forward], up: [...this.listener.up] },
      ambience: {
        region: this.ambience.regionId,
        listener: this.ambience.listenerPose(),
        // P2B-018: what the sources are judged by, the rain level, the sources playing or able to play now, the one-shot
        // schedule, the swells running and the ambience step CPU.
        conditions: this.ambience.conditions(),
        rain: this.ambience.rainState(),
        rainMix: this.ambience.rainMix(), // P7-355
        active: this.ambience.activeSources(),
        oneShots: this.ambienceShots.probe(),
        swells: this.ambienceShots.swellState(),
        cpu: this.ambienceCpu(),
      },
      loops,
      oneShots: this.oneShots.filter((s) => s.t >= now - ONE_SHOT_SEC).map((s) => ({ ...s })),
      reverb: this.reverb.probe(),
      occlusion: this.occlusion.stats(),
      music: this.musicProbe(),
      meter: this.meter(),
      buses: this.busMeters(), // P7-195
      muted: this.muted,
      // P7-352: the away machine and what the master bus is set to now (0 while away and while waking to come back).
      away: { phase: this.away.phase, reasons: this.away.reasons, master: this.master?.gain ? r4(this.master.gain.gain.value) : null, voiceHeld: this.currentVoice?.held ?? false, voicePos: this.currentVoice?.position?.() ?? null },
      volumes: { ...this.volumes },
      // P5-052: what the placeholders played (class takes and beds, voices the cap dropped, blips).
      kit: { synth: this.stats.synth, capped: this.stats.synthCapped, blips: this.stats.blips, voices: this.synthVoices.size },
      chatter: this.chatterProbe(),
      voices: this.voiceCache.stats(),
    };
  }

  /** P6-001: the chatter part of the probe. */
  private chatterProbe(): ProbeState['chatter'] {
    const c = this.chatterNow;
    const left = c ? c.end - (this.getContext()?.currentTime ?? c.end) : 0;
    const playing = c && left > 0 ? { speaker: c.speaker, syllables: c.syllables, seconds: r4(c.seconds), left: r4(left) } : null;
    return { ...this.chatterStats, msMax: r4(this.chatterStats.msMax), playing, missing: this.stats.voiceMissing, files: this.stats.files, failed: this.stats.voiceFailed };
  }

  /**
   * P2B-016: the music part of the probe. Layers: every voice playing or fading out, its envelope (`mix`, 0..1), target,
   * and `gain` as it plays (envelope x voice duck x music x master volume); `source` what it plays from; `offset` its
   * playhead (seconds into its loop) and `bar` its bar length, so a scenario can check layers sit on the bed's grid.
   */
  private musicProbe(): ProbeState['music'] {
    const d = this.musicDirector;
    const p = this.musicPlayer;
    const vol = this.volumes.music * this.volumes.master;
    const duck = d.duckGain();
    const layers = d.allVoices().map((v) => {
      const mix = d.envelope(v);
      const src = p.sourceOf(v.key);
      const kind = p.sourceKind(v.id);
      const data = trackData(v.id, kind === 'file');
      return {
        id: v.id,
        layer: v.layer,
        gain: r4(mix * duck * vol),
        mix: r4(mix),
        target: r4(v.target),
        leaving: v.leaving,
        source: kind,
        playing: src !== null,
        offset: src ? r4(src.offset) : null,
        bar: r4(data.bar),
        loop: data.loop,
      };
    });
    const lim = this.master?.limiter;
    return {
      track: d.track,
      scene: d.scene,
      mood: d.mood,
      chapter: d.chapter,
      layers,
      elapsed: ((e) => (e === null ? null : r4(e)))(p.epochElapsed()),
      duckDb: r4(d.duckDb()),
      voiceLine: d.voiceActive,
      ambienceDuckDb: r4(d.ambienceDuckDb()),
      stingers: d.recentStingers().map((st) => ({ kind: st.kind, id: st.id, t: r4(st.t), sec: st.sec })),
      combat: d.combatInfo(),
      boss: d.boss,
      bossPhase: d.bossPhase,
      bossMix: d.boss ? bossMix(d.boss, d.bossPhase) : null,
      limiter: { threshold: LIMITER.threshold, ratio: LIMITER.ratio, trim: r4(limiterTrim()), reduction: lim ? r4(lim.reduction) : null },
      cpu: p.cpuStats(),
    };
  }

  /** Every sfx, loop, ambience, music and context event since the last call (`debug.audio('log')`); clears the log. */
  drainLog(): { events: AudioLogEvent[]; dropped: number } {
    return this.log.drain();
  }

  /**
   * P7-098: making the AudioContext blocks the main thread for about 150 ms (the audio device starts). Made by the first
   * blip, that landed in play: the connector's first drip a second into the pipe. It is made in an idle moment after the
   * first user gesture instead (the same rule: no context before one), usually on the title or a menu.
   */
  private warmOnGesture(): void {
    if (this.deps.context || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const make = (): void => {
      const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      const warm = (): void => {
        this.getContext();
        warmChatter();
      };
      if (typeof idle === 'function') idle(warm, { timeout: 1000 });
      else setTimeout(warm, 0);
    };
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (ua?.hasBeenActive) return make();
    const once = (): void => {
      window.removeEventListener('pointerdown', once, true);
      window.removeEventListener('keydown', once, true);
      make();
    };
    window.addEventListener('pointerdown', once, true);
    window.addEventListener('keydown', once, true);
  }

  private getContext(): AudioContext | null {
    try {
      if (this.deps.context) return this.deps.context();
      if (this.ctx) return this.ctx;
      const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
      if (ua && !ua.hasBeenActive) return null;
      const Ctor = window.AudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.ctxAfterGesture = userActivated() !== false;
      this.log.push({ t: this.now(), type: 'context', state: ctx.state as ProbeContextState });
      ctx.addEventListener?.('statechange', () => {
        this.log.push({ t: this.now(), type: 'context', state: ctx.state as ProbeContextState });
        this.runAway(this.away.context(ctx.state as AwayContextState)); // P7-352
      });
      if (ctx.state === 'suspended' && !this.away.silenced) void ctx.resume().catch(() => undefined);
      this.output(ctx);
      this.prewarmFoley(ctx);
      this.prewarmSynth(ctx);
      return ctx;
    } catch {
      return null;
    }
  }
}

/** `navigator.userActivation.hasBeenActive`, or null where the browser (or test) has no such API. */
function userActivated(): boolean | null {
  if (typeof navigator === 'undefined') return null;
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  return ua ? ua.hasBeenActive : null;
}

/**
 * Read when the module is evaluated, before the page's load event (main.ts imports this statically), so before any test
 * harness call: Playwright waits for load, and every page.evaluate after it counts as a user gesture.
 */
const GESTURE_AT_LOAD = userActivated();

async function defaultCreateSound(url: string, opts: { loop: boolean; volume: number }, route?: { ctx: AudioContext; input: AudioNode; send?: AudioNode | null }): Promise<SoundLike | null> {
  try {
    const { Howl, Howler } = await import('howler');
    // P2B-011: Howler plays through our context and master bus when it has none yet, so the meter hears files too.
    const h = Howler as unknown as { ctx?: AudioContext; masterGain?: GainNode };
    if (route && !h.ctx) {
      try {
        h.ctx = route.ctx;
        h.masterGain = route.ctx.createGain();
        h.masterGain.connect(route.input);
        // P2B-013: delivered files play through Howler's one master gain, so they share one send into the reverb
        // (footsteps and impacts level); per source sends for files need the mixer's own decode path.
        if (route.send) {
          const sg = route.ctx.createGain();
          sg.gain.value = 0.25;
          h.masterGain.connect(sg);
          sg.connect(route.send);
        }
      } catch {
        // Howler makes its own context instead.
      }
    }
    // P7-198: the registry hands out a WebM (Opus) or m4a (AAC) twin only after a real decode test passed in this browser;
    // Howler's own WebM test asks for Vorbis, so tell it the twin is playable.
    const twin = /\.(webm|m4a)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
    const codecs = (Howler as unknown as { _codecs?: Record<string, boolean> })._codecs;
    if (twin && codecs && !codecs[twin]) codecs[twin] = true;
    return await new Promise<SoundLike | null>((resolve) => {
      const h = new Howl({ src: [url], ...(twin ? { format: [twin] } : {}), loop: opts.loop, volume: opts.volume, onload: () => resolve(h), onloaderror: () => resolve(null) });
    });
  } catch {
    return null;
  }
}

const clockMs = (): number => (typeof performance !== 'undefined' ? performance.now() : 0);

/** The shared bus for the running game; main.ts wires the asset registry in. */
export function createAudioBus(urlFor: (id: string) => string | null): AudioBus {
  return new AudioBus({ urlFor: (id) => urlFor(id) });
}
