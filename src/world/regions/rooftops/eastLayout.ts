import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { CrowdLane } from '../../../systems/crowd';
import { HALF_PI, PARAPET, ROOF_C, ROOF_D, ROOFTOPS_ANCHORS, STREET_Y, type Route, type RouteLeg, type RouteMove } from './layout';
import type { Surface } from '../../../systems/noise';

/**
 * The rooftops' east block (regions.json "rooftops", P4-019 part 2): roof D past the second street gap, the street canyon
 * along its north side, Mori's apartment block across a narrow slot east of it. Same frame as `layout.ts` (x east, z north,
 * y up, roof A at 0; yaw 0 faces +z, HALF_PI faces +x).
 *
 *   The crossing (x 23.5 to 26.5, z 12.8): a plywood board on two battens laid over the street gap through breaks in roof C's
 *     east and roof D's west parapets. Its top is 1.8 cm over the roofs (under the rat's 2 cm step): a walk, and a cat's
 *     ledge.
 *   Roof D (y 0, x 26.5 to 37, z 0 to 14): pale coated concrete inside 0.95 m parapets (1.0 m on the south).
 *     North side (the canyon side): route C. A breeze block and an outdoor unit step up onto the north coping; the coping
 *     east of x 30 carries pigeon spikes; two outdoor units hang on brackets off the parapet's outer face over the canyon,
 *     joined by their lagged refrigerant lines (cloth tape: two quiet balance lines); off the second line's end up onto the
 *     spike free north east corner and onto the window unit (an outdoor unit on a stand at the east parapet), whose top is
 *     1.2 m across the slot from Mori's window sill.
 *     Middle: the laundry maze, four panel water tanks on low stands at the corners of a 5 x 4.6 m square, lines between them
 *     and two cross lines through the middle, sheets hanging to 14 cm over the roof (a rat walks under, a cat goes round, no
 *     one sees through).
 *     South side: the billboard (a printed ad on a board facing south over the back alley) on its steel frame; its steel
 *     catwalk along the board's foot (grating at 2.6 m, metal: loud, open); the giant neon sign beside it east of the board,
 *     hinged at its foot on a steel stand behind the catwalk's sign bay, held upright by a back stay to a block on the roof;
 *     the sign's feed cable rises from the catwalk's deck to the sign's top (route D's balance line).
 *   The slot (x 37 to 38.2): a 1.2 m drop between roof D and Mori's block.
 *   Mori's block (x 38.2 to 44, z 0 to 14, its roof 4.6 m up): his lit window in its west face, the shallow room behind it
 *     (a sofa, a lamp, a low table, a cat's bowl); its door on the canyon at street level.
 *   The street canyon (z 14 to 17, 7.6 m down): 3 m wide between roof D's and Mori's north faces and the north block, from
 *     the north south street under the crossing (x 23.5 to 26.5, up from the back alley) to the cross street past Mori's
 *     block (x 44 to 47.5) and the lit shop fronts across it (the drawn far end). Pedestrian lanes run its length out of a
 *     dark doorway in the north block and round the corner into the cross street; Mori's tail route comes up the north
 *     south street from the alley and along the canyon to his door.
 */

// ---- Roof D and the crossing --------------------------------------------------------------------------------------------

/** Roof D's parapet heights over its floor (the south one is the billboard's side). */
export const D_PARAPET = { west: 0.95, north: 0.95, east: 0.95, south: 1.0 } as const;
/** The breaks in roof C's east and roof D's west parapets the board lies through (z range). */
export const CROSS_BREAK = { z0: 12.35, z1: 13.25 } as const;
/** The crossing board: plywood (wood), its top 1.8 cm over the roofs, from roof C to roof D over the 3 m gap. */
export const PLANK = { z: 12.8, half: 0.15, x0: ROOF_C.x1 - 0.35, x1: ROOF_D.x0 + 0.35, top: 0.018 } as const;

