import type { PuddleSpot } from '../../../render/puddle';
import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { GustZone } from '../../../systems/gusts';
import type { SlidePath } from '../../../systems/slide';
import type { Surface } from '../../../systems/noise';

/**
 * The rooftops (regions.json "rooftops", P4-018 part 1): the west block over the back alley, from the ladder the alley's
 * roof ladder arrives at to the antenna mast (where the shrine link arrives). Every number of the layout, meters, world space.
 *
 * x runs west to east, z south to north (z 0 is the buildings' south face over the back alley), y up (y 0 is roof A).
 * Yaw 0 faces +z (north, away from the alley), HALF_PI faces +x (east).
 *
 *   Roof A (the ladder building, y 0, x 0 to 9): flat tar inside 1.0 m parapets. The alley's steel ladder comes up the south
 *     face at x 2 through a gap in the parapet (ladder_top). The stairwell hut against the west parapet; the AC units and a
 *     stack of cinder blocks by the east parapet, where a length of eaves gutter fell through a broken bit of it and lies
 *     from the AC unit's top down onto roof B (route B's slide). The laundry roof in the north half: a low corrugated
 *     canopy on a steel frame over the drying lines (cover from crows), a stair of storage crates up to the long laundry
 *     line (route A's first balance line).
 *   Roof B (the tank building, y -1.4, x 9 to 15.5): 2.4 m under roof A's parapet. The old tile roofed shed along its north
 *     side (its kawara eave over the lagged water pipe that runs from roof A over the parapet to the machine room: route
 *     A's second balance line), the spoon launcher in front of the water tank's steel stand, the panel tank on the stand
 *     (its riser pipe up its south face), the lift machine room behind the tank (its roof level with the tank top) with
 *     the broken satellite dish where Karasu nests.
 *   The street gap (x 15.5 to 18.5, 3 m, never jumpable): the cable bridge (a bundle of cables from the machine room's
 *     roof to roof C's coping) with the gust zone along the canyon.
 *   Roof C (y 0, x 18.5 to 23.5): the antenna mast. Past its east parapet a second street gap (the crossing board) and the
 *     east block (roof D, P4-019, `eastLayout.ts`: the canyon, the laundry maze, the billboard and its catwalk, the neon
 *     sign, Mori's window across the slot).
 *   Streets and the alley are 7.6 m under roof A: a fall off any roof edge is over 6 m (knocked out, TECH.md "Landings and
 *     falls").
 */

export const HALF_PI = Math.PI / 2;
/** The streets and the back alley's floor under the roofs (roof A is 7.6 m up: every fall off an edge is over 6 m). */
export const STREET_Y = -7.6;

/** A roof: its footprint (x, z) and its floor (y). */
export interface Roof {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y: number;
}
export const ROOF_A: Roof = { x0: 0, x1: 9.0, z0: 0, z1: 14.0, y: 0 };
export const ROOF_B: Roof = { x0: 9.0, x1: 15.5, z0: 0, z1: 14.0, y: -1.4 };
export const ROOF_C: Roof = { x0: 18.5, x1: 23.5, z0: 0, z1: 14.0, y: 0 };
/** The east block's roof (P4-019, `eastLayout.ts`): the billboard, the laundry maze, the canyon side, the slot to Mori's block. */
export const ROOF_D: Roof = { x0: 26.5, x1: 37.0, z0: 0, z1: 14.0, y: 0 };

/** Parapets: 0.2 m thick, the coping 5 cm (2 cm proud on each side). Heights per roof over its floor. */
export const PARAPET = { t: 0.2, coping: 0.05, lip: 0.02 } as const;
export const PARAPET_H = { a: 1.0, b: 1.0, cWest: 0.9, c: 1.0, cEast: 1.1 } as const;

// ---- Roof A: the ladder, the hut, route B's AC step, the laundry roof -------------------------------------------------

