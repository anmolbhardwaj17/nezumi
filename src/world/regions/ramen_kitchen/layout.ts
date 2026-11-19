import type { BalanceLine } from '../../../systems/balance';
import type { Climbable, ClimbPole } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { Vec3Tuple } from '../../../core/events';
import type { Surface } from '../../../systems/noise';
import type { SignSpec } from '../../signage/draw';

/**
 * Hotaru Ramen kitchen in meters: pure data shared by the build, the unit tests and the verify scripts.
 * x runs west (-) to east (+), z north (-) to south (+), y up. One 5 x 4 m room, 3 m ceiling.
 *
 *   north wall (z -2)  counter A with the sink and the window over it (x -2.5 to -0.3), the gas range (x -0.3 to 0.8),
 *                      counter B (x 0.8 to 2.5); the spice shelf hangs over counter A (x -1.35 to -0.35, boards at 1.2 and 1.55 m)
 *   east wall  (x 2.5) the fridge (z -1.4 to -0.7) with a 6 cm slot under it, pantry sacks in the south east corner
 *   south wall (z 2)   the back door (x -0.35 to 0.55) with a 4 cm gap under it, trash bin, dish rack, mop bucket
 *   west wall  (x -2.5) the noren doorway to the dining room (z 0.1 to 1.0)
 *   middle             the steel island (x -0.7 to 0.8, z 0.1 to 0.8), the floor drain in front of the doorway
 */
export const KITCHEN = {
  x0: -2.5,
  x1: 2.5,
  z0: -2,
  z1: 2,
  height: 3,
  wallThickness: 0.2,
} as const;

/** Work surface height of every counter, the island and the range plate (the range is 5 cm taller: a jump). */
export const COUNTER_H = 0.9;
export const RANGE_H = 0.95;

export const COUNTER_A = { x0: -2.5, x1: -0.3, z0: -2, z1: -1.4 } as const;
export const COUNTER_B = { x0: 0.8, x1: 2.5, z0: -2, z1: -1.4 } as const;
export const RANGE = { x0: -0.3, x1: 0.8, z0: -2, z1: -1.25 } as const;
export const ISLAND = { x0: -0.7, x1: 0.8, z0: 0.1, z1: 0.8 } as const;
export const WINDOW = { cx: -1.95, cy: 1.7, w: 0.8, h: 1.0 } as const;
export const SHELF = { cx: -0.85, w: 1.0, depth: 0.14, lowTop: 1.2, highTop: 1.55 } as const;
/** The towel hanging from the lower board and the cord down the front of counter A: the two climbs of the route. */
export const TOWEL = { x: -1.2, z: SHELF.depth - 2 + 0.01 } as const;
export const CORD = { x: -1.1, z: COUNTER_A.z1 } as const;

export const FRIDGE = {
  /** East wall fridge: footprint x (depth) and z (width), body from `bodyBottom`. */
  x0: 1.85,
  x1: 2.5,
  z0: -1.4,
  z1: -0.7,
  height: 1.85,
  bodyBottom: 0.13,
  /** The squeeze slot in the kickplate: 9 cm tall (fits the crawl pose, stops the walking capsule, P2-071), 14 cm wide, centred on the front. */
  slotH: 0.09,
  slotW: 0.14,
  plate: 0.04,
} as const;
export const FRIDGE_CZ = (FRIDGE.z0 + FRIDGE.z1) / 2;