/** Route C's step up onto the north coping: a breeze block, then an outdoor unit on rails against the parapet. */
export const C_BLOCK = { x0: 27.5, x1: 27.9, z0: 13.0, z1: 13.4, top: 0.32 } as const;
export const C_AC = { x0: 27.4, x1: 28.2, z0: 13.45, z1: 13.8, rails: 0.12, top: 0.64 } as const;
/** The north coping (outer face z 14, inner 13.8; the coping 2 cm proud each side), its top. */
export const N_COPING = { z0: ROOF_D.z1 - PARAPET.t - PARAPET.lip, z1: ROOF_D.z1 + PARAPET.lip, top: D_PARAPET.north } as const;
/** Pigeon spikes along the north coping (x range) and the east coping (z range): only the north east corner is clear. */
export const N_SPIKES = { x0: 30.1, x1: 36.4 } as const;
export const E_SPIKES = { z0: 0.3, z1: 13.45 } as const;
/**
 * Outdoor units on wall brackets off the north parapet's outer face, over the canyon (tops with a weathered wooden sun
 * board: wood), and the lagged refrigerant lines between them (cloth tape over the insulation: quiet balance lines).
 */
export const OUT_AC = [
  { id: 'out_ac_1', x0: 29.55, x1: 30.35 },
  { id: 'out_ac_2', x0: 32.45, x1: 33.25 },
] as const;
export const OUT_AC_Z = { z0: ROOF_D.z1 + 0.02, z1: ROOF_D.z1 + 0.34, top: 0.82, h: 0.55 } as const;
export const C_PIPE = { z: (OUT_AC_Z.z0 + OUT_AC_Z.z1) / 2, r: 0.03, top: OUT_AC_Z.top } as const;
/**
 * The lines' x ends: the first from unit 1 to unit 2, the second from unit 2 on east, then up over the north east corner of
 * the coping (`rise`: its last bend, ending on the coping's top past the pigeon spikes, on its way to the window unit).
 */
export const C_PIPES = [
  { id: 'canyon_pipe_1', x0: 30.35, x1: 32.45 },
  { id: 'canyon_pipe_2', x0: 33.25, x1: 36.32 },
] as const;
export const C_PIPE_RISE: Vec3Tuple = [36.62, 0.95, 13.92];
/** The window unit: an outdoor unit on a steel stand against roof D's east parapet, its top over the coping. */
export const WIN_AC = { x0: 36.05, x1: ROOF_D.x1 - PARAPET.t, z0: 12.6, z1: 13.4, stand: 0.6, top: 1.18 } as const;

// ---- Mori's block, his window and room ----------------------------------------------------------------------------------

export const MORI_BLD = { x0: 38.2, x1: 44.0, z0: 0, z1: 14.0, top: 4.6 } as const;
/** The slot between roof D's east face and Mori's west face (a 1.2 m drop to the street). */
export const SLOT = { x0: ROOF_D.x1, x1: MORI_BLD.x0 } as const;
/** His window (west face): opening z range, sill top, head; the concrete sill sticks out 0.22 m; the panes 0.13 m in. */
export const MORI_WIN = { z0: 12.45, z1: 13.6, sill: 1.12, head: 2.3, out: 0.22, paneX: MORI_BLD.x0 + 0.13 } as const;
/** The sill's outer edge (the jump lands on it from the window unit 1.2 m away). */
export const SILL_X0 = MORI_BLD.x0 - MORI_WIN.out;
/** The room behind the window (inside faces). */
export const ROOM = { x0: MORI_BLD.x0 + 0.2, x1: 41.0, z0: 11.6, z1: 13.85, floor: 0.35, ceil: 2.75 } as const;
/** The sofa against the room's east wall, facing the window. */
export const SOFA = { x0: 40.25, x1: 40.95, z0: 11.95, z1: 13.55, seat: ROOM.floor + 0.4 } as const;
/** His door on the canyon (north face, street level). */
export const MORI_DOOR = { x0: 40.7, x1: 41.6, h: 2.1 } as const;

// ---- The street canyon -----------------------------------------------------------------------------------------------

/** The canyon: 3 m wide, 7.6 m under the roofs, from the north south street to the cross street. */
export const CANYON = { z0: ROOF_D.z1, z1: 17.0, x0: 23.5, x1: 44.0, y: STREET_Y } as const;
/** The north south street under the crossing (x range), up from the back alley (z -3.2) to the canyon. */
export const NS_STREET = { x0: ROOF_C.x1, x1: ROOF_D.x0, z0: -3.2 } as const;
/** The cross street past Mori's block and the lit shop fronts across it (the canyon's far end). */
export const CROSS = { x0: 44.0, x1: 47.5 } as const;
export const FAR_BLOCK = { x0: 47.5, x1: 52.0, z0: -8, z1: 22, top: 2.4 } as const;
/** The dark doorways in the north block's face the pedestrian lanes start and end in (x centre, half width, depth). */
export const CANYON_DOORS = [{ x: 22.4 }, { x: 25.2 }].map((d) => ({ ...d, half: 0.55, depth: 1.0 })) as ReadonlyArray<{ x: number; half: number; depth: number }>;

