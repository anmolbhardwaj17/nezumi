import type { GameEvents, NoiseKind, Vec3Tuple } from '../../core/events';
import { ARCHETYPES, THRESHOLDS, type ArchetypeId } from './tuning';
import { zoneActive } from '../../systems/noiseWindows';

/**
 * Hearing (pure). A noise carries a radius (meters, already scaled by surface and move style, see systems/noise.ts).
 * An AI hears it when the distance is under radius times its hearing factor times the ambient masking at the AI.
 * Masking zones are data a region provides (pachinko hall, running water, a train); `lure` stays on the stimulus.
 */
export interface MaskingZone {
  center: Vec3Tuple;
  radius: number;
  /** Multiplier on the heard radius for a listener inside (0.5 halves it). */
  factor: number;
  /** P3-008: a name for debug and the noise window cues (`train_overhead`). */
  id?: string;
  /** P3-008: masks only inside the windows of this schedule (`systems/noiseWindows.ts`); none: all the time. */
  schedule?: MaskSchedule;
  /** P6-018: a room instead of a ball: masks inside this box (`radius` is not read). */
  box?: { min: Vec3Tuple; max: Vec3Tuple };
  /** P6-018: a line instead of a ball: masks within `radius` of the segment from `center` to here (a conveyor's hum). */
  to?: Vec3Tuple;
  /** P6-018: where it is read: at the listener (default), at the noise, or at both. A noise both ways counts once. */
  at?: 'listener' | 'source' | 'both';
  /** P6-018: masks only noises of these kinds (the conveyor's hum: steps). */
  kinds?: readonly NoiseKind[];
}

/**
 * P3-008: a noise window schedule on the region clock (sim seconds since the load): a window every `period +- jitter`
 * seconds (a seeded hash per interval), `warning` seconds of warning before each, each window `window` seconds long.
 */
export interface MaskSchedule {
  period: number;
  jitter: number;
  warning: number;
  window: number;
  seed: number | string;
  /** Region clock of the first window's start (default `period`). */
  first?: number;
}

export interface Stimulus {
  kind: NoiseKind;
  pos: Vec3Tuple;
  radius: number;
  lure: boolean;
  source?: string;
}

export interface Heard {
  heard: boolean;
  distance: number;
  /** Radius after the hearing factor and masking. */
  effectiveRadius: number;
  /** 0 at the edge of the effective radius, 1 at the source. */
  proximity: number;
  lure: boolean;
}

export const stimulusFromNoise = (e: GameEvents['noise:emit']): Stimulus => ({
  kind: e.kind,
  pos: e.pos,
  radius: e.radius,
  lure: e.lure === true,
  ...(e.source !== undefined ? { source: e.source } : {}),
});

/**
 * Masking multiplier at a listener position: the strongest (smallest factor) zone that contains it, 1 outside all. P3-008:
 * a scheduled zone counts only inside one of its windows at region clock `t` (never without a time); the region runtime
 * hands guards and cats the zones that mask now (`NoiseWindows.zonesNow`), so they call this without one.
 */
export function maskingAt(zones: readonly MaskingZone[], pos: Vec3Tuple, t?: number): number {
  let m = 1;
  for (const z of zones) if (zoneActive(z, t) && zoneHolds(z, pos)) m = Math.min(m, z.factor);
  return m;
}

/** P6-018: `pos` is inside a zone's shape (a ball, a box, or a ball swept along a line). */
export function zoneHolds(z: MaskingZone, pos: Vec3Tuple): boolean {
  if (z.box) {
    const { min, max } = z.box;
    return pos[0] >= min[0] && pos[0] <= max[0] && pos[1] >= min[1] && pos[1] <= max[1] && pos[2] >= min[2] && pos[2] <= max[2];
  }
  let [cx, cy, cz] = z.center;
  if (z.to) {
    const dx = z.to[0] - cx;
    const dy = z.to[1] - cy;
    const dz = z.to[2] - cz;
    const L2 = dx * dx + dy * dy + dz * dz;
    const u = L2 > 1e-12 ? Math.max(0, Math.min(1, ((pos[0] - cx) * dx + (pos[1] - cy) * dy + (pos[2] - cz) * dz) / L2)) : 0;
    cx += dx * u;
    cy += dy * u;
    cz += dz * u;
  }
  return Math.hypot(pos[0] - cx, pos[1] - cy, pos[2] - cz) <= z.radius;
}

/**
 * P6-018: the masking of one noise for one listener: the strongest zone that reads it, at the listener or at the noise as each
 * zone says. The noise's own kind can rule a zone out. Every zone from before reads the listener only, as `maskingAt` does.
 */
export function noiseMasking(zones: readonly MaskingZone[], noise: { kind: NoiseKind; pos: Vec3Tuple }, listener: Vec3Tuple): number {
  let m = 1;
  for (const z of zones) {
    if (!zoneActive(z, undefined) || (z.kinds && !z.kinds.includes(noise.kind))) continue;
    const at = z.at ?? 'listener';
    if ((at !== 'source' && zoneHolds(z, listener)) || (at !== 'listener' && zoneHolds(z, noise.pos))) m = Math.min(m, z.factor);
  }
  return m;
}

