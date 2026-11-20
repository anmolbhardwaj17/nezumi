import { describe, expect, it } from 'vitest';
import { POSE_CALLS, POSE_SLICE, POSE_STEP_M, poseSlices } from './poseSlices';

const sum = (a: number[]): number => a.reduce((s, x) => s + x, 0);
const STEP = 1 / 60;

describe('poseSlices (P6-072, P6-075)', () => {
  it('keeps a normal frame whole: 1 step at scale 1, 4 steps of a walk at scale 4', () => {
    expect(poseSlices(STEP, 0.02, STEP)).toEqual([STEP]);
    expect(poseSlices(4 * STEP, 0.03, STEP)).toEqual([4 * STEP]);
    expect(poseSlices(POSE_SLICE)).toEqual([POSE_SLICE]);
  });

  it('a 60 Hz frame is one call however far it moved: a sprint (4.3 cm), a fast fall (6 cm)', () => {
    expect(poseSlices(STEP, 2.6 * STEP, STEP)).toEqual([STEP]);
    expect(poseSlices(STEP, 0.06, STEP)).toEqual([STEP]);
  });

  it('a sprint frame of 4 steps at scale 4 (17 cm) is one call a step', () => {
    const s = poseSlices(4 * STEP, 4 * 2.6 * STEP, STEP);
    expect(s.length).toBe(4);
    for (const x of s) expect(x).toBeCloseTo(STEP, 12);
  });

  it('poses all of a loaded frame (12 steps, 0.2 s) in slices of at most POSE_SLICE', () => {
    const s = poseSlices(12 * STEP, 0, STEP);
    expect(s.length).toBe(2);
    expect(sum(s)).toBeCloseTo(0.2, 12);
    for (const x of s) expect(x).toBeLessThanOrEqual(POSE_SLICE + 1e-12);
  });

  it('cuts a loaded frame whose drawn feet moved far into slices of at most POSE_STEP_M', () => {
    // The M44 stand post at 0.7 m/s: a loaded frame of 12 steps moves the feet 0.14 m.
    const s = poseSlices(12 * STEP, 0.14, STEP);
    expect(s.length).toBe(Math.ceil(0.14 / POSE_STEP_M));
    expect(sum(s)).toBeCloseTo(0.2, 12);
    expect(0.14 / s.length).toBeLessThanOrEqual(POSE_STEP_M);
  });

  it('caps the calls at POSE_CALLS (a teleport, a long hitch)', () => {
    expect(poseSlices(12 * STEP, 25, STEP).length).toBe(POSE_CALLS);
    const s = poseSlices(2, 0);
    expect(s.length).toBe(POSE_CALLS);
    expect(sum(s)).toBeCloseTo(POSE_CALLS * POSE_SLICE, 12);
  });

  it('gives one zero step for a held sim or a bad value', () => {
    expect(poseSlices(0, 1)).toEqual([0]);
    expect(poseSlices(-1)).toEqual([0]);
    expect(poseSlices(Number.NaN)).toEqual([0]);
    expect(poseSlices(STEP, Number.NaN, STEP)).toEqual([STEP]);
    expect(poseSlices(STEP, 1, Number.NaN)).toEqual([STEP]);
  });
});
