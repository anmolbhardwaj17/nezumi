import type { Vec3Tuple } from '../../core/events';

/**
 * Path following for a walking human (pure): walks a polyline of navmesh corner points at a fixed speed, turning toward
 * the next corner at a limited rate and only stepping when it roughly faces it (a heavy human turns on the spot
 * first, with stepping feet, then walks). Yaw 0 faces +z, forward is (sin yaw, cos yaw), like everything else.
 */
export const FOLLOW = {
  /** Patrol and investigate speed (m/s), STYLE_BIBLE: heavy, slow. */
  walkSpeed: 1.1,
  /** Turn rate while walking and while turning on the spot (rad/s). */
  turnRate: 3.2,
  /** He only steps forward when the heading error is under this (rad). */
  moveAngle: 0.5,
  /** A corner counts as reached within this distance (m). */
  reach: 0.06,
} as const;

export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Turns `yaw` toward `target` by at most `rate * dt`. Returns the new yaw and the signed turn rate actually applied (rad/s). */
export function turnToward(yaw: number, target: number, rate: number, dt: number): { yaw: number; turn: number } {
  const diff = wrapAngle(target - yaw);
  const maxStep = rate * dt;
  const step = Math.abs(diff) <= maxStep ? diff : Math.sign(diff) * maxStep;
  return { yaw: wrapAngle(yaw + step), turn: dt > 0 ? step / dt : 0 };
}

export type Locomotion = 'walk' | 'turn' | 'idle';

export interface FollowStep {
  pos: Vec3Tuple;
  yaw: number;
  /** What the legs are doing: walking, turning on the spot, or standing. */
  mode: Locomotion;
  /** Signed turn rate this step (rad/s). */
  turn: number;
  /** Ground speed this step (m/s). */
  speed: number;
}

export class PathFollower {
  private path: Vec3Tuple[] = [];
  private i = 0;

  /** Starts a new path (the first point is where the walker is). An empty or one point path is already done. */
  setPath(points: readonly Vec3Tuple[] | null): void {
    this.path = points ? points.map((p) => [p[0], p[1], p[2]] as Vec3Tuple) : [];
    this.i = this.path.length > 0 ? 1 : 0;
  }

  /** Nothing left to walk. */
  get done(): boolean {
    return this.i >= this.path.length;
  }

  /** The point being walked to, or null. */
  get next(): Vec3Tuple | null {
    return this.path[this.i] ?? null;
  }

  /** Remaining corner points (for the debug view), the walker's own position excluded. */
  remaining(): Vec3Tuple[] {
    return this.path.slice(this.i);
  }

  /** Where the path ends. */
  get end(): Vec3Tuple | null {
    return this.path[this.path.length - 1] ?? null;
  }

  step(pos: Vec3Tuple, yaw: number, dt: number, speed: number = FOLLOW.walkSpeed): FollowStep {
    let p: Vec3Tuple = pos;
    // Corners already reached are dropped (also several in one step for a tight bend).
    while (!this.done) {
      const n = this.path[this.i] as Vec3Tuple;
      if (Math.hypot(n[0] - p[0], n[2] - p[2]) > FOLLOW.reach) break;
      this.i++;
      // Stopping on the last corner puts the walker exactly on it (at most `reach` away).
      if (this.done) p = [n[0], n[1], n[2]];
    }
    const n = this.next;
    if (!n) return { pos: p, yaw, mode: 'idle', turn: 0, speed: 0 };
    const dx = n[0] - p[0];
    const dz = n[2] - p[2];
    const dist = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz);
    const t = turnToward(yaw, want, FOLLOW.turnRate, dt);
    if (Math.abs(wrapAngle(want - t.yaw)) > FOLLOW.moveAngle) return { pos: p, yaw: t.yaw, mode: 'turn', turn: t.turn, speed: 0 };
    const move = Math.min(dist, speed * dt);
    const f = dist > 1e-9 ? move / dist : 0;
    // Height follows the path (the navmesh floor), eased so a corner never pops.
    p = [p[0] + dx * f, p[1] + (n[1] - p[1]) * Math.min(1, f * 1.0), p[2] + dz * f];
    if (move >= dist - 1e-9) this.i++;
    return { pos: p, yaw: t.yaw, mode: 'walk', turn: t.turn, speed: move / dt };
  }
}