/**
 * Distance from a noise to a listener (m). With `height` (a standing human's ears over his feet) it is the distance to his
 * body, the upright segment from the feet to the ears (P2-065): a floor noise counts from his feet as before, a noise on a
 * 2.1 m shelf from his head, not from his shoes 2 m below it.
 */
export function noiseDistance(at: Vec3Tuple, feet: Vec3Tuple, height?: number): number {
  const dx = at[0] - feet[0];
  const dz = at[2] - feet[2];
  if (height === undefined) return Math.hypot(dx, at[1] - feet[1], dz);
  const dy = at[1] < feet[1] ? feet[1] - at[1] : at[1] > feet[1] + height ? at[1] - feet[1] - height : 0;
  return Math.hypot(dx, dy, dz);
}

export function hear(
  stimulus: Stimulus,
  listener: { archetype: ArchetypeId; pos: Vec3Tuple; /** Hearing factor that replaces the archetype's (a spawn override). */ hearing?: number; /** Ear height over the feet: the distance is to the body (`noiseDistance`). */ height?: number },
  zones: readonly MaskingZone[] = [],
): Heard {
  const d = noiseDistance(stimulus.pos, listener.pos, listener.height);
  const effectiveRadius = stimulus.radius * (listener.hearing ?? ARCHETYPES[listener.archetype].hearing) * noiseMasking(zones, stimulus, listener.pos);
  const heard = effectiveRadius > 0 && d < effectiveRadius;
  return { heard, distance: d, effectiveRadius, proximity: heard ? 1 - d / effectiveRadius : 0, lure: stimulus.lure };
}

/** Meter added by a heard noise at point blank (scaled by proximity). A lure always draws attention: it reaches investigating. */
export const NOISE_METER_GAIN: Record<NoiseKind, number> = {
  step: 0.25,
  jump: 0.2,
  land: 0.3,
  gnaw: 0.1,
  knock: 0.45,
  squeak: 0.5,
  drop: 0.25,
  squeeze: 0.08,
  climb: 0.1,
  interact: 0.15,
  skid: 0.2,
  // P2B-029: a cap or receipt the rat brushed (at most 0.38 m): a guard right there only stirs.
  clutter: 0.05,
  // P3-007: a cough in gas (2.0 m): about a step, a guard close by turns to it.
  cough: 0.3,
  // P3-013: a dodge roll, a bite or a lunge (0.3 to 0.8 m): about a skid.
  scuffle: 0.2,
  // P4-015: a woken bather's shout (4 m, a human source: guards never hear it as a noise; the bather calls the attendant himself).
  shout: 0.5,
  // P4-011: the kitten's bell (0.6 m x the surface) is about a step; its mew (1.5 m) about a squeak.
  bell: 0.25,
  mew: 0.5,
  // P4-007: a throwable's toss (0.3 m) is a soft flick; a pellet's burst (1.0 m) about a knock; the firecracker's bang is
  // never heard this way by a guard (GuardSystem.bang sends him to look, through any masking).
  toss: 0.1,
  puff: 0.4,
  bang: 0,
};

/** Meter gain for a heard stimulus (0 when not heard). A heard lure is worth at least a "suspicious to investigating" step. */
export function meterGain(stimulus: Stimulus, h: Heard): number {
  if (!h.heard) return 0;
  const g = NOISE_METER_GAIN[stimulus.kind] * (0.4 + 0.6 * h.proximity);
  return stimulus.lure ? Math.max(g, 0.62) : g;
}

/** Smallest meter gain of a distraction (a squeak lure or a prop knocked over): enough to send a calm guard to investigate. */
export const DISTRACTION_GAIN = 0.62;

/**
 * A noise made to pull a guard to a spot: the squeak lure, or a prop hitting something (a knocked can). Footsteps, the
 * rat's own jumps and landings and other humans' noises (`human:` sources, the stomp is a knock) are not distractions.
 */
export const isDistraction = (s: Stimulus): boolean => s.lure || (s.kind === 'knock' && !(s.source ?? '').startsWith('human:') && s.source !== 'player');

/** `meterGain` raised to `DISTRACTION_GAIN` for a heard distraction. */
export const guardGain = (s: Stimulus, h: Heard): number => {
  const g = meterGain(s, h);
  return h.heard && isDistraction(s) ? Math.max(g, DISTRACTION_GAIN) : g;
};

/**
 * P4-029: a noise that is not the rat's: the kitten's bell and mew (source `kitten:<id>`). A guard hears it and goes to
 * look (his meter rises up to investigating), but it never takes him to alert: a kitten heard is not the rat detected, so
 * it never raises the mission's `detected` (decisions.md 2026-10-23).
 */
export const notRatNoise = (s: { source?: string }): boolean => {
  const src = s.source ?? '';
  // P5-023: Ginko's rattle (source `ally:<id>`) is a lure: it takes a guard to look, never to a chase by itself.
  return src.startsWith('kitten:') || src.startsWith('ally:');
};

/** P4-029: the most a `notRatNoise` fills a guard's meter to (just under alert). */
export const NOT_RAT_CAP = THRESHOLDS.alert - 0.05;

/** P4-029: the gain a guard whose meter reads `meter` takes from a heard stimulus: `notRatNoise` stops at `NOT_RAT_CAP`. */
export const cappedGain = (s: Stimulus, gain: number, meter: number): number => (notRatNoise(s) ? Math.max(0, Math.min(gain, NOT_RAT_CAP - meter)) : gain);
