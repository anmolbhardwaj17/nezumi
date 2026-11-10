import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { Surface } from '../../../systems/noise';

/**
 * The Golden Dragon pachinko parlour (regions.json "pachinko", P3-024): every number of the layout, in meters, world space.
 * x runs west to east (0 to 20), z south to north (0 is the front wall on the arcade, 12 the back wall), y up. Yaw 0 faces
 * +z (into the hall from the entrance).
 *
 *   hall (x 0 to 14): two machine islands (A, B) along x, each two rows of 16 machines back to back with a 0.4 m service
 *     gap between their backs (the chimney: open on top over its west metre, steel covered east of it); a front, a middle
 *     and a back aisle with stools; the prize counter and its stepped prize shelves in the south east corner; the staff
 *     door in the east wall; carpet underfoot (cloth, quiet); the island tops steel (loud).
 *   staff corridor (x 14.2 to 15.6, z 3.8 to 12): from the staff door north to the back exit (room for M11's CCTV).
 *   staff room (x 15.8 to 20, z 6 to 12): the bagman's desk, the safe, a tall steel cabinet under the duct's end.
 *   duct: a tin duct under the ceiling from over island B's east end (its open mouth by the conduit) east through both
 *     walls into the staff room (tin floor: loud).
 */

export const HALF_PI = Math.PI / 2;

/** The building: outer walls, the hall's east wall, the ceiling (one height everywhere) and its slab. */
export const PK = { x0: 0, x1: 20, z0: 0, z1: 12, wallT: 0.2, ceiling: 3.3, slab: 0.25 } as const;
export const HALL = { x0: 0, x1: 14.0, z0: 0, z1: 12 } as const;
/** The hall's east wall (between the hall and the staff corridor). */
export const EAST_WALL = { x0: 14.0, x1: 14.2 } as const;

/** The entrance from the arcade: a doorway in the front wall, the windbreak vestibule outside it (the inner doors stand open). */
export const ENTRANCE = { x0: 3.0, x1: 4.6, h: 2.2, vestibule: { x0: 2.7, x1: 4.9, z0: -1.1, h: 2.4 } } as const;
export const ENTRANCE_X = (ENTRANCE.x0 + ENTRANCE.x1) / 2;

/**
 * Machine islands: two rows back to back. `zS` the south row's face, `gap0`/`gap1` the service gap between the backs,
 * `zN` the north row's face. The top (steel) at `top`. The gap is open on top from the west end to `chimneyX1` (the wall
 * kick chimney), covered by the steel top east of it.
 */
export interface Island {
  id: 'a' | 'b';
  x0: number;
  x1: number;
  zS: number;
  gap0: number;
  gap1: number;
  zN: number;
  top: number;
  chimneyX1: number;
}
export const ISLANDS: readonly Island[] = [
  { id: 'a', x0: 2.0, x1: 11.0, zS: 3.3, gap0: 3.8, gap1: 4.2, zN: 4.7, top: 1.6, chimneyX1: 3.0 },
  { id: 'b', x0: 2.0, x1: 11.0, zS: 7.3, gap0: 7.8, gap1: 8.2, zN: 8.7, top: 1.6, chimneyX1: 3.0 },
];
export const ISLAND_A = ISLANDS[0] as Island;
export const ISLAND_B = ISLANDS[1] as Island;
/** The service gap's width (inner faces): a 0.4 m chimney (P3-002: build chimneys 0.3 to 0.5 m wide). */
export const GAP_W = ISLAND_B.gap1 - ISLAND_B.gap0;

/**
 * One machine (in its row, local x along the row, y up, out = away from the gap): `w` wide, the end caps `cap` thick, the
 * counter cabinet under it up to `counter`, the steel ball tray ledge along the row (`ledge`: its top, how far it stands
 * out), the machine's body from `body0` to `body1` standing `out` proud of the counter, the data lamp box on the top's
 * front edge (`lamp`).
 */
