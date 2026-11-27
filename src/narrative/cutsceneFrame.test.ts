import { describe, expect, it } from 'vitest';
import type { CamPose, Vec3 } from './cutscene';
import { CUT_FRAME, liftOverSubtitle, subtitleBoxScale, subtitleLimitFor } from './cutsceneFrame';

/** NDC y of a world point for a pose (the same pinhole model as a three.js PerspectiveCamera). */
function ndcY(pose: CamPose, p: Vec3): number {
  const f = norm([pose.target[0] - pose.pos[0], pose.target[1] - pose.pos[1], pose.target[2] - pose.pos[2]]);
  const r = norm([f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0]);
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const d: Vec3 = [p[0] - pose.pos[0], p[1] - pose.pos[1], p[2] - pose.pos[2]];
  const depth = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
  const y = d[0] * u[0] + d[1] * u[1] + d[2] * u[2];
  return y / (depth * Math.tan((pose.fov * Math.PI) / 360));
}
function norm(a: Vec3): Vec3 {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
}
/** The corners of a 9 x 12 x 23 cm box on the floor at x, z (the ratScreen proxy). */
function ratBox(x: number, z: number): Vec3[] {
  const out: Vec3[] = [];
  for (const lx of [-0.045, 0.045]) for (const ly of [0, 0.12]) for (const lz of [-0.13, 0.1]) out.push([x + lx, ly, z + lz]);
  return out;
}

describe('liftOverSubtitle (P2-174)', () => {
  it('leaves a rat that is already above the line alone', () => {
    const pose: CamPose = { pos: [0, 0.2, 0.8], target: [0, 0.05, 0], fov: 50 };
    const r = liftOverSubtitle(pose, ratBox(0, 0), 16 / 9);
    expect(r.tilt).toBe(0);
    expect(r.pose).toBe(pose);
  });

  it('tips the view down so the rat rises to the line exactly (the TEST_cut s2 case: high camera looking past it)', () => {
    // Camera 0.55 m up behind the rat, looking at a candle 1 m beyond it: the rat sits at the bottom edge.
    const pose: CamPose = { pos: [0, 0.55, 0.85], target: [0, 0.4, -1.2], fov: 50 };
    const pts = ratBox(0, 0);
    const lowBefore = Math.min(...pts.map((p) => ndcY(pose, p)));
    expect(lowBefore).toBeLessThan(CUT_FRAME.limit);
    const r = liftOverSubtitle(pose, pts, 16 / 9);
    expect(r.tilt).toBeGreaterThan(0);
    const low = Math.min(...pts.map((p) => ndcY(r.pose, p)));
    expect(low).toBeCloseTo(CUT_FRAME.limit, 4);
    expect(Math.max(...pts.map((p) => ndcY(r.pose, p)))).toBeLessThan(CUT_FRAME.top);
    // The camera does not move, only its aim; the aim comes in to the rat's depth and stays over the floor.
    expect(r.pose.pos).toEqual(pose.pos);
    const d0 = Math.hypot(pose.target[0] - pose.pos[0], pose.target[1] - pose.pos[1], pose.target[2] - pose.pos[2]);
    const d1 = Math.hypot(r.pose.target[0] - r.pose.pos[0], r.pose.target[1] - r.pose.pos[1], r.pose.target[2] - r.pose.pos[2]);
    expect(d1).toBeLessThan(d0);
    expect(r.pose.target[1]).toBeGreaterThan(0);
    expect(r.pose.fov).toBe(pose.fov);
  });

  it('caps the tilt so the rat top stays under the letterbox', () => {
    // Very close and low: the rat fills the frame, it cannot get its bottom above the line without its top leaving.
    const pose: CamPose = { pos: [0, 0.1, 0.22], target: [0, 0.1, -1], fov: 50 };
    const pts = ratBox(0, 0);
    const r = liftOverSubtitle(pose, pts, 16 / 9);
    expect(Math.max(...pts.map((p) => ndcY(r.pose, p)))).toBeLessThanOrEqual(CUT_FRAME.top + 1e-6);
  });

  it('ignores a rat that is not in the frame (behind, off to a side, under the bottom edge)', () => {
    const behind: CamPose = { pos: [0, 0.3, -0.5], target: [0, 0.3, -2], fov: 50 };
    expect(liftOverSubtitle(behind, ratBox(0, 0), 16 / 9).tilt).toBe(0);
    const side: CamPose = { pos: [0, 0.3, 1], target: [-3, 0.2, 0], fov: 50 };
    expect(liftOverSubtitle(side, ratBox(0, 0), 16 / 9).tilt).toBe(0);
    const under: CamPose = { pos: [0, 0.6, 0.4], target: [0, 0.9, -1.5], fov: 50 };
    expect(Math.max(...ratBox(0, 0).map((p) => ndcY(under, p)))).toBeLessThan(-1);
    expect(liftOverSubtitle(under, ratBox(0, 0), 16 / 9).tilt).toBe(0);
  });
});

