import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { SwingCord } from '../../../systems/swing';
import type { Surface } from '../../../systems/noise';
import { KEYPAD, platePitch, type EntryZone } from '../../../systems/heist';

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
/** The exit vent in the nook's north wall (P5-018: the link to the back alley through conn_koban_alley). */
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

// ---- Part 2 (P5-018): Mori's desk, the evidence wing, the exit vent -------------------------------------------------------

/**
 * Mori's desk's pedestal (its east end, the drawers under the top) and the heist drawer (`HeistSet`, P5-015) at its foot,
 * facing south (the chair side): the keypad cover tag stands in its tray beside his notebook. `y0` is the drawer's bottom.
 */
export const MORI_PED = { x0: MORI_DESK.x1 - 0.42, x1: MORI_DESK.x1 } as const;
export const MORI_DRAWER = { w: 0.36, h: 0.22, d: 0.5, y0: 0.035 } as const;
export const MORI_DRAWER_X = (MORI_PED.x0 + MORI_PED.x1) / 2;
/**
 * Mori's chair, pushed west of the pedestal (the drawer slides out past it). P5-019: close enough that Mori sitting in it hears
 * his drawer pulled (0.5 m, his ears x1.3): the drawer waits for his coffee run.
 */
export const MORI_CHAIR = { x: MORI_DESK.x0 + 0.66, z: MORI_DESK.z0 - 0.42 } as const;
/**
 * P5-019: the seat heights the desk officer and Mori sit at (`HumanSpawn.seat.seat`): the office chairs' cushion is 0.41 to 0.49 m
 * up; a little over its top so the jacket skirt and the coat tails stay inside the cushion (`seatedPose.test.ts`).
 */
export const STAFF_SEAT = { officer: 0.51, mori: 0.51 } as const;
/** P5-019: the low steel cabinet under the office's south wall, east of the second window: the kettle (Mori's coffee run). */
export const KETTLE = { x0: 5.25, x1: 5.75, z0: 0.03, z1: 0.43, top: 0.76 } as const;
/** The pinboard on the office's east wall beside Mori's desk (the M26 'S' page pinned on it). */
export const PINBOARD = { z0: 0.35, z1: 1.55, y0: 1.0, y1: 1.7 } as const;

/**
 * The evidence wing (x 6.75 to 11.6, z 7.35 to 11): the evidence room west (`EV_ROOM`) and the evidence corridor east
 * (`EV_CORR`, in from the hall's wing door), the wall between them with the keypad door (`W_EV.door`, z). The keypad door
 * slides south along the corridor's face of that wall (`EV_DOOR_SLIDE` m); the hall's wing door stands open into the corridor
 * (hinged on its west jamb).
 */
export const W_EV = { x0: 9.2, x1: 9.35, door: [9.7, 10.5] as const } as const;
export const EV_ROOM = { x0: WING.x0, x1: W_EV.x0, z0: WING.z0, z1: WING.z1 } as const;
export const EV_CORR = { x0: W_EV.x1, x1: WING.x1, z0: WING.z0, z1: WING.z1 } as const;
export const EV_DOOR_SLIDE = 0.78;
export const EV_DOOR_Z = (W_EV.door[0] + W_EV.door[1]) / 2;
/** The floor keypad in the corridor before the door: its middle and heading (local +z at the door: west), the gap to the wall. */
export const PAD_GAP = 0.25;
export const PAD_W = KEYPAD.cols * platePitch() + 0.07;
export const PAD_D = KEYPAD.rows * platePitch() + 0.07;
export const KPAD = { pos: [W_EV.x1 + PAD_GAP + PAD_D / 2, 0, EV_DOOR_Z] as Vec3Tuple, yaw: -HALF_PI } as const;
/** The read out plaque on the corridor's face of the wall north of the door (pad frame: x left facing the door, z toward it). */
export const PAD_READOUT: [number, number] = [W_EV.door[1] + 0.21 - EV_DOOR_Z, KPAD.pos[0] - (W_EV.x1 + 0.015)];

/**
 * The evidence room's lockers (steel, 0.7 m deep, 1.8 m tall): the south row along the hall wall (faces north) and the west
 * row (faces east), meeting at the south west corner. The capsule locker is the south row's east end: a vent grille low in its
 * door (vertical bars, 1 cm gaps) and one in its top; the twelve capsule tubes lie on its floor, pointing out through the door's
 * grille, one behind every other gap. Evidence boxes stand along the rows' front edges on their tops.
 */
