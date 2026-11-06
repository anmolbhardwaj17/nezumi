import type { Vec3Tuple } from '../../core/events';
import type { HumanSpawn } from '../../actors/ai/spawn';
import type { PupCounts } from '../../actors/pup/pupLine';
import { KUJO_ANCHORS, W_N } from '../../world/regions/kujo_facility/layout';

/** Objective ids of M44 "Cages" (the def in `defs/M44.ts` builds the graph from these). */
export const M44 = {
  /** Bite through the three wires under the office desk; the third is the master (scripted: `cages:open`). */
  wires: 'm44_wires',
  /** Turn the sprinkler wheel in the service corridor (scripted: `sprinklers_on`). */
  valve: 'm44_valve',
  /** Through the rain to the prisoners in the cage room's north aisle (scripted: near them). */
  north: 'm44_north',
  /** The last cage's door is tied with string, off the master switch (scripted: the rescue gnaw). */
  lock: 'm44_lock',
  /** The prisoners' lines: "you freed us", the blue boat (talk, auto). */
  talk: 'm44_talk',
  /** Ahead alone (the bot by route C): bite the hall's cable, the two men at the door go to it (scripted). */
  fuse: 'm44_fuse',
  /** Back to the north aisle: a squeak calls all eight (scripted: every prisoner left is in the line). */
  gather: 'm44_gather',
  /** The escort route: onto the belt with the line behind, through the strip curtain (scripted: Haru in the hall by the belt). */
  belt: 'm44_belt',
  /** Out of the roll door to the dock's lip, the line close behind (scripted: the link fires at the lip). */
  dock: 'm44_dock',
  /** Through the storm culvert to the harbor's gate (reach: harbor.facility_gate). */
  culvert: 'm44_culvert',
  /** On across the yard to the warehouse floor, before the trolley (scripted: there with the line close by). */
  floor: 'm44_floor',
  /** The empty cage on the trolley (the cutscene M44_empty). */
  empty: 'm44_empty',
} as const;

/** missions.json's four beats (1 to 4) of each objective. */
export const BEAT_OF: Record<string, number> = {
  [M44.wires]: 1,
  [M44.valve]: 2,
  [M44.north]: 3,
  [M44.lock]: 3,
  [M44.talk]: 3,
  [M44.fuse]: 3,
  [M44.gather]: 3,
  [M44.belt]: 3,
  [M44.dock]: 3,
  [M44.culvert]: 3,
  [M44.floor]: 4,
  [M44.empty]: 4,
};

export const FACILITY_ID = 'kujo_facility';
export const HARBOR_ID = 'harbor';
export const CONNECTOR_ID = 'conn_facility_harbor';
export const CUTSCENE = 'M44_empty';

/** The optional ("Every prisoner escapes."): the script marks it at the warehouse floor with all eight there. */
export const ALL_OUT = 'all_out';
/** Kept once the run got past the first step (a restart says Ginko's retry line). */
export const RAN_KEY = 'm44_ran';
/** A rat lost in the facility stays lost after the harbor's checkpoint: kept on arrival (a restart in the facility brings all eight back). */
export const lostKey = (id: string): string => `m44_lost_${id}`;

/**
 * Mission events the script raises (raw `mission:event`s), each a trigger of src/data/dialogue/M44.json (`event:<type>`). The bus's
 * own: `wire:cut`, `cages:open`, `prisoners:ride`, `prisoners:called`, `escort:grabbed`; the facility's own mission event: `sprinklers_on`; `detected` is the guards'.
 */
export const EV = {
  fuseCut: 'fuse_cut',
  prisonersFreed: 'prisoners_freed',
  cageRoomCleared: 'cage_room_cleared',
  loadingDock: 'loading_dock',
  escortLow: 'escort_low',
  escortRun: 'escort_run',
  ratStuck: 'rat_stuck',
  harborFirstSight: 'harbor_first_sight',
  detected: 'detected',
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** The line's count after a grab (the script's own log event). */
  lineCount: 'line_count',
  /** The two men walk off the door to the bitten cable (the script's own log event). */
  menCalled: 'men_called',
} as const;

/** How many prisoners there are, how many grabs fail the mission (the fifth leaves three: fewer than four), when Ginko warns. */
export const LINE = { total: 8, failAt: 5, warnLeft: 5 } as const;

/** Haru this close (m, flat) to the first rat of the north aisle: he found them. */
export const NORTH_NEAR = 2.6;
/** The north aisle step's spot (the anchor `cage_north` is its marker). */
export const NORTH_AT: Vec3Tuple = [17.4, 0, 8.4];

/**
 * The last cage: a Kujo field trap on the aisle's floor, clear of the racks' open cage doors (they swing 0.55 m out), its door to the north, tied shut with string (a hand tied
 * job, not on the master switch). The rat in it is the eighth prisoner, a Dobu-kai (he bit someone).
 */
export const TRAP = { x: 20.45, z: 8.75, w: 0.56, d: 0.3, h: 0.25 } as const;
export const TRAP_RAT = 'prisoner_8';
export const TRAP_TIME = 2.4;
/** Where the string is bitten (on the door's free edge, at chewing height), and where Haru stands for it. */
export const TRAP_BITE: Vec3Tuple = [TRAP.x + 0.2, 0.05, TRAP.z + TRAP.d / 2 + 0.012];
export const TRAP_STAND = KUJO_ANCHORS['m44_trap_spot']?.pos as Vec3Tuple;

