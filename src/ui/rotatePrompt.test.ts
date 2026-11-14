import { describe, expect, it } from 'vitest';
import { fitKeyart } from './keyartFit';
import { ROTATE_ICON, ROTATE_KEYART_FRAME, rotateArrow, shouldShowRotate } from './rotatePrompt';

describe('shouldShowRotate', () => {
  it('shows on a touch device held upright', () => {
    expect(shouldShowRotate(true, 390, 844)).toBe(true);
    expect(shouldShowRotate(true, 768, 1024)).toBe(true);
  });
  it('hides in landscape and on a square window', () => {
    expect(shouldShowRotate(true, 844, 390)).toBe(false);
    expect(shouldShowRotate(true, 600, 600)).toBe(false);
  });
  it('never shows on a desktop, tall window or not', () => {
    expect(shouldShowRotate(false, 1280, 720)).toBe(false);
    expect(shouldShowRotate(false, 500, 900)).toBe(false);
  });
  it('ignores a zero sized window', () => {
    expect(shouldShowRotate(true, 0, 0)).toBe(false);
  });
});

describe('the designed rotate screen (P7-296)', () => {
  it('keeps the whole rat of the title art in view at phone and tablet portrait sizes', () => {
    // keyart_title is 2560 x 1707; the art box is 76% of the screen height.
    for (const [w, h] of [[390, 844], [430, 932], [820, 1180], [768, 1024]] as const) {
      const bh = h * 0.76;
      const f = fitKeyart(2560, 1707, w, bh, ROTATE_KEYART_FRAME);
      const [x0, y0, x1, y1] = ROTATE_KEYART_FRAME.safe ?? [0, 0, 1, 1];
      expect(f.left + x0 * f.width, `${w}x${h} left`).toBeGreaterThanOrEqual(-0.5);
      expect(f.left + x1 * f.width, `${w}x${h} right`).toBeLessThanOrEqual(w + 0.5);
      expect(f.top + y0 * f.height).toBeGreaterThanOrEqual(-0.5);
      expect(f.top + y1 * f.height).toBeLessThanOrEqual(bh + 0.5);
    }
  });
  it('draws the arrow round the phone, clear of its corners, with the head at the clockwise end', () => {
    const { arc, head } = rotateArrow();
    expect(arc).toMatch(/^M[\d.]+ [\d.]+ A68 68 0 0 1 [\d.]+ [\d.]+$/);
    const pts = head.split(' ').map((p) => p.split(',').map(Number));
    expect(pts).toHaveLength(4);
    for (const [x, y] of pts) {
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(160);
    }
    // The phone's corner (half diagonal) sits inside the arc radius in either pose.
    const half = Math.hypot(ROTATE_ICON.body.w / 2, ROTATE_ICON.body.h / 2);
    expect(half).toBeLessThan(ROTATE_ICON.arc.r - 4);
  });
});