export const LOCKER = { d: 0.7, top: 1.8, door: 0.018, floor: 0.055 } as const;
export const LOCKERS_S = { x0: EV_ROOM.x0, x1: 8.95, z0: EV_ROOM.z0, z1: EV_ROOM.z0 + LOCKER.d } as const;
export const LOCKERS_W = { x0: EV_ROOM.x0, x1: EV_ROOM.x0 + LOCKER.d, z0: LOCKERS_S.z1, z1: 9.55 } as const;
export const CAP_LOCKER = { x0: 8.45, x1: LOCKERS_S.x1, z0: LOCKERS_S.z0, z1: LOCKERS_S.z1 } as const;
/** The capsule locker's door grille (x span, heights) and its top grille (x and z span), one bar every 14 mm. */
export const CAP_GRILLE = { x0: 8.52, x1: 8.88, y0: 0.05, y1: 0.18, bar: 0.004, gap: 0.01 } as const;
export const CAP_TOP_GRILLE = { x0: 8.52, x1: 8.88, z0: 7.42, z1: 7.98 } as const;
export const CAP_GRILLE_TAG = 'capsule_grille';
/** The capsule tubes: 12, lying along z on the locker's floor (x: the middles of every other gap between the door's bars). */
export const CAPSULES = Array.from({ length: 12 }, (_, i) => ({ id: `capsule_${String(i + 1).padStart(2, '0')}`, x: CAP_GRILLE.x0 + CAP_GRILLE.bar + CAP_GRILLE.gap / 2 + i * 2 * (CAP_GRILLE.bar + CAP_GRILLE.gap), z: CAP_LOCKER.z1 - LOCKER.door - 0.1 }));
/** Evidence boxes on the rows' tops along their front edges (the camera's line to a rat on the tops passes into them). */
export const TOP_BOXES = { depth: 0.25, h: 0.22 } as const;
/**
 * The tall evidence shelves (2.0 m, steel) along the north wall and in the north west corner, one top: the high way round the
 * room from the cable conduit by the door to the fan.
 */
export const SHELF_N = { x0: LOCKERS_W.x1, x1: 9.05, z0: 10.55, z1: EV_ROOM.z1, top: 2.0 } as const;
export const SHELF_NW = { x0: EV_ROOM.x0, x1: LOCKERS_W.x1, z0: 10.25, z1: EV_ROOM.z1, top: 2.0 } as const;
/** The evidence room's small ceiling fan over the gap between the corner shelf and the west lockers; its pull chain swings. */
export const FAN_EV = { x: 7.08, z: SHELF_NW.z0 - 0.6, pivot: 2.9, chain: 0.6 } as const;
/** The camera's cable conduit down the room's east wall north of the door (a pole up to the north shelf's top). */
export const EV_CONDUIT = { x: W_EV.x0 - 0.05, z: 10.63, r: 0.02 } as const;
/**
 * Route B's lagged heating pipe: up the corridor's south east corner (a pole) to its valve box, then north along the east wall
 * under the ceiling tiles (a balance line, cloth: quiet) to over the floor east of the keypad (a drop).
 */
export const EV_RISER = { x: 11.5, z: 7.47, r: 0.025 } as const;
export const VALVE_BOX = { x0: 11.38, x1: EV_CORR.x1, z0: 7.58, z1: 7.8, top: 2.35 } as const;
export const EV_PIPE = { x: 11.49, r: 0.035, z0: VALVE_BOX.z1 - 0.01, z1: 9.55, top: VALVE_BOX.top } as const;
/**
 * The evidence room's two floor spots for the magnet: inside the door (the camera's blind ring under its lens, 2.3 m from the
 * tubes) and the far corner before the north shelf by the fan (out of its sweep, 2.5 m from the mouth: the long floor pull).
 */
export const EV_IN: Vec3Tuple = [8.9, 0, 10.38];
export const EV_PULL: Vec3Tuple = [7.62, 0, 10.42];
/**
 * The hall's wing door, standing open into the corridor on its west hinge, 60 degrees from shut (its free end toward the north
 * east): the east hall camera's sight through the doorway to the corridor's far end runs into it, and the way in stays 0.75 m
 * wide east of it. `len` its width, `angle` from the wall's line (rad).
 */
