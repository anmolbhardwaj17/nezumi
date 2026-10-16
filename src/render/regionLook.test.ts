import { describe, expect, it } from 'vitest';
import { applyRegionLook, indoorLook, resolveLook, type RegionLook } from './look';
import { ambientFromLook } from '../systems/light';
import { DEN_LOOK } from '../world/regions/den/index';

const TWEAK: RegionLook = { envScale: 0.4, hemiGround: 0x2a1a12, fogColor: 0x1a1209, fogScale: 2, bloomScale: 0.8, fillScale: 1.2, vignette: 0.7, fillReach: 1.4 };

describe('P2B-019 region look (render only)', () => {
  it('changes only render numbers, never what the light gem reads', () => {
    for (const weather of ['clear', 'rain'] as const) {
      const base = indoorLook(resolveLook({ time: 'night', weather, era: 'present' }));
      const out = applyRegionLook(base, TWEAK);
      expect(ambientFromLook(out)).toBe(ambientFromLook(base));
      for (const k of ['hemiSky', 'hemiIntensity', 'keyColor', 'keyIntensity', 'practicals', 'exposure'] as const) expect(out.lighting[k]).toBe(base.lighting[k]);
      expect(out.lighting.envIntensity).toBeCloseTo(base.lighting.envIntensity * 0.4, 9);
      expect(out.lighting.fogDensity).toBeCloseTo(base.lighting.fogDensity * 2, 9);
      expect(out.lighting.vignette).toBe(0.7);
      // Attempt 2: the follow fill's reach (its point light distance) is a render aid too.
      expect(base.lighting.fillDistance).toBeUndefined();
      expect(out.lighting.fillDistance).toBe(1.4);
    }
  });

  it('leaves day and the flashback alone, and an empty tweak is the identity', () => {
    const day = resolveLook({ time: 'day', weather: 'clear', era: 'present' });
    expect(applyRegionLook(day, TWEAK)).toBe(day);
    const past = resolveLook({ time: 'night', weather: 'clear', era: 'past' });
    expect(applyRegionLook(past, TWEAK)).toBe(past);
    const night = resolveLook({ time: 'night', weather: 'clear', era: 'present' });
    expect(applyRegionLook(night, {}).lighting).toEqual(night.lighting);
  });

  it('the den look stays inside sane render ranges', () => {
    expect(DEN_LOOK.aoScale).toBeGreaterThanOrEqual(1);
    expect(DEN_LOOK.aoScale).toBeLessThanOrEqual(2);
    expect(DEN_LOOK.look.vignette).toBeLessThanOrEqual(0.75);
    // The follow fill must still reach the rat (0.35 m from it) and the floor round it, and the exposure stays a nudge.
    expect(DEN_LOOK.look.fillReach).toBeGreaterThanOrEqual(1);
    expect(DEN_LOOK.exposureBoost).toBeLessThanOrEqual(2.5);
  });
});
