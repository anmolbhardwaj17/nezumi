import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { Surface } from '../../../systems/noise';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { GasChamberBox } from '../../prefabs/gasChamber';

/**
 * The Kujo Pest Control facility (regions.json "kujo_facility", P6-015 part 1). Real meters, x east, z north, the floor at y 0,
 * the roof's underside at `CEIL`. The building is 25 x 20 m; part 1 builds its south half:
 *
 *   LAB        x 0 to 9, z 0 to 11: the lab bench island with its reagent shelf, the fume hood, the steel cabinets, the
 *              galvanised duct trunk overhead (its roof stack and inspection door at the west end: vent_route), the branch
 *              to the grille over the bench.
 *   GAS        x 9.15 to 15, z 3 to 6: the decon corridor, filled by the two gas cycle chambers side by side (the only floor
 *              way from the lab to the cages), a control console between them; the trunk runs over it.
 *   CAGES      x 15.15 to 25, z 0 to 11: rows of wire cages on steel racks (R1 on the south wall, the island R2 cut by a cross
 *              aisle, the island R3, R4 on the north wall), the main aisle from the door east to Tetsu's cage on its table
 *              (tetsu_cage), the fan box at the trunk's end and the cable trays to the racks.
 *   Stub rooms for part 2 (sealed): the plant room south of the corridor (sprinkler_valve), the security office north of it
 *   (security_office), the conveyor hall and the loading dock (z 11.15 to 20: conveyor, loading_dock).
 */
export const HALF_PI = Math.PI / 2;
export const WALL = 0.15;
export const CEIL = 4.2;
export const BLD = { x0: 0, x1: 25, z0: 0, z1: 20 } as const;
export const DOOR_H = 2.6;

export const LAB = { x0: 0, x1: 9, z0: 0, z1: 11 } as const;
/** The lab and the stub rooms' wall (its opening into the decon corridor). */
export const W_LG = { x0: 9, x1: 9 + WALL } as const;
export const GAS = { x0: W_LG.x1, x1: 15, z0: 3, z1: 6 } as const;
/** The corridor's side walls (south, north). */
export const W_GS = { z0: GAS.z0 - WALL, z1: GAS.z0 } as const;
export const W_GN = { z0: GAS.z1, z1: GAS.z1 + WALL } as const;
export const W_GC = { x0: GAS.x1, x1: GAS.x1 + WALL } as const;
export const CAGES = { x0: W_GC.x1, x1: 25, z0: 0, z1: 11 } as const;
/** The south half's north wall (closed in part 1; part 2 opens it to the conveyor hall). */
export const W_N = { z0: 11, z1: 11 + WALL } as const;
export const PLANT = { x0: GAS.x0, x1: GAS.x1, z0: 0, z1: W_GS.z0 } as const;
export const SECURITY = { x0: GAS.x0, x1: GAS.x1, z0: W_GN.z1, z1: W_N.z0 } as const;
export const NORTH = { x0: 0, x1: 25, z0: W_N.z1, z1: 20 } as const;

// ---- The duct (route A's way and the vent route) ---------------------------------------------------------------------------

