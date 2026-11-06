import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import { shelterDownwind, type GustShelter, type GustZone } from '../../../systems/gusts';
import type { HideSpot } from '../../../systems/hide';
import type { Surface } from '../../../systems/noise';

/**
 * Kurohama Harbor, part 2 (P6-024): the docks in the typhoon. Same frame as `layout.ts`: x east, z north, the floor at y 0, the sea north.
 *
 *   DOCK       x 14.44 to 53.56, z 18.15 to 27: the concrete past the warehouse door, closed by container walls west, south and east.
 *   rows       two rows of containers along x (`ROW_1`, `ROW_2`), the crane's concrete base and steel house (`CRANE`), ballast blocks
 *              (`BALLAST`). Each has a shelter box on its north side: the wind blows north, out to sea.
 *   the lip    z 27: past it the sea, a knock out (`SEA_KILL`).
 *   the boat   the Kujo boat lies stern on: its stern 1.2 m off the lip, its deck at 1.48 m, two mooring ropes splayed from bollards up to
 *              the stern's corners (rope a from the west, rope b from the east), a gangway in the middle. It can pull 3 m off in 6 s
 *              (`boatDeparture.ts`).
 *
 * Routes, both warehouse_door to the boat deck (`DOCK_ROUTES`): C over the container tops (fast, exposed to gusts, loud steel), D round
 * the lee of the shed and the rows, the crane base, its cable and rope a (hidden, slower).
 */

export const HALF_PI = Math.PI / 2;

/** The dock's floor and the sea. `lip` is the concrete's north edge; the sea's mean level is `seaY`. */
export const DOCK = { x0: 14.44, x1: 53.56, z0: 18.15, lip: 27, seaY: -1.1, faceY: -2.6 } as const;
/** The way the typhoon blows: north, out to sea, across the mooring ropes' splay and the rows' tops. */
export const WIND: [number, number] = [0, 1];

/** A container's plan size and height (the region's `container()` draws them). */
export const BOX = { w: 2.44, h: 2.6 } as const;
export type DockBox = { axis: 'x' | 'z'; x: number; z: number; y: number; len: number; mat: number };

/** The two rows the routes run on: single height, the 1 m gap between them a sprint jump. */
export const ROW_1 = { x0: 27, x1: 39.2, z0: 19.6, z1: 19.6 + BOX.w } as const;
export const ROW_2 = { x0: 40.2, x1: 52.4, z0: 19.6, z1: 19.6 + BOX.w } as const;
/** Every container on the docks. The walls are two high; the rows' tops are route C. */
export const DOCK_BOXES: readonly DockBox[] = [
  // The rows.
  { axis: 'x', x: ROW_1.x0, z: ROW_1.z0, y: 0, len: 6.1, mat: 1 },
  { axis: 'x', x: ROW_1.x0 + 6.1, z: ROW_1.z0, y: 0, len: 6.1, mat: 0 },
  { axis: 'x', x: ROW_2.x0, z: ROW_2.z0, y: 0, len: 6.1, mat: 2 },
  { axis: 'x', x: ROW_2.x0 + 6.1, z: ROW_2.z0, y: 0, len: 6.1, mat: 1 },
  // The west wall (it ends at the lip).
  { axis: 'z', x: DOCK.x0 - BOX.w, z: DOCK.z0, y: 0, len: DOCK.lip - DOCK.z0, mat: 2 },
  { axis: 'z', x: DOCK.x0 - BOX.w, z: DOCK.z0, y: BOX.h, len: DOCK.lip - DOCK.z0, mat: 1 },
  // The east wall.
  { axis: 'z', x: DOCK.x1, z: DOCK.z0 - BOX.w, y: 0, len: DOCK.lip - DOCK.z0 + BOX.w, mat: 0 },
  { axis: 'z', x: DOCK.x1, z: DOCK.z0 - BOX.w, y: BOX.h, len: DOCK.lip - DOCK.z0 + BOX.w, mat: 2 },
  // The south wall, east of the shed.
  { axis: 'x', x: 30.15, z: DOCK.z0 - BOX.w, y: 0, len: 12.2, mat: 0 },
  { axis: 'x', x: 42.35, z: DOCK.z0 - BOX.w, y: 0, len: 11.21, mat: 2 },
  { axis: 'x', x: 32.15, z: DOCK.z0 - BOX.w, y: BOX.h, len: 12.2, mat: 1 },
  // A short stack west of the door, cover for the staff lane.
  { axis: 'x', x: 15.2, z: 21.4, y: 0, len: 6.1, mat: 1 },
  { axis: 'x', x: 15.2, z: 21.4, y: BOX.h, len: 6.1, mat: 0 },
];