/**
 * Pedestrian lanes along the canyon (P4-013 `CrowdLane`, ends out of sight): eastbound on the north side out of the west
 * doorway and round the corner into the cross street (behind Mori's block); westbound on the south side from the cross
 * street into the second doorway.
 */
export function canyonLanes(): CrowdLane[] {
  const y = STREET_Y;
  const [dw, de] = CANYON_DOORS as unknown as [{ x: number; depth: number }, { x: number; depth: number }];
  return [
    { id: 'canyon_e', points: [[dw.x, y, CANYON.z1 + dw.depth - 0.25], [dw.x + 0.4, y, CANYON.z1 - 0.7], [30.0, y, 16.2], [43.0, y, 16.1], [45.6, y, 15.6], [45.9, y, 10.5]] },
    { id: 'canyon_w', points: [[45.2, y, 10.0], [45.0, y, 14.8], [42.5, y, 14.9], [28.0, y, 14.95], [de.x + 0.6, y, 15.6], [de.x, y, CANYON.z1 + de.depth - 0.25]] },
  ];
}

/** Mori's walk home (M27): up the north south street from the alley's mouth, along the canyon, to his door. */
export const MORI_ROUTE: Array<[string, Vec3Tuple]> = [
  ['mori_lane_0', [25.0, STREET_Y, -1.8]],
  ['mori_lane_1', [25.1, STREET_Y, 15.3]],
  ['mori_lane_2', [31.0, STREET_Y, 15.5]],
  ['mori_lane_3', [37.5, STREET_Y, 15.4]],
  ['mori_door', [(MORI_DOOR.x0 + MORI_DOOR.x1) / 2, STREET_Y, CANYON.z0 + 0.45]],
];

// ---- The laundry maze -------------------------------------------------------------------------------------------------

/** Four panel tanks on low stands at the maze's corners (x, z centres), their size and heights. */
export const MAZE_TANKS: ReadonlyArray<{ id: string; x: number; z: number }> = [
  { id: 'maze_tank_sw', x: 28.75, z: 5.8 },
  { id: 'maze_tank_se', x: 34.05, z: 5.8 },
  { id: 'maze_tank_nw', x: 28.75, z: 10.6 },
  { id: 'maze_tank_ne', x: 34.05, z: 10.6 },
];
export const MAZE_TANK = { half: 0.6, stand: 0.45, top: 1.85 } as const;
/** The drying lines' height and how low the sheets hang (a rat walks under a sheet, a cat does not). */
export const MAZE_LINE_Y = 1.6;
export const SHEET_HEM = 0.14;
/**
 * The sheets: on the lines between the tanks and the two cross lines, each [axis, fixed, from, to] (a sheet along x at z =
 * fixed, or along z at x = fixed). Gaps between them make the maze's ways.
 */
export const MAZE_SHEETS: ReadonlyArray<{ axis: 'x' | 'z'; at: number; from: number; to: number }> = [
  // South line (z 5.8) and north line (z 10.6), between the tanks.
  { axis: 'x', at: 5.8, from: 29.5, to: 30.75 },
  { axis: 'x', at: 5.8, from: 31.65, to: 33.3 },
  { axis: 'x', at: 10.6, from: 29.5, to: 30.6 },
  { axis: 'x', at: 10.6, from: 32.05, to: 33.3 },
  // West line (x 28.75) and east line (x 34.05).
  { axis: 'z', at: 28.75, from: 6.55, to: 7.85 },
  { axis: 'z', at: 28.75, from: 8.95, to: 9.85 },
  { axis: 'z', at: 34.05, from: 7.1, to: 8.7 },
  // The cross lines through the middle (z 8.2 and x 31.4).
  { axis: 'x', at: 8.2, from: 29.3, to: 30.55 },
  { axis: 'x', at: 8.2, from: 32.25, to: 33.6 },
  { axis: 'z', at: 31.4, from: 6.2, to: 7.4 },
  { axis: 'z', at: 31.4, from: 9.05, to: 10.25 },
];
/** The cross lines' posts (where a line has no tank to tie to). */
export const MAZE_POSTS: ReadonlyArray<[number, number]> = [
  [28.75, 8.2],
  [34.05, 8.2],
  [31.4, 5.8],
  [31.4, 10.6],
  [31.4, 8.2],
];

