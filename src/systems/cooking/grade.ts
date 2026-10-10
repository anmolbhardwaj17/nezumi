import type { Grade } from '../../meta/save';

/**
 * The one grade table (P2-016): a step score or a recipe score (the mean of its step scores) of at least `min` earns the
 * grade. Used for the per step letters, the final grade and the cook bot's aim.
 */
export const GRADE_TABLE: ReadonlyArray<{ grade: Grade; min: number }> = [
  { grade: 'S', min: 0.9 },
  { grade: 'A', min: 0.75 },
  { grade: 'B', min: 0.5 },
  { grade: 'C', min: 0 },
];

/** A burned pot ends the heat step with at most this score (a C, GAME.md Cooking). */
export const BURN_CAP = 0.3;

export function gradeFor(score: number): Grade {
  for (const row of GRADE_TABLE) if (score >= row.min - 1e-9) return row.grade;
  return 'C';
}

/** The score range [lo, hi) of a grade (S's hi is 1, inclusive). */
export function gradeRange(grade: Grade): { lo: number; hi: number } {
  const i = GRADE_TABLE.findIndex((r) => r.grade === grade);
  const lo = GRADE_TABLE[i]?.min ?? 0;
  const hi = i > 0 ? (GRADE_TABLE[i - 1]?.min ?? 1) : 1;
  return { lo, hi };
}

/** The recipe score: the mean of the step scores (0 for none). */
export function recipeScore(stepScores: readonly number[]): number {
  if (stepScores.length === 0) return 0;
  return stepScores.reduce((a, b) => a + b, 0) / stepScores.length;
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
