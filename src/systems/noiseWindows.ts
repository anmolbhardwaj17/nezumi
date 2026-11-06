import type { Vec3Tuple } from '../core/events';
import type { SfxId } from '../assets/ids.generated';
import { hashSeed } from '../core/rng';
import type { MaskingZone, MaskSchedule } from '../actors/ai/hearing';

/**
 * Scheduled noise windows (P3-008, GAME.md "Chapter 2 systems"): a masking zone that follows a schedule. The gadoshita
 * train passes every 45 s (+-5, from a seeded hash) with a 2 s warning (the rumble builds in the ambience, a light band
 * sweeps) and a 6 s window where the zone masks what guards and cats hear (factor 0.2). A zone with no schedule (the
 * pachinko roar, running water) masks all the time, as before.
 *
 * The schedule is a pure function of the region clock (sim seconds since the region loaded) and the seed: window k
 * starts at `first` plus the sum of k intervals, each `period +- jitter`. `ScheduleClock` caches the starts it has
 * worked out. `NoiseWindows` is the region's runtime part: it owns the region clock, resolves the zones that mask now
 * (`zonesNow`, plain zones the guards and cats read as before), reports phase changes and gives the audio rumble its
 * envelope and the light band its pass. During a window, `shake` lets loose props near a pillar fall (the region
 * runtime pushes them; their knocks go through the plain impact rule and are masked by the window like any noise).
 */

export type NoisePhase = 'quiet' | 'warning' | 'window';

/** One window: its warning start, start and end (region clock seconds). */
export interface NoiseWindow {
  index: number;
  warning: number;
  start: number;
  end: number;
}

export interface ScheduleState {
  phase: NoisePhase;
  /** The window this moment belongs to: the current one (warning or window), else the next one. */
  current: NoiseWindow;
  /** The next window that has not started yet. */
  next: NoiseWindow;
  /** Seconds since the phase began (quiet: since the last window ended, or since 0). */
  elapsed: number;
}