/** The alley's roof ladder comes up the south face here; the parapet has a gap for it (the grab rails rise over it). */
export const LADDER = { x: 2.0, gap: 0.5, rails: 0.42 } as const;
/** The stairwell hut against the west parapet (its steel door on the east face, a lamp over it). */
export const HUT = { x0: 0.2, x1: 2.8, z0: 5.0, z1: 7.6, h: 2.5, door: { z0: 5.8, z1: 6.7, h: 2.0 } } as const;
/** Route B's step: two cinder blocks stacked, the outdoor AC unit on rails behind them against the east parapet. */
export const BLOCKS = { x0: 7.95, x1: 8.35, z0: 3.8, z1: 4.2, top: 0.38 } as const;
export const AC_STEP = { x0: 8.4, x1: 8.8, z0: 3.6, z1: 4.4, rails: 0.14, top: 0.64 } as const;
/** The broken bit of roof A's east parapet the gutter fell through (its bricks lie on the roof below). */
export const PARAPET_BREAK = { z0: 3.65, z1: 4.35 } as const;

/**
 * Route B's slide: a length of half round eaves gutter that came off the shed's eave, now lying from the AC unit's top
 * (its high end hooked on the unit's lid) down through the broken parapet onto roof B. The feet ride its channel floor.
 */
export const GUTTER_SLIDE = { z: 4.0, x0: AC_STEP.x1, y0: AC_STEP.top, x1: 12.8, y1: ROOF_B.y, inner: 0.16, wall: 0.045 } as const;
export const GUTTER_ANGLE = Math.atan2(GUTTER_SLIDE.y0 - GUTTER_SLIDE.y1, GUTTER_SLIDE.x1 - GUTTER_SLIDE.x0);
export const GUTTER_LEN = Math.hypot(GUTTER_SLIDE.x1 - GUTTER_SLIDE.x0, GUTTER_SLIDE.y0 - GUTTER_SLIDE.y1);

/**
 * The laundry roof: a low corrugated canopy (flat at 1.72 m, its collider the crows' overhead cover) on a steel frame
 * against the north parapet, over the drying lines.
 */
export const CANOPY = { x0: 0.9, x1: 8.8, z0: 9.2, z1: 13.8, y: 1.72, t: 0.02, posts: [0.9, 4.85, 8.8] as const } as const;
/**
 * Route A's crate stair: plastic storage crates (a flattened carton on each column's top) in four columns stepping north
 * toward the laundry line, each 0.31 m higher (the gadoshita stair's numbers).
 */
export const CRATE = { h: 0.31, d: 0.4, pad: 0.005 } as const;
export const STAIR = { x0: 1.6, x1: 2.2, z0: 9.6, cols: 4 } as const;
export const stairCol = (k: number): { z0: number; z1: number; top: number } => ({ z0: STAIR.z0 + k * CRATE.d, z1: STAIR.z0 + (k + 1) * CRATE.d, top: (k + 1) * CRATE.h + CRATE.pad });
export const STAIR_TOP = stairCol(STAIR.cols - 1).top;
/** The laundry line's z (over the stair's top column), its post west of the stair, its top 5 mm over the top crate. */
export const LINE = { z: 11.0, r: 0.005, x0: 1.54, x1: 8.3, postX: 1.5 } as const;
export const LINE_TOP = STAIR_TOP + 0.005;
/** The two lines with the sheets, either side of the rat's line (they hang from the canopy frame at 1.62 m). */
export const SHEET_LINES = { z: [10.35, 11.65] as const, x0: 2.6, x1: 8.4, y: 1.62 } as const;
/**
 * P4-027: the low plastic laundry basket under the canopy, heaped with folded laundry level with its rim (its collider's
 * top, `h`): M22's ring lies on the heap by the south rim, in reach of a rat standing on the roof beside the basket (the
 * pickup reach is 0.18 m across and 0.2 m up).
 */
export const BASKET = { x: 4.2, z: 12.6, r: 0.2, h: 0.15 } as const;

/**
 * Route A's second line: a lagged water pipe (insulation in cloth tape: quiet) from a riser at the laundry line's east end,
 * east over roof A's parapet on stanchions, under the shed's kawara eave, to the machine room's roof.
 */
export const PIPE = { z: LINE.z, r: 0.03, x0: LINE.x1, x1: 12.9 } as const;
/** The pump's control box on the machine room roof the pipe runs into: its top level with the pipe's (a step off the line). */
export const PUMP_BOX = { x0: PIPE.x1, x1: 13.45, z0: LINE.z - 0.28, z1: LINE.z + 0.28, top: STAIR_TOP + 0.005 } as const;

// ---- Roof B: the shed, the launcher, the tank, the machine room, Karasu's dish ----------------------------------------

