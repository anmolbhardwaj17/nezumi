import { PLAYER_RAT, playAsOf } from '../../meta/loadout';
import type { Object3D } from 'three';
import { raidLinkShut } from '../../systems/raid';
import type { GuardAct, GuardSeat, GuardInfo } from '../../actors/ai/guard';
import type { RoutePoint } from '../../actors/ai/brain';
import type { CatInfo, CatSpawn } from '../../actors/cat/cat';
import type { ShiroCue, ShiroInfo } from '../../actors/cat/shiro';
import type { MarketCatInfo } from '../../actors/cat/marketCat';
import type { EscortInfo, EscortSpec } from '../../actors/ai/escort';
import type { PupSquadSpec } from '../../actors/pup/pupEscort';
import type { KittenAct, KittenInfo, KittenSpec } from '../../actors/cat/kittenSystem';
import type { RivalInfo, RivalSpec } from '../../actors/dobu/rival';
import type { PupCounts } from '../../actors/pup/pupLine';
import type { FlowZone } from '../../systems/water';
import type { PropSpec } from '../../systems/props';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { Interactable } from '../../systems/interact';
import type { Gnawable } from '../../systems/gnaw';
import type { GasCloudSpec } from '../../systems/hazards';
import type { ColliderDesc } from '../../physics/colliders';
import { isHumanSpawn, type ActorSpawn } from '../../actors/ai/spawn';
import type { RegionArrival, RuntimeActorLooks } from '../../world/arrival';
import { addIngredients, applyRun } from '../../meta/progress';
import { rankLine, rankName, unlockName } from '../../meta/rewards';
import { gameRandom, seedGameRandom } from '../../core/random';
import type { SaveStore } from '../../meta/save';
import { CheckpointTracker, restartLine, type CheckpointDef, type CheckpointState } from './checkpoints';
import type { CrowTeach, MissionAllyOp, MissionApi, MissionDef, MissionScript, MissionCookOptions, MissionMarketCatOp, MissionShiroOp } from './def';
import type { AllyInfo } from '../../actors/ai/allySystem';
import type { AllyOrder } from '../../actors/ai/ally';
import { ANY_OF_HINT, ObjectiveGraph, type GraphEvent, type ObjectiveNode, type TalkNode } from './graph';
import { BeatOverlap, type OverlapSpec } from './overlap';
import { BeatPace } from './pace';
import { leftSpot, MissionCastStage, type CastBody } from './cast';
import { TalkShot, type TalkShotHost } from './talkShot';
import { judgeSpeaker, settleSpeaker, SPEAKER_RANGE, type SpeakerCheck, type SpeakerHit } from '../../narrative/speakers';
import { ALLY_HURT, CAPSULE_SEEN, countsAsCaught, FELL, KNOCKOUT, retryInfo, type Captor, type RetryChoice, type RetryInfo, type RetryToast } from './retry';
import { nextStreak, offerSkip, skipTarget, type FailStreak, type SkipLanding, type SkipTarget } from './skipOffer';
import { buildResults, goalLabel, optionalRowState, type MissionResults, type OptionalRowState } from './results';
import { GLINT, newGlint, stepGlint, type GlintState } from './cheeseGlint';
import { CHEESE_PICKUP_RADIUS, cheeseInReach, LINK_ENTER, LinkTrigger, withinAnchor, type LinkSpot } from './triggers';

/** Currency paid for each hidden cheese found for the first time (paid when the mission is completed). */
export const CHEESE_PICKUP_VALUE = 10;
export const DEFAULT_REACH_RADIUS = 0.25;
export const DEFAULT_TALK_RADIUS = 0.35;
/** P4-057: the ground ring's radius at a spot with no radius of its own (a deliver spot, a script's marker). */
export const GOAL_RING_DEFAULT = 0.25;

/** What the mission runtime needs from the world. RegionRuntime provides it (src/main.ts adapts); tests use a stub. */
export interface MissionHost {
  bus: EventBus<GameEvents>;
  addSystem(fn: (dt: number) => void): () => void;
  /** Makes sure the game is in the playing scene (the title screen is dismissed). */
  ensurePlaying(): void;
  regionId(): string | undefined;
  /**
   * `opts.quiet`: a checkpoint reload under the caught flow's black fade (P2-113): no loading screen unless truly slow.
   * `opts.face`: an anchor the rat (and the camera behind it) faces on the spawn anchor (a checkpoint's `face`, P2-133).
   */
  loadRegion(id: string, variant: Record<string, string>, spawn?: string, opts?: { quiet?: boolean; face?: string; story?: boolean }): Promise<void>;
  playerFeet(): Vec3Tuple | null;
  /** P6-006: nothing solid between two points (a read of the world colliders). Optional: without it no glint shows. */
  lineClear?(a: Vec3Tuple, b: Vec3Tuple): boolean;
  /** Position of an anchor in the current region. */
  anchor(name: string): Vec3Tuple | null;
  /** Walk-onto links of the current region with their positions. */
  links(): LinkSpot[];
  /**
   * Walks the rat through the link at `via` (to `to` when that anchor leads to more than one region, P3-035). P6-012: `mode`
   * picks a connector's trip (`MissionDef.connectorTrip`); omitted, the save decides (a first trip is the full one).
   */
  travel(via: string, to?: string, mode?: 'full' | 'short'): Promise<unknown>;
  addInteractable(i: Interactable): () => void;
  /** P2-172: hides a region interactable for this mission (`MissionDef.muteInteractables`); returns the remover. Optional so tests need none. */
  muteInteractable?(id: string): () => void;
  /** P2-172: props the rat cannot drop at will (`MissionDef.holdCarry`); returns the remover. Optional so tests need none. */
  holdCarry?(ids: readonly string[]): () => void;
  /** P3-034: puts a gadget in the player's slot for this mission (`MissionDef.gadget`); returns the remover. Optional so tests need none. */
  lendGadget?(id: string): () => void;
  /** P4-007: readies a throwable for this mission (`MissionDef.throwable`); returns the remover. Optional so tests need none. */
  lendThrowable?(id: string): () => void;
  /** P4-009: Shiro hunts here (`MissionDef.shiro`, `ambushSpots` of this region); returns the remover. Optional so tests need none. */
  huntShiro?(list: NonNullable<MissionDef['shiro']>, spots: NonNullable<MissionDef['ambushSpots']>): () => void;
  /**
   * P4-028: a moving cat (the white cat `shiro`) the script adds to the current region, held still when `hold` (no hunt);
   * returns the remover (a no-op once the region changed). Optional so tests need none.
   */
  spawnCatWalker?(spec: { id: string; look: 'shiro'; at: Vec3Tuple; yaw: number; hold: boolean }): () => void;
  /** P4-028: read only snapshot of the region's hunting Shiro, or null (`MissionScriptHost.shiroInfo`). */
  shiroInfo?(): ShiroInfo | null;
  /** P5-022: the hired market cat at an anchor (`MissionScriptHost.marketCat` spawn); returns the remover. */
  spawnMarketCat?(spec: { id: string; post: string; face?: string; yaw?: number; lurk?: string; lurkYaw?: number }): () => void;
  /** P5-022: read only snapshot of the market cats (`MissionScriptHost.marketCats`). */
  marketCatInfo?(): MarketCatInfo[];
  /** P5-023: Ginko the ally at an anchor or behind the rat (`MissionScriptHost.ally` spawn); returns the remover. */
  spawnAlly?(o: { anchor?: string; yaw?: number; behind?: number; pips?: number; commands?: boolean; order?: AllyOrder; nav?: boolean }): (() => void) | null;
  /** P5-023: Ginko's commands on or off, her order (`MissionScriptHost.ally`). False without her. */
  allyAct?(op: { commands?: boolean; order?: AllyOrder }): boolean;
  /** P5-023: read only snapshot of Ginko (`MissionScriptHost.allyInfo`). */
  allyInfo?(): AllyInfo | null;
  /** P4-034: a cue to the hunting white cat (`MissionScriptHost.shiro` lure, swoop, hold). False when it cannot. */
  shiroCue?(cue: ShiroCue): boolean;
  /** P4-031: the held moving cat `id` driven one step (`MissionScriptHost.shiro` drive). False when there is none. */
  driveCatWalker?(id: string, o: { at: Vec3Tuple; yaw: number; dt: number; hold?: 'sit' | 'curl' | null; hop?: { t: number; from: Vec3Tuple; to: Vec3Tuple } | null; look?: { yaw: number; pitch: number } | null }): boolean;
  /** P4-031: pedestrians on the current region's lanes (`MissionScriptHost.spawnCrowd`); returns the remover. */
  spawnCrowd?(count: number, seed?: string): () => void;
  /** P4-031: where the current region's pedestrians walk now (`MissionScriptHost.crowd`). */
  crowdPositions?(): Vec3Tuple[];
  /** P4-050: starts meshing the run time actors' bodies off the main thread at a run's start (`MissionDef.runtimeActors`). */
  prepareActors?(looks: RuntimeActorLooks): void;
  /** P4-028: takes an actor the region spawned out (`MissionDef.removeActors`). False when there is none. */
  removeActor?(id: string): boolean;
  addObject(o: Object3D): () => void;
  /** P6-038: lays the washed morning over the current region (`MissionDef.morning`); returns the remover, null when it cannot. Optional so tests need none. */
  startMorning?(): (() => void) | null;
  /** P6-011: lays the raid over the current region (`MissionDef.raid`); returns the remover, null when it cannot. Optional so tests need none. */
  startRaid?(): (() => void) | null;
  /** Spawns AI humans in the current region; returns the remover. Optional so tests need none. */
  spawnActors?(list: readonly ActorSpawn[]): () => void;
  setNeeded(ids: string[]): void;
  preload(id: string): Promise<void>;
  /** Puts the player on an anchor of the current region (scripted falls, checkpoints). Optional so tests need none. */
  placePlayer?(anchor: string): boolean;
  /** Adds loose props (carryable scraps) to the current region's prop world; returns the remover. Optional so tests need none. */
  addProps?(specs: readonly PropSpec[]): () => void;
  /** P2-025: cats and water flow zones a mission adds to the current region (`MissionScriptHost.spawnCats`, `setWater`). */
  spawnCats?(list: readonly CatSpawn[]): () => void;
  catInfo?(): CatInfo[];
  /** P2-029: the escort (`MissionScriptHost.spawnEscort`, `escort`). */
  spawnEscort?(spec: EscortSpec): () => void;
  escortInfo?(): EscortInfo | null;
  /** P3-016: the group escort (`MissionScriptHost.spawnPups`, `pups`). */
  spawnPups?(spec: PupSquadSpec): () => void;
  /** P6-019: the mass escort (`MissionScriptHost.spawnPrisoners`, `prisoners`). */
  spawnPrisoners?(spec: PupSquadSpec): () => void;
  prisonerCounts?(): PupCounts | null;
  /** P6-026: `MissionScriptHost.runPrisoner`, `sneaking`. */
  runPrisoner?(id: string, path: ReadonlyArray<{ pos: Vec3Tuple; verb?: 'walk' | 'jump'; mode?: string }>, speed: number, endYaw: number): boolean;
  sneaking?(): boolean;
  /** P4-029: the kitten follower (`MissionScriptHost.spawnKitten`, `kitten`, `kittenAct`). */
  spawnKitten?(spec: KittenSpec): () => void;
  kittenInfo?(): KittenInfo | null;
  kittenAct?(op: KittenAct): boolean;
  pupCounts?(): PupCounts | null;
  /** P3-014: the Dobu-kai rival rats (`MissionScriptHost.spawnRivals`). */
  spawnRivals?(list: readonly RivalSpec[]): () => void;
  /** P3-033: read only snapshot of the rival rats (`MissionScriptHost.rivals`). */
  rivalInfo?(): RivalInfo[];
  /** P3-035: rival rats stop fighting and run off (`MissionScriptHost.callOffRivals`). */
  callOffRivals?(ids?: readonly string[]): void;
  /** P3-035: a rival rat's mouth item (`MissionScriptHost.rivalCarry`). */
  rivalCarry?(id: string, carry: 'capsule' | null): void;
  /** P4-067: a rival's stare down (`MissionScriptHost.holdRival`). */
  holdRival?(id: string, sec: number): void;
  /** P7-178: a taught crow dive (`MissionScriptHost.crowTeach`). */
  crowTeach?(o: CrowTeach): boolean;
  /** P7-207: hold every crow off (`MissionScriptHost.crowsCalm`). */
  crowsCalm?(secs: number): void;
  /** P7-179: a local camera hint (`MissionScriptHost.cameraHint`). */
  cameraHint?(h: { yaw: number } | null): void;
  setWater?(zone: FlowZone): void;
  removeWater?(id: string): void;
  /** P2-030: mission gnawables and static colliders (`MissionScriptHost.addGnawable`, `addColliders`). */
  addGnawable?(g: Gnawable): () => void;
  /** P3-007: a gas cloud in the current region (`MissionScriptHost.spawnGas`); returns the remover. */
  spawnGas?(spec: GasCloudSpec): () => void;
  addColliders?(descs: readonly ColliderDesc[], tag: string): () => void;
  /** P2-021: adds a prop straight into the rat's mouth (`MissionScriptHost.carryProp`); returns the remover. Optional so tests need none. */
  carryProp?(spec: PropSpec): () => void;
  /** P2-021: id of the prop in the rat's mouth, or null. Optional so tests need none. */
  carrying?(): string | null;
  /** P5-014: the region's own prop `id` into the rat's mouth (`MissionScriptHost.takeProp`). Optional so tests need none. */
  takeProp?(id: string): boolean;
  /** P5-021: the region's prop `id` stowed for good, out of the mouth (`MissionScriptHost.stowProp`). Optional so tests need none. */
  stowProp?(id: string): boolean;
  /** Read only snapshot of the AI humans of the current region. */
  guardInfo?(): GuardInfo[];
  /** Sends a guard to search these spots (a scripted tip off); false when there is no such guard or it is busy. */
  tipGuard?(id: string, spots: readonly Vec3Tuple[], maxSeconds?: number): boolean;
  /** P2-033: a staged act on a guard (`MissionScriptHost.actGuard`). */
  actGuard?(id: string, act: GuardAct | null): boolean;
  /** P2-034: a seat for a guard (`MissionScriptHost.seatGuard`) and a mission cook spot (`MissionScriptHost.openCooking`). */
  seatGuard?(id: string, seat: GuardSeat | null): boolean;
  /** P4-030: a new route for a guard (`MissionScriptHost.routeGuard`). */
  routeGuard?(id: string, route: readonly RoutePoint[], mode?: 'loop' | 'pingpong'): boolean;
  /** P4-030: the current region's own staging (`MissionScriptHost.stageRegion`, `BuiltRegion.cutsceneStage`). */
  stageRegion?(args: Record<string, unknown> | null): void;
  openCooking?(dish: string, opts: MissionCookOptions): boolean;
  /**
   * P2-032: plays a cutscene by id (the sequencer); resolves when it ends or is skipped. Null when there is no such
   * cutscene file (the node then falls back to its dialogue or a short beat). Optional so tests need none.
   */
  playCutscene?(id: string): Promise<{ skipped: boolean }> | null;
  /** Ends a running cutscene at once (the run that started it is going). */
  stopCutscene?(): void;
  /**
   * P4-074: distance (m) from the player (or the camera) to the nearest actor drawn for this dialogue speaker, null when
   * none is in the scene (`nearestSpeaker`). Optional: without it (tests) speakers are not checked.
   */
  speakerNear?(speaker: string): SpeakerHit | null;
  /** P4-074: a cutscene's painted still is on screen (its lines have no actors to check). */
  cutsceneStill?(): boolean;
  /** P4-084: the camera hooks of the talk two-shot (`TalkShot`). Optional: without them (tests) talks keep the follow camera. */
  talkShot?: TalkShotHost;
  /**
   * P2-113: runs the caught flow around `reload` (the checkpoint restart): the catch hold, the fade to black, the reload,
   * control back, the fade in and the reason toast. Optional: without it (tests) the restart runs at once.
   */
  retryCover?(info: RetryInfo, reload: (choice?: RetryChoice) => Promise<RetryToast | void>, ahead?: (fadeMs: number) => void): Promise<void>;
  /**
   * P7-108: builds the region a retry reloads (`id` with the run's look) ahead, under the caught flow's fade, so the reload
   * under the black swaps in a fresh copy built and compiled already (a same-region retry rebuilt and warmed it there).
   * `fadeMs`: the fade's length (the build keeps a light pace while it is light). Optional (tests): without it the reload
   * builds as before.
   */
  retryAhead?(id: string, variant: Record<string, string>, fadeMs: number): void;
  /**
   * P7-171: whether the caught flow may offer "Skip this part" after three fails in a row at one checkpoint (Settings,
   * Gameplay: Offer skip after 3 tries). Optional: without it (tests) the skip is offered.
   */
  skipEnabled?(): boolean;
  /**
   * P5-054: who a catch's `by` id is in the region (a guard, a cat, Shiro, a CCTV camera) with what filled its meter, for
   * the caught flow's toast and catch cam. `how` is the catch's own word (stomp, grab, pounce), absent for a scripted catch.
   * Optional: without it (tests) the toast says "Caught".
   */
  captor?(by: string, how: string | null): Captor | null;
  /**
   * P4-010: the "Thirty years ago" card of a flashback (a mission in the `past` era): awaited after a fresh start's load,
   * before the objectives and the script start (never on a checkpoint start or a restart). Optional so tests need none.
   */
  flashbackCard?(): Promise<void>;
}

