import { describe, expect, it } from 'vitest';
import { playPreloadAllowed } from './backgroundBuilds';

describe('P7-356 play time background builds', () => {
  it('desktop Medium and High build the next region during play', () => {
    expect(playPreloadAllowed({ coarse: false, quality: 'medium' })).toBe(true);
    expect(playPreloadAllowed({ coarse: false, quality: 'high' })).toBe(true);
  });
  it('a phone or tablet (coarse pointer) and the Low preset build it under the trip cover instead', () => {
    expect(playPreloadAllowed({ coarse: true, quality: 'medium' })).toBe(false);
    expect(playPreloadAllowed({ coarse: true, quality: 'high' })).toBe(false);
    expect(playPreloadAllowed({ coarse: false, quality: 'low' })).toBe(false);
  });
});
