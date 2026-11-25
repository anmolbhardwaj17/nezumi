import type { PhysicsWorld } from '../../physics/world';
import type { GroundFn, GroundYFn } from '../rat/feet';

/**
 * The ground under the rat's feet and tail in a real region (P2-054): a short ray straight down against the world
 * colliders (not the rat, the AI or the props it carries) from `yRef`. Faces steeper than about 60 degrees are walls, not
 * ground. `reach` is how far below `yRef` the ray looks (m).
 *
 * P2-087: a ray that starts inside a collider (a sniffing nose under a 13 cm fridge, `yRef` inside the slab over a low
 * pocket) must not take the slab's underside for ground: a hollow ray from inside reports the exit face with an up
 * normal. So the ray is solid; when it starts inside, it goes on from just below the slab.
 */
export function makeRatGround(physics: PhysicsWorld, reach = 0.16): GroundFn & { groundY: GroundYFn } {
  const groundY = makeRatGroundY(physics, reach);
  const n = physics.downNormal;
  const fn: GroundFn = (x, z, yRef) => {
    const y = groundY(x, z, yRef);
    return y === y ? { y, nx: n.x, ny: n.y, nz: n.z } : null;
  };
  return Object.assign(fn, { groundY });
}

/**
 * The same ground as `makeRatGround`, height only (NaN when there is none): P7-442, the tail asks about a hundred times a
 * step and needs no normal, so no hit record is made (the normal of a hit stays in `physics.downNormal`).
 */
export function makeRatGroundY(physics: PhysicsWorld, reach = 0.16): GroundYFn {
  // P7-346: the lean down ray (`rayDown`, no objects per ray).
  const n = physics.downNormal;
  return (x, z, yRef) => {
    let y = yRef;
    let left = reach;
    for (let i = 0; i < 3 && left > 0; i++) {
      const toi = physics.rayDown(x, y, z, left, true);
      if (toi < 0) return Number.NaN;
      if (toi > 1e-6) return n.y < 0.5 ? Number.NaN : y - toi;
      // Inside a collider: find where the ray leaves it and look again from just under that.
      const out = physics.rayDown(x, y, z, left, false);
      if (out < 0) return Number.NaN;
      const step = out + 0.0005;
      y -= step;
      left -= step;
    }
    return Number.NaN;
  };
}
