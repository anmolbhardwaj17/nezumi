import type { Vec3Tuple } from '../core/events';
import type { MaskSchedule } from '../actors/ai/hearing';
import type { SfxId } from '../assets/ids.generated';
import { clockFor, scheduleAt, type RegionMaskingZone } from './noiseWindows';

/**
 * Wind gusts (P4-005, GAME.md "Chapter 3 systems": Wind gusts). A gust zone is a box over a roof gap or a cable bridge
 * with a direction. A gust comes every 6 to 9 s (a seeded schedule on the region clock, the P3-008 `ScheduleClock`), with a
 * 1.0 s warning (laundry snaps, a whistle, dust streaks) and then 2.0 s of push:
 *
 *   - on the ground: 0.6 m/s along the zone's direction (eased in and out over `GUST.ramp`). A sneaking rat braces (no
 *     push), and the push alone never carries the feet over an edge (the player's edge guard, `GUST.edge`);
 *   - on a balance line: a lean the stick must counter, and a tip meter. A galloping rat is thrown off (in about 0.3 s),
 *     a walking rat that does not lean into the wind is thrown off after about 1.5 s, a sneaking or still rat holds;
 *   - noise masking 0.5 for the gust's 2 s: each zone is also a scheduled masking zone (`gustMaskingZone`) with the same
 *     schedule, so the region's `NoiseWindows` resolves it like the gadoshita train (guards, cats, the noise ring).
 *
 * Pure: the schedule, the push at a point and the balance meter rule. The region runtime owns the clock (the noise windows'
 * region clock), the player reads the push through `VerbContext.gust`, and the views (`render/wind.ts` cloth snap,
 * `world/gustView.ts` dust streaks) read `gustLevelAt`.
 *
 * Typhoon mode (P6-023, GAME.md "Chapter 5 systems": Typhoon gusts): a zone with `typhoon` runs on `TYPHOON` instead: every 6
 * to 10 s, a 1.2 s warning (the rain bends, a rising howl, the HUD edge arrow), 1.5 s of push at 1.2 m/s, x0.3 while
 * sneaking; a shelter box downwind of a solid prop has no push; the push may carry a rat that does not sneak over a ledge or
 * the dock edge (`player:blown_off`). On a balance line the old rules hold (`lineGust`). Flying debris is `systems/debris.ts`.
 */
export const GUST = {
  /** Mean spacing between gust starts (s) and its seeded jitter: 6 to 9 s. */
  period: 7.5,
  jitter: 1.5,
  /** The warning before the push (s) and the push itself (s). */
  warning: 1.0,
  window: 2.0,
  /** Push on the ground (m/s) and the ease in and out at the push's ends (s). */
  push: 0.6,
  ramp: 0.12,
  /** Noise masking factor during the push. */
  mask: 0.5,
  /** The masking zone's radius past the box's horizontal half diagonal (m). */
  maskPad: 0.3,
  /** Lean on a balance line at full push with no counter (rad, + downwind), and what a full counter leaves of it. */
  lean: 0.32,
  leanCountered: 0.25,
  /** Tip meter rates on a line per s at full push: a walk with no counter, a gallop (any counter). 1 throws the rat off. */
  tipWalk: 0.68,
  tipGallop: 3.5,
  /** The meter drains this fast (per s) when nothing fills it. */
  tipDrain: 1.2,
  /** A stick at least this far across the line (sine of its angle off the line) upwind is a full counter. */
  counter: 0.45,
  /** A rat is galloping on the line from this share of the balance sprint speed (with sprint held). */
  gallopShare: 0.6,
  /** Edge guard: the floor this far ahead along the push (m) must be within `edgeDrop` m under the feet. */
  edgeAhead: 0.05,
  edgeDrop: 0.06,
  /** The dust and cloth views fade with the camera's distance from the zone box (m: full inside, 0 at this distance). */
  viewFade: 6,
} as const;

/** P6-023: the typhoon numbers that replace `GUST`'s on a zone with `typhoon`. */
export const TYPHOON = {
  /** Mean spacing between gust starts (s) and its seeded jitter: 6 to 10 s. */
  period: 8,
  jitter: 2,
  warning: 1.2,
  window: 1.5,
  /** Push on the ground (m/s), the ease at its ends (s) and what a sneaking rat keeps of it. */
  push: 1.2,
  ramp: 0.06,
  sneak: 0.3,
  /** The HUD arrow also shows this far outside the zone's box (m). */
  cuePad: 1,
  /** Rain slant (m sideways per m of fall): the steady lean, at full bend, and how fast it stands up after a gust (s). */
  rainBase: 0.55,
  rainGust: 1.5,
  rainFade: 0.6,
} as const;

