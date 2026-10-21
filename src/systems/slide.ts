import type { Vec3Tuple } from '../core/events';
import type { Surface } from './noise';

/**
 * Slides (P2-064, TECH.md "Traversal", Slide): pipes, gutters and rails tilted 10 to 50 degrees that the rat rides down.
 * A slide is the polyline of the line its feet ride (world m, from the high end down: the top of a rail, the floor of a
 * gutter's channel along its middle), the inner width the feet may use (a gutter's channel; 0 on a rail), the surface it
 * sounds on and its kind. The region draws it and adds its colliders as usual (a gutter's floor and walls, a rail's bar).
 *
 * Pure geometry here: arc length, the point and downhill tangent at an arc length, the projection of a point onto the
 * slide, and the entry window (`findSlide`). The player's slide mode (src/actors/player/slide.ts) drives the rat down it.
 */
export type SlideKind = 'gutter' | 'rail';

export interface SlidePath {
  id: string;
  /** The line the feet ride, from the high end down (world m), at least two points, each segment 10 to 50 degrees down. */
  points: readonly Vec3Tuple[];
  /** The inner width of a gutter's channel (m); 0 on a rail (no lean). */
  width: number;
  surface: Surface;
  kind: SlideKind;
}

/**
 * Entry and riding geometry: the body's half width kept off a gutter's walls (`bodyHalf`, m at scale 1); the feet must be
 * within `side` m of a rail's line (or inside a gutter's usable width plus it); walking on, within `walk` m of the slide's
 * height; landing, from `below` m under to `above` m over it this step (or the next, by the step's fall); and at least
 * `endRoom` m before its low end.
 */
export const SLIDE_SENSE = { bodyHalf: 0.03, side: 0.04, walk: 0.04, above: 0.05, below: 0.01, endRoom: 0.15 } as const;

interface Cached {
  cum: number[];
  length: number;
}

const cache = new WeakMap<SlidePath, Cached>();

function lengths(p: SlidePath): Cached {
  let c = cache.get(p);
  if (c) return c;
  const cum = [0];
  let acc = 0;
  for (let i = 1; i < p.points.length; i++) {
    const a = p.points[i - 1] as Vec3Tuple;
    const b = p.points[i] as Vec3Tuple;
    acc += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    cum.push(acc);
  }
  c = { cum, length: acc };
  cache.set(p, c);
  return c;
}

/** Length of the slide along its line (m). */
export const slideLength = (p: SlidePath): number => lengths(p).length;

export interface SlidePoint {
  /** The point on the line (world m). */
  pos: Vec3Tuple;
  /** Unit downhill tangent (3D) and its horizontal unit direction [x, z]. */
  tangent: Vec3Tuple;
  dir: [number, number];
  /** Unit left of the horizontal direction [x, z] (the lean's way). */
  left: [number, number];
  /** Heading downhill (yaw: atan2(x, z)) and the slope under level (rad, + down). */
  heading: number;
  slope: number;
}

/** The point, the downhill tangent and the slope at arc length `s` (clamped to the slide). */
export function slideAt(p: SlidePath, s: number): SlidePoint {
  const { cum, length } = lengths(p);
  const ss = Math.max(0, Math.min(length, s));
  let i = 1;
  while (i < cum.length - 1 && (cum[i] as number) < ss) i++;
  const a = p.points[i - 1] as Vec3Tuple;
  const b = p.points[i] as Vec3Tuple;
  const seg = Math.max(1e-9, (cum[i] as number) - (cum[i - 1] as number));
  const t = (ss - (cum[i - 1] as number)) / seg;
  const tx = (b[0] - a[0]) / seg;
  const ty = (b[1] - a[1]) / seg;
  const tz = (b[2] - a[2]) / seg;
  const h = Math.hypot(tx, tz) || 1;
  const dir: [number, number] = [tx / h, tz / h];
  return {
    pos: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    tangent: [tx, ty, tz],
    dir,
    left: [dir[1], -dir[0]],
    heading: Math.atan2(tx, tz),
    slope: Math.atan2(-ty, h),
  };
}

/** Where the feet ride at arc length `s` and `side` m to the left of the line (a gutter's lean). */
export function slideFeet(p: SlidePath, s: number, side = 0): Vec3Tuple {
  const at = slideAt(p, s);
  return [at.pos[0] + at.left[0] * side, at.pos[1], at.pos[2] + at.left[1] * side];
}

