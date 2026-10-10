import { cutscene, goto } from '../../debug/autopilot/steps';
import type { Solution } from '../../debug/autopilot/types';

/** Solution for the CUT debug mission (P2-032): watch TEST_cut to its end, then walk to the pups. Input only. */
export const CUT_SOLUTION: Solution = {
  steps: [cutscene(), goto('a_pups', { tol: 0.1 })],
};
