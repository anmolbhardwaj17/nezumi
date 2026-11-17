import type { Vec3Tuple } from '../../../core/events';
import type { ShiroArena, ShiroPose, StrikeLine } from '../../../actors/boss/shiroArena';
import { AC_UNIT, BOLTS, CATWALK, FALL_LANE, FRAME, GALLERY, GAP, GUY_BLOCK, KUROSAWA_ANCHORS, LETTER_FALL, MAST, PARAPET, PLANT, ROOF, SIGN, TAIL_HOLD_SPOT, SKYLIGHT, SLICK, STAIR, TANK, TANK_LEGS, VENT, VENTS } from './layout';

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
  // P7-287: last, so the older blockers keep their order (the walk graph's way points).
  { id: 'ac_unit', x0: AC_UNIT.x0, z0: AC_UNIT.z0, x1: AC_UNIT.x1, z1: AC_UNIT.z1 },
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

/**
 * The first blocker a floor line from a to b hits with `pad` m each side, or null. The blockers named in `ignore` do not count; `extra` joins the
 * standing arena (P6-031: `LETTER_DOWN` once the letter is on the roof).
 */
export function firstBlock(a: Vec3Tuple, b: Vec3Tuple, pad = BODY_PAD, ignore: readonly string[] = [], extra: readonly Blocker[] = []): Blocker | null {
  const ax = a[0];
  const az = a[2];
  const dx = b[0] - ax;
  const dz = b[2] - az;
  let best: Blocker | null = null;
  let bestT = Infinity;
  for (const k of extra.length > 0 ? [...ARENA_BLOCKERS, ...extra] : ARENA_BLOCKERS) {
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

export const openLine = (a: Vec3Tuple, b: Vec3Tuple, pad = BODY_PAD, ignore: readonly string[] = [], extra: readonly Blocker[] = []): boolean => firstBlock(a, b, pad, ignore, extra) === null;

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

// ---- P6-031 what Shiro's brain asks: the walk round the roof (his cat nav here), a strike's line on any floor, his cover. ---------------------

/** The room a walk keeps from what stands on the floor (m), and at its ends when one of them is tucked against something. */
const WALK_PAD = 0.2;
const WALK_END_PAD = 0.06;
/** A pounce up onto the deck: at most this far off in plan (m). The 0.9 m climb shortens his 1.8 m leap. */
export const DECK_UP = 1.1;
/** 沢's bay of the catwalk has its rail: no pounce comes over it. */
const RAIL_Z = SIGN.sawa.z0 - 0.2;

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** The corners round each thing on the floor, the walk's way points. */
function wayPoints(extra: readonly Blocker[]): Vec3Tuple[] {
  const P = WALK_PAD + 0.08;
  const out: Vec3Tuple[] = [];
  for (const k of [...ARENA_BLOCKERS, ...extra]) {
    for (const [x, z] of [[k.x0 - P, k.z0 - P], [k.x1 + P, k.z0 - P], [k.x0 - P, k.z1 + P], [k.x1 + P, k.z1 + P]] as const) {
      const p: Vec3Tuple = [x, 0, z];
      if (x < ARENA_BOUNDS.x0 + 0.1 || x > ARENA_BOUNDS.x1 - 0.1 || z < ARENA_BOUNDS.z0 + 0.1 || z > ARENA_BOUNDS.z1 - 0.1) continue;
      if (firstBlock(p, p, WALK_PAD, [], extra)) continue;
      out.push(p);
    }
  }
  return out;
}

interface WalkGraph {
  pts: Vec3Tuple[];
  /** Per point, the points it sees and how far. */
  links: Array<Array<{ to: number; d: number }>>;
  extra: readonly Blocker[];
}

function buildGraph(extra: readonly Blocker[]): WalkGraph {
  const pts = wayPoints(extra);
  const links: WalkGraph['links'] = pts.map(() => []);
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i] as Vec3Tuple;
      const b = pts[j] as Vec3Tuple;
      if (!openLine(a, b, WALK_PAD, [], extra)) continue;
      const d = flat(a, b);
      (links[i] as Array<{ to: number; d: number }>).push({ to: j, d });
      (links[j] as Array<{ to: number; d: number }>).push({ to: i, d });
    }
  }
  return { pts, links, extra };
}

const graphs: { up: WalkGraph | null; down: WalkGraph | null } = { up: null, down: null };
const graphFor = (down: boolean): WalkGraph => (down ? (graphs.down ??= buildGraph([LETTER_DOWN])) : (graphs.up ??= buildGraph([])));

