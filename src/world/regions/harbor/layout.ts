import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { Surface } from '../../../systems/noise';
import { BOAT, BOLLARD, BOLLARD_A, BOLLARD_B, BOX, DOCK_ANCHORS, DOCK_POLES, DOCK_STACKS, dockLines, HARBOR_STAFF, ROPE_A_TOP, ROPE_B_TOP, ROW_2 } from './docksLayout';

export { HARBOR_STAFF };

/**
 * Kurohama Harbor (regions.json "harbor", P6-021 part 1; part 2, the docks, is `docksLayout.ts`). Real meters, x east, z north (the sea is north), the floor at y 0. The
 * region is 60 x 40 m; part 1 builds its south west corner:
 *
 *   YARD       x 1.2 to 6, z 4.2 to 14.8: the wet concrete strip outside the warehouse's west door, the chain link fence at x 1.2 with
 *              the gate left ajar (facility_gate), the storm culvert's mouth in its headwall behind the fence (the link to
 *              kujo_facility, through conn_facility_harbor, fires at gate_mouth), stacked containers closing both ends.
 *   WH         x 6 to 30, z 2 to 18: the warehouse floor: pallet stacks, the forklift (parked, off), the floodlights, puddles, the
 *              trolley with Tetsu's empty Kujo cage (warehouse_floor), the door to the docks in the north wall (warehouse_door).
 *
 * Routes (both from warehouse_floor to warehouse_door, `ROUTES`): A up the pallet stacks and along two strapping bands (quiet,
 * slow), B up the forklift's mast and along the overhead floodlight rail (fast, loud steel). The floor stays open as well: the
 * routes are what keep a rat off it once staff walk it (M46).
 */

export const HALF_PI = Math.PI / 2;

/** The warehouse's inside. `H` is the steel roof deck's underside; `T` the walls' thickness (corrugated sheet on a concrete plinth). */
export const WH = { x0: 6, x1: 30, z0: 2, z1: 18, H: 6.4, T: 0.15, plinth: 1.0 } as const;
export const YARD = { x0: 1.2, x1: 6, z0: 4.2, z1: 14.8 } as const;
/** The west door (open, the yard to the floor) and the door to the docks (rolled up): x or z span, the height. */
export const WEST_DOOR = { z0: 8.5, z1: 10.5, h: 2.6 } as const;
export const DOCK_DOOR = { x0: 23.4, x1: 26.2, h: 3.2 } as const;
/** The fence's line, the gate's opening and the 0.8 m it stands ajar (the leaf's free end at `ajar`). */
export const FENCE = { x: 1.2, h: 2.4, gate: [7.6, 11.4] as const, ajar: [9.1, 9.9] as const } as const;
/** The storm culvert's headwall behind the fence, with the mouth in it (the bore matches conn_facility_harbor's). */
export const HEADWALL = { x0: 0.1, x1: 0.42, z0: 8.3, z1: 10.7, top: 0.95, mouthR: 0.32, mouthY: 0.18, mouthZ: 9.5, stubX: 0.62 } as const;

/** Pallet height: three to the 0.4 m hop, so the stair's columns are real stacks of empty pallets. */
export const PALLET = { w: 1.2, d: 1.0, h: 0.4 / 3 } as const;
export type Stack = { id: string; x0: number; x1: number; z0: number; z1: number; top: number; surface: Surface; tarp?: boolean };

