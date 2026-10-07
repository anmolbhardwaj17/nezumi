import { describe, expect, it } from 'vitest';
import { bytesPerPixel, fullLevels, mipChainBytes } from './textureMemory';

describe('texture memory math', () => {
  it('sized formats', () => {
    expect(bytesPerPixel(0x8058)).toBe(4); // RGBA8
    expect(bytesPerPixel(0x881a)).toBe(8); // RGBA16F
    expect(bytesPerPixel(0x81a6)).toBe(4); // DEPTH_COMPONENT24
  });
  it('unsized formats use format and type', () => {
    expect(bytesPerPixel(0x1908, 0x1908, 0x1401)).toBe(4);
    expect(bytesPerPixel(0x1908, 0x1908, 0x140b)).toBe(8);
    expect(bytesPerPixel(0x1907, 0x1907, 0x1401)).toBe(4);
    expect(bytesPerPixel(0x1908, 0x1908, 0x8033)).toBe(2);
  });
  it('mip chain is about 4/3 of the base level', () => {
    const base = 1024 * 1024 * 4;
    const chain = mipChainBytes(1024, 1024, 1, 4, fullLevels(1024, 1024));
    expect(chain / base).toBeGreaterThan(1.33);
    expect(chain / base).toBeLessThan(1.34);
    expect(fullLevels(1024, 512)).toBe(11);
  });
  it('cube maps count six faces', () => {
    expect(mipChainBytes(256, 256, 1, 4, 1, 6)).toBe(256 * 256 * 4 * 6);
  });
});
