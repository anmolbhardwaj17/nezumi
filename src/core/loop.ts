/**
 * Fixed-timestep accumulator. Pure logic (no DOM, no three) so it is unit-testable.
 * Physics and gameplay run in fixed 1/60 s steps; rendering runs once per display frame and
 * interpolates with `alpha`. `timeScale` scales simulated time, `paused` freezes it.
 *
 * Lockstep (P2-093, verify and debug only): every `advance` runs `timeScale` steps' worth of sim no matter how long the real
 * frame was (fractions carry over, so 0.5 runs a step every other frame), and the render shows the latest step exactly
 * (alpha 1). A loaded page then runs slower instead of catching up in bursts of steps, so a script that steers per frame
 * sees the same sim every run. An exact pause (the debug sim hold) also renders the held step itself (alpha 1).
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
  private exactPause = false;
  private lock = false;
  /** Total simulated time in seconds (only advances in whole steps). */
  simTime = 0;
  stepCount = 0;
  /** Calls of `advance` so far (one per rendered frame). */
  frames = 0;
  /** Steps run ahead by `stepAhead` that the next frames' time still owes. */
  private owed = 0;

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

  /**
   * `exact` (the debug sim hold): the render shows the step the loop stopped on (alpha 1) and the leftover real time is
   * dropped, so the held frame and the steps after the release do not depend on how long the last real frame was.
   */
  setPaused(p: boolean, exact = false): void {
    this.pausedFlag = p;
    this.exactPause = p && exact;
    if (this.exactPause) this.accumulator = 0;
  }

  get lockstep(): boolean {
    return this.lock;
  }

  /** Lockstep on or off (see the header). Switching drops the leftover real time. */
  setLockstep(on: boolean): void {
    this.lock = on;
    this.accumulator = 0;
  }

  /** Sim seconds the next `advance` will add in lockstep (0 while paused); input polls use it as the frame length. */
  lockFrameSec(): number {
    return this.pausedFlag ? 0 : this.scale * this.stepSec;
  }

  private get exactAlpha(): boolean {
    return this.lock || (this.pausedFlag && this.exactPause);
  }

  /**
   * P7-098: runs the next fixed step now, between two frames (a region hand over runs the new region's first step in the
   * swap's task, where the frame has room, instead of in the next frame). The step is the one the next frame would have
   * run, with the same sim time; the next frame's time pays for it (one step fewer). False while paused.
   */
  stepAhead(): boolean {
    if (this.pausedFlag) return false;
    this.simTime += this.stepSec;
    this.stepCount++;
    this.owed++;
    this.onStep(this.stepSec);
    return true;
  }

  /** Feed one real frame (seconds). Runs zero or more fixed steps. */
  advance(frameSec: number): AdvanceResult {
    this.frames++;
    if (this.pausedFlag || (!this.lock && (!Number.isFinite(frameSec) || frameSec <= 0))) {
      return { steps: 0, alpha: this.exactAlpha ? 1 : Math.min(1, this.accumulator / this.stepSec) };
    }
    // Lockstep: the frame is worth exactly `timeScale` steps, whatever the real frame took.
    this.accumulator += this.lock ? this.scale * this.stepSec : Math.min(frameSec, this.maxFrameSec) * this.scale;
    let steps = 0;
    // A step may pause the loop (the debug sim hold): no further step runs in this frame, so the hold lands on that exact step.
    while (!this.pausedFlag && this.accumulator >= this.stepSec - 1e-9 && steps < this.maxSteps) {
      this.accumulator -= this.stepSec;
      // A step already run ahead (`stepAhead`) takes this slot of time.
      if (this.owed > 0) {
        this.owed--;
        continue;
      }
      this.simTime += this.stepSec;
      this.stepCount++;
      steps++;
      this.onStep(this.stepSec);
    }
    // Hit the cap: drop the backlog instead of chasing it.
    if (steps === this.maxSteps && this.accumulator >= this.stepSec) this.accumulator = 0;
    if (this.accumulator < 0) this.accumulator = 0;
    return { steps, alpha: this.exactAlpha ? 1 : Math.min(1, this.accumulator / this.stepSec) };
  }
}
