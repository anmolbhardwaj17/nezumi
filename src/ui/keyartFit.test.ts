import { describe, expect, it } from 'vitest';
import { fitKeyart, KEYART_FRAMES } from './keyartFit';

const W = 2560;
const H = 1707;
const inside = (f: ReturnType<typeof fitKeyart>, safe: [number, number, number, number], bw: number, bh: number): boolean =>
  f.left + safe[0] * f.width >= -0.5 && f.left + safe[2] * f.width <= bw + 0.5 &&
  f.top + safe[1] * f.height >= -0.5 && f.top + safe[3] * f.height <= bh + 0.5;

describe('fitKeyart', () => {
  it('is plain cover with the focus when nothing must be kept', () => {
    const f = fitKeyart(W, H, 1280, 720, { focus: [0.5, 0.5] });
    expect(f.width).toBeCloseTo(1280);
    expect(f.height).toBeCloseTo(1280 * H / W);
    expect(f.top).toBeCloseTo((720 - f.height) / 2);
    expect(f.bars).toBe(false);
    expect(f.drift).toBe(true);
  });

  it('keeps every listed safe box on screen at 16:9, 16:10, 4:3, 21:9 and a phone', () => {
    for (const [id, frame] of Object.entries(KEYART_FRAMES)) {
      for (const [bw, bh] of [[1280, 720], [1920, 1080], [1680, 1050], [1024, 768], [2560, 1080], [390, 844]] as const) {
        const f = fitKeyart(W, H, bw, bh, frame);
        expect(inside(f, frame.safe ?? [0, 0, 1, 1], bw, bh), `${id} at ${bw}x${bh}`).toBe(true);
        // Never smaller than needed: either it covers or the safe box touches two opposite edges.
        if (f.bars) {
          const s = frame.safe ?? [0, 0, 1, 1];
          const fillsX = (s[2] - s[0]) * f.width >= bw - 1;
          const fillsY = (s[3] - s[1]) * f.height >= bh - 1;
          expect(fillsX || fillsY, `${id} at ${bw}x${bh} shrinks too far`).toBe(true);
        }
      }
    }
  });

  it('chapter 3 keeps the cat ears and the tail tip at 16:9 (P2-085)', () => {
    const frame = KEYART_FRAMES['keyart_chapter3'];
    expect(frame).toBeDefined();
    const f = fitKeyart(W, H, 1280, 720, frame!);
    expect(f.top).toBeLessThanOrEqual(0.5);
    expect(f.top + 0.985 * f.height).toBeLessThanOrEqual(720.5);
    expect(f.drift).toBe(false);
  });

  it('keeps the drift only when the grown safe box still fits', () => {
    const f = fitKeyart(W, H, 1280, 720, { focus: [0.5, 0.5], safe: [0.4, 0.4, 0.6, 0.6] });
    expect(f.bars).toBe(false);
    expect(f.drift).toBe(true);
    const tight = fitKeyart(W, H, 1280, 720, { focus: [0.5, 0.5], safe: [0, 0.08, 1, 0.92] });
    expect(tight.drift).toBe(false);
  });

  it('covers the whole screen whenever it uses no side bars (P2-085 verifier: 4:3 left a bare strip)', () => {
    const sizes: [number, number][] = [[1280, 720], [1920, 1080], [1680, 1050], [1024, 768], [2560, 1080], [390, 844], [844, 390]];
    for (const [id, frame] of Object.entries(KEYART_FRAMES)) {
      for (const [bw, bh] of sizes) {
        const f = fitKeyart(1536, 1024, bw, bh, frame);
        if (f.bars) continue;
        expect(f.left, `${id} ${bw}x${bh} left`).toBeLessThanOrEqual(0.5);
        expect(f.left + f.width, `${id} ${bw}x${bh} right`).toBeGreaterThanOrEqual(bw - 0.5);
        expect(f.top, `${id} ${bw}x${bh} top`).toBeLessThanOrEqual(0.5);
        expect(f.top + f.height, `${id} ${bw}x${bh} bottom`).toBeGreaterThanOrEqual(bh - 0.5);
      }
    }
  });
});
