import type { Vec3Tuple } from '../../core/events';
import { beamReach, BEAM_SIGHT, type Beam } from './beam';
import { ARCHETYPES, CONE_CORE_FRACTION, gazeBandOf, type GazeBand, CONE_EDGE_MULT, MOVE_MULT, PERIPHERAL_GAIN, REARED_MULT, SEARCH_FACING_DEG, SEARCH_REVEAL_RADIUS, SEARCH_SPOT_RADIUS, type ArchetypeId, type ArchetypeTuning, type Movement } from './tuning';

/**
 * Vision (pure). `perceive` returns how fast one observer's detection meter fills (per second) for one target:
 * cone (central, then a shorter peripheral one), distance falloff, light, movement, rat size, occlusion through an
 * injected ray function, and the hidden flag. Only the horizontal angle counts: a human looks down at a rat on the floor.
 */
export interface Observer {
  archetype: ArchetypeId;
  /** Feet position. */
  pos: Vec3Tuple;
  /** Facing; forward is (sin yaw, cos yaw), the same convention as the rat. */
  yaw: number;
  /** Body heading when it differs from the eyes (the head sweeps); the facing test of a search uses it. Defaults to `yaw`. */
  bodyYaw?: number;
  /** Where this observer is searching (a hiding spot it was drawn to), if any. */
  searchAt?: Vec3Tuple | null;
  /** Tuning that replaces the archetype's row (a spawn override, `ActorSpawn.overrides`). */
  tuning?: ArchetypeTuning;
  /** Vertical gaze band now (a guard looking up opens it, P2-065); defaults to the archetype's (`gazeBandOf`). */
  band?: GazeBand;
  /** P2-020: the beam he carries (flashlight, headlight). A rat inside it is seen as in his central cone (see `beam.ts`). */
  beam?: Beam | null;
}

export interface Target {
  /** Feet position. */
  pos: Vec3Tuple;
  movement: Movement;
  /** True while the rat is tucked into a hide spot (the hide verb). */
  hidden: boolean;
  /** Rat size relative to Haru (1). Bigger rats are easier to see. */
  scale?: number;
  /** Reared up on the hind legs (P2-056): `REARED_MULT` times as easy to see. */
  reared?: boolean;
}

export interface SightEnv {
  /** Light level at the target, 0..1 (`lightLevel`). */
  light: number;
  /** True when something solid lies between the two points (PhysicsWorld.raycastWorld in the game). */
  occluded(from: Vec3Tuple, to: Vec3Tuple): boolean;
  /**
   * P3-007: the factor on the sight rate along the ray (1 clear; `HAZARDS.smoke.sight`, 0.25, through grill smoke). Hearing
   * never asks it. None: no smoke anywhere.
   */
  smoke?(from: Vec3Tuple, to: Vec3Tuple): number;
}

export type SightZone = 'central' | 'peripheral' | 'none';

export interface Perception {
  /** Meter fill per second before the detection_rate buff. 0 when not seen. */
  rate: number;
  zone: SightZone;
  /**
   * Why the rate is 0, for the debug overlay; `seen` and (P3-007) `smoke` mean it is not: `smoke` is seen through smoke, at
   * `HAZARDS.smoke.sight` of the clear rate. Test with `sighted(p)`.
   */
  reason: 'seen' | 'smoke' | 'out_of_range' | 'out_of_cone' | 'out_of_band' | 'hidden' | 'blocked';
  distance: number;
  /** Angle between the facing and the target (degrees). */
  angleDeg: number;
  /** Elevation of the target's centre seen from the eyes (degrees, + above horizontal). */
  elevDeg: number;
  /** P2-020: the target is inside the observer's own beam (0 outside, up to 1 in its core). */
  beam: number;
}

/** True when the observer sees the target at all (clear or through smoke); its rate may still be under the notice floor. */
export const sighted = (p: Pick<Perception, 'reason'>): boolean => p.reason === 'seen' || p.reason === 'smoke';

/** Height of the point the occlusion ray aims at (the rat's centre). */
export const TARGET_AIM_HEIGHT = 0.06;

export const lightMultiplier = (light: number, floor: number): number => {
  const l = Math.min(1, Math.max(0, light));
  return floor + (1 - floor) * l * l;
};

/** Bigger rats are easier to see: Haru (1) is 0.75, Gonzo-size rats reach 1.2. Always between 0.4 and 1.5. */
export const sizeFactor = (scale: number = 1): number => Math.min(1.5, Math.max(0.4, 0.75 * scale));