/** The galvanised trunk: 0.5 wide, 0.4 tall, from the roof stack in the lab's west end east over the corridor into the cages. */
export const TRUNK = { x0: 0.35, x1: CAGES.x0, z0: 4.25, z1: 4.75, y0: 2.9, top: 3.3 } as const;
export const TRUNK_Z = (TRUNK.z0 + TRUNK.z1) / 2;
/** The roof stack over its west end (the vent the rat came down), its inspection door open on its east face. */
export const STACK = { x0: 0.4, x1: 0.9, z0: TRUNK.z0, z1: TRUNK.z1 } as const;
export const STACK_DOOR = { w: 0.24, h: 0.26 } as const;
/** The branch north off the trunk to the supply grille over the bench (its end open: the way down for route B). */
export const BRANCH = { x0: 4.45, x1: 4.75, z0: TRUNK.z1, z1: 5.45, y0: 3.0, top: TRUNK.top } as const;
export const BRANCH_X = (BRANCH.x0 + BRANCH.x1) / 2;
/** The holes in the walls round the trunk: the lab wall's is a squeeze (0.1 m over its top), the cage wall's walkable. */
export const SQUEEZE_H = 0.1;
export const HOLE_LG = { z0: TRUNK.z0 - 0.03, z1: TRUNK.z1 + 0.03, y0: TRUNK.y0 - 0.02, y1: TRUNK.top + SQUEEZE_H } as const;
export const HOLE_GC = { z0: TRUNK.z0 - 0.03, z1: TRUNK.z1 + 0.03, y0: TRUNK.y0 - 0.02, y1: TRUNK.top + 0.34 } as const;
/** The fan coil box the trunk ends in, inside the cage room's west wall (its top flush with the trunk's). */
export const FAN_BOX = { x0: CAGES.x0, x1: 16.4, z0: 4.0, z1: 5.0, y0: 2.75, top: TRUNK.top } as const;
/** The junction box hung from the roof where the cable run turns east, its top flush too. */
export const JBOX = { x0: 15.85, x1: 16.15, z0: 6.5, z1: 6.8, y0: 3.05, top: TRUNK.top } as const;
/** The cable bundles in their wire basket trays (balance lines, cloth: quiet): north off the fan box, then east over R3. */
export const BUNDLE_R = 0.025;
export const TRAY_N = { x: 16.0, z0: FAN_BOX.z1, z1: JBOX.z0 } as const;
export const TRAY_E = { z: (JBOX.z0 + JBOX.z1) / 2, x0: JBOX.x1, x1: 22.8 } as const;

// ---- The lab ---------------------------------------------------------------------------------------------------------------

/** The island bench (a cabinet base, laminate top), its reagent shelf on the middle (the top under the branch's end). */
export const BENCH = { x0: 3.0, x1: 6.4, z0: 4.4, z1: 6.4, top: 0.92 } as const;
export const SHELF = { x0: 3.2, x1: 6.2, z0: 5.35, z1: 5.75, mid: 1.42, top: 1.95 } as const;
/** The fume hood on the south wall, its counter run, the steel cabinets on the north wall, the lab table (west). */
export const HOOD = { x0: 1.0, x1: 2.6, z0: 0, z1: 0.85, top: 2.3, work: 0.9 } as const;
export const COUNTER_S = { x0: 2.6, x1: 8.4, z0: 0, z1: 0.7, top: 0.92 } as const;
export const CABINETS = { x0: 0.6, x1: 8.0, z0: 10.45, z1: 11, top: 1.9 } as const;
export const TABLE = { x0: 0.6, x1: 2.0, z0: 7.8, z1: 8.6, top: 0.75 } as const;

// ---- The decon corridor and its chambers ------------------------------------------------------------------------------------

/** The two chambers side by side across the corridor (4 m long, their outer walls against the corridor's), mouths west and east. */
export const CHAMBERS: readonly GasChamberBox[] = [
  { id: 'gas_south', min: [10.2, 0, 3.06], max: [14.2, 0.9, 3.96] },
  { id: 'gas_north', min: [10.2, 0, 5.04], max: [14.2, 0.9, 5.94] },
];
/** The control console between them (its top out of reach from the floor). */
export const CONSOLE = { x0: 10.2, x1: 14.2, z0: 4.02, z1: 4.98, top: 1.1 } as const;

// ---- The cage room -------------------------------------------------------------------------------------------------------

