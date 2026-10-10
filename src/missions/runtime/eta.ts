/** Seconds a closing speed is remembered while the rat pauses (a ledge mount, a wait for a guard's cone). */
export const ETA_PACE_MEMORY_SEC = 3;

/**
 * Seconds until the rat reaches the current reach objective, from how fast the gap to it closes (P2-129). Fed every fixed
 * step with the gap in meters (`MissionScriptHost.goalGap`); a dialogue director uses it to hold back a long story line
 * that would still be on screen well into the next beat (it would delay that beat's instruction). A rat that pauses
 * (attempt 2: the mount at the top of the chopsticks read as standing still, so "Up there? To the shrine?" started a
 * second before the climb ended) keeps the pace it was closing in at for ETA_PACE_MEMORY_SEC: it is expected to go on.
 */
export class GoalEta {
  private last: { gap: number; t: number } | null = null;
  /** Smoothed closing speed (m/s, positive when the gap shrinks). */
  private speed = 0;
  /** The fastest smoothed closing speed in the last ETA_PACE_MEMORY_SEC (roughly: a newer sample replaces an expired peak). */
  private peak = { speed: 0, t: -Infinity };

  constructor(private readonly smoothSec = 0.25) {}

  /** The gap now (null: no reach objective in this region) at mission clock `t`. */
  update(gap: number | null, t: number): void {
    if (gap === null) {
      this.last = null;
      this.speed = 0;
      this.peak = { speed: 0, t: -Infinity };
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
      this.peak = { speed: 0, t: -Infinity };
      return;
    }
    const k = Math.min(1, dt / this.smoothSec);
    this.speed += (v - this.speed) * k;
    if (this.speed >= this.peak.speed || t - this.peak.t > ETA_PACE_MEMORY_SEC) this.peak = { speed: Math.max(0, this.speed), t };
  }

  /** Predicted seconds to arrive from the pace now (Infinity when not closing in or no reach objective); 0 when already there. */
  seconds(): number {
    const l = this.last;
    if (!l) return Infinity;
    if (l.gap <= 0) return 0;
    return this.speed > 0.05 ? l.gap / this.speed : Infinity;
  }

  /**
   * Like `seconds`, but a rat that pauses keeps the pace it was closing in at for ETA_PACE_MEMORY_SEC (it is expected to go
   * on): what holds back a story line. Infinity once it has not closed in for that long (a player looking around). Never
   * used to skip an instruction: the remembered pace is optimistic.
   */
  soon(): number {
    const now = this.seconds();
    const l = this.last;
    if (now !== Infinity || !l) return now;
    return this.peak.speed > 0.05 && l.t - this.peak.t <= ETA_PACE_MEMORY_SEC ? l.gap / this.peak.speed : Infinity;
  }
}
