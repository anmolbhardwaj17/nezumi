import type { ActorSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { BIKE_LANE, CAN_CRATE, TOBACCO, TOBACCO_DROP, TOBACCO_FRONT } from '../../world/regions/shotengai/layout';

/** Objective ids of M09 (the def in `defs/M09.ts` builds the graph from these). */
export const M09 = {
  watch: 'm09_watch',
  wrapper: 'm09_wrapper',
  lure: 'm09_lure',
  capsule: 'm09_capsule',
  hide: 'm09_hide',
  escape: 'm09_escape',
  end: 'm09_end',
} as const;

/** Beat number (1 to 4) of an objective id: the four beats of missions.json M09 (the lure is the moved in beat, part of 2). */
export const BEAT_OF: Record<string, number> = {
  [M09.watch]: 1,
  [M09.wrapper]: 1,
  [M09.lure]: 2,
  [M09.capsule]: 2,
  [M09.hide]: 3,
  [M09.escape]: 4,
  [M09.end]: 4,
};

export const ARCADE_ID = 'shotengai';
export const MORI_ID = 'mori';
export const OFFICER_ID = 'officer';
/** The cutscene file of beat 1 (`src/data/cutscenes/M09_wrapper.json`). */
export const WRAPPER_CUT = 'M09_wrapper';

/** Mission events the script raises (the dialogue file's `event:` triggers use the same names). */
export const EV = {
  wrapper: 'wrapper_cutscene',
  lureLesson: 'lure_lesson',
  lured: 'mori_lured',
  picked: 'capsule_picked',
  searching: 'mori_searching',
  hiding: 'hiding',
  alert: 'mori_alert',
  suspicious: 'mori_suspicious',
  never: 'mori_never_suspicious',
  checksBikes: 'mori_checks_bikes',
  gaveUp: 'mori_gave_up',
} as const;

/** The optional "Mori never becomes suspicious." (custom: the script's `mori_never_suspicious`), and its kept run fact. */
export const NEVER_SUSPICIOUS = 'mori_calm';
export const SUSPICIOUS_KEY = 'm09_mori_suspicious';

/**
 * Beat 1 is done once the feet stand still (0.4 s) within this distance (m) of `m09_cover`, behind the bike rack's east end.
 * P2-172: 0.45 (was 0.3), the whole east end behind the rail: a player stops where the cover is, not on its centre point.
 */
export const COVER_RADIUS = 0.45;
/** Beat 4 is done within this distance (m) of `ramen_noren`: anywhere across the 0.9 m doorway (P2-172, was 0.35). */
export const NOREN_RADIUS = 0.45;

/** The coin return cup, where M04 left the capsule (P2-170 `CUP_CAPSULE`): the take prompt sits on it. */
export const CUP_POS: Vec3Tuple = [TOBACCO_DROP.pos[0], TOBACCO_DROP.pos[1], TOBACCO_DROP.pos[2]];
/** The tobacco machine's front middle on the floor (distances "from the machine" are measured from here). */
export const MACHINE: Vec3Tuple = [TOBACCO.x, 0, TOBACCO_FRONT];

/**
 * Inspector Mori (P2-033, the `mori` archetype: a long narrow cone, slow and thorough, his own flashlight). He stands at the
 * tobacco machine shining his light into the coin return and looking round (a one point route: he never leaves it on his own).
 */
export const MORI_SPAWN: ActorSpawn = {
  id: MORI_ID,
  archetype: 'mori',
  at: 'mori_post',
  route: [{ anchor: 'mori_post', wait: 12, look: true, yaw: 0 }],
  flashlight: true,
};

/**
 * The bicycle officer passes too (missions.json M09 enemies): his bell at the start, a lap past the alley mouth while Haru
 * still stands in it (she sees him ride by before she moves), then one lap every two minutes: Mori is the one to watch here,
 * the officer is the clock a slow player meets again.
 */
export const BIKE_OFFSET = 1;
export const BIKE_PERIOD = 120;
export const BIKE_SPAWN: ActorSpawn = {
  id: OFFICER_ID,
  archetype: 'officer',
  bike: { lane: BIKE_LANE.map((_, i) => `bike_lane_${i}`), period: BIKE_PERIOD, offset: BIKE_OFFSET },
};

/**
 * A lure "pulls Mori" when the spot he goes to look at is at least this far (m) from the machine (missions.json moved in beat:
 * a squeak or a knocked can pulls him away from the tobacco machine).
 */
export const LURE_MIN = 3;
/** A heard noise counts as the lure (not the rat's own steps) when a lure noise was made at most this long before (s). */
export const LURE_MEMORY = 1.0;

/**
 * "While he checks the bicycles": once he has looked round the lure's spot he checks the parked bikes from the lane side,
 * east to west, facing them (spots a little inside the rack: he stops at the nearest walkable point and turns to them), his
 * flashlight sweeping. He searches each 3.5 s (his pace), then walks back to his post.
 */
export const BIKE_CHECK: Vec3Tuple[] = [
  [15.1, 0, 2.15],
  [14.3, 0, 2.15],
  [13.5, 0, 2.15],
];
export const BIKE_CHECK_SECONDS = 18;

/**
 * Beat 3: back at the machine he finds the coin return empty and searches the three places a rat that took the capsule would
 * be: the cup's front, the gap between the vending row and the machine (the red can), the cardboard by the ashtray east of
 * it. None is within reach of the umbrella stand or the pawn shop's shutter gap.
 */
export const MACHINE_SEARCH: Vec3Tuple[] = [
  [TOBACCO.x + TOBACCO.cup.dx, 0, TOBACCO_FRONT - 0.45],
  [8.35, 0, 3.3],
  [10.45, 0, 3.15],
];
export const MACHINE_SEARCH_SECONDS = 30;

/** The cans on the crate east of the bikes (knock one off its north edge: it lands on the tile, a lure). */
export const CANS: Array<{ id: string; at: Vec3Tuple; tint: number }> = [
  { id: 'm09_can_a', at: [CAN_CRATE.x - 0.12, CAN_CRATE.h, CAN_CRATE.z - 0.09], tint: 0xd8433a },
  { id: 'm09_can_b', at: [CAN_CRATE.x + 0.02, CAN_CRATE.h, CAN_CRATE.z - 0.1], tint: 0x3a7ad8 },
  { id: 'm09_can_c', at: [CAN_CRATE.x + 0.15, CAN_CRATE.h, CAN_CRATE.z + 0.06], tint: 0xe8e2d0 },
];

/**
 * The chewed wrapper Mori picks up in the cutscene: on the cardboard in front of the machine, under his right hand's reach
 * (he stands at `mori_post` facing the machine; his right hand, the flashlight's, is on the west side).
 */
export const WRAPPER_AT: Vec3Tuple = [TOBACCO.x - 0.26, 0.013, TOBACCO_FRONT - 0.37];

/** Cooldowns (s) of the event lines. */
export const COOLDOWN = { alert: 20 } as const;