export const DOOR = { cx: 0.1, w: 0.9, h: 2.0, gap: 0.04 } as const;
export const NOREN = { z0: 0.1, z1: 1.0, h: 2.0, depth: 0.7, hangTop: 1.9, hangBottom: 1.45 } as const;
export const SACKS = { x0: 1.75, x1: 2.45, z0: 1.25, z1: 1.95, height: 0.5 } as const;
export const BIN = { x: -0.9, z: 1.6 } as const;
export const DISH_RACK = { x: -1.5, z: 1.75 } as const;
export const MOP_BUCKET = { x: -2.1, z: 1.62 } as const;
export const DRAIN = { x: -1.2, z: 0.85, size: 0.3 } as const;
export const CLOG = { x: 0.95, z: 1.78 } as const;
export const DOOR_MAT = { x0: -0.45, x1: 0.65, z0: 1.4, z1: 1.95 } as const;
/** P4-011 (past only): the cook's low wooden step in front of the sink (0.5 x 0.3 m, 0.15 m tall: the kitten's hop). */
export const STEP_BOARD = { x: -1.9, z: -1.2, w: 0.5, d: 0.3, h: 0.15 } as const;
/** P4-011 (past only): the kitten basket by the back door (its feet on the blanket) and the floor spot it jumps in from. */
export const KITTEN_BASKET = { x: 1.4, z: 1.68, feetY: 0.1, entryZ: 1.36 } as const;
/**
 * M07 (P2-030): Kobu's glue trap (library `glue_trap`, long axis along x) behind the island from the range, 13 cm south of
 * it (north of the cloth door mat: gnawing from the mat would be quiet, the footing sets the gnaw noise), and the cage trap the mission sets over the floor drain (library `cage_trap`, long axis along x,
 * door end east). Placed by the M07 script, not dressed: the kitchen's own glue traps stay where they are.
 */
export const M07_TRAP = { x: 0.4, z: 1.0, w: 0.2, d: 0.14 } as const;
export const M07_CAGE = { x: DRAIN.x, z: DRAIN.z } as const;
/**
 * M10 (P2-034): the night cook drinks at counter B after closing, on a red round stool (`M10_SEAT`, his root under his hips,
 * 0.47 m from the cabinet front: his feet tucked in, his hands on the counter's edge), facing the counter (north). His sake
 * cup stands on the counter by his left hand (`M10_CUP`), the flask behind it. The empty stool beside him (`M10_STOOL`, west,
 * 23 cm off the counter's front: room for a jump up from its cushion) is the rat's way up: a jump and a grab onto its cushion, a jump onto the counter. Now and then
 * he swivels round (through the east, past the fridge: never sweeping the stool side) to the transistor radio on the steel
 * rack (`M10_RADIO`).
 * The candle stub stands on a saucer on the tile by the back door's clogs (`M10_CANDLE`); the salt is a morishio dish on
 * the spice shelf's low board, west of where route 1's grab lands (`M10_SALT`). Placed by the M10 script, not dressed: the
 * kitchen's own stool in the dining alcove stays where it is.
 */
export const M10_SEAT = { x: 1.45, z: -0.93 } as const;
export const M10_STOOL = { x: 0.92, z: -1.0 } as const;
export const M10_CUP = { x: 1.15, z: -1.5 } as const;
export const M10_FLASK = { x: 1.34, z: -1.62 } as const;
/** On the steel rack's second board (0.5 m), at its north end, its dial toward the cook. */
export const M10_RADIO = { x: 2.28, y: 0.507, z: -0.15 } as const;
export const M10_CANDLE = { x: 0.76, z: 1.48 } as const;
export const M10_SALT = { x: -0.68, z: -1.945 } as const;
/** The gnawed mouse hole in the east wall between the steel shelf and the sacks (P2-048, `open_hole_plaster`). */
export const MOUSE_HOLE = { x: 2.5, z: 0.85 } as const;

/**
 * P2-067 traversal routes (GAME.md "Traversal routes in every region"; regions.json ramen_kitchen notes). Two high ways off the
 * tile, both away from the night cook's lane (the north lane, z -0.65, decisions.md P2-015).
 *
 * Route 1, the stove run (`ROUTE_STOVE`): from the floor at the sink counter (`a_cord`) up the power strip cord (a pole) onto
 * counter A, east along it, a jump and ledge grab onto the east end of the spice shelf's low board (1.2 m), a hop onto the
 * range's steel back shelf behind the stock pots (`BACK_SHELF`, 1.27 m), along it behind the pots, off its east end onto
 * counter B, along it and down to the floor at the fridge slot. Quiet and out of the cook's lane if the rat sneaks and hops;
 * a full jump landing on the back shelf rings the steel 1.3 m over his feet and he looks up (TECH.md "Stealth balance").
 * M02's chashu end lies on the back shelf (beat 3); M03 climbs the towel from counter A to the same low board.
 *
 * Route 2, the rack and the fridge top (`ROUTE_RACK`): from the east lane up the steel rack's south west post (a pole) onto its
 * top board (1.65 m), north along it, along the fridge's power conduit (a balance line) up onto the fridge top (1.85 m, the
 * kitchen's lookout), and off its north edge down onto counter B by the rice cooker. Faster to the counters from the east but
 * loud: steel everywhere, and the drop onto counter B is a 0.95 m landing on steel.
 */
