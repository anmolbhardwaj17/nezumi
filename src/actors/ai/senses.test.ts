import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { actionRadius, stepRadius } from '../../systems/noise';
import { DetectionMeter, stateForValue } from './detection';
import { hear, maskingAt, meterGain, stimulusFromNoise, type MaskingZone } from './hearing';
import { lightMultiplier, perceive, type Observer, type SightEnv, type Target } from './perception';
import { ARCHETYPE_IDS, ARCHETYPES, MOVE_MULT, NOTICE_FLOOR, escalationSpeed } from './tuning';

const open: SightEnv = { light: 1, occluded: () => false };
// Observer at the origin facing +z (yaw 0); the rat is straight ahead.
const cook: Observer = { archetype: 'night_cook', pos: [0, 0, 0], yaw: 0 };
const ahead = (d: number, over: Partial<Target> = {}): Target => ({ pos: [0, 0, d], movement: 'walk', hidden: false, ...over });
const DT = 1 / 60;

function timeTo(meter: DetectionMeter, o: Observer, t: Target, env: SightEnv, limit: number): number {
  let time = 0;
  while (time < limit) {
    const p = perceive(o, t, env);
    meter.update(DT, { rate: p.rate, pos: t.pos });
    time += DT;
    if (meter.state === 'alert') return time;
  }
  return Infinity;
}

