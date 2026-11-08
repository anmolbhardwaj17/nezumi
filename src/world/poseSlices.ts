/**
 * P6-072: the render frame's pose time for the rat, cut into slices.
 *
 * The rat is posed once per render frame on the sim time that frame ran (`RegionRuntime` frame: `player.sync(alpha, animDt)`).
 * Two limits of one pose call made the drawn body depend on how many sim steps a frame ran:
 * - the pose time was clamped to 0.1 s a call, and a loaded page at time scale 4 (every mission run) runs up to 0.2 s of sim
 *   (12 steps) a frame;
 * - the spine's surface follow (`SpineFollow2D.step`, src/actors/rat/spine/follow2d.ts) moves its lead at most 24 sub steps of
 *   2 mm a call, 0.048 m, whatever the time: the bot climbs M44's stand post at 0.7 m/s, 0.047 m a frame of 4 steps, and
 *   0.14 m a loaded frame of 12 steps.
 * The drawn body then fell behind the feet on a climb (M44's stand post, M46's mooring rope) while the follow camera, stepped
 * on the sim clock, framed the feet: the head and hips left the lens only under load. Now a frame is posed in equal slices of
 * at most `POSE_SLICE` s and `POSE_STEP_M` m of the drawn feet's move, up to `POSE_CALLS` calls; a normal frame (one or a few
 * steps, a walk) is still one call.
 */

/** Longest single pose step (s of sim). */
export const POSE_SLICE = 0.1;
/** Farthest the drawn feet move in one pose call (m): under the surface follow's 0.048 m a call. */
export const POSE_STEP_M = 0.04;
/** Most pose calls in one render frame (a teleport or a long hitch is not caught up further). */
export const POSE_CALLS = 8;

/**
 * The pose steps for `total` s of sim over which the drawn feet moved `moved` m: equal slices that add up to `total`, each at
 * most `POSE_SLICE` s and `POSE_STEP_M` m, at most `POSE_CALLS` of them (the time is capped at `POSE_CALLS * POSE_SLICE`).
 * 0 or less (or not finite) gives `[0]`: one call that poses nothing new (a held sim).
 */
export function poseSlices(total: number, moved = 0): number[] {
  if (!Number.isFinite(total) || total <= 0) return [0];
  const t = Math.min(total, POSE_CALLS * POSE_SLICE);
  const byTime = Math.ceil(t / POSE_SLICE - 1e-9);
  const byMove = Number.isFinite(moved) && moved > 0 ? Math.ceil(moved / POSE_STEP_M - 1e-9) : 1;
  const n = Math.max(1, Math.min(POSE_CALLS, Math.max(byTime, byMove)));
  return Array.from({ length: n }, () => t / n);
}
