import tipsJson from '../../data/tips.json';
import { createRng } from '../../core/rng';

/** One loading screen tip (src/data/tips.json). `text` may hold `{action}` tokens drawn as device glyphs. */
export interface Tip {
  id: string;
  chapter: number;
  text: string;
}

export const TIPS: readonly Tip[] = (tipsJson as { tips: Tip[] }).tips;

/**
 * Picks the tip for a loading screen (P2-112): one of the current chapter's tips (all tips of the latest chapter that has
 * any when the chapter has none, e.g. TEST), never the tip shown last. Seeded, so verify pages see the same order. Pure.
 */
export class TipPicker {
  private readonly rand: () => number;
  private lastId: string | null = null;

  constructor(
    private readonly tips: readonly Tip[] = TIPS,
    seed = 0x7195,
  ) {
    this.rand = createRng(seed);
  }

  /** Tips that may show for a chapter (the chapter's own, else the nearest earlier chapter's, else all). */
  poolFor(chapter: number | null): Tip[] {
    const ch = chapter ?? 1;
    const own = this.tips.filter((t) => t.chapter === ch);
    if (own.length) return own;
    const earlier = this.tips.filter((t) => t.chapter <= ch);
    const best = Math.max(0, ...earlier.map((t) => t.chapter));
    const near = earlier.filter((t) => t.chapter === best);
    return near.length ? near : [...this.tips];
  }

  pick(chapter: number | null): Tip | null {
    const pool = this.poolFor(chapter);
    if (!pool.length) return null;
    const choices = pool.length > 1 ? pool.filter((t) => t.id !== this.lastId) : pool;
    const tip = choices[Math.floor(this.rand() * choices.length) % choices.length] ?? choices[0] ?? null;
    this.lastId = tip?.id ?? null;
    return tip;
  }

  /** Forces the next tip (debug and verify shots), still remembered as the last one shown. */
  byId(id: string): Tip | null {
    const tip = this.tips.find((t) => t.id === id) ?? null;
    if (tip) this.lastId = tip.id;
    return tip;
  }

  get last(): string | null {
    return this.lastId;
  }
}
