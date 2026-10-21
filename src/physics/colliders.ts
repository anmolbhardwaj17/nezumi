import type { Surface } from '../systems/noise';
import type { GroupName } from './groups';

/** Static collider description a region hands the physics world. Meters, world space. */
export interface BoxColliderDesc {
  shape: 'box';
  /** Centre of the box. */
  pos: [number, number, number];
  /** Half extents. */
  half: [number, number, number];
  /** Rotation about Y in radians (default 0). Ignored when `rot` is set. */
  yaw?: number;
  /** Full rotation as a quaternion [x, y, z, w] (a tilted box, a fallen crate). */
  rot?: [number, number, number, number];
  group?: GroupName;
  sensor?: boolean;
  friction?: number;
  /** Free-form name for debugging and tests. Colliders sharing a tag can be removed together (a gate that drops). */
  tag?: string;
  /** What the top of it is made of, for footstep noise. Default concrete. */
  surface?: Surface;
  /**
   * P4-004 wet tiles (GAME.md "Chapter 3 systems"): a surface modifier, not a new surface. A wet floor (bath tiles, a mopped
   * floor) has grip x0.35, slips at a gallop stop or a sharp turn, slides a landing on and its steps sound like water.
   */
  wet?: boolean;
}

export interface CylinderColliderDesc {
  shape: 'cylinder';
  /** Centre of the cylinder. */
  pos: [number, number, number];
  halfHeight: number;
  radius: number;
  /** Rotation quaternion [x, y, z, w]. The cylinder axis is local Y, so a lying pipe rotates 90 degrees about Z. */
  rot?: [number, number, number, number];
  group?: GroupName;
  sensor?: boolean;
  friction?: number;
  tag?: string;
  surface?: Surface;
  wet?: boolean;
}

/** Convex hull of world space points (flat x, y, z list): buckets, bags, bowls. One solid convex piece. */
export interface ConvexColliderDesc {
  shape: 'convex';
  /** World space points, flat [x0, y0, z0, x1, ...]. At least 4 non coplanar points. */
  points: number[];
  group?: GroupName;
  sensor?: boolean;
  friction?: number;
  tag?: string;
  surface?: Surface;
  wet?: boolean;
}

/** Triangle mesh of world space geometry (static only): umbrella canopy, anything hollow or concave. */
export interface TrimeshColliderDesc {
  shape: 'trimesh';
  /** World space vertices, flat [x0, y0, z0, ...]. */
  vertices: number[];
  /** Triangle indices into the vertex list. */
  indices: number[];
  group?: GroupName;
  sensor?: boolean;
  friction?: number;
  tag?: string;
  surface?: Surface;
  wet?: boolean;
}

export type ColliderDesc = BoxColliderDesc | CylinderColliderDesc | ConvexColliderDesc | TrimeshColliderDesc;

/** Box described by its min and max corners (handy for floors, steps and walls). */
export function boxFromBounds(min: [number, number, number], max: [number, number, number], extra: Partial<BoxColliderDesc> = {}): BoxColliderDesc {
  return {
    shape: 'box',
    pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    half: [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2],
    ...extra,
  };
}