/** The crane's concrete base (a hop onto it) and its steel house (route D's ladder, the cable from its roof). */
export const CRANE = { x0: 31.4, x1: 36.2, z0: 22.8, z1: 25.4, top: 0.42, house: { x0: 32.2, x1: 35.9, z0: 23.2, z1: 25.0, top: 1.9 }, ladderX: 32.125, ladderZ: 24.1, legTop: 12.5 } as const;
/** Ballast blocks north east of the base: the lee the cable runs in. */
export const BALLAST = { x0: 36.4, x1: 41.2, z0: 22.2, z1: 23.9, top: 2.2 } as const;

/** Bollards: head radius, height. `A` and `B` hold the mooring ropes; the others are the quay's. */
export const BOLLARD = { r: 0.16, top: 0.4 } as const;
export const BOLLARD_A = { x: 40.2, z: 25.95 } as const;
export const BOLLARD_B = { x: 47.8, z: 25.95 } as const;
export const BOLLARDS: ReadonlyArray<{ id: string; x: number; z: number }> = [
  { id: 'a', ...BOLLARD_A },
  { id: 'b', ...BOLLARD_B },
  { id: 'c', x: 20.0, z: 25.95 },
  { id: 'd', x: 30.0, z: 25.95 },
];

/** The boat. Stern 1.2 m off the lip, a steel deck, a low bulwark (a hop up from the deck), the corner blocks the ropes come to. */
export const BOAT = {
  x: 44,
  beam: 4.6,
  stern: 28.2,
  bow: 40.6,
  /** Where the side alleys stop: the cabin and everything forward of it is solid. */
  fore: 34.0,
  deck: 1.48,
  rail: 1.9,
  railT: 0.14,
  gap: 1.2,
  cabin: { x0: 42.2, x1: 45.8, z0: 34.0, z1: 37.8, h: 2.3 },
  /** The stern's two openings: the gangway's and the gate a rat jumps from (x). */
  gangway: [42.75, 43.85] as const,
  gate: [44.6, 45.8] as const,
  corner: 0.32,
} as const;
export const BOAT_X0 = BOAT.x - BOAT.beam / 2;
export const BOAT_X1 = BOAT.x + BOAT.beam / 2;

/** Where a mooring rope comes aboard (its top, a corner block). */
export const ROPE_A_TOP = { x: BOAT_X0 + 0.16, z: BOAT.stern + 0.16 } as const;
export const ROPE_B_TOP = { x: BOAT_X1 - 0.16, z: BOAT.stern + 0.16 } as const;
/** A mooring rope as a line: its radius, the pole speed it is climbed at. */
export const ROPE = { r: 0.026, speed: 0.55, sway: 0.05 } as const;
export const CABLE = { r: 0.016 } as const;

const rope = (id: string, b: { x: number; z: number }, t: { x: number; z: number }): BalanceLine => ({
  id,
  points: [
    [b.x, BOLLARD.top - ROPE.r, b.z],
    [t.x, BOAT.rail - ROPE.r, t.z],
  ],
  radius: ROPE.r,
  surface: 'cloth',
  slack: ROPE.sway,
  moored: true,
  maxSpeed: ROPE.speed,
});

/** Fresh line objects a build: a slipped rope's `gone` must not outlive the region. */
export const dockLines = (): BalanceLine[] => [
  rope('mooring_rope_a', BOLLARD_A, ROPE_A_TOP),
  rope('mooring_rope_b', BOLLARD_B, ROPE_B_TOP),
  {
    id: 'crane_cable',
    points: [
      [CRANE.house.x1 - 0.08, CRANE.house.top - CABLE.r, CRANE.ladderZ + 0.5],
      [BOLLARD_A.x - 0.1, BOLLARD.top - CABLE.r, BOLLARD_A.z - 0.06],
    ],
    radius: CABLE.r,
    surface: 'metal',
  },
];

export const DOCK_POLES: ClimbPole[] = [
  // The steel ladder up the crane house's west end: taken from the base's top on its west side, up onto the house's roof.
  { id: 'crane_ladder', kind: 'pipe', foot: [CRANE.ladderX, CRANE.top, CRANE.ladderZ], top: [CRANE.ladderX, CRANE.house.top - 0.02, CRANE.ladderZ], radius: 0.025, arc: { mid: -HALF_PI, half: (75 * Math.PI) / 180 }, exit: [CRANE.house.x0 + 0.16, CRANE.house.top, CRANE.ladderZ] },
  // A lashing rod up row 1's south face, near its west end: onto the container tops.
  { id: 'row_lashing', kind: 'pipe', foot: [28.4, 0, ROW_1.z0 - 0.075], top: [28.4, BOX.h - 0.02, ROW_1.z0 - 0.075], radius: 0.02, arc: { mid: Math.PI, half: (75 * Math.PI) / 180 }, exit: [28.4, BOX.h, ROW_1.z0 + 0.16] },
];