// ---- The billboard, its catwalk and the neon sign ---------------------------------------------------------------------

/** The board (front face z, thickness), its frame posts behind it, the rear braces' feet. */
export const BOARD = { x0: 27.6, x1: 33.0, z: 2.3, t: 0.1, y0: 2.9, y1: 5.6 } as const;
export const BOARD_POSTS = [27.8, 30.3, 32.8] as const;
export const BOARD_POST_Z = BOARD.z + BOARD.t + 0.12;
/** The catwalk: grating deck (its top), the deck's z range, x range (it cantilevers 0.3 m over the slot at its east end). */
export const CATWALK = { top: 2.6, t: 0.05, z0: 1.55, z1: 2.25, x0: 27.6, x1: ROOF_D.x1 + 0.3, rail: 0.95 } as const;
/** Route D's climb: the catwalk's west support leg (a round steel post), climbed on its west side, mantled onto the deck. */
export const CW_LEG = { x: CATWALK.x0 - 0.1, z: CATWALK.z0 + 0.06, r: 0.045 } as const;
/** The deck's other legs down to the roof (outer edge). */
export const CW_LEGS_X = [30.4, 33.6, 36.75] as const;
/** The access gap in the outer handrail at the west end (where the leg's mantle lands). */
export const CW_GAP = { x0: CATWALK.x0, x1: 28.2 } as const;

/**
 * The giant neon sign: a box on a hinge along x at its foot (on a steel stand behind the catwalk's sign bay), standing
 * upright. Its face (south) carries the neon; its back stay runs north and down to a block on the roof. Cutting the stay
 * at the sign's top tilts the sign south `tilt` (radians) onto the bay: its top comes down over the catwalk.
 */
export const NEON = { x0: 34.6, x1: 36.6, hingeZ: 2.65, hingeY: 2.35, h: 2.4, depth: 0.3, tilt: (30 * Math.PI) / 180 } as const;
export const NEON_TOP = NEON.hingeY + NEON.h;
/** The back stay: from the sign top's back to its anchor block (the gnaw point is the clamp on the top). */
export const STAY = { x: (NEON.x0 + NEON.x1) / 2, top: [((NEON.x0 + NEON.x1) / 2), NEON_TOP - 0.03, NEON.hingeZ + NEON.depth / 2] as Vec3Tuple, anchor: [((NEON.x0 + NEON.x1) / 2), 0.32, 5.4] as Vec3Tuple } as const;
/** The gnawable clamp (the CCTV cable rule: 2.5 s). */
export const STAY_GNAW: Vec3Tuple = [STAY.x, NEON_TOP + 0.03, NEON.hingeZ + 0.11];
/** The feed cable (route D's line): out of a gland in the deck, along the deck, then up to the sign top's front edge. */
export const FEED = { r: 0.012, from: [30.65, CATWALK.top, 1.72] as Vec3Tuple, bend: [31.05, CATWALK.top, 1.76] as Vec3Tuple, to: [34.78, NEON_TOP, NEON.hingeZ - 0.08] as Vec3Tuple } as const;
/**
 * The trapped zone (the catwalk's sign bay under the tilted sign): a cat inside it when the sign comes down is boxed in by
 * the sign over it, the board's frame behind, the bay's end rail and the drop.
 */
export const TRAP_ZONE = { min: [NEON.x0 + 0.02, CATWALK.top, CATWALK.z0] as Vec3Tuple, max: [NEON.x1 - 0.02, CATWALK.top + 0.95, CATWALK.z1] as Vec3Tuple } as const;

// ---- The Kurosawa HQ backdrop -----------------------------------------------------------------------------------------

/** The Kurosawa tower far to the south east over the arcade's low roofs (its footprint centre, half size, top). */
export const HQ = { x: 52.0, z: -44.0, half: 6.0, top: 40.0 } as const;

// ---- Traversal data -------------------------------------------------------------------------------------------------

