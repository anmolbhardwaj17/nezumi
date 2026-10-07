/**
 * The drip that floods the wet pipe (M01 beat 4), as a cycle: the trench slowly fills, the pipe is awash and unusable
 * for a while, then the water drains and it starts again. It never softlocks: whoever waits long enough gets a dry pipe.
 */
export const FLOOD = {
  /** Seconds from dry to brimming. Generous: a first time player needs about 3 s to cross. */
  fillSeconds: 24,
  /** Seconds the trench stays full. */
  holdSeconds: 6,
  drainSeconds: 8,
  /** The pipe is unusable from this level while filling and holding... */
  blockAt: 0.8,
  /** ...until the water has dropped below this while draining. */
  clearBelow: 0.55,
} as const;

export type FloodPhase = 'filling' | 'holding' | 'draining';

export class FloodCycle {
  level = 0;
  phase: FloodPhase = 'filling';
  private held = 0;
  private blockedNow = false;

  constructor(private readonly t: typeof FLOOD = FLOOD) {}

  /** Back to dry and filling from the start (a fall resets the clock so the next try is fair). */
  reset(): void {
    this.level = 0;
    this.phase = 'filling';
    this.held = 0;
    this.blockedNow = false;
  }

  update(dt: number): void {
    switch (this.phase) {
      case 'filling':
        this.level = Math.min(1, this.level + dt / this.t.fillSeconds);
        if (this.level >= 1) this.phase = 'holding';
        break;
      case 'holding':
        this.held += dt;
        if (this.held >= this.t.holdSeconds) {
          this.held = 0;
          this.phase = 'draining';
        }
        break;
      case 'draining':
        this.level = Math.max(0, this.level - dt / this.t.drainSeconds);
        if (this.level <= 0) this.phase = 'filling';
        break;
    }
    if (this.phase === 'draining') this.blockedNow = this.blockedNow && this.level >= this.t.clearBelow;
    else this.blockedNow = this.blockedNow || this.level >= this.t.blockAt;
  }

  /** The pipe cannot be stood on right now. */
  get blocked(): boolean {
    return this.blockedNow;
  }

  /** Seconds until the pipe is blocked (0 when it already is), for a hint. */
  secondsToBlock(): number {
    if (this.blockedNow) return 0;
    return this.phase === 'filling' ? ((this.t.blockAt - this.level) * this.t.fillSeconds) : 0;
  }
}

export interface FloodCue {
  id: 'sfx_water_trickle_loop' | 'sfx_water_rush' | 'sfx_water_drain';
  loop?: 'start' | 'stop';
  gain?: number;
}

/**
 * Which water sounds the flood needs, as edges: a trickle loop while it fills and holds, one rush when the pipe goes
 * under, one gurgle when it starts to drain. Pure, so the sequence is testable without audio.
 */
export class FloodSound {
  private looping = false;
  private wasBlocked = false;
  private wasDraining = false;

  /** Call every step while the flood runs. Returns the cues that start now. */
  step(phase: FloodPhase, blocked: boolean): FloodCue[] {
    const cues: FloodCue[] = [];
    const draining = phase === 'draining';
    if (!draining && !this.looping) {
      this.looping = true;
      cues.push({ id: 'sfx_water_trickle_loop', loop: 'start', gain: 0.55 });
    }
    if (draining && this.looping) {
      this.looping = false;
      cues.push({ id: 'sfx_water_trickle_loop', loop: 'stop' });
    }
    if (blocked && !this.wasBlocked) cues.push({ id: 'sfx_water_rush', gain: 0.9 });
    if (draining && !this.wasDraining) cues.push({ id: 'sfx_water_drain', gain: 0.7 });
    this.wasBlocked = blocked;
    this.wasDraining = draining;
    return cues;
  }

  /** The flood ends or restarts (fall, beat over): stop the loop and forget the edges. */
  reset(): FloodCue[] {
    const cues: FloodCue[] = this.looping ? [{ id: 'sfx_water_trickle_loop', loop: 'stop' }] : [];
    this.looping = false;
    this.wasBlocked = false;
    this.wasDraining = false;
    return cues;
  }
}