describe('subtitleLimitFor (P7-411)', () => {
  it('is the old limit at 100 percent and rises with the text size', () => {
    expect(subtitleLimitFor(1)).toBe(CUT_FRAME.limit);
    expect(subtitleLimitFor(1.25)).toBeCloseTo(-0.5325, 4);
    expect(subtitleLimitFor(1.5)).toBeCloseTo(-0.465, 4);
    expect(subtitleLimitFor(Number.NaN)).toBe(CUT_FRAME.limit);
    expect(subtitleLimitFor(0.5)).toBe(CUT_FRAME.limit);
  });
  it('tips more at 150 percent so the rat clears the taller box', () => {
    const pose: CamPose = { pos: [0, 0.55, 0.85], target: [0, 0.4, -1.2], fov: 50 };
    const pts = ratBox(0, 0);
    const big = liftOverSubtitle(pose, pts, 16 / 9, { ...CUT_FRAME, limit: subtitleLimitFor(1.5) });
    const base = liftOverSubtitle(pose, pts, 16 / 9);
    expect(big.tilt).toBeGreaterThan(base.tilt);
    expect(Math.min(...pts.map((p) => ndcY(big.pose, p)))).toBeGreaterThanOrEqual(subtitleLimitFor(1.5) - 1e-6);
  });
});

describe('subtitleBoxScale (P7-430)', () => {
  it('multiplies Text size by the Subtitle size ratio, never under the text size', () => {
    expect(subtitleBoxScale(100, 'medium')).toBe(1);
    expect(subtitleBoxScale(150, 'medium')).toBe(1.5);
    expect(subtitleBoxScale(100, 'small')).toBe(1);
    expect(subtitleBoxScale(150, 'small')).toBe(1.5);
    expect(subtitleBoxScale(100, 'large')).toBeCloseTo(27 / 21, 6);
    expect(subtitleBoxScale(150, 'large')).toBeCloseTo(1.5 * (27 / 21), 6);
    expect(subtitleBoxScale(Number.NaN, 'odd')).toBe(1);
  });
  it('keeps the rat higher for Large, and higher again with 150 percent', () => {
    const lim = (pct: number, size: string) => subtitleLimitFor(subtitleBoxScale(pct, size));
    expect(lim(150, 'medium')).toBeCloseTo(-0.465, 4);
    expect(lim(100, 'large')).toBeGreaterThan(lim(100, 'medium'));
    expect(lim(150, 'large')).toBeGreaterThan(lim(150, 'medium'));
    expect(lim(150, 'large')).toBeGreaterThan(lim(100, 'large'));
    const pose: CamPose = { pos: [0, 0.55, 0.85], target: [0, 0.4, -1.2], fov: 50 };
    const pts = ratBox(0, 0);
    const both = liftOverSubtitle(pose, pts, 16 / 9, { ...CUT_FRAME, limit: lim(150, 'large') });
    expect(Math.min(...pts.map((p) => ndcY(both.pose, p)))).toBeGreaterThanOrEqual(lim(150, 'large') - 1e-6);
  });
});
