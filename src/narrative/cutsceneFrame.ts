import type { CamPose, Vec3 } from './cutscene';

/**
 * Subtitle framing for cutscene shots (P2-174, decisions P1-023: the camera, not the box, makes room for the rat).
 *
 * A shot that plays lines keeps the player rat above the subtitle box for the whole shot: when the rat's lowest point
 * would sit under `limit` (NDC y, the box top is about -0.72 at 720p with a margin), the view tips down by exactly the
 * missing angle, so the rat rises on screen. Tipping is a rotation about the camera's right axis, which changes every
 * point's angle in the (up, forward) plane by the same amount, so one step is exact. The tilt is capped so the rat's top
 * stays under `top` (the letterbox bar) and by `maxTilt`. A rat that is not in the frame at all (behind the camera, off
 * to a side, wholly under the bottom edge) is left alone: the shot is about something else.
 */
export const CUT_FRAME = {
  /** NDC y the rat's lowest point must stay above while a shot has lines. */
  limit: -0.6,
  /** NDC y the rat's highest point must stay under (the top letterbox bar is about 0.8). */
  top: 0.7,
  /** Never tip more than this (rad). */
  maxTilt: 0.6,
} as const;

/**
 * P7-411: the subtitle box grows with the UI text size (Accessibility > Text size; the line is `--sub-size` x k), so the rat
 * must stay higher. The box's top at 100 percent is about 0.27 of the screen height above the bottom edge (in NDC, from
 * -1) and grows about in step with k; the limit keeps the same margin over it: -0.6 at 100, -0.53 at 125, -0.465 at 150.
 */
export const SUB_LIMIT_PER_K = 0.27;

/**
 * P7-430: the line's size relative to Medium (`--sub-base` 17, 21, 27 px in styles.css). Large makes the box taller the same
 * way a bigger Text size does; Small never lowers the limit (the box keeps its portrait height).
 */
export const SUB_SIZE_K: Readonly<Record<'small' | 'medium' | 'large', number>> = { small: 17 / 21, medium: 1, large: 27 / 21 };

/**
 * The subtitle box's growth over 100 percent and Medium: Text size (percent) times the Subtitle size ratio (at least 1). Feeds
 * `subtitleLimitFor` (cutscene framing) and the follow camera's `subtitleTiltScale`. Both settings at their biggest
 * (150 percent, Large) give about 1.93.
 */
export function subtitleBoxScale(textScalePct: number, subtitleSize: string): number {
  const t = Number.isFinite(textScalePct) && textScalePct > 0 ? textScalePct / 100 : 1;
  const s = SUB_SIZE_K[subtitleSize as keyof typeof SUB_SIZE_K] ?? 1;
  return t * Math.max(1, s);
}

export function subtitleLimitFor(k: number): number {
  const s = Number.isFinite(k) ? Math.max(1, Math.min(2, k)) : 1;
  return CUT_FRAME.limit + SUB_LIMIT_PER_K * (s - 1);
}

export interface CutFrameResult {
  pose: CamPose;
  /** The tilt applied (rad, 0 when none was needed). */
  tilt: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Tips `pose` down so the points (the rat's body box corners) stay above `opts.limit` on screen. `aspect` is the
 * viewport's width / height (for the in-frame test). Returns the pose unchanged (tilt 0) when no tilt is needed or the
 * rat is not in frame.
 */
export function liftOverSubtitle(
  pose: CamPose,
  points: readonly Vec3[],
  aspect: number,
  opts: { limit: number; top: number; maxTilt: number } = CUT_FRAME,
  /** P2-121: share of the tilt applied (0..1): the last shot of the intro eases it out after its last line (`ShotDef.handover`). */
  scale = 1,
): CutFrameResult {
  const none = { pose, tilt: 0 };
  if (points.length === 0) return none;
  const fwd = norm(sub(pose.target, pose.pos));
  // Straight up or down: no stable right axis.
  if (Math.abs(fwd[1]) > 0.995) return none;
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const th = Math.tan((pose.fov * Math.PI) / 360);
  const tw = th * aspect;
  let below = -Infinity; // largest angle under the view axis (rad)
  let above = -Infinity; // largest angle over it
  let inX = false;
  let overBottom = false;
  let depthSum = 0;
  for (const p of points) {
    const d = sub(p, pose.pos);
    const depth = dot(d, fwd);
    depthSum += depth;
    if (depth <= 0.01) return none; // a corner behind the camera: not a framed rat
    const y = dot(d, up);
    const x = dot(d, right);
    if (Math.abs(x / (depth * tw)) <= 1) inX = true;
    if (y / (depth * th) > -1) overBottom = true;
    below = Math.max(below, Math.atan2(-y, depth));
    above = Math.max(above, Math.atan2(y, depth));
  }
  if (!inX || !overBottom) return none;
  const want = below - Math.atan(-opts.limit * th);
  if (want <= 0) return none;
  const room = Math.atan(opts.top * th) - above;
  const tilt = Math.min(want, Math.max(0, room), opts.maxTilt) * Math.min(1, Math.max(0, scale));
  if (tilt <= 1e-5) return none;
  // Rotate the forward axis down about `right` by `tilt`. The aim point moves in to the rat's depth (never further than
  // it was): there the tipped axis passes over the rat's lowest point, so the aim stays in free space above the floor
  // (the camera's clear check runs on the line from the aim).
  const dist = Math.min(Math.hypot(...sub(pose.target, pose.pos)), depthSum / points.length);
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  const f2: Vec3 = [fwd[0] * c - up[0] * s, fwd[1] * c - up[1] * s, fwd[2] * c - up[2] * s];
  return {
    pose: { pos: [...pose.pos], target: [pose.pos[0] + f2[0] * dist, pose.pos[1] + f2[1] * dist, pose.pos[2] + f2[2] * dist], fov: pose.fov },
    tilt,
  };
}
