import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { SwingCord } from '../../../systems/swing';
import type { Surface } from '../../../systems/noise';

/**
 * Under the tracks (regions.json "gadoshita", P3-026): the west part of the lane under the elevated railway, from the west
 * arch (the link to the arcade's east exit) to the izakaya counter, and on to the east arch (shut: a painted shutter, the
 * konbini link's anchor kept). Every number of the layout, in meters, world space.
 *
 * x runs west to east (0 is the west end wall's inner face, 24 the east end wall's), z south to north (0 the south wall's
 * face, 6 the north wall's), y up. Yaw 0 faces +z (north, toward the stalls), HALF_PI faces +x (east, along the lane).
 *
 *   The lane: 24 x 6 m of wet asphalt between two brick viaduct walls, each a row of five segmental arches (the stalls
 *     live in the north wall's arches, the south wall's are shuttered). Over it the steel deck at 4.0 m on two plate
 *     girders: the south one on the south wall, the north one on a row of steel track pillars standing in front of the
 *     north wall's piers.
 *   North side, west to east: a shuttered arch (A1); the first track pillar (P1, route B's conduit); the yakitori stall in
 *     arch A2 (its counter, the charcoal grill on a stand in front of it, the charcoal box on the floor by P1); the lantern
 *     post and the beer crate stack (route A's stair); P2; the izakaya in arches A3 and A4 (its counter in the lane, the
 *     noren rod over the counter's front, the kitchen behind); a shuttered arch (A5).
 *   South side: shuttered arches; the drunk bench in front of B2 with two salarymen on it.
 *   Route B's steel girder (a light I-beam at 2.3 m) runs from a bracket seat on P1 to a bracket seat on P2 (deck A);
 *     the lantern cord hangs 0.6 m east of deck A over the 2 m gap to the izakaya counter.
 */

export const HALF_PI = Math.PI / 2;

/** The lane, its walls (each wall's body behind its face) and the steel deck's underside. */
export const GD = { x0: 0, x1: 24, z0: 0, z1: 6, wallT: 1.4, endT: 0.6, deck: 4.0, slab: 0.25 } as const;

/**
 * The side walls' segmental arches: five a side at the same x (3.6 m wide, springing at 2.4 m, 0.8 m rise: the crown at
 * 3.2 m), the piers between them 0.8 m wide. Each arch is a recess through the wall's whole 1.4 m to its back wall.
 */
export const ARCH = { w: 3.6, spring: 2.4, rise: 0.8, x: [2.4, 7.0, 11.4, 15.8, 20.2] } as const;
/** Arch centre x by name: north A1..A5, south B1..B5 (the same x). */
export const archX = (i: number): number => ARCH.x[i] as number;
/** Which arches are open (the stalls' recesses); the rest are shuttered. */
export const OPEN_NORTH = [1, 2, 3] as const;

/** The west end wall's arch (the way to the arcade), and the east end wall's (shut: the konbini side). */
export const END_ARCH = { z: 3.0, w: 2.4, spring: 2.2, rise: 0.7 } as const;

/** The steel deck's plate girders (bottom, top) and the cross girders between them. */
export const GIRDER_N = { z: 5.6, y0: 3.5, y1: 4.0, flange: 0.32 } as const;
export const GIRDER_S = { z: 0.35, y0: 3.5, y1: 4.0, flange: 0.32 } as const;
export const CROSS_X = [1.2, 3.6, 6.0, 8.4, 10.8, 13.2, 15.6, 18.0, 20.4, 22.8] as const;

/** Track pillars (steel box columns, 0.3 m square) under the north girder, in front of the north wall's piers. */
export const PILLAR = { half: 0.15, z: 5.6, top: GIRDER_N.y0 } as const;
export const PILLARS = [
  { id: 'p1', x: 4.7 },
  { id: 'p2', x: 9.2 },
  { id: 'p3', x: 13.6 },
  { id: 'p4', x: 18.0 },
  { id: 'p5', x: 22.4 },
] as const;
export const P1 = PILLARS[0];
export const P2 = PILLARS[1];

// ---- Route B: the conduit, the seats, the steel girder, the lantern cord -------------------------------------------------

