import type { HumanSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { BACK_ALLEY_ANCHORS, BACK_ALLEY_PAST_ANCHORS } from '../../world/regions/back_alley/layout';
import { COUNTER_H } from '../../world/regions/ramen_kitchen/layout';

/** Objective ids of M24 (the def in `defs/M24.ts` builds the graph from these). */
export const M24 = {
  climb: 'm24_climb',
  fishcake: 'm24_fishcake',
  door: 'm24_door',
  feed: 'm24_feed',
  follow: 'm24_follow',
  hide: 'm24_hide',
  sleep: 'm24_sleep',
  end: 'm24_end',
  broth: 'm24_broth',
} as const;

export const KITCHEN_ID = 'ramen_kitchen';
export const ALLEY_ID = 'back_alley';

/**
 * The beat of missions.json M24 each objective carries (1 the cry, 2 the fish cake, 3 the basket and the bell, 4 the hide,
 * 5 the sleep; the den scene is the moved in M25 broth).
 */
export const BEAT_OF: Record<string, number> = {
  [M24.climb]: 1,
  [M24.fishcake]: 2,
  [M24.door]: 3,
  [M24.feed]: 3,
  [M24.follow]: 3,
  [M24.hide]: 4,
  [M24.sleep]: 5,
  [M24.end]: 5,
  [M24.broth]: 5,
};

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M24.climb, M24.fishcake, M24.door, M24.feed, M24.follow, M24.hide, M24.sleep, M24.end, M24.broth] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/**
 * The fish cake (missions.json beat 2): a slice of narutomaki lying on the old cook's cutting board on counter B, where the
 * rice cooker stands in the present (the stove run's end, P2-067 route 1). A carry prop the rat holds all the way to the
 * kitten (`MissionDef.holdCarry`: no Drop). The prop id is `item_<name>` so the HUD's carry chip reads "fish cake".
 */
export const FISH_CAKE = {
  prop: 'item_fish_cake',
  itemId: 'fish_cake',
  /** The board's middle on counter B (its long side along x), the log on its back half, the slice on its west end. */
  board: [1.58, COUNTER_H, -1.74] as Vec3Tuple,
  /** On the board's top (1.2 cm), west of the log's cut end. */
  slice: [1.52, COUNTER_H + 0.012, -1.71] as Vec3Tuple,
  radius: 0.02,
  thick: 0.007,
} as const;

/** The deliver spot at the kitten's basket on the alley stoop (an interactable while the kitten is hungry). */
export const BASKET_FEED = 'kitten_basket_feed';
export const BASKET_AT: Vec3Tuple = [...((BACK_ALLEY_PAST_ANCHORS['kitten_basket']?.pos ?? [5.46, 0.28, -1.29]) as Vec3Tuple)];
export const BASKET_RADIUS = 0.36;
/** The kitten's fur tone in the past alley's bright day (`KittenSpec.tone`). */
export const KITTEN_TONE = 0.7;
/** Seconds the kitten eats before it hops out of the basket. */
export const EAT_SECONDS = 3.0;

/**
 * Where young Tetsu leads the kitten (beat 3): in front of the external stairs' landing, by the hide spot under the stairs,
 * the kitten close behind. (Not the trash bags: their hide spot sits inside the west bag's hull and a rat leaving it is
 * wedged there; see knowledge.md.)
 */
export const STAIRS_AT: Vec3Tuple = [...((BACK_ALLEY_PAST_ANCHORS['m24_stairs']?.pos ?? [12.25, 0, 0.42]) as Vec3Tuple)];
export const STAIRS_RADIUS = 0.5;
/** The kitten counts as with him within this (m, flat) for the lead and the end. */
export const KITTEN_NEAR = 1.2;
/** The hide spot under the stairs (`BACK_ALLEY_HIDE_SPOTS`, under the landing at the wall). */
export const STAIRS_HIDE = 'hide_under_stairs';

/** The back door's stoop where it ends (missions.json end `back_alley.kitchen_back_door`) and how close counts. */
export const DOOR_AT: Vec3Tuple = [...((BACK_ALLEY_ANCHORS['kitchen_back_door']?.pos ?? [5.05, 0.18, -1.22]) as Vec3Tuple)];
export const DOOR_RADIUS = 0.35;
/** Standing still this long (s) on the stoop with the kitten close: it curls up against him. */
export const SETTLE = 1.0;
/** After it curls up, the beat ends this long (s) later (the sleep is seen). */
export const ASLEEP_FOR = 3.0;

/**
 * The old cook in the kitchen (missions.json enemies): M02's lane (the north lane in front of the counters, ping pong from the
 * range to the west end), an old man's slow steps and a tired eye by the rainy daylight (M02's numbers). He never walks the
 * east lane or the south corridor, where the way to the back door is.
 */
