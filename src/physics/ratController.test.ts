import { beforeAll, describe, expect, it } from 'vitest';
import { boxFromBounds, type ColliderDesc } from './colliders';
import { initRapier } from './rapier';
import { RAT_BODY, type RatController } from './ratController';
import { FIXED_DT, PhysicsWorld } from './world';

beforeAll(async () => {
  await initRapier();
});

/** Floor with top at y = 0, spanning x -2..4 and z -1..1. */
const floor = (): ColliderDesc => boxFromBounds([-2, -0.5, -1], [4, 0, 1], { tag: 'floor' });

interface Run {
  rat: RatController;
  x: number;
  y: number;
}

/** Walks the rat toward +x at `speed` m/s for `seconds`, stepping like the core loop (controller then world). */
function walk(descs: ColliderDesc[], opts: { seconds: number; speed?: number; startX?: number; startY?: number }): Run {
  const phys = new PhysicsWorld();
  phys.addStatics([floor(), ...descs]);
  const rat = phys.createRat([opts.startX ?? 0, opts.startY ?? 0, 0]);
  // Settle onto the floor first.
  for (let i = 0; i < 20; i++) {
    rat.step(FIXED_DT, 0, 0);
    phys.step();
  }
  const n = Math.round(opts.seconds / FIXED_DT);
  for (let i = 0; i < n; i++) {
    rat.step(FIXED_DT, opts.speed ?? 0.8, 0);
    phys.step();
  }
  const [x, y] = rat.feetPosition();
  return { rat, x, y };
}

describe('rat character controller (real Rapier)', () => {
  it('stands on the floor under gravity', () => {
    const r = walk([], { seconds: 0.1, speed: 0, startY: 0.05 });
    expect(r.y).toBeGreaterThan(-0.004);
    expect(r.y).toBeLessThan(0.004);
    expect(r.rat.grounded).toBe(true);
  });

  it('climbs a 1.5 cm step', () => {
    const step = boxFromBounds([0.5, 0, -1], [4, 0.015, 1], { tag: 'step_1_5cm' });
    const r = walk([step], { seconds: 1.4 });
    expect(r.x).toBeGreaterThan(0.7); // well past the step edge at 0.5
    expect(r.y).toBeGreaterThan(0.012);
    expect(r.y).toBeLessThan(0.02);
  });

  it('is stopped by a 5 cm wall', () => {
    const wall = boxFromBounds([0.5, 0, -1], [4, 0.05, 1], { tag: 'wall_5cm' });
    const r = walk([wall], { seconds: 1.4 });
    // The capsule radius is 3 cm, so the centre stops about 3 cm before the wall face at x = 0.5.
    expect(r.x).toBeLessThan(0.5 - RAT_BODY.radius + 0.01);
    expect(r.x).toBeGreaterThan(0.4);
    expect(r.y).toBeLessThan(0.004);
  });

  it('is stopped by a 3 cm ledge (above the 2 cm step offset)', () => {
    const ledge = boxFromBounds([0.5, 0, -1], [4, 0.03, 1]);
    const r = walk([ledge], { seconds: 1.4 });
    expect(r.x).toBeLessThan(0.5 - RAT_BODY.radius + 0.01);
  });

  it('jumps onto a 5 cm ledge it could not walk onto', () => {
    const phys = new PhysicsWorld();
    phys.addStatics([floor(), boxFromBounds([0.5, 0, -1], [4, 0.05, 1])]);
    const rat = phys.createRat([0.3, 0, 0]);
    for (let i = 0; i < 20; i++) {
      rat.step(FIXED_DT, 0, 0);
      phys.step();
    }
    expect(rat.jump(2)).toBe(true);
    for (let i = 0; i < 90; i++) {
      rat.step(FIXED_DT, 0.8, 0);
      phys.step();
    }
    const [x, y] = rat.feetPosition();
    expect(x).toBeGreaterThan(0.55);
    expect(y).toBeGreaterThan(0.045);
    expect(rat.grounded).toBe(true);
  });

  it('a jump pressed against a wall keeps its full height (wall sliding must not zero vy)', () => {
    const phys = new PhysicsWorld();
    phys.addStatics([floor(), boxFromBounds([0.5, 0, -1], [4, 0.5, 1])]);
    const rat = phys.createRat([0.4, 0, 0]);
    for (let i = 0; i < 20; i++) {
      rat.step(FIXED_DT, 0, 0);
      phys.step();
    }
    expect(rat.jump(1.9)).toBe(true);
    let peak = 0;
    for (let i = 0; i < 40; i++) {
      rat.step(FIXED_DT, 0.9, 0);
      phys.step();
      peak = Math.max(peak, rat.feetPosition()[1]);
    }
    expect(peak).toBeGreaterThan(0.16);
  });

  it('driveTo moves the body through the next step and ignores collisions', () => {
    const phys = new PhysicsWorld();
    phys.addStatics([floor(), boxFromBounds([0.5, 0, -1], [4, 0.5, 1])]);
    const rat = phys.createRat([0, 0, 0]);
    rat.driveTo(1, 0.6, 0);
    phys.step();
    const f = rat.feetPosition();
    expect(f[0]).toBeCloseTo(1, 5);
    expect(f[1]).toBeCloseTo(0.6, 5);
  });

  it('cannot jump in mid air', () => {
    const phys = new PhysicsWorld();
    phys.addStatics([floor()]);
    const rat = phys.createRat([0, 0.3, 0]);
    rat.step(FIXED_DT, 0, 0);
    phys.step();
    expect(rat.jump(2)).toBe(false);
  });

  it('climbs a 30 degree slope and is stopped by a 60 degree slope', () => {
    for (const [deg, shouldClimb] of [[30, true], [60, false]] as const) {
      const phys = new PhysicsWorld();
      phys.addStatics([floor()]);
      const a = (deg * Math.PI) / 180;
      const len = 1;
      const R = phys.R;
      const cd = R.ColliderDesc.cuboid(len / 2, 0.01, 0.5)
        .setTranslation(0.5 + (len / 2) * Math.cos(a), (len / 2) * Math.sin(a) - 0.01 / Math.cos(a), 0)
        .setRotation({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) });
      phys.world.createCollider(cd);
      const rat = phys.createRat([0.2, 0, 0]);
      for (let i = 0; i < 20; i++) {
        rat.step(FIXED_DT, 0, 0);
        phys.step();
      }
      for (let i = 0; i < 120; i++) {
        rat.step(FIXED_DT, 0.6, 0);
        phys.step();
      }
      const [, y] = rat.feetPosition();
      if (shouldClimb) expect(y).toBeGreaterThan(0.2);
      else expect(y).toBeLessThan(0.1);
    }
  });
});