/** Route A's stair: five stacks east along z 6.5, each 0.4 m over the last, onto the tarped load. */
const STAIR_Z = [5.9, 7.1] as const;
export const STAIR: Stack[] = [0, 1, 2, 3, 4].map((i) => ({ id: `stair_${i + 1}`, x0: 15 + i, x1: 16 + i, z0: STAIR_Z[0], z1: STAIR_Z[1], top: +(0.4 * (i + 1)).toFixed(3), surface: 'wood' as Surface }));
/** The three tarped loads the bands join, and the two bales stepping down from the last. */
export const LOAD_W: Stack = { id: 'load_w', x0: 20, x1: 21.2, z0: 5.9, z1: 7.1, top: 2.0, surface: 'cloth', tarp: true };
export const LOAD_E: Stack = { id: 'load_e', x0: 25.4, x1: 26.6, z0: 5.9, z1: 7.1, top: 2.0, surface: 'cloth', tarp: true };
export const LOAD_N: Stack = { id: 'load_n', x0: 25.4, x1: 26.6, z0: 11.1, z1: 12.3, top: 2.0, surface: 'cloth', tarp: true };
export const BALE_HI: Stack = { id: 'bale_hi', x0: 25.4, x1: 26.6, z0: 12.3, z1: 13.3, top: 1.2, surface: 'cloth', tarp: true };
export const BALE_LO: Stack = { id: 'bale_lo', x0: 25.4, x1: 26.6, z0: 13.3, z1: 14.3, top: 0.6, surface: 'cloth', tarp: true };
/** Stacks that are only the warehouse's stock (they stand clear of both routes and the floor's lanes). */
export const STOCK: Stack[] = [
  { id: 'stock_sw', x0: 7.0, x1: 8.2, z0: 2.6, z1: 3.6, top: 1.2, surface: 'wood' },
  { id: 'stock_sw2', x0: 8.3, x1: 9.5, z0: 2.6, z1: 3.6, top: 0.8, surface: 'wood' },
  { id: 'stock_s', x0: 11.6, x1: 12.8, z0: 2.5, z1: 3.7, top: 2.2, surface: 'cloth', tarp: true },
  { id: 'stock_s2', x0: 13.0, x1: 14.2, z0: 2.5, z1: 3.7, top: 2.2, surface: 'cloth', tarp: true },
  { id: 'stock_s3', x0: 19.5, x1: 20.7, z0: 2.6, z1: 3.6, top: 1.6, surface: 'wood' },
  { id: 'stock_e', x0: 28.3, x1: 29.5, z0: 3.0, z1: 4.0, top: 1.6, surface: 'wood' },
  { id: 'stock_e2', x0: 28.3, x1: 29.5, z0: 8.4, z1: 9.6, top: 2.0, surface: 'cloth', tarp: true },
  { id: 'stock_ne', x0: 28.3, x1: 29.5, z0: 14.5, z1: 15.5, top: 0.8, surface: 'wood' },
  { id: 'stock_nw', x0: 7.0, x1: 8.2, z0: 15.2, z1: 16.2, top: 1.2, surface: 'wood' },
];

/** The strapping bands (route A, balance lines): flat woven band on edge ratchets, `R` their half thickness as a line. */
export const BAND = { R: 0.012, w: 0.035 } as const;
export const BAND_E = { x0: LOAD_W.x1, x1: LOAD_E.x0, z: 6.5, top: 2.0 } as const;
export const BAND_N = { x: 26.0, z0: LOAD_E.z1, z1: LOAD_N.z0, top: 2.0 } as const;

/** The floodlight rail (route B): a steel C rail 0.12 m wide hung from the roof, a 1 m gap where a section is out. */
export const RAIL = { z: 16.6, top: 3.1, w: 0.12, x0: 12.62, x1: 22.5, gap: [17.4, 18.4] as const, d: 0.14 } as const;
/** The sprinkler riser past the rail's east end (route B's way down, a pole). */
export const RISER = { x: 22.575, z: RAIL.z, r: 0.03, top: RAIL.top + 0.04 } as const;

/**
 * The forklift, parked along the north wall facing east, forks down on a pallet. Its lift cylinder stands in the mast's middle:
 * route B's way up (a pole from the pallet on the forks to the rail's west end).
 */
export const FORK = { z: RAIL.z, w: 1.0, x0: 10.1, x1: 12.15, hood: 1.05, guard: 2.1, mastX: 12.36, cyl: { x: 12.46, r: 0.04, top: RAIL.top - 0.02 }, tineTop: 0.16, tineX1: 13.7, palletTop: +(0.16 + PALLET.h).toFixed(3) } as const;

