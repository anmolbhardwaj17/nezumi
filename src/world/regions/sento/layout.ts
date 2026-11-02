import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { Climbable } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { SlidePath } from '../../../systems/slide';
import type { SmokeVolume } from '../../../systems/hazards';
import type { FlowZone } from '../../../systems/water';
import type { Surface } from '../../../systems/noise';
import { floorRects, type CatNavSpec } from '../../nav/catNav';

/**
 * Matsu-no-yu, the old public bathhouse (regions.json "sento", P4-024), night. Every number of the layout, meters, world space.
 *
 * x runs west to east, z south to north, y up (y 0 is the floors). Yaw 0 faces +z (north), HALF_PI faces +x (east). A rat
 * facing east has its left at -z.
 *
 *   The entrance (x 0 to 2.8, z 0 to 5): concrete, the glass front door in the south wall, the wooden shoe lockers (getabako)
 *     along the west wall. A noren doorway in its east wall leads into the changing room.
 *   The changing room (x 2.95 to 11, z 0 to 5): wooden boards. The attendant's high desk (bandai) by the doorway; the locker
 *     unit (24 wooden lockers, two tiers of twelve) along the south wall with a bath towel hung on a rail down its west end;
 *     the bench in the middle (a bather dozes on it); the massage chair by the glass wall; the basket shelf and the drinks
 *     cooler on the east wall. A hot water pipe comes up the south wall past the lockers' east end and runs east along it at
 *     the lockers' top, through the wall into the boiler room.
 *   The bath hall (x 0 to 11, z 5 to 12, the frosted glass wall at z 5 with its open door): wet tiles. Wash stations along
 *     the west wall and on both sides of a tiled island; stools and buckets; the bath along the north wall (a south rim
 *     0.5 m high, a submerged seat step, a tiled divider), the Fuji mural over it. East of the bath the drain channel runs
 *     east down at 25 degrees under a grate and under the east wall into the boiler room's sump.
 *   The boiler room (x 11.2 to 15): concrete. The iron boiler against the south wall (the pipe ends on its top), firewood
 *     stacked as a stair north of it, the sump pit in the north (steps down its south side, the drain chute coming in from
 *     the west, the outflow pipe to the storm drains in its east wall).
 */

export const HALF_PI = Math.PI / 2;

/** The building's outer walls (inside faces) and the ceilings over each room. */
export const ROOM = { x0: 0, x1: 15, z0: 0, z1: 12, wall: 0.2 } as const;
export const CEIL = { entrance: 3.0, changing: 3.0, bath: 4.6, boiler: 3.4 } as const;

/** The entrance's east wall (to the changing room) with its noren doorway. */
export const W_ENTRY = { x0: 2.8, x1: 2.95, z0: 0, z1: 5.0, door: [1.6, 2.8] as const } as const;
/** The wall between the changing room (south) and the bath hall (north): frosted glass over a tiled base, its door open. */
export const PARTITION = { z0: 5.0, z1: 5.2, glassX0: 2.95, x1: 11.0, door: [6.4, 7.6] as const, base: 0.9, glassTop: 2.2 } as const;
/** The east wall between the changing room and bath hall (west) and the boiler room (east). */
export const W_EAST = { x0: 11.0, x1: 11.2 } as const;

export const ENTRANCE = { x0: 0, x1: 2.8, z0: 0, z1: 5.0 } as const;
/** The glass front door in the south wall (closed; the back alley link of regions.json goes out here). */
export const FRONT_DOOR = { x0: 0.7, x1: 2.3, h: 2.0 } as const;
/** The shoe lockers (getabako) on the entrance's west wall: `cols` cubbies of `cell` along z, `rows` high, each with a wooden key board. */
export const GETABAKO = { x0: 0, x1: 0.38, z0: 0.55, z1: 4.45, base: 0.06, rows: 6, cols: 13, cellH: 0.25 } as const;

export const CHANGING = { x0: 2.95, x1: 11.0, z0: 0, z1: 5.0 } as const;

/**
 * The locker unit along the changing room's south wall: 12 columns `w` wide from `x0`, two tiers (the bottom one's inside
 * from `bottom` to `mid[0]`, the top one's from `mid[1]` to `top - board`), doors on the north face (z1). Locker numbers run by
 * column, top then bottom: column k holds 2k + 1 over 2k + 2, so locker 12 is the bottom of column 5.
 */
