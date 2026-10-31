import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { SwingCord } from '../../../systems/swing';
import type { Surface } from '../../../systems/noise';

/**
 * The Kurohama Police Station interior (regions.json "koban", P5-017 part 1), night, rain. Every number of the layout, meters,
 * world space. The corner police box belongs to the held back M15; part 2 (P5-018) builds Mori's desk, the evidence room, the
 * lockers, the keypad and the exit vent's connector in the space this part leaves for them.
 *
 * x runs west to east, z south to north, y up (y 0 is the floors). Yaw 0 faces +z (north), HALF_PI faces +x (east).
 *
 *   The alley nook (x -1.6 to -0.15, z 4.4 to 10.6): the covered gap behind the station off the back alley, wet concrete under
 *     a tin canopy. Haru starts here (`station_vent`). Vent A is up the cable conduit on the station's west wall (a hole high in
 *     the wall at the office's north west corner); vent B is low in the same wall where the radiator pipe goes through into the
 *     interrogation room. `exit_vent` is the grille in the nook's north wall to the back alley (part 2 builds its connector).
 *   The office floor (x 0 to 8.2, z 0 to 5.45): vinyl, two rain windows in the south wall. A desk island of six steel desks
 *     (two rows back to back), the file aisle between two rows of grey filing cabinets (a ceiling fan's pull chain hangs over it,
 *     a data cable is strung across its west end), Mori's corner desk (part 2 fills it), a coat stand by the hall door. The
 *     insulated ceiling duct from vent A runs east along the north wall, through the wall into the lobby.
 *   The lobby (x 8.35 to 11.6, z 0 to 5.45): the glass front door to the street (`koban_door`), the front counter on the west
 *     wall, a waiting bench on the north wall, the stairs up along the east wall (bottom at the north end), a camera.
 *   The hall (x 3.75 to 11.6, z 5.6 to 7.2): two cameras, one on each end wall. Doors: the interrogation room (its west end
 *     wall), the office, the camera room, the lobby, the evidence wing (part 2: the hall's end before it is `hall_end`).
 *   The interrogation room (x 0 to 3.6, z 5.6 to 11): a table and two chairs, the one way mirror, the radiator over vent B.
 *   The camera room (x 3.75 to 6.6, z 7.35 to 11): the monitor bank, the recorder rack with the feed cable over its top
 *     (gnawed, all three cameras go dark), a transfer grille low in its wall to the interrogation room.
 *   The evidence wing (x 6.75 to 11.6, z 7.35 to 11): part 2. Built here as a closed shell behind its door.
 */

export const HALF_PI = Math.PI / 2;

/** Wall thickness, ceiling height. */
export const WALL = 0.15;
export const CEIL = 3.0;
/** The building's inside faces. */
export const BLD = { x0: 0, x1: 11.6, z0: 0, z1: 11.0 } as const;

export const OFFICE = { x0: 0, x1: 8.2, z0: 0, z1: 5.45 } as const;
export const LOBBY = { x0: 8.35, x1: 11.6, z0: 0, z1: 5.45 } as const;
/** The wall between the office (west) and the lobby (east), its door (z). */
export const W_OL = { x0: 8.2, x1: 8.35, door: [3.9, 4.7] as const } as const;
export const HALL = { x0: 3.75, x1: 11.6, z0: 5.6, z1: 7.2 } as const;
/** The wall south of the hall (the office's and the lobby's north wall), its doors (x): office, lobby. */
export const W_S = { z0: 5.45, z1: 5.6, office: [4.2, 5.0] as const, lobby: [10.75, 11.55] as const } as const;
export const INTERROG = { x0: 0, x1: 3.6, z0: 5.6, z1: 11.0 } as const;
/** The interrogation room's east wall (the hall's west end wall, then the camera room's west wall): its door (z), the grille. */
export const W_IH = { x0: 3.6, x1: 3.75, door: [5.75, 6.55] as const } as const;
export const CAMROOM = { x0: 3.75, x1: 6.6, z0: 7.35, z1: 11.0 } as const;
/** The hall's north wall (z), its doors (x): the camera room's (open) and the evidence wing's (shut, part 2). */
export const W_N = { z0: 7.2, z1: 7.35, cam: [5.4, 6.2] as const, evidence: [10.4, 11.3] as const } as const;
/** The wall between the camera room and the evidence wing. */
export const W_CE = { x0: 6.6, x1: 6.75 } as const;
export const WING = { x0: 6.75, x1: 11.6, z0: 7.35, z1: 11.0 } as const;
export const DOOR_H = 2.1;

