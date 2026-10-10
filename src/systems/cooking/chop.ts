import { createRng, rngInt, rngRange } from '../../core/rng';
import { clamp01 } from './grade';
import type { ChopMarker, ChopState, Judgement, StepEvent, StepInput, StepModel } from './types';

/** Chop timing (s): a press this close to a beat is perfect, this close good; strays cost a little each. */
export const CHOP = {
  perfect: 0.05,
  good: 0.11,
  /** The first beat reaches the line this long after the step starts (the markers are seen coming). */
  lead: 1.6,
  /** A marker slides from the right edge to the line in this long. */
  travel: 1.6,
  /** Tail after the last beat's window before the step ends. */
  tail: 0.45,
  strayPenalty: 0.05,
  strayCap: 0.3,
  /** Marker scores. */
  scorePerfect: 1,
  scoreGood: 0.6,
} as const;

/**
 * Chop (rhythm): 6 to 10 beat markers slide toward the cut line; press on each beat. A seeded beat (0.5 to 0.62 s) with
 * a few long and short gaps, so the same seed always gives the same marker times.
 */
export function chopBeats(seed: number): number[] {
  const rng = createRng(seed);
  const n = rngInt(rng, 6, 10);
  const beat = rngRange(rng, 0.5, 0.62);
  const out: number[] = [];
  let t = CHOP.lead;
  let lastShort = true;
  for (let i = 0; i < n; i++) {
    out.push(t);
    const r = rng();
    // Mostly even beats; now and then a held beat (1.5) or a quick double (0.5, never twice in a row).
    const gap: number = r < 0.62 ? 1 : r < 0.82 ? 1.5 : lastShort ? 1 : 0.5;
    lastShort = gap === 0.5;
    t += beat * gap;
  }
  return out;
}

export class ChopStep implements StepModel {
  readonly kind = 'chop' as const;
  private time = 0;
  private readonly markers: ChopMarker[];
  private strays = 0;
  private combo = 0;
  private readonly duration: number;

  constructor(seed: number) {
    this.markers = chopBeats(seed).map((t) => ({ t, result: null, offset: null }));
    const last = this.markers[this.markers.length - 1]?.t ?? CHOP.lead;
    this.duration = last + CHOP.good + CHOP.tail;
  }

  get t(): number {
    return this.time;
  }

  get done(): boolean {
    return this.time >= this.duration;
  }

  score(): number {
    let sum = 0;
    for (const m of this.markers) sum += m.result === 'perfect' ? CHOP.scorePerfect : m.result === 'good' ? CHOP.scoreGood : 0;
    const penalty = Math.min(CHOP.strayCap, this.strays * CHOP.strayPenalty);
    return clamp01(sum / Math.max(1, this.markers.length) - penalty);
  }

  update(dt: number, input: StepInput): StepEvent[] {
    if (this.done) return [];
    const ev: StepEvent[] = [];
    const now = this.time;
    if (input.press) {
      // The nearest beat not yet judged, within the good window.
      let best = -1;
      let bestAbs = Infinity;
      this.markers.forEach((m, i) => {
        if (m.result !== null) return;
        const a = Math.abs(now - m.t);
        if (a <= CHOP.good + 1e-9 && a < bestAbs) {
          best = i;
          bestAbs = a;
        }
      });
      const m = this.markers[best];
      if (m) {
        const j: Judgement = bestAbs <= CHOP.perfect + 1e-9 ? 'perfect' : 'good';
        m.result = j;
        m.offset = now - m.t;
        this.combo++;
        ev.push({ type: 'judge', judgement: j, index: best, t: now });
      } else {
        this.strays++;
        this.combo = 0;
        ev.push({ type: 'judge', judgement: 'stray', t: now });
      }
    }
    this.time = now + dt;
    this.markers.forEach((m, i) => {
      if (m.result === null && this.time > m.t + CHOP.good) {
        m.result = 'miss';
        this.combo = 0;
        ev.push({ type: 'judge', judgement: 'miss', index: i, t: m.t + CHOP.good });
      }
    });
    return ev;
  }

  describe(): ChopState {
    return {
      kind: 'chop',
      t: this.time,
      duration: this.duration,
      travel: CHOP.travel,
      windows: { perfect: CHOP.perfect, good: CHOP.good },
      markers: this.markers.map((m) => ({ ...m })),
      strays: this.strays,
      combo: this.combo,
    };
  }
}