export const LOCKERS = { x0: 4.0, cols: 12, w: 0.4, z0: 0, z1: 0.5, door: 0.02, side: 0.02, back: 0.02, bottom: 0.02, mid: [0.88, 0.9] as const, top: 1.8, board: 0.02 } as const;
export const LOCKERS_X1 = LOCKERS.x0 + LOCKERS.cols * LOCKERS.w;
export const lockerCol = (n: number): number => Math.floor((n - 1) / 2);
export const lockerIsTop = (n: number): boolean => n % 2 === 1;
/** Mori's locker (12): its column's x range and the inside of the box. */
export const LOCKER_12 = { x0: LOCKERS.x0 + lockerCol(12) * LOCKERS.w, x1: LOCKERS.x0 + (lockerCol(12) + 1) * LOCKERS.w } as const;
export const L12_IN = { x0: LOCKER_12.x0 + LOCKERS.side, x1: LOCKER_12.x1 - LOCKERS.side, z0: LOCKERS.z0 + LOCKERS.back, z1: LOCKERS.z1 - LOCKERS.door, y0: LOCKERS.bottom, y1: LOCKERS.mid[0] } as const;
export const L12_X = (LOCKER_12.x0 + LOCKER_12.x1) / 2;
/** Locker 12's ventilation slit at the foot of its door: its louvres are gone, a 9 cm slot the rat squeezes through. */
export const SLIT = { x0: L12_X - 0.1, x1: L12_X + 0.1, y0: LOCKERS.bottom, y1: LOCKERS.bottom + 0.09 } as const;

/** The bath towel over the towel rail on the locker unit's west end (route A's climb, its face looking west). */
export const TOWEL = { x: LOCKERS.x0, z0: 0.07, z1: 0.43, railY: 1.73, hem: 0.05, t: 0.012 } as const;

/** The changing room's bench (a bather dozes on it), the massage chair, the bandai, the basket shelf, the drinks cooler. */
export const BENCH = { x0: 5.0, x1: 6.6, z0: 2.55, z1: 2.95, seat: 0.42 } as const;
export const MASSAGE = { x0: 9.0, x1: 9.8, z0: 3.95, z1: 4.8, seat: 0.45, back: 1.2 } as const;
export const BANDAI = { x0: 2.95, x1: 3.75, z0: 3.5, z1: 4.6, h: 1.1 } as const;
export const BASKET_SHELF = { x0: 10.55, x1: 11.0, z0: 0.65, z1: 3.05, boards: [0.06, 0.42, 0.8] as const, top: 1.2 } as const;
export const COOLER = { x0: 10.42, x1: 11.0, z0: 3.45, z1: 4.3, h: 1.65 } as const;

// ---- The bath hall ------------------------------------------------------------------------------------------------------

export const HALL = { x0: 0, x1: 11.0, z0: 5.0, z1: 12 } as const;
/** A slatted wooden duckboard just inside the glass door (dry: the changing room's wet line). */
export const DUCKBOARD = { x0: 6.3, x1: 7.7, z0: 5.2, z1: 5.8, top: 0.015 } as const;
/** Wash stations on the west wall: a tiled shelf, a pair of taps, a mirror, a shower. */
export const WALL_STATIONS = { x0: 0, x1: 0.4, shelf: 0.5, zs: [5.9, 6.8, 7.7, 8.6, 9.5, 10.4, 11.3] as const } as const;
/** The tiled island of wash stations (back to back) in the middle of the hall. */
export const ISLAND = { x0: 2.4, x1: 7.6, z0: 7.0, z1: 7.4, h: 1.45, shelf: 0.5, out: 0.12, xs: [2.9, 3.8, 4.7, 5.6, 6.5] as const } as const;
/**
 * The bath: its rims (0.3 m of tile, top 0.5 m) on the west, south and east, the north wall behind it; the floor inside at
 * -0.25, a submerged seat step along the south rim inside, a tiled divider into two baths, the water at 0.44.
 */
export const BATH = { x0: 1.6, x1: 9.2, z0: 9.7, z1: 12.0, rim: 0.3, top: 0.5, floor: -0.25, water: 0.44, step: { z1: 10.35, top: 0.0 }, divider: { x0: 5.8, x1: 5.95 } } as const;
export const BATH_IN = { x0: BATH.x0 + BATH.rim, x1: BATH.x1 - BATH.rim, z0: BATH.z0 + BATH.rim, z1: BATH.z1 } as const;
/** The Fuji mural over the bath on the north wall. */
export const MURAL = { x0: 0.4, x1: 10.6, y0: 1.3, y1: 4.4, z: 12 } as const;