/** Tetsu's trolley: a flat steel cart, low enough that the cage on it reads from rat height and a hop reaches it, the door to the east. */
export const TROLLEY = { x: 13.7, z: 9.5, top: 0.44, l: 1.3, w: 0.75 } as const;

/** Floodlights: the lamp's place and where it aims. Four in the warehouse, one outside each door, three on the docks (a simple rig: P6-025 is the look). */
export const FLOODS: ReadonlyArray<{ id: string; at: Vec3Tuple; aim: Vec3Tuple; rail?: boolean; color: number; cd: number; dist: number }> = [
  { id: 'rail_w', at: [14.6, 2.78, RAIL.z - 0.1], aim: [14.0, 0, 11.5], rail: true, color: 0xdfe6ea, cd: 26, dist: 11 },
  { id: 'rail_e', at: [20.8, 2.78, RAIL.z - 0.1], aim: [21.5, 0, 11.5], rail: true, color: 0xdfe6ea, cd: 26, dist: 11 },
  { id: 'south_w', at: [12.5, 4.6, WH.z0 + 0.2], aim: [12.8, 0, 8.0], color: 0xdfe6ea, cd: 30, dist: 11 },
  { id: 'south_e', at: [23.5, 4.6, WH.z0 + 0.2], aim: [23.5, 0, 8.0], color: 0xdfe6ea, cd: 30, dist: 11 },
  { id: 'yard', at: [5.9, 3.4, 12.0], aim: [2.8, 0, 9.4], color: 0xffb060, cd: 18, dist: 9 },
  { id: 'apron', at: [24.8, 3.9, 18.3], aim: [24.8, 0.7, 24.0], color: 0xffb060, cd: 40, dist: 10 },
  { id: 'crane', at: [33.9, 6.2, 25.6], aim: [39.0, 0, 25.6], color: 0xdfe6ea, cd: 95, dist: 18 },
  { id: 'dock_e', at: [50.0, 5.0, 18.0], aim: [46.5, 0, 24.6], color: 0xffb060, cd: 105, dist: 17 },
  { id: 'boat', at: [44.0, 4.4, 33.8], aim: [44.0, 1.48, 29.6], color: 0xffe6c8, cd: 22, dist: 10 },
];

/** Render only fills (they wash the walls and the air under the roof; the gem never reads them): x, y, z, candela, reach. */
export const FILLS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [12.0, 3.6, 7.0, 10, 13],
  [24.0, 3.6, 7.0, 10, 13],
  [12.0, 3.6, 14.0, 9, 12],
  [24.0, 3.6, 14.0, 9, 12],
  [3.2, 2.4, 9.5, 4, 9],
  [28.6, 2.2, 18.5, 26, 10],
  [37.0, 3.0, 25.2, 15, 14],
  [46.0, 3.2, 25.4, 22, 14],
  [44.0, 4.2, 30.5, 8, 9],
];

// ---- Traversal data --------------------------------------------------------------------------------------------------------

/** The warehouse's bands, and each build's mooring ropes and cable (`dockLines`): a slipped rope must not outlive the region. */
export const harborBalance = (): BalanceLine[] => [...HARBOR_BALANCE, ...dockLines()];

export const HARBOR_BALANCE: BalanceLine[] = [
  { id: 'band_east', points: [[BAND_E.x0, BAND_E.top - BAND.R, BAND_E.z], [BAND_E.x1, BAND_E.top - BAND.R, BAND_E.z]], radius: BAND.R, surface: 'cloth' },
  { id: 'band_north', points: [[BAND_N.x, BAND_N.top - BAND.R, BAND_N.z0], [BAND_N.x, BAND_N.top - BAND.R, BAND_N.z1]], radius: BAND.R, surface: 'cloth' },
];

