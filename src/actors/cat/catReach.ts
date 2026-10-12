import type { Vec3Tuple } from '../../core/events';
import { CAT, leapAt, makeLeap } from './catBrain';

/**
 * What a cat on a ledge can see and reach (P2-023 attempt 2), pure. A cat on a crate looks down over the edge with its head
 * leant out, and a pounce is a leap through the air, so neither is a straight line from its feet: a line from the feet (or
 * from 0.18 m eyes over the middle of its body) to a rat on the floor in front of the crate is cut by the crate top's edge.
 *
 *   sight   the eye over the body, or the head leant toward the rat (`REACH.lean` ahead, at `REACH.leanHeight`); seen when
 *           either line is clear. The lean only counts when the line from the body to that head point is clear itself
 *           (never a head through a wall).
 *   leap    the leap's own arc, sampled at the cat's paws (`REACH.paws` over the feet path): clear, or clear with a higher arc
 *           (`REACH.lifts`). No clear arc, no pounce: a rat tucked against the crate's foot is under the cat's nose but safe.
 */
export type Occluder = (from: Vec3Tuple, to: Vec3Tuple) => boolean;

export const REACH = {
  /** Eye height over the feet with the head up (the archetype's eyeHeight). */
  eye: 0.18,
  /** The head leant toward what it looks at: this far ahead of the feet (m, horizontal) and this high. */
  lean: 0.3,
  leanHeight: 0.15,
  /** Body point the lean starts from (over the feet). */
  body: 0.12,
  /** The point on the rat the lines aim at (its centre). */
  ratAim: 0.04,
  /** The paws ride this far over the feet path of a leap (the cat's own legs must clear an edge, not only its feet). */
  paws: 0.03,
  /** Arc lifts tried in order (m added to the apex). */
  lifts: [0, 0.12] as readonly number[],
  /** Segments a leap arc is tested in. */
  segments: 8,
} as const;

const flatDir = (from: Vec3Tuple, to: Vec3Tuple): [number, number] => {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const d = Math.hypot(dx, dz);
  return d < 1e-6 ? [0, 0] : [dx / d, dz / d];
};

/** Where the head is when the cat at `feet` leans to look at `target` (its eye point, leant out). */
export function leanPoint(feet: Vec3Tuple, target: Vec3Tuple): Vec3Tuple {
  const [ux, uz] = flatDir(feet, target);
  const d = Math.hypot(target[0] - feet[0], target[2] - feet[2]);
  // Never lean past what it looks at.
  const k = Math.min(REACH.lean, Math.max(0, d - 0.05));
  return [feet[0] + ux * k, feet[1] + REACH.leanHeight, feet[2] + uz * k];
}

/** True when the cat at `feet` cannot see the point `to`: both the upright eye and the leant head are cut off. */
export function sightBlocked(feet: Vec3Tuple, to: Vec3Tuple, occluded: Occluder): boolean {
  const eye: Vec3Tuple = [feet[0], feet[1] + REACH.eye, feet[2]];
  if (!occluded(eye, to)) return false;
  const head = leanPoint(feet, to);
  const body: Vec3Tuple = [feet[0], feet[1] + REACH.body, feet[2]];
  if (occluded(body, head)) return true;
  return occluded(head, to);
}

/** True when nothing cuts the leap from `from` to `to` with `lift` added to its arc (sampled at the paws). */
export function arcClear(from: Vec3Tuple, to: Vec3Tuple, lift: number, occluded: Occluder): boolean {
  const leap = makeLeap(from, to, CAT.pounceRange, lift);
  let prev: Vec3Tuple = [from[0], from[1] + REACH.paws, from[2]];
  for (let i = 1; i <= REACH.segments; i++) {
    const p = leapAt(leap, (leap.time * i) / REACH.segments);
    const at: Vec3Tuple = [p[0], p[1] + REACH.paws + (i === REACH.segments ? REACH.ratAim - REACH.paws : 0), p[2]];
    if (occluded(prev, at)) return false;
    prev = at;
  }
  return true;
}

/** The first arc lift that gives a clear leap from `from` to `to`, or null when every arc is cut. */
export function leapLift(from: Vec3Tuple, to: Vec3Tuple, occluded: Occluder): number | null {
  for (const lift of REACH.lifts) if (arcClear(from, to, lift, occluded)) return lift;
  return null;
}

/** An axis aligned box occluder for tests and the debug overlay: segment against [min, max] (slab test). */
export function boxOccluder(boxes: ReadonlyArray<{ min: Vec3Tuple; max: Vec3Tuple }>): Occluder {
  return (a, b) => {
    for (const box of boxes) {
      let t0 = 0;
      let t1 = 1;
      let hit = true;
      for (let k = 0; k < 3 && hit; k++) {
        const d = (b[k] as number) - (a[k] as number);
        const lo = box.min[k] as number;
        const hi = box.max[k] as number;
        const o = a[k] as number;
        if (Math.abs(d) < 1e-9) {
          if (o < lo || o > hi) hit = false;
          continue;
        }
        let ta = (lo - o) / d;
        let tb = (hi - o) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) hit = false;
      }
      if (hit) return true;
    }
    return false;
  };
}