describe('vision', () => {
  it('a walking rat 3 m ahead in full light drives a night_cook meter to alert in under 1.5 s', () => {
    const t = timeTo(new DetectionMeter('night_cook'), cook, ahead(3), open, 5);
    expect(t).toBeLessThan(1.5);
    expect(t).toBeGreaterThan(0.4);
  });

  it('in a lamp pool (light 0.45, 2.5 m) the climb from suspicious to alert takes 3 to 6 s: slow enough to read the HUD eye, and starting is not slower than before', () => {
    const m = new DetectionMeter('night_cook');
    const env: SightEnv = { ...open, light: 0.45 };
    let time = 0;
    let tSusp = -1;
    let tAlert = -1;
    while (time < 40 && tAlert < 0) {
      const p = perceive(cook, ahead(2.5), env);
      m.update(DT, { rate: p.rate, pos: [0, 0, 2.5] });
      time += DT;
      if (tSusp < 0 && m.value >= 0.3) tSusp = time;
      if (m.value >= 1) tAlert = time;
    }
    expect(tSusp).toBeGreaterThan(0);
    expect(tAlert - tSusp).toBeGreaterThan(3);
    expect(tAlert - tSusp).toBeLessThan(6);
  });

  it('a sprinting rat in a lamp pool 1.7 m ahead always reaches alert, even when the cook looks away for a second every few seconds (no plateau under 1)', () => {
    for (const awayEvery of [1.5, 2, 2.5, 3, 4]) {
      const m = new DetectionMeter('night_cook');
      const env: SightEnv = { ...open, light: 0.45 };
      let time = 0;
      let alertAt = -1;
      while (time < 30 && alertAt < 0) {
        // His gaze sweeps 90 degrees off the rat for 1 s out of every `awayEvery` s.
        const away = time % awayEvery > awayEvery - 1;
        const p = perceive({ ...cook, yaw: away ? Math.PI / 2 : 0 }, ahead(1.7, { movement: 'sprint' }), env);
        m.update(DT, { rate: p.rate, pos: [0, 0, 1.7] });
        time += DT;
        if (m.value >= 1) alertAt = time;
      }
      expect(alertAt, `look away every ${awayEvery} s`).toBeGreaterThan(0);
      expect(alertAt).toBeLessThan(12);
    }
  });

  it('a rat registered this step never lets the meter fall', () => {
    const m = new DetectionMeter('night_cook');
    m.update(1, { rate: 1, pos: [0, 0, 1] });
    for (let i = 0; i < 120; i++) {
      const before = m.value;
      m.update(DT, { rate: NOTICE_FLOOR, pos: [0, 0, 1] });
      expect(m.value).toBeGreaterThanOrEqual(before);
    }
  });

  it('the escalation slows only the sight fill: a heard noise adds its full gain', () => {
    const m = new DetectionMeter('night_cook');
    m.stimulate(0.7, [0, 0, 1]);
    expect(m.value).toBeCloseTo(0.7, 9);
    expect(escalationSpeed(0.1)).toBe(1);
    expect(escalationSpeed(0.45)).toBe(0.7);
    expect(escalationSpeed(0.8)).toBe(0.6);
  });

  it('sneaking at light 0.1 at 3 m never passes suspicious in 10 s', () => {
    const m = new DetectionMeter('night_cook');
    const env: SightEnv = { ...open, light: 0.1 };
    let peak = 0;
    for (let i = 0; i < 600; i++) {
      const p = perceive(cook, ahead(3, { movement: 'sneak' }), env);
      m.update(DT, { rate: p.rate, pos: [0, 0, 3] });
      peak = Math.max(peak, m.value);
    }
    expect(peak).toBeLessThan(0.3);
    expect(m.state).toBe('unaware');
  });

  it('a blocked ray gives 0', () => {
    const p = perceive(cook, ahead(2), { light: 1, occluded: () => true });
    expect(p.rate).toBe(0);
    expect(p.reason).toBe('blocked');
  });

  it('the ray runs from the eye to the rat', () => {
    let seen: [Vec3Tuple, Vec3Tuple] | null = null;
    perceive(cook, ahead(2), { light: 1, occluded: (a, b) => ((seen = [a, b]), false) });
    expect(seen).not.toBeNull();
    const [a, b] = seen as unknown as [Vec3Tuple, Vec3Tuple];
    expect(a[1]).toBeCloseTo(ARCHETYPES.night_cook.eyeHeight);
    expect(b[1]).toBeLessThan(0.1);
  });

  it('60 degrees off axis at 1.5 m fills at most 40 percent of the central rate', () => {
    const central = perceive(cook, ahead(1.5), open).rate;
    const a = (60 * Math.PI) / 180;
    const side = perceive(cook, { pos: [Math.sin(a) * 1.5, 0, Math.cos(a) * 1.5], movement: 'walk', hidden: false }, open);
    expect(side.zone).toBe('peripheral');
    expect(side.rate).toBeGreaterThan(0);
    expect(side.rate).toBeLessThanOrEqual(central * 0.4);
  });

  it('behind the observer or beyond range gives 0', () => {
    expect(perceive(cook, ahead(-1.5), open).rate).toBe(0);
    expect(perceive(cook, ahead(20), open).reason).toBe('out_of_range');
  });

  it('a hidden rat gives 0 unless the observer searches that spot within 0.5 m', () => {
    const hidden = ahead(0.4, { hidden: true });
    expect(perceive(cook, hidden, open).rate).toBe(0);
    expect(perceive(cook, ahead(2, { hidden: true }), open).reason).toBe('hidden');
    expect(perceive({ ...cook, searchAt: [0, 0, 0.4] }, hidden, open).rate).toBeGreaterThan(0);
    // searching a different spot, or too far from the rat, still finds nothing
    expect(perceive({ ...cook, searchAt: [3, 0, 3] }, hidden, open).rate).toBe(0);
    expect(perceive({ ...cook, searchAt: [0, 0, 1] }, ahead(1, { hidden: true }), open).rate).toBe(0);
  });

  it('a searching observer must face the hidden rat, however close: with his back turned he walks past it', () => {
    const hidden = ahead(0.4, { hidden: true });
    const searching = { ...cook, searchAt: [0, 0, 0.4] as [number, number, number] };
    expect(perceive({ ...searching, bodyYaw: 0 }, hidden, open).rate).toBeGreaterThan(0);
    // 100 degrees off: past the 80 degree facing limit
    const away = perceive({ ...searching, bodyYaw: (100 * Math.PI) / 180 }, hidden, open);
    expect(away.rate).toBe(0);
    expect(away.reason).toBe('hidden');
    // the eyes alone do not count: a head turned toward the rat on a body that faces away finds nothing
    expect(perceive({ ...searching, yaw: 0, bodyYaw: Math.PI }, hidden, open).rate).toBe(0);
    // within the limit is enough
    expect(perceive({ ...searching, bodyYaw: (60 * Math.PI) / 180 }, hidden, open).rate).toBeGreaterThan(0);
  });

  it('movement ranks still < sneak < walk < sprint, light and size raise the rate', () => {
    const r = (mv: Target['movement']): number => perceive(cook, ahead(3, { movement: mv }), open).rate;
    expect(r('still')).toBeLessThan(r('sneak'));
    expect(r('sneak')).toBeLessThan(r('walk'));
    expect(r('walk')).toBeLessThan(r('sprint'));
    expect(MOVE_MULT.walk).toBe(1);
    expect(lightMultiplier(0.2, 0.05)).toBeLessThan(lightMultiplier(0.8, 0.05));
    expect(perceive(cook, ahead(3, { scale: 1.6 }), open).rate).toBeGreaterThan(perceive(cook, ahead(3), open).rate);
  });

  it('a cat sees better in the dark than a cook', () => {
    const dark: SightEnv = { ...open, light: 0.1 };
    const cat: Observer = { archetype: 'cat', pos: [0, 0, 0], yaw: 0 };
    expect(perceive(cat, ahead(3), dark).rate).toBeGreaterThan(perceive(cook, ahead(3), dark).rate * 4);
  });

  it('every archetype has a sane table row', () => {
    expect(ARCHETYPE_IDS).toEqual([
      'night_cook', 'officer', 'officer_bike', 'mori', 'sweeper', 'shopkeeper', 'jogger', 'cat', 'cctv', 'staff', 'bagman', 'customer', 'exterminator', 'maintenance_worker',
      // P4-014, P4-015: the Chapter 3 humans.
      'priest', 'old_cook', 'dogcatcher', 'attendant', 'bather', 'mori_bath',
      // P4-013: a pedestrian in a crowd.
      'pedestrian',
      // P5-006: the Dobu-kai camp's grunts and sentries (rat eyes).
      'dobu_grunt', 'dobu_sentry',
      // P6-013: the Chapter 5 humans.
      'kujo_staff', 'dock_worker',
    ]);
    for (const id of ARCHETYPE_IDS) {
      const a = ARCHETYPES[id];
      expect(a.peripheralHalfAngleDeg).toBeGreaterThan(a.visionHalfAngleDeg);
      expect(a.peripheralRange).toBeLessThan(a.visionRange);
      expect(a.fillRate).toBeGreaterThan(0);
    }
  });
});

