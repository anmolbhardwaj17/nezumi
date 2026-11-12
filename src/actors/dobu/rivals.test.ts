import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { boxFromBounds } from '../../physics/colliders';
import type { RatModel } from '../rat/ratModel';
import { rivalModel, type RivalSpec } from './rival';
import { RivalSystem } from './rivals';

// P7-185: M20's three grunts stepping out at once froze a frame for 100 ms and more under load: each built its rat model
// and settled its pose (30 still animator updates) in the spawn's frame. Now a spawn can take models the load built
// (`takeModel`), a new rat waits hidden through the frame of its spawn, and one new rat settles per drawn frame.

beforeAll(async () => {
  await initRapier();
});

function makeLab(pool: RatModel[] = []) {
  const physics = new PhysicsWorld();
  physics.addStatics([boxFromBounds([-3, -0.2, -3], [3, 0, 3])]);
  physics.step();
  const scene = new THREE.Scene();
  const taken: RatModel[] = [];
  const sys = new RivalSystem({
    bus: new EventBus<GameEvents>(),
    physics,
    scene,
    foe: () => ({ pos: [0, 0, -1.5], yaw: 0, hidden: false, out: false }),
    addTarget: () => () => undefined,
    squeezeGaps: [],
    bounds: { min: [-3, -3], max: [3, 3] },
    floorY: 0,
    takeModel: (kind) => {
      const m = kind === 'grunt' ? (pool.shift() ?? null) : null;
      if (m) taken.push(m);
      return m;
    },
  });
  return { sys, scene, taken, physics };
}

const grunt = (i: number, at: Vec3Tuple): RivalSpec => ({ id: `g${i}`, kind: 'grunt', group: 'ambush', at, yaw: Math.PI, aware: true, hold: 5 });
const shown = (sys: RivalSystem): boolean[] => ['g0', 'g1', 'g2'].map((id) => sys.get(id)?.model.object.visible ?? false);

describe('RivalSystem spawn cost (P7-185)', () => {
  it('a spawn takes the models built ahead, then they are used up and it builds its own', () => {
    const pool = [rivalModel('grunt'), rivalModel('grunt')];
    const ahead = [...pool];
    const { sys, taken } = makeLab(pool);
    const rats = sys.spawn([grunt(0, [-1, 0, 1]), grunt(1, [0, 0, 1]), grunt(2, [1, 0, 1])]);
    expect(taken).toEqual(ahead);
    expect(rats[0]?.model).toBe(ahead[0]);
    expect(rats[1]?.model).toBe(ahead[1]);
    expect(ahead).not.toContain(rats[2]?.model);
    // A model taken from the pool sits at its rat's origin (stand-ins wait parked far under the region).
    expect(rats[0]?.model.object.position.toArray()).toEqual([0, 0, 0]);
    sys.dispose();
  });

  it('three rats spawned at once wait hidden through the spawn frame, then one settles per frame', () => {
    const { sys } = makeLab();
    sys.spawn([grunt(0, [-1, 0, 1]), grunt(1, [0, 0, 1]), grunt(2, [1, 0, 1])]);
    const frames: boolean[][] = [];
    for (let f = 0; f < 5; f++) {
      sys.step(1 / 60);
      sys.sync(1, 1 / 60);
      frames.push(shown(sys));
    }
    expect(frames).toEqual([
      [false, false, false],
      [true, false, false],
      [true, true, false],
      [true, true, true],
      [true, true, true],
    ]);
    expect(['g0', 'g1', 'g2'].map((id) => sys.get(id)?.settlePending)).toEqual([false, false, false]);
    sys.dispose();
  });

  it('a lone rat shows from the frame after its spawn; a paused frame (no anim time) settles nothing', () => {
    const { sys } = makeLab();
    sys.spawn([grunt(0, [0, 0, 1])]);
    sys.sync(1, 0);
    expect(sys.get('g0')?.settlePending).toBe(true);
    sys.sync(1, 1 / 60);
    expect(sys.get('g0')?.model.object.visible).toBe(true);
    expect(sys.get('g0')?.settlePending).toBe(false);
    sys.dispose();
  });
});
