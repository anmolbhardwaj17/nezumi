import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from './rapier';
import { PhysicsWorld, soundSize } from './world';
import { boxFromBounds } from './colliders';

beforeAll(async () => {
  await initRapier();
});

describe('PhysicsWorld.soundThickness (P2B-014)', () => {
  it('sums the chord through walls, skips poles, small props, sensors and the source\'s own body', () => {
    const phys = new PhysicsWorld();
    try {
      phys.addStatics([
        // A 20 cm wall across x = 1.
        boxFromBounds([1, 0, -3], [1.2, 2.5, 3], { tag: 'wall' }),
        // A pole (one long extent) and a can (small): not in the sound's way.
        { shape: 'cylinder', pos: [2, 1, 0], halfHeight: 1, radius: 0.02, tag: 'pole' },
        boxFromBounds([2.5, 0.9, -0.05], [2.6, 1.1, 0.05], { tag: 'can' }),
        // A sensor (a trigger) never blocks.
        { ...boxFromBounds([3, 0, -1], [3.5, 2, 1]), sensor: true, tag: 'trigger' },
        // A fridge holding its own hum.
        boxFromBounds([5, 0, -0.4], [5.6, 1.8, 0.4], { tag: 'fridge' }),
      ]);
      const from = { x: 0, y: 1, z: 0 };
      const wall = phys.soundThickness(from, { x: 4, y: 1, z: 0 });
      expect(wall.hits).toBe(1);
      expect(wall.thickness).toBeCloseTo(0.2, 3);
      // On a slant the chord is longer.
      const slant = phys.soundThickness(from, { x: 2, y: 1, z: 2 });
      expect(slant.thickness).toBeCloseTo(0.2 * Math.SQRT2, 2);
      // The fridge's hum inside the fridge: only the wall is in the way.
      expect(phys.soundThickness(from, { x: 5.3, y: 1, z: 0 }).hits).toBe(1);
      // Behind the fridge: the wall and the fridge.
      const behind = phys.soundThickness(from, { x: 6, y: 1, z: 0 });
      expect(behind.hits).toBe(2);
      expect(behind.thickness).toBeCloseTo(0.8, 2);
      // A clear line (over the wall's top).
      expect(phys.soundThickness({ x: 0, y: 3, z: 0 }, { x: 4, y: 3, z: 0 }).thickness).toBe(0);
    } finally {
      phys.dispose();
    }
  });

  it('soundSize is the second largest extent', () => {
    expect(soundSize(boxFromBounds([0, 0, 0], [0.2, 2.5, 6]))).toBeCloseTo(2.5, 9);
    expect(soundSize({ shape: 'cylinder', pos: [0, 0, 0], halfHeight: 1, radius: 0.02 })).toBeCloseTo(0.04, 9);
    expect(soundSize({ shape: 'convex', points: [0, 0, 0, 1, 0, 0, 0, 0.5, 0, 0, 0, 0.1] })).toBeCloseTo(0.5, 9);
  });
});
