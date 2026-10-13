import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { STEP_DISTANCE, stepRadius, type MoveStyle } from '../../systems/noise';
import { CAT, CAT_WAKE, CatBrain, catches, leapAt, makeLeap, type CatSense, type CatState } from './catBrain';

const SPEED: Record<MoveStyle, number> = { sneak: 0.45, walk: 1.1, sprint: 2.6 };
const DT = 1 / 60;
/** The lab cat: on a 0.3 m crate; it listens from 0.12 m over its feet. */
const CAT_AT: Vec3Tuple = [0, 0.3, 0];
const EAR: Vec3Tuple = [0, 0.42, 0];

const quiet = (pos: Vec3Tuple = CAT_AT, yaw = 0): CatSense => ({ perceived: false, rat: null, pos, yaw, clear: true });

/** A rat moving along x at `offset` m from the cat (on the floor, tile), from x0 to x1; returns the states the cat went through. */
function pass(style: MoveStyle, offset: number, x0 = -3, x1 = 3, brain = new CatBrain(CAT_AT, 0)): { states: Set<CatState>; peak: number; brain: CatBrain } {
  const states = new Set<CatState>([brain.state]);
  let peak = 0;
  let x = x0;
  let acc = 0;
  const dir = Math.sign(x1 - x0);
  while ((x1 - x) * dir > 0) {
    const d = SPEED[style] * DT;
    x += d * dir;
    acc += d;
    while (acc >= STEP_DISTANCE[style]) {
      acc -= STEP_DISTANCE[style];
      const at: Vec3Tuple = [x, 0, offset];
      brain.hear('step', Math.hypot(at[0] - EAR[0], at[1] - EAR[1], at[2] - EAR[2]), stepRadius('tile', style), at, true);
    }
    brain.tick(DT, quiet());
    states.add(brain.state);
    peak = Math.max(peak, brain.meter.value);
  }
  return { states, peak, brain };
}

/** Walking to and fro over 0.6 m beside the cat for `secs`. */
function linger(style: MoveStyle, offset: number, secs: number): Set<CatState> {
  const brain = new CatBrain(CAT_AT, 0);
  const states = new Set<CatState>();
  let x = -0.3;
  let dir = 1;
  let acc = 0;
  for (let t = 0; t < secs; t += DT) {
    x += dir * SPEED[style] * DT;
    if (Math.abs(x) > 0.3) dir = -dir;
    acc += SPEED[style] * DT;
    while (acc >= STEP_DISTANCE[style]) {
      acc -= STEP_DISTANCE[style];
      const at: Vec3Tuple = [x, 0, offset];
      brain.hear('step', Math.hypot(at[0] - EAR[0], at[1] - EAR[1], at[2] - EAR[2]), stepRadius('tile', style), at, true);
    }
    brain.tick(DT, quiet());
    states.add(brain.state);
  }
  return states;
}

describe('cat wake thresholds (hearing 1.5x a pup, WakeMeter fed by noise)', () => {
  it('sneaking past at 0.6 m (and at 0.45 m) never stirs it', () => {
    for (const off of [0.6, 0.45]) {
      const r = pass('sneak', off);
      expect(r.peak).toBe(0);
      expect([...r.states]).toEqual(['asleep']);
    }
  });

  it('walking past at 0.6 m stirs it but never wakes it, and it settles back to sleep', () => {
    const r = pass('walk', 0.6);
    expect(r.states.has('stirred')).toBe(true);
    expect(r.states.has('awake')).toBe(false);
    expect(r.peak).toBeGreaterThan(CAT_WAKE.stir);
    expect(r.peak).toBeLessThan(CAT_WAKE.wake * 0.7);
    for (let t = 0; t < 4; t += DT) r.brain.tick(DT, quiet());
    expect(r.brain.state).toBe('asleep');
  });

  it('walking past at 1.2 m does not stir it', () => {
    expect(pass('walk', 1.2).states.has('stirred')).toBe(false);
  });

  it('sprinting past wakes it, at 0.6 m and at 2 m', () => {
    for (const off of [0.6, 2.0]) {
      const r = pass('sprint', off);
      expect(r.states.has('awake'), `sprint at ${off} m`).toBe(true);
    }
  });

  it('walking to and fro beside it for 5 s wakes it (dawdling is noticed)', () => {
    expect(linger('walk', 0.6, 5).has('awake')).toBe(true);
    expect(linger('sneak', 0.6, 20).has('stirred')).toBe(false);
  });

  it('hears 1.5 times as far as a pup: a step radius r reaches 1.5 r', () => {
    const near = new CatBrain(CAT_AT, 0);
    near.hear('squeak', 7.4, 5, [7.4, 0, 0], true);
    expect(near.meter.value).toBeGreaterThan(0);
    const far = new CatBrain(CAT_AT, 0);
    far.hear('squeak', 7.6, 5, [7.6, 0, 0], true);
    expect(far.meter.value).toBe(0);
    expect(CAT.hearing).toBe(1.5);
    // A squeak 1 m away wakes it at once (loud noises count for more).
    expect(new CatBrain(CAT_AT, 0).hear('squeak', 1, 5, [1, 0, 0], true)?.to).toBe('awake');
  });

  it('a stirred cat keeps its head up for the stir hold before it settles', () => {
    const b = new CatBrain(CAT_AT, 0);
    expect(b.hear('knock', 0.3, 1.4, [0.3, 0, 0], false)?.to).toBe('stirred');
    let t = 0;
    while (b.state === 'stirred' && t < 10) {
      b.tick(DT, quiet());
      t += DT;
    }
    expect(b.state).toBe('asleep');
    expect(t).toBeGreaterThanOrEqual(CAT.stirHold - 1e-6);
  });
});

