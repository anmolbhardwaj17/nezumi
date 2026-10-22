import { describe, expect, it } from 'vitest';
import { CROWD, CROWD_LOOKS, kickRule, laneLength, lanePoint, planCrowd, type CrowdLane } from './crowd';

const north: CrowdLane = { id: 'east_n', points: [[5, 0.14, 8], [5, 0.14, 40]] };
const south: CrowdLane = { id: 'east_s', points: [[5.6, 0.14, 40], [5.6, 0.14, 8]] };

describe('crowd lanes', () => {
  it('measures and walks a lane', () => {
    expect(laneLength(north)).toBeCloseTo(32, 6);
    const p = lanePoint(north, 10);
    expect(p.pos).toEqual([5, 0.14, 18]);
    expect(p.yaw).toBeCloseTo(0, 6);
    expect(lanePoint(south, 2).yaw).toBeCloseTo(Math.PI, 6);
    // Clamped at the end.
    expect(lanePoint(north, 99).pos[2]).toBeCloseTo(40, 6);
    const bent: CrowdLane = { id: 'b', points: [[0, 0, 0], [0, 0, 2], [3, 0, 2]] };
    expect(laneLength(bent)).toBeCloseTo(5, 6);
    expect(lanePoint(bent, 3).pos).toEqual([1, 0, 2]);
    expect(lanePoint(bent, 3).yaw).toBeCloseTo(Math.PI / 2, 6);
  });

  it('deals 4 to 8 walkers round the lanes, both ways, spread out, 1.2 to 1.5 m/s, three looks', () => {
    const plan = planCrowd([north, south], 6, 'lab');
    expect(plan).toHaveLength(6);
    expect(plan.filter((w) => w.lane === 'east_n')).toHaveLength(3);
    expect(plan.filter((w) => w.lane === 'east_s')).toHaveLength(3);
    for (const w of plan) {
      expect(w.speed).toBeGreaterThanOrEqual(CROWD.speed.min);
      expect(w.speed).toBeLessThanOrEqual(CROWD.speed.max);
      expect(w.s).toBeGreaterThanOrEqual(0);
      expect(w.s).toBeLessThan(32);
    }
    expect(new Set(plan.map((w) => w.look))).toEqual(new Set(CROWD_LOOKS));
    for (const id of ['east_n', 'east_s']) {
      const s = plan.filter((w) => w.lane === id).map((w) => w.s).sort((a, b) => a - b);
      for (let i = 1; i < s.length; i++) expect(s[i]! - s[i - 1]!).toBeGreaterThanOrEqual(CROWD.gap - 1e-9);
    }
    // Clamped to 4..8, and the same plan for the same seed.
    expect(planCrowd([north, south], 2, 'lab')).toHaveLength(4);
    expect(planCrowd([north, south], 12, 'lab')).toHaveLength(8);
    expect(planCrowd([north, south], 6, 'lab')).toEqual(plan);
    expect(planCrowd([north, south], 6, 'other').map((w) => w.speed)).not.toEqual(plan.map((w) => w.speed));
    expect(planCrowd([], 6, 'lab')).toEqual([]);
  });
});

describe('the kick rule', () => {
  const walker = { pos: [0, 0, 0] as [number, number, number], yaw: 0 }; // facing +z, his right is -x
  const rat = (x: number, z: number, vel: [number, number] = [0, 0], y = 0) => ({ pos: [x, y, z] as [number, number, number], vel, open: true });

  it('kicks a still rat in his footpath to the side away from his line', () => {
    expect(kickRule(walker, rat(0.1, 0.3))).toEqual([1, 0]); // left of his line: out to his left (+x)
    const r = kickRule(walker, rat(-0.1, 0.3));
    expect(r?.[0]).toBeCloseTo(-1, 9); // right of it: out to his right
    expect(r?.[1]).toBeCloseTo(0, 9);
    // Dead on his line: to his right.
    expect(kickRule(walker, rat(0, 0.2))?.[0]).toBeCloseTo(-1, 9);
  });
  it('leaves a rat outside the footpath, above it, or hidden', () => {
    expect(kickRule(walker, rat(0.3, 0.3))).toBeNull(); // beside him
    expect(kickRule(walker, rat(0, 0.7))).toBeNull(); // not the next step yet
    expect(kickRule(walker, rat(0, -0.3))).toBeNull(); // behind him
    expect(kickRule(walker, rat(0, 0.3, [0, 0], 0.3))).toBeNull(); // up on a ledge
    expect(kickRule(walker, { ...rat(0, 0.3), open: false })).toBeNull(); // hidden or squeezed
  });
  it('a rat moving out of his path is not kicked; one moving along it or back in is', () => {
    expect(kickRule(walker, rat(0.1, 0.3, [0.5, 0]))).toBeNull(); // out to his left at 0.5 m/s
    expect(kickRule(walker, rat(0.1, 0.3, [0, 1.0]))).toEqual([1, 0]); // walking ahead along his line
    expect(kickRule(walker, rat(0.1, 0.3, [-0.5, 0]))).toEqual([1, 0]); // stepping into his line
  });
  it('turns with his heading', () => {
    const east = { pos: [0, 0, 0] as [number, number, number], yaw: Math.PI / 2 }; // facing +x, his right is +z
    const r = kickRule(east, rat(0.3, -0.1));
    expect(r?.[0]).toBeCloseTo(0, 9);
    expect(r?.[1]).toBeCloseTo(-1, 9); // the rat is on his left (-z): kicked to -z
    expect(kickRule(east, rat(0.3, 0.1))?.[1]).toBeCloseTo(1, 9);
  });
});
