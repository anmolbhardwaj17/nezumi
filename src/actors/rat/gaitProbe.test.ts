import { describe, expect, it } from 'vitest';
import { GaitRecorder, isGallop } from './gaitProbe';
import { FOOT_GAITS } from './feet';
import type { RatState } from './gait';

/** Feeds a synthetic gait: touch downs at each foot's phase offset every cycle, at `hz` cycles a second, for `sec`. */
function feed(state: RatState, offs: readonly number[], hz: number, sec: number, o: { sprinting?: boolean; ik?: boolean } = {}): GaitRecorder {
  const r = new GaitRecorder();
  const dt = 1 / 60;
  let t = 0;
  let last = 0;
  for (let i = 0; i < sec * 60; i++) {
    t += dt;
    const downs: { foot: number; t: number }[] = [];
    offs.forEach((off, foot) => {
      // A touch down when the cycle passes this foot's offset.
      const a = last * hz - off;
      const b = t * hz - off;
      if (Math.floor(b) > Math.floor(a)) downs.push({ foot, t: (Math.floor(b) + off) / hz });
    });
    last = t;
    r.frame({ state, speed: 2, sprinting: o.sprinting ?? true, stance: o.ik === false ? null : [true, false, false, false], downs, dt });
  }
  return r;
}

describe('GaitRecorder (P4-072)', () => {
  it('reads the bound as a gallop: pairs together, front then hind', () => {
    const s = feed('run', FOOT_GAITS.run?.offs ?? [], 8, 2).summary();
    expect(s.pairShare).toBeGreaterThan(0.95);
    expect(s.orderShare).toBe(1);
    expect(s.blocks).toMatch(/^(FH)+F?$|^(HF)+H?$/);
    expect(isGallop(s)).toBe(true);
    expect(s.rate).toBeGreaterThan(7.5);
  });

  it('reads a trot (even sped up to a gallop rate) as not a gallop', () => {
    const s = feed('run', FOOT_GAITS.walk?.offs ?? [], 9, 2).summary();
    expect(s.pairShare).toBeLessThan(0.2);
    expect(isGallop(s)).toBe(false);
    expect(isGallop(feed('walk', FOOT_GAITS.run?.offs ?? [], 8, 2).summary())).toBe(false);
  });

  it('judges only sprint frames and fails frames with no foot IK', () => {
    expect(feed('walk', FOOT_GAITS.walk?.offs ?? [], 9, 1, { sprinting: false }).summary().frames).toBe(0);
    expect(isGallop(feed('run', FOOT_GAITS.run?.offs ?? [], 8, 2, { ik: false }).summary())).toBe(false);
  });
});
