import { describe, expect, it } from 'vitest';
import { accelTau, classifyLanding, landingNoiseMul, releaseCut, simulateJump, stepVelocity, type V2 } from './motion';
import { LANDING, MOVE } from './moveTuning';
import { MOVE_PRESETS } from './movePresets';

const DT = 1 / 60;
const len = (v: V2): number => Math.hypot(v[0], v[1]);

/** Steps until the speed reaches `frac` of the target from standstill; returns seconds. */
function timeTo(frac: number, target: V2, o: { air?: boolean } = {}): number {
  let v: V2 = [0, 0];
  for (let k = 1; k < 400; k++) {
    v = stepVelocity(v, target, DT, { air: o.air === true, stick: true });
    if (len(v) >= frac * len(target)) return k * DT;
  }
  return Infinity;
}

describe('ground momentum (P2-057, TECH.md Run and momentum)', () => {
  it('reaches 90% of a walk in about 0.12 s and of a gallop in about 0.30 s', () => {
    expect(timeTo(0.9, [0, MOVE.speed.walk])).toBeGreaterThanOrEqual(0.08);
    expect(timeTo(0.9, [0, MOVE.speed.walk])).toBeLessThanOrEqual(0.16);
    expect(timeTo(0.9, [0, MOVE.speed.sprint])).toBeGreaterThanOrEqual(0.24);
    expect(timeTo(0.9, [0, MOVE.speed.sprint])).toBeLessThanOrEqual(0.36);
    expect(accelTau(MOVE.speed.sneak)).toBe(MOVE_PRESETS.snappy.ground.tauWalk);
  });

  it('stops from a gallop within 0.2 s with a 0.08 to 0.20 m skid', () => {
    let v: V2 = [0, MOVE.speed.sprint];
    let d = 0;
    let t = 0;
    while (len(v) > 0.02 && t < 1) {
      v = stepVelocity(v, [0, 0], DT, { stick: false });
      d += len(v) * DT;
      t += DT;
    }
    expect(t).toBeLessThanOrEqual(0.2);
    expect(d).toBeGreaterThanOrEqual(0.08);
    expect(d).toBeLessThanOrEqual(0.2);
  });

  it('a 180 degree reverse at a gallop has half the speed the other way within 0.25 s', () => {
    let v: V2 = [0, MOVE.speed.sprint];
    let t = 0;
    while (-v[1] < 0.5 * MOVE.speed.sprint && t < 1) {
      v = stepVelocity(v, [0, -MOVE.speed.sprint], DT, { stick: true });
      t += DT;
    }
    expect(t).toBeLessThanOrEqual(0.25);
  });

  it('air control: at least 60% of the ground acceleration, a full reverse flips the sign fast, a released stick keeps momentum', () => {
    const ground = timeTo(0.5, [0, MOVE.speed.walk]);
    const air = timeTo(0.5, [0, MOVE.speed.walk], { air: true });
    expect(ground / air).toBeGreaterThanOrEqual(0.6);
    for (const [from, limit] of [
      [MOVE.speed.walk, 0.25],
      [MOVE.speed.sprint, 0.4],
    ] as const) {
      let v: V2 = [0, from];
      let t = 0;
      while (v[1] > 0 && t < 1) {
        v = stepVelocity(v, [0, -from], DT, { air: true, stick: true });
        t += DT;
      }
      expect(t).toBeLessThanOrEqual(limit);
    }
    let v: V2 = [0, MOVE.speed.sprint];
    for (let i = 0; i < 30; i++) v = stepVelocity(v, [0, 0], DT, { air: true, stick: false });
    expect(v[1]).toBeGreaterThan(MOVE.speed.sprint - 0.7);
  });
});

