import { describe, expect, it } from 'vitest';
import { LIFT, liftAt, vanTravel } from './floodNight';
import { FLOOD_VAN } from './layout';

describe('M28 flood scene staging numbers (P4-033)', () => {
  it('the van pulls away from rest, faster and faster up to its top speed, gone in the dark within the street shot', () => {
    expect(vanTravel(0)).toBe(0);
    expect(vanTravel(-1)).toBe(0);
    let prev = 0;
    for (let t = 0.25; t <= 6; t += 0.25) {
      const d = vanTravel(t);
      expect(d).toBeGreaterThan(prev);
      prev = d;
    }
    // Slow at first (a van moving off), at most the top speed later.
    expect(vanTravel(0.5)).toBeLessThan(0.3);
    expect(vanTravel(6) - vanTravel(5)).toBeLessThanOrEqual(FLOOD_VAN.leave.top + 1e-9);
    // The shot behind it (6 s, the pull away at 0.6 s) sees it go past the end of the street into the dark.
    expect(FLOOD_VAN.parkZ + vanTravel(5.4)).toBeGreaterThan(FLOOD_VAN.leave.goneZ);
  });

  it('the basket rises out of the close shot and swings less and less', () => {
    expect(liftAt(0)).toEqual({ rise: 0, swing: 0 });
    expect(liftAt(LIFT.over).rise).toBeCloseTo(LIFT.rise, 6);
    expect(liftAt(LIFT.over * 2).rise).toBeCloseTo(LIFT.rise, 6);
    const peak = (a: number, b: number): number => {
      let m = 0;
      for (let t = a; t < b; t += 0.01) m = Math.max(m, Math.abs(liftAt(t).swing));
      return m;
    };
    expect(peak(0, 1.2)).toBeLessThanOrEqual(LIFT.swing);
    expect(peak(2, 3.2)).toBeLessThan(peak(0, 1.2));
  });
});