/** A rack of cages: the footprint, how many cage rows deep (1 against a wall, 2 for an island) and the side its fronts face. */
export interface Rack {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Fronts: +1 north, -1 south, 0 both (an island). */
  face: 1 | -1 | 0;
}
/** Three tiers of cages: the shelf boards' tops, the cages' height; the top tier's wire roofs are the rack's top (1.2 m). */
export const TIERS = [0.1, 0.475, 0.85] as const;
export const CAGE_H = 0.35;
export const RACK_TOP = TIERS[2] + CAGE_H;
export const CAGE_W = 0.55;
export const RACKS: readonly Rack[] = [
  { id: 'r1', x0: 16.4, x1: 24.6, z0: 0.15, z1: 0.75, face: 1 },
  { id: 'r2a', x0: 16.0, x1: 19.6, z0: 1.75, z1: 2.95, face: 0 },
  { id: 'r2b', x0: 20.6, x1: 24.0, z0: 1.75, z1: 2.95, face: 0 },
  { id: 'r3', x0: 17.4, x1: 24.0, z0: 6.05, z1: 7.25, face: 0 },
  { id: 'r4', x0: 16.4, x1: 24.6, z0: 10.25, z1: 10.85, face: -1 },
];
export const R2_Z = (1.75 + 2.95) / 2;
export const R3_Z = (6.05 + 7.25) / 2;
/** One cage on a rack: its middle (x), the floor it stands on (y), its front and back planes (z), the way its front faces. */
export interface CageSlot {
  rack: string;
  index: number;
  tier: number;
  x: number;
  y: number;
  zFront: number;
  zBack: number;
  face: 1 | -1;
}
/** Every cage of a rack: rows (one, or two back to back on an island), tiers, cages along x with 3 cm between them. */
export function cageSlots(r: Rack): CageSlot[] {
  const out: CageSlot[] = [];
  const pitch = CAGE_W + 0.03;
  const n = Math.max(1, Math.floor((r.x1 - r.x0 - 0.06) / pitch));
  const x0 = (r.x0 + r.x1) / 2 - ((n - 1) * pitch) / 2;
  const mid = (r.z0 + r.z1) / 2;
  const rows: Array<{ face: 1 | -1; zFront: number; zBack: number }> = r.face === 0 ? [{ face: -1, zFront: r.z0 + 0.02, zBack: mid - 0.01 }, { face: 1, zFront: r.z1 - 0.02, zBack: mid + 0.01 }] : r.face > 0 ? [{ face: 1, zFront: r.z1 - 0.02, zBack: r.z0 + 0.02 }] : [{ face: -1, zFront: r.z0 + 0.02, zBack: r.z1 - 0.02 }];
  let index = 0;
  for (const row of rows) {
    for (let t = 0; t < TIERS.length; t++) {
      for (let i = 0; i < n; i++) out.push({ rack: r.id, index: index++, tier: t, x: x0 + i * pitch, y: TIERS[t] as number, zFront: row.zFront, zBack: row.zBack, face: row.face });
    }
  }
  return out;
}

/**
 * The prisoners shown in their cages (`prisoners.ts`): two clan rats and two Dobu-kai (the olive tint, decisions 2026-11-04 art
 * call 5) in the cages along the main aisle, facing out. P6-019's mass escort spawns its own and stages these away.
 */
export const PRISONER_LOOKS = {
  clan_a: { id: 'prisoner_clan_a', fur: 0x6a5e56, belly: 0x8a7e72, seed: 101 },
  clan_b: { id: 'prisoner_clan_b', fur: 0x7c6a58, belly: 0x9a8a78, earDamage: 0.3, seed: 103, scale: 0.94 },
  dobu_a: { id: 'prisoner_dobu_a', fur: 0x5c5a3a, belly: 0x7a7656, skin: 0xa9786f, tail: 0x93706a, scale: 1.12, build: 0.92, snout: 1.1, scar: true, earDamage: 0.4, seed: 107 },
  dobu_b: { id: 'prisoner_dobu_b', fur: 0x585a36, belly: 0x76744f, skin: 0xa9786f, tail: 0x93706a, scale: 1.1, build: 0.95, snout: 1.08, seed: 109 },
} as const;
export const PRISONERS: ReadonlyArray<{ id: string; look: keyof typeof PRISONER_LOOKS; rack: string; row: 1 | -1; tier: number; slot: number }> = [
  { id: 'prisoner_1', look: 'clan_a', rack: 'r2a', row: 1, tier: 0, slot: 1 },
  { id: 'prisoner_2', look: 'dobu_a', rack: 'r2a', row: 1, tier: 1, slot: 4 },
  { id: 'prisoner_3', look: 'clan_b', rack: 'r3', row: -1, tier: 0, slot: 3 },
  { id: 'prisoner_4', look: 'dobu_b', rack: 'r3', row: -1, tier: 1, slot: 7 },
];

