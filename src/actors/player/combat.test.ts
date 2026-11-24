import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { TrainingDummy, type FightBody } from '../../systems/fight';
import { aimLunge, cancelCombat, COMBAT, dashSpeed, dodgeDir, firstHit, hitsBody, invulnerable, jawVolume, landHit, lockTarget, newCombat, peaceful, rollSide, stepCombat, type CombatInput, type CombatState } from './combat';

const idle = (o: Partial<CombatInput> = {}): CombatInput => ({ dodge: false, attack: false, can: true, canBite: true, galloping: false, stamina: 1, stick: null, facing: 0, aim: null, ...o });

/** Steps until the act under way ends; returns the steps taken. */
function runOut(s: CombatState, dt: number, max = 200): number {
  let n = 0;
  while (s.act !== 'none' && n < max) {
    stepCombat(s, idle(), dt);
    n++;
  }
  return n;
}

describe('combat state machine (P3-013)', () => {
  it('a dodge lasts 0.35 s and is invulnerable for its first 0.25 s', () => {
    const s = newCombat();
    expect(stepCombat(s, idle({ dodge: true }), 1 / 60).start).toBe('dodge');
    let safe = 0;
    let n = 1;
    while (s.act === 'dodge') {
      if (invulnerable(s)) safe = n;
      stepCombat(s, idle(), 1 / 60);
      n++;
    }
    // 21 steps of 1/60 s (0.35 s), the first 15 (0.25 s) without damage.
    expect(n - 1).toBe(21);
    expect(safe).toBe(15);
  });

  it('the lunge window: attack 0.29 s after a dodge ends lunges, 0.31 s bites', () => {
    for (const [after, want] of [[0.29, 'lunge'], [0.31, 'bite'], [0.0, 'lunge'], [0.3, 'lunge']] as const) {
      const dt = 0.01;
      const s = newCombat();
      stepCombat(s, idle({ dodge: true }), dt);
      runOut(s, dt);
      // The dodge ended on this step (since 0); `after` s more of idle steps, then the press.
      const k = Math.round(after / dt) - 1;
      for (let i = 0; i < k; i++) stepCombat(s, idle(), dt);
      const r = after === 0 ? null : stepCombat(s, idle({ attack: true }), dt);
      if (after === 0) {
        // Pressed during the roll: queued, it lunges on the step the roll ends.
        const q = newCombat();
        stepCombat(q, idle({ dodge: true }), dt);
        stepCombat(q, idle({ attack: true }), dt);
        expect(q.queued).toBe(true);
        let started = null;
        for (let i = 0; i < 60 && !started; i++) started = stepCombat(q, idle(), dt).start;
        expect(started).toBe('lunge');
        continue;
      }
      expect(r?.start, `${after} s`).toBe(want);
    }
  });

  it('attack alone bites; attack while galloping lunges; a lunge without 30 stamina is a bite', () => {
    const a = newCombat();
    expect(stepCombat(a, idle({ attack: true }), 1 / 60).start).toBe('bite');
    const g = newCombat();
    expect(stepCombat(g, idle({ attack: true, galloping: true }), 1 / 60).start).toBe('lunge');
    const w = newCombat();
    expect(stepCombat(w, idle({ attack: true, galloping: true, stamina: 0.29 }), 1 / 60).start).toBe('bite');
  });

  it('one button at a time: dodge then attack is a lunge with nothing held (no chord needed)', () => {
    const s = newCombat();
    stepCombat(s, idle({ dodge: true }), 1 / 60);
    runOut(s, 1 / 60);
    expect(stepCombat(s, idle({ attack: true }), 1 / 60).start).toBe('lunge');
  });

  it('a missed lunge leaves 0.5 s with no dodge; a hit recovers in 0.2 s and may dodge out', () => {
    const s = newCombat();
    stepCombat(s, idle({ attack: true, galloping: true }), 1 / 60);
    let miss = false;
    let n = 0;
    while (!miss && n < 100) {
      miss = stepCombat(s, idle(), 1 / 60).miss;
      n++;
    }
    expect(n).toBe(18); // the 0.3 s dash
    expect(s.act).toBe('recover');
    expect(stepCombat(s, idle({ dodge: true }), 1 / 60).start).toBeNull();
    expect(runOut(s, 1 / 60)).toBe(29); // 0.5 s in all (one step was taken above)
    const h = newCombat();
    stepCombat(h, idle({ attack: true, galloping: true }), 1 / 60);
    landHit(h, 'dummy');
    expect(h.act).toBe('recover');
    expect(stepCombat(h, idle({ dodge: true }), 1 / 60).start).toBe('dodge');
  });

  it('nothing starts off the floor or with the mouth full; cancel ends an act', () => {
    const s = newCombat();
    expect(stepCombat(s, idle({ dodge: true, can: false }), 1 / 60).start).toBeNull();
    expect(stepCombat(s, idle({ attack: true, canBite: false }), 1 / 60).start).toBeNull();
    expect(stepCombat(s, idle({ dodge: true, canBite: false }), 1 / 60).start).toBe('dodge');
    cancelCombat(s);
    expect(s.act).toBe('none');
  });

  it('dodge direction: along the stick, straight back without; the roll side follows the stick', () => {
    expect(dodgeDir(null, 0)).toEqual([-0, -1]);
    expect(dodgeDir([2, 0], 0)).toEqual([1, 0]);
    // P7-207: with no stick and a safety test, a roll back off an edge (z < 0 is a drop) turns to the rat's right (-x).
    const noDropBehind = (d: [number, number]): boolean => d[1] > -0.5;
    expect(dodgeDir(null, 0, noDropBehind)).toEqual([-1, 0]);
    expect(dodgeDir(null, 0, (d) => d[1] > 0.5)).toEqual([0, 1]);
    expect(dodgeDir(null, 0, () => false)).toEqual([-0, -1]);
    // A stick wins over the safety test.
    expect(dodgeDir([0, -1], 0, noDropBehind)).toEqual([0, -1]);
    // Facing +z, +x is the rat's left: a dodge toward -x rolls right, toward +x rolls left.
    expect(rollSide([-1, 0], 0)).toBe(1);
    expect(rollSide([1, 0], 0)).toBe(-1);
    expect(rollSide([0, -1], 0)).toBe(1);
  });

  it('the dash profile covers its distance exactly: 0.6 m dodge in 21 steps, 0.7 m lunge in 18', () => {
    const sum = (dist: number, time: number): number => {
      let d = 0;
      for (let t = 0; t < time - 1e-9; t += 1 / 60) d += dashSpeed(dist, time, t, 1 / 60) / 60;
      return d;
    };
    expect(sum(COMBAT.dodge.dist, COMBAT.dodge.time)).toBeCloseTo(0.6, 9);
    expect(sum(COMBAT.lunge.dist, COMBAT.lunge.dash)).toBeCloseTo(0.7, 9);
    expect(dashSpeed(0.6, 0.35, 0, 1 / 60)).toBeGreaterThan(dashSpeed(0.6, 0.35, 0.3, 1 / 60));
  });
});

