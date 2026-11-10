import type { Vec3Tuple } from '../../core/events';

/** Objective ids of M50 (the def in `defs/M50.ts` builds the graph from these). */
export const M50 = {
  kobu: 'm50_kobu',
  arcade: 'm50_arcade',
  walkway: 'm50_walkway',
  denki: 'm50_denki',
  nest: 'm50_nest',
  home: 'm50_home',
  mat: 'm50_mat',
  ending: 'm50_ending',
} as const;

export const ARCADE_ID = 'shotengai';
export const ROOFS_ID = 'rooftops';
export const DEN_ID = 'den';

/** The den ceremony the mission raises last (`src/data/cutscenes/CH5_end.json`, the ending task P6-040 finishes it). */
export const ENDING_CUTSCENE = 'CH5_end';

/** The order of the objectives: the dialogue queue's beat numbers. */
export const ORDER = [M50.kobu, M50.arcade, M50.walkway, M50.denki, M50.nest, M50.home, M50.mat, M50.ending] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/** Where the story cut stands Haru in the den: by the pups' corner, a short walk to Tetsu's mat. */
export const DEN_ARRIVAL = 'a_pups';
/** Tetsu's and Ginko's spots at the mat (the same as CH5_end's first shot, so the cut starts with them where they stood). */
export const TETSU_AT: Vec3Tuple = [3.63, 0.075, 1.2];
export const GINKO_AT: Vec3Tuple = [4.18, 0.075, 1.0];

/**
 * Mission events the M50.json triggers name (`event:<type>`). The P6-008 file's triggers were invented; this script raises each of
 * them (the [script] ones derive from the game's own events). One was renamed: `detected` is `crew_noticed` (the morning's crew
 * never detect: the script raises it when one looks up at Haru).
 */
export const EV = {
  /** [script] Haru steps out into the washed arcade (the run's first arcade step). */
  arcade: 'morning_arcade',
  /** [script] from the morning's splash sound (`sfx_puddle_splash_run`). */
  splash: 'puddle_splash',
  /** [script] a crew member's good morning (barks); Kobu's bark as Haru leaves. */
  crewHello: 'arcade_morning',
  kobuBark: 'kobu_cameo',
  /** [script] the cameo talks start (their lines are the talk nodes'). */
  kobu: 'cameo_kobu',
  denki: 'cameo_denki',
  karasu: 'cameo_karasu',
  /** [script] Haru is up on the roofs. */
  roofs: 'rooftops_reached',
  /** [script] the note is given and the way home is the story cut. */
  home: 'rooftops_done',
  /** [script] from the game's `cheese` event. */
  cheese: 'cheese_found',
  cheeseAll: 'cheese_all',
  /** [script] the optional is spoken at the start and when it is won. */
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** [script] a crew member looks up at Haru (`crew_noticed`, was `detected`). */
  noticed: 'crew_noticed',
  /** [script] CH5_end's shots that say lines raise these (the shots play the lines, never the queue). */
  cutDen: 'cutscene_den',
  cutLedger: 'cutscene_ledger',
  cutHaori: 'cutscene_haori',
  cutWaka: 'cutscene_wakagashira',
  cutToast: 'cutscene_toast',
} as const;

/** The optional "Find all three hidden cheeses one last time." (custom: the script marks it on the third, kept over restarts). */
export const ALL_CHEESE = { id: 'm50_all_cheese', text: 'Find all three hidden cheeses' } as const;
/** Facts kept over checkpoint restarts: each wedge found. */
export const KEEP = { found: (id: string): string => `m50_found_${id}` } as const;

/** Seconds of quiet Haru keeps after his last line before the fade home. */
export const CUT_AFTER_LINE = 0.8;

/**
 * The three hidden wedges (each with a headless route in `solutions/cheeseReach.test.ts`): the arcade's umbrella stand and the
 * pachinko parlour's window sill under the walkway, and the futon airing on the roofs.
 */
export const CHEESE = {
  umbrella: [2.25, 0, 3.62] as Vec3Tuple,
  window: [24.75, 0, -3.62] as Vec3Tuple,
  futon: [6.6, 0.56, 13.25] as Vec3Tuple,
} as const;

/** Neither rat nearer the cameos' two-shot lens than this (m): an arm of 0.54 m to Kobu was a close-up of the pair at the shutters. */
export const TALK_LENS = 0.7;