/** P6-023: what flies in a typhoon gust (`systems/debris.ts`). */
export type DebrisKind = 'bucket' | 'crate_lid' | 'tarp' | 'can';

/** P6-023: a box with no push in a typhoon gust, downwind of a solid prop (make one with `shelterDownwind`). */
export interface GustShelter {
  id: string;
  min: Vec3Tuple;
  max: Vec3Tuple;
  /** The solid thing that makes the shelter: debris stops at its upwind face (default the box's own). */
  prop?: { min: Vec3Tuple; max: Vec3Tuple };
}

/** P6-023: a gust zone's typhoon mode. */
export interface TyphoonSpec {
  shelters?: readonly GustShelter[];
  /** Flying debris (default on, `DEBRIS.perGust` pieces of every kind); false: none. */
  debris?: false | { count?: number; kinds?: readonly DebrisKind[] };
}

export interface GustZone {
  id: string;
  /** World box (m) the gust blows in (feet inside it are pushed). */
  min: Vec3Tuple;
  max: Vec3Tuple;
  /** Horizontal direction the wind blows toward (x, z; normalized on use). */
  dir: [number, number];
  /** Push speed on the ground (m/s), default `GUST.push`. */
  strength?: number;
  /** Schedule seed (default the zone id) and the region clock of the first push (default the period). */
  seed?: number | string;
  first?: number;
  /** The whistle at the warning's start (positioned at the box centre). */
  sfx?: SfxId | null;
  /** The height the dust streaks run over (m; default the box's bottom): the deck or roof the rat stands on. */
  dust?: number;
  /** P6-023: this zone is a typhoon gust zone (`TYPHOON`, shelters, debris). */
  typhoon?: TyphoonSpec;
  /** P6-031: the spacing of its gusts, for a fight's own number (default the mode's). */
  every?: { period: number; jitter: number };
}

export type GustPhase = 'quiet' | 'warning' | 'gust';

/** A zone's state at one moment. */
export interface GustState {
  zone: string;
  phase: GustPhase;
  /** Push envelope 0..1 (eased in and out over `GUST.ramp` at the push's ends; 0 outside the push). */
  level: number;
  /** The warning's progress 0..1 (0 outside it). */
  warn: number;
  /** Seconds into the current phase. */
  elapsed: number;
  /** Region clock of the push's start and end (the current or next gust), and of its warning's start. */
  warning: number;
  start: number;
  end: number;
  index: number;
}

/** What the player gets at its feet: the zone, the phase and the push now (m/s, world x z). */
export interface GustAt extends GustState {
  /** Push vector now (m/s): unit direction x strength x level. */
  push: [number, number];
  dir: [number, number];
  strength: number;
  /** P6-023: a typhoon zone, and the shelter box the point is in (its push is then 0). */
  typhoon: boolean;
  shelter: string | null;
}

const unit = (d: readonly [number, number]): [number, number] => {
  const l = Math.hypot(d[0], d[1]);
  return l > 1e-9 ? [d[0] / l, d[1] / l] : [1, 0];
};

const schedules = new WeakMap<GustZone, MaskSchedule>();

/** The zone's schedule (one object per zone, so its clock cache is shared). */
export function gustSchedule(z: GustZone): MaskSchedule {
  let s = schedules.get(z);
  if (!s) {
    const N = z.typhoon ? TYPHOON : GUST;
    s = { period: z.every?.period ?? N.period, jitter: z.every?.jitter ?? N.jitter, warning: N.warning, window: N.window, seed: z.seed ?? `gust:${z.id}`, ...(z.first !== undefined ? { first: z.first } : {}) };
    schedules.set(z, s);
  }
  return s;
}

/** The masking zone id of a gust zone (its `noise:window` events and `region('masking')` row carry it). */
export const gustMaskId = (z: GustZone | string): string => `gust_${typeof z === 'string' ? z : z.id}`;

/** The warning's sound: the zone's own, or the rising howl on a typhoon zone. */
const gustCue = (z: GustZone): SfxId | null => (z.sfx !== undefined ? z.sfx : z.typhoon ? 'sfx_gust_warning_howl_rise' : null);