/** The covered alley nook outside the west wall, its block wall (west), the canopy. */
export const NOOK = { x0: -1.6, x1: -WALL, z0: 4.4, z1: 10.6, wallTop: 2.6, canopy: 3.05 } as const;

// ---- Entrances -------------------------------------------------------------------------------------------------------------

/**
 * Vent A: the intake hole high in the west wall (the office's north west corner), the duct's mouth. Its floor is level with the
 * duct's top. The cable conduit (a climbing pole) runs up the outside wall just west of it and bends into the wall under it.
 */
export const DUCT = { x0: 0, x1: 11.35, z0: 4.8, z1: 5.2, y0: 2.25, top: 2.55 } as const;
export const DUCT_Z = (DUCT.z0 + DUCT.z1) / 2;
export const VENT_A = { z0: DUCT_Z - 0.17, z1: DUCT_Z + 0.17, y0: DUCT.top, y1: DUCT.top + 0.34 } as const;
export const CONDUIT = { x: -WALL - 0.07, z: DUCT_Z, r: 0.022 } as const;
/**
 * Vent B: the gap round the radiator's feed pipe low in the west wall into the interrogation room (a squeeze), the radiator
 * over the inside mouth.
 */
export const VENT_B = { z: 9.0, w: 0.16, h: 0.1 } as const;
export const RADIATOR = { x0: 0.03, x1: 0.15, z0: 8.4, z1: 9.6, y0: 0.15, y1: 0.72 } as const;
/** The transfer grille low in the interrogation room's east wall into the camera room (a squeeze). */
export const GRILLE = { z: 10.3, w: 0.2, h: 0.1 } as const;
/** The exit vent in the nook's north wall (to the back alley; part 2 builds the connector). */
export const EXIT_VENT = { x: -0.85, w: 0.34, h: 0.26 } as const;

// ---- Furniture -------------------------------------------------------------------------------------------------------------

/** Steel desks: top height, depth, width. The desk island: `ISLAND.xs` desk starts, the south row's and the north row's z. */
export const DESK = { top: 0.74, d: 0.7, w: 1.4, leg: 0.035, panelY0: 0.3 } as const;
export const ISLAND = { xs: [0.8, 2.2, 3.6] as const, zS: 1.5, zN: 2.25 } as const;
export const ISLAND_X1 = ISLAND.xs[2] + DESK.w;
/** Mori's corner desk (part 2 gives it the drawer, the notebook and the pinboard). */
export const MORI_DESK = { x0: 6.4, x1: 7.8, z0: 0.9, z1: 1.6 } as const;
/**
 * The filing cabinets: row A (south of the aisle, its gap the hide), row B against the north wall; 4 drawer cabinets 1.32 m tall,
 * 0.45 deep. The file aisle runs east west between them to the lobby door.
 */
export const FILES = { x0: 5.5, x1: 7.9, top: 1.32, aZ: [3.55, 4.0] as const, bZ: [4.95, 5.4] as const, gap: [6.66, 6.78] as const } as const;
export const AISLE = { z0: FILES.aZ[1], z1: FILES.bZ[0] } as const;
/** The ceiling fan over the file aisle and its pull chain (a swing cord). */
export const FAN = { x: 6.9, z: (AISLE.z0 + AISLE.z1) / 2, body: 2.78, chain: 1.15 } as const;
export const COAT_STAND = { x: 3.62, z: 4.95 } as const;
/** File boxes stacked across the file aisle's east end (route B hops over them). */
export const FILE_BOXES = { x0: 7.45, x1: 7.85, top: 0.3 } as const;
/** The front counter on the lobby's west wall, the waiting bench on its north wall. */
export const COUNTER = { x0: LOBBY.x0, x1: 8.95, z0: 0.5, z1: 3.2, top: 1.0 } as const;
export const BENCH = { x0: 8.6, x1: 9.9, z0: 4.98, z1: 5.4, seat: 0.42 } as const;
export const FRONT_DOOR = { x0: 9.0, x1: 10.2, h: 2.1 } as const;
/**
 * The stairs up along the lobby's east wall: the bottom step at the north end (z 4.3 to 4.6, a landing's room left before the
 * lobby's door to the hall), rising south, `n` steps; the stairwell opens over the upper steps (`well`).
 */
