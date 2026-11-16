import { describe, expect, it } from 'vitest';
import { BUMP, walkedInto } from './perception';
import { THRESHOLDS } from './tuning';

// P7-320: a man walking north (+z) at 1 m/s, one 1/60 s step, his feet now at the origin.
const dt = 1 / 60;
const walk = { prev: [0, 0, -1 / 60] as [number, number, number], feet: [0, 0, 0] as [number, number, number], dt };

describe('walkedInto (P7-320: a man who walks into the rat feels it)', () => {
  it('a still rat in the open just ahead of his walking feet is bumped', () => {
    expect(walkedInto({ ...walk, rat: [0.1, 0, 0.26], hidden: false })).toBe(true);
    expect(walkedInto({ ...walk, rat: [0, 0, 0.33], hidden: false })).toBe(true);
  });
  it('not a hidden rat, not one out of reach, not one up on a top', () => {
    expect(walkedInto({ ...walk, rat: [0.1, 0, 0.26], hidden: true })).toBe(false);
    expect(walkedInto({ ...walk, rat: [0, 0, 0.4], hidden: false })).toBe(false);
    expect(walkedInto({ ...walk, rat: [0, 0.3, 0.25], hidden: false })).toBe(false);
  });
  it('not a rat behind him or beside a man who stands still', () => {
    expect(walkedInto({ ...walk, rat: [0, 0, -0.25], hidden: false })).toBe(false);
    expect(walkedInto({ prev: [0, 0, 0], feet: [0, 0, 0], dt, rat: [0, 0, 0.25], hidden: false })).toBe(false);
    expect(walkedInto({ prev: [0, 0, -0.001], feet: [0, 0, 0], dt, rat: [0, 0, 0.25], hidden: false })).toBe(false);
  });
  it('the bump lifts the meter past suspicious and the re-arm margin, short of investigate', () => {
    expect(BUMP.floor).toBeGreaterThanOrEqual(THRESHOLDS.suspicious + 0.1);
    expect(BUMP.floor).toBeLessThan(THRESHOLDS.investigating);
  });
});
