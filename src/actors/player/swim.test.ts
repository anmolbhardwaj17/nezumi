import { describe, expect, it } from 'vitest';
import { newStamina } from '../../systems/stamina';
import { MOVE } from './moveTuning';
import { bedDepth, canClimbOut, findsFloor, floatFeetY, floats, stepStroke, stepSwimStamina, stepSwimVel, swimTopSpeed, swimTurn } from './swim';

describe('swimming rules (P4-012)', () => {
  it('floats over 0.08 m of water, stands again under 0.065 m (no flicker at the edge)', () => {
    expect(floats(bedDepth(0.3, 0))).toBe(true);
    expect(floats(bedDepth(0.07, 0))).toBe(false);
    expect(floats(bedDepth(null, 0))).toBe(false);
    expect(findsFloor(bedDepth(0.3, 0.25))).toBe(true);
    expect(findsFloor(bedDepth(0.3, 0.225))).toBe(false);
    expect(floatFeetY(0.3, 0)).toBeCloseTo(0.25, 9);
    expect(floatFeetY(0.3, 0.27)).toBeCloseTo(0.27, 9);
  });

  it('speeds: swim 0.55, sprint 0.8, tired 0.3 (sprint or not), carrying x0.8', () => {
    expect(swimTopSpeed({ sprint: false, tired: false, carrying: false })).toBeCloseTo(0.55, 9);
    expect(swimTopSpeed({ sprint: true, tired: false, carrying: false })).toBeCloseTo(0.8, 9);
    expect(swimTopSpeed({ sprint: true, tired: true, carrying: false })).toBeCloseTo(0.3, 9);
    expect(swimTopSpeed({ sprint: false, tired: false, carrying: true })).toBeCloseTo(0.44, 9);
  });

  it('stamina: 6 a second swimming, 15 sprinting, never refills; at 0 a pip every 2 s', () => {
    const s = newStamina();
    const c = { drownT: 0 };
    for (let i = 0; i < 60; i++) stepSwimStamina(s, c, { dt: 1 / 60, sprint: false });
    expect(1 - s.value).toBeCloseTo(0.06, 6);
    const v1 = s.value;
    for (let i = 0; i < 60; i++) expect(stepSwimStamina(s, c, { dt: 1 / 60, sprint: true }).sprintActive).toBe(true);
    expect(v1 - s.value).toBeCloseTo(0.15, 6);
    // Run it dry: tired (no sprint), then a pip every 2 s at 0.
    let pips = 0;
    let firstPip = -1;
    let zeroAt = -1;
    for (let i = 0; i < 60 * 30; i++) {
      const r = stepSwimStamina(s, c, { dt: 1 / 60, sprint: true });
      if (s.value <= 0 && zeroAt < 0) zeroAt = i;
      if (r.pip) {
        pips++;
        if (firstPip < 0) firstPip = i;
      }
      if (zeroAt >= 0 && i > zeroAt) expect(r.sprintActive).toBe(false);
    }
    expect(s.exhausted).toBe(true);
    expect((firstPip - zeroAt) / 60).toBeCloseTo(2, 1);
    expect(pips).toBeGreaterThanOrEqual(5);
  });

  it('the speed eases to the stick and glides to a stop; the body turns at the swim rate', () => {
    let v: [number, number] = [0, 0];
    for (let i = 0; i < 90; i++) v = stepSwimVel(v, [0.55, 0], 1 / 60);
    expect(v[0]).toBeGreaterThan(0.53);
    expect(v[0]).toBeLessThanOrEqual(0.55);
    for (let i = 0; i < 120; i++) v = stepSwimVel(v, [0, 0], 1 / 60);
    expect(Math.abs(v[0])).toBeLessThan(0.01);
    expect(swimTurn(0, Math.PI, 0.1)).toBeCloseTo(MOVE.swim.turn * 0.1, 9);
  });

  it('climbs out onto an edge up to 0.12 m over the surface, not 0.2 m', () => {
    expect(canClimbOut(0.42, 0.3)).toBe(true);
    expect(canClimbOut(0.5, 0.3)).toBe(false);
    expect(canClimbOut(0.31, 0.3)).toBe(true);
  });

  it('strokes: about every 0.42 s at the swim speed, faster sprinting, slow treading water', () => {
    const count = (speed: number): number => {
      let p = 0;
      let n = 0;
      for (let i = 0; i < 600; i++) {
        const r = stepStroke(p, speed, 1 / 60);
        p = r.phase;
        if (r.stroke) n++;
      }
      return n;
    };
    expect(count(0.55)).toBeGreaterThanOrEqual(23);
    expect(count(0.55)).toBeLessThanOrEqual(24);
    expect(count(0.8)).toBeGreaterThan(count(0.55));
    expect(count(0)).toBeLessThan(count(0.55));
  });
});