export const HARBOR_POLES: ClimbPole[] = [
  // The forklift's lift cylinder: taken from the pallet on the forks on its east side, climbed up to the rail's west end.
  { id: 'fork_mast', kind: 'pipe', foot: [FORK.cyl.x, FORK.palletTop, FORK.z], top: [FORK.cyl.x, FORK.cyl.top, FORK.z], radius: FORK.cyl.r, arc: { mid: HALF_PI, half: (75 * Math.PI) / 180 }, exit: [RAIL.x0 + 0.16, RAIL.top, RAIL.z] },
  // The sprinkler riser past the rail's east end: taken from the rail's top on its west side, climbed down to the floor.
  { id: 'riser', kind: 'pipe', foot: [RISER.x, 0, RISER.z], top: [RISER.x, RISER.top, RISER.z], radius: RISER.r, arc: { mid: -HALF_PI, half: (75 * Math.PI) / 180 } },
  ...DOCK_POLES,
];

export const HARBOR_HIDE_SPOTS: HideSpot[] = [
  { id: 'hide_trolley', kind: 'under', pos: [TROLLEY.x, 0, TROLLEY.z], radius: 0.16, along: HALF_PI },
  { id: 'hide_drums', kind: 'cans', pos: [16.55, 0, 3.5], radius: 0.14 },
  { id: 'hide_tarp', kind: 'bag', pos: [27.1, 0, 13.0], radius: 0.14 },
];

// ---- Anchors -------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/**
 * regions.json anchors not built. They stand on floors a rat could reach, with a reason:
 * container_maze, fish_market_road: permanent stubs. Only side jobs use them (M42 and the market road), no core mission goes there: on the
 * yard's south end.
 */
export const STUB_ANCHOR_IDS = ['container_maze', 'fish_market_road'] as const;
export const BUILT_ANCHOR_IDS = ['warehouse_floor', 'warehouse_door', 'facility_gate', 'crane_base', 'kujo_boat', 'mooring_rope_a', 'mooring_rope_b', 'dock_edge'] as const;

const R3 = (n: number): number => +n.toFixed(3);

export const HARBOR_ANCHORS: Record<string, Anchor> = {
  /** On the floor before the trolley, facing the empty cage (M44's end, M46's start). */
  warehouse_floor: A(12.4, 0, TROLLEY.z, HALF_PI, 0.14),
  /** In the door to the docks, facing out. */
  warehouse_door: A(24.8, 0, 17.7, 0, 0.12),
  /** On the yard's concrete past the gate, facing the warehouse's west door (the rat comes out of the culvert behind it). */
  facility_gate: A(2.4, 0, 9.5, HALF_PI, 0.12),
  /** Where the link to kujo_facility fires (`linkAt`): in the culvert's mouth, behind the gate. */
  gate_mouth: A(0.82, 0, 9.5, -HALF_PI, 0.12),
  ...DOCK_ANCHORS,
  // Stubs (see `STUB_ANCHOR_IDS`).
  container_maze: A(3.4, 0, 5.2, Math.PI, 0.12),
  fish_market_road: A(4.8, 0, 5.2, Math.PI, 0.12),
  // Helpers (not in regions.json).
  start: A(12.4, 0, TROLLEY.z, HALF_PI, 0.14),
  /** In the west door, on the yard's side and the floor's. */
  west_door: A(WH.x0 - 0.3, 0, 9.5, HALF_PI, 0.12),
  /** On the trolley's top by the empty cage (M44's look at it). */
  trolley_top: A(R3(TROLLEY.x - 0.42), TROLLEY.top, TROLLEY.z, HALF_PI, 0.15),
  /** Route A: the stair's foot, its stacks' tops, the loads, the bales, the floor past them. */
  a_foot: A(14.62, 0, 6.5, HALF_PI, 0.12),
  ...Object.fromEntries(STAIR.map((s, i) => [`a_stair_${i + 1}`, A(R3((s.x0 + s.x1) / 2), s.top, 6.5, HALF_PI, 0.2)])),
  a_load_w: A(20.6, 2.0, 6.5, HALF_PI, 0.2),
  a_load_e: A(26.0, 2.0, 6.5, 0, 0.2),
  a_load_n: A(26.0, 2.0, 11.7, 0, 0.2),
  a_bale_hi: A(26.0, 1.2, 12.8, 0, 0.2),
  a_bale_lo: A(26.0, 0.6, 13.8, 0, 0.2),
  a_floor: A(26.0, 0, 14.75, 0, 0.12),
  /** Route B: the forks' pallet, the rail's west end, both sides of its gap, its east end, the riser's foot. */
  b_forks: A(13.1, FORK.palletTop, RAIL.z, -HALF_PI, 0.15),
  b_rail: A(RAIL.x0 + 0.16, RAIL.top, RAIL.z, HALF_PI, 0.2),
  b_gap_w: A(17.28, RAIL.top, RAIL.z, HALF_PI, 0.2),
  b_gap_e: A(18.5, RAIL.top, RAIL.z, HALF_PI, 0.2),
  b_rail_end: A(22.41, RAIL.top, RAIL.z, HALF_PI, 0.2),
  b_riser_foot: A(22.6, 0, 16.2, 0, 0.12),
  // The eight prisoners' places on the yard (`region('prisoners', {op: 'spawn'})`), the line arriving behind Haru in M44.
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`prisoner_${i + 1}`, A(1.9 + (i % 4) * 0.45, 0, i < 4 ? 8.9 : 10.1, HALF_PI + ((i * 7) % 5) * 0.12 - 0.24)])),
  // The floor lanes for staff (`HARBOR_STAFF`: the route scenarios' listeners, M46's patrols). The worker walks across the floor; the Kujo
  // man walks the aisle between the door and the south stock. Together they watch the straight line to the door.
  lane_w: A(17.0, 0, 13.2, HALF_PI),
  lane_e: A(23.5, 0, 13.2, -HALF_PI),
  lane_door: A(22.5, 0, 16.4, Math.PI),
  lane_s: A(22.5, 0, 4.6, 0),
};

