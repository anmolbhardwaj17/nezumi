import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import type { GaitSummary } from '../rat/gaitProbe';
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
/** Sim steps a render frame: one, so one call (60 Hz, the rate the gait is made at) resolves the gallop. */
const STEPS = 1;

function sprint(slices: number, secs: number): { dustPerSec: number; gait: GaitSummary; framesPerSec: number } {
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
  const frame = (): void => {
    for (let k = 0; k < STEPS; k++) step();
    p.syncFrame(1, Array.from({ length: slices }, () => (STEPS * DT) / slices));
  };
  for (let i = 0; i < 10; i++) frame();
  input.inject('move', [0, 1]);
  input.inject('sprint', true);
  // Up to speed first, then judge.
  for (let i = 0; i < 40; i++) frame();
  const dust0 = p.dust.spawned;
  p.setGaitProbe(true);
  const frames = Math.round(secs / (STEPS * DT));
  for (let i = 0; i < frames; i++) frame();
  const gait = p.gaitProbe?.summary();
  if (!gait) throw new Error('no gait summary');
  return { dustPerSec: (p.dust.spawned - dust0) / secs, gait, framesPerSec: gait.frames / secs };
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