/** The conduit up P1's west face (route B's pole): climbed on its west side to the seat's height, mantled onto the seat. */
export const CONDUIT = { x: P1.x - PILLAR.half - 0.026, z: PILLAR.z, r: 0.022, top: 2.3 } as const;
/** The bracket seats on P1 and P2 (steel plates on knee braces, in front of the pillars' south faces). P2's is deck A. */
export const SEAT_P1 = { x0: 4.0, x1: 5.2, z0: 4.98, z1: 5.42, top: 2.3, t: 0.05 } as const;
export const DECK_A = { x0: 8.7, x1: 9.8, z0: 4.98, z1: 5.42, top: 2.3, t: 0.05 } as const;
/** The steel girder between the seats (a light I-beam: a 6 cm top flange, the balance line, metal). */
export const GIRDER = { z: 5.2, x0: SEAT_P1.x1, x1: DECK_A.x0, top: 2.3, r: 0.03, web: 0.3, flange: 0.1 } as const;
/**
 * The lantern cord: hanging from a red lantern under a bracket off the north girder, 0.6 m east of deck A's end and 0.9 m
 * over its top (the move_course cord station's numbers: a release at the forward peak lands 1.2 to 2.0 m from the pivot on
 * a deck of the same height; the counter here is 1.35 m lower, so the flight carries on onto it).
 */
export const CORD = { pivot: [DECK_A.x1 + 0.6, DECK_A.top + 0.9, GIRDER.z] as Vec3Tuple, length: 0.6 } as const;

// ---- The izakaya ---------------------------------------------------------------------------------------------------------

/** The izakaya counter (in the lane in front of arches A3 and A4; the kitchen behind it, the customers' stools in front). */
export const COUNTER = { x0: 11.8, x1: 16.2, z0: 4.65, z1: 5.4, top: 0.95 } as const;
/** The gap route B swings over: deck A's east end to the counter's west end. */
export const SWING_GAP = COUNTER.x0 - DECK_A.x1;
/**
 * The noren rod (route A's second balance line, bamboo: wood) over the counter's front, resting on two posts' arms. The
 * noren hangs from it in four panels.
 */
export const ROD = { z: 4.85, x0: 11.6, x1: 15.4, y: 1.75, r: 0.015, posts: [12.0, 15.0] as const, postZ: 4.6, noren: 0.4 } as const;
export const STOOLS_Z = 4.25;
export const STOOLS_X = [12.4, 13.2, 14.0, 14.8, 15.6] as const;

// ---- Route A: the beer crate stair, the lantern post, the lantern wire ----------------------------------------------------

/**
 * Plastic beer crates (empty, upside down, a flattened carton on each column's top: the customers' seats) stacked into a
 * stair of five columns stepping north toward the lantern wire, two crates wide. Each column is 0.4 m deep, each crate
 * 0.31 m tall (higher than a Dobu-kai rat hops).
 */
export const CRATE = { w: 0.3, d: 0.4, h: 0.31, pad: 0.005 } as const;
export const STAIR = { x0: 8.1, x1: 8.7, z0: 3.0, cols: 5 } as const;
/** Column k (0..4): z range and top height (with its carton pad). */
export const stairCol = (k: number): { z0: number; z1: number; top: number } => ({ z0: STAIR.z0 + k * CRATE.d, z1: STAIR.z0 + (k + 1) * CRATE.d, top: (k + 1) * CRATE.h + CRATE.pad });
export const STAIR_TOP = stairCol(STAIR.cols - 1).top;
/** The lantern post (a wooden post west of the stair's top column; the wire is tied to it) and its lanterns. */
export const LANTERN_POST = { x: 7.96, z: ROD.z, half: 0.04, h: 2.25 } as const;
/**
 * The lantern wire (a rope, cloth): tied to the post at the top crate's height, lying over the top crate, then rising
 * 3.8 degrees east to the noren rod's west end. Red lanterns hang under it.
 */
export const WIRE = { r: 0.008, x0: LANTERN_POST.x + LANTERN_POST.half, xFlat: STAIR.x1 + 0.05, x1: ROD.x0, z: ROD.z } as const;
/** The wire's centre heights: its top 5 mm over the top crate's pad, its end's top level with the rod's top. */
export const WIRE_Y0 = STAIR_TOP + 0.005 - WIRE.r;
export const WIRE_Y1 = ROD.y + ROD.r - WIRE.r;

// ---- The yakitori stall, the grill, the charcoal box ----------------------------------------------------------------------

/** The yakitori stall's counter in arch A2's mouth, the charcoal grill on its stand in front of it, the charcoal box. */
export const YAKI_COUNTER = { x0: 5.4, x1: 7.8, z0: 5.0, z1: 5.5, top: 0.9 } as const;
export const GRILL = { x0: 6.4, x1: 7.6, z0: 4.6, z1: 4.88, top: 0.85, legs: 0.68 } as const;
export const CHARCOAL_BOX = { x0: 5.5, x1: 5.95, z0: 4.55, z1: 4.85, h: 0.27 } as const;
/**
 * P7-301: the sheet steel hood over the grill (its skirt's bottom `y0`, the canopy's top `y1`, the flue's top), hung from
 * the steel girder by two straps (route B's balance line runs over it at 2.3 m; nothing here rises past the girder's 2.0 m
 * underside), and the stall's own red lantern off its west corner.
 */
