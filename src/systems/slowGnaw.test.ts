import { describe, expect, it } from 'vitest';
import { coolGnaw, DELICATE, findGnawable, newGnaw, stepGnaw, type Gnawable, type GnawProgress } from './gnaw';

/** P4-004 slow gnaw (GAME.md "Chapter 3 systems": Slow gnaw): the delicate gnawable's progress, tear meter and cool down. */
const DT = 1 / 60;
const page: Gnawable = { id: 'page', kind: 'paper', pos: [0, 0, 0], time: 99, delicate: true };

/** Gnaws `on` s, then lets go `off` s, `n` times (or until it is done): the steps and what happened. */
function taps(p: GnawProgress, on: number, off: number, n: number): { torn: boolean; finished: boolean; maxTear: number; t: number } {
  let maxTear = 0;
  let t = 0;
  for (let k = 0; k < n && !p.done; k++) {
    for (let i = 0; i < Math.round(on / DT) && !p.done; i++) {
      const r = stepGnaw(page, p, DT);
      t += DT;
      maxTear = Math.max(maxTear, p.tear);
      if (r.finished) return { torn: r.torn, finished: true, maxTear, t };
    }
    for (let i = 0; i < Math.round(off / DT); i++) {
      coolGnaw(p, DT);
      t += DT;
    }
  }
  return { torn: p.torn, finished: p.done, maxTear, t };
}

describe('slow gnaw (P4-004)', () => {
  it('progress fills at 0.25 a second and the tear meter at 0.5 a second while gnawing (the time field is ignored)', () => {
    const p = newGnaw();
    for (let i = 0; i < 60; i++) stepGnaw(page, p, DT);
    expect(p.amount).toBeCloseTo(DELICATE.rate, 6);
    expect(p.tear).toBeCloseTo(DELICATE.tear, 6);
    expect(DELICATE.rate).toBe(0.25);
    expect(DELICATE.tear).toBe(0.5);
  });

  it('the tear meter cools at 0.6 a second with gnaw let go, never below 0', () => {
    const p = newGnaw();
    for (let i = 0; i < 60; i++) stepGnaw(page, p, DT);
    for (let i = 0; i < 30; i++) coolGnaw(p, DT);
    expect(p.tear).toBeCloseTo(0.5 - 0.3, 6);
    for (let i = 0; i < 120; i++) coolGnaw(p, DT);
    expect(p.tear).toBe(0);
    expect(p.amount).toBeCloseTo(0.25, 6);
  });

  it('a held gnaw fills the tear meter in 2 s and tears it: it still completes (done, with the progress it had)', () => {
    const p = newGnaw();
    let r = stepGnaw(page, p, DT);
    let n = 1;
    while (!r.finished && n < 1000) {
      r = stepGnaw(page, p, DT);
      n++;
    }
    expect(r.torn).toBe(true);
    expect(r.finished).toBe(true);
    expect(p.done).toBe(true);
    expect(p.torn).toBe(true);
    expect(n * DT).toBeCloseTo(2, 1);
    expect(p.amount).toBeCloseTo(0.5, 1);
    // Done is done: no more steps.
    expect(stepGnaw(page, p, DT)).toEqual({ pulse: false, finished: false, torn: false });
  });

  it('taps (0.3 s on, 0.4 s off) get it out whole, the tear meter never near full', () => {
    const r = taps(newGnaw(), 0.3, 0.4, 100);
    expect(r.finished).toBe(true);
    expect(r.torn).toBe(false);
    expect(r.maxTear).toBeLessThan(0.3);
  });

  it('short holds (1 s on, 1 s off) work too', () => {
    const r = taps(newGnaw(), 1.0, 1.0, 100);
    expect(r.finished).toBe(true);
    expect(r.torn).toBe(false);
  });

  it('holds of 1.6 s with 0.5 s rests tear it', () => {
    expect(taps(newGnaw(), 1.6, 0.5, 100).torn).toBe(true);
  });

  it('a normal gnawable has no tear meter and keeps its own time', () => {
    const rope: Gnawable = { id: 'rope', kind: 'rope', pos: [0, 0, 0], time: 1 };
    const p = newGnaw();
    let r = stepGnaw(rope, p, DT);
    let n = 1;
    while (!r.finished) {
      r = stepGnaw(rope, p, DT);
      n++;
    }
    expect(n).toBe(60);
    expect(p.tear).toBe(0);
    expect(r.torn).toBe(false);
  });
});

describe('Gnawable.enabled (P4-030)', () => {
  it('a gnawable that says it is not enabled is never found (M26: the page staged out of the notebook)', () => {
    let on = true;
    const g: Gnawable = { ...page, enabled: () => on };
    expect(findGnawable([g], new Map(), [0.05, 0, 0])?.id).toBe('page');
    on = false;
    expect(findGnawable([g], new Map(), [0.05, 0, 0])).toBeNull();
  });
});
