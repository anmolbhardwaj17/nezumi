import type { Solution } from '../../debug/autopilot/types';
import { M01_SOLUTION } from './M01.solution';
import { TEST_SOLUTION } from './TEST.solution';

/** Autopilot solution scripts by mission id (VERIFY.md). Each story mission adds `Mxx.solution.ts` here. */
export const SOLUTIONS: Record<string, Solution> = {
  TEST: TEST_SOLUTION,
  M01: M01_SOLUTION,
};
