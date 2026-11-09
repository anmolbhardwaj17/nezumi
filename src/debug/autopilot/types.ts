import type { BotArena, BotProfile } from './gonzoBot';
import type { MissionFacts } from '../../missions/runtime/mission';
import type { NezumiDebugState } from '../api';
import type { GuardInfo } from '../../actors/ai/guard';
import type { EscortInfo } from '../../actors/ai/escort';
import type { CameraInfo } from '../../actors/ai/cctvCamera';
import type { PupEscortSystem } from '../../actors/pup/pupEscort';
import type { RivalSystem } from '../../actors/dobu/rivals';
import type { StaffSnapshot } from '../../world/regions/koban/staff';

/**
 * The only debug surface the autopilot may touch. `input` is the real action layer; everything else is read only.
 * `region` and `mission` are generic command channels in the debug API, so `makeSafeDebug` whitelists the commands.
 */
export interface AutopilotDebug {
  input(action: string, value: boolean | number | null | [number, number]): void;
  state(): NezumiDebugState;
  events(): Array<{ t: number; type: string; data?: unknown }>;
  /**
   * Read only: `anchorPos {name}`, `cameraYaw`, `aiState {id?}` (every guard: position, gaze yaw, state, meter, cone) and
   * `moveMetrics {start | stop}` (the movement probe: records the player every fixed step and summarises it).
   */
  region(cmd: 'anchorPos' | 'cameraYaw' | 'aiState' | 'moveMetrics' | 'escort' | 'rivals' | 'cctv' | 'pupLine' | 'prisoners' | 'gadget' | 'swing' | 'crows' | 'slide' | 'gusts' | 'kitten' | 'shiro' | 'tail' | 'crowd' | 'rafts' | 'camp' | 'kobanStaff' | 'ally' | 'marketCat' | 'boss' | 'gasCycle' | 'catAnatomy' | 'shiroFight' | 'tailHold' | 'kurosawa', args?: unknown): unknown;
  /** Read only: `state`. */
  mission(cmd: 'state'): MissionFacts;
  timeScale(n: number): void;
  startMission(id: string): Promise<void>;
  /** P2-016, read only: the cooking minigame's state (`ui('cooking')`). */
  cooking?(): unknown;
  /** Resolves after `n` render frames (the cook bot acts once per frame while the game is paused under the cooking). */
  frames?(n: number): Promise<unknown>;
  /** P2B-011, read only: the audio probe (`state`, `log`, `meter`). */
  audio?(cmd: 'state' | 'log' | 'meter'): unknown;
}