/** The gust's scheduled masking zone: a sphere round the box (its half diagonal plus `GUST.maskPad`), 0.5 in the push. */
export function gustMaskingZone(z: GustZone): RegionMaskingZone {
  const c: Vec3Tuple = [(z.min[0] + z.max[0]) / 2, (z.min[1] + z.max[1]) / 2, (z.min[2] + z.max[2]) / 2];
  const r = Math.hypot(z.max[0] - z.min[0], z.max[1] - z.min[1], z.max[2] - z.min[2]) / 2 + GUST.maskPad;
  const sfx = gustCue(z);
  return { id: gustMaskId(z), center: c, radius: r, factor: GUST.mask, schedule: gustSchedule(z), ...(sfx ? { sfx: { warning: sfx } } : {}) };
}

const smooth = (x: number): number => {
  const u = x < 0 ? 0 : x > 1 ? 1 : x;
  return u * u * (3 - 2 * u);
};

/** A zone's phase, envelope and times at region clock t. */
export function gustStateAt(z: GustZone, t: number): GustState {
  const s = gustSchedule(z);
  const st = scheduleAt(s, t);
  const w = st.current;
  const phase: GustPhase = st.phase === 'window' ? 'gust' : st.phase;
  let level = 0;
  const ramp = z.typhoon ? TYPHOON.ramp : GUST.ramp;
  if (phase === 'gust') level = Math.min(smooth((t - w.start) / ramp), smooth((w.end - t) / ramp));
  const warn = phase === 'warning' ? Math.min(1, (t - w.warning) / Math.max(1e-6, s.warning)) : 0;
  return { zone: z.id, phase, level, warn, elapsed: st.elapsed, warning: w.warning, start: w.start, end: w.end, index: w.index };
}

/** Feet inside the zone's box. */
export const inGustZone = (z: GustZone, p: Vec3Tuple): boolean => p[0] >= z.min[0] && p[0] <= z.max[0] && p[1] >= z.min[1] && p[1] <= z.max[1] && p[2] >= z.min[2] && p[2] <= z.max[2];

/** P6-023: the shelter box of a zone a point is in, or null. */
export function shelterAt(z: GustZone, p: Vec3Tuple): GustShelter | null {
  for (const b of z.typhoon?.shelters ?? []) {
    if (p[0] >= b.min[0] && p[0] <= b.max[0] && p[1] >= b.min[1] && p[1] <= b.max[1] && p[2] >= b.min[2] && p[2] <= b.max[2]) return b;
  }
  return null;
}

/**
 * P6-023: the shelter box behind a solid prop: the prop's box swept `depth` m along the wind and with the prop's own part
 * cut off on the upwind side. Exact for a wind along an axis; a slanted wind gets the sweep's bounding box.
 */
export function shelterDownwind(id: string, prop: { min: Vec3Tuple; max: Vec3Tuple }, dir: readonly [number, number], depth: number): GustShelter {
  const d = unit(dir);
  const span = (lo: number, hi: number, w: number): [number, number] => {
    if (Math.abs(w) < 1e-6) return [lo, hi];
    return w > 0 ? [hi, hi + w * depth] : [lo + w * depth, lo];
  };
  const [x0, x1] = span(prop.min[0], prop.max[0], d[0]);
  const [z0, z1] = span(prop.min[2], prop.max[2], d[1]);
  // A little under the floor: feet on it sit a hair below its height.
  return { id, min: [x0, prop.min[1] - 0.05, z0], max: [x1, prop.max[1], z1], prop: { min: [...prop.min], max: [...prop.max] } };
}

/** The push at a point now: the first zone containing it (with its state), or null outside every zone. */
export function gustAt(zones: readonly GustZone[], p: Vec3Tuple, t: number): GustAt | null {
  for (const z of zones) {
    if (!inGustZone(z, p)) continue;
    const st = gustStateAt(z, t);
    const dir = unit(z.dir);
    const strength = z.strength ?? (z.typhoon ? TYPHOON.push : GUST.push);
    const shelter = shelterAt(z, p);
    const k = shelter ? 0 : strength * st.level;
    return { ...st, dir, strength, push: [dir[0] * k, dir[1] * k], typhoon: z.typhoon !== undefined, shelter: shelter?.id ?? null };
  }
  return null;
}