export const EAST_BALANCE: BalanceLine[] = [
  ...C_PIPES.map((p, i): BalanceLine => ({
    id: p.id,
    points: [[p.x0, C_PIPE.top - C_PIPE.r, C_PIPE.z], [p.x1, C_PIPE.top - C_PIPE.r, C_PIPE.z], ...(i === 1 ? [[C_PIPE_RISE[0], C_PIPE_RISE[1] + 0.005 - C_PIPE.r, C_PIPE_RISE[2]] as Vec3Tuple] : [])],
    radius: C_PIPE.r,
    surface: 'cloth',
  })),
  {
    id: 'sign_cable',
    points: [
      [FEED.from[0], FEED.from[1] + 0.005 - FEED.r, FEED.from[2]],
      [FEED.bend[0], FEED.bend[1] + 0.005 - FEED.r, FEED.bend[2]],
      [FEED.to[0], FEED.to[1] - FEED.r, FEED.to[2]],
    ],
    radius: FEED.r,
    surface: 'metal',
  },
];

export const EAST_POLES: ClimbPole[] = [
  {
    // Route D: the catwalk's west leg, climbed on its west side, mantled east onto the deck through the rail's gap.
    id: 'catwalk_leg',
    kind: 'pipe',
    foot: [CW_LEG.x, 0, CW_LEG.z],
    top: [CW_LEG.x, CATWALK.top, CW_LEG.z],
    radius: CW_LEG.r,
    arc: { mid: -HALF_PI, half: (70 * Math.PI) / 180 },
    exit: [CATWALK.x0 + 0.25, CATWALK.top, CW_LEG.z + 0.22],
  },
];

// ---- Anchors -----------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const SILL_MID: Vec3Tuple = [SILL_X0 + 0.14, MORI_WIN.sill, (MORI_WIN.z0 + MORI_WIN.z1) / 2];