/**
 * The drain channel (route B's slide): a tiled channel `inner` wide along z = `z`, its floor from the hall floor at `x0` down
 * at 25 degrees (`ANGLE`) to the sump's floor; an iron grate over it before the east wall, the culvert under the wall.
 */
export const CHANNEL = { z: 10.6, inner: 0.24, x0: 9.7, drop: 1.1 } as const;
export const CHANNEL_ANGLE = (25 * Math.PI) / 180;
export const CHANNEL_X1 = CHANNEL.x0 + CHANNEL.drop / Math.tan(CHANNEL_ANGLE);
export const CHANNEL_LEN = CHANNEL.drop / Math.sin(CHANNEL_ANGLE);
export const CH_Z0 = CHANNEL.z - CHANNEL.inner / 2;
export const CH_Z1 = CHANNEL.z + CHANNEL.inner / 2;
/** The channel floor's height at x (y 0 at its head, -drop at its foot). */
export const channelY = (x: number): number => -Math.max(0, Math.min(CHANNEL.drop, (x - CHANNEL.x0) * Math.tan(CHANNEL_ANGLE)));
export const GRATE = { x0: 10.72, x1: W_EAST.x0 } as const;

// ---- The boiler room -----------------------------------------------------------------------------------------------------

export const BOILER_ROOM = { x0: W_EAST.x1, x1: 15, z0: 0, z1: 12 } as const;
/** The iron boiler (a riveted box on the south wall), its firebox door on the west face, the flue at its east end. */
export const BOILER = { x0: 12.3, x1: 13.8, z0: 0.1, z1: 1.5, top: 1.74, fire: { z0: 0.5, z1: 1.0, y0: 0.18, y1: 0.62 }, flue: { x: 13.55, z: 0.42, r: 0.14 } } as const;
/** Firewood stacked north of the boiler as a stair: blocks `step` m deep from z0, their tops. */
export const WOOD_STACK = { x0: 12.6, x1: 13.4, z0: 1.52, step: 0.4, tops: [1.4, 1.0, 0.6, 0.25] as const } as const;
export const woodZ = (k: number): [number, number] => [WOOD_STACK.z0 + k * WOOD_STACK.step, WOOD_STACK.z0 + (k + 1) * WOOD_STACK.step];
/**
 * The hot water pipe (route A's balance line): up the south wall just past the lockers' east end, then east along the wall
 * with its top 5 mm over the lockers' top, through the east wall (a ragged hole round it) and onto the boiler's top.
 */
export const PIPE = { r: 0.03, z: 0.25, x0: LOCKERS_X1 + 0.005, x1: BOILER.x0 + 0.25, top: LOCKERS.top + 0.005, riserX: LOCKERS_X1 + 0.035, riserZ: 0.05 } as const;
export const PIPE_Y = PIPE.top - PIPE.r;
export const PIPE_HOLE = { z0: 0.06, z1: 0.44, y0: 1.7, y1: 2.12 } as const;
/**
 * P5-024 (M38): the staff door from the bath hall's east aisle into the boiler room: a doorway in the east wall (z span, its
 * head), its wooden sliding door slid most of the way open (`gap`, m, wide enough for the follow camera): the rats' way in and out on foot.
 */
export const BOILER_DOOR = { z0: 6.35, z1: 7.1, h: 1.95, gap: 0.6 } as const;
/** The sump pit: floor at -1.1, steps down its south side (east part), the drain chute in from the west, the outflow east. */
export const PIT = { x0: W_EAST.x1, x1: 13.4, z0: 8.35, z1: 11.6, floor: -1.1 } as const;
export const PIT_STEPS = { x0: 12.1, x1: PIT.x1, tread: 0.25, rise: 0.22, n: 4 } as const;
export const pitStepTop = (k: number): number => -PIT_STEPS.rise * (k + 1);
export const pitStepZ = (k: number): number => PIT.z0 + PIT_STEPS.tread * k;
export const PIT_FLOOR_Z = pitStepZ(PIT_STEPS.n);
/** The outflow pipe's mouth in the pit's east wall (the link to the storm drains, a stub end; an iron grate over it). */
export const OUTFLOW = { x: PIT.x1, y: PIT.floor + 0.32, z: CHANNEL.z, r: 0.2 } as const;

