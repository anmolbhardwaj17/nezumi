import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import { shelterDownwind, type GustShelter, type GustZone } from '../../../systems/gusts';
import type { Surface } from '../../../systems/noise';

/**
 * Kurosawa-gumi HQ (regions.json "kurosawa_hq", P6-027): only the roof, the typhoon arena of M49. Real meters, x east, z north, the roof's
 * floor at y 0, the street 14 m under it. A rat facing +x has +z on his right, so 黒 (the first letter) stands at the sign's low z.
 *
 *   ROOF     x 0 to 20, z 0 to 16 inside a low parapet (0.24 m, a hop up; past it a fall).
 *   STAIR    the stair housing on the west side: its door faces east (roof_door), left swung open; a shallow landing behind it, a shutter
 *            down. Tetsu and Haru come out of here. The stub anchors stand in the sealed room behind the shutter.
 *   SIGN     the giant sign 黒沢 on its steel frame along the east side, facing west over the roof: two letters, each a 4.2 m panel on its
 *            own hinge line. CATWALK runs along its foot at 0.9 m (out of a hop's reach: 0.86 m). Three bolt plates at the foot of 黒.
 *   TANK     the water tank on four legs south of the catwalk, its gallery at 1.3 m, a ladder on the north side.
 *   MAST     the antenna at the catwalk's north end: a collar deck at 1.8 m over the catwalk, three guy wires; the south guy is the balance line.
 *   Tetsu's corner  between the condenser plant and the north parapet, across the letter's fall from Shiro's pocket.
 *   Shiro's pocket  the south east corner behind the tank: the slick strip and the gap in the parapet (`SLICK`, `GAP`, roof_edge). Under the
 *            gap the sign's frame runs along the wall (`GANTRY`): where Shiro drops on a let go; its strut brings a rat back up.
 *
 * The wind blows east (+x), toward the gap, across both lines. It presses a rat on the catwalk against the sign, and the push may carry
 * one who does not sneak out through the gap.
 *
 * Routes (`ROUTES`), both roof_door to roof_sign, both off the floor:
 *   A "the tank ladder" (quiet, slower): sneak round the skylight to roof_tank, the ladder, along the gallery, the lagged feed pipe down onto
 *     the catwalk, along it to the bolts.
 *   B "the guy wire" (fast, loud steel): a sprint round the skylight, a hop onto the guy block, a run up the steel wire across the wind, the
 *     collar deck, a drop onto the catwalk, a sprint along the steel.
 */

export const HALF_PI = Math.PI / 2;

export const ROOF = { x0: 0, x1: 20, z0: 0, z1: 16, streetY: -14 } as const;
export const PARAPET = { t: 0.2, h: 0.24, lip: 0.015 } as const;
/** The gap in the east parapet (z), a 1.5 cm drip lip across it, and the slick strip before it: `wet` floor, a dark sheet of lead flashing. */
export const GAP = { z0: 0.8, z1: 3.6 } as const;
export const SLICK = { x0: 18.4, x1: 20, z0: 0.2, z1: 4.4 } as const;

export const STAIR = { x0: 0.8, x1: 4, z0: 5.4, z1: 9.4, h: 2.3, T: 0.18, shutterX: 3.0, door: { z0: 6.95, z1: 7.85, h: 2.0, open: 1.3 } } as const;
/** The lit skylight box in the middle of the roof: a hop up, cover, the office lamps under it. */
export const SKYLIGHT = { x0: 7.6, x1: 10.2, z0: 6.2, z1: 8.4, top: 0.46 } as const;
/** The condenser plant: the west wall of Tetsu's corner. Over a hop's reach. */
export const PLANT = { x0: 8.6, x1: 11.0, z0: 13.8, z1: 15.8, top: 1.05 } as const;
export const VENTS: ReadonlyArray<{ id: string; x: number; z: number }> = [
  { id: 'vent_a', x: 6.3, z: 2.6 },
  { id: 'vent_b', x: 10.9, z: 2.4 },
  { id: 'vent_c', x: 6.6, z: 12.4 },
  { id: 'vent_d', x: 10.1, z: 11.0 },
];
export const VENT = { r: 0.15, top: 0.5 } as const;