describe('hit tests (P3-013)', () => {
  const at = (z: number, r = 0.045, h = 0.11): FightBody => ({ id: `t${z}`, pos: [0, 0, z], radius: r, height: h });
  it('the jaws reach 0.12 m past the capsule front: a body whose near side is within reach is hit, one further is not', () => {
    const v = jawVolume([0, 0, 0], 0);
    expect(v.b[2]).toBeCloseTo(0.15, 9);
    // Near side at 0.15 + jaw radius: just touching.
    expect(hitsBody(v, at(0.15 + COMBAT.jaw.r + 0.045 - 0.001))).toBe(true);
    expect(hitsBody(v, at(0.15 + COMBAT.jaw.r + 0.045 + 0.001))).toBe(false);
    // Behind the rat, beside it, or high above it: no hit.
    expect(hitsBody(v, at(-0.12))).toBe(false);
    expect(hitsBody(v, { id: 's', pos: [0.2, 0, 0.1], radius: 0.045, height: 0.1 })).toBe(false);
    expect(hitsBody(v, { id: 'u', pos: [0, 0.2, 0.1], radius: 0.045, height: 0.1 })).toBe(false);
  });
  it('turned with the heading and scaled with the rat', () => {
    const v = jawVolume([1, 0, 1], Math.PI / 2, 1.5);
    expect(v.b[0]).toBeCloseTo(1 + 0.15 * 1.5, 9);
    expect(v.b[2]).toBeCloseTo(1, 9);
  });
  it('first hit is the nearest body in front', () => {
    const v = jawVolume([0, 0, 0], 0);
    expect(firstHit(v, [at(0.2), at(0.12)])?.id).toBe('t0.12');
    expect(firstHit(v, [at(0.5)])).toBeNull();
  });
  it('vs rats only: a cook or cat close by and nearer than any rat makes attack do nothing', () => {
    const feet: Vec3Tuple = [0, 0, 0];
    expect(peaceful(feet, [], [[0.6, 0, 0]])).toBe(true);
    expect(peaceful(feet, [], [[2, 0, 0]])).toBe(false);
    expect(peaceful(feet, [at(0.2)], [[0.6, 0, 0]])).toBe(false);
    expect(peaceful(feet, [at(1.0)], [[0.6, 0, 0]])).toBe(true);
    expect(peaceful(feet, [], [])).toBe(false);
  });
  it('the lunge aims at a rat in its cone and range', () => {
    expect(aimLunge([0, 0, 0], 0, [at(0.6)])).toBeCloseTo(0, 9);
    expect(aimLunge([0, 0, 0], 0, [{ id: 'x', pos: [0.3, 0, 0.6], radius: 0.045, height: 0.1 }])).toBeCloseTo(Math.atan2(0.3, 0.6), 9);
    expect(aimLunge([0, 0, 0], 0, [{ id: 'x', pos: [0.6, 0, 0.1], radius: 0.045, height: 0.1 }])).toBeNull();
    expect(aimLunge([0, 0, 0], 0, [at(1.5)])).toBeNull();
  });
  it('the training dummy logs hits and wobbles back to rest', () => {
    const d = new TrainingDummy({ id: 'dummy', pos: [0, 0, 0.2], radius: 0.045, height: 0.11 });
    expect(d.takeHit({ by: 'haru', kind: 'lunge', n: 2, dir: [0, 1], knock: 1.4, stagger: 0.6, pos: [0, 0.03, 0.16] })).toBe(true);
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      d.step(1 / 60);
      peak = Math.max(peak, Math.abs(d.tilt().angle));
    }
    expect(peak).toBeGreaterThan(0.1);
    for (let i = 0; i < 240; i++) d.step(1 / 60);
    expect(Math.abs(d.tilt().angle)).toBeLessThan(0.005);
    expect(d.info()).toMatchObject({ hits: 1, damage: 2 });
  });
});

