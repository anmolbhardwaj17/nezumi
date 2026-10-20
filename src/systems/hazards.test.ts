import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { BREATH_DRAIN, newStamina, stepStamina, STAMINA } from './stamina';
import {
  gasRadius,
  gasStrength,
  HAZARDS,
  inGas,
  newBreath,
  newGasCloud,
  newHeat,
  segmentInEllipsoid,
  smokeSight,
  stepBreath,
  stepGasCloud,
  stepHeat,
  type SmokeVolume,
} from './hazards';
import { perceive, sighted, type Observer, type SightEnv, type Target } from '../actors/ai/perception';
import { DetectionMeter } from '../actors/ai/detection';
import { NOTICE_FLOOR } from '../actors/ai/tuning';

const DT = 1 / 60;

describe('gas clouds (P3-007)', () => {
  it('a sprayed cloud is clamped into the contract: radius 0.6 to 1.2 m, drift at most 0.3 m/s, life 12 to 20 s', () => {
    const c = newGasCloud({ pos: [0, 0.3, 0], radius: 3, drift: [1, 0, 0], life: 60 }, 'g');
    expect(c.radius0).toBe(1.2);
    expect(Math.hypot(...c.drift)).toBeCloseTo(0.3, 9);
    expect(c.life).toBe(20);
    const d = newGasCloud({ pos: [0, 0.3, 0], radius: 0.1, life: 1 }, 'h');
    expect(d.radius0).toBe(0.6);
    expect(d.life).toBe(12);
    // A standing cloud (a region's leak, the lab) keeps its own numbers.
    const s = newGasCloud({ pos: [0, 0.3, 0], radius: 0.7, life: Infinity, standing: true }, 's');
    expect(s.life).toBe(Infinity);
    expect(gasStrength({ ...s, age: 1000 })).toBe(1);
  });

  it('drifts, fades in and out, grows a little and ends at its life', () => {
    const c = newGasCloud({ pos: [0, 0.3, 0], radius: 0.8, drift: [0.2, 0, 0], life: 14 }, 'g');
    let steps = 0;
    while (stepGasCloud(c, DT)) {
      steps++;
      if (steps === 60) {
        expect(c.pos[0]).toBeCloseTo(0.2, 6);
        expect(gasStrength(c)).toBe(1);
      }
    }
    expect(steps * DT).toBeCloseTo(14, 1);
    expect(gasRadius(c)).toBeCloseTo(0.8 * (1 + HAZARDS.gas.grow), 6);
    expect(gasStrength(newGasCloud({ pos: [0, 0, 0] }, 'x'))).toBe(0);
  });

  it('inside is the cloud core (flattened like the drawing), and only while it is thick enough', () => {
    const c = newGasCloud({ pos: [0, 0.3, 0], radius: 1, life: Infinity, standing: true }, 's');
    c.age = 5;
    expect(inGas(c, [0.85, 0.3, 0])).toBe(true);
    expect(inGas(c, [0.95, 0.3, 0])).toBe(false);
    expect(inGas(c, [0, 0.3 + 0.75, 0])).toBe(false);
    c.age = 0.1;
    expect(inGas(c, [0, 0.3, 0])).toBe(false);
  });
});

describe('breath hold and cough (P3-007)', () => {
  it('the stamina drain equals the contract (25 per s of a bar of 100)', () => {
    expect(BREATH_DRAIN).toBe(HAZARDS.gas.drain);
    expect(HAZARDS.gas.drain * 100).toBe(25);
  });

  it('in gas the bar drains 0.25 a second and never refills; out of gas it refills again', () => {
    const s = newStamina();
    let prev = s.value;
    for (let i = 0; i < 120; i++) {
      stepStamina(s, { dt: DT, sprinting: false, holdBreath: true });
      expect(s.value).toBeLessThanOrEqual(prev + 1e-12);
      prev = s.value;
    }
    expect(s.value).toBeCloseTo(STAMINA.max - 0.5, 6);
    // Running in gas spends both.
    stepStamina(s, { dt: 1, sprinting: true, holdBreath: true });
    expect(s.value).toBeCloseTo(STAMINA.max - 0.5 - STAMINA.drain - 0.25, 6);
    for (let i = 0; i < 600; i++) stepStamina(s, { dt: DT, sprinting: false, holdBreath: true });
    expect(s.value).toBe(0);
    expect(s.exhausted).toBe(true);
    // Out of the gas the regen delay runs, then it refills.
    for (let i = 0; i < 120; i++) stepStamina(s, { dt: DT, sprinting: false });
    expect(s.value).toBeGreaterThan(0.3);
  });

  it('a full bar lasts 4 s in a cloud, the cough comes the step it runs out, then one every 1.5 s', () => {
    const s = newStamina();
    const b = newBreath();
    const coughs: number[] = [];
    let t = 0;
    for (let i = 0; i < 60 * 9; i++) {
      t += DT;
      stepStamina(s, { dt: DT, sprinting: false, holdBreath: true });
      if (stepBreath(b, { dt: DT, inGas: true, stamina: s.value })) coughs.push(t);
    }
    expect(coughs[0]).toBeCloseTo(4, 1);
    expect(coughs.length).toBe(4);
    for (let k = 1; k < coughs.length; k++) expect((coughs[k] as number) - (coughs[k - 1] as number)).toBeCloseTo(HAZARDS.gas.coughEvery, 6);
    expect(HAZARDS.gas.coughNoise).toBe(2.0);
  });

  it('stepping out of the gas stops the coughing and resets its clock', () => {
    const b = newBreath();
    expect(stepBreath(b, { dt: DT, inGas: true, stamina: 0 })).toBe(true);
    for (let i = 0; i < 60; i++) expect(stepBreath(b, { dt: DT, inGas: true, stamina: 0 })).toBe(false);
    expect(stepBreath(b, { dt: DT, inGas: false, stamina: 0 })).toBe(false);
    expect(b.out).toBe(false);
    expect(b.coughT).toBe(0);
    // Back in with an empty bar: a cough at once.
    expect(stepBreath(b, { dt: DT, inGas: true, stamina: 0 })).toBe(true);
  });
});