export const WING_DOOR = { hx: W_N.evidence[0], hz: W_N.z1 + 0.025, len: W_N.evidence[1] - W_N.evidence[0], angle: (60 * Math.PI) / 180, t: 0.04 } as const;
/** A point along the open wing door's face (0 at the hinge, 1 at its free end). */
export const wingDoorAt = (u: number): [number, number] => [WING_DOOR.hx + Math.cos(WING_DOOR.angle) * WING_DOOR.len * u, WING_DOOR.hz + Math.sin(WING_DOOR.angle) * WING_DOOR.len * u];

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
 * P5-018 (`KOBAN_POLES` gets them in the build): route C's camera cable conduit up the evidence room's east wall north of the
 * door (climbed on its south side, mantled onto the north shelf's top), route B's lagged riser in the corridor's south east
 * corner (climbed on its west side, mantled north onto the valve box).
 */
export const WING_POLES: ClimbPole[] = [
  {
    id: 'ev_conduit',
    kind: 'pipe',
    foot: [EV_CONDUIT.x, 0, EV_CONDUIT.z],
    top: [EV_CONDUIT.x, SHELF_N.top, EV_CONDUIT.z],
    radius: EV_CONDUIT.r,
    arc: { mid: Math.PI, half: (70 * Math.PI) / 180 },
    exit: [8.96, SHELF_N.top, 10.8],
  },
  {
    id: 'ev_riser',
    kind: 'pipe',
    foot: [EV_RISER.x, 0, EV_RISER.z],
    top: [EV_RISER.x, VALVE_BOX.top, EV_RISER.z],
    radius: EV_RISER.r,
    arc: { mid: -HALF_PI, half: (60 * Math.PI) / 180 },
    exit: [EV_PIPE.x, VALVE_BOX.top, (VALVE_BOX.z0 + VALVE_BOX.z1) / 2],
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
  // P5-018 route B: the lagged heating pipe north along the corridor's east wall under the ceiling tiles (cloth: quiet).
  { id: 'ev_pipe', points: [[EV_PIPE.x, EV_PIPE.top - EV_PIPE.r, EV_PIPE.z0], [EV_PIPE.x, EV_PIPE.top - EV_PIPE.r, EV_PIPE.z1]], radius: EV_PIPE.r, surface: 'cloth' },
];

/** The ceiling fan's pull chain over the file aisle (a swing cord, metal). */
export const KOBAN_CORDS: SwingCord[] = [
  { id: 'fan_chain', pivot: [FAN.x, FAN.body, FAN.z], length: FAN.chain, surface: 'metal', radius: 0.0035, color: 0x9a948a, glow: 0x2a2620 },
  // P5-018 route C: the evidence room's small fan's pull chain, between the corner shelf and the west lockers.
  { id: 'fan_ev_chain', pivot: [FAN_EV.x, FAN_EV.pivot, FAN_EV.z], length: FAN_EV.chain, surface: 'metal', radius: 0.0035, color: 0x9a948a, glow: 0x2a2620 },
];

/**
 * P5-021 (M35's entry choice, the heist kit's commit zones): the first one the feet come into is the vent the run took. Vent A:
 * on the insulated duct's top just inside the west wall (the mantle out of the conduit lands here); vent B: on the floor just
 * out of the squeeze beside the radiator's pipe. Nothing else reaches either before a vent is chosen.
 */
export const ENTRY_ZONES: readonly EntryZone[] = [
  { id: 'vent_a', min: [0.05, DUCT.top - 0.15, DUCT.z0], max: [0.8, DUCT.top + 0.35, DUCT.z1] },
  { id: 'vent_b', min: [0.05, -0.1, VENT_B.z - 0.4], max: [0.6, 0.35, VENT_B.z + 0.4] },
];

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
  // P5-018: among the sealed evidence bags heaped on the floor by the north shelf.
  { id: 'hide_evidence_bags', kind: 'bag', pos: [8.2, 0, 10.4], radius: 0.14 },
  // P5-021: behind the mop bucket in the evidence corridor (the wall side): where a rat that rang the keypad's alarm can tuck in
  // while the officer searches the pad (0.75 m from his stop, out of his 0.5 m search reveal).
  // P6-082: on the bucket's north east side (it was south, at 11.44, 8.62): the officer comes up the corridor from the wing
  // door and goes back the same way, so he never walks between the hide view (north of the rat) and the rat, there and back.
  // P7-184: a held peek framing (`HideSpot.peek`): high in the corridor's north east corner looking down the corridor, so the
  // officer is in view on his whole walk up from the wing door, at the pad beside the rat and on his way back, with no cuts.
  { id: 'hide_ev_bucket', kind: 'cans', pos: [11.47, 0, 9.2], radius: 0.12, peek: { yaw: 3.03, elev: 1.0, arm: 2.6 } },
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
  hide_evidence_bags: 'evidence_room',
  hide_ev_bucket: 'corridor',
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
/** P5-018: the evidence room camera's wall point (over the keypad door, the room's side), its lens height and base heading. */
export const EV_CAM = { x: 9.2 - 0.012, z: 10.1, y: 2.3, yaw: (-160 * Math.PI) / 180 } as const;
export const KOBAN_CAMERAS: KobanCamera[] = [
  { id: 'cam_hall_w', lens: [W_IH.x1 + 0.2, 2.2, 6.95], yaw: HALF_PI, side: -1, run: 0.2, phase: 0 },
  { id: 'cam_hall_e', lens: [HALL.x1 - 0.2, 2.2, 6.75], yaw: -HALF_PI, side: 1, run: 0.4, phase: 3.2 },
  // The lobby's camera turned 35 degrees south of square to the wall (a swivel bracket): the stairs and the front door, not
  // the lobby's door to the hall or the bench under the duct.
  { id: 'cam_lobby', lens: [LOBBY.x0 + 0.012 + 0.188 * Math.sin(LOBBY_CAM_YAW), 2.2, 3.65 + 0.188 * Math.cos(LOBBY_CAM_YAW)], yaw: LOBBY_CAM_YAW, side: -1, run: 0.25, phase: 5.6 },
  // P5-018: inside the evidence room over its door (on the room's face of the keypad wall, a swivel bracket turned toward the
  // lockers): it sees the room's floor and the lockers' fronts; its blind ring is the floor inside the door, the north shelf
  // and the corner by the fan are out of its sweep.
  { id: 'cam_evidence', lens: [EV_CAM.x + 0.188 * Math.sin(EV_CAM.yaw), EV_CAM.y, EV_CAM.z + 0.188 * Math.cos(EV_CAM.yaw)], yaw: EV_CAM.yaw, side: 1, run: 0.3, phase: 1.9 },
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
  /**
   * P5-018: in front of Mori's desk's drawer (facing it, its handle in reach); inside the evidence room's door (the camera's
   * blind ring: the floor pull's spot, facing the capsule locker); on the floor east of the keypad (facing the door along it);
   * in front of the capsule locker (facing its grille).
   */
  mori_desk: A(MORI_DRAWER_X, 0, MORI_DESK.z0 - 0.14, 0, 0.1),
  evidence_room: A(EV_IN[0], 0, EV_IN[2], Math.PI + 0.08, 0.12),
  keypad: A(KPAD.pos[0] + PAD_D / 2 + 0.24, 0, EV_DOOR_Z, -HALF_PI, 0.15),
  lockers: A((CAP_LOCKER.x0 + CAP_LOCKER.x1) / 2, 0, CAP_LOCKER.z1 + 0.35, Math.PI, 0.1),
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
  // The officers' lanes (P5-019 spawns them, `staff.ts`): the desk sitter's chair (the south row's middle desk, facing it) and
  // the window he stretches at; the hall pair's two spots at the front counter (paperwork) and the round's two ends; the door
  // watcher inside the glass front door; the camera room spot the blind check walks to; the keypad spot the alarm sends one to.
  off_desk: A(ISLAND.xs[1] + 0.62, 0, ISLAND.zS - 0.38, 0),
  off_desk_window: A(3.9, 0, 0.55, Math.PI),
  off_hall_w: A(4.6, 0, 6.4, HALF_PI),
  off_hall_e: A(10.0, 0, 6.4, -HALF_PI),
  off_rest_a: A(COUNTER.x1 + 0.38, 0, 1.75, -HALF_PI),
  off_rest_b: A(COUNTER.x1 + 0.38, 0, 2.6, -HALF_PI),
  off_door: A((FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, 0, 0.85, Math.PI),
  off_check: A(5.3, 0, 9.5, 0),
  // The alarm's officer stops south of the pad's east end looking at it (not on its east end: the follow camera on the pad
  // trails the rat there).
  off_pad: A(KPAD.pos[0] + PAD_D / 2 + 0.05, 0, EV_DOOR_Z - 0.95, -0.5),
  // P5-018 helpers: the evidence corridor's foot, the pad's door end (on the floor before the door), route B's riser foot, the
  // valve box's top and the pipe's end, route C's north shelf top (by the conduit), the corner shelf's south end, the west
  // lockers' top, the capsule locker's top (facing its tubes under the top grille), the office's way past the file rows.
  ev_corridor: A(11.0, 0, 7.75, 0, 0.12),
  ev_door: A(W_EV.x1 + 0.12, 0, EV_DOOR_Z, -HALF_PI, 0.12),
  b_riser: A(EV_RISER.x - 0.07, 0, EV_RISER.z, HALF_PI, 0.3),
  b_valve: A(EV_PIPE.x, VALVE_BOX.top, (VALVE_BOX.z0 + VALVE_BOX.z1) / 2, 0, 0.2),
  b_pipe_end: A(EV_PIPE.x, EV_PIPE.top, EV_PIPE.z1 - 0.06, 0, 0.2),
  c_shelf: A(8.96, SHELF_N.top, 10.8, -HALF_PI, 0.2),
  c_shelf_nw: A(FAN_EV.x, SHELF_NW.top, SHELF_NW.z0 + 0.12, Math.PI, 0.15),
  c_lockers_top: A(6.98, LOCKER.top, 8.6, Math.PI, 0.2),
  c_cap_top: A(8.7, LOCKER.top, 7.55, 0, 0.35),
  office_east: A(8.05, 0, 3.3, Math.PI, 0.12),
  // P5-019: Mori in the station: his chair at his desk (facing it), the kettle on the low cabinet under the office's south wall
  // (he stands north of it facing the wall, his back to the room).
  mori_seat: A(MORI_CHAIR.x, 0, MORI_CHAIR.z, 0.2),
  mori_coffee: A((KETTLE.x0 + KETTLE.x1) / 2, 0, KETTLE.z1 + 0.36, Math.PI),
};

/**
 * The staff's lanes (anchor names; P5-019 `staff.ts` walks them): the desk sitter's stretch (chair, window), the hall pair's round
 * (each from his counter spot to the hall's east end and its west end), the door watch, the blind check (the counter to the
 * camera room), the alarm (the counter to the keypad), Mori's coffee run (chair, urn).
 */
export const OFFICER_LANES: Record<'desk' | 'hall' | 'hallB' | 'door' | 'check' | 'alarm' | 'mori', readonly string[]> = {
  desk: ['off_desk', 'off_desk_window'],
  hall: ['off_rest_a', 'off_hall_e', 'off_hall_w'],
  hallB: ['off_rest_b', 'off_hall_e', 'off_hall_w'],
  door: ['off_door'],
  check: ['off_rest_b', 'off_check'],
  alarm: ['off_rest_a', 'off_pad'],
  mori: ['mori_seat', 'mori_coffee'],
};

// ---- Traversal routes (GAME.md "Traversal routes in every region") --------------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'drop' | 'pole' | 'mantle' | 'balance' | 'squeeze' | 'swing' | 'drawer' | 'keypad' | 'magnet';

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
  kind: 'high' | 'low' | 'blind' | 'floor' | 'cable';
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

// ---- Part 2 routes (P5-018): from the hall to the exit vent, each with the drawer, the keypad and the magnet pull ----------

const V = (x: number, y: number, z: number): Vec3Tuple => [x, y, z];
const LOBBY_N = V(11.15, 0, 5.85);
const LOBBY_S = V(11.15, 0, 5.25);
const BENCH_E = V(9.75, 0, 5.18);
const BENCH_W = V(8.8, 0, 5.18);
const OL_LOBBY = V(8.6, 0, 4.3);
const OL_OFFICE = V(8.05, 0, 4.3);
const DESK_EAST = V(8.0, 0, MORI_DESK.z0 - 0.14);
const PAD_EAST = (): Vec3Tuple => anc('keypad');
const DOOR_IN = (): Vec3Tuple => anc('ev_door');
const sn = (a: Vec3Tuple, b: Vec3Tuple, note: string, surface: Surface = 'tile'): RouteLeg => L('sneak', a, b, surface, note);

/** The hall to the office (through the lobby, under its bench, the office's lobby door, past the file rows to Mori's desk). */
const toMoriDesk = (): RouteLeg[] => [
  sn(anc('hall_end'), LOBBY_N, 'to the lobby door (the east camera is blind under itself)'),
  sn(LOBBY_N, LOBBY_S, 'through it'),
  sn(LOBBY_S, BENCH_E, 'under the waiting bench'),
  sn(BENCH_E, BENCH_W, 'along under it'),
  sn(BENCH_W, OL_LOBBY, "to the office's lobby door"),
  sn(OL_LOBBY, OL_OFFICE, 'into the office'),
  sn(OL_OFFICE, anc('office_east'), 'past the file rows by the wall'),
  sn(anc('office_east'), DESK_EAST, "down the gap by Mori's desk"),
  sn(DESK_EAST, anc('mori_desk'), "to his drawer: mori_desk"),
  L('drawer', anc('mori_desk'), anc('mori_desk'), 'tile', "pull Mori's drawer open (the keypad cover tag, his notebook)"),
];
/** Mori's desk back to the hall (the way it came). */
const deskToHall = (): RouteLeg[] => [
  sn(anc('mori_desk'), DESK_EAST, 'back out of the gap'),
  sn(DESK_EAST, anc('office_east'), 'north by the wall'),
  sn(anc('office_east'), OL_OFFICE, "to the office's lobby door"),
  sn(OL_OFFICE, OL_LOBBY, 'into the lobby'),
  sn(OL_LOBBY, BENCH_W, 'to the bench'),
  sn(BENCH_W, BENCH_E, 'under it'),
  sn(BENCH_E, LOBBY_S, 'to the lobby door'),
  sn(LOBBY_S, LOBBY_N, 'into the hall'),
  sn(LOBBY_N, anc('hall_end'), 'hall_end'),
];
/** The hall into the evidence corridor and onto the floor east of the keypad. */
const toPad = (): RouteLeg[] => [
  sn(anc('hall_end'), anc('ev_corridor'), "through the hall's open wing door into the evidence corridor"),
  sn(anc('ev_corridor'), PAD_EAST(), 'up the corridor to the floor keypad: keypad'),
];
/** The code on the pad (stand still on each digit), across it to the door it opened. */
const thePad = (): RouteLeg[] => [
  L('keypad', PAD_EAST(), PAD_EAST(), 'metal', "enter the code from Mori's page (M26) by standing on the key plates in turn: the door slides open"),
  sn(PAD_EAST(), DOOR_IN(), 'across the pad to the open door'),
];
/** Out of the evidence room, back down the corridor to the hall. */
const roomToHall = (from: Vec3Tuple): RouteLeg[] => [
  sn(from, DOOR_IN(), 'out through the door'),
  sn(DOOR_IN(), V(11.0, 0, 9.0), 'across the pad (the door is open: it presses nothing)'),
  sn(V(11.0, 0, 9.0), anc('ev_corridor'), 'down the corridor'),
  sn(anc('ev_corridor'), anc('hall_end'), 'into the hall: hall_end'),
];
/** The office (from its lobby door or Mori's desk) out to the hall's west end, the interrogation room, vent B, the exit vent. */
const officeToExit = (from: Vec3Tuple): RouteLeg[] => [
  sn(from, V(8.0, 0, 2.3), 'into the office past the file rows'),
  sn(V(8.0, 0, 2.3), V(5.25, 0, 2.3), "west between Mori's desk and the file rows"),
  sn(V(5.25, 0, 2.3), V(5.25, 0, 4.6), 'north past the desk island'),
  sn(V(5.25, 0, 4.6), V(4.6, 0, W_S.z0 - 0.2), "to the office's hall door"),
  sn(V(4.6, 0, W_S.z1 + 0.2), V(W_IH.x1 + 0.2, 0, 6.15), "out into the hall's west end (the west camera's blind ring)"),
  sn(V(W_IH.x0 - 0.2, 0, 6.15), anc('interrogation'), 'into the interrogation room: interrogation'),
  sn(anc('interrogation'), anc('vent_b_in'), 'to the radiator over vent B: vent_b_in'),
  sn(anc('vent_b_in'), [0.04, 0, VENT_B.z], 'under it to the gap'),
  L('squeeze', [0.04, 0, VENT_B.z], [-WALL - 0.04, 0, VENT_B.z], 'metal', 'out through vent B into the alley nook (a squeeze)'),
  L('walk', [-WALL - 0.04, 0, VENT_B.z], V(-0.6, 0, 9.7), 'concrete', 'north up the nook'),
  L('walk', V(-0.6, 0, 9.7), anc('exit_vent'), 'concrete', "to the exit vent's open grille: exit_vent (the duct to the back alley)"),
];
/** The hall back through the lobby and the office's lobby door (no drawer: it was pulled on the way in). */
const hallToOffice = (): RouteLeg[] => deskToHall().slice(3).reverse().map((l) => ({ ...l, from: l.to, to: l.from, note: `back: ${l.note}` }));

/**
 * P5-018, from the hall (hall_end) to the exit vent; every route pulls Mori's drawer, enters the code on the floor keypad and
 * pulls a capsule tube with the magnet charm, then leaves by vent B and the nook.
 * A "the long way" (floor, quiet, slow): the lobby and the office to Mori's drawer first, back to the hall, the corridor, the
 * keypad, the evidence room's door, along under the north shelf (out of the camera's sweep) to the corner by the fan, the floor
 * pull at 2.5 m through the capsule locker's door grille, out, the hall, the lobby, the office, the hall's west end, the
 * interrogation room, vent B, the nook, exit_vent.
 * B "the ceiling tiles" (high over the corridor, quiet): the corridor, up the lagged riser in its corner (a pole) onto the valve
 * box, north along the heating pipe under the ceiling tiles (a balance line), a drop to the keypad, the code, the floor pull
 * from inside the door (the camera's blind ring, 2.3 m), out, the lobby, the office, Mori's drawer, on to the exit vent.
 * C "the cable run" (high in the evidence room): the corridor, the code, inside the door, up the camera's cable conduit (a pole)
 * onto the north shelf's top, west to the corner shelf, a sprint jump into the fan's pull chain (a swing) onto the west
 * lockers' top, behind the evidence boxes to the capsule locker's top, the pull down through its top grille, back to the
 * corner shelf (a jump), along the north shelf, a drop by the door, out, the lobby, the office, Mori's drawer, the exit vent.
 */
export const EVIDENCE_ROUTES: Record<'A' | 'B' | 'C', Route> = {
  A: {
    id: 'A',
    name: 'the long way',
    kind: 'floor',
    from: 'hall_end',
    to: 'exit_vent',
    via: ['mori_desk', 'keypad', 'evidence_room', 'lockers', 'interrogation', 'vent_b_in'],
    legs: [
      ...toMoriDesk(),
      ...deskToHall(),
      ...toPad(),
      ...thePad(),
      sn(DOOR_IN(), anc('evidence_room'), 'into the evidence room, under its camera: evidence_room'),
      sn(anc('evidence_room'), EV_PULL, 'west along the north shelf (out of the camera sweep) to the corner by the fan'),
      L('magnet', EV_PULL, EV_PULL, 'tile', "the magnet pulls a capsule tube out through the capsule locker's door grille from 2.5 m: lockers"),
      sn(EV_PULL, anc('evidence_room'), 'back along the shelf'),
      ...roomToHall(anc('evidence_room')),
      ...hallToOffice(),
      ...officeToExit(OL_OFFICE),
    ],
  },
  B: {
    id: 'B',
    name: 'the ceiling tiles',
    kind: 'high',
    from: 'hall_end',
    to: 'exit_vent',
    via: ['ev_corridor', 'b_valve', 'keypad', 'evidence_room', 'lockers', 'mori_desk', 'vent_b_in'],
    legs: [
      sn(anc('hall_end'), anc('ev_corridor'), "through the hall's open wing door into the evidence corridor"),
      sn(anc('ev_corridor'), anc('b_riser'), 'to the lagged riser behind the open door'),
      L('pole', anc('b_riser'), [EV_RISER.x - 0.07, VALVE_BOX.top, EV_RISER.z], 'cloth', "up the lagged heating riser in the corridor's corner (a pole)"),
      L('mantle', [EV_RISER.x - 0.07, VALVE_BOX.top, EV_RISER.z], anc('b_valve'), 'cloth', 'onto the valve box'),
      L('balance', anc('b_valve'), anc('b_pipe_end'), 'cloth', 'north along the heating pipe under the ceiling tiles (a balance line, quiet)'),
      L('drop', anc('b_pipe_end'), V(EV_PIPE.x, 0, EV_PIPE.z1 + 0.06), 'tile', "off the pipe's end: a drop to the keypad"),
      sn(V(EV_PIPE.x, 0, EV_PIPE.z1 + 0.06), PAD_EAST(), 'to the pad: keypad'),
      ...thePad(),
      sn(DOOR_IN(), anc('evidence_room'), 'inside the door, under its camera: evidence_room'),
      L('magnet', anc('evidence_room'), anc('evidence_room'), 'tile', "the magnet pulls a capsule tube out through the capsule locker's door grille from 2.3 m: lockers"),
      ...roomToHall(anc('evidence_room')),
      ...toMoriDesk(),
      sn(anc('mori_desk'), DESK_EAST, "out of the gap by Mori's desk"),
      ...officeToExit(DESK_EAST),
    ],
  },
  C: {
    id: 'C',
    name: 'the cable run',
    kind: 'cable',
    from: 'hall_end',
    to: 'exit_vent',
    via: ['ev_corridor', 'keypad', 'evidence_room', 'c_shelf', 'c_shelf_nw', 'c_lockers_top', 'c_cap_top', 'lockers', 'mori_desk', 'vent_b_in'],
    legs: [
      ...toPad(),
      ...thePad(),
      sn(DOOR_IN(), anc('evidence_room'), 'inside the door, under its camera: evidence_room'),
      sn(anc('evidence_room'), [EV_CONDUIT.x, 0, EV_CONDUIT.z - 0.06], "to the camera's cable conduit"),
      L('pole', [EV_CONDUIT.x, 0, EV_CONDUIT.z - 0.06], [EV_CONDUIT.x, SHELF_N.top, EV_CONDUIT.z - 0.06], 'metal', "up the camera's cable conduit (a pole: the cable run)"),
      L('mantle', [EV_CONDUIT.x, SHELF_N.top, EV_CONDUIT.z - 0.06], anc('c_shelf'), 'metal', "onto the north shelf's top: c_shelf"),
      sn(anc('c_shelf'), V(FAN_EV.x, SHELF_N.top, 10.78), 'west along the shelf top (out of the camera sweep)', 'metal'),
      sn(V(FAN_EV.x, SHELF_N.top, 10.78), anc('c_shelf_nw'), "south to the corner shelf's end: c_shelf_nw", 'metal'),
      L('swing', anc('c_shelf_nw'), anc('c_lockers_top'), 'metal', "a sprint jump into the fan's pull chain, a swing, let go onto the west lockers' top: c_lockers_top"),
      sn(anc('c_lockers_top'), V(6.98, LOCKER.top, 7.6), 'south behind the evidence boxes', 'metal'),
      sn(V(6.98, LOCKER.top, 7.6), anc('c_cap_top'), "east to the capsule locker's top: c_cap_top", 'metal'),
      L('magnet', anc('c_cap_top'), anc('c_cap_top'), 'metal', "the magnet pulls a capsule tube up through the top grille: lockers"),
      sn(anc('c_cap_top'), V(6.88, LOCKER.top, 7.6), 'back west behind the boxes', 'metal'),
      sn(V(6.88, LOCKER.top, 7.6), V(6.88, LOCKER.top, LOCKERS_W.z1 - 0.08), "north to the lockers' end", 'metal'),
      L('jump', V(6.88, LOCKER.top, LOCKERS_W.z1 - 0.08), V(6.88, SHELF_NW.top, SHELF_NW.z0 + 0.12), 'metal', 'a jump past the chain up onto the corner shelf'),
      sn(V(6.88, SHELF_NW.top, SHELF_NW.z0 + 0.12), V(6.9, SHELF_N.top, 10.78), 'north on it', 'metal'),
      sn(V(6.9, SHELF_N.top, 10.78), V(8.9, SHELF_N.top, 10.78), 'east along the north shelf', 'metal'),
      L('drop', V(8.9, SHELF_N.top, 10.78), V(8.9, 0, 10.4), 'tile', 'a drop by the door (the camera blind under itself)'),
      sn(V(8.9, 0, 10.4), anc('evidence_room'), 'to the door: evidence_room'),
      ...roomToHall(anc('evidence_room')),
      ...toMoriDesk(),
      sn(anc('mori_desk'), DESK_EAST, "out of the gap by Mori's desk"),
      ...officeToExit(DESK_EAST),
    ],
  },
};
