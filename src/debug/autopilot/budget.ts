/**
 * P5-044: the autopilot's wall clock budget, load safe (pure). A mission run gets `budgetMs` of wall time; past it the run goes
 * on while the bot keeps making progress (a progress mark within `stallMs`: a new step, objective, checkpoint, dialogue line,
 * cutscene shot or region), up to `slowCap` times the budget. A run with no mark in `stallMs` past the budget fails as stalled.
 * Why: a fixed budget could not tell a loaded machine (M02 took 648 s of wall at a load of 29 and timed out at step 7 of 8 in
 * the den) from a stuck bot. The same rule as a verify script's `S.progress` budget (P5-042, browser.mjs).
 */

export interface BudgetRule {
  /** Wall ms the run may take whatever it does. */
  budgetMs: number;
  /** Past the budget: the longest gap (wall ms) between progress marks before the run fails as stalled. */
  stallMs: number;
  /** Past the budget: the run never goes on past this many times the budget. */
  slowCap: number;
}

/** Defaults: a mission step that waits on the game (a talk, a cutscene, a guard's lap) marks well within 150 s on a loaded page. */
export const BUDGET_DEFAULTS = { stallMs: 150000, slowCap: 3 } as const;

/** A progress mark: how many so far, what it was, and when (wall ms, the clock `elapsedMs` is measured on). */
export interface ProgressMark {
  n: number;
  label: string;
  at: number;
}

export type BudgetVerdict = { go: true; over: boolean } | { go: false; why: string };

/**
 * Whether a run `elapsedMs` into its budget may go on at wall time `nowMs`, with `mark` its last progress mark (null: none yet).
 */
export function budgetVerdict(rule: BudgetRule, elapsedMs: number, nowMs: number, mark: ProgressMark | null): BudgetVerdict {
  if (elapsedMs <= rule.budgetMs) return { go: true, over: false };
  const capMs = Math.round(rule.budgetMs * rule.slowCap);
  if (!mark) return { go: false, why: `no progress marks in the ${rule.budgetMs} ms budget` };
  const quiet = nowMs - mark.at;
  if (quiet > rule.stallMs) return { go: false, why: `stalled: no progress for ${Math.round(quiet / 1000)} s past the ${rule.budgetMs} ms budget, last mark ${mark.n} ${mark.label}` };
  if (elapsedMs >= capMs) return { go: false, why: `still progressing at the ${capMs} ms cap (${rule.slowCap} x the budget), last mark ${mark.n} ${mark.label}` };
  return { go: true, over: true };
}

/** The rule for a run: the budget from its options, the stall gap and the cap from the options or the defaults. */
export function budgetRule(o: { timeoutMs?: number; stallMs?: number; slowCap?: number }): BudgetRule | null {
  if (!o.timeoutMs) return null;
  return { budgetMs: o.timeoutMs, stallMs: o.stallMs ?? BUDGET_DEFAULTS.stallMs, slowCap: o.slowCap ?? BUDGET_DEFAULTS.slowCap };
}
