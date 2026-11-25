import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import type { GaitSummary } from '../rat/gaitProbe';
import { poseSlices } from '../../world/poseSlices';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/**
 * P6-075: a render frame is posed in slices (`poseSlices`, `PlayerSystem.syncFrame`). What the pose does once a frame or
 * once a stride must not count per slice: the gallop's stride dust and the sprint gait probe read the same per second
 * whether each frame is posed in one call or in three.
 */
const DT = 1 / 60;

/**
 * Sprints `secs` s with `STEPS` sim steps a render frame, each frame posed in `slices` calls (a number: equal slices;
 * 'time': `poseSlices`, as the game does). Not stamina limited. Also returns the planner's touch downs a second (each
 * one a claw foley plant) and the pose calls a frame.
 */
function sprint(slices: number | 'time', secs: number, STEPS = 1): { dustPerSec: number; gait: GaitSummary; framesPerSec: number; downsPerSec: number; callsPerFrame: number } {
  const phys = new PhysicsWorld();
  phys.addStatics([boxFromBounds([-4, -0.3, -4], [4, 0, 40], { tag: 'floor', surface: 'tile' })]);
  phys.step(DT);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [], props: null, hideSpots: [], killVolumes: [] };
  const p = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
  const step = (): void => {
    // Not stamina limited: the bar is kept full.
    p.stamina.value = 1;
    p.stamina.exhausted = false;
    input.poll(DT);
    p.preStep(DT);
    phys.step(DT);
    p.postStep(DT);
    input.endStep();
  };
  let calls = 0;
  const frame = (): void => {
    for (let k = 0; k < STEPS; k++) step();
    const sl = slices === 'time' ? poseSlices(STEPS * DT) : Array.from({ length: slices }, () => (STEPS * DT) / slices);
    calls += sl.length;
    p.syncFrame(1, sl);
  };
  for (let i = 0; i < 10; i++) frame();
  input.inject('move', [0, 1]);
  input.inject('sprint', true);
  // Up to speed first, then judge.
  for (let i = 0; i < Math.round(40 / STEPS); i++) frame();
  const dust0 = p.dust.spawned;
  const downs0 = p.animator.loco.planner.downs;
  p.setGaitProbe(true);
  calls = 0;
  const frames = Math.round(secs / (STEPS * DT));
  for (let i = 0; i < frames; i++) frame();
  const gait = p.gaitProbe?.summary();
  if (!gait) throw new Error('no gait summary');
  return { dustPerSec: (p.dust.spawned - dust0) / secs, gait, framesPerSec: gait.frames / secs, downsPerSec: (p.animator.loco.planner.downs - downs0) / secs, callsPerFrame: calls / frames };
}

describe('pose slices: per frame side effects count once (P6-075)', () => {
  it('stride dust and the sprint gait stats are the same per second with 1 or 3 slices a frame', () => {
    const secs = 6;
    const one = sprint(1, secs);
    const three = sprint(3, secs);
    // Sprinting at speed: the gallop with dust on its strides.
    expect(one.gait.gallopShare).toBe(1);
    expect(one.dustPerSec).toBeGreaterThan(4);
    // Dust: one pair a stride, the same strides a second (a stride may fall either side of the window's ends).
    expect(Math.abs(three.dustPerSec - one.dustPerSec)).toBeLessThanOrEqual(4 / secs + 1e-9);
    // The gait probe judges render frames, whatever the slicing.
    expect(three.gait.frames).toBe(one.gait.frames);
    expect(three.framesPerSec).toBeCloseTo(one.framesPerSec, 9);
    expect(three.gait.seconds).toBeCloseTo(one.gait.seconds, 3);
    expect(three.gait.gallopShare).toBe(one.gait.gallopShare);
    expect(three.gait.noIk).toBe(one.gait.noIk);
    expect(three.gait.skids).toBe(one.gait.skids);
    expect(Math.abs(three.gait.downs - one.gait.downs)).toBeLessThanOrEqual(2);
    expect(three.gait.rate).toBeCloseTo(one.gait.rate, 0);
    expect(Math.abs(three.gait.flightShare - one.gait.flightShare)).toBeLessThan(0.08);
    expect(three.gait.speed).toBeCloseTo(one.gait.speed, 1);
  });
});

describe('low fps keeps every gallop touch down (P7-377)', () => {
  it('2, 3 and 4 sim steps a frame, posed in one call by time: the touch downs a second and the pairs as at 60 Hz', () => {
    const secs = 5;
    const base = sprint('time', secs, 1);
    expect(base.gait.gallopShare).toBe(1);
    expect(base.downsPerSec).toBeGreaterThan(30);
    expect(base.gait.pairShare).toBeGreaterThan(0.95);
    for (const steps of [2, 3, 4]) {
      const r = sprint('time', secs, steps);
      // One pose call a frame (it was one a step for a sprint before P7-377).
      expect(r.callsPerFrame).toBe(1);
      expect(r.gait.gallopShare).toBe(1);
      // Every touch down (and so every claw foley plant) of the 60 Hz gait, with its own time: the pairs and their order.
      expect(Math.abs(r.downsPerSec - base.downsPerSec)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.gait.downs / r.gait.seconds - base.gait.downs / base.gait.seconds)).toBeLessThanOrEqual(1);
      expect(r.gait.pairShare).toBeGreaterThanOrEqual(base.gait.pairShare - 0.03);
      expect(r.gait.orderShare).toBeGreaterThanOrEqual(0.95);
      expect(r.gait.rate).toBeCloseTo(base.gait.rate, 0);
    }
  }, 60000);
});
