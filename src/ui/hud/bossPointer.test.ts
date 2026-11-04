import { describe, expect, it } from 'vitest';
import { BOSS_POINTER, bossOffScreen, bossPointerAt } from './bossPointer';

const W = 1280;
const H = 720;
const pt = (x: number, y: number, behind = false) => ({ x, y, behind, onScreen: !behind && x >= 0 && x <= W && y >= 0 && y <= H });

describe('boss off screen pointer (P5-098)', () => {
  it('hidden while Gonzo is in frame', () => {
    expect(bossPointerAt(pt(640, 360), W, H, false)).toBeNull();
    expect(bossPointerAt(pt(5, 360), W, H, false)).toBeNull();
  });
  it('on the border toward him when he is off to a side', () => {
    const m = bossPointerAt(pt(-300, 360), W, H, false);
    expect(m).not.toBeNull();
    expect(m!.x).toBeCloseTo(BOSS_POINTER.margin, 3);
    expect(m!.y).toBeCloseTo(360, 3);
    expect(Math.abs(Math.abs(m!.angle) - Math.PI)).toBeLessThan(1e-6);
    const r = bossPointerAt(pt(W + 500, 200), W, H, false);
    expect(r!.x).toBeCloseTo(W - BOSS_POINTER.margin, 3);
    expect(Math.abs(r!.angle)).toBeLessThan(Math.PI / 2);
  });
  it('behind the lens it points away from the mirrored point (the way to turn)', () => {
    // A point behind the camera to the right projects mirrored to the left.
    const m = bossPointerAt(pt(300, 400, true), W, H, false);
    expect(m).not.toBeNull();
    expect(m!.x).toBeGreaterThan(W / 2);
  });
  it('a hysteresis at the edge: stays up until he is well inside', () => {
    expect(bossOffScreen(pt(-2, 300), W, H, false)).toBe(true);
    expect(bossOffScreen(pt(8, 300), W, H, true)).toBe(true);
    expect(bossOffScreen(pt(8, 300), W, H, false)).toBe(false);
    expect(bossOffScreen(pt(BOSS_POINTER.hideIn + 1, 300), W, H, true)).toBe(false);
  });
});
