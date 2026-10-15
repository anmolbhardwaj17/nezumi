import { describe, expect, it } from 'vitest';
import { AO_PARAMS, aoKeep, aoTargetBytes, aoTargetSize } from './ao';
import { QUALITY_PRESETS, aoModeFor, effectivePixelRatio, isAoMode, readAoOverride } from './quality';

describe('P2B-005 screen space AO presets', () => {
  it('Low builds none, Medium and High run it at half resolution (TECH Lighting standard), no preset uses full', () => {
    const { low, medium, high } = QUALITY_PRESETS;
    expect(low.ao).toBe('off');
    expect(aoModeFor(low)).toBe('off');
    expect(medium.ao).toBe('half');
    expect(high.ao).toBe('half');
    expect(Object.values(QUALITY_PRESETS).some((p) => p.ao === 'full')).toBe(false);
    expect(isAoMode('full')).toBe(true);
    for (const p of [medium, high]) expect(p.aoIntensity).toBeGreaterThan(0);
  });

  it('?ao= overrides the preset, but never builds AO without the post stack (Low stays off)', () => {
    expect(readAoOverride('?ao=off')).toBe('off');
    expect(readAoOverride('?quality=high&ao=full')).toBe('full');
    expect(readAoOverride('?ao=ultra')).toBeNull();
    expect(readAoOverride('')).toBeNull();
    expect(aoModeFor(QUALITY_PRESETS.medium, 'off')).toBe('off');
    expect(aoModeFor(QUALITY_PRESETS.high, 'full')).toBe('full');
    expect(aoModeFor(QUALITY_PRESETS.low, 'half')).toBe('off');
  });

  it('sizes the targets from the drawing buffer', () => {
    expect(aoTargetSize(1920, 1080, 'half')).toEqual({ w: 960, h: 540 });
    expect(aoTargetSize(1921, 1081, 'half')).toEqual({ w: 960, h: 540 });
    expect(aoTargetSize(1920, 1080, 'full')).toEqual({ w: 1920, h: 1080 });
    expect(aoTargetSize(1920, 1080, 'off')).toEqual({ w: 0, h: 0 });
    expect(aoTargetSize(1, 1, 'half')).toEqual({ w: 1, h: 1 });
    expect(aoTargetBytes(1920, 1080, 'off')).toBe(0);
  });

  it('fits in the memory the 8 bit sRGB output buffer frees, at DPR 2 on Medium and High (TECH memory caps 15 / 26 MB)', () => {
    for (const [p, capMB] of [[QUALITY_PRESETS.medium, 15], [QUALITY_PRESETS.high, 26]] as const) {
      const r = effectivePixelRatio(2, p, 1280, 720);
      const w = Math.floor(1280 * r);
      const h = Math.floor(720 * r);
      const ao = aoTargetBytes(w, h, p.ao);
      // RGBA16F (8 bytes a pixel) to SRGB8_ALPHA8 (4): what PostStack frees when it builds the AO.
      const freed = w * h * 4;
      expect(ao).toBeLessThanOrEqual(freed);
      expect(ao / 1e6).toBeLessThan(capMB);
    }
  });

  it('works at rat scale: a radius in centimetres, a depth range of a couple of centimetres', () => {
    expect(AO_PARAMS.radius).toBeGreaterThanOrEqual(0.05);
    expect(AO_PARAMS.radius).toBeLessThanOrEqual(0.15);
    // N8AO occludes only within radius x falloff x 0.2 of depth: well under the rat's 6 cm body height, so no ring.
    expect(AO_PARAMS.radius * AO_PARAMS.falloff * 0.2).toBeLessThan(0.02);
  });

  it('the luminance guard keeps all the AO on dim surfaces and none on emissives', () => {
    expect(aoKeep(0)).toBe(1);
    expect(aoKeep(AO_PARAMS.spareFrom)).toBe(1);
    expect(aoKeep(AO_PARAMS.spareTo)).toBe(0);
    expect(aoKeep(2.5)).toBe(0);
    const mid = aoKeep((AO_PARAMS.spareFrom + AO_PARAMS.spareTo) / 2);
    expect(mid).toBeCloseTo(0.5, 5);
    for (let l = 0; l < 1.2; l += 0.05) expect(aoKeep(l + 0.05)).toBeLessThanOrEqual(aoKeep(l));
  });
});