/**
 * The push a rat on the ground takes (`floorAhead`: there is floor just along the push). An old gust: none while sneaking and
 * never over an edge. A typhoon gust: x0.3 while sneaking, and only a sneaking rat is held at the rim; any other rat goes
 * over (`over`, the player reports `player:blown_off` when it leaves the floor).
 */
export function groundPush(g: GustAt, o: { sneak: boolean; floorAhead: boolean }): { push: [number, number]; over: boolean } {
  if (Math.hypot(g.push[0], g.push[1]) < 1e-6) return { push: [0, 0], over: false };
  if (!g.typhoon) return o.sneak || !o.floorAhead ? { push: [0, 0], over: false } : { push: [g.push[0], g.push[1]], over: false };
  if (o.sneak) return o.floorAhead ? { push: [g.push[0] * TYPHOON.sneak, g.push[1] * TYPHOON.sneak], over: false } : { push: [0, 0], over: false };
  return { push: [g.push[0], g.push[1]], over: !o.floorAhead };
}

/** Distance (m) from a point to a box, horizontal and vertical. */
function boxDistance(z: GustZone, p: Vec3Tuple): number {
  const d = (v: number, a: number, b: number): number => (v < a ? a - v : v > b ? v - b : 0);
  return Math.hypot(d(p[0], z.min[0], z.max[0]), d(p[1], z.min[1], z.max[1]), d(p[2], z.min[2], z.max[2]));
}

/**
 * What the views show near a point (the camera or the rat): the strongest zone's warning snap and gust, faded with the
 * distance from its box (`GUST.viewFade`). `snap` peaks in the warning (the laundry cracks before the push), `gust` is the
 * push envelope.
 */
export function gustLevelAt(zones: readonly GustZone[], p: Vec3Tuple | null, t: number): { snap: number; gust: number; zone: string | null; dir: [number, number] } {
  let best = { snap: 0, gust: 0, zone: null as string | null, dir: [1, 0] as [number, number] };
  for (const z of zones) {
    const near = p ? 1 - Math.min(1, boxDistance(z, p) / GUST.viewFade) : 1;
    if (near <= 0) continue;
    const st = gustStateAt(z, t);
    // The snap: a sharp crack at the warning's start that keeps the cloth whipping until the push takes over.
    const snap = st.phase === 'warning' ? 0.55 + 0.45 * smooth(st.warn / 0.25) * (1 - 0.3 * smooth((st.warn - 0.25) / 0.75)) : 0;
    const gust = st.phase === 'gust' ? st.level : 0;
    const k = Math.max(snap, gust) * near;
    if (k > Math.max(best.snap, best.gust)) best = { snap: snap * near, gust: gust * near, zone: z.id, dir: unit(z.dir) };
  }
  return best;
}

/** P6-023: what the HUD shows at a rat in or near a typhoon zone in its warning or push; null otherwise. */
export interface TyphoonCue {
  zone: string;
  phase: GustPhase;
  /** The warning's progress or the push envelope, 0..1. */
  k: number;
  /** The direction the wind blows toward (world x z). */
  dir: [number, number];
  sheltered: boolean;
}

export function typhoonCue(zones: readonly GustZone[], p: Vec3Tuple | null, t: number): TyphoonCue | null {
  if (!p) return null;
  for (const z of zones) {
    if (!z.typhoon || boxDistance(z, p) > TYPHOON.cuePad) continue;
    const st = gustStateAt(z, t);
    if (st.phase === 'quiet') continue;
    return { zone: z.id, phase: st.phase, k: st.phase === 'gust' ? st.level : st.warn, dir: unit(z.dir), sheltered: shelterAt(z, p) !== null };
  }
  return null;
}

/**
 * P6-023 typhoon rain: the slant of the rain (m sideways per m of fall, along the wind) in a region with typhoon zones: the
 * steady lean everywhere, bending to `rainGust` through the warning of the zone nearest the point, full in the push, and
 * standing up again over `rainFade` s after it. Null with no typhoon zone. Pure on the region clock.
 */
export function typhoonRainAt(zones: readonly GustZone[], p: Vec3Tuple | null, t: number): { dir: [number, number]; slant: number; bend: number } | null {
  let best: GustZone | null = null;
  let near = -1;
  let bend = 0;
  for (const z of zones) {
    if (!z.typhoon) continue;
    const n = p ? 1 - Math.min(1, boxDistance(z, p) / GUST.viewFade) : 1;
    if (n > near) {
      near = n;
      best = z;
      bend = typhoonBend(z, t) * n;
    }
  }
  if (!best) return null;
  const slant = TYPHOON.rainBase + (TYPHOON.rainGust - TYPHOON.rainBase) * bend;
  return { dir: unit(best.dir), slant, bend };
}

