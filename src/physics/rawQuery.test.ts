import { beforeAll, describe, expect, it } from 'vitest';
import type RAPIERNS from '@dimforge/rapier3d-compat';
import { initRapier, type Rapier } from './rapier';
import { noPredicateClosures, RawQueries, skipStepRemap } from './rawQuery';
import { PhysicsWorld } from './world';
import { boxFromBounds } from './colliders';

let R: Rapier;
beforeAll(async () => {
  R = await initRapier();
});

/** A plain world with a floor, a slab and a wall, and the same world's queries the old way for comparison. */
function scene(): { w: RAPIERNS.World; floor: RAPIERNS.Collider; wall: RAPIERNS.Collider } {
  const w = new R.World({ x: 0, y: -9.81, z: 0 });
  const floor = w.createCollider(R.ColliderDesc.cuboid(5, 0.1, 5).setTranslation(0, -0.1, 0));
  w.createCollider(R.ColliderDesc.cuboid(0.5, 0.05, 0.5).setTranslation(1, 0.3, 0));
  const wall = w.createCollider(R.ColliderDesc.cuboid(0.05, 1, 2).setTranslation(-1, 1, 0).setRotation({ x: 0, y: 0.2588, z: 0, w: 0.9659 }));
  w.createCollider(R.ColliderDesc.ball(0.2).setTranslation(0, 0.5, 2).setSensor(true));
  w.step();
  return { w, floor, wall };
}

describe('raw queries (P7-442)', () => {
  it('a ray gives the same distance, normal and collider as World.castRayAndGetNormal', () => {
    const { w } = scene();
    const q = new RawQueries(R, w);
    const rays: Array<[number, number, number, number, number, number, boolean]> = [
      [0, 1, 0, 0, -1, 0, true],
      [1, 1, 0, 0, -1, 0, true],
      [1, 0.3, 0, 0, -1, 0, true], // starts inside the slab
      [1, 0.3, 0, 0, -1, 0, false],
      [0.5, 1, 0, -0.8, -0.6, 0, true],
      [0, 0.5, 1.5, 0, 0, 1, true], // only the sensor ahead: no hit
      [3, 3, 3, 0, 1, 0, true], // nothing
    ];
    for (const [ox, oy, oz, dx, dy, dz, solid] of rays) {
      const old = w.castRayAndGetNormal(new R.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }), 4, solid, R.QueryFilterFlags.EXCLUDE_SENSORS);
      const toi = q.ray(ox, oy, oz, dx, dy, dz, 4, solid, 0xffffffff);
      if (!old) {
        expect(toi).toBe(-1);
        continue;
      }
      expect(toi).toBeCloseTo(old.timeOfImpact, 6);
      expect(q.handle).toBe(old.collider.handle);
      expect(q.normal[0]).toBeCloseTo(old.normal.x, 5);
      expect(q.normal[1]).toBeCloseTo(old.normal.y, 5);
      expect(q.normal[2]).toBeCloseTo(old.normal.z, 5);
    }
    q.free();
    w.free();
  });

  it('a sphere cast gives the same distance as World.castShape', () => {
    const { w, wall } = scene();
    const q = new RawQueries(R, w);
    const casts: Array<[number, number, number, number, number, number, number]> = [
      [0, 0.5, 0, -1, 0, 0, 0.05],
      [0, 0.5, 0, -1, 0, 0, 0.12],
      [1, 1, 0, 0, -1, 0, 0.05],
      [0, 3, 0, 0, 1, 0, 0.05],
    ];
    for (const [ox, oy, oz, dx, dy, dz, r] of casts) {
      const old = w.castShape({ x: ox, y: oy, z: oz }, { x: 0, y: 0, z: 0, w: 1 }, { x: dx, y: dy, z: dz }, new R.Ball(r), 0, 4, false, R.QueryFilterFlags.EXCLUDE_SENSORS);
      const toi = q.sphere(ox, oy, oz, dx, dy, dz, 4, r, 0xffffffff);
      if (!old) expect(toi).toBe(-1);
      else expect(toi).toBeCloseTo(old.time_of_impact, 5);
    }
    expect(q.sphere(0, 0.5, 0, -1, 0, 0, 4, 0.05, 0xffffffff)).toBeGreaterThan(0);
    expect(q.handle).toBe(wall.handle);
    q.free();
    w.free();
  });

  it('a query without a predicate still finds the hit; one with a predicate still filters', () => {
    const { w, floor } = scene();
    noPredicateClosures(w);
    const ray = new R.Ray({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 });
    expect(w.castRayAndGetNormal(ray, 4, true)?.collider.handle).toBe(floor.handle);
    expect(w.castRayAndGetNormal(ray, 4, true, undefined, undefined, undefined, undefined, (c) => c.handle !== floor.handle)).toBeNull();
    w.free();
  });

  it('a stepped world without the remap walk still maps colliders and bodies made and removed through the API', () => {
    const { w } = scene();
    skipStepRemap(w);
    const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 1, 0));
    const ball = w.createCollider(R.ColliderDesc.ball(0.1), body);
    for (let i = 0; i < 60; i++) w.step();
    expect(w.getCollider(ball.handle)).toBe(ball);
    expect(w.getRigidBody(body.handle)).toBe(body);
    expect(body.translation().y).toBeLessThan(0.2);
    w.removeRigidBody(body);
    w.step();
    expect(w.getRigidBody(body.handle)).toBeNull();
    w.free();
  });

  it('PhysicsWorld.rayDown and raycastWorld read the same ground as before', () => {
    const pw = new PhysicsWorld(R);
    pw.addStatics([boxFromBounds([-2, -0.2, -2], [2, 0, 2], { surface: 'tile', tag: 'floor' })]);
    pw.step();
    expect(pw.rayDown(0.5, 0.3, 0.5, 1, true)).toBeCloseTo(0.3, 5);
    expect(pw.downNormal.y).toBeCloseTo(1, 5);
    const hit = pw.raycastWorld({ x: 0.5, y: 0.3, z: 0.5 }, { x: 0, y: -1, z: 0 }, 1);
    expect(hit?.toi).toBeCloseTo(0.3, 5);
    expect(hit?.surface).toBe('tile');
    expect(pw.castSphere({ x: 0.5, y: 0.5, z: 0.5 }, { x: 0, y: -1, z: 0 }, 2, 0.1)).toBeCloseTo(0.4, 4);
    pw.dispose();
  });
});
