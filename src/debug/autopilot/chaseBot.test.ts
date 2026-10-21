import { describe, expect, it } from 'vitest';
import { chaseStart, chaseTick, type ChasePoint } from './chaseBot';

const pt = (x: number, z: number, move?: ChasePoint['move'], y = 0): ChasePoint => ({ at: [x, y, z], ...(move ? { move } : {}) });

describe('chase bot (P3-035)', () => {
  // An L: north 4 m, then east 4 m, then a hop onto a 0.2 m step.
  const route = [pt(0, 0), pt(0, 4), pt(4, 4), pt(4.6, 4, 'hop', 0.2)];

  it('starts at the end of the nearest stretch he already ran (never one further on behind a wall)', () => {
    expect(chaseStart(route, [0.2, 0, 2])).toBe(1);
    expect(chaseStart(route, [2, 0, 4.2])).toBe(2);
    // Nearest is the east stretch, but the thief has only run 1 m of his way: the first stretch it is.
    expect(chaseStart(route, [2, 0, 4.2], 1)).toBe(1);
  });

  it('sprints along a stretch, eases round a sharp corner, passes points within reach', () => {
    const far = chaseTick(route, [0, 0, 1], 1, true);
    expect(far).toMatchObject({ i: 1, sprint: true, k: 1, jump: false });
    expect(far.target).toEqual([0, 4]);
    const corner = chaseTick(route, [0, 0, 3.4], 1, true);
    expect(corner.sprint).toBe(false);
    expect(corner.k).toBeLessThan(1);
    expect(chaseTick(route, [0, 0, 3.8], 1, true).i).toBe(2);
  });

  it('jumps onto a hop point from the floor in front of it, and only passes it once up on it', () => {
    const t = chaseTick(route, [4.3, 0, 4], 2, true);
    expect(t.i).toBe(3);
    expect(t.jump).toBe(true);
    expect(chaseTick(route, [4.5, 0, 4], 3, true).i).toBe(3);
    expect(chaseTick(route, [4.3, 0, 4], 3, false).jump).toBe(false);
  });
});
