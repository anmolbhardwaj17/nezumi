import type { Grade } from '../../meta/save';
import { CHOP } from './chop';
import { gradeRange } from './grade';
import { PLATE } from './plate';
import type { CookingRunState } from './recipe';
import { SEASON } from './season';
import { SLOT_DIRS, type ChopState, type Dir, type HeatState, type PlateState, type SeasonState, type StepState, type StirState } from './types';

/**
 * The cook bot's brain (P2-016), pure so vitest can run it against the models: it reads the minigame state a player sees
 * and says what to press this frame. The in-game autopilot step `cook({grade})` (src/debug/autopilot/cook.ts) turns the
 * intent into action layer input (`debug.input`) and nothing else.
 *
 * It aims for a grade: a recipe score in the middle of the grade's range, spread over the steps left (each step aims at
 * what is still needed, so a step that went better or worse than planned is made up by the next).
 */
export interface CookIntent {
  /** Push the press button down this frame (it is let go on the next frame by the brain itself). */
  press: boolean;
  /** Hold the press button (heat). */
  hold: boolean;
  /** Steer -1..1 (stir). */
  axis: number;
  /** Point at a plate slot this frame. */
  dir: Dir | null;
  /** Close the final card (confirm). */
  close: boolean;
}

/** The recipe score the bot aims for per grade. */
export const AIM: Record<Grade, number> = { S: 1, A: 0.83, B: 0.62, C: 0.15 };

/** A press `late` seconds after a beat lands as a good, not a perfect. */
const GOOD_LATE = (CHOP.perfect + CHOP.good) / 2;
const SEASON_GOOD = (SEASON.perfect + SEASON.good) / 2;
const SEASON_OK = (SEASON.good + SEASON.ok) / 2;

interface Plan {
  index: number;
  target: number;
  /** chop and season: how many perfect, good and ok presses (in that order); the rest are left (chop) or wild (season). */
  perfect: number;
  good: number;
  ok: number;
  /** plate: pieces placed and the gap before the last one. */
  place: number;
  lastGap: number;
}

export class CookBrain {
  private plan: Plan | null = null;
  private pressedLast = false;
  /** season: the step time of the press being aimed (fixed when a shake is first aimed), and for which shake. */
  private aimAt: { shake: number; t: number } | null = null;
  readonly aim: number;

  constructor(grade: Grade) {
    this.aim = AIM[grade];
  }

  /** The grade range the aim sits in, for reports. */
  static range(grade: Grade): { lo: number; hi: number } {
    return gradeRange(grade);
  }

  decide(s: CookingRunState, frameDt: number): CookIntent {
    const out: CookIntent = { press: false, hold: false, axis: 0, dir: null, close: false };
    if (s.phase === 'done') {
      out.close = s.canClose && !this.pressedLast;
      this.pressedLast = out.close;
      return out;
    }
    if (s.phase !== 'play' || !s.step) {
      this.pressedLast = false;
      return out;
    }
    if (!this.plan || this.plan.index !== s.index) this.plan = this.makePlan(s);
    const half = frameDt / 2 + 1e-6;
    let want = false;
    const st: StepState = s.step;
    switch (st.kind) {
      case 'chop':
        want = this.chop(st, half);
        break;
      case 'stir':
        out.axis = this.stir(st);
        break;
      case 'heat':
        out.hold = this.heat(st);
        break;
      case 'season':
        want = this.season(st, half);
        break;
      case 'plate': {
        const p = this.plateIntent(st);
        out.dir = p.dir;
        want = p.press;
        break;
      }
    }
    if (this.pressedLast) {
      // The button must be seen up for a frame between two presses.
      this.pressedLast = false;
    } else if (want) {
      out.press = true;
      this.pressedLast = true;
    }
    return out;
  }

  private makePlan(s: CookingRunState): Plan {
    const n = s.steps.length;
    const sum = s.results.reduce((a, r) => a + r.score, 0);
    const target = Math.max(0, Math.min(1, (this.aim * n - sum) / Math.max(1, n - s.index)));
    const plan: Plan = { index: s.index, target, perfect: 0, good: 0, ok: 0, place: 0, lastGap: 0 };
    const st = s.step;
    if (!st) return plan;
    if (st.kind === 'chop') Object.assign(plan, mix(st.markers.length, target, [1, 0.6]));
    if (st.kind === 'season') Object.assign(plan, mix(st.shakes.length, target, [1, 0.6, 0.3]));
    if (st.kind === 'plate') {
      const n2 = st.pieces.length;
      const total = target * n2;
      const full = Math.floor(total + 1e-6);
      const rem = total - full;
      plan.place = full;
      plan.lastGap = 0;
      if (full < n2 && rem >= 0.25) {
        plan.place = full + 1;
        // The last piece's score is `rem` (at least the floor): place it this long after the one before.
        const want = Math.max(PLATE.slowFloor, rem);
        plan.lastGap = want >= 1 ? 0 : PLATE.quick + (1 - want) / PLATE.slowLoss;
      }
    }
    return plan;
  }