// ---- Traversal data -----------------------------------------------------------------------------------------------------

export const SENTO_BALANCE: BalanceLine[] = [
  // Route A: the hot water pipe (metal) from the lockers' east end, east along the wall, through it, onto the boiler's top.
  { id: 'wall_pipe', points: [[PIPE.x0, PIPE_Y, PIPE.z], [PIPE.x1, PIPE_Y, PIPE.z]], radius: PIPE.r, surface: 'metal' },
];

/** Route A's climb: the bath towel hung over the rail down the locker unit's west end (cloth, a climb onto the lockers' top). */
export const SENTO_CLIMBABLES: Climbable[] = [
  { id: 'towel_rail', kind: 'cloth', base: [TOWEL.x - TOWEL.t, 0, (TOWEL.z0 + TOWEL.z1) / 2], normal: [-1, 0], halfWidth: (TOWEL.z1 - TOWEL.z0) / 2 - 0.03, height: LOCKERS.top },
];

/** Route B's slide: the drain channel, from its head on the hall floor down under the grate and the wall into the sump. */
export const SENTO_SLIDES: SlidePath[] = [
  { id: 'drain_slide', points: [[CHANNEL.x0, 0, CHANNEL.z], [CHANNEL_X1, -CHANNEL.drop, CHANNEL.z]], width: CHANNEL.inner, surface: 'tile', kind: 'gutter' },
];

/** Locker 12's slit: mouth `a` on the changing room floor outside the door, `b` on the locker's floor inside (4 cm past each face). */
export const SENTO_SQUEEZE: SqueezeGap[] = [
  { id: 'locker_12_slit', a: [L12_X, 0, LOCKERS.z1 + 0.04], b: [L12_X, LOCKERS.bottom, LOCKERS.z1 - LOCKERS.door - 0.04], height: SLIT.y1 - SLIT.y0, width: SLIT.x1 - SLIT.x0 },
];

/** Mori's notebook on locker 12's floor: the delicate page's bite point (the page's free edge, toward the door). */
export const NOTEBOOK = { x: L12_X, z: 0.2, w: 0.1, l: 0.14, t: 0.016 } as const;
export const PAGE = { pos: [L12_X, LOCKERS.bottom + 0.004, 0.29] as Vec3Tuple } as const;

/** P4-030: the x of the bench's hide spot (midway between its west leg and the bather's body on it). */
export const BENCH_HIDE_X = BENCH.x0 + 0.37;

export const SENTO_HIDE_SPOTS: HideSpot[] = [
  // P4-030: under the bench's west half, between its west leg and the dozing bather's body (his collider fills the middle),
  // lying north to south (the snout out at the front, the tail out at the back).
  { id: 'hide_bench', kind: 'under', pos: [BENCH_HIDE_X, 0, (BENCH.z0 + BENCH.z1) / 2], radius: 0.16, along: 0 },
  { id: 'hide_massage_chair', kind: 'under', pos: [(MASSAGE.x0 + MASSAGE.x1) / 2, 0, (MASSAGE.z1 + PARTITION.z0) / 2], radius: 0.1, along: HALF_PI },
  { id: 'hide_locker_12', kind: 'under', pos: [L12_X, LOCKERS.bottom, 0.3], radius: 0.12 },
  { id: 'hide_basket', kind: 'cloth', pos: [10.25, 0, 1.0], radius: 0.16, roomy: true },
];

/** The bath water (a still pool: the rat swims in it, the dozing bather sits in it). */
export const SENTO_WATER: FlowZone[] = [
  { id: 'bath_water', shape: { kind: 'box', min: [BATH_IN.x0, BATH_IN.z0], max: [BATH_IN.x1, BATH_IN.z1] }, floorY: BATH.floor, depth: BATH.water - BATH.floor, strength: 0 },
];

/**
 * Steam in the bath hall (P4-004 steam cover, sight x0.3 at the thick phase): two plumes over the baths' water, two low over
 * the aisles in front of the bath (low over the rat, clear of every solid), each on its own swell and thin cycle.
 */