describe('pedestrian attention (P4-013)', () => {
  const ped = { archetype: 'pedestrian' as const, pos: [0, 0, 0] as [number, number, number], yaw: 0 };
  const rat = (z: number, x = 0) => ({ pos: [x, 0, z] as [number, number, number], movement: 'walk' as const, hidden: false });
  const lit = { light: 0.7, occluded: () => false };
  it('takes in nothing past 1.5 m, however well lit', () => {
    expect(perceive(ped, rat(1.6), lit).rate).toBe(0);
    expect(perceive(ped, rat(1.6), lit).reason).toBe('out_of_range');
    expect(perceive(ped, rat(1.4), lit).rate).toBeGreaterThan(0);
  });
  it('fills at half a patrol officer at the same spot in full light, sees a moving rat in the dusk within reach, and is blind at his shoes', () => {
    const officer = { ...ped, archetype: 'officer' as const };
    const full = { light: 1, occluded: () => false };
    const p = perceive(ped, rat(1.3), full).rate;
    const o = perceive(officer, rat(1.3), full).rate;
    // On a dusk street (light 0.3) a walking rat at 1.2 m fills him at about 0.25 a second (noticed in about 1.2 s); sneaking not.
    const dusk = { light: 0.3, occluded: () => false };
    expect(perceive(ped, rat(1.2), dusk).rate).toBeGreaterThan(0.2);
    expect(perceive(ped, { ...rat(1.2), movement: 'sneak' }, dusk).rate).toBeLessThan(0.1);
    expect(p / o).toBeGreaterThan(0.45);
    expect(p / o).toBeLessThan(0.55);
    // The human gaze band: a rat right under his feet is not seen (he rarely looks down).
    expect(perceive(ped, rat(0.6), lit).reason).toBe('out_of_band');
  });
});

