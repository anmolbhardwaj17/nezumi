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
 * - P2B-018: a source may carry a base `gain`, be scaled by the weather's rain (`rain`: the level eases over a weather
 *   change at RAIN_RATE a second, so rain swells and dies away smoothly), play only under some times and weathers (`when`),
 *   be left out on Low (`low: false`) or follow a one-shot's swell envelope (`env`, the train's rumble). A source whose
 *   conditions stop holding fades out like a swap (0.8 s); one whose rain or envelope reaches 0 stops.
 *
 * The mixing logic is pure and drives `AmbienceVoice`s from a backend, so vitest covers it with fakes; `webAudioBackend`
 * is the browser one (a delivered file decoded once per id, else the procedural placeholder of `placeholders.ts`).
 */
import type { Vec3Tuple } from '../core/events';
import { RAIN_TRIM, isRainLayer, rainStackScale } from './rainMix';
import { conditionsMatch, rainLevel, type AmbienceConditions, type AmbienceWhen } from './ambienceData';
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
  /** P2B-018: linear gain before distance and volumes (default 1). */
  gain?: number;
  /** P2B-018: scaled by the weather's rain (clear 0, rain 0.6, heavy rain 1.0), eased over a weather change. */
  rain?: boolean;
  /** P2B-018: plays only under these times and weathers. */
  when?: AmbienceWhen;
  /** P2B-018: false: not on Low. */
  low?: boolean;
  /** P2B-018: follows a named one-shot swell envelope (plays only while it is above 0). */
  env?: string;
  /**
   * P3-025: a bed that fills a room (min and max corners, world m): full anywhere inside the box, an equal-power fade to
   * silence `radius` m outside it (`boxBedGain`). The pachinko hall's roar fills the hall like its masking zones and is gone
   * two walls away, which no sphere round one point can do. Beds only.
   */
  box?: readonly [Vec3Tuple, Vec3Tuple];
}

/** P2B-018: how fast the rain level follows a weather change (per second): clear to heavy rain in 4 s. */
export const RAIN_RATE = 0.25;
/** Under this a rain or swell loop is not started (and one playing stops). */
const LEVEL_FLOOR = 0.001;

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

/** P3-025: distance from `p` to a box (0 inside it). Pure. */
export function boxDistance(box: readonly [Vec3Tuple, Vec3Tuple], p: Vec3Tuple): number {
  const [a, b] = box;
  const dx = Math.max(a[0] - p[0], 0, p[0] - b[0]);
  const dy = Math.max(a[1] - p[1], 0, p[1] - b[1]);
  const dz = Math.max(a[2] - p[2], 0, p[2] - b[2]);
  return Math.hypot(dx, dy, dz);
}

/** P3-025: gain of a box bed `d` m outside its box: full inside, an equal-power fade to 0 at `fade` m out. Pure. */
export function boxBedGain(d: number, fade: number): number {
  if (d <= 0) return 1;
  if (!(fade > 0) || !(d < fade)) return 0;
  return Math.cos((d / fade) * (Math.PI / 2));
}