/** A rat at `pos` in the open, perceived. */
const seen = (pos: Vec3Tuple, o: Partial<{ squeezed: boolean; hidden: boolean; perceived: boolean; clear: boolean }> = {}, cat: Vec3Tuple = CAT_AT, yaw = 0): CatSense => ({
  perceived: o.perceived ?? true,
  rat: { pos, squeezed: o.squeezed ?? false, hidden: o.hidden ?? false },
  pos: cat,
  yaw,
  clear: o.clear ?? true,
});

const woken = (): CatBrain => {
  const b = new CatBrain(CAT_AT, 0);
  b.forceWake([0, 0, 1]);
  return b;
};

describe('cat attention, crouch and pounce', () => {
  it('goes back to sleep 8 s after it last perceived the rat (the attention timer)', () => {
    const b = woken();
    let t = 0;
    while (b.state === 'awake') {
      b.tick(DT, quiet());
      t += DT;
    }
    expect(b.state).toBe('settle');
    expect(t).toBeCloseTo(CAT.attention, 1);
    let tr = null;
    while (!tr) tr = b.tick(DT, quiet());
    expect(tr.to).toBe('asleep');
    expect(b.meter.value).toBe(CAT_WAKE.rewake);
  });

  it('perceiving the rat restarts the attention timer; so does hearing it', () => {
    const b = woken();
    const far: Vec3Tuple = [0, 0, 3];
    for (let t = 0; t < 7; t += DT) b.tick(DT, quiet());
    b.tick(DT, seen(far));
    expect(b.sinceRat).toBe(0);
    for (let t = 0; t < 7; t += DT) b.tick(DT, quiet());
    b.hear('step', 1, 1.4, [0, 0, 1], true);
    expect(b.sinceRat).toBe(0);
    for (let t = 0; t < 7.5; t += DT) b.tick(DT, quiet());
    expect(b.state).toBe('awake');
  });

  it('a rat in range crouches it for 0.5 s, then it pounces at the rat and a still rat in the open is caught', () => {
    const b = woken();
    const rat: Vec3Tuple = [0, 0, 0.8];
    expect(b.tick(DT, seen(rat))?.to).toBe('crouch');
    let t = 0;
    while (b.state === 'crouch') {
      b.tick(DT, seen(rat));
      t += DT;
    }
    expect(b.state).toBe('pounce');
    expect(t).toBeCloseTo(CAT.windup, 1);
    expect(b.leap?.to).toEqual(rat);
    let landed: CatState | null = null;
    for (let k = 0; k < 120 && !landed; k++) {
      const tr = b.tick(DT, seen(rat));
      if (tr && tr.from === 'pounce') landed = tr.to;
    }
    expect(landed).toBe('caught');
    expect(b.caught).toBe(true);
  });

  it('a rat that runs on during the leap is missed; the cat lands, recovers and is awake again', () => {
    const b = woken();
    b.tick(DT, seen([0, 0, 0.8]));
    for (let t = 0; t < CAT.windup + DT; t += DT) b.tick(DT, seen([0, 0, 0.8]));
    expect(b.state).toBe('pounce');
    let to: CatState | null = null;
    for (let k = 0; k < 120 && !to; k++) {
      const tr = b.tick(DT, seen([0.6, 0, 0.8], { perceived: false }));
      if (tr && tr.from === 'pounce') to = tr.to;
    }
    expect(to).toBe('land');
    for (let k = 0; k < (CAT.land + 0.1) / DT; k++) b.tick(DT, quiet());
    expect(b.state).toBe('awake');
  });

  it('cats cannot squeeze: a rat in a squeeze gap is never pounced on, a crouch is called off, a landing does not catch it', () => {
    const b = woken();
    const rat: Vec3Tuple = [0, 0, 0.7];
    for (let k = 0; k < 120; k++) b.tick(DT, seen(rat, { squeezed: true }));
    expect(b.state).toBe('awake');
    b.tick(DT, seen(rat));
    expect(b.state).toBe('crouch');
    b.tick(DT, seen(rat, { squeezed: true }));
    expect(b.state).toBe('awake');
    expect(catches(rat, { pos: rat, squeezed: true, hidden: false })).toBe(false);
    expect(catches(rat, { pos: rat, squeezed: false, hidden: true })).toBe(false);
    expect(catches(rat, { pos: [0.1, 0, 0.75], squeezed: false, hidden: false })).toBe(true);
    expect(catches(rat, { pos: [0.2, 0, 0.7], squeezed: false, hidden: false })).toBe(false);
  });

  it('only pounces at 1.2 m or less, with a clear line, and only once facing the rat', () => {
    const b = woken();
    b.tick(DT, seen([0, 0, 1.4]));
    expect(b.state).toBe('awake');
    b.tick(DT, seen([0, 0, 1.0], { clear: false }));
    expect(b.state).toBe('awake');
    b.tick(DT, seen([1.0, 0, 0], {}, CAT_AT, 0));
    expect(b.state).toBe('awake');
    b.tick(DT, seen([1.0, 0, 0], {}, CAT_AT, Math.PI / 2));
    expect(b.state).toBe('crouch');
  });

  it('a leap is at most 1.2 m long, starts and ends on its points and arcs over both', () => {
    const l = makeLeap([0, 0.3, 0], [0, 0, 2]);
    expect(l.to[2]).toBeCloseTo(CAT.pounceRange, 6);
    expect(leapAt(l, 0)).toEqual([0, 0.3, 0]);
    const end = leapAt(l, l.time);
    expect(end[1]).toBeCloseTo(0, 6);
    expect(end[2]).toBeCloseTo(1.2, 6);
    expect(leapAt(l, l.time * 0.4)[1]).toBeGreaterThan(0.3);
  });

  it('bored away from its spot it hops home first, then curls up', () => {
    const b = woken();
    const away: Vec3Tuple = [0.2, 0, 1.0];
    const seq: string[] = [];
    for (let k = 0; k < (CAT.attention + 4) / DT; k++) {
      const cat = b.state === 'return' && b.leap ? leapAt(b.leap, b.stateT) : b.state === 'settle' || b.state === 'asleep' ? b.home : away;
      const tr = b.tick(DT, quiet(cat));
      if (tr) seq.push(`${tr.from}>${tr.to}`);
    }
    expect(seq).toEqual(['awake>return', 'return>settle', 'settle>asleep']);
  });
});

