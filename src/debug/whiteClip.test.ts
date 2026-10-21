import { describe, expect, it } from 'vitest';
import { whiteClip } from './whiteClip';

const px = (n: number, rgb: [number, number, number]): number[] => Array.from({ length: n }, () => [...rgb, 255]).flat();

describe('whiteClip (P4-008)', () => {
  it('counts only the pixels the subject changes, and of those the ones blown to flat white', () => {
    const bg = px(100, [30, 30, 30]);
    const withIt = [...px(60, [30, 30, 30]), ...px(30, [200, 198, 190]), ...px(10, [252, 253, 251])];
    const r = whiteClip(withIt, bg);
    expect(r.pixels).toBe(40);
    expect(r.clipped).toBe(10);
    expect(r.share).toBeCloseTo(0.25, 6);
    expect(r.lumStd).toBeGreaterThan(0.05);
  });

  it('a subject the same as the background is no subject; one channel under the clip is not clipped', () => {
    expect(whiteClip(px(10, [80, 80, 80]), px(10, [80, 80, 80])).pixels).toBe(0);
    const r = whiteClip(px(10, [255, 255, 240]), px(10, [0, 0, 0]));
    expect(r.clipped).toBe(0);
    expect(r.nearShare).toBe(1);
  });
});
