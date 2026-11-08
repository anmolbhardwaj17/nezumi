import { describe, expect, it } from 'vitest';
import { POSE_CALLS, POSE_SLICE, POSE_STEP_M, poseSlices } from './poseSlices';

const sum = (a: number[]): number => a.reduce((s, x) => s + x, 0);

describe('poseSlices (P6-072)', () => {
  it('keeps a normal frame whole: 1 step at scale 1, 4 steps of a walk at scale 4', () => {
    expect(poseSlices(1 / 60, 0.02)).toEqual([1 / 60]);
    expect(poseSlices(4 / 60, 0.03)).toEqual([4 / 60]);
    expect(poseSlices(POSE_SLICE)).toEqual([POSE_SLICE]);
  });

  it('poses all of a loaded frame (12 steps, 0.2 s) in slices of at most POSE_SLICE', () => {
    const s = poseSlices(12 / 60);
    expect(s.length).toBe(2);
    expect(sum(s)).toBeCloseTo(0.2, 12);
    for (const x of s) expect(x).toBeLessThanOrEqual(POSE_SLICE + 1e-12);
  });

  it('cuts a frame whose drawn feet moved far into slices of at most POSE_STEP_M (the surface follow lead limit)', () => {
    // The M44 stand post at 0.7 m/s: a loaded frame of 12 steps moves the feet 0.14 m.
    const s = poseSlices(12 / 60, 0.14);
    expect(s.length).toBe(Math.ceil(0.14 / POSE_STEP_M));
    expect(sum(s)).toBeCloseTo(0.2, 12);
    expect(0.14 / s.length).toBeLessThanOrEqual(POSE_STEP_M);
  });

  it('caps the calls at POSE_CALLS (a teleport, a long hitch)', () => {
    expect(poseSlices(1 / 60, 25).length).toBe(POSE_CALLS);
    const s = poseSlices(2, 0);
    expect(s.length).toBe(POSE_CALLS);
    expect(sum(s)).toBeCloseTo(POSE_CALLS * POSE_SLICE, 12);
  });

  it('gives one zero step for a held sim or a bad value', () => {
    expect(poseSlices(0, 1)).toEqual([0]);
    expect(poseSlices(-1)).toEqual([0]);
    expect(poseSlices(Number.NaN)).toEqual([0]);
    expect(poseSlices(1 / 60, Number.NaN)).toEqual([1 / 60]);
  });
});