export const STAIR = { x0: 10.6, x1: 11.6, bottom: 4.6, tread: 0.3, rise: 0.2, n: 13, well: { z0: 0.0, z1: 2.2, top: 4.3 } } as const;
export const stepTop = (k: number): number => STAIR.rise * (k + 1);
export const stepZ = (k: number): [number, number] => [STAIR.bottom - STAIR.tread * (k + 1), STAIR.bottom - STAIR.tread * k];
export const STAIR_X = (STAIR.x0 + STAIR.x1) / 2;
/** The interrogation room: the table, the one way mirror (on its east wall). */
export const TABLE = { x0: 1.2, x1: 2.4, z0: 8.4, z1: 9.2, top: 0.75 } as const;
export const MIRROR = { z0: 8.2, z1: 9.9, y0: 1.0, y1: 2.0 } as const;
/** The camera room: the monitor desk on its north wall, the recorder rack on its east wall (the feed cable over its top). */
export const MON_DESK = { x0: 4.0, x1: 6.3, z0: 10.3, z1: 10.95, top: 0.74 } as const;
export const RACK = { x0: 6.0, x1: 6.58, z0: 8.55, z1: 9.1, top: 0.36 } as const;
/** The feed cable's bite on the rack's top. */
export const FEED_BITE: Vec3Tuple = [6.28, RACK.top, 8.83];
export const FEED_ID = 'koban_feed_cable';

// ---- Traversal data --------------------------------------------------------------------------------------------------------

/** Route A's climb: the cable conduit up the outside of the west wall to vent A, mantled east into the duct's mouth. */
export const KOBAN_POLES: ClimbPole[] = [
  {
    id: 'vent_conduit',
    kind: 'pipe',
    foot: [CONDUIT.x, 0, CONDUIT.z],
    top: [CONDUIT.x, DUCT.top, CONDUIT.z],
    radius: CONDUIT.r,
    // Climbed on its south side (the wall is east of it), mantled east into the vent.
    arc: { mid: Math.PI, half: (70 * Math.PI) / 180 },
    exit: [0.08, DUCT.top, DUCT_Z],
  },
];

/**
 * Balance lines. The ceiling pipe (route A): from the duct's south face over the stairs (metal). The data cable: strung across
 * the file aisle's west end from row A's top to row B's (cloth sheathed: quiet).
 */
export const PIPE = { x: STAIR_X, r: 0.03, z0: DUCT.z0 - 0.03, z1: 1.75 } as const;
export const PIPE_Y = DUCT.top - PIPE.r;
/** The stair step under the pipe's end (route A drops onto it). */
export const PIPE_STEP = Math.floor((STAIR.bottom - PIPE.z1) / STAIR.tread);
export const CABLE = { x: FILES.x0 + 0.22, r: 0.008 } as const;
export const KOBAN_BALANCE: BalanceLine[] = [
  { id: 'ceiling_pipe', points: [[PIPE.x, PIPE_Y, PIPE.z0], [PIPE.x, PIPE_Y, PIPE.z1]], radius: PIPE.r, surface: 'metal' },
  { id: 'data_cable', points: [[CABLE.x, FILES.top - CABLE.r, FILES.aZ[1] + 0.01], [CABLE.x, FILES.top - CABLE.r, FILES.bZ[0] - 0.01]], radius: CABLE.r, surface: 'cloth' },
];

