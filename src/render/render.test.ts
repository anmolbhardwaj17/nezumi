import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS, effectivePixelRatio, readQualityLevel, renderScaleFor, scaleRender } from './quality';
import { DEFAULT_VARIANT, LIGHTING_PRESETS, loadVariant, parseVariant, resolveLook, TIMES, WEATHERS } from './look';
import { practicalLevel, wetState, WET_DEFAULT } from './materials';
import { puddleGeometry, puddleShape } from './puddle';
import { rainCounts } from './weather';

describe('quality presets', () => {
  it('scale up from low to high', () => {
    const { low, medium, high } = QUALITY_PRESETS;
    // P7-182: every preset has the post stack (the grade is the look); Low's is lean (no bloom, AO or SMAA).
    expect(low.post && low.postLean && !low.smaa && low.ao === 'off').toBe(true);
    expect(medium.post && medium.smaa && !medium.postLean && !high.postLean).toBe(true);
    expect(high.planarPuddles).toBe(true);
    expect(medium.planarPuddles).toBe(false);
    expect(low.rainStreaks).toBeLessThan(medium.rainStreaks);
    expect(medium.rainStreaks).toBeLessThan(high.rainStreaks);
    expect(low.shadowMapSize).toBeLessThan(high.shadowMapSize);
  });
  it('keeps the pixel ratio caps in the reference window (1280 x 720, devicePixelRatio 2) and bounds the pixels in a big one', () => {
    const { low, medium, high } = QUALITY_PRESETS;
    expect(effectivePixelRatio(2, low, 1280, 720)).toBe(1);
    expect(effectivePixelRatio(2, medium, 1280, 720)).toBe(1.5);
    expect(effectivePixelRatio(2, high, 1280, 720)).toBe(2);
    expect(effectivePixelRatio(1, high, 1280, 720)).toBe(1);
    for (const p of [medium, high]) {
      const r = effectivePixelRatio(2, p, 1728, 1117);
      expect(1728 * 1117 * r * r).toBeLessThanOrEqual(p.maxPixels + 1);
      expect(r).toBeGreaterThan(1.2);
    }
    // never below 1, even for a huge window
    expect(effectivePixelRatio(2, medium, 7680, 4320)).toBe(1);
  });
  it('P2B-003: a place may draw one preset at a lower render scale, never under ratio 1', () => {
    const high = QUALITY_PRESETS.high;
    const off = scaleRender('high', 0.75);
    expect(renderScaleFor('high')).toBe(0.75);
    expect(renderScaleFor('medium')).toBe(1);
    expect(effectivePixelRatio(2, high, 1280, 720, renderScaleFor('high'))).toBe(1.5);
    expect(effectivePixelRatio(1, high, 1280, 720, renderScaleFor('high'))).toBe(1);
    off();
    expect(renderScaleFor('high')).toBe(1);
  });
  it('reads url, then storage, then defaults to medium', () => {
    expect(readQualityLevel('?quality=low')).toBe('low');
    expect(readQualityLevel('?quality=bogus')).toBe('medium');
    expect(readQualityLevel('', { getItem: () => 'high' })).toBe('high');
    expect(readQualityLevel('?quality=low', { getItem: () => 'high' })).toBe('low');
    expect(readQualityLevel('', { getItem: () => { throw new Error('blocked'); } })).toBe('medium');
  });
});

