import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { Surface } from '../../../systems/noise';
import type { BeltSpec, DockPost, FacilityRoom } from '../../../systems/facility';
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
 *
 * Part 2 (P6-020, the numbers under "Part 2" below):
 *
 *   OFFICE     x 9.15 to 15, z 6.15 to 11: the security office (security_office): the desk, the cable bundle under it, the master
 *              switch box, the wall of monitors, the monitor stand; a door to the corridor's east end, a floor slot to the hall.
 *   PLANT      x 9.15 to 15, z 0 to 2.85: the service corridor (sprinkler_valve): the wheel, the riser, the pipe runs.
 *   HALL       x 9.15 to 25, z 11.15 to 20: the conveyor hall, the belt in from the cage room through its strip curtain (conveyor),
 *              north of the yellow line the loading dock (loading_dock), the roll door open to the storm, the apron and dock lip.
 *   VESTIBULE  x 7.2 to 9, z 11.15 to 14.4: the staff's front door, off the hall's west end.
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
  // P6-020: cut from 16.4 to 24.6: the belt's head stands west of it, the staff's door to the hall east of it.
  { id: 'r4', x0: 18.2, x1: 23.4, z0: 10.25, z1: 10.85, face: -1 },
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
/** Where the thunder comes from: the loading dock's roll door, open to the storm (P6-020). */
export const DOCK_DOOR = [17.2, 1.6, 19.9] as const;

// ---- Part 2: the office, the service corridor, the conveyor hall and the dock (P6-020) ---------------------------------------

export const OFFICE = SECURITY;
/** The doors off the corridor's east end, past the chambers' mouths: into the office (north) and the service corridor (south). */
export const SERVICE_DOOR = { x0: 14.25, x1: 14.95, h: 2.1 } as const;
export const HALL = { x0: W_LG.x1, x1: BLD.x1, z0: W_N.z1, z1: BLD.z1 } as const;
/** The yellow line across the hall: the dock north of it (dry when the sprinklers run). */
export const DOCK_LINE = 17.6;
export const VESTIBULE = { x0: 7.2, x1: W_LG.x0, z0: W_N.z1, z1: 14.4, door: [12.4, 13.4] as const, h: 2.1 } as const;
/** Where a leaving man is out: inside the vestibule, out of the hall's sight. */
export const FRONT_DOOR: Vec3Tuple = [7.75, 0, 12.9];
/** The rooms the sprinklers rain in (GAME.md: the cage room, the conveyor hall, the security office). */
export const RAIN_ROOMS: readonly FacilityRoom[] = [
  { id: 'cages', min: [CAGES.x0, 0, CAGES.z0], max: [CAGES.x1, CEIL, CAGES.z1] },
  { id: 'hall', min: [HALL.x0, 0, HALL.z0], max: [HALL.x1, CEIL, DOCK_LINE] },
  { id: 'office', min: [OFFICE.x0, 0, OFFICE.z0], max: [OFFICE.x1, CEIL, OFFICE.z1] },
];

/** The belt: from the head in the cage room's north aisle, north through the hatch, to its end 3.6 m short of the roll door. */
export const BELT: BeltSpec = { id: 'kujo_belt', a: [17.2, 9.7], b: [17.2, 16.2], top: 0.16, halfWidth: 0.26 };
/** The hatch in the north wall the belt and its guard rail run through, the strip curtain in it (`CURTAIN_AT` m along the belt). */
export const HATCH = { x0: 16.68, x1: 17.72, top: 1.0 } as const;
export const CURTAIN_AT = (W_N.z0 + W_N.z1) / 2 - BELT.a[1];
/** The steel guard rail on the belt's east side (route D): a flat top 8 cm wide on posts, a 0.4 m hop off the belt. */
export const GUARD = { x0: 17.5, x1: 17.58, z0: 9.75, z1: 16.15, y0: 0.53, top: 0.56 } as const;
export const GUARD_X = (GUARD.x0 + GUARD.x1) / 2;
/** The staff's sliding door from the cage room's north east corner to the hall (it opens for walkers, never for a rat). */
export const HALL_DOOR = { x0: 23.55, x1: 24.45, h: 2.1 } as const;
/** The roll door in the north wall, rolled up; the apron under its canopy, the dock lip, the steel leveller folded up at its edge. */
export const ROLL_DOOR = { x0: 15.4, x1: 19.0, top: 3.0 } as const;
export const APRON = { x0: ROLL_DOOR.x0, x1: ROLL_DOOR.x1, z0: BLD.z1, z1: 21.5, canopy: 3.3 } as const;
export const LEVELLER = { z0: 21.42, z1: APRON.z1, top: 0.52 } as const;
/** The yard under the dock lip, seen over the leveller; nothing there is reached. */
export const YARD = { y: -1.2, z1: 33 } as const;

