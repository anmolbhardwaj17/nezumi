import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import {
  BLOCKED_HZ,
  FULL_THICKNESS,
  LOOP_RAYS_PER_FRAME,
  MAX_RAYS_PER_FRAME,
  OPEN_HZ,
  OcclusionTracker,
  RETEST_SEC,
  RETEST_SEC_LOW,
  SMOOTH_90,
  cutoffFor,
  dbToGain,
  fanAverage,
  fanTargets,
  gainDbFor,
  occlusionFromThickness,
  smoothToward,
  valueOf,
} from './occlusion';

describe('occlusion curves (P2B-014)', () => {
  it('thickness to cutoff and thickness to gain are monotone', () => {
    let lastHz = Infinity;
    let lastDb = Infinity;
    for (let m = 0; m <= 0.5; m += 0.005) {
      const o = occlusionFromThickness(m);
      const hz = cutoffFor(o);
      const db = gainDbFor(o);
      expect(hz).toBeLessThanOrEqual(lastHz);
      expect(db).toBeLessThanOrEqual(lastDb);
      lastHz = hz;
      lastDb = db;
    }
    // Strictly falling until the wall is full.
    expect(cutoffFor(occlusionFromThickness(0.05))).toBeLessThan(cutoffFor(occlusionFromThickness(0.02)));
    expect(gainDbFor(occlusionFromThickness(0.1))).toBeLessThan(gainDbFor(occlusionFromThickness(0.05)));
  });

  it('a clear line is 20 kHz and 0 dB', () => {
    const v = valueOf(occlusionFromThickness(0));
    expect(v.cutoff).toBe(OPEN_HZ);
    expect(gainDbFor(0)).toBeCloseTo(0, 9);
    expect(v.gain).toBe(1);
  });

  it('a full wall is 700 Hz or lower and at least 6 dB down', () => {
    for (const wall of [FULL_THICKNESS, 0.2, 0.33]) {
      const o = occlusionFromThickness(wall);
      expect(cutoffFor(o)).toBeLessThanOrEqual(BLOCKED_HZ + 1e-9);
      expect(gainDbFor(o)).toBeLessThanOrEqual(-6);
      expect(valueOf(o).gain).toBeLessThanOrEqual(dbToGain(-6));
    }
  });

  it('the fan average of one blocked and two clear rays lies between the two', () => {
    const blocked = occlusionFromThickness(0.2);
    const clear = occlusionFromThickness(0);
    for (const fan of [[blocked, clear, clear], [clear, blocked, clear], [clear, clear, blocked]]) {
      const a = fanAverage(fan);
      expect(a).toBeGreaterThan(clear);
      expect(a).toBeLessThan(blocked);
      expect(cutoffFor(a)).toBeGreaterThan(cutoffFor(blocked));
      expect(cutoffFor(a)).toBeLessThan(cutoffFor(clear));
    }
    expect(fanAverage([0.4])).toBe(0.4);
  });

  it('smoothing reaches 90 percent in 0.15 s (plus or minus 0.03)', () => {
    for (const dt of [1 / 60, 1 / 30, 1 / 144]) {
      let v = 0;
      let t = 0;
      while (v < 0.9 && t < 1) {
        v = smoothToward(v, 1, dt);
        t += dt;
      }
      expect(Math.abs(t - SMOOTH_90), `dt ${dt}: 90 percent at ${t.toFixed(3)} s`).toBeLessThanOrEqual(0.03);
    }
    // Down as well as up.
    let v = 1;
    for (let i = 0; i < 9; i++) v = smoothToward(v, 0, 1 / 60);
    expect(v).toBeGreaterThan(0.1);
    for (let i = 0; i < 3; i++) v = smoothToward(v, 0, 1 / 60);
    expect(v).toBeLessThan(0.1);
  });

  it('the fan ends sit either side of the source, square to the line', () => {
    const from: Vec3Tuple = [0, 0.3, 0];
    const to: Vec3Tuple = [0, 1, -3];
    const [c, a, b] = fanTargets(from, to);
    expect(c).toEqual(to);
    expect(a?.[1]).toBe(1);
    expect(Math.abs((a?.[0] ?? 0) - to[0])).toBeGreaterThan(0.1);
    expect(a?.[2]).toBeCloseTo(to[2], 9);
    expect((a?.[0] ?? 0) + (b?.[0] ?? 0)).toBeCloseTo(0, 9);
  });
});

