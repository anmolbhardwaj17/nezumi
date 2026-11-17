import { describe, expect, it } from 'vitest';
import { DRAIN_A, DRAIN_B, floorPieces, HALVES, SG, type FloorRect } from './layout';

const area = (r: FloorRect): number => (r.x1 - r.x0) * (r.z1 - r.z0);
const overlap = (a: FloorRect, b: FloorRect): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0));

describe('shotengai floor pieces (P7-309)', () => {
  for (const [id, h] of Object.entries(HALVES)) {
    it(`${id}: tiles the half exactly, one small piece per drain`, () => {
      const drains = [DRAIN_A, DRAIN_B].filter((d) => d.x >= h.x0 && d.x < h.x1);
      const pieces = floorPieces(h.x0, h.x1, -SG.wall, SG.wall, drains, 0.8);
      const total = pieces.reduce((s, r) => s + area(r), 0);
      expect(total).toBeCloseTo((h.x1 - h.x0) * 2 * SG.wall, 6);
      for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) expect(overlap(pieces[i]!, pieces[j]!)).toBe(0);
      for (const d of drains) {
        const holders = pieces.filter((r) => d.x > r.x0 && d.x < r.x1 && d.z > r.z0 && d.z < r.z1);
        expect(holders.length).toBe(1);
        // The piece holding the hole is small, so its triangulation has no long slivers.
        expect(Math.max(holders[0]!.x1 - holders[0]!.x0, holders[0]!.z1 - holders[0]!.z0)).toBeLessThanOrEqual(1.6 + 1e-9);
      }
    });
  }
  it('no drains: the one rectangle', () => {
    expect(floorPieces(0, 20, -4.2, 4.2, [], 0.8)).toEqual([{ x0: 0, x1: 20, z0: -4.2, z1: 4.2 }]);
  });
});
