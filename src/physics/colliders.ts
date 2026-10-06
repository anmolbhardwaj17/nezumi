import type { Surface } from '../systems/noise';
import type { GroupName } from './groups';

/** Static collider description a region hands the physics world. Meters, world space. */
export interface BoxColliderDesc {
  shape: 'box';
  /** Centre of the box. */
  pos: [number, number, number];
  /** Half extents. */
  half: [number, number, number];
  /** Rotation about Y in radians (default 0). */
  yaw?: number;
  group?: GroupName;
  sensor?: boolean;
  friction?: number;
  /** Free-form name for debugging and tests. Colliders sharing a tag can be removed together (a gate that drops). */
  tag?: string;
  /** What the top of it is made of, for footstep noise. Default concrete. */
  surface?: Surface;
}

export interface CylinderColliderDesc {
  shape: 'cylinder';
  /** Centre of the cylinder. */
  pos: [number, number, number];
  halfHeight: number;
  radius: number;
  group?: GroupName;
  sensor?: boolean;
  friction?: number;
  tag?: string;
  surface?: Surface;
}

export type ColliderDesc = BoxColliderDesc | CylinderColliderDesc;

/** Box described by its min and max corners (handy for floors, steps and walls). */
export function boxFromBounds(min: [number, number, number], max: [number, number, number], extra: Partial<BoxColliderDesc> = {}): BoxColliderDesc {
  return {
    shape: 'box',
    pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    half: [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2],
    ...extra,
  };
}