/** Route B's step up to R2a's top: two stacked supply crates against its west end. */
export const CRATE_LO = { x0: 15.2, x1: 15.58, z0: 2.0, z1: 2.75, top: 0.4 } as const;
export const CRATE_HI = { x0: 15.58, x1: 16.0, z0: 1.95, z1: 2.8, top: 0.8 } as const;
/** Folded hazmat suits in their bags on R3's top under the east tray's end (route A lands soft on them: cloth). */
export const SUITS = { x0: 22.62, x1: 23.22, z0: 6.33, z1: 6.97, top: RACK_TOP + 0.07 } as const;
/** The wash down hose hanging off its wall bracket past R2b's east end (route B's way down: a pole). */
export const HOSE = { x: 24.075, z: R2_Z, r: 0.016, top: 1.9 } as const;
/** Tetsu's cage on its steel table at the east end of the main aisle, under the east camera. */
export const TETSU_TABLE = { x0: 24.0, x1: 24.85, z0: 4.1, z1: 4.9, top: 0.6 } as const;
export const TETSU_CAGE = { length: 0.6, width: 0.4, height: 0.32 } as const;

// ---- The look's fixtures (P6-016) -----------------------------------------------------------------------------------------

/**
 * The roof's wired glass skylights (night sky by day and night, the storm's lightning): x0, x1, z0, z1, between the roof beams.
 * Drawn panes under the slab; the roof stays one solid box. The rat never reaches them.
 */
export const SKYLIGHTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [3.4, 5.6, 1.2, 3.2],
  [6.4, 8.6, 7.4, 9.4],
  [18.4, 20.6, 3.4, 5.6],
  [21.4, 23.4, 7.4, 9.4],
];
/** The cage room's monitor bank on its west wall north of the door: three screens over the feed sacks, out of everyone's reach. */
export const MONITORS = { x: CAGES.x0, z: [7.3, 7.92, 8.54], y: 1.72, w: 0.56, h: 0.4, depth: 0.09 } as const;
/** Where the thunder comes from: the loading dock's door in the north hall's east end (part 2 opens it to the harbor). */
export const DOCK_DOOR = [24.6, 1.6, 19.6] as const;

// ---- Cameras --------------------------------------------------------------------------------------------------------------

/** The three CCTV cameras (P3-010 rules): lens 2.4 m up, 0.2 m out from its wall, the base heading out of it. */
export interface KujoCamera {
  id: string;
  lens: Vec3Tuple;
  yaw: number;
  side: 1 | -1;
  run: number;
  phase: number;
  sweepDeg: number;
}
export const CAM_Y = 2.4;
export const KUJO_CAMERAS: KujoCamera[] = [
  // The lab's east wall north of the corridor opening, looking west over the lab's floor and the bench's north side.
  { id: 'cam_lab', lens: [W_LG.x0 - 0.2, CAM_Y, 8.4], yaw: -HALF_PI, side: 1, run: 0.3, phase: 0, sweepDeg: 45 },
  // The cage room's west wall north of the door, looking east down the main aisle.
  { id: 'cam_cages_w', lens: [CAGES.x0 + 0.2, CAM_Y, 6.6], yaw: HALF_PI + 0.25, side: 1, run: 0.3, phase: 2.7, sweepDeg: 40 },
  // Over Tetsu's cage on the east wall, looking west along the main aisle (a narrower sweep: the racks' ends out of it).
  { id: 'cam_cages_e', lens: [CAGES.x1 - 0.2, CAM_Y, 4.5], yaw: -HALF_PI, side: -1, run: 0.3, phase: 5.1, sweepDeg: 25 },
];

// ---- Traversal data ---------------------------------------------------------------------------------------------------------

