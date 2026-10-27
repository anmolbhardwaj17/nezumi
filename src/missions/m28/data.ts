import type { Vec3Tuple } from '../../core/events';
import { CHEST, DEN_FLOOD, PANTRY_BOX, ROUTE_PANTRY, SHELVES, SHRINE, STALL, TETSU, TRENCH } from '../../world/regions/den/layout';

/**
 * M28 "Flood Night" (P4-032): ids, places and numbers shared by the def, the director, the solution and the tests. The den
 * thirty years ago on the flood night (past, night, storm); young Tetsu carries four pups one at a time up to the shrine dais
 * while the water rises on the mission's clock (`DEN_FLOOD`: 0.45 m over 4:30).
 */
export const M28 = {
  /** Beat 1 (moved in from M06: the first mission timer): the flood clock. Fails "The water took them" at 0. */
  flood: 'm28_flood',
  pup1: 'm28_pup1',
  pup2: 'm28_pup2',
  pup3: 'm28_pup3',
  /** Beat 3: the kitten cries from the alley; the drain's current throws young Tetsu back; the dogcatcher's van arrives. */
  drain: 'm28_drain',
  /** Beat 4: the last pup in the water. */
  last: 'm28_last',
  /** Beat 4's end: the flood scene, the cutscene M28_flood (P4-033): the dogcatcher takes the basket. */
  end: 'm28_end',
} as const;

export const DEN_ID = 'den';

/** Each objective's beat (missions.json M28, 1 to 4). */
export const BEAT_OF: Record<string, number> = {
  [M28.flood]: 1,
  [M28.pup1]: 2,
  [M28.pup2]: 2,
  [M28.pup3]: 2,
  [M28.drain]: 3,
  [M28.last]: 4,
  [M28.end]: 4,
};

/** The objectives in play order (the dialogue queue's beat numbers). */
export const ORDER = [M28.pup1, M28.pup2, M28.pup3, M28.drain, M28.last, M28.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);
/** The pup objectives, the n-th delivery's (1 based). */
export const PUP_OBJECTIVES = [M28.pup1, M28.pup2, M28.pup3, M28.last] as const;

/** The flood (`DEN_FLOOD`): the level over the floor goes from 0 to 0.45 m linearly over the clock's 270 s. */
export const FLOOD = { from: 0, to: DEN_FLOOD.to, over: DEN_FLOOD.over } as const;
/** The flood clock's seconds (the timer objective) and the optional's spare seconds. */
export const CLOCK_SECONDS = DEN_FLOOD.over;
export const SPARE_SECONDS = 30;
/** The water's level (m over the floor) `t` s into the flood clock. */
export const floodLevel = (t: number): number => FLOOD.from + (FLOOD.to - FLOOD.from) * Math.max(0, Math.min(1, t / FLOOD.over));

/**
 * The four pups (carry props, `makePupCarry`): where each lies when the flood starts and its look (`PUP_LOOKS`). The den's
 * own sleepers are taken out of their nests for the mission (den staging `nestPups: false`): these are the clan's pups
 * scattered by the water. In play order for a restart (a checkpoint knows how many were saved, not which).
 *  - nest: in the west room's spare nest by the start (on the floor: it floats once the water comes).
 *  - stall: on Miso's stall shelf in the middle room (0.17 m: afloat from about 1:45).
 *  - shelf: up on the first jar shelf over the drain (0.58 m: always dry), along the pantry shelf run from the pantry.
 *  - mat: on Tetsu's tatami under the grate (0.075 m: afloat from about 0:48).
 */
export interface PupSpot {
  id: string;
  at: Vec3Tuple;
  yaw: number;
  look: number;
}
export const PUP_SPOTS: readonly PupSpot[] = [
  { id: 'pup_carry_nest', at: [-1.65, 0.012, 1.7], yaw: 0.6, look: 0 },
  { id: 'pup_carry_stall', at: [STALL.cx + 0.05, 0.17, STALL.cz - 0.13], yaw: 1.4, look: 1 },
  { id: 'pup_carry_shelf', at: [1.14, (SHELVES[0]?.top ?? 0.58), ROUTE_PANTRY.lineZ + 0.01], yaw: 0.2, look: 2 },
  { id: 'pup_carry_mat', at: [TETSU.cx - 0.25, TETSU.top, TETSU.cz - 0.05], yaw: 2.2, look: 3 },
];
/** Carry pup prop ids start with this (the HUD's carry chip shows a pup for `pup_carry*`). */
export const PUP_PREFIX = 'pup_carry_';
/** A floating pup's bottom under the surface (m): its back and head show over the dark water. */
export const PUP_DRAFT = 0.022;

/**
 * Beat 4: the last pup in the water, swept toward the drain's mouth (laid here when the beat starts, unless it is already in
 * the mouth): in the drain basin a little north of the current, where young Tetsu was thrown back to.
 */
export const LAST_PUP_AT: Vec3Tuple = [1.02, -TRENCH.depth, 1.18];

/** The shrine dais (0.7 m): where the pups are set down (a deliver spot on its top, in front of the bottle cap shrine). */
export const SHRINE_DELIVER = 'm28_shrine_shelf';
export const SHRINE_TOP: Vec3Tuple = [SHRINE.cx + 0.2, SHRINE.h, SHRINE.cz + 0.17];
export const SHRINE_RADIUS = 0.32;
/** Where the saved pups sleep on the dais top (a row along its front, west of the ramp's head). */
export const SAVED_AT: readonly Vec3Tuple[] = [
  [SHRINE.cx - 0.3, SHRINE.h, SHRINE.cz + 0.22],
  [SHRINE.cx - 0.17, SHRINE.h, SHRINE.cz + 0.26],
  [SHRINE.cx - 0.04, SHRINE.h, SHRINE.cz + 0.22],
  [SHRINE.cx + 0.09, SHRINE.h, SHRINE.cz + 0.27],
];