/** Stacks of pallets off row 2's north face: route C's soft way down. */
export const DOCK_STACKS: ReadonlyArray<{ id: string; x0: number; x1: number; z0: number; z1: number; top: number; surface: Surface }> = [
  { id: 'dock_step_hi', x0: 47.2, x1: 48.4, z0: ROW_2.z1, z1: ROW_2.z1 + 1.0, top: +((13 * 0.4) / 3).toFixed(3), surface: 'wood' },
  { id: 'dock_step_lo', x0: 47.2, x1: 48.4, z0: ROW_2.z1 + 1.0, z1: ROW_2.z1 + 2.0, top: +((6.5 * 0.4) / 3).toFixed(3), surface: 'wood' },
];

/** Hide spots on the two routes: in the net heap by row 1, among the buoys by row 2. */
export const DOCK_HIDE_SPOTS: HideSpot[] = [
  { id: 'hide_net_pile', kind: 'bag', pos: [28.6, 0, 23.6], radius: 0.14 },
  { id: 'hide_buoys', kind: 'cans', pos: [42.6, 0, 23.2], radius: 0.14 },
];

// ---- Typhoon ---------------------------------------------------------------------------------------------------------------

const box3 = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): { min: Vec3Tuple; max: Vec3Tuple } => ({ min: [x0, y0, z0], max: [x1, y1, z1] });

/** The solid things with a lee, and how far their lee runs (m). The shed's north wall stands 6.4 m: its lee is the deepest. */
const LEE: ReadonlyArray<{ id: string; prop: { min: Vec3Tuple; max: Vec3Tuple }; depth: number }> = [
  { id: 'lee_shed', prop: box3(DOCK.x0, 0, 2, 30.15, 6.4, DOCK.z0), depth: 4.6 },
  { id: 'lee_south_wall', prop: box3(30.15, 0, DOCK.z0 - BOX.w, DOCK.x1, 2.6, DOCK.z0), depth: 1.45 },
  { id: 'lee_stack', prop: box3(15.2, 0, 21.4, 21.3, 5.2, 21.4 + BOX.w), depth: 2.4 },
  { id: 'lee_row_1', prop: box3(ROW_1.x0, 0, ROW_1.z0, ROW_1.x1, BOX.h, ROW_1.z1), depth: 1.4 },
  { id: 'lee_row_2', prop: box3(ROW_2.x0, 0, ROW_2.z0, ROW_2.x1, BOX.h, ROW_2.z1), depth: 1.4 },
  { id: 'lee_crane', prop: box3(CRANE.house.x0, 0, CRANE.house.z0, CRANE.house.x1, CRANE.house.top, CRANE.house.z1), depth: 1.5 },
  { id: 'lee_ballast', prop: box3(BALLAST.x0, 0, BALLAST.z0, BALLAST.x1, BALLAST.top, BALLAST.z1), depth: 2.2 },
];

/** The shelters: exact boxes behind each prop, the wind being along z. */
export const DOCK_SHELTERS: GustShelter[] = LEE.map((l) => shelterDownwind(l.id, l.prop, WIND, l.depth));

/** One schedule for both zones: a gust is one gust. */
const SEED = 'harbor_typhoon';
/**
 * The open dock past the rows (debris flies here, from z 23.9 out over the lip), and the rest of it behind (no debris: anything from
 * the wall would stop at the first row). Both blow north. The boxes reach over the rope's top at the rail.
 */
export const DOCK_GUSTS: GustZone[] = [
  // One gust, one howl: the rows' zone plays it (P6-025).
  { id: 'dock_lip', min: [22, -0.1, 23.9], max: [DOCK.x1, 6, BOAT.stern + 0.3], dir: WIND, dust: 0, seed: SEED, sfx: null, typhoon: { shelters: DOCK_SHELTERS, debris: { count: 4 } } },
  { id: 'dock_rows', min: [DOCK.x0, -0.1, DOCK.z0], max: [DOCK.x1, 6, 23.9], dir: WIND, dust: 0, seed: SEED, typhoon: { shelters: DOCK_SHELTERS, debris: false } },
];

/** Past the lip: a rat that reaches the water is knocked out, back to the checkpoint. */
export const SEA_KILL = { min: [-30, -6, DOCK.lip + 0.02] as Vec3Tuple, max: [110, DOCK.seaY + 0.2, 120] as Vec3Tuple };

// ---- Anchors ---------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