export const MACHINE = {
  w: 0.54,
  n: 16,
  cap: 0.15,
  counter: 0.7,
  ledge: { top: 0.74, out: 0.16, t: 0.03 },
  body0: 0.76,
  body1: 1.52,
  out: 0.05,
  lamp: { w: 0.22, h: 0.13, d: 0.14 },
} as const;
/** Centre x of machine `i` (0..15) in an island. */
export const machineX = (isl: Island, i: number): number => isl.x0 + MACHINE.cap + MACHINE.w * (i + 0.5);
/** The stools stand this far out from a row's face (their centre). */
export const STOOL_OUT = 0.42;

/** The prize counter (its front faces west at x0) and the stepped prize stands north of it (route A's shelf run). */
export const COUNTER = { x0: 12.4, x1: 13.0, z0: 0.8, z1: 3.0, top: 0.95 } as const;
/** The cartons stacked against the counter's front at its north end (route A's first step). */
export const CARTONS = { x0: 12.0, x1: 12.4, z0: 2.5, z1: 2.95, top: 0.35 } as const;
/**
 * The prize stands, south to north along the counter's line, each 0.38 m higher (single full jumps): a plush display, a
 * wooden prize shelf, a tall stock shelf topped with cartons (where the cable line starts).
 */
export const STANDS = [
  { id: 'plush', z0: 3.05, z1: 3.85, top: 1.33, surface: 'cloth' as Surface },
  { id: 'shelf', z0: 3.9, z1: 4.7, top: 1.71, surface: 'wood' as Surface },
  { id: 'stock', z0: 4.75, z1: 5.6, top: 2.09, surface: 'cardboard' as Surface },
] as const;

/** The staff door in the hall's east wall (it stands open into the corridor). */
export const STAFF_DOOR = { z0: 5.0, z1: 5.9, h: 2.0 } as const;
/** The staff corridor and its walls. */
export const CORRIDOR = { x0: 14.2, x1: 15.6, z0: 3.8, z1: 12, wallT: 0.2 } as const;
/** The staff room (its door in the corridor's east wall) and the room south of it (shut, never entered). */
export const STAFF_ROOM = { x0: 15.8, x1: 20, z0: 6.0, z1: 12, door: { z0: 9.4, z1: 10.3, h: 2.0 } } as const;
/** The back exit: a steel door in the north wall at the corridor's end, propped open onto the alley. */
export const BACK_EXIT = { x0: 14.45, x1: 15.35, h: 2.05 } as const;
export const BACK_EXIT_X = (BACK_EXIT.x0 + BACK_EXIT.x1) / 2;

/**
 * Route A's cable line: a taped cable bundle (cloth, quiet) lying in a narrow wire tray, from the stock shelf's top east
 * across the staff walkway, through a sleeved hole over the staff door, to over the corridor's carton rack. Its top is the
 * stock shelf's top (walked onto from it).
 */
export const CABLE = { z: 5.35, x0: 13.02, x1: 15.12, r: 0.022, top: 2.09 } as const;
/** The sleeved hole over the staff door the cable passes (y and z range). */
export const CABLE_HOLE = { y0: 2.02, y1: 2.3, z0: 5.17, z1: 5.53 } as const;
/** The corridor's carton rack under the cable's end (its top cartons), and the lower carton stack north of it. */
export const RACK = { x0: 15.15, x1: 15.6, z0: 4.95, z1: 5.75, top: 1.72 } as const;
export const STACK = { x0: 15.15, x1: 15.6, z0: 5.8, z1: 6.3, top: 0.9 } as const;

/**
 * The tin duct (route B): interior floor `floor`, interior height `h`, interior half width `half`, skin `t`; from its open
 * west mouth at `x0` (over island B's east end) east to its open end `x1` over the staff room's cabinet.
 */
