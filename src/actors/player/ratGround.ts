import type { PhysicsWorld } from '../../physics/world';
import type { GroundFn } from '../rat/feet';

/**
 * The ground under the rat's feet and tail in a real region (P2-054): a short ray straight down against the world
 * colliders (not the rat, the AI or the props it carries) from `yRef`. Faces steeper than about 60 degrees are walls, not
 * ground. `reach` is how far below `yRef` the ray looks (m).
 */
export function makeRatGround(physics: PhysicsWorld, reach = 0.16): GroundFn {
  return (x, z, yRef) => {
    const hit = physics.raycastWorld({ x, y: yRef, z }, { x: 0, y: -1, z: 0 }, reach, false);
    if (!hit || hit.normal.y < 0.5) return null;
    return { y: hit.point.y, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z };
  };
}
