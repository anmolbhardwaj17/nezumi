import type { Vec3Tuple } from '../../core/events';
import type { HumanSpawn } from '../../actors/ai/spawn';
import { RAT_VARIANTS } from '../../actors/rat';
import { BOAT, BOLLARD, BOLLARD_A, BOLLARD_B, DOCK } from '../../world/regions/harbor/docksLayout';

/** Objective ids of M46 "Typhoon Warning" (the def in `defs/M46.ts` builds the graph from these). */
export const M46 = {
  /** Across the warehouse to the roll door (reach: warehouse_door; routes A or B, or the lit floor). */
  door: 'm46_door',
  /** A gust seen out in a lee on the docks (scripted: a gust ends with the rat sheltered, or he is past the shed's lee). */
  shelter: 'm46_shelter',
  /** The sneak taught in the open: a gust held on a sneak (scripted, on any level; the rope ends it for a rat who got there anyway). */
  brace: 'm46_brace',
  /** To the foot of a mooring rope (scripted: on a bollard's head or on a rope). */
  rope: 'm46_rope',
  /** Up the rope onto the deck (scripted: on the boat at deck height). */
  deck: 'm46_deck',
  /** Tetsu's lock string (scripted: the rescue chew; the 75 s clock and the gangway start here). */
  tetsu: 'm46_tetsu',
  /** The other two cages' lock strings (scripted: both rescue chews). */
  others: 'm46_others',
  /** Off the boat: the stern jump or rope b (scripted: on the quay, the lines said, Tetsu down). */
  dock: 'm46_dock',
  /** Tetsu says he must face Shiro alone and slips into the storm (the cutscene M46_tetsu). */
  cut: 'm46_cut',
  /** The departure clock (timer, 75 s, under the steps). At 0 the boat leaves. */
  clock: 'm46_clock',
} as const;

/** missions.json's four beats (1 to 4) of each objective. */
export const BEAT_OF: Record<string, number> = {
  [M46.door]: 1,
  [M46.shelter]: 1,
  [M46.brace]: 1,
  [M46.rope]: 2,
  [M46.deck]: 2,
  [M46.tetsu]: 3,
  [M46.others]: 3,
  [M46.dock]: 4,
  [M46.cut]: 4,
};

export const HARBOR_ID = 'harbor';
export const CUTSCENE = 'M46_tetsu';
/** Ginko's line for a run never blown off: added to the scene's first shot. */
export const CLEAN_LINE = 'M46_440';
/** The optional ("Never blown off a ledge."): the script marks it as the last step ends. */
export const NEVER_BLOWN = 'never_blown';
/** Kept once the run got past the first step (a restart says Ginko's retry line). */
export const RAN_KEY = 'm46_ran';
/** Kept once the wind threw Haru off a ledge or a line: it outlives a restart. */
export const BLOWN_KEY = 'm46_blown';

/**
 * Mission events the script raises (raw `mission:event`s), each an `event:<type>` trigger of src/data/dialogue/M46.json. The bus's own:
 * `gust:phase`, `player:blown_off`, `gnaw:rescue`, `boat:state`; `detected` is the guards'.
 */
export const EV = {
  shelterReached: 'shelter_reached',
  debrisNear: 'debris_near',
  debrisHit: 'debris_hit',
  ropeClimb: 'rope_climb',
  boatDeck: 'boat_deck',
  tetsuFreed: 'tetsu_freed',
  othersFreed: 'others_freed',
  allCagesOpen: 'all_cages_open',
  timer30: 'boat_timer_30',
  timer10: 'boat_timer_10',
  boatLeaving: 'boat_leaving',
  boatMissed: 'boat_missed',
  jumpToDock: 'jump_to_dock',
  cutsceneTetsuGoes: 'cutscene_tetsu_goes',
  detected: 'detected',
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** The wind's own teach: a gust held on a sneak (the script's own log event). */
  gustHeld: 'gust_held',
} as const;

/** The departure clock (s), and when Ginko and Denki call it. */
export const CLOCK_SECONDS = 75;
export const CALL_30 = 30;
export const CALL_10 = 10;
/** Seconds from the clock's 0 (the boat casts off) to the knock out: she pulls away, a late jump falls short. */
export const LEAVING_SECONDS = 6;
/** Seconds before the knock out that Ginko says "Too late". */
export const MISSED_LINE = 3;

/** How far east on any level the rat has left the shed's lee behind: the shelter step is over. */
export const PAST_LEE_X = 31.0;
/** Haru this close (m, flat) to a working bollard, on its head: he is at the rope. */
export const BOLLARD_NEAR = 0.32;
export const ROPE_BOLLARDS: ReadonlyArray<{ x: number; z: number }> = [BOLLARD_A, BOLLARD_B];
export const ON_BOLLARD_Y = BOLLARD.top - 0.08;

