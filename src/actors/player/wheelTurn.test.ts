import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import type { Interactable } from '../../systems/interact';
import { WHEEL_TURN } from '../rat';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/**
 * P5-096: a hold on a wheel (`Interactable.turn`, the arena's valves) plays `wheel_turn` and draws the body at the spot in
 * front of the wheel where the clip's paws meet its rim, facing it; the feet (the capsule) never move. Letting go stops the
 * clip and the body eases back onto the feet.
 */
const DT = 1 / 60;
describe('the wheel turn draws Haru at the wheel while the hold runs (P5-096)', () => {
  const rig = () => {
    const phys = new PhysicsWorld();
    phys.addStatics([boxFromBounds([-2, -0.3, -2], [2, 0, 2], { tag: 'floor', surface: 'tile' })]);
    phys.step(DT);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    // The wheel 0.3 m ahead of the feet (+z), its face toward the rat, hub 0.2 m up; the hold is 3 s.
    let used = 0;
    const valve: Interactable = { id: 'valve_t', kind: 'generic', pos: [0, 0.1, 0.3], radius: 0.42, prompt: 'Hold to turn', use: () => used++, hold: { seconds: 3 }, turn: { at: [0, 0.2, 0.3], normal: [0, -1] } };
    const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [valve], props: null, hideSpots: [], killVolumes: [] };
    const player = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
    const tick = (n: number): void => {
      for (let i = 0; i < n; i++) {
        input.poll(DT);
        player.preStep(DT);
        phys.step(DT);
        player.postStep(DT);
        input.endStep();
      }
    };
    tick(30);
    return { player, input, tick, used: () => used };
  };

  it('draws the body at the turn spot facing the wheel with the clip on, the feet still; back on the feet after', () => {
    const r = rig();
    const feet0 = r.player.snapshot().pos;
    r.input.inject('interact', true);
    r.tick(60);
    const at = r.player.sync(1, DT);
    const mid = { x: r.player.object.position.x, z: r.player.object.position.z, yaw: r.player.object.rotation.y };
    expect(r.player.animator.clips.isPlaying('wheel_turn')).toBe(true);
    // The spot: WHEEL_TURN.z in front of the wheel's plane, on the wheel's axis.
    expect(mid.x).toBeCloseTo(0, 3);
    expect(mid.z).toBeCloseTo(0.3 - WHEEL_TURN.z, 3);
    expect(Math.abs(mid.yaw)).toBeLessThan(1e-3);
    // The feet the camera follows did not move.
    expect(Math.hypot(at.x - feet0[0], at.z - feet0[2])).toBeLessThan(0.01);
    r.tick(140);
    expect(r.used()).toBe(1);
    r.input.inject('interact', false);
    r.tick(40);
    r.player.sync(1, DT);
    expect(r.player.animator.clips.isPlaying('wheel_turn')).toBe(false);
    expect(Math.hypot(r.player.object.position.x - feet0[0], r.player.object.position.z - feet0[2])).toBeLessThan(0.01);
  });

  it('a let go part way stops the clip and eases the body back within 0.25 s', () => {
    const r = rig();
    r.input.inject('interact', true);
    r.tick(45);
    r.player.sync(1, DT);
    const drawn = r.player.object.position.z;
    expect(drawn).toBeGreaterThan(0.2);
    r.input.inject('interact', false);
    r.tick(2);
    expect(r.player.animator.clips.isPlaying('wheel_turn')).toBe(false);
    r.tick(14);
    r.player.sync(1, DT);
    expect(r.player.object.position.z).toBeLessThan(0.01);
  });
});