/** Dialogue playback the runtime needs (DialogueSystem implements it). */
export interface DialogueHost {
  /** `opts.atLineEnd`: wait for the end of the line on screen instead of cutting it (talk objectives, P2-116). */
  play(id: string, filter?: undefined, opts?: { atLineEnd?: boolean }): Promise<boolean>;
  tick(dt: number): void;
  stop(): void;
  skip(): void;
  readonly active: boolean;
  readonly currentId: string | null;
  /** Id of the line on screen (P2-116: a stale instruction is ended with `endLine`). */
  readonly currentLineId?: string | null;
  /** Ends the line on screen with a short fade; the dialogue goes on with its next line. */
  endLine?(): boolean;
}

/** Seconds an instruction may stay on screen after its objective ended (P2-116; it is ended with a 0.15 s fade). */
export const STALE_INSTRUCTION_MAX_SEC = 0.3;

export interface MissionDeps {
  host: MissionHost;
  dialogue: DialogueHost;
  save: SaveStore;
  /** Runtime def for a mission id, or undefined. */
  defs: (id: string) => MissionDef | undefined;
  /** Look the design data names for a mission (time, weather, era) and its title. */
  design?: (id: string) => { title?: string; variant?: Record<string, string>; reward?: number; playAs?: string } | undefined;
  /** Builds the little cheese wedge shown in the world. Optional so tests need no three. */
  cheeseVisual?: () => Object3D;
  /** P6-006: shows a wedge's glint at `amount` (0 hides it), `t` a running clock for its twinkle. Optional so tests need no three. */
  cheeseGlint?: (visual: Object3D, amount: number, t: number) => void;
  /** P4-074: builds a body for a `MissionDef.cast` rat (the den hub's `ClanMember`). Optional so tests need no three. */
  castBody?: (who: string) => CastBody | null;
  /** P7-406: the same body made ahead under a cover (its shape in a worker, a frame per outfit piece). */
  castBodyAhead?: (who: string) => Promise<CastBody | null>;
}

/** `retrying`: a fail is being turned into a checkpoint restart (P2-113 caught flow); nothing of the run steps meanwhile. */
/** P2-035: a cutscene objective waits at most this long (s) for a story line on screen to end. */
const CUT_WAIT_LINE = 8;
/** P4-074: seconds into a line during which its speaker may still arrive (a script places actors after a region load). */
const SPEAKER_GRACE = 1.2;

/**
 * P4-070: the run is won before its end: it still runs, and every required objective is done but for cutscene nodes (the
 * finale: M10's CH1_end, M20's CH2_end, M28's flood scene). Pure (the graph's view only).
 */
export function wonBeforeFinale(graph: Pick<ObjectiveGraph, 'status' | 'nodes' | 'nodeStatus'>): boolean {
  if (graph.status !== 'running') return false;
  const left = graph.nodes.filter((n) => !n.optional && graph.nodeStatus(n.id) !== 'done');
  return left.length > 0 && left.every((n) => n.type === 'cutscene');
}

export type MissionStatus = 'idle' | 'starting' | 'running' | 'retrying' | 'complete' | 'failed';

export interface MissionFacts {
  id: string | null;
  /** Mission title (HUD tracker, pause menu). */
  title: string | null;
  status: MissionStatus;
  objective: { id: string; text: string; hint?: string; tip?: string; type: string; region: string | null; progress?: { have: number; need: number }; timerLeft?: number; timerIcon?: string; markerIcon?: string } | null;
  /**
   * P5-015: the either-order group shown as one step pair (`ObjectiveGraph.currentGroup`) while two or more members are
   * open: its members (list order) with their text and whether each is done, and the tracker's hint. Null otherwise.
   */
  anyOf?: { id: string; hint: string; members: Array<{ id: string; text: string; done: boolean }> } | null;
  active: string[];
  done: string[];
  counts: { done: number; total: number };
  elapsed: number;
  /** Detections for the grade: the run's own plus one per catch (P2-113). */
  detections: number;
  /** Times a human caught the rat this mission (kept over checkpoint restarts). */
  timesCaught: number;
  /** Fail restarts this mission (catches, timers, knock outs). */
  retries: number;
  /** The last fail that restarted the mission, with its toast text. */
  lastFail: { reason: string; text: string } | null;
  cheese: { found: string[]; total: number };
  /** P5-053: the optional goal and its live state (the HUD's second tracker row, the pause footnote), or null without one. */
  optional?: { id: string; text: string; state: OptionalRowState } | null;
  checkpoint: string | null;
  /** P7-171: parts skipped this mission, and the fail streak at the current checkpoint (fails in a row since it was reached). */
  skipped?: number;
  failStreak?: FailStreak | null;
  /** Where the HUD marker points right now (`objectiveTarget`), for checks (P2-133). */
  target?: Vec3Tuple | null;
  dialogue: string | null;
  results: MissionResults | null;
}

interface Run {
  token: number;
  /** A cutscene started by this run is playing (P2-032). */
  cutscene?: boolean;
  def: MissionDef;
  graph: ObjectiveGraph;
  tracker: CheckpointTracker;
  elapsed: number;
  detections: number;
  /** Catches so far (P2-113): carried over every restart, never stored in a checkpoint. */
  caught: number;
  /** Fail restarts so far (carried over every restart). */
  retries: number;
  lastFail: { reason: string; text: string } | null;
  cheeseFound: Set<string>;
  customDone: Set<string>;
  /** Talk and cutscene nodes whose dialogue already started (never replayed after a region change). */
  played: Set<string>;
  /** P2-035: cutscene nodes waiting for a story line to end before they start. */
  cutWait: Set<string>;
  /** Removers for things placed in the current region (interactables, cheese). */
  regionBound: Array<() => void>;
  cheeseSpots: Array<{ id: string; pos: Vec3Tuple; visual: Object3D | null; remove: () => void; glint: GlintState }>;
  /** P6-006: run clock of the glints, and when their lines are cast next (a render only effect, never in a checkpoint). */
  glintClock: number;
  glintNext: number;
  links: LinkTrigger;
  loading: boolean;
  /** Reason of the `fail` the graph reported (read when the results are built). */
  failReason?: string;
  script: MissionScript | null;
  /** Removes the actors the mission spawned (null when it has none). */
  actors: (() => void) | null;
  /** A marker position the script set (wins over the objective's own target while it is in the current region). */
  markerOverride?: Vec3Tuple | null;
  /** P4-057: the objective whose marker the script hid (`hideMarker`), or null. */
  markerOff?: string | null;
  /** P4-057: a hint the script set for objective `id` (M30's sign step by where Haru is on the way up). */
  hintOverride?: { id: string; text: string } | null;
  /** P7-178: cover spots the HUD marks until `until` (run elapsed s; `MissionScriptHost.markCover`), or null. */
  cover?: { spots: Vec3Tuple[]; until: number } | null;
  /** When each objective got its first instruction line (P2-129). */
  pace: BeatPace;
  /** P2-017: the run started with a dish buff in the save (it is used up when the mission is completed). */
  buffAtStart: boolean;
  /** P2-017: delivery ingredients already put in the pantry this mission (kept over restarts, so each pays once). */
  ingredientsGiven: Set<string>;
  /**
   * P2-173: facts a mission script keeps for the whole run (`MissionScriptHost.keep`): carried over every checkpoint restart
   * like Times caught, never stored in a checkpoint (M05: the cat stirred, so a restart cannot win back "The cat never stirs").
   */
  kept: Set<string>;
  /** P7-171: fails in a row at the latest checkpoint (reset when a new checkpoint is reached); carried over restarts. */
  failStreak: FailStreak | null;
  /** P7-171: parts skipped this mission (carried over restarts). */
  skipped: number;
  /** P7-171: a skip took the optional goal away (it was not done before the first skip). */
  optionalLocked: boolean;
  /** P5-054: the last catch's captor (`caught` / `capsule_seen` mission event `by`, `how`), read by the caught flow. */
  captor?: { by: string; how: string | null } | null;
  /** P5-054: who raised the last `detected` (a def that fails `capsule_seen` straight from a detection names it). */
  lastDetectedBy?: string | null;
  /** The next objective start is the opening of a fresh run (not judged by the pace check). */
  paceOpening: boolean;
  /** P4-028: removes the white cat the script put in the current region (`MissionScriptHost.shiro`), or null. */
  shiroOff?: (() => void) | null;
  /** P5-022: removes each market cat the script put in the current region (`MissionScriptHost.marketCat`), by id. */
  marketOff: Map<string, () => void>;
  /** P5-023: removes Ginko the script put in the current region (`MissionScriptHost.ally`), or null. */
  allyOff?: (() => void) | null;
  /**
   * P4-070: the results of a won run, already written to the save: set the moment only the finale cutscene is left (or at
   * the end), so a reload or a hang during the finale, the results or the next load never loses the mission.
   */
  committed?: MissionResults;
}