describe('a light sleeper (P2-025, M05)', () => {
  it('weighs loud noises more and quiet ones less than a plain cat; a noise it cannot hear stays silent', () => {
    const plain = new CatBrain(CAT_AT, 0);
    const light = new CatBrain(CAT_AT, 0, 1.8);
    // A loud step close by (radius 2.1, loudness 1.5): more than the plain cat's.
    plain.hear('step', 0.3, 2.1, [0.3, 0, 0], true);
    light.hear('step', 0.3, 2.1, [0.3, 0, 0], true);
    expect(light.meter.value).toBeGreaterThan(plain.meter.value * 2);
    // A sneak step (radius 0.25, loudness 0.3): less.
    const plain2 = new CatBrain(CAT_AT, 0);
    const light2 = new CatBrain(CAT_AT, 0, 1.8);
    plain2.hear('step', 0.1, 0.25, [0.1, 0, 0], true);
    light2.hear('step', 0.1, 0.25, [0.1, 0, 0], true);
    expect(light2.meter.value).toBeLessThan(plain2.meter.value);
    // Out of its hearing: nothing.
    const light3 = new CatBrain(CAT_AT, 0, 1.8);
    light3.hear('step', 0.5, 0.25, [0.5, 0, 0], true);
    expect(light3.meter.value).toBe(0);
  });
});

