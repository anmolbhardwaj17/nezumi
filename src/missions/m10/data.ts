import type { ActorSpawn } from '../../actors/ai/spawn';
import type { GuardSeat } from '../../actors/ai/guard';
import type { Vec3Tuple } from '../../core/events';
import { DEN_HUB, TETSU } from '../../world/regions/den/layout';
import { COUNTER_H, M10_CANDLE, M10_CUP, M10_RADIO, M10_SALT, M10_SEAT, SHELF } from '../../world/regions/ramen_kitchen/layout';

/** Objective ids of M10 (the def in `defs/M10.ts` builds the graph from these). */
export const M10 = {
  pipe: 'm10_pipe',
  candle: 'm10_candle',
  salt: 'm10_salt',
  sake: 'm10_sake',
  home: 'm10_home',
  cook: 'm10_cook',
  mat: 'm10_mat',
  end: 'm10_end',
} as const;

/** Beat number (1 to 4) of an objective id: the four beats of missions.json M10. */
export const BEAT_OF: Record<string, number> = {
  [M10.pipe]: 1,
  [M10.candle]: 1,
  [M10.salt]: 1,
  [M10.sake]: 2,
  [M10.home]: 3,
  [M10.cook]: 3,
  [M10.mat]: 4,
  [M10.end]: 4,
};

export const DEN_ID = 'den';
export const KITCHEN_ID = 'ramen_kitchen';
export const CONNECTOR_ID = 'conn_den_kitchen';
export const COOK_ID = 'cook';
export const DISH_ID = 'sake_rice_ball';

/** Mission events the script raises (raw `mission:event`s; dialogue triggers of M10.json are `event:<type>`). */
export const EV = {
  candle: 'candle_taken',
  salt: 'salt_taken',
  sake: 'sake_taken',
  firstStove: 'first_stove',
  tipPlate: 'cook_tip_plate',
  gradeA: 'rice_grade_A',
  neverNoticed: 'cook_never_noticed',
  ceremony: 'ceremony_start',
} as const;

/** The optional's id ("Grade A rice ball.") and the kept fact that wins it (a cook at A or S, P2-173 keeps it over restarts). */
export const GRADE_A = 'rice_grade_A';
export const GRADE_A_KEY = 'm10_grade_a';
/** Kept: the cook was suspicious or worse at some point of this run (no "He did not even see me"). */
export const NOTICED_KEY = 'm10_cook_noticed';

/**
 * The night cook drinking at counter B after closing (layout.ts `M10_SEAT`): he sits on his stool facing the counter, his cup
 * by his left hand. He has been drinking: his ears are dull (hearing 0.6, a sneaking rat a stool away is not heard), his eyes
 * are not: they are on his cup, so a rat by it is seen even in the counter's dim light (fill 2.6 and light floor 0.35: a rat
 * sneaking up to the cup while he looks at it is suspicious in about 1.2 s; the night cook's own 1.6 and 0.05 took over 4 s).
 * He has no route: home is the stool, and he walks off it only to look at something (his brain), then comes back and sits
 * down again (`Guard.sit`).
 */
export const COOK_SPAWN: ActorSpawn = {
  id: COOK_ID,
  archetype: 'night_cook',
  at: 'm10_cook_seat',
  overrides: { walkSpeed: 0.8, hearing: 0.6, fillRate: 2.6, lightFloor: 0.35 },
  // Off duty: his mop is put away (a drinker with a mop in his fist poked it through the bowls on the counter).
  bareHands: true,
};

/** Where he faces on the stool: the counter and his cup (north), and the radio on the steel rack (east, a little south). */
export const LOOK_CUP = Math.PI;
export const LOOK_RADIO = Math.atan2(M10_RADIO.x - M10_SEAT.x, M10_RADIO.z - M10_SEAT.z);