/** Stacks of cartons on pallets (x0, x1, z0, z1, top): the hall's west side, the dock's flanks. */
export interface HallStack {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  top: number;
  color: number;
  /** P7-285: a pallet of four sealed drums (`dressing.ts`) instead of cartons. */
  drums?: boolean;
}
export const HALL_STACKS: readonly HallStack[] = [
  { x0: 15.1, x1: 16.2, z0: 12.0, z1: 13.0, top: 1.0, color: 0x8c9498 },
  { x0: 15.1, x1: 16.2, z0: 13.4, z1: 14.4, top: 1.3, color: 0x7c8a94 },
  { x0: 15.1, x1: 16.2, z0: 14.8, z1: 15.8, top: 0.98, color: 0x96a0a6, drums: true },
  { x0: 19.6, x1: 20.8, z0: 18.4, z1: 19.6, top: 1.2, color: 0x7c8a94 },
  { x0: 21.2, x1: 22.4, z0: 18.4, z1: 19.6, top: 0.8, color: 0x8c9498 },
  { x0: 12.6, x1: 13.8, z0: 18.5, z1: 19.7, top: 1.1, color: 0x96a0a6 },
];

/** Route C's way up: two crates against R4's south face, in the north aisle (the same hops as route B's crates). */
export const STEP_LO = { x0: 19.6, x1: 20.1, z0: 9.35, z1: 9.8, top: 0.4 } as const;
export const STEP_HI = { x0: 19.6, x1: 20.1, z0: 9.8, z1: 10.25, top: 0.8 } as const;
/** A cable drum on R4's west end: a hop up from its top to the tray. */
export const DRUM = { x0: 18.2, x1: 18.62, z0: 10.3, z1: 10.8, top: 1.58 } as const;
/** The west tray: its cable bundle (a balance line), off the drum, over the belt's head, through the wall to the monitor stand. */
export const TRAY_W = { z: 10.55, top: DRUM.top, x0: 14.96, x1: DRUM.x0 } as const;
export const TRAY_HOLE = { z0: 10.4, z1: 10.7, y0: 1.4, y1: 1.9 } as const;
/** The monitor stand in the office's north east corner: its top shelf at the tray's end, its post 7.5 cm past the shelf (a pole). */
export const STAND = { x0: 14.5, x1: 14.96, z0: 10.3, z1: 10.8, top: DRUM.top } as const;
export const STAND_POLE = { x: STAND.x0 - 0.075, z: TRAY_W.z, r: 0.02, top: STAND.top + 0.02 } as const;
/** The floor slot through the office's north wall: 8.5 cm under a conduit's bracket, the rat's way to the hall (a squeeze). */
export const SLOT = { x0: 13.5, x1: 13.7, h: 0.09 } as const;
export const SLOT_X = (SLOT.x0 + SLOT.x1) / 2;