/** The east block's anchors (regions.json ones and helpers), merged with the west block's in `ROOFTOPS_ALL_ANCHORS`. */
export const EAST_ANCHORS: Record<string, Anchor> = {
  /** On the catwalk's deck at its west end, past the leg's mantle, facing east along it. */
  billboard_catwalk: A(CATWALK.x0 + 0.55, CATWALK.top, (CATWALK.z0 + CATWALK.z1) / 2, HALF_PI, 0.2),
  /** On the neon sign's top by the back stay's clamp, facing it (north). */
  neon_sign: A(STAY.x, NEON_TOP, NEON.hingeZ + 0.01, 0, 0.3),
  /** On Mori's window sill, facing into the lit room (east). */
  mori_window: A(SILL_MID[0], SILL_MID[1], SILL_MID[2], HALF_PI, 0.12),
  /** The lookout: the catwalk's east end over the slot, facing the Kurosawa tower to the south east. */
  hq_view: A(ROOF_D.x1 + 0.05, CATWALK.top, (CATWALK.z0 + CATWALK.z1) / 2, Math.atan2(HQ.x - ROOF_D.x1, HQ.z - 1.9), -0.15),
  // CH3_end (M30): the catwalk's sign bay and its far end, where Shiro walks off.
  catwalk: A((NEON.x0 + NEON.x1) / 2, CATWALK.top, CATWALK.z0 + 0.25, HALF_PI),
  catwalk_end: A(CATWALK.x0 + 0.4, CATWALK.top, (CATWALK.z0 + CATWALK.z1) / 2, -HALF_PI),
  /** P4-035 CH3_end: Haru on the tilted sign's top (the sign at rest on its chain), mid depth, facing down over the bay (south). */
  cut_sign_top: A(35.3, NEON.hingeY + (NEON.h + 0.004) * Math.cos(NEON.tilt), NEON.hingeZ - (NEON.h + 0.004) * Math.sin(NEON.tilt), Math.PI),
  /** P4-035 CH3_end: the pin on the deck under the tilted sign: Haru across in front of the white cat, who faces east. */
  cut_pin_haru: A(35.2, CATWALK.top, 1.72, Math.PI),
  cut_pin_shiro: A(34.93, CATWALK.top, 1.76, HALF_PI),
  /** P4-035 CH3_end's last shot: Haru alone where he was pinned, turned west after the white cat (gone along the catwalk). */
  cut_alone: A(35.2, CATWALK.top, 1.78, -HALF_PI),
  // Helpers (not in regions.json).
  /** P7-255 CH1_intro s1: on roof D's south coping under the billboard, facing east along it (the tail lies on the coping), the harbour to his right. */
  intro_lookout: A(30.6, D_PARAPET.south, ROOF_D.z0 + PARAPET.t / 2, HALF_PI),
  /** Route C and D: the crossing board's west end on roof C, facing east over the gap. */
  c_plank_w: A(PLANK.x0 + 0.1, PLANK.top, PLANK.z, HALF_PI, 0.2),
  /** Route C: on the north coping by the first outdoor unit (the lane in view), facing east. */
  c_coping: A(29.7, N_COPING.top, (N_COPING.z0 + N_COPING.z1) / 2, HALF_PI, 0.3),
  /** Route C: on the first lagged line over the canyon (the lane 7.6 m below in view), facing east. */
  c_canyon_line: A(31.4, C_PIPE.top, C_PIPE.z, HALF_PI, 0.5),
  /** Route C: on the second outdoor unit over the canyon. */
  c_out_ac: A((OUT_AC[1].x0 + OUT_AC[1].x1) / 2, OUT_AC_Z.top, C_PIPE.z, HALF_PI, 0.3),
  /** P7-173: M27's canyon marker, on the first outdoor unit (where the step is done: `onFirstUnit`), not the second. */
  m27_out_ac1: A((OUT_AC[0].x0 + OUT_AC[0].x1) / 2, OUT_AC_Z.top, C_PIPE.z, HALF_PI, 0.3),
  /** Route C: on the window unit's top at its west side (the run up), facing the window across the slot. */
  c_win_ac: A(WIN_AC.x0 + 0.1, WIN_AC.top, SILL_MID[2], HALF_PI, 0.1),
  /** P4-066: M27's restart on the window unit (cp_unit), a step in from its west edge, facing the window across the slot. */
  m27_unit: A(WIN_AC.x0 + 0.25, WIN_AC.top, SILL_MID[2], HALF_PI, 0.1),
  /** Route D: at the catwalk leg's foot on roof D, facing it. */
  d_leg_foot: A(CW_LEG.x - 0.12, 0, CW_LEG.z, HALF_PI, 0.3),
  /** Route D: on the deck by the feed cable's gland, facing up the cable. */
  d_gland: A(FEED.from[0] - 0.2, CATWALK.top, FEED.from[2], HALF_PI, 0.15),
  /** Inside the maze (M30 phase 2) and the stay's block. */
  maze_mid: A(30.1, 0, 9.4, 0),
  // M27: Mori's walk home, his room, Shiro on the sofa.
  ...Object.fromEntries(MORI_ROUTE.map(([n, p]) => [n, A(p[0], p[1], p[2], n === 'mori_door' ? 0 : HALF_PI)])),
  mori_room: A(39.3, ROOM.floor, 12.95, -HALF_PI),
  shiro_sofa: A((SOFA.x0 + SOFA.x1) / 2, SOFA.seat, 12.75, -HALF_PI),
  /** P4-031 (M27): on roof D behind the window unit's south end, by its fan grille (Denki's vent: out of the window's view). */
  m27_vent: A(36.4, 0, 12.15, 0),
  /** P4-031 (M27): Mori stopped in the canyon past the first outdoor unit (the hand over from the alley), facing home (east). */
  m27_mori_wait: A(33.0, STREET_Y, 15.4, HALF_PI),
  /** P4-031 (M27): Mori home, between the window and the low table, facing the window (his eyes on the cat in his arms). */
  m27_mori_home: A(39.05, ROOM.floor, 12.85, -HALF_PI),
  /** P4-031 (M27): the white cat by his bowl at the room's south end, out of the window's view from the sill, facing Mori. */
  m27_shiro_bowl: A(38.7, ROOM.floor, 12.12, 0),
  // P4-034 (M30, the white cat's boss chase on roof D).
  /** Phase 1's checkpoint: on roof D a step south of the crossing board's break, facing south down its west side to the tanks. */
  m30_d_entry: A(27.4, 0, 11.3, Math.PI, 0.2),
  /** Where the white cat appears for phase 1: north of the north west tank, side on to the board (his back half turned). */
  m30_shiro_appear: A(31.0, 0, 12.45, -2.2),
  /** The laundry maze's west gap (between the west line's sheets, south of nothing, north of the cross line's post). */
  m30_maze_gate: A(MAZE_TANKS[0]!.x - 0.3, 0, 8.55, HALF_PI),
  /** Phase 1's ambush spots: by the north west and the south west tank's stand, on roof D's open west side. */
  m30_amb_nw: A(27.55, 0, 9.85, Math.PI),
  m30_amb_sw: A(27.55, 0, 6.9, 0),
  /** In the maze's north east cell behind the north cross line's sheet (hidden from roof D's west side by it and the tank). */
  m30_maze_deep: A(32.6, 0, 9.5, -HALF_PI),
  /** Phase 3: where the white cat comes back onto roof D (south west, under the board), and his lure in the sign bay. */
  m30_shiro_board: A(28.6, 0, 3.4, HALF_PI),
  m30_bay: A((NEON.x0 + NEON.x1) / 2, CATWALK.top, 1.86, 0),
  /** Karasu's roost over roof D for the night (the billboard's top edge), where his swoop at the white cat starts. */
  m30_karasu_roost: A(29.4, BOARD.y1 + 0.01, BOARD.z + BOARD.t / 2, 0),
};