export const KUJO_SQUEEZE: SqueezeGap[] = [
  // Route A: along the trunk's top through the lab wall's fire collar (0.1 m over the duct).
  { id: 'duct_collar', a: [W_LG.x0 - 0.04, TRUNK.top, TRUNK_Z], b: [W_LG.x1 + 0.04, TRUNK.top, TRUNK_Z], height: SQUEEZE_H - 0.01, width: TRUNK.z1 - TRUNK.z0 },
];

export const KUJO_BALANCE: BalanceLine[] = [
  { id: 'tray_north', points: [[TRAY_N.x, TRUNK.top - BUNDLE_R, TRAY_N.z0], [TRAY_N.x, TRUNK.top - BUNDLE_R, TRAY_N.z1]], radius: BUNDLE_R, surface: 'cloth' },
  { id: 'tray_east', points: [[TRAY_E.x0, TRUNK.top - BUNDLE_R, TRAY_E.z], [TRAY_E.x1, TRUNK.top - BUNDLE_R, TRAY_E.z]], radius: BUNDLE_R, surface: 'cloth' },
];

export const KUJO_POLES: ClimbPole[] = [
  // The hose hanging past R2b's east end: taken from the rack's top on its west side, climbed down to the floor.
  { id: 'wash_hose', kind: 'pipe', foot: [HOSE.x, 0, HOSE.z], top: [HOSE.x, HOSE.top, HOSE.z], radius: HOSE.r, arc: { mid: -HALF_PI, half: (75 * Math.PI) / 180 } },
];

export const KUJO_HIDE_SPOTS: HideSpot[] = [
  { id: 'hide_lab_table', kind: 'under', pos: [(TABLE.x0 + TABLE.x1) / 2, 0, (TABLE.z0 + TABLE.z1) / 2], radius: 0.16, along: HALF_PI },
  { id: 'hide_canisters', kind: 'cans', pos: [0.32, 0, 2.2], radius: 0.12 },
  { id: 'hide_tetsu_table', kind: 'under', pos: [(TETSU_TABLE.x0 + TETSU_TABLE.x1) / 2, 0, (TETSU_TABLE.z0 + TETSU_TABLE.z1) / 2], radius: 0.14, along: 0 },
  { id: 'hide_sacks', kind: 'bag', pos: [16.0, 0, 9.4], radius: 0.14 },
];

// ---- Anchors -------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/**
 * The anchors regions.json lists that part 2 builds (P6-018, P6-019 and the M44 tasks): each stands on the floor of its sealed
 * room for now. security_office and sprinkler_valve in the security office and the plant room either side of the corridor,
 * conveyor and loading_dock in the north hall (the conveyor hall and the dock to the harbor).
 */
export const STUB_ANCHOR_IDS = ['security_office', 'sprinkler_valve', 'conveyor', 'loading_dock'] as const;
export const BUILT_ANCHOR_IDS = ['vent_route', 'lab_bench', 'gas_chamber', 'cage_room', 'tetsu_cage'] as const;

