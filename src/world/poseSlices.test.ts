import { describe, expect, it } from 'vitest';
import { POSE_CALLS, POSE_SLICE, poseSlices } from './poseSlices';

const sum = (a: number[]): number => a.reduce((s, x) => s + x, 0);
const STEP = 1 / 60;

describe('poseSlices (P6-072, P7-377: by time only)', () => {
  it('keeps a frame of up to POSE_SLICE whole: 1 step, a slow frame of 3 steps, a scale 4 sprint frame of 4', () => {
    expect(poseSlices(STEP)).toEqual([STEP]);
    expect(poseSlices(3 * STEP)).toEqual([3 * STEP]);
    expect(poseSlices(4 * STEP)).toEqual([4 * STEP]);
    expect(poseSlices(POSE_SLICE)).toEqual([POSE_SLICE]);
  });

  it('poses all of a loaded frame (12 steps, 0.2 s) in slices of at most POSE_SLICE', () => {
    const s = poseSlices(12 * STEP);
    expect(s.length).toBe(2);
    expect(sum(s)).toBeCloseTo(0.2, 12);
    for (const x of s) expect(x).toBeLessThanOrEqual(POSE_SLICE + 1e-12);
  });

  it('caps the calls at POSE_CALLS (a teleport, a long hitch)', () => {
    const s = poseSlices(2);
    expect(s.length).toBe(POSE_CALLS);
    expect(sum(s)).toBeCloseTo(POSE_CALLS * POSE_SLICE, 12);
  });

  it('gives one zero step for a held sim or a bad value', () => {
    expect(poseSlices(0)).toEqual([0]);
    expect(poseSlices(-1)).toEqual([0]);
    expect(poseSlices(Number.NaN)).toEqual([0]);
  });
});
