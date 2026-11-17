import { describe, expect, it } from 'vitest';
import { harborBackdropId, HARBOR_BACKDROPS } from './harborBackdrop';

describe('P7-215 harbor backdrop', () => {
  it('the typhoon night and the grey day rain wear their painted skyline, a clear day the city by day (P7-317), a plain night none', () => {
    expect(harborBackdropId({ time: 'night', weather: 'storm' })).toBe(HARBOR_BACKDROPS.night);
    expect(harborBackdropId({ time: 'day', weather: 'rain' })).toBe(HARBOR_BACKDROPS.day);
    expect(harborBackdropId({ time: 'night', weather: 'clear' })).toBeNull();
    expect(harborBackdropId({ time: 'day', weather: 'clear' })).toBe(HARBOR_BACKDROPS.clear);
  });
});
