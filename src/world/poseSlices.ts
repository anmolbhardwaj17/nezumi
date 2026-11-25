/**
 * P6-072: the render frame's pose time for the rat, cut into slices.
 *
 * The rat is posed once per render frame on the sim time that frame ran (`RegionRuntime` frame: `player.syncFrame`). A
 * loaded page at time scale 4 (every mission run) runs up to 0.2 s of sim (12 steps) a frame, and one pose call was clamped
 * to 0.1 s: the drawn body fell behind the feet on a fast climb (M44's stand post, M46's mooring rope) while the follow
 * camera, stepped on the sim clock, framed the feet, so the head and hips left the lens only under load. Now a frame is
 * posed in equal slices of at most `POSE_SLICE` s, up to `POSE_CALLS` calls; a normal frame (a 60 Hz step, or a few
 * steps at time scale 4) is one call.
 *
 * P6-075 cut a fast frame by the drawn feet's move too (4 cm a call, never under a sim step), for the foot planner: the
 * sprint's bounding gallop (about 8.6 strides a second at 2.6 m/s) keeps its pairs only when the planner steps about one
 * 60 Hz step at a time, and one call of 4 steps landed a third of the touch downs. P7-377: the planner now walks a long
 * call through on its own 60 Hz steps (`FootPlanner.update`, `PLAN_STEP`), so the slicing is by time alone: a slow frame
 * of 3 steps (20 fps) or a scale 4 sprint frame of 4 is one pose call (it was 3 and 4), and keeps every touch down and
 * its claw foley. The spine's surface follow has had no per call cap since P6-075. The body is drawn part way along the
 * frame's move on each slice (`PlayerSystem.syncFrame`), and what counts once a frame (the gait probe's frame) is done on
 * the last slice.
 */

/** Longest single pose step (s of sim). */
export const POSE_SLICE = 0.1;
/** Most pose calls in one render frame (a teleport or a long hitch is not caught up further). */
export const POSE_CALLS = 8;

/**
 * The pose steps for `total` s of sim: equal slices that add up to `total`, each at most `POSE_SLICE` s, at most
 * `POSE_CALLS` of them (the time is capped at `POSE_CALLS * POSE_SLICE`). 0 or less (or not finite) gives `[0]`: one call
 * that poses nothing new (a held sim).
 */
export function poseSlices(total: number): number[] {
  if (!Number.isFinite(total) || total <= 0) return [0];
  const t = Math.min(total, POSE_CALLS * POSE_SLICE);
  const n = Math.max(1, Math.min(POSE_CALLS, Math.ceil(t / POSE_SLICE - 1e-9)));
  return Array.from({ length: n }, () => t / n);
}
