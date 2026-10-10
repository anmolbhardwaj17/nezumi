import { createRng, rngRange } from '../../core/rng';
import { clamp01 } from './grade';
import type { StepEvent, StepInput, StepModel, StirState } from './types';

/** Stir tuning. The needle has a little weight (it eases to the steer speed), the zone drifts on two slow waves. */
export const STIR = {
  warmup: 1.0,
  needleStart: 0.1,
  maxSpeed: 0.9,
  /** How fast the needle's speed follows the steer (1/s). */
  response: 9,
  half: 0.11,
  /** The zone's centre stays inside [0.5 - reach, 0.5 + reach]. */
  reach: 0.3,
} as const;

/**
 * Stir: keep the needle inside a drifting green zone with left and right for 6 to 10 s. Score: the share of the scored
 * time (after a 1 s warm up that brings the needle over) the needle spent inside.
 */
export class StirStep implements StepModel {
  readonly kind = 'stir' as const;
  private time = 0;
  private needle: number = STIR.needleStart;
  private vel = 0;
  private insideTime = 0;
  private scoredTime = 0;
  private wasInside = false;
  readonly duration: number;
  private readonly waves: Array<{ a: number; w: number; p: number }>;

  constructor(seed: number) {
    const rng = createRng(seed);
    this.duration = rngRange(rng, 6.5, 9.5);
    const a1 = rngRange(rng, 0.14, 0.19);
    const a2 = STIR.reach - a1 - 0.02;
    this.waves = [
      { a: a1, w: rngRange(rng, 0.9, 1.25), p: 0 },
      { a: a2, w: rngRange(rng, 1.9, 2.4), p: rngRange(rng, 0, Math.PI * 2) },
    ];
    // Start the slow wave at the centre heading a random way, so the zone starts at about 0.5.
    const first = this.waves[0];
    if (first && rng() < 0.5) first.a = -first.a;
    const second = this.waves[1];
    if (second) second.p = Math.PI; // sin(pi) = 0: both waves start at the centre
  }

  get t(): number {
    return this.time;
  }

  get done(): boolean {
    return this.time >= this.duration;
  }

  /** The zone centre at step time t. */
  zoneAt(t: number): number {
    let c = 0.5;
    for (const w of this.waves) c += w.a * Math.sin(w.w * t + w.p);
    return c;
  }

  private zoneVel(t: number): number {
    let v = 0;
    for (const w of this.waves) v += w.a * w.w * Math.cos(w.w * t + w.p);
    return v;
  }

  score(): number {
    // Once done the scored time is the whole scored stretch (the same sums, so always inside is exactly 1).
    return clamp01(this.insideTime / Math.max(1e-6, this.done ? this.scoredTime : this.duration - STIR.warmup));
  }

  update(dt: number, input: StepInput): StepEvent[] {
    if (this.done) return [];
    const ev: StepEvent[] = [];
    const end = Math.min(this.duration, this.time + dt);
    const axis = Math.max(-1, Math.min(1, input.axis));
    // Sub steps keep the needle and the inside time the same at any frame rate.
    let t = this.time;
    while (t < end - 1e-9) {
      const h = Math.min(1 / 120, end - t);
      const k = Math.min(1, h * STIR.response);
      this.vel += (axis * STIR.maxSpeed - this.vel) * k;
      this.needle += this.vel * h;
      if (this.needle < 0 || this.needle > 1) {
        this.needle = Math.max(0, Math.min(1, this.needle));
        this.vel = 0;
      }
      t += h;
      const inside = Math.abs(this.needle - this.zoneAt(t)) <= STIR.half;
      if (t > STIR.warmup) {
        const scored = Math.min(h, t - STIR.warmup);
        this.scoredTime += scored;
        if (inside) this.insideTime += scored;
      }
      if (inside !== this.wasInside) ev.push({ type: inside ? 'enter' : 'leave', t });
      this.wasInside = inside;
    }
    this.time = end;
    return ev;
  }

  describe(): StirState {
    const center = this.zoneAt(this.time);
    return {
      kind: 'stir',
      t: this.time,
      duration: this.duration,
      warmup: STIR.warmup,
      needle: this.needle,
      vel: this.vel,
      zone: { center, half: STIR.half, vel: this.zoneVel(this.time) },
      inside: Math.abs(this.needle - center) <= STIR.half,
      insideTime: this.insideTime,
      scoredTime: this.scoredTime,
    };
  }
}