/** The sign. `x` is the panels' west face; each letter is a square panel from `y0`; 黒's foot carries the bolts. */
export const SIGN = { x: 17.0, t: 0.12, y0: 1.1, h: 4.2, kuro: { z0: 5.0, z1: 9.2 }, sawa: { z0: 9.6, z1: 13.8 } } as const;
export const SIGN_TOP = SIGN.y0 + SIGN.h;
/** The frame behind the panels: two rows of columns, three bays. */
export const FRAME = { x0: 17.2, x1: 17.92, zs: [4.9, 9.4, 13.9] as const, beams: [1.02, 3.2, 5.5] as const, top: 5.6, post: 0.07 } as const;
export const CATWALK = { x0: 15.95, x1: 16.85, z0: 4.6, z1: 14.4, top: 0.9, t: 0.06, legsEvery: 2.45 } as const;
/** The bolt plates at the foot of 黒 (P6-029 gnaws them): on the catwalk's back edge, in reach from its deck. */
export const BOLTS: ReadonlyArray<{ id: string; x: number; z: number }> = [
  { id: 'bolt_a', x: 16.74, z: 5.6 },
  { id: 'bolt_b', x: 16.74, z: 7.1 },
  { id: 'bolt_c', x: 16.74, z: 8.6 },
];
/** A plate and the head on it (`head`: flats radius, height). */
export const BOLT = { plate: 0.17, proud: 0.012, head: { r: 0.034, h: 0.03 } } as const;

/**
 * The letter's fall (P6-029). 黒 tips west about its foot (`hinge`: the panel's west face at its foot, a line along z), over the catwalk, and
 * comes to rest with its frame's far edge on the roof and its foot still on the sill: a ramp from the roof up to the sign. The angle is
 * from upright, positive toward the west (three's rotation about +z). `reach`: the panel's frame from the hinge, `back`: the frame's face
 * behind the west face. The lane is the panel in plan plus `pad`, a rat's half width: a rat with its feet outside the lane is clear of the
 * letter's edge, whatever the frame.
 */
export const LETTER_FALL = (() => {
  const reach = SIGN.h + 0.05;
  const back = 0.045;
  const lip = 0.002;
  const r = Math.hypot(reach, back);
  const end = Math.acos(-(SIGN.y0 - lip) / r) - Math.atan2(back, reach);
  return { hinge: [SIGN.x, SIGN.y0] as const, reach, back, end, tipX: SIGN.x - back * Math.cos(end) - reach * Math.sin(end), pad: 0.04, edge: 0.05 };
})();
/**
 * Where 黒 comes down: the roof and the catwalk's bay west of the sign, across the roof from Shiro's pocket to Tetsu's corner. Both the knock out
 * and the mark drawn on the roof are this box (`arena.ts` inFallLane, `hazardView.ts`).
 */
export const FALL_LANE = {
  x0: LETTER_FALL.tipX - LETTER_FALL.pad,
  x1: SIGN.x,
  z0: SIGN.kuro.z0 - LETTER_FALL.edge - LETTER_FALL.pad,
  z1: SIGN.kuro.z1 + LETTER_FALL.edge + LETTER_FALL.pad,
} as const;

export const TANK = { x: 14.6, z: 2.2, r: 1.15, y0: 1.36, h: 1.9, cap: 0.34, leg: 1.0, legT: 0.13 } as const;
export const GALLERY = { x0: 13.1, x1: 16.1, z0: 0.7, z1: 3.7, top: 1.3, t: 0.05 } as const;
export const LADDER = { x: 13.7, z: GALLERY.z1 + 0.075, r: 0.02, half: 0.12 } as const;
/** The tank's four legs (slam targets, P6-029). */
export const TANK_LEGS: ReadonlyArray<{ id: string; x: number; z: number }> = [
  { id: 'leg_nw', x: TANK.x - TANK.leg, z: TANK.z + TANK.leg },
  { id: 'leg_ne', x: TANK.x + TANK.leg, z: TANK.z + TANK.leg },
  { id: 'leg_sw', x: TANK.x - TANK.leg, z: TANK.z - TANK.leg },
  { id: 'leg_se', x: TANK.x + TANK.leg, z: TANK.z - TANK.leg },
];
/** The lagged feed pipe from the gallery's north east corner down onto the catwalk's south end (cloth: route A's quiet line). */
export const FEED = { r: 0.028, from: [15.95, GALLERY.top, 3.58] as Vec3Tuple, to: [16.25, CATWALK.top, 4.72] as Vec3Tuple } as const;

