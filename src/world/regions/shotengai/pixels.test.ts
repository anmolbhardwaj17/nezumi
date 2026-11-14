import { describe, expect, it } from 'vitest';
import { linearAverage, RAMEN_GLOW_ATLAS, ramenGlowAtlas, ramenGlowPictures } from './pixels';

describe('ramen glow atlas (P7-247)', () => {
  it('holds the dining room as it was and the shoji paper at 0.34 / 0.5 of its light', () => {
    const pics = ramenGlowPictures();
    const atlas = ramenGlowAtlas(pics);
    const A = RAMEN_GLOW_ATLAS;
    const cut = (r: { x: number; y: number; w: number; h: number }): Uint8Array => {
      const out = new Uint8Array(r.w * r.h * 4);
      for (let y = 0; y < r.h; y++) out.set(atlas.subarray(((r.y + y) * A.w + r.x) * 4, ((r.y + y) * A.w + r.x + r.w) * 4), y * r.w * 4);
      return out;
    };
    expect(Array.from(cut(A.dining))).toEqual(Array.from(pics.dining));
    const k = A.shojiLevel / A.level;
    A.shoji.forEach((r, i) => {
      const was = linearAverage(pics.shoji[i === 0 ? 0 : 1]);
      const now = linearAverage(cut(r));
      for (let c = 0; c < 3; c++) expect(now[c]).toBeCloseTo((was[c] ?? 0) * k, 2);
    });
  });
});