/** The old shed along roof B's north side: board walls, a kawara pent roof falling south to its eave over the pipe. */
export const SHED = { x0: 9.0, x1: 12.2, z0: 11.7, z1: 13.8, eaveZ: 10.8, eaveY: 1.6, ridgeY: 2.35 } as const;
/**
 * P7-245: the shed's doorway (x `door0` to `door1`, `doorH` tall in its 6 cm front wall) and the store room behind it (x
 * `x0` to `x1`, `depth` back from the front, `h` tall), drawn only: the shed's collider is still its whole box.
 */
export const SHED_ROOM = { door0: 10.35, door1: 11.05, doorH: 1.8, wall: 0.06, x0: 10.0, x1: 11.6, depth: 0.95, h: 1.95 } as const;
/** The water tank's steel stand (its deck a grating 0.9 m over roof B) and the FRP panel tank on it (1.4 m tall). */
export const STAND = { x0: 13.0, x1: 15.0, z0: 5.885, z1: 8.1, top: ROOF_B.y + 0.9, t: 0.06 } as const;
export const TANK = { x0: 13.3, x1: 14.9, z0: 6.5, z1: 8.1, top: STAND.top + 1.4 } as const;
/** The tank's riser pipe up its south face (route B's pole), mantled onto the tank top. */
export const RISER = { x: 14.6, z: TANK.z0 - 0.032, r: 0.025 } as const;
/**
 * The spoon launcher (P2-064, `spoonLauncherAt`) on roof B in front of the stand, throwing north at it: the hinge 0.585 m
 * short of the deck's face, so the bowl is 0.49 m short of it (the move_course spoon and counter, 0.9 m), the run up
 * 0.75 m south of the hinge.
 */
export const SPOON = { x: 13.8, hingeZ: STAND.z0 - 0.585, runup: 0.75 } as const;
/** The lift machine room behind the tank (its roof level with the tank top). */
export const MACHINE = { x0: 12.2, x1: 15.5, z0: TANK.z1, z1: 12.4, top: TANK.top } as const;
/**
 * Karasu's broken satellite dish on the machine room's roof (north east): off its mount, the bowl's vertex `vy` over the roof
 * and its opening tipped `tilt` from straight up toward the nest anchor, so a rat there looks into the bowl (the nest lies in
 * its low side) and Karasu perches on the high rim behind it.
 */
export const DISH = { x: 14.75, z: 11.55, r: 0.55, depth: 0.14, vy: 0.42, tilt: 0.65, nest: [14.25, 10.75] as [number, number] } as const;
/** The dish's frame (world): the vertex `v`, the opening's normal `n`, the up-back rim direction `b`, the side `s`, the facing `h`. */
export function dishFrame(): { v: Vec3Tuple; n: Vec3Tuple; b: Vec3Tuple; s: Vec3Tuple; h: [number, number] } {
  const dx = DISH.nest[0] - DISH.x;
  const dz = DISH.nest[1] - DISH.z;
  const l = Math.hypot(dx, dz);
  const h: [number, number] = [dx / l, dz / l];
  const sa = Math.sin(DISH.tilt);
  const ca = Math.cos(DISH.tilt);
  const n: Vec3Tuple = [h[0] * sa, ca, h[1] * sa];
  const b: Vec3Tuple = [-h[0] * ca, sa, -h[1] * ca];
  // s = n x b.
  const s: Vec3Tuple = [n[1] * b[2] - n[2] * b[1], n[2] * b[0] - n[0] * b[2], n[0] * b[1] - n[1] * b[0]];
  return { v: [DISH.x, MACHINE.top + DISH.vy, DISH.z], n, b, s, h };
}
/** A point of the dish: `rim` along b (+1 the high rim), `side` along s (m), `up` along n (m). */
export function dishPoint(along: number, side: number, up: number): Vec3Tuple {
  const f = dishFrame();
  return [0, 1, 2].map((i) => (f.v[i] as number) + (f.b[i] as number) * along + (f.s[i] as number) * side + (f.n[i] as number) * up) as Vec3Tuple;
}

// ---- The cable bridge and roof C ------------------------------------------------------------------------------------