export const MAST = { x: 15.72, z: 13.98, r: 0.06, top: 7.4 } as const;
/** P6-029: the mast bends from `from` (m) up, over the collar and the south guy's ring; the two drawn guys meet it at `ring`. */
export const MAST_BEND = { from: 2.2, ring: 4.0 } as const;
/** The collar deck round the mast, 1.8 m up, its east side over the catwalk. */
export const COLLAR = { x0: 15.3, x1: 16.25, z0: 13.5, z1: 14.4, top: 1.8, t: 0.05 } as const;
/** The south guy's block on the roof and the wire (route B). */
export const GUY_BLOCK = { x0: 14.85, x1: 15.25, z0: 9.4, z1: 9.8, top: 0.34 } as const;
export const GUY = { r: 0.008, from: [15.05, GUY_BLOCK.top, 9.6] as Vec3Tuple, to: [15.62, COLLAR.top, 13.7] as Vec3Tuple } as const;
/** The other two guys (drawn only): their feet on the north parapet. */
export const GUY_FEET: readonly Vec3Tuple[] = [[17.9, PARAPET.h, 15.9], [13.5, PARAPET.h, 15.9]];

/**
 * P7-287: an old AC condenser on two blocks in the far (north east) corner, its back 3 cm off the north parapet, behind the
 * sign frame's north end and east of the north guy's foot: out of every fight line (`arena.ts` blocks it like the plant).
 */
export const AC_UNIT = { x0: 18.78, x1: 19.6, z0: 15.42, z1: 15.77, top: 0.66 } as const;

/** The sign's frame under the edge: a steel deck along the east wall (Shiro's let go), and the strut that brings a rat back to the gap. */
export const GANTRY = { x0: 20.06, x1: 20.96, z0: 0.4, z1: 14.6, top: -1.3, t: 0.06 } as const;
export const STRUT = { x: 20.08, z: 2.2, r: 0.024 } as const;

/** Past the frame a fall ends here: a knock out, back to the checkpoint. */
export const FALL_KILL = { min: [-40, -30, -40] as Vec3Tuple, max: [60, -2.4, 60] as Vec3Tuple };

// ---- Traversal -------------------------------------------------------------------------------------------------------------

const centre = (p: Vec3Tuple, r: number): Vec3Tuple => [p[0], p[1] - r, p[2]];

/** Fresh line objects a build (the player writes runtime state on them). */
export const kurosawaLines = (): BalanceLine[] => [
  { id: 'guy_south', points: [centre(GUY.from, GUY.r), centre(GUY.to, GUY.r)], radius: GUY.r, surface: 'metal' },
  { id: 'tank_feed', points: [centre(FEED.from, FEED.r), centre(FEED.to, FEED.r)], radius: FEED.r, surface: 'cloth' },
];

export const KUROSAWA_POLES: ClimbPole[] = [
  // The tank's ladder on the gallery's north edge, taken from the roof on its north side, out onto the gallery.
  { id: 'tank_ladder', kind: 'pipe', foot: [LADDER.x, 0, LADDER.z], top: [LADDER.x, GALLERY.top - 0.02, LADDER.z], radius: LADDER.r, arc: { mid: 0, half: (75 * Math.PI) / 180 }, exit: [LADDER.x, GALLERY.top, GALLERY.z1 - 0.16] },
  // The strut up the wall from the frame under the edge, out through the gap in the parapet.
  { id: 'frame_strut', kind: 'pipe', foot: [STRUT.x, GANTRY.top, STRUT.z], top: [STRUT.x, -0.02, STRUT.z], radius: STRUT.r, arc: { mid: HALF_PI, half: (75 * Math.PI) / 180 }, exit: [ROOF.x1 - 0.16, 0, STRUT.z] },
];

