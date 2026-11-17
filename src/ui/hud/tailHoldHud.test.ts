import { describe, expect, it } from 'vitest';
import { rectsOverlap, type Rect } from './layout';
import { TAIL_HOLD_HUD, tailHoldBox } from './tailHoldHud';

const H = 120;
const box = (b: { x: number; y: number; w: number }): Rect => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + H });

describe('tailHoldBox', () => {
  it('bottom middle with nothing in the way', () => {
    const b = tailHoldBox(1280, 720, H, [], null);
    expect(b).toEqual({ x: 420, y: 720 - TAIL_HOLD_HUD.margin - H, w: 440 });
  });
  it('fills a phone width with a 16 px gutter', () => {
    const b = tailHoldBox(390, 800, H, [], null);
    expect(b.x).toBe(16);
    expect(b.w).toBe(358);
  });
  it('sits over the subtitles', () => {
    const sub: Rect = { x0: 300, y0: 620, x1: 980, y1: 700 };
    const b = tailHoldBox(1280, 720, H, [], sub);
    expect(b.y + H).toBeLessThanOrEqual(620);
  });
  it('a subject in the bottom middle sends it to a corner, on a phone on its side too', () => {
    const shiro: Rect = { x0: 250, y0: 90, x1: 420, y1: 340 };
    const b = tailHoldBox(844, 390, H, [shiro], null);
    expect(rectsOverlap(box(b), shiro, TAIL_HOLD_HUD.gap)).toBe(false);
    expect(b.y + H).toBe(390 - TAIL_HOLD_HUD.margin);
  });
  it('a subject across the whole bottom sends it up the screen, clear of it', () => {
    const rat: Rect = { x0: 0, y0: 640, x1: 1280, y1: 720 };
    const b = tailHoldBox(1280, 720, H, [rat], null);
    expect(rectsOverlap(box(b), rat, TAIL_HOLD_HUD.gap)).toBe(false);
  });
  it('P7-338: at a HUD scale the card keeps its drawn size inside the margins and clear of a subject', () => {
    const k = 0.74;
    const b = tailHoldBox(844, 390, H, [], null, k);
    const drawn = b.w * k;
    expect(b.x).toBe(Math.round((844 - drawn) / 2));
    expect(drawn).toBeLessThan(TAIL_HOLD_HUD.shortW);
    expect(b.y + H * k).toBeCloseTo(390 - TAIL_HOLD_HUD.margin, 0);
    const shiro: Rect = { x0: 250, y0: 90, x1: 420, y1: 340 };
    const c = tailHoldBox(844, 390, H, [shiro], null, k);
    expect(rectsOverlap({ x0: c.x, y0: c.y, x1: c.x + c.w * k, y1: c.y + H * k }, shiro, TAIL_HOLD_HUD.gap)).toBe(false);
  });
  it('P7-338: a narrow window at a scale stays inside the gutter', () => {
    const b = tailHoldBox(390, 800, H, [], null, 1.25);
    expect(b.x).toBe(16);
    expect(b.w * 1.25).toBeCloseTo(358, 3);
  });
});