// ---- Traversal routes (GAME.md "Traversal routes in every region") --------------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'drop' | 'pole' | 'balance';
export type RouteId = 'A' | 'B' | 'C' | 'D';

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
const anc = (id: string): Vec3Tuple => HARBOR_ANCHORS[id]?.pos as Vec3Tuple;
const V = (x: number, y: number, z: number): Vec3Tuple => [x, y, z];

/**
 * A "pallets and strapping bands" (quiet and slow, wood and cloth, above a guard's head): warehouse_floor, the stair's foot, five hops up
 * the pallet stacks onto the tarped load (a_load_w), a balance east along the first band, the load at the corner (a_load_e), a balance
 * north along the second, the last load (a_load_n), soft drops onto the two bales, the floor, the door.
 * B "the floodlight rail" (fast and loud steel): warehouse_floor, a sprint to the forklift, a hop onto the pallet on its forks (b_forks),
 * a pole up the lift cylinder to the rail (b_rail), a sprint east along the steel, a sprint jump over the 1 m gap, on to its end, a pole
 * down the sprinkler riser, the door.
 */
export const ROUTES: Record<RouteId, Route> = {
  A: {
    id: 'A',
    name: 'pallets and strapping bands',
    from: 'warehouse_floor',
    to: 'warehouse_door',
    via: ['a_foot', 'a_stair_1', 'a_stair_5', 'a_load_w', 'a_load_e', 'a_load_n', 'a_bale_hi', 'a_bale_lo', 'a_floor'],
    legs: [
      L('sneak', anc('warehouse_floor'), anc('a_foot'), 'concrete', 'round the trolley to the foot of the pallet stacks: a_foot'),
      ...STAIR.map((s, i): RouteLeg => L('jump', i === 0 ? anc('a_foot') : anc(`a_stair_${i}`), anc(`a_stair_${i + 1}`), 'wood', `a hop onto stack ${i + 1} (top ${s.top} m)`)),
      L('jump', anc('a_stair_5'), anc('a_load_w'), 'cloth', 'onto the tarped load: a_load_w'),
      L('sneak', anc('a_load_w'), V(BAND_E.x0 - 0.02, BAND_E.top, BAND_E.z), 'cloth', "to the load's east edge"),
      L('balance', V(BAND_E.x0 - 0.02, BAND_E.top, BAND_E.z), V(BAND_E.x1 + 0.02, BAND_E.top, BAND_E.z), 'cloth', 'east along the first strapping band (balance)'),
      L('sneak', V(BAND_E.x1 + 0.02, BAND_E.top, BAND_E.z), anc('a_load_e'), 'cloth', 'onto the corner load: a_load_e'),
      L('sneak', anc('a_load_e'), V(BAND_N.x, BAND_N.top, BAND_N.z0 - 0.02), 'cloth', "to the load's north edge"),
      L('balance', V(BAND_N.x, BAND_N.top, BAND_N.z0 - 0.02), V(BAND_N.x, BAND_N.top, BAND_N.z1 + 0.02), 'cloth', 'north along the second band (balance)'),
      L('sneak', V(BAND_N.x, BAND_N.top, BAND_N.z1 + 0.02), anc('a_load_n'), 'cloth', 'onto the last load: a_load_n'),
      L('drop', V(BAND_N.x, 2.0, LOAD_N.z1 + 0.04), anc('a_bale_hi'), 'cloth', 'off its north edge onto the high bale (a soft drop)'),
      L('drop', V(BAND_N.x, 1.2, BALE_HI.z1 + 0.04), anc('a_bale_lo'), 'cloth', 'onto the low bale'),
      L('drop', V(BAND_N.x, 0.6, BALE_LO.z1 + 0.04), anc('a_floor'), 'concrete', 'to the floor'),
      L('sneak', anc('a_floor'), anc('warehouse_door'), 'concrete', 'to the door: warehouse_door'),
    ],
  },
  B: {
    id: 'B',
    name: 'the floodlight rail',
    from: 'warehouse_floor',
    to: 'warehouse_door',
    via: ['b_forks', 'b_rail', 'b_gap_w', 'b_gap_e', 'b_rail_end', 'b_riser_foot'],
    legs: [
      L('sprint', anc('warehouse_floor'), V(13.1, 0, 15.75), 'concrete', 'north to the forklift'),
      L('jump', V(13.1, 0, 15.75), anc('b_forks'), 'wood', 'a hop onto the pallet on its forks: b_forks'),
      L('pole', anc('b_forks'), anc('b_rail'), 'metal', "up the lift cylinder (a pole) onto the rail's west end: b_rail"),
      L('sprint', anc('b_rail'), anc('b_gap_w'), 'metal', 'a sprint east along the steel (loud)'),
      L('jump', anc('b_gap_w'), anc('b_gap_e'), 'metal', 'a sprint jump over the missing section (1 m)'),
      L('sprint', anc('b_gap_e'), anc('b_rail_end'), 'metal', 'on to its east end: b_rail_end'),
      L('pole', anc('b_rail_end'), V(RISER.x - 0.049, 0, RISER.z), 'metal', 'down the sprinkler riser (a pole)'),
      L('walk', V(RISER.x - 0.049, 0, RISER.z), anc('b_riser_foot'), 'concrete', "off its foot south, away from the pipe"),
      L('sprint', anc('b_riser_foot'), anc('warehouse_door'), 'concrete', 'to the door: warehouse_door'),
    ],
  },
  C: {
    id: 'C',
    name: 'the container tops',
    from: 'warehouse_door',
    to: 'kujo_boat',
    via: ['dock_door', 'c_rod', 'c_top', 'c_gap_w', 'c_gap_e', 'c_tops_end', 'c_step_hi', 'c_step_lo', 'c_floor', 'mooring_rope_b', 'rail_b'],
    legs: [
      L('sprint', anc('warehouse_door'), anc('dock_door'), 'concrete', 'out of the door: dock_door'),
      L('sprint', anc('dock_door'), anc('c_rod'), 'concrete', 'east along the shed to the lashing rod: c_rod'),
      L('pole', anc('c_rod'), anc('c_top'), 'metal', "up the rod (a pole) onto row 1's top: c_top"),
      L('sprint', anc('c_top'), anc('c_gap_w'), 'metal', 'a sprint east along the tops, loud steel, open to every gust'),
      L('jump', anc('c_gap_w'), anc('c_gap_e'), 'metal', 'a sprint jump over the 1 m gap between the rows'),
      L('sprint', anc('c_gap_e'), anc('c_tops_end'), 'metal', 'on along row 2 to its north edge: c_tops_end'),
      L('drop', V(47.8, BOX.h, ROW_2.z1 + 0.04), anc('c_step_hi'), 'wood', 'off the edge onto the high stack'),
      L('drop', V(47.8, DOCK_STACKS[0]?.top ?? 0, ROW_2.z1 + 1.04), anc('c_step_lo'), 'wood', 'onto the low stack'),
      L('drop', V(47.8, DOCK_STACKS[1]?.top ?? 0, ROW_2.z1 + 2.04), anc('c_floor'), 'concrete', 'to the floor'),
      L('sprint', anc('c_floor'), V(47.8, 0, BOLLARD_B.z - 0.5), 'concrete', 'across the open concrete to the bollard'),
      L('jump', V(47.8, 0, BOLLARD_B.z - 0.5), anc('mooring_rope_b'), 'metal', "a hop onto the bollard's head: mooring_rope_b"),
      L('balance', anc('mooring_rope_b'), V(ROPE_B_TOP.x, BOAT.rail, ROPE_B_TOP.z), 'cloth', 'up rope b (balance, 0.55 m/s), a gust here throws a walking rat off'),
      L('drop', V(ROPE_B_TOP.x - 0.2, BOAT.rail, ROPE_B_TOP.z + 0.2), anc('kujo_boat'), 'metal', 'off the corner block onto the deck: kujo_boat'),
    ],
  },
  D: {
    id: 'D',
    name: 'the crane base and its cable',
    from: 'warehouse_door',
    to: 'kujo_boat',
    via: ['dock_door', 'd_lee', 'd_row', 'crane_base', 'd_roof', 'd_cable', 'mooring_rope_a', 'rail_a'],
    legs: [
      L('sneak', anc('warehouse_door'), anc('dock_door'), 'concrete', 'out of the door: dock_door'),
      L('sneak', anc('dock_door'), anc('d_lee'), 'concrete', "along the shed's lee: d_lee"),
      L('sneak', anc('d_lee'), anc('d_row'), 'concrete', "round row 1's west end, into its lee: d_row"),
      L('sneak', anc('d_row'), V(30.75, 0, 24.1), 'concrete', 'to the crane base, by the coiled rope'),
      L('jump', V(30.75, 0, 24.1), anc('crane_base'), 'concrete', 'a hop onto the concrete base: crane_base'),
      L('pole', anc('crane_base'), anc('d_roof'), 'metal', "up the ladder (a pole) onto the crane house's roof: d_roof"),
      L('sneak', anc('d_roof'), anc('d_cable'), 'metal', 'along the roof to where the cable leaves it'),
      L('balance', anc('d_cable'), V(BOLLARD_A.x - 0.1, BOLLARD.top, BOLLARD_A.z - 0.06), 'metal', "down the cable (balance) in the ballast's lee, to rope a's bollard"),
      L('balance', anc('mooring_rope_a'), V(ROPE_A_TOP.x, BOAT.rail, ROPE_A_TOP.z), 'cloth', 'up rope a (balance, 0.55 m/s), its last two metres out of the lee'),
      L('drop', V(ROPE_A_TOP.x + 0.2, BOAT.rail, ROPE_A_TOP.z + 0.2), anc('kujo_boat'), 'metal', 'off the corner block onto the deck: kujo_boat'),
    ],
  },
};
