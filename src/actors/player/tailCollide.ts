import type { PhysicsWorld } from '../../physics/world';
import type { V3 } from '../rat/tail';

/**
 * Tail collision against the world: a ray along the tail segment from its valid start to its end. A hit puts the end
 * point back from the surface by the tail radius, so a tail swung into a wall, a ceiling or a prop lies along it
 * instead of poking through. Rays that start inside a collider report nothing, and up facing surfaces are left to the
 * chain's ground clamp.
 */
export function makeTailCollide(physics: PhysicsWorld): (from: V3, to: V3, radius: number) => V3 | null {
  return (from, to, radius) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return null;
    const hit = physics.raycastWorld(from, { x: dx / len, y: dy / len, z: dz / len }, len + radius, false);
    // Surfaces that face up are floors and prop tops: the chain's own ground clamp handles those.
    if (!hit || hit.normal.y > 0.7) return null;
    return { x: hit.point.x + hit.normal.x * radius, y: hit.point.y + hit.normal.y * radius, z: hit.point.z + hit.normal.z * radius };
  };
}