/**
 * Mission runtime: owns one running mission at a time. It builds the objective graph from the def, turns what the
 * player does (position, interact, pickups, deliveries, dialogue ends) into graph inputs, keeps checkpoints, walks
 * region links, preloads the next region, collects hidden cheese and, at the end, builds the results and updates the
 * save. All world access goes through `MissionHost`.
 */
export class MissionRuntime {
  status: MissionStatus = 'idle';
  results: MissionResults | null = null;
  private run: Run | null = null;
  private tokenSeq = 0;
  private travelling = false;
  private readonly offs: Array<() => void> = [];
  /** Lines shown since the last `start`, and those shown outside their objectives (`MissionDef.lines`, P2-116). */
  private lineCheck: { shown: number; violations: string[] } = { shown: 0, violations: [] };
  /** Lines shown so far (tells two showings of the same line apart). */
  private lineSeq = 0;
  /** Seconds the dialogue system has ticked (the cut check's clock: it runs on while a region loads, the mission clock does not). */
  private dialogueClock = 0;
  /** The last story line of this mission shown (P2-129 cut check: the next line must not come before its read time). */
  private lastStory: { dialogue: string; line: string | null; text: string; at: number; seconds: number; token: number } | null = null;
  /** The instruction on screen whose objective is over: when it went stale and whether it was logged (P2-116). */
  private stale: { key: string; since: number; reported: boolean } | null = null;
  /**
   * P4-074: every played line's speaker check (`debug.mission('lines').speakers`) and the lines still waiting for their
   * speaker (a line passes when its speaker stands near at any time in its first `SPEAKER_GRACE` seconds).
   */
  private speakers: { table: SpeakerCheck[]; pending: Array<{ check: SpeakerCheck; until: number; range: number; away?: unknown }> } = { table: [], pending: [] };
  /** Debug (P2-138): forced beat overlaps for the running mission (`command('overlap')`); null in play. */
  private overlap: BeatOverlap | null = null;

  /** P4-074: the mission's speaking rats on stage (`MissionDef.cast`). */
  private readonly cast: MissionCastStage;
  /** P4-084: the talk two-shot (null without the host's camera hooks), and its last speaker lookup (debug). */
  private readonly talkShot: TalkShot | null;
  private talkLookup: { who: string; at: Vec3Tuple | null; stage: string[]; region: string | null; t: number } | null = null;

  constructor(private readonly deps: MissionDeps) {
    const { host } = deps;
    this.cast = new MissionCastStage(host, deps.castBody);
    // (The speaker: a cast rat standing now first, else the nearest drawn actor that speaks as them.)
    const ts = host.talkShot;
    this.talkShot = ts
      ? new TalkShot({
          ...ts,
          speakerFeet: (who, from) => {
            const at = this.cast.feetOf(who) ?? ts.speakerFeet(who, from);
            this.talkLookup = { who, at, stage: this.cast.onStage(), region: host.regionId() ?? null, t: this.run?.elapsed ?? 0 };
            return at;
          },
          // Attempt 2: a cast rat's drawn body first, else the host's (the player's, or the nearest drawn speaker's).
          bodyPoints: (who, near) => (who === null ? (ts.bodyPoints?.(null, near) ?? null) : (this.cast.pointsOf(who) ?? ts.bodyPoints?.(who, near) ?? null)),
        })
      : null;
    this.offs.push(
      host.addSystem((dt) => this.step(dt)),
      host.bus.on('mission:event', (e) => this.onMissionEvent(e)),
      host.bus.on('item:pickup', (e) => this.run?.graph.handle({ type: 'collect', item: e.itemId ?? e.id })),
      host.bus.on('item:deliver', (e) => {
        // The pantry first: the delivery may finish the mission (its results read the save).
        this.deliverIngredient(e.id);
        this.run?.graph.handle({ type: 'deliver', at: e.at, item: e.id });
      }),
      // P2-017: a cook at the stove finishes a cook objective (with its grade).
      host.bus.on('cook:done', (e) => this.run?.graph.handle({ type: 'cook', dish: e.dish, grade: e.grade })),
      host.bus.on('region:loaded', () => this.onRegionLoaded()),
      host.bus.on('dialogue:line', (e) => {
        this.onLine(e.dialogue ?? null, e.text, e.line ?? null, e.index, e.seconds ?? 0, e.answers === true);
        this.onSpeaker(e.dialogue ?? null, e.line ?? null, e.speaker, e.offscreen, e.seconds ?? 0, e.away);
        this.onTalkLine(e.dialogue ?? null, e.line ?? null, e.speaker, e.offscreen);
      }),
      host.bus.on('dialogue:voice', (e) => this.onVoiceSeconds(e.dialogue, e.line, e.seconds)),
      host.bus.on('dialogue:end', () => this.overlap?.ended()),
    );
  }

  dispose(): void {
    this.abandon();
    this.cast.dispose();
    for (const off of this.offs.splice(0)) off();
  }

  get id(): string | null {
    return this.run?.def.id ?? null;
  }

  /**
   * P4-010: the rat the player is at the next region load: the playing mission's `playAs` (missions.json `play_as`) while it
   * starts, runs or retries; Haru otherwise (no mission, or one that is over: the den or the next mission brings him back).
   * P4-029: `era` is the era of the load: a load in another era than the mission's (M24's broth scene in the present den after
   * the flashback) is Haru's.
   */
  playerRat(era?: string): string {
    const run = this.run;
    if (!run || (this.status !== 'starting' && this.status !== 'running' && this.status !== 'retrying')) return PLAYER_RAT;
    if (era !== undefined && era !== (this.variantFor(run.def).era ?? 'present')) return PLAYER_RAT;
    return playAsOf(run.def, this.deps.design?.(run.def.id));
  }

  /**
   * P2B-003: whether the running mission brings a carried light (a flashlight or a bike headlight) into `region`: one of its
   * actors or of the script's arrival there has one. The region then shows its pooled carrier lights before the warm up.
   */
  needsCarriedLights(region: string): boolean {
    const run = this.run;
    if (!run) return false;
    const lit = (s: ActorSpawn): boolean => isHumanSpawn(s) && (Boolean(s.flashlight) || Boolean(s.bike));
    return (run.def.carriedLights ?? []).includes(region) || (run.def.actors ?? []).some(lit) || (this.arrivalFor(region)?.actors ?? []).some(lit);
  }

  /** P4-050: the looks of the actors the running mission adds to `region` at run time (`MissionDef.runtimeActors`). */
  runtimeActors(region: string): RuntimeActorLooks | null {
    return this.run?.def.runtimeActors?.[region] ?? null;
  }

  /** P2-164: what the running mission's script adds as soon as `region` loads (`MissionScript.arrivalFor`). */
  arrivalFor(region: string): RegionArrival | null {
    if (this.status !== 'running') return null;
    return this.run?.script?.arrivalFor?.(region) ?? null;
  }

  /**
   * P7-406: the cast bodies of mission `id` made ahead (call it under the cover before `start`): `start` then takes them
   * instead of meshing each rat on the main thread in its first task. Resolves with the bodies made.
   */
  castAhead(id: string): Promise<number> {
    const def = this.deps.defs(id);
    const make = this.deps.castBodyAhead;
    if (!def || !make || (def.cast ?? []).length === 0) return Promise.resolve(0);
    return this.cast.prepareAhead(def.id, def.cast, make);
  }

  /** Starts a mission (replacing a running one). `checkpoint` is 1-based: begin as if that checkpoint was reached. */
  async start(id: string, opts: { checkpoint?: number; seed?: number } = {}): Promise<void> {
    const def = this.deps.defs(id);
    if (!def) throw new Error(`unknown mission: ${id}`);
    // A seeded start (debug and verify) restarts the shared random stream, so the run draws the same numbers.
    if (opts.seed !== undefined) seedGameRandom(opts.seed);
    this.abandon();
    const run = this.newRun(def);
    this.run = run;
    this.cast.prepare(def.id, def.cast);
    this.lineCheck = { shown: 0, violations: [] };
    this.speakers = { table: [], pending: [] };
    this.stale = null;
    this.overlap = null;
    this.status = 'starting';
    this.results = null;
    const cp = opts.checkpoint !== undefined ? def.checkpoints[opts.checkpoint - 1] : undefined;
    if (opts.checkpoint !== undefined && !cp) throw new Error(`mission ${id} has no checkpoint ${opts.checkpoint}`);
    const where = cp ? { region: cp.region, anchor: cp.anchor } : def.start;
    await this.loadAt(run, where.region, where.anchor, false, cp?.face);
    if (this.run !== run) return; // abandoned or replaced while loading
    // P4-010: a flashback opens on its card before anything runs (the rat already stands in the past under it).
    if (!cp && this.variantFor(def).era === 'past' && this.deps.host.flashbackCard) {
      await this.deps.host.flashbackCard();
      if (this.run !== run) return;
    }
    this.deps.save.update((s) => {
      s.lastMission = id;
      // P4-070: a start at a checkpoint is that checkpoint reached (Continue picks up there); a fresh start has none yet.
      s.resume = cp && opts.checkpoint !== undefined ? { mission: id, checkpoint: opts.checkpoint } : null;
    });
    this.status = 'running';
    this.bindRegion(run);
    this.startScript(run, !cp);
    run.paceOpening = !cp;
    if (cp) {
      // P4-032: a checkpoint with a `clock` begins there with that much of the mission run (M28's flood timer and water).
      run.elapsed = cp.clock ?? 0;
      run.graph.startFrom(cp.done, cp.clock ?? 0);
      // A start at a checkpoint is that checkpoint reached: a catch restarts here, not at the mission start (P2-113).
      run.tracker.save(cp, { graph: run.graph.snapshot(), elapsed: run.elapsed, detections: 0, cheese: [] });
    } else run.graph.start();
    this.emit('start', { id });
    this.updateNeeded(run);
  }

  /**
   * Restarts from the latest checkpoint, or from the beginning when none was reached. Works after a fail or a complete too.
   * P7-429 (a last part skip): `force` completes those steps as the checkpoint's graph comes back, and `land` loads that
   * region and anchor in place of the checkpoint's (the forced steps crossed into it), behind the loading screen.
   */
  async restart(opts: { quiet?: boolean; force?: readonly string[]; land?: SkipLanding } = {}): Promise<void> {
    const old = this.run;
    if (!old) throw new Error('no mission to restart');
    const saved = old.tracker.latest();
    const def = old.def;
    this.abandonRun(old);
    const run = this.newRun(def);
    // Catches and fail restarts count over the whole mission (Times caught, P2-113).
    run.caught = old.caught;
    run.retries = old.retries;
    run.lastFail = old.lastFail;
    run.buffAtStart = old.buffAtStart;
    run.ingredientsGiven = old.ingredientsGiven;
    run.kept = old.kept;
    this.carrySkip(old, run);
    this.run = run;
    this.status = 'starting';
    this.results = null;
    const where = opts.land ?? (saved ? { region: saved.def.region, anchor: saved.def.anchor } : def.start);
    // A landing in another region is a change of place: the loading screen covers it (as a story cut does), never a quiet reload.
    const moved = !!opts.land && opts.land.region !== (saved ? saved.def.region : def.start.region);
    await this.loadAt(run, where.region, where.anchor, opts.quiet === true && !moved, opts.land ? undefined : saved?.def.face, moved);
    if (this.run !== run) return;
    this.status = 'running';
    this.bindRegion(run);
    if (saved) {
      run.tracker.save(saved.def, saved.state);
      run.elapsed = saved.state.elapsed;
      run.detections = saved.state.detections;
      for (const c of saved.state.cheese) run.cheeseFound.add(c);
      this.bindRegion(run); // cheese already found must not respawn
      this.startScript(run, false);
      for (const id of opts.force ?? []) if (run.graph.node(id)?.type === 'talk') run.played.add(id);
      run.graph.restore(saved.state.graph, opts.force);
      // P4-032: a timer restarted near its end gets its `retryLeft` back (no restart loop into the same fail).
      run.graph.ensureRetryLeft();
    } else {
      this.startScript(run, true);
      run.paceOpening = true;
      run.graph.start();
      for (const id of opts.force ?? []) run.graph.forceComplete(id);
    }
    this.emit('restart', { checkpoint: saved?.def.id ?? null });
    this.updateNeeded(run);
  }

  /**
   * The rat was knocked out (P2-058: a fall over 6 m or a kill volume): back to the last checkpoint through the normal
   * restart path, no results screen. Emits `knockout` first (the HUD shows a short message). Returns false when no
   * mission is running (the region runtime then puts the rat back itself). A fall over 6 m (`cause` 'fall', a gust off a
   * cable bridge) names itself in the flow's toast: "Fell" (P4-027); the reason stays `knockout`.
   */
  knockout(cause?: 'fall' | 'volume' | 'health' | null): boolean {
    const run = this.run;
    if (!run) return false;
    // Already on the way back (a second knock out timer while the flow fades): the flow puts the rat back.
    if (this.status === 'retrying' || this.status === 'starting') return true;
    if (this.status !== 'running') return false;
    this.emit('knockout', {});
    this.retryRun(run, KNOCKOUT, cause === 'fall' ? FELL : undefined);
    return true;
  }

