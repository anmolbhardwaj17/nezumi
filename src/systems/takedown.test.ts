import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { CampMind } from '../actors/dobu/camp';
import { newCombat, stepCombat, type CombatInput } from '../actors/player/combat';
import { SURFACE_INFO } from './noise';
import { biteSpot, napePoint, pickTakedown, snoutAt, TAKEDOWN, takedownCheck, takedownNoise, TakedownStun, type TakedownSubject } from './takedown';

/** A grunt at the origin facing +z (its back toward -z). */
const grunt = (o: Partial<TakedownSubject> = {}): TakedownSubject => ({ id: 'g', pos: [0, 0, 0], yaw: 0, scale: 1.18, state: 'unaware', can: true, ...o });
/** Haru's feet `d` m from the grunt, `deg` degrees off its back (+ toward its left, +x). */
const behind = (d: number, deg: number): Vec3Tuple => {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a) * d, 0, -Math.cos(a) * d];
};

describe('sneak takedown rules (P5-011)', () => {
  it('is open within 0.8 m and inside 70 degrees of the back, on both sides (P7-348: the prompt and the press share it)', () => {
    expect(TAKEDOWN.range).toBe(0.8);
    expect(takedownCheck(behind(0.3, 0), grunt()).ok).toBe(true);
    for (const d of [0.45, 0.6, 0.79]) expect(takedownCheck(behind(d, 0), grunt()).ok).toBe(true);
    expect(takedownCheck(behind(0.6, 69), grunt()).ok).toBe(true);
    expect(takedownCheck(behind(0.6, -69), grunt()).ok).toBe(true);
    expect(takedownCheck(behind(0.85, 0), grunt()).why).toBe('far');
    expect(takedownCheck(behind(0.6, 71), grunt()).why).toBe('front');
    expect(takedownCheck(behind(0.6, -71), grunt()).why).toBe('front');
  });

  it('the spring reaches the bite spot from anywhere the check is open', () => {
    // The farthest open spot: 0.8 m out, at the arc's edge on either side, on a rotated rat.
    for (const yaw of [0, 0.7, 2.5]) for (const deg of [0, 69, -69]) {
      const g = grunt({ yaw });
      const a = (deg * Math.PI) / 180 + yaw;
      const feet: Vec3Tuple = [Math.sin(a + Math.PI) * 0.79, 0, Math.cos(a + Math.PI) * 0.79];
      expect(takedownCheck(feet, g).ok).toBe(true);
      const { spot } = biteSpot(feet, g, 1);
      expect(Math.hypot(spot[0] - feet[0], spot[2] - feet[2])).toBeLessThanOrEqual(TAKEDOWN.speed * TAKEDOWN.step);
    }
  });

  it('is never open from the front or the side, whatever the range', () => {
    expect(takedownCheck([0, 0, 0.3], grunt()).why).toBe('front');
    expect(takedownCheck([0.3, 0, 0], grunt()).why).toBe('front');
    expect(takedownCheck(behind(0.3, 120), grunt()).why).toBe('front');
  });

  it('is open on an unaware or a suspicious rat, never an investigating or alert one, a sentry or a boss', () => {
    const at = behind(0.3, 10);
    expect(takedownCheck(at, grunt({ state: 'suspicious' })).ok).toBe(true);
    expect(takedownCheck(at, grunt({ state: 'alert' })).why).toBe('alert');
    expect(takedownCheck(at, grunt({ state: 'investigating' })).why).toBe('aware');
    expect(takedownCheck(at, grunt({ can: false })).why).toBe('cannot');
    // A rat on a shelf above him (a sentry's tower) is out of reach.
    expect(takedownCheck(at, grunt({ pos: [0, 0.3, 0] })).why).toBe('level');
  });

  it('picks the nearest open rat', () => {
    const a = grunt({ id: 'a' });
    const b = grunt({ id: 'b', pos: [0, 0, -0.2] });
    expect(pickTakedown(behind(0.45, 0), [a, b])?.id).toBe('b');
    expect(pickTakedown(behind(0.45, 0), [a, { ...b, state: 'alert' }])?.id).toBe('a');
  });

  it('puts the snout on the nape from beside the shoulder on his side, never on the rat', () => {
    for (const deg of [0, 40, -40]) {
      const g = grunt({ yaw: 0.7 });
      const feet = behind(0.4, deg).map((v, i) => v + g.pos[i]!) as unknown as Vec3Tuple;
      // Rotate the approach with the rat's heading.
      const c = Math.cos(0.7);
      const s = Math.sin(0.7);
      const f: Vec3Tuple = [feet[0] * c + feet[2] * s, 0, -feet[0] * s + feet[2] * c];
      const b = biteSpot(f, g);
      const tip = snoutAt(b.spot, b.yaw);
      const n = napePoint(g);
      expect(Math.hypot(tip[0] - n[0], tip[1] - n[2])).toBeLessThan(1e-6);
      // His feet stand clear of the rat's body (its 0.06 m radius plus his own, about 0.04).
      expect(Math.hypot(b.spot[0] - g.pos[0], b.spot[2] - g.pos[2])).toBeGreaterThan(0.1);
      // On the side he came from.
      if (deg !== 0) expect(b.side).toBe(deg > 0 ? -1 : 1);
    }
  });

  it('is a 0.4 m scuffle times the floor', () => {
    expect(TAKEDOWN.noise).toBe(0.4);
    expect(takedownNoise(1)).toBeCloseTo(0.4, 9);
    expect(takedownNoise(SURFACE_INFO.metal.loud)).toBeCloseTo(0.4 * SURFACE_INFO.metal.loud, 9);
  });

  it('stuns 30 s: the stir tell starts at 27 s, then it wakes', () => {
    const s = new TakedownStun();
    expect(s.length).toBe(30);
    const dt = 1 / 60;
    let stirAt = -1;
    let wakeAt = -1;
    for (let i = 1; i <= 60 * 31; i++) {
      const e = s.step(dt);
      if (e === 'stir') stirAt = i * dt;
      if (e === 'wake') wakeAt = i * dt;
    }
    expect(stirAt).toBeCloseTo(27, 1);
    expect(wakeAt).toBeCloseTo(30, 1);
    expect(s.phase).toBe('woke');
  });

  it('wakes a grunt dazed into a search (investigating at its spot); a plain wake looks round', () => {
    const m = new CampMind('grunt');
    m.knockDown();
    expect(m.act).toBe('down');
    m.wake(true, [1, 0, 2]);
    expect(m.act).toBe('search');
    expect(m.meter.state).toBe('investigating');
    expect(m.meter.lastKnown).toEqual([1, 0, 2]);
    // It searches `TAKEDOWN.search` s, then walks back calm.
    m.stepLook(TAKEDOWN.search - 0.1);
    expect(m.act).toBe('search');
    m.stepLook(0.2);
    expect(m.act).toBe('return');
    const p = new CampMind('grunt');
    p.knockDown();
    p.wake();
    expect(p.act).toBe('look');
  });
});