describe('detection meter', () => {
  it('states follow the thresholds', () => {
    expect(stateForValue(0.29)).toBe('unaware');
    expect(stateForValue(0.3)).toBe('suspicious');
    expect(stateForValue(0.6)).toBe('investigating');
    expect(stateForValue(1)).toBe('alert');
  });

  it('keeps the last known position and forgets it when unaware again', () => {
    const m = new DetectionMeter('night_cook');
    m.update(DT, { rate: 1, pos: [1, 0, 2] });
    expect(m.lastKnown).toEqual([1, 0, 2]);
    for (let i = 0; i < 600; i++) m.update(DT, null);
    expect(m.state).toBe('unaware');
    expect(m.lastKnown).toBeNull();
  });

  it('decays to unaware within 6 s out of sight, even from alert', () => {
    for (const id of ARCHETYPE_IDS) {
      const m = new DetectionMeter(id);
      m.stimulate(1, [0, 0, 0]);
      expect(m.state).toBe('alert');
      let t = 0;
      while (m.state !== 'unaware' && t < 20) {
        m.update(DT, null);
        t += DT;
      }
      expect(t, id).toBeLessThan(6);
    }
  });

  it('detection_rate -0.15 slows the fill by 15 percent', () => {
    const run = (mod: number): number => {
      const m = new DetectionMeter('night_cook');
      m.detectionRate = mod;
      for (let i = 0; i < 30; i++) m.update(DT, { rate: 0.5, pos: [0, 0, 1] });
      return m.value;
    };
    expect(run(-0.15) / run(0)).toBeCloseTo(0.85, 5);
  });

  it('reports the state it changed to', () => {
    const m = new DetectionMeter('night_cook');
    expect(m.update(DT, { rate: 0.1, pos: [0, 0, 1] })).toBeNull();
    expect(m.update(1, { rate: 0.8, pos: [0, 0, 1] })).toBe('investigating');
  });
});

describe('hearing', () => {
  const squeak = (z: number) => hear({ kind: 'squeak', pos: [0, 0, 0], radius: actionRadius('squeak'), lure: true }, { archetype: 'night_cook', pos: [0, 0, z] });

  it('a squeak (5 m) is heard at 4 m and not at 6 m and keeps its lure flag', () => {
    expect(squeak(4).heard).toBe(true);
    expect(squeak(4).lure).toBe(true);
    expect(squeak(6).heard).toBe(false);
  });

  it('a sneak step on cloth at 1 m is not heard; a walk step on tile at 1 m is', () => {
    const at = (r: number) => hear({ kind: 'step', pos: [0, 0, 0], radius: r, lure: false }, { archetype: 'night_cook', pos: [0, 0, 1] });
    expect(at(stepRadius('cloth', 'sneak')).heard).toBe(false);
    expect(at(stepRadius('tile', 'walk')).heard).toBe(true);
  });

  it('a masking zone of 0.5 halves the heard radius', () => {
    const zones: MaskingZone[] = [{ center: [0, 0, 0], radius: 10, factor: 0.5 }];
    const h = hear({ kind: 'squeak', pos: [0, 0, 2], radius: 5, lure: true }, { archetype: 'night_cook', pos: [0, 0, 0] }, zones);
    expect(h.effectiveRadius).toBeCloseTo(2.5);
    expect(h.heard).toBe(true);
    expect(hear({ kind: 'squeak', pos: [0, 0, 3], radius: 5, lure: true }, { archetype: 'night_cook', pos: [0, 0, 0] }, zones).heard).toBe(false);
    expect(maskingAt(zones, [30, 0, 0])).toBe(1);
  });

  it('hearing factor differs per archetype', () => {
    const n = { kind: 'step' as const, pos: [0, 0, 0] as Vec3Tuple, radius: 2, lure: false };
    // A cat hears 1.5 times the radius (P2-023): 2 m becomes 3 m.
    expect(hear(n, { archetype: 'cat', pos: [0, 0, 2.9] }).heard).toBe(true);
    expect(hear(n, { archetype: 'cat', pos: [0, 0, 3.1] }).heard).toBe(false);
    expect(hear(n, { archetype: 'jogger', pos: [0, 0, 1] }).heard).toBe(false);
  });

  it('builds a stimulus from a noise:emit payload and a lure always reaches investigating', () => {
    const s = stimulusFromNoise({ kind: 'squeak', pos: [1, 0, 1], radius: 5, lure: true, source: 'player' });
    expect(s).toMatchObject({ kind: 'squeak', lure: true, source: 'player' });
    const h = hear(s, { archetype: 'night_cook', pos: [1, 0, 5] });
    const m = new DetectionMeter('night_cook');
    m.stimulate(meterGain(s, h), s.pos);
    expect(m.value).toBeGreaterThanOrEqual(0.6);
    expect(meterGain(s, hear(s, { archetype: 'night_cook', pos: [1, 0, 12] }))).toBe(0);
  });
});
