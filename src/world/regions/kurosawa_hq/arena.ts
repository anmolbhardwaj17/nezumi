import type { Vec3Tuple } from '../../../core/events';
import { BOLTS, CATWALK, FALL_LANE, GALLERY, GAP, GUY_BLOCK, KUROSAWA_ANCHORS, LETTER_FALL, MAST, PARAPET, PLANT, ROOF, SIGN, TAIL_HOLD_SPOT, SKYLIGHT, SLICK, STAIR, TANK, TANK_LEGS, VENT, VENTS } from './layout';

/**
 * The roof as Shiro's fight sees it (P6-027; `shiroBrain` and the arena hazards read it): where a point stands, the arena's bounds, the things
 * a straight pounce hits, and the open lines between the tank, the antenna and Tetsu's corner. Pure data and queries, no three, no physics.
 *
 * A pounce is a straight line on the floor, so `openLine` is the question the fight asks: the line from a to b with `pad` m of body either
 * side touches nothing that stands on the floor. The slam targets (the tank's legs, the mast) are posts: `postOn` says whether a line ends in
 * one.
 */

export type RoofFloor = 'roof' | 'slick' | 'lane' | 'catwalk' | 'gallery' | 'out';

/** What stands on the floor, as boxes in plan (x0, z0, x1, z1) with the id a test or a brain log reads. */
export interface Blocker {
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** A slam target: a thing a pounce ends in, its radius in plan. */
export interface Post {
  id: string;
  x: number;
  z: number;
  r: number;
}

const INSIDE = PARAPET.t;
/** Inside the parapet (m). */
export const ARENA_BOUNDS = { x0: ROOF.x0 + INSIDE, x1: ROOF.x1 - INSIDE, z0: ROOF.z0 + INSIDE, z1: ROOF.z1 - INSIDE } as const;

/** A cat's half width when it pounces (m): the room a line needs each side. */
export const BODY_PAD = 0.22;

export const SLAM_POSTS: readonly Post[] = [
  ...TANK_LEGS.map((l): Post => ({ id: l.id, x: l.x, z: l.z, r: TANK.legT / 2 })),
  { id: 'mast', x: MAST.x, z: MAST.z, r: MAST.r },
];

const post = (id: string, x: number, z: number, r: number): Blocker => ({ id, x0: x - r, z0: z - r, x1: x + r, z1: z + r });

/** Everything that stops a body on the floor. The catwalk and the gallery stand on legs: only the legs block (`catwalk_legs` as a row). */
export const ARENA_BLOCKERS: readonly Blocker[] = [
  { id: 'stair', x0: STAIR.x0, z0: STAIR.z0, x1: STAIR.x1, z1: STAIR.z1 },
  { id: 'skylight', x0: SKYLIGHT.x0, z0: SKYLIGHT.z0, x1: SKYLIGHT.x1, z1: SKYLIGHT.z1 },
  { id: 'plant', x0: PLANT.x0, z0: PLANT.z0, x1: PLANT.x1, z1: PLANT.z1 },
  { id: 'guy_block', x0: GUY_BLOCK.x0, z0: GUY_BLOCK.z0, x1: GUY_BLOCK.x1, z1: GUY_BLOCK.z1 },
  { id: 'catwalk_legs', x0: CATWALK.x0 - 0.03, z0: CATWALK.z0, x1: CATWALK.x1 + 0.03, z1: CATWALK.z1 },
  { id: 'sign_frame', x0: SIGN.x, z0: SIGN.kuro.z0 - 0.2, x1: 18.0, z1: SIGN.sawa.z1 + 0.2 },
  ...VENTS.map((v) => post(v.id, v.x, v.z, VENT.r)),
  ...SLAM_POSTS.map((p) => post(p.id, p.x, p.z, p.r)),
];

const pt = (id: string): Vec3Tuple => KUROSAWA_ANCHORS[id]?.pos as Vec3Tuple;

/** Open floor before each landmark: the ends of the fight's lines. */
export const ARENA_SPOTS = {
  /** West of the tank's legs: a pounce from here east ends in a leg. */
  tank: [12.6, 0, 2.2] as Vec3Tuple,
  /** South west of the mast: a pounce along the line ends in it. */
  antenna: [14.2, 0, 13.1] as Vec3Tuple,
  tetsu: pt('tetsu_corner'),
  /** The middle of the roof. */
  centre: pt('roof_mid'),
  /** Shiro's pocket behind the tank, on the slick's near edge. */
  pocket: [17.6, 0, 2.2] as Vec3Tuple,
} as const;

/** The lines the fight runs on (tests hold them open). */
export const OPEN_LINES: ReadonlyArray<readonly [keyof typeof ARENA_SPOTS, keyof typeof ARENA_SPOTS]> = [
  ['tank', 'antenna'],
  ['antenna', 'tetsu'],
  ['tank', 'tetsu'],
  ['centre', 'tank'],
  ['centre', 'antenna'],
  ['centre', 'tetsu'],
];

const inBox = (x: number, z: number, b: { x0: number; x1: number; z0: number; z1: number }, pad = 0): boolean => x >= b.x0 - pad && x <= b.x1 + pad && z >= b.z0 - pad && z <= b.z1 + pad;

/** Where a point stands. Height decides between the floor and the two decks over it. */
export function roofFloor(p: Vec3Tuple): RoofFloor {
  const [x, y, z] = p;
  if (y > GALLERY.top - 0.15 && inBox(x, z, GALLERY)) return 'gallery';
  if (y > CATWALK.top - 0.15 && inBox(x, z, CATWALK)) return 'catwalk';
  if (y < -0.2 || !inBox(x, z, { x0: ROOF.x0, x1: ROOF.x1, z0: ROOF.z0, z1: ROOF.z1 })) return 'out';
  if (inBox(x, z, SLICK)) return 'slick';
  if (inBox(x, z, FALL_LANE)) return 'lane';
  return 'roof';
}

/** The point moved inside the parapet, `room` m clear of it. */
export function clampToRoof(p: Vec3Tuple, room = 0): Vec3Tuple {
  const B = ARENA_BOUNDS;
  return [Math.max(B.x0 + room, Math.min(B.x1 - room, p[0])), p[1], Math.max(B.z0 + room, Math.min(B.z1 - room, p[2]))];
}

/** The first blocker a floor line from a to b hits with `pad` m each side, or null. The blockers named in `ignore` do not count. */
export function firstBlock(a: Vec3Tuple, b: Vec3Tuple, pad = BODY_PAD, ignore: readonly string[] = []): Blocker | null {
  const ax = a[0];
  const az = a[2];
  const dx = b[0] - ax;
  const dz = b[2] - az;
  let best: Blocker | null = null;
  let bestT = Infinity;
  for (const k of ARENA_BLOCKERS) {
    if (ignore.includes(k.id)) continue;
    // A slab test against the box grown by the pad.
    let t0 = 0;
    let t1 = 1;
    let hit = true;
    for (const [o, d, lo, hi] of [[ax, dx, k.x0 - pad, k.x1 + pad], [az, dz, k.z0 - pad, k.z1 + pad]] as const) {
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) hit = false;
        continue;
      }
      const u = (lo - o) / d;
      const v = (hi - o) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (hit && t0 <= t1 && t0 < bestT) {
      best = k;
      bestT = t0;
    }
  }
  return best;
}