/**
 * The hall's power box (the mission's prop) on the south wall west of the office slot: its cable bitten, the box arcs and the two men
 * at the door walk the length of the hall to it, their backs to the belt and the door for the rest of the run. Haru is one hop from
 * the office slot (route C's squeeze) when they arrive.
 */
export const FUSE = { x: 11.85, z: W_N.z1, w: 0.26, h: 0.34, y0: 0.2, d: 0.1 } as const;
export const FUSE_BITE: Vec3Tuple = [FUSE.x + 0.14, 0.05, FUSE.z + 0.045];
export const FUSE_STAND = KUJO_ANCHORS['m44_fuse_spot']?.pos as Vec3Tuple;
export const FUSE_TIME = 2;
/** Where the two men stand to look at the box, their faces to the wall. */
export const FUSE_MEN: ReadonlyArray<{ pos: Vec3Tuple; yaw: number }> = [
  { pos: [11.3, 0, 11.95], yaw: Math.PI },
  { pos: [12.45, 0, 12.05], yaw: Math.PI },
];

/** The belt step ends with Haru past the strip curtain (z, m), on any level. */
export const BELT_END_Z = W_N.z1 + 0.5;
/** The line counts as together for the dock's link within this spread (m, flat): the men are behind them by now. */
export const LINK_SPREAD = 5.5;
/** Haru this close (m, flat) to warehouse_floor with the line within `FLOOR_SPREAD` m: the last step ends. */
export const FLOOR_RADIUS = 0.6;
export const FLOOR_SPREAD = 6;
/** How far on (m) Haru walks past an arrival before the line comes out behind him (past the camera: no one pops in view). */
export const ARRIVE_ON = 2.4;
/** A staff member this close (m, flat) speaks a bark. */
export const STAFF_SPEAKS = 10;
/** A Dobu-kai rat this close (m) speaks in the line (`speakers.ts`: 8 m). */
export const DOBU_SPEAKS = 7;
/** Seconds between two reactions of the same kind. */
export const COOLDOWN = { detected: 10 } as const;
/** No talk with the stage busy: the run's own wait for a line to finish (s). */
export const IDLE_AFTER = 30;

/** The cutscene's rats: where each stands round Haru (nearest him first, so a short line keeps the frame), facing the trolley. */
export const SCENE_RATS: ReadonlyArray<readonly [number, number]> = [
  [11.98, 9.26],
  [11.96, 9.74],
  [11.62, 9.16],
  [11.58, 9.5],
  [11.62, 9.86],
  [11.24, 9.28],
  [11.22, 9.62],
  [11.26, 9.94],
];

/** Every prisoner that is not lost, in the line, close enough (`LINK_SPREAD`) for the dock's link. */
export function lineTogether(c: PupCounts | null | undefined, spread: number = LINK_SPREAD): boolean {
  if (!c) return false;
  const want = c.total - c.lost;
  return want > 0 && c.line === want && c.home === 0 && c.fleeing === 0 && c.spread <= spread;
}

/** Cheese: on route C's high crate by R4, in the far corner under the office desk, on the harbor stair's second stack. */
export const CHEESE = {
  crate: [19.85, 0.8, 10.02] as Vec3Tuple,
  desk: [9.42, 0, 7.42] as Vec3Tuple,
  stair: [16.5, 0.8, 6.5] as Vec3Tuple,
};

const STOP = 2.4;
const lane = (a: string, b: string, yawA: number, yawB: number, waitA = STOP): HumanSpawn['route'] => [
  { anchor: a, wait: waitA, look: false, yaw: yawA },
  { anchor: b, wait: STOP, look: false, yaw: yawB },
];

/**
 * The five hazmat staff (missions.json "enemies"). None in the lab: it has no floor way out. Before the wheel only the round man
 * crosses Haru's way: from the cage room's door over the landing into the service corridor to its west end and back (he stands at
 * the door `ROUND_EAST` s: the gap for the wheel). The sprinklers send three out by the front door; the hall pair, the nearest,
 * take the dock's posts.
 *  kujo_round  the door, the landing, the service corridor.
 *  kujo_aisle  the cage room's main aisle.
 *  kujo_north  the north aisle's east half.
 *  kujo_hall_a, kujo_hall_b  the hall, north of the belt's end.
 */
export const ROUND_EAST = 10;
export const ROUND_ID = 'kujo_round';
export const STAFF: readonly HumanSpawn[] = [
  {
    id: ROUND_ID,
    archetype: 'kujo_staff',
    at: 'staff_round_w',
    route: [
      { anchor: 'staff_round_w', wait: 3, look: false, yaw: Math.PI / 2 },
      { anchor: 'staff_round_door', wait: 0, look: false },
      { anchor: 'staff_round_land', wait: 0, look: false },
      { anchor: 'staff_round_e', wait: ROUND_EAST, look: false, yaw: Math.PI / 2 },
    ],
  },
  { id: 'kujo_aisle', archetype: 'kujo_staff', at: 'staff_aisle_w', route: lane('staff_aisle_w', 'staff_aisle_e', -Math.PI / 2, Math.PI / 2, 3.6) },
  { id: 'kujo_north', archetype: 'kujo_staff', at: 'staff_north_e', route: lane('staff_north_e', 'staff_north_m', Math.PI / 2, -Math.PI / 2) },
  { id: 'kujo_hall_a', archetype: 'kujo_staff', at: 'staff_hall_a', route: lane('staff_hall_a', 'staff_hall_b', -Math.PI / 2, Math.PI / 2) },
  { id: 'kujo_hall_b', archetype: 'kujo_staff', at: 'staff_hall_d', route: lane('staff_hall_d', 'staff_hall_c', Math.PI / 2, -Math.PI / 2) },
];