/**
 * (Interior 0.26 m tall: under 0.28 m of ceiling over the pivot the camera takes its tunnel framing, the follow camera rides
 * the duct's rail and the readability lights drop to the rat's back; at 0.34 m the rim light sat against the roof.)
 */
export const DUCT = { z: 8.3, x0: 10.92, x1: 19.35, floor: 2.65, h: 0.26, half: 0.21, t: 0.025 } as const;
/** The electrical conduit up from island B's top past the duct's mouth (route B's pole). */
export const CONDUIT = { x: 10.85, z: DUCT.z, r: 0.022 } as const;
/** The steel cabinet under the duct's end, and the bagman's desk north of it (both in the staff room). */
export const CABINET = { x0: 19.2, x1: 19.9, z0: 8.0, z1: 8.6, top: 1.8 } as const;
export const DESK = { x0: 17.9, x1: 19.4, z0: 8.62, z1: 9.42, top: 0.72 } as const;
/** The cardboard box by the desk's west end (route A's step onto the desk). */
export const DESK_BOX = { x0: 17.45, x1: 17.85, z0: 8.75, z1: 9.15, top: 0.32 } as const;
export const SAFE = { x0: 19.25, x1: 19.9, z0: 11.2, z1: 11.85, h: 0.85 } as const;

// ---- Traversal data -----------------------------------------------------------------------------------------------------

export const PACHINKO_BALANCE: BalanceLine[] = [
  { id: 'cable_line', points: [[CABLE.x0, CABLE.top - CABLE.r, CABLE.z], [CABLE.x1, CABLE.top - CABLE.r, CABLE.z]], radius: CABLE.r, surface: 'cloth' },
];

export const PACHINKO_POLES: ClimbPole[] = [
  {
    // Route B: the conduit from island B's top up past the duct's mouth, climbed on its south side (the walking strip),
    // mantled east into the duct.
    id: 'duct_conduit',
    kind: 'pipe',
    foot: [CONDUIT.x, ISLAND_B.top, CONDUIT.z],
    top: [CONDUIT.x, DUCT.floor, CONDUIT.z],
    radius: CONDUIT.r,
    arc: { mid: Math.PI, half: (70 * Math.PI) / 180 },
    exit: [DUCT.x0 + 0.2, DUCT.floor, DUCT.z],
  },
];

// ---- Anchors ---------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const gapZ = (isl: Island): number => (isl.gap0 + isl.gap1) / 2;

