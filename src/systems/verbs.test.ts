import { describe, expect, it } from 'vitest';
import { atBottom, atTop, CLIMB, climbFeet, climbTopExit, findClimbable, isThin, stepClimb, toLocal, type Climbable } from './climb';
import { findGnawable, GNAW, newGnaw, stepGnaw, type Gnawable, type GnawProgress } from './gnaw';
import { findSqueeze, SQUEEZE, squeezePoint, stepSqueeze, type SqueezeGap } from './squeeze';
import { INTERACT, pickFocus, type Interactable } from './interact';

const cloth: Climbable = { id: 'c', kind: 'cloth', base: [0, 0, 5], normal: [0, -1], halfWidth: 0.06, height: 0.6 };

describe('climb', () => {
  it('local coordinates: in front of the wall is positive d', () => {
    const l = toLocal(cloth, [0.02, 0.1, 4.97]);
    expect(l.d).toBeCloseTo(0.03);
    expect(l.h).toBeCloseTo(0.1);
    expect(Math.abs(l.u)).toBeCloseTo(0.02);
  });

  it('attaches when pushing into the patch, not when pushing away, beside it or above it', () => {
    expect(findClimbable([cloth], [0, 0, 4.968], [0, 1])).toBe(cloth);
    expect(findClimbable([cloth], [0, 0, 4.968], [0, -1])).toBeNull();
    expect(findClimbable([cloth], [0.2, 0, 4.968], [0, 1])).toBeNull();
    expect(findClimbable([cloth], [0, 0.62, 4.968], [0, 1])).toBeNull();
    expect(findClimbable([cloth], [0, 0, 4.8], [0, 1])).toBeNull(); // too far from the wall
  });

  it('steps up at the climb speed and clamps to the patch', () => {
    let s = { u: 0, h: 0 };
    for (let i = 0; i < 60; i++) s = stepClimb(cloth, s, { up: 1, side: 0 }, 1 / 60);
    expect(s.h).toBeCloseTo(CLIMB.speedUp, 2);
    for (let i = 0; i < 600; i++) s = stepClimb(cloth, s, { up: 1, side: 1 }, 1 / 60);
    expect(s.h).toBe(cloth.height);
    expect(Math.abs(s.u)).toBeLessThanOrEqual(cloth.halfWidth - CLIMB.edgeMargin + 1e-9);
    expect(atTop(cloth, s, 1)).toBe(true);
    expect(atTop(cloth, s, 0)).toBe(false);
    expect(atBottom({ u: 0, h: 0 }, -1)).toBe(true);
  });

  it('feet sit off the wall and the top exit lands over the edge', () => {
    const f = climbFeet(cloth, 0, 0.3);
    expect(f[2]).toBeCloseTo(5 - CLIMB.offset);
    const e = climbTopExit(cloth, 0);
    expect(e[1]).toBeCloseTo(0.6);
    expect(e[2]).toBeGreaterThan(5);
  });

  it('P2-117: a cable is climbed on its line: feet out by the standoff, sideways input ignored, the rat slides onto it', () => {
    const cable: Climbable = { id: 'k', kind: 'cable', base: [0, 0, 5], normal: [0, -1], halfWidth: 0.05, height: 0.9, standoff: 0.017 };
    expect(isThin(cable)).toBe(true);
    expect(isThin(cloth)).toBe(false);
    expect(climbFeet(cable, 0, 0.3)[2]).toBeCloseTo(5 - CLIMB.offset - 0.017);
    // Still grabbed from the floor in front of the counter.
    expect(findClimbable([cable], [0.02, 0, 4.968], [0, 1])).toBe(cable);
    let s = { u: 0.03, h: 0 };
    for (let i = 0; i < 60; i++) s = stepClimb(cable, s, { up: 1, side: 1 }, 1 / 60);
    expect(s.u).toBe(0);
    expect(s.h).toBeCloseTo(CLIMB.speedUp, 2);
    // The top exit is still measured from the counter front, not the cable.
    expect(climbTopExit(cable, 0)[2]).toBeCloseTo(5 + CLIMB.mantleForward);
  });
});