export const SENTO_STEAM: SmokeVolume[] = [
  { id: 'steam_bath_w', pos: [3.6, 0.78, 11.05], radii: [0.6, 0.32, 0.45], steam: { period: 13, offset: 0 } },
  { id: 'steam_bath_e', pos: [7.4, 0.78, 11.05], radii: [0.6, 0.32, 0.45], steam: { period: 11, offset: 4 } },
  { id: 'steam_aisle', pos: [5.0, 0.24, 9.0], radii: [0.6, 0.38, 0.38], steam: { period: 15, offset: 2 } },
  { id: 'steam_east', pos: [9.62, 0.24, 9.0], radii: [0.38, 0.38, 0.34], steam: { period: 12, offset: 7 } },
];

// ---- Anchors ------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/** Route B's stool and bucket stack against the bath's south rim (a stair: floor, stool, stack, rim). */
export const ROUTE_B_STOOL = { x: 8.4, z: 9.3, top: 0.2 } as const;
export const BUCKET_STACK = { x: 8.4, z: BATH.z0 - 0.14, r: 0.13, top: 0.42, n: 9 } as const;

/** The regions.json anchors and helpers. Each stands on a floor or a top (the `seat_` spots are sitters' floor spots). */
export const SENTO_ANCHORS: Record<string, Anchor> = {
  /** On the entrance's concrete by the shoe lockers, facing into the building (east). */
  entrance_shoes: A(1.0, 0, 2.4, HALF_PI, 0.15),
  /** On the changing room boards in front of locker 12, facing it (south). */
  lockers: A(L12_X, 0, 0.85, Math.PI, 0.1),
  /** In the middle of the changing room, facing the bath hall's glass door (north). */
  changing_room: A(7.0, 0, 3.3, 0, 0.1),
  /** On the bath's south rim (wet tile) where route B comes up, facing the water and the mural. */
  bath_edge: A(BUCKET_STACK.x, BATH.top, BATH.z0 + BATH.rim / 2, 0, 0.2),
  /** On the hall floor east of the bath, looking up at the Fuji mural. */
  fuji_mural: A(9.7, 0, 11.5, -0.75, -0.15),
  /** On the boiler room floor north of the firewood, facing the boiler. */
  boiler_room: A(12.9, 0, 4.0, Math.PI, 0.1),
  /** On the sump's floor in front of the outflow pipe (the storm drains' sento_outflow), facing it. */
  drain_channel: A(12.85, PIT.floor, CHANNEL.z, HALF_PI, 0.1),
  /** On the hall floor in front of route B's stool and bucket stack by the bath, facing them. */
  bucket_stack: A(BUCKET_STACK.x, 0, 8.75, 0, 0.1),
  // Helpers (not in regions.json).
  start: A(1.0, 0, 2.4, HALF_PI, 0.15),
  /** Route A: at the towel's foot facing the lockers' end; on the locker tops; on the pipe; on the boiler; at the sump steps. */
  a_towel: A(TOWEL.x - 0.14, 0, (TOWEL.z0 + TOWEL.z1) / 2, HALF_PI, 0.15),
  a_locker_top: A(LOCKERS.x0 + 0.3, LOCKERS.top, 0.25, HALF_PI, 0.2),
  a_locker_end: A(LOCKERS_X1 - 0.12, LOCKERS.top, PIPE.z, HALF_PI, 0.2),
  a_boiler_top: A(12.95, BOILER.top, 0.9, 0, 0.2),
  a_steps_top: A(12.75, 0, 8.1, 0, 0.15),
  /** Inside locker 12 (on its floor, facing the notebook at its back). */
  locker_12_inside: A(L12_X, LOCKERS.bottom, 0.4, Math.PI, 0.1),
  /** Route B: on the east rim; on the floor before the channel's head, facing down it. */
  b_rim_east: A(BATH.x1 - BATH.rim / 2, BATH.top, CHANNEL.z, HALF_PI, 0.2),
  b_slide: A(9.45, 0, CHANNEL.z, HALF_PI, 0.15),
  /** Noise and wet probes: the changing room boards (dry wood) and the hall tiles (wet). */
  probe_boards: A(7.6, 0, 2.0, 0, 0.1),
  probe_wet: A(5.0, 0, 6.2, 0, 0.1),
  // The humans' lanes (the attendant scrubs the tiles; bathers walk between the lockers and the bath).
  att_lockers: A(7.6, 0, 1.3, Math.PI),
  att_door: A(7.0, 0, 4.4, 0),
  att_hall: A(8.9, 0, 6.3, 0),
  att_bath: A(4.6, 0, 9.25, 0),
  // P5-024 (M38): the staff door's gap (hall side and boiler room side), the meeting spots in the boiler room.
  door_hall: A(W_EAST.x0 - 0.35, 0, BOILER_DOOR.z1 - BOILER_DOOR.gap / 2, HALF_PI, 0.15),
  door_boiler: A(W_EAST.x1 + 0.3, 0, BOILER_DOOR.z1 - BOILER_DOOR.gap / 2, -HALF_PI, 0.15),
  /** Ginko beside boiler_room at the meeting; the hired market cat's lurk spot behind the tank, its post guarding the door, its rest by the firebox. */
  m38_ginko_start: A(1.05, 0, 3.0, HALF_PI, 0.15),
  /** The bath hall's side of the glass door, on the duckboard (M38's changing room step). */
  m38_glass_in: A(7.0, DUCKBOARD.top, (DUCKBOARD.z0 + DUCKBOARD.z1) / 2, 0, 0.15),
  m38_ginko: A(13.3, 0, 4.15, Math.PI, 0.1),
  /** On the sump's floor past the drain slide's foot, facing the outflow (M38's checkpoint at the sump). */
  m38_sump: A(12.4, PIT.floor, CHANNEL.z, HALF_PI, 0.1),
  /** Haru at boiler_room turned to face the door (the trap cutscene's last shot hands over facing the threat). */
  m38_haru_turn: A(12.9, 0, 4.0, 0, 0.1),
  m38_cat_lurk: A(13.75, 0, 6.05, 0),
  m38_cat_post: A(12.3, 0, 6.1, -0.88),
  m38_cat_rest: A(11.7, 0, 1.0, HALF_PI),
  // Sitters: the floor spot under each one's hips (seat_bench on the bench, seat_bath on the bath's step, seat_mori's stool).
  seat_bench: A((BENCH.x0 + BENCH.x1) / 2, 0, (BENCH.z0 + BENCH.z1) / 2, 0),
  seat_bath: A(3.6, BATH.floor, (BATH_IN.z0 + BATH.step.z1) / 2, 0),
  seat_mori: A(0.8, 0, 9.5, -HALF_PI),
};