export const KUJO_ANCHORS: Record<string, Anchor> = {
  /** On the trunk's top at the roof stack's open inspection door (M43's start), facing east along it. */
  vent_route: A(1.3, TRUNK.top, TRUNK_Z, HALF_PI, 0.2),
  /** On the bench top north of the reagent shelf, facing east. */
  lab_bench: A(4.6, BENCH.top, 6.05, HALF_PI, 0.15),
  /** In the corridor's west end before the chambers' mouths, facing east into them. */
  gas_chamber: A(9.65, 0, 4.5, HALF_PI, 0.12),
  /** Inside the cage room's door at the main aisle's head, facing east down it. */
  cage_room: A(15.6, 0, 4.5, HALF_PI, 0.12),
  /** On the floor before Tetsu's table (under the east camera: its blind ring), facing his cage. */
  tetsu_cage: A(23.85, 0, 4.5, HALF_PI, 0.15),
  // Part 2 stubs (sealed rooms).
  security_office: A(12.0, 0, 8.6, 0, 0.12),
  sprinkler_valve: A(12.0, 0, 1.4, Math.PI, 0.12),
  conveyor: A(17.0, 0, 15.5, HALF_PI, 0.12),
  loading_dock: A(24.0, 0, 18.0, HALF_PI, 0.12),
  // Helpers (not in regions.json).
  start: A(1.3, TRUNK.top, TRUNK_Z, HALF_PI, 0.2),
  /** The lab floor north of the bench (route B's drop), the corridor's mouths of each chamber, out of them. */
  lab_floor: A(4.6, 0, 6.75, HALF_PI, 0.12),
  south_mouth: A(9.75, 0, 3.51, HALF_PI, 0.12),
  north_mouth: A(9.75, 0, 5.49, HALF_PI, 0.12),
  south_out: A(14.75, 0, 3.51, HALF_PI, 0.12),
  north_out: A(14.75, 0, 5.49, HALF_PI, 0.12),
  /** Route A: on the trunk before the lab wall's collar, past it over the corridor, the fan box, the junction box. */
  a_collar: A(8.85, TRUNK.top, TRUNK_Z, HALF_PI, 0.2),
  a_corridor: A(11.5, TRUNK.top, TRUNK_Z, HALF_PI, 0.25),
  a_fan_box: A(16.0, TRUNK.top, 4.8, 0, 0.2),
  a_jbox: A(16.0, TRUNK.top, TRAY_E.z, HALF_PI, 0.2),
  /** R3's top under the east tray's end, its east end. */
  a_r3: A(22.92, SUITS.top, R3_Z, HALF_PI, 0.2),
  a_r3_end: A(23.9, RACK_TOP, R3_Z, HALF_PI, 0.2),
  /** Route B: the branch's end over the shelf, the shelf's top, the crates, R2a's and R2b's tops, the hose. */
  b_branch: A(BRANCH_X, TRUNK.top, BRANCH.z1 - 0.08, 0, 0.25),
  b_shelf: A(BRANCH_X, SHELF.top, 5.55, 0, 0.2),
  b_crate_lo: A(15.39, CRATE_LO.top, 2.5, Math.PI, 0.15),
  b_crate_hi: A(15.79, CRATE_HI.top, 2.38, HALF_PI, 0.15),
  b_r2a: A(16.3, RACK_TOP, R2_Z, HALF_PI, 0.2),
  b_r2a_end: A(19.45, RACK_TOP, R2_Z, HALF_PI, 0.2),
  b_r2b: A(20.95, RACK_TOP, R2_Z, HALF_PI, 0.2),
  b_hose: A(23.95, RACK_TOP, R2_Z, HALF_PI, 0.2),
  b_hose_foot: A(24.03, 0, 3.15, 0, 0.15),
  /** On the table top north of Tetsu's cage, at its bars (M43: Haru's spot for Tetsu's talk), facing the cage. */
  tetsu_bars: A(24.26, TETSU_TABLE.top, 4.82, Math.PI, 0.15),
  /** The trunk's top at the branch (M43: both routes pass it; a restart on the duct). */
  a_branch: A(BRANCH_X, TRUNK.top, TRUNK_Z, HALF_PI, 0.2),
  // M43's staff lanes (P6-017). The lab pair: north along the cabinets (z 9.6: too far north to see the chamber mouths through the
  // corridor opening), the other by the hood on the west side (north south, it never faces the corridor). The cage room pair:
  // the main aisle's middle and the north aisle.
  staff_lab_w: A(3.2, 0, 9.6, -HALF_PI),
  staff_lab_e: A(7.4, 0, 9.6, HALF_PI),
  staff_hood_s: A(2.5, 0, 1.7, Math.PI),
  staff_hood_n: A(2.5, 0, 7.0, 0),
  staff_aisle_w: A(18.2, 0, 4.5, -HALF_PI),
  staff_aisle_e: A(22.8, 0, 4.5, HALF_PI),
  staff_north_w: A(16.6, 0, 8.6, -HALF_PI),
  staff_north_e: A(23.2, 0, 8.6, HALF_PI),
};

// ---- Traversal routes (GAME.md "Traversal routes in every region") --------------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'drop' | 'pole' | 'balance' | 'squeeze' | 'gas';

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
  kind: 'high' | 'racks';
  from: string;
  to: string;
  via: string[];
  legs: RouteLeg[];
}

