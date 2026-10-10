import { describe, expect, it, vi } from 'vitest';
import { FootPlanner, FOOT_GAITS, pairLag, type FootEvent, type GroundFn, type PlanInput } from './feet';
import { measureFootSlide, measureGallop, measureLook, measureTail, measureTurn } from './lab/anatomyProbe';
import { labGround, stepLevel } from './lab/gaitCourse';
import { LookChooser } from './lookTargets';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const flat: GroundFn = () => ({ y: 0, nx: 0, ny: 1, nz: 0 });
const HOMES = [
  { x: 0.02, y: 0, z: 0.036 },
  { x: -0.02, y: 0, z: 0.036 },
  { x: 0.031, y: 0, z: -0.035 },
  { x: -0.031, y: 0, z: -0.035 },
];

/** Drives the planner alone: a body walking straight along +z at `speed`, the gait cycle advancing by distance. */
function plan(state: 'walk' | 'sneak' | 'run', speed: number, seconds: number): { planner: FootPlanner; events: FootEvent[] } {
  const planner = new FootPlanner();
  const g = FOOT_GAITS[state];
  if (!g) throw new Error(state);
  const events: FootEvent[] = [];
  let z = 0;
  let cycle = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    z += speed / 60;
    cycle += speed / 60 / g.stride;
    const inp: PlanInput = { dt: 1 / 60, state, moving: true, cycle, rate: speed / g.stride, pos: { x: 0, y: 0, z }, yaw: 0, vel: { x: 0, y: 0, z: speed }, yawRate: 0, homes: HOMES, scale: 1, ground: flat };
    planner.update(inp);
    events.push(...planner.events);
    planner.events.length = 0;
  }
  return { planner, events };
}

describe('foot planner (P2-054)', () => {
  it('trots: left front with right hind and right front with left hind land within 10% of the cycle', () => {
    const { events } = plan('walk', 0.9, 3);
    const downs = events.filter((e) => e.kind === 'down');
    expect(downs.length).toBeGreaterThan(60);
    expect(pairLag(events, 0, 3)).toBeLessThanOrEqual(0.1);
    expect(pairLag(events, 1, 2)).toBeLessThanOrEqual(0.1);
    // ... and the pairs alternate: left front and right front land half a cycle apart.
    expect(pairLag(events, 0, 1)).toBeGreaterThan(0.35);
    // Both ways: an extra touch down of one foot with no partner near it counts.
    const extra: FootEvent[] = [...events, { kind: 'down', foot: 3, t: 0, cycle: (events.find((e) => e.kind === 'down' && e.foot === 3)?.cycle ?? 0) + 0.5, pos: { x: 0, y: 0, z: 0 } }];
    expect(pairLag(extra, 0, 3)).toBeGreaterThan(0.3);
  });

  it('a planted foot stays on the same world point until it lifts', () => {
    const planner = new FootPlanner();
    const g = FOOT_GAITS.walk!;
    let z = 0;
    let cycle = 0;
    const planted: Array<{ x: number; z: number } | null> = [null, null, null, null];
    for (let t = 0; t < 2; t += 1 / 60) {
      z += 0.9 / 60;
      cycle += 0.9 / 60 / g.stride;
      planner.update({ dt: 1 / 60, state: 'walk', moving: true, cycle, rate: 0.9 / g.stride, pos: { x: 0, y: 0, z }, yaw: 0, vel: { x: 0, y: 0, z: 0.9 }, yawRate: 0, homes: HOMES, scale: 1, ground: flat });
      planner.feet.forEach((f, i) => {
        const p = planted[i];
        if (f.stance && p && Math.hypot(p.x - f.plant.x, p.z - f.plant.z) < 1e-9) {
          expect(f.pos.x).toBe(p.x);
          expect(f.pos.z).toBe(p.z);
        }
        planted[i] = f.stance ? { x: f.plant.x, z: f.plant.z } : null;
      });
    }
  });

  it('steps off an edge: a landing near a 2 cm step moves to a flat patch', () => {
    const ground = labGround();
    // The step field's tiles are 0, 1, 2 steps high, side by side tiles one step apart.
    expect(Math.abs(stepLevel(1, 3) - stepLevel(1, 4))).toBe(1);
    const planner = new FootPlanner();
    let z = -1.5;
    let cycle = 0;
    const g = FOOT_GAITS.walk!;
    for (let t = 0; t < 3; t += 1 / 60) {
      z += 0.9 / 60;
      cycle += 0.9 / 60 / g.stride;
      planner.update({ dt: 1 / 60, state: 'walk', moving: true, cycle, rate: 0.9 / g.stride, pos: { x: -1.03, y: ground(-1.03, z, 1)?.y ?? 0, z }, yaw: 0, vel: { x: 0, y: 0, z: 0.9 }, yawRate: 0, homes: HOMES, scale: 1, ground });
      for (const e of planner.events) {
        if (e.kind !== 'down') continue;
        // Heel (3.1 cm behind the ball for a hind foot) to toes all on one level.
        const back = e.foot >= 2 ? 0.031 : 0.015;
        const fwd = e.foot >= 2 ? 0.012 : 0.008;
        const ys = [-back, 0, fwd].map((d) => ground(e.pos.x, e.pos.z + d, 1)?.y ?? 0);
        expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.003);
      }
      planner.events.length = 0;
    }
  });
});

