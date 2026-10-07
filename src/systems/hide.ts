import type { Vec3Tuple } from '../core/events';

/**
 * A place the rat can hide: under cloth, in a bag, behind cans, under a bench. Data only for now (P1-007 places them in
 * the den); the hide verb that uses it (enter, stay unseen, searched by guards) is a P2 system.
 */
export type HideKind = 'cloth' | 'bag' | 'cans' | 'paper' | 'under';

export interface HideSpot {
  id: string;
  kind: HideKind;
  /** Centre of the hiding place on the floor (feet height). */
  pos: Vec3Tuple;
  /** Radius (m) around `pos` where the rat counts as inside it. */
  radius: number;
}

/** The hide spot whose circle contains `feet` (horizontal distance, height within 0.15 m), nearest centre first. */
export function hideSpotAt(spots: readonly HideSpot[], feet: Vec3Tuple): HideSpot | null {
  let best: HideSpot | null = null;
  let bestD = Infinity;
  for (const s of spots) {
    const d = Math.hypot(s.pos[0] - feet[0], s.pos[2] - feet[2]);
    if (d > s.radius || Math.abs(s.pos[1] - feet[1]) > 0.15) continue;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