/** Every rooftops anchor: the west block's (without part 1's stubs) and the east block's. */
export const ROOFTOPS_ALL_ANCHORS: Record<string, Anchor> = { ...ROOFTOPS_ANCHORS, ...EAST_ANCHORS };

// ---- Routes C and D --------------------------------------------------------------------------------------------------

const L = (move: RouteMove, from: Vec3Tuple, to: Vec3Tuple, surface: Surface, note: string): RouteLeg => ({ move, from, to, surface, note });
const ant = ROOFTOPS_ANCHORS['antenna']?.pos as Vec3Tuple;
const pz = PLANK.z;
const cz = (N_COPING.z0 + N_COPING.z1) / 2;
const ACZ = C_PIPE.z;
/** The east coping's centre line (x). */
const EC_X = ROOF_D.x1 - PARAPET.t / 2;

/** Both east routes start the same way: from the antenna to the board and over the gap onto roof D. */
const CROSSING: RouteLeg[] = [
  L('walk', ant, [ROOF_C.x1 - 0.6, 0, pz], 'concrete', "north east across roof C to the break in its east parapet"),
  L('walk', [ROOF_C.x1 - 0.6, 0, pz], [PLANK.x1 - 0.1, PLANK.top, pz], 'wood', 'over the crossing board above the 3 m street gap (the north south street 7.6 m down)'),
];

/**
 * C "parapets, outdoor units and the canyon pipes" (quiet, slow, the lane below in view): over the board, up the breeze
 * block and the outdoor unit onto roof D's north coping, east along it, down onto the first unit hung over the canyon, the
 * lagged lines (cloth) to the second unit and on east, up onto the clear north east corner, onto the window unit, a jump
 * across the slot onto Mori's sill.
 *
 * D "billboard frame and catwalk" (fast, loud, exposed): over the board, south down roof D's open west side, up the
 * catwalk's west leg (pole, metal) onto the grating (metal: loud), east along the catwalk to the feed cable's gland, up the
 * feed cable (balance, metal) onto the neon sign's top.
 */
