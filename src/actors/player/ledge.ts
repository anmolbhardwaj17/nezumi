import type { PhysicsWorld } from '../../physics/world';
import { RAT_BODY } from '../../physics/ratController';
import type { Vec3Tuple } from '../../core/events';

/**
 * Ledge sensing for the jump-grab. From the rat's chest a ray goes forward to find a wall, then a ray goes down just
 * inside the wall to find its top edge. A ledge can be grabbed when its top is above the feet by `minAbove` to
 * `reach` (the forepaws' reach), the wall is higher than the step height, and there is room to pull up onto it.
 */
export const LEDGE = {
  /** Height of the forward ray above the feet. */
  chest: 0.07,
  /** How far past the capsule surface the wall may be. */
  wallReach: 0.05,
  /** The ledge top may be this far above the feet and still be grabbed (forepaw reach). */
  reach: 0.09,
  /** A ledge lower than this above the feet is just a step. */
  minAbove: 0.04,
  /** How high above the feet the top search starts; a wall taller than this is not a ledge. */
  searchUp: 0.3,
  /** Clear headroom needed above the ledge top to pull up. */
  headroom: 0.1,
  /** Feet hang this far below the ledge top. */
  hangDrop: 0.085,
  /** Pull up lands this far over the edge. */
  pullForward: 0.055,
} as const;

export interface LedgeHit {
  /** World y of the top surface. */
  top: number;
  /** Feet position while hanging (against the wall, below the edge). */
  hang: Vec3Tuple;
  /** Feet position after the pull up (on top, over the edge). */
  land: Vec3Tuple;
  /** Horizontal unit normal of the wall face (pointing out toward the rat). */
  normal: [number, number];
}

/** Finds a grabbable ledge ahead of the rat, or null. `facing` is the unit horizontal heading. */
export function senseLedge(physics: PhysicsWorld, feet: Vec3Tuple, facing: [number, number]): LedgeHit | null {
  const o = { x: feet[0], y: feet[1] + LEDGE.chest, z: feet[2] };
  const wall = physics.raycastWorld(o, { x: facing[0], y: 0, z: facing[1] }, RAT_BODY.radius + LEDGE.wallReach, false);
  if (!wall || Math.abs(wall.normal.y) > 0.3) return null;
  const nl = Math.hypot(wall.normal.x, wall.normal.z);
  if (nl < 0.5) return null;
  const nx = wall.normal.x / nl;
  const nz = wall.normal.z / nl;
  // Top edge: a ray straight down from just inside the wall, starting above the reach.
  const sx = wall.point.x - nx * 0.02;
  const sz = wall.point.z - nz * 0.02;
  const startY = feet[1] + LEDGE.searchUp;
  const down = physics.raycastWorld({ x: sx, y: startY, z: sz }, { x: 0, y: -1, z: 0 }, LEDGE.searchUp + 0.02, true);
  if (!down || down.toi <= 1e-4) return null; // started inside geometry: the wall is taller than a ledge
  const top = startY - down.toi;
  const above = top - feet[1];
  if (above < LEDGE.minAbove || above > LEDGE.reach) return null;
  if (physics.raycastWorld({ x: sx - nx * 0.02, y: top + 0.003, z: sz - nz * 0.02 }, { x: 0, y: 1, z: 0 }, LEDGE.headroom, true)) return null;
  const off = RAT_BODY.radius + RAT_BODY.skin + 0.002;
  return {
    top,
    hang: [wall.point.x + nx * off, top - LEDGE.hangDrop, wall.point.z + nz * off],
    land: [wall.point.x - nx * LEDGE.pullForward, top, wall.point.z - nz * LEDGE.pullForward],
    normal: [nx, nz],
  };
}