export const YAKI_HOOD = { x0: 6.3, x1: 7.7, z0: 4.47, z1: 4.98, y0: 1.5, skirt: 0.07, y1: 1.74, flue: 1.96 } as const;
export const YAKI_LANTERN = { x: 6.13, y: 1.17, z: 4.56, s: 0.75 } as const;
/** P7-301: the menu board standing on the counter's east end, facing the lane. */
export const YAKI_MENU = { x: 7.6, z: 5.035, w: 0.3, h: 0.4 } as const;
/** The grill's smoke: a plume over the coals and its drift toward the stair (route A's wire runs through it). */
export const SMOKE = [
  // The plume over the coals, and where it drifts east under the girder over the stair top and the wire's start.
  { id: 'yakitori_smoke', pos: [7.1, 1.4, 4.75] as Vec3Tuple, radii: [0.5, 0.72, 0.32] as Vec3Tuple },
  // P3-027: kept under the steel girder (its top at 1.99 m, its back at z 5.15): a haze crossing the girder drew over its face
  // as a pale box (the haze has no depth to stop at).
  { id: 'yakitori_smoke_drift', pos: [8.4, 1.72, 4.88] as Vec3Tuple, radii: [0.62, 0.27, 0.27] as Vec3Tuple },
] as const;

// ---- The drunk bench -------------------------------------------------------------------------------------------------------

export const BENCH = { x0: 5.6, x1: 7.4, z0: 0.05, z1: 0.45, seat: 0.45 } as const;
/** Where the two salarymen sit (the seat's spot on the floor, facing north across the lane). */
export const BENCH_SEATS = [
  { id: 'bench_seat_a', x: 6.05, z: 0.3 },
  { id: 'bench_seat_b', x: 6.95, z: 0.3 },
] as const;

// ---- Traversal data ---------------------------------------------------------------------------------------------------------

export const GADOSHITA_BALANCE: BalanceLine[] = [
  {
    id: 'lantern_wire',
    points: [
      [WIRE.x0, WIRE_Y0, WIRE.z],
      [WIRE.xFlat, WIRE_Y0, WIRE.z],
      [WIRE.x1, WIRE_Y1, WIRE.z],
    ],
    radius: WIRE.r,
    surface: 'cloth',
  },
  { id: 'noren_rod', points: [[ROD.x0, ROD.y, ROD.z], [ROD.x1, ROD.y, ROD.z]], radius: ROD.r, surface: 'wood' },
  { id: 'steel_girder', points: [[GIRDER.x0, GIRDER.top - GIRDER.r, GIRDER.z], [GIRDER.x1, GIRDER.top - GIRDER.r, GIRDER.z]], radius: GIRDER.r, surface: 'metal' },
];

export const GADOSHITA_POLES: ClimbPole[] = [
  {
    // Route B: the conduit up P1's west face, climbed on its west side (the pillar behind it), mantled south east onto P1's seat.
    id: 'pillar_conduit',
    kind: 'pipe',
    foot: [CONDUIT.x, 0, CONDUIT.z],
    top: [CONDUIT.x, CONDUIT.top, CONDUIT.z],
    radius: CONDUIT.r,
    arc: { mid: -HALF_PI, half: (70 * Math.PI) / 180 },
    exit: [4.35, SEAT_P1.top, 5.2],
  },
];

export const GADOSHITA_CORDS: SwingCord[] = [{ id: 'lantern_cord', pivot: CORD.pivot, length: CORD.length, surface: 'cloth', radius: 0.004, color: 0xb83a2a, glow: 0x3a0e08 }];

