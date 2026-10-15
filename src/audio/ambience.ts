/**
 * Ambience mixer (P2B-012). The region runtime hands the active region's `AmbienceSpec[]` here (on `region:loaded`); the
 * mixer starts one loop per source that is within its radius of the listener, through the audio bus's master.
 *
 * - Point sources: equal-power stereo pan from the listener (the camera's position and yaw, set every step) and an
 *   inverse-distance gain: full inside 20 percent of the radius, silent at the radius (`distanceGain`).
 * - Beds (radius 15 m or more, or `bed: true`, e.g. rain on the arcade roof): not positional; full over most of the
 *   radius, a slow pan drift, one loop per id however many specs share it.
 * - A source outside its radius is not started (no nodes, no cost); one that leaves its radius is stopped.
 * - Every loop fades in and out over 0.8 s on an equal-power curve; a region swap (and a connector hand over, which is a
 *   swap too) fades the old region's loops out while the new region's fade in, so the summed power holds.
 * - `stopAll` (quit to title) removes every loop at once (their nodes ramp down by themselves).
 *
 * The mixing logic is pure and drives `AmbienceVoice`s from a backend, so vitest covers it with fakes; `webAudioBackend`
 * is the browser one (a delivered file decoded once per id, else the procedural placeholder of `placeholders.ts`).
 */
import type { Vec3Tuple } from '../core/events';
import { OPEN, type OcclusionValue } from './occlusion';
import { placeholderBuffer } from './placeholders';
import { panFor, r4 } from './probe';
import { SEND } from './reverb';

/** One looping source of a region (the same shape as `AmbienceSpec` in src/world/region.ts). */
export interface AmbienceSource {
  id: string;
  pos: Vec3Tuple;
  radius: number;
  /** A bed (not positional, slow pan). Default: radius 15 m or more. */
  bed?: boolean;
}

export const AMBIENCE_FADE_SEC = 0.8;
/** Inside this fraction of the radius a point source plays at full gain. */
export const FULL_FRACTION = 0.2;
/** A source with this radius or more is a bed unless it says otherwise. */
export const BED_RADIUS = 15;
/** A bed is full until this fraction of its radius, then fades (equal power) to silence at the radius. */
const BED_FULL_FRACTION = 0.7;
/** A loop starts a little inside its radius and stops at it, so a rat on the edge does not start and stop it each step. */
const START_FRACTION = 0.98;
/** The bed pan drifts this far (of hard left or right) over this many seconds. */
const BED_PAN_DEPTH = 0.3;
const BED_PAN_PERIOD = 23;
/** Closer than this a point source's pan eases to the centre (no hard pan when the source is on the listener). */
const PAN_NEAR = 0.3;

/** Gain of a point source at distance `d` with radius `radius`: 1 within 20 percent, (R/d - 1) / 4 after, 0 at R. */
export function distanceGain(d: number, radius: number): number {
  if (!(radius > 0) || !(d < radius)) return 0;
  const ref = FULL_FRACTION * radius;
  if (d <= ref) return 1;
  return Math.max(0, Math.min(1, (radius / d - 1) / (1 / FULL_FRACTION - 1)));
}

/** Gain of a bed at distance `d`: full to 70 percent of the radius, then an equal-power fade to 0 at the radius. */
export function bedGain(d: number, radius: number): number {
  if (!(radius > 0) || !(d < radius)) return 0;
  const from = BED_FULL_FRACTION * radius;
  if (d <= from) return 1;
  return Math.cos(((d - from) / (radius - from)) * (Math.PI / 2));
}

/** Equal-power fade envelope of fade progress `x` (0 silent to 1 full): sin(x pi/2). An outgoing loop runs x down. */
export function fadeCurve(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return Math.sin(c * (Math.PI / 2));
}

export const isBed = (s: AmbienceSource): boolean => s.bed ?? s.radius >= BED_RADIUS;

/** A playing loop's output, as the backend made it. */
export interface AmbienceVoice {
  /**
   * Final linear gain (envelope, distance, volumes and the occlusion drop), pan (-1 left to 1 right) and, P2B-014, the
   * occlusion low-pass cutoff (Hz; 20 kHz open).
   */
  set(gain: number, pan: number, cutoff?: number): void;
  /** Ramps to silence over `fadeSec` and frees its nodes. */
  stop(fadeSec: number): void;
}

/** Starts a loop of `id`; null when there is no audio context yet (the mixer tries again on the next update). */
export type AmbienceBackend = (id: string, o: { bed: boolean; key: string }) => AmbienceVoice | null;