export const BACK_SHELF = { x0: RANGE.x0, x1: RANGE.x1, z0: -2, z1: -1.86, top: RANGE_H + 0.32 } as const;
/** Where the stock pots stand on the back burners (z): far enough forward that the back shelf behind them is clear. */
export const POT_Z = -1.665;
/** The steel shelving unit on the east wall (`shelf_metal`, yaw -90 degrees): boards x 2.1 to 2.5, z -0.25 to 0.65, top board 1.647. */
export const RACK = { cx: 2.3, cz: 0.2, x0: 2.1, x1: 2.5, z0: -0.25, z1: 0.65, top: 1.647, postX: 2.115, postZ: 0.635, postR: 0.016 } as const;
/** The fridge's power conduit: a steel flex conduit from the rack's top board, past its north east post, up onto the fridge top. */
export const CONDUIT = { x: 2.4, r: 0.009, from: [2.4, RACK.top + 0.009, RACK.z0 + 0.08] as Vec3Tuple, to: [2.4, FRIDGE.height + 0.009, FRIDGE.z1 - 0.1] as Vec3Tuple } as const;
/** Route waypoints for the scripts (x, z): see the comment above. */
export const ROUTE_STOVE = {
  /** On counter A: the take off for the jump onto the spice shelf's low board, east of its jars and west of its east bracket. */
  counterJump: [-0.55, -1.72] as [number, number],
  /** On the low board, the hop east onto the back shelf. */
  boardHop: [-0.42, -1.94] as [number, number],
  /** Walking line along the back shelf (z) and its east end. */
  shelfZ: -1.935,
  /** Counter B: the walking line behind the bowls, and the front edge the rat drops off by the fridge. */
  counterBZ: -1.9,
  dropOff: [1.72, -1.47] as [number, number],
} as const;
export const ROUTE_RACK = {
  /** On the rack's top board: north end, at the conduit's foot. */
  topNorth: [CONDUIT.x, RACK.z0 + 0.13] as [number, number],
  /** The fridge top, its north edge, and where the drop lands on counter B (clear of the ladle and the scallion). */
  fridgeTop: [2.25, -1.05] as [number, number],
  dropOff: [2.25, -1.48] as [number, number],
} as const;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const HALF_PI = Math.PI / 2;