  /**
   * P2-113 caught flow: a fail (caught, seen with the capsule, out of time, knocked out) never opens the results screen. The
   * run stops stepping (status `retrying`), the host's flow holds the catch, fades to black and calls the checkpoint restart
   * (progress kept); a catch counts in Times caught and as a detection for the grade.
   */
  private retryRun(run: Run, reason: string, text?: string): void {
    if (this.run !== run || this.status !== 'running') return;
    this.status = 'retrying';
    run.failReason = reason;
    if (countsAsCaught(reason)) run.caught++;
    run.retries++;
    // P4-057: the caught flow says where the run goes back to (the checkpoint's number and the step it restarts at).
    // P5-054: a catch names its captor ("The cook saw you") and the flow's catch cam frames it.
    const who = run.captor ?? (reason === CAPSULE_SEEN && run.lastDetectedBy ? { by: run.lastDetectedBy, how: 'seen' } : null);
    const captor = countsAsCaught(reason) && who ? (this.deps.host.captor?.(who.by, who.how) ?? null) : null;
    const info: RetryInfo = { ...retryInfo(reason, text, captor), ...restartLine(run.def.objectives, run.def.checkpoints, run.tracker.latest()) };
    // P7-171: the third fail in a row at the same checkpoint offers "Skip this part" on the card (the player picks).
    const latest = run.tracker.latest();
    run.failStreak = nextStreak(run.failStreak, latest?.def.id ?? null);
    const target = skipTarget(run.def.objectives, run.def.checkpoints, latest, run.def.start.region);
    const skip = offerSkip({ enabled: this.deps.host.skipEnabled?.() ?? true, streak: run.failStreak, target });
    if (skip) info.skip = true;
    run.lastFail = { reason, text: info.text };
    this.deps.dialogue.stop();
    this.emit('retry', { reason, text: info.text, caught: run.caught, retries: run.retries, checkpoint: latest?.def.id ?? null, back: info.back, step: info.step, streak: run.failStreak.count, skipOffered: skip, ...(captor ? { captor } : {}) });
    if (skip && target) this.emit('skip_offer', { checkpoint: latest?.def.id ?? null, streak: run.failStreak.count, to: target.kind === 'checkpoint' ? target.def.id : 'end', ...(target.kind === 'end' ? { steps: target.steps, ...(target.land ? { region: target.land.region } : {}) } : {}) });
    const reload = async (choice?: RetryChoice): Promise<RetryToast | void> => {
      if (this.run !== run) return; // abandoned or replaced meanwhile
      if (choice !== 'skip' || !skip || !target) return void (await this.restart({ quiet: true }));
      await this.skipPart(target);
      const total = run.def.checkpoints.length;
      return { text: 'Part skipped', back: target.kind === 'checkpoint' ? `On to checkpoint ${target.index + 1} of ${total}` : 'On to the end' };
    };
    // P7-108: the checkpoint's region (the restart's `where`) built ahead under the fade (a skip to another place drops it).
    const back = latest ? latest.def.region : run.def.start.region;
    const ahead = (fadeMs: number): void => {
      if (this.run === run && this.status === 'retrying') this.deps.host.retryAhead?.(back, this.variantFor(run.def), fadeMs);
    };
    const cover = this.deps.host.retryCover;
    void (cover ? cover(info, reload, ahead) : reload());
  }

  /** P7-171: the skip facts a restart (or a skip) carries over from the old run to the new one. */
  private carrySkip(old: Run, run: Run): void {
    run.failStreak = old.failStreak;
    run.skipped = old.skipped;
    run.optionalLocked = old.optionalLocked;
  }

  /**
   * P7-171: the player took "Skip this part" on the caught flow's card (under its black). To the next checkpoint: the run
   * starts there as a checkpoint start does (its objectives done, the script and the story from there on), keeping Times
   * caught, the retries and the kept facts like a restart, and the cheese and detections of the checkpoint it skipped from.
   * The last part (no next checkpoint): back at the last checkpoint, its play steps forced done, so the closing story
   * plays. Either way the run counts one skipped part and loses the optional goal unless it was already done.
   */
  private async skipPart(target: SkipTarget): Promise<void> {
    const old = this.run;
    if (!old) return;
    const opt = old.def.optional;
    const optDone = !opt || (opt.kind === 'custom' && old.customDone.has(opt.id));
    const from = old.tracker.latest();
    if (target.kind === 'end') {
      // P7-429: the skip's facts go on the old run first (the restart carries them over): forcing the steps may win the
      // mission inside the restart (only the finale left: `commitWin`), and that save must already see the skip.
      old.skipped++;
      if (!optDone) old.optionalLocked = true;
      old.failStreak = null;
      this.emit('skipped', { from: from?.def.id ?? null, to: 'end', steps: target.steps, skipped: old.skipped, ...(target.land ? { region: target.land.region, anchor: target.land.anchor } : {}) });
      await this.restart({ quiet: true, force: target.steps, ...(target.land ? { land: target.land } : {}) });
      // The skipped last part would have put its delivery ingredients in the pantry (M02's cheese rind for M03): they still go.
      for (const ing of old.def.ingredients ?? []) if (ing.on === 'deliver') this.deliverIngredient(ing.item ?? ing.id);
      return;
    }
    const def = old.def;
    const cp = target.def;
    this.abandonRun(old);
    const run = this.newRun(def);
    run.caught = old.caught;
    run.retries = old.retries;
    run.lastFail = old.lastFail;
    run.buffAtStart = old.buffAtStart;
    run.ingredientsGiven = old.ingredientsGiven;
    run.kept = old.kept;
    this.carrySkip(old, run);
    run.skipped++;
    if (!optDone) run.optionalLocked = true;
    run.failStreak = null;
    if (opt && optDone && opt.kind === 'custom') run.customDone.add(opt.id);
    this.run = run;
    this.status = 'starting';
    this.results = null;
    await this.loadAt(run, cp.region, cp.anchor, true, cp.face);
    if (this.run !== run) return;
    this.status = 'running';
    // The clock and detections stand where the skipped part began (a checkpoint's own `clock` wins: M28's flood level).
    run.elapsed = cp.clock ?? from?.state.elapsed ?? 0;
    run.detections = from?.state.detections ?? 0;
    for (const c of from?.state.cheese ?? []) run.cheeseFound.add(c);
    this.bindRegion(run);
    this.startScript(run, false);
    run.graph.startFrom(cp.done, cp.clock ?? 0);
    this.saveCheckpoint(run, cp);
    this.emit('skipped', { from: from?.def.id ?? null, to: cp.id, region: cp.region, skipped: run.skipped });
    this.emit('restart', { checkpoint: cp.id, skipped: true });
    this.updateNeeded(run);
  }

  /**
   * Leaves the mission without results (back to free roam). P7-339: the cast's bodies go too (a restart keeps them: it never
   * comes here), so the den after a mission holds what it held before it (the memory soak's den check).
   */
  abandon(): void {
    if (this.run) this.abandonRun(this.run);
    this.run = null;
    this.status = 'idle';
    this.cast.dispose();
  }

  fail(reason: string): void {
    this.run?.graph.failMission(reason);
  }

  facts(): MissionFacts {
    const run = this.run;
    const cur = run?.graph.current() ?? null;
    return {
      id: run?.def.id ?? null,
      title: run ? (this.deps.design?.(run.def.id)?.title ?? run.def.title) : null,
      status: this.status,
      objective: cur
        ? {
            id: cur.id,
            text: cur.text,
            ...(run?.hintOverride?.id === cur.id ? { hint: run.hintOverride.text } : cur.hint ? { hint: cur.hint } : {}),
            ...(cur.tip ? { tip: cur.tip } : {}),
            ...(cur.markerIcon ? { markerIcon: cur.markerIcon } : {}),
            type: cur.type,
            region: cur.region ?? null,
            ...(cur.type === 'collect' || (cur.type === 'deliver' && (cur.count ?? 1) > 1) ? { progress: run?.graph.progress(cur.id) ?? { have: 0, need: 1 } } : {}),
            ...(cur.type === 'timer' ? { timerLeft: run?.graph.timerLeft(cur.id) ?? 0 } : this.clockLeft(run) !== null ? { timerLeft: this.clockLeft(run) ?? 0 } : {}),
            ...(this.clockIcon(run, cur) ? { timerIcon: this.clockIcon(run, cur) as string } : {}),
          }
        : null,
      anyOf: this.anyOfFacts(run),
      active: run?.graph.active().map((n) => n.id) ?? [],
      // A forced overlap (debug, P2-138) holds a done objective current: the bot sees it done and waits for the next one.
      done: run ? [...run.graph.done(), ...run.graph.heldIds()] : [],
      counts: run?.graph.counts() ?? { done: 0, total: 0 },
      elapsed: run?.elapsed ?? 0,
      detections: run ? run.detections + run.caught : 0,
      timesCaught: run?.caught ?? 0,
      retries: run?.retries ?? 0,
      lastFail: run?.lastFail ?? null,
      cheese: { found: [...(run?.cheeseFound ?? [])], total: run?.def.cheese.length ?? 0 },
      optional: run?.def.optional ? { id: run.def.optional.id, text: goalLabel(run.def.optional.text), state: run.optionalLocked ? 'lost' : optionalRowState(run.def.optional, { elapsed: run.elapsed, detections: run.detections + run.caught, customDone: run.customDone, kept: run.kept }) } : null,
      checkpoint: run?.tracker.latest()?.def.id ?? null,
      skipped: run?.skipped ?? 0,
      failStreak: run?.failStreak ? { ...run.failStreak } : null,
      target: this.objectiveTarget(),
      dialogue: this.deps.dialogue.currentId,
      results: this.results,
    };
  }

  /** P5-015: the either-order group the tracker shows (see `MissionFacts.anyOf`). */
  private anyOfFacts(run: Run | null): MissionFacts['anyOf'] {
    const g = run?.graph.currentGroup() ?? null;
    if (!run || !g) return null;
    return { id: g.id, hint: ANY_OF_HINT, members: g.members.map((m) => ({ id: m.id, text: run.graph.node(m.id)?.text ?? m.id, done: m.done })) };
  }

  /** P7-178: the cover spots the HUD marks now (`MissionScriptHost.markCover`), only while the run is in play. */
  coverMarks(): Vec3Tuple[] {
    const run = this.run;
    if (!run || this.status !== 'running' || run.loading || !run.cover) return [];
    if (run.elapsed >= run.cover.until) {
      run.cover = null;
      return [];
    }
    return run.cover.spots;
  }

  /**
   * P5-015: the other spots the HUD marks beside the main marker (`objectiveTarget`): the current objective's extra `markers`
   * (a choice of entrances) and the targets of the other open members of an either-order group. Only spots in this region.
   */
  objectiveMarks(): Vec3Tuple[] {
    const run = this.run;
    if (!run || this.status !== 'running' || run.loading) return [];
    const cur = run.graph.current();
    if (!cur) return [];
    const here = this.deps.host.regionId();
    const inHere = (n: ObjectiveNode): boolean => n.region === undefined || n.region === here;
    const out: Vec3Tuple[] = [];
    if (inHere(cur) && run.markerOff !== cur.id) for (const a of cur.markers ?? []) {
      const p = this.deps.host.anchor(a);
      if (p) out.push(p);
    }
    const g = run.graph.currentGroup();
    if (g) for (const m of g.members) {
      const n = run.graph.node(m.id);
      if (!n || m.done || n.id === cur.id || !inHere(n) || run.graph.nodeStatus(n.id) !== 'active') continue;
      const goal = this.goalOf(run, n);
      if (goal) out.push(goal.pos);
    }
    return out;
  }

  /**
   * P4-032: the seconds left on a running timer objective that is not the one the tracker shows (M28's flood clock under the
   * pup objectives): the tracker shows it with the current objective. Null with no active timer.
   */
  /** P7-214: the tracker icon of the clock shown with the current step (its own timer, or the running timer's), or null. */
  private clockIcon(run: Run | null, cur: { type: string; timerIcon?: string }): string | null {
    if (cur.type === 'timer') return cur.timerIcon ?? null;
    if (!run) return null;
    for (const n of run.graph.active()) if (n.type === 'timer') return n.timerIcon ?? null;
    return null;
  }

  private clockLeft(run: Run | null): number | null {
    if (!run) return null;
    for (const n of run.graph.active()) if (n.type === 'timer') return run.graph.timerLeft(n.id);
    return null;
  }

  /**
   * Where the HUD marker points: the current objective's anchor when it is in this region, else the walk-onto link that
   * leads toward its region. Null when there is nothing to point at (a timer, a talk that plays on its own).
   */
  objectiveTarget(): Vec3Tuple | null {
    return this.objectiveGoal()?.pos ?? null;
  }

