import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { neutralPose, RatAnimator, RatModel } from '../rat';
import { makeTailCollide } from './tailCollide';

beforeAll(async () => {
  await initRapier();
});

/** A floor, a wall 12 cm behind the rat's rump (z = -0.12) and a ceiling 6 cm above the floor over the whole room. */
function world(withCeiling: boolean): PhysicsWorld {
  const w = new PhysicsWorld();
  const boxes = [boxFromBounds([-2, -0.3, -2], [2, 0, 2]), boxFromBounds([-2, 0, -2], [2, 1, -0.12]), boxFromBounds([-2, 0, -0.12], [-0.3, 1, 2]), boxFromBounds([0.3, 0, -0.12], [2, 1, 2])];
  if (withCeiling) boxes.push(boxFromBounds([-2, 0.06, -0.12], [2, 1, 2]));
  w.addStatics(boxes);
  w.step();
  return w;
}

function runRat(w: PhysicsWorld, lift: number, collide: boolean): { minZ: number; maxY: number; tip: THREE.Vector3 } {
  const m = new RatModel('haru');
  if (collide) m.tailCollide = makeTailCollide(w);
  const a = new RatAnimator(m);
  const scene = new THREE.Scene();
  scene.add(m.object);
  let minZ = 1;
  let maxY = 0;
  for (let i = 0; i < 180; i++) {
    // The rat pushes backward into the wall corner and back out, so the tail is whipped against it.
    m.object.position.set(Math.sin(i * 0.2) * 0.04, 0, 0.02 + Math.sin(i * 0.13) * 0.01);
    m.object.updateMatrixWorld(true);
    a.update(1 / 60, { speed: 1.2, forced: lift ? 'run' : undefined });
    for (let t = 1; t < m.tail.n; t++) {
      const p = m.tail.point(t);
      minZ = Math.min(minZ, p.z);
      maxY = Math.max(maxY, p.y);
    }
  }
  const tip = m.tail.point(m.tail.n - 1);
  m.dispose();
  return { minZ, maxY, tip: new THREE.Vector3(tip.x, tip.y, tip.z) };
}

describe('tail against walls and ceilings', () => {
  it('without collision the tail pokes through the wall (the control)', () => {
    const r = runRat(world(false), 0, false);
    expect(r.minZ).toBeLessThan(-0.15);
  });

  it('stays in front of a wall behind the rat', () => {
    const r = runRat(world(false), 0, true);
    // The tail radius is at most 7 mm; the points are kept clear of the wall plane z = -0.12.
    expect(r.minZ).toBeGreaterThan(-0.12 - 1e-6);
  });

  it('stays under a low ceiling', () => {
    // A 7.5 cm ceiling over an open floor: a running rat lifts its tail above that without collision.
    const ceiling = 0.075;
    const open = (): PhysicsWorld => {
      const w = new PhysicsWorld();
      w.addStatics([boxFromBounds([-3, -0.3, -3], [3, 0, 3]), boxFromBounds([-3, ceiling, -3], [3, 1, 3])]);
      w.step();
      return w;
    };
    const run = (collide: boolean): number => {
      const w = open();
      const m = new RatModel('haru');
      if (collide) m.tailCollide = makeTailCollide(w);
      const scene = new THREE.Scene();
      scene.add(m.object);
      const pose = neutralPose();
      let maxY = 0;
      for (let i = 0; i < 120; i++) {
        pose.tailLift = 2.5; // a tail held high (a scared or sprinting rat)
        m.object.position.set(0, 0, 0);
        m.object.updateMatrixWorld(true);
        m.applyPose(pose);
        m.updateTail(1 / 60);
        for (let t = 1; t < m.tail.n; t++) maxY = Math.max(maxY, m.tail.point(t).y);
      }
      m.dispose();
      return maxY;
    };
    expect(run(false)).toBeGreaterThan(ceiling + 0.005);
    expect(run(true)).toBeLessThan(ceiling + 1e-6);
  });
});