/** How far the feet may lean off a slide's line (m): a gutter's channel less the body's half width; 0 on a rail. */
export const slideHalf = (p: SlidePath, scale = 1): number => (p.kind === 'rail' ? 0 : Math.max(0, p.width / 2 - SLIDE_SENSE.bodyHalf * scale));

export interface SlideProjection {
  /** Arc length of the nearest point (clamped to the slide). */
  s: number;
  /** True when the point lies over the slide's span (not past either end). */
  inside: boolean;
  /** Horizontal distance from the line (m), signed: + to the left of downhill. */
  side: number;
  /** The line's height there (m). */
  y: number;
}

/** The point on the slide nearest (x, z), measured on the level. */
export function projectSlide(p: SlidePath, x: number, z: number): SlideProjection {
  const { cum } = lengths(p);
  let best: SlideProjection | null = null;
  let bestD = Infinity;
  const n = p.points.length;
  for (let i = 1; i < n; i++) {
    const a = p.points[i - 1] as Vec3Tuple;
    const b = p.points[i] as Vec3Tuple;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const h2 = dx * dx + dz * dz;
    if (h2 < 1e-12) continue;
    const raw = ((x - a[0]) * dx + (z - a[2]) * dz) / h2;
    const t = Math.max(0, Math.min(1, raw));
    const hl = Math.sqrt(h2);
    const ux = dx / hl;
    const uz = dz / hl;
    const cx = a[0] + dx * t;
    const cz = a[2] + dz * t;
    // Left of (ux, uz) is (uz, -ux).
    const side = (x - cx) * uz - (z - cz) * ux;
    const along = raw < 0 ? -raw * hl : raw > 1 ? (raw - 1) * hl : 0;
    const d = Math.hypot(side, along);
    if (d < bestD) {
      bestD = d;
      const seg = (cum[i] as number) - (cum[i - 1] as number);
      best = { s: (cum[i - 1] as number) + t * seg, inside: (i > 1 || raw >= 0) && (i < n - 1 || raw <= 1) && along === 0, side, y: a[1] + (b[1] - a[1]) * t };
    }
  }
  return best ?? { s: 0, inside: false, side: Infinity, y: -Infinity };
}

export interface SlideHit {
  path: SlidePath;
  s: number;
  side: number;
  /** Feet height over the line (m, + above). */
  dy: number;
}

/**
 * The slide that catches the feet this step, or null. `walk`: standing on it (or stepping onto its high end) and moving
 * downhill (`along`, the speed or the stick along its downhill direction, m/s, over `minAlong`). `land`: falling onto it
 * (`vyStep` is this step's vertical move, m, negative falling) from within `above` m over it to `below` m under it. A rat
 * moving uphill on a gutter just walks up it.
 */
export function findSlide(
  paths: readonly SlidePath[],
  feet: Vec3Tuple,
  o: { kind: 'walk'; along: (dir: [number, number]) => number; minAlong?: number } | { kind: 'land'; vyStep: number; along?: (dir: [number, number]) => number },
  scale = 1,
): SlideHit | null {
  const S = SLIDE_SENSE;
  let best: SlideHit | null = null;
  for (const p of paths) {
    const pr = projectSlide(p, feet[0], feet[2]);
    if (!pr.inside || pr.s > slideLength(p) - S.endRoom) continue;
    if (Math.abs(pr.side) > slideHalf(p, scale) + S.side * scale) continue;
    const dy = feet[1] - pr.y;
    const at = slideAt(p, pr.s);
    if (o.kind === 'walk') {
      if (Math.abs(dy) > S.walk) continue;
      if (o.along(at.dir) < (o.minAlong ?? 0.05)) continue;
    } else {
      if (dy > S.above || dy < Math.min(-S.below, o.vyStep - S.below)) continue;
      // Landing on it moving clearly uphill (a jump up a gutter) does not start a slide: the rat lands and walks up.
      if (o.along && o.along(at.dir) < -0.3) continue;
    }
    if (!best || Math.abs(dy) < Math.abs(best.dy)) best = { path: p, s: pr.s, side: Math.max(-slideHalf(p, scale), Math.min(slideHalf(p, scale), pr.side)), dy };
  }
  return best;
}