/** Every anchor harness/data/regions.json lists for the kitchen, plus helpers for shots, scripts and the cook. Yaw 0 faces +z. */
export const KITCHEN_ANCHORS: Record<string, Anchor> = {
  /** Arrival from the den (link den.kitchen_pipe): the drain grate in front of the doorway, facing north into the room. */
  floor_drain: A(DRAIN.x, 0, DRAIN.z, Math.PI, 0.3),
  /** The slot under the fridge, one step outside the kickplate. */
  under_fridge: A(FRIDGE.x0 - 0.1, 0, FRIDGE_CZ, HALF_PI),
  /** Between the front burners of the range. */
  stove_top: A(0.25, RANGE_H, -1.4, 0),
  spice_shelf: A(SHELF.cx - 0.2, SHELF.lowTop, -1.93, HALF_PI),
  /** In front of the burlap stack, facing it. */
  pantry_sacks: A(SACKS.x0 - 0.2, 0, 1.6, HALF_PI),
  trash_bin: A(BIN.x, 0, BIN.z - 0.45, Math.PI),
  /** Just inside the back door gap (link back_alley.kitchen_back_door). */
  back_door_gap: A(DOOR.cx, 0, 1.82, Math.PI),
  /** On counter A where the cord climb lands, at the front edge. */
  counter_edge: A(CORD.x, COUNTER_H, COUNTER_A.z1 - 0.1, Math.PI),
  mop_bucket: A(MOP_BUCKET.x + 0.45, 0, MOP_BUCKET.z - 0.2, Math.PI * 0.75),
  /** On counter B next to the rice cooker (the cooker is a modern prop: the spot stays in the past). */
  rice_cooker: A(1.45, COUNTER_H, -1.55, Math.PI),
  dish_rack: A(DISH_RACK.x, 0, DISH_RACK.z - 0.4, Math.PI),
  /** In the doorway to the dining room, facing east into the kitchen (link shotengai.ramen_noren). */
  noren_doorway: A(KITCHEN.x0 + 0.05, 0, (NOREN.z0 + NOREN.z1) / 2, HALF_PI),
  // Helpers (not in regions.json).
  start: A(DRAIN.x, 0, DRAIN.z, Math.PI, 0.3),
  a_cord: A(CORD.x, 0, CORD.z + 0.3, Math.PI),
  a_towel: A(TOWEL.x, COUNTER_H, TOWEL.z + 0.2, Math.PI),
  /** The cook comes in here and walks the loop around the island. */
  cook_spawn: A(0.25, 0, -0.95, Math.PI),
  cook_a: A(-1.3, 0, -0.65, HALF_PI),
  cook_b: A(1.5, 0, -0.65, -HALF_PI),
  cook_c: A(1.5, 0, 1.45, -HALF_PI),
  cook_d: A(-1.3, 0, 1.45, HALF_PI),
  // M02 route: the west leg of the loop a little further from the wall (0.6 m from the island side, 0.9 m from the wall), clear of the drain.
  cook_wa: A(-1.65, 0, -0.65, HALF_PI),
  // M02: the east end of his lane, in front of the range (1 m from the fridge approach, 0.6 m from the stove he stirs).
  cook_e: A(0.9, 0, -0.65, HALF_PI),
  cook_wd: A(-1.65, 0, 1.45, HALF_PI),
  // M02 helpers: the three scraps (clear of the glue traps the kitchen dresses; the chashu up on the back shelf), the spot in front of the sink counter, the pot lid on the front burner and the fridge front.
  // P2-067: the chashu end lies on the range's steel back shelf behind the stock pots ("by the stove"): route 1 reaches it.
  scrap_chashu: A(0.33, BACK_SHELF.top, ROUTE_STOVE.shelfZ, 0),
  scrap_noodle: A(0.35, 0, 1.1, 0),
  scrap_rind: A(-0.45, 0, 1.72, 0),
  shade_a: A(-1.15, 0, -1.15, Math.PI),
  lid_spot: A(0.27, RANGE_H, -1.45, 0),
  fridge_front: A(FRIDGE.x0 - 0.6, 0, FRIDGE_CZ, HALF_PI),
  // P2-067 routes: the range's steel back shelf between the stock pots (M02's chashu end lies here), the foot of the rack post
  // (route 2 starts here, facing it), the rack's top board, the fridge top.
  stove_back: A(0.25, BACK_SHELF.top, ROUTE_STOVE.shelfZ, HALF_PI),
  a_rack: A(RACK.postX, 0, RACK.postZ + 0.17, Math.PI),
  rack_top: A(RACK.cx, RACK.top, 0.35, Math.PI),
  fridge_top: A(ROUTE_RACK.fridgeTop[0], FRIDGE.height, ROUTE_RACK.fridgeTop[1], Math.PI),
  // M07 helpers (P2-030): Kobu's glue trap, where Haru gnaws its paper (south of it, facing north), the spot a restart after
  // freeing him puts her on (east of the trap, facing the drain), where she gnaws the cage's string (west of the cage,
  // facing east), and the cook's two stops: at the range (back to the room) and at the island's north side (facing south).
  kobu_trap: A(M07_TRAP.x, 0, M07_TRAP.z, HALF_PI),
  m07_gnaw: A(M07_TRAP.x, 0, M07_TRAP.z + M07_TRAP.d / 2 + 0.15, Math.PI),
  m07_freed: A(M07_TRAP.x + 0.45, 0, M07_TRAP.z + 0.2, -HALF_PI),
  m07_string: A(M07_CAGE.x - 0.3, 0, M07_CAGE.z, HALF_PI),
  cook_range: A(0.25, 0, -0.95, Math.PI),
  cook_island: A(0.4, 0, -0.2, 0),
  // M10 helpers (P2-034): the cook's stool (he sits facing the counter), the empty stool's cushion, the cup on the counter, the
  // candle by the back door, the salt dish on the spice shelf's low board, a floor spot in the open west of the empty stool
  // (the run up for its jump, facing it), and a restart spot in the shade of counter A's west half facing the stools.
  m10_cook_seat: A(M10_SEAT.x, 0, M10_SEAT.z, Math.PI),
  m10_stool: A(M10_STOOL.x, 0.47, M10_STOOL.z, Math.PI),
  m10_cup: A(M10_CUP.x, COUNTER_H, M10_CUP.z, Math.PI),
  m10_candle: A(M10_CANDLE.x, 0, M10_CANDLE.z, 0),
  m10_salt: A(M10_SALT.x, SHELF.lowTop, M10_SALT.z, Math.PI),
  m10_stool_west: A(M10_STOOL.x - 0.38, 0, M10_STOOL.z, HALF_PI),
  m10_shade: A(-1.15, 0, -1.15, HALF_PI),
  // P4-060: M10's restart once the sake is taken: on the floor north of the island, behind the seated cook whether he looks
  // at his cup or at the radio (120 and 106 degrees off his gaze), 1.7 m short of the drain (the run home stays a run).
  m10_after_sake: A(0.15, 0, -0.2, -HALF_PI),
  // P7-359: M10_intro's cut-away: the cook stands at his stool's spot turned toward the dining door (south west), the sake
  // flask in his hands (a staged human faces his anchor's yaw from the first frame; an act's yaw turns him on screen).
  m10_intro_cook: A(M10_SEAT.x, 0, M10_SEAT.z, -0.6),
  // P4-011 helpers (the past): young Shiro's basket (its feet on the blanket) and the floor spot north of it it jumps in from;
  // the kitten_follow lead's start in front of the fridge facing west, and where the old cook stands to see the kitten.
  kitten_basket: A(KITTEN_BASKET.x, KITTEN_BASKET.feetY, KITTEN_BASKET.z, Math.PI),
  kitten_entry: A(KITTEN_BASKET.x, 0, KITTEN_BASKET.entryZ, Math.PI),
  kit_start: A(1.7, 0, -1.0, -HALF_PI),
  kit_cook_look: A(-1.4, 0, 0.45, Math.PI * 0.75),
};