/** Read only view of the game that solution scripts see inside `waitUntil` predicates. */
export interface World {
  state(): NezumiDebugState;
  mission(): MissionFacts;
  events(): Array<{ t: number; type: string; data?: unknown }>;
  /** Anchor position (x, y, z) in the current region, or null. */
  anchor(name: string): [number, number, number] | null;
  /** Player feet position, or null while no player exists (loading). */
  pos(): [number, number, number] | null;
  region(): string | undefined;
  /** Read only snapshot of the guard spawned with this id (position, gaze, state, meter, cone), or null when there is none. */
  guard(id: string): GuardInfo | null;
  /** P2-030: read only snapshot of the escort (Kobu in M07: state, gap, stuck), or null when there is none. */
  escort(): EscortInfo | null;
  /**
   * P3-030: read only snapshot of the CCTV camera with this id (where it points, its state and meter, its cable), or null.
   * A player reads the same from its floor cone and its LED.
   */
  camera(id: string): CameraInfo | null;
  /**
   * P3-031: read only snapshot of the group escort (each pup's place, state and position, the line's counts), or null. A
   * player reads the same from the pups on screen and the HUD's pup chip.
   */
  pups(): PupSnapshot | null;
  /** P6-019: the mass escort, the same shape (`region('prisoners')`). */
  prisoners(): PupSnapshot | null;
  /**
   * P3-033: read only snapshot of the Dobu-kai rival rats of the region (each rat's mode, place, tail gap, fight phase), or
   * null with none. A player reads the same from the rats on screen and their HUD eyes.
   */
  rivals(): RivalSnapshot | null;
  /**
   * P3-034: read only state of the Thread-Line (the gadget in the slot, the hook or zip line it aims at, the line held, the
   * zip slide), or null. A player reads the same from the prompt and the line on screen.
   */
  gadget(): GadgetSnapshot | null;
  /**
   * P4-027: read only snapshot of the region's crows (each one's mode, dive progress and spot, cooldown), or null. A player
   * reads the same from the crows overhead, their HUD eyes and the dive shadows on the roof.
   */
  crows(): CrowSnapshot | null;
  /**
   * P4-027: read only state of the wind gusts (each zone's phase and times), or null. A player reads the same from the
   * whistle a second before a gust, the dust and the laundry snapping.
   */
  gusts(): GustSnapshot | null;
  /**
   * P4-029: read only snapshot of young Shiro, the kitten following young Tetsu (state, place, trail gap), or null. A player
   * reads the same from the kitten on screen and its bell. Optional: the headless route driver has none.
   */
  kitten?(): KittenSnapshot | null;
  /**
   * P4-028: read only snapshot of the hunting white cat (Shiro: state, place, the ambush spot he waits at, the pounce), or
   * null with none. A player reads the same from the cat on screen, his crouch, the tail flick and the HUD eye. Optional: the
   * headless route driver has none.
   */
  shiro?(): ShiroSnapshot | null;
  /**
   * P4-031: read only state of the tail meter (band, why, flat distance, seconds unseen) and the tailed man (his walk's look
   * phase), or null with nobody tailed. A player reads the same from the HUD's eye and the man on screen. Optional: the
   * headless route driver has none.
   */
  tail?(): TailSnapshot | null;
  /** P4-031: read only snapshot of the pedestrians (where each walks), or null. Optional: the headless driver has none. */
  crowd?(): CrowdSnapshot | null;
  /**
   * P5-010: read only snapshot of the region's floating rafts (each deck's place, its place along its path, the pause at an
   * end, the sink), or null with none. A player reads the same from the rafts on the water.
   */
  rafts?(): RaftSnapshot[] | null;
  /**
   * P5-010: read only snapshot of the Dobu-kai camp (each rat's place, act and meter, a sentry's lamp: on, sputter or gap),
   * or null. A player reads the same from the rats, their HUD eyes and the lamps' flames.
   */
  camp?(): CampSnapshot | null;
  /**
   * P5-021: read only snapshot of the police station's staff schedule (`region('kobanStaff')`: the plan clock, each man's job,
   * when the next hall round starts and who walks it), or null outside the koban. A player learns the rhythm by watching.
   */
  staff?(): StaffSnapshot | null;
  /** P5-024: read only snapshot of Ginko the ally (`region('ally')`: state, order, pips, place), or null without her. */
  ally?(): AllySnapshot | null;
  /** P5-024: read only snapshot of the region's hired market cats (`region('marketCat')`: state, place). */
  marketCats?(): MarketCatSnapshot[];
  /**
   * P6-017: read only snapshot of the region's gas chambers (`region('gasCycle')`: each one's phase and seconds left), or null.
   * A player reads the same from the lamp, the hiss and the HUD's gas ring.
   */
  gasCycle?(): GasChamberSnapshot[] | null;
}

/** P5-024: what `World.ally` reads (`region('ally')`, `AllySystem.info`): only what the bot needs. */
export interface AllySnapshot {
  state: string;
  ally: string;
  order: string;
  pips: number;
  pos: [number, number, number];
  gap: number;
}

/** P6-017: what `World.gasCycle` reads (`region('gasCycle')` chambers): only what the bot needs. */
export interface GasChamberSnapshot {
  id: string;
  phase: 'safe' | 'warning' | 'fill' | 'gas' | 'clear';
  /** Seconds left in the phase. */
  left: number;
}

