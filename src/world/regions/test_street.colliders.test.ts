import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { FIXED_DT, PhysicsWorld } from '../../physics/world';
import { streetColliders } from './test_street';

beforeAll(async () => {
  await initRapier();
});

describe('test_street colliders', () => {
  it('has a road at y = 0 and a 14 cm sidewalk', () => {
    const w = new PhysicsWorld();
    w.addStatics(streetColliders());
    w.step(); // scene queries need the pipeline updated once
    expect(w.groundHeight(0, 2, 2)).toBeCloseTo(0, 3);
    expect(w.groundHeight(0, -2.8, 2)).toBeCloseTo(0.14, 3);
    expect(w.groundHeight(1, -3, 5)).toBeCloseTo(1.94, 3); // top of the vending machine
    w.dispose();
  });

  it('keeps a walking rat inside the street (back wall and front barrier)', () => {
    const w = new PhysicsWorld();
    w.addStatics(streetColliders());
    const rat = w.createRat([-2, 0.02, 5.5]);
    for (let i = 0; i < 20; i++) {
      rat.step(FIXED_DT, 0, 0);
      w.step();
    }
    expect(rat.grounded).toBe(true);
    // Run toward +z for 8 s at 0.8 m/s: the front barrier at z = 7.6 stops it.
    for (let i = 0; i < 480; i++) {
      rat.step(FIXED_DT, 0, 0.8);
      w.step();
    }
    const [, y, z] = rat.feetPosition();
    expect(z).toBeLessThan(7.6);
    expect(y).toBeGreaterThan(-0.01);
    w.dispose();
  });
});