/** The cable bridge: a bundle of cables from the machine room roof's east edge over the street gap to roof C's coping. */
export const CABLE = { z: 10.0, r: 0.012, x0: MACHINE.x1, x1: ROOF_C.x0, sag: 0.06, top: MACHINE.top } as const;
/** The street gaps between roofs (cable bridges must be longer than any jump). */
export const GAP_BC = { x0: ROOF_B.x1, x1: ROOF_C.x0 } as const;
export const GAP_CD = { x0: ROOF_C.x1, x1: ROOF_D.x0 } as const;
/** The antenna mast on roof C (a lattice mast, its red aviation light on top). */
/** P7-177: the pot garden in roof A's north west corner, west of the canopy (solid; a hole in the cat nav; no route goes here). */
export const ROOF_GARDEN = { x0: 0.2, x1: 0.92, z0: 10.9, z1: 12.7 } as const;

export const MAST = { x: 21.4, z: 10.6, half: 0.25, h: 6.5 } as const;
/**
 * The cable bundle's junction cabinet on roof C against the west parapet's foot, and a storage crate beside it (P4-027): the
 * way back up onto the coping in three single jumps of 0.31, 0.31 and 0.28 m (the crate stair's rise).
 */
export const JUNCTION_BOX = { x0: CABLE.x1 + 0.2, x1: CABLE.x1 + 0.48, z0: CABLE.z - 0.2, z1: CABLE.z + 0.22, top: 0.62 } as const;
export const JUNCTION_CRATE = { x0: JUNCTION_BOX.x1, x1: JUNCTION_BOX.x1 + 0.4, z0: CABLE.z - 0.2, z1: CABLE.z + 0.2, top: 0.31 } as const;
/**
 * P4-027: a box gutter on roof C: a shallow galvanised trough along the west parapet's foot north of the junction box (its
 * walls 1.2 cm, under the rat's step, drawn only), draining to an outlet at its north end. M22's pachinko ball lies in it.
 */
export const GUTTER_C = { x0: ROOF_C.x0 + PARAPET.t, x1: ROOF_C.x0 + PARAPET.t + 0.13, z0: CABLE.z + 0.4, z1: 13.4, wall: 0.012 } as const;

// ---- Traversal data -------------------------------------------------------------------------------------------------

const cableY = (x: number): number => {
  // A shallow catenary sag: 0 at both ends, `sag` in the middle.
  const u = (x - CABLE.x0) / (CABLE.x1 - CABLE.x0);
  return CABLE.top - CABLE.r - CABLE.sag * 4 * u * (1 - u);
};

export const ROOFTOPS_BALANCE: BalanceLine[] = [
  // Route A: the laundry line (plastic coated wire: cloth), tied to its post west of the stair, over the top crate.
  { id: 'laundry_line', points: [[LINE.x0, LINE_TOP - LINE.r, LINE.z], [LINE.x1, LINE_TOP - LINE.r, LINE.z]], radius: LINE.r, surface: 'cloth' },
  // Route A: the lagged water pipe (cloth tape over the insulation), from the line's end over the parapet to the machine room.
  { id: 'parapet_pipe', points: [[PIPE.x0, LINE_TOP - PIPE.r, PIPE.z], [PIPE.x1, LINE_TOP - PIPE.r, PIPE.z]], radius: PIPE.r, surface: 'cloth' },
  // Both routes: the cable bridge (the top cable of the bundle: metal).
  {
    id: 'cable_bridge',
    points: [0, 0.25, 0.5, 0.75, 1].map((u): Vec3Tuple => {
      const x = CABLE.x0 + (CABLE.x1 - CABLE.x0) * u;
      return [x, cableY(x), CABLE.z];
    }),
    radius: CABLE.r,
    surface: 'metal',
  },
];

export const ROOFTOPS_POLES: ClimbPole[] = [
  {
    // Route B: the tank's riser pipe up its south face, climbed on its south side, mantled north onto the tank top.
    id: 'tank_riser',
    kind: 'pipe',
    foot: [RISER.x, STAND.top, RISER.z],
    top: [RISER.x, TANK.top, RISER.z],
    radius: RISER.r,
    arc: { mid: Math.PI, half: (70 * Math.PI) / 180 },
    exit: [RISER.x, TANK.top, TANK.z0 + 0.25],
  },
];

export const ROOFTOPS_SLIDES: SlidePath[] = [
  {
    id: 'fallen_gutter',
    points: [
      [GUTTER_SLIDE.x0, GUTTER_SLIDE.y0, GUTTER_SLIDE.z],
      [GUTTER_SLIDE.x1, GUTTER_SLIDE.y1, GUTTER_SLIDE.z],
    ],
    width: GUTTER_SLIDE.inner,
    surface: 'metal',
    kind: 'gutter',
  },
];