const L = (move: RouteMove, from: Vec3Tuple, to: Vec3Tuple, surface: Surface, note: string): RouteLeg => ({ move, from, to, surface, note });
const anc = (id: string): Vec3Tuple => KUJO_ANCHORS[id]?.pos as Vec3Tuple;
const V = (x: number, y: number, z: number): Vec3Tuple => [x, y, z];

/**
 * A "ducts and cable trays" (hidden and quiet, slow; no camera sees it): vent_route, east along the trunk's top over the lab
 * (sneak), the fire collar in the lab wall (a squeeze), on over the corridor and its chambers (gas_chamber below), through the
 * cage room wall onto the fan box, north along the cable bundle in its tray (balance), the junction box, east along the next
 * tray over R3 (balance), off its end onto the bagged suits on R3 (a soft drop), its wire tops, east along them, off R3's end (a drop), round Tetsu's table
 * under the east camera to tetsu_cage.
 * B "the cage rack run" (fast and loud, it crosses the lab camera's and the east camera's sweeps): vent_route, along the trunk to the
 * branch, its open end over the bench (a drop onto the reagent shelf, a drop onto the bench: lab_bench), down to the floor, a
 * sprint through a gas chamber in its safe phase (gas_chamber), the cage room's door (cage_room), hops up the crates onto R2a's
 * wire tops (jumps), a sprint along them and a jump across the cross aisle onto R2b, the wash hose down past its end (a pole),
 * north to tetsu_cage.
 */
