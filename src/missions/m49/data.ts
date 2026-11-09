import type { Vec3Tuple } from '../../core/events';
import { KUROSAWA_ANCHORS, TAIL_HOLD_SPOT } from '../../world/regions/kurosawa_hq/layout';

/** Objective ids of M49 (the def in `defs/M49.ts` builds the graph from these). */
export const M49 = {
  climb: 'm49_climb',
  phase1: 'm49_phase1',
  phase2: 'm49_phase2',
  phase3: 'm49_phase3',
  end: 'm49_end',
} as const;

export const ROOF_ID = 'kurosawa_hq';
/** Shiro's id (the boss host's actor, `MissionDef.actors` kind shiro_boss). */
export const SHIRO_ID = 'shiro';
/**
 * The two cutscenes the mission raises (P6-037 writes their files `src/data/cutscenes/M49_climb.json` and `M49_rescue.json`). Until
 * a file exists the node plays the dialogue group of the same name as a short beat (`CutsceneNode.dialogue`), with Tetsu cast on
 * the roof.
 */
export const OPEN_CUTSCENE = 'M49_climb';
export const FINALE_CUTSCENE = 'M49_rescue';
/** The dialogue group the opening and the finale play as their fallback beat (M49.json). */
export const OPEN_LINES = 'M49_climb';
export const FINALE_LINES = 'M49_end';

/** Where Shiro waits for the fight (the brain's phase 1 start, `ROOF_PHASE_START[1].shiro`, so a fresh start moves nobody). */
export const SHIRO_WAIT: { pos: Vec3Tuple; yaw: number } = { pos: [13.9, 0, 13.0], yaw: -0.7 };

/** The order of the objectives: the dialogue queue's beat numbers. */
export const ORDER = [M49.climb, M49.phase1, M49.phase2, M49.phase3, M49.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);
/** The fight phase each phase objective plays (the brain's `boss:phase` n). */
export const PHASE_OF: Readonly<Record<string, 1 | 2 | 3>> = { [M49.phase1]: 1, [M49.phase2]: 2, [M49.phase3]: 3 };

/**
 * Mission events M49.json's triggers name (`event:<type>`). P6-036 renamed the P6-008 file's invented triggers to what the brain
 * raises (marked [brain], `shiroBrain.ts` `mission(...)`) or what the script derives from the game's own events (marked [script]).
 */
export const EV = {
  /** [brain] the fight starts (phase 1): Shiro's opening taunt (was `start`). */
  enters: 'shiro_enters',
  /** [brain] a tell: the pounce's once a phase (was `pounce_tell`). */
  tell: 'shiro_tell',
  /** [script] a pounce that landed on the floor and hit nothing (was `shiro_missed`, `pounce_dodged`'s bark). */
  missed: 'shiro_missed',
  /** [script] the 1st, 2nd and 3rd slam of phase 1 (from `shiro_slam`). */
  slam: (n: number): string => `slam_${n}`,
  /** [script] phase 2 has begun (from `boss:phase`). */
  phase2: 'phase_2',
  /** [script] the gust zone's warning (`gust:phase` warning) and the gust (`typhoon_gust`'s bark). */
  gustWarning: 'gust_warning',
  gust: 'typhoon_gust',
  /** [brain] the ambush (phase 2) and the bolts. */
  ambush: 'shiro_ambush',
  boltsShut: 'bolts_shut',
  bolt: (n: number): string => `bolt_${n}`,
  creak: 'letter_creak',
  fallen: 'letter_fallen',
  /** [brain] the slip (was `shiro_slip`), pulled up (was `shiro_up`), let go (was `let_go`), a pin (was `pinned`). */
  slip: 'shiro_slips',
  pulledUp: 'shiro_pulled_up',
  letGo: 'shiro_let_go',
  pin: 'shiro_pin',
  /** [script] from the tail hold's events: the window ran out, the line caught, the stamina low, Tetsu on the line. */
  slipMissed: 'slip_missed',
  caught: 'line_caught',
  holdLow: 'hold_low',
  tetsuLine: 'tetsu_takes_line',
  /** [script] the knock out, the first retry (the line says what happens) and the later ones. */
  knockedOut: 'knocked_out',
  retry: 'retry',
  /** [script] never pinned, held at the end. */
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** [script] the cutscenes' shots that say lines (the shot ids are P6-037's: `CUTSCENE_EVENTS`). */
  cutClimb: 'cutscene_climb',
  cutLeaves: 'cutscene_shiro_leaves',
  cutBell: 'cutscene_bell',
} as const;

/** The optional "Never pinned." (custom): kept lost once a pin lands, marked at the fight's end. */
export const NEVER_PINNED = { id: 'm49_never_pinned', text: 'Never get pinned' } as const;
/** Facts kept over checkpoint restarts (`MissionScriptHost.keep`): a pin landed; the knock outs counted (1..8). */
export const KEEP = { pinned: 'm49_pinned', ko: (n: number): string => `m49_ko_${n}` } as const;

/** Lines at most this often (s): Ginko's pin line. */
export const PIN_GAP = 12;

/** The win's hand over: the pull up done (`boss:end`), the roof settles, then phase 3 ends and the finale is raised. */
export const WIN_SETTLE = 1.0;
export const WIN_STILL = 0.4;
export const WIN_MAX = 3.5;

/** Tetsu in person: at his corner for the cutscene and phases 1 and 2 (the arena's `tetsu` spot), beside the hold from phase 3 on. */
export const TETSU_CORNER: Vec3Tuple = [...(KUROSAWA_ANCHORS['tetsu_corner']?.pos as Vec3Tuple)];
/** The opening: Tetsu stands on the open roof 4.6 m from the door (south of the skylight, in view from it), so his line is said in person. */
export const TETSU_AHEAD: Vec3Tuple = [8.4, 0, 4.7];
export const TETSU_SIDE: Vec3Tuple = [16.6, 0, TAIL_HOLD_SPOT.haru.pos[2] - 1.2];

/** The mission events that put Tetsu on the line (his body is the hold's then) and take him off it. */
export const TETSU_ON = 'tetsu_on_line';
export const TETSU_OFF = 'tetsu_off_line';

/**
 * The three hidden wedges (each with a headless route in `solutions/cheeseReach.test.ts`): on the floor between the south vent and
 * the parapet, on the skylight's top (a hop up), and behind the condenser plant at the north parapet.
 */
export const CHEESE = {
  vent: [6.9, 0, 1.2] as Vec3Tuple,
  skylight: [8.9, 0.46, 7.3] as Vec3Tuple,
  plant: [7.9, 0, 14.8] as Vec3Tuple,
} as const;