export const openLine = (a: Vec3Tuple, b: Vec3Tuple, pad = BODY_PAD, ignore: readonly string[] = []): boolean => firstBlock(a, b, pad, ignore) === null;

/** The slam target a floor line from a through b ends in within `reach` m of b (a pounce's overshoot), or null. */
export function postOn(a: Vec3Tuple, b: Vec3Tuple, reach = 0.5): Post | null {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return null;
  const ux = dx / len;
  const uz = dz / len;
  let best: Post | null = null;
  let bestD = Infinity;
  for (const p of SLAM_POSTS) {
    const along = (p.x - a[0]) * ux + (p.z - a[2]) * uz;
    const off = Math.abs((p.x - a[0]) * uz - (p.z - a[2]) * ux);
    if (along < 0 || along > len + reach || off > p.r + BODY_PAD) continue;
    if (along < bestD) {
      best = p;
      bestD = along;
    }
  }
  return best;
}

/** Whether a point is on the gap's line of the slick: past here a sliding body goes over the lip onto the frame. */
export const atGap = (p: Vec3Tuple): boolean => p[0] >= ROOF.x1 - PARAPET.t && p[2] >= GAP.z0 && p[2] <= GAP.z1;

/** The bolts' spots on the catwalk (a rat stands here to gnaw). */
export const BOLT_STANDS: readonly Vec3Tuple[] = BOLTS.map((b) => [b.x - 0.3, CATWALK.top, b.z]);

/**
 * P6-029: inside the letter's fall: the drawn lane, floor to the sign's foot. A rat on the roof, on the catwalk's bay or in the air over them;
 * the decks outside the lane in plan are outside it (the lane is a box in plan), and so is anything well over the hinge.
 */
export const inFallLane = (p: Vec3Tuple): boolean => p[1] <= SIGN.y0 + 0.4 && p[1] >= -0.2 && inBox(p[0], p[2], FALL_LANE);

/** P6-029: the fallen letter as a floor blocker (a brain passes it once the letter is down: `firstBlock` keeps the standing arena). */
export const LETTER_DOWN: Blocker = { id: 'letter_down', x0: LETTER_FALL.tipX, z0: SIGN.kuro.z0 - LETTER_FALL.edge, x1: SIGN.x, z1: SIGN.kuro.z1 + LETTER_FALL.edge };

/** P6-029: where Shiro slides from when the letter's shake comes: the slick and the pocket before it, behind the tank. */
export const SLIDE_ZONE = { x0: 17.2, x1: ROOF.x1, z0: SLICK.z0, z1: SLICK.z1 } as const;

/** The point on the gap's lip a sliding body goes over from `p`, or null when `p` is not on the slide. */
export function slideEdge(p: Vec3Tuple): Vec3Tuple | null {
  if (p[1] < -0.2 || p[1] > 0.3 || !inBox(p[0], p[2], SLIDE_ZONE)) return null;
  // P6-030: always the one spot: the frame's strut stands in the middle of the gap, and he must hang clear of it.
  return [TAIL_HOLD_SPOT.edge[0], TAIL_HOLD_SPOT.edge[1], TAIL_HOLD_SPOT.edge[2]];
}
