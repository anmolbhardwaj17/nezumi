import { afterEach, describe, expect, it } from 'vitest';
import { ANISOTROPY, setTextureQuality, texAnisotropy, texAnisotropyAtLeast } from './textureQuality';

describe('texture quality per preset (P7-253)', () => {
  afterEach(() => setTextureQuality('low'));

  it('Low keeps the old 4, Medium 8, High 16', () => {
    expect(ANISOTROPY).toEqual({ low: 4, medium: 8, high: 16 });
    expect(setTextureQuality('medium', 16)).toBe(8);
    expect(texAnisotropy()).toBe(8);
  });

  it('clamps to the GPU maximum, and an unknown maximum does not clamp', () => {
    expect(setTextureQuality('high', 8)).toBe(8);
    expect(setTextureQuality('high', 0)).toBe(16);
    expect(setTextureQuality('medium', 1)).toBe(1);
  });

  it('signs keep at least 8', () => {
    setTextureQuality('low', 16);
    expect(texAnisotropyAtLeast(8)).toBe(8);
    setTextureQuality('high', 16);
    expect(texAnisotropyAtLeast(8)).toBe(16);
  });
});
