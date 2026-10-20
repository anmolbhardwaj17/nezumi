import { describe, expect, it } from 'vitest';
import { RatGrid, type CellSampler } from './ratGrid';

const RULES = { step: 0.035, hopUp: 0.25, drop: 1.0, squeeze: false };

/** A 4 x 4 m room: a wall along z 1 (x -2 to 2) with a squeeze slot at x 0, a 0.2 m step east, a 0.4 m box west. */
const room: CellSampler = (x, z) => {
  if (Math.abs(z - 1) < 0.1) return { h: 0.5, room: false };
  if (x > 1.2 && z < 0.8) return { h: 0.2, room: true };
  if (x < -1.0 && x > -1.6 && z < 0 && z > -0.6) return { h: 0.4, room: true };
  return { h: 0, room: true };
};
const spec = { min: [-2, -2] as [number, number], max: [2, 2] as [number, number], cell: 0.05 };
const gap = { id: 'slot', a: [0, 0, 0.86] as [number, number, number], b: [0, 0, 1.14] as [number, number, number], height: 0.09, width: 0.12 };

describe('RatGrid (P3-014 rat nav grid)', () => {
  it('finds a path across open floor and around a box it cannot hop onto', () => {
    const g = RatGrid.fromSampler(spec, room);
    const p = g.findPath([-1.9, 0, -0.3], [-0.5, 0, -0.3], RULES);
    expect(p.found).toBe(true);
    // Every point on the floor (the 0.4 m box top is never stepped on).
    expect(p.points.every((q) => q[1] === 0)).toBe(true);
  });

  it('hops up 0.2 m and drops down again (the Dobu-kai move set)', () => {
    const g = RatGrid.fromSampler(spec, room);
    const up = g.findPath([0.5, 0, -1], [1.6, 0.2, -1], RULES);
    expect(up.found).toBe(true);
    expect(up.points[up.points.length - 1]?.[1]).toBeCloseTo(0.2, 5);
    expect(g.findPath([1.6, 0.2, -1], [0.5, 0, -1], RULES).found).toBe(true);
    // A rat that may not hop that high cannot get up.
    expect(g.findPath([0.5, 0, -1], [1.6, 0.2, -1], { ...RULES, hopUp: 0.15 }).found).toBe(false);
  });

  it('a wall with only a squeeze slot: no path for a big rat; with squeezes allowed the path names the gap and its near mouth', () => {
    const g = RatGrid.fromSampler(spec, room, [gap]);
    const from: [number, number, number] = [0, 0, -0.5];
    const to: [number, number, number] = [0, 0, 1.6];
    expect(g.findPath(from, to, RULES).found).toBe(false);
    const sq = g.findPath(from, to, { ...RULES, squeeze: true });
    expect(sq.found).toBe(true);
    expect(sq.squeeze).toBe('slot');
    expect(sq.mouth).not.toBeNull();
    expect(sq.mouth?.[2] ?? 9).toBeLessThan(1);
    expect(g.info().squeezes).toEqual(['slot']);
  });

  it('a straight line is clear over open floor and not through the wall or up a step', () => {
    const g = RatGrid.fromSampler(spec, room);
    expect(g.lineClear([-1.5, 0, -1.5], [0.8, 0, -1.5], 0.035)).toBe(true);
    expect(g.lineClear([0, 0, 0.5], [0, 0, 1.5], 0.035)).toBe(false);
    expect(g.lineClear([0.8, 0, -1], [1.6, 0.2, -1], 0.035)).toBe(false);
    expect(g.walkable(0, 1)).toBe(false);
    expect(g.walkable(0, 0)).toBe(true);
    expect(g.heightAt(1.6, -1)).toBeCloseTo(0.2, 5);
  });

  it('P3-015 components: a part only a squeeze gap or a too high step joins is not connected, and its search fails at once', () => {
    const g = RatGrid.fromSampler(spec, room, [gap]);
    const from: [number, number, number] = [0, 0, -0.5];
    const beyond: [number, number, number] = [0, 0, 1.6];
    expect(g.connected(from, [1.0, 0, -1.5], RULES)).toBe(true);
    expect(g.connected(from, beyond, RULES)).toBe(false);
    expect(g.connected(from, beyond, { ...RULES, squeeze: true })).toBe(true);
    // The 0.4 m box top: no hop reaches it (and no drop leaves it on this rule set's terms: a drop is allowed, so it joins).
    expect(g.connected(from, [-1.3, 0.4, -0.3], { ...RULES, drop: 0.2 })).toBe(false);
    // The search between the two parts fails (answered from the labels, no sweep of the grid).
    expect(g.findPath(from, beyond, RULES).found).toBe(false);
  });
});
