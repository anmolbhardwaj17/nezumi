import { describe, expect, it } from 'vitest';
import { FRAME_CAP_MS, FrameHold } from './frameHold';

/** Ticks `n` frames of `ms` each from `t`, returns the time after the last one. */
function frames(h: FrameHold, t: number, n: number, ms: number, hidden = false): number {
  for (let i = 0; i < n; i++) {
    t += ms;
    h.tick(t, hidden);
  }
  return t;
}

describe('FrameHold (P2-184)', () => {
  it('lasts its length at 60 fps', async () => {
    const h = new FrameHold();
    let done = false;
    void h.start(2300).then(() => (done = true));
    h.tick(0);
    let t = frames(h, 0, 137, 1000 / 60);
    await Promise.resolve();
    expect(done).toBe(false);
    t = frames(h, t, 2, 1000 / 60);
    await Promise.resolve();
    expect(done).toBe(true);
    expect(h.running).toBe(false);
  });

  it('counts a stalled frame as at most the cap', async () => {
    const h = new FrameHold();
    let done = false;
    void h.start(500).then(() => (done = true));
    h.tick(0);
    h.tick(4000);
    await Promise.resolve();
    expect(done).toBe(false);
    expect(h.remainingMs).toBeCloseTo(500 - FRAME_CAP_MS);
  });

  it('does not run while paused or hidden, and goes on after', async () => {
    const h = new FrameHold();
    let done = false;
    void h.start(200).then(() => (done = true));
    h.tick(0);
    h.paused = true;
    let t = frames(h, 0, 120, 50);
    t = frames(h, t, 60, 50, true);
    h.paused = false;
    await Promise.resolve();
    expect(done).toBe(false);
    expect(h.remainingMs).toBe(200);
    frames(h, t, 4, 50);
    await Promise.resolve();
    expect(done).toBe(true);
  });

  it('a cancel drops the hold without resolving it', async () => {
    const h = new FrameHold();
    let done = false;
    void h.start(100).then(() => (done = true));
    h.cancel();
    frames(h, 0, 20, 50);
    await Promise.resolve();
    expect(done).toBe(false);
    expect(h.running).toBe(false);
  });

  it('a zero hold resolves at once', async () => {
    const h = new FrameHold();
    await h.start(0);
    expect(h.running).toBe(false);
  });
});