/** The office's desk on the west wall, its knee hole open; the cable bundle runs along the wall's foot under it. */
export const DESK = { x0: OFFICE.x0, x1: 9.95, z0: 7.3, z1: 9.7, top: 0.75 } as const;
export const BUNDLE_RUN = { at: [OFFICE.x0, 0, 8.5] as Vec3Tuple, along: [0, 1] as [number, number], out: [1, 0] as [number, number] };
/** The wheel on the service corridor's south wall. */
export const VALVE = { at: [12.0, 0, PLANT.z0] as Vec3Tuple, out: [0, 1] as [number, number] };
/** Where the sprinklers send the staff: out by the hall's west end, two posted either side of the roll door, looking out. */
export const EVAC_ROUTE: readonly Vec3Tuple[] = [[24.0, 0, 9.9], [24.0, 0, 12.1], [20.0, 0, 17.0], [12.0, 0, 17.0], [10.0, 0, 12.9], FRONT_DOOR];
export const DOCK_POSTS: readonly DockPost[] = [
  { pos: [15.9, 0, 19.3], yaw: 0 },
  { pos: [18.5, 0, 19.3], yaw: 0 },
];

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
  // P6-020: the hall's south wall east of the hatch, looking north west up the belt and its guard rail.
  { id: 'cam_hall', lens: [18.6, CAM_Y, W_N.z1 + 0.2], yaw: -0.4, side: 1, run: 0.3, phase: 1.3, sweepDeg: 22 },
];

/**
 * P6-020 draws: a CCTV model is 23 draw calls and walls do not cull it, so each is drawn only from the rooms it can be seen from
 * (x, z: the view camera). Render only: the AI camera behind it runs the same.
 */
export function cctvDrawnFrom(id: string, x: number, z: number): boolean {
  if (id === 'cam_lab') return x < W_GC.x0 && z < W_N.z0;
  if (id === 'cam_hall') return z > W_N.z0 - 0.1;
  return x > GAS.x1 - 1.1 && z < W_N.z1 + 0.7;
}

// ---- Traversal data ---------------------------------------------------------------------------------------------------------

export const KUJO_SQUEEZE: SqueezeGap[] = [
  // Route A: along the trunk's top through the lab wall's fire collar (0.1 m over the duct).
  { id: 'duct_collar', a: [W_LG.x0 - 0.04, TRUNK.top, TRUNK_Z], b: [W_LG.x1 + 0.04, TRUNK.top, TRUNK_Z], height: SQUEEZE_H - 0.01, width: TRUNK.z1 - TRUNK.z0 },
  // Route C: the floor slot from the office north to the hall (P6-020).
  { id: 'office_slot', a: [SLOT_X, 0, W_N.z0 - 0.04], b: [SLOT_X, 0, W_N.z1 + 0.04], height: SLOT.h - 0.005, width: SLOT.x1 - SLOT.x0 },
];

export const KUJO_BALANCE: BalanceLine[] = [
  { id: 'tray_north', points: [[TRAY_N.x, TRUNK.top - BUNDLE_R, TRAY_N.z0], [TRAY_N.x, TRUNK.top - BUNDLE_R, TRAY_N.z1]], radius: BUNDLE_R, surface: 'cloth' },
  { id: 'tray_east', points: [[TRAY_E.x0, TRUNK.top - BUNDLE_R, TRAY_E.z], [TRAY_E.x1, TRUNK.top - BUNDLE_R, TRAY_E.z]], radius: BUNDLE_R, surface: 'cloth' },
  // Route C (P6-020): off the drum on R4, west over the belt's head, through the wall to the monitor stand.
  { id: 'tray_west', points: [[TRAY_W.x1, TRAY_W.top - BUNDLE_R, TRAY_W.z], [TRAY_W.x0, TRAY_W.top - BUNDLE_R, TRAY_W.z]], radius: BUNDLE_R, surface: 'cloth' },
];

export const KUJO_POLES: ClimbPole[] = [
  // The hose hanging past R2b's east end: taken from the rack's top on its west side, climbed down to the floor.
  { id: 'wash_hose', kind: 'pipe', foot: [HOSE.x, 0, HOSE.z], top: [HOSE.x, HOSE.top, HOSE.z], radius: HOSE.r, arc: { mid: -HALF_PI, half: (75 * Math.PI) / 180 } },
  // Route C (P6-020): the monitor stand's post, taken from its top shelf on its east side, climbed down to the office floor.
  { id: 'monitor_stand', kind: 'pipe', foot: [STAND_POLE.x, 0, STAND_POLE.z], top: [STAND_POLE.x, STAND_POLE.top, STAND_POLE.z], radius: STAND_POLE.r, arc: { mid: HALF_PI, half: (75 * Math.PI) / 180 } },
];