// ---- Anchors -------------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/** Every anchor regions.json lists for the lane, plus route helpers. Each stands on a floor or a top. */
export const GADOSHITA_ANCHORS: Record<string, Anchor> = {
  /** Just inside the west arch from the arcade, facing east along the lane (link shotengai.east_exit). */
  west_arch: A(0.45, 0, END_ARCH.z, HALF_PI, 0.2),
  /** On the floor in front of the yakitori grill, facing it (north). */
  yakitori_grill: A(7.0, 0, 4.15, 0, 0.25),
  /** On the floor in front of the charcoal box by P1, facing it. */
  charcoal_box: A(5.72, 0, 4.1, 0, 0.3),
  /** In front of the beer crate stair's first column, facing up it (north). */
  beer_crates: A((STAIR.x0 + STAIR.x1) / 2, 0, STAIR.z0 - 0.28, 0, 0.2),
  /** On the izakaya counter's east end (the delivery spot, M17), facing east. */
  izakaya_counter: A(15.8, COUNTER.top, 5.1, HALF_PI, 0.25),
  /** On the floor at the lantern post's foot (south of it, by the stair's fourth column), facing north. */
  lantern_post: A(LANTERN_POST.x - 0.05, 0, 4.35, 0, 0.3),
  /** On the floor in front of the drunk bench, facing it (south). */
  drunk_bench: A(6.5, 0, 0.95, Math.PI, 0.25),
  /** In front of the shuttered east arch (the konbini link), facing it. */
  east_arch: A(23.45, 0, END_ARCH.z, HALF_PI, 0.15),
  /** At the foot of P1's conduit (route B's start), facing it (east). */
  track_pillar: A(CONDUIT.x - 0.3, 0, CONDUIT.z, HALF_PI, 0.3),
  // Helpers (not in regions.json).
  start: A(0.45, 0, END_ARCH.z, HALF_PI, 0.2),
  /** Route A: on the stair's top column (on the wire's tie), facing east along the wire. */
  a_stair_top: A((STAIR.x0 + STAIR.x1) / 2, STAIR_TOP, WIRE.z, HALF_PI),
  /** Route B: on P1's seat (the mantle's end), at the girder's start, on deck A. */
  b_seat: A(4.35, SEAT_P1.top, 5.2, HALF_PI),
  b_girder: A(GIRDER.x0 - 0.1, SEAT_P1.top, GIRDER.z, HALF_PI),
  b_deck_a: A(DECK_A.x1 - 0.25, DECK_A.top, GIRDER.z, HALF_PI),
  /** P3-033 M17: the lane floor by the izakaya's beer crate seats, facing east (the fight checkpoint; the ambusher ahead). */
  m17_fight: A(7.3, 0, 2.1, HALF_PI, 0.2),
  /**
   * P3-033 M17: where the ambusher stands when he cuts Haru off: the lane in front of the izakaya's crate seats, on the edge of
   * the bench bulb's pool (the fight is fought where it can be seen), facing west.
   */
  m17_ambush: A(8.7, 0, 1.7, -HALF_PI),
};

/** Ids regions.json lists for the lane (the test checks they match). */
export const GADOSHITA_ANCHOR_IDS = ['west_arch', 'yakitori_grill', 'charcoal_box', 'beer_crates', 'izakaya_counter', 'lantern_post', 'drunk_bench', 'east_arch', 'track_pillar'] as const;

// ---- Traversal routes (GAME.md "Traversal routes in every region") -------------------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'double_jump' | 'drop' | 'pole' | 'mantle' | 'balance' | 'swing';

/**
 * One leg of a route: from a point to a point (feet), the move, the surface under the paws. The unit test checks every leg
 * against the built colliders and the reach rule (a jump rises 0.45 m at most, a double jump 0.72; anything higher than
 * 0.86 m over a flat floor only by a climb, a pole, a balance line or a swing; no jump gap over 2.1 m; no fall over 2.5 m).
 */
export interface RouteLeg {
  move: RouteMove;
  from: Vec3Tuple;
  to: Vec3Tuple;
  surface: Surface;
  note: string;
}

export interface Route {
  id: 'A' | 'B';
  name: string;
  kind: 'quiet' | 'loud';
  from: string;
  to: string;
  via: string[];
  legs: RouteLeg[];
}

const L = (move: RouteMove, from: Vec3Tuple, to: Vec3Tuple, surface: Surface, note: string): RouteLeg => ({ move, from, to, surface, note });
const SX = (STAIR.x0 + STAIR.x1) / 2;
const col = stairCol;

/**
 * A "crates, lantern wire and noren rod" (quiet, hidden in the grill smoke, slow): west_arch, along the lane to the beer
 * crates, five single jumps up the crate stair (carton pads), onto the lantern wire at the lantern post (a rope: cloth),
 * through the grill smoke east and up to the noren rod, along the rod over the counter's front (bamboo: wood), off its end
 * onto the izakaya counter's east end: izakaya_counter. Above every standing eye line from the wire on.
 *
 * B "pillar, girder and lantern cord" (fast, loud): west_arch, along the lane to the track pillar, up its conduit (pole),
 * onto P1's seat (mantle), a sprint along the steel girder (a balance line: metal, masked only in a train's window) to
 * deck A on P2, a jump into the lantern cord, pump it and let go at the forward peak over the 2 m gap, down onto the
 * counter: izakaya_counter.
 */