export const DOCK_ANCHORS: Record<string, Anchor> = {
  /** On the crane's concrete base, before the ladder up its house. */
  crane_base: A(31.85, CRANE.top, CRANE.ladderZ, HALF_PI, 0.15),
  /** On the boat's stern deck, facing forward at the cages. */
  kujo_boat: A(BOAT.x + 0.1, BOAT.deck, 29.4, 0, 0.14),
  /** On each bollard's head, facing up its rope. */
  mooring_rope_a: A(BOLLARD_A.x, BOLLARD.top, BOLLARD_A.z, 0.66, 0.18),
  mooring_rope_b: A(BOLLARD_B.x, BOLLARD.top, BOLLARD_B.z, -0.66, 0.18),
  /** On the lip behind the boat's gate, where a jump from the stern comes down, facing the land. */
  dock_edge: A(45.2, 0, 26.55, Math.PI, 0.12),
  // Helpers (not in regions.json).
  /** The door, on the dock's side. */
  dock_door: A(24.8, 0, 18.6, 0, 0.12),
  /** Route C: under the lashing rod, on row 1's top, both sides of the gap, the end of the tops, the stacks. */
  c_rod: A(28.4, 0, 19.3, 0, 0.2),
  c_top: A(28.4, BOX.h, ROW_1.z0 + 0.16, HALF_PI, 0.2),
  c_gap_w: A(39.08, BOX.h, 20.8, HALF_PI, 0.2),
  c_gap_e: A(40.34, BOX.h, 20.8, HALF_PI, 0.2),
  c_tops_end: A(47.8, BOX.h, ROW_2.z1 - 0.14, 0, 0.3),
  c_step_hi: A(47.8, 1.733, ROW_2.z1 + 0.5, 0, 0.2),
  c_step_lo: A(47.8, 0.867, ROW_2.z1 + 1.5, 0, 0.2),
  c_floor: A(47.8, 0, 24.6, 0, 0.12),
  /** Route D: the lee behind the shed, round row 1's west end, along its north face, the crane house's roof, the bollard. */
  d_lee: A(26.3, 0, 21.8, 0.4, 0.12),
  d_row: A(30.5, 0, 22.5, HALF_PI, 0.12),
  d_roof: A(CRANE.house.x0 + 0.16, CRANE.house.top, CRANE.ladderZ, HALF_PI, 0.2),
  d_cable: A(CRANE.house.x1 - 0.1, CRANE.house.top, CRANE.ladderZ + 0.5, 1.2, 0.3),
  /** On the corner blocks at the stern, where the ropes come aboard. */
  rail_a: A(ROPE_A_TOP.x, BOAT.rail, ROPE_A_TOP.z, 0.66, 0.2),
  rail_b: A(ROPE_B_TOP.x, BOAT.rail, ROPE_B_TOP.z, -0.66, 0.2),
  /** On the stern deck before the jump gate, facing the dock. */
  stern_gate: A((BOAT.gate[0] + BOAT.gate[1]) / 2, BOAT.deck, BOAT.stern + 0.3, Math.PI, 0.15),
  /** Tetsu's cage on the deck (M46), the gangway's foot and head. */
  tetsu_cage: A(44.35, BOAT.deck, 32.84, 0, 0.14),
  gangway_foot: A((BOAT.gangway[0] + BOAT.gangway[1]) / 2, 0, 25.2, 0, 0.14),
  // The floor staff's lanes on the dock (M46's patrols, the route scenarios' listeners).
  lane_dock_w: A(43.0, 0, 24.8, HALF_PI),
  lane_dock_e: A(52.0, 0, 24.8, -HALF_PI),
  /** M46: the quay man's short lane, east of the gangway: rope b is his, rope a past his sight. */
  lane_dock_m: A(47.5, 0, 24.8, HALF_PI),
  /** M46: the cages that open, for their markers: Haru's stand at each string. */
  m46_west_cage: A(43.8, BOAT.deck, 32.75, -HALF_PI, 0.14),
  m46_east_cage: A(45.72, BOAT.deck, 30.67, 0, 0.14),
  /** M46: the Kujo man posted under the hauled gangway, his eyes east along the quay. */
  gangway_post: A(44.6, 0, 25.6, HALF_PI),
};

/** Staff for the floor (`region('aiSpawn')`, M46's patrols): the warehouse lane's worker and the Kujo man who walks the dock. */
export const HARBOR_STAFF = {
  floor: { id: 'harbor_worker', archetype: 'dock_worker', route: [{ anchor: 'lane_w', wait: 1.5 }, { anchor: 'lane_e', wait: 1.5 }] },
  aisle: { id: 'harbor_kujo', archetype: 'kujo_staff', route: [{ anchor: 'lane_door', wait: 1.2 }, { anchor: 'lane_s', wait: 1.2 }] },
  dock: { id: 'dock_kujo', archetype: 'kujo_staff', route: [{ anchor: 'lane_dock_w', wait: 2 }, { anchor: 'lane_dock_e', wait: 2 }] },
} as const;
