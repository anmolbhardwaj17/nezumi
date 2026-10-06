import { describe, expect, it } from 'vitest';
import { lerpPose, neutralPose, pickLocomotion, POSE_KEYS, RAT_STATES, solveGait, STRIDE } from './gait';

describe('pickLocomotion', () => {
  it('picks idle, sneak, walk, run and air', () => {
    expect(pickLocomotion({ speed: 0 })).toBe('idle');
    expect(pickLocomotion({ speed: 0.4, sneak: true })).toBe('sneak');
    expect(pickLocomotion({ speed: 0.9 })).toBe('walk');
    expect(pickLocomotion({ speed: 1.8, sprint: true })).toBe('run');
    expect(pickLocomotion({ speed: 1.5 })).toBe('run');
    expect(pickLocomotion({ speed: 0.9, airborne: true })).toBe('air');
  });
});

describe('solveGait', () => {
  it('returns finite numbers for every state and phase', () => {
    for (const s of RAT_STATES) {
      for (let i = 0; i < 20; i++) {
        const p = solveGait(s, i * 0.7, i * 0.31);
        for (const k of POSE_KEYS) expect(Number.isFinite(p[k])).toBe(true);
      }
      expect(STRIDE[s]).toBeGreaterThan(0);
    }
  });

  it('walk alternates diagonal legs and run swings farther than walk', () => {
    const a = solveGait('walk', 0, 0);
    const b = solveGait('walk', Math.PI, 0);
    expect(a.flUp - a.frUp).toBeGreaterThan(0.5);
    expect(b.flUp - b.frUp).toBeLessThan(-0.5);
    const range = (state: 'walk' | 'run'): number => {
      let lo = 9;
      let hi = -9;
      for (let i = 0; i < 64; i++) {
        const v = solveGait(state, (i / 64) * Math.PI * 2, 0).hlUp;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return hi - lo;
    };
    expect(range('run')).toBeGreaterThan(range('walk'));
  });

  it('sneak sits lower than walk and climb tips the nose up', () => {
    expect(solveGait('sneak', 0, 0).bob).toBeLessThan(solveGait('walk', 0, 0).bob);
    expect(solveGait('climb', 0, 0).hipsPitch).toBeLessThan(-0.8);
  });

  it('lerpPose blends and keeps the keys', () => {
    const a = neutralPose();
    const b = neutralPose();
    b.bob = 1;
    lerpPose(a, b, 0.25);
    expect(a.bob).toBeCloseTo(0.25);
  });
});
