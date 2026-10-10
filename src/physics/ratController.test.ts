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

  it('stands on a floor from the first step after the statics were added (P2-155)', () => {
    // Rapier fills its scene query tree in `world.step()`: without the priming step in `addStatics` the first move fell
    // 11 mm into the floor (one step of gravity) and the controller climbed back out 0.1 mm a step for 1.85 s.
    const phys = new PhysicsWorld();
    phys.addStatics([floor()]);
    const rat = phys.createRat([0, 0, 0]);
    const ys: number[] = [];
    for (let i = 0; i < 6; i++) {
      rat.step(FIXED_DT, 0, 0);
      phys.step();
      ys.push(rat.feetPosition()[1]);
    }
    expect(Math.min(...ys)).toBeGreaterThan(-0.001);
    expect(rat.grounded).toBe(true);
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
  it('walking capsule stops at a 9 cm squeeze mouth and can always back out (P2-079 crease wedge)', () => {
    // The test_course door (z 7.0 to 7.2, posts at |x| > 6 cm, lintel at 9 cm), at its real coordinates: the wedge
    // depends on float rounding. These starts and speeds wedged the capsule between the floor and the lintel edge.
    for (const [x0, v] of [[0, 0.4], [0.005, 1], [0.01, 1], [0.016, 0.72], [0.03, 0.72]] as const) {
      const phys = new PhysicsWorld();
      phys.addStatics([
        boxFromBounds([-2, -0.5, 5], [2, 0, 9], { tag: 'floor' }),
        boxFromBounds([-2, 0, 7], [-0.06, 1, 7.2], { tag: 'post_l' }),
        boxFromBounds([0.06, 0, 7], [2, 1, 7.2], { tag: 'post_r' }),
        boxFromBounds([-0.06, 0.09, 7], [0.06, 1, 7.2], { tag: 'lintel' }),
      ]);
      const rat = phys.createRat([x0, 0, 6.9]);
      for (let i = 0; i < 20; i++) {
        rat.step(FIXED_DT, 0, 0);
        phys.step();
      }
      for (let i = 0; i < 40; i++) {
        rat.step(FIXED_DT, 0, v);
        phys.step();
      }
      const inZ = rat.feetPosition()[2];
      expect(inZ).toBeLessThan(7.0); // the walking capsule does not pass under the lintel
      for (let i = 0; i < 30; i++) {
        rat.step(FIXED_DT, 0, -0.72);
        phys.step();
      }
      expect(rat.feetPosition()[2]).toBeLessThan(inZ - 0.2);
      expect(rat.grounded).toBe(true);
    }
  });
});

/**
 * Thin obstacle slide (P2-089): head on into a post or a leg the rat slides round it; walls, wall corners and a post
 * hard against a wall still stop it. Obstacles stand at x = 0.5; the rat starts at x 0.2 (0.3 m run up).
 */
describe('thin obstacle slide (P2-089)', () => {
  const post = (): ColliderDesc => ({ shape: 'cylinder', pos: [0.5, 0.16, 0], halfHeight: 0.16, radius: 0.015, tag: 'post_3cm' });
  const shelfLeg = (): ColliderDesc => boxFromBounds([0.484, 0, -0.016], [0.516, 0.9, 0.016], { tag: 'shelf_leg' });
  const tableLeg = (): ColliderDesc => boxFromBounds([0.475, 0, -0.025], [0.525, 0.7, 0.025], { tag: 'table_leg' });

  /** Walks at `speed` toward +x from (0.2, z0) and returns the time (s) until the feet are 0.1 m past x 0.5, or null. */
  function pass(descs: ColliderDesc[], speed: number, z0: number, seconds = 1.2): { t: number | null; x: number; z: number } {
    const phys = new PhysicsWorld();
    phys.addStatics([floor(), ...descs]);
    const rat = phys.createRat([0.2, 0, z0]);
    for (let i = 0; i < 20; i++) {
      rat.step(FIXED_DT, 0, 0);
      phys.step();
    }
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      rat.step(FIXED_DT, speed, 0);
      phys.step();
      const [x, , z] = rat.feetPosition();
      if (x > 0.6) return { t: (i + 1) * FIXED_DT, x, z };
    }
    const [x, , z] = rat.feetPosition();
    return { t: null, x, z };
  }

  for (const [name, mk] of [['3 cm round post', post], ['3.2 cm shelf leg', shelfLeg], ['5 cm table leg', tableLeg]] as const) {
    for (const speed of [1.1, 2.6]) {
      it(`slides past a ${name} at ${speed} m/s within 0.3 s of the free run time`, () => {
        for (const z0 of [0, 0.004, -0.004, 0.012, -0.02]) {
          const r = pass([mk()], speed, z0);
          // The free run takes 0.4 m / speed; the snag may cost at most 0.3 s.
          expect(r.t, `${name} z0 ${z0}: stuck at x ${r.x.toFixed(3)}`).not.toBeNull();
          expect(r.t as number).toBeLessThan(0.4 / speed + 0.3);
        }
      });
    }
  }

  it('a wall, a wall corner and a post against a wall still stop it', () => {
    const wall = boxFromBounds([0.5, 0, -1], [0.6, 0.5, 1], { tag: 'wall' });
    const cornerA = boxFromBounds([0.5, 0, -1], [0.6, 0.5, 0.05], { tag: 'corner_a' });
    const cornerB = boxFromBounds([0.2, 0, 0.05], [0.6, 0.5, 0.15], { tag: 'corner_b' });
    // A 3 cm post 3 cm from a wall on its +z side: no way round it on that side, and the wall is wide.
    const postA = boxFromBounds([0.484, 0, -0.016], [0.516, 0.5, 0.016]);
    const wallBeside = boxFromBounds([0.3, 0, 0.046], [0.9, 0.5, 0.2]);
    const wallBehind = boxFromBounds([0.53, 0, -1], [0.6, 0.5, 1]);
    // The end of a wall 2 cm past the rat's middle line (a one sided way round is taken only up to the body radius).
    const wallEnd = boxFromBounds([0.5, 0, -1], [0.6, 0.5, 0.02]);
    // An 8 cm box is wider than SNAG.maxWidth.
    const box8 = boxFromBounds([0.46, 0, -0.04], [0.54, 0.5, 0.04]);
    const sets = [['wall', [wall]], ['corner', [cornerA, cornerB]], ['post by a wall', [postA, wallBeside]], ['post on a wall', [postA, wallBehind]], ['wall end', [wallEnd]], ['8 cm box', [box8]]] as const;
    for (const [name, set] of sets) {
      for (const speed of [1.1, 2.6]) {
        const r = pass([...set], speed, 0, 0.8);
        expect(r.t, `${name} at ${speed}`).toBeNull();
        expect(r.x, name).toBeLessThan(0.5 - RAT_BODY.radius);
        expect(Math.abs(r.z), `${name} drifted sideways`).toBeLessThan(0.03);
      }
    }
  });
});