// ---- Typhoon ---------------------------------------------------------------------------------------------------------------

/** The way the typhoon blows: east, toward the gap, across the guy wire and the feed pipe. */
export const WIND: [number, number] = [1, 0];

const box3 = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): { min: Vec3Tuple; max: Vec3Tuple } => ({ min: [x0, y0, z0], max: [x1, y1, z1] });

/** The solid things with a lee, and how far it runs (m). The tank's lee starts at its belly: the wind goes under it between the legs. */
const LEE: ReadonlyArray<{ id: string; prop: { min: Vec3Tuple; max: Vec3Tuple }; depth: number }> = [
  { id: 'lee_stair', prop: box3(STAIR.x0, 0, STAIR.z0, STAIR.x1, STAIR.h, STAIR.z1), depth: 3.6 },
  { id: 'lee_skylight', prop: box3(SKYLIGHT.x0, 0, SKYLIGHT.z0, SKYLIGHT.x1, SKYLIGHT.top, SKYLIGHT.z1), depth: 1.1 },
  { id: 'lee_plant', prop: box3(PLANT.x0, 0, PLANT.z0, PLANT.x1, PLANT.top, PLANT.z1), depth: 2.2 },
  { id: 'lee_tank', prop: box3(TANK.x - TANK.r, GALLERY.top, TANK.z - TANK.r, TANK.x + TANK.r, TANK.y0 + TANK.h, TANK.z + TANK.r), depth: 2.4 },
];

export const ROOF_SHELTERS: GustShelter[] = LEE.map((l) => shelterDownwind(l.id, l.prop, WIND, l.depth));

/**
 * One zone over the whole roof and its tops. No debris: a roof has no upwind stock to throw, and a piece in Shiro's fight would be a third
 * thing to read. P6-031: GAME.md's 7 to 9 s for Shiro's fight, and the brain keeps the wind's clock on the fight's own start.
 */
export const ROOF_GUSTS: GustZone[] = [{ id: 'roof', min: [ROOF.x0, -0.1, ROOF.z0], max: [ROOF.x1 + 0.4, 6.5, ROOF.z1], dir: WIND, dust: 0, seed: 'kurosawa_typhoon', every: { period: 8, jitter: 1 }, typhoon: { shelters: ROOF_SHELTERS, debris: false } }];

// ---- Anchors ---------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/**
 * Stubs of regions.json: the building under the roof is not built (M45 and M48 are side jobs, docs/CORE_30.md), so they stand on the floor of
 * the sealed room behind the shutter, where nothing reaches them.
 */
/**
 * P6-030 the tail hold's place (`actors/boss/tailHoldRun.ts`). He goes over the lip at `HANG_Z`, south of the middle: the frame's strut stands at the gap's middle, and a body
 * hung there would wrap it. Haru braces 1 m back from the lip on the same line, so the taut line runs square over it; a restart puts him off the slick. Shiro drops to the frame
 * under the lip. Tetsu runs in from the pocket, out of view, and stands at Haru's side.
 */
const HANG_Z = GAP.z0 + 0.85;
export const TAIL_HOLD_SPOT = {
  edge: [ROOF.x1, 0, HANG_Z] as Vec3Tuple,
  shiro: { pos: [18.9, 0, HANG_Z] as Vec3Tuple, yaw: -HALF_PI },
  stand: { pos: [19.0, 0, HANG_Z] as Vec3Tuple, yaw: HALF_PI },
  haru: { pos: [17.0, 0, HANG_Z + 0.5] as Vec3Tuple, yaw: HALF_PI },
  frame: [20.5, GANTRY.top, HANG_Z] as Vec3Tuple,
  lip: { edge: [ROOF.x1, 0, HANG_Z] as Vec3Tuple, out: [1, 0] as const, y: PARAPET.lip, depth: PARAPET.t },
  tetsu: { from: [16.9, 0, HANG_Z - 0.3] as Vec3Tuple, to: [18.9, 0, HANG_Z + 0.16] as Vec3Tuple },
};

