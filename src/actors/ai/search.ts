import type { Vec3Tuple } from '../../core/events';
import { hypot2 } from './math';

/**
 * Where a guard looks after he loses the rat (pure): the 2 or 3 spots nearest the last known position. Hide spots count
 * as nearer than they are (a rat that disappears near a hiding place is probably in it), corners as they are. Spots
 * that crowd an already chosen one are dropped, and spots the guard cannot walk to are not offered.
 */
export interface SearchCandidate {
  pos: Vec3Tuple;
  kind: 'hide' | 'corner';
  id?: string;
}

export const SEARCH = {
  /** Most spots visited (a search lasts about 10 s, so 3 is what fits). */
  max: 3,
  /** Fewest spots when there are that many candidates, however far. */
  min: 2,
  /** Spots farther than this from the last known position are only taken to reach `min` (m). */
  radius: 6,
  /** A hide spot ranks this much nearer than its distance (m). */
  hideBonus: 1.2,
  /** Chosen spots keep at least this far apart (m). */
  spacing: 0.9,
} as const;

/**
 * Picks the spots to search. `reachable` says whether the guard can stand at (near) a spot, e.g. a navmesh path exists
 * (a hide spot in a closed pocket is skipped). Order: the best ranked first, which is where he lost the rat.
 */
export function chooseSearchSpots(lastKnown: Vec3Tuple, candidates: readonly SearchCandidate[], reachable: (c: SearchCandidate) => boolean = () => true): SearchCandidate[] {
  const ranked = candidates
    .map((c) => ({ c, d: hypot2(c.pos, lastKnown) }))
    .map((r) => ({ ...r, score: r.d - (r.c.kind === 'hide' ? SEARCH.hideBonus : 0) }))
    .sort((a, b) => a.score - b.score || a.d - b.d);
  const out: SearchCandidate[] = [];
  for (const r of ranked) {
    if (out.length >= SEARCH.max) break;
    if (r.d > SEARCH.radius && out.length >= SEARCH.min) break;
    if (out.some((o) => hypot2(o.pos, r.c.pos) < SEARCH.spacing)) continue;
    if (!reachable(r.c)) continue;
    out.push(r.c);
  }
  return out;
}

/** Four corner points of a floor's bounding box, pulled in by `inset` (the room corners a guard checks). */
export function cornersOf(min: Vec3Tuple, max: Vec3Tuple, inset = 0.5): SearchCandidate[] {
  const y = min[1];
  return [
    { pos: [min[0] + inset, y, min[2] + inset], kind: 'corner', id: 'corner_sw' },
    { pos: [max[0] - inset, y, min[2] + inset], kind: 'corner', id: 'corner_se' },
    { pos: [max[0] - inset, y, max[2] - inset], kind: 'corner', id: 'corner_ne' },
    { pos: [min[0] + inset, y, max[2] - inset], kind: 'corner', id: 'corner_nw' },
  ];
}
