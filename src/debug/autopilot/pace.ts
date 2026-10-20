import { MIN_TIME_SCALE } from '../../core/loop';

/**
 * P3-039: fits the bot's time scale to the page's frame rate for moves timed to a few fixed steps (the wall kick's 0.15 s
 * window). The bot reads the game and sets its input once a render frame, so a press answers a touch one or two frames
 * late; a loaded page runs many sim steps in each frame (6 at time scale 1 and 10 fps) and the window is gone before the
 * press lands. Fed the mission clock after every frame, it measures the sim seconds a frame runs (sim time, never wall
 * time) and returns the time scale that keeps that near `target`: 1 on an idle page, lower on a loaded one. Pure.
 */
export class FramePace {
  private last: number | null = null;
  private readonly deltas: number[] = [];
  private scaleNow: number;

  constructor(
    scale: number,
    private readonly max: number,
    private readonly target = 1 / 30,
    private readonly window = 6,
  ) {
    this.scaleNow = Math.min(max, Math.max(MIN_TIME_SCALE, scale));
  }

  /** The time scale to run at now. */
  get scale(): number {
    return this.scaleNow;
  }

  /** Mean sim seconds per frame over the frames measured at the current scale (0 before any). */
  get perFrame(): number {
    return this.deltas.length ? this.deltas.reduce((a, b) => a + b, 0) / this.deltas.length : 0;
  }

  /** Frames measured at the current scale. */
  get measured(): number {
    return this.deltas.length;
  }

  /** One render frame passed and the mission clock now reads `simNow`: returns the time scale to use from here. */
  frame(simNow: number): number {
    if (this.last !== null && simNow >= this.last) {
      this.deltas.push(simNow - this.last);
      if (this.deltas.length > this.window) this.deltas.shift();
    }
    this.last = simNow;
    if (this.deltas.length < 3) return this.scaleNow;
    const mean = this.perFrame;
    const slow = mean > this.target * 1.2;
    const fast = mean < this.target * 0.55 && this.scaleNow < this.max;
    if (!slow && !fast) return this.scaleNow;
    // Sim per frame is the frame's wall time times the scale: the scale that gives `target`.
    const want = mean > 1e-6 ? (this.scaleNow * this.target) / mean : this.max;
    const next = Math.min(this.max, Math.max(MIN_TIME_SCALE, want));
    if (Math.abs(next - this.scaleNow) > 0.01) {
      this.scaleNow = next;
      // Measured again at the new scale (old frames would pull it back).
      this.deltas.length = 0;
    }
    return this.scaleNow;
  }
}