/**
 * P4-005 wind gusts: the street canyon between roofs B and C (the cable bridge), blowing north along it. The push is a
 * lean on the cable (sneak or still holds, a gallop is thrown) and masks noise to 0.5 while it blows.
 */
export const ROOFTOPS_GUSTS: GustZone[] = [
  { id: 'gust_cable_gap', min: [GAP_BC.x0, MACHINE.top - 0.5, 0.2], max: [GAP_BC.x1, MACHINE.top + 1.2, ROOF_B.z1 - 0.2], dir: [0, 1], sfx: 'sfx_gust_whistle', dust: MACHINE.top, seed: 'rooftops_cable' },
];

// ---- Anchors ----------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const SX = (STAIR.x0 + STAIR.x1) / 2;

/** The west block's anchors (regions.json ones and helpers; the east block's are in `eastLayout.ts`). Each stands on a floor or a top. */
export const ROOFTOPS_ANCHORS: Record<string, Anchor> = {
  /** Just inside the ladder's gap in roof A's south parapet, facing into the roof (links back_alley.roof_ladder, shotengai.roof_walkway). */
  ladder_top: A(LADDER.x, 0, 0.75, 0, 0.2),
  /** On the water tank's lid by the inspection hatch (M22: the bottle cap), facing north. */
  water_tank: A(14.0, TANK.top, 7.35, 0, 0.25),
  /** On roof A under the laundry canopy's south edge, by the crate stair, facing into the laundry (north). */
  laundry_roof: A(3.0, 0, 9.6, 0, 0.25),
  /** At the cable bridge's west end on the machine room's roof, facing east along it. */
  cable_bridge: A(CABLE.x0 - 0.3, MACHINE.top, CABLE.z, HALF_PI, 0.2),
  /** On the machine room's roof in front of Karasu's dish, facing it (north east). */
  karasu_nest: A(14.25, MACHINE.top, 10.75, 0.55, 0.25),
  /** On roof C at the antenna mast's foot, facing it. */
  antenna: A(20.8, 0, 10.0, 0.75, 0.3),
  // Helpers (not in regions.json).
  start: A(LADDER.x, 0, 0.75, 0, 0.2),
  /** Route A: on the crate stair's top column, on the laundry line by its post, facing east along it. */
  a_stair_top: A(SX, STAIR_TOP, LINE.z, HALF_PI),
  /** Route A: the stair's foot (south of its first column), facing up it. */
  a_stair_foot: A(SX, 0, STAIR.z0 - 0.28, 0, 0.2),
  /** Route B: on the AC unit's lid at the gutter's high end, facing down it (east). */
  b_ac_top: A(AC_STEP.x0 + 0.18, AC_STEP.top, GUTTER_SLIDE.z, HALF_PI),
  /** Route B: the spoon's run up on roof B, facing the stand (north). */
  b_runup: A(SPOON.x, ROOF_B.y, SPOON.hingeZ - SPOON.runup, 0, 0.2),
  /** Route B: on the stand's deck at the riser's foot, facing it. */
  b_deck: A(RISER.x, STAND.top, STAND.z0 + 0.25, 0, 0.25),
  /** Karasu's perch: the dish's upper rim. */
  karasu_perch: (() => {
    const p = dishPoint(DISH.r, 0, DISH.depth + 0.004);
    const f = dishFrame();
    return A(p[0], p[1], p[2], Math.atan2(f.h[0], f.h[1]));
  })(),
  /**
   * M22's shiny things (P4-027, the mission's carry props lie here): the pachinko ball in roof C's box gutter, the ring on
   * the laundry heaped in the basket (by its south rim), the bottle cap on the tank lid beside the hatch.
   */
  gutter_ball: A((GUTTER_C.x0 + GUTTER_C.x1) / 2, 0, CABLE.z + 0.62, 0),
  // P4-064: M22's restart with the ball in the mouth: on roof C's floor east of the junction crate, on the cable's line,
  // facing west at the crate, the junction box and the cable (the way back).
  m22_ball_east: A(JUNCTION_CRATE.x1 + 0.32, 0, CABLE.z, -HALF_PI),
  laundry_ring: A(BASKET.x, BASKET.h, BASKET.z - 0.12, 0),
  tank_cap: A(14.12, TANK.top, 7.29, 0),
  /** The crows: circle centres over the open roofs (by day) and their night roosts on the parapets and the hut. */
  crow_circle_a: A(5.0, 0, 4.0, 0),
  crow_circle_b: A(12.0, ROOF_B.y, 3.2, 0),
  /** P4-027: M22's third crow over roof A's open north east (between the hut and the laundry canopy: it reaches the tank lid too), its roost on roof A's east parapet. */
  crow_circle_c: A(6.8, 0, 6.6, 0),
  roost_a: A(4.6, PARAPET_H.a, PARAPET.t / 2, Math.PI),
  roost_b: A(ROOF_B.x1 - PARAPET.t / 2, ROOF_B.y + PARAPET_H.b, 2.6, -HALF_PI),
  roost_c: A(ROOF_A.x1 - PARAPET.t / 2, PARAPET_H.a, 6.0, -HALF_PI),
};

