import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import { blipFor } from './blip';

export type AudioChannel = 'master' | 'music' | 'sfx' | 'voice' | 'ambience';

/** Minimal slice of a Howl we use, so tests can fake it. */
export interface SoundLike {
  play(): number | void;
  stop(): void;
  volume(v?: number): unknown;
  duration(): number;
  loop(v?: boolean): unknown;
  once(event: string, fn: () => void): unknown;
  unload(): void;
}

export interface AudioDeps {
  /** URL of a delivered file, or null when there is none yet (then sfx blip and voice stays silent). */
  urlFor: (id: string) => string | null;
  /** Creates a sound for a URL. Default: Howler, loaded on first use. */
  createSound?: (url: string, opts: { loop: boolean; volume: number }) => Promise<SoundLike | null>;
  /** Audio context for blips. Default: a lazily created AudioContext once the user has interacted with the page. */
  context?: () => AudioContext | null;
}

export interface VoiceHandle {
  /** Playing a real file. False for a missing file (silent; subtitles use their estimated time). */
  readonly real: boolean;
  /** Length of the file in seconds once known, null when there is no file. */
  duration: Promise<number | null>;
  stop(): void;
}

const SILENT_VOICE: VoiceHandle = { real: false, duration: Promise.resolve(null), stop: () => undefined };

/**
 * Game audio. Channels: master, music, sfx, voice, ambience (0..1 volumes). Ids refer to delivered files in the asset
 * manifest. A missing sfx file plays a soft synthesized blip, a missing voice file plays nothing, music and ambience
 * with no file are silent. Nothing here ever requests a file that is not in the manifest, so no network error and no
 * console output.
 */
export class AudioBus {
  private readonly volumes: Record<AudioChannel, number> = { master: 0.8, music: 0.6, sfx: 0.9, voice: 1, ambience: 0.7 };
  private ctx: AudioContext | null = null;
  private listener: Vec3Tuple = [0, 0, 0];
  private readonly cache = new Map<string, Promise<SoundLike | null>>();
  private readonly loops = new Map<string, () => void>();
  private currentVoice: VoiceHandle | null = null;
  private music_: { id: string; sound: SoundLike } | null = null;
  /** Counters for tests and the debug overlay. */
  readonly stats = { blips: 0, files: 0, voiceMissing: 0 };

  constructor(private readonly deps: AudioDeps) {}

  /** Plays the bus's `sfx:play` events. Returns the unsubscribe. */
  attach(bus: EventBus<GameEvents>): () => void {
    this.warmOnGesture();
    return bus.on('sfx:play', (e) => {
      if (e.loop === 'stop') return this.stopLoop(e.id);
      this.sfx(e.id, { pos: e.pos, ...(e.gain !== undefined ? { gain: e.gain } : {}), ...(e.loop === 'start' ? { loop: true } : {}) });
    });
  }

  setVolume(channel: AudioChannel, v: number): void {
    this.volumes[channel] = Math.min(1, Math.max(0, v));
  }

  volume(channel: AudioChannel): number {
    return this.volumes[channel];
  }

  /** Where the listener (the rat) is; sounds with a position get quieter with distance. */
  setListener(pos: Vec3Tuple): void {
    this.listener = pos;
  }

  /** Distance falloff: full volume within 1 m, then 1 / (1 + 0.5 d) so a rat sized world still carries sound. */
  private attenuate(pos?: Vec3Tuple): number {
    if (!pos) return 1;
    const d = Math.hypot(pos[0] - this.listener[0], pos[1] - this.listener[1], pos[2] - this.listener[2]);
    return d <= 1 ? 1 : 1 / (1 + 0.5 * (d - 1));
  }

  sfx(id: string, opts: { pos?: Vec3Tuple; gain?: number; loop?: boolean } = {}): void {
    const gain = (opts.gain ?? 1) * this.attenuate(opts.pos) * this.volumes.sfx * this.volumes.master;
    if (gain <= 0.0005) return;
    if (opts.loop) return this.startLoop(id, gain);
    const url = this.deps.urlFor(id);
    if (url) {
      this.stats.files++;
      void this.sound(url, false, gain).then((s) => {
        if (!s) return;
        s.volume(gain);
        s.play();
      });
    } else this.blip(id, gain);
  }