export const KUJO_HIDE_SPOTS: HideSpot[] = [
  { id: 'hide_lab_table', kind: 'under', pos: [(TABLE.x0 + TABLE.x1) / 2, 0, (TABLE.z0 + TABLE.z1) / 2], radius: 0.16, along: HALF_PI },
  { id: 'hide_canisters', kind: 'cans', pos: [0.32, 0, 2.2], radius: 0.12 },
  { id: 'hide_tetsu_table', kind: 'under', pos: [(TETSU_TABLE.x0 + TETSU_TABLE.x1) / 2, 0, (TETSU_TABLE.z0 + TETSU_TABLE.z1) / 2], radius: 0.14, along: 0 },
  { id: 'hide_sacks', kind: 'bag', pos: [16.0, 0, 9.4], radius: 0.14 },
  { id: 'hide_desk', kind: 'under', pos: [9.7, 0, 7.75], radius: 0.14, along: 0 },
  { id: 'hide_hall_stack', kind: 'cans', pos: [14.95, 0, 13.2], radius: 0.14 },
];

// ---- Anchors -------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/**
 * P6-020 built the last of the stubs: every regions.json anchor stands on a floor a rat reaches.
 */
export const STUB_ANCHOR_IDS = [] as const;
export const BUILT_ANCHOR_IDS = ['vent_route', 'lab_bench', 'gas_chamber', 'cage_room', 'tetsu_cage', 'security_office', 'sprinkler_valve', 'conveyor', 'loading_dock'] as const;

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
  // Part 2 (P6-020). The office's middle facing the desk; before the wheel; on the belt in the hall; inside the roll door.
  security_office: A(12.0, 0, 8.6, -HALF_PI, 0.12),
  sprinkler_valve: A(12.0, 0, PLANT.z0 + 0.34, Math.PI, 0.12),
  conveyor: A(BELT.a[0], BELT.top, 13.0, 0, 0.15),
  loading_dock: A(BELT.a[0], 0, 19.4, 0, 0.12),
  /** Where the link to the harbor fires (`linkAt`): on the apron at the dock lip. */
  dock_lip: A(BELT.a[0], 0, 21.2, 0, 0.12),
  /** Before the wires under the desk (`FacilitySet.cables.stand`), facing them; the north aisle by the belt's head, on it. */
  office_wires: A(OFFICE.x0 + 0.235, 0, 8.5, -HALF_PI, 0.12),
  cage_north: A(16.5, 0, 8.9, HALF_PI, 0.12),
  belt_head: A(BELT.a[0], 0, 9.42, 0, 0.12),
  belt_end: A(BELT.a[0], 0, 16.6, 0, 0.12),
  /** Route C: under the crates by R4, R4's top, the drum, the stand's top shelf, the stand's foot, the slot's mouths, the hall's west side. */
  c_crates: A(19.3, 0, 9.58, HALF_PI, 0.12),
  c_r4: A(19.85, RACK_TOP, 10.55, -HALF_PI, 0.2),
  c_drum: A(18.42, DRUM.top, TRAY_W.z, -HALF_PI, 0.2),
  c_stand: A(14.73, STAND.top, TRAY_W.z, -HALF_PI, 0.2),
  c_stand_foot: A(STAND_POLE.x + 0.02, 0, 10.12, Math.PI, 0.12),
  c_slot: A(SLOT_X, 0, 10.8, 0, 0.1),
  c_hall: A(SLOT_X, 0, 11.45, 0, 0.12),
  c_west: A(14.5, 0, 17.8, 0, 0.12),
  /** Route D: on the belt at its head, on the guard rail at its head and at its end. */
  d_belt: A(BELT.a[0], BELT.top, 10.0, 0, 0.15),
  d_guard: A(GUARD_X, GUARD.top, 10.0, 0, 0.2),
  d_guard_end: A(GUARD_X, GUARD.top, 15.95, 0, 0.2),
  // The eight prisoners' places in the north aisle (`region('prisoners', {op: 'spawn'})` and M44's `spawnPrisoners`).
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`prisoner_${i + 1}`, A(17.8 + (i % 4) * 0.45, 0, i < 4 ? 7.65 : 8.1, HALF_PI + ((i * 7) % 5) * 0.12 - 0.24)])),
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
  /**
   * P7-427: M43_outro's spot for Haru: on the same strip north of the cage, lying along the bars facing west, his head by
   * Tetsu's (Tetsu lies along the cage, head west), so his tail stays on the table top (at tetsu_bars it hung over the edge).
   */
  tetsu_bars_outro: A(24.37, TETSU_TABLE.top, 4.79, -HALF_PI, 0.15),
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
  // M44's staff (P6-022). The round man: the cage room's door, the corridor's landing, the service corridor, its west end. The north
  // aisle's man keeps east of the prisoners' places. The hall pair walk north of the belt's end (the two nearest the dock's posts).
  staff_round_e: A(15.75, 0, 4.5, HALF_PI),
  staff_round_land: A(14.6, 0, 4.5, 0),
  staff_round_door: A(14.6, 0, 1.5, Math.PI),
  staff_round_w: A(10.4, 0, 1.45, -HALF_PI),
  staff_north_m: A(20.8, 0, 8.6, -HALF_PI),
  staff_hall_a: A(19.2, 0, 15.2, HALF_PI),
  staff_hall_b: A(23.0, 0, 15.2, -HALF_PI),
  staff_hall_c: A(19.2, 0, 17.6, HALF_PI),
  staff_hall_d: A(23.0, 0, 17.6, -HALF_PI),
  /** M44's marks: before the last cage's string; before the hall box's cable (the mission's props, `m44/props.ts`). */
  m44_trap_spot: A(20.65, 0, 9.05, Math.PI, 0.12),
  m44_fuse_spot: A(11.99, 0, 11.35, Math.PI, 0.12),
};