  /**
   * P4-057: the marker's spot and how big it is (the radius the objective fires within: a reach's radius, a declared script
   * spot's, a link's walk-onto radius), for the ground ring the HUD draws there. Null with nothing to point at.
   */
  objectiveGoal(): { pos: Vec3Tuple; radius: number } | null {
    const run = this.run;
    if (!run || this.status !== 'running' || run.loading) return null;
    const cur = run.graph.current();
    if (!cur) return null;
    const { host } = this.deps;
    const here = host.regionId();
    const inHere = cur.region === undefined || cur.region === here;
    if (run.markerOff === cur.id && inHere) return null;
    if (run.markerOverride && inHere) return { pos: run.markerOverride, radius: GOAL_RING_DEFAULT };
    if (!inHere) {
      const link = host.links().find((l) => l.to === cur.region) ?? host.links().find((l) => run.def.regions.includes(l.to));
      return link ? { pos: link.pos, radius: link.radius ?? LINK_ENTER } : null;
    }
    return this.goalOf(run, cur);
  }

  /** P4-057: an objective's own marker spot and ring radius in the current region (P5-015: for every member of a group). */
  private goalOf(run: Run, cur: ObjectiveNode): { pos: Vec3Tuple; radius: number } | null {
    const { host } = this.deps;
    const here = host.regionId();
    const at = (name: string | undefined, radius: number): { pos: Vec3Tuple; radius: number } | null => {
      const pos = name ? host.anchor(name) : null;
      return pos ? { pos, radius } : null;
    };
    switch (cur.type) {
      case 'reach':
        return at(cur.anchor, cur.radius ?? DEFAULT_REACH_RADIUS);
      case 'talk':
        return at(cur.anchor, cur.radius ?? DEFAULT_TALK_RADIUS);
      case 'deliver':
        return at(cur.marker ?? cur.at, GOAL_RING_DEFAULT);
      default: {
        const spot = (run.def.spots ?? []).find((s) => s.objective === cur.id && s.region === here && s.at === cur.marker && s.radius !== null);
        return at(cur.marker, spot?.radius ?? GOAL_RING_DEFAULT);
      }
    }
  }

  /**
   * Read only (P2-172, `debug.mission('triggers')`): the places this mission reacts to in the current region, with their
   * radius: every reach objective and declared script spot of the region (any status), the hidden cheese still lying, the
   * walk-onto links. For rat height shots at each zone's edge (`trigger_spots.js`).
   */
  private liveTriggers(): { region: string | null; zones: Array<{ kind: string; id: string; pos: Vec3Tuple; radius: number }> } | null {
    const run = this.run;
    if (!run) return null;
    const { host } = this.deps;
    const here = host.regionId() ?? null;
    const zones: Array<{ kind: string; id: string; pos: Vec3Tuple; radius: number }> = [];
    for (const n of run.def.objectives) {
      if (n.type !== 'reach' || (n.region ?? run.def.start.region) !== here) continue;
      const pos = host.anchor(n.anchor);
      if (pos) zones.push({ kind: 'reach', id: n.id, pos, radius: n.radius ?? DEFAULT_REACH_RADIUS });
    }
    for (const s of run.def.spots ?? []) {
      const pos = s.region === here && s.at && s.radius !== null ? host.anchor(s.at) : null;
      if (pos && s.radius !== null) zones.push({ kind: 'scripted', id: s.objective, pos, radius: s.radius });
    }
    for (const c of run.cheeseSpots) if (!run.cheeseFound.has(c.id)) zones.push({ kind: 'cheese', id: c.id, pos: c.pos, radius: CHEESE_PICKUP_RADIUS });
    for (const l of host.links()) if (run.def.regions.includes(l.to)) zones.push({ kind: 'link', id: l.via, pos: l.pos, radius: l.radius ?? LINK_ENTER });
    return { region: here, zones };
  }