const gap: SqueezeGap = { id: 'g', a: [0, 0, 7], b: [0, 0, 7.4], height: 0.045, width: 0.1 };

describe('squeeze', () => {
  it('enters from either mouth when pushing along the path', () => {
    const a = findSqueeze([gap], [0, 0, 6.95], [0, 1], { carryingBulky: false, scale: 1 });
    expect(a.entry?.from).toBe('a');
    expect(a.entry?.length).toBeCloseTo(0.4);
    const b = findSqueeze([gap], [0, 0, 7.45], [0, -1], { carryingBulky: false, scale: 1 });
    expect(b.entry?.from).toBe('b');
    expect(b.entry?.dir[1]).toBeCloseTo(-1);
  });

  it('does not enter when pushing away, far from the mouth or sideways', () => {
    expect(findSqueeze([gap], [0, 0, 6.95], [0, -1], { carryingBulky: false, scale: 1 }).entry).toBeNull();
    expect(findSqueeze([gap], [0, 0, 6.5], [0, 1], { carryingBulky: false, scale: 1 }).entry).toBeNull();
    expect(findSqueeze([gap], [0, 0, 6.95], [1, 0], { carryingBulky: false, scale: 1 }).entry).toBeNull();
  });

  it('refuses a bulky carry and a rat that is too big, and says why', () => {
    expect(findSqueeze([gap], [0, 0, 6.95], [0, 1], { carryingBulky: true, scale: 1 })).toEqual({ entry: null, blocked: 'bulky' });
    expect(findSqueeze([gap], [0, 0, 6.95], [0, 1], { carryingBulky: false, scale: 1.4 })).toEqual({ entry: null, blocked: 'too_big' });
  });

  it('crawl advances, reverses out and finishes', () => {
    const entry = findSqueeze([gap], [0, 0, 6.95], [0, 1], { carryingBulky: false, scale: 1 }).entry!;
    let p = { s: 0, done: null as 'forward' | 'back' | null };
    p = stepSqueeze(p, entry, 1, 1);
    expect(p.s).toBeCloseTo(SQUEEZE.speed);
    expect(squeezePoint(entry, p.s)[2]).toBeCloseTo(7 + SQUEEZE.speed);
    p = stepSqueeze(p, entry, -1, 5);
    expect(p.done).toBe('back');
    p = stepSqueeze({ s: 0, done: null }, entry, 1, 10);
    expect(p.done).toBe('forward');
    expect(squeezePoint(entry, p.s)[2]).toBeCloseTo(7.4);
  });
});

const rope: Gnawable = { id: 'rope', kind: 'rope', pos: [0, 0.05, 6], time: 2 };

describe('gnaw', () => {
  it('finds a gnawable in reach only', () => {
    const none = new Map<string, GnawProgress>();
    expect(findGnawable([rope], none, [0, 0, 5.9])).toBe(rope);
    expect(findGnawable([rope], none, [0, 0, 5.5])).toBeNull();
    expect(findGnawable([rope], none, [0, 0.5, 5.9])).toBeNull();
    expect(findGnawable([rope], new Map([['rope', { amount: 1, sincePulse: 0, done: true, tear: 0, torn: false, stage: 3 }]]), [0, 0, 5.9])).toBeNull();
  });

  it('fills in `time` seconds, pulses noise, and finishes once', () => {
    const p = newGnaw();
    let pulses = 0;
    let finished = 0;
    for (let i = 0; i < 130; i++) {
      const r = stepGnaw(rope, p, 1 / 60);
      if (r.pulse) pulses++;
      if (r.finished) finished++;
    }
    expect(p.done).toBe(true);
    expect(finished).toBe(1);
    expect(pulses).toBeGreaterThanOrEqual(4);
    expect(pulses).toBeLessThanOrEqual(5);
    expect(stepGnaw(rope, p, 1)).toEqual({ pulse: false, finished: false, torn: false });
  });

  it('a gnaw speed buff finishes sooner', () => {
    const p = newGnaw();
    for (let i = 0; i < 60; i++) stepGnaw(rope, p, 1 / 60, 2);
    expect(p.done).toBe(true);
    expect(GNAW.reach).toBeGreaterThan(0.05);
  });
});

