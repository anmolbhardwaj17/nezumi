import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { TAIL } from '../../systems/tail';
import { Guard, type GuardEnv, type PlayerView } from './guard';
import { resolveSpawn, type HumanSpawn } from './spawn';
import { TailTracker } from './tailTracker';
import { nextAware } from './tailWalk';

// P4-013: a tailed man (Mori) walks his route once, looks back on his seeded schedule with a 1 s tell (he slows and turns his
// head), stops at the last point with a hand over; the tail meter that follows him. Headless: no physics, no navmesh.
const DT = 1 / 60;
const ANCHORS: Record<string, { pos: Vec3Tuple; yaw: number }> = {
  t0: { pos: [0, 0, 0], yaw: 0 },
  t1: { pos: [0, 0, 20] , yaw: 0 },
  t2: { pos: [0, 0, 42], yaw: 0 },
};
const anchor = (n: string): { pos: Vec3Tuple; yaw: number } | null => ANCHORS[n] ?? null;
const SPEC: HumanSpawn = { id: 'mori', archetype: 'mori', route: ['t0', 't1', 't2'], tail: { handover: { region: 'rooftops', anchor: 'mori_in' } } };
const make = (spec: HumanSpawn, bus: EventBus<GameEvents>): Guard => {
  const { spawn, missing } = resolveSpawn(spec, anchor);
  if (!spawn) throw new Error(`spawn did not resolve: ${missing.join(',')}`);
  return new Guard(spawn, bus, null, null, null);
};
const env = (rat: () => PlayerView | null, light = 0.3): GuardEnv => ({ player: rat, light: () => light, occluded: () => false, masking: () => [] });

describe('the tailed man (P4-013)', () => {
  it('walks his route once, looks back every 15 to 25 s after a 1 s tell, and ends with the hand over', () => {
    const bus = new EventBus<GameEvents>();
    const g = make(SPEC, bus);
    const looks: Array<{ phase: string; t: number; index: number; yaw: number }> = [];
    const ends: GameEvents['tail:end'][] = [];
    let t = 0;
    bus.on('tail:look', (e) => looks.push({ phase: e.phase, t, index: e.index, yaw: e.yaw }));
    bus.on('tail:end', (e) => ends.push(e));
    let tellSlow = Infinity;
    let walkSpeed = 0;
    let headInTell = 0;
    let gazeBackInLook = false;
    let last = [...g.pos] as Vec3Tuple;
    const q = env(() => null);
    for (let i = 0; i < 60 * 90; i++) {
      t += DT;
      g.step(DT, q);
      const speed = Math.hypot(g.pos[0] - last[0], g.pos[2] - last[2]) / DT;
      last = [...g.pos] as Vec3Tuple;
      const tail = g.info().tail;
      if (!tail) throw new Error('no tail info');
      if (tail.phase === 'walk' && !tail.ended && g.actor.anim.state === 'walk') walkSpeed = Math.max(walkSpeed, speed);
      if (tail.phase === 'tell') {
        headInTell = Math.max(headInTell, Math.abs(tail.headTurn));
        if (g.info().tail?.headTurn && Math.abs(tail.headTurn) > 0.8 * TAIL.lookBack.tellHead) tellSlow = Math.min(tellSlow, speed);
      }
      // In a look he turns round: his eyes point back down the street (-z).
      if (tail.phase === 'look' && Math.cos(g.gaze()) < -0.7) gazeBackInLook = true;
      if (ends.length > 0 && i > 60 * 5 && tail.ended) break;
    }
    const tells = looks.filter((l) => l.phase === 'tell');
    const stops = looks.filter((l) => l.phase === 'look');
    expect(stops.length).toBeGreaterThanOrEqual(1);
    for (let k = 0; k < stops.length; k++) expect(stops[k]!.t - tells[k]!.t).toBeCloseTo(TAIL.lookBack.tell, 1);
    expect(stops[0]!.t).toBeGreaterThanOrEqual(TAIL.lookBack.min - 0.05);
    expect(stops[0]!.t).toBeLessThanOrEqual(TAIL.lookBack.max + 0.05);
    // The tell: the head turns over his shoulder and he slows (to under 70% of his pace).
    expect(headInTell).toBeGreaterThan(0.8 * TAIL.lookBack.tellHead);
    expect(walkSpeed).toBeGreaterThan(0.7);
    expect(tellSlow).toBeLessThan(0.7 * walkSpeed);
    expect(gazeBackInLook).toBe(true);
    // He reached the last point and says where he goes on.
    expect(ends).toHaveLength(1);
    expect(Math.abs(ends[0]!.pos[2] - 42)).toBeLessThan(0.15);
    expect(ends[0]!.handover).toEqual({ region: 'rooftops', anchor: 'mori_in' });
    expect(g.info().state).toBe('idle');
    g.dispose();
  });

  it('stops and faces a rat he notices, holds his schedule, and goes alert (the fail "Seen") in front of a rat in the open', () => {
    const bus = new EventBus<GameEvents>();
    const g = make(SPEC, bus);
    const states: string[] = [];
    bus.on('ai:state', (e) => states.push(`${e.from}>${e.to}`));
    const detected: unknown[] = [];
    bus.on('mission:event', (e) => e.type === 'detected' && detected.push(e));
    // A rat walking 2.5 m in front of him, lit.
    const rat = (): PlayerView => ({ pos: [g.pos[0], 0, g.pos[2] + 2.5], movement: 'walk', scale: 1, hidden: false });
    const q = env(rat, 0.8);
    let stoodStill = false;
    for (let i = 0; i < 60 * 8; i++) {
      const z0 = g.pos[2];
      g.step(DT, q);
      if (g.info().tail?.aware !== 'calm' && Math.abs(g.pos[2] - z0) < 1e-6) stoodStill = true;
    }
    expect(states[0]).toBe('patrol>suspicious');
    expect(states).toContain('investigate>alert');
    expect(stoodStill).toBe(true);
    expect(g.info().state).toBe('alert');
    expect(detected).toHaveLength(1);
    g.dispose();
  });

  it('awareness has hysteresis and alert sticks', () => {
    expect(nextAware(0.25, 'calm')).toBe('calm');
    expect(nextAware(0.3, 'calm')).toBe('suspicious');
    expect(nextAware(0.25, 'suspicious')).toBe('suspicious');
    expect(nextAware(0.19, 'suspicious')).toBe('calm');
    expect(nextAware(0.65, 'suspicious')).toBe('investigate');
    expect(nextAware(0.4, 'investigate')).toBe('investigate');
    expect(nextAware(1, 'investigate')).toBe('alert');
    expect(nextAware(0, 'alert')).toBe('alert');
  });
});