/** P5-024: what `World.marketCats` reads (`region('marketCat')`, `MarketCatInfo`): only what the bot needs. */
export interface MarketCatSnapshot {
  id: string;
  state: string;
  pos: [number, number, number];
  yaw: number;
}

/** P4-031: what `World.tail` reads (`region('tail')`): only what the bot needs. */
export interface TailSnapshot {
  meter: { band: 'green' | 'amber' | 'red'; why: string; dist: number; unseen: number; inView: boolean; redFor: number; paused: boolean; failed: string | null } | null;
  target: { id: string; pos: [number, number, number]; yaw: number; state: string; tail?: { phase: string; untilLook: number; ended: boolean } } | null;
}

/** P4-031: what `World.crowd` reads (`region('crowd')`). */
export interface CrowdSnapshot {
  walkers: Array<{ id: string; pos: [number, number, number]; yaw: number; away: boolean }>;
}

/** P5-010: what `World.rafts` reads (`region('rafts')`, `RaftField.snapshot`): only what the bot needs. */
export interface RaftSnapshot {
  id: string;
  sinks: boolean;
  pos: [number, number, number];
  yaw: number;
  /** Place along the path from its end `a` (m), the path's length, the way it drifts (1 toward `b`), the pause left at an end. */
  s: number;
  len: number;
  dir: number;
  dwell: number;
  rider: boolean;
  phase: string;
}

/** P5-010: what `World.camp` reads (`region('camp')`, `RivalSystem.campInfo`): only what the bot needs. */
/** P5-021: what `World.staff` reads (`region('kobanStaff')`, `KobanStaff.snapshot`). */
export type { StaffSnapshot };

export interface CampSnapshot {
  rats: Array<{ id: string; kind: string; pos: [number, number, number]; yaw: number; act?: string; meter?: number; state?: string; lamp?: { phase: string; gapLeft?: number; nextGapIn?: number } | null; route?: { s: number; length: number; pause: number } | null }>;
  whistles: Array<{ t: number; id: string }>;
}

/** P4-028: what `World.shiro` reads (`region('shiro')`, `ShiroHunter.info`): only what the bot needs. */
export interface ShiroSnapshot {
  state: string;
  pos: [number, number, number];
  mode: string;
  spot: string | null;
  atSpot: boolean;
  seen: boolean;
  ratDist: number | null;
  blind: number;
  aim: [number, number, number] | null;
  leap: { from: [number, number, number]; to: [number, number, number]; time: number } | null;
}

/** P4-029: what `World.kitten` reads (`region('kitten')`, `KittenSystem.info`): only what the bot needs. */
export interface KittenSnapshot {
  state: string;
  pos: [number, number, number];
  gap: number;
  curling?: boolean;
}

/** P4-027: what `World.crows` reads (`region('crows')`, `CrowSystem.info`): only what the bot needs. */
export interface CrowSnapshot {
  crows: Array<{ id: string; npc: boolean; mode: string; t: number; lockFill: number; cooldown: number; pos: [number, number, number]; spot: [number, number, number] | null; diveU: number | null; circle?: { c: [number, number]; home: [number, number]; r: number; theta: number; dir: 1 | -1 } | null }>;
}

/** P4-027: what `World.gusts` reads (`region('gusts')`): each zone's phase now and the clock times of its next warning. */
export interface GustSnapshot {
  clock: number | null;
  zones: Array<{ id: string; phase: string; level: number; start: number; end: number; nextWarning: number; min: [number, number, number]; max: [number, number, number] }>;
}

/** P3-034: what `World.gadget` reads (`region('gadget')`, `PlayerSystem.gadgetInfo`). */
export interface GadgetSnapshot {
  gadget: string | null;
  aim: { kind: 'hook' | 'zip'; id: string } | null;
  holding: { kind: 'hook' | 'zip'; cord: string; len: number; pivot: [number, number, number] } | null;
  zip: { line: string; s: number; speed: number } | null;
  /** P5-021: the magnet charm (`PlayerSystem.magnetInfo`): what it would pull now (the Pull prompt) and the pull in flight. */
  magnet?: { equipped: boolean; range: number; aim: { id: string; kind: string; dist: number; via: string } | null; pulling: { id: string; t: number; to: string } | null } | null;
}

