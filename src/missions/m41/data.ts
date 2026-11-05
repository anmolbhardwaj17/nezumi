import type { Vec3Tuple } from '../../core/events';
import { RAID, RAID_SPECS } from '../../systems/raid';
import { TETSU } from '../../world/regions/den/layout';
import { COUNTER_H } from '../../world/regions/ramen_kitchen/layout';

/** Objective ids of M41 "Sirens" (the def in `defs/M41.ts` builds the graph from these). */
export const M41 = {
  /** Take Tetsu's oath scroll from his mat (collect). */
  scroll: 'm41_scroll',
  /** Find Kobu hiding in the dry drain bed (scripted). */
  kobu: 'm41_kobu',
  /** The scroll and Kobu up the kitchen pipe (reach the kitchen's floor drain). */
  pipe: 'm41_pipe',
  /** Kitchen route 1 (the stove run), its first leg: up the power cord onto counter A (reach counter_edge). */
  counter: 'm41_counter',
  /** Along counter A, down by the west wall and out under the noren (reach shotengai.ramen_noren). */
  noren: 'm41_noren',
  /** Arcade route E (the roof walkway): up the walkway ladder and along it over the officers (reach roof_walkway). */
  walkway: 'm41_walkway',
  /** Off the walkway's east end and out of the east exit (reach shotengai.east_exit). */
  exit: 'm41_exit',
  /** The cutscene M41_caught: Tetsu buys time and is caught in a Kujo cage. */
  caught: 'm41_caught',
} as const;

/** missions.json's four beats (1 to 4) of each objective. */
export const BEAT_OF: Record<string, number> = {
  [M41.scroll]: 1,
  [M41.kobu]: 2,
  [M41.pipe]: 2,
  [M41.counter]: 3,
  [M41.noren]: 3,
  [M41.walkway]: 3,
  [M41.exit]: 4,
  [M41.caught]: 4,
};

export const DEN_ID = 'den';
export const KITCHEN_ID = 'ramen_kitchen';
export const ARCADE_ID = 'shotengai';
export const CONNECTOR_ID = 'conn_den_kitchen';
export const KOBU_ID = 'kobu';
export const CUTSCENE = 'M41_caught';
export const SCROLL_ID = 'oath_scroll';
export const SCROLL_ITEM = RAID.scroll.itemId;

/** The optional ("Kobu is never spotted.", decided by the script) and the kept fact that loses it. */
export const NEVER_SPOTTED = 'kobu_never_spotted';
export const SPOTTED_KEY = 'm41_kobu_spotted';
/** Kept once the run got past the den's brief (a restart says Ginko's retry line). */
export const RAN_KEY = 'm41_ran';

/**
 * Mission events the script raises (raw `mission:event`s). Each is a trigger of src/data/dialogue/M41.json (`event:<type>`);
 * none of them existed before M41 (the file's P6-007 placeholders), the script emits every one.
 */
export const EV = {
  foundKobu: 'found_kobu',
  gasVent: 'gas_vent',
  scrollStuck: 'scroll_stuck',
  drainTrapped: 'drain_trapped',
  scrollDropped: 'scroll_dropped',
  moriNear: 'mori_near',
  exitClose: 'east_exit_close',
  tetsuStays: 'cutscene_tetsu_stays',
  caught: 'cutscene_caught',
  detected: 'detected',
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  moriPatrol: 'mori_patrol',
  exterminatorsEnter: 'exterminators_enter',
  exterminatorsSearch: 'exterminators_search',
  arcadeCrowd: 'arcade_crowd',
  kobuBehind: 'kobu_falls_behind',
  kobuSpotted: 'kobu_spotted',
  /** P6-043: Kobu's own lines the script raises (said as escort barks, `KOBU_BARKS`): the rain, a gas cloud by him, caught up. */
  kobuRain: 'kobu_rain',
  kobuGas: 'kobu_gas',
  kobuCaughtUp: 'kobu_caught_up',
} as const;

