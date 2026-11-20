/**
 * P6-072: the render frame's pose time for the rat, cut into slices.
 *
 * The rat is posed once per render frame on the sim time that frame ran (`RegionRuntime` frame: `player.syncFrame`). A
 * loaded page at time scale 4 (every mission run) runs up to 0.2 s of sim (12 steps) a frame, and one pose call was clamped
 * to 0.1 s: the drawn body fell behind the feet on a fast climb (M44's stand post, M46's mooring rope) while the follow
 * camera, stepped on the sim clock, framed the feet, so the head and hips left the lens only under load. Now a frame is
 * posed in equal slices of at most `POSE_SLICE` s, and of at most `POSE_STEP_M` of the drawn feet's move, up to
 * `POSE_CALLS` calls; a normal frame (a 60 Hz step, or a few steps of a walk) is one call.
 *
 * P6-075: the move limit was first there for the spine's surface follow (`SpineFollow2D.step`, follow2d.ts), which moved
 * its lead at most 24 sub steps of 2 mm (4.8 cm) a call; that cap is gone (one call covers all the lead may move in its
 * time). The move limit stays for the foot planner: the sprint's bounding gallop (about 8.6 strides a second at 2.6 m/s)
 * keeps its pairs (front pair, hind pair, flight) only when a call is about one 60 Hz step of it. One call of 4 steps
 * (17 cm) lands a third of the touch downs and mixes the pairs. A slice is never shorter than a sim step, though: the gait
 * is made at 60 Hz, one call a step, and finer slices cost a call each for nothing. So a 60 Hz sprint frame (4.3 cm) and
 * a fast fall at 60 Hz are one call again (P6-072 made them two), and a sprint frame of 4 steps is four (it was five).
 * The body is drawn part way along the frame's move on each slice (`PlayerSystem.syncFrame`), and what counts once a
 * frame (the gait probe's frame) is done on the last slice.
 */

/** Longest single pose step (s of sim). */
export const POSE_SLICE = 0.1;
/** Farthest the drawn feet move in one pose call (m): about one 60 Hz step of the sprint's gallop (2.6 m/s, 4.3 cm). */
export const POSE_STEP_M = 0.04;
/** Most pose calls in one render frame (a teleport or a long hitch is not caught up further). */
export const POSE_CALLS = 8;

/**
 * The pose steps for `total` s of sim over which the drawn feet moved `moved` m, the sim stepping `step` s: equal slices
 * that add up to `total`, each at most `POSE_SLICE` s and (down to one sim step) `POSE_STEP_M` m, at most `POSE_CALLS` of
 * them (the time is capped at `POSE_CALLS * POSE_SLICE`). 0 or less (or not finite) gives `[0]`: one call that poses
 * nothing new (a held sim).
 */
export function poseSlices(total: number, moved = 0, step = 1 / 60): number[] {
  if (!Number.isFinite(total) || total <= 0) return [0];
  const t = Math.min(total, POSE_CALLS * POSE_SLICE);
  const byTime = Math.ceil(t / POSE_SLICE - 1e-9);
  const steps = Number.isFinite(step) && step > 0 ? Math.max(1, Math.round(total / step)) : 1;
  const byMove = Number.isFinite(moved) && moved > 0 ? Math.min(steps, Math.ceil(moved / POSE_STEP_M - 1e-9)) : 1;
  const n = Math.max(1, Math.min(POSE_CALLS, Math.max(byTime, byMove)));
  return Array.from({ length: n }, () => t / n);
}
