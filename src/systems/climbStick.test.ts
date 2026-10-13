import { describe, expect, it } from 'vitest';
import { climbStickAxes, climbStickLatch } from './climb';

describe('climb stick latch (P2-171)', () => {
  it('keeps the plain stick for a grab pushed forward (camera facing the surface)', () => {
    const l = climbStickLatch({ x: 0.1, y: 0.95 });
    expect(l).toEqual([0, 1]);
    expect(climbStickAxes({ x: 0.3, y: 0.7 }, l)).toEqual({ up: 0.7, side: 0.3 });
    // A diagonal grab with as much forward as side is still forward.
    expect(climbStickLatch({ x: 0.7, y: 0.7 })).toEqual([0, 1]);
  });

  it('a grab pushed left (camera side on) climbs with left, and its right is the stick pushed forward', () => {
    const l = climbStickLatch({ x: -1, y: 0.2 });
    expect(l).toEqual([-1, 0]);
    const held = climbStickAxes({ x: -1, y: 0 }, l);
    expect(held.up).toBeCloseTo(1, 9);
    expect(held.side).toBeCloseTo(0, 9);
    expect(climbStickAxes({ x: 1, y: 0 }, l).up).toBeCloseTo(-1, 9);
    expect(climbStickAxes({ x: 0, y: 1 }, l).side).toBeCloseTo(1, 9);
  });

  it('right and back grabs, and a released stick falls back to forward', () => {
    expect(climbStickLatch({ x: 0.8, y: -0.1 })).toEqual([1, 0]);
    expect(climbStickLatch({ x: 0.1, y: -0.9 })).toEqual([0, -1]);
    expect(climbStickAxes({ x: 0, y: -1 }, [0, -1]).up).toBeCloseTo(1, 9);
    expect(climbStickLatch({ x: 0.05, y: 0.1 })).toEqual([0, 1]);
  });
});