/** The way points a floor point sees: at the walk's room, or, tucked against something, at the end's. */
function seenFrom(p: Vec3Tuple, g: WalkGraph): Array<{ i: number; d: number }> {
  for (const pad of [WALK_PAD, WALK_END_PAD]) {
    const out: Array<{ i: number; d: number }> = [];
    g.pts.forEach((w, i) => {
      if (openLine(p, w, pad, [], g.extra)) out.push({ i, d: flat(p, w) });
    });
    if (out.length > 0) return out;
  }
  return [];
}

/**
 * The shortest floor walk from `from` to `to`, round the arena's blockers (his "cat nav" on the roof: he has no nav mesh, the arena is a dozen boxes). `to` is the last point. With
 * no way (a point inside a box): straight at it, the walk is his and he has no collider.
 */
export function roofRoute(from: Vec3Tuple, to: Vec3Tuple, down = false): Vec3Tuple[] {
  const g = graphFor(down);
  if (openLine(from, to, WALK_END_PAD, [], g.extra) && flat(from, to) < 0.5) return [[...to]];
  if (openLine(from, to, WALK_PAD, [], g.extra)) return [[...to]];
  const n = g.pts.length;
  const best = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  for (const s of seenFrom(from, g)) best[s.i] = s.d;
  const ends = new Map(seenFrom(to, g).map((s) => [s.i, s.d]));
  if (ends.size === 0) return [[...to]];
  let end = -1;
  let endD = Infinity;
  for (;;) {
    let u = -1;
    let ud = Infinity;
    for (let i = 0; i < n; i++) {
      if (!done[i] && (best[i] as number) < ud) {
        ud = best[i] as number;
        u = i;
      }
    }
    if (u < 0) break;
    done[u] = 1;
    const last = ends.get(u);
    if (last !== undefined && ud + last < endD) {
      endD = ud + last;
      end = u;
    }
    if (ud >= endD) break;
    for (const l of g.links[u] as Array<{ to: number; d: number }>) {
      if (ud + l.d < (best[l.to] as number)) {
        best[l.to] = ud + l.d;
        prev[l.to] = u;
      }
    }
  }
  if (end < 0) return [[...to]];
  const path: Vec3Tuple[] = [[...to]];
  for (let i = end; i >= 0; i = prev[i] as number) path.unshift([...(g.pts[i] as Vec3Tuple)]);
  return path;
}

const onDeck = (p: Vec3Tuple): boolean => roofFloor(p) === 'catwalk';
const onFloor = (p: Vec3Tuple): boolean => p[1] < 0.25 && p[1] > -0.2 && roofFloor(p) !== 'out';

/**
 * The strike from `a` at `b`: open when nothing stands in the way and he can get there. On the floor the steel a line ends in past `b` does not block it: that is the slam. A
 * post between him and the target blocks it: he sees it. Up onto the catwalk he leaps its legs from `DECK_UP` m at most, never over 沢's rail. Anything else over the floor (the
 * gallery, the collar, a wire) is out of his reach.
 */
export function strikeLine(a: Vec3Tuple, b: Vec3Tuple, extra: readonly Blocker[] = []): StrikeLine {
  if (onDeck(a) && onDeck(b)) return { open: true, post: null };
  if (onDeck(a) && onFloor(b)) return { open: openLine(a, b, BODY_PAD, ['catwalk_legs'], extra), post: null };
  // The frame stands behind the deck: a rat the wind pressed against it is no harder to reach from the roof's side.
  if (onFloor(a) && onDeck(b)) return { open: a[0] < CATWALK.x0 && b[2] < RAIL_Z && flat(a, b) <= DECK_UP && openLine(a, b, BODY_PAD, ['catwalk_legs', 'sign_frame'], extra), post: null };
  if (!onFloor(a) || !onFloor(b)) return { open: false, post: null };
  const p = postOn(a, b);
  if (!p) return { open: openLine(a, b, BODY_PAD, [], extra), post: null };
  const len = flat(a, b);
  const ux = (b[0] - a[0]) / (len || 1);
  const uz = (b[2] - a[2]) / (len || 1);
  const along = (p.x - a[0]) * ux + (p.z - a[2]) * uz;
  if (along < len - 0.05) return { open: false, post: null };
  return { open: openLine(a, b, BODY_PAD, [p.id], extra), post: p };
}

/** Behind the tank, under the gallery's edge, at both ends of the sign frame: where he waits (GAME.md). */
export const ROOF_COVER = [
  { id: 'tank_w', at: [12.6, 0, 2.2] as Vec3Tuple },
  { id: 'tank_n', at: [14.6, 0, 4.0] as Vec3Tuple },
  { id: 'pocket', at: ARENA_SPOTS.pocket },
  { id: 'frame_s', at: [15.5, 0, 4.3] as Vec3Tuple },
  { id: 'frame_w', at: [15.4, 0, 7.2] as Vec3Tuple },
  { id: 'frame_n', at: [15.4, 0, 12.6] as Vec3Tuple },
  { id: 'skylight_e', at: [10.7, 0, 7.3] as Vec3Tuple },
] as const;