/** The ceiling fan's pull chain over the file aisle (a swing cord, metal). */
export const KOBAN_CORDS: SwingCord[] = [{ id: 'fan_chain', pivot: [FAN.x, FAN.body, FAN.z], length: FAN.chain, surface: 'metal', radius: 0.0035, color: 0x9a948a, glow: 0x2a2620 }];

/** Vent B (the radiator pipe's gap through the west wall) and the transfer grille (interrogation room to camera room). */
export const KOBAN_SQUEEZE: SqueezeGap[] = [
  { id: 'vent_b', a: [-WALL - 0.04, 0, VENT_B.z], b: [0.04, 0, VENT_B.z], height: 0.09, width: VENT_B.w },
  { id: 'transfer_grille', a: [W_IH.x0 - 0.04, 0, GRILLE.z], b: [W_IH.x1 + 0.04, 0, GRILLE.z], height: 0.09, width: GRILLE.w },
];

/** Hide spots: every room has one (the nook, the office, the lobby, the hall, the interrogation room, the camera room). */
export const KOBAN_HIDE_SPOTS: HideSpot[] = [
  { id: 'hide_nook_boxes', kind: 'paper', pos: [-1.25, 0, 9.55], radius: 0.16, roomy: true },
  { id: 'hide_desk_w', kind: 'under', pos: [1.5, 0, ISLAND.zS + 0.38], radius: 0.16, along: HALF_PI },
  { id: 'hide_desk_e', kind: 'under', pos: [4.3, 0, ISLAND.zN + 0.32], radius: 0.16, along: HALF_PI },
  { id: 'hide_file_gap', kind: 'under', pos: [(FILES.gap[0] + FILES.gap[1]) / 2, 0, (FILES.aZ[0] + FILES.aZ[1]) / 2], radius: 0.1, along: 0 },
  { id: 'hide_coat_stand', kind: 'cloth', pos: [COAT_STAND.x - 0.08, 0, COAT_STAND.z - 0.13], radius: 0.12 },
  { id: 'hide_lobby_bench', kind: 'under', pos: [9.25, 0, (BENCH.z0 + BENCH.z1) / 2], radius: 0.16, along: HALF_PI },
  { id: 'hide_hall_bench', kind: 'under', pos: [8.2, 0, 6.98], radius: 0.14, along: HALF_PI },
  { id: 'hide_interrog_table', kind: 'under', pos: [(TABLE.x0 + TABLE.x1) / 2, 0, (TABLE.z0 + TABLE.z1) / 2], radius: 0.16, along: HALF_PI },
  { id: 'hide_monitor_desk', kind: 'under', pos: [5.0, 0, 10.62], radius: 0.16, along: HALF_PI },
];
/** Which room each hide spot is in (the test checks every room has one). */
export const HIDE_ROOMS: Record<string, string> = {
  hide_nook_boxes: 'nook',
  hide_desk_w: 'office',
  hide_desk_e: 'office',
  hide_file_gap: 'office',
  hide_coat_stand: 'office',
  hide_lobby_bench: 'lobby',
  hide_hall_bench: 'hall',
  hide_interrog_table: 'interrogation',
  hide_monitor_desk: 'camera_room',
};

// ---- Cameras ---------------------------------------------------------------------------------------------------------------

/**
 * The three CCTV cameras (P3-010 rules): lens 2.2 m up, 0.2 m out from its wall, the base heading out of the wall. Two on the
 * hall's end walls looking down it (the hall's middle is in both), one on the lobby's west wall over the counter looking at
 * the stairs. Each has its own cable (gnawable, P3 rules); the feed cable in the camera room blinds all three.
 */
export interface KobanCamera {
  id: string;
  lens: Vec3Tuple;
  yaw: number;
  /** Cable side (+1 left of the heading, -1 right) and run (m). */
  side: 1 | -1;
  run: number;
  phase: number;
}
const LOBBY_CAM_YAW = (125 * Math.PI) / 180;
export const KOBAN_CAMERAS: KobanCamera[] = [
  { id: 'cam_hall_w', lens: [W_IH.x1 + 0.2, 2.2, 6.95], yaw: HALF_PI, side: -1, run: 0.2, phase: 0 },
  { id: 'cam_hall_e', lens: [HALL.x1 - 0.2, 2.2, 6.75], yaw: -HALF_PI, side: 1, run: 0.4, phase: 3.2 },
  // The lobby's camera turned 35 degrees south of square to the wall (a swivel bracket): the stairs and the front door, not
  // the lobby's door to the hall or the bench under the duct.
  { id: 'cam_lobby', lens: [LOBBY.x0 + 0.012 + 0.188 * Math.sin(LOBBY_CAM_YAW), 2.2, 3.65 + 0.188 * Math.cos(LOBBY_CAM_YAW)], yaw: LOBBY_CAM_YAW, side: -1, run: 0.25, phase: 5.6 },
];