/**
 * The drain's mouth (the culvert at the trench's south end, to the back alley): the current pours in from the flooded alley
 * (north, away from the mouth) faster than any swim (sprint 0.8 m/s, 0.64 with a pup). `box` is the current's footprint;
 * `at` is where the try is judged (feet within `radius` of it while swimming in the current for `tryFor` s).
 */
export const CULVERT_X = (TRENCH.x0 + TRENCH.x1) / 2;
export const DRAIN = {
  id: 'm28_drain_current',
  box: { min: [CULVERT_X - 0.38, 1.38] as [number, number], max: [CULVERT_X + 0.38, 2.0] as [number, number] },
  strength: 1.25,
  at: [CULVERT_X, -TRENCH.depth, 1.75] as Vec3Tuple,
  radius: 0.6,
  tryFor: 1.2,
} as const;

/** The flood boards the young clan laid (`boards.ts`): ramps out of the water onto the dais, over the chest, onto the pantry. */
export const BOARD_W = 0.18;
export const BOARD_T = 0.018;
export interface BoardSpec {
  id: string;
  /** The foot on the floor and the head on its top (the walking surface's centre line, m). */
  from: Vec3Tuple;
  to: Vec3Tuple;
}
/** Ramps at about 30 degrees (under the 45 degree climb limit): the head rests on the top's edge, flush with the top. */
export const BOARDS: readonly BoardSpec[] = [
  // The shrine dais: up its south face, east of the chopstick ladder.
  { id: 'm28_board_shrine', from: [SHRINE.cx + 0.26, 0, SHRINE.cz + SHRINE.hz + 1.18], to: [SHRINE.cx + 0.26, SHRINE.h, SHRINE.cz + SHRINE.hz] },
  // The matchbox chest from the west room (north of the drawer slot), and down its east side into the middle room.
  { id: 'm28_board_chest_w', from: [CHEST.cx - CHEST.thickness / 2 - 0.7, 0, 1.08], to: [CHEST.cx - CHEST.thickness / 2, CHEST.height, 1.08] },
  { id: 'm28_board_chest_e', from: [CHEST.cx + CHEST.thickness / 2 + 0.7, 0, 1.08], to: [CHEST.cx + CHEST.thickness / 2, CHEST.height, 1.08] },
  // Miso's pantry from the middle room (its east half, clear of the cans): the pantry shelf run's way up from the water.
  { id: 'm28_board_pantry', from: [0.37, 0, PANTRY_BOX.z1 + 0.94], to: [0.37, PANTRY_BOX.top, PANTRY_BOX.z1] },
];

/** Events the script raises (M28.json `event:` triggers) and the den staging it asks for. */
export const EV = {
  retry: 'retry',
  failed: 'failed',
  timerHalf: 'timer_half',
  swimHint: 'swim_hint',
  staminaLow: 'stamina_low',
  pupSaved: (n: number): string => `pup_saved_${n}`,
  pupPickup: 'pup_pickup',
  pupCarried: 'pup_carried',
  pupCold: 'pup_cold',
  pupOnShelf: 'pup_on_shelf',
  kittenCry: 'kitten_cry',
  drainCurrent: 'drain_current',
  vanArrives: 'van_arrives',
  /** The flood scene: the cutscene M28_flood starts (P4-033; its shots play the basket's lines and the closing narration). */
  cutsceneBasket: 'cutscene_basket',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** The last pup swept into the water toward the drain (beat 4). */
  lastPupAdrift: 'last_pup_adrift',
} as const;

/** The optional "Save the pups with 30 s to spare" (custom: the script's raw `flood_spare` on the fourth pup in time). */
export const FLOOD_SPARE = { id: 'flood_spare' } as const;

/** Kept facts (over checkpoint restarts): the run started once; the spare was earned. */
export const KEEP = { ran: 'm28_ran', spare: 'm28_spare' } as const;

/** Seconds without progress before the nudge (M28.json `idle:20`). */
export const IDLE_NUDGE = 20;
/** The rat moved this far (m): progress. */
export const MOVED = 0.5;
/** Continuous swimming this long (s) is the stamina line's moment (6 percent a second: under a quarter left). */
export const STAMINA_LOW_AFTER = 12.5;
/** A pup in the mouth in the water this long (s): "So cold..." */
export const PUP_COLD_AFTER = 5;
/** The van pulls up this long after the try (s; the drain's lines go on over it); the beat ends this long after its arrival. */
export const VAN_AFTER = 3;
export const VAN_HOLD = 2.5;
/** A checkpoint restart gives the flood clock at least this much (s): a checkpoint saved late never loops into the same fail. */
export const RETRY_LEFT = 60;
/** The kitten's cry from the alley, through the grate (s between mews while beat 3 runs). */
export const CRY_EVERY = 6;
/** Where the alley's sounds come down: the ceiling grate over Tetsu's mat. */
export const GRATE_AT: Vec3Tuple = [TETSU.cx + 0.18, 1.9, TETSU.cz + 0.2];
/**
 * P4-033: the flood scene (src/data/cutscenes/M28_flood.json), M28's last objective: the dogcatcher takes the basket, then
 * old Tetsu's closing narration (`END_LINES`, the last shot's lines). Old Tetsu's "Thirty seconds to spare. It still was not
 * enough." (`SPARE_LINE`) goes in before them when the optional was earned (a per run cutscene edit, `withSpareLine`).
 */
export const FLOOD_CUTSCENE = 'M28_flood';
export const SPARE_LINE = 'M28_240';
export const END_LINES = ['M28_180', 'M28_190'] as const;
