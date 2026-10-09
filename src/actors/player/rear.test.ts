import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { perceive, type Observer, type SightEnv, type Target } from '../ai/perception';
import { REARED_MULT } from '../ai/tuning';
import { RatAnimator } from '../rat/animator';
import { probePose } from '../rat/clips/probe';
import { RatModel } from '../rat/ratModel';
import { CameraRig, type CameraProbe } from './cameraRig';
import { PlayerSystem } from './player';
import { newRear, REAR, stepRear, type RearInput, type RearState } from './rear';
import type { VerbContext } from './verbs';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

beforeAll(async () => {
  await initRapier();
});

const DT = 1 / 60;
const run = (s: RearState, inp: RearInput, seconds: number): RearState => {
  for (let t = 0; t < seconds - 1e-9; t += DT) s = stepRear(s, inp, DT);
  return s;
};
const held: RearInput = { down: true, move: 0, can: true };
const free: RearInput = { down: false, move: 0, can: true };

describe('rear up input (P2-056)', () => {
  it('hold to stand, let go to drop', () => {
    let s = run(newRear(), held, 0.5);
    expect(s.up).toBe(true);
    s = stepRear(s, free, DT);
    expect(s.up).toBe(false);
  });

  it('a tap keeps the rat up (no long hold needed: touch), a second tap drops it', () => {
    let s = run(newRear(), held, 0.1);
    s = run(s, free, 1);
    expect(s.up).toBe(true);
    expect(s.latched).toBe(true);
    s = stepRear(s, held, DT);
    expect(s.up).toBe(false);
    s = run(s, held, 0.5);
    expect(s.up).toBe(false);
  });

  it('any move input drops out within 0.2 s (here: the same step), and holding on does not bring it back', () => {
    for (const start of [run(newRear(), held, 0.6), run(run(newRear(), held, 0.1), free, 0.3)]) {
      expect(start.up).toBe(true);
      let s = start;
      let dropped = -1;
      for (let i = 0; i < 12; i++) {
        s = stepRear(s, { down: start.latched ? false : true, move: 0.6, can: true }, DT);
        if (!s.up && dropped < 0) dropped = (i + 1) * DT;
      }
      expect(dropped).toBeGreaterThan(0);
      expect(dropped).toBeLessThanOrEqual(0.2);
      s = run(s, held, 0.5);
      if (!start.latched) expect(s.up).toBe(false);
    }
    // A stick tilt under the drop threshold does not drop it.
    expect(run(run(newRear(), held, 0.3), { down: true, move: REAR.moveDrop * 0.5, can: true }, 0.3).up).toBe(true);
  });

  it('only on the ground', () => {
    expect(run(newRear(), { down: true, move: 0, can: false }, 0.5).up).toBe(false);
    expect(stepRear(run(newRear(), held, 0.5), { down: true, move: 0, can: false }, DT).up).toBe(false);
  });
});

describe('rear up pose (P2-056, GAME.md eye height and nose twitch)', () => {
  it('eyes rise from about 0.055 m to 0.15 m or more within 0.35 s, the nose twitches at 6 to 10 Hz, back down after', () => {
    const m = new RatModel('haru');
    const a = new RatAnimator(m);
    a.update(DT, { speed: 0 });
    const stand = probePose(m).eyeY;
    expect(stand).toBeGreaterThan(0.045);
    expect(stand).toBeLessThan(0.07);
    let at035 = 0;
    const twitch: number[] = [];
    for (let i = 1; i <= 120; i++) {
      a.update(DT, { speed: 0, rear: true });
      if (Math.abs(i * DT - 0.35) < DT / 2) at035 = probePose(m).eyeY;
      if (i * DT > 1.0 - 1e-9) twitch.push(a.twitch);
      else if (i * DT > 0.5) twitch.push(a.twitch);
    }
    expect(at035).toBeGreaterThanOrEqual(REAR.eyeHeight);
    // Sign changes of the skull twitch over 1.5 s of steady rearing: two per cycle.
    let flips = 0;
    for (let i = 1; i < twitch.length; i++) if (Math.sign(twitch[i] as number) !== Math.sign(twitch[i - 1] as number)) flips++;
    const hz = flips / 2 / (twitch.length * DT);
    expect(hz).toBeGreaterThanOrEqual(6);
    expect(hz).toBeLessThanOrEqual(10);
    // Let go: on all fours again.
    for (let i = 0; i < 30; i++) a.update(DT, { speed: 0, rear: false });
    expect(probePose(m).eyeY).toBeLessThan(0.075);
    expect(a.rearWeight).toBe(0);
    m.dispose();
  });
});

describe('rear up in the world (P2-056)', () => {
  it('a guard sees a reared rat 1.3x as easily', () => {
    const cook: Observer = { archetype: 'night_cook', pos: [0, 0, 0], yaw: 0 };
    const env: SightEnv = { light: 0.6, occluded: () => false };
    const rat: Target = { pos: [0, 0, 2], movement: 'still', hidden: false };
    const a = perceive(cook, rat, env).rate;
    const b = perceive(cook, { ...rat, reared: true }, env).rate;
    expect(a).toBeGreaterThan(0);
    expect(b / a).toBeCloseTo(REARED_MULT, 6);
    expect(REARED_MULT).toBe(1.3);
  });

  it('the player rears on `rear`, makes no noise, moves out of it at once; the camera pivot rises', () => {
    const phys = new PhysicsWorld();
    phys.addStatics([boxFromBounds([-2, -0.3, -2], [2, 0, 2], { tag: 'floor', surface: 'tile' })]);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const noises: unknown[] = [];
    bus.on('noise:emit', (e) => noises.push(e));
    const ctx = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [], props: null, hideSpots: [] } as unknown as VerbContext;
    const p = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
    const tick = (n: number): void => {
      for (let i = 0; i < n; i++) {
        input.poll(DT);
        p.preStep(DT);
        phys.step(DT);
        p.postStep(DT);
        input.endStep();
        p.sync(1, DT);
      }
    };
    tick(20);
    noises.length = 0;
    input.inject('rear', true);
    tick(1);
    expect(p.snapshot().reared).toBe(true);
    tick(40);
    expect(p.snapshot().reared).toBe(true);
    expect(p.model.poseBounds().eyeY).toBeGreaterThanOrEqual(REAR.eyeHeight);
    expect(noises).toEqual([]);
    input.inject('move', [0, 1]);
    tick(1);
    expect(p.snapshot().reared).toBe(false);
    tick(20);
    expect(p.snapshot().pos[2]).toBeGreaterThan(0.05);
    input.inject('move', [0, 0]);
    input.inject('rear', false);
    tick(5);
    expect(p.snapshot().reared).toBe(false);
  });

  it('the camera rises to the eyes while reared (pivot up, arm closer)', () => {
    const open: CameraProbe = { castSphere: () => null, sphereTouchesWorld: () => false };
    const rig = new CameraRig(open, 0);
    const feet = { x: 0, y: 0, z: 0 };
    const flat = rig.settle({ feet }, 40).position.clone();
    const up = rig.settle({ feet, rear: 1 }, 40).position.clone();
    expect(up.y - flat.y).toBeGreaterThan(0.1);
    expect(rig.pivotPoint.y).toBeGreaterThan(0.16);
  });
});