describe('OcclusionTracker', () => {
  /** A world with a wall plane at x = 1 from z = -10 to `wallZ1` (20 cm thick): a ray crossing x = 1 there is blocked. */
  const wallWorld = (wallZ1: number) => {
    let calls = 0;
    const ray = (from: Vec3Tuple, to: Vec3Tuple): number => {
      calls++;
      if ((from[0] - 1) * (to[0] - 1) >= 0) return 0;
      const k = (1 - from[0]) / (to[0] - from[0]);
      const z = from[2] + (to[2] - from[2]) * k;
      return z < wallZ1 ? 0.2 : 0;
    };
    return { ray, calls: () => calls };
  };

  const setup = (low = false) => {
    const t = { now: 0 };
    const tr = new OcclusionTracker({ now: () => t.now, low: () => low });
    const frame = (n = 1): void => {
      for (let i = 0; i < n; i++) {
        t.now += 1 / 60;
        tr.frame();
      }
    };
    return { t, tr, frame };
  };

  it('a loop behind a wall reads blocked, one in a doorway line reads open', () => {
    const { tr, frame } = setup();
    const w = wallWorld(0);
    tr.setRay(w.ray);
    tr.setListener([0, 0.3, -1], [0, 0, -0.6]);
    tr.track('behind', [2, 1, -1]);
    tr.track('door', [2, 1, 2]);
    frame(2);
    frame(30);
    tr.track('behind', [2, 1, -1]);
    tr.track('door', [2, 1, 2]);
    expect(tr.peek('behind')?.occlusion).toBeGreaterThan(0.9);
    expect(tr.peek('door')?.occlusion).toBeLessThan(0.1);
    expect((tr.peek('door')?.cutoff ?? 0) / (tr.peek('behind')?.cutoff ?? 1)).toBeGreaterThan(4);
  });

  it('never casts more than 8 rays a frame and re-tests loops every 0.25 s round robin', () => {
    const { tr, frame } = setup();
    const w = wallWorld(0);
    tr.setRay(w.ray);
    tr.setListener([0, 0.3, -1], [0, 0, -5]);
    const keys = Array.from({ length: 10 }, (_, i) => `l${i}`);
    for (let f = 0; f < 120; f++) {
      keys.forEach((k, i) => tr.track(k, [2, 1, i - 5]));
      // Three one-shots in this frame: the first gets a fan, the rest what is left.
      for (let i = 0; i < 3; i++) tr.oneShot([2, 0.1, -2]);
      frame();
      expect(tr.stats().raysLastFrame).toBeLessThanOrEqual(MAX_RAYS_PER_FRAME);
    }
    const s = tr.stats();
    expect(s.maxRaysFrame).toBeLessThanOrEqual(MAX_RAYS_PER_FRAME);
    expect(s.oneShotsShort).toBeGreaterThan(0);
    // 10 loops, one fan a frame: each is re-tested about every 10 frames, within the 0.25 s (15 frames) interval.
    expect(LOOP_RAYS_PER_FRAME).toBeGreaterThanOrEqual(3);
    expect(RETEST_SEC).toBe(0.25);
    expect(RETEST_SEC_LOW).toBe(0.5);
  });

  it('Low re-tests loops half as often', () => {
    const count = (low: boolean): number => {
      const { tr, frame } = setup(low);
      const w = wallWorld(0);
      tr.setRay(w.ray);
      tr.setListener([0, 0.3, -1]);
      for (let f = 0; f < 120; f++) {
        tr.track('a', [2, 1, -1]);
        frame();
      }
      return w.calls();
    };
    const full = count(false);
    const low = count(true);
    expect(full).toBeGreaterThan(low * 1.7);
    expect(full).toBeLessThan(low * 2.3);
  });

  it('a one-shot is tested at start without smoothing; the rat\'s own sounds are open; no world is open', () => {
    const { tr, frame } = setup();
    expect(tr.oneShot([2, 0, -1]).occlusion).toBe(0);
    const w = wallWorld(5);
    tr.setRay(w.ray);
    tr.setListener([0, 0.3, -1], [0, 0, -1]);
    frame();
    const v = tr.oneShot([2, 0.1, -1]);
    expect(v.occlusion).toBeGreaterThan(0.9);
    expect(v.cutoff).toBeLessThanOrEqual(BLOCKED_HZ * 1.2);
    expect(tr.oneShot([0.2, 0, -1]).occlusion).toBe(0);
  });

  it('drops loops nobody asks for', () => {
    const { tr, frame } = setup();
    tr.setRay(wallWorld(0).ray);
    tr.track('gone', [2, 1, -1]);
    frame(30);
    expect(tr.stats().tracked).toBe(1);
    frame(40);
    expect(tr.stats().tracked).toBe(0);
  });
});

describe('segmentBoxChord', () => {
  it('measures the length inside a box, 0 when it misses or an end is inside', async () => {
    const { segmentBoxChord } = await import('./occlusion');
    expect(segmentBoxChord([0, 0, 0], [0, 4, 0], [-1, 1, -1], [1, 1.5, 1])).toBeCloseTo(0.5, 9);
    expect(segmentBoxChord([0, 0, 0], [3, 0, 4], [-10, 2, -10], [10, 3, 10])).toBe(0);
    expect(segmentBoxChord([0, 0, 0], [0, 1.2, 0], [-1, 1, -1], [1, 1.5, 1])).toBe(0);
    expect(segmentBoxChord([0, 0, 0], [2, 4, 0], [-1, 1, -1], [3, 1.5, 1])).toBeCloseTo(Math.hypot(0.25, 0.5), 9);
  });
});