describe('look resolution', () => {
  it('parses loose input and falls back to the base', () => {
    expect(parseVariant({ time: 'day', weather: 'nope' })).toEqual({ ...DEFAULT_VARIANT, time: 'day' });
    expect(parseVariant(undefined)).toEqual(DEFAULT_VARIANT);
    expect(parseVariant({ era: 'past' }, { time: 'dusk', weather: 'rain', era: 'present' })).toEqual({ time: 'dusk', weather: 'rain', era: 'past' });
  });
  it('P4-076: an explicit load never inherits the past era; a trip (no input) keeps it', () => {
    const past = { time: 'day', weather: 'rain', era: 'past' } as const;
    expect(loadVariant({ time: 'night', weather: 'clear' }, past)).toEqual({ time: 'night', weather: 'clear', era: 'present' });
    expect(loadVariant({ weather: 'clear' }, past)).toEqual({ time: 'day', weather: 'clear', era: 'present' });
    expect(loadVariant({ era: 'past' }, DEFAULT_VARIANT)).toEqual({ ...DEFAULT_VARIANT, era: 'past' });
    expect(loadVariant(undefined, past)).toEqual(past);
  });
  it('has a preset for every time and a look for every combination', () => {
    for (const t of TIMES) expect(LIGHTING_PRESETS[t]).toBeDefined();
    for (const t of TIMES) for (const w of WEATHERS) {
      const l = resolveLook({ time: t, weather: w, era: 'present' });
      expect(l.lighting.fogDensity).toBeGreaterThan(0);
      expect(l.wetness).toBeGreaterThanOrEqual(0);
      expect(l.wetness).toBeLessThanOrEqual(1);
    }
  });
  it('night is dark with neon on, day is bright with neon off', () => {
    const n = resolveLook({ time: 'night', weather: 'clear', era: 'present' }).lighting;
    const d = resolveLook({ time: 'day', weather: 'clear', era: 'present' }).lighting;
    expect(n.practicals).toBe(1);
    expect(d.practicals).toBe(0);
    expect(d.hemiIntensity).toBeGreaterThan(n.hemiIntensity);
    expect(d.exposure).toBeGreaterThan(n.exposure);
    expect(d.saturation).toBeLessThan(1);
  });
  it('rain is wet and rainy, clear is not', () => {
    const rain = resolveLook({ time: 'night', weather: 'rain', era: 'present' });
    const clear = resolveLook({ time: 'night', weather: 'clear', era: 'present' });
    expect(rain.rain).toBeGreaterThan(0);
    expect(clear.rain).toBe(0);
    expect(rain.wetness).toBeGreaterThan(clear.wetness);
    expect(resolveLook({ time: 'night', weather: 'fog', era: 'present' }).lighting.fogDensity).toBeGreaterThan(clear.lighting.fogDensity * 3);
    expect(resolveLook({ time: 'night', weather: 'storm', era: 'present' }).lightning).toBe(true);
  });
  it('P4-026: a flashback keeps its time of day under the sepia and grain (M24 a rainy day, M28 the flood night)', () => {
    const day = resolveLook({ time: 'day', weather: 'rain', era: 'past' });
    expect(day.flashback).toBe(true);
    expect(day.grain).toBeGreaterThan(0);
    expect(day.lighting.practicals).toBe(0);
    expect(day.lighting.skyHorizon).toBe(LIGHTING_PRESETS.day.skyHorizon);
    const night = resolveLook({ time: 'night', weather: 'storm', era: 'past' });
    expect(night.flashback).toBe(true);
    expect(night.grain).toBeGreaterThan(0);
    expect(night.lightning).toBe(true);
    expect(night.lighting.practicals).toBe(1);
    expect(night.lighting.skyHorizon).toBe(LIGHTING_PRESETS.night.skyHorizon);
    expect(night.lighting.exposure).toBe(LIGHTING_PRESETS.night.exposure);
    // Both share the flashback's softer bloom and closer vignette.
    for (const f of [day, night]) {
      expect(f.lighting.bloomIntensity).toBe(0.3);
      expect(f.lighting.vignette).toBe(0.7);
    }
  });
});

describe('wet materials', () => {
  it('interpolates roughness, albedo and reflection with wetness', () => {
    const dry = wetState(WET_DEFAULT, 0);
    const wet = wetState(WET_DEFAULT, 1);
    expect(dry.roughness).toBeCloseTo(WET_DEFAULT.dryRoughness);
    expect(wet.roughness).toBeCloseTo(WET_DEFAULT.wetRoughness);
    expect(wet.colorMul).toBeLessThan(dry.colorMul);
    expect(wet.envMapIntensity).toBeGreaterThan(dry.envMapIntensity);
    expect(wetState(WET_DEFAULT, 5)).toEqual(wet);
    expect(wetState(WET_DEFAULT, -1)).toEqual(dry);
  });
  it('practical level respects minOn and clamps', () => {
    expect(practicalLevel({}, 0)).toBe(0);
    expect(practicalLevel({ minOn: 0.4 }, 0)).toBe(0.4);
    expect(practicalLevel({ minOn: 0.4 }, 2)).toBe(1);
  });
});

describe('rain and puddles', () => {
  it('maps amount to instance counts within capacity', () => {
    expect(rainCounts(0, 1000, 200)).toEqual({ streaks: 0, splashes: 0 });
    expect(rainCounts(0.5, 1000, 200)).toEqual({ streaks: 500, splashes: 100 });
    expect(rainCounts(3, 1000, 200)).toEqual({ streaks: 1000, splashes: 200 });
  });
  it('builds a closed irregular puddle outline of the requested size', () => {
    const pts = puddleShape(1, 0.5, 2).getPoints();
    expect(pts.length).toBeGreaterThan(20);
    const maxX = Math.max(...pts.map((p) => Math.abs(p.x)));
    expect(maxX).toBeGreaterThan(0.8);
    expect(maxX).toBeLessThan(1.5);
  });
  it('fades the puddle edge: opaque centre and inner ring, transparent outer ring', () => {
    const geo = puddleGeometry(1, 0.6, 3);
    const a = geo.getAttribute('color');
    const alphas = Array.from({ length: a.count }, (_, i) => a.getW(i));
    expect(alphas[0]).toBe(1);
    expect(alphas.filter((v) => v === 0).length).toBe((a.count - 1) / 2);
    expect(Math.max(...alphas)).toBe(1);
  });
});