  /** Debug and scripted control (`debug.mission(cmd, args)`). */
  command(cmd: string, args: Record<string, unknown> = {}): unknown {
    const run = this.run;
    switch (cmd) {
      case 'state':
        return this.facts();
      case 'triggers':
        return this.liveTriggers();
      case 'glints': // P6-006: each wedge still lying: its glint rule state and whether its sprite is drawn.
        return (run?.cheeseSpots ?? []).filter((c) => !run?.cheeseFound.has(c.id)).map((c) => ({ id: c.id, pos: c.pos, ...c.glint, drawn: c.visual?.getObjectByName('cheese_glint')?.visible === true }));
      case 'complete': // force an active objective done
        return run ? run.graph.forceComplete(String(args['id'] ?? run.graph.current()?.id ?? '')) : false;
      case 'fail':
        // P5-054 staging (flow checks, never the autopilot): `by` names the captor of a staged catch (its toast and catch cam).
        if (run && typeof args['by'] === 'string') run.captor = { by: args['by'], how: typeof args['how'] === 'string' ? args['how'] : 'catch' };
        this.fail(String(args['reason'] ?? 'debug'));
        return true;
      case 'markOptional':
        // P5-053 staging (UI shots, never the autopilot): marks the run's optional goal done as its mission code would.
        if (!run?.def.optional) return false;
        run.customDone.add(run.def.optional.id);
        return true;
      case 'restart':
        return this.restart().then(() => this.facts());
      case 'abandon':
        this.abandon();
        return true;
      case 'lines':
        return { shown: this.lineCheck.shown, violations: [...this.lineCheck.violations], instructions: run?.def.instructions ?? {}, pace: run ? [...run.pace.rows] : [], paceTable: run ? run.pace.table() : [], speakers: [...this.speakers.table, ...this.speakers.pending.map((p) => p.check)] };
      case 'overlap': {
        // Debug (P2-138): {specs: OverlapSpec[]} makes each listed objective complete only while its line is on screen; no
        // args returns what happened so far ({results}).
        const specs = args['specs'];
        if (Array.isArray(specs) && run) {
          this.overlap = new BeatOverlap(specs as OverlapSpec[], run.def.instructions ?? {});
          return true;
        }
        return { results: [...(this.overlap?.results ?? [])], held: run?.graph.heldIds() ?? [] };
      }
      case 'skipDialogue':
        this.deps.dialogue.skip();
        return true;
      case 'talkShot':
        // P4-084 read only: the talk two-shot (on, the framed speaker, the pose, every line framed, the pair's screen points).
        return this.talkShot ? { ...this.talkShot.info(), screens: this.talkShot.screens(), lookup: this.talkLookup } : null;
      case 'save':
        return this.deps.save.get();
      case 'resetSave':
        return this.deps.save.reset();
      case 'equip': {
        // Wardrobe stand-in: puts a cosmetic on a slot through the save (the runtime then shows it on the rat).
        const slot = String(args['slot'] ?? '');
        const id = args['id'];
        this.deps.save.update((d) => {
          const eq = d.cosmetics.equipped as Record<string, string>;
          if (typeof id === 'string') eq[slot] = id;
          else delete eq[slot];
        });
        return this.deps.save.get().cosmetics.equipped;
      }
      default:
        return undefined;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------

  private makeGraph(def: MissionDef, token: number): ObjectiveGraph {
    const graph = new ObjectiveGraph(def.objectives, (e) => this.onGraphEvent(token, e));
    graph.hold = (id) => this.overlap?.holds(id) ?? false;
    return graph;
  }

  private newRun(def: MissionDef): Run {
    const token = ++this.tokenSeq;
    // P4-050: the actors its script adds at run time are meshed in workers from now (cached for the page), long before any
    // load of their region waits for them.
    const late = Object.values(def.runtimeActors ?? {});
    if (late.length > 0) this.deps.host.prepareActors?.({ cats: late.flatMap((l) => l.cats ?? []), rivals: late.flatMap((l) => l.rivals ?? []) });
    const run: Run = {
      token,
      marketOff: new Map(),
      def,
      graph: this.makeGraph(def, token),
      tracker: new CheckpointTracker(def.checkpoints),
      elapsed: 0,
      detections: 0,
      caught: 0,
      retries: 0,
      lastFail: null,
      cheeseFound: new Set(),
      customDone: new Set(),
      played: new Set(),
      cutWait: new Set(),
      regionBound: [],
      cheeseSpots: [],
      glintClock: 0,
      glintNext: 0,
      links: new LinkTrigger([]),
      loading: false,
      script: null,
      actors: null,
      pace: new BeatPace(def.instructions ?? {}),
      paceOpening: false,
      buffAtStart: this.deps.save.get().buff !== null,
      ingredientsGiven: new Set(),
      kept: new Set(),
      failStreak: null,
      skipped: 0,
      optionalLocked: false,
    };
    return run;
  }

  private abandonRun(run: Run): void {
    this.talkShot?.reset();
    // A cutscene this run started goes with it (restart, abandon, a new mission).
    if (run.cutscene) this.deps.host.stopCutscene?.();
    run.cutscene = false;
    this.cast.clear();
    this.cast.forgetSpots();
    this.stopScript(run);
    this.clearBound(run);
    this.deps.dialogue.stop();
    run.token = -1; // late callbacks from this run are ignored
  }

  private variantFor(def: MissionDef): Record<string, string> {
    const design = this.deps.design?.(def.id)?.variant ?? {};
    return { ...design, ...(def.variant as Record<string, string> | undefined) };
  }

  private async loadAt(run: Run, region: string, anchor: string, quiet = false, face?: string, story = false): Promise<void> {
    this.deps.host.ensurePlaying();
    run.loading = true;
    try {
      const opts = { ...(quiet ? { quiet: true } : {}), ...(face ? { face } : {}), ...(story ? { story: true } : {}) };
      await this.deps.host.loadRegion(region, this.variantFor(run.def), anchor, Object.keys(opts).length > 0 ? opts : undefined);
    } finally {
      run.loading = false;
    }
  }

  /**
   * P6-039: a story cut (M50's rooftops to the den, not a connector): the fade and the loading screen, always shown with its tip,
   * cover the swap, the rat stands on `anchor` of `region` and the run goes on there. False when a load or a walk through a link is
   * already under way, or the run is not on.
   */
  private storyCut(run: Run, region: string, anchor: string, face?: string): boolean {
    if (this.run !== run || this.status !== 'running' || run.loading || this.travelling) return false;
    this.emit('story_cut', { to: region, anchor });
    void this.loadAt(run, region, anchor, false, face, true).then(() => {
      if (this.run !== run || this.status !== 'running') return;
      this.bindRegion(run);
      this.updateNeeded(run);
    });
    return true;
  }

  private onRegionLoaded(): void {
    // P4-074: a load (a region change, a checkpoint reload in the same region) builds a new scene: the cast stands again
    // on the next step.
    this.cast.clear();
    const run = this.run;
    if (!run || run.loading || this.status !== 'running') return;
    this.bindRegion(run);
    this.updateNeeded(run);
  }

  private clearBound(run: Run): void {
    for (const off of run.regionBound.splice(0)) off();
    run.shiroOff = null;
    run.marketOff.clear();
    for (const c of run.cheeseSpots) c.visual = null;
    run.cheeseSpots = [];
  }

  /** (Re)places everything that lives in the current region: talk spots, hidden cheese, walk-onto links. */
  private bindRegion(run: Run): void {
    const { host } = this.deps;
    this.clearBound(run);
    const here = host.regionId();
    for (const n of run.graph.active()) this.bindNode(run, n, here);
    for (const c of run.def.cheese) {
      if (c.region !== here || run.cheeseFound.has(c.id)) continue;
      const pos = typeof c.at === 'string' ? host.anchor(c.at) : c.at;
      if (!pos) continue;
      let visual: Object3D | null = null;
      let remove = (): void => undefined;
      const make = this.deps.cheeseVisual;
      if (make) {
        visual = make();
        visual.position.set(pos[0], pos[1] + 0.012, pos[2]);
        const off = host.addObject(visual);
        let gone = false;
        remove = () => {
          if (gone) return;
          gone = true;
          off();
        };
        run.regionBound.push(remove);
      }
      run.cheeseSpots.push({ id: c.id, pos, visual, remove, glint: newGlint() });
    }
    // P6-011: a raided region (`MissionDef.raid`): the raid is laid over it for this load, and a link it shuts (the den's
    // drain exit under the Kujo trap) is not walked.
    const raided = !!here && (run.def.raid ?? []).includes(here);
    if (raided && host.startRaid) {
      const off = host.startRaid();
      if (off) run.regionBound.push(off);
    }
    if (!!here && (run.def.morning ?? []).includes(here) && host.startMorning) {
      const off = host.startMorning();
      if (off) run.regionBound.push(off);
    }
    run.links.setLinks(host.links().filter((l) => run.def.regions.includes(l.to) && !(raided && raidLinkShut(here, l.via))));
    for (const id of run.def.muteInteractables ?? []) if (host.muteInteractable) run.regionBound.push(host.muteInteractable(id));
    if (run.def.holdCarry?.length && host.holdCarry) run.regionBound.push(host.holdCarry(run.def.holdCarry));
    if (run.def.gadget && host.lendGadget) run.regionBound.push(host.lendGadget(run.def.gadget));
    if (run.def.throwable && host.lendThrowable) run.regionBound.push(host.lendThrowable(run.def.throwable));
    const hunts = (run.def.shiro ?? []).filter((h) => h.region === here);
    if (hunts.length && host.huntShiro) run.regionBound.push(host.huntShiro(hunts, (run.def.ambushSpots ?? []).filter((sp) => sp.region === here)));
    // P4-028: actors of the region this mission takes out (M23 sweeps its own priest at another post: `def.actors`).
    for (const id of run.def.removeActors ?? []) host.removeActor?.(id);
  }

  /**
   * P5-022: the script's market cat cue (`MissionScriptHost.marketCat`): spawn (bound to the region load), the ambush trigger
   * on the bus, or out.
   */
  private marketCatOp(run: Run, op: MissionMarketCatOp): boolean {
    const { host } = this.deps;
    const id = op.id ?? 'market_cat';
    if (op.op === 'spawn') {
      if (!host.spawnMarketCat || !host.anchor(op.post)) return false;
      const off = host.spawnMarketCat({ id, post: op.post, ...(op.face ? { face: op.face } : {}), ...(op.yaw !== undefined ? { yaw: op.yaw } : {}), ...(op.lurk ? { lurk: op.lurk } : {}), ...(op.lurkYaw !== undefined ? { lurkYaw: op.lurkYaw } : {}) });
      run.marketOff.set(id, off);
      run.regionBound.push(off);
      return (host.marketCatInfo?.() ?? []).some((m) => m.id === id);
    }
    if (op.op === 'ambush') {
      this.deps.host.bus.emit('cat:ambush', { ...(op.id ? { id: op.id } : {}), by: 'mission' });
      return true;
    }
    if (op.op === 'turn') {
      const at = op.post ? host.anchor(op.post) : null;
      const f = op.face ? host.anchor(op.face) : null;
      const yaw = op.yaw ?? (at && f ? Math.atan2(f[0] - at[0], f[2] - at[2]) : 0);
      this.deps.host.bus.emit('cat:turn', { ...(op.id ? { id: op.id } : {}), post: at ? { at: [at[0], at[1], at[2]], yaw } : null, by: 'mission' });
      return true;
    }
    run.marketOff.get(id)?.();
    run.marketOff.delete(id);
    return true;
  }

  /** P5-023: the script's word to Ginko (`MissionScriptHost.ally`): spawn (bound to the region load), commands, order, out. */
  private allyOp(run: Run, op: MissionAllyOp): boolean {
    const { host } = this.deps;
    if (op.op === 'spawn') {
      if (!host.spawnAlly) return false;
      run.allyOff?.();
      const { op: _op, ...o } = op;
      const off = host.spawnAlly(o);
      if (!off) return false;
      run.allyOff = off;
      run.regionBound.push(off);
      return host.allyInfo?.() !== null;
    }
    if (op.op === 'commands') return host.allyAct?.({ commands: op.on }) ?? false;
    if (op.op === 'order') return host.allyAct?.({ order: op.order }) ?? false;
    run.allyOff?.();
    run.allyOff = null;
    return true;
  }

  /**
   * P4-028: the script's Shiro cue (`MissionScriptHost.shiro`): the white cat put at an anchor and held, the hunt started with
   * the mission's ambush spots of this region, or both taken out. Bound to the region load (`regionBound`).
   */
  private shiroOp(run: Run, op: MissionShiroOp): boolean {
    const { host } = this.deps;
    const here = host.regionId();
    if (op.op === 'appear') {
      const at = host.anchor(op.anchor);
      if (!at || !host.spawnCatWalker) return false;
      run.shiroOff?.();
      const off = host.spawnCatWalker({ id: 'shiro', look: 'shiro', at, yaw: op.yaw ?? 0, hold: true });
      run.shiroOff = off;
      run.regionBound.push(off);
      return true;
    }
    if (op.op === 'hunt') {
      if (!host.huntShiro) return false;
      const spots = (run.def.ambushSpots ?? []).filter((sp) => sp.region === here);
      const known = op.known ? host.anchor(op.known) : null;
      run.regionBound.push(host.huntShiro([{ region: here ?? '', state: op.state ?? 'stalk', ...(known ? { known } : {}) }], spots));
      return host.shiroInfo?.() != null;
    }
    if (op.op === 'drive') return host.driveCatWalker?.('shiro', op) ?? false;
    if (op.op === 'lure') {
      const at = host.anchor(op.anchor);
      return !!at && (host.shiroCue?.({ kind: 'lure', id: op.anchor, at, yaw: op.yaw ?? 0 }) ?? false);
    }
    if (op.op === 'swoop') return host.shiroCue?.({ kind: 'swoop', seconds: op.seconds, ...(op.crow ? { crow: op.crow } : {}) }) ?? false;
    if (op.op === 'hold') return host.shiroCue?.({ kind: 'hold' }) ?? false;
    run.shiroOff?.();
    run.shiroOff = null;
    return true;
  }

  private bindNode(run: Run, n: ObjectiveNode, here: string | undefined): void {
    if (n.region !== undefined && n.region !== here) return;
    if (n.type === 'talk') {
      if (n.auto || !n.anchor) return void this.playOnce(run, n.id, n.dialogue, () => run.graph.handle({ type: 'talk', dialogue: n.dialogue }));
      this.addTalkSpot(run, n);
    } else if (n.type === 'cutscene') {
      const done = (): void => void run.graph.handle({ type: 'cutscene', cutscene: n.cutscene });
      // P2-032: a cutscene file plays on the sequencer; the node completes when it ends or is skipped.
      // P2-035: a story line still on screen finishes first (story lines are never cut mid sentence): the start waits for it
      // (at most `CUT_WAIT_LINE` s), then binds the node again.
      if (!run.played.has(n.id) && this.deps.host.playCutscene && this.deps.dialogue.active && !run.cutWait.has(n.id)) {
        run.cutWait.add(n.id);
        const token = run.token;
        let waited = 0;
        const stop = this.deps.host.addSystem((dt: number) => {
          waited += dt;
          if (this.run !== run || run.token !== token || run.token < 0) return void stop();
          if (this.deps.dialogue.active && waited < CUT_WAIT_LINE) return;
          stop();
          if (run.graph.nodeStatus(n.id) === 'active') this.bindNode(run, n, this.deps.host.regionId());
        });
        return;
      }
      if (!run.played.has(n.id) && this.startCutscene(run, n.id, n.cutscene, done)) return;
      if (n.dialogue) this.playOnce(run, n.id, n.dialogue, done);
      else if (!run.played.has(n.id)) {
        run.played.add(n.id);
        // No dialogue: the cutscene is a short beat (the camera sequencer hooks `mission:event` cutscene_start later).
        this.emit('cutscene_start', { id: n.cutscene });
        const wait = n.seconds ?? 1;
        const stop = this.deps.host.addSystem(
          (() => {
            let t = 0;
            return (dt: number): void => {
              t += dt;
              if (t < wait) return;
              stop();
              if (run.token >= 0) done();
            };
          })(),
        );
      }
    }
  }

  private addTalkSpot(run: Run, n: TalkNode): void {
    const { host } = this.deps;
    const pos = n.anchor ? host.anchor(n.anchor) : null;
    if (!pos) return;
    const spot: Interactable = {
      id: `talk_${n.id}`,
      kind: 'generic',
      pos,
      radius: n.radius ?? DEFAULT_TALK_RADIUS,
      prompt: n.prompt ?? 'Talk',
      enabled: () => run.graph.nodeStatus(n.id) === 'active' && !this.deps.dialogue.active && !run.cutscene,
      use: () => {
        const done = (): void => void run.graph.handle({ type: 'talk', dialogue: n.dialogue });
        // P7-191: a talk staged as a cutscene (its shots say the talk's lines); the dialogue is the fallback with no sequencer.
        if (n.cutscene && this.startCutscene(run, `${n.id}:cut`, n.cutscene, done)) return;
        this.playOnce(run, `${n.id}:use`, n.dialogue, done, true);
      },
    };
    run.regionBound.push(host.addInteractable(spot));
  }

  /**
   * Plays cutscene `id` on the sequencer for the objective `key` (marked played) and calls `done` when it ends or is skipped;
   * false when there is no sequencer or the file does not play. While it plays `run.cutscene` holds (no talk two-shot, cast hidden).
   */
  private startCutscene(run: Run, key: string, id: string, done: () => void): boolean {
    const playing = this.deps.host.playCutscene?.(id) ?? null;
    if (!playing) return false;
    run.played.add(key);
    this.emit('cutscene_start', { id });
    const token = run.token;
    run.cutscene = true;
    // P4-070: a cutscene that fails (a region it stages could not load) counts as skipped: never a dead end.
    void playing.catch(() => ({ skipped: true })).then((r) => {
      run.cutscene = false;
      if (this.run !== run || run.token !== token || run.token < 0) return;
      this.emit('cutscene_end', { id, skipped: r.skipped });
      done();
    });
    return true;
  }

  /** Plays a dialogue and calls `then` when it ends (also when the dialogue id has no data, so a mission never hangs). */
  private playOnce(run: Run, key: string, dialogueId: string, then: () => void, again = false): void {
    if (!again && run.played.has(key)) return;
    run.played.add(key);
    const token = run.token;
    // A talk never cuts the sentence on screen: it starts at the end of that line (P2-116).
    void this.deps.dialogue.play(dialogueId, undefined, { atLineEnd: true }).then((played) => {
      if (!played) this.emit('dialogue_missing', { id: dialogueId });
      if (this.run?.token === token) then();
    });
  }

  private onGraphEvent(token: number, e: GraphEvent): void {
    const run = this.run;
    if (!run || run.token !== token) return;
    switch (e.type) {
      case 'objective_start': {
        // Before the event: a director that hears it may start the new beat's line in this same step (P2-129).
        run.pace.objectiveStart(e.id, run.elapsed, run.paceOpening);
        run.paceOpening = false;
        this.flushPace(run);
        this.emit('objective_start', { id: e.id });
        // While the region is still loading, bindRegion places the node afterwards.
        // P7-429: a step forced done in the same batch (a last part skip) is not bound: its talk or cutscene never starts.
        if (this.status === 'running' && !run.loading && run.graph.nodeStatus(e.id) === 'active') {
          const n = run.graph.node(e.id);
          if (n) this.bindNode(run, n, this.deps.host.regionId());
          this.updateNeeded(run);
        }
        break;
      }
      case 'objective_progress':
        this.emit('objective_progress', { id: e.id, have: e.have, need: e.need });
        break;
      case 'objective_complete':
        this.emit('objective_complete', { id: e.id });
        this.checkAutoCheckpoints(run);
        // P4-070: only the finale cutscene is left: the mission is won, so it is saved now, before the finale's transitions.
        if (this.status === 'running' && wonBeforeFinale(run.graph)) this.commitWin(run, 'finale');
        break;
      case 'complete':
        this.finish(run, 'complete');
        break;
      case 'fail':
        this.emit('fail', { reason: e.reason });
        // P2-113: back to the last checkpoint through the caught flow, never the results screen.
        this.retryRun(run, e.reason);
        break;
    }
  }

  private startScript(run: Run, fresh: boolean): void {
    this.stopScript(run);
    if (run.def.actors?.length && this.deps.host.spawnActors) run.actors = this.deps.host.spawnActors(run.def.actors);
    const make = run.def.script;
    if (!make) return;
    const { host } = this.deps;
    run.script = make({
      bus: host.bus,
      dialogue: this.deps.dialogue,
      fresh,
      feet: () => host.playerFeet(),
      anchor: (name) => host.anchor(name),
      placePlayer: (a) => host.placePlayer?.(a) ?? false,
      checkpointAnchor: () => run.tracker.latest()?.def.anchor ?? run.def.start.anchor,
      current: () => run.graph.current()?.id ?? null,
      goalGap: () => this.goalGap(run),
      elapsed: () => run.elapsed,
      timerLeft: (id) => run.graph.timerLeft(id),
      // P7-204: a script's own events carry `script: true`. Many scripts raise a `retry` of their own on a restart (the
      // "Not this time" line): it must never read as the runtime's fail (`streak`, `skipOffered`) or count as a second catch.
      emit: (type, data = {}) => this.emit(type, { ...data, script: true }),
      region: () => host.regionId(),
      done: () => run.graph.done(),
      complete: (id) => void run.graph.forceComplete(id),
      spawnActors: (list) => host.spawnActors?.(list) ?? (() => undefined),
      addProps: (specs) => host.addProps?.(specs) ?? (() => undefined),
      carryProp: (spec) => host.carryProp?.(spec) ?? (() => undefined),
      carrying: () => host.carrying?.() ?? null,
      takeProp: (id) => host.takeProp?.(id) ?? false,
      stowProp: (id) => host.stowProp?.(id) ?? false,
      addObject: (o) => host.addObject(o),
      addInteractable: (i) => host.addInteractable(i),
      addGnawable: (g) => host.addGnawable?.(g) ?? (() => undefined),
      spawnGas: (spec) => host.spawnGas?.(spec) ?? (() => undefined),
      addColliders: (descs, tag) => host.addColliders?.(descs, tag) ?? (() => undefined),
      guards: () => host.guardInfo?.() ?? [],
      tipGuard: (id, spots, maxSeconds) => host.tipGuard?.(id, spots, maxSeconds) ?? false,
      actGuard: (id, act) => host.actGuard?.(id, act) ?? false,
      seatGuard: (id, seat) => host.seatGuard?.(id, seat) ?? false,
      routeGuard: (id, route, mode) => host.routeGuard?.(id, route, mode) ?? false,
      stageRegion: (args) => host.stageRegion?.(args),
      storyCut: (region, anchor, face) => this.storyCut(run, region, anchor, face),
      secretCode: (key) => this.secretCode(key),
      openCooking: (dish, opts) => host.openCooking?.(dish, opts) ?? false,
      spawnCats: (list) => host.spawnCats?.(list) ?? (() => undefined),
      cats: () => host.catInfo?.() ?? [],
      spawnEscort: (spec) => host.spawnEscort?.(spec) ?? (() => undefined),
      escort: () => host.escortInfo?.() ?? null,
      spawnPups: (spec) => host.spawnPups?.(spec) ?? (() => undefined),
      pups: () => host.pupCounts?.() ?? null,
      spawnPrisoners: (spec) => host.spawnPrisoners?.(spec) ?? (() => undefined),
      prisoners: () => host.prisonerCounts?.() ?? null,
      runPrisoner: (id, path, speed, endYaw) => host.runPrisoner?.(id, path, speed, endYaw) ?? false,
      sneaking: () => host.sneaking?.() ?? false,
      spawnKitten: (spec) => host.spawnKitten?.(spec) ?? (() => undefined),
      kitten: () => host.kittenInfo?.() ?? null,
      kittenAct: (op) => host.kittenAct?.(op) ?? false,
      shiro: (op) => this.shiroOp(run, op),
      marketCat: (op) => this.marketCatOp(run, op),
      ally: (op) => this.allyOp(run, op),
      allyInfo: () => host.allyInfo?.() ?? null,
      marketCats: () => host.marketCatInfo?.() ?? [],
      shiroInfo: () => host.shiroInfo?.() ?? null,
      spawnCrowd: (count, seed) => host.spawnCrowd?.(count, seed) ?? (() => undefined),
      crowd: () => host.crowdPositions?.() ?? [],
      lendThrowable: (id) => {
        if (host.lendThrowable) run.regionBound.push(host.lendThrowable(id));
      },
      spawnRivals: (list) => host.spawnRivals?.(list) ?? (() => undefined),
      rivals: () => host.rivalInfo?.() ?? [],
      callOffRivals: (ids) => host.callOffRivals?.(ids),
      rivalCarry: (id, carry) => host.rivalCarry?.(id, carry),
      holdRival: (id, sec) => host.holdRival?.(id, sec),
      crowTeach: (o) => host.crowTeach?.(o) ?? false,
      crowsCalm: (secs) => host.crowsCalm?.(secs),
      cameraHint: (h) => host.cameraHint?.(h),
      markCover: (spots, secs) => {
        run.cover = spots.length > 0 && secs > 0 ? { spots: spots.map((p) => [...p] as Vec3Tuple), until: run.elapsed + secs } : null;
      },
      setWater: (zone) => host.setWater?.(zone),
      removeWater: (id) => host.removeWater?.(id),
      setMarker: (pos) => {
        run.markerOverride = pos;
      },
      hideMarker: (on) => {
        const id = run.graph.current()?.id;
        run.markerOff = on && id ? id : null;
      },
      setHint: (text) => {
        const id = run.graph.current()?.id;
        run.hintOverride = text && id ? { id, text } : null;
      },
      keep: (key) => void run.kept.add(key),
      kept: (key) => run.kept.has(key),
    });
  }

  /**
   * P4-030: a four digit secret of this save by name (`SaveData.codes`: M26's evidence room code on Mori's page, which M35's
   * door takes): drawn from the game's random stream the first time it is asked for and kept in the save from then on.
   */
  secretCode(key: string): string {
    const have = this.deps.save.get().codes[key];
    if (have) return have;
    const code = String(1000 + Math.floor(gameRandom() * 9000));
    this.deps.save.update((s) => {
      s.codes[key] ??= code;
    });
    return this.deps.save.get().codes[key] ?? code;
  }

  /** Meters from the rat to the current reach objective's spot (horizontal past its radius plus height past 0.3 m), or null. */
  private goalGap(run: Run): number | null {
    const n = run.graph.current();
    // A forced overlap holds the rat at a goal it reached (P2-138): no closing in to predict. From the objective's first
    // instruction on, the rat is known to wait there, so its story lines are not skipped as "about to be done" (P2-145).
    if (n && (run.graph.heldIds().includes(n.id) || this.overlap?.waitsAt(n.id))) return null;
    const { host } = this.deps;
    if (!n || n.type !== 'reach' || (n.region !== undefined && n.region !== host.regionId())) return null;
    const pos = host.anchor(n.anchor);
    const feet = host.playerFeet();
    if (!pos || !feet) return null;
    const flat = Math.max(0, Math.hypot(feet[0] - pos[0], feet[2] - pos[2]) - (n.radius ?? DEFAULT_REACH_RADIUS));
    return flat + Math.max(0, Math.abs(feet[1] - pos[1]) - 0.3);
  }

  private stopScript(run: Run): void {
    run.cover = null;
    run.markerOverride = null;
    run.markerOff = null;
    run.hintOverride = null;
    run.actors?.();
    run.actors = null;
    run.script?.dispose();
    run.script = null;
  }

  private checkAutoCheckpoints(run: Run): void {
    const done = new Set(run.graph.done());
    for (const def of run.tracker.autoReached(done)) this.saveCheckpoint(run, def);
  }

  private saveCheckpoint(run: Run, def: CheckpointDef): void {
    const state: CheckpointState = { graph: run.graph.snapshot(), elapsed: run.elapsed, detections: run.detections, cheese: [...run.cheeseFound] };
    if (!run.tracker.save(def, state)) return;
    // P7-171: a new checkpoint reached ends the fail streak.
    run.failStreak = null;
    // P4-070: the checkpoint goes into the save at once (Continue after a reload or a crash starts the mission there).
    const n = run.def.checkpoints.findIndex((c) => c.id === def.id) + 1;
    if (n > 0) this.deps.save.update((s) => void (s.resume = { mission: run.def.id, checkpoint: n }));
    // P4-057: the HUD's toast says which one (n of total).
    this.emit('checkpoint', { id: def.id, region: def.region, n, total: run.def.checkpoints.length, source: 'mission', ...(def.markAfter ? { markAfter: def.markAfter } : {}) });
  }

  /**
   * P4-070: builds the won run's results and writes them to the save once (the first completion's rewards, bests, cheese,
   * the used buff, `resume` cleared). Called when only the finale cutscene is left (`why: 'finale'`) or at the end.
   */
  private commitWin(run: Run, why: 'finale' | 'end'): MissionResults {
    if (run.committed) return run.committed;
    const results = this.buildRunResults(run, 'complete');
    // The finale left is part of the win: the objectives read all done.
    results.objectives = { done: results.objectives.total, total: results.objectives.total };
    const design = this.deps.design?.(run.def.id);
    const before = this.deps.save.get().missions[run.def.id];
    const reward = design?.reward ?? run.def.reward;
    const applied = applyRun(this.deps.save.get(), {
      missionId: run.def.id,
      timeSec: results.timeSec,
      detections: run.detections + run.caught,
      grade: results.grade,
      cheeseFound: [...run.cheeseFound],
      optionalDone: results.optional?.done ? [results.optional.id] : [],
      reward,
      pickupValue: CHEESE_PICKUP_VALUE,
      buffUsed: run.buffAtStart,
      ingredients: (run.def.ingredients ?? []).filter((i) => i.on === 'complete').map((i) => i.id),
    });
    this.deps.save.update((s) => {
      Object.assign(s, applied.save);
      s.resume = null;
    });
    results.cheeseGained = applied.gained;
    results.unlocked = applied.rewards.unlocked.map(unlockName);
    results.rankUp = applied.rewards.rankUp ? rankName(applied.rewards.rankUp) : null;
    results.unlockedIds = [...applied.rewards.unlocked];
    results.rankLine = applied.rewards.rankUp ? rankLine(applied.rewards.rankUp) : null;
    results.newBest = before?.bestTimeSec == null || results.timeSec < before.bestTimeSec;
    run.committed = results;
    this.emit('saved', { id: run.def.id, why, cheese: this.deps.save.get().cheese });
    return results;
  }

  private buildRunResults(run: Run, outcome: 'complete' | 'failed'): MissionResults {
    const counts = run.graph.counts();
    const results = buildResults({
      missionId: run.def.id,
      title: run.def.title,
      outcome,
      // Each catch counts as a detection for the grade (P2-113).
      stats: { timeSec: run.elapsed, detections: run.detections + run.caught, customDone: [...run.customDone] },
      timesCaught: run.caught,
      cheeseFound: [...run.cheeseFound],
      cheeseTotal: run.def.cheese.length,
      pickupValue: CHEESE_PICKUP_VALUE,
      ...(run.def.optional ? { optional: run.def.optional } : {}),
      objectives: counts,
      ...(run.failReason !== undefined ? { failReason: run.failReason } : {}),
      skipped: run.skipped,
      optionalLocked: run.optionalLocked,
    });
    return results;
  }

  private finish(run: Run, outcome: 'complete' | 'failed'): void {
    this.talkShot?.release();
    run.pace.objectiveEnd(run.elapsed);
    this.flushPace(run);
    this.status = outcome;
    this.stopScript(run);
    this.deps.dialogue.stop();
    this.clearBound(run);
    // P4-070: a won run is in the save before its results show (often already since its finale started).
    const results = outcome === 'complete' ? this.commitWin(run, 'end') : this.buildRunResults(run, 'failed');
    this.results = results;
    this.emit(outcome === 'complete' ? 'complete' : 'failed', { id: run.def.id, grade: results.grade });
    this.deps.host.bus.emit('mission:results', results);
  }

  /** P2-017: a delivered carry item that the def lists as a delivery ingredient goes to the pantry (once per mission). */
  private deliverIngredient(item: string): void {
    const run = this.run;
    if (!run || this.status !== 'running') return;
    const ids = (run.def.ingredients ?? []).filter((i) => i.on === 'deliver' && (i.item ?? i.id) === item && !run.ingredientsGiven.has(i.id)).map((i) => i.id);
    if (ids.length === 0) return;
    for (const id of ids) run.ingredientsGiven.add(id);
    this.deps.save.update((s) => addIngredients(s, ids));
    this.deps.host.bus.emit('kitchen:ingredients', { ids, source: run.def.id });
    this.emit('ingredients_stored', { ids });
  }

  /** Mission events from elsewhere: region checkpoint zones, detections from the AI. Our own events carry `source: 'mission'`. */
  private onMissionEvent(e: { type: string; data?: unknown }): void {
    const run = this.run;
    if (!run || this.status !== 'running') return;
    // P6-036: a cast rat an event takes off the stage and brings back (M49's Tetsu while the tail hold's body is on the line).
    this.cast.event(e.type);
    const data = (e.data ?? {}) as { id?: string; source?: string; by?: unknown; how?: unknown };
    if (data.source === 'mission') return;
    // P5-054: who caught the rat, before the fail below (and a def's own `capsule_seen` fail) starts the caught flow.
    if ((e.type === 'caught' || e.type === 'capsule_seen') && typeof data.by === 'string') run.captor = { by: data.by, how: typeof data.how === 'string' ? data.how : null };
    if (e.type === 'detected') run.lastDetectedBy = typeof data.by === 'string' ? data.by : null;
    if (e.type === 'checkpoint' && typeof data.id === 'string') {
      const def = run.tracker.forZone(data.id);
      if (def) this.saveCheckpoint(run, def);
    } else if (e.type === 'detected') run.detections++;
    else if (e.type === 'caught') run.graph.failMission('caught'); // a guard stomped or grabbed the rat
    else if (e.type === 'ally_hurt') run.graph.failMission(ALLY_HURT); // P5-023: Ginko caught, or her last pip gone
    const api: MissionApi = {
      complete: (id) => void run.graph.forceComplete(id),
      fail: (reason) => run.graph.failMission(reason),
      markOptional: (id) => void run.customDone.add(id),
      playDialogue: (id) => void this.deps.dialogue.play(id),
    };
    run.def.onEvent?.(e, api);
  }

  /** The dialogue and line index shown last (a new run of a dialogue starts when the id changes or the index does not grow). */
  private lastLine: { dialogue: string | null; index: number } = { dialogue: null, index: -1 };

  /**
   * A dialogue line showed (P2-116). Logged as a violation: an instruction line shown outside its objectives, or the first
   * line of a listed dialogue shown outside the objectives during which it may start. Flavour lines of a dialogue that
   * started in time may finish under a later objective.
   */
  private onLine(dialogue: string | null, text: string, lineId: string | null, index: number, seconds: number, answers = false): void {
    const run = this.run;
    const prev = this.lastLine;
    this.lastLine = { dialogue, index };
    this.lineSeq++;
    this.overlap?.line(lineId, this.dialogueClock, seconds);
    if (!run || this.status !== 'running' || dialogue === null) return;
    run.pace.line(lineId, run.elapsed, seconds, run.graph.current()?.id ?? null, answers);
    this.flushPace(run);
    const span = run.def.lines?.[dialogue];
    const instr = lineId ? run.def.instructions?.[lineId] : undefined;
    this.checkCut(run, dialogue, lineId, text, seconds, span !== undefined && !instr && !run.def.staleLines?.includes(dialogue));
    if (!span && !instr) return;
    this.lineCheck.shown++;
    const cur = run.graph.current()?.id ?? null;
    const starts = prev.dialogue !== dialogue || index <= prev.index;
    const rule = instr ?? (starts ? span : undefined);
    if (!rule || (cur !== null && rule.includes(cur))) return;
    if (this.lineCheck.violations.length < 20) this.lineCheck.violations.push(`${run.elapsed.toFixed(1)} s ${dialogue}${lineId ? ` ${lineId}` : ''} "${text}" during ${cur ?? 'no objective'}`);
  }

  /**
   * P2-129: no story line of the mission is cut mid sentence. A line of a listed dialogue that is not an instruction must
   * stay up its read time before any next line shows (an instruction may end early: its objective is over).
   */
  private checkCut(run: Run, dialogue: string, lineId: string | null, text: string, seconds: number, story: boolean): void {
    const last = this.lastStory;
    const now = this.dialogueClock;
    if (last && last.token === run.token && now - last.at < last.seconds - 0.05 && this.lineCheck.violations.length < 20) {
      this.lineCheck.violations.push(`${run.elapsed.toFixed(1)} s cut: ${last.dialogue}${last.line ? ` ${last.line}` : ''} "${last.text}" up ${(now - last.at).toFixed(2)} s of ${last.seconds.toFixed(2)} s, replaced by ${dialogue}${lineId ? ` ${lineId}` : ''}`);
    }
    this.lastStory = story ? { dialogue, line: lineId, text, at: now, seconds, token: run.token } : null;
  }

  /** A voiced line must stay up its voice length (not the text estimate): the cut check uses that time. */
  private onVoiceSeconds(dialogue: string | null, lineId: string | null, seconds: number): void {
    const last = this.lastStory;
    if (last && last.dialogue === dialogue && last.line === lineId) last.seconds = seconds;
  }

  /**
   * P4-074: a line spoken in the world needs its speaker near (`judgeSpeaker`): the player, a marked off screen voice, a
   * bark or a painted still pass at once; any other speaker is looked for until `SPEAKER_GRACE` s into the line (a script
   * places its actors on the step after a region load). An absent speaker is a line violation (verify --mission fails).
   */
  private onSpeaker(dialogue: string | null, line: string | null, speaker: string, offscreen: unknown, seconds: number, away?: unknown): void {
    const run = this.run;
    const near = this.deps.host.speakerNear;
    if (!run || this.status !== 'running' || dialogue === null || !near) return;
    const players = [PLAYER_RAT, playAsOf(run.def, this.deps.design?.(run.def.id))];
    const check: SpeakerCheck = { line, dialogue, speaker, verdict: 'absent', dist: null };
    const first = judgeSpeaker({ speaker, dialogue, offscreen, players, still: this.deps.host.cutsceneStill?.() === true, hit: () => null });
    if (first.verdict !== 'absent') return this.pushSpeaker({ ...check, ...first });
    this.speakers.pending.push({ check, until: this.dialogueClock + Math.min(Math.max(seconds, 0.3), SPEAKER_GRACE), range: SPEAKER_RANGE, away });
    this.stepSpeakers(run);
  }

  /** P4-084: the talk objective now current and its dialogue, or null. */
  private talkNow(): string | null {
    const run = this.run;
    if (!run || this.status !== 'running' || run.loading || run.cutscene) return null;
    const cur = run.graph.current();
    return cur && cur.type === 'talk' ? cur.dialogue : null;
  }

  /** P4-084: a line of the current talk objective: the two-shot frames Haru and its speaker. */
  private onTalkLine(dialogue: string | null, line: string | null, speaker: string, offscreen: unknown): void {
    const run = this.run;
    if (!this.talkShot || !run) return;
    const talk = dialogue !== null && this.talkNow() === dialogue;
    const cur = run.graph.current();
    const frame = cur?.type === 'talk' ? (cur.frame ?? null) : null;
    const lens = cur?.type === 'talk' ? (cur.lens ?? null) : null;
    this.talkShot.onLine({ talk, speaker, offscreen, line, players: [PLAYER_RAT, playAsOf(run.def, this.deps.design?.(run.def.id))], ...(frame ? { frame } : {}), ...(lens ? { lens } : {}) });
  }

  private pushSpeaker(c: SpeakerCheck): void {
    if (this.speakers.table.length < 400) this.speakers.table.push(c);
  }

  /** Resolves the waiting speaker checks: near as soon as the speaker is within range, absent once the grace is over. */
  private stepSpeakers(run: Run): void {
    const pending = this.speakers.pending;
    if (pending.length === 0) return;
    const near = this.deps.host.speakerNear;
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i] as { check: SpeakerCheck; until: number; range: number; away?: unknown };
      // A region load in between: the actors come on the step after it, so the grace starts again.
      if (run.loading) {
        p.until = Math.max(p.until, this.dialogueClock + SPEAKER_GRACE);
        continue;
      }
      const hit = near?.(p.check.speaker) ?? null;
      if (hit !== null && (p.check.dist === null || hit.dist < p.check.dist)) p.check.dist = hit.dist;
      const ok = hit !== null && hit.dist <= hit.range;
      if (hit) p.range = hit.range;
      if (!ok && this.dialogueClock < p.until) continue;
      pending.splice(i, 1);
      // P4-086: a line marked `away` (a brief the rat walked out of) is that off screen voice once its speaker is not near.
      // P4-089: only when the cast stage stood the speaker this run and the rat has left that spot (another region, or more
      // than the speaker range from it); a speaker missing from the start stays an absent speaker.
      const left = p.away !== undefined && leftSpot(this.cast.lastSpot(p.check.speaker), this.deps.host.regionId(), this.deps.host.playerFeet(), SPEAKER_RANGE);
      p.check.verdict = settleSpeaker(ok, p.away, left);
      this.pushSpeaker(p.check);
      if (p.check.verdict === 'absent' && this.lineCheck.violations.length < 20) {
        const where = p.check.dist === null ? 'not in the scene' : `nearest ${p.check.dist.toFixed(1)} m away (limit ${p.range} m)`;
        this.lineCheck.violations.push(`${run.elapsed.toFixed(1)} s absent speaker: ${p.check.speaker} speaks ${p.check.dialogue}${p.check.line ? ` ${p.check.line}` : ''} but is ${where} (mark the line offscreen or place the speaker)`);
      }
    }
  }