export const ROUTES: Record<'A' | 'B', Route> = {
  A: {
    id: 'A',
    name: 'ducts and cable trays',
    kind: 'high',
    from: 'vent_route',
    to: 'tetsu_cage',
    via: ['a_collar', 'gas_chamber', 'a_fan_box', 'a_jbox', 'a_r3', 'cage_room'],
    legs: [
      L('sneak', anc('vent_route'), anc('a_collar'), 'metal', "east along the trunk's top over the lab"),
      L('squeeze', V(W_LG.x0 - 0.04, TRUNK.top, TRUNK_Z), V(W_LG.x1 + 0.04, TRUNK.top, TRUNK_Z), 'metal', "through the lab wall's fire collar (a squeeze)"),
      L('sneak', V(W_LG.x1 + 0.04, TRUNK.top, TRUNK_Z), anc('a_corridor'), 'metal', 'on over the corridor, the gas chambers below (gas_chamber)'),
      L('sneak', anc('a_corridor'), V(16.0, TRUNK.top, TRUNK_Z), 'metal', "through the cage room wall's hole onto the fan box (cage_room below)"),
      L('sneak', V(16.0, TRUNK.top, TRUNK_Z), anc('a_fan_box'), 'metal', "to the fan box's north edge: a_fan_box"),
      L('balance', V(TRAY_N.x, TRUNK.top, TRAY_N.z0), V(TRAY_N.x, TRUNK.top, TRAY_N.z1), 'cloth', 'north along the cable bundle in its tray (balance)'),
      L('sneak', V(TRAY_N.x, TRUNK.top, TRAY_N.z1), anc('a_jbox'), 'metal', 'onto the junction box: a_jbox'),
      L('balance', V(TRAY_E.x0, TRUNK.top, TRAY_E.z), V(TRAY_E.x1, TRUNK.top, TRAY_E.z), 'cloth', 'east along the next tray over R3 (balance)'),
      L('drop', V(TRAY_E.x1 + 0.06, TRUNK.top, TRAY_E.z), anc('a_r3'), 'cloth', "off the tray's end onto the bagged suits on R3: a_r3 (a drop, soft)"),
      L('drop', V(SUITS.x1 + 0.04, SUITS.top, R3_Z), V(SUITS.x1 + 0.12, RACK_TOP, R3_Z), 'metal', "off the suits onto R3's wire tops"),
      L('sneak', V(SUITS.x1 + 0.12, RACK_TOP, R3_Z), anc('a_r3_end'), 'metal', "east along R3's tops"),
      L('drop', V(24.06, RACK_TOP, R3_Z), V(24.35, 0, R3_Z), 'concrete', "off R3's east end to the floor (a drop)"),
      L('sneak', V(24.35, 0, R3_Z), V(24.4, 0, 5.4), 'concrete', 'south by the east wall'),
      L('sneak', V(24.4, 0, 5.4), V(23.98, 0, 5.0), 'concrete', "round the table's north west corner (the east camera's blind ring)"),
      L('sneak', V(23.98, 0, 5.0), anc('tetsu_cage'), 'concrete', 'to the front of the table: tetsu_cage'),
    ],
  },
  B: {
    id: 'B',
    name: 'the cage rack run',
    kind: 'racks',
    from: 'vent_route',
    to: 'tetsu_cage',
    via: ['b_branch', 'b_shelf', 'lab_bench', 'lab_floor', 'gas_chamber', 'cage_room', 'b_r2a', 'b_r2b', 'b_hose'],
    legs: [
      L('walk', anc('vent_route'), V(BRANCH_X, TRUNK.top, TRUNK_Z), 'metal', "east along the trunk's top to the branch"),
      L('walk', V(BRANCH_X, TRUNK.top, TRUNK_Z), anc('b_branch'), 'metal', "north along the branch to its open grille: b_branch"),
      L('drop', V(BRANCH_X, TRUNK.top, BRANCH.z1 + 0.04), anc('b_shelf'), 'metal', "off its end onto the reagent shelf's top (a drop)"),
      L('drop', V(BRANCH_X, SHELF.top, SHELF.z1 + 0.04), anc('lab_bench'), 'wood', 'off the shelf onto the bench top: lab_bench (a drop)'),
      L('drop', V(4.6, BENCH.top, BENCH.z1 + 0.04), anc('lab_floor'), 'tile', "off the bench's north edge to the floor (a drop)"),
      L('sprint', anc('lab_floor'), V(8.3, 0, 4.5), 'tile', 'across the lab to the corridor (seen by the lab camera)'),
      L('sprint', V(8.3, 0, 4.5), anc('gas_chamber'), 'concrete', 'into the corridor: gas_chamber'),
      L('sprint', anc('gas_chamber'), anc('south_mouth'), 'concrete', "to the south chamber's mouth; wait for its safe phase"),
      L('gas', anc('south_mouth'), anc('south_out'), 'metal', 'a sprint through the chamber in its safe phase'),
      L('sprint', anc('south_out'), anc('cage_room'), 'concrete', 'through the door: cage_room'),
      L('walk', anc('cage_room'), V(15.39, 0, 3.15), 'concrete', 'to the crates against R2a'),
      L('jump', V(15.39, 0, 3.15), anc('b_crate_lo'), 'wood', 'a hop onto the low crate'),
      L('jump', anc('b_crate_lo'), anc('b_crate_hi'), 'wood', 'a hop onto the high crate'),
      L('jump', anc('b_crate_hi'), anc('b_r2a'), 'metal', "a hop onto R2a's wire tops: b_r2a"),
      L('sprint', anc('b_r2a'), anc('b_r2a_end'), 'metal', 'a sprint east along them (loud)'),
      L('jump', anc('b_r2a_end'), anc('b_r2b'), 'metal', 'a sprint jump across the cross aisle onto R2b: b_r2b'),
      L('sprint', anc('b_r2b'), anc('b_hose'), 'metal', 'east along R2b to the hose: b_hose'),
      L('pole', anc('b_hose'), V(HOSE.x - 0.049, 0, HOSE.z), 'cloth', 'down the wash hose (a pole)'),
      L('walk', V(HOSE.x - 0.049, 0, HOSE.z), anc('b_hose_foot'), 'concrete', "off its foot north, past the rack's end (away from the hose)"),
      L('walk', anc('b_hose_foot'), V(24.2, 0, 3.6), 'concrete', 'into the main aisle'),
      L('walk', V(24.2, 0, 3.6), anc('tetsu_cage'), 'concrete', 'to the front of the table: tetsu_cage'),
    ],
  },
};