/** The attendant's lane and the bathers' (human navmesh): the lockers, the glass door, the hall's east aisle, the bath front. */
export const HUMAN_LANE: ReadonlyArray<readonly [string, Vec3Tuple]> = [
  ['lockers', [7.6, 0, 1.3]],
  ['bench_end', [4.4, 0, 3.6]],
  ['door', [7.0, 0, 4.4]],
  ['hall_door', [7.0, 0, 6.2]],
  ['hall_east', [8.9, 0, 6.3]],
  ['bath_front', [4.6, 0, 9.25]],
  ['stations', [1.0, 0, 6.4]],
  ['entrance', [1.6, 0, 2.2]],
];

/** Ids regions.json lists for the sento (the test checks they match). */
export const SENTO_ANCHOR_IDS = ['entrance_shoes', 'lockers', 'changing_room', 'bath_edge', 'fuji_mural', 'boiler_room', 'drain_channel', 'bucket_stack'] as const;

// ---- Traversal routes (GAME.md "Traversal routes in every region") ------------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'drop' | 'climb' | 'balance' | 'slide';

/**
 * One leg of a route: from a point to a point (feet), the move, the surface under the paws. The unit test checks every leg
 * against the built colliders and the reach rule (a jump rises 0.45 m at most; nothing over 0.86 m from a flat floor but by a
 * climb, a pole, a mantle or a balance line; no jump gap over 2.1 m; no fall over 2.5 m).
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
const anc = (id: string): Vec3Tuple => SENTO_ANCHORS[id]?.pos as Vec3Tuple;
const NOREN_IN: Vec3Tuple = [2.6, 0, 2.2];
const NOREN_OUT: Vec3Tuple = [3.15, 0, 2.2];
const WX = 12.95;
const SX = 12.75;

/**
 * A "locker tops, the wall pipe and the towel rail" (quiet and hidden, slow, dry): entrance_shoes, through the noren into the
 * changing room, up the bath towel on the lockers' end (a climb) onto the locker tops (lockers), sneaking east along them,
 * onto the hot water pipe (balance) along the wall, through the wall onto the boiler's iron top, down the firewood stack
 * (drops) to boiler_room, across the boiler room and down the sump's steps (drops) to drain_channel.
 *
 * B "bucket stacks, stools and the drain slide" (fast, loud and exposed, wet): entrance_shoes, a sprint through the changing
 * room (changing_room) and the glass door, over the wet tiles to the stool by the bath (bucket_stack), hops up the stool and
 * the bucket stack onto the bath's rim (bath_edge), along the wet rim, a drop onto the floor (a landing slide), the drain
 * channel slide under the grate and the wall into the sump: drain_channel.
 */
