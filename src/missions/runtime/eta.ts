/**
 * Seconds until the rat reaches the current reach objective, from how fast the gap to it closes (P2-129). Fed every fixed
 * step with the gap in meters (`MissionScriptHost.goalGap`); a dialogue director uses it to hold back a long story line
 * that would still be on screen well into the next beat (it would delay that beat's instruction).
 */
export class GoalEta {
  private last: { gap: number; t: number } | null = null;
  /** Smoothed closing speed (m/s, positive when the gap shrinks). */
  private speed = 0;

  constructor(private readonly smoothSec = 0.25) {}

  /** The gap now (null: no reach objective in this region) at mission clock `t`. */
  update(gap: number | null, t: number): void {
    if (gap === null) {
      this.last = null;
      this.speed = 0;
      return;
    }
    const prev = this.last;
    this.last = { gap, t };
    if (!prev || t <= prev.t) return;
    const dt = t - prev.t;
    const v = (prev.gap - gap) / dt;
    // A jump of the gap (the objective changed, a teleport) is not movement.
    if (Math.abs(v) > 20) {
      this.speed = 0;
      return;
    }
    const k = Math.min(1, dt / this.smoothSec);
    this.speed += (v - this.speed) * k;
  }

  /** Predicted seconds to arrive (Infinity when not closing in or no reach objective); 0 when already there. */
  seconds(): number {
    const l = this.last;
    if (!l) return Infinity;
    if (l.gap <= 0) return 0;
    return this.speed > 0.05 ? l.gap / this.speed : Infinity;
  }
}
