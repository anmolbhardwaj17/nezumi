import { MOVE } from './moveTuning';
import { swingArc } from './swing';

/**
 * P4-056 swing assist for Thread-Line hook swings (Anmol 2026-10-27: "a forgiving swing, larger catch window, auto pump
 * assist, a clear release cue"). Pure. The numbers are `MOVE.thread.assist`.
 *
 * Pump: any stick held along the swing (at least `stick`) pushes with the swing's motion, so a player who just holds the
 * stick toward the far side still builds the swing (the plain cord swing only pumps while the stick agrees with it).
 *
 * Release: on a hook that names its landing side (`HookPoint.land`, +1 far, -1 back), a jump press is held until the swing
 * can throw there: its arc at least `minArc` and the body moving toward that side at `aim` of the arc (capped at
 * `MOVE.swing.releaseCap`, where the throw is best), or already past the cap on that side (the cord swing's own release then
 * throws toward it). The press is the release window: a press at any time of the swing crosses.
 */
const A = MOVE.thread.assist;
const S = MOVE.swing;

/** The pump with the assist: a stick held either way along the swing pushes with its motion (from still: the stick's way). */
export function assistPump(pump: number, omega: number): number {
  const a = Math.abs(pump);
  if (a < A.stick || Math.abs(omega) < 1e-3) return pump;
  return Math.sign(omega) * a;
}

/** The angle (rad, unsigned) on the landing side where a held jump lets go for a swing of arc `arc`. */
export function releaseAngle(arc: number): number {
  return Math.min(S.releaseCap, arc * A.aim);
}

/**
 * Whether a jump held on a swing toward `side` (+1 far, -1 back) lets go now: the arc is big enough and the body is at the
 * release angle on that side while still moving toward it, or past the release cap on that side (the throw then goes that
 * way whatever the motion), or the press has been held `hold` s. `minArc`: the hook's own (`HookPoint.releaseArc`, P7-203).
 */
export function releaseReady(theta: number, omega: number, len: number, side: 1 | -1, held: number, minArc: number = A.minArc): boolean {
  if (held >= A.hold - 1e-9) return true;
  const arc = swingArc(theta, omega, len);
  if (arc < minArc - 1e-9) return false;
  const at = side * theta;
  if (at >= S.releaseCap - 1e-9) return true;
  return at >= releaseAngle(arc) - 1e-9 && side * omega > 0;
}

/** The release cue (the "Let go" prompt) shows on a hook with a landing side once a held jump will be honoured soon. */
export function releaseCue(theta: number, omega: number, len: number, minArc: number = A.minArc): boolean {
  return swingArc(theta, omega, len) >= minArc - 1e-9;
}

/** The landing side of a hook (`HookPoint.land`) as a swing side: +1 far, -1 back, 0 none. */
export function landSide(land: 'far' | 'back' | undefined): 1 | -1 | 0 {
  return land === 'far' ? 1 : land === 'back' ? -1 : 0;
}

/**
 * P7-203: the swing plane's heading after a step of steering (`MOVE.thread.steer`): toward the stick's world direction
 * `dir` (x, z, unit) taken either way along the plane, at `rate` times the tilt `mag`, kept within `max` of `yaw0` (the
 * heading the line caught on). Returns `yaw` unchanged under the stick threshold or within the dead angle.
 */
export function steerYaw(yaw: number, yaw0: number, dir: readonly [number, number], mag: number, dt: number): number {
  const T = MOVE.thread.steer;
  if (mag < T.stick || dt <= 0 || Math.hypot(dir[0], dir[1]) < 0.5) return yaw;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  let d = wrap(Math.atan2(dir[0], dir[1]) - yaw);
  if (d > Math.PI / 2) d -= Math.PI;
  else if (d < -Math.PI / 2) d += Math.PI;
  if (Math.abs(d) < T.dead) return yaw;
  const turn = Math.sign(d) * Math.min(Math.abs(d), T.rate * Math.min(1, mag) * dt);
  const off = Math.max(-T.max, Math.min(T.max, wrap(yaw + turn - yaw0)));
  return yaw0 + off;
}