/** Fraction of the central rate at an angle inside the cone: 1 in the core, easing down to the edge value at the cone edge. */
export function coneFalloff(angleDeg: number, halfAngleDeg: number): number {
  if (angleDeg > halfAngleDeg) return 0;
  const core = halfAngleDeg * CONE_CORE_FRACTION;
  if (angleDeg <= core) return 1;
  const t = (angleDeg - core) / (halfAngleDeg - core);
  return 1 + (CONE_EDGE_MULT - 1) * t;
}

/**
 * Elevation (degrees, + up) of the rat's centre seen from an observer's eyes. Straight under the eyes (closer than 1 cm
 * horizontally) is +-90.
 */
export function elevationDeg(eye: Vec3Tuple, target: Vec3Tuple): number {
  const flat = Math.hypot(target[0] - eye[0], target[2] - eye[2]);
  const dy = target[1] + TARGET_AIM_HEIGHT - eye[1];
  return (Math.atan2(dy, Math.max(flat, 0.01)) * 180) / Math.PI;
}

/** True when an elevation lies inside a gaze band (edges included). */
export const inBand = (elevDeg: number, band: GazeBand): boolean => elevDeg >= -band.down && elevDeg <= band.up;

const rangeFalloff = (d: number, range: number): number => (d >= range ? 0 : 1 - (d / range) * (d / range));

