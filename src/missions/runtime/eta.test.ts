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
  it('keeps the pace through a short pause (a ledge mount), then forgets it (attempt 2)', () => {
    const e = new GoalEta();
    for (let i = 0; i <= 60; i++) e.update(2 - i / 120, i / 60); // 0.5 m/s, gap 1.5 m at 1 s
    for (let i = 1; i <= 60; i++) e.update(1.5, 1 + i / 60); // paused for 1 s
    expect(e.seconds()).toBe(Infinity); // the pace now: standing still
    expect(e.soon()).toBeGreaterThan(2);
    expect(e.soon()).toBeLessThan(4); // about 1.5 m at 0.5 m/s, not Infinity
    for (let i = 1; i <= 240; i++) e.update(1.5, 2 + i / 60); // 4 s more: a player who stopped to look around
    expect(e.soon()).toBe(Infinity);
  });
});
