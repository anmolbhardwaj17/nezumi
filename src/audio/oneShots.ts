/**
 * Random ambience one-shots (P2B-018): a distant train every 40 to 70 s, a far bicycle bell, an alley cat, thunder in
 * heavy rain, a clatter in the kitchen overhead. Each one-shot of a region has an id, a min and max interval, a box its
 * position is drawn in, a gain range, a radius (it plays only when the player is that close to the drawn position) and
 * its length (`dur`): the same id never plays again before its last take is over (intervals are at least `dur`).
 *
 * The schedule runs on sim seconds and a seeded stream per id (never Math.random): the first play comes within the first
 * interval (`first`, default 0.1 to 1 of `min`), every later one `min` to `max` after the previous draw. A draw whose
 * conditions fail (time, weather, Low) or whose position is out of the player's radius is skipped and the next one drawn.
 * A one-shot may drive a swell: a named envelope (0..1, rising over 40 percent of its length, falling over the rest) that
 * the ambience mixer applies to a loop (the train's low rumble), lasting `swell.sec` (8 to 14 s for the train).
 * Pure: the audio bus plays what `update` asks for.
 */
import type { Vec3Tuple } from '../core/events';
import { rng } from './placeholders';
import { conditionsMatch, type AmbienceConditions, type AmbienceWhen } from './ambienceData';

export interface OneShotDef {
  id: string;
  /** Seconds between two plays of this id (sim time). */
  min: number;
  max: number;
  /** The box the position is drawn in (world meters, min and max corners). */
  box: [Vec3Tuple, Vec3Tuple];
  /** Linear gain range before distance and the volumes. */
  gain: [number, number];
  /** It plays only when the player is within this many meters of the drawn position; also its distance curve. */
  radius: number;
  /** Length of its take (s): the same id never overlaps itself. */
  dur: number;
  /** The first play's delay as fractions of `min` (default [0.1, 1]). */
  first?: [number, number];
  when?: AmbienceWhen;
  /** Gain scales with the weather's rain (0 clear: no play). */
  rain?: boolean;
  /** false: not on Low. */
  low?: boolean;
  /** A swell envelope this one-shot drives (the mixer applies it to the loops that name it). */
  swell?: { env: string; sec: [number, number] };
}

export interface OneShotPlay {
  id: string;
  pos: Vec3Tuple;
  /** The drawn gain (times the rain level for a rain one-shot); the bus adds distance and volumes. */
  gain: number;
  radius: number;
  t: number;
}

interface Slot {
  def: OneShotDef;
  r: () => number;
  next: number | null;
  last: number | null;
  busyUntil: number;
  plays: number;
  skipped: number;
  /** The previous play's drawn interval (for the probe). */
  interval: number | null;
}

interface Swell {
  start: number;
  sec: number;
  /** The one-shot that started it. */
  id: string;
  /** P2B-026: whether its peak (40 percent in) has been announced. */
  peaked: boolean;
}

/** P2B-026: where a swell peaks, as a share of its length (the rise is 40 percent). */
export const SWELL_PEAK = 0.4;

/** P2B-026: a swell reaching its peak (the train's rumble at its loudest: the arcade's light sweep peaks with it). */
export interface SwellPeak {
  env: string;
  id: string;
  /** Sim seconds of the peak step, and the exact peak (start + 0.4 x length). */
  t: number;
  peak: number;
}

export interface OneShotProbe {
  id: string;
  next: number | null;
  last: number | null;
  busyUntil: number;
  plays: number;
  skipped: number;
  min: number;
  max: number;
  /** The take's length (s): plays of one id are at least this far apart. */
  dur: number;
}

/** Envelope of a swell at progress u (0..1): smooth rise over 40 percent, smooth fall over the rest. */
export function swellShape(u: number): number {
  if (!(u > 0) || !(u < 1)) return 0;
  const s = (x: number): number => x * x * (3 - 2 * x);
  return u < SWELL_PEAK ? s(u / SWELL_PEAK) : s((1 - u) / (1 - SWELL_PEAK));
}

export class OneShotScheduler {
  private slots: Slot[] = [];
  private region: string | null = null;
  private readonly swells = new Map<string, Swell>();
  private t = 0;
  private loads = 0;
  private cond: AmbienceConditions = { time: 'night', weather: 'clear', low: false, rain: 0 };

