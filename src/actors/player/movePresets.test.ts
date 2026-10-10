import { afterEach, describe, expect, it } from 'vitest';
import { clonePreset, DEFAULT_MOVE_PRESET, flattenPreset, MOVE_PRESET_NAMES, MOVE_PRESETS, setPresetValue, type MovePreset } from './movePresets';
import { activeMove, activeMoveValues, MOVE, movePresetEdited, movePresetName, setMovePreset, setMoveValue } from './moveTuning';
import { restGround, stepGround, stepVelocity, turnRateAt, type GroundMotion, type V2 } from './motion';

const DT = 1 / 60;
const DEG = 180 / Math.PI;

/**
 * The 2026-10-08 numbers as they stood in MOVE and CAM_FEEL before P2-101 (frozen copy): Snappy must be them exactly.
 * `turnRate` (rad/s), `ground` and `air.control` were in MOVE; `pullBack` in CAM_FEEL; the hard landing shake in LANDING.
 */
const OLD = {
  turnRate: 14,
  ground: { tauWalk: 0.05, tauSprint: 0.125, brake: 22 },
  air: { control: 0.65, drag: 1.2 },
  pullBack: { tauIn: 0.4 / Math.log(10), tauOut: 0.6 / Math.log(10) },
  shake: 0.5,
};

/** The pre-P2-101 `stepVelocity` and `accelTau`, verbatim (reading the frozen numbers): Snappy's motion must match it bit for bit. */
function oldAccelTau(targetSpeed: number, speedMul = 1): number {
  const walk = MOVE.speed.walk * speedMul;
  const sprint = MOVE.speed.sprint * speedMul;
  const k = Math.min(1, Math.max(0, (targetSpeed - walk) / Math.max(1e-6, sprint - walk)));
  return OLD.ground.tauWalk + (OLD.ground.tauSprint - OLD.ground.tauWalk) * k;
}
function oldStepVelocity(v: V2, target: V2, dt: number, o: { air?: boolean; stick?: boolean; speedMul?: number } = {}): V2 {
  const air = o.air === true;
  const k = air ? OLD.air.control : 1;
  const tl = Math.hypot(target[0], target[1]);
  const vl = Math.hypot(v[0], v[1]);
  if (air && o.stick === false) {
    if (vl < 1e-9) return [0, 0];
    const nl = Math.max(0, vl - OLD.air.drag * dt);
    return [(v[0] / vl) * nl, (v[1] / vl) * nl];
  }
  const dot = v[0] * target[0] + v[1] * target[1];
  if (tl >= vl - 1e-9 && dot >= 0) {
    const a = 1 - Math.exp((-dt * k) / oldAccelTau(tl, o.speedMul ?? 1));
    return [v[0] + (target[0] - v[0]) * a, v[1] + (target[1] - v[1]) * a];
  }
  const dx = target[0] - v[0];
  const dz = target[1] - v[1];
  const d = Math.hypot(dx, dz);
  const step = OLD.ground.brake * k * dt;
  if (d <= step) return [target[0], target[1]];
  return [v[0] + (dx / d) * step, v[1] + (dz / d) * step];
}

afterEach(() => {
  setMovePreset(DEFAULT_MOVE_PRESET);
});

