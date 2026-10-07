import { describe, expect, it } from 'vitest';
import { indoorLook, resolveLook } from './look';

describe('indoorLook (windowless interiors such as the den)', () => {
  const variants = [
    { time: 'night', weather: 'rain', era: 'present' },
    { time: 'night', weather: 'clear', era: 'present' },
    { time: 'day', weather: 'clear', era: 'present' },
    { time: 'day', weather: 'clear', era: 'past' },
    { time: 'night', weather: 'storm', era: 'present' },
  ] as const;

  it('never rains or flashes lightning inside, whatever the weather', () => {
    for (const v of variants) {
      const look = indoorLook(resolveLook({ ...v }));
      expect(look.rain, JSON.stringify(v)).toBe(0);
      expect(look.lightning, JSON.stringify(v)).toBe(false);
    }
  });

  it('keeps the readability lights and candles on in every look (including the flashback day)', () => {
    for (const v of variants) {
      const l = indoorLook(resolveLook({ ...v })).lighting;
      expect(l.fillIntensity, JSON.stringify(v)).toBeGreaterThanOrEqual(0.5);
      expect(l.rimIntensity, JSON.stringify(v)).toBeGreaterThan(0);
      expect(l.practicals, JSON.stringify(v)).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('lights the room from above (steep key) and keeps the key dim so the practicals carry the mood', () => {
    for (const v of variants) {
      const l = indoorLook(resolveLook({ ...v })).lighting;
      expect(l.keyElevationDeg).toBeGreaterThanOrEqual(75);
      expect(l.keyIntensity).toBeLessThanOrEqual(1.2);
    }
  });

  it('lifts the downward ambient so a vault is not pure black, and keeps the time, weather and era of the variant', () => {
    const look = indoorLook(resolveLook({ time: 'night', weather: 'rain', era: 'present' }));
    expect(look.lighting.hemiGround).toBeGreaterThan(0x202020);
    expect(look.variant).toEqual({ time: 'night', weather: 'rain', era: 'present' });
    expect(look.wetness).toBeGreaterThan(0.5); // the bricks still shine wet
  });

  it('the flashback stays a flashback: sepia grade and grain survive, daylight does not flood in', () => {
    const outdoor = resolveLook({ time: 'day', weather: 'clear', era: 'past' });
    const look = indoorLook(outdoor);
    expect(look.flashback).toBe(true);
    expect(look.grain).toBe(outdoor.grain);
    expect(look.lighting.hemiIntensity).toBeLessThan(outdoor.lighting.hemiIntensity);
    expect(look.lighting.exposure).toBeLessThanOrEqual(outdoor.lighting.exposure);
  });

  it('is pure: the input look is not changed', () => {
    const base = resolveLook({ time: 'night', weather: 'rain', era: 'present' });
    const before = JSON.stringify(base);
    indoorLook(base);
    expect(JSON.stringify(base)).toBe(before);
  });
});
