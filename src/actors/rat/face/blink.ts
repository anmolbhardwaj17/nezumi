import type { BlinkSpec } from './presets';

/**
 * Blinks (P2-073 life layer): a blink every `min` to `max` s (uniform, start to start; 2 to 6 s for most rats), sometimes
 * a double blink, more often when nervous (the interval shrinks to `NERVOUS.scale` of itself at nervous 1, and doubles
 * come more often). A blink closes in 0.07 s, holds 0.03 s shut and opens in 0.11 s, times the variant's `speed` (Tetsu's
 * old blink is slow). Seeded, so a run is repeatable. Pure.
 */
export const BLINK = { close: 0.07, hold: 0.03, open: 0.11, doubleGap: 0.06 } as const;
export const NERVOUS = { scale: 0.45 } as const;

type Phase = 'idle' | 'blink' | 'gap';

export class BlinkClock {
  private phase: Phase = 'idle';
  /** Seconds until the next blink is due (counted from the start of the last one). */
  private wait: number;
  /** Time into the running blink or the gap of a double blink (s). */
  private t = 0;
  private twice = false;
  private seed: number;
  private readonly seed0: number;
  /** Blinks started so far (the second of a double counts too). */
  count = 0;
  /** Seconds since construction. */
  clock = 0;
  /** The closure this frame: 0 open, 1 shut. */
  amount = 0;
  /** When on, the start time of every scheduled blink (not the second of a double) is kept in `starts`. */
  keepStarts = false;
  readonly starts: number[] = [];
  /** How many of the scheduled blinks were doubles. */
  doubles = 0;
  /** Off: no blink is scheduled by itself (stills); a triggered one still runs. */
  auto = true;

  constructor(
    public spec: BlinkSpec,
    seed = 1,
  ) {
    this.seed = this.seed0 = (Math.imul(seed | 0, 2654435761) >>> 0) || 1;
    // The first blink comes a little sooner than a full interval, so a rat that just appeared does not stare.
    this.wait = 0.5 + this.rand() * Math.max(0.5, spec.min);
  }

  /**
   * P2-151: the schedule starts again as when it was made (a respawn): the same blinks follow whatever came before. The
   * probe counters (`count`, `clock`, `starts`, `doubles`) keep counting.
   */
  restart(): void {
    this.phase = 'idle';
    this.t = 0;
    this.twice = false;
    this.amount = 0;
    this.seed = this.seed0;
    this.wait = 0.5 + this.rand() * Math.max(0.5, this.spec.min);
  }

  private rand(): number {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  /** The next start to start interval for this nervousness (0..1). */
  nextInterval(nervous: number): number {
    const n = Math.min(1, Math.max(0, nervous));
    const base = this.spec.min + this.rand() * (this.spec.max - this.spec.min);
    return base * (1 - (1 - NERVOUS.scale) * n);
  }

  /** One blink, closed and open again (s). */
  get duration(): number {
    return (BLINK.close + BLINK.hold + BLINK.open) * this.spec.speed;
  }

  /** Starts a blink now (scripted or debug); `double` makes it a double blink. The next random one is rescheduled. */
  trigger(double = false, nervous = 0): void {
    this.phase = 'blink';
    this.t = 0;
    this.twice = double;
    this.count++;
    this.wait = this.nextInterval(nervous);
  }

  /** Advances the clock; returns the closure (0 open, 1 shut). */
  update(dt: number, nervous = 0): number {
    let h = Math.max(0, dt);
    this.clock += h;
    if (this.auto) this.wait -= h;
    if (this.phase === 'idle' && this.wait <= 0) {
      const over = -this.wait;
      const dbl = this.rand() < this.spec.double * (1 + Math.min(1, Math.max(0, nervous)));
      if (this.keepStarts) this.starts.push(this.clock - over);
      if (dbl) this.doubles++;
      this.trigger(dbl, nervous);
      // The interval runs from the scheduled start, so the long run average is exact.
      this.wait -= over;
      this.t = over;
      h = 0;
    }
    if (this.phase !== 'idle') this.t += h;
    if (this.phase === 'blink' && this.t >= this.duration) {
      if (this.twice) {
        this.phase = 'gap';
        this.t -= this.duration;
      } else this.phase = 'idle';
    }
    if (this.phase === 'gap' && this.t >= BLINK.doubleGap * this.spec.speed) {
      this.phase = 'blink';
      this.t -= BLINK.doubleGap * this.spec.speed;
      this.twice = false;
      this.count++;
    }
    this.amount = this.phase === 'blink' ? this.shape(this.t) : 0;
    return this.amount;
  }

  /** True while a blink (or the gap inside a double blink) runs. */
  get busy(): boolean {
    return this.phase !== 'idle';
  }

  /** Closure at time t into one blink. */
  shape(t: number): number {
    const s = this.spec.speed;
    const c = BLINK.close * s;
    const h = BLINK.hold * s;
    const o = BLINK.open * s;
    if (t < 0) return 0;
    if (t < c) return smooth(t / c);
    if (t < c + h) return 1;
    if (t < c + h + o) return 1 - smooth((t - c - h) / o);
    return 0;
  }
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
