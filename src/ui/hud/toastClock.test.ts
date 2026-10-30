import { describe, expect, it } from 'vitest';
import { NO_TOAST, toastExpired, toastShows, toastStart } from './toastClock';

describe('toastClock (P5-043)', () => {
  it('no toast never shows unless held after one was shown', () => {
    expect(toastShows(NO_TOAST, 1000, 10, false)).toBe(false);
    expect(toastShows(NO_TOAST, 1000, 10, true)).toBe(false);
  });

  it('a quiet page at time scale 1: ends after its ms on both clocks', () => {
    const c = toastStart(1500, 1000, 10);
    expect(toastShows(c, 2400, 11.4, false)).toBe(true);
    expect(toastShows(c, 2500, 11.5, false)).toBe(false);
  });

  it('a loaded page: the wall ran out but the sim did not, so it stays up', () => {
    const c = toastStart(1500, 1000, 10);
    // 3 s of wall, only 0.4 s of sim (long frames, a held sim, a shot).
    expect(toastExpired(c, 4000, 10.4)).toBe(false);
    expect(toastShows(c, 4000, 10.4, false)).toBe(true);
    expect(toastShows(c, 4000, 11.6, false)).toBe(false);
  });

  it('a bot at time scale 4: the sim ran out but the wall did not, so it stays up for its wall ms', () => {
    const c = toastStart(1500, 1000, 10);
    expect(toastShows(c, 1600, 12, false)).toBe(true);
    expect(toastShows(c, 2600, 16, false)).toBe(false);
  });

  it('without a sim clock: wall only', () => {
    const c = toastStart(1500, 1000, null);
    expect(c.simUntil).toBeNull();
    expect(toastShows(c, 2400, null, false)).toBe(true);
    expect(toastShows(c, 2600, null, false)).toBe(false);
  });

  it('the debug hold keeps a shown toast up after both clocks ran out', () => {
    const c = toastStart(1500, 1000, 10);
    expect(toastShows(c, 9000, 99, true)).toBe(true);
  });
});