export const COOK_ID = 'cook';
export const KITCHEN_COOK: HumanSpawn = {
  id: COOK_ID,
  archetype: 'old_cook',
  at: 'cook_spawn',
  route: [
    { anchor: 'cook_e', wait: 9, yaw: Math.PI / 2 },
    { anchor: 'cook_wa', wait: 4, look: true },
  ],
  mode: 'pingpong',
  overrides: { walkSpeed: 0.85, fillRate: 1.3 },
};

/**
 * Beat 4: the old cook steps out of the kitchen's back door (the floor in front of the stoop) and stands there looking up the
 * alley the other way at the rain (a staged act: he sees nothing; the time to hide, as a hide spot's prompt shows only with a
 * human about and not under a story line): until young Tetsu and the kitten are tucked in (`COOK_AFTER_HID` s more), at
 * least `COOK_OUT_AFTER` s and at most `COOK_STAND_MAX` s. Then he walks down the alley toward the trash corner, stands
 * looking round, and goes back in (the script removes him at the door).
 */
export const ALLEY_COOK: HumanSpawn = {
  id: COOK_ID,
  archetype: 'old_cook',
  at: 'm24_cook_door',
  route: [{ anchor: 'm24_cook_look', wait: 6, look: true }, { anchor: 'm24_cook_door' }],
  mode: 'pingpong',
  overrides: { walkSpeed: 0.85 },
};
export const COOK_OUT_AFTER = 5;
/** P4-029 attempt 2: 20 s (was 15): the bot stands still in front of the stairs while the run's objective still is taken. */
export const COOK_STAND_MAX = 20;
export const COOK_AFTER_HID = 1.5;
/** His stand at the door: idle, facing west up the alley (his back to the trash corner). */
export const COOK_AT_DOOR_YAW = -Math.PI / 2;
export const COOK_DOOR_AT: Vec3Tuple = [...((BACK_ALLEY_PAST_ANCHORS['m24_cook_door']?.pos ?? [5.05, 0, -0.77]) as Vec3Tuple)];
export const COOK_LOOK_AT: Vec3Tuple = [...((BACK_ALLEY_PAST_ANCHORS['m24_cook_look']?.pos ?? [7.75, 0, -0.45]) as Vec3Tuple)];

/** The kitchen side of the back door (where the kitten's cry comes from through the gap). */
export const DOOR_GAP_AT: Vec3Tuple = [0.1, 0.06, 1.98];
/** The cry through the back door: every this many seconds while young Tetsu is in the kitchen without the fish cake out. */
export const CRY_EVERY = 7;

/**
 * Mission events the script raises (raw `mission:event`s; M24.json triggers are `event:<type>`). The runtime raises
 * `detected` (the cook went alert) itself.
 */
export const EV = {
  retry: 'retry',
  /** The kitten crying (the bark "Mew! Mew!"): at the start in the kitchen and when Tetsu comes out to the basket hungry. */
  hungry: 'kitten_hungry',
  /** Up on the counters, the old cook turns his back (young Tetsu's "His back is turned. Now."). */
  cookTurns: 'cook_turns_away',
  /** The old cook comes to his board after the fish cake was taken (his "Kamaboko ga nai?"). */
  cookMissing: 'cook_notices_missing',
  /** The fish cake given to the kitten in its basket. */
  fed: 'kitten_fed',
  /** Out of the basket, it follows young Tetsu (his "Stay behind me"). */
  follow: 'kitten_follow',
  /** Its bell rings as it walks (his "Shh! Your bell is loud!"). */
  bell: 'bell_jingle',
  /** The kitten follows: old Tetsu's bonus ("Keep the kitten unseen"). */
  optionalGoal: 'optional_goal',
  /** The old cook is coming out (the door's latch, his grumble). */
  cookNear: 'cook_near',
  /** The old cook went back in. */
  cookGone: 'cook_gone',
  /** The old cook saw the kitten: it ran back to its basket (the optional is lost). */
  kittenSeen: 'kitten_seen',
  /** It curled up asleep against young Tetsu. */
  asleep: 'kitten_asleep',
  /** At the end, the cook never saw the kitten (old Tetsu's "The cook never knew"). */
  optionalDone: 'optional_done',
  /** The den scene after the flashback starts (cutscene M24_broth). */
  broth: 'broth_scene',
} as const;

/** The optional ("The cook never sees the kitten."): no human saw it all run (kept over restarts). */
export const KITTEN_UNSEEN = { id: 'kitten_unseen' } as const;

/** Kept facts (over checkpoint restarts): the run started once, the kitten was seen. */
export const KEEP = { ran: 'm24_ran', seen: 'm24_seen' } as const;

/** Seconds of the run without progress before the nudge (M24.json `idle:30`). */
export const IDLE_NUDGE = 30;
/** The rat moved this far (m) from where it stood: progress. */
export const MOVED = 0.5;

/** The broth scene (moved in from M25): the present den after the flashback (`src/data/cutscenes/M24_broth.json`). */
export const BROTH_CUTSCENE = 'M24_broth';
