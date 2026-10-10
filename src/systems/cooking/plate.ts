import { createRng, rngInt } from '../../core/rng';
import { clamp01 } from './grade';
import { SLOT_DIRS, type PlatePiece, type PlateState, type StepEvent, type StepInput, type StepModel } from './types';

/** Plate tuning (s). A piece placed within `quick` of the last one gets full marks, then it loses `slowLoss` a second. */
export const PLATE = {
  quick: 1.5,
  slowLoss: 0.15,
  slowFloor: 0.5,
  wrongPenalty: 0.15,
  perPiece: 2.2,
  base: 1.6,
} as const;

/**
 * Plate: 2 or 3 pieces go into slots round the plate in the shown order within a time limit. A direction points at a
 * slot, a press places the next piece there (or a click places it on the clicked slot). Score: the mean piece score
 * (quick 1, slower down to 0.5, not placed 0) less 0.15 for each piece put on a wrong slot.
 */
export class PlateStep implements StepModel {
  readonly kind = 'plate' as const;
  private time = 0;
  private readonly pieces: PlatePiece[];
  private next = 0;
  private cursor: number | null = null;
  private mistakes = 0;
  private lastPlaced = 0;
  readonly limit: number;

  constructor(seed: number, ingredients: readonly string[]) {
    const rng = createRng(seed);
    const pool = ingredients.length > 0 ? ingredients : ['piece'];
    const n = Math.min(3, Math.max(2, rngInt(rng, 2, 3)));
    // A seeded order of distinct slots.
    const slots = [0, 1, 2, 3];
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [slots[i], slots[j]] = [slots[j] as number, slots[i] as number];
    }
    this.pieces = Array.from({ length: n }, (_, i) => ({ id: pool[i % pool.length] as string, target: slots[i] as number, placedAt: null, score: 0 }));
    this.limit = PLATE.base + PLATE.perPiece * n;
  }

  get t(): number {
    return this.time;
  }

  get done(): boolean {
    return this.next >= this.pieces.length || this.time >= this.limit;
  }

  score(): number {
    let sum = 0;
    for (const p of this.pieces) sum += p.score;
    return clamp01(sum / this.pieces.length - this.mistakes * PLATE.wrongPenalty);
  }

  /** What a piece placed `since` seconds after the previous one scores. */
  static pieceScore(since: number): number {
    if (since <= PLATE.quick) return 1;
    return Math.max(PLATE.slowFloor, 1 - (since - PLATE.quick) * PLATE.slowLoss);
  }

  update(dt: number, input: StepInput): StepEvent[] {
    if (this.done) return [];
    const ev: StepEvent[] = [];
    const now = this.time;
    for (const d of input.dirs) {
      const i = SLOT_DIRS.indexOf(d);
      if (i >= 0 && i !== this.cursor) {
        this.cursor = i;
        ev.push({ type: 'cursor', index: i, t: now });
      }
    }
    let at: number | null = null;
    if (input.pick !== null && input.pick >= 0 && input.pick < SLOT_DIRS.length) {
      this.cursor = input.pick;
      at = input.pick;
    } else if (input.press && this.cursor !== null) at = this.cursor;
    if (at !== null) this.place(at, now, ev);
    this.time = now + dt;
    return ev;
  }

  private place(slot: number, now: number, ev: StepEvent[]): void {
    const p = this.pieces[this.next];
    if (!p) return;
    if (this.pieces.some((q) => q.placedAt !== null && q.target === slot)) return; // already filled: nothing happens
    if (slot !== p.target) {
      this.mistakes++;
      ev.push({ type: 'judge', judgement: 'wrong', index: slot, t: now });
      return;
    }
    p.placedAt = now;
    p.score = PlateStep.pieceScore(now - this.lastPlaced);
    this.lastPlaced = now;
    ev.push({ type: 'place', judgement: p.score >= 1 ? 'perfect' : 'good', index: this.next, t: now });
    this.next++;
  }

  describe(): PlateState {
    return {
      kind: 'plate',
      t: this.time,
      limit: this.limit,
      quick: PLATE.quick,
      pieces: this.pieces.map((p) => ({ ...p })),
      next: this.next,
      cursor: this.cursor,
      mistakes: this.mistakes,
    };
  }
}