/** Ids regions.json lists for the rooftops (the test checks they match). */
export const ROOFTOPS_ANCHOR_IDS = ['ladder_top', 'water_tank', 'laundry_roof', 'cable_bridge', 'billboard_catwalk', 'neon_sign', 'karasu_nest', 'antenna', 'hq_view', 'mori_window'] as const;
/** The east block's regions.json anchors (built in `eastLayout.ts`, P4-019). */
export const EAST_ANCHOR_IDS = ['billboard_catwalk', 'neon_sign', 'mori_window', 'hq_view'] as const;

// ---- Traversal routes (GAME.md "Traversal routes in every region") ---------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'double_jump' | 'drop' | 'pole' | 'mantle' | 'balance' | 'slide' | 'launch';

/**
 * One leg of a route: from a point to a point (feet), the move, the surface under the paws. The unit test checks every leg
 * against the built colliders and the reach rule (a jump rises 0.45 m at most, a double jump 0.72; anything higher than
 * 0.86 m over a flat floor only by a climb, a pole, a balance line or a launcher; no jump gap over 2.1 m; no fall over 2.5 m).
 * `covered` marks a leg hidden from the crows all along it: an overhead collider within 0.6 m (the crows' cover rule) or
 * anything straight over it that blocks a diving crow's line (the canopy over the stair).
 */
export interface RouteLeg {
  move: RouteMove;
  from: Vec3Tuple;
  to: Vec3Tuple;
  surface: Surface;
  note: string;
  covered?: boolean;
}

export interface Route {
  id: 'A' | 'B' | 'C' | 'D';
  name: string;
  kind: 'quiet' | 'loud';
  from: string;
  to: string;
  via: string[];
  legs: RouteLeg[];
}

const L = (move: RouteMove, from: Vec3Tuple, to: Vec3Tuple, surface: Surface, note: string, covered?: boolean): RouteLeg => ({ move, from, to, surface, note, ...(covered ? { covered } : {}) });
const col = stairCol;
const nest = ROOFTOPS_ANCHORS['karasu_nest']?.pos as Vec3Tuple;
const ant = ROOFTOPS_ANCHORS['antenna']?.pos as Vec3Tuple;
const ladder = ROOFTOPS_ANCHORS['ladder_top']?.pos as Vec3Tuple;

/** Both routes end the same way: from Karasu's dish over the cable bridge (gusts) to roof C and the antenna. */
const TAIL: RouteLeg[] = [
  L('walk', nest, [CABLE.x0 - 0.1, MACHINE.top, CABLE.z], 'metal', 'east across the machine room roof to the cable bridge'),
  L('balance', [CABLE.x0 + 0.05, MACHINE.top, CABLE.z], [CABLE.x1, MACHINE.top, CABLE.z], 'metal', 'sneak along the cable bridge over the 3 m street gap (gusts: sneak or still holds)'),
  L('walk', [CABLE.x1 + 0.05, PARAPET_H.cWest, CABLE.z], [CABLE.x1 + 0.18, PARAPET_H.cWest, CABLE.z], 'concrete', "onto roof C's west coping"),
  L('drop', [CABLE.x1 + 0.18, PARAPET_H.cWest, CABLE.z], [(JUNCTION_BOX.x0 + JUNCTION_BOX.x1) / 2, JUNCTION_BOX.top, CABLE.z], 'metal', "down off the coping onto the junction cabinet"),
  L('drop', [(JUNCTION_BOX.x0 + JUNCTION_BOX.x1) / 2, JUNCTION_BOX.top, CABLE.z], [(JUNCTION_CRATE.x0 + JUNCTION_CRATE.x1) / 2, JUNCTION_CRATE.top, CABLE.z], 'cardboard', 'down onto the crate beside it'),
  L('drop', [(JUNCTION_CRATE.x0 + JUNCTION_CRATE.x1) / 2, JUNCTION_CRATE.top, CABLE.z], [JUNCTION_CRATE.x1 + 0.25, 0, CABLE.z], 'concrete', 'down onto roof C'),
  L('walk', [JUNCTION_CRATE.x1 + 0.25, 0, CABLE.z], ant, 'concrete', 'east to the antenna mast'),
];

