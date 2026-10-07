import type { GameEvents, NoiseKind, Vec3Tuple } from '../../core/events';
import { ARCHETYPES, type ArchetypeId } from './tuning';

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

/** Masking multiplier at a listener position: the strongest (smallest factor) zone that contains it, 1 outside all. */
export function maskingAt(zones: readonly MaskingZone[], pos: Vec3Tuple): number {
  let m = 1;
  for (const z of zones) {
    const d = Math.hypot(pos[0] - z.center[0], pos[1] - z.center[1], pos[2] - z.center[2]);
    if (d <= z.radius) m = Math.min(m, z.factor);
  }
  return m;
}

export function hear(stimulus: Stimulus, listener: { archetype: ArchetypeId; pos: Vec3Tuple; /** Hearing factor that replaces the archetype's (a spawn override). */ hearing?: number }, zones: readonly MaskingZone[] = []): Heard {
  const d = Math.hypot(stimulus.pos[0] - listener.pos[0], stimulus.pos[1] - listener.pos[1], stimulus.pos[2] - listener.pos[2]);
  const effectiveRadius = stimulus.radius * (listener.hearing ?? ARCHETYPES[listener.archetype].hearing) * maskingAt(zones, listener.pos);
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
