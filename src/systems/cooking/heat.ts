import { createRng, rngRange } from '../../core/rng';
import { BURN_CAP, clamp01 } from './grade';
import type { HeatState, StepEvent, StepInput, StepModel } from './types';

/** Heat tuning. The flame lags the button (the rate eases toward up or down), so holding is a judgement, not a switch. */
export const HEAT = {
  warmup: 1.5,
  start: 0.15,
  up: 0.5,
  down: -0.32,
  /** How fast the heat rate follows the button (1/s). */
  response: 4.5,
  burnAt: 0.96,
  /** Above the band by this much the pot hisses (a warning). */
  hotWarn: 0.08,
  bandWidth: 0.2,
} as const;

/**
 * Heat: hold to raise the heat, keep the pot inside the sweet band. Score: the share of the scored time (after a 1.5 s
 * warm up) spent in the band. Reaching the burn line ends the step at once with at most BURN_CAP (a C).
 */
export class HeatStep implements StepModel {
  readonly kind = 'heat' as const;
  private time = 0;
  private heat: number = HEAT.start;
  private rate = 0;
  private holding = false;
  private insideTime = 0;
  private scoredTime = 0;
  private wasIn = false;
  private warned = false;
  private burnedAt: number | null = null;
  readonly duration: number;
  readonly band: { lo: number; hi: number };

  constructor(seed: number) {
    const rng = createRng(seed);
    this.duration = rngRange(rng, 7, 9);
    const lo = rngRange(rng, 0.5, 0.6);
    this.band = { lo, hi: lo + HEAT.bandWidth };
  }

  get t(): number {
    return this.time;
  }

  get burned(): boolean {
    return this.burnedAt !== null;
  }

  get done(): boolean {
    return this.burned || this.time >= this.duration;
  }

  score(): number {
    const full = this.duration - HEAT.warmup;
    // Once done (not burned) the scored time is the whole scored stretch: the same sums, so always in the band is exactly 1.
    const s = clamp01(this.insideTime / Math.max(1e-6, this.done && !this.burned ? this.scoredTime : full));
    return this.burned ? Math.min(s, BURN_CAP) : s;
  }

  update(dt: number, input: StepInput): StepEvent[] {
    if (this.done) return [];
    const ev: StepEvent[] = [];
    this.holding = input.hold;
    const end = Math.min(this.duration, this.time + dt);
    let t = this.time;
    while (t < end - 1e-9) {
      const h = Math.min(1 / 120, end - t);
      const target = input.hold ? HEAT.up : HEAT.down;
      this.rate += (target - this.rate) * Math.min(1, h * HEAT.response);
      this.heat = Math.max(0, Math.min(1, this.heat + this.rate * h));
      t += h;
      const inBand = this.heat >= this.band.lo && this.heat <= this.band.hi;
      if (t > HEAT.warmup) {
        const scored = Math.min(h, t - HEAT.warmup);
        this.scoredTime += scored;
        if (inBand) this.insideTime += scored;
      }
      if (inBand !== this.wasIn) ev.push({ type: inBand ? 'enter' : 'leave', t });
      this.wasIn = inBand;
      const hot = this.heat > this.band.hi + HEAT.hotWarn;
      if (hot && !this.warned) ev.push({ type: 'hot', t });
      this.warned = hot;
      if (this.heat >= HEAT.burnAt) {
        this.burnedAt = t;
        ev.push({ type: 'burn', judgement: 'burn', t });
        break;
      }
    }
    this.time = this.burned ? (this.burnedAt as number) : end;
    return ev;
  }

  describe(): HeatState {
    return {
      kind: 'heat',
      t: this.time,
      duration: this.duration,
      warmup: HEAT.warmup,
      heat: this.heat,
      rate: this.rate,
      band: { ...this.band },
      burnAt: HEAT.burnAt,
      holding: this.holding,
      inBand: this.heat >= this.band.lo && this.heat <= this.band.hi,
      burned: this.burned,
      insideTime: this.insideTime,
      scoredTime: this.scoredTime,
    };
  }
}