  /** Pace violations (P2-129) join the line violations: a verify mission run fails on any. */
  private flushPace(run: Run): void {
    for (const v of run.pace.violations.splice(0)) if (this.lineCheck.violations.length < 20) this.lineCheck.violations.push(`${run.elapsed.toFixed(1)} s pace: ${v}`);
  }

  private step(dt: number): void {
    this.stepRun(dt);
    const run = this.run;
    this.talkShot?.step(this.talkNow() !== null, dt);
    if (run && this.status === 'running') {
      // P7-293: a mission talk (a line on screen) owns the cast's heads: their idle head life fades out, the breath stays.
      this.cast.step(dt, { current: run.graph.current()?.id ?? null, hidden: run.cutscene === true, loading: run.loading, shot: this.talkNow() !== null });
      this.stepSpeakers(run);
    }
    if (run && this.status === 'running' && !run.loading) {
      this.releaseOverlap(run);
      this.endStaleInstruction(run);
    }
  }

  /** Debug (P2-138): completes a held objective once its line is far enough along. */
  private releaseOverlap(run: Run): void {
    const held = run.graph.heldIds();
    if (!this.overlap || held.length === 0) return;
    if (this.overlap.step(this.dialogueClock, held).length) run.graph.releaseHeld();
  }

  /**
   * An instruction line on screen whose objective is over (P2-116): it is ended at once with a short fade; it is logged as
   * a violation (`debug.mission('lines')`) if it is still up STALE_INSTRUCTION_MAX_SEC after. Story and flavour lines are
   * never ended here: they finish at their line end.
   */
  private endStaleInstruction(run: Run): void {
    const d = this.deps.dialogue;
    const lineId = d.active ? (d.currentLineId ?? null) : null;
    const rule = lineId ? run.def.instructions?.[lineId] : undefined;
    const cur = run.graph.current()?.id ?? null;
    if (!lineId || !rule || (cur !== null && rule.includes(cur))) {
      this.stale = null;
      return;
    }
    const key = `${d.currentId ?? ''}:${lineId}:${this.lineSeq}`;
    if (!this.stale || this.stale.key !== key) {
      this.stale = { key, since: run.elapsed, reported: false };
      d.endLine?.();
      return;
    }
    const up = run.elapsed - this.stale.since;
    if (!this.stale.reported && up > STALE_INSTRUCTION_MAX_SEC) {
      this.stale.reported = true;
      if (this.lineCheck.violations.length < 20) this.lineCheck.violations.push(`${run.elapsed.toFixed(1)} s ${d.currentId ?? ''} ${lineId} still up ${up.toFixed(2)} s after its objective ended (now ${cur ?? 'no objective'})`);
    }
  }

