import type { Vec3Tuple } from '../../core/events';

/** Horizontal distance between two points (m). */
export const hypot2 = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