/** The power strip cord (radius 1 cm, its middle 1.8 cm off the counter front): a pole (P2-062) climbed on the room side, topping out on counter A. */
export const CORD_POLE: ClimbPole = {
  id: 'cord_counter',
  kind: 'cable',
  foot: [CORD.x, 0, CORD.z + 0.018],
  top: [CORD.x, COUNTER_H, CORD.z + 0.018],
  radius: 0.01,
  arc: { mid: 0, half: 1.1 },
  exit: [CORD.x, COUNTER_H, CORD.z - 0.1],
};
/**
 * The steel rack's south west post (3.2 cm square, taken as round): climbed on its south side, topping out on the top board.
 * Only from straight south (35 degrees either way): a rat walking north along the rack's front passes it without a grab.
 */
export const RACK_POLE: ClimbPole = {
  id: 'rack_post',
  kind: 'pipe',
  foot: [RACK.postX, 0, RACK.postZ],
  top: [RACK.postX, RACK.top, RACK.postZ],
  radius: RACK.postR,
  arc: { mid: 0, half: 0.6 },
  exit: [RACK.postX + 0.1, RACK.top, RACK.postZ - 0.12],
};
export const KITCHEN_POLES: ClimbPole[] = [CORD_POLE, RACK_POLE];
/** Balance lines: the fridge's power conduit (route 2). */
export const KITCHEN_BALANCE: BalanceLine[] = [{ id: 'fridge_conduit', points: [CONDUIT.from, CONDUIT.to], radius: CONDUIT.r, surface: 'metal' }];