const pose = (pos: Vec3Tuple, yaw: number): ShiroPose => ({ pos, yaw });

/** The phases' starts: each is a checkpoint (`BossHost`'s retry). */
export const ROOF_PHASE_START: Record<1 | 2 | 3, { shiro: ShiroPose; haru: ShiroPose }> = {
  1: { shiro: pose([13.9, 0, 13.0], -0.7), haru: pose([...pt('start')], Math.PI / 2) },
  2: { shiro: pose([...ARENA_SPOTS.pocket], -Math.PI / 2), haru: pose([11.0, 0, 5.2], Math.PI / 2) },
  3: { shiro: pose([...TAIL_HOLD_SPOT.shiro.pos], TAIL_HOLD_SPOT.shiro.yaw), haru: pose([...TAIL_HOLD_SPOT.haru.pos], TAIL_HOLD_SPOT.haru.yaw) },
};

/** The roof's hazards as the arena needs them. */
export interface RoofArenaHazards {
  readonly cut: number;
  readonly letter: string;
  boltsShut: boolean;
  angle(): number;
  stageDown(): void;
}

const SOLIDS: ReadonlyArray<{ id: string; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; r?: number }> = [
  // The stair housing is hollow to the shutter: its landing behind the open door is room, not a solid.
  { id: 'stair', x0: STAIR.x0, x1: STAIR.shutterX, y0: 0, y1: STAIR.h, z0: STAIR.z0, z1: STAIR.z1 },
  { id: 'stair_s', x0: STAIR.shutterX, x1: STAIR.x1, y0: 0, y1: STAIR.h, z0: STAIR.z0, z1: STAIR.z0 + STAIR.T },
  { id: 'stair_n', x0: STAIR.shutterX, x1: STAIR.x1, y0: 0, y1: STAIR.h, z0: STAIR.z1 - STAIR.T, z1: STAIR.z1 },
  { id: 'stair_e', x0: STAIR.x1 - STAIR.T, x1: STAIR.x1, y0: 0, y1: STAIR.h, z0: STAIR.z0, z1: STAIR.door.z0 },
  { id: 'stair_e', x0: STAIR.x1 - STAIR.T, x1: STAIR.x1, y0: 0, y1: STAIR.h, z0: STAIR.door.z1, z1: STAIR.z1 },
  { id: 'stair_lintel', x0: STAIR.x1 - STAIR.T, x1: STAIR.x1, y0: STAIR.door.h, y1: STAIR.h, z0: STAIR.door.z0, z1: STAIR.door.z1 },
  { id: 'skylight', x0: SKYLIGHT.x0, x1: SKYLIGHT.x1, y0: 0, y1: SKYLIGHT.top, z0: SKYLIGHT.z0, z1: SKYLIGHT.z1 },
  { id: 'plant', x0: PLANT.x0, x1: PLANT.x1, y0: 0, y1: PLANT.top, z0: PLANT.z0, z1: PLANT.z1 },
  { id: 'tank', x0: TANK.x - TANK.r, x1: TANK.x + TANK.r, y0: TANK.y0, y1: TANK.y0 + TANK.h + TANK.cap, z0: TANK.z - TANK.r, z1: TANK.z + TANK.r, r: TANK.r },
  { id: 'gallery', x0: GALLERY.x0, x1: GALLERY.x1, y0: GALLERY.top - GALLERY.t, y1: GALLERY.top, z0: GALLERY.z0, z1: GALLERY.z1 },
  { id: 'catwalk', x0: CATWALK.x0, x1: CATWALK.x1, y0: CATWALK.top - CATWALK.t, y1: CATWALK.top, z0: CATWALK.z0, z1: CATWALK.z1 },
  { id: 'sign_sawa', x0: SIGN.x, x1: SIGN.x + SIGN.t, y0: SIGN.y0, y1: SIGN.y0 + SIGN.h, z0: SIGN.sawa.z0, z1: SIGN.sawa.z1 },
  { id: 'sign_frame', x0: FRAME.x0, x1: FRAME.x1, y0: FRAME.beams[0], y1: FRAME.top, z0: FRAME.zs[0], z1: FRAME.zs[2] },
  { id: 'parapet_n', x0: ROOF.x0, x1: ROOF.x1, y0: 0, y1: PARAPET.h, z0: ROOF.z1 - PARAPET.t, z1: ROOF.z1 },
  { id: 'parapet_s', x0: ROOF.x0, x1: ROOF.x1, y0: 0, y1: PARAPET.h, z0: ROOF.z0, z1: ROOF.z0 + PARAPET.t },
  { id: 'parapet_w', x0: ROOF.x0, x1: ROOF.x0 + PARAPET.t, y0: 0, y1: PARAPET.h, z0: ROOF.z0, z1: ROOF.z1 },
  { id: 'parapet_e', x0: ROOF.x1 - PARAPET.t, x1: ROOF.x1, y0: 0, y1: PARAPET.h, z0: GAP.z1, z1: ROOF.z1 },
  ...VENTS.map((v) => ({ id: v.id, x0: v.x - VENT.r, x1: v.x + VENT.r, y0: 0, y1: VENT.top, z0: v.z - VENT.r, z1: v.z + VENT.r, r: VENT.r })),
];

