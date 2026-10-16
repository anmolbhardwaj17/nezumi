import { describe, expect, it } from 'vitest';
import { LENS_MAX, lensDropsAt, lensWeatherOn } from './lensDrops';

describe('P2B-025 lens drops', () => {
  it('only in heavy rain and storm with rain falling on the camera (none indoors)', () => {
    expect(lensWeatherOn('heavy_rain', 1)).toBe(true);
    expect(lensWeatherOn('storm', 1)).toBe(true);
    expect(lensWeatherOn('rain', 0.6)).toBe(false);
    expect(lensWeatherOn('clear', 0)).toBe(false);
    expect(lensWeatherOn('heavy_rain', 0)).toBe(false);
  });

  it('drops sit at the screen edges, form, slide down and fade; deterministic and capped', () => {
    let seen = 0;
    let slid = 0;
    for (let t = 0; t < 60; t += 0.1) {
      const ds = lensDropsAt(t, 8);
      expect(ds.length).toBeLessThanOrEqual(8);
      expect(lensDropsAt(t, 8)).toEqual(ds);
      for (const d of ds) {
        seen++;
        const edge = d.x < 0.18 || d.x > 0.82 || d.y + d.trail > 0.82;
        expect(edge).toBe(true);
        expect(d.r).toBeGreaterThan(0);
        expect(d.r).toBeLessThan(0.037);
        expect(d.a).toBeGreaterThan(0);
        expect(d.a).toBeLessThanOrEqual(1);
        if (d.trail > 0.02) slid++;
      }
    }
    expect(seen).toBeGreaterThan(200);
    expect(slid).toBeGreaterThan(20);
    expect(lensDropsAt(5, 0)).toHaveLength(0);
    expect(lensDropsAt(5, 99).length).toBeLessThanOrEqual(LENS_MAX);
  });
});