export const TOWEL_CLIMB: Climbable = { id: 'towel_shelf', kind: 'cloth', base: [TOWEL.x, COUNTER_H, TOWEL.z], normal: [0, 1], halfWidth: 0.09, height: SHELF.lowTop - COUNTER_H };
export const SACK_CLIMB: Climbable = { id: 'pantry_sacks', kind: 'cloth', base: [SACKS.x0, 0, 1.6], normal: [-1, 0], halfWidth: 0.25, height: SACKS.height };
/** P2-067: the cord is a pole now (`CORD_POLE`, the P2-062 wrap pose), no longer a cable patch. */
export const KITCHEN_CLIMBABLES: Climbable[] = [TOWEL_CLIMB, SACK_CLIMB];

/** The 9 cm slot under the fridge: out in the room, then in under the body (a hide pocket 13 cm tall). */
export const FRIDGE_GAP: SqueezeGap = {
  id: 'fridge_gap',
  a: [FRIDGE.x0 - 0.05, 0, FRIDGE_CZ],
  b: [FRIDGE.x0 + 0.23, 0, FRIDGE_CZ],
  height: FRIDGE.slotH,
  width: FRIDGE.slotW,
};

export const KITCHEN_HIDE_SPOTS: HideSpot[] = [
  { id: 'hide_fridge', kind: 'under', pos: [FRIDGE.x0 + 0.23, 0, FRIDGE_CZ], radius: 0.22 },
  { id: 'hide_dish_rack', kind: 'cloth', pos: [DISH_RACK.x, 0, DISH_RACK.z], radius: 0.24 },
  { id: 'hide_trash_bin', kind: 'cans', pos: [BIN.x, 0, 1.92], radius: 0.14 },
  { id: 'hide_clog', kind: 'under', pos: [CLOG.x, 0, CLOG.z], radius: 0.15 },
];

/** Floor patches and what they are made of, for footstep noise: tile everywhere, a cloth mat at the back door, cardboard under the sacks. */
export const FLOOR_SURFACES: Array<{ id: string; surface: Surface; min: [number, number]; max: [number, number] }> = [
  { id: 'door_mat', surface: 'cloth', min: [DOOR_MAT.x0, DOOR_MAT.z0], max: [DOOR_MAT.x1, DOOR_MAT.z1] },
  { id: 'sack_cardboard', surface: 'cardboard', min: [SACKS.x0 - 0.3, SACKS.z0 - 0.1], max: [SACKS.x1, SACKS.z1] },
];

/**
 * P2B-029: two hand placed clusters of reacting clutter on the open tile north of the floor drain (the rat's way out of the
 * start toward the counters): dropped change (coins and caps) and receipts (strips, a crumpled one, a butt).
 */
export const KITCHEN_CLUSTERS = {
  coins: [-1.25, 0, 0.32] as [number, number, number],
  receipts: [-1.3, 0, -0.12] as [number, number, number],
} as const;