describe('P4-067 soft lock (lockTarget)', () => {
  const rat = (id: string, x: number, z: number) => ({ id, pos: [x, 0, z] as [number, number, number], radius: 0.06, height: 0.13 });
  it('picks the nearest rat in front within range, with the step a bite takes toward it', () => {
    const p = lockTarget([0, 0, 0], 0, [rat('far', 0, 0.9), rat('near', 0.1, 0.45), rat('behind', 0, -0.3)]);
    expect(p?.id).toBe('near');
    expect(p?.step).toBeCloseTo(Math.hypot(0.1, 0.45) - COMBAT.lock.contact, 6);
    expect(p?.yaw).toBeCloseTo(Math.atan2(0.1, 0.45), 6);
  });
  it('nothing out of range, behind the cone or on another floor; the step is capped', () => {
    expect(lockTarget([0, 0, 0], 0, [rat('a', 0, 1.3)])).toBeNull();
    expect(lockTarget([0, 0, 0], 0, [rat('b', 0, -0.5)])).toBeNull();
    expect(lockTarget([0, 0, 0], 0, [{ ...rat('c', 0, 0.4), pos: [0, 0.4, 0.4] }])).toBeNull();
    expect(lockTarget([0, 0, 0], 0, [rat('d', 0, 1.0)])?.step).toBeCloseTo(COMBAT.lock.stepMax, 6);
  });
  it('the rat locked last keeps the lock in a near tie', () => {
    const rats = [rat('x', -0.05, 0.5), rat('y', 0.05, 0.52)];
    expect(lockTarget([0, 0, 0], 0, rats)?.id).toBe('x');
    expect(lockTarget([0, 0, 0], 0, rats, 'y')?.id).toBe('y');
  });
});
