/**
 * P7-227: no full screen cover may stay up by mistake. Anmol saw the whole window go black at times; besides a lost WebGL
 * context (src/render/contextGuard.ts), a cover that something put up and nothing took down does the same: the black fade
 * overlay, the P7-175 dip of a story change (`loading.dipping`, which also hides the HUD and blocks input), the P2-182 held
 * frame, and the cutscene view's fade left at black after the cutscene ended.
 *
 * Each cover reports, every tick, whether it is up (`on`) and whether something legitimately holds it there (`held`: a
 * load runs under it, which has its own watchdog; a card, the credits or a menu is drawn over it; the player is choosing
 * on the retry card). A cover that is up and not held for its limit of wall time is cleared, once, and logged. Pure: the
 * clock comes in, the caller clears.
 */

export type CoverId = 'fade' | 'dip' | 'freeze' | 'cutscene';

/** Wall ms a cover may stay up with nothing holding it before it is cleared. */
export const COVER_LIMIT_MS: Record<CoverId, number> = {
  fade: 6000,
  dip: 6000,
  freeze: 6000,
  cutscene: 4000,
};

/** A tick gap over this (a hidden tab, a sleeping laptop) restarts the clocks: the player saw none of that time. */
export const MAX_GAP_MS = 1500;

export interface CoverReading {
  id: CoverId;
  on: boolean;
  held: boolean;
}

export interface CoverClear {
  id: CoverId;
  at: number;
  /** Wall ms it had been up unheld. */
  ms: number;
}

export class BlackGuard {
  private readonly since = new Map<CoverId, number>();
  private last: number | null = null;
  readonly cleared: CoverClear[] = [];

  constructor(private readonly limits: Record<CoverId, number> = COVER_LIMIT_MS) {}

  /** Returns the covers to clear now (each at most once per time it is stuck). `hidden`: the page is not visible. */
  tick(now: number, readings: readonly CoverReading[], hidden = false): CoverId[] {
    const gap = this.last === null ? 0 : now - this.last;
    this.last = now;
    const out: CoverId[] = [];
    for (const r of readings) {
      if (!r.on || r.held || hidden) {
        this.since.delete(r.id);
        continue;
      }
      const s = this.since.get(r.id);
      if (s === undefined || gap > MAX_GAP_MS) {
        this.since.set(r.id, now);
        continue;
      }
      if (now - s >= this.limits[r.id]) {
        out.push(r.id);
        this.cleared.push({ id: r.id, at: Math.round(now), ms: Math.round(now - s) });
        if (this.cleared.length > 10) this.cleared.shift();
        this.since.delete(r.id);
      }
    }
    return out;
  }

  /** Wall ms each cover has been up unheld (debug). */
  describe(now: number): Record<string, number> {
    const o: Record<string, number> = {};
    for (const [id, s] of this.since) o[id] = Math.round(now - s);
    return o;
  }
}