/** Every anchor regions.json lists for the parlour, plus helpers. */
export const PACHINKO_ANCHORS: Record<string, Anchor> = {
  /** Just inside the doorway from the vestibule, facing into the hall (link shotengai.pachinko_entrance). */
  entrance: A(ENTRANCE_X, 0, 0.35, 0, 0.2),
  /** The front aisle, facing island A's south row. */
  machine_row_a: A(6.5, 0, 2.35, 0, 0.25),
  /** The middle aisle, facing island B's south row. */
  machine_row_b: A(6.5, 0, 6.3, 0, 0.25),
  /** The back aisle by the stacked ball boxes behind island B's north row (M11: knock one to keep staff busy). */
  ball_tray: A(5.55, 0, 9.85, Math.PI, 0.3),
  /** In front of the prize counter, facing it. */
  prize_counter: A(11.9, 0, 1.9, HALF_PI, 0.25),
  /** In front of the staff door (hall side), facing it. */
  staff_door: A(13.55, 0, (STAFF_DOOR.z0 + STAFF_DOOR.z1) / 2, HALF_PI, 0.25),
  /** On the bagman's desk by his cigarette box (M11's drop), facing it. */
  staff_desk: A(18.3, DESK.top, 9.02, HALF_PI, 0.3),
  /** At the back exit (link back_alley.arcade_back), facing the door. */
  back_exit: A(BACK_EXIT_X, 0, 11.55, 0, 0.2),
  /** Inside the tin duct over the staff corridor, facing east (on to the staff room). */
  ceiling_duct: A(14.9, DUCT.floor, DUCT.z, HALF_PI, 0.15),
  // Helpers (not in regions.json).
  start: A(ENTRANCE_X, 0, 0.35, 0, 0.2),
  /** Route A: in front of the cartons (facing them), on the counter's north end, the cable line's start, on the rack. */
  a_cartons: A(11.75, 0, (CARTONS.z0 + CARTONS.z1) / 2, HALF_PI),
  a_counter: A((COUNTER.x0 + COUNTER.x1) / 2, COUNTER.top, COUNTER.z1 - 0.25, 0),
  a_line_start: A(12.9, CABLE.top, CABLE.z, HALF_PI),
  a_rack: A((RACK.x0 + RACK.x1) / 2, RACK.top, RACK.z0 + 0.25, 0),
  /** On the corridor floor north of the carton stack, facing north (on to the staff room door). */
  a_corridor: A(14.9, 0, 6.8, 0),
  /** Route B: in the service gap of island B (the chimney), facing east along it; on island B's top by the conduit. */
  b_gap: A(2.35, 0, gapZ(ISLAND_B), HALF_PI),
  b_top: A(10.85, ISLAND_B.top, 8.05, HALF_PI),
  /** On the cabinet under the duct's end. */
  b_cabinet: A(19.4, CABINET.top, 8.3, 0),
  /** P5-075: inside the duct at its far end, over the drop onto the cabinet (M11's crawl step's marker), facing east. */
  duct_end: A(DUCT.x1 - 0.25, DUCT.floor, DUCT.z, HALF_PI, 0.3),
  // M11 (P3-030): the three staff's beats (each a pair walked back and forth), the floor in the desk's lee (the drop's
  // checkpoint, hidden from the bagman by the desk), inside the staff room by its door, the corridor past the camera.
  /** The front aisle's east half (staff 1). */
  m11_staff_f0: A(7.0, 0, 2.2, HALF_PI),
  m11_staff_f1: A(11.4, 0, 2.2, -HALF_PI),
  /** The middle aisle between the islands (staff 2). */
  m11_staff_m0: A(6.2, 0, 6.0, HALF_PI),
  m11_staff_m1: A(11.6, 0, 6.0, -HALF_PI),
  /** The back aisle behind island B, past the ball boxes (staff 3). */
  m11_staff_b0: A(6.6, 0, 10.3, HALF_PI),
  m11_staff_b1: A(12.8, 0, 10.3, -HALF_PI),
  /** On the staff room floor south of the desk (its body hides a rat there from the bagman's chair), facing west. */
  m11_room_out: A(18.4, 0, 8.3, -HALF_PI),
  /** Inside the staff room by its door, facing it (west). */
  m11_room_door: A(16.15, 0, 9.85, -HALF_PI),
  /** On the corridor floor between the staff room door and the back exit, past the camera's eye (its `passed` zone). */
  m11_cam_pass: A(14.95, 0, 11.0, 0),
  // M20 (P3-035): the chase's restart (on the corridor floor north of the carton stack, facing south to the staff door, the
  // thief ahead of him), and the corridor's middle (the ambush beat's marker).
  m20_chase: A(14.9, 0, 7.7, Math.PI, 0.2),
  m20_corridor: A(14.9, 0, 8.4, 0, 0.2),
  /**
   * P7-173: M20 step 1's marker (Anmol 2026-11-10: "standing in the ring nothing happens" at staff_door, on the hall side): just
   * through the staff door on the corridor floor, where the step's floor test (`inBack`) holds, facing north up the corridor.
   */
  m20_staff_in: A(14.85, 0, 5.45, 0, 0.2),
};

/**
 * M11 (P3-030): the CCTV camera over the staff corridor: its lens on the corridor's west wall (the hall's east wall) 2.2 m up
 * and 0.2 m out, north of the duct, facing east into the corridor; it sweeps from the staff room door (north east) to the
 * corridor south (south east). Its cable runs down the wall and 0.6 m north along its foot (the bite, under the lens's blind
 * ring). The bagman's chair (the seat's cushion top) behind the desk, and the cigarette box on the desk in front of him.
 */
