import { turnRateAt } from '../../actors/player/motion';
import type { MovePreset } from '../../actors/player/movePresets';

/** Pure helpers for the autopilot (unit tested). */

/** Camera relative move axis [x (right), y (forward)] that makes the rat walk along the world direction (dx, dz). */
export function moveAxis(dx: number, dz: number, yaw: number): [number, number] {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const wx = dx / len;
  const wz = dz / len;
  const fwd: [number, number] = [Math.sin(yaw), Math.cos(yaw)];
  const right: [number, number] = [-Math.cos(yaw), Math.sin(yaw)];
  return [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]];
}

export function dist2d(a: readonly number[], bx: number, bz: number): number {
  return Math.hypot(bx - (a[0] ?? 0), bz - (a[2] ?? 0));
}

/**
 * Tracks progress toward a target; reports stuck when the best distance has not improved for `window` seconds. P2-146:
 * an improvement counts when it is `minGain` or half the gap left above the tolerance `tol`, whichever is smaller (at
 * least 2 mm), so a precise goto (tol under 5 cm) that closes in on its last few centimetres is not reported stuck.
 */
export class StuckWatch {
  private best = Infinity;
  private since = 0;
  constructor(
    private readonly window = 4,
    private readonly minGain = 0.05,
    private readonly tol = 0,
  ) {}
  /** Standing still on purpose (a goto that waits for a guard to look away): the window starts over. */
  reset(now: number): void {
    this.since = now;
  }
  /** The improvement on the best distance that counts as progress now. */
  gain(): number {
    if (!Number.isFinite(this.best)) return this.minGain;
    return Math.min(this.minGain, Math.max(STUCK_GAIN_MIN, (this.best - this.tol) / 2));
  }
  update(distance: number, now: number): boolean {
    if (distance < this.best - this.gain()) {
      this.best = distance;
      this.since = now;
      return false;
    }
    return now - this.since > this.window;
  }
}

const STUCK_GAIN_MIN = 0.002;

/**
 * A goto whose tolerance is under this (m) is precise (P2-146): its final approach plays at time scale 1 at most, since
 * at scale 4 a loaded frame moves a walking rat 0.2 m and it would circle a 3 cm target tick after tick.
 */
export const FINE_TOL = 0.05;
/** How far out (m, beyond the stopping distance) a precise goto slows the clock. */
export const FINE_RADIUS = 0.4;

/** What a goto tick does (P2-106). `mag` scales the stick (the game ignores under 0.3); `release` lets go to slide to a stop. */
export interface GotoTick {
  /** Arrived: the rat is (or will slide to rest) within the tolerance of the target. */
  arrived: boolean;
  /** Let go of the stick this tick (the slide carries the rat to the target, or it must stop before it turns back). */
  release: boolean;
  /** Stick strength toward the target, 0.35 to 1 (a slower rat turns tighter). */
  mag: number;
}

const STICK_MIN = 0.35;

/**
 * How far a released stick slides from `speed` (m/s) on the ground (P2-106; `stepGround` and `stepVelocity` in
 * motion.ts): Snappy (`ground.facing` 0) brakes at `ground.brake`, the facing presets at `stopBrake + stopBrakeK x speed`
 * (a longer skid from a sprint), a sneak at `sneakBrake` in every preset.
 */
export function stopDistance(p: Readonly<MovePreset>, speed: number, sneak: boolean): number {
  const v = Math.max(0, speed);
  if (v <= 0) return 0;
  const g = p.ground;
  if (g.facing <= 0) return (v * v) / (2 * g.brake);
  if (sneak) return (v * v) / (2 * g.sneakBrake);
  const a = g.stopBrake;
  const k = g.stopBrakeK;
  if (k <= 1e-9) return (v * v) / (2 * a);
  // dv/dt = -(a + k v): the distance is the integral of v dv / (a + k v) from 0 to v.
  return v / k - (a / (k * k)) * Math.log(1 + (k * v) / a);
}

/** Turning radius (m) at `speed` (m/s): speed over the preset's body yaw rate at that speed. */
export function turnRadius(p: Readonly<MovePreset>, speed: number): number {
  const v = Math.max(0, speed);
  const rate = (p.ground.facing > 0 ? turnRateAt(v, 1, p) * (Math.PI / 180) : p.turn.rate) || 1e-6;
  return v / rate;
}

/**
 * One control tick of a goto (pure, P2-106). The rat has momentum (Weighty: a walk slides about 0.1 m, a sprint skid
 * 0.3 to 0.5 m; it runs where it faces and turns on arcs), so on the last point the bot lets go of the stick inside the
 * stopping distance, at the tick whose slide ends nearest the target (`dt` is the sim time between ticks); that counts
 * as arrived when the slide ends within the tolerance, else it waits for the stop and walks back from rest. It eases the
 * stick when the target is inside the circle the rat can turn on at its speed (no orbiting a close point). Via points
 * are passed through without stopping.
 */
export function gotoTick(i: { p: readonly [number, number]; v: readonly [number, number]; target: readonly [number, number]; tol: number; last: boolean; sneak: boolean; preset: Readonly<MovePreset>; dt: number }): GotoTick {
  const dx = i.target[0] - i.p[0];
  const dz = i.target[1] - i.p[1];
  const d = Math.hypot(dx, dz);
  const speed = Math.hypot(i.v[0], i.v[1]);
  if (!i.last) {
    if (d <= i.tol) return { arrived: true, release: false, mag: 1 };
  } else {
    const stop = stopDistance(i.preset, speed, i.sneak);
    if (speed <= 0.05) {
      if (d <= i.tol) return { arrived: true, release: true, mag: 0 };
    } else if (d <= stop + i.tol + speed * i.dt) {
      // The target is within the slide: split it along the motion and across it.
      const ux = i.v[0] / speed;
      const uz = i.v[1] / speed;
      const along = dx * ux + dz * uz;
      const across = Math.abs(dx * uz - dz * ux);
      const short = along - stop;
      // Let go now when the next tick's slide would end farther past the target than this one ends short of it.
      if (short <= (speed * i.dt) / 2) return { arrived: Math.hypot(short, across) <= i.tol, release: true, mag: 0 };
    }
  }
  let mag = 1;
  if (speed > 0.1 && d > 1e-6) {
    const want = Math.atan2(dx, dz);
    const head = Math.atan2(i.v[0], i.v[1]);
    const err = Math.abs(Math.atan2(Math.sin(want - head), Math.cos(want - head)));
    // The circle the rat can turn on from its heading reaches the target only when d >= 2 r sin(err).
    const need = 2 * turnRadius(i.preset, speed) * Math.sin(Math.min(err, Math.PI / 2));
    if (err > 0.3 && d < need) mag = Math.max(STICK_MIN, Math.min(1, (0.7 * d) / need));
  }
  return { arrived: false, release: false, mag };
}
