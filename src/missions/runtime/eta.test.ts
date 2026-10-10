import { describe, expect, it } from 'vitest';
import { GoalEta } from './eta';

describe('GoalEta (P2-129)', () => {
  it('predicts the arrival from the closing speed', () => {
    const e = new GoalEta();
    expect(e.seconds()).toBe(Infinity);
    for (let i = 0; i <= 60; i++) e.update(3 - i / 60, i / 60); // 1 m/s toward the goal
    expect(e.seconds()).toBeCloseTo(2, 1);
  });
  it('is Infinity when standing still or moving away, 0 at the goal, and resets on a jump or no goal', () => {
    const e = new GoalEta();
    for (let i = 0; i <= 30; i++) e.update(2, i / 60);
    expect(e.seconds()).toBe(Infinity);
    for (let i = 0; i <= 30; i++) e.update(2 + i / 60, 0.5 + i / 60);
    expect(e.seconds()).toBe(Infinity);
    e.update(0, 2);
    expect(e.seconds()).toBe(0);
    e.update(null, 2.1);
    expect(e.seconds()).toBe(Infinity);
  });
});