/** P3-034: what the hook step reads of the swing (`region('swing').swing`, `PlayerSystem.swingInfo`): degrees, rad/s, m. */
export interface SwingSnapshot {
  cord: string;
  theta: number;
  omega: number;
  arc: number;
  d: number;
  yaw: number;
  pivot: [number, number, number];
}

/** P3-033: what `World.rivals` reads (`region('rivals')`, `RivalSystem.info`). */
export type RivalSnapshot = ReturnType<RivalSystem['info']>;

/** P3-031: what `World.pups` reads (`region('pupLine')`, `PupEscortSystem.info`). */
export type PupSnapshot = ReturnType<PupEscortSystem['info']>;

/**
 * A place to walk to: an anchor name of the current region, a world position [x, z] in meters, or (P4-027) one read when
 * the step plays (a thing that moved, as a player follows the HUD marker); null there fails the step.
 */
export type Target = string | [number, number] | ((w: World) => [number, number] | null);

export type MoveMode = 'walk' | 'sneak' | 'sprint';

export type Step =
  | { kind: 'goto'; target: Target; via?: Target[]; mode?: MoveMode; tol?: number; timeout?: number; holdWhile?: (w: World) => boolean; until?: (w: World) => boolean }
  | { kind: 'waitUntil'; label: string; test: (w: World) => boolean; timeout?: number }
  | { kind: 'wait'; seconds: number }
  | { kind: 'interact'; focus?: string; at?: Target; timeout?: number }
  /** P5-031: interact held on a hold to use (a valve wheel) until it is done; a cancelled hold is pressed again (`tries`). */
  | { kind: 'holdInteract'; focus?: string; at?: Target; timeout?: number; tries?: number }
  | { kind: 'hold'; action: string; seconds?: number; until?: (w: World) => boolean; timeout?: number }
  | { kind: 'gnaw'; id?: string; timeout?: number }
  | { kind: 'magnet'; toward: Target; timeout?: number }
  | { kind: 'sneak'; on: boolean }
  | { kind: 'jump'; toward?: Target; sprint?: boolean; runUp?: number; takeoff?: Target; hold?: number; double?: number; doubleHold?: number; steerAir?: boolean; pullUp?: boolean; paced?: boolean }
  | { kind: 'climb'; toward: Target; timeout?: number }
  | { kind: 'climbDown'; toward: Target; timeout?: number }
  | { kind: 'face'; toward: Target | { yaw: number }; timeout?: number }
  | { kind: 'tilt'; seconds: number }
  /**
   * P4-034: a dodge roll now (on the floor) toward `toward` (a point; none: straight back), then the stick let go and the
   * rat still until `until` holds (the pouncing cat's leap has landed) or `timeout` s.
   */
  | { kind: 'dodge'; toward?: (w: World) => [number, number] | null; until?: (w: World) => boolean; timeout?: number }
  | { kind: 'faceGuard'; id: string; timeout?: number }
  | { kind: 'faceEscort'; timeout?: number }
  | { kind: 'faceRival'; id: string; timeout?: number }
  | { kind: 'retry'; steps: Step[]; until: (w: World) => boolean; tries?: number; soft?: boolean }
  /**
   * `peekStills` (P4-075): sim seconds after the rat is hidden to take the hide stills at, named `<shot>_peekNN` (NN tenths of a
   * second: `_peek05`, `_peek15`, `_peek30`); verify checks each one as played: the threat the hide view frames is whole in frame
   * and under no HUD (browser.mjs). Without it one still `<shot>` after the camera settles, as before.
   */
  | { kind: 'hideUntil'; spot: string; until: (w: World) => boolean; at?: Target; timeout?: number; promptTimeout?: number; shot?: string; peekStills?: readonly number[] }
  | { kind: 'squeak' }
  | { kind: 'shot'; name: string }
  | { kind: 'cutscene'; skip?: boolean; start?: number; timeout?: number; shots?: CutsceneStill[] }
  | { kind: 'cook'; grade: 'S' | 'A' | 'B' | 'C'; waitOpen?: number }
  | { kind: 'wallKick'; toward: Target; from?: Target; press: number; top: number; drift?: [number, number]; timeout?: number }
  | { kind: 'fight'; timeout?: number; until?: (w: World) => boolean; arena?: { min: [number, number]; max: [number, number] } }
  /** P5-033: Gonzo's boss fight by the boss bot (`gonzoBot.ts`, input only) from the phase the brain is in (see `bossFight`). */
  | { kind: 'bossFight'; arena: BotArena; profile?: BotProfile | (() => BotProfile); stopAt?: 2 | 3; timeout?: number; maxKnockouts?: number | (() => number | undefined); seed?: number }
  /** P6-036: Shiro's boss fight by the boss bot (`shiroBot.ts`, input only) for the phase the brain is in (see `shiroFight`). */
  | { kind: 'shiroFight'; still?: { name: string; when: 'window' | 'hold' }; profile?: BotProfile | (() => BotProfile); toEnd?: boolean; timeout?: number; maxKnockouts?: number | (() => number | undefined); seed?: number }
  | { kind: 'chase'; id: string; timeout?: number; shots?: ChaseStill[] }
  | { kind: 'hookSwing'; hook: string; out: 'pump' | 'climb'; until?: (w: World) => boolean; pumpFor?: number; release?: 'back' | 'jump'; land: { x0: number; x1: number; z0: number; z1: number; y: number }; timeout?: number; shot?: string }
  | { kind: 'zipRide'; line: string; timeout?: number }
  | { kind: 'crowGuard'; on: boolean; at?: number; toward?: (w: World) => [number, number] | null; when?: (w: World) => boolean };