describe('heat zones (P3-007)', () => {
  it('a pip 0.6 s after stepping in, then one every 1.2 s; leaving resets it', () => {
    const h = newHeat();
    const burns: number[] = [];
    let t = 0;
    stepHeat(h, { dt: DT, inside: true });
    for (let i = 0; i < 60 * 4; i++) {
      t += DT;
      if (stepHeat(h, { dt: DT, inside: true })) burns.push(t);
    }
    expect(burns[0]).toBeCloseTo(HAZARDS.heat.first, 6);
    expect((burns[1] as number) - (burns[0] as number)).toBeCloseTo(HAZARDS.heat.every, 6);
    expect((burns[2] as number) - (burns[1] as number)).toBeCloseTo(HAZARDS.heat.every, 6);
    expect(burns.length).toBe(3);
    stepHeat(h, { dt: DT, inside: false });
    expect(h.t).toBe(0);
    // A dip in for under 0.6 s burns nothing.
    let any = false;
    for (let i = 0; i < 30; i++) any = stepHeat(h, { dt: DT, inside: true }) || any;
    expect(any).toBe(false);
  });
});

describe('smoke cover (P3-007)', () => {
  const smoke: SmokeVolume[] = [{ id: 's', pos: [0, 0.6, 1.5], radii: [0.3, 0.6, 0.4] }];
  const eye: Vec3Tuple = [0, 1.55, 0];

  it('a ray through the ellipsoid counts 0.25, one past it 1; a point inside counts as through', () => {
    expect(smokeSight(smoke, eye, [0, 0.06, 3])).toBe(HAZARDS.smoke.sight);
    expect(smokeSight(smoke, eye, [1.2, 0.06, 3])).toBe(1);
    expect(segmentInEllipsoid([0, 0.6, 1.5], [0, 0.6, 1.5], smoke[0]!.pos, smoke[0]!.radii)).toBe(true);
    // A ray that stops short of the volume.
    expect(smokeSight(smoke, eye, [0, 1.2, 0.8])).toBe(1);
  });

  it("a guard's sight rate through smoke is 0.25 of the open rate; his meter fills at a quarter; hearing is not asked", () => {
    const cook: Observer = { archetype: 'night_cook', pos: [0, 0, 0], yaw: 0 };
    const rat: Target = { pos: [0, 0, 3], movement: 'walk', hidden: false };
    const open: SightEnv = { light: 0.6, occluded: () => false };
    const smoky: SightEnv = { ...open, smoke: (a, b) => smokeSight(smoke, a, b) };
    const po = perceive(cook, rat, open);
    const ps = perceive(cook, rat, smoky);
    expect(po.reason).toBe('seen');
    expect(ps.reason).toBe('smoke');
    expect(sighted(ps)).toBe(true);
    expect(ps.rate / po.rate).toBeCloseTo(0.25, 9);
    expect(ps.rate).toBeGreaterThan(NOTICE_FLOOR);
    const mo = new DetectionMeter('night_cook');
    const ms = new DetectionMeter('night_cook');
    for (let i = 0; i < 12; i++) {
      mo.update(DT, { rate: po.rate, pos: rat.pos });
      ms.update(DT, { rate: ps.rate, pos: rat.pos });
    }
    expect(mo.value).toBeLessThan(0.3);
    expect(ms.value / mo.value).toBeCloseTo(0.25, 9);
    // A rat beside the smoke (the ray misses it) is seen at the open rate.
    const beside = perceive(cook, { ...rat, pos: [1.2, 0, 3] }, smoky);
    expect(beside.reason).toBe('seen');
    expect(beside.rate).toBeCloseTo(perceive(cook, { ...rat, pos: [1.2, 0, 3] }, open).rate, 12);
  });
});