/** The distance the mixer uses for a source: to its box for a box bed, else to its point. Pure. */
export function sourceDistance(s: Pick<AmbienceSource, 'pos' | 'box'>, p: Vec3Tuple): number {
  return s.box ? boxDistance(s.box, p) : Math.hypot(s.pos[0] - p[0], s.pos[1] - p[1], s.pos[2] - p[2]);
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
  /** P2B-018: a named swell envelope's value now (the one-shot scheduler's train rumble), 0 when none runs. */
  envelope?: (name: string) => number;
  /**
   * P2B-027: the rain loops' gain factor from the region's wind gusts now (`windRainGainAt`, on sim time, the same numbers
   * the cloth sways by), about 0.82 to 1.18; none: 1. The rain level itself (`rain`) is not changed.
   */
  gust?: (region: string) => number;
  /**
   * P7-195: every loop's gain factor now (1, less while a voice or chatter line plays; `MusicDirector.ambienceVoiceDuckGain`).
   * P7-355 had it on the rain layers alone; the depth is the same, so a rain layer under a voice is where it was.
   */
  voiceDuck?: () => number;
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
  /** P2B-018: base gain x rain x envelope (frozen once it leaves) and the rain level part (null: not a rain loop). */
  level: number;
  rain: number | null;
  /** P7-355: a rain layer (trimmed, capped with the others and ducked under a voice line). */
  rainLayer: boolean;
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
  /** P2B-018: the loop's level apart from distance and volumes (base gain x rain x swell); `rain` the rain level (null: not a rain loop). */
  level: number;
  rain: number | null;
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
  /** P2B-018: the conditions (time, weather, Low) and the rain level easing to the weather's. */
  private cond: { time: string; weather: string; low: boolean } = { time: 'night', weather: 'clear', low: false };
  private rainNow = 0;
  private rainSnap = true;
  /** P7-355: the gain factor the rain layers got in the last update: the trim, the stack cap's scale and the voice duck. */
  private rainK = { trim: RAIN_TRIM, cap: 1, duck: 1, sum: 0 };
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
    // A new region starts at its weather's rain (its loops fade in anyway); only a change while in it eases.
    this.rainSnap = true;
  }

  /** P2B-018: the time, weather and quality the sources are judged by (each step; a change fades loops in and out). */
  setConditions(time: string, weather: string, low: boolean): void {
    this.cond.time = time;
    this.cond.weather = weather;
    this.cond.low = low;
  }

  /** P2B-018: the conditions with the rain level now (the one-shot scheduler uses the same). */
  conditions(): AmbienceConditions {
    return { ...this.cond, rain: this.rainNow };
  }

  /** P2B-018: the rain level now and the weather's target. */
  rainState(): { weather: string; target: number; level: number } {
    return { weather: this.cond.weather, target: rainLevel(this.cond.weather), level: r4(this.rainNow) };
  }

  /** P2B-018: the level of a source apart from distance (base gain x rain x envelope); 0 when it must not play. */
  private levelOf(s: AmbienceSource): number {
    if (!conditionsMatch(s.when, s.low, this.cond)) return 0;
    let g = s.gain ?? 1;
    if (s.rain) g *= this.rainNow * (this.region !== null ? (this.deps.gust?.(this.region) ?? 1) : 1);
    if (s.env) g *= this.deps.envelope?.(s.env) ?? 0;
    return g;
  }

  /** P2B-018: the current region's sources that pass their conditions now (in range or not), for the probe. */
  activeSources(): Array<{ id: string; key: string; inRange: boolean; playing: boolean; level: number }> {
    const out: Array<{ id: string; key: string; inRange: boolean; playing: boolean; level: number }> = [];
    const seen = new Set<string>();
    this.sources.forEach((s, i) => {
      const lv = this.levelOf(s);
      if (!(lv > LEVEL_FLOOR)) return;
      const bed = isBed(s);
      const key = bed ? `bed:${s.id}` : `${s.id}#${i}`;
      if (seen.has(key)) return;
      seen.add(key);
      // In range by the mixer's own rule: a loop starts a little inside its radius and stops at it.
      const playing = this.current.has(key);
      const reach = (o: AmbienceSource): boolean => sourceDistance(o, this.listener.pos) < o.radius * (playing ? 1 : START_FRACTION);
      out.push({ id: s.id, key, inRange: bed ? this.sources.some((o) => o.id === s.id && isBed(o) && reach(o)) : reach(s), playing, level: r4(lv) });
    });
    return out;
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
    // P2B-018: the rain level eases to the weather's (snapped on a region's first update).
    const rainTarget = rainLevel(this.cond.weather);
    if (this.rainSnap && this.hasListener) {
      this.rainNow = rainTarget;
      this.rainSnap = false;
    } else if (!this.rainSnap) {
      const k = RAIN_RATE * dt;
      this.rainNow = this.rainNow < rainTarget ? Math.min(rainTarget, this.rainNow + k) : Math.max(rainTarget, this.rainNow - k);
    }

    // The current region: what is in range now (one entry per point source, one per bed id with its loudest spec).
    if (this.region !== null && this.hasListener) {
      const want = new Map<string, { id: string; bed: boolean; specs: AmbienceSource[]; dist: number; d: number; pos: Vec3Tuple | null; level: number; rain: number | null }>();
      // Sources whose conditions or level stopped holding while in range: they fade out (not a 50 ms cut).
      const lapsed = new Set<string>();
      this.sources.forEach((s, i) => {
        const bed = isBed(s);
        const key = bed ? `bed:${s.id}` : `${s.id}#${i}`;
        const d = sourceDistance(s, this.listener.pos);
        const playing = this.current.has(key);
        const inRange = d < s.radius * (playing ? 1 : START_FRACTION);
        if (!inRange) return;
        const level = this.levelOf(s);
        if (!(level > LEVEL_FLOOR)) {
          if (playing) lapsed.add(key);
          return;
        }
        const g = bed ? (s.box ? boxBedGain(d, s.radius) : bedGain(d, s.radius)) : distanceGain(d, s.radius);
        const w = want.get(key);
        if (!w) want.set(key, { id: s.id, bed, specs: [s], dist: g, d, pos: bed ? null : s.pos, level, rain: s.rain ? this.rainNow : null });
        else {
          w.specs.push(s);
          if (g > w.dist) {
            w.dist = g;
            w.d = d;
          }
        }
      });
      for (const [key, l] of this.current) {
        if (want.has(key)) continue;
        this.current.delete(key);
        this.deps.occlusion?.release(key);
        // A loop whose condition lapsed fades out where it is; out of range it stops (the gain there is already about 0).
        if (lapsed.has(key)) this.retire(l);
        else this.kill(l, 0.05);
      }
      for (const [key, w] of want) {
        let l = this.current.get(key);
        if (!l) {
          l = { key, id: w.id, bed: w.bed, region: this.region, specs: w.specs, voice: null, x: 0, dir: 1, dist: 0, pan: 0, d: w.d, pos: w.pos, gain: 0, occ: OPEN, level: w.level, rain: w.rain, rainLayer: isRainLayer(w.id, w.specs.some((o) => o.rain === true)) };
          this.current.set(key, l);
          this.deps.log?.({ type: 'ambience:start', id: w.id, pos: w.pos, gain: 0 });
        }
        l.dist = w.dist;
        l.d = w.d;
        l.level = w.level;
        l.rain = w.rain;
        // P2B-014: a point source behind a wall is muffled and quieter (beds are everywhere: open).
        l.occ = !w.bed && w.pos && this.deps.occlusion ? this.deps.occlusion.track(key, w.pos) : OPEN;
        l.pan = w.bed ? BED_PAN_DEPTH * Math.sin((2 * Math.PI * now) / BED_PAN_PERIOD + (hash01(w.id) * 2 * Math.PI)) : this.panOf(w.pos as Vec3Tuple, w.d);
      }
    }

    // At most one new voice per update: a first placeholder synthesizes for up to 10 ms, so the three loops of a region
    // entered start over three steps, never in one frame (the swap frame least of all).
    this.startBudget = 1;
    for (const l of this.current.values()) l.x = Math.min(1, l.x + step);
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const l = this.leaving[i] as Loop;
      l.x = Math.max(0, l.x - step);
      if (l.x <= 0) {
        this.leaving.splice(i, 1);
        this.kill(l, 0.02);
      }
    }
    // P7-355: the rain layers heard together are capped; P7-195: every loop ducks while a voice line plays.
    const heard: number[] = [];
    for (const l of this.current.values()) if (l.rainLayer) heard.push(fadeCurve(l.x) * l.dist * l.level * RAIN_TRIM);
    for (const l of this.leaving) if (l.rainLayer) heard.push(fadeCurve(l.x) * l.dist * l.level * RAIN_TRIM);
    const cap = rainStackScale(heard);
    this.rainK = { trim: RAIN_TRIM, cap, duck: this.deps.voiceDuck?.() ?? 1, sum: Math.sqrt(heard.reduce((a, h) => a + h * h, 0)) };
    for (const l of this.current.values()) this.drive(l, vol);
    for (const l of this.leaving) this.drive(l, vol, false);
  }

  private panOf(pos: Vec3Tuple, d: number): number {
    const p = panFor({ pos: this.listener.pos, forward: this.listener.forward, up: [0, 1, 0] }, pos);
    return p * Math.min(1, d / PAN_NEAR);
  }

  private drive(l: Loop, vol: number, mayStart = true): void {
    const src = fadeCurve(l.x) * l.dist * l.level * vol * (l.rainLayer ? this.rainK.trim * this.rainK.cap : 1);
    l.gain = src * this.rainK.duck;
    if (!l.voice && mayStart && this.startBudget > 0) {
      this.startBudget--;
      l.voice = this.deps.backend(l.id, { bed: l.bed, key: l.key });
      if (l.voice) this.stats.started++;
    }
    // P7-195: the voice duck is a gain on the ambience bus (`AudioBus.frame`); `gain` (the probe's) has it, the source does not.
    l.voice?.set(src * l.occ.gain, l.pan, l.occ.cutoff);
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
        level: r4(l.level),
        rain: l.rain === null ? null : r4(l.rain),
      });
    };
    for (const l of this.current.values()) add(l, false);
    for (const l of this.leaving) add(l, true);
    return out;
  }

  /** P7-355, the probe: the rain layers' power sum (after the trim, before the cap and duck), the cap's scale and the voice duck now. */
  rainMix(): { layers: number; sum: number; cap: number; duck: number } {
    return { layers: [...this.current.values(), ...this.leaving].filter((l) => l.rainLayer).length, sum: r4(this.rainK.sum), cap: r4(this.rainK.cap), duck: r4(this.rainK.duck) };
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
