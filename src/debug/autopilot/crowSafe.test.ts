import { describe, expect, it } from 'vitest';
import { CROW } from '../../actors/crow/tuning';
import { CrowBrain, type CrowHome } from '../../actors/crow/crowBrain';
import { soonestStrike, strikeIn } from './crowSafe';
import type { CrowSnapshot } from './types';

type Crow = CrowSnapshot['crows'][number];
const LOCK_DIVE = CROW.lock + CROW.dive.time;

const home = (cx: number, cz: number, r = 3, dir: 1 | -1 = -1, phase = 0): CrowHome => ({ center: [cx, 0, cz], radius: r, height: 7.6, roost: [cx, 1, cz], roostYaw: 0, dir, phase });
const snap = (b: CrowBrain, id = 'c'): Crow => ({
  id,
  npc: false,
  mode: b.mode,
  t: b.t,
  lockFill: b.lockFill,
  cooldown: b.cooldown,
  pos: [b.pos[0], b.pos[1], b.pos[2]],
  spot: b.spot,
  diveU: b.diveU,
  circle: { c: [b.cx, b.cz], home: [b.home.center[0], b.home.center[2]], r: b.home.radius, theta: b.theta, dir: b.home.dir },
});

describe('crowSafe.strikeIn (P4-027)', () => {
  it('a crow whose circle never comes within sight never strikes', () => {
    const b = new CrowBrain(home(0, 0));
    expect(strikeIn(snap(b), [20, 0, 0])).toBe(Infinity);
  });

  it('a crow in sight now strikes after a lock and a dive', () => {
    const b = new CrowBrain(home(0, 0));
    expect(strikeIn(snap(b), [2, 0, 0])).toBeCloseTo(LOCK_DIVE, 5);
  });

  it('locking or diving: the rest of it', () => {
    const lock: Crow = { id: 'c', npc: false, mode: 'lock', t: 0.6, lockFill: 0.5, cooldown: 0, pos: [0, 7, 0], spot: null, diveU: null };
    expect(strikeIn(lock, [1, 0, 0])).toBeCloseTo(CROW.lock / 2 + CROW.dive.time, 5);
    const dive: Crow = { ...lock, mode: 'dive', lockFill: 1, diveU: 0.75 };
    expect(strikeIn(dive, [1, 0, 0])).toBeCloseTo(0.25 * CROW.dive.time, 5);
  });

  it('recovering: its cooldown, then a lock and a dive', () => {
    const rec: Crow = { id: 'c', npc: false, mode: 'recover', t: 0.5, lockFill: 0, cooldown: 3.5, pos: [0, 5, 0], spot: null, diveU: null };
    expect(strikeIn(rec, [1, 0, 0])).toBeCloseTo(3.5 + LOCK_DIVE, 5);
  });

  it('is a lower bound on the real brain: no lock starts before the predicted lock time', () => {
    // A rat 9.9 m from the centre of a 3 m circle (the junction box from crow_b's home): in sight for part of each lap.
    for (const phase of [0, 1, 2, 3, 4, 5]) {
      const b = new CrowBrain(home(12, 3.2, 3, -1, phase));
      const rat: [number, number, number] = [19.2, 0, 10];
      const predicted = strikeIn(snap(b), rat, { margin: 0 });
      expect(Number.isFinite(predicted)).toBe(true);
      let t = 0;
      while (b.mode === 'circle' && t < 10) {
        b.step(0.01, { rat, open: true, dodging: false, night: false });
        t += 0.01;
      }
      expect(b.mode).toBe('lock');
      expect(t + LOCK_DIVE).toBeGreaterThanOrEqual(predicted - 0.06);
    }
  });

  it('soonest over all crows; none is Infinity', () => {
    const far = new CrowBrain(home(0, 0));
    const near = new CrowBrain(home(18, 10));
    const s: CrowSnapshot = { crows: [snap(far, 'a'), snap(near, 'b')] };
    expect(soonestStrike(s, [19, 0, 10])).toBeCloseTo(LOCK_DIVE, 5);
    expect(soonestStrike(null, [19, 0, 10])).toBe(Infinity);
    expect(soonestStrike({ crows: [] }, [19, 0, 10])).toBe(Infinity);
  });
});
