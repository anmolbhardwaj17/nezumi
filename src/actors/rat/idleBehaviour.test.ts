import { describe, expect, it } from 'vitest';
import { COAT, IDLE, IdleDirector, WetCoat, threatNear, type IdleSense } from './idleBehaviour';

const DT = 1 / 60;
const calm: IdleSense = { free: true, tense: false, wet: false };

/** Steps until a cue matches, returns the seconds it took (Infinity past `limit`). */
function until(d: IdleDirector, s: IdleSense, match: (c: ReturnType<IdleDirector['step']>) => boolean, limit = 120): number {
  for (let t = 0; t < limit; t += DT) if (match(d.step(DT, s))) return t + DT;
  return Infinity;
}

describe('P6-003 idle director', () => {
  it('a still dry rat grooms 8 to 15 s after he stops, then again after the gap, for many seeds', () => {
    for (let seed = 1; seed < 40; seed++) {
      const d = new IdleDirector(seed);
      const first = until(d, calm, (c) => c.started === 'groom');
      expect(first).toBeGreaterThanOrEqual(IDLE.groomAfter[0]);
      expect(first).toBeLessThanOrEqual(IDLE.groomAfter[1] + DT);
      const next = until(d, calm, (c) => c.started === 'groom');
      expect(next).toBeGreaterThanOrEqual(IDLE.groomSec + IDLE.groomAgain[0] - DT);
      expect(next).toBeLessThanOrEqual(IDLE.groomSec + IDLE.groomAgain[1] + DT);
    }
  });

  it('is the same on a replay and after a reset (no Math.random)', () => {
    const a = new IdleDirector(5);
    const b = new IdleDirector(5);
    const ta = until(a, calm, (c) => c.started === 'groom');
    expect(until(b, calm, (c) => c.started === 'groom')).toBe(ta);
    a.reset();
    expect(until(a, calm, (c) => c.started === 'groom')).toBe(ta);
  });

  it('any input cancels on that same step and the wait starts over', () => {
    const d = new IdleDirector(3);
    until(d, calm, (c) => c.started === 'groom');
    d.step(DT, calm);
    expect(d.act).toBe('groom');
    const cue = d.step(DT, { ...calm, free: false });
    expect(cue.cancelled).toBe('groom');
    expect(d.act).toBeNull();
    expect(until(d, calm, (c) => c.started !== null)).toBeGreaterThanOrEqual(IDLE.groomAfter[0]);
  });

  it('a threat near cancels a groom, holds the tense pose and blocks relaxed idles until he has calmed down', () => {
    const d = new IdleDirector(2);
    until(d, calm, (c) => c.started === 'groom');
    const near = { ...calm, tense: true };
    expect(d.step(DT, near).cancelled).toBe('groom');
    expect(d.tense).toBe(true);
    for (let t = 0; t < 60; t += DT) expect(d.step(DT, near).started).toBeNull();
    const off = d.step(DT, calm);
    expect(off.tense).toBe(false);
    expect(until(d, calm, (c) => c.started !== null)).toBeGreaterThanOrEqual(IDLE.calmDown - DT * 2);
  });

  it('walking past a guard does not flash the tense pose; a short stop near one does', () => {
    const d = new IdleDirector(2);
    const near = { ...calm, tense: true };
    for (let i = 0; i < 10; i++) expect(d.step(DT, near).tense).toBeNull();
    d.step(DT, { ...near, free: false });
    expect(until(d, near, (c) => c.tense === true)).toBeCloseTo(IDLE.tenseAfter, 1);
  });

  it('a wet rat shakes soon after he stops, not again inside the gap, and only when wet', () => {
    const d = new IdleDirector(4);
    const wet = { ...calm, wet: true };
    expect(until(d, wet, (c) => c.started === 'shake')).toBeCloseTo(IDLE.shakeAfter, 1);
    expect(until(d, wet, (c) => c.started === 'shake')).toBeCloseTo(IDLE.shakeGap, 1);
    const dry = new IdleDirector(4);
    expect(until(dry, calm, (c) => c.started === 'shake', 200)).toBe(Infinity);
  });

  it('never grooms while wet', () => {
    const d = new IdleDirector(9);
    expect(until(d, { ...calm, wet: true }, (c) => c.started === 'groom', 200)).toBe(Infinity);
  });
});

describe('P6-003 wet coat', () => {
  it('a swim soaks it, a wet floor soaks it in about a second, a shake takes most of it, it dries slowly', () => {
    const c = new WetCoat();
    expect(c.wet).toBe(false);
    c.step(DT, { swimming: true, wetFloor: false });
    expect(c.level).toBe(1);
    c.shake();
    expect(c.level).toBeCloseTo(COAT.shaken, 6);
    expect(c.wet).toBe(false);
    c.reset();
    for (let i = 0; i < 60; i++) c.step(DT, { swimming: false, wetFloor: true });
    expect(c.wet).toBe(true);
    c.level = 1;
    for (let i = 0; i < 60 * 60; i++) c.step(DT, { swimming: false, wetFloor: false });
    expect(c.level).toBeGreaterThan(0.45);
    expect(c.level).toBeLessThan(0.55);
  });
});

describe('P6-003 threats', () => {
  const at = [0, 0, 0] as const;
  const t = (x: number, o: Partial<{ alert: boolean; ambient: boolean; sitting: boolean }> = {}) => ({ pos: [x, 0, 0] as const, alert: false, ambient: false, sitting: false, ...o });

  it('tenses inside the range, lets go further out, and an alerted one counts from further away', () => {
    expect(threatNear([t(2.9)], at, 1, false)).not.toBeNull();
    expect(threatNear([t(3.3)], at, 1, false)).toBeNull();
    expect(threatNear([t(3.3)], at, 1, true)).not.toBeNull();
    expect(threatNear([t(3.7)], at, 1, true)).toBeNull();
    expect(threatNear([t(7, { alert: true })], at, 1, false)).not.toBeNull();
  });

  it('a passer by or a seated human is no threat, and the nearest one wins', () => {
    expect(threatNear([t(1, { ambient: true }), t(1, { sitting: true })], at, 1, false)).toBeNull();
    expect(threatNear([t(2.5), t(1.5)], at, 1, false)?.[0]).toBe(1.5);
  });
});