describe('the takedown act in the combat rules (P5-011)', () => {
  const input = (o: Partial<CombatInput> = {}): CombatInput => ({ dodge: false, attack: false, can: true, canBite: true, galloping: false, stamina: 1, stick: null, facing: 0, aim: null, ...o });
  const aim = { id: 'g', spot: [0.1, 0, 0] as Vec3Tuple, yaw: -0.5 };

  it('attack with a takedown open springs at the nape and costs no stamina (even with none left)', () => {
    for (const stamina of [1, 0]) {
      const s = newCombat();
      const r = stepCombat(s, input({ attack: true, takedown: aim, stamina }), 1 / 60);
      expect(r.start).toBe('takedown');
      expect(r.cost).toBe(0);
      expect(s.td?.id).toBe('g');
    }
  });

  it('without one (alert, in front, too far) attack is the plain bite', () => {
    const s = newCombat();
    expect(stepCombat(s, input({ attack: true, takedown: null }), 1 / 60).start).toBe('bite');
  });

  it('runs its length, bites once at hitAt, and takes no dodge or second press meanwhile', () => {
    const s = newCombat();
    stepCombat(s, input({ attack: true, takedown: aim }), 1 / 60);
    let ended = -1;
    for (let i = 1; i < 60; i++) {
      const r = stepCombat(s, input({ attack: i % 3 === 0, dodge: i === 5 }), 1 / 60);
      if (r.ended === 'takedown') {
        ended = i / 60;
        break;
      }
      if (r.start) throw new Error(`started ${r.start} at step ${i}`);
    }
    expect(ended).toBeCloseTo(TAKEDOWN.time, 1);
    expect(s.act).toBe('none');
    expect(s.td).toBeNull();
  });
});
