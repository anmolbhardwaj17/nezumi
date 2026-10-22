import type { NoiseKind } from '../core/events';

/**
 * Wake meter for a sleeper (M01 pups). Pure. Noise fills it, time drains it. Two thresholds: `stir` (ears twitch, a
 * mumble) and `wake` (eyes open, detected). A woken sleeper stays up for `awakeSeconds`, then drops back to sleep with
 * the meter at `rewake` so a second noise is quickly noticed.
 */
export type SleepState = 'asleep' | 'stirred' | 'awake';

export interface WakeTuning {
  stir: number;
  wake: number;
  /** Meter lost per second while asleep or stirred. */
  decayPerSec: number;
  awakeSeconds: number;
  /** Meter value after falling back asleep. */
  rewake: number;
  /** A stirred sleeper calms down (back to asleep) below this. */
  calm: number;
}

export const WAKE_TUNING: WakeTuning = { stir: 0.5, wake: 1, decayPerSec: 0.14, awakeSeconds: 7, rewake: 0.3, calm: 0.3 };

/** Meter added by one noise of this kind at point blank range (before the distance falloff). */
export const WAKE_GAIN: Record<NoiseKind, number> = {
  step: 0.3,
  jump: 0.25,
  land: 0.35,
  gnaw: 0.12,
  knock: 0.5,
  squeak: 0.7,
  drop: 0.3,
  squeeze: 0.1,
  climb: 0.1,
  interact: 0.2,
  skid: 0.25,
  clutter: 0.06,
  cough: 0.35,
  // P3-013: a dodge roll, a bite or a lunge (0.3 to 0.8 m): about a skid.
  scuffle: 0.25,
  // P4-015: a bather's shout (4 m) wakes the sleepers round him.
  shout: 1.2,
  // P4-011: the kitten's bell and mew.
  bell: 0.3,
  mew: 0.7,
  // P4-007: a throwable's toss (0.3 m), a pepper pellet's burst (1.0 m) and the firecracker's bang (8 m, wakes everyone in it).
  toss: 0.1,
  puff: 0.4,
  bang: 3,
};

/** 0 when the listener is outside the noise radius, 1 on top of the source. */
export const proximity = (distance: number, radius: number): number => (radius <= 0 || distance >= radius ? 0 : 1 - distance / radius);

export type WakeEvent = 'stirred' | 'woke' | 'calmed' | 'asleep_again';

export class WakeMeter {
  value = 0;
  state: SleepState = 'asleep';
  private awakeLeft = 0;

  constructor(private readonly t: WakeTuning = WAKE_TUNING) {}

  /**
   * A noise of `kind` with hearing radius `radius` happened `distance` meters away. Returns the transition it caused.
   * `gainMul` scales what it adds (a cat counts a loud noise for more, P2-023; pups use 1).
   */
  hear(kind: NoiseKind, distance: number, radius: number, gainMul = 1): WakeEvent | null {
    const p = proximity(distance, radius);
    if (p <= 0 || this.state === 'awake') return null;
    this.value = Math.min(this.t.wake, this.value + WAKE_GAIN[kind] * p * gainMul);
    return this.settle();
  }

  /** Advances time. Returns a transition (calmed, asleep_again) or null. */
  update(dt: number): WakeEvent | null {
    if (this.state === 'awake') {
      this.awakeLeft -= dt;
      if (this.awakeLeft <= 0) {
        this.state = 'asleep';
        this.value = this.t.rewake;
        return 'asleep_again';
      }
      return null;
    }
    this.value = Math.max(0, this.value - this.t.decayPerSec * dt);
    if (this.state === 'stirred' && this.value < this.t.calm) {
      this.state = 'asleep';
      return 'calmed';
    }
    return null;
  }

  /** Back to sleep now (a cat that curled up again), the meter at `rewake` so a second noise is quickly noticed. */
  fallAsleep(): void {
    this.state = 'asleep';
    this.value = this.t.rewake;
    this.awakeLeft = 0;
  }

  private settle(): WakeEvent | null {
    if (this.value >= this.t.wake) {
      this.state = 'awake';
      this.awakeLeft = this.t.awakeSeconds;
      return 'woke';
    }
    if (this.state === 'asleep' && this.value >= this.t.stir) {
      this.state = 'stirred';
      return 'stirred';
    }
    return null;
  }
}
