import { createRng, hashSeed } from '../../core/rng';
import type { ArchetypeTuning } from './tuning';

/**
 * P3-011: the bagman counting money at his desk (M11). His eyes are on the cash; now and then he glances up for a moment,
 * then goes back to counting. The rhythm is a pure seeded schedule (no clock of its own): counting `count` seconds, then up
 * for `up` seconds, again and again, each length drawn from the seed in order, so the same seed always gives the same
 * glances (a mission, a test and a frame sequence all agree on when he looks up).
 */
export const GLANCE = {
  /**
   * Seconds of counting before a glance (uniform per window). P5-074: at least 7 s, so a rat that starts to sneak from the
   * cabinet as his head goes down reaches the cigarette box (about 3.1 s at a sneak) with more than 1.5x that to spare.
   */
  count: [7.0, 9.5] as const,
  /** Seconds a glance up lasts (uniform per window). P5-074: 2 to 3 s, long enough to read as "he is looking up". */
  up: [2.0, 3.0] as const,
  /** Seconds the head takes to lift or drop (the pose eases, the senses switch at the middle of it). */
  ease: 0.3,
  /**
   * The senses while his eyes are on the cash (multipliers on the seated senses): a narrow cone over the desk, short, a
   * slow fill. Looking up he has his full senses again.
   */
  counting: { halfAngle: 0.45, range: 0.3, peripheralHalfAngle: 0.5, peripheralRange: 0.3, fill: 0.3 },
} as const;

/** One glance up: from `start` to `end` seconds on the counting clock. */
export interface GlanceWindow {
  index: number;
  start: number;
  end: number;
}

/** Where the counting clock is: looking up or not, how far the head is lifted (0 on the cash, 1 up) and the windows around it. */
export interface GlanceNow {
  up: boolean;
  /** Head lift 0..1, eased over `GLANCE.ease` at both ends of a glance. */
  lift: number;
  /** The glance running now, or the next one. */
  window: GlanceWindow;
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** The numeric seed of a counting rhythm (a guard id or any string). */
export const glanceSeed = (s: string | number): number => (typeof s === 'number' ? s >>> 0 : hashSeed(`glance:${s}`));

/**
 * The glance schedule of one seed, generated lazily in order (pure: the windows depend only on the seed). `at(t)` is
 * cheap for a clock that only moves forward (the guard's), and still right for any `t`.
 */
export class GlanceClock {
  private readonly rng: () => number;
  private readonly windows: GlanceWindow[] = [];
  private end = 0;
  private cursor = 0;

  constructor(readonly seed: number) {
    this.rng = createRng(seed);
  }

  /** The `i`th glance window (0 based). */
  window(i: number): GlanceWindow {
    while (this.windows.length <= i) {
      const r1 = this.rng();
      const r2 = this.rng();
      const start = this.end + GLANCE.count[0] + (GLANCE.count[1] - GLANCE.count[0]) * r1;
      const end = start + GLANCE.up[0] + (GLANCE.up[1] - GLANCE.up[0]) * r2;
      this.windows.push({ index: this.windows.length, start, end });
      this.end = end;
    }
    return this.windows[i] as GlanceWindow;
  }

  /** Every window that starts before `until` (s). */
  windowsUntil(until: number): GlanceWindow[] {
    const out: GlanceWindow[] = [];
    for (let i = 0; ; i++) {
      const w = this.window(i);
      if (w.start >= until) return out;
      out.push(w);
    }
  }

  /** The counting state at `t` seconds (t below 0 counts as 0). */
  at(t: number): GlanceNow {
    const tt = Math.max(0, t);
    // Step the cursor back when the clock went back (a restart), then forward to the window that ends after t.
    while (this.cursor > 0 && this.window(this.cursor - 1).end > tt) this.cursor--;
    while (this.window(this.cursor).end <= tt) this.cursor++;
    const w = this.window(this.cursor);
    const up = tt >= w.start;
    const e = GLANCE.ease;
    const lift = up ? smooth((tt - w.start) / e) * smooth((w.end - tt) / e) : 0;
    return { up, lift, window: w };
  }
}

/** The counting state of seed `seed` at `t` seconds (a fresh clock: for tests and one off reads). */
export function glanceAt(t: number, seed: number): GlanceNow {
  return new GlanceClock(seed).at(t);
}

/** The senses of a man counting money with his eyes on the cash (`GLANCE.counting` applied to `base`). */
export function countingSenses(base: ArchetypeTuning): ArchetypeTuning {
  const c = GLANCE.counting;
  return {
    ...base,
    visionHalfAngleDeg: base.visionHalfAngleDeg * c.halfAngle,
    visionRange: base.visionRange * c.range,
    peripheralHalfAngleDeg: Math.max(base.visionHalfAngleDeg * c.halfAngle + 1, base.peripheralHalfAngleDeg * c.peripheralHalfAngle),
    peripheralRange: base.peripheralRange * c.peripheralRange,
    fillRate: base.fillRate * c.fill,
  };
}
