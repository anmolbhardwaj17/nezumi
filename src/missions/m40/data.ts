import type { Vec3Tuple } from '../../core/events';
import { ARENA, ARENA_FLOW, arenaPoint, LOW_FLOOR, RING_WALK } from '../../world/regions/storm_drains/arenaLayout';

/** Objective ids of M40 (the def in `defs/M40.ts` builds the graph from these). */
export const M40 = {
  enter: 'm40_enter',
  phase1: 'm40_phase1',
  phase2: 'm40_phase2',
  phase3: 'm40_phase3',
  end: 'm40_end',
} as const;

export const DRAINS_ID = 'storm_drains';
/** The Chapter 4 finale cutscene (`src/data/cutscenes/CH4_end.json`): the last objective (its staging is the finale task's). */
export const FINALE_CUTSCENE = 'CH4_end';
/** Gonzo's id (the boss host's actor, `MissionDef.actors` kind gonzo). */
export const GONZO_ID = 'gonzo';
/** Where Gonzo waits for Haru on the low ring before his entrance (gonzoArena GONZO_STARTS[1].gonzo), facing east at him. */
export const GONZO_WAIT: { pos: Vec3Tuple; yaw: number } = { pos: [ARENA.cx - 2.0, LOW_FLOOR, ARENA.cz - 0.9], yaw: Math.PI / 2 };

/** The order of the objectives: the dialogue queue's beat numbers (M40.json's `beat:2` to `beat:4` are the three phases). */
export const ORDER = [M40.enter, M40.phase1, M40.phase2, M40.phase3, M40.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);
/** The fight phase each phase objective plays (the brain's `boss:phase` n). */
export const PHASE_OF: Readonly<Record<string, 1 | 2 | 3>> = { [M40.phase1]: 1, [M40.phase2]: 2, [M40.phase3]: 3 };
export const OBJECTIVE_OF_PHASE: Readonly<Record<1 | 2 | 3, string>> = { 1: M40.phase1, 2: M40.phase2, 3: M40.phase3 };

/**
 * Mission events M40.json's triggers name (`event:<type>`). The boss brain raises most of them itself (`gonzoBrain.ts`
 * `mission(...)`: gonzo_enters, gonzo_charge_tell, gonzo_charge, gonzo_miss, gonzo_slam_tell, gonzo_stunned, gonzo_hurt,
 * grunts_summoned, junk_throw, gonzo_bite_tell, parry, arena_flood, retry_phase1 to 3, gonzo_beaten); the script raises the
 * rest (marked [script]). P5-033 renamed the P5-003 file's invented `grunt_summoned` to the brain's `grunts_summoned`.
 */
export const EV = {
  enters: 'gonzo_enters',
  chargeTell: 'gonzo_charge_tell',
  charge: 'gonzo_charge',
  miss: 'gonzo_miss',
  slamTell: 'gonzo_slam_tell',
  stunned: 'gonzo_stunned',
  hurt: 'gonzo_hurt',
  summoned: 'grunts_summoned',
  junk: 'junk_throw',
  biteTell: 'gonzo_bite_tell',
  parry: 'parry',
  flood: 'arena_flood',
  beaten: 'gonzo_beaten',
  /** [script] Gonzo prowls (his brain walks him at Haru between moves): his stalking bark, at most every `STALK_GAP` s. */
  stalk: 'gonzo_stalk',
  /** [script] a phase 2 grunt beaten or sent off by valve A's flood. */
  gruntDown: 'grunt_down',
  /** [script] Haru starts turning a wheel (`valve:turn`), and the turn done (`valve:open`). */
  valveA: 'valve_a',
  valveAOpen: 'valve_a_open',
  valveB: 'valve_b',
  valveBOpen: 'valve_b_open',
  /** [script] the current slams him into the wall (`gonzo:slam`): Ginko's "The current!" and his "Urgh!" (P5-033: was valve_b_open). */
  slammed: 'gonzo_slammed',
  /** [script] phase 3's flood rises with Haru down on the low ring: Ginko sends him up to the walkway, once. */
  highGround: 'high_ground',
  /** [script] a pip lost to the fight (`player:hurt`), at most every `HIT_GAP` s. */
  haruHit: 'haru_hit',
  /** [script] the bonus goal told, and its 5th perfect block. */
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** [script] CH4_end's shots that say the finale's lines (s1, s3, s5). */
  cutDown: 'cutscene_gonzo_down',
  cutReveal: 'cutscene_gonzo_reveal',
  cutQuiet: 'cutscene_quiet',
} as const;

/** The optional "Parry 5 times." (custom): a perfect block (`player:shield` perfect) counts, a plain block does not. */
export const PARRY = { id: 'm40_parry5', text: 'Parry 5 times', need: 5 } as const;
/** Facts kept over checkpoint restarts (`MissionScriptHost.keep`): the run started once; each perfect block counted (1..5). */
export const KEEP = { ran: 'm40_ran', parry: (n: number): string => `m40_parry_${n}` } as const;

/** Lines at most this often (s): Ginko's "He has you", Gonzo's stalking bark. */
export const HIT_GAP = 15;
export const STALK_GAP = 20;
/**
 * The win's hand over (P4-035's rule: a scripted step handing to a cutscene ends once the rat stands still): phase 3 ends
 * `WIN_SETTLE` s after the current slammed him (the slam's carry and slow motion over), once Haru stood still `WIN_STILL` s,
 * or at `WIN_MAX` s.
 */
export const WIN_SETTLE = 1.4;
export const WIN_STILL = 0.4;
export const WIN_MAX = 4;
/** Haru is up on the walkway (or a ramp's top) when his feet are this high over the low ring. */
export const UP_Y = RING_WALK.top - 0.08;

/** The current's lane middle (phase 3's marker once valve B is open: stand in it to draw his bite). */
export const LANE_MID: Vec3Tuple = [ARENA.cx + 1.4, LOW_FLOOR, (ARENA_FLOW.min[1] + ARENA_FLOW.max[1]) / 2];

const cheeseAt = (r: number, deg: number, y: number): Vec3Tuple => {
  const [x, z] = arenaPoint(r, (deg * Math.PI) / 180);
  return [Math.round(x * 1000) / 1000, y, Math.round(z * 1000) / 1000];
};
/**
 * The three hidden wedges (each with a headless route in `solutions/cheeseReach.test.ts`): on the low ring in the south gap
 * behind the south junk pile, tucked against the wall at the walkway's west end past valve A, and on the walkway's north
 * side under the north lamp between the two north ramps.
 */
export const CHEESE = {
  gap: cheeseAt(5.0, 340, LOW_FLOOR),
  walkWest: cheeseAt(6.7, 313, RING_WALK.top),
  north: cheeseAt(6.7, 200, RING_WALK.top),
} as const;