export interface AmbienceMixerDeps {
  backend: AmbienceBackend;
  /** The ambience channel volume times master (0..1). */
  volume: () => number;
  /** Seconds for the fades (wall clock in the game, so fades run at the same speed under any time scale). */
  now: () => number;
  /** The probe's log (bus `ambience:start` and `ambience:stop`). */
  log?: (e: { type: 'ambience:start' | 'ambience:stop'; id: string; pos?: Vec3Tuple | null; gain?: number }) => void;
  /** P2B-014: occlusion of point sources (beds are not positional: always open). */
  occlusion?: { track(key: string, pos: Vec3Tuple): OcclusionValue; release(key: string): void };
}

interface Loop {
  key: string;
  id: string;
  bed: boolean;
  region: string;
  /** Specs of this loop (several for a bed with one id). */
  specs: AmbienceSource[];
  voice: AmbienceVoice | null;
  /** Fade progress 0..1 and its direction (+1 in, -1 out). */
  x: number;
  dir: 1 | -1;
  /** Distance part of the gain, pan and distance of the last update (frozen once the loop leaves with its region). */
  dist: number;
  pan: number;
  d: number;
  pos: Vec3Tuple | null;
  gain: number;
  /** P2B-014: the occlusion it plays with (frozen once it leaves). */
  occ: OcclusionValue;
}

export interface AmbienceProbeLoop {
  id: string;
  key: string;
  channel: 'ambience';
  gain: number;
  pan: number;
  distance: number;
  occlusion: number;
  /** P2B-014: the occlusion low-pass cutoff (Hz) and the gain heard after the occlusion drop. */
  cutoff: number;
  heard: number;
  send: number;
  pos: Vec3Tuple | null;
  bed: boolean;
  /** The fade envelope 0..1 (1: fully in) and whether it is fading out with the region it belonged to. */
  fade: number;
  leaving: boolean;
  region: string;
}

export class AmbienceMixer {
  private region: string | null = null;
  private sources: AmbienceSource[] = [];
  /** Loops of the current region by key, and loops fading out (left regions, sources out of range). */
  private readonly current = new Map<string, Loop>();
  private readonly leaving: Loop[] = [];
  private readonly listener: { pos: Vec3Tuple; forward: Vec3Tuple } = { pos: [0, 0, 0], forward: [0, 0, -1] };
  private hasListener = false;
  private startBudget = 1;
  private last: number | null = null;
  /** Counts for tests: voices started and stopped. */
  readonly stats = { started: 0, stopped: 0 };

  constructor(private readonly deps: AmbienceMixerDeps) {}

  get regionId(): string | null {
    return this.region;
  }

  /** The listener: the camera's position and its view direction (only the yaw counts: the pan is horizontal). */
  setListener(pos: Vec3Tuple, forward: Vec3Tuple): void {
    this.listener.pos = [pos[0], pos[1], pos[2]];
    const len = Math.hypot(forward[0], forward[2]);
    if (len > 1e-6) this.listener.forward = [forward[0] / len, 0, forward[2] / len];
    this.hasListener = true;
  }

  listenerPose(): { pos: Vec3Tuple; forward: Vec3Tuple } {
    return { pos: [...this.listener.pos], forward: [...this.listener.forward] };
  }

  /**
   * The active region's sources. A new region (or the same one loaded again) cross-fades: every loop playing now fades
   * out where it is, the new region's loops in range fade in on the next update.
   */
  setRegion(region: string, sources: readonly AmbienceSource[]): void {
    for (const l of this.current.values()) this.retire(l);
    this.current.clear();
    this.region = region;
    this.sources = sources.map((s) => ({ ...s, pos: [s.pos[0], s.pos[1], s.pos[2]] }));
    this.hasListener = false;
  }

  /** Quit to title: every loop stops (its nodes ramp down over the fade by themselves) and the region is dropped. */
  stopAll(): void {
    for (const l of [...this.current.values(), ...this.leaving]) this.kill(l, AMBIENCE_FADE_SEC);
    this.current.clear();
    this.leaving.length = 0;
    this.region = null;
    this.sources = [];
  }

