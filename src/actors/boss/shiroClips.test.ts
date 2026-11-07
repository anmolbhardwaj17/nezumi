import { describe, expect, it } from 'vitest';
import { catLook } from '../cat/catLook';
import { emptyPaws, emptyPlan, gaitRig, solvePlan } from '../cat/catGait';
import { emptyCatPose } from '../cat/catPoses';
import { clipLength, clipPlan, SHIRO_CLIPS } from './shiroClips';

// P6-028: every clip at every step: no NaN, and the planted paws reach their goals.

const G = gaitRig(catLook('shiro').rig);
const PLANTED: readonly string[] = ['swipe_tell', 'swipe', 'pin', 'shake'];

describe('Shiro boss clips', () => {
  for (const clip of SHIRO_CLIPS) {
    it(`${clip} solves`, () => {
      const plan = emptyPlan();
      const pose = emptyCatPose();
      const paws = emptyPaws();
      const end = Math.max(1, clipLength(clip));
      for (let t = 0; t <= end + 0.01; t += 1 / 30) {
        clipPlan(G, clip, t, t + 0.3, plan);
        solvePlan(G, plan, pose, paws);
        for (const v of pose.rot) expect(Number.isFinite(v)).toBe(true);
        for (const leg of ['LF', 'RF', 'LH', 'RH'] as const) {
          // A paw on the floor within 1 cm of its goal, a free or thrown paw within 3 cm.
          expect(paws[leg].miss, `${clip} ${leg} t ${t.toFixed(2)}`).toBeLessThan(PLANTED.includes(clip) ? 0.012 : 0.03);
        }
      }
    });
  }
  it('the same input gives the same plan', () => {
    const a = emptyPlan();
    const b = emptyPlan();
    clipPlan(G, 'slam', 0.7, 3.1, a);
    clipPlan(G, 'slam', 0.7, 3.1, b);
    expect(Array.from(a.pose.rot)).toEqual(Array.from(b.pose.rot));
    expect(a.legs).toEqual(b.legs);
  });
});