export const M11_CCTV = { pos: [EAST_WALL.x1 + 0.2, 2.2, 9.0] as Vec3Tuple, yaw: HALF_PI, cable: { side: -1 as const, run: 0.6 } } as const;
export const M11_CHAIR = { x: 18.55, z: 9.85, seat: 0.52 } as const;
export const M11_CIG_BOX = { x: 18.55, z: 9.05, yaw: 0.3 } as const;

/** Ids regions.json lists for the parlour (the test checks they match). */
export const PACHINKO_ANCHOR_IDS = ['entrance', 'machine_row_a', 'machine_row_b', 'ball_tray', 'prize_counter', 'staff_door', 'staff_desk', 'back_exit', 'ceiling_duct'] as const;

// ---- Ball boxes ------------------------------------------------------------------------------------------------------------

/**
 * Ball boxes (P3-009 BallField): a full stack behind a stool at the back aisle (ball_tray), one more stacked on it, and one on
 * island B's north row ledge (a knock sends it 0.74 m down: a fall spill). Three boxes, 120 balls: a bench of every ball
 * spilled at once costs about 0.7 ms a step (P3-009's sim pairs every awake ball).
 */
export const BALL_BOXES: Array<{ id: string; pos: Vec3Tuple; yaw: number }> = [
  { id: 'box_back_1', pos: [5.25, 0, 9.62], yaw: 0.05 },
  { id: 'box_back_2', pos: [5.25, 0.065, 9.62], yaw: -0.08 },
  { id: 'box_ledge_b', pos: [machineX(ISLAND_B, 6), MACHINE.ledge.top, ISLAND_B.zN + 0.105], yaw: 0 },
];

// ---- Traversal routes (GAME.md "Traversal routes in every region") ---------------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'double_jump' | 'drop' | 'wall_kick' | 'pole' | 'mantle' | 'balance';

/**
 * One leg of a route: from a point to a point (x, y, z: feet), the move, and the surface under the paws. The reach test
 * checks every leg against the built colliders (the feet heights) and the reach rule (a jump rises 0.45 m at most, a
 * double jump 0.72, anything higher than 0.86 over a flat floor only by a climb, a pole, a balance line or a wall kick;
 * no jump gap over 2.1 m).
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
const S = STANDS;
const midX = (COUNTER.x0 + COUNTER.x1) / 2;

/**
 * A "prize shelves and cable line" (quiet, hidden, slow): entrance, along the front aisle to the prize counter, a jump onto
 * the cartons, a double jump onto the counter, three single jumps up the prize stands (plush, wood, cartons), along the
 * cable line over the staff walkway and through the sleeve over the staff door into the corridor, down onto the carton
 * rack, the carton stack and the corridor floor, through the staff room door, a jump onto the box and onto the desk:
 * staff_desk. Cloth, cardboard and wood under the paws, above every eye line from the stands on.
 *
 * B "chimney and duct" (fast, loud): entrance, the west aisle to island B's west end, into its service gap and up it with
 * wall kicks off the machine backs (the chimney), out over the top, a sprint along the steel top to the conduit, up the
 * conduit and into the tin duct's mouth, along the duct over the corridor into the staff room, out of its end onto the
 * steel cabinet, down onto the desk: staff_desk. Steel and tin almost all the way.
 */