  /** Each step: fades, distances and pans; starts sources that came in range, stops the ones that left it. */
  update(): void {
    const now = this.deps.now();
    const dt = this.last === null ? 0 : Math.max(0, Math.min(0.5, now - this.last));
    this.last = now;
    const step = dt / AMBIENCE_FADE_SEC;
    const vol = Math.max(0, this.deps.volume());

    // The current region: what is in range now (one entry per point source, one per bed id with its loudest spec).
    if (this.region !== null && this.hasListener) {
      const want = new Map<string, { id: string; bed: boolean; specs: AmbienceSource[]; dist: number; d: number; pos: Vec3Tuple | null }>();
      this.sources.forEach((s, i) => {
        const bed = isBed(s);
        const key = bed ? `bed:${s.id}` : `${s.id}#${i}`;
        const d = Math.hypot(s.pos[0] - this.listener.pos[0], s.pos[1] - this.listener.pos[1], s.pos[2] - this.listener.pos[2]);
        const playing = this.current.has(key);
        const inRange = d < s.radius * (playing ? 1 : START_FRACTION);
        if (!inRange) return;
        const g = bed ? bedGain(d, s.radius) : distanceGain(d, s.radius);
        const w = want.get(key);
        if (!w) want.set(key, { id: s.id, bed, specs: [s], dist: g, d, pos: bed ? null : s.pos });
        else {
          w.specs.push(s);
          if (g > w.dist) {
            w.dist = g;
            w.d = d;
          }
        }
      });
      // Out of range: stop (the gain there is already about 0).
      for (const [key, l] of this.current) {
        if (want.has(key)) continue;
        this.current.delete(key);
        this.deps.occlusion?.release(key);
        this.kill(l, 0.05);
      }
      for (const [key, w] of want) {
        let l = this.current.get(key);
        if (!l) {
          l = { key, id: w.id, bed: w.bed, region: this.region, specs: w.specs, voice: null, x: 0, dir: 1, dist: 0, pan: 0, d: w.d, pos: w.pos, gain: 0, occ: OPEN };
          this.current.set(key, l);
          this.deps.log?.({ type: 'ambience:start', id: w.id, pos: w.pos, gain: 0 });
        }
        l.dist = w.dist;
        l.d = w.d;
        // P2B-014: a point source behind a wall is muffled and quieter (beds are everywhere: open).
        l.occ = !w.bed && w.pos && this.deps.occlusion ? this.deps.occlusion.track(key, w.pos) : OPEN;
        l.pan = w.bed ? BED_PAN_DEPTH * Math.sin((2 * Math.PI * now) / BED_PAN_PERIOD + (hash01(w.id) * 2 * Math.PI)) : this.panOf(w.pos as Vec3Tuple, w.d);
      }
    }

    // At most one new voice per update: a first placeholder synthesizes for up to 10 ms, so the three loops of a region
    // entered start over three steps, never in one frame (the swap frame least of all).
    this.startBudget = 1;
    for (const l of this.current.values()) {
      l.x = Math.min(1, l.x + step);
      this.drive(l, vol);
    }
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const l = this.leaving[i] as Loop;
      l.x = Math.max(0, l.x - step);
      if (l.x <= 0) {
        this.leaving.splice(i, 1);
        this.kill(l, 0.02);
        continue;
      }
      this.drive(l, vol, false);
    }
  }

  private panOf(pos: Vec3Tuple, d: number): number {
    const p = panFor({ pos: this.listener.pos, forward: this.listener.forward, up: [0, 1, 0] }, pos);
    return p * Math.min(1, d / PAN_NEAR);
  }

  private drive(l: Loop, vol: number, mayStart = true): void {
    l.gain = fadeCurve(l.x) * l.dist * vol;
    if (!l.voice && mayStart && this.startBudget > 0) {
      this.startBudget--;
      l.voice = this.deps.backend(l.id, { bed: l.bed, key: l.key });
      if (l.voice) this.stats.started++;
    }
    l.voice?.set(l.gain * l.occ.gain, l.pan, l.occ.cutoff);
  }

  /** Moves a loop of the current region to the leaving list: it fades out with its distance and pan frozen. */
  private retire(l: Loop): void {
    l.dir = -1;
    this.deps.occlusion?.release(l.key);
    this.leaving.push(l);
  }

  private kill(l: Loop, fadeSec: number): void {
    if (l.voice) {
      l.voice.stop(fadeSec);
      this.stats.stopped++;
      l.voice = null;
    }
    this.deps.log?.({ type: 'ambience:stop', id: l.id });
  }

  /** The probe's view: every loop of the current region and every one fading out. */
  probeLoops(): AmbienceProbeLoop[] {
    const out: AmbienceProbeLoop[] = [];
    const add = (l: Loop, leaving: boolean): void => {
      out.push({
        id: l.id,
        key: l.key,
        channel: 'ambience',
        gain: r4(l.gain),
        pan: r4(l.pan),
        distance: r4(l.d),
        occlusion: r4(l.occ.occlusion),
        cutoff: Math.round(l.occ.cutoff),
        heard: r4(l.gain * l.occ.gain),
        send: SEND.ambience,
        pos: l.pos,
        bed: l.bed,
        fade: r4(fadeCurve(l.x)),
        leaving,
        region: l.region,
      });
    };
    for (const l of this.current.values()) add(l, false);
    for (const l of this.leaving) add(l, true);
    return out;
  }

  /** Loops alive (current and fading out), for tests. */
  get size(): number {
    return this.current.size + this.leaving.length;
  }
}