  private startLoop(id: string, gain: number): void {
    if (this.loops.has(id)) return;
    const url = this.deps.urlFor(id);
    if (url) {
      let stopped = false;
      let snd: SoundLike | null = null;
      void this.sound(url, true, gain).then((s) => {
        snd = s;
        if (!s) return;
        if (stopped) return s.stop();
        s.loop(true);
        s.volume(gain);
        s.play();
      });
      this.loops.set(id, () => {
        stopped = true;
        snd?.stop();
      });
      return;
    }
    // No file: a slow soft blip train stands in for the loop.
    this.blip(id, gain);
    const timer = setInterval(() => this.blip(id, gain), 280);
    this.loops.set(id, () => clearInterval(timer));
  }

  stopLoop(id: string): void {
    this.loops.get(id)?.();
    this.loops.delete(id);
  }

  /** Plays a voice line by id. Silent (and quiet in the console) when the file has not been delivered. */
  voice(id: string): VoiceHandle {
    this.currentVoice?.stop();
    this.currentVoice = null;
    const url = this.deps.urlFor(id);
    if (!url) {
      this.stats.voiceMissing++;
      return SILENT_VOICE;
    }
    this.stats.files++;
    let stopped = false;
    let snd: SoundLike | null = null;
    const gain = this.volumes.voice * this.volumes.master;
    const duration = this.sound(url, false, gain).then((s) => {
      snd = s;
      if (!s) return null;
      if (stopped) {
        s.stop();
        return null;
      }
      s.volume(gain);
      s.play();
      const d = s.duration();
      return Number.isFinite(d) && d > 0 ? d : null;
    });
    const handle: VoiceHandle = {
      real: true,
      duration,
      stop: () => {
        stopped = true;
        snd?.stop();
      },
    };
    this.currentVoice = handle;
    return handle;
  }

  /** Starts a music track (one at a time, no crossfade yet). No file: silence. */
  music(id: string, _opts: { layer?: number } = {}): void {
    if (this.music_?.id === id) return;
    this.music_?.sound.stop();
    this.music_ = null;
    const url = this.deps.urlFor(id);
    if (!url) return;
    const gain = this.volumes.music * this.volumes.master;
    void this.sound(url, true, gain).then((s) => {
      if (!s) return;
      s.loop(true);
      s.volume(gain);
      s.play();
      this.music_ = { id, sound: s };
    });
  }

  stopMusic(): void {
    this.music_?.sound.stop();
    this.music_ = null;
  }

  private sound(url: string, loop: boolean, volume: number): Promise<SoundLike | null> {
    const key = `${url}|${loop}`;
    let p = this.cache.get(key);
    if (!p) {
      const make = this.deps.createSound ?? defaultCreateSound;
      p = make(url, { loop, volume }).catch(() => null);
      this.cache.set(key, p);
    }
    return p;
  }

  /** A soft synthesized blip. Skipped quietly until the page has had a user gesture (browsers block audio before). */
  private blip(id: string, gain: number): void {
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
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + p.duration + 0.02);
    this.stats.blips++;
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
      if (typeof idle === 'function') idle(() => void this.getContext(), { timeout: 1000 });
      else setTimeout(() => void this.getContext(), 0);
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
      this.ctx = new Ctor();
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      return this.ctx;
    } catch {
      return null;
    }
  }
}

async function defaultCreateSound(url: string, opts: { loop: boolean; volume: number }): Promise<SoundLike | null> {
  try {
    const { Howl } = await import('howler');
    return await new Promise<SoundLike | null>((resolve) => {
      const h = new Howl({ src: [url], loop: opts.loop, volume: opts.volume, onload: () => resolve(h), onloaderror: () => resolve(null) });
    });
  } catch {
    return null;
  }
}

/** The shared bus for the running game; main.ts wires the asset registry in. */
export function createAudioBus(urlFor: (id: string) => string | null): AudioBus {
  return new AudioBus({ urlFor: (id) => urlFor(id) });
}
