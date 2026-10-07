import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { STOMP } from '../human/gait';
import { Attack, COMBAT, stompSpot, type AttackEvent } from './combat';

const DT = 1 / 60;
const body = { pos: [0, 0, 0] as Vec3Tuple, yaw: 0 };

/** Runs the attack until `seconds` passed; `rat` may change over time. Returns every event with its time. */
function run(a: Attack, seconds: number, rat: (t: number) => { pos: Vec3Tuple; rise: number } | null, ready = true): Array<{ t: number; e: AttackEvent }> {
  const out: Array<{ t: number; e: AttackEvent }> = [];
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    const t = (i + 1) * DT;
    for (const e of a.tick(DT, body, rat(t), ready)) out.push({ t, e });
  }
  return out;
}

describe('stomp timing', () => {
  it('the wind-up is exactly the stomp timeline: 0.6 s from the first warning to the contact', () => {
    expect(COMBAT.stompWindup).toBe(STOMP.windup);
    expect(COMBAT.stompWindup).toBeCloseTo(0.6, 9);
    const a = new Attack();
    const spot = stompSpot(body.pos, body.yaw);
    const ev = run(a, 1.5, () => ({ pos: spot, rise: 0 }));
    const start = ev.find((x) => x.e.type === 'windup');
    const contact = ev.find((x) => x.e.type === 'contact');
    expect(start).toBeDefined();
    expect(contact).toBeDefined();
    // Both on a step boundary: the contact is the 36th step after the wind-up began.
    expect((contact?.t ?? 0) - (start?.t ?? 0)).toBeGreaterThanOrEqual(0.6 - 1e-6);
    expect((contact?.t ?? 0) - (start?.t ?? 0)).toBeLessThan(0.6 + DT + 1e-6);
  });

  it('the spot is the right shoe, 0.39 m ahead and 9 cm to his right, and fixed when the wind-up starts', () => {
    const a0 = stompSpot([1, 0, 2], 0);
    expect(a0[0]).toBeCloseTo(1 - 0.091, 9);
    expect(a0[2]).toBeCloseTo(2.39, 9);
    // Facing +x (yaw 90 degrees) his right is +z (x runs to his left when he faces +z).
    const s = stompSpot([0, 0, 0], Math.PI / 2);
    expect(s[0]).toBeCloseTo(0.39, 9);
    expect(s[2]).toBeCloseTo(0.091, 9);
    expect(Math.hypot(a0[0] - 1, a0[2] - 2)).toBeCloseTo(Math.hypot(0.091, 0.39), 9);
    const a = new Attack();
    const spot = stompSpot(body.pos, body.yaw);
    run(a, 0.1, () => ({ pos: spot, rise: 0 }));
    const fixed = a.spot ? [...a.spot] : null;
    // A guard that turns during the wind-up does not move the shadow.
    a.tick(DT, { pos: [0, 0, 0], yaw: 1 }, { pos: spot, rise: 0 }, true);
    expect(a.spot).toEqual(fixed);
  });

  it('a rat that stands in the circle is hit at the contact and the catch follows', () => {
    const a = new Attack();
    const spot = stompSpot(body.pos, body.yaw);
    const ev = run(a, 1, () => ({ pos: [spot[0] + 0.1, 0, spot[2]], rise: 0 }));
    const contact = ev.find((x) => x.e.type === 'contact')?.e;
    expect(contact && contact.type === 'contact' && contact.hit).toBe(true);
    expect(ev.some((x) => x.e.type === 'caught' && x.e.how === 'stomp')).toBe(true);
  });

  it('a rat that moves out of the 0.18 m circle in the wind-up is missed, and the guard recovers until 1.2 s', () => {
    const a = new Attack();
    const spot = stompSpot(body.pos, body.yaw);
    const ev = run(a, 1.0, (t) => ({ pos: t < 0.2 ? spot : [spot[0] + 0.3, 0, spot[2]], rise: 0 }));
    const contact = ev.find((x) => x.e.type === 'contact')?.e;
    expect(contact && contact.type === 'contact' && contact.hit).toBe(false);
    expect(ev.some((x) => x.e.type === 'caught')).toBe(false);
    expect(a.phase).toBe('recover');
    run(a, 0.5, () => null);
    expect(a.phase).toBe('none');
  });

  it('the hit circle is 0.18 m: 0.17 hits, 0.19 misses', () => {
    for (const [d, hit] of [[0.17, true], [0.19, false]] as const) {
      const a = new Attack();
      const spot = stompSpot(body.pos, body.yaw);
      let start = true;
      const ev = run(a, 1, () => {
        const p: Vec3Tuple = start ? spot : [spot[0] + d, 0, spot[2]];
        start = false;
        return { pos: p, rise: 0 };
      });
      const c = ev.find((x) => x.e.type === 'contact')?.e;
      expect(c && c.type === 'contact' && c.hit).toBe(hit);
    }
  });

  it('a hop over the shoe is clear, and a rat on a table 0.6 m up is never stomped or grabbed', () => {
    const a = new Attack();
    const spot = stompSpot(body.pos, body.yaw);
    const ev = run(a, 1, (t) => ({ pos: spot, rise: t > 0.5 ? 0.16 : 0 }));
    const c = ev.find((x) => x.e.type === 'contact')?.e;
    expect(c && c.type === 'contact' && c.hit).toBe(false);
    const b = new Attack();
    expect(run(b, 1, () => ({ pos: spot, rise: 0.6 })).length).toBe(0);
  });

  it('nothing starts unless the guard is ready (alert and the rat known)', () => {
    const a = new Attack();
    const spot = stompSpot(body.pos, body.yaw);
    expect(run(a, 1, () => ({ pos: spot, rise: 0 }), false)).toEqual([]);
    expect(a.phase).toBe('none');
  });

  it('a rat farther than the trigger distance from the landing spot is not aimed at', () => {
    const a = new Attack();
    const spot = stompSpot(body.pos, body.yaw);
    expect(run(a, 1, () => ({ pos: [spot[0] + COMBAT.trigger + 0.05, 0, spot[2]], rise: 0 })).length).toBe(0);
  });
});

describe('grab', () => {
  it('a rat within 0.35 m for 0.45 s is caught', () => {
    const a = new Attack();
    const ev = run(a, 1, () => ({ pos: [0.2, 0, 0.1], rise: 0 }));
    expect(ev[0]?.e.type).toBe('grab_start');
    const caught = ev.find((x) => x.e.type === 'caught');
    expect(caught && caught.e.type === 'caught' && caught.e.how).toBe('grab');
    expect(caught?.t).toBeGreaterThanOrEqual(COMBAT.grabTime - 1e-6);
    expect(caught?.t).toBeLessThan(COMBAT.grabTime + 3 * DT);
  });

  it('stepping away in time escapes it', () => {
    const a = new Attack();
    const ev = run(a, 1, (t) => ({ pos: t < 0.3 ? [0.2, 0, 0.1] : [0.6, 0, 0.1], rise: 0 }));
    expect(ev.some((x) => x.e.type === 'grab_abort')).toBe(true);
    expect(ev.some((x) => x.e.type === 'caught')).toBe(false);
  });

  it('too close to stomp (the foot lands 0.36 m ahead) means a grab, not a stomp', () => {
    const a = new Attack();
    const ev = run(a, 0.2, () => ({ pos: [0, 0, 0.05], rise: 0 }));
    expect(ev.some((x) => x.e.type === 'windup')).toBe(false);
    expect(a.phase).toBe('grab');
  });
});