// ---- Traversal routes (GAME.md "Traversal routes in every region") --------------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'drop' | 'pole' | 'balance' | 'squeeze' | 'gas' | 'belt';

export interface RouteLeg {
  move: RouteMove;
  from: Vec3Tuple;
  to: Vec3Tuple;
  surface: Surface;
  note: string;
}

export interface Route {
  id: 'A' | 'B' | 'C' | 'D' | 'E';
  name: string;
  kind: 'high' | 'racks' | 'rails' | 'escort';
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
 * Part 2 (P6-020), both from the north aisle (cage_north) to the roll door (loading_dock): C "over the office" (hidden, slow; no
 * camera sees it): crates up onto R4's wire tops, a hop onto the cable drum, a balance west along the bundle in its tray over the
 * belt's head and through the wall onto the monitor stand, a pole down its post, a squeeze through the floor slot, the hall's
 * west side behind the cartons. D "the conveyor rails" (fast, loud steel, across the hall camera): hops onto the belt and its
 * guard rail, a sprint north along the steel through the strip curtain, a drop off its end. E "the escort route" the prisoner
 * line follows (floor, low hops and the belt only, no pole, line or cord), on 3.3 m or more past the belt's end.
 */
export const ROUTES: Record<'A' | 'B' | 'C' | 'D' | 'E', Route> = {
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
  C: {
    id: 'C',
    name: 'over the office',
    kind: 'high',
    from: 'cage_north',
    to: 'loading_dock',
    via: ['c_crates', 'c_r4', 'c_drum', 'c_stand', 'security_office', 'c_slot', 'c_hall', 'c_west'],
    legs: [
      L('sneak', anc('cage_north'), V(17.9, 0, 9.5), 'concrete', "round the belt's head, close under R4 (out of the west camera's sweep)"),
      L('sneak', V(17.9, 0, 9.5), anc('c_crates'), 'concrete', 'east along R4 to the crates: c_crates'),
      L('jump', anc('c_crates'), V(19.85, STEP_LO.top, 9.58), 'wood', 'a hop onto the low crate'),
      L('jump', V(19.85, STEP_LO.top, 9.58), V(19.85, STEP_HI.top, 10.02), 'wood', 'a hop onto the high crate'),
      L('jump', V(19.85, STEP_HI.top, 10.02), anc('c_r4'), 'metal', "a hop onto R4's wire tops: c_r4"),
      L('sneak', anc('c_r4'), V(18.85, RACK_TOP, TRAY_W.z), 'metal', "west along R4's tops to the cable drum"),
      L('jump', V(18.85, RACK_TOP, TRAY_W.z), anc('c_drum'), 'metal', 'a hop onto the drum: c_drum'),
      L('balance', V(TRAY_W.x1, TRAY_W.top, TRAY_W.z), V(TRAY_W.x0, TRAY_W.top, TRAY_W.z), 'cloth', 'west along the cable bundle in its tray, over the belt, through the wall (balance)'),
      L('sneak', V(TRAY_W.x0, TRAY_W.top, TRAY_W.z), anc('c_stand'), 'metal', "onto the monitor stand's top shelf in the office: c_stand"),
      L('pole', anc('c_stand'), V(STAND_POLE.x + 0.04, 0, STAND_POLE.z), 'metal', "down the monitor stand's post (a pole) to the office floor (security_office)"),
      L('sneak', V(STAND_POLE.x + 0.04, 0, STAND_POLE.z), anc('c_stand_foot'), 'concrete', "off its foot south, away from the post"),
      L('sneak', anc('c_stand_foot'), anc('c_slot'), 'concrete', 'west along the wall to the floor slot: c_slot'),
      L('squeeze', anc('c_slot'), anc('c_hall'), 'concrete', 'through the floor slot under the wall (a squeeze): c_hall'),
      L('sneak', anc('c_hall'), V(14.5, 0, 12.0), 'concrete', 'along the hall behind the cartons'),
      L('sneak', V(14.5, 0, 12.0), anc('c_west'), 'concrete', 'north up the hall west side: c_west'),
      L('sneak', anc('c_west'), anc('loading_dock'), 'concrete', 'east behind the dock line to the roll door: loading_dock'),
    ],
  },
  D: {
    id: 'D',
    name: 'the conveyor rails',
    kind: 'rails',
    from: 'cage_north',
    to: 'loading_dock',
    via: ['belt_head', 'd_belt', 'd_guard', 'conveyor', 'd_guard_end', 'belt_end'],
    legs: [
      L('sprint', anc('cage_north'), anc('belt_head'), 'concrete', "to the belt's head: belt_head"),
      L('jump', anc('belt_head'), anc('d_belt'), 'cloth', 'a hop onto the belt: d_belt'),
      L('jump', anc('d_belt'), anc('d_guard'), 'metal', 'a hop onto the steel guard rail: d_guard'),
      L('sprint', anc('d_guard'), anc('d_guard_end'), 'metal', "a sprint north along it through the strip curtain, past the hall camera (conveyor beside it, loud): d_guard_end"),
      L('drop', V(GUARD_X, GUARD.top, GUARD.z1 + 0.04), V(GUARD_X, 0, 16.6), 'concrete', "off its end to the floor (a drop)"),
      L('sprint', V(GUARD_X, 0, 16.6), anc('belt_end'), 'concrete', "past the belt's end: belt_end"),
      L('sprint', anc('belt_end'), anc('loading_dock'), 'concrete', 'over the dock line to the roll door: loading_dock'),
    ],
  },
  E: {
    id: 'E',
    name: 'the escort route',
    kind: 'escort',
    from: 'cage_north',
    to: 'dock_lip',
    via: ['belt_head', 'conveyor', 'belt_end', 'loading_dock'],
    legs: [
      L('walk', anc('cage_north'), anc('belt_head'), 'concrete', "to the belt's head: belt_head"),
      L('jump', anc('belt_head'), anc('d_belt'), 'cloth', 'a low hop onto the belt (0.16 m)'),
      L('belt', anc('d_belt'), anc('conveyor'), 'cloth', 'along the belt through the strip curtain: conveyor (it carries the line)'),
      L('belt', anc('conveyor'), V(BELT.b[0], BELT.top, BELT.b[1] - 0.1), 'cloth', "on to the belt's end"),
      L('drop', V(BELT.b[0], BELT.top, BELT.b[1] + 0.04), anc('belt_end'), 'concrete', "off its end, a low hop down (0.16 m): belt_end"),
      L('walk', anc('belt_end'), anc('loading_dock'), 'concrete', 'on over the dock line to the roll door: loading_dock'),
      L('walk', anc('loading_dock'), anc('dock_lip'), 'concrete', "out on the apron: dock_lip, the line's tail 3.3 m or more past the belt"),
    ],
  },
};
