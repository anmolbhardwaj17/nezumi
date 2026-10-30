import { describe, expect, it } from 'vitest';
import { applyRegionLook, indoorLook, regionLookFor, resolveLook, scaleAmbient, type RegionLook } from './look';
import { SHOTENGAI_LOOK } from '../world/regions/shotengai/index';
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
      // P3-025: the fill's factor under tunnel framing is a render aid too.
      expect(applyRegionLook(base, { tunnelFill: 0.5 }).lighting.tunnelFill).toBe(0.5);
      expect(base.lighting.tunnelFill).toBeUndefined();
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

  it('P4-026: a flashback takes only the past layer of its time (render numbers), never the base, time or weather layers', () => {
    const past = resolveLook({ time: 'day', weather: 'rain', era: 'past' });
    const out = applyRegionLook(past, { ...TWEAK, times: { day: { exposureScale: 0.5 } }, weathers: { rain: { vignette: 0.9 } }, past: { day: { exposureScale: 1.3, fillScale: 0.5 }, night: { exposureScale: 3 } } });
    expect(out.lighting.exposure).toBeCloseTo(past.lighting.exposure * 1.3, 9);
    expect(out.lighting.fillIntensity).toBeCloseTo(past.lighting.fillIntensity * 0.5, 9);
    expect(out.lighting.envIntensity).toBe(past.lighting.envIntensity);
    expect(out.lighting.vignette).toBe(past.lighting.vignette);
    expect(out.flashback).toBe(true);
    expect(ambientFromLook(out)).toBe(ambientFromLook(past));
    // The present never sees the past layer.
    const night = resolveLook({ time: 'night', weather: 'clear', era: 'present' });
    expect(applyRegionLook(night, { past: { night: { exposureScale: 3 } } }).lighting).toEqual(night.lighting);
  });

  it('P4-020: day takes only an explicit day layer (render numbers), never the base or a weather layer', () => {
    const day = resolveLook({ time: 'day', weather: 'clear', era: 'present' });
    const out = applyRegionLook(day, { ...TWEAK, times: { day: { fogScale: 0.5, exposureScale: 0.9 } }, weathers: { clear: { vignette: 0.9 } } });
    expect(out.lighting.fogDensity).toBeCloseTo(day.lighting.fogDensity * 0.5, 9);
    expect(out.lighting.exposure).toBeCloseTo(day.lighting.exposure * 0.9, 9);
    expect(out.lighting.envIntensity).toBe(day.lighting.envIntensity);
    expect(out.lighting.vignette).toBe(day.lighting.vignette);
    expect(ambientFromLook(out)).toBe(ambientFromLook(day));
  });

  it('the den look stays inside sane render ranges', () => {
    expect(DEN_LOOK.aoScale).toBeGreaterThanOrEqual(1);
    expect(DEN_LOOK.aoScale).toBeLessThanOrEqual(2);
    expect(DEN_LOOK.look.vignette).toBeLessThanOrEqual(0.75);
    // The follow fill must still reach the rat (0.35 m from it) and the floor round it, and the exposure stays a nudge.
    expect(DEN_LOOK.look.fillReach).toBeGreaterThanOrEqual(1);
    expect(DEN_LOOK.exposureBoost).toBeLessThanOrEqual(2.5);
  });

  it('P2B-021: time and weather layers lay over the base in that order, and never touch what the gem reads', () => {
    const r: RegionLook = { envScale: 0.7, fillReach: 2.6, times: { dawn: { envScale: 0.8, keyElevationDeg: 32, keyAzimuthDeg: 35, exposureScale: 1.2 } }, weathers: { heavy_rain: { fogScale: 1.3, envScale: 0.5 } } };
    expect(regionLookFor(r, { time: 'night', weather: 'clear' })).toEqual({ envScale: 0.7, fillReach: 2.6 });
    expect(regionLookFor(r, { time: 'dawn', weather: 'clear' })).toEqual({ envScale: 0.8, fillReach: 2.6, keyElevationDeg: 32, keyAzimuthDeg: 35, exposureScale: 1.2 });
    // The weather layer wins over the time layer.
    expect(regionLookFor(r, { time: 'dawn', weather: 'heavy_rain' }).envScale).toBe(0.5);
    for (const [time, weather] of [['night', 'rain'], ['night', 'heavy_rain'], ['dawn', 'clear'], ['night', 'clear']] as const) {
      const base = indoorLook(resolveLook({ time, weather, era: 'present' }));
      const out = applyRegionLook(base, SHOTENGAI_LOOK.look);
      expect(ambientFromLook(out)).toBe(ambientFromLook(base));
      for (const k of ['hemiSky', 'hemiIntensity', 'keyColor', 'keyIntensity', 'practicals'] as const) expect(out.lighting[k]).toBe(base.lighting[k]);
    }
    const dawn = applyRegionLook(indoorLook(resolveLook({ time: 'dawn', weather: 'clear', era: 'present' })), r);
    expect(dawn.lighting.keyElevationDeg).toBe(32);
    expect(dawn.lighting.keyAzimuthDeg).toBe(35);
    const dawnBase = indoorLook(resolveLook({ time: 'dawn', weather: 'clear', era: 'present' }));
    expect(dawn.lighting.exposure).toBeCloseTo(dawnBase.lighting.exposure * 1.2, 9);
  });

  it('P3-025: the region ambient scale is the one look number the gem reads, and only at night, dusk and dawn', () => {
    const night = indoorLook(resolveLook({ time: 'night', weather: 'clear', era: 'present' }));
    const dark = scaleAmbient(night, 0.6);
    expect(dark.lighting.hemiIntensity).toBeCloseTo(night.lighting.hemiIntensity * 0.6, 9);
    expect(ambientFromLook(dark)).toBeLessThan(ambientFromLook(night));
    for (const k of ['hemiSky', 'keyColor', 'keyIntensity', 'exposure', 'envIntensity'] as const) expect(dark.lighting[k]).toBe(night.lighting[k]);
    expect(scaleAmbient(night, undefined)).toBe(night);
    expect(scaleAmbient(night, 1)).toBe(night);
    const day = resolveLook({ time: 'day', weather: 'clear', era: 'present' });
    expect(scaleAmbient(day, 0.6)).toBe(day);
    const past = resolveLook({ time: 'night', weather: 'clear', era: 'past' });
    expect(scaleAmbient(past, 0.6)).toBe(past);
  });
  it('P5-008: a layer may set the wetness of the wet materials (render only): the gem and the lighting stay as they were', () => {
    const clear = indoorLook(resolveLook({ time: 'night', weather: 'clear', era: 'present' }));
    expect(clear.wetness).toBeCloseTo(0.35, 9);
    const r: RegionLook = { weathers: { clear: { wetness: 0.9 } } };
    const wet = applyRegionLook(clear, r);
    expect(wet.wetness).toBe(0.9);
    expect(wet.lighting).toEqual(clear.lighting);
    expect(ambientFromLook(wet)).toBe(ambientFromLook(clear));
    // Only the clear layer: a rainy night keeps the weather's own wetness.
    const rain = indoorLook(resolveLook({ time: 'night', weather: 'rain', era: 'present' }));
    expect(applyRegionLook(rain, r).wetness).toBe(rain.wetness);
    // Clamped to 0..1, and no layer leaves the weather's.
    expect(applyRegionLook(clear, { wetness: 3 }).wetness).toBe(1);
    expect(applyRegionLook(clear, {}).wetness).toBe(clear.wetness);
  });
});
