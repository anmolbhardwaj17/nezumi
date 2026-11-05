import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { GLINT, newGlint, stepGlint } from './cheeseGlint';

const CHEESE: Vec3Tuple = [0, 0, 0];
const at = (d: number): Vec3Tuple => [d, 0, 0];

describe('cheese glint rule (P6-006)', () => {
  it('stays off at 4 m and casts no ray there', () => {
    const s = newGlint();
    let rays = 0;
    stepGlint(s, at(4), CHEESE, 0.1, true, () => (rays++, true));
    expect(s).toMatchObject({ on: false, clear: false, amount: 0 });
    expect(rays).toBe(0);
  });
  it('comes on within 3 m in a clear line and fades in', () => {
    const s = newGlint();
    stepGlint(s, at(2.5), CHEESE, 0.1, true, () => true);
    expect(s.on).toBe(true);
    expect(s.amount).toBeCloseTo(0.1 / GLINT.fadeIn);
    for (let i = 0; i < 5; i++) stepGlint(s, at(2.5), CHEESE, 0.1, false, () => false);
    expect(s.amount).toBe(1);
  });
  it('stays off behind a wall, and fades when the line closes on the next check', () => {
    const s = newGlint();
    stepGlint(s, at(2.5), CHEESE, 0.1, true, () => false);
    expect(s).toMatchObject({ on: false, amount: 0 });
    for (let i = 0; i < 5; i++) stepGlint(s, at(2.5), CHEESE, 0.1, true, () => true);
    stepGlint(s, at(2.5), CHEESE, 0.1, true, () => false);
    expect(s.on).toBe(false);
    expect(s.amount).toBeLessThan(1);
  });
  it('casts the line from the eyes to just over the wedge', () => {
    let line: [Vec3Tuple, Vec3Tuple] | null = null;
    stepGlint(newGlint(), [1, 2, 3], [1, 2, 4], 0.1, true, (a, b) => ((line = [a, b]), true));
    expect(line).toEqual([[1, 2 + GLINT.eye, 3], [1, 2 + GLINT.aim, 4]]);
  });
});