/** Footprints the clutter scatter must leave alone. x then z. */
export const SCATTER_AVOID: Array<{ min: [number, number]; max: [number, number] }> = [
  { min: [COUNTER_A.x0, COUNTER_A.z0], max: [COUNTER_A.x1, COUNTER_A.z1] },
  { min: [RANGE.x0, RANGE.z0], max: [RANGE.x1, RANGE.z1] },
  { min: [COUNTER_B.x0, COUNTER_B.z0], max: [COUNTER_B.x1, COUNTER_B.z1] },
  { min: [FRIDGE.x0, FRIDGE.z0], max: [FRIDGE.x1, FRIDGE.z1] },
  { min: [ISLAND.x0, ISLAND.z0], max: [ISLAND.x1, ISLAND.z1] },
  { min: [SACKS.x0 - 0.05, SACKS.z0], max: [SACKS.x1, SACKS.z1] },
  { min: [BIN.x - 0.26, BIN.z - 0.26], max: [BIN.x + 0.26, 2] },
  { min: [DISH_RACK.x - 0.3, DISH_RACK.z - 0.22], max: [DISH_RACK.x + 0.3, DISH_RACK.z + 0.22] },
  { min: [MOP_BUCKET.x - 0.2, MOP_BUCKET.z - 0.2], max: [MOP_BUCKET.x + 0.2, MOP_BUCKET.z + 0.2] },
  { min: [DRAIN.x - 0.2, DRAIN.z - 0.2], max: [DRAIN.x + 0.2, DRAIN.z + 0.2] },
  { min: [DOOR_MAT.x0, DOOR_MAT.z0], max: [DOOR_MAT.x1, DOOR_MAT.z1] },
  { min: [MOUSE_HOLE.x - 0.2, MOUSE_HOLE.z - 0.14], max: [MOUSE_HOLE.x, MOUSE_HOLE.z + 0.14] },
  // P2-034: where M10 puts the two stools by counter B and the candle stub by the clogs.
  { min: [M10_STOOL.x - 0.22, -1.38], max: [M10_SEAT.x + 0.3, M10_SEAT.z + 0.4] },
  { min: [M10_CANDLE.x - 0.12, M10_CANDLE.z - 0.12], max: [M10_CANDLE.x + 0.12, M10_CANDLE.z + 0.12] },
];

/** Signs in the kitchen. Every text is a word from src/data/signage/words.json (the tests check it). */
export const KITCHEN_SIGNS: Array<{ id: string; spec: SignSpec; pos: [number, number, number]; yaw: number }> = [
  { id: 'exit', spec: { style: 'box', lines: ['非常口'], orientation: 'h', width: 0.34, height: 0.12, color: '#e2382b', ground: '#1a0c0c', ink: '#ff5a4a', seed: 61 }, pos: [DOOR.cx, 2.3, KITCHEN.z1 - 0.03], yaw: Math.PI },
  { id: 'kitchen', spec: { style: 'plate', lines: ['厨房'], orientation: 'h', width: 0.3, height: 0.11, color: '#d9d4c8', seed: 62 }, pos: [-0.2, 2.35, KITCHEN.z0 + 0.004], yaw: 0 },
  { id: 'fire', spec: { style: 'plate', lines: ['火気厳禁'], orientation: 'h', width: 0.34, height: 0.12, color: '#e2382b', ground: '#d9d4c8', ink: '#a01c14', hazard: true, seed: 63 }, pos: [0.25, 1.62, KITCHEN.z0 + 0.004], yaw: 0 },
  { id: 'fridge_cold', spec: { style: 'sticker', lines: ['冷'], orientation: 'h', width: 0.1, height: 0.1, color: '#2ee6d6', ground: '#0d1a22', seed: 64 }, pos: [FRIDGE.x0 - 0.004, 1.05, FRIDGE_CZ - 0.18], yaw: -HALF_PI },
  { id: 'wet', spec: { style: 'plate', lines: ['注意'], orientation: 'h', width: 0.22, height: 0.09, color: '#f2c14e', ground: '#f2c14e', ink: '#1a1408', hazard: true, seed: 65 }, pos: [KITCHEN.x0 + 0.004, 1.35, 1.6], yaw: HALF_PI },
  { id: 'noren', spec: { style: 'poster', lines: ['ラーメン'], orientation: 'h', width: 0.86, height: 0.42, color: '#24305a', ground: '#1d2a55', ink: '#efe6d2', seed: 66 }, pos: [KITCHEN.x0 + 0.06, (NOREN.hangTop + NOREN.hangBottom) / 2, (NOREN.z0 + NOREN.z1) / 2], yaw: HALF_PI },
];
