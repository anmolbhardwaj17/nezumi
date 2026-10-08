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

/** Tracks progress toward a target; reports stuck when the best distance has not improved by `minGain` for `window` seconds. */
export class StuckWatch {
  private best = Infinity;
  private since = 0;
  constructor(
    private readonly window = 4,
    private readonly minGain = 0.05,
  ) {}
  /** Standing still on purpose (a goto that waits for a guard to look away): the window starts over. */
  reset(now: number): void {
    this.since = now;
  }
  update(distance: number, now: number): boolean {
    if (distance < this.best - this.minGain) {
      this.best = distance;
      this.since = now;
      return false;
    }
    return now - this.since > this.window;
  }
}
