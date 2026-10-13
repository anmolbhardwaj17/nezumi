import { CAM_FEEL } from './moveTuning';
import type { CameraFollowMode } from '../../core/settings';

/**
 * Pure parts of the platformer follow camera (TECH.md "Camera (platformer follow)", P2-059): lookahead, the vertical
 * deadzone, the fast run pull back, auto follow and the locked movement reference. No three, no world: `CameraRig`
 * owns one of each and steps them on the fixed sim step, vitest drives them directly (cameraFollow.test.ts).
 *
 * Yaw convention (as `armDirection`): a camera yaw equal to a heading `atan2(vx, vz)` sits right behind a rat moving
 * along (vx, vz).
 */

export type FollowMode = CameraFollowMode;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const approach = (cur: number, target: number, dt: number, tau: number): number => cur + (target - cur) * (1 - Math.exp(-dt / tau));

export const wrapAngle = (d: number): number => {
  let a = (d + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

/** 0 at walk speed and below, 1 at sprint top speed: how far the arm and lens have pulled back for speed. */
export function speedK(speed: number): number {
  return clamp01((speed - CAM_FEEL.walkSpeed) / (CAM_FEEL.sprintSpeed - CAM_FEEL.walkSpeed));
}

/** Lookahead length (m) for a horizontal speed: linear through 0.12 m at walk and 0.30 m at sprint, never below 0 or above the sprint value. */
export function lookaheadFor(speed: number): number {
  const L = CAM_FEEL.lookahead;
  const slope = (L.sprint - L.walk) / (CAM_FEEL.sprintSpeed - CAM_FEEL.walkSpeed);
  return Math.min(L.sprint, Math.max(0, L.walk + (speed - CAM_FEEL.walkSpeed) * slope));
}

/** Strong follow rate cap (deg/s) for a horizontal speed: 0 at 0.3 m/s, 70 at walk, 150 at sprint, linear between. */
export function followRateFor(speed: number): number {
  const F = CAM_FEEL.follow;
  if (speed <= F.minSpeed) return 0;
  if (speed <= CAM_FEEL.walkSpeed) return F.walkRate * ((speed - F.minSpeed) / (CAM_FEEL.walkSpeed - F.minSpeed));
  return F.walkRate + (F.runRate - F.walkRate) * speedK(speed);
}

/** Lookahead offset (world x, z), eased toward `lookaheadFor(speed)` along the velocity. */
export class Lookahead {
  x = 0;
  z = 0;

  reset(): void {
    this.x = this.z = 0;
  }

  /** `allowed` false (climbing, hiding, squeezing, a cutscene) eases it back to 0. */
  step(dt: number, vx: number, vz: number, allowed: boolean): void {
    const sp = Math.hypot(vx, vz);
    const len = allowed && sp > 1e-3 ? lookaheadFor(sp) : 0;
    const tx = len > 0 ? (vx / sp) * len : 0;
    const tz = len > 0 ? (vz / sp) * len : 0;
    const L = CAM_FEEL.lookahead;
    const tau = len >= Math.hypot(this.x, this.z) ? L.tauIn : L.tauOut;
    this.x = approach(this.x, tx, dt, tau);
    this.z = approach(this.z, tz, dt, tau);
  }
}

/** Vertical deadzone: the height the pivot sits on (feet height of the last support, see `CAM_FEEL.deadzone`). */
export class Deadzone {
  base = Number.NaN;
  /** Feet height of the previous step while supported (NaN otherwise): a slope is followed step by step. */
  private lastY = Number.NaN;
  /** Feet height of the last support (NaN before the first): the ledge a drop is measured from. */
  support = Number.NaN;
  /** The rat is in the air more than `dropBelow` under the support it left (P2-092): the base follows it down at once. */
  dropping = false;

  reset(): void {
    this.base = Number.NaN;
    this.lastY = Number.NaN;
    this.support = Number.NaN;
    this.dropping = false;
  }

  /** `supported`: on the ground or held by something (climbing, hanging, hiding); `vy` is the feet's vertical speed (m/s). */
  step(dt: number, feetY: number, vy: number, supported: boolean): number {
    const D = CAM_FEEL.deadzone;
    if (!Number.isFinite(this.base)) {
      this.base = feetY;
      if (supported) this.support = feetY;
      return this.base;
    }
    if (supported) {
      // Landing from a drop: the base was following the feet down, it closes the last few cm at once.
      if (this.dropping && this.base > feetY) this.base = feetY;
      this.support = feetY;
      this.dropping = false;
      // Walking a ramp moves the support a little every step: the base moves with it (no lag); a step, a ledge or a landing
      // (a jump of more than `slopeStep` in one step) eases there instead.
      const dy = feetY - this.lastY;
      if (Number.isFinite(dy) && Math.abs(dy) <= D.slopeStep) this.base += dy;
      this.lastY = feetY;
      this.base = approach(this.base, feetY, dt, D.tauLand);
      return this.base;
    }
    this.lastY = Number.NaN;
    this.dropping = Number.isFinite(this.support) && feetY < this.support - D.dropBelow;
    const d = feetY - this.base;
    if (this.dropping) {
      // Follow down at once: the fall speed fed forward, the gap to the feet closed fast, never below the feet.
      if (d < 0) {
        if (vy < 0) this.base = Math.max(feetY, this.base + vy * dt);
        this.base = approach(this.base, feetY, dt, D.tauDrop);
      }
    } else if (d < -D.below) {
      if (vy < 0) this.base += vy * dt;
      this.base = approach(this.base, feetY + D.below, dt, D.tauBelow);
    } else if (d > D.above) {
      if (vy > 0) this.base += vy * dt;
      this.base = approach(this.base, feetY - D.above, dt, D.tauAbove);
    }
    return this.base;
  }
}

export interface FollowInput {
  /** Current target yaw of the camera (rad). */
  yaw: number;
  /** Horizontal velocity of the rat (m/s). */
  vx: number;
  vz: number;
  /** Follow may run (free movement, no hide, squeeze, climb, tunnel framing, dialogue or cutscene). */
  allowed: boolean;
  mode: FollowMode;
}

/**
 * Auto follow: swings the yaw toward behind the movement direction after `CAM_FEEL.follow.idle` s without look input.
 * Look input (`look()`) stops it at once. The swing rate eases in and out, so it never snaps.
 */
export class AutoFollow {
  /** Seconds since the last look input (starts long ago: a fresh spawn may follow at once). */
  lookIdle = Number.POSITIVE_INFINITY;
  /** Signed swing rate (rad/s) applied last step. */
  rate = 0;
  /** Side of the swing kept for offsets near 180 degrees (+1 or -1, 0 when none). */
  private side = 0;

  reset(): void {
    this.rate = 0;
    this.side = 0;
    // P2-151: a respawn is a fresh spawn (it may follow at once), whatever look input came before it.
    this.lookIdle = Number.POSITIVE_INFINITY;
  }

  /** A look sample with any input: follow stops this step and waits `idle` s again. */
  look(): void {
    this.lookIdle = 0;
    this.rate = 0;
    this.side = 0;
  }

  /** True when follow would run on this step for a rat moving this fast (used for the debug readout). */
  get waiting(): boolean {
    return this.lookIdle < CAM_FEEL.follow.idle;
  }

  /** Advances one step; returns the yaw change (rad) to add to the target yaw. */
  step(dt: number, i: FollowInput): number {
    const F = CAM_FEEL.follow;
    this.lookIdle += dt;
    const sp = Math.hypot(i.vx, i.vz);
    const cap = ((i.mode === 'off' ? 0 : i.mode === 'gentle' ? F.gentle : 1) * followRateFor(sp) * Math.PI) / 180;
    let want = 0;
    let off = 0;
    const on = i.allowed && cap > 0 && this.lookIdle >= F.idle;
    if (on) {
      off = wrapAngle(Math.atan2(i.vx, i.vz) - i.yaw);
      if (Math.abs(off) > F.flipHold && this.side !== 0 && Math.sign(off) !== this.side) off += this.side * Math.PI * 2;
      if (Math.abs(off) > 1e-4) this.side = Math.abs(off) > F.flipHold ? this.side || Math.sign(off) : Math.sign(off);
      want = Math.sign(off) * Math.min(cap, Math.abs(off) / F.tau);
    } else {
      this.side = 0;
    }
    // The rate eases toward what is wanted (a smooth start, never a snap) but never runs past the plain exponential close,
    // so the yaw settles behind the rat without overshooting.
    this.rate = approach(this.rate, want, dt, F.rateTau);
    if (on && Math.sign(this.rate) === Math.sign(off) && Math.abs(this.rate) > Math.abs(off) / F.tau) this.rate = off / F.tau;
    return this.rate * dt;
  }
}

/**
 * Locked movement reference: while a move direction is held, move input stays relative to the camera yaw at the moment
 * the direction started, plus whatever the player turned with look input since. Auto follow swinging the camera never
 * bends the rat's path. Releasing the stick, or turning it more than `CAM_FEEL.moveRelock`, takes the camera yaw again.
 */
export class MoveRef {
  private ref: number | null = null;
  private stickAngle = 0;

  reset(): void {
    this.ref = null;
  }

  /** The yaw move input is relative to, for this step's stick (x right, y forward) and the camera's target yaw. */
  yawFor(stickX: number, stickY: number, cameraYaw: number): number {
    if (Math.hypot(stickX, stickY) < 0.3) {
      this.ref = null;
      return cameraYaw;
    }
    const ang = Math.atan2(stickX, stickY);
    if (this.ref === null || Math.abs(wrapAngle(ang - this.stickAngle)) > CAM_FEEL.moveRelock) {
      this.ref = cameraYaw;
      this.stickAngle = ang;
    }
    return this.ref;
  }

  /** P2-076 attempt 3: a held direction is set to `yaw` (in a tube it follows the pipe); nothing when none is held. */
  hold(yaw: number): void {
    if (this.ref !== null) this.ref = wrapAngle(yaw);
  }

  /** The player turned the camera by `dyaw` with look input: the held direction turns with it. */
  look(dyaw: number): void {
    if (this.ref !== null) this.ref = wrapAngle(this.ref + dyaw);
  }

  /** The reference while a direction is held, else null. */
  get locked(): number | null {
    return this.ref;
  }
}
