import { describe, expect, it } from 'vitest';
import { MOVE_PRESETS } from './movePresets';
import { restGround, stepGround, type GroundMotion } from './motion';
import { landSlide, slideDistance, WET, wetPreset, wetSlip } from './wetTiles';

/** P4-004 wet tiles (GAME.md "Chapter 3 systems"): the pure rules. The real controller runs in player.wet.test.ts. */
const W = MOVE_PRESETS.weighty;
const DT = 1 / 60;

/** A straight stop on the ground rule from `v` m/s with the stick let go: the distance to standstill. */
function stopDistance(v: number, P = W, sneak = false): number {
  let m: GroundMotion = { ...restGround(0), vel: [0, v] };
  let d = 0;
  for (let i = 0; i < 600 && Math.hypot(m.vel[0], m.vel[1]) > 1e-4; i++) {
    m = stepGround(m, { dir: null, speed: 0, sneak, speedMul: 1 }, DT, P);
    d += Math.hypot(m.vel[0], m.vel[1]) * DT;
  }
  return d;
}

describe('wet tiles: grip (P4-004)', () => {
  it('scales the brakes and the side grip of a preset, not its speeds or turns', () => {
    const w = wetPreset(W);
    expect(w.ground.grip).toBeCloseTo(W.ground.grip * WET.grip, 9);
    expect(w.ground.stopBrake).toBeCloseTo(W.ground.stopBrake * WET.brake, 9);
    expect(w.ground.stopBrakeK).toBeCloseTo(W.ground.stopBrakeK * WET.brake, 9);
    expect(w.ground.sneakBrake).toBeCloseTo(W.ground.sneakBrake * WET.sneakBrake, 9);
    expect(w.turn.pivotBrake).toBeCloseTo(W.turn.pivotBrake * WET.brake, 9);
    expect(w.ground.t90Sprint).toBe(W.ground.t90Sprint);
    expect(w.turn.walk).toBe(W.turn.walk);
    expect(wetPreset(W)).toBe(w);
    expect(WET.grip).toBe(0.35);
  });

  it('a walk stop slides 3 to 4 times as far as on dry tile: over 0.3 to 0.5 m', () => {
    const dry = stopDistance(1.1);
    const wet = stopDistance(1.1, wetPreset(W));
    expect(dry).toBeLessThan(0.16);
    expect(wet).toBeGreaterThan(0.3);
    expect(wet).toBeLessThan(0.5);
  });

  it('a sneak stop stays within 0.08 m', () => {
    expect(stopDistance(0.45, wetPreset(W), true)).toBeLessThan(0.08);
  });
});

describe('wet tiles: the slip trigger (P4-004)', () => {
  const east: [number, number] = [1, 0];
  it('a gallop stop (stick let go at 1.6 m/s or more) slips; slower does not', () => {
    expect(wetSlip({ vel: [2.6, 0], stick: null, sneak: false })).toBe('stop');
    expect(wetSlip({ vel: [1.6, 0], stick: null, sneak: false })).toBe('stop');
    expect(wetSlip({ vel: [1.55, 0], stick: null, sneak: false })).toBeNull();
    expect(wetSlip({ vel: [1.1, 0], stick: null, sneak: false })).toBeNull();
  });

  it('a turn of more than 90 degrees off the heading at speed slips; 90 or less does not', () => {
    const at = (deg: number): [number, number] => {
      const a = (deg * Math.PI) / 180;
      return [Math.cos(a), Math.sin(a)];
    };
    expect(wetSlip({ vel: [2.0, 0], stick: east, sneak: false })).toBeNull();
    expect(wetSlip({ vel: [2.0, 0], stick: at(80), sneak: false })).toBeNull();
    expect(wetSlip({ vel: [2.0, 0], stick: at(89), sneak: false })).toBeNull();
    expect(wetSlip({ vel: [2.0, 0], stick: at(95), sneak: false })).toBe('turn');
    expect(wetSlip({ vel: [2.0, 0], stick: at(-135), sneak: false })).toBe('turn');
    expect(wetSlip({ vel: [2.0, 0], stick: at(180), sneak: false })).toBe('turn');
    expect(wetSlip({ vel: [1.5, 0], stick: at(180), sneak: false })).toBeNull();
  });

  it('sneaking never slips', () => {
    expect(wetSlip({ vel: [2.6, 0], stick: null, sneak: true })).toBeNull();
    expect(wetSlip({ vel: [2.6, 0], stick: [-1, 0], sneak: true })).toBeNull();
  });

  it('the slip slides about 0.85 m of a gallop in its 0.5 s', () => {
    const d = slideDistance(2.6, WET.slipDecel, WET.slipTime);
    expect(d).toBeGreaterThan(0.75);
    expect(d).toBeLessThan(0.95);
    expect(WET.slipTime).toBe(0.5);
    expect(WET.splash).toBe(1.2);
  });
});

describe('wet tiles: the landing slide (P4-004)', () => {
  it('a landing from more than 0.3 m slides 0.3 m on along the run', () => {
    for (const v of [0.6, 1.1, 2.6]) {
      const s = landSlide(0.4, v);
      expect(s, `v ${v}`).not.toBeNull();
      expect(slideDistance(v, s!.decel, s!.time)).toBeCloseTo(0.3, 6);
    }
  });

  it('no slide from 0.3 m or less, nor from a near still touch down', () => {
    expect(landSlide(0.3, 1.1)).toBeNull();
    expect(landSlide(0.2, 2.6)).toBeNull();
    expect(landSlide(1.0, 0.1)).toBeNull();
  });
});
