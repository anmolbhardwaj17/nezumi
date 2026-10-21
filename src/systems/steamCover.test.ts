import { describe, expect, it } from 'vitest';
import { perceive, sighted, type Observer, type SightEnv, type Target } from '../actors/ai/perception';
import { DetectionMeter } from '../actors/ai/detection';
import { HAZARDS, smokeSight, steamPeriod, steamSeek, steamSightFactor, steamThickness, volumeRadii, type SmokeVolume } from './hazards';

/**
 * P4-004 steam cover (GAME.md "Chapter 3 systems": Steam cover): a steam volume is a smoke volume with a swell and thin
 * cycle of 10 to 16 s: sight x0.3 through it at its thickest, none at its thinnest.
 */
const DT = 1 / 60;
const cycle = { period: 13, offset: 0 };
const steam: SmokeVolume[] = [{ id: 'bath', pos: [0, 0.4, 1.5], radii: [0.5, 0.5, 0.4], steam: cycle }];

describe('steam cover (P4-004)', () => {
  it('swells and thins on its 10 to 16 s cycle: thinnest at offset 0, thickest at half a period', () => {
    expect(steamThickness(cycle, 0)).toBe(0);
    expect(steamThickness(cycle, 6.5)).toBe(1);
    expect(steamThickness(cycle, 13)).toBeCloseTo(0, 9);
    // A long stretch of full cover and of none in each cycle.
    let full = 0;
    let none = 0;
    for (let t = 0; t < 13; t += 0.01) {
      const k = steamThickness(cycle, t);
      if (k >= 0.999) full += 0.01;
      if (k <= 0.001) none += 0.01;
    }
    expect(full).toBeGreaterThan(4);
    expect(none).toBeGreaterThan(3);
    expect(steamPeriod({ period: 4 })).toBe(10);
    expect(steamPeriod({ period: 30 })).toBe(16);
    expect(steamThickness({ period: 13, offset: 6.5 }, 0)).toBe(1);
  });

  it('the seek lands on the next middle of the thick or thin phase', () => {
    expect(steamSeek(cycle, 0, 'thick')).toBeCloseTo(6.5, 9);
    expect(steamSeek(cycle, 7, 'thick')).toBeCloseTo(19.5, 9);
    expect(steamSeek(cycle, 7, 'thin')).toBeCloseTo(13, 9);
    expect(steamThickness(cycle, steamSeek(cycle, 3.3, 'thick'))).toBe(1);
  });

  it('sight through it is x0.3 at its thickest and x1 thinned out; the volume shrinks as it thins', () => {
    expect(HAZARDS.steam.sight).toBe(0.3);
    expect(steamSightFactor(1)).toBeCloseTo(0.3, 9);
    expect(steamSightFactor(0)).toBe(1);
    const eye: [number, number, number] = [0, 1.55, 0];
    const rat: [number, number, number] = [0, 0.06, 2.4];
    expect(smokeSight(steam, eye, rat, 6.5)).toBeCloseTo(0.3, 9);
    expect(smokeSight(steam, eye, rat, 0)).toBe(1);
    expect(volumeRadii(steam[0]!, 0)[0]).toBeCloseTo(0.5 * HAZARDS.steam.swellMin, 9);
    expect(volumeRadii(steam[0]!, 6.5)[0]).toBeCloseTo(0.5, 9);
    // Smoke keeps x0.25 beside steam: the lowest factor on the ray wins.
    const both: SmokeVolume[] = [...steam, { id: 'grill', pos: [0, 0.8, 1.0], radii: [0.4, 0.5, 0.3] }];
    expect(smokeSight(both, eye, rat, 6.5)).toBeCloseTo(0.25, 9);
  });

  it('a guard 2.5 m off: his sight rate through thick steam is 0.3 of the clear one, through thin steam the same', () => {
    const guard: Observer = { archetype: 'night_cook', pos: [0, 0, 0], yaw: 0 };
    const target: Target = { pos: [0, 0, 2.5], movement: 'walk', hidden: false };
    const env = (t: number | null): SightEnv => ({ light: 0.5, occluded: () => false, ...(t === null ? {} : { smoke: (a: [number, number, number], b: [number, number, number]) => smokeSight(steam, a, b, t) }) });
    const clear = perceive(guard, target, env(null));
    const thick = perceive(guard, target, env(6.5));
    const thin = perceive(guard, target, env(0));
    expect(clear.reason).toBe('seen');
    expect(thick.reason).toBe('smoke');
    expect(sighted(thick)).toBe(true);
    expect(thick.rate / clear.rate).toBeCloseTo(0.3, 9);
    expect(thin.rate).toBeCloseTo(clear.rate, 12);
    // Hearing is not asked: the factor only scales sight. Over 2 s in clear air he gets suspicious; through thick steam his meter is still under it.
    const mc = new DetectionMeter('night_cook');
    const ms = new DetectionMeter('night_cook');
    for (let i = 0; i < 120; i++) {
      mc.update(DT, { rate: clear.rate, pos: target.pos });
      ms.update(DT, { rate: thick.rate, pos: target.pos });
    }
    expect(mc.state).not.toBe('unaware');
    expect(ms.state).toBe('unaware');
    expect(ms.value).toBeCloseTo(thick.rate * 2, 3);
  });
});
