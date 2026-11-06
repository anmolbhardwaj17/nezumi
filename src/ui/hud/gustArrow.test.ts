import { describe, expect, it } from 'vitest';
import { GUST_ARROW, gustArrowAt, windOnScreen } from './gustArrow';

const W = 1280;
const H = 720;

describe('the typhoon edge arrow (P6-023)', () => {
  it('reads the wind on screen: into the view is up, right of the view is right', () => {
    // The camera looks along +z: its right is -x (world handedness of cameraYaw in the scenarios).
    expect(windOnScreen([0, 1], [0, 1])).toEqual([expect.closeTo(0), expect.closeTo(-1)]);
    expect(windOnScreen([-1, 0], [0, 1])).toEqual([expect.closeTo(1), expect.closeTo(0)]);
  });

  it('sits on the edge the wind comes from, arrow along the wind', () => {
    // Wind blowing to the screen's right: the marker on the left border, the arrow pointing right.
    const a = gustArrowAt([-1, 0], [0, 1], W, H);
    expect(a.x).toBeCloseTo(GUST_ARROW.margin, 3);
    expect(a.y).toBeCloseTo(H / 2, 3);
    expect(a.angle).toBeCloseTo(0, 5);
    // A wind from behind the camera: the marker on the bottom border, pointing up.
    const b = gustArrowAt([0, 1], [0, 1], W, H);
    expect(b.y).toBeCloseTo(H - GUST_ARROW.margin, 3);
    expect(b.angle).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('stays inside the inset border for every wind', () => {
    for (let i = 0; i < 64; i++) {
      const t = (i / 64) * Math.PI * 2;
      const m = gustArrowAt([Math.sin(t), Math.cos(t)], [0.3, -0.95], W, H);
      expect(m.x).toBeGreaterThanOrEqual(GUST_ARROW.margin - 1e-6);
      expect(m.x).toBeLessThanOrEqual(W - GUST_ARROW.margin + 1e-6);
      expect(m.y).toBeGreaterThanOrEqual(GUST_ARROW.margin - 1e-6);
      expect(m.y).toBeLessThanOrEqual(H - GUST_ARROW.margin + 1e-6);
    }
  });
});