  constructor(
    private readonly play: (p: OneShotPlay) => void,
    private readonly onPeak?: (p: SwellPeak) => void,
  ) {}

  get regionId(): string | null {
    return this.region;
  }

  /** A region's one-shots (a new seed for each load, so two visits do not repeat the same draws). */
  setRegion(region: string | null, defs: readonly OneShotDef[]): void {
    this.region = region;
    this.loads++;
    this.swells.clear();
    this.slots = defs.map((def) => ({ def, r: rng(seedOf(`${region}|${def.id}`) ^ Math.imul(this.loads, 0x9e3779b1)), next: null, last: null, busyUntil: -Infinity, plays: 0, skipped: 0, interval: null }));
  }

  setConditions(c: AmbienceConditions): void {
    this.cond = c;
  }

  /** Each step: plays what is due (sim seconds `t`; `player` the rat's feet, null: nothing plays). */
  update(t: number, player: Vec3Tuple | null): void {
    this.t = t;
    for (const s of this.slots) {
      const d = s.def;
      if (s.next === null) {
        const [a, b] = d.first ?? [0.1, 1];
        s.next = t + d.min * (a + (b - a) * s.r());
      }
      if (t < s.next) continue;
      const due = s.next;
      const interval = d.min + (d.max - d.min) * s.r();
      // Never before the last take is over (the data keeps min over dur, so this only guards a bad entry).
      s.next = Math.max(due + interval, s.busyUntil);
      s.interval = interval;
      const pos: Vec3Tuple = [lerp(d.box[0][0], d.box[1][0], s.r()), lerp(d.box[0][1], d.box[1][1], s.r()), lerp(d.box[0][2], d.box[1][2], s.r())];
      const g = lerp(d.gain[0], d.gain[1], s.r());
      const rain = d.rain ? this.cond.rain : 1;
      const ok = conditionsMatch(d.when, d.low, this.cond) && rain > 0.001 && player !== null && dist(player, pos) <= d.radius && t >= s.busyUntil;
      if (!ok) {
        s.skipped++;
        continue;
      }
      s.last = t;
      s.plays++;
      s.busyUntil = t + d.dur;
      if (d.swell) this.swells.set(d.swell.env, { start: t, sec: lerp(d.swell.sec[0], d.swell.sec[1], s.r()), id: d.id, peaked: false });
      this.play({ id: d.id, pos, gain: g * rain, radius: d.radius, t });
    }
    // P2B-026: announce each swell's peak on the first step at or after it.
    for (const [env, w] of this.swells) {
      const peak = w.start + SWELL_PEAK * w.sec;
      if (!w.peaked && t >= peak) {
        w.peaked = true;
        this.onPeak?.({ env, id: w.id, t, peak: r3(peak) });
      }
    }
  }

  /** P2B-026: a named swell's start and length while it runs (the light sweep that follows it), or null. */
  swell(name: string): { start: number; sec: number; peak: number } | null {
    const s = this.swells.get(name);
    if (!s || this.t - s.start >= s.sec) return null;
    return { start: s.start, sec: s.sec, peak: s.start + SWELL_PEAK * s.sec };
  }

  /** A named swell's envelope now (0 when none runs). */
  envelope(name: string): number {
    const s = this.swells.get(name);
    if (!s) return 0;
    const v = swellShape((this.t - s.start) / s.sec);
    if (this.t - s.start >= s.sec) this.swells.delete(name);
    return v;
  }

  /** The swells running now: name, start (sim s) and length. */
  swellState(): Array<{ env: string; start: number; sec: number; peak: number; value: number }> {
    return [...this.swells].map(([env, s]) => ({ env, start: r3(s.start), sec: r3(s.sec), peak: r3(s.start + SWELL_PEAK * s.sec), value: r3(swellShape((this.t - s.start) / s.sec)) }));
  }

  probe(): OneShotProbe[] {
    return this.slots.map((s) => ({ id: s.def.id, next: s.next === null ? null : r3(s.next), last: s.last === null ? null : r3(s.last), busyUntil: Number.isFinite(s.busyUntil) ? r3(s.busyUntil) : 0, plays: s.plays, skipped: s.skipped, min: s.def.min, max: s.def.max, dur: s.def.dur }));
  }
}

const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
const dist = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