/** True when `yaw` points within `halfDeg` of the direction from `from` to `to` (horizontal). A point right at `from` counts as faced. */
export function facesPoint(yaw: number, from: Vec3Tuple, to: Vec3Tuple, halfDeg: number = SEARCH_FACING_DEG): boolean {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const flat = Math.hypot(dx, dz);
  if (flat < 0.05) return true;
  const cos = Math.min(1, Math.max(-1, (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / flat));
  return (Math.acos(cos) * 180) / Math.PI <= halfDeg;
}

export function perceive(observer: Observer, target: Target, env: SightEnv): Perception {
  const a = observer.tuning ?? ARCHETYPES[observer.archetype];
  const dx = target.pos[0] - observer.pos[0];
  const dy = target.pos[1] - observer.pos[1];
  const dz = target.pos[2] - observer.pos[2];
  const dist = Math.hypot(dx, dy, dz);
  const flat = Math.hypot(dx, dz);
  // Straight under the feet there is no bearing: call it dead ahead.
  let angleDeg = 0;
  if (flat > 0.15) {
    const fx = Math.sin(observer.yaw);
    const fz = Math.cos(observer.yaw);
    const cos = Math.min(1, Math.max(-1, (dx * fx + dz * fz) / flat));
    angleDeg = (Math.acos(cos) * 180) / Math.PI;
  }
  const eye: Vec3Tuple = [observer.pos[0], observer.pos[1] + a.eyeHeight, observer.pos[2]];
  const elevDeg = elevationDeg(eye, target.pos);
  // P2-020: the observer's own beam (flashlight, headlight) on the rat's centre.
  // A beam that a table or a wall stops short of the rat does not count (one ray from the lens, only when it points at it).
  const aimPt: Vec3Tuple = [target.pos[0], target.pos[1] + TARGET_AIM_HEIGHT, target.pos[2]];
  let reach = observer.beam ? beamReach(observer.beam, aimPt) : 0;
  if (reach > 0 && observer.beam && env.occluded(observer.beam.pos, aimPt)) reach = 0;
  const none = (reason: Perception['reason']): Perception => ({ rate: 0, zone: 'none', reason, distance: dist, angleDeg, elevDeg, beam: reach });

  if (target.hidden) {
    const s = observer.searchAt;
    // Found only by an observer that is searching this very spot, stands within 0.5 m of the rat and faces it.
    const found =
      !!s &&
      Math.hypot(s[0] - target.pos[0], s[1] - target.pos[1], s[2] - target.pos[2]) <= SEARCH_SPOT_RADIUS &&
      dist <= SEARCH_REVEAL_RADIUS &&
      facesPoint(observer.bodyYaw ?? observer.yaw, observer.pos, target.pos);
    if (!found) return none('hidden');
  }

  // P4-013: an observer with an attention limit takes in nothing past it (a pedestrian), whatever his eyes could see.
  if (a.noticeRange !== undefined && dist >= a.noticeRange) return none('out_of_range');
  let zone: SightZone = 'none';
  let falloff = 0;
  if (angleDeg <= a.visionHalfAngleDeg && dist < a.visionRange) {
    zone = 'central';
    falloff = coneFalloff(angleDeg, a.visionHalfAngleDeg) * rangeFalloff(dist, a.visionRange);
  } else if (angleDeg <= a.peripheralHalfAngleDeg && dist < a.peripheralRange) {
    zone = 'peripheral';
    falloff = PERIPHERAL_GAIN * rangeFalloff(dist, a.peripheralRange);
  }
  // P2-020: inside his beam the rat is in his central vision out to the beam's reach, whatever the head and the band do.
  if (reach > 0 && observer.beam) {
    const inBeam = reach * rangeFalloff(dist, Math.max(a.visionRange, observer.beam.range + 0.5));
    if (inBeam > falloff) {
      zone = 'central';
      falloff = inBeam;
    }
  }
  if (zone === 'none') return none(dist >= Math.max(a.visionRange, a.peripheralRange) ? 'out_of_range' : 'out_of_cone');
  // P2-065: the vertical gaze band (both cones): a rat on a high shelf above it, or right at his shoes below it, is not seen.
  // A searching observer looks down round his shoes as well (the floor of the spot he searches).
  const band = observer.band ?? (observer.searchAt ? { down: 90, up: gazeBandOf(observer.archetype).up } : gazeBandOf(observer.archetype));
  if (reach <= 0 && !inBand(elevDeg, band)) return none('out_of_band');

  const to: Vec3Tuple = [target.pos[0], target.pos[1] + TARGET_AIM_HEIGHT, target.pos[2]];
  if (env.occluded(eye, to)) return none('blocked');

  const move = reach > 0 ? Math.max(MOVE_MULT[target.movement], observer.beam?.moveFloor ?? BEAM_SIGHT.moveFloor) : MOVE_MULT[target.movement];
  // P3-007: grill smoke on the line of sight thins what he sees (x0.25); a beam does not cut through it either.
  const smoke = env.smoke ? Math.min(1, Math.max(0, env.smoke(eye, to))) : 1;
  const rate = a.fillRate * falloff * lightMultiplier(env.light, a.lightFloor) * move * (target.reared ? REARED_MULT : 1) * sizeFactor(target.scale) * smoke;
  return { rate, zone, reason: smoke < 1 ? 'smoke' : 'seen', distance: dist, angleDeg, elevDeg, beam: reach };
}

/**
 * P7-320: a man who walks into the rat feels it on his shoe. His walking body (the 0.22 m cylinder) shoves a rat that stands
 * in the open on the floor in his way; before this only the rat's shoved step was heard (+0.22 on a still rat), so whether he
 * noticed hung on how many times his path happened to clip it. Now the bump itself makes him look down: the meter is raised
 * to at least `floor` (suspicious, past the re-arm margin). Not a hidden rat, not one up on a top or under him in a slot, and
 * only when his own step moved him toward it (a rat that runs into a standing man's heel is a footstep, not a bump).
 */
export const BUMP = {
  /** Feet to rat centre (m): his body radius 0.22 plus the rat's half width and a hair. */
  reach: 0.34,
  /** The rat's feet at most this far above or below his (m). */
  maxRise: 0.2,
  /** His step speed (m/s) at or over which it counts as walking into the rat. */
  minSpeed: 0.25,
  /** The meter after a bump: at least this (suspicious is 0.3, plus the 0.1 re-arm margin). */
  floor: 0.42,
  /** Seconds before another bump counts (one shove is one notice). */
  again: 3,
} as const;

/** True when a man whose feet moved from `prev` to `feet` in `dt` s walked into a rat at `rat` (see `BUMP`). Pure. */
export function walkedInto(o: { prev: Vec3Tuple; feet: Vec3Tuple; dt: number; rat: Vec3Tuple; hidden: boolean }): boolean {
  if (o.hidden || o.dt <= 0) return false;
  if (Math.abs(o.rat[1] - o.feet[1]) > BUMP.maxRise) return false;
  const rx = o.rat[0] - o.feet[0];
  const rz = o.rat[2] - o.feet[2];
  if (Math.hypot(rx, rz) > BUMP.reach) return false;
  const sx = o.feet[0] - o.prev[0];
  const sz = o.feet[2] - o.prev[2];
  const step = Math.hypot(sx, sz);
  if (step / o.dt < BUMP.minSpeed) return false;
  return sx * rx + sz * rz > 0;
}