describe('movement presets as data (P2-101)', () => {
  it('Snappy is the pre-change MOVE and CAM_FEEL numbers, key by key', () => {
    const S = MOVE_PRESETS.snappy;
    expect(S.turn.rate).toBe(OLD.turnRate);
    expect(S.ground.tauWalk).toBe(OLD.ground.tauWalk);
    expect(S.ground.tauSprint).toBe(OLD.ground.tauSprint);
    expect(S.ground.brake).toBe(OLD.ground.brake);
    expect(S.air.control).toBe(OLD.air.control);
    // The air brake was the ground brake times the air control (P2-104 made it its own number, the same for Snappy).
    expect(S.air.brake).toBe(OLD.ground.brake * OLD.air.control);
    expect(MOVE.air.drag).toBe(OLD.air.drag);
    expect(S.cam.pullTauIn).toBe(OLD.pullBack.tauIn);
    expect(S.cam.pullTauOut).toBe(OLD.pullBack.tauOut);
    expect(S.cam.shakeHard).toBe(OLD.shake);
    // The facing driven rule is off: Snappy keeps the old stick driven code path.
    expect(S.ground.facing).toBe(0);
    expect(S.body.gatherSteps).toBe(0);
    expect(S.cam.lag).toBe(0);
  });

  it('all three presets have the same keys, every value a finite number', () => {
    const keys = (p: Readonly<MovePreset>): string[] => flattenPreset(p).map(([k]) => k);
    const ref = keys(MOVE_PRESETS.snappy);
    expect(ref.length).toBeGreaterThan(30);
    for (const n of MOVE_PRESET_NAMES) {
      expect(keys(MOVE_PRESETS[n])).toEqual(ref);
      for (const [k, v] of flattenPreset(MOVE_PRESETS[n])) expect(Number.isFinite(v), `${n} ${k}`).toBe(true);
    }
    expect(MOVE_PRESET_NAMES).toEqual(['weighty', 'balanced', 'snappy']);
  });

  it('Weighty and Balanced carry the TECH.md "Movement presets" parameters', () => {
    const W = MOVE_PRESETS.weighty;
    const B = MOVE_PRESETS.balanced;
    expect([W.turn.stand, W.turn.walk, W.turn.sprint]).toEqual([330, 300, 180]);
    expect([B.turn.stand, B.turn.walk, B.turn.sprint]).toEqual([540, 480, 300]);
    expect(W.body.gatherSteps).toBe(3);
    expect(B.body.gatherSteps).toBe(2);
    // Air (P2-104): the measured shares and reverse times are checked per preset in motion.test.ts; here the order.
    expect(W.air.control).toBeLessThan(B.air.control);
    expect(B.air.control).toBeLessThan(MOVE_PRESETS.snappy.air.control);
    expect(W.air.brake).toBeLessThan(B.air.brake);
    expect(B.air.brake).toBeLessThan(MOVE_PRESETS.snappy.air.brake);
    expect(W.turn.maxStep).toBeLessThanOrEqual(12);
    expect(B.turn.maxStep).toBeLessThanOrEqual(15);
    expect(W.ground.t90Walk).toBe(0.35);
    expect(B.ground.t90Walk).toBe(0.22);
    // Camera ease: Weighty 90% of the FOV change in 0.60 to 0.80 s, Balanced 0.48 to 0.62 s; no preset is rigid but Snappy.
    expect(W.cam.pullTauIn * Math.log(10)).toBeGreaterThanOrEqual(0.6);
    expect(W.cam.pullTauIn * Math.log(10)).toBeLessThanOrEqual(0.8);
    expect(B.cam.pullTauIn * Math.log(10)).toBeGreaterThanOrEqual(0.48);
    expect(B.cam.pullTauIn * Math.log(10)).toBeLessThanOrEqual(0.62);
    expect(W.cam.lag).toBeGreaterThan(0);
  });

  it('the active preset switches, edits live and resets; clones never touch the table', () => {
    expect(movePresetName()).toBe(DEFAULT_MOVE_PRESET);
    expect(setMovePreset('weighty')).toBe(true);
    expect(activeMove().turn.sprint).toBe(180);
    expect(setMoveValue('ground.t90Walk', 0.25)).toBe(true);
    expect(activeMove().ground.t90Walk).toBe(0.25);
    expect(movePresetEdited()).toBe(true);
    expect(MOVE_PRESETS.weighty.ground.t90Walk).toBe(0.35);
    expect(setMoveValue('ground.nope', 1)).toBe(false);
    expect(setMoveValue('ground', 1)).toBe(false);
    expect(setMoveValue('ground.t90Walk', Number.NaN)).toBe(false);
    expect(setMovePreset('weighty')).toBe(true);
    expect(activeMove().ground.t90Walk).toBe(0.35);
    expect(movePresetEdited()).toBe(false);
    expect(setMovePreset('floaty')).toBe(false);
    expect(movePresetName()).toBe('weighty');
    expect(activeMoveValues().length).toBe(flattenPreset(MOVE_PRESETS.weighty).length);
    const c = clonePreset(MOVE_PRESETS.balanced);
    expect(setPresetValue(c, 'turn.walk', 1)).toBe(true);
    expect(MOVE_PRESETS.balanced.turn.walk).toBe(480);
  });

  it('Snappy motion output is identical to the pre-change rule for the same inputs', () => {
    setMovePreset('snappy');
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 4000; i++) {
      const v: V2 = [(rnd() - 0.5) * 6, (rnd() - 0.5) * 6];
      const t: V2 = rnd() < 0.2 ? [0, 0] : [(rnd() - 0.5) * 6, (rnd() - 0.5) * 6];
      const o = { air: rnd() < 0.4, stick: rnd() < 0.8, speedMul: rnd() < 0.3 ? 0.8 : 1 };
      expect(stepVelocity(v, t, DT, o)).toEqual(oldStepVelocity(v, t, DT, o));
    }
  });
});

