import { describe, expect, it } from 'vitest';
import { applyTired, GALLOP_STRIDE, gallopStride, lerpPose, neutralPose, pickLocomotion, POSE_KEYS, RAT_STATES, RUN_FROM, RUN_HOLD, solveGait, STRIDE, TIRED } from './gait';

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

describe('P4-072 sprint is always the gallop', () => {
  it('sprint picks the gallop at any moving speed, and a slowing gallop holds down to RUN_HOLD', () => {
    for (const v of [0.1, 0.5, 0.9, 1.2, 2.6]) expect(pickLocomotion({ speed: v, sprint: true })).toBe('run');
    expect(pickLocomotion({ speed: 1.25 })).toBe('walk');
    expect(pickLocomotion({ speed: 1.25 }, true)).toBe('run');
    expect(pickLocomotion({ speed: RUN_HOLD - 0.01 }, true)).toBe('walk');
    expect(RUN_HOLD).toBeGreaterThan(1.1);
    expect(RUN_HOLD).toBeLessThan(RUN_FROM);
  });

  it('a slow gallop is a short, slow bound: the stride shortens but the cycle rate still falls with the speed', () => {
    expect(gallopStride(GALLOP_STRIDE.full)).toBe(1);
    expect(gallopStride(2.6)).toBe(1);
    expect(gallopStride(0.2)).toBeCloseTo(GALLOP_STRIDE.min, 9);
    let lastRate = Infinity;
    for (let v = 2.6; v >= 0.3; v -= 0.1) {
      const rate = v / (0.3 * gallopStride(v));
      expect(rate).toBeLessThan(lastRate);
      lastRate = rate;
      // Never quicker than the full speed gallop's cycle, never a full stride's legs crawling.
      expect(rate).toBeLessThanOrEqual(2.6 / 0.3 + 1e-9);
    }
  });

  it('the tired look hangs the head, puts the ears back and leaves a still pose untouched at weight 0', () => {
    const a = solveGait('walk', 1, 0.5);
    const b = applyTired({ ...a }, 1, 0.5);
    expect(b.headPitch - a.headPitch).toBeGreaterThan(0.1);
    expect(b.earBack).toBeGreaterThan(a.earBack);
    expect(b.tailLift).toBeLessThan(a.tailLift);
    expect(applyTired({ ...a }, 0, 0.5)).toEqual(a);
    // The pant moves the chest over time.
    const chest = Array.from({ length: 20 }, (_, i) => applyTired({ ...a }, 1, 0.5 + i / (20 * TIRED.panthz)).chestPitch);
    expect(Math.max(...chest) - Math.min(...chest)).toBeGreaterThan(TIRED.pant);
  });
});