/** On the boat at deck height. */
export function onDeck(p: readonly number[]): boolean {
  const [x = 0, y = 0, z = 0] = p;
  return y >= BOAT.deck - 0.04 && x > BOAT.x - BOAT.beam / 2 && x < BOAT.x + BOAT.beam / 2 && z > BOAT.stern && z < BOAT.fore;
}

/** On the quay's concrete (a rat on a bollard's head counts once he steps down). */
export function onQuay(p: readonly number[]): boolean {
  const [x = 0, y = 0, z = 0] = p;
  return y <= 0.12 && z <= DOCK.lip + 0.02 && z > DOCK.z0 && x > DOCK.x0 && x < DOCK.x1;
}

/**
 * The cages on the deck (the mission's props, on the boat's group; the deck's y is `BOAT.deck`). A cage's door is at its `+z` end before
 * `rot` (`buildKujoCageMesh`). Tetsu's stands on the region's crate, its door to the stern; the other two are on the deck by the corridor
 * between the stacks, each with its door to the way a rat comes. `bite` is on the lock string, `stand` where Haru stands for it.
 */
export interface DeckCage {
  id: string;
  rat: string;
  at: Vec3Tuple;
  rot: number;
  nest: Vec3Tuple;
  ratYaw: number;
  bite: Vec3Tuple;
  stand: Vec3Tuple;
  /** The string runs from the door's latch to a ring low on the frame. */
  latch: Vec3Tuple;
  ring: Vec3Tuple;
  time: number;
  prompt: string;
}

const Y = BOAT.deck;
export const TETSU_RAT = 'tetsu_rat';
export const DOBU_A = 'prisoner_a';
export const DOBU_B = 'prisoner_b';
export const CAGES: readonly [DeckCage, DeckCage, DeckCage] = [
  {
    id: 'tetsu',
    rat: TETSU_RAT,
    at: [44.35, Y + 0.16, 33.4],
    rot: Math.PI,
    nest: [44.35, Y + 0.166, 33.42],
    ratYaw: Math.PI,
    bite: [44.35, Y + 0.13, 33.05],
    stand: [44.35, Y, 32.86],
    latch: [44.35, Y + 0.2, 33.09],
    ring: [44.35, Y + 0.06, 33.03],
    time: 2.8,
    prompt: 'Free Tetsu',
  },
  {
    id: 'west',
    rat: DOBU_A,
    at: [43.25, Y, 32.75],
    rot: Math.PI / 2,
    nest: [43.25, Y + 0.006, 32.75],
    ratYaw: Math.PI / 2,
    bite: [43.6, Y + 0.09, 32.75],
    stand: [43.8, Y, 32.75],
    latch: [43.56, Y + 0.14, 32.75],
    ring: [43.63, Y + 0.012, 32.75],
    time: 2.2,
    prompt: 'Free the prisoner',
  },
  {
    id: 'east',
    rat: DOBU_B,
    at: [45.72, Y, 31.22],
    rot: Math.PI,
    nest: [45.72, Y + 0.006, 31.22],
    ratYaw: Math.PI,
    bite: [45.72, Y + 0.09, 30.87],
    stand: [45.72, Y, 30.67],
    latch: [45.72, Y + 0.14, 30.91],
    ring: [45.72, Y + 0.012, 30.84],
    time: 2.2,
    prompt: 'Free the prisoner',
  },
];
export const TETSU_CAGE = CAGES[0];
export const WEST_CAGE = CAGES[1];
export const EAST_CAGE = CAGES[2];

/** Tetsu's own rat for the boat (his full body: he stands by Haru through the scene). */
export const TETSU_LOOK = RAT_VARIANTS.tetsu;

/** Through the stern gate and over the gap: a rat's run (m/s), its leap's top (m over the deck), where it comes down on the quay. */
export const GATE: Vec3Tuple = [45.2, BOAT.deck, BOAT.stern + 0.32];
export const RUN_SPEED = 2.4;
/** The boat's searchlight: from the mast's lamp out west over the water, the one thing of her a rat at the roll door can see. */
export const BEAM = { from: [44, 6.4, 33.6] as Vec3Tuple, to: [21, 5.0, 38.5] as Vec3Tuple, r0: 0.14, r1: 1.9, sway: 0.05, rate: 0.35 } as const;
export const LEAP = { top: 0.28, land: [45.2, 0, 26.52] as Vec3Tuple, n: 10 } as const;

export type RunPoint = { pos: Vec3Tuple; verb?: 'walk' | 'jump'; mode?: string };

