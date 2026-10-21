import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { actionRadius, footstepRadius, landRadius, MOVE_NOISE, stepRadius, SURFACE_INFO } from '../../systems/noise';
import { landingNoiseMul } from '../player/motion';
import { hear, noiseDistance } from './hearing';
import { humanBand, LookUp, lookUpPitch } from './lookUp';
import { elevationDeg, perceive, TARGET_AIM_HEIGHT, type Observer, type SightEnv, type Target } from './perception';
import { ARCHETYPES, GAZE_BAND, LOOK_UP } from './tuning';

/**
 * TECH.md "Stealth balance" (P2-065): landing noise by height and surface, footsteps by speed, the other move noises, the
 * vertical gaze band and the look up rule.
 */
const within10 = (v: number, want: number): void => {
  expect(v).toBeGreaterThanOrEqual(want * 0.9);
  expect(v).toBeLessThanOrEqual(want * 1.1);
};

describe('landing noise (r = 0.1 + 2.0 x sqrt(fall) on tile)', () => {
  it('0.2, 0.5, 1.0 and 2.5 m drops on tile are within 10% of 1.0, 1.5, 2.1 and 3.3 m', () => {
    within10(landRadius('tile', 0.2), 1.0);
    within10(landRadius('tile', 0.5), 1.5);
    within10(landRadius('tile', 1.0), 2.1);
    within10(landRadius('tile', 2.5), 3.3);
    expect(landRadius('tile', 0)).toBe(0);
    expect(landRadius('tile', 1.0)).toBeGreaterThan(landRadius('tile', 0.5));
  });

  it('the surface loudness multiplies it: gravel 1.8 (P4-014), metal 1.4, tile 1.0, concrete 0.8, wood 0.7, water 0.6, cardboard 0.35, paper 0.3, cloth 0.25', () => {
    const want = { metal: 1.4, gravel: 1.8, tile: 1.0, concrete: 0.8, wood: 0.7, water: 0.6, cardboard: 0.35, paper: 0.3, cloth: 0.25 } as const;
    for (const [s, k] of Object.entries(want) as Array<[keyof typeof want, number]>) {
      expect(SURFACE_INFO[s].loud).toBe(k);
      expect(landRadius(s, 0.5)).toBeCloseTo(landRadius('tile', 0.5) * k, 9);
    }
  });

  it('roll x0.7, soft (sneak held) x0.6 and stacking with the roll, hard x1.5, a normal or crouch landing x1, noiseMul on top', () => {
    expect(landingNoiseMul('roll', false)).toBeCloseTo(0.7, 9);
    expect(landingNoiseMul('normal', true)).toBeCloseTo(0.6, 9);
    expect(landingNoiseMul('roll', true)).toBeCloseTo(0.42, 9);
    expect(landingNoiseMul('hard', false)).toBeCloseTo(1.5, 9);
    expect(landingNoiseMul('normal', false)).toBe(1);
    expect(landingNoiseMul('crouch', false)).toBe(1);
    expect(landRadius('tile', 1.0, 0.8)).toBeCloseTo(landRadius('tile', 1.0) * 0.8, 9);
  });
});

describe('footsteps scale with speed', () => {
  it('on tile: sneak 0.35 m, walk 1.4 m at 1.1 m/s, gallop 3.0 m at 2.6 m/s, linear between', () => {
    expect(footstepRadius('sneak', 0.45)).toBeCloseTo(0.35, 9);
    expect(footstepRadius('walk', 1.1)).toBeCloseTo(1.4, 9);
    expect(footstepRadius('sprint', 2.6)).toBeCloseTo(3.0, 9);
    expect(footstepRadius('sprint', 1.85)).toBeCloseTo(2.2, 9);
    expect(footstepRadius('walk', 0.6)).toBeCloseTo(1.4, 9);
    expect(stepRadius('tile', 'sprint')).toBeCloseTo(3.0, 9);
    expect(stepRadius('metal', 'sprint', 1, 2.6)).toBeCloseTo(4.2, 9);
  });

  it('other move noises: skid scuff 0.8 m times the surface, double jump 0.4 m, climb 0.5 m a second, balance steps half a footstep', () => {
    expect(actionRadius('skid', 'tile')).toBeCloseTo(0.8, 9);
    expect(actionRadius('skid', 'metal')).toBeCloseTo(1.12, 9);
    expect(MOVE_NOISE.double).toBe(0.4);
    expect(MOVE_NOISE.climbPerSec).toBe(0.5);
    expect(MOVE_NOISE.climbEvery).toBe(1);
    expect(MOVE_NOISE.balanceStep).toBe(0.5);
    expect(MOVE_NOISE.wallKick).toBe(1.0);
    expect(MOVE_NOISE.launcher).toBe(2.0);
    expect(MOVE_NOISE.launcherSteel).toBe(2.8);
    expect(MOVE_NOISE.slide).toBe(1.2);
    expect(MOVE_NOISE.slideEvery).toBe(0.25);
    expect(MOVE_NOISE.cordCreak).toBe(0.5);
  });
});

