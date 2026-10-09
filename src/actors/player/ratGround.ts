import type { PhysicsWorld } from '../../physics/world';
import type { GroundFn } from '../rat/feet';

/**
 * The ground under the rat's feet and tail in a real region (P2-054): a short ray straight down against the world
 * colliders (not the rat, the AI or the props it carries) from `yRef`. Faces steeper than about 60 degrees are walls, not
 * ground. `reach` is how far below `yRef` the ray looks (m).
 *
 * P2-087: a ray that starts inside a collider (a sniffing nose under a 13 cm fridge, `yRef` inside the slab over a low
 * pocket) must not take the slab's underside for ground: a hollow ray from inside reports the exit face with an up
 * normal. So the ray is solid; when it starts inside, it goes on from just below the slab.
 */
export function makeRatGround(physics: PhysicsWorld, reach = 0.16): GroundFn {
  return (x, z, yRef) => {
    let y = yRef;
    let left = reach;
    for (let i = 0; i < 3 && left > 0; i++) {
      const hit = physics.raycastWorld({ x, y, z }, { x: 0, y: -1, z: 0 }, left, true);
      if (!hit) return null;
      if (hit.toi > 1e-6) {
        if (hit.normal.y < 0.5) return null;
        return { y: hit.point.y, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z };
      }
      // Inside a collider: find where the ray leaves it and look again from just under that.
      const out = physics.raycastWorld({ x, y, z }, { x: 0, y: -1, z: 0 }, left, false);
      if (!out) return null;
      const step = out.toi + 0.0005;
      y -= step;
      left -= step;
    }
    return null;
  };
}
