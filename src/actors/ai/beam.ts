import type { Vec3Tuple } from '../../core/events';

/**
 * A light beam a guard carries (a flashlight, a bicycle headlight), as his eyes use it (P2-020, pure). The beam extends his
 * vision along it: a rat inside it is seen as in his central cone whatever the head does (out of the cone, past the
 * vision range up to the beam's reach, under the gaze band), and a rat caught in a beam stands out even when it keeps
 * still (eye shine, a shape in a pool of light): its movement counts at least as `BEAM_SIGHT.moveFloor`.
 */
export interface Beam {
  /** Lens position (world). */
  pos: Vec3Tuple;
  /** Unit direction the beam points along. */
  dir: Vec3Tuple;
  /** Half angle of the cone (rad, the spot light's angle). */
  angle: number;
  /** How far the beam reaches (m). */
  range: number;
  /**
   * P5-006: the movement floor inside this beam (default `BEAM_SIGHT.moveFloor`: a still rat in a flashlight stands out). A
   * sentry's lighter lamp has 0: its flame lights the rat, but a still one is still hard to make out.
   */
  moveFloor?: number;
}

export const BEAM_SIGHT = {
  /** Movement multiplier floor for a rat inside the beam (MOVE_MULT walk is 1, still 0.12). */
  moveFloor: 1,
  /** Fraction of the half angle where the beam is full strength; it eases to `edge` at the cone's edge. */
  core: 0.6,
  edge: 0.5,
} as const;

/**
 * How squarely `p` sits in the beam: 1 in the core, easing to `BEAM_SIGHT.edge` at the edge of the cone, 0 outside the cone,
 * behind the lens or past the range. Pure.
 */
export function beamReach(b: Beam, p: Vec3Tuple): number {
  const dx = p[0] - b.pos[0];
  const dy = p[1] - b.pos[1];
  const dz = p[2] - b.pos[2];
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-4 || d > b.range) return 0;
  const cos = (dx * b.dir[0] + dy * b.dir[1] + dz * b.dir[2]) / d;
  if (cos <= 0) return 0;
  const ang = Math.acos(Math.min(1, cos));
  if (ang > b.angle) return 0;
  const core = b.angle * BEAM_SIGHT.core;
  if (ang <= core) return 1;
  return 1 + (BEAM_SIGHT.edge - 1) * ((ang - core) / (b.angle - core));
}
