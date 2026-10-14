import { beforeAll, describe, expect, it } from 'vitest';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { MOVE } from './moveTuning';
import { LEDGE, senseLip } from './ledge';

beforeAll(async () => {
  await initRapier();
});

const floor = (): ColliderDesc => boxFromBounds([-1, -0.3, -1], [1, 0, 2], { tag: 'floor', surface: 'tile' });

function world(...statics: ColliderDesc[]): PhysicsWorld {
  const p = new PhysicsWorld();
  p.addStatics([floor(), ...statics]);
  p.step(1 / 60);
  return p;
}

/** A full jump just off the floor, heading +z toward an overhang whose face is at z 0.5. */
const lipAt = (p: PhysicsWorld, z = 0.43, y = 0.06) => senseLip(p, [0, y, z], [0, 1], MOVE.jump.v0 * 0.9, MOVE.jump.rise, { speed: 1.1, step: 0.02, holding: false });

describe('P2-175 lip catch (senseLip)', () => {
  it('a cushion-like slab 0.40 to 0.47 m up with nothing under it: the rim is caught, the body held short of its face', () => {
    const p = world(boxFromBounds([-0.3, 0.4, 0.5], [0.3, 0.47, 0.9]));
    const hit = lipAt(p);
    expect(hit).not.toBeNull();
    expect(hit!.ledge.top).toBeCloseTo(0.47, 2);
    expect(hit!.under).toBeCloseTo(0.4, 2);
    expect(hit!.ledge.normal[1]).toBeCloseTo(-1, 3);
    // The capsule (3 cm) plus its skin and gap: 0.5 - 0.43 - 0.036.
    expect(hit!.room).toBeGreaterThan(0.03);
    expect(hit!.room).toBeLessThan(0.04);
  });

  it('nothing when the jump cannot rise to within reach of the top, when falling, or with no overhang ahead', () => {
    // 0.75 m slab: the apex is about 0.5 m, out of the paws' 0.155 m reach.
    expect(lipAt(world(boxFromBounds([-0.3, 0.68, 0.5], [0.3, 0.75, 0.9])))).toBeNull();
    const slab = world(boxFromBounds([-0.3, 0.4, 0.5], [0.3, 0.47, 0.9]));
    expect(senseLip(slab, [0, 0.2, 0.43], [0, 1], -0.5, MOVE.jump.rise)).toBeNull();
    // Heading away from it.
    expect(senseLip(slab, [0, 0.06, 0.43], [0, -1], MOVE.jump.v0, MOVE.jump.rise, { speed: 1.1, step: 0.02, holding: false })).toBeNull();
    // A box down to the floor is a wall (the normal ledge grab), not a lip.
    expect(lipAt(world(boxFromBounds([-0.3, 0, 0.5], [0.3, 0.47, 0.9])))).toBeNull();
    // A slab thicker than LIP.thick (a cabinet on legs): nothing to grab from under it.
    expect(lipAt(world(boxFromBounds([-0.3, 0.2, 0.5], [0.3, 0.47 + LEDGE.reach, 0.9])))).toBeNull();
  });

  it('a jump that rises past the underside before it reaches the face is not held (it clears the top or meets the face)', () => {
    const slab = world(boxFromBounds([-0.3, 0.4, 0.5], [0.3, 0.47, 0.9]));
    // 0.2 m out at a walk: the feet are near the apex when the body gets to the face.
    expect(senseLip(slab, [0, 0.06, 0.27], [0, 1], MOVE.jump.v0 * 0.98, MOVE.jump.rise, { speed: 1.1, step: 0.02, holding: false })).toBeNull();
    // Already held at it: the hold goes on while the feet are under the underside.
    expect(senseLip(slab, [0, 0.32, 0.465], [0, 1], 1.0, MOVE.jump.rise, { speed: 0.2, step: 0.004, holding: true })).not.toBeNull();
  });

  it('P2-176: a rim with a floor under it higher than the take off (the high spice board over the low one) is not caught', () => {
    // Two boards on a wall, like the kitchen's spice shelf 0.9 m lower: the low one's top at 0.30, the high one's at 0.65.
    const p = world(boxFromBounds([-0.5, 0.275, 0.5], [0.5, 0.3, 0.64]), boxFromBounds([-0.5, 0.625, 0.5], [0.5, 0.65, 0.64]), boxFromBounds([-0.5, 0, 0.64], [0.5, 1.2, 0.7]));
    // Rising past the low board's front corner, 3 cm short of the faces: without the take off floor the high rim is caught.
    const at = (from?: number) => senseLip(p, [0, 0.34, 0.47], [0, 1], 1.92, MOVE.jump.rise, { speed: 0.86, step: 0.014, holding: false, ...(from !== undefined ? { from } : {}) });
    expect(at()).not.toBeNull();
    expect(at()!.ledge.top).toBeCloseTo(0.65, 2);
    // Taken off from the floor (0): the low board under the high rim is where this jump lands.
    expect(at(0)).toBeNull();
    // A jump from the low board itself (the rim over the floor it left) is still caught.
    expect(at(0.3)).not.toBeNull();
  });

  it('P2-179: a jump passing alongside a rim (the look ahead under it, the body beside its face) is not held', () => {
    const slab = world(boxFromBounds([-0.3, 0.4, 0.5], [0.3, 0.47, 0.9]));
    // Running along the face (normal -z) at x -0.2, the capsule 5 mm off it, heading 0 to 30 degrees in toward it.
    for (const z of [0.455, 0.465]) {
      for (const deg of [0, 10, 20, 30]) {
        const a = (deg * Math.PI) / 180;
        for (const y of [0.06, 0.2]) {
          const hit = senseLip(slab, [-0.2, y, z], [Math.cos(a), Math.sin(a)], MOVE.jump.v0 * 0.9, MOVE.jump.rise, { speed: 1.6, step: 0.027, holding: false });
          expect(hit, `z ${z} heading ${deg} deg feet ${y}`).toBeNull();
        }
      }
    }
    // The same rim met square on, or 30 degrees off square, is still caught.
    expect(senseLip(slab, [-0.2, 0.06, 0.43], [0, 1], MOVE.jump.v0 * 0.9, MOVE.jump.rise, { speed: 1.1, step: 0.02, holding: false })).not.toBeNull();
    expect(senseLip(slab, [-0.2, 0.06, 0.43], [Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)], MOVE.jump.v0 * 0.9, MOVE.jump.rise, { speed: 1.1, step: 0.02, holding: false })).not.toBeNull();
  });

  it('a lip with no headroom over it (a slot under a shelf) is not caught', () => {
    expect(lipAt(world(boxFromBounds([-0.3, 0.4, 0.5], [0.3, 0.47, 0.9]), boxFromBounds([-0.3, 0.52, 0.45], [0.3, 1.0, 0.9])))).toBeNull();
  });
});