const open: SightEnv = { light: 1, occluded: () => false };
const cook: Observer = { archetype: 'night_cook', pos: [0, 0, 0], yaw: 0 };
const EYE = ARCHETYPES.night_cook.eyeHeight;
/** A still rat straight ahead at 1.0 m, its centre `deg` degrees above (or below) the cook's eye line. */
const ratAt = (deg: number, d = 1.0): Target => ({ pos: [0, EYE + Math.tan((deg * Math.PI) / 180) * d - TARGET_AIM_HEIGHT, d], movement: 'walk', hidden: false });

describe('gaze band', () => {
  it('a human sees from 60 below to 20 above: 19 degrees up is seen, 21 is not (out_of_band)', () => {
    expect(elevationDeg([0, EYE, 0], ratAt(19).pos)).toBeCloseTo(19, 6);
    expect(perceive(cook, ratAt(19), open).rate).toBeGreaterThan(0);
    const up = perceive(cook, ratAt(21), open);
    expect(up.rate).toBe(0);
    expect(up.reason).toBe('out_of_band');
    expect(perceive(cook, ratAt(-59), open).rate).toBeGreaterThan(0);
    expect(perceive(cook, ratAt(-61), open).reason).toBe('out_of_band');
  });

  it('after a noise above he looks up: 69 degrees up is seen, 71 is not, and 31 below is not (30 below to 70 above)', () => {
    const lookingUp: Observer = { ...cook, band: humanBand(true, false) };
    expect(perceive(lookingUp, ratAt(69, 0.4), open).rate).toBeGreaterThan(0);
    expect(perceive(lookingUp, ratAt(71, 0.4), open).reason).toBe('out_of_band');
    expect(perceive(lookingUp, ratAt(-29), open).rate).toBeGreaterThan(0);
    expect(perceive(lookingUp, ratAt(-31), open).reason).toBe('out_of_band');
  });

  it('cats see 60 below to 60 above; a guard who is after something also sees the floor at his shoes', () => {
    const cat: Observer = { archetype: 'cat', pos: [0, 0, 0], yaw: 0 };
    const catEye = ARCHETYPES.cat.eyeHeight;
    const catRat = (deg: number): Target => ({ pos: [0, catEye + Math.tan((deg * Math.PI) / 180) * 0.8 - TARGET_AIM_HEIGHT, 0.8], movement: 'walk', hidden: false });
    expect(perceive(cat, catRat(59), open).rate).toBeGreaterThan(0);
    expect(perceive(cat, catRat(61), open).reason).toBe('out_of_band');
    expect(GAZE_BAND.cat).toEqual({ down: 60, up: 60 });
    expect(humanBand(false, true)).toEqual({ down: 90, up: 20 });
    expect(perceive({ ...cook, band: humanBand(false, true) }, ratAt(-80, 0.3), open).rate).toBeGreaterThan(0);
  });
});

describe('guards look up', () => {
  it('a noise 1.0 m or more above his feet opens the look up for 4 s; 0.9 m does not', () => {
    const l = new LookUp();
    expect(l.hear([0, 0.9, 1], 0)).toBe(false);
    expect(l.active).toBe(false);
    expect(l.hear([0, 1.0, 1], 0)).toBe(true);
    let t = 0;
    while (l.active && t < 10) {
      l.step(1 / 60, [0, 0, 0], EYE, null);
      t += 1 / 60;
    }
    expect(t).toBeGreaterThan(LOOK_UP.hold - 0.02);
    expect(t).toBeLessThan(LOOK_UP.hold + 0.02);
  });

  it('it lasts while he goes after that point, and his head pitches 20 degrees or more up within 0.6 s', () => {
    const l = new LookUp();
    l.hear([0, 2.1, 1], 0);
    let t = 0;
    let upAt = -1;
    while (t < 8) {
      l.step(1 / 60, [0, 0, 0], EYE, [0.1, 2.1, 1.0]);
      t += 1 / 60;
      if (upAt < 0 && l.pitch >= (20 * Math.PI) / 180) upAt = t;
    }
    expect(l.active).toBe(true);
    expect(upAt).toBeGreaterThan(0);
    expect(upAt).toBeLessThan(0.6);
    expect(lookUpPitch([0, EYE, 0], [0, 2.1, 1])).toBeGreaterThanOrEqual((20 * Math.PI) / 180);
    // A point on the floor (he walked away after it) lets the hold run out.
    for (let i = 0; i < 300; i++) l.step(1 / 60, [0, 0, 0], EYE, [0, 0, 1]);
    expect(l.active).toBe(false);
  });

  it('he hears a noise on a 2.1 m shelf from his head, not from his shoes (distance to his body)', () => {
    const shelf: Vec3Tuple = [0, 2.1, 1.0];
    expect(noiseDistance(shelf, [0, 0, 0], EYE)).toBeCloseTo(Math.hypot(1.0, 2.1 - EYE), 9);
    expect(noiseDistance([0, 0, 1.4], [0, 0, 0], EYE)).toBeCloseTo(1.4, 9);
    // A full jump landing on the steel shelf (0.5 m on metal, 2.1 m) is heard by the cook 1.0 m away; on cloth it is not.
    const metal = { kind: 'land' as const, pos: shelf, radius: landRadius('metal', 0.5), lure: false };
    expect(hear(metal, { archetype: 'night_cook', pos: [0, 0, 0], height: EYE }).heard).toBe(true);
    expect(hear({ ...metal, radius: landRadius('cloth', 0.5) }, { archetype: 'night_cook', pos: [0, 0, 0], height: EYE }).heard).toBe(false);
  });
});