// ---- Anchors ---------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/** The ids regions.json lists for koban (part 1 builds the station's, part 2 fills the rest; all stand on floors now). */
export const KOBAN_ANCHOR_IDS = ['koban_door', 'officer_desk', 'evidence_drawer', 'station_vent', 'office_floor', 'mori_desk', 'evidence_room', 'keypad', 'lockers', 'camera_room', 'exit_vent'] as const;

export const KOBAN_ANCHORS: Record<string, Anchor> = {
  /** Inside the glass front door to the street, facing into the lobby (the shotengai link: a stub). */
  koban_door: A((FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, 0, 0.45, 0, 0.12),
  /** Part 2 / M15 stubs: the front counter (the duty officer's desk) and its drawer. */
  officer_desk: A(9.3, 0, 1.9, -HALF_PI, 0.1),
  evidence_drawer: A(9.2, 0, 1.0, -HALF_PI, 0.1),
  /** M35's start: in the alley nook between the two vents, facing the station's west wall. */
  station_vent: A(-0.75, 0, 7.2, HALF_PI, 0.15),
  /** The office floor north of the desk island, facing east down the room. */
  office_floor: A(3.2, 0, 3.4, HALF_PI, 0.1),
  /** Part 2: Mori's corner desk (in front of it), the evidence room, its keypad, the lockers. */
  mori_desk: A((MORI_DESK.x0 + MORI_DESK.x1) / 2, 0, MORI_DESK.z1 + 0.35, Math.PI, 0.1),
  evidence_room: A(9.0, 0, 9.4, 0, 0.1),
  keypad: A((W_N.evidence[0] + W_N.evidence[1]) / 2, 0, 7.95, 0, 0.1),
  lockers: A(9.0, 0, 10.4, 0, 0.1),
  /** In the camera room in front of the recorder rack, facing it. */
  camera_room: A(5.6, 0, 8.83, HALF_PI, 0.12),
  /** At the grille in the nook's north wall (the back alley link; part 2 builds its connector). */
  exit_vent: A(EXIT_VENT.x, 0, NOOK.z1 - 0.25, 0, 0.12),
  // Helpers (not in regions.json).
  start: A(-0.75, 0, 7.2, HALF_PI, 0.15),
  /** Vent A: at the conduit's foot (outside), on the duct's top inside the office (the far end's marker). */
  vent_a: A(CONDUIT.x - 0.02, 0, CONDUIT.z - 0.12, 0, 0.3),
  vent_a_in: A(0.45, DUCT.top, DUCT_Z, HALF_PI, 0.2),
  /** Vent B: at the gap in the alley wall (outside), out from under the radiator inside (the far end's marker). */
  vent_b: A(-WALL - 0.14, 0, VENT_B.z, HALF_PI, 0.15),
  vent_b_in: A(0.35, 0, VENT_B.z, HALF_PI, 0.15),
  /** The hall before the evidence wing's door (under the east camera: its blind ring): every route's goal. */
  hall_end: A((W_N.evidence[0] + W_N.evidence[1]) / 2, 0, 6.85, 0, 0.12),
  /** Route A: on the duct where the pipe leaves it; on the stair step under the pipe's end; at the stairs' foot. */
  a_pipe: A(PIPE.x, DUCT.top, DUCT.z0 + 0.08, Math.PI, 0.2),
  a_step: A(PIPE.x, stepTop(PIPE_STEP), PIPE.z1, 0, 0.2),
  a_stair_foot: A(PIPE.x, 0, STAIR.bottom + 0.2, 0, 0.12),
  /** Route C: in the camera room at the grille, on the rack at the bite, at the camera room's door. */
  c_grille: A(W_IH.x1 + 0.25, 0, GRILLE.z, HALF_PI, 0.12),
  c_rack: A(FEED_BITE[0] - 0.08, RACK.top, FEED_BITE[2], HALF_PI, 0.15),
  c_door: A((W_N.cam[0] + W_N.cam[1]) / 2, 0, W_N.z1 + 0.2, Math.PI, 0.12),
  /** The hall's middle (between the end cameras), the interrogation room's middle. */
  hall_mid: A((HALL.x0 + HALL.x1) / 2, 0, 6.4, HALF_PI, 0.12),
  interrogation: A(2.0, 0, 7.6, 0, 0.12),
  /** The file aisle (west end, by the cable), row A's top by the fan chain. */
  file_aisle: A(FILES.x0 + 0.5, 0, (AISLE.z0 + AISLE.z1) / 2, HALF_PI, 0.12),
  file_top_a: A(FAN.x, FILES.top, FILES.aZ[1] - 0.12, 0, 0.25),
  // The officers' lanes (P5-019 spawns them): the desk sitter, the hall pair, the door watcher.
  off_desk: A(2.9, 0, 0.8, 0),
  off_desk_window: A(3.9, 0, 0.55, Math.PI),
  off_hall_w: A(4.6, 0, 6.4, HALF_PI),
  off_hall_e: A(10.0, 0, 6.4, -HALF_PI),
  off_lobby: A(9.9, 0, 3.6, Math.PI),
  off_door: A(9.6, 0, 1.2, Math.PI),
  off_files: A(5.2, 0, (AISLE.z0 + AISLE.z1) / 2, HALF_PI),
};

/** The three officers' lanes (anchor names; P5-019 spawns them): the desk sitter's stretch, the hall pair's beat, the door watch. */
export const OFFICER_LANES: Record<'desk' | 'hall' | 'door', readonly string[]> = {
  desk: ['off_desk', 'off_desk_window', 'off_files'],
  hall: ['off_hall_w', 'off_hall_e', 'off_lobby'],
  door: ['off_door', 'off_lobby'],
};

// ---- Traversal routes (GAME.md "Traversal routes in every region") --------------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'drop' | 'pole' | 'mantle' | 'balance' | 'squeeze' | 'swing';

export interface RouteLeg {
  move: RouteMove;
  from: Vec3Tuple;
  to: Vec3Tuple;
  surface: Surface;
  note: string;
}

export interface Route {
  id: 'A' | 'B' | 'C';
  name: string;
  kind: 'high' | 'low' | 'blind';
  from: string;
  to: string;
  via: string[];
  legs: RouteLeg[];
}

const L = (move: RouteMove, from: Vec3Tuple, to: Vec3Tuple, surface: Surface, note: string): RouteLeg => ({ move, from, to, surface, note });
const anc = (id: string): Vec3Tuple => KOBAN_ANCHORS[id]?.pos as Vec3Tuple;
const IN_LOBBY_DOOR: Vec3Tuple = [(W_S.lobby[0] + W_S.lobby[1]) / 2, 0, W_S.z0 - 0.2];
const OUT_LOBBY_DOOR: Vec3Tuple = [(W_S.lobby[0] + W_S.lobby[1]) / 2, 0, W_S.z1 + 0.2];
const UNDER_DESKS_Z = ISLAND.zS + 0.38;

/**
 * A "ceiling duct and pipe" (high, quiet; the cameras see only the stairs): station_vent, up the cable conduit (a pole) on the
 * west wall, into vent A (a mantle), east along the insulated duct's top over the office and through the wall into the lobby,
 * the ceiling pipe (balance) south over the stairs, a drop onto the stair under its end, down the stairs (drops), through the
 * lobby door to hall_end.
 * B "under the desks" (low, slow, hidden): station_vent, the squeeze through vent B beside the radiator pipe into the
 * interrogation room (interrogation), out of its door into the hall's west end (the camera's blind ring), into the office
 * (office_floor) and under the desk island, the file aisle, the lobby door, under the waiting bench, the lobby door into the
 * hall: hall_end.
 * C "camera room" (blind the cameras, then walk the halls): station_vent, vent B, the transfer grille (a squeeze) into the
 * camera room (camera_room), a hop onto the recorder rack and the feed cable gnawed (all three cameras off), down, out of the
 * camera room's door and east down the hall: hall_end.
 */
export const ROUTES: Record<'A' | 'B' | 'C', Route> = {
  A: {
    id: 'A',
    name: 'ceiling duct and pipe',
    kind: 'high',
    from: 'station_vent',
    to: 'hall_end',
    via: ['vent_a', 'vent_a_in'],
    legs: [
      L('walk', anc('station_vent'), anc('vent_a'), 'concrete', "south along the nook's wet concrete to the conduit's foot"),
      L('pole', [CONDUIT.x, 0, CONDUIT.z - 0.07], [CONDUIT.x, DUCT.top, CONDUIT.z - 0.07], 'metal', 'up the cable conduit on the west wall (a pole)'),
      L('mantle', [CONDUIT.x, DUCT.top, CONDUIT.z - 0.07], [0.08, DUCT.top, DUCT_Z], 'metal', "east into vent A's mouth"),
      L('sneak', [0.08, DUCT.top, DUCT_Z], [PIPE.x, DUCT.top, DUCT_Z], 'cloth', "east along the insulated duct's top over the office, through the wall into the lobby"),
      L('sneak', [PIPE.x, DUCT.top, DUCT_Z], anc('a_pipe'), 'cloth', "to the duct's south edge where the pipe leaves it"),
      L('balance', [PIPE.x, DUCT.top, PIPE.z0], [PIPE.x, DUCT.top, PIPE.z1 + 0.04], 'metal', 'south along the ceiling pipe over the stairs (balance)'),
      L('drop', [PIPE.x, DUCT.top, PIPE.z1 + 0.04], anc('a_step'), 'tile', "off the pipe's end onto the stair under it"),
      ...Array.from({ length: PIPE_STEP }, (_, j) => {
        const k = PIPE_STEP - j;
        return L('drop', [PIPE.x, stepTop(k), stepZ(k)[0] + 0.15], [PIPE.x, stepTop(k - 1), stepZ(k - 1)[0] + 0.15], 'tile', 'down the stairs (seen by the lobby camera)');
      }),
      L('drop', [PIPE.x, stepTop(0), stepZ(0)[0] + 0.15], anc('a_stair_foot'), 'tile', "off the bottom stair step onto the lobby's vinyl"),
      L('sneak', anc('a_stair_foot'), IN_LOBBY_DOOR, 'tile', 'to the lobby door (the east camera is blind under itself)'),
      L('sneak', OUT_LOBBY_DOOR, anc('hall_end'), 'tile', 'through it to the hall before the evidence wing: hall_end'),
    ],
  },
  B: {
    id: 'B',
    name: 'under the desks',
    kind: 'low',
    from: 'station_vent',
    to: 'hall_end',
    via: ['vent_b', 'vent_b_in', 'interrogation', 'office_floor'],
    legs: [
      L('walk', anc('station_vent'), anc('vent_b'), 'concrete', 'north along the nook to the gap in the wall'),
      L('squeeze', [-WALL - 0.04, 0, VENT_B.z], [0.04, 0, VENT_B.z], 'metal', "through vent B beside the radiator's pipe (a squeeze)"),
      L('sneak', [0.04, 0, VENT_B.z], anc('vent_b_in'), 'tile', 'out from under the radiator'),
      L('sneak', anc('vent_b_in'), anc('interrogation'), 'tile', 'across the interrogation room: interrogation'),
      L('sneak', anc('interrogation'), [W_IH.x0 - 0.2, 0, 6.15], 'tile', 'to its door'),
      L('sneak', [W_IH.x1 + 0.2, 0, 6.15], [4.45, 0, W_S.z1 + 0.2], 'tile', "out into the hall's west end (under the west camera: its blind ring)"),
      L('sneak', [4.45, 0, W_S.z0 - 0.2], anc('office_floor'), 'tile', 'into the office: office_floor'),
      L('sneak', anc('office_floor'), [0.6, 0, UNDER_DESKS_Z], 'tile', 'round the desk island to its west end'),
      L('sneak', [0.6, 0, UNDER_DESKS_Z], [ISLAND_X1 + 0.2, 0, UNDER_DESKS_Z], 'tile', 'east under the desk island (low, slow, hidden)'),
      L('sneak', [ISLAND_X1 + 0.2, 0, UNDER_DESKS_Z], [FILES.x0 - 0.2, 0, (AISLE.z0 + AISLE.z1) / 2], 'tile', 'north to the file aisle'),
      L('sneak', [FILES.x0 - 0.2, 0, (AISLE.z0 + AISLE.z1) / 2], [FILE_BOXES.x0 - 0.2, 0, (AISLE.z0 + AISLE.z1) / 2], 'tile', 'east down the file aisle'),
      L('jump', [FILE_BOXES.x0 - 0.2, 0, (AISLE.z0 + AISLE.z1) / 2], [(FILE_BOXES.x0 + FILE_BOXES.x1) / 2, FILE_BOXES.top, (AISLE.z0 + AISLE.z1) / 2], 'cardboard', 'a hop onto the file boxes stacked across its end'),
      L('drop', [(FILE_BOXES.x0 + FILE_BOXES.x1) / 2, FILE_BOXES.top, (AISLE.z0 + AISLE.z1) / 2], [W_OL.x0 - 0.15, 0, 4.35], 'tile', 'down off them by the lobby door'),
      L('sneak', [W_OL.x1 + 0.25, 0, 4.3], [8.8, 0, 5.18], 'tile', 'into the lobby, to the waiting bench on the north wall'),
      L('sneak', [8.8, 0, 5.18], [9.75, 0, 5.18], 'tile', 'under the waiting bench'),
      L('sneak', [9.75, 0, 5.18], IN_LOBBY_DOOR, 'tile', 'to the lobby door'),
      L('sneak', OUT_LOBBY_DOOR, anc('hall_end'), 'tile', 'through it to the hall before the evidence wing: hall_end'),
    ],
  },
  C: {
    id: 'C',
    name: 'camera room',
    kind: 'blind',
    from: 'station_vent',
    to: 'hall_end',
    via: ['vent_b', 'interrogation', 'camera_room'],
    legs: [
      L('walk', anc('station_vent'), anc('vent_b'), 'concrete', 'north along the nook to the gap in the wall'),
      L('squeeze', [-WALL - 0.04, 0, VENT_B.z], [0.04, 0, VENT_B.z], 'metal', "through vent B beside the radiator's pipe (a squeeze)"),
      L('sneak', [0.04, 0, VENT_B.z], anc('vent_b_in'), 'tile', 'out from under the radiator'),
      L('sneak', anc('vent_b_in'), [W_IH.x0 - 0.04, 0, GRILLE.z], 'tile', "across the interrogation room (interrogation) to the transfer grille"),
      L('squeeze', [W_IH.x0 - 0.04, 0, GRILLE.z], [W_IH.x1 + 0.04, 0, GRILLE.z], 'metal', 'through the transfer grille into the camera room (a squeeze)'),
      L('sneak', [W_IH.x1 + 0.04, 0, GRILLE.z], anc('camera_room'), 'tile', 'to the recorder rack: camera_room'),
      L('jump', anc('camera_room'), anc('c_rack'), 'metal', "a hop onto the rack's top; gnaw the feed cable (all three cameras go dark)"),
      L('drop', anc('c_rack'), [5.75, 0, 8.6], 'tile', 'down off the rack'),
      L('walk', [5.75, 0, 8.6], anc('c_door'), 'tile', "to the camera room's door"),
      L('walk', [(W_N.cam[0] + W_N.cam[1]) / 2, 0, W_N.z0 - 0.2], anc('hall_mid'), 'tile', 'out into the hall: east down it past the blinded cameras'),
      L('walk', anc('hall_mid'), anc('hall_end'), 'tile', 'hall_end'),
    ],
  },
};
