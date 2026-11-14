import { describe, it, expect } from 'vitest';
import { COVER_FULL, bandOff, judgeLoadTicks, stripPicks, truthAt, verdictOf } from './loadframes.mjs';

// P7-249: the load frame judge (runtime truth plus a pixel band test).
const px = (v, n = 100) => Uint8Array.from({ length: n }, () => v);
const tick = (ms, luma) => ({ ms, at: 1000 + ms, luma });
const tf = (w, content, cover, scene = 0, finished = content === 'scene') => ({ w: 1000 + w, content, scene, finished, cover });

describe('loadframes', () => {
  it('gives each truth frame a verdict', () => {
    expect(verdictOf({ content: 'placeholder', finished: false, cover: COVER_FULL })).toBe('covered');
    expect(verdictOf({ content: 'placeholder', finished: false, cover: 0.5 })).toBe('halfBuilt');
    expect(verdictOf({ content: 'scene', finished: false, cover: 0 })).toBe('halfBuilt');
    expect(verdictOf({ content: 'scene', finished: true, cover: 0 })).toBe('scene');
    expect(verdictOf({ content: 'blank', finished: false, cover: 0.2 })).toBe('blank');
    expect(verdictOf(null)).toBe('unknown');
  });

  it('finds the truth frame on screen at a time', () => {
    const t = [tf(0, 'blank', 0), tf(50, 'scene', 0, 1), tf(100, 'scene', 1, 1)];
    expect(truthAt(t, 1025).content).toBe('blank');
    expect(truthAt(t, 1050).content).toBe('scene');
    expect(truthAt(t, 9000).cover).toBe(1);
    expect(truthAt([], 1)).toBe(null);
    expect(truthAt(t, 900)).toBe(null); // before the page started (a recording armed before a reload)
  });

  it('measures the share of pixels outside the band between two pictures', () => {
    expect(bandOff(px(50), px(0), px(100))).toBe(0);
    expect(bandOff(px(200), px(0), px(100))).toBe(1);
    const half = Uint8Array.from({ length: 100 }, (_, i) => (i < 10 ? 250 : 50));
    expect(bandOff(half, px(0), px(100))).toBeCloseTo(0.1);
  });

  it('passes old scene, a crossfade into the card, the card, and the finished new scene', () => {
    const ticks = [tick(0, px(40)), tick(50, px(90)), tick(100, px(140)), tick(150, px(120)), tick(200, px(80))];
    const truth = [tf(0, 'scene', 0, 1), tf(40, 'scene', 0.5, 1), tf(90, 'scene', 1, 1), tf(140, 'scene', 0.5, 2), tf(190, 'scene', 0, 2)];
    const r = judgeLoadTicks(ticks, truth);
    expect(r.ok).toBe(true);
    expect(r.ticks.map((k) => k.label)).toEqual(['old', 'fade', 'card', 'fade', 'new']);
  });

  it('fails a placeholder drawn under a cover that is not full (runtime), and its cubes (pixels)', () => {
    // Boot: the page ink, the P0 scene's bright cubes showing through the title fading in, then the title.
    const cubes = Uint8Array.from({ length: 100 }, (_, i) => (i < 30 ? 250 : 20));
    const ticks = [tick(0, px(15)), tick(50, cubes), tick(100, px(120))];
    const truth = [tf(0, 'blank', 0), tf(40, 'placeholder', 0.3, 1, false), tf(90, 'placeholder', 1, 1, false)];
    const r = judgeLoadTicks(ticks, truth);
    expect(r.ok).toBe(false);
    expect(r.halfBuiltFrames).toBe(1);
    expect(r.ticks[1].label).toBe('BAD');
    expect(r.ticks[1].pixelOk).toBe(false);
    expect(r.problems.join(' ')).toMatch(/not ready \(placeholder\)/);
  });

  it('fails a half built frame between two ticks', () => {
    const ticks = [tick(0, px(40)), tick(100, px(40))];
    const truth = [tf(0, 'scene', 0, 1), tf(30, 'scene', 0, 2, false), tf(60, 'scene', 0, 2, true)];
    const r = judgeLoadTicks(ticks, truth);
    expect(r.ok).toBe(false);
    expect(r.halfBuiltFrames).toBe(1);
  });

  it('fails the page ink under a fade that shows something the runtime did not draw (pixels only)', () => {
    const odd = Uint8Array.from({ length: 100 }, (_, i) => (i < 20 ? 255 : 60));
    const ticks = [tick(0, px(15)), tick(50, odd), tick(100, px(140))];
    const truth = [tf(0, 'blank', 0), tf(40, 'blank', 0.5), tf(90, 'blank', 1)];
    const r = judgeLoadTicks(ticks, truth);
    expect(r.ok).toBe(false);
    expect(r.halfBuiltFrames).toBe(0);
    expect(r.ticks[1].label).toBe('BAD');
  });

  it('does not pixel judge a ready live scene under a fade (its camera moves and cuts)', () => {
    const moved = Uint8Array.from({ length: 100 }, (_, i) => (i < 40 ? 250 : 30));
    const ticks = [tick(0, px(40)), tick(50, moved), tick(100, px(140))];
    const truth = [tf(0, 'scene', 0, 1), tf(40, 'scene', 0.5, 1), tf(90, 'scene', 1, 1)];
    const r = judgeLoadTicks(ticks, truth);
    expect(r.ok).toBe(true);
    expect(r.ticks[1].pixel).toBe('live');
  });

  it('ignores the HUD at the frame edges (160 x 90 luma): only the middle is the scene', () => {
    const W = 160, H = 90;
    const frame = (v, hud) => Uint8Array.from({ length: W * H }, (_, i) => (hud && i % W < 40 && Math.floor(i / W) < 20 ? 255 : v));
    // The HUD (top left, bright) goes off as the cover starts: outside the band there, inside it in the middle.
    const ticks = [tick(0, frame(60, true)), tick(50, frame(50, false)), tick(100, frame(10, false))];
    const truth = [tf(0, 'blank', 0), tf(40, 'blank', 0.2), tf(90, 'blank', 1)];
    expect(judgeLoadTicks(ticks, truth).ok).toBe(true);
    // Cubes in the middle still fail.
    const cubes = Uint8Array.from({ length: W * H }, (_, i) => (i % W > 60 && i % W < 110 && Math.floor(i / W) > 30 && Math.floor(i / W) < 60 ? 250 : 50));
    expect(judgeLoadTicks([ticks[0], tick(50, cubes), ticks[2]], truth).ok).toBe(false);
  });

  it('picks BAD ticks and label changes for the strip', () => {
    const labels = ['old', 'old', 'old', 'fade', 'card', 'card', 'card', 'card', 'card', 'fade', 'new', 'new', 'BAD', 'new'];
    const picks = stripPicks(labels.map((label) => ({ label })), 8);
    expect(picks.length).toBe(8);
    expect(picks).toContain(12);
    expect(picks).toContain(3);
    expect(picks).toContain(10);
    expect([...picks].sort((a, b) => a - b)).toEqual(picks);
  });
});