/** Runs the facing driven ground rule with a fixed stick for n steps; `each` sees every step and the root position. */
function run(P: Readonly<MovePreset>, m: GroundMotion, dir: V2 | null, speed: number, n: number, each?: (m: GroundMotion, k: number, pos: V2, yawStep: number) => void, sneak = false, pos: V2 = [0, 0]): GroundMotion {
  for (let k = 1; k <= n; k++) {
    const prev = m.facing;
    m = stepGround(m, { dir, speed, sneak, speedMul: 1 }, DT, P);
    pos[0] += m.vel[0] * DT;
    pos[1] += m.vel[1] * DT;
    each?.(m, k, pos, (m.facing - prev) * DEG);
  }
  return m;
}
const speedOf = (m: GroundMotion): number => Math.hypot(m.vel[0], m.vel[1]);

describe('facing driven ground movement (P2-102, pure rule)', () => {
  for (const name of ['weighty', 'balanced'] as const) {
    const P = MOVE_PRESETS[name];
    it(`${name}: S curve start never zero on the first step, eased stop, sneak precise`, () => {
      let first = 0;
      let t90 = 0;
      const m = run(P, restGround(0), [0, 1], MOVE.speed.walk, 90, (mm, k) => {
        if (k === 1) first = speedOf(mm);
        if (!t90 && speedOf(mm) >= 0.9 * MOVE.speed.walk) t90 = k * DT;
      });
      expect(first).toBeGreaterThan(0.005);
      expect(t90).toBeCloseTo(P.ground.t90Walk, 1);
      // The stop slides (it is never a dead stop on the first step), the sneak stop is precise.
      const pos: V2 = [0, 0];
      let one = 0;
      run(P, m, null, 0, 60, (mm, k) => {
        if (k === 1) one = speedOf(mm);
      }, false, pos);
      expect(one).toBeGreaterThan(0.8);
      expect(pos[1]).toBeGreaterThan(0.04);
      const sn = run(P, restGround(0), [0, 1], MOVE.speed.sneak, 90, undefined, true);
      const sp: V2 = [0, 0];
      run(P, sn, null, 0, 60, undefined, true, sp);
      expect(Math.hypot(sp[0], sp[1])).toBeLessThanOrEqual(0.03);
    });

    it(`${name}: the turn rate drops with speed and the velocity follows the facing`, () => {
      expect(turnRateAt(0, 1, P)).toBe(P.turn.stand);
      expect(turnRateAt(MOVE.speed.walk, 1, P)).toBeCloseTo(P.turn.walk, 6);
      expect(turnRateAt(MOVE.speed.sprint, 1, P)).toBeCloseTo(P.turn.sprint, 6);
      const m0 = run(P, restGround(0), [0, 1], MOVE.speed.sprint, 120);
      let worst = 0;
      run(P, m0, [1, 0], MOVE.speed.sprint, 12, (mm, _k, _p, step) => {
        worst = Math.max(worst, Math.abs(step));
        const along = (mm.vel[0] * Math.sin(mm.facing) + mm.vel[1] * Math.cos(mm.facing)) / Math.max(1e-9, speedOf(mm));
        expect(along).toBeGreaterThan(0.999);
      });
      expect(worst).toBeCloseTo((P.turn.sprint * DT), 1);
    });

    it(`${name}: reversals swing round one way, never more than turn.maxStep a step; a sprint skid overshoots, a walk pivot does not`, () => {
      for (const [s, kind] of [
        [MOVE.speed.sprint, 'skid'],
        [MOVE.speed.walk, 'pivot'],
      ] as const) {
        const m0 = run(P, restGround(0), [0, 1], s, 150);
        let seen = '';
        let worst = 0;
        let sign = 0;
        let over = 0;
        run(P, m0, [0, -1], s, 60, (mm, _k, pos, step) => {
          if (mm.turn !== 'none') seen = mm.turn;
          worst = Math.max(worst, Math.abs(step));
          if (step !== 0 && sign === 0) sign = Math.sign(step);
          if (step !== 0) expect(Math.sign(step)).toBe(sign);
          over = Math.max(over, pos[1]);
        });
        expect(seen).toBe(kind);
        expect(worst).toBeLessThanOrEqual(P.turn.maxStep + 1e-9);
        if (kind === 'skid') expect(over).toBeGreaterThan(0.1);
        else expect(over).toBeLessThan(0.1);
      }
    });

    it(`${name}: standing with the stick behind, it turns in place first and moves once within inPlaceGo`, () => {
      let movedAt = -1;
      let offAtMove = 0;
      run(P, restGround(0), [0, -1], MOVE.speed.walk, 60, (mm, k) => {
        if (k === 1) expect(mm.turn).toBe('place');
        if (movedAt < 0 && speedOf(mm) > 1e-6) {
          movedAt = k;
          offAtMove = 180 - Math.abs(mm.facing * DEG);
        }
      });
      expect(movedAt).toBeGreaterThan(1);
      expect(offAtMove).toBeLessThanOrEqual(P.turn.inPlaceGo + 1e-6);
    });
  }
});