describe('the tail tracker (P4-013)', () => {
  const target = (pos: Vec3Tuple, yaw = 0, state = 'patrol') => ({ id: 'mori', pos, yaw, state, cone: { half: 40, range: 15 }, eyeHeight: 1.68 });
  it('green behind him at 8 m, red in his view within 3 m, lost 5 s after dropping past 16 m', () => {
    const bus = new EventBus<GameEvents>();
    const bands: string[] = [];
    const fails: string[] = [];
    bus.on('tail:band', (e) => bands.push(`${e.to}:${e.why}`));
    bus.on('tail:fail', (e) => fails.push(e.why));
    const tr = new TailTracker('mori', bus);
    const clear = () => false;
    for (let i = 0; i < 120; i++) tr.step(DT, { pos: [0, 0, 0], hidden: false }, target([0, 0, 8]), clear);
    expect(tr.info().band).toBe('green');
    // In front of him (he faces -z toward the rat) at 2.5 m: red in_view. Behind him at 2.5 m: amber close.
    tr.step(DT, { pos: [0, 0, 5.5], hidden: false }, target([0, 0, 8]), clear);
    expect(tr.info().band).toBe('amber');
    tr.step(DT, { pos: [0, 0, 5.5], hidden: false }, target([0, 0, 8], Math.PI), clear);
    expect(tr.info().why).toBe('in_view');
    // A wall between them (no line of sight) is not "in view".
    tr.step(DT, { pos: [0, 0, 5.5], hidden: false }, target([0, 0, 8], Math.PI), () => true);
    expect(tr.info().inView).toBe(false);
    for (let i = 0; i < 60; i++) tr.step(DT, { pos: [0, 0, 0], hidden: false }, target([0, 0, 8]), clear);
    for (let i = 0; i < 60 * 4.9; i++) tr.step(DT, { pos: [0, 0, 0], hidden: false }, target([0, 0, 17]), clear);
    expect(fails).toEqual([]);
    for (let i = 0; i < 20; i++) tr.step(DT, { pos: [0, 0, 0], hidden: false }, target([0, 0, 17]), clear);
    expect(fails).toEqual(['lost']);
    expect(bands).toContain('red:lost');
  });

  it('P4-031: a rat 7.6 m over his street is out of his gaze band (not in view); on a line it looks past the line under it', () => {
    const bus = new EventBus<GameEvents>();
    const tr = new TailTracker('mori', bus);
    const band = { down: 60, up: 20 };
    // He faces the rat (+z toward it) 2.5 m off on the map, but it stands on a pipe 7.6 m up: amber close, never in view.
    const over = { ...target([0, -7.6, 2.5], Math.PI), band };
    tr.step(DT, { pos: [0, 0, 0], hidden: false }, over, () => false);
    expect(tr.info()).toMatchObject({ band: 'amber', why: 'close', inView: false });
    // On the floor in front of him it is in view (red).
    tr.step(DT, { pos: [0, -7.6, 0], hidden: false }, over, () => false);
    expect(tr.info()).toMatchObject({ band: 'red', why: 'in_view' });
    // Seeing him from a line: a thin pipe under the eyes (the ray straight down past the feet hits it) blocks the look from
    // above the feet; leaning out sideways (its facing east, he is north of it) clears it.
    const pipe = (from: Vec3Tuple): boolean => Math.abs(from[2]) < 0.05;
    const seen: boolean[] = [];
    for (const lean of [null, Math.PI / 2]) {
      const t2 = new TailTracker('mori', bus);
      for (let i = 0; i < 400; i++) t2.step(DT, { pos: [0, 0, 0], hidden: false, lean }, target([6, -7.6, 1.2]), pipe);
      seen.push(t2.info().unseen < 0.1);
    }
    expect(seen).toEqual([false, true]);
  });

  it('his alert is the fail "seen"; a hand over pauses the meter until he is back', () => {
    const bus = new EventBus<GameEvents>();
    const fails: string[] = [];
    bus.on('mission:event', (e) => e.type === 'tail_fail' && fails.push((e.data as { why: string }).why));
    const tr = new TailTracker('mori', bus);
    tr.ended({ region: 'rooftops', anchor: 'mori_in' });
    for (let i = 0; i < 600; i++) tr.step(DT, { pos: [0, 0, 0], hidden: false }, null, () => false);
    expect(tr.info().paused).toBe(true);
    expect(tr.info().band).toBe('green');
    tr.resume();
    tr.step(DT, { pos: [0, 0, 0], hidden: false }, target([0, 0, 8], 0, 'alert'), () => false);
    expect(fails).toEqual(['seen']);
  });
});