  private stepRun(dt: number): void {
    const run = this.run;
    this.deps.dialogue.tick(dt);
    this.dialogueClock += dt;
    if (!run || this.status !== 'running' || run.loading) return;
    run.elapsed += dt;
    run.graph.tick(dt);
    if (this.status !== 'running') return;
    run.script?.step(dt);
    if (this.status !== 'running' || this.travelling) return;
    const feet = this.deps.host.playerFeet();
    if (!feet) return;
    const here = this.deps.host.regionId();
    for (const n of run.graph.active()) {
      if (n.type !== 'reach' || (n.region !== undefined && n.region !== here)) continue;
      const pos = this.deps.host.anchor(n.anchor);
      if (pos && withinAnchor(feet, pos, n.radius ?? DEFAULT_REACH_RADIUS)) {
        run.graph.handle({ type: 'reach', anchor: n.anchor, ...(here ? { region: here } : {}) });
        if (this.status !== 'running') return;
      }
    }
    for (const id of cheeseInReach(run.cheeseSpots, run.cheeseFound, feet)) this.collectCheese(run, id);
    for (const c of run.cheeseSpots) if (c.visual && !run.cheeseFound.has(c.id)) c.visual.rotation.y += dt * 1.6;
    this.stepGlints(run, feet, dt);
    const gate = run.def.travelGate;
    const link = run.links.update(feet, gate ? (l) => gate(l, { done: run.graph.done(), active: run.graph.active().map((n) => n.id), carrying: this.deps.host.carrying?.() ?? null, escort: this.deps.host.escortInfo?.() ?? null, pups: this.deps.host.pupCounts?.() ?? null, prisoners: this.deps.host.prisonerCounts?.() ?? null }) : undefined);
    if (link) {
      this.travelling = true;
      this.emit('travel', { via: link.via, to: link.to });
      void this.deps.host
        .travel(link.via, link.to, run.def.connectorTrip)
        .catch(() => null)
        .finally(() => {
          this.travelling = false;
        });
    }
  }

  /** P6-006: the hidden cheese glints: render only, read by nothing else (`debug.mission('glints')` is the probe). */
  private stepGlints(run: Run, feet: Vec3Tuple, dt: number): void {
    const { cheeseGlint: show, host } = this.deps;
    const lineClear = host.lineClear;
    if (!show || !lineClear) return;
    run.glintClock += dt;
    const check = run.glintClock >= run.glintNext;
    if (check) run.glintNext = run.glintClock + GLINT.checkEvery;
    for (const c of run.cheeseSpots) {
      if (!c.visual || run.cheeseFound.has(c.id)) continue;
      stepGlint(c.glint, feet, c.pos, dt, check, lineClear);
      show(c.visual, c.glint.amount, run.glintClock);
    }
  }

  private collectCheese(run: Run, id: string): void {
    run.cheeseFound.add(id);
    const spot = run.cheeseSpots.find((c) => c.id === id);
    spot?.remove();
    // P7-086 (in P5-055): the cheese's own pickup sound, and where it lay for the sparkle.
    this.deps.host.bus.emit('sfx:play', { id: 'sfx_cheese_pickup', pos: spot?.pos ?? [0, 0, 0], gain: 0.7 });
    this.deps.host.bus.emit('cheese:collect', { id, found: run.cheeseFound.size, total: run.def.cheese.length, ...(spot ? { pos: [...spot.pos] as Vec3Tuple } : {}) });
    this.emit('cheese', { id, found: run.cheeseFound.size });
  }

  /** The current region plus the regions of the objectives that are active or next: everything else resident is dropped, the rest preloaded. */
  private updateNeeded(run: Run): void {
    const { host } = this.deps;
    const here = host.regionId();
    const want = new Set<string>();
    for (const n of run.graph.nodes) {
      const st = run.graph.nodeStatus(n.id);
      const ready = st === 'active' || (st === 'locked' && (n.after ?? []).every((a) => run.graph.nodeStatus(a) === 'done' || run.graph.nodeStatus(a) === 'active'));
      if (ready && n.region) want.add(n.region);
    }
    if (here) want.add(here);
    host.setNeeded([...want]);
    for (const id of want) if (id !== here) void host.preload(id).catch(() => undefined);
  }

  private emit(type: string, data: Record<string, unknown>): void {
    this.deps.host.bus.emit('mission:event', { type, data: { ...data, source: 'mission', mission: this.run?.def.id } });
  }
}
