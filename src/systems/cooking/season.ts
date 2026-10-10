import { createRng, rngInt, rngRange } from '../../core/rng';
import { clamp01 } from './grade';
import type { Judgement, SeasonShake, SeasonState, StepEvent, StepInput, StepModel } from './types';

/** Season tuning (s): how close to the needle crossing the mark a press must be. */
export const SEASON = {
  perfect: 0.05,
  good: 0.11,
  ok: 0.18,
  amp: 0.46,
  /** After a shake presses are ignored this long (no double shakes). */
  settle: 0.45,
  /** Each shake swings faster by this factor. */
  speedUp: 0.86,
  /** A shake not pressed within this many swings counts as a miss. */
  patience: 2.2,
} as const;

const TAU = Math.PI * 2;
const SCORES: Partial<Record<Judgement, number>> = { perfect: 1, good: 0.6, ok: 0.3 };

/**
 * Season: 1 to 3 shakes; press as the swinging needle crosses the mark. Every press is a shake (you can add salt, you
 * cannot take it back), so a wild press spends the shake. Score: the mean of the shakes.
 */
export class SeasonStep implements StepModel {
  readonly kind = 'season' as const;
  private time = 0;
  private phase = -Math.PI / 2;
  private period: number;
  readonly mark: number;
  private readonly shakes: SeasonShake[];
  private current = 0;
  private settleUntil = 0;
  private deadline: number;
  /** The two needle phases (mod 2 pi) at which it crosses the mark. */
  private readonly cross: [number, number];

  constructor(seed: number) {
    const rng = createRng(seed);
    const n = rngInt(rng, 1, 3);
    this.period = rngRange(rng, 1.5, 1.9);
    // The mark sits off centre (left or right), never at an end of the swing.
    const off = rngRange(rng, 0.08, 0.22) * (rng() < 0.5 ? -1 : 1);
    this.mark = 0.5 + off;
    const s = Math.asin(off / SEASON.amp);
    this.cross = [mod(s), mod(Math.PI - s)];
    this.shakes = Array.from({ length: n }, () => ({ result: null, offset: null }));
    this.deadline = SEASON.patience * this.period;
  }

  get t(): number {
    return this.time;
  }

  get done(): boolean {
    return this.current >= this.shakes.length && this.time >= this.settleUntil;
  }

  get needle(): number {
    return 0.5 + SEASON.amp * Math.sin(this.phase);
  }

  score(): number {
    let sum = 0;
    for (const s of this.shakes) sum += (s.result && SCORES[s.result]) || 0;
    return clamp01(sum / Math.max(1, this.shakes.length));
  }

  /** Seconds from now to the next crossing of the mark (at the current swing speed). */
  private toNext(): number {
    return (this.phaseGap(this.phase, 1) * this.period) / TAU;
  }

  /** Seconds since the last crossing. */
  private sincePrev(): number {
    return (this.phaseGap(this.phase, -1) * this.period) / TAU;
  }

  /** The phase distance from `p` to the next (dir 1, strictly ahead) or previous (dir -1, at or behind) crossing. */
  private phaseGap(p: number, dir: 1 | -1): number {
    const at = mod(p);
    let best = Infinity;
    for (const c of this.cross) {
      const d = dir === 1 ? mod(c - at) || TAU : mod(at - c);
      if (d < best) best = d;
    }
    return best;
  }

  update(dt: number, input: StepInput): StepEvent[] {
    if (this.done) return [];
    const ev: StepEvent[] = [];
    const now = this.time;
    if (input.press && now >= this.settleUntil && this.current < this.shakes.length) {
      const next = this.toNext();
      const prev = this.sincePrev();
      const offset = next < prev ? -next : prev;
      const a = Math.abs(offset);
      const j: Judgement = a <= SEASON.perfect + 1e-9 ? 'perfect' : a <= SEASON.good + 1e-9 ? 'good' : a <= SEASON.ok + 1e-9 ? 'ok' : 'miss';
      this.shakeDone(j, offset, now, ev);
    }
    this.time = now + dt;
    this.phase += (TAU * dt) / this.period;
    if (this.current < this.shakes.length && this.time > this.deadline) this.shakeDone('miss', null, this.deadline, ev);
    return ev;
  }

  private shakeDone(j: Judgement, offset: number | null, at: number, ev: StepEvent[]): void {
    const s = this.shakes[this.current];
    if (!s) return;
    s.result = j;
    s.offset = offset;
    ev.push({ type: 'judge', judgement: j, index: this.current, t: at });
    this.current++;
    this.settleUntil = at + SEASON.settle;
    this.period *= SEASON.speedUp;
    this.deadline = this.settleUntil + SEASON.patience * this.period;
  }

  describe(): SeasonState {
    return {
      kind: 'season',
      t: this.time,
      windows: { perfect: SEASON.perfect, good: SEASON.good, ok: SEASON.ok },
      needle: this.needle,
      mark: this.mark,
      period: this.period,
      nextPass: this.time + this.toNext(),
      shakes: this.shakes.map((s) => ({ ...s })),
      current: this.current,
      settleUntil: this.settleUntil,
      deadline: this.deadline,
    };
  }
}

function mod(a: number): number {
  const r = a % TAU;
  return r < 0 ? r + TAU : r;
}
