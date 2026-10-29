import type { Vec3Tuple } from '../core/events';
import type { SfxId } from '../assets/ids.generated';
import type { FlowZone, WaterSample } from './water';

/**
 * Currents (P5-005, GAME.md "Chapter 4 systems": Currents). A current is a box over water with a direction and a speed of
 * 0.25 to 0.9 m/s (`BuiltRegion.flows`). It is a P2-022 water flow zone with `current: true`, so it is one more zone in the
 * runtime's `WaterZones`: the swim step already rides the water's flow (`stepCarry` on top of the paddling speed), so a
 * swimmer is pushed along it and one swimming against it nets the swim speed minus the flow (0.55 against 0.4 moves on at
 * 0.15 m/s, against 0.8 he is carried back; the sprint swim 0.8 against 0.8 holds). A rat standing or wading in a current
 * is not pushed (the player skips the carry for a `current` zone outside the swim). Floating rafts drift along it at 0.6 of
 * its speed (`systems/rafts.ts`).
 *
 * Cues: foam streaks, bubbles and ripple lines moving with it (`world/flowView.ts`), a rushing hum that rises with the speed
 * (`currentHum`, one ambience loop per current), and a stroke in it is masked to x0.5 noise (`strokeNoiseMul`).
 *
 * Pure: no three, no physics.
 */
export const CURRENT = {
  /** Allowed speeds (m/s): a spec outside is clamped. */
  minSpeed: 0.25,
  maxSpeed: 0.9,
  /** A paddle stroke inside a current makes this much of its noise (the rushing water masks it). */
  strokeMask: 0.5,
  /** The hum loop, its gain at the slowest and fastest current, and how far past the box's half diagonal it carries (m). */
  hum: { id: 'sfx_current_rush_loop' as SfxId, gainMin: 0.3, gainMax: 1, reach: 2.5 },
} as const;

/** A current as a region lists it. */
export interface FlowSpec {
  id: string;
  /** Footprint on the level (x, z). */
  min: [number, number];
  max: [number, number];
  /** The channel floor under the water and the water's surface (m, world). */
  floorY: number;
  surface: number;
  /** Direction of the flow on the level [x, z] (normalised here). */
  dir: [number, number];
  /** Speed (m/s), 0.25 to 0.9. */
  speed: number;
}

export const clampFlowSpeed = (v: number): number => Math.max(CURRENT.minSpeed, Math.min(CURRENT.maxSpeed, v));

/** The water flow zone a current is (the runtime adds it to its `WaterZones`). */
export function currentZone(f: FlowSpec): FlowZone {
  const n = Math.hypot(f.dir[0], f.dir[1]) || 1;
  return {
    id: f.id,
    shape: { kind: 'box', min: [f.min[0], f.min[1]], max: [f.max[0], f.max[1]] },
    floorY: f.floorY,
    depth: Math.max(0, f.surface - f.floorY),
    dir: [f.dir[0] / n, f.dir[1] / n],
    strength: clampFlowSpeed(f.speed),
    current: true,
  };
}

/** A region's live water: its still and wading zones (`BuiltRegion.water`) plus its currents (`BuiltRegion.flows`). */
export const waterZonesOf = (water: readonly FlowZone[] = [], flows: readonly FlowSpec[] = []): FlowZone[] => [...water, ...flows.map(currentZone)];

/** True when the water sample is a current that pushes (a swimmer). */
export const inCurrent = (s: WaterSample | null): boolean => s !== null && s.zone.current === true && s.zone.active !== false && Math.hypot(s.flow[0], s.flow[1]) > 1e-6;

/** The paddle stroke's noise factor here: x0.5 in a current, else 1. */
export const strokeNoiseMul = (s: WaterSample | null): number => (inCurrent(s) ? CURRENT.strokeMask : 1);

/**
 * Net ground speed (m/s, + forward) of a swimmer paddling at `swim` m/s straight against a current of `flow` m/s once both
 * have settled: the swim speed minus the flow. Negative: carried back.
 */
export const netAgainst = (swim: number, flow: number): number => swim - flow;

/** The hum of one current: a point loop at the box's centre, louder for a faster current, heard `reach` m past its half diagonal. */
export function currentHum(f: FlowSpec): { id: SfxId; pos: Vec3Tuple; radius: number; gain: number } {
  const H = CURRENT.hum;
  const k = (clampFlowSpeed(f.speed) - CURRENT.minSpeed) / (CURRENT.maxSpeed - CURRENT.minSpeed);
  const half = Math.hypot(f.max[0] - f.min[0], f.max[1] - f.min[1]) / 2;
  return {
    id: H.id,
    pos: [(f.min[0] + f.max[0]) / 2, f.surface, (f.min[1] + f.max[1]) / 2],
    radius: Math.round((half + H.reach) * 100) / 100,
    gain: Math.round((H.gainMin + (H.gainMax - H.gainMin) * k) * 1000) / 1000,
  };
}

/**
 * `flow:enter` tracking: the current a swimmer is in now (its id, or null) and whether he just came into it (a different
 * current from last step's, or none before). Only a swimmer counts: a rat wading a shallow current is not in it.
 */
export function stepFlowEnter(prev: string | null, sample: WaterSample | null, swimming: boolean): { now: string | null; entered: FlowZone | null } {
  const zone = swimming && sample && inCurrent(sample) ? sample.zone : null;
  const now = zone ? zone.id : null;
  return { now, entered: zone && now !== prev ? zone : null };
}