/**
 * A "laundry lines and parapet pipes" (quiet, under cover from the crows, slow): ladder_top, along roof A to the laundry
 * roof, four single jumps up the crate stair (carton pads) under the canopy, east along the laundry line between the
 * sheets (cloth), on along the lagged parapet pipe (cloth) over roof A's parapet and under the shed's kawara eave, down
 * onto the machine room's roof at karasu_nest, then the cable bridge to the antenna.
 *
 * B "gutter slide and spoon launcher" (fast, loud, exposed): ladder_top, a sprint across the open roof A, up the cinder
 * blocks onto the AC unit, a slide down the fallen gutter (metal) onto roof B, the spoon launcher (metal) onto the tank
 * stand's grating, up the tank's riser pipe (pole, metal) onto the tank (water_tank, tin), onto the machine room's roof at
 * karasu_nest, then the cable bridge to the antenna.
 */
export const ROUTES: Record<'A' | 'B', Route> = {
  A: {
    id: 'A',
    name: 'laundry lines and parapet pipes',
    kind: 'quiet',
    from: 'ladder_top',
    to: 'antenna',
    via: ['laundry_roof', 'karasu_nest', 'cable_bridge'],
    legs: [
      L('walk', ladder, [SX, 0, STAIR.z0 - 0.28], 'concrete', 'north along roof A past the hut to the laundry roof and the crate stair'),
      L('jump', [SX, 0, STAIR.z0 - 0.2], [SX, col(0).top, col(0).z0 + 0.2], 'cardboard', 'up onto the first crate', true),
      L('jump', [SX, col(0).top, col(0).z0 + 0.25], [SX, col(1).top, col(1).z0 + 0.2], 'cardboard', 'up onto the second', true),
      L('jump', [SX, col(1).top, col(1).z0 + 0.25], [SX, col(2).top, col(2).z0 + 0.2], 'cardboard', 'up onto the third', true),
      L('jump', [SX, col(2).top, col(2).z0 + 0.25], [SX, col(3).top, LINE.z], 'cardboard', 'up onto the top crate, on the laundry line by its post', true),
      L('balance', [SX, LINE_TOP, LINE.z], [LINE.x1, LINE_TOP, LINE.z], 'cloth', 'east along the laundry line between the sheets under the canopy', true),
      L('balance', [PIPE.x0, LINE_TOP, PIPE.z], [PIPE.x1, LINE_TOP, PIPE.z], 'cloth', "along the lagged parapet pipe over roof A's parapet, under the shed's kawara eave"),
      L('walk', [PUMP_BOX.x0 + 0.05, PUMP_BOX.top, PIPE.z], [(PUMP_BOX.x0 + PUMP_BOX.x1) / 2, PUMP_BOX.top, PUMP_BOX.z0 + 0.06], 'metal', "off the pipe's end onto the pump box on the machine room roof"),
      L('drop', [(PUMP_BOX.x0 + PUMP_BOX.x1) / 2, PUMP_BOX.top, PUMP_BOX.z0 + 0.06], [(PUMP_BOX.x0 + PUMP_BOX.x1) / 2, MACHINE.top, PUMP_BOX.z0 - 0.3], 'metal', 'down off the pump box onto the machine room roof'),
      L('walk', [(PUMP_BOX.x0 + PUMP_BOX.x1) / 2, MACHINE.top, PUMP_BOX.z0 - 0.3], nest, 'metal', "to Karasu's dish: karasu_nest"),
      ...TAIL,
    ],
  },
  B: {
    id: 'B',
    name: 'gutter slide and spoon launcher',
    kind: 'loud',
    from: 'ladder_top',
    to: 'antenna',
    via: ['water_tank', 'karasu_nest', 'cable_bridge'],
    legs: [
      L('sprint', ladder, [BLOCKS.x0 - 0.3, 0, GUTTER_SLIDE.z], 'concrete', 'sprint across the open roof A to the cinder blocks by the AC unit'),
      L('jump', [BLOCKS.x0 - 0.2, 0, GUTTER_SLIDE.z], [(BLOCKS.x0 + BLOCKS.x1) / 2, BLOCKS.top, GUTTER_SLIDE.z], 'concrete', 'up onto the cinder blocks'),
      L('jump', [(BLOCKS.x0 + BLOCKS.x1) / 2, BLOCKS.top, GUTTER_SLIDE.z], [AC_STEP.x0 + 0.18, AC_STEP.top, GUTTER_SLIDE.z], 'metal', "up onto the AC unit's lid at the gutter's high end"),
      L('slide', [GUTTER_SLIDE.x0, GUTTER_SLIDE.y0, GUTTER_SLIDE.z], [GUTTER_SLIDE.x1, GUTTER_SLIDE.y1, GUTTER_SLIDE.z], 'metal', 'down the fallen gutter through the broken parapet onto roof B'),
      L('walk', [GUTTER_SLIDE.x1 + 0.3, ROOF_B.y, GUTTER_SLIDE.z], [SPOON.x, ROOF_B.y, SPOON.hingeZ - SPOON.runup], 'concrete', "round to the spoon launcher's run up"),
      L('launch', [SPOON.x, ROOF_B.y, SPOON.hingeZ - SPOON.runup], [SPOON.x, STAND.top, STAND.z0 + 0.25], 'metal', "a walking jump into the spoon's bowl throws the rat onto the tank stand's grating"),
      L('walk', [SPOON.x, STAND.top, STAND.z0 + 0.25], [RISER.x, STAND.top, RISER.z - 0.06], 'metal', "along the grating to the tank's riser pipe"),
      L('pole', [RISER.x, STAND.top, RISER.z - 0.06], [RISER.x, TANK.top, RISER.z - 0.06], 'metal', 'up the riser pipe'),
      L('mantle', [RISER.x, TANK.top, RISER.z - 0.06], [RISER.x, TANK.top, TANK.z0 + 0.25], 'metal', 'onto the tank lid'),
      L('walk', [RISER.x, TANK.top, TANK.z0 + 0.25], [14.0, TANK.top, 7.35], 'metal', 'to the bottle cap: water_tank'),
      L('walk', [14.0, TANK.top, 7.35], nest, 'metal', "north off the tank lid onto the machine room roof: karasu_nest"),
      ...TAIL,
    ],
  },
};