/** A 32 bit integer hash of (n, seed) to [0, 1) (the same mix as the flicker generators, kept local: systems never import render). */
export function hashUnit01(n: number, seed: number): number {
  let h = Math.imul((n | 0) ^ Math.imul(seed | 0, 0x27d4eb2d), 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const seedNumber = (s: number | string): number => (typeof s === 'number' ? s | 0 : hashSeed(s) | 0);

/**
 * A schedule's window times. Intervals are clamped so a window and the next warning never overlap (an interval is at
 * least warning + window + 0.5 s).
 */
export class ScheduleClock {
  private readonly starts: number[] = [];
  private readonly seed: number;
  private readonly minGap: number;

  constructor(readonly schedule: MaskSchedule) {
    this.seed = seedNumber(schedule.seed);
    this.minGap = schedule.warning + schedule.window + 0.5;
    this.starts.push(Math.max(schedule.warning, schedule.first ?? schedule.period));
  }

  /** The interval before window k + 1 (seconds). */
  interval(k: number): number {
    const s = this.schedule;
    const u = hashUnit01(k, this.seed);
    return Math.max(this.minGap, s.period + s.jitter * (2 * u - 1));
  }

  /** Start of window k (k >= 0). */
  startOf(k: number): number {
    while (this.starts.length <= k) {
      const i = this.starts.length - 1;
      this.starts.push((this.starts[i] as number) + this.interval(i));
    }
    return this.starts[k] as number;
  }

  windowOf(k: number): NoiseWindow {
    const start = this.startOf(k);
    return { index: k, warning: start - this.schedule.warning, start, end: start + this.schedule.window };
  }

  /** The index of the first window whose end is after t (the current or the next one). */
  private indexAt(t: number): number {
    // Extend until a window ends after t, then binary search the cached starts.
    let k = this.starts.length - 1;
    while (this.startOf(k) + this.schedule.window <= t) k++;
    let lo = 0;
    let hi = k;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.startOf(mid) + this.schedule.window <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** The phase at region clock t. */
  at(t: number): ScheduleState {
    const k = this.indexAt(t);
    const w = this.windowOf(k);
    if (t >= w.start) return { phase: 'window', current: w, next: this.windowOf(k + 1), elapsed: t - w.start };
    if (t >= w.warning) return { phase: 'warning', current: w, next: w, elapsed: t - w.warning };
    const prevEnd = k > 0 ? this.windowOf(k - 1).end : 0;
    return { phase: 'quiet', current: w, next: w, elapsed: t - prevEnd };
  }

  /** Every window that starts in [from, to). */
  windowsIn(from: number, to: number): NoiseWindow[] {
    const out: NoiseWindow[] = [];
    for (let k = 0; ; k++) {
      const w = this.windowOf(k);
      if (w.start >= to) break;
      if (w.start >= from) out.push(w);
    }
    return out;
  }
}

const clocks = new WeakMap<MaskSchedule, ScheduleClock>();

/** The cached clock of a schedule object (pure callers: `maskingAt` with a time). */
export function clockFor(s: MaskSchedule): ScheduleClock {
  let c = clocks.get(s);
  if (!c) {
    c = new ScheduleClock(s);
    clocks.set(s, c);
  }
  return c;
}

/** The phase of a schedule at t. */
export const scheduleAt = (s: MaskSchedule, t: number): ScheduleState => clockFor(s).at(t);

/** True when a zone masks at t: no schedule (always), or inside one of its windows. */
export function zoneActive(z: MaskingZone, t: number | undefined): boolean {
  if (!z.schedule) return true;
  if (t === undefined || !Number.isFinite(t)) return false;
  return scheduleAt(z.schedule, t).phase === 'window';
}

/** The shake during a window (the train over the gadoshita stalls): loose props near a pillar may fall. */
export interface ShakeSpec {
  /** Pillar axes (x, z; y is ignored): a prop within `reach` of one may fall. */
  pillars: Vec3Tuple[];
  /** Meters from a pillar axis (default 1). */
  reach?: number;
  /** Chance per prop per window (seeded, default 0.5). */
  chance?: number;
  /** Horizontal speed (m/s) the shake gives a prop that falls (default 1.0: friction stops it in about 7 cm), away from the pillar. */
  push?: number;
}

/** What a region lists in `BuiltRegion.masking`: a masking zone, plus for a scheduled one its cues and shake. */
export interface RegionMaskingZone extends MaskingZone {
  /** Sounds at the phase changes (positioned at `center`): the train going over at the window's start. */
  sfx?: { warning?: SfxId; window?: SfxId };
  shake?: ShakeSpec;
  /** P6-018: masks only while this says so (the sprinkler rain, off until the valve is open). */
  live?: () => boolean;
}

/** P3-008 presets (GAME.md numbers). The gadoshita train: 45 s +- 5, 2 s warning, 6 s at 0.2. */
export const TRAIN_OVERHEAD: MaskSchedule = { period: 45, jitter: 5, warning: 2, window: 6, seed: 'gadoshita_train' };
export const TRAIN_FACTOR = 0.2;
/** The pachinko hall's roar: a constant zone (no schedule). */
export const PACHINKO_ROAR_FACTOR = 0.35;

export const trainZone = (o: { id?: string; center: Vec3Tuple; radius: number; seed?: string; first?: number; shake?: ShakeSpec }): RegionMaskingZone => ({
  id: o.id ?? 'train_overhead',
  center: o.center,
  radius: o.radius,
  factor: TRAIN_FACTOR,
  schedule: { ...TRAIN_OVERHEAD, ...(o.seed ? { seed: o.seed } : {}), ...(o.first !== undefined ? { first: o.first } : {}) },
  sfx: { window: 'sfx_train_pass_overhead' },
  ...(o.shake ? { shake: o.shake } : {}),
});

export const roarZone = (o: { id?: string; center: Vec3Tuple; radius: number; factor?: number }): RegionMaskingZone => ({ id: o.id ?? 'pachinko_roar', center: o.center, radius: o.radius, factor: o.factor ?? PACHINKO_ROAR_FACTOR });

/**
 * The rumble envelope of a scheduled zone (0..1): it builds through the warning (to 0.7), is full in the window and
 * fades over 1.5 s after it. The ambience loop that names `window:<zone id>` follows it.
 */
export function rumbleEnvelope(s: MaskSchedule, t: number): number {
  const c = clockFor(s);
  const st = c.at(t);
  const smooth = (x: number): number => {
    const u = x < 0 ? 0 : x > 1 ? 1 : x;
    return u * u * (3 - 2 * u);
  };
  if (st.phase === 'window') return 1;
  if (st.phase === 'warning') return 0.7 * smooth(st.elapsed / Math.max(1e-3, s.warning));
  const k = st.current.index;
  if (k === 0) return 0;
  const after = t - c.windowOf(k - 1).end;
  return after < 1.5 ? 1 - smooth(after / 1.5) : 0;
}

/** The light band's pass: from the warning's start to the window's end (elapsed seconds and its length), or null. */
export function bandPass(s: MaskSchedule, t: number): { elapsed: number; dur: number } | null {
  const st = scheduleAt(s, t);
  if (st.phase === 'quiet') return null;
  return { elapsed: t - st.current.warning, dur: s.warning + s.window };
}

/** Which props a shake drops: the shakeable ones within reach of a pillar, each with a seeded chance per window. */
export function shakeFalls(shake: ShakeSpec, props: ReadonlyArray<{ id: string; pos: Vec3Tuple }>, windowIndex: number, seed: number | string): Array<{ id: string; dir: [number, number] }> {
  const reach = shake.reach ?? 1;
  const chance = shake.chance ?? 0.5;
  const sd = seedNumber(seed);
  const out: Array<{ id: string; dir: [number, number] }> = [];
  for (const p of props) {
    let best: { d: number; dx: number; dz: number } | null = null;
    for (const q of shake.pillars) {
      const dx = p.pos[0] - q[0];
      const dz = p.pos[2] - q[2];
      const d = Math.hypot(dx, dz);
      if (d <= reach && (!best || d < best.d)) best = { d, dx, dz };
    }
    if (!best) continue;
    if (hashUnit01(windowIndex * 7919 + (hashSeed(p.id) & 0xffff), sd) >= chance) continue;
    const len = Math.hypot(best.dx, best.dz);
    out.push({ id: p.id, dir: len > 1e-6 ? [best.dx / len, best.dz / len] : [1, 0] });
  }
  return out;
}

export interface NoisePhaseChange {
  zone: string;
  from: NoisePhase;
  to: NoisePhase;
  window: NoiseWindow;
}

const zoneId = (z: MaskingZone, i: number): string => z.id ?? `zone_${i}`;

/**
 * The region's noise windows (runtime, no three or audio): the region clock, the zones that mask now and the phase
 * changes of the scheduled ones. `RegionRuntime` steps it first in each sim step.
 */
export class NoiseWindows {
  /** Region clock (sim seconds since the load; debug may set it). */
  clock = 0;
  private readonly phases: NoisePhase[];
  private now: MaskingZone[];

  constructor(readonly zones: readonly RegionMaskingZone[]) {
    this.phases = zones.map((z) => (z.schedule ? scheduleAt(z.schedule, 0).phase : 'window'));
    this.now = this.resolve();
  }

  get scheduled(): boolean {
    return this.zones.some((z) => z.schedule);
  }

  /** P6-018: something here changes with the steps: a schedule, or a zone that goes live (`RegionMaskingZone.live`). */
  get ticks(): boolean {
    return this.zones.some((z) => z.schedule || z.live);
  }

  /** Advances the clock; returns the phase changes of this step (in zone order). */
  step(dt: number): NoisePhaseChange[] {
    return this.setClock(this.clock + dt);
  }

  /** Sets the clock (debug), returning the phase changes it made. */
  setClock(t: number): NoisePhaseChange[] {
    this.clock = t;
    const out: NoisePhaseChange[] = [];
    this.zones.forEach((z, i) => {
      if (!z.schedule) return;
      const st = scheduleAt(z.schedule, t);
      const was = this.phases[i] as NoisePhase;
      if (st.phase !== was) {
        this.phases[i] = st.phase;
        out.push({ zone: zoneId(z, i), from: was, to: st.phase, window: st.current });
      }
    });
    this.now = this.resolve();
    return out;
  }

  private resolve(): MaskingZone[] {
    const out: MaskingZone[] = [];
    for (const z of this.zones) {
      if (!zoneActive(z, this.clock) || z.live?.() === false) continue;
      out.push({ center: z.center, radius: z.radius, factor: z.factor, ...(z.id ? { id: z.id } : {}), ...(z.box ? { box: z.box } : {}), ...(z.to ? { to: z.to } : {}), ...(z.at ? { at: z.at } : {}), ...(z.kinds ? { kinds: z.kinds } : {}) });
    }
    return out;
  }

  /** The zones masking now (plain, unscheduled): what guards and cats hear through. */
  zonesNow(): readonly MaskingZone[] {
    return this.now;
  }

  zone(id: string): RegionMaskingZone | null {
    return this.zones.find((z, i) => zoneId(z, i) === id) ?? null;
  }

  /** The rumble envelope of a scheduled zone now (`window:<id>`), 0 for anything else. */
  envelope(name: string): number {
    if (!name.startsWith('window:')) return 0;
    const z = this.zone(name.slice(7));
    return z?.schedule ? rumbleEnvelope(z.schedule, this.clock) : 0;
  }

  /** The light band's pass for a zone now, or null. */
  bandCue(id: string): { elapsed: number; dur: number } | null {
    const z = this.zone(id);
    return z?.schedule ? bandPass(z.schedule, this.clock) : null;
  }

  /** Debug `region('masking')`: every zone with its factor now and its next window. */
  probe(): { clock: number; zones: Array<{ id: string; center: Vec3Tuple; radius: number; factor: number; factorNow: number; scheduled: boolean; phase: NoisePhase; current: NoiseWindow | null; next: NoiseWindow | null; shake: boolean }> } {
    const r3 = (n: number): number => Math.round(n * 1000) / 1000;
    const win = (w: NoiseWindow): NoiseWindow => ({ index: w.index, warning: r3(w.warning), start: r3(w.start), end: r3(w.end) });
    return {
      clock: r3(this.clock),
      zones: this.zones.map((z, i) => {
        const st = z.schedule ? scheduleAt(z.schedule, this.clock) : null;
        return {
          id: zoneId(z, i),
          center: z.center,
          radius: z.radius,
          factor: z.factor,
          factorNow: zoneActive(z, this.clock) ? z.factor : 1,
          scheduled: !!z.schedule,
          phase: st ? st.phase : 'window',
          current: st && st.phase !== 'quiet' ? win(st.current) : null,
          next: st ? win(st.next) : null,
          shake: !!z.shake,
        };
      }),
    };
  }
}

/**
 * Sync for the parts outside the region runtime (like `lightMotionSync`): the audio mixer's envelope for `window:<zone>`
 * loops and the light band's pass. The region runtime sets them while a region with noise windows is loaded.
 */
export const noiseWindowSync: { envelope: ((name: string) => number) | null; band: ((zone: string) => { elapsed: number; dur: number } | null) | null } = { envelope: null, band: null };