describe('foot IK on the rat (P2-054, GAME.md Rat anatomy)', () => {
  for (const state of ['walk', 'sneak'] as const) {
    for (const surface of ['flat', 'ramp', 'steps'] as const) {
      it(`${state} on ${surface}: planted feet slide 0.5 cm or less per step over 20 steps, paws at most 2 mm under the ground`, () => {
        const r = measureFootSlide({ state, surface, steps: 20 });
        expect(Math.min(...r.steps)).toBeGreaterThanOrEqual(20);
        expect(r.maxSlide).toBeLessThanOrEqual(0.005);
        expect(r.pawMin).toBeGreaterThanOrEqual(-0.002);
        // GAME.md "No interpenetration" on every surface (P2-054 attempt 2): limbs 3 mm at most into the torso, the belly,
        // snout and whiskers never through the ground; the diagonal pairs land together both ways, no foot takes extra steps.
        expect(r.torsoDepth).toBeLessThanOrEqual(0.003);
        expect(r.belly.min).toBeGreaterThanOrEqual(0);
        expect(r.snoutMin).toBeGreaterThanOrEqual(0.002);
        expect(r.whiskerMin).toBeGreaterThanOrEqual(-0.001);
        // The tail lies on the ground, never in it (P2-054 attempt 3: walking down the ramp it sank into the slope).
        expect(r.tailMin).toBeGreaterThanOrEqual(-0.001);
        if (surface === 'ramp') expect(r.tailMinDown).toBeGreaterThanOrEqual(-0.001);
        expect(Math.max(...r.pairLag)).toBeLessThanOrEqual(0.1);
        expect(Math.max(...r.downs) / Math.min(...r.downs)).toBeLessThanOrEqual(1.1);
        if (surface === 'flat') expect(r.belly.max).toBeLessThanOrEqual(state === 'walk' ? 0.02 : 0.015);
      });
    }
  }
});

describe('gallop, spine, tail and head (P2-055, GAME.md Rat anatomy)', () => {
  it('the gallop flexes 35 degrees or more and extends 10 or more, feet slide 1 cm or less, nothing passes through', () => {
    for (const speed of [1.8, 2.6]) {
      const g = measureGallop({ speed });
      expect(g.arched).toBeGreaterThanOrEqual(35);
      expect(g.extended).toBeGreaterThanOrEqual(10);
      expect(g.range).toBeGreaterThanOrEqual(45);
      expect(g.maxSlide).toBeLessThanOrEqual(0.01);
      expect(g.torsoDepth).toBeLessThanOrEqual(0.003);
      expect(g.pawMin).toBeGreaterThanOrEqual(-0.002);
    }
  });

  it('the spine bends into turns and the tail swings out', () => {
    const run = measureTurn({ state: 'run', turn: 3 });
    expect(run.spineYaw).toBeGreaterThanOrEqual(25);
    expect(run.middleMin).toBeGreaterThanOrEqual(3);
    expect(run.tailOut).toBeGreaterThanOrEqual(15);
    const right = measureTurn({ state: 'run', turn: -3 });
    expect(right.spineYaw).toBeGreaterThanOrEqual(25);
    expect(right.tailOut).toBeGreaterThanOrEqual(15);
    expect(Math.max(run.torsoDepth, right.torsoDepth)).toBeLessThanOrEqual(0.003);
    expect(measureTurn({ state: 'walk', turn: 2 }).spineYaw).toBeGreaterThanOrEqual(12);
  });

  it('the tail lifts at a jump apex and counters a lean', () => {
    const t = measureTail({ lean: 5 });
    expect(t.jumpRise).toBeGreaterThanOrEqual(15);
    expect(Math.sign(t.leanSide)).toBe(-1);
    expect(Math.abs(t.leanSide)).toBeGreaterThanOrEqual(10);
    // P2-061 attempt 2: a sprint on the wire trails the tail out behind and low, never a pole (it whipped to 50 to 80 deg).
    expect(t.wireSprintPitchMax).toBeLessThan(35);
    expect(Math.abs(t.wireSprintPitchMean)).toBeLessThan(15);
  });

  it('the head turns up to 75 degrees yaw and 40 pitch, 90% of the way in 0.3 s, the body keeps its course', () => {
    const y = measureLook({ yaw: 90 });
    expect(y.reached.yaw).toBeGreaterThan(72);
    expect(y.reached.yaw).toBeLessThan(77);
    expect(y.t90.yaw).toBeLessThanOrEqual(0.3);
    expect(y.bodyTurn).toBe(0);
    const p = measureLook({ yaw: 0, pitch: -60 });
    expect(Math.abs(p.reached.pitch)).toBeGreaterThan(37);
    expect(Math.abs(p.reached.pitch)).toBeLessThan(41.5);
    expect(p.t90.pitch).toBeLessThanOrEqual(0.3);
  });
});

describe('look targets (P2-055)', () => {
  it('a fresh sound beats a guard, a guard beats a lever, nothing past 2.5 m or straight behind', () => {
    const c = new LookChooser();
    const rat = { pos: { x: 0, y: 0.05, z: 0 }, yaw: 0 };
    const guard = [{ x: 0.5, y: 0, z: 1.5 }];
    const lever = [{ x: 0.2, y: 0.05, z: 0.4 }];
    expect(c.pick(0, rat, guard, lever)?.kind).toBe('guard');
    expect(c.pick(0, rat, [], lever)?.kind).toBe('interactable');
    c.hear({ x: -1, y: 0, z: 1 }, 0);
    expect(c.pick(0.5, rat, guard, lever)?.kind).toBe('sound');
    expect(c.pick(2.5, rat, guard, lever)?.kind).toBe('guard');
    c.clear();
    expect(c.pick(0, rat, [{ x: 0, y: 0, z: 3 }], [])).toBeNull();
    expect(c.pick(0, rat, [{ x: 0, y: 0, z: -1 }], [])).toBeNull();
  });
});
