import { describe, expect, it } from 'vitest';
import { MOVE_PRESETS } from './movePresets';
import { MOVE } from './moveTuning';
import { BODY, bankTarget, gatherStep, gatherTakeoff, leanTarget, newBodyWeight, recoverFor, runEnvelope, squashGain, stepBodyWeight, type BodyInput } from './bodyWeight';

const W = MOVE_PRESETS.weighty;
const S = MOVE_PRESETS.snappy;
const DT = 1 / 60;
const DEG = 180 / Math.PI;
const input = (o: Partial<BodyInput> = {}): BodyInput => ({ vel: [0, 0], facing: 0, yawRate: 0, ground: true, stick: 0, turning: false, sprint: false, ...o });

describe('body weight (P2-103)', () => {
  it('banks into a full stick turn by the preset numbers, none straight, none in Snappy', () => {
    const sprint = bankTarget(MOVE.speed.sprint, (W.turn.sprint / DEG), W) * DEG;
    const walk = bankTarget(MOVE.speed.walk, (W.turn.walk / DEG), W) * DEG;
    expect(sprint).toBeGreaterThan(W.body.bankSprint * 0.95);
    expect(sprint).toBeLessThanOrEqual(W.body.bankSprint * BODY.bankOver + 1e-9);
    expect(walk).toBeGreaterThan(W.body.bankWalk * 0.95);
    expect(bankTarget(MOVE.speed.sprint, 0, W)).toBe(0);
    expect(bankTarget(MOVE.speed.sprint, 3, S)).toBe(0);
    // Into the turn: a left turn (positive yaw rate) rolls the left side down (positive).
    expect(bankTarget(1.5, 2, W)).toBeGreaterThan(0);
    expect(bankTarget(1.5, -2, W)).toBeLessThan(0);
  });

  it('the hips follow the shoulders with the preset lag', () => {
    const b = newBodyWeight();
    const inp = input({ vel: [0, MOVE.speed.sprint], yawRate: W.turn.sprint / DEG });
    let tS = -1;
    let tH = -1;
    const target = bankTarget(MOVE.speed.sprint, W.turn.sprint / DEG, W);
    for (let i = 1; i <= 60; i++) {
      stepBodyWeight(b, inp, DT, W);
      if (tS < 0 && b.bankS >= 0.63 * target) tS = i * DT;
      if (tH < 0 && b.bankH >= 0.63 * target) tH = i * DT;
    }
    expect(tH - tS).toBeGreaterThanOrEqual(0.04);
    expect(tH - tS).toBeLessThanOrEqual(0.1);
  });

  it('leans forward speeding up, back braking, half at a walk', () => {
    expect(leanTarget(5, W) * DEG).toBeGreaterThan(4);
    expect(leanTarget(-8, W) * DEG).toBeLessThan(-4);
    expect(leanTarget(5, S)).toBe(0);
    const b = newBodyWeight();
    stepBodyWeight(b, input({ vel: [0, 0], stick: 0 }), DT, W);
    stepBodyWeight(b, input({ vel: [0, 0.1], stick: 1 }), DT, W);
    const walk = b.lean;
    const c = newBodyWeight();
    stepBodyWeight(c, input({ vel: [0, 0], stick: 0, sprint: true }), DT, W);
    stepBodyWeight(c, input({ vel: [0, 0.1], stick: 1, sprint: true }), DT, W);
    expect(walk).toBeCloseTo(c.lean * BODY.walkLean, 6);
  });

  it('a start from standing dips the hips more than 1 mm on the first step, back up by the end of the gather', () => {
    // Every preset, Snappy too (P2-069): the next-frame rule needs a 1 mm dip on the first step; Snappy stays at 2 mm or less.
    for (const p of Object.values(MOVE_PRESETS)) expect(runEnvelope(DT) * p.body.runGatherMm).toBeGreaterThan(1);
    expect(S.body.runGatherMm).toBeLessThanOrEqual(2);
    expect(runEnvelope(BODY.runGatherPeak)).toBeCloseTo(1, 6);
    expect(runEnvelope(BODY.runGatherTime)).toBe(0);
    const b = newBodyWeight();
    stepBodyWeight(b, input(), DT, W);
    stepBodyWeight(b, input({ stick: 1, vel: [0, 0.05] }), DT, W);
    expect(b.drop * 1000).toBeGreaterThan(1);
    for (let i = 0; i < 12; i++) stepBodyWeight(b, input({ stick: 1, vel: [0, 0.5] }), DT, W);
    expect(b.drop).toBe(0);
  });

  it('the jump gather sinks a step at a time and lets go after take off', () => {
    const b = newBodyWeight();
    const n = W.body.gatherSteps;
    for (let k = 1; k <= n; k++) {
      gatherStep(b, k, n, W);
      stepBodyWeight(b, input(), DT, W);
      expect(b.drop * 1000).toBeCloseTo((W.body.jumpGatherMm * k) / n, 6);
    }
    gatherTakeoff(b);
    for (let i = 0; i < 12; i++) stepBodyWeight(b, input({ ground: false }), DT, W);
    expect(b.drop * 1000).toBeLessThan(0.1);
  });

  it('landing recovery: none under 0.25 m, linear above, about 0.08 s at 0.4 m; squash grows with the fall', () => {
    expect(recoverFor(0.2, W)).toBe(0);
    expect(recoverFor(0.4, W)).toBeGreaterThan(0.06);
    expect(recoverFor(0.4, W)).toBeLessThan(0.1);
    expect(recoverFor(0.25, W)).toBeCloseTo(0.05, 2);
    expect(recoverFor(0.6, W)).toBeCloseTo(0.11, 2);
    expect(recoverFor(0.4, S)).toBe(0);
    expect(squashGain(0.5, W) / squashGain(0.2, W)).toBeGreaterThanOrEqual(W.body.squashRatio);
    expect(squashGain(0.5, S)).toBe(1);
  });

  it('a hard slow down flicks the tail up and it springs back to rest', () => {
    const b = newBodyWeight();
    let v: number = MOVE.speed.sprint;
    let peak = 0;
    for (let i = 0; i < 25; i++) {
      v = Math.max(0, v - 10 * DT);
      stepBodyWeight(b, input({ vel: [0, v] }), DT, W);
      peak = Math.max(peak, b.tail);
    }
    expect(peak * DEG).toBeGreaterThan(W.body.tailFlick * 0.5);
    for (let i = 0; i < 60; i++) stepBodyWeight(b, input(), DT, W);
    expect(Math.abs(b.tail) * DEG).toBeLessThan(0.5);
  });
});