describe('jump arcs from the tuning table (P2-057, TECH.md Jump)', () => {
  it('a tap (0.08 s or less) tops out near 0.20 m, a full hold near 0.50 m 0.26 to 0.34 s after take off', () => {
    for (const hold of [DT, 0.05, 0.08]) {
      const a = simulateJump(hold).apex;
      expect(a).toBeGreaterThanOrEqual(0.17);
      expect(a).toBeLessThanOrEqual(0.23);
    }
    const full = simulateJump(0.3);
    expect(full.apex).toBeGreaterThanOrEqual(0.46);
    expect(full.apex).toBeLessThanOrEqual(0.54);
    expect(full.timeToApex).toBeGreaterThanOrEqual(0.26);
    expect(full.timeToApex).toBeLessThanOrEqual(0.34);
    // Holding past the full hold changes nothing.
    expect(simulateJump(0.6).apex).toBeCloseTo(full.apex, 6);
  });

  it('partial hold: the apex grows monotonically with the hold time between a tap and a full jump', () => {
    const holds = [0.05, 0.1, 0.15, 0.2, 0.25];
    const apexes = holds.map((h) => simulateJump(h).apex);
    for (let i = 1; i < apexes.length; i++) expect(apexes[i] as number).toBeGreaterThan((apexes[i - 1] as number) + 0.002);
    // And every finer step too (no plateau, no dip).
    let last = 0;
    for (let h = 0.09; h <= 0.25 + 1e-9; h += DT) {
      const a = simulateJump(h).apex;
      expect(a).toBeGreaterThan(last);
      last = a;
    }
  });

  it('the double jump at the apex adds 0.25 m (+-0.04), apex 0.72 m (+-0.05) from flat floor', () => {
    const full = simulateJump(0.3);
    const d = simulateJump(0.25, { double: full.timeToApex + DT });
    expect(d.doubleFrom).not.toBeNull();
    expect(d.apex - (d.doubleFrom as number)).toBeGreaterThanOrEqual(0.21);
    expect(d.apex - (d.doubleFrom as number)).toBeLessThanOrEqual(0.29);
    expect(d.apex).toBeGreaterThanOrEqual(0.67);
    expect(d.apex).toBeLessThanOrEqual(0.77);
    // Highest reach with a ledge grab (top 0.14 over the feet) is 0.86 m or more but under 0.9 m.
    expect(d.apex + 0.14).toBeGreaterThanOrEqual(0.86);
    expect(d.apex + 0.14).toBeLessThan(0.9);
  });

  it('long jump: a full jump at a gallop flies 1.0 to 1.3 m, with the double jump 1.5 to 1.9 m, never 2.2 m', () => {
    const full = simulateJump(0.3);
    expect(full.air * MOVE.speed.sprint).toBeGreaterThanOrEqual(1.0);
    expect(full.air * MOVE.speed.sprint).toBeLessThanOrEqual(1.3);
    const d = simulateJump(0.25, { double: full.timeToApex + DT });
    expect(d.air * MOVE.speed.sprint).toBeGreaterThanOrEqual(1.5);
    expect(d.air * MOVE.speed.sprint).toBeLessThanOrEqual(1.9);
    // The latest possible double jump (just before touching down) still falls short of 2.2 m.
    const late = simulateJump(0.3, { double: full.air - DT });
    expect(late.air * MOVE.speed.sprint).toBeLessThan(2.2 - 0.05);
  });

  it('release cut never raises the speed and does nothing after the full hold', () => {
    expect(releaseCut(2, 0.1, 0.25)).toBeLessThanOrEqual(2);
    expect(releaseCut(2, MOVE.jump.holdFull, 0.4)).toBe(2);
    expect(releaseCut(-1, 0.05, 0.1)).toBe(-1);
  });
});

describe('landing classes at the band edges (P2-058, TECH.md Landings and falls)', () => {
  it('0.59 normal, 0.61 roll or crouch, 2.49 roll, 2.51 hard, 5.99 hard, 6.01 knocked out', () => {
    expect(classifyLanding(0.59, 1.1)).toBe('normal');
    expect(classifyLanding(0.59, 0)).toBe('normal');
    expect(classifyLanding(0.61, 1.1)).toBe('roll');
    expect(classifyLanding(0.61, 0.3)).toBe('crouch');
    expect(classifyLanding(2.49, 1.1)).toBe('roll');
    expect(classifyLanding(2.49, 0.2)).toBe('crouch');
    expect(classifyLanding(2.5, 1.1)).toBe('roll');
    expect(classifyLanding(2.51, 1.1)).toBe('hard');
    expect(classifyLanding(5.99, 2)).toBe('hard');
    expect(classifyLanding(6.01, 0)).toBe('knockout');
    // The roll needs 0.6 m/s.
    expect(classifyLanding(1.0, LANDING.rollSpeed)).toBe('roll');
    expect(classifyLanding(1.0, LANDING.rollSpeed - 0.01)).toBe('crouch');
  });

  it('noise multipliers: roll x0.7, hard x1.5, soft x0.6 stacking with the roll', () => {
    expect(landingNoiseMul('normal', false)).toBe(1);
    expect(landingNoiseMul('roll', false)).toBeCloseTo(0.7, 6);
    expect(landingNoiseMul('hard', false)).toBeCloseTo(1.5, 6);
    expect(landingNoiseMul('normal', true)).toBeCloseTo(0.6, 6);
    expect(landingNoiseMul('roll', true)).toBeCloseTo(0.42, 6);
    expect(landingNoiseMul('knockout', false)).toBe(0);
  });
});