export const STUB_ANCHOR_IDS = ['genkan', 'office_tatami', 'kamidana', 'koi_pond', 'stairwell'] as const;
export const BUILT_ANCHOR_IDS = ['roof_door', 'roof_sign', 'roof_tank', 'roof_edge', 'roof_antenna'] as const;

export const KUROSAWA_ANCHORS: Record<string, Anchor> = {
  /** Just out of the door, the leaf at his right, facing the sign across the roof. */
  roof_door: A(4.7, 0, 7.05, HALF_PI, 0.14),
  /** On the catwalk at the middle bolt, facing the foot of 黒. */
  roof_sign: A(16.38, CATWALK.top, BOLTS[1]?.z as number, HALF_PI, 0.2),
  /** At the foot of the tank's ladder, facing it. */
  roof_tank: A(LADDER.x, 0, 4.0, Math.PI, 0.2),
  /** On the slick strip before the gap in the parapet, facing out. */
  roof_edge: A(18.9, 0, 2.2, HALF_PI, 0.12),
  /** At the antenna's foot, on its west side, facing the mast. */
  roof_antenna: A(15.2, 0, 13.98, HALF_PI, 0.2),
  // Stubs (see `STUB_ANCHOR_IDS`).
  genkan: A(1.5, 0, 6.2, 0),
  office_tatami: A(1.5, 0, 7.0, 0),
  kamidana: A(1.5, 0, 7.8, 0),
  koi_pond: A(1.5, 0, 8.6, 0),
  stairwell: A(2.4, 0, 7.4, -HALF_PI),
  // Helpers (not in regions.json).
  start: A(4.7, 0, 7.05, HALF_PI, 0.14),
  /** Tetsu cowers here (M49 phase 1). */
  tetsu_corner: A(12.3, 0, 14.95, Math.PI, 0.14),
  /** On the frame under the edge, under the gap. */
  frame_low: A(20.5, GANTRY.top, STRUT.z, -HALF_PI, 0.3),
  /** P6-036: where a restart at phase 2 or 3 puts Haru (the brain's phase starts, `ROOF_PHASE_START`). */
  phase2_start: A(11.0, 0, 5.2, HALF_PI, 0.14),
  phase3_start: A(17.0, 0, HANG_Z + 0.5, HALF_PI, 0.14),
  // P6-037: the M49 cutscenes (M49_climb, M49_rescue): where Haru is put; the rest of the staging is world points in the JSON.
  /** In the dark of the landing, behind the door: he comes out of here after Tetsu. */
  cut_door_in: A(3.55, 0, 7.4, HALF_PI, 0.14),
  /** On the roof a body length out of the door, facing Shiro under the sign: the opening's last frame hands play over from here. */
  cut_door_out: A(6.4, 0, 9.4, Math.atan2(13.9 - 6.4, 13.0 - 9.4), 0.14),
  /** Behind the shutter, out of sight (Haru waits here while Tetsu's shots play). */
  cut_haru_wait: A(2.2, 0, 8.6, HALF_PI),
  /** Where the hold left him: braced 1 m from the lip on the slick. */
  cut_rescue_haru: A(TAIL_HOLD_SPOT.stand.pos[0], 0, TAIL_HOLD_SPOT.stand.pos[2], HALF_PI, 0.14),
  /** Back a little from the lip, beside Tetsu, watching Shiro. */
  cut_rescue_watch: A(18.3, 0, 1.38, 1.05, 0.14),
  /** Over the dropped bell (he walks here from `cut_rescue_watch`). */
  cut_bell_haru: A(18.75, 0, 1.55, 1.2, 0.14),
  /** Middle of the roof, in the open, for the arena's opening view. */
  roof_mid: A(11.4, 0, 8.9, HALF_PI, 0.14),
  // Route A.
  a_south: A(7.3, 0, 5.5, HALF_PI),
  a_gallery: A(LADDER.x, GALLERY.top, GALLERY.z1 - 0.16, HALF_PI, 0.2),
  a_pipe: A(15.92, GALLERY.top, 3.46, 0.25, 0.25),
  a_catwalk: A(16.3, CATWALK.top, 4.92, 0, 0.2),
  // Route B.
  b_north: A(7.3, 0, 9.1, HALF_PI),
  b_foot: A(14.6, 0, 9.6, HALF_PI, 0.14),
  b_block: A(15.05, GUY_BLOCK.top, 9.6, 0.14, 0.25),
  b_collar: A(15.62, COLLAR.top, 13.7, HALF_PI, 0.25),
  b_collar_e: A(16.1, COLLAR.top, 13.85, HALF_PI, 0.25),
  b_catwalk: A(16.4, CATWALK.top, 13.85, Math.PI, 0.2),
  // The route scenarios' listener: a man at the plant, his back to the tank (M48's guard stands here).
  post_w: A(10.2, 0, 12.6, -2.2),
  post_e: A(12.1, 0, 12.6, -2.2),
};