export const ROUTES: Record<'A' | 'B', Route> = {
  A: {
    id: 'A',
    name: 'crates, lantern wire and noren rod',
    kind: 'quiet',
    from: 'west_arch',
    to: 'izakaya_counter',
    via: ['beer_crates', 'lantern_post', 'yakitori_grill', 'izakaya_counter'],
    legs: [
      L('walk', [0.45, 0, END_ARCH.z], [SX, 0, STAIR.z0 - 0.28], 'concrete', 'east along the lane to the beer crates'),
      L('jump', [SX, 0, STAIR.z0 - 0.2], [SX, col(0).top, col(0).z0 + 0.2], 'cardboard', 'up onto the first crate'),
      L('jump', [SX, col(0).top, col(0).z0 + 0.25], [SX, col(1).top, col(1).z0 + 0.2], 'cardboard', 'up onto the second'),
      L('jump', [SX, col(1).top, col(1).z0 + 0.25], [SX, col(2).top, col(2).z0 + 0.2], 'cardboard', 'up onto the third'),
      L('jump', [SX, col(2).top, col(2).z0 + 0.25], [SX, col(3).top, col(3).z0 + 0.2], 'cardboard', 'up onto the fourth'),
      L('jump', [SX, col(3).top, col(3).z0 + 0.25], [SX, col(4).top, WIRE.z], 'cardboard', 'up onto the top crate, on the lantern wire by the lantern post'),
      L('balance', [SX, col(4).top, WIRE.z], [WIRE.x1 - 0.05, WIRE_Y1 + WIRE.r, WIRE.z], 'cloth', 'along the lantern wire east through the grill smoke and up to the noren rod'),
      L('balance', [ROD.x0 + 0.05, ROD.y + ROD.r, ROD.z], [ROD.x1 - 0.03, ROD.y + ROD.r, ROD.z], 'wood', 'along the noren rod over the counter front'),
      L('drop', [ROD.x1, ROD.y + ROD.r, ROD.z], [ROD.x1 + 0.15, COUNTER.top, ROD.z], 'wood', 'off the rod end onto the counter end'),
      L('sneak', [ROD.x1 + 0.15, COUNTER.top, ROD.z], [15.8, COUNTER.top, 5.1], 'wood', 'along the counter to izakaya_counter'),
    ],
  },
  B: {
    id: 'B',
    name: 'pillar, girder and lantern cord',
    kind: 'loud',
    from: 'west_arch',
    to: 'izakaya_counter',
    via: ['track_pillar', 'izakaya_counter'],
    legs: [
      L('walk', [0.45, 0, END_ARCH.z], [CONDUIT.x - 0.3, 0, CONDUIT.z], 'concrete', 'east along the lane to the track pillar'),
      L('pole', [CONDUIT.x - 0.055, 0, CONDUIT.z], [CONDUIT.x - 0.055, CONDUIT.top, CONDUIT.z], 'metal', 'up the conduit on the track pillar'),
      L('mantle', [CONDUIT.x - 0.055, CONDUIT.top, CONDUIT.z], [4.35, SEAT_P1.top, 5.2], 'metal', 'onto the seat on the pillar'),
      L('walk', [4.35, SEAT_P1.top, 5.2], [GIRDER.x0 - 0.05, SEAT_P1.top, GIRDER.z], 'metal', 'east along the seat past the pillar'),
      L('balance', [GIRDER.x0, GIRDER.top, GIRDER.z], [GIRDER.x1, GIRDER.top, GIRDER.z], 'metal', 'sprint along the steel girder'),
      L('walk', [DECK_A.x0 + 0.05, DECK_A.top, GIRDER.z], [DECK_A.x1 - 0.25, DECK_A.top, GIRDER.z], 'metal', 'onto deck A, the seat on the next pillar'),
      L('swing', [DECK_A.x1 - 0.25, DECK_A.top, GIRDER.z], [12.6, COUNTER.top, GIRDER.z], 'wood', 'jump into the lantern cord, pump, let go at the forward peak over the 2 m gap onto the counter'),
      L('walk', [12.6, COUNTER.top, GIRDER.z], [15.8, COUNTER.top, 5.1], 'wood', 'east along the counter to izakaya_counter'),
    ],
  },
};