function hash01(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export interface WebAudioHost {
  /** The bus's context, or null before the first user gesture. */
  context: () => AudioContext | null;
  /** The bus's master input for a context. */
  output: (ctx: AudioContext) => AudioNode;
  /** URL of a delivered file in the manifest, or null (then the procedural placeholder plays). */
  urlFor: (id: string) => string | null;
  /** P2B-013: the reverb's send input of a context (null: no reverb, dry). */
  send?: (ctx: AudioContext) => AudioNode | null;
}

/**
 * The browser backend: a looping AudioBufferSourceNode into a low-pass (P2B-014 occlusion), a gain and an equal-power
 * StereoPannerNode, into the master bus; the gain also feeds the reverb's send input at the ambience send (P2B-013). The
 * buffer is the delivered file (fetched and decoded once per id) or the placeholder. Gain changes glide over 30 ms (no
 * zipper noise). A fake context without these nodes (tests) gets no voice.
 */
export function webAudioBackend(host: WebAudioHost): AmbienceBackend {
  const decoded = new Map<string, Promise<AudioBuffer | null>>();
  const fileBuffer = (ctx: AudioContext, id: string, url: string): Promise<AudioBuffer | null> => {
    let p = decoded.get(id);
    if (!p) {
      p = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => null);
      decoded.set(id, p);
    }
    return p;
  };
  return (id, o) => {
    const ctx = host.context();
    if (!ctx || typeof ctx.createBufferSource !== 'function' || typeof ctx.createStereoPanner !== 'function' || typeof ctx.createBiquadFilter !== 'function') return null;
    try {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 20000;
      lp.Q.value = 0.5;
      lp.connect(gain);
      gain.connect(pan);
      pan.connect(host.output(ctx));
      const sendIn = host.send?.(ctx) ?? null;
      let sendGain: GainNode | null = null;
      if (sendIn) {
        sendGain = ctx.createGain();
        sendGain.gain.value = SEND.ambience;
        gain.connect(sendGain);
        sendGain.connect(sendIn);
      }
      let src: AudioBufferSourceNode | null = null;
      let stopped = false;
      const play = (buf: AudioBuffer): void => {
        if (stopped) return;
        src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(lp);
        // Start somewhere in the loop (by key) so two loops of one id (two drips) do not play in step.
        src.start(ctx.currentTime, hash01(o.key) * buf.duration);
      };
      const url = host.urlFor(id);
      if (url) void fileBuffer(ctx, id, url).then((b) => play(b ?? placeholderBuffer(ctx, id)));
      else play(placeholderBuffer(ctx, id));
      let lastGain = -1;
      let lastPan = 2;
      let lastCut = 20000;
      return {
        set(g: number, p: number, cutoff = 20000): void {
          if (stopped) return;
          const t = ctx.currentTime;
          if (Math.abs(cutoff - lastCut) > lastCut * 0.01) {
            lp.frequency.setTargetAtTime(cutoff, t, 0.02);
            lastCut = cutoff;
          }
          if (Math.abs(g - lastGain) > 1e-5) {
            gain.gain.setTargetAtTime(g, t, 0.03);
            lastGain = g;
          }
          if (Math.abs(p - lastPan) > 1e-3) {
            pan.pan.setTargetAtTime(p, t, 0.05);
            lastPan = p;
          }
        },
        stop(fadeSec: number): void {
          if (stopped) return;
          stopped = true;
          const t = ctx.currentTime;
          const end = t + Math.max(0.01, fadeSec);
          gain.gain.cancelScheduledValues(t);
          gain.gain.setValueAtTime(gain.gain.value, t);
          gain.gain.linearRampToValueAtTime(0, end);
          const s = src as AudioBufferSourceNode | null;
          const free = (): void => {
            lp.disconnect();
            gain.disconnect();
            pan.disconnect();
            sendGain?.disconnect();
          };
          if (s) {
            s.onended = free;
            s.stop(end + 0.02);
          } else setTimeout(free, (end - t) * 1000 + 50);
        },
      };
    } catch {
      return null;
    }
  };
}