/** The route scenarios' man (`region('aiSpawn')`): M49 has no humans on the roof; a route's noise needs someone to hear it. */
export const ROOF_GUARD = { id: 'roof_guard', archetype: 'kujo_staff', route: [{ anchor: 'post_w', wait: 2 }, { anchor: 'post_e', wait: 2 }] } as const;

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'drop' | 'balance' | 'pole';
export type RouteId = 'A' | 'B';

export interface RouteLeg {
  move: RouteMove;
  from: Vec3Tuple;
  to: Vec3Tuple;
  surface: Surface;
  note: string;
}

export interface Route {
  id: RouteId;
  name: string;
  from: string;
  to: string;
  via: string[];
  legs: RouteLeg[];
}

const L = (move: RouteMove, from: Vec3Tuple, to: Vec3Tuple, surface: Surface, note: string): RouteLeg => ({ move, from, to, surface, note });
const anc = (id: string): Vec3Tuple => KUROSAWA_ANCHORS[id]?.pos as Vec3Tuple;

export const ROUTES: Record<RouteId, Route> = {
  A: {
    id: 'A',
    name: 'the tank ladder',
    from: 'roof_door',
    to: 'roof_sign',
    via: ['a_south', 'roof_tank', 'a_gallery', 'a_pipe', 'a_catwalk'],
    legs: [
      L('sneak', anc('roof_door'), anc('a_south'), 'concrete', 'out of the lee, south of the skylight'),
      L('sneak', anc('a_south'), anc('roof_tank'), 'concrete', 'to the foot of the ladder: roof_tank'),
      L('pole', anc('roof_tank'), anc('a_gallery'), 'metal', 'up the ladder onto the gallery'),
      L('sneak', anc('a_gallery'), anc('a_pipe'), 'metal', 'east along the gallery to the feed pipe'),
      L('balance', anc('a_pipe'), anc('a_catwalk'), 'cloth', 'down the lagged pipe onto the catwalk'),
      L('sneak', anc('a_catwalk'), anc('roof_sign'), 'metal', 'along the catwalk to the bolts: roof_sign'),
    ],
  },
  B: {
    id: 'B',
    name: 'the guy wire',
    from: 'roof_door',
    to: 'roof_sign',
    via: ['b_north', 'b_foot', 'b_block', 'b_collar', 'b_collar_e', 'b_catwalk'],
    legs: [
      L('sprint', anc('roof_door'), anc('b_north'), 'concrete', 'out of the lee, north of the skylight'),
      L('sprint', anc('b_north'), anc('b_foot'), 'concrete', 'to the guy block'),
      L('jump', anc('b_foot'), anc('b_block'), 'concrete', 'a hop onto the block'),
      L('balance', anc('b_block'), anc('b_collar'), 'metal', 'up the steel guy wire, across the wind'),
      L('walk', anc('b_collar'), anc('b_collar_e'), 'metal', 'across the collar deck'),
      L('drop', anc('b_collar_e'), anc('b_catwalk'), 'metal', 'off its east side onto the catwalk'),
      L('sprint', anc('b_catwalk'), anc('roof_sign'), 'metal', 'south along the steel to the bolts: roof_sign'),
    ],
  },
};