const lever: Interactable = { id: 'lever', kind: 'lever', pos: [0, 0, 1], radius: 0.15, prompt: 'Pull' };
const pickup: Interactable = { id: 'cap', kind: 'pickup', pos: [0.05, 0, 1.02], radius: 0.12, prompt: 'Pick up', needsFreeMouth: true };
const drop: Interactable = { id: 'out', kind: 'deliver', pos: [0, 0, 1.1], radius: 0.2, prompt: 'Deliver', acceptsCarry: true };

describe('interact focus: places that need a carried item', () => {
  const drain: Interactable = { id: 'drain', kind: 'deliver', pos: [0, 0, 1], radius: 0.36, prompt: 'Drop in', acceptsCarry: true, needsCarry: true, anyFacing: true };
  it('offers a needsCarry spot only to a rat with something in its mouth, from any side', () => {
    expect(pickFocus([drain], [0, 0, 1.2], [0, 1], false)).toBeNull();
    expect(pickFocus([drain], [0, 0, 1.2], [0, 1], true)?.id).toBe('drain'); // standing behind the spot (it is behind the rat): in reach anyway
  });
});

describe('interact focus', () => {
  it('picks the nearest in reach and in front', () => {
    expect(pickFocus([lever, pickup], [0, 0, 0.95], [0, 1], false)?.id).toBe('lever');
    expect(pickFocus([lever], [0, 0, 0.5], [0, 1], false)).toBeNull();
    expect(pickFocus([lever], [0, 0, 1.1], [0, 1], false)).toBeNull(); // behind the rat
  });

  it('a full mouth skips pickups and prefers a delivery spot', () => {
    expect(pickFocus([pickup], [0, 0, 1], [0, 1], true)).toBeNull();
    expect(pickFocus([lever, drop], [0, 0, 1.02], [0, 1], true)?.id).toBe('out');
  });

  it('within 6 cm the facing test is skipped, beyond it a rat facing away loses the focus', () => {
    // Facing +z, the lever is directly behind (-z) at the given distance.
    const behind = (d: number): Interactable => ({ ...lever, pos: [0, 0, -d] });
    expect(INTERACT.alwaysReach).toBe(0.06);
    expect(pickFocus([behind(0.05)], [0, 0, 0], [0, 1], false)?.id).toBe('lever');
    expect(pickFocus([behind(0.059)], [0, 0, 0], [0, 1], false)?.id).toBe('lever');
    expect(pickFocus([behind(0)], [0, 0, 0], [0, 1], false)?.id).toBe('lever'); // exactly on the spot: no divide by zero
    expect(pickFocus([behind(0.061)], [0, 0, 0], [0, 1], false)).toBeNull();
    expect(pickFocus([behind(0.3)], [0, 0, 0], [0, 1], false)).toBeNull();
    // The exemption only skips facing: reach and height still apply.
    expect(pickFocus([{ ...behind(0.05), radius: 0.04 }], [0, 0, 0], [0, 1], false)).toBeNull();
    expect(pickFocus([{ ...behind(0.05), pos: [0, 0.5, -0.05] }], [0, 0, 0], [0, 1], false)).toBeNull();
  });

  it('disabled interactables are ignored', () => {
    expect(pickFocus([{ ...lever, enabled: () => false }], [0, 0, 0.95], [0, 1], false)).toBeNull();
  });
});