export const ROUTES: Record<'A' | 'B', Route> = {
  A: {
    id: 'A',
    name: 'locker tops, the wall pipe and the towel rail',
    kind: 'quiet',
    from: 'entrance_shoes',
    to: 'drain_channel',
    via: ['lockers', 'boiler_room'],
    legs: [
      L('walk', anc('entrance_shoes'), NOREN_IN, 'concrete', "east across the entrance's concrete past the shoe lockers to the noren"),
      L('sneak', NOREN_OUT, anc('a_towel'), 'wood', "through the noren onto the changing room boards, round to the towel on the lockers' west end"),
      L('climb', anc('a_towel'), [LOCKERS.x0 + 0.15, LOCKERS.top, 0.25], 'cloth', 'up the bath towel hung on the towel rail (a climb) and over onto the locker tops'),
      L('sneak', [LOCKERS.x0 + 0.15, LOCKERS.top, 0.25], [LOCKERS_X1 - 0.06, LOCKERS.top, PIPE.z], 'wood', 'east along the locker tops, over lockers 1 to 24 (locker 12 below): lockers'),
      L('balance', [PIPE.x0 + 0.04, PIPE.top, PIPE.z], [PIPE.x1 - 0.06, PIPE.top, PIPE.z], 'metal', 'along the hot water pipe on the wall, through the hole in the east wall into the boiler room (balance)'),
      L('drop', [PIPE.x1 - 0.06, PIPE.top, PIPE.z], [PIPE.x1 + 0.1, BOILER.top, 0.3], 'metal', "off the pipe's end onto the boiler's iron top (6 cm down)"),
      L('sneak', [PIPE.x1 + 0.1, BOILER.top, 0.3], [WX, BOILER.top, BOILER.z1 - 0.06], 'metal', "across the boiler's iron top"),
      L('drop', [WX, BOILER.top, BOILER.z1 - 0.06], [WX, WOOD_STACK.tops[0], woodZ(0)[0] + 0.2], 'wood', 'down onto the firewood stack'),
      L('drop', [WX, WOOD_STACK.tops[0], woodZ(0)[0] + 0.2], [WX, WOOD_STACK.tops[1], woodZ(1)[0] + 0.2], 'wood', 'down the firewood'),
      L('drop', [WX, WOOD_STACK.tops[1], woodZ(1)[0] + 0.2], [WX, WOOD_STACK.tops[2], woodZ(2)[0] + 0.2], 'wood', 'down the firewood'),
      L('drop', [WX, WOOD_STACK.tops[2], woodZ(2)[0] + 0.2], [WX, WOOD_STACK.tops[3], woodZ(3)[0] + 0.2], 'wood', 'down the firewood'),
      L('drop', [WX, WOOD_STACK.tops[3], woodZ(3)[0] + 0.2], [WX, 0, woodZ(3)[1] + 0.25], 'concrete', 'off the last block onto the boiler room floor'),
      L('sneak', [WX, 0, woodZ(3)[1] + 0.25], anc('boiler_room'), 'concrete', 'boiler_room'),
      L('sneak', anc('boiler_room'), anc('a_steps_top'), 'concrete', 'north across the boiler room to the top of the sump steps'),
      L('drop', anc('a_steps_top'), [SX, pitStepTop(0), pitStepZ(0) + 0.15], 'concrete', 'down the sump steps'),
      L('drop', [SX, pitStepTop(0), pitStepZ(0) + 0.15], [SX, pitStepTop(1), pitStepZ(1) + 0.15], 'concrete', 'down the sump steps'),
      L('drop', [SX, pitStepTop(1), pitStepZ(1) + 0.15], [SX, pitStepTop(2), pitStepZ(2) + 0.15], 'concrete', 'down the sump steps'),
      L('drop', [SX, pitStepTop(2), pitStepZ(2) + 0.15], [SX, pitStepTop(3), pitStepZ(3) + 0.15], 'concrete', 'down the sump steps'),
      L('drop', [SX, pitStepTop(3), pitStepZ(3) + 0.15], [SX, PIT.floor, PIT_FLOOR_Z + 0.2], 'concrete', "onto the sump's floor"),
      L('sneak', [SX, PIT.floor, PIT_FLOOR_Z + 0.2], anc('drain_channel'), 'concrete', 'to the outflow pipe: drain_channel'),
    ],
  },
  B: {
    id: 'B',
    name: 'bucket stacks, stools and the drain slide',
    kind: 'loud',
    from: 'entrance_shoes',
    to: 'drain_channel',
    via: ['changing_room', 'bucket_stack', 'bath_edge'],
    legs: [
      L('sprint', anc('entrance_shoes'), NOREN_IN, 'concrete', 'a sprint across the entrance to the noren'),
      L('sprint', NOREN_OUT, anc('changing_room'), 'wood', 'through the changing room past the bench: changing_room'),
      L('sprint', anc('changing_room'), [7.0, 0, 4.85], 'wood', 'to the glass door'),
      L('sprint', [7.0, DUCKBOARD.top, 5.35], [7.0, DUCKBOARD.top, 5.7], 'wood', 'over the duckboard inside the door'),
      L('sprint', [7.0, 0, 5.95], [BUCKET_STACK.x, 0, 8.85], 'tile', "a sprint over the wet tiles past the island's east end to the stool by the bath: bucket_stack"),
      L('jump', [BUCKET_STACK.x, 0, 8.95], [ROUTE_B_STOOL.x, ROUTE_B_STOOL.top, ROUTE_B_STOOL.z], 'tile', 'a hop onto the bath stool'),
      L('jump', [ROUTE_B_STOOL.x, ROUTE_B_STOOL.top, ROUTE_B_STOOL.z + 0.03], [BUCKET_STACK.x, BUCKET_STACK.top, BUCKET_STACK.z], 'cloth', 'a hop up onto the bucket stack (a folded towel on its top)'),
      L('jump', [BUCKET_STACK.x, BUCKET_STACK.top, BUCKET_STACK.z], anc('bath_edge'), 'tile', "a hop up onto the bath's rim: bath_edge"),
      L('walk', anc('bath_edge'), [BATH.x1 - BATH.rim / 2, BATH.top, BATH.z0 + BATH.rim / 2], 'tile', "east along the bath's wet rim"),
      L('walk', [BATH.x1 - BATH.rim / 2, BATH.top, BATH.z0 + BATH.rim / 2], anc('b_rim_east'), 'tile', 'north along its east rim'),
      L('drop', anc('b_rim_east'), anc('b_slide'), 'tile', 'off the rim onto the wet floor (a landing slide)'),
      L('slide', [CHANNEL.x0 + 0.03, channelY(CHANNEL.x0 + 0.03), CHANNEL.z], [CHANNEL_X1, -CHANNEL.drop, CHANNEL.z], 'tile', "down the drain channel (a slide) under the grate and the wall into the boiler room's sump"),
      L('walk', [CHANNEL_X1 + 0.15, PIT.floor, CHANNEL.z], anc('drain_channel'), 'concrete', 'to the outflow pipe: drain_channel'),
    ],
  },
};