/** P3-035: a still during a chase: once the thief's arc on his run passes `at` m, or he stands inside `box` (x0, z0, x1, z1). */
export interface ChaseStill {
  name: string;
  at?: number;
  box?: [number, number, number, number];
  /** He is at most this far ahead (m, default 4.2). */
  near?: number;
}

/**
 * A still while a cutscene plays: at `at` seconds of its clock, or (P2-035) `after` seconds into its shot `shot`; `wait` real
 * seconds more (a chapter card holds the cutscene clock).
 */
export type CutsceneStill = { name: string; at: number; wait?: number } | { name: string; shot: string; after?: number; wait?: number };

/** A mission solution: an ordered list of steps. */
export interface Solution {
  steps: Step[];
  /**
   * P2-121: the story intro that may be playing when the run begins (a New Game start): `skip` holds confirm like a player
   * (the skip goes to its chapter card), `watch` lets it play; then the run waits for the mission to start.
   */
  intro?: 'skip' | 'watch';
}

export interface AutopilotResult {
  ok: boolean;
  /** Simulated milliseconds (mission clock). */
  ms: number;
  reason?: string;
  detections: number;
  /** Mission clock second each step started at (pacing aid for the report). */
  steps?: string[];
}

export interface AutopilotOptions {
  timeScale?: number;
  /** Stop (successfully) as soon as this objective is the one the tracker shows: a scenario plays a mission up to a beat with the real bot, then goes on by hand. */
  stopAtObjective?: string;
  /** P2-113: go on with the running mission from the first step with this label (back at a checkpoint after a catch). */
  resumeAt?: string;
  /**
   * Wall clock budget in ms. P5-044: past it the run goes on while it keeps making progress (a mark within `stallMs`), up to
   * `slowCap` times the budget (`budget.ts`).
   */
  timeoutMs?: number;
  /** P5-044: past the budget, the longest gap between progress marks (wall ms, default 150000). */
  stallMs?: number;
  /** P5-044: past the budget, the run never goes on past this many times it (default 3). */
  slowCap?: number;
  /** P5-044 negative control: the bot stands still for ever at this step (1 based); set from the page's `?pilotstall=<n>`. */
  stallAtStep?: number;
}
