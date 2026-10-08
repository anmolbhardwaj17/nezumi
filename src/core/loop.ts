/**
 * Fixed-timestep accumulator. Pure logic (no DOM, no three) so it is unit-testable.
 * Physics and gameplay run in fixed 1/60 s steps; rendering runs once per display frame and
 * interpolates with `alpha`. `timeScale` scales simulated time, `paused` freezes it.
 */
export const FIXED_HZ = 60;
export const MIN_TIME_SCALE = 0.25;
export const MAX_TIME_SCALE = 4;

export interface FixedStepOptions {
  hz?: number;
  /** Longest real frame we will simulate (seconds). Longer frames (tab was hidden) are clamped. */
  maxFrameSec?: number;
  /** Hard cap on steps per frame so a slow frame cannot spiral. */
  maxSteps?: number;
}

export interface AdvanceResult {
  steps: number;
  /** Fraction of a step left in the accumulator, 0..1, for render interpolation. */
  alpha: number;
}

export class FixedStepLoop {
  readonly stepSec: number;
  private readonly maxFrameSec: number;
  private readonly maxSteps: number;
  private accumulator = 0;
  private scale = 1;
  private pausedFlag = false;
  /** Total simulated time in seconds (only advances in whole steps). */
  simTime = 0;
  stepCount = 0;

  constructor(
    private readonly onStep: (dtSec: number) => void,
    opts: FixedStepOptions = {},
  ) {
    this.stepSec = 1 / (opts.hz ?? FIXED_HZ);
    this.maxFrameSec = opts.maxFrameSec ?? 0.25;
    this.maxSteps = opts.maxSteps ?? 12;
  }

  get timeScale(): number {
    return this.scale;
  }

  /** Clamped to 0.25..4. Non-finite values are ignored. */
  setTimeScale(n: number): void {
    if (!Number.isFinite(n)) return;
    this.scale = Math.min(MAX_TIME_SCALE, Math.max(MIN_TIME_SCALE, n));
  }

  get paused(): boolean {
    return this.pausedFlag;
  }

  setPaused(p: boolean): void {
    this.pausedFlag = p;
  }

  /** Feed one real frame (seconds). Runs zero or more fixed steps. */
  advance(frameSec: number): AdvanceResult {
    if (this.pausedFlag || !Number.isFinite(frameSec) || frameSec <= 0) {
      return { steps: 0, alpha: this.accumulator / this.stepSec };
    }
    this.accumulator += Math.min(frameSec, this.maxFrameSec) * this.scale;
    let steps = 0;
    // A step may pause the loop (the debug sim hold): no further step runs in this frame, so the hold lands on that exact step.
    while (!this.pausedFlag && this.accumulator >= this.stepSec - 1e-9 && steps < this.maxSteps) {
      this.accumulator -= this.stepSec;
      this.simTime += this.stepSec;
      this.stepCount++;
      steps++;
      this.onStep(this.stepSec);
    }
    // Hit the cap: drop the backlog instead of chasing it.
    if (steps === this.maxSteps && this.accumulator >= this.stepSec) this.accumulator = 0;
    if (this.accumulator < 0) this.accumulator = 0;
    return { steps, alpha: Math.min(1, this.accumulator / this.stepSec) };
  }
}
