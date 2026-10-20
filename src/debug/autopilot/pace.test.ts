import { describe, expect, it } from 'vitest';
import { FramePace } from './pace';

/** Feeds `n` frames of `wallMs` each at whatever scale the pace picks; returns the pace. */
function run(pace: FramePace, wallMs: number, n: number): FramePace {
  let t = 0;
  pace.frame(t);
  for (let i = 0; i < n; i++) {
    t += (wallMs / 1000) * pace.scale;
    pace.frame(t);
  }
  return pace;
}

describe('FramePace (P3-039): the bot time scale fitted to the frame rate', () => {
  it('an idle 60 fps page keeps the top scale', () => {
    const p = run(new FramePace(1, 1), 1000 / 60, 30);
    expect(p.scale).toBe(1);
  });
  it('a 10 fps page drops to about 2 steps a frame', () => {
    const p = run(new FramePace(1, 1), 100, 30);
    expect(p.scale).toBeCloseTo(1 / 3, 2);
    expect(p.perFrame * 60).toBeCloseTo(2, 1);
  });
  it('never under the loop minimum, and comes back up once the page is fast again', () => {
    const p = run(new FramePace(1, 1), 400, 30);
    expect(p.scale).toBe(0.25);
    run(p, 1000 / 60, 30);
    expect(p.scale).toBe(1);
  });
  it('waits for 3 frames before it changes anything, and a clock that stands still counts as no sim', () => {
    const p = new FramePace(1, 1);
    p.frame(0);
    p.frame(0.1);
    expect(p.scale).toBe(1);
    p.frame(0.2);
    p.frame(0.3);
    expect(p.scale).toBeLessThan(1);
  });
});
