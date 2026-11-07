import { describe, expect, it } from 'vitest';
import { GAP, ROOF } from './layout';
import { SPRAY, SPRAY_RUNS, sprayAt, spraysIn } from './spray';

describe('the spray off the parapets (P6-032)', () => {
  it('a burst is a pure function of its cell, on the parapet, about one a cell', () => {
    expect(sprayAt(7)).toEqual(sprayAt(7));
    for (let n = 0; n < 200; n++) {
      const s = sprayAt(n);
      expect(s.t).toBeGreaterThanOrEqual(n * SPRAY.cell);
      expect(s.t).toBeLessThan((n + 1) * SPRAY.cell);
      expect(s.x).toBeGreaterThanOrEqual(ROOF.x0);
      expect(s.x).toBeLessThanOrEqual(ROOF.x1);
      expect(s.z).toBeGreaterThanOrEqual(ROOF.z0);
      expect(s.z).toBeLessThanOrEqual(ROOF.z1);
    }
  });

  it('windows that meet see every burst once, whatever the frame time', () => {
    const seen = new Set<number>();
    for (let t = 0; t < 30; t += 1 / 37) for (const s of spraysIn(t, t + 1 / 37)) {
      expect(seen.has(s.n)).toBe(false);
      seen.add(s.n);
    }
    expect(seen.size).toBeGreaterThanOrEqual(Math.floor(29 / SPRAY.cell));
  });

  it('no run crosses the gap in the east parapet', () => {
    for (const [x0, z0, x1, z1] of SPRAY_RUNS) {
      if (x0 < ROOF.x1 - 1 || x1 < ROOF.x1 - 1) continue;
      expect(z1 <= GAP.z0 || z0 >= GAP.z1).toBe(true);
    }
  });
});
