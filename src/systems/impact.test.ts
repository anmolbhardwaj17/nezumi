import { describe, expect, it } from 'vitest';
import { IMPACT, ImpactTracker } from './impact';

const DT = 1 / 60;

/** Runs a velocity script (one entry per step) and returns the largest loss seen. */
const peakLoss = (steps: Array<[number, number, number]>): number => {
  const t = new ImpactTracker();
  let peak = 0;
  for (const [x, y, z] of steps) peak = Math.max(peak, t.push({ x, y, z }));
  return peak;
};

describe('impact detection', () => {
  it('a fall onto the floor is a knock', () => {
    expect(peakLoss([[0, 0, 0], [0, -1.0, 0], [0, -1.5, 0], [0, -0.1, 0]])).toBeGreaterThan(IMPACT.delta);
  });

  it('a fall with a big sideways speed is still a knock (the P2-038 can: 1.5 m/s sideways, 1.4 m/s down)', () => {
    // The old test looked at the length of the velocity: 2.05 m/s before, 1.45 after, a loss of 0.6.
    const before = Math.hypot(1.5, 1.4);
    const after = Math.hypot(1.45, 0.1);
    expect(before - after).toBeLessThan(IMPACT.delta);
    expect(peakLoss([[1.5, 0, 0], [1.5, -0.8, 0], [1.5, -1.4, 0], [1.45, -0.1, 0]])).toBeGreaterThan(IMPACT.delta);
  });

  it('a landing the solver spreads over two steps is still a knock', () => {
    expect(peakLoss([[0, -1.4, 0], [0, -0.7, 0.1], [0, -0.05, 0.1]])).toBeGreaterThan(IMPACT.delta);
  });

  it('a hit against a wall is a knock', () => {
    expect(peakLoss([[0, 0, 1.6], [0, 0, 1.6], [0, 0, 0.1]])).toBeGreaterThan(IMPACT.delta);
  });

  it('gentle nudges make no knock: a shove from rest, a slide slowed by friction, a small hop', () => {
    // Pushed from rest: the speed only goes up.
    expect(peakLoss([[0, 0, 0], [0, 0, 1.2], [0, 0, 1.2]])).toBe(0);
    // Sliding at 1.2 m/s with friction 0.7 g: about 0.11 m/s lost per step, 0.34 over the three step window.
    const slide: Array<[number, number, number]> = [];
    for (let i = 0; i < 60; i++) slide.push([0, 0, Math.max(0, 1.2 - 6.9 * DT * i)]);
    expect(peakLoss(slide)).toBeLessThan(IMPACT.delta);
    // A rat nudging the can: 0.4 m/s, then it rolls to a stop.
    const nudge: Array<[number, number, number]> = [];
    for (let i = 0; i < 40; i++) nudge.push([Math.max(0, 0.4 - 3 * DT * i), 0, 0]);
    expect(peakLoss(nudge)).toBeLessThan(0.3);
    // A 1 cm drop (0.45 m/s down) is a tap, not a knock.
    expect(peakLoss([[0, 0, 0], [0, -0.45, 0], [0, 0, 0]])).toBeLessThan(IMPACT.delta);
  });

  it('a long fall is measured against the fastest recent step, not the one before the last', () => {
    const t = new ImpactTracker();
    for (const vy of [0, -0.3, -0.8, -1.3, -1.5]) t.push({ x: 0, y: vy, z: 0 });
    expect(t.push({ x: 0, y: -0.2, z: 0 })).toBeCloseTo(1.3, 5);
  });

  it('reset forgets the history', () => {
    const t = new ImpactTracker();
    t.push({ x: 0, y: -2, z: 0 });
    t.reset();
    expect(t.push({ x: 0, y: 0, z: 0 })).toBe(0);
  });
});
