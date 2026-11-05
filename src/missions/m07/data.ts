import type { HumanSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { DRAIN } from '../../world/regions/ramen_kitchen/layout';
import { COUNTER_H, M07_CAGE, M07_TRAP, RANGE_H } from '../../world/regions/ramen_kitchen/layout';

/** P2B-031: where the cook wipes at his two stops (world, the surface height): the range plate and the island's north edge. */
export const M07_WIPE_RANGE: Vec3Tuple = [0.19, RANGE_H, -1.285];
export const M07_WIPE_ISLAND: Vec3Tuple = [0.46, COUNTER_H, 0.135];

/** Objective ids of M07 (the def in `defs/M07.ts` builds the graph from these). */
export const M07 = {
  pipe: 'm07_pipe',
  find: 'm07_find',
  free: 'm07_free',
  cage: 'm07_cage',
  drain: 'm07_drain',
  home: 'm07_home',
  end: 'm07_end',
} as const;

/** Beat number (1 to 4) of an objective id: the four beats of missions.json M07. */
export const BEAT_OF: Record<string, number> = { [M07.pipe]: 1, [M07.find]: 1, [M07.free]: 2, [M07.cage]: 3, [M07.drain]: 4, [M07.home]: 4, [M07.end]: 4 };

export const DEN_ID = 'den';
export const KITCHEN_ID = 'ramen_kitchen';
export const CONNECTOR_ID = 'conn_den_kitchen';
export const COOK_ID = 'cook';
export const KOBU_ID = 'kobu';
/** The optional's id ("Kobu is never spotted.", decided by the script) and the kept fact that loses it (P2-173). */
export const NEVER_SPOTTED = 'kobu_never_spotted';
export const SPOTTED_KEY = 'm07_kobu_spotted';
/** Mission events the script raises (raw `mission:event`s; dialogue triggers of M07.json are `event:<type>`). */
export const EV = {
  freed: 'kobu_freed',
  disarmed: 'cage_disarmed',
  gnawStart: 'gnaw_start',
  gnawNoise: 'gnaw_noise',
  /** P6-051: the paper gave a step: Kobu feels it (M07_paper_one, M07_paper_two). */
  paperOne: 'paper_stage_one',
  paperTwo: 'paper_stage_two',
  leftBehind: 'kobu_left_behind',
  spotted: 'kobu_spotted',
  snapped: 'cage_snapped',
  /** P4-084: the find step started with "Listen for his squeaks" not said at the pipe (M07_listen, the handler's copy). */
  listenUpPipe: 'listen_up_pipe',
} as const;

/**
 * The night cook (M07): he works at the range with his back to the room (`cook_range`, 10 s, facing the stock pots), then
 * turns and steps to the island's north side (`cook_island`, 5 s), facing south across it toward Kobu's glue trap, which lies
 * behind the island (the steel top hides a rat there from his eyes; his ears are another thing). At the range the trap is
 * 2.2 m behind him, out of earshot of the gnawing; at the island it is 1.5 m away and every gnaw pulse is heard (hearing
 * 1.25: a cook on edge after setting traps all evening). The cage by the drain is out of earshot from both stops. A player
 * reads the cycle from his back and his floor cone; the bot gnaws only while he stands at the range.
 */
export const COOK_SPAWN: HumanSpawn = {
  id: COOK_ID,
  archetype: 'night_cook',
  at: 'cook_range',
  // P2B-031: what each stop offers his idle layer: the range plate between the front burners and the island's north edge (clear of
  // the ramen bowl), a little to his left, a towel's wipe from where he stands. Arms only: never read by his senses.
  route: [
    { anchor: 'cook_range', wait: 10, yaw: Math.PI, idle: { counter: M07_WIPE_RANGE } },
    { anchor: 'cook_island', wait: 5, yaw: 0, idle: { counter: M07_WIPE_ISLAND } },
  ],
  mode: 'pingpong',
  overrides: { walkSpeed: 0.85, fillRate: 1.3, hearing: 1.25 },
};

/**
 * Kobu on the glue trap: on its north half (his flank 6 cm in from the south edge Haru bites, so her snout at the paper
 * stays clear of him: he has no collider), side on to the room (facing east along the trap), stuck.
 */
export const KOBU_AT: Vec3Tuple = [M07_TRAP.x, 0, M07_TRAP.z - 0.03];
/** Beat 1 is done with Haru on the floor within this distance (m) of the trap's middle (`KOBU_AT`): 0.35 m round the trap. */
export const FIND_RADIUS = 0.35 + M07_TRAP.d / 2;
export const KOBU_YAW = Math.PI / 2;

/**
 * The glue trap's paper backing, where Haru bites: the middle of its south edge, at floor height. Haru stands south of the
 * trap facing north (the camera behind her over the open floor by the back door), Kobu side on in front of her nose.
 * Gnawing through takes 4.5 s at normal speed (10 noise pulses): a little less than the cook's 10 s at the range.
 */
export const PAPER = { id: 'm07_paper', pos: [M07_TRAP.x, 0.012, M07_TRAP.z + M07_TRAP.d / 2] as Vec3Tuple, time: 4.5, reach: 0.24 } as const;

/**
 * The cage over the drain grate (library `cage_trap`, long axis east to west, door end east toward the room): its trigger
 * string comes down the back (west) end to the bait lever; Haru bites it there, outside the cage. 3 s to chew through.
 * `CAGE_PLATE` is the trigger plate (cage frame, x along the cage): a rat whose feet step on it while the cage is armed
 * springs the door. It lies in the back two thirds, so the whole rat is in the cage when the door drops behind her.
 */
export const STRING = { id: 'm07_string', time: 3, reach: 0.22 } as const;
export const CAGE_PLATE = { x0: -0.125, x1: 0.02, halfZ: 0.058 } as const;
/** World point of the string's bite (outside the back wall, 4 cm up). */
export const STRING_POS: Vec3Tuple = [M07_CAGE.x - 0.17, 0.04, M07_CAGE.z];

/** The drain (the way home), for markers. */
export const DRAIN_POS: Vec3Tuple = [DRAIN.x, 0, DRAIN.z];

/** The drain lets the pair down only with Kobu this close behind (trail gap, m). */
export const DRAIN_GAP = 1.0;
/** Home: Kobu within this distance (m) of Haru's nest, and Haru within `HOME_HARU`. */
export const HOME_KOBU = 0.7;
export const HOME_HARU = 0.45;

/** Seconds between two lines of the same kind (a player who keeps gnawing in the open does not hear Ginko every pulse). */
export const COOLDOWN = { noise: 12, behind: 25 } as const;