/** The rain's bend for a zone at t: 0..1 (rises through the warning, full in the push, falls after it). */
function typhoonBend(z: GustZone, t: number): number {
  const st = gustStateAt(z, t);
  if (st.phase === 'gust') return 1;
  if (st.phase === 'warning') return smooth(st.warn / 0.7);
  if (st.index <= 0) return 0;
  const end = clockFor(gustSchedule(z)).windowOf(st.index - 1).end;
  return 1 - smooth((t - end) / TYPHOON.rainFade);
}

/** The next moment a zone reaches `seek` after region clock t (`warning`: the warning's start, `gust`: the push's start). */
export function gustSeek(z: GustZone, t: number, seek: 'warning' | 'gust' | 'quiet'): number {
  const s = gustSchedule(z);
  const c = clockFor(s);
  const st = c.at(t);
  if (seek === 'quiet') return st.phase === 'quiet' ? t : st.current.end;
  let k = st.current.index;
  const key = seek === 'warning' ? 'warning' : 'start';
  while (c.windowOf(k)[key] <= t) k++;
  return c.windowOf(k)[key];
}

// ---- On a balance line ---------------------------------------------------------------------------------------------------

/** The rat on a line in a gust: what the balance step needs. */
export interface LineGustInput {
  /** The wind's push across the line (m/s, + toward the rat's left as it faces). */
  left: number;
  /** The stick across the line (sine of its angle off the line, + to the rat's left), 0 when let go. */
  stickLeft: number;
  /** The rat's speed along the line (m/s, absolute) and the balance sprint and walk speeds. */
  speed: number;
  sprint: number;
  walk: number;
  style: 'sneak' | 'walk' | 'sprint';
}

/** The gust's lean (rad, + to the rat's left) and the tip meter's rate (per s; negative drains). */
export function lineGust(g: LineGustInput): { lean: number; tip: number; counter: number; gallop: boolean } {
  const k = Math.min(1.5, Math.abs(g.left) / GUST.push);
  if (k < 1e-3) return { lean: 0, tip: -GUST.tipDrain, counter: 0, gallop: false };
  const side = Math.sign(g.left);
  // Leaning into the wind: the stick held across the line toward where the wind comes from.
  const counter = Math.max(0, Math.min(1, (-g.stickLeft * side) / GUST.counter));
  const lean = side * GUST.lean * k * (1 - counter * (1 - GUST.leanCountered));
  const gallop = g.style === 'sprint' && g.speed >= g.sprint * GUST.gallopShare;
  const still = g.speed < 0.05;
  let tip: number;
  if (gallop) tip = GUST.tipGallop * k;
  else if (g.style === 'sneak' || still) tip = -GUST.tipDrain;
  else tip = counter >= 0.999 ? -GUST.tipDrain : GUST.tipWalk * k * (1 - counter);
  return { lean, tip, counter, gallop };
}

// ---- The region's gusts ---------------------------------------------------------------------------------------------------

/**
 * A region's gust zones on the region clock (the runtime passes the noise windows' clock). Reports each zone's phase
 * changes for the bus (`gust:phase`).
 */
export class Gusts {
  private readonly phases: GustPhase[];

  constructor(readonly zones: readonly GustZone[]) {
    this.phases = zones.map((z) => gustStateAt(z, 0).phase);
  }

  /** The phase changes at clock t since the last call (zone order). */
  changes(t: number): Array<{ zone: GustZone; from: GustPhase; to: GustPhase; state: GustState }> {
    const out: Array<{ zone: GustZone; from: GustPhase; to: GustPhase; state: GustState }> = [];
    this.zones.forEach((z, i) => {
      const st = gustStateAt(z, t);
      const was = this.phases[i] as GustPhase;
      if (st.phase !== was) {
        this.phases[i] = st.phase;
        out.push({ zone: z, from: was, to: st.phase, state: st });
      }
    });
    return out;
  }

  at(p: Vec3Tuple, t: number): GustAt | null {
    return gustAt(this.zones, p, t);
  }

  zone(id: string): GustZone | null {
    return this.zones.find((z) => z.id === id) ?? null;
  }
}
