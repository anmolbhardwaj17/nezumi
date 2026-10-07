import { describe, expect, it } from 'vitest';
import { POSE_KEYS } from '../rat/gait';
import { pupPose } from './pose';

describe('pup poses', () => {
  it('every state gives finite numbers', () => {
    for (const s of ['asleep', 'stirred', 'awake'] as const) {
      const p = pupPose(s, 3.3, 1.1);
      for (const k of POSE_KEYS) expect(Number.isFinite(p[k])).toBe(true);
    }
  });
  it('asleep lies lower than awake and keeps the head down', () => {
    const a = pupPose('asleep', 0);
    const w = pupPose('awake', 0);
    expect(a.bob).toBeLessThan(w.bob);
    expect(a.headPitch).toBeGreaterThan(w.headPitch);
  });
  it('breathes: the asleep pose changes with time', () => {
    expect(pupPose('asleep', 0.3).bob).not.toBeCloseTo(pupPose('asleep', 1.2).bob, 6);
  });
});