// ---- P5-024 the boiler room's cat nav (M38's hired market cat) ---------------------------------------------------------

/** A cat's body clearance off walls and solids (m), as shiro_lab's. */
const CAT_CLEAR = 0.14;
/**
 * Where a moving cat's feet may be in the boiler room (`BuiltRegion.catNav`): its floor south of the sump, round the boiler,
 * the firewood, the chopping block, the hot water tank and the crate of scrap lumber. The cat never leaves the room.
 */
export function sentoCatNav(): CatNavSpec {
  const B = BOILER;
  const holes = [
    { min: [B.x0, B.z0] as const, max: [B.x1, B.z1] as const },
    { min: [WOOD_STACK.x0, WOOD_STACK.z0] as const, max: [WOOD_STACK.x1, woodZ(WOOD_STACK.tops.length - 1)[1]] as const },
    { min: [13.82, 2.82] as const, max: [14.18, 3.18] as const },
    { min: [13.95, 5.15] as const, max: [14.85, 6.05] as const },
    { min: [14.1, 7.35] as const, max: [14.7, 7.85] as const },
  ];
  return { surfaces: floorRects('boiler', { min: [BOILER_ROOM.x0, BOILER_ROOM.z0], max: [BOILER_ROOM.x1, PIT.z0 - 0.1] }, holes, CAT_CLEAR, 0) };
}
