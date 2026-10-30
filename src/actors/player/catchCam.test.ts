import { describe, expect, it } from 'vitest';
import { CATCH_CAM, bisector, projectNdc, solveCatchCam, type CatchCamWorld, type V3 } from './catchCam';

const open: CatchCamWorld = { free: () => true, sweep: () => true, sees: () => true };
const ASPECT = 16 / 9;

const inSafe = (n: readonly number[]): boolean => Math.abs(n[0] ?? 9) <= CATCH_CAM.safe && Math.abs(n[1] ?? 9) <= CATCH_CAM.safe;

describe('catch cam framing (P5-054)', () => {
  it('projects onto the frame centre along the look', () => {
    const n = projectNdc([0, 0, 0], [0, 0, 1], [0, 0, 2], 60, ASPECT);
    expect(n?.[0]).toBeCloseTo(0, 6);
    expect(n?.[1]).toBeCloseTo(0, 6);
    expect(projectNdc([0, 0, 0], [0, 0, 1], [0, 0, -2], 60, ASPECT)).toBeNull();
    // Three looking down +z puts +x on the screen left.
    expect(projectNdc([0, 0, 0], [0, 0, 1], [1, 0, 2], 60, ASPECT)?.[0]).toBeLessThan(0);
    expect(bisector([0, 0, 0], [0, 5, 0.01], [0, 5, -0.01])).toBeNull();
  });

  it("frames a cook's face and the rat under him, both in the safe box, from the rat's side", () => {
    const rat: V3 = [0, 0.05, 0];
    const face: V3 = [0.35, 1.58, 0.1];
    const pose = solveCatchCam(rat, [face], ASPECT, open);
    expect(pose).not.toBeNull();
    if (!pose) return;
    const fwd = bisector(pose.pos, rat, face);
    expect(fwd).not.toBeNull();
    if (!fwd) return;
    expect(inSafe(projectNdc(pose.pos, fwd, rat, pose.fov, ASPECT) ?? [9, 9])).toBe(true);
    expect(inSafe(projectNdc(pose.pos, fwd, face, pose.fov, ASPECT) ?? [9, 9])).toBe(true);
    // On the rat's side: further from the cook than the rat is.
    const dc = Math.hypot(pose.pos[0] - face[0], pose.pos[2] - face[2]);
    expect(dc).toBeGreaterThan(Math.hypot(rat[0] - face[0], rat[2] - face[2]));
  });

  it('frames a cat at the rat close in, and a lens far up the wall from behind the rat', () => {
    const rat: V3 = [1, 0.95, 2];
    const cat = solveCatchCam(rat, [[1.15, 1.12, 2.05]], ASPECT, open);
    expect(cat).not.toBeNull();
    expect(Math.hypot((cat?.pos[0] ?? 0) - rat[0], (cat?.pos[1] ?? 0) - rat[1], (cat?.pos[2] ?? 0) - rat[2])).toBeLessThan(1.2);
    const lens: V3 = [0.4, 2.2, 5.8];
    const cam = solveCatchCam([0.6, 0.05, 2.2], [lens], ASPECT, open);
    expect(cam).not.toBeNull();
    expect((cam?.pos[2] ?? 99) < 2.2).toBe(true); // behind the rat, the lens ahead
  });

  it('skips spots the world blocks and falls back to the next point, else null', () => {
    const rat: V3 = [0, 0.05, 0];
    const face: V3 = [0.3, 1.6, 0];
    // Only spots on the -z side are free: the pose is there.
    const half: CatchCamWorld = { free: (p) => p[2] < -0.1, sweep: () => true, sees: () => true };
    const pose = solveCatchCam(rat, [face], ASPECT, half);
    expect(pose).not.toBeNull();
    expect(pose?.pos[2] ?? 1).toBeLessThan(-0.1);
    // The face is never seen (a shelf in the way): the chest point is used.
    const chest: V3 = [0.3, 1.1, 0];
    const noFace: CatchCamWorld = { free: () => true, sweep: () => true, sees: (_a, b, what) => what === 'rat' || b[1] < 1.3 };
    const p2 = solveCatchCam(rat, [face, chest], ASPECT, noFace);
    expect(p2).not.toBeNull();
    // Nothing free anywhere: no catch cam.
    expect(solveCatchCam(rat, [face, chest], ASPECT, { free: () => false, sweep: () => true, sees: () => true })).toBeNull();
  });
});
