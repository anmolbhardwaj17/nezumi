import type { Vec3Tuple } from '../../core/events';
import type { HumanSpawn } from '../../actors/ai/spawn';
import { CAGES, HOSE, RACK_TOP, SHELF, TETSU_TABLE, TRUNK, W_LG } from '../../world/regions/kujo_facility/layout';

/** Objective ids of M43 "Kujo Facility" (the def in `defs/M43.ts` builds the graph from these). */
export const M43 = {
  /** Karasu's briefing in the vent: where the Kujo vans went (talk, auto). */
  brief: 'm43_brief',
  /** East along the duct's top from the vent to the branch (scripted: past the branch, or off the duct). */
  duct: 'm43_duct',
  /** Past the lab's staff and camera to the chambers (scripted: the corridor's opening, on the floor or along the duct). */
  lab: 'm43_lab',
  /** Past the gas chambers (scripted: into the cage room, through a chamber on its clock or over them on the duct). */
  gas: 'm43_gas',
  /** Find Tetsu's cage at the east end of the cage room (scripted: at tetsu_cage, on the floor before his table). */
  tetsu: 'm43_tetsu',
  /** Up the step crate onto the table, to the bars (scripted: at tetsu_bars with nobody on to the rat). */
  bars: 'm43_bars',
  /** Tetsu's lines through the bars: the master switch in the security office (talk, auto). */
  talk: 'm43_talk',
} as const;

/** missions.json's four beats (1 to 4) of each objective. */
export const BEAT_OF: Record<string, number> = {
  [M43.brief]: 1,
  [M43.duct]: 1,
  [M43.lab]: 2,
  [M43.gas]: 3,
  [M43.tetsu]: 4,
  [M43.bars]: 4,
  [M43.talk]: 4,
};

export const FACILITY_ID = 'kujo_facility';

/** The optional ("Never detected.", the runtime's `never_detected`), its kept fact (a restart keeps it lost). */
export const NEVER_DETECTED = 'never_detected';
export const SEEN_KEY = 'm43_seen';
/** Kept once the run got past the brief (a restart says Ginko's retry line). */
export const RAN_KEY = 'm43_ran';
/** Kept when the chambers step, or the cage room step, was reached up on the duct: a restart there goes back on the duct. */
export const HIGH_LAB_KEY = 'm43_high_lab';
export const HIGH_GAS_KEY = 'm43_high_gas';

/**
 * Mission events the script raises (raw `mission:event`s), each a trigger of src/data/dialogue/M43.json (`event:<type>`): none
 * of them existed before M43 (the file's P6-007 placeholders), the script emits every one. `gas:phase` (M43_gas_warn) is the
 * real bus event of `HazardSystem`.
 */