/** The seat: his stool's cushion (0.47 m), the counter (0.9 m); feet tucked in from the cabinet, hands on the counter's edge. */
export const COOK_SEAT: GuardSeat = { pos: [M10_SEAT.x, 0, M10_SEAT.z], yaw: LOOK_CUP, seat: 0.47, counter: COUNTER_H, footZ: 0.22, handZ: 0.5, turnRate: 1.5 };
/** Turned round to the radio his hands rest in his lap. */
export const LAP = { counter: 0.64, handZ: 0.3 } as const;

/**
 * His drinking cycle (s): he looks down at his cup (`cup`), swivels round to the radio and listens (`away`, counted from when
 * he faces it), swivels back. A player reads it from his back and his floor cone; the swivel takes about 1.6 s each way, and
 * the shortest way round is through the east (past the fridge), so his eyes never sweep the stools and the counter's west end.
 */
export const CYCLE = { cup: 7, away: 11 } as const;

export type LookPhase = 'cup' | 'out' | 'away' | 'back';

/** The look cycle as a pure state machine: `phase` and how long it has run. */
export interface LookState {
  phase: LookPhase;
  t: number;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const near = (a: number, b: number, tol: number): boolean => Math.abs(wrap(a - b)) <= tol;

/** One step of the cycle given his body yaw on the stool: the next state and the yaw he aims at. */
export function stepLook(s: LookState, bodyYaw: number, dt: number): { state: LookState; yaw: number } {
  let { phase, t } = s;
  t += dt;
  if (phase === 'cup' && t >= CYCLE.cup) [phase, t] = ['out', 0];
  else if (phase === 'away' && t >= CYCLE.away) [phase, t] = ['back', 0];
  if (phase === 'out' && near(bodyYaw, LOOK_RADIO, 0.08)) [phase, t] = ['away', 0];
  else if (phase === 'back' && near(bodyYaw, LOOK_CUP, 0.08)) [phase, t] = ['cup', 0];
  return { state: { phase, t }, yaw: phase === 'cup' || phase === 'back' ? LOOK_CUP : LOOK_RADIO };
}

/** The three things Haru takes in the kitchen: where each is (world), its prompt and reach (P2-171: a visible prompt, 0.22 m). */
export const TAKE = {
  candle: { id: 'm10_take_candle', pos: [M10_CANDLE.x, 0, M10_CANDLE.z] as Vec3Tuple, prompt: 'Take the candle stub', radius: 0.22 },
  salt: { id: 'm10_take_salt', pos: [M10_SALT.x, SHELF.lowTop, M10_SALT.z] as Vec3Tuple, prompt: 'Take a pinch of salt', radius: 0.22 },
  // The cup's west rim, the side the rat comes from along the counter's front.
  sake: { id: 'm10_take_sake', pos: [M10_CUP.x - 0.03, COUNTER_H, M10_CUP.z] as Vec3Tuple, prompt: 'Take a drop of sake', radius: 0.2 },
} as const;

/** The den: Ginko on Tetsu's mat in front of Haru's start (facing her), Obaa Miso at her stove, Tetsu on his mat for the ceremony. */
/** Ginko stands on the mat a step ahead of Haru's start and to her left (north east of it), turned to her: beside her in the start view, not behind her head. */
export const GINKO_AT = { pos: [TETSU.cx + 0.2, TETSU.top, TETSU.cz - 0.22] as Vec3Tuple, yaw: Math.atan2(-0.35, 0.22) } as const;
export const MISO_AT = { pos: [DEN_HUB.miso.x, DEN_HUB.miso.y, DEN_HUB.miso.z] as Vec3Tuple, yaw: DEN_HUB.miso.yaw } as const;
export const TETSU_AT = { pos: [DEN_HUB.tetsu.x, DEN_HUB.tetsu.y, DEN_HUB.tetsu.z] as Vec3Tuple, yaw: DEN_HUB.tetsu.yaw } as const;

/** Seconds between two "He saw you" lines. */
export const COOLDOWN = { seen: 15 } as const;