/** P4-021: puddles on the wet roofs in rain (one set a floor: roofs A, C and D at 0, roof B at -1.4); roof D's under the sign. */
export const ROOFTOPS_PUDDLES: { top: PuddleSpot[]; b: PuddleSpot[] } = {
  top: [
    { x: 3.1, z: 1.9, rx: 0.5, rz: 0.3, seed: 1.7, yaw: 0.2 },
    { x: 4.3, z: 6.9, rx: 0.42, rz: 0.26, seed: 4.2, yaw: -0.4 },
    { x: 6.9, z: 3.0, rx: 0.36, rz: 0.22, seed: 7.3 },
    { x: 20.5, z: 7.7, rx: 0.55, rz: 0.32, seed: 2.9, yaw: 0.5 },
    { x: 21.9, z: 3.0, rx: 0.4, rz: 0.24, seed: 8.8, yaw: -0.2 },
    { x: 34.3, z: 3.5, rx: 0.65, rz: 0.36, seed: 6.1, yaw: 0.1 },
    { x: 31.6, z: 4.6, rx: 0.45, rz: 0.26, seed: 3.4, yaw: -0.3 },
    { x: 28.4, z: 3.2, rx: 0.38, rz: 0.24, seed: 9.6, yaw: 0.6 },
  ],
  b: [
    { x: 11.55, z: 1.7, rx: 0.48, rz: 0.3, seed: 5.5, yaw: 0.3 },
    { x: 12.9, z: 4.3, rx: 0.4, rz: 0.25, seed: 2.2, yaw: -0.5 },
  ],
};