/** The leap off the stern: a low arc from the gate's sill to the quay, the rat in the air all the way. */
export function leapPath(from: Vec3Tuple = [GATE[0], BOAT.deck, BOAT.stern], to: Vec3Tuple = LEAP.land): RunPoint[] {
  const out: RunPoint[] = [];
  for (let i = 1; i <= LEAP.n; i++) {
    const k = i / LEAP.n;
    const y = from[1] + (to[1] - from[1]) * k * k + LEAP.top * 4 * k * (1 - k);
    out.push({ pos: [from[0] + (to[0] - from[0]) * k, y, from[2] + (to[2] - from[2]) * k], verb: 'jump', mode: 'air' });
  }
  return out;
}

/** Each freed rat's way: down the corridor, through the gate, over the gap, on along the quay. Tetsu stops by the lip, facing the boat. */
const DECK_WAY: readonly Vec3Tuple[] = [
  [44.55, Y, 31.2],
  [44.8, Y, 30.0],
  [GATE[0], Y, 29.2],
  GATE,
  [GATE[0], Y, BOAT.stern],
];
export const EAST_WAY: readonly Vec3Tuple[] = [
  [45.4, Y, 30.2],
  [GATE[0], Y, 29.4],
  GATE,
  [GATE[0], Y, BOAT.stern],
];
export const WEST_END: Vec3Tuple = [40.9, 0, 26.45];
export const EAST_END: Vec3Tuple = [40.5, 0, 26.62];
/** Where Tetsu stands on the quay after his leap, and his cutscene mark. */
export const TETSU_END: Vec3Tuple = [44.72, 0, 26.42];

export const runPath = (deck: readonly Vec3Tuple[], end: Vec3Tuple): RunPoint[] => [...deck.map((p): RunPoint => ({ pos: [...p] })), ...leapPath(), { pos: [...end] }];
export const WEST_RUN = runPath(DECK_WAY, WEST_END);
export const EAST_RUN = runPath(EAST_WAY, EAST_END);
export const TETSU_RUN = runPath(DECK_WAY, TETSU_END);

/** Seconds on the quay before the cutscene takes over: time to land. */
export const STAND_ON_QUAY = 0.5;

/** Cheese: on the crane house's roof past the cable's box, on row 2's far east end, behind the east stack by the cabin. */
export const CHEESE = {
  roof: [35.2, 1.9, 23.42] as Vec3Tuple,
  tops: [51.9, 2.6, 20.8] as Vec3Tuple,
  deck: [45.85, Y, 33.55] as Vec3Tuple,
};

/** How long the rat must stand still with nothing said before Denki nudges (s). */
export const IDLE_AFTER = 30;
/** A man this close (m, flat) speaks a bark. */
export const STAFF_SPEAKS = 10;
/** Seconds between two reactions of the same kind. */
export const COOLDOWN = { detected: 10, debris: 9, bark: 14 } as const;
/** A piece's tell this close (m) to the rat: Ginko calls it. */
export const DEBRIS_CALL = 3;
export const DEBRIS_CALLS = 2;

/**
 * The four men (missions.json "enemies"): the warehouse's worker and Kujo man on their lanes (`HARBOR_STAFF`), the Kujo man on the quay's
 * east lane (rope b is his, 8 m of sight stop short of rope a), and one posted under the gangway, looking east along the quay. When the clock starts the two on the dock go in out of the wind
 * (`DOCK_LEAVE`), their backs to the stern: the quay is free for the jump.
 */
export const GANGWAY_MAN = 'gangway_kujo';
export const DOCK_MAN = 'dock_kujo';
export const STAFF: readonly HumanSpawn[] = [
  { id: 'harbor_worker', archetype: 'dock_worker', at: 'lane_w', route: [{ anchor: 'lane_w', wait: 1.5 }, { anchor: 'lane_e', wait: 1.5 }] },
  { id: 'harbor_kujo', archetype: 'kujo_staff', at: 'lane_door', route: [{ anchor: 'lane_door', wait: 1.2 }, { anchor: 'lane_s', wait: 1.2 }] },
  { id: DOCK_MAN, archetype: 'kujo_staff', at: 'lane_dock_e', route: [{ anchor: 'lane_dock_m', wait: 3, look: false, yaw: Math.PI / 2 }, { anchor: 'lane_dock_e', wait: 6, look: false, yaw: 0 }] },
  { id: GANGWAY_MAN, archetype: 'kujo_staff', at: 'gangway_post', route: [{ anchor: 'gangway_post', wait: 1e5, look: false, yaw: Math.PI / 2 }] },
];
export const DOCK_LEAVE: readonly Vec3Tuple[] = [
  [31.0, 0, 26.2],
  [27.0, 0, 24.0],
];
export const FLOOR_STAFF = STAFF.slice(0, 2);
export const DOCK_STAFF = STAFF.slice(2);