  /** Press the next beat dead on (perfect), a little late (good), or let it pass, per the plan. */
  private chop(st: ChopState, half: number): boolean {
    const plan = this.plan as Plan;
    const i = st.markers.findIndex((m) => m.result === null);
    const m = st.markers[i];
    if (!m) return false;
    if (i < plan.perfect) return m.t - st.t <= half;
    if (i < plan.perfect + plan.good) return m.t + GOOD_LATE - st.t <= half;
    return false;
  }

  /** Track the zone until the planned share of the time is in, then park the needle at the far wall. */
  private stir(st: StirState): number {
    const plan = this.plan as Plan;
    const need = plan.target * (st.duration - st.warmup);
    if (st.insideTime >= need - 1e-3 && st.t > st.warmup) return st.zone.center > 0.5 ? -1 : 1;
    const lead = st.zone.center + st.zone.vel * 0.15;
    return Math.max(-1, Math.min(1, (lead - st.needle) * 7 - st.vel * 0.35 + st.zone.vel / 0.9));
  }

  /** Keep the heat at the band's middle (the flame lags, so judge where it will be), until the planned share is in. */
  private heat(st: HeatState): boolean {
    const plan = this.plan as Plan;
    const need = plan.target * (st.duration - st.warmup);
    // The planned share is in (or nothing is planned): let the pot cool out of the band. It never burns on purpose.
    if (plan.target <= 0 || (st.insideTime >= need - 1e-3 && st.t > st.warmup)) return false;
    const mid = (st.band.lo + st.band.hi) / 2;
    const ahead = st.heat + st.rate * 0.22;
    return ahead < mid;
  }

  /** Each shake: perfect, good or ok presses per the plan (aimed on the next crossing), the rest wild. */
  private season(st: SeasonState, half: number): boolean {
    const plan = this.plan as Plan;
    const k = st.current;
    if (k >= st.shakes.length || st.t < st.settleUntil) return false;
    if (!this.aimAt || this.aimAt.shake !== k) {
      const late = k < plan.perfect ? 0 : k < plan.perfect + plan.good ? SEASON_GOOD : k < plan.perfect + plan.good + plan.ok ? SEASON_OK : null;
      if (late === null) return wild(st);
      this.aimAt = { shake: k, t: st.nextPass + late };
    }
    return this.aimAt.t - st.t <= half;
  }

  /** Point at the next piece's slot, then press; the last planned piece waits for its gap. */
  private plateIntent(st: PlateState): { dir: Dir | null; press: boolean } {
    const plan = this.plan as Plan;
    const p = st.pieces[st.next];
    if (!p || st.next >= plan.place) return { dir: null, press: false };
    const last = st.pieces.reduce((a, q) => (q.placedAt !== null ? Math.max(a, q.placedAt) : a), 0);
    const isLast = st.next === plan.place - 1 && plan.lastGap > 0;
    if (isLast && st.t < last + plan.lastGap) return { dir: null, press: false };
    if (st.cursor !== p.target) return { dir: SLOT_DIRS[p.target] ?? null, press: false };
    return { dir: null, press: true };
  }
}

/** A wild shake: the needle at the far end of its swing, a quarter swing or more from any crossing of the mark. */
export function wild(st: SeasonState): boolean {
  return Math.abs(st.needle - st.mark) >= SEASON.amp + Math.abs(st.mark - 0.5) - 0.02;
}

/** The mix of presses (`values`, best first) over `n` that lands closest to `target`, preferring the higher on a tie. */
function mix(n: number, target: number, values: readonly number[]): { perfect: number; good: number; ok: number } {
  let best = { perfect: 0, good: 0, ok: 0 };
  let bestErr = Infinity;
  let bestVal = -1;
  const v0 = values[0] ?? 1;
  const v1 = values[1] ?? 0;
  const v2 = values[2] ?? 0;
  for (let p = 0; p <= n; p++)
    for (let g = 0; p + g <= n; g++)
      for (let o = 0; p + g + o <= n; o++) {
        if (values.length < 3 && o > 0) break;
        const val = (p * v0 + g * v1 + o * v2) / n;
        const err = Math.abs(val - target);
        if (err < bestErr - 1e-9 || (Math.abs(err - bestErr) <= 1e-9 && val > bestVal)) {
          best = { perfect: p, good: g, ok: o };
          bestErr = err;
          bestVal = val;
        }
      }
  return best;
}