export const ROUTES: Record<'A' | 'B', Route> = {
  A: {
    id: 'A',
    name: 'prize shelves and cable line',
    kind: 'quiet',
    from: 'entrance',
    to: 'staff_desk',
    via: ['prize_counter', 'staff_door', 'staff_desk'],
    legs: [
      L('walk', [ENTRANCE_X, 0, 0.35], [11.75, 0, 2.72], 'cloth', 'along the front aisle to the cartons by the prize counter'),
      L('jump', [11.85, 0, 2.72], [12.2, CARTONS.top, 2.72], 'cardboard', 'up onto the cartons'),
      L('double_jump', [12.2, CARTONS.top, 2.72], [midX, COUNTER.top, 2.72], 'wood', 'up onto the counter'),
      L('jump', [midX, COUNTER.top, 2.85], [midX, S[0].top, 3.3], 'cloth', 'up onto the plush stand'),
      L('jump', [midX, S[0].top, 3.7], [midX, S[1].top, 4.15], 'wood', 'up onto the prize shelf'),
      L('jump', [midX, S[1].top, 4.55], [midX, S[2].top, 5.0], 'cardboard', 'up onto the stock shelf'),
      L('balance', [12.9, S[2].top, CABLE.z], [CABLE.x1 - 0.05, CABLE.top, CABLE.z], 'cloth', 'along the cable line over the staff walkway and through the sleeve over the staff door'),
      L('drop', [CABLE.x1, CABLE.top, CABLE.z], [15.37, RACK.top, 5.4], 'cardboard', 'off the line onto the carton rack'),
      L('drop', [15.37, RACK.top, 5.65], [15.37, STACK.top, 6.0], 'cardboard', 'down onto the carton stack'),
      L('drop', [15.25, STACK.top, 6.2], [14.9, 0, 6.8], 'tile', 'down onto the corridor floor'),
      L('sneak', [14.9, 0, 6.8], [17.2, 0, 8.95], 'tile', 'north along the corridor, through the staff room door'),
      L('jump', [17.2, 0, 8.95], [17.65, DESK_BOX.top, 8.95], 'cardboard', 'up onto the box by the desk'),
      L('jump', [17.65, DESK_BOX.top, 8.95], [18.3, DESK.top, 9.02], 'wood', 'up onto the desk'),
    ],
  },
  B: {
    id: 'B',
    name: 'chimney and duct',
    kind: 'loud',
    from: 'entrance',
    to: 'staff_desk',
    via: ['machine_row_b', 'ceiling_duct', 'staff_desk'],
    legs: [
      L('walk', [ENTRANCE_X, 0, 0.35], [2.35, 0, gapZ(ISLAND_B)], 'cloth', 'up the west aisle into island B service gap'),
      L('wall_kick', [2.45, 0, gapZ(ISLAND_B)], [2.6, ISLAND_B.top, 8.45], 'metal', 'up the 0.4 m chimney between the machine backs, kicking off each, the double jump over the top'),
      L('sprint', [2.6, ISLAND_B.top, 8.45], [10.6, ISLAND_B.top, 8.2], 'metal', 'east along the steel top (over the covered gap past the chimney)'),
      L('pole', [CONDUIT.x, ISLAND_B.top, CONDUIT.z - 0.06], [CONDUIT.x, DUCT.floor, CONDUIT.z - 0.06], 'metal', 'up the conduit'),
      L('mantle', [CONDUIT.x, DUCT.floor, CONDUIT.z - 0.06], [DUCT.x0 + 0.2, DUCT.floor, DUCT.z], 'metal', 'into the duct mouth'),
      L('walk', [DUCT.x0 + 0.2, DUCT.floor, DUCT.z], [DUCT.x1 - 0.05, DUCT.floor, DUCT.z], 'metal', 'along the tin duct over the corridor into the staff room'),
      L('drop', [DUCT.x1, DUCT.floor, DUCT.z], [19.45, CABINET.top, DUCT.z], 'metal', 'out of the end onto the steel cabinet'),
      L('drop', [19.3, CABINET.top, 8.55], [19.3, DESK.top, 8.8], 'wood', 'off the cabinet onto the desk'),
      L('walk', [19.3, DESK.top, 8.8], [18.3, DESK.top, 9.02], 'wood', 'across the desk to the cigarette box'),
    ],
  },
};
