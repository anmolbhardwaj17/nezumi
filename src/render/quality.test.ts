import { describe, expect, it } from 'vitest';
import { PARTICLE_CAPS, QUALITY_PRESETS } from './quality';

describe('P2B-025 particle caps per preset', () => {
  it('every cap is a whole number that grows Low to Medium to High', () => {
    for (const k of PARTICLE_CAPS) {
      const [l, m, h] = (['low', 'medium', 'high'] as const).map((q) => QUALITY_PRESETS[q][k]);
      for (const v of [l, m, h]) expect(Number.isInteger(v) && (v as number) >= 0).toBe(true);
      expect(l).toBeLessThanOrEqual(m as number);
      expect(m).toBeLessThanOrEqual(h as number);
    }
  });

  it('Low is at most 30 percent of High for every particle cap', () => {
    for (const k of PARTICLE_CAPS) expect(QUALITY_PRESETS.low[k]).toBeLessThanOrEqual(0.3 * QUALITY_PRESETS.high[k]);
  });

  it('Low draws no lens drops (its lean post stack has none); Medium and High do, within the effect', () => {
    expect(QUALITY_PRESETS.low.lensDrops).toBe(0);
    expect(QUALITY_PRESETS.low.post && QUALITY_PRESETS.low.postLean).toBe(true);
    expect(QUALITY_PRESETS.medium.lensDrops).toBeGreaterThan(0);
    expect(QUALITY_PRESETS.high.lensDrops).toBeLessThanOrEqual(8);
  });
});
