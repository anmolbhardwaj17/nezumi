import type { Solution } from '../../debug/autopilot/types';
import { CUT_SOLUTION } from './CUT.solution';
import { M01_SOLUTION } from './M01.solution';
import { M02_SOLUTION } from './M02.solution';
import { M04_SOLUTION } from './M04.solution';
import { M05_SOLUTION } from './M05.solution';
import { M07_SOLUTION } from './M07.solution';
import { M09_SOLUTION } from './M09.solution';
import { M10_SOLUTION } from './M10.solution';
import { M11_SOLUTION } from './M11.solution';
import { M16_SOLUTION } from './M16.solution';
import { M17_SOLUTION } from './M17.solution';
import { M18_SOLUTION } from './M18.solution';
import { M20_SOLUTION } from './M20.solution';
import { M22_SOLUTION } from './M22.solution';
import { M23_SOLUTION } from './M23.solution';
import { M24_SOLUTION } from './M24.solution';
import { M26_SOLUTION } from './M26.solution';
import { M27_SOLUTION } from './M27.solution';
import { M28_SOLUTION } from './M28.solution';
import { M30_SOLUTION } from './M30.solution';
import { M31_SOLUTION } from './M31.solution';
import { M33_SOLUTION } from './M33.solution';
import { M35_SOLUTION } from './M35.solution';
import { M38_SOLUTION } from './M38.solution';
import { M40_SOLUTION } from './M40.solution';
import { M49_SOLUTION } from './M49.solution';
import { M41_SOLUTION } from './M41.solution';
import { M43_SOLUTION } from './M43.solution';
import { M44_SOLUTION } from './M44.solution';
import { M46_SOLUTION } from './M46.solution';
import { M50_SOLUTION } from './M50.solution';
import { TEST_SOLUTION } from './TEST.solution';

/** Autopilot solution scripts by mission id (VERIFY.md). Each story mission adds `Mxx.solution.ts` here. */
export const SOLUTIONS: Record<string, Solution> = {
  TEST: TEST_SOLUTION,
  CUT: CUT_SOLUTION,
  M01: M01_SOLUTION,
  M02: M02_SOLUTION,
  M04: M04_SOLUTION,
  M05: M05_SOLUTION,
  M07: M07_SOLUTION,
  M09: M09_SOLUTION,
  M10: M10_SOLUTION,
  M11: M11_SOLUTION,
  M16: M16_SOLUTION,
  M17: M17_SOLUTION,
  M18: M18_SOLUTION,
  M20: M20_SOLUTION,
  M22: M22_SOLUTION,
  M23: M23_SOLUTION,
  M24: M24_SOLUTION,
  M26: M26_SOLUTION,
  M27: M27_SOLUTION,
  M28: M28_SOLUTION,
  M30: M30_SOLUTION,
  M31: M31_SOLUTION,
  M33: M33_SOLUTION,
  M35: M35_SOLUTION,
  M38: M38_SOLUTION,
  M40: M40_SOLUTION,
  M41: M41_SOLUTION,
  M43: M43_SOLUTION,
  M44: M44_SOLUTION,
  M46: M46_SOLUTION,
  M49: M49_SOLUTION,
  M50: M50_SOLUTION,
};