export const EAST_ROUTES: Record<'C' | 'D', Route> = {
  C: {
    id: 'C',
    name: 'parapets, outdoor units and the canyon pipes',
    kind: 'quiet',
    from: 'antenna',
    to: 'mori_window',
    via: ['c_coping', 'c_out_ac', 'c_win_ac'],
    legs: [
      ...CROSSING,
      L('walk', [PLANK.x1 - 0.1, PLANK.top, pz], [(C_BLOCK.x0 + C_BLOCK.x1) / 2, 0, C_BLOCK.z0 - 0.22], 'concrete', 'off the board onto roof D, to the breeze block by the north parapet'),
      L('jump', [(C_BLOCK.x0 + C_BLOCK.x1) / 2, 0, C_BLOCK.z0 - 0.2], [(C_BLOCK.x0 + C_BLOCK.x1) / 2, C_BLOCK.top, (C_BLOCK.z0 + C_BLOCK.z1) / 2], 'concrete', 'up onto the breeze block'),
      L('jump', [(C_BLOCK.x0 + C_BLOCK.x1) / 2, C_BLOCK.top, (C_BLOCK.z0 + C_BLOCK.z1) / 2], [(C_BLOCK.x0 + C_BLOCK.x1) / 2, C_AC.top, (C_AC.z0 + C_AC.z1) / 2], 'metal', "up onto the outdoor unit's lid"),
      L('jump', [(C_BLOCK.x0 + C_BLOCK.x1) / 2, C_AC.top, (C_AC.z0 + C_AC.z1) / 2], [(C_BLOCK.x0 + C_BLOCK.x1) / 2, N_COPING.top, cz], 'concrete', "up onto roof D's north coping (the canyon below)"),
      L('walk', [(C_BLOCK.x0 + C_BLOCK.x1) / 2, N_COPING.top, cz], [29.7, N_COPING.top, cz], 'concrete', 'east along the coping, the lane 7.6 m down in view'),
      L('drop', [29.7, N_COPING.top, cz], [29.95, OUT_AC_Z.top, ACZ], 'wood', "down onto the first outdoor unit hung over the canyon (its wooden sun board)"),
      L('balance', [OUT_AC[0].x1 - 0.05, OUT_AC_Z.top, ACZ], [OUT_AC[1].x0 + 0.05, OUT_AC_Z.top, ACZ], 'cloth', 'along the first lagged line over the canyon'),
      L('walk', [OUT_AC[1].x0 + 0.05, OUT_AC_Z.top, ACZ], [OUT_AC[1].x1 - 0.05, OUT_AC_Z.top, ACZ], 'wood', 'across the second unit'),
      L('balance', [OUT_AC[1].x1 - 0.05, OUT_AC_Z.top, ACZ], C_PIPE_RISE, 'cloth', 'along the second lagged line and up its bend over the corner onto the clear coping'),
      L('walk', C_PIPE_RISE, [EC_X, N_COPING.top, cz], 'concrete', 'onto the corner of the copings'),
      L('walk', [EC_X, N_COPING.top, cz], [EC_X, N_COPING.top, E_SPIKES.z1 + 0.08], 'concrete', 'south along the east coping to the end of its clear stretch'),
      L('jump', [EC_X, N_COPING.top, E_SPIKES.z1 + 0.08], [WIN_AC.x1 - 0.2, WIN_AC.top, 13.2], 'wood', "down off the coping's side, up onto the window unit's sun board"),
      L('walk', [WIN_AC.x1 - 0.2, WIN_AC.top, 13.2], [WIN_AC.x0 + 0.1, WIN_AC.top, SILL_MID[2]], 'wood', 'back to its west side for a run up (c_win_ac)'),
      L('sprint', [WIN_AC.x0 + 0.1, WIN_AC.top, SILL_MID[2]], [WIN_AC.x1 - 0.06, WIN_AC.top, SILL_MID[2]], 'wood', 'a sprint across the sun board toward the lit window'),
      L('double_jump', [WIN_AC.x1 - 0.06, WIN_AC.top, SILL_MID[2]], SILL_MID, 'concrete', "a double jump off its edge across the 1.2 m slot onto Mori's sill: mori_window"),
    ],
  },
  D: {
    id: 'D',
    name: 'billboard frame and catwalk',
    kind: 'loud',
    from: 'antenna',
    to: 'neon_sign',
    via: ['billboard_catwalk', 'd_gland'],
    legs: [
      ...CROSSING,
      L('sprint', [PLANK.x1 - 0.1, PLANK.top, pz], [CW_LEG.x - 0.12, 0, CW_LEG.z], 'concrete', "sprint south down roof D's open west side to the catwalk's west leg"),
      L('pole', [CW_LEG.x - 0.12, 0, CW_LEG.z], [CW_LEG.x - 0.12, CATWALK.top, CW_LEG.z], 'metal', "up the catwalk's west leg"),
      L('mantle', [CW_LEG.x - 0.12, CATWALK.top, CW_LEG.z], [CATWALK.x0 + 0.25, CATWALK.top, CW_LEG.z + 0.22], 'metal', 'onto the grating through the rail gap'),
      L('walk', [CATWALK.x0 + 0.25, CATWALK.top, CW_LEG.z + 0.22], EAST_ANCHORS['billboard_catwalk']?.pos as Vec3Tuple, 'metal', 'billboard_catwalk'),
      L('sprint', EAST_ANCHORS['billboard_catwalk']?.pos as Vec3Tuple, [FEED.from[0] - 0.05, CATWALK.top, FEED.from[2]], 'metal', 'east along the steel grating under the board (loud, in the open)'),
      L('balance', [FEED.from[0], CATWALK.top, FEED.from[2]], [FEED.to[0], NEON_TOP, FEED.to[2]], 'metal', "up the sign's feed cable from the deck to the neon sign's top"),
      L('walk', [FEED.to[0] + 0.05, NEON_TOP, FEED.to[2] + 0.04], EAST_ANCHORS['neon_sign']?.pos as Vec3Tuple, 'metal', "along the sign's top to the back stay's clamp: neon_sign"),
    ],
  },
};
