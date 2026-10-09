import { beforeAll, describe, expect, it } from 'vitest';
import { boxFromBounds, type ColliderDesc } from './colliders';
import { initRapier } from './rapier';
import { FIXED_DT, PhysicsWorld } from './world';
import { squeezeBlocker, type SqueezeGap } from '../systems/squeeze';
import { MOVE } from '../actors/player/moveTuning';

beforeAll(async () => {
  await initRapier();
});

/**
 * P2-091: the test_course door turned along +x: a 0.2 m thick wall from x 1.0 to 1.2 with a 12 cm wide, 9 cm tall gap
 * at z 0 (the lintel over it). Mouth points 4 cm outside each face, as every region defines them.
 */
const DOOR = { x0: 1.0, x1: 1.2, half: 0.06, h: 0.09 };
const GAP: SqueezeGap = { id: 'door_gap', a: [DOOR.x0 - 0.04, 0, 0], b: [DOOR.x1 + 0.04, 0, 0], height: DOOR.h, width: DOOR.half * 2 };
const door = (): ColliderDesc[] => [
  boxFromBounds([-2, -0.5, -1], [4, 0, 1], { tag: 'floor' }),
  boxFromBounds([DOOR.x0, 0, -1], [DOOR.x1, 1, -DOOR.half], { tag: 'door_left' }),
  boxFromBounds([DOOR.x0, 0, DOOR.half], [DOOR.x1, 1, 1], { tag: 'door_right' }),
  boxFromBounds([DOOR.x0, DOOR.h, -DOOR.half], [DOOR.x1, 1, DOOR.half], { tag: 'door_lintel' }),
];

/** Pushes a rat toward +x into the gap at `speed` for `seconds`; returns the farthest feet x it reached. */
function push(o: { bulky: boolean; blockers: boolean; speed: number; seconds?: number; z?: number }): number {
  const phys = new PhysicsWorld();
  phys.addStatics(door());
  if (o.blockers) {
    const b = squeezeBlocker(GAP);
    if (b) phys.addSqueezeBlockers([b]);
  }
  const rat = phys.createRat([0.5, 0, o.z ?? 0]);
  rat.setBulky(o.bulky);
  for (let i = 0; i < 20; i++) {
    rat.step(FIXED_DT, 0, 0);
    phys.step();
  }
  let maxX = -Infinity;
  const n = Math.round((o.seconds ?? 2) / FIXED_DT);
  for (let i = 0; i < n; i++) {
    rat.step(FIXED_DT, o.speed, 0, MOVE.jump.rise, MOVE.jump.terminal);
    phys.step();
    maxX = Math.max(maxX, rat.feetPosition()[0]);
  }
  phys.dispose();
  return maxX;
}

describe('bulky carry at a squeeze mouth (P2-091, real Rapier)', () => {
  it('the blocker box fills the opening between the faces', () => {
    const b = squeezeBlocker(GAP);
    expect(b).not.toBeNull();
    if (!b) return;
    expect(b.pos[0]).toBeCloseTo(1.1, 6);
    expect(b.half[2]).toBeCloseTo(0.1, 6);
    expect(b.half[0]).toBeCloseTo(0.06, 6);
    expect(b.pos[1] - b.half[1]).toBeCloseTo(0, 6);
    expect(b.pos[1] + b.half[1]).toBeCloseTo(0.09, 6);
    // Local +z runs along the path a to b (+x here).
    expect(Math.sin(b.yaw)).toBeCloseTo(1, 6);
  });

  for (const [name, speed] of [
    ['walk', MOVE.speed.walk * MOVE.carryMul],
    ['sprint', MOVE.speed.sprint * MOVE.carryMul],
  ] as const) {
    it(`a bulky carry never gets past the mouth at a ${name}, head on or off centre`, () => {
      for (const z of [0, 0.02, -0.03]) {
        const x = push({ bulky: true, blockers: true, speed, z });
        // The capsule (3 cm radius, 2 mm skin) stops against the face at x 1.0.
        expect(x).toBeLessThan(DOOR.x0 - 0.025);
      }
    });
  }

  it('the blockers never stop a rat that carries nothing bulky', () => {
    // Without a lintel in the way (the blocker alone): a normal rat walks straight through where the blocker is.
    const phys = new PhysicsWorld();
    phys.addStatics([boxFromBounds([-2, -0.5, -1], [4, 0, 1], { tag: 'floor' })]);
    const b = squeezeBlocker(GAP);
    if (b) phys.addSqueezeBlockers([b]);
    const rat = phys.createRat([0.5, 0, 0]);
    for (let i = 0; i < 90; i++) {
      rat.step(FIXED_DT, 1.1, 0);
      phys.step();
    }
    expect(rat.feetPosition()[0]).toBeGreaterThan(1.4);
    expect(phys.castSphere({ x: 0.8, y: 0.04, z: 0 }, { x: 1, y: 0, z: 0 }, 1, 0.02)).toBeNull();
    expect(phys.sphereTouchesWorld({ x: 1.1, y: 0.04, z: 0 }, 0.02)).toBe(false);
    phys.dispose();
  });
});