/** P6-043: Kobu's barks are `M41_bark_kobu_<state>` (the escort's `barkPrefix`). */
export const BARK_PREFIX = 'M41';
/** P6-043: the escort bark state of each Kobu line the script raises (the rest, follow to happy, Kobu says himself). */
export const KOBU_BARKS = { [EV.kobuRain]: 'rain', [EV.kobuGas]: 'gas', [EV.kobuCaughtUp]: 'caught_up' } as const;
/**
 * P6-043: Kobu's rain line: first this long (s, mission clock) after he follows, then at most once a `gap`, only while no line
 * is up or waiting, no man is on to them and Kobu walks with Haru (following or waiting, within `near` m of trail).
 */
export const RAIN = { first: 20, gap: 45, near: 1.5 } as const;
/** P6-043: a sprayer's new cloud within this distance (m) of Kobu: his "That smell!" (said within `wait` s, once a `gap`; P6-047: once per region). */
export const KOBU_GAS = { near: 2, wait: 6, gap: 30 } as const;
/** P6-043: after he fell behind (`kobu_falls_behind`), back within this trail gap (m) for `hold` s: "I caught up!". */
export const CAUGHT_UP = { gap: 0.8, hold: 1.2 } as const;

/** Tetsu on his mat for the den brief (in person), east of Haru's start, facing her. The scroll lies on the mat between them. */
export const TETSU_AT: Vec3Tuple = [TETSU.cx + 0.12, TETSU.top, TETSU.cz - 0.2];
export const SCROLL_AT: Vec3Tuple = [TETSU.cx - 0.1, TETSU.top, TETSU.cz + 0.2];
export const SCROLL_YAW = 0.15;

/**
 * Kobu hides in the dry drain bed (10 cm down) south of the wet pipe, the side the clan's pups ran: found once Haru stands
 * within `FIND_RADIUS` of him (in the bed or on its east bank).
 */
export const KOBU_AT: Vec3Tuple = [1.9, -0.1, 0.05];
export const KOBU_YAW = Math.PI / 2;
export const FIND_RADIUS = 0.45;
/** Kobu stands this far behind Haru when put into a region mid escort (a load, a checkpoint). */
export const KOBU_BEHIND = 0.35;
/** A link (the pipe, the noren) lets the pair through only with Kobu this close behind (trail gap, m). */
export const LINK_GAP = 1.2;

/** The Kujo trap over the den's drain exit: within this distance (m) of its box Haru sees it (Haru's "A Kujo trap"). */
export const TRAP = RAID_SPECS.den.trap!;
export const TRAP_SEEN = 0.75;

/** Obaa Miso on counter A by the sink, west of the cord's top, where she hid from the men (in person for the kitchen lines). */
export const MISO_AT: Vec3Tuple = [-1.45, COUNTER_H, -1.8];

/** Haru within this distance (m) of Mori (the arcade) is "close": Kobu's "the man is looking at us". */
export const MORI_NEAR = 5.5;
export const MORI_ID = 'raid_mori';
/** Haru within this distance (m) of the east exit: Ginko's "East exit ahead". */
export const EXIT_CLOSE = 5;
/** Haru within this distance (m) of a sprayer's new cloud: Ginko's "Gas. Do not breathe it." */
export const GAS_NEAR = 2.5;

/** Seconds between two reactions of the same kind. */
export const COOLDOWN = { spotted: 12, behind: 25, detected: 10, drop: 15 } as const;

/** The three hidden cheese wedges (feet points): den, kitchen, arcade. */
export const CHEESE = {
  /** Behind Tetsu's mat by the south wall, under the grate (west of the mat, a step off the start). */
  mat: [3.08, 0, 1.8] as Vec3Tuple,
  /** On counter A east of the cord's top, toward the range (the counter leg goes west). */
  counter: [-0.5, COUNTER_H, -1.78] as Vec3Tuple,
  /** At the walkway's west end over the pachinko (route E turns east at the landing). */
  walkway: [23.4, 4.9, -2.6] as Vec3Tuple,
};
