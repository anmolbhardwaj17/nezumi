import { describe, expect, it } from 'vitest';
import { runSelfTest } from './missionset.mjs';

// The gate counting self-test (P2-161) also runs under vitest so npm test covers it.
describe('missionset', () => {
  it('gates count core missions plus side jobs that are back in the game', () => {
    expect(runSelfTest()).toBe(true);
  });
});
