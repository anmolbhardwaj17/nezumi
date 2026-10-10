import type { RayHit } from '../../physics/world';

/**
 * Nose stop (P2-150): the drawn rat's snout reaches about 15 cm in front of its 3 cm physics capsule, so a rat that walked
 * up to a wall had its head 12 cm inside it. The physics stays exactly as it was (every reach, squeeze mouth, bot path
 * and the thin post slide measure from the capsule); instead the drawn body is held back along its heading by however far
 * the snout would be inside the wall, so the nose stops at the wall while the capsule walks the last few centimetres.
 *
 * Horizontal rays at two snout heights go from the capsule's axis to where the drawn snout tip is (last frame), and to
 * where it would be with the head turned 8 degrees further either way or on with a fast turn. A hit counts as a wall when its face
 * is steep (a ramp or a slope ahead does not count) and the obstacle rises more than a step over the ground in front of it
 * (a stair riser the rat walks up does not count). The hold back grows quickly (the snout never lags into a wall at a
 * sprint) and lets go more slowly, so the body glides forward again when the rat turns away.
 */
export const NOSE_STOP = {
  /**
   * The snout tip in front of the feet point at scale 1 (m) is `neck` along the heading plus `head` along the head's own
   * heading (Haru's nose tip bead at rest: 0.085 + 0.071 = 0.156). Used until the first pose is drawn.
   */
  neck: 0.085,
  head: 0.071,
  /** Added to the drawn head's length (m, scale 1): the tip moves on within a frame. */
  margin: 0.002,
  /** Head turns (deg) round the drawn one the tip is checked at: a turn swings the head on before the next frame. */
  headYaw: [-8, 0, 8] as const,
  /** Seconds of the body's turn rate the head is checked ahead by (the head leads a turn). */
  turnLead: 0.05,
  /** Ray heights over the feet at scale 1 (m): the lowered head of a sneak and the snout of a walk. */
  heights: [0.034, 0.05] as const,
  /** Gap kept between the snout tip and the wall (m). */
  clear: 0.002,
  /** Most the body is held back (m, scale 1): the snout past the capsule, more at a wall met at an angle. */
  maxBack: 0.145,
  /** How fast the hold back may grow and shrink (m/s). */
  grow: 6,
  shrink: 1.4,
  /** Faces with a normal steeper than this (|y| under it) are walls; flatter ones are ramps and slopes. */
  wallNy: 0.6,
  /** An obstacle rising this little over the ground just in front of it is a step, not a wall (m, scale 1). */
  riser: 0.03,
  /** Ray hits nearer than this are ignored (the ray started inside something thin). */
  minToi: 0.015,
} as const;

type V3 = { x: number; y: number; z: number };
export type RayFn = (origin: V3, dir: V3, maxDist: number, solid?: boolean) => RayHit | null;

/**
 * How far (m) the drawn body must sit back along the heading `facing` (yaw, forward = (sin, cos)) so the snout of a rat
 * of size `scale` with its feet at `feet`, turning at `turn` rad/s, does not enter a wall. 0 when nothing is in front. `tip` is where the drawn snout
 * tip was on the last frame, in the body's own frame (x left, z forward, from the feet point; null before the first pose):
 * the head turns, reaches and bobs with the gait, so the check starts from the real tip and fans the head a little either
 * way round the neck (a turn swings it further before the next frame).
 */
export function noseStopTarget(
  ray: RayFn,
  feet: readonly [number, number, number],
  facing: number,
  scale: number,
  tip: readonly [number, number, number] | null = null,
  turn = 0,
): number {
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  const neck = NOSE_STOP.neck * scale;
  // The head from the neck to the tip, in the body frame: its yaw (rad, + toward x) and length.
  const lx = tip ? tip[0] : 0;
  const lz = tip ? Math.max(tip[2], neck + 0.02 * scale) : neck + NOSE_STOP.head * scale;
  const headYaw = Math.atan2(lx, lz - neck);
  const headLen = Math.hypot(lx, lz - neck) + NOSE_STOP.margin * scale;
  let need = 0;
  // A fast turn (Snappy turns 15 degrees a step at a sprint) swings the head on with the body: one more ray ahead of it.
  const swing = Math.sign(turn) * (Math.abs(turn) * NOSE_STOP.turnLead + (NOSE_STOP.headYaw[2] * Math.PI) / 180);
  // Round the drawn head (the player tops the hold back up on every frame from the head it just drew, so a head that
  // whipped further between steps is still kept out).
  const fan = NOSE_STOP.headYaw.map((d) => (d * Math.PI) / 180);
  for (const a of [...fan.map((d) => headYaw + d), headYaw + swing]) {
    // The tip in the body frame, then in the world (x left: rotating +z by the yaw).
    const bx = Math.sin(a) * headLen;
    const bz = neck + Math.cos(a) * headLen;
    const tx = fx * bz + fz * bx;
    const tz = fz * bz - fx * bx;
    const len = Math.hypot(tx, tz);
    const dir = { x: tx / len, y: 0, z: tz / len };
    const reach = len + NOSE_STOP.clear;
    for (const h of NOSE_STOP.heights) {
      const origin = { x: feet[0], y: feet[1] + h * scale, z: feet[2] };
      const hit = ray(origin, dir, reach);
      if (!hit || hit.toi < NOSE_STOP.minToi * scale) continue;
      if (Math.abs(hit.normal.y) >= NOSE_STOP.wallNy) continue;
      // How far the tip would be past the wall face (along the face normal), and how much of that one step back along
      // the heading takes away.
      const nl = Math.hypot(hit.normal.x, hit.normal.z) || 1;
      const nx = -hit.normal.x / nl;
      const nz = -hit.normal.z / nl;
      const into = (reach - hit.toi) * (dir.x * nx + dir.z * nz);
      const back = fx * nx + fz * nz;
      if (into <= 0 || back < 0.25) continue;
      if (!isWall(ray, hit, feet[1], scale)) continue;
      need = Math.max(need, into / back);
    }
  }
  return Math.min(NOSE_STOP.maxBack * scale, need);
}

/** True when the obstacle at `hit` rises more than a step over the ground just in front of it. */
function isWall(ray: RayFn, hit: RayHit, feetY: number, scale: number): boolean {
  const n = hit.normal;
  const nl = Math.hypot(n.x, n.z) || 1;
  const ox = n.x / nl;
  const oz = n.z / nl;
  const down = { x: 0, y: -1, z: 0 };
  // Ground in front of the face (1 cm out), from the hit height down.
  const front = ray({ x: hit.point.x + ox * 0.01, y: hit.point.y, z: hit.point.z + oz * 0.01 }, down, 0.25, false);
  const ground = front ? hit.point.y - front.toi : feetY;
  // Top of the obstacle just behind the face, from a little over the step limit above that ground.
  const probeY = ground + NOSE_STOP.riser * scale + 0.004;
  if (probeY <= hit.point.y) return true; // the face goes on above the step limit right where the ray hit it
  const top = ray({ x: hit.point.x - ox * 0.006, y: probeY, z: hit.point.z - oz * 0.006 }, down, probeY - ground + 0.01, true);
  // Solid at the probe point (toi 0): the obstacle is taller than a step there.
  if (!top) return false;
  return top.toi < 1e-4;
}

/** One sim step of the hold back toward `target`: quick to grow, slower to let go. */
export function stepNoseBack(cur: number, target: number, dt: number): number {
  if (target > cur) return Math.min(target, cur + NOSE_STOP.grow * dt);
  return Math.max(target, cur - NOSE_STOP.shrink * dt);
}
