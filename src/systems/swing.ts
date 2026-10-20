import type { Vec3Tuple } from '../core/events';
import type { Surface } from './noise';

/**
 * Swing cords (P2-063, TECH.md "Traversal", Cord swing): a cord, rope or lantern string hanging from a pivot that the rat
 * grabs in the air, pumps and lets go of to fly across a gap. Plain data: a region lists them in `BuiltRegion.swingCords`,
 * and a gadget may make one at run time (the Thread-Line hook, P3-017: a pivot and a length set by the hook). The cord
 * has no collider (the rat swings through the air past it); `world/swingCordView.ts` draws it. The swing itself (the
 * pendulum, the pump, the release) is `actors/player/swing.ts`.
 */
export interface SwingCord {
  id: string;
  /** Where it hangs from (world m): the knot on the beam, the hook. */
  pivot: Vec3Tuple;
  /** Its length (m, 0.4 to 2.0). At rest it hangs straight down from the pivot. */
  length: number;
  /** What the grab and the creak sound on (a rope or string is `cloth`). */
  surface: Surface;
  /** Drawn radius (m), default `CORD_DRAW.radius`. */
  radius?: number;
  /** Drawn colour (hex), default a tan rope. */
  color?: number;
  /** Drawn glow (emissive hex, P3-017): a thin fishing line still reads against a dark wall. Default none. */
  glow?: number;
}

export const CORD_DRAW = { radius: 0.003, color: 0xb59a72 } as const;

/** The cord's resting line, top to bottom. */
export function cordEnd(c: SwingCord): Vec3Tuple {
  return [c.pivot[0], c.pivot[1] - c.length, c.pivot[2]];
}

export interface CordHit {
  cord: SwingCord;
  /** How far down the cord the closest point is (m from the pivot). */
  s: number;
  /** Distance from the sensing point to the cord's centre line (m). */
  dist: number;
}

/**
 * The closest cord any of `pts` touches: within `reach` m of its resting centre line (plus its radius), or null. `skip`
 * names a cord that may not be taken now (the one just let go of).
 */
export function senseCord(cords: readonly SwingCord[], pts: readonly Vec3Tuple[], reach: number, skip: string | null = null): CordHit | null {
  let best: CordHit | null = null;
  for (const c of cords) {
    if (c.id === skip) continue;
    const r = c.radius ?? CORD_DRAW.radius;
    for (const p of pts) {
      // The resting cord is vertical: the closest point is straight across at the point's height, clamped to the cord.
      const s = Math.min(c.length, Math.max(0, c.pivot[1] - p[1]));
      const y = c.pivot[1] - s;
      const dist = Math.hypot(p[0] - c.pivot[0], p[1] - y, p[2] - c.pivot[2]);
      if (dist > reach + r) continue;
      if (!best || dist < best.dist) best = { cord: c, s, dist };
    }
  }
  return best;
}
