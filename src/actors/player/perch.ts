import type { PhysicsWorld } from '../../physics/world';
import { RAT_BODY } from '../../physics/ratController';
import type { Vec3Tuple } from '../../core/events';

/**
 * P2-179 corner perch. A grounded rat whose centre is past a top's edge stands on the capsule's round bottom against the
 * corner (centre up to 3 cm out). Rapier lets it creep outward there (about 4 mm/s) until it drops, and a facing driven
 * preset (Weighty) turns in place before it runs, so a perched rat facing away from the top slid off while it turned.
 * `sensePerch` finds the way back onto the top; the player then steps it on (`PlayerSystem.perchStep`).
 */
export const PERCH = {
  /** No floor this close (m) under the feet point: the centre is past an edge. */
  drop: 0.03,
  /**
   * Probe ring radii (m) around the feet point (out to the capsule plus its skin), and the band (m) round the feet height a
   * top must be in: from `below` under the feet to `above` over them (on an outside corner of a board the capsule sinks up
   * to 2 cm under the top).
   */
  rings: [0.015, RAT_BODY.radius - 0.002, RAT_BODY.radius + RAT_BODY.skin + 0.002] as readonly number[],
  below: 0.012,
  above: 0.025,
  /** Probe directions per ring. */
  dirs: 8,
  /** The probes that found the top must agree this much (length of their mean direction, 0 to 1). */
  agree: 0.5,
  /** Stick toward the top within this (cosine, about 70 degrees): the rat steps on at least at `speed` (m/s). */
  aim: 0.35,
  speed: 0.45,
  /** Stick along the edge (not away from the top, cosine over this): the rat is kept on at `settle` (m/s). */
  away: -0.35,
  /** No stick: it settles back onto the top at `settle`, unless already moving off faster than `still` (m/s). */
  settle: 0.15,
  still: 0.2,
  /** The most (m/s2) the perch changes the speed toward the top by: it steps the rat on, never flings it. */
  accel: 12,
  /** Once perched, the rat is kept stepping on (or settling) until its centre is this far (m) in from the edge. */
  inset: 0.015,
} as const;

/**
 * Unit direction (x, z) from the feet point back onto the top it is perched on, or null when the floor is under the feet
 * point (or nothing near the feet height is around it: a plain fall, a gap with floor on both sides). `last` is the
 * direction found last step: the perch goes on until the feet are `PERCH.inset` in from the edge along it.
 */
export function sensePerch(physics: PhysicsWorld, feet: Vec3Tuple, last: [number, number] | null = null): [number, number] | null {
  const down = { x: 0, y: -1, z: 0 };
  const floorAt = (x: number, z: number): boolean => physics.raycastWorld({ x, y: feet[1] + 0.01, z }, down, PERCH.drop + 0.01, true) !== null;
  if (floorAt(feet[0], feet[2])) {
    if (last && !floorAt(feet[0] - last[0] * PERCH.inset, feet[2] - last[1] * PERCH.inset)) return last;
    return null;
  }
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (const r of PERCH.rings) {
    for (let i = 0; i < PERCH.dirs; i++) {
      const a = (i / PERCH.dirs) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const from = feet[1] + PERCH.above + 0.005;
      const h = physics.raycastWorld({ x: feet[0] + dx * r, y: from, z: feet[2] + dz * r }, down, PERCH.above + PERCH.below + 0.005, true);
      // A probe starting inside something (a wall beside the perch) hits at once: not a top.
      if (!h || h.toi <= 1e-4 || h.normal.y < 0.7) continue;
      sx += dx;
      sz += dz;
      n++;
    }
  }
  if (n === 0) return null;
  const l = Math.hypot(sx, sz);
  if (l / n < PERCH.agree) return null;
  return [sx / l, sz / l];
}

/**
 * The horizontal velocity a perched rat gets this step: `vel` with its part toward the top (`toward`) raised toward the step
 * on speed when the stick (`stick`, unit, or null) points at the top, toward the settle speed when it points along the edge
 * or there is no stick, by at most `PERCH.accel` this step; unchanged when the stick points off the edge, or with no stick
 * when the rat is already moving off (a slide off the edge goes on).
 */
export function perchVelocity(vel: [number, number], toward: [number, number], stick: [number, number] | null, dt: number): [number, number] {
  const along = vel[0] * toward[0] + vel[1] * toward[1];
  let want: number | null = null;
  if (stick) {
    const aim = stick[0] * toward[0] + stick[1] * toward[1];
    if (aim >= PERCH.aim) want = PERCH.speed;
    else if (aim > PERCH.away && along > -PERCH.still) want = PERCH.settle;
  } else if (along > -PERCH.still) want = PERCH.settle;
  if (want === null || along >= want) return vel;
  const add = Math.min(want - along, PERCH.accel * dt);
  return [vel[0] + toward[0] * add, vel[1] + toward[1] * add];
}
