import { describe, expect, it } from 'vitest';
import { HALL_PIC, HALL_REGIONS, hallCrop, makeHallPicture } from './hallPicture';

describe('pachinko hall picture (P7-256)', () => {
  it('crops each region from its left and bottom edge, scaled by the plane size', () => {
    for (const k of Object.keys(HALL_REGIONS) as Array<keyof typeof HALL_REGIONS>) {
      const R = HALL_REGIONS[k];
      const [u0, du, v0, v1] = hallCrop(k);
      expect(u0 * HALL_PIC.w).toBeCloseTo(R.x + 0.5);
      expect((u0 + du) * HALL_PIC.w).toBeCloseTo(R.x + R.w - 0.5);
      expect((1 - v0) * HALL_PIC.h).toBeCloseTo(R.y + R.h - 0.5);
      expect((1 - v1) * HALL_PIC.h).toBeCloseTo(R.y + 0.5);
      const half = hallCrop(k, R.mw / 2);
      expect(half[1]).toBeCloseTo(du / 2, 3);
    }
  });
  it('builds a texture without a DOM (the old pixel picture stands in)', () => {
    const t = makeHallPicture();
    expect(t.name).toBe('sg_pachinko_hall');
    t.dispose();
  });
});