/** P6-033: the drawn solid a point stands in (`pad` m round it), or null: a camera there sees through its skin. 黒 counts while it stands. */
export function roofSolidAt(p: Vec3Tuple, letterUp: boolean, pad = 0.02): string | null {
  const [x, y, z] = p;
  if (letterUp && x > SIGN.x - pad && x < SIGN.x + SIGN.t + pad && y > SIGN.y0 - pad && y < SIGN.y0 + SIGN.h + pad && z > SIGN.kuro.z0 - pad && z < SIGN.kuro.z1 + pad) return 'sign_kuro';
  for (const b of SOLIDS) {
    if (y < b.y0 - pad || y > b.y1 + pad) continue;
    if (b.r !== undefined) {
      if (Math.hypot(x - (b.x0 + b.x1) / 2, z - (b.z0 + b.z1) / 2) < b.r + pad) return b.id;
    } else if (x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad) return b.id;
  }
  return null;
}

/**
 * P6-033 what a player has to see of the fall at `angle` (rad from upright, toward the west): the middle of the letter's panel and the four corners of the lane on the floor. Not its
 * top: 5.3 m over the roof, no view from a rat's height holds it and the rat, and the lane is the way out.
 */
export function letterPoints(angle: number): Vec3Tuple[] {
  const L = LETTER_FALL;
  const x = L.hinge[0] - (Math.sin(angle) * L.reach) / 2;
  const y = L.hinge[1] + (Math.cos(angle) * L.reach) / 2;
  const z = (FALL_LANE.z0 + FALL_LANE.z1) / 2;
  return [
    [x, y, z],
    [FALL_LANE.x0, 0, FALL_LANE.z0],
    [FALL_LANE.x0, 0, FALL_LANE.z1],
    [FALL_LANE.x1, 0, FALL_LANE.z0],
    [FALL_LANE.x1, 0, FALL_LANE.z1],
  ];
}

/** The roof as Shiro's brain reads it (`actors/boss/shiroArena.ts`). */
export function roofArena(h: RoofArenaHazards): ShiroArena {
  const extra = (): readonly Blocker[] => (h.letter === 'down' ? [LETTER_DOWN] : []);
  return {
    phaseStart: (n) => ROOF_PHASE_START[n],
    tetsu: ARENA_SPOTS.tetsu,
    tetsuStands: [[12.3, 0, 13.3], [13.5, 0, 13.9], [13.9, 0, 15.1], [13.1, 0, 12.9]],
    cover: ROOF_COVER,
    pocket: ARENA_SPOTS.pocket,
    standable: (p) => onDeck(p) || (onFloor(p) && firstBlock(p, p, 0.14, [], extra()) === null && clampToRoof(p, 0.12)[0] === p[0] && clampToRoof(p, 0.12)[2] === p[2]),
    strikeLine: (a: Vec3Tuple, b: Vec3Tuple): StrikeLine => strikeLine(a, b, extra()),
    route: (from, to) => roofRoute(from, to, h.letter === 'down'),
    clamp: clampToRoof,
    onDeck,
    offDeck: (from, to) => {
      // Off the deck's west side, the way he is going: past its legs, over open floor.
      const z = Math.max(CATWALK.z0 + 0.2, Math.min(CATWALK.z1 - 0.2, from[2] + Math.sign(to[2] - from[2]) * 0.5));
      return [CATWALK.x0 - 0.45, 0, z];
    },
    onSlide: (p) => slideEdge(p) !== null,
    cut: () => h.cut,
    letterDown: () => h.letter === 'down',
    boltsOpen: (on) => {
      h.boltsShut = !on;
    },
    camAvoid: { x0: SIGN.x - 0.1, x1: ROOF.x1 + 6, z0: SIGN.kuro.z0 - 1.2, z1: SIGN.sawa.z1 + 1.2 },
    solidAt: (p) => roofSolidAt(p, h.letter === 'up' || h.letter === 'creak'),
    letterFrame: () => (h.letter === 'creak' || h.letter === 'fall' ? letterPoints(h.angle()) : null),
    stageDown: () => h.stageDown(),
  };
}