export const EV = {
  ventEntered: 'vent_entered',
  cameraFirst: 'camera_first',
  hazmatFirst: 'hazmat_first',
  hazmatBreath: 'hazmat_breath',
  gasChamber: 'gas_chamber',
  gasClear: 'gas_clear',
  gasRisk: 'gas_risk',
  foundTetsu: 'found_tetsu',
  tetsuWarns: 'tetsu_warns',
  tetsuEncourages: 'tetsu_encourages',
  gasCycleStart: 'gas_cycle_start',
  cameraCheck: 'camera_check',
  patrolStart: 'patrol_start',
  detected: 'detected',
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** A camera called it in (the script's own log event, with who was sent). */
  alarm: 'alarm',
} as const;

/** The vent step ends past the branch (m along the duct), or as soon as the rat is off the duct (a fall lands in the lab). */
export const DUCT_END_X = TRUNK.x0 + 3.95;
export const OFF_DUCT_Y = TRUNK.top - 0.5;
/** The lab step ends at the corridor's opening (the wall's west face), on the floor or on the duct at the fire collar. */
export const LAB_END_X = W_LG.x0;
/** The chambers step ends in the cage room, on any level. */
export const GAS_END_X = CAGES.x0;
/** The rat counts as up on the duct over this height (m) when a step ends. */
export const HIGH_Y = 2.5;
/** Haru within this distance (m, flat) of tetsu_cage, at any height under the table's top: he found Tetsu. */
export const TETSU_RADIUS = 0.7;
/** Haru within this distance (m, flat) of tetsu_bars on the table's top, with nobody on to him: he is at the bars. */
export const BARS_RADIUS = 0.25;
export const TABLE_Y = TETSU_TABLE.top - 0.08;
/** No staff within this distance (m, flat) of the bars when Tetsu's talk starts (a man there stands in the two-shot). */
export const TALK_CLEAR = 3.4;
/**
 * Neither rat nearer the two-shot's lens than this (m). On the 20 cm strip by the cage the nearest candidates pass the band, but
 * fill the frame: a frame of white table and tile, the cage's top across it, the rat's box under the subtitles.
 */
export const TALK_LENS = 0.7;
/** Haru stood this long (s) at the bars before Tetsu's talk starts (the two-shot measures a stopped rat). */
export const STAND_STILL = 0.5;
/** Haru within this distance (m) of Tetsu's table: "Easy, Haru. Slowly." */
export const TETSU_NEAR = 3.5;
/** A chamber's lamp counts for the rat within this distance (m, flat; HUD ring range), under `CHAMBER_UP` m up. */
export const CHAMBER_NEAR = 3;
export const CHAMBER_UP = 1.5;
/** A staff member this close (m, flat) is "first seen" (Ginko's hazmat lines), or close enough to speak a bark. */
export const HAZMAT_NEAR = 6.5;
export const STAFF_SPEAKS = 10;
/** Seconds between two reactions of the same kind. */
export const COOLDOWN = { detected: 10 } as const;

/**
 * Karasu on the duct's south edge just east of Haru's start: he came down the roof stack past the rat (in person for the
 * brief). Not by the stack's door: black on the door's black he is a shape, and the follow camera behind Haru runs through him.
 */
export const KARASU_AT: Vec3Tuple = [1.86, TRUNK.top, TRUNK.z0 + 0.09];
/**
 * Tetsu in his field cage on the table (the cast body; the region's own stays hidden), lying along it, his head toward the door
 * end, so his tail stays inside the wire. Haru at the north wire by his head: the good eye toward him, the cloudy one the far eye.
 */
export const TETSU_AT: Vec3Tuple = [24.34, TETSU_TABLE.top + 0.006, 4.5];
export const TETSU_YAW = -Math.PI / 2;
/** The sample crate against the table's west side, north of the aisle's middle (the mission's prop: `props.ts`). */
export const STEP_CRATE = { x0: 23.52, x1: 23.995, z0: 4.52, z1: 5.06, top: 0.38 } as const;
/** A steel lip along the table's north and east edges: the strip beside the cage is 20 cm wide (a mission prop, `props.ts`). */
export const TABLE_RIM = { x0: TETSU_TABLE.x0, x1: TETSU_TABLE.x1, z0: TETSU_TABLE.z0, z1: TETSU_TABLE.z1, y0: TETSU_TABLE.top, t: 0.012 } as const;
/** The field cage's box on the table (the region's cage has no collider: nothing reached it before M43). */
export const CAGE_BOX = { x0: 24.085, x1: 24.685, y0: TETSU_TABLE.top, y1: TETSU_TABLE.top + 0.34, z0: 4.3, z1: 4.7 } as const;

/** Cheese: a shelf end on the reagent shelf, the fan box's south corner over the door, behind the sacks in the room's corner. */
export const CHEESE = {
  shelf: [3.42, SHELF.top, 5.55] as Vec3Tuple,
  fan: [16.2, TRUNK.top, 4.14] as Vec3Tuple,
  sacks: [15.45, 0, 9.85] as Vec3Tuple,
};

/** Route B's way down at the east end, the hose's foot (a bot's wait reads these too). */
export const R2_TOP = RACK_TOP;
export const HOSE_X = HOSE.x;

const LANE_WAIT = 2.2;
const lane = (a: string, b: string, yawA: number, yawB: number, waitA = LANE_WAIT): HumanSpawn['route'] => [
  { anchor: a, wait: waitA, look: false, yaw: yawA },
  { anchor: b, wait: LANE_WAIT, look: false, yaw: yawB },
];

/** A staff member's stay under a rat he sees but cannot reach (up on a rack, the duct): back to his lane after this (s). */
export const REACH_GIVE_UP = 6;

/**
 * The four hazmat staff (missions.json "enemies"). Lanes in layout.ts (`staff_*`), all walked on the region's navmesh; no look
 * round at a stop (P6-047: a look round would sweep the gaze over the wait spots): each stop faces on along the lane, he turns
 * back as he leaves it, so a rat has his back for the walk and the stop.
 *  kujo_lab_n  the lab's north side (route B's drop off the bench and the run to the corridor; he turns at the east end).
 *  kujo_hood   the lab's west side by the hood (a fall off the duct; he never faces the corridor).
 *  kujo_aisle  the cage room's main aisle (the crates, R2's and R3's tops, the aisle's east end).
 *  kujo_north  the cage room's north aisle (R3's tops under the east tray: route A's end).
 */
export const STAFF: readonly HumanSpawn[] = [
  { id: 'kujo_lab_n', archetype: 'kujo_staff', at: 'staff_lab_e', route: lane('staff_lab_e', 'staff_lab_w', Math.PI / 2, -Math.PI / 2), reachGiveUp: REACH_GIVE_UP },
  { id: 'kujo_hood', archetype: 'kujo_staff', at: 'staff_hood_s', route: lane('staff_hood_s', 'staff_hood_n', Math.PI, 0), reachGiveUp: REACH_GIVE_UP },
  { id: 'kujo_aisle', archetype: 'kujo_staff', at: 'staff_aisle_w', route: lane('staff_aisle_w', 'staff_aisle_e', -Math.PI / 2, Math.PI / 2, 3.6), reachGiveUp: REACH_GIVE_UP },
  { id: 'kujo_north', archetype: 'kujo_staff', at: 'staff_north_w', route: lane('staff_north_w', 'staff_north_e', -Math.PI / 2, Math.PI / 2), reachGiveUp: REACH_GIVE_UP },
];
export const LAB_STAFF = ['kujo_lab_n', 'kujo_hood'] as const;
export const CAGE_STAFF = ['kujo_aisle', 'kujo_north'] as const;
/** Sent away as Haru reaches Tetsu (the man on the main aisle walks to its west end and stands facing the door). */
export const AISLE_ID = 'kujo_aisle';
