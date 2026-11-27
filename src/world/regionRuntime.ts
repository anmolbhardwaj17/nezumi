import { watchScanDebug } from '../actors/ai/watchScan';
import { liveGeometryCount, liveGeometrySummary, setCaptureStacks, setSuppressDispose } from '../debug/geometryRegistry';
import { poseSlices, POSE_SLICE } from './poseSlices';
import { textureMemory } from '../debug/textureMemory';
import { CUT_AHEAD, cutAheadAddMB, cutAheadBaseMB, cutAheadPick, lowMemoryDevice, type CutAheadMode, type CutAheadRecord } from './cutAhead';
import { diffSummary, gpuTextureSummary, reuploadLog, setReuploadContext, setTextureStacks, wasDisposed } from '../debug/textureRegistry';
import { AI_TRACE } from '../actors/ai/aiTrace';
import { nearestSpeaker, speakerIdsOf } from '../narrative/speakers';
import { activeMoveValues, movePresetEdited, movePresetName, setMovePreset, setMoveValue } from '../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET, MOVE_PRESET_NAMES } from '../actors/player/movePresets';
import { SlideMeter } from '../actors/rat/locomotion';
import { isGallop } from '../actors/rat/gaitProbe';
import { RatModel } from '../actors/rat/ratModel';
import { ratShapeStats } from '../actors/rat/ratShape';
import { MoveRecorder, type MoveSample } from '../debug/moveMetrics';
import * as THREE from 'three';
import { idleProbeRows } from '../debug/idleProbe';
import { PlayerSystem, type PlayerSnapshot } from '../actors/player/player';
import { LANDING, MOVE } from '../actors/player/moveTuning';
import { CAMERA, poleCamDebug, rimDebug, tipOutDebug, wallCamDebug, type CameraShot } from '../actors/player/cameraRig';
import { glanceDebug } from '../actors/rat/lookGlance';
import { idleCadenceDebug, idleDebug } from '../actors/rat/idleMotion';
import { PEEK, peekDebug } from '../actors/player/hidePeek';
import { settings, type CameraSettings } from '../core/settings';
import { COSMETIC_MAKERS, isFacePreset, RAT_STATES, SOCKET_NAMES, type CosmeticId, type RatState, type SocketName } from '../actors/rat';
import type { FacePreset } from '../actors/rat/face/presets';
import { isRatVariantId, resolveRatParams, type RatVariantId } from '../actors/rat/params';
import { ratShapeAhead } from '../actors/rat/ratShapeAhead';
import { loadoutFor } from '../meta/loadout';
import type { SaveStore } from '../meta/save';
import { NO_BUFF, type BuffEffects } from '../meta/kitchen';
import { STAMINA } from '../systems/stamina';
import { damageHealth, HEALTH, healthMaxFor, newHealth, refillHealth as fillHealth, setHealthMax, setHealthRegen, stepHealth, type DamageResult, type HealthState } from '../systems/health';
import { CatDistract } from '../systems/catDistract';
import type { Interactable } from '../systems/interact';
import type { Gnawable } from '../systems/gnaw';
import { gnawPrompt } from '../systems/gnawSets';
import { EventBus, ScopedBus, type Vec3Tuple } from '../core/events';
import type { Game } from '../core/game';
import type { InputManager } from '../core/input';
import { boxFromBounds, type ColliderDesc } from '../physics/colliders';
import { ColliderDebugDraw } from '../physics/debugDraw';
import { RAT_BODY } from '../physics/ratController';
import { PhysicsWorld } from '../physics/world';
import { PropWorld, type PropSpec } from '../systems/props';
import { squeezeBlocker, type SqueezeBlockBox } from '../systems/squeeze';
import { GuardSystem } from '../actors/ai/guards';
import { findCarrierLights, showCarrierLights } from '../actors/ai/carrierLights';
import { CatSystem, type CatInfo, type CatPlayerView, type CatSpawn } from '../actors/cat/cat';
import { CatNav, type CatBarrier } from './nav/catNav';
import { CutsceneCats } from './cutsceneCat';
import { catAnatomyCommand, marketCatDebug, shiroDebug, shiroHuntDebug } from '../actors/cat/catDebug';
import type { MarketCatInfo } from '../actors/cat/marketCat';
import { ShiroMemory, type AmbushSpot, type ShiroState } from '../actors/cat/shiroBrain';
import type { ShiroCue, ShiroInfo, ShiroRatView } from '../actors/cat/shiro';
import { CrowSystem, type CrowInfo } from '../actors/crow/crows';
import type { KarasuIdleKind } from '../actors/crow/crowPose';
import { crowDebug } from '../actors/crow/crowDebug';
import type { CrowEvent } from '../actors/crow/crowBrain';
import { CROW } from '../actors/crow/tuning';
import { CrowdSystem, type CrowdSpec } from '../actors/crowd/crowd';
import { TailTracker, type TailInfo } from '../actors/ai/tailTracker';
import { EscortSystem, type EscortInfo, type EscortPayload, type EscortSpec, type EscortView } from '../actors/ai/escort';
import { lensHideDebug, PupEscortSystem, type PupSquadSpec } from '../actors/pup/pupEscort';
import { PrisonerEscortSystem } from '../actors/prisoner/prisonerEscort';
import { KittenSystem, type KittenAct, type KittenInfo, type KittenSpec } from '../actors/cat/kittenSystem';
import { RaidRun } from './raid/raidRun';
import { MorningRun } from './morning/morningRun';
import { isMorningRegion } from '../systems/morning';
import { isRaidRegion, raidLinkShut } from '../systems/raid';
import { AllySystem, type AllyHud, type AllyInfo, type AllySpec } from '../actors/ai/allySystem';
import { ALLY, type AllyOrder } from '../actors/ai/ally';
import { RivalSystem } from '../actors/dobu/rivals';
import { BossHost } from '../actors/boss/bossHost';
import { GONZO } from '../actors/boss/tuning';
import { SHIRO_BOSS } from '../actors/boss/shiroTuning';
import { BOSS_CAM, bossCamDebug, type BossFrameIn } from '../actors/player/bossCam';
import { bodyPushOut } from '../actors/boss/gonzoMoves';
import { findSentryLamps } from '../actors/dobu/sentryLamp';
import { RIVAL_FEEL, type RivalSpec } from '../actors/dobu/rival';
import type { PupCounts } from '../actors/pup/pupLine';
import type { LeaderFrame } from '../actors/ai/follower';
import type { CatPoseName } from '../actors/cat/catPoses';
import { humanShapeAhead } from '../actors/human/humanShapeAhead';
import { buildGuardLook, type Guard, type GuardAct, type GuardSeat, type GuardInfo, type GuardLook, type PlayerView } from '../actors/ai/guard';
import type { RoutePoint } from '../actors/ai/brain';
import { isCrowSpawn, isGonzoSpawn, isHumanSpawn, isShiroBossSpawn, type ActorSpawn } from '../actors/ai/spawn';
import type { RegionArrival, RuntimeActorLooks } from './arrival';
import { ActorStandIns, capWait } from './actorStandIns';
import { cornersOf, type SearchCandidate } from '../actors/ai/search';
import { LightRegistry, PlayerLightSampler, RAY_MARGIN, SAMPLE_HEIGHT, ambientFromLook, lightLevel, shadedAmbient, skyOpenness, type LightSource } from '../systems/light';
import { collectRegionLights } from '../systems/lightSources';
import { WaterZones, type FlowZone } from '../systems/water';
import { WaterLevel, type IslandChange } from '../systems/waterLevel';
import { makePupCarry, type PupCarry } from '../actors/pup/pupCarry';
import { HumanNav, buildHumanNav, navInputFromRegion, navSignature } from './nav/navmesh';
import { buildHumanNavAhead } from './nav/navAhead';
import { navReady } from './nav/recast';
import type { KillVolume, VerbContext } from '../actors/player/verbs';
import { loadVariant, parseVariant, WEATHER_PRESETS, type RegionLook, type RegionVariant } from '../render/look';
import type { RenderSystem } from '../render/renderSystem';
import { captureDrawStats, findNanPixels, pickAt, toggleDraws, toggleLights } from '../debug/drawStats';
import { CullAudit } from '../debug/cullAudit';
import { propCost, type PropBox } from '../debug/propCost';
import { PropIsolation } from '../debug/propIsolate';
import { frameTraceEvent, frameTraceTake, lastPerfSamples, recentCpuMs, setFrameTrace } from '../debug/frameProbe';
import { startProgramChurn } from '../debug/programChurn';
import { dripLandingsIn, hashDrip } from '../render/drips';
import { atmosphereClock, atmosphereInfo, atmospherePin } from '../render/atmosphere';
import { lightMotionCalm, lightMotionSync } from '../render/lightMotion';
import { NoiseWindows, clockFor, noiseWindowSync, shakeFalls, type NoisePhaseChange, type ShakeSpec } from '../systems/noiseWindows';
import { maskingAt } from '../actors/ai/hearing';
import { windEnv, windGustSync, windStrength, WIND_REGION_SCALE } from '../render/wind';
import { Gusts, gustLevelAt, gustMaskingZone, gustSeek, gustStateAt, GUST, TYPHOON, shelterAt, typhoonCue, typhoonRainAt, type TyphoonCue } from '../systems/gusts';
import { DebrisField, DEBRIS, debrisCount, debrisHit, type DebrisEvent } from '../systems/debris';
import { GustView } from './gustView';
import { DebrisView } from './debrisView';
import { FlowView } from './flowView';
import { RaftField } from './raftField';
import { currentHum, stepFlowEnter, waterZonesOf, CURRENT } from '../systems/currents';
import { RAFT } from '../systems/rafts';
import { BeltField, beltSpeed, beltVelocity, beltZone } from '../systems/facility';
import { isQualityLevel, renderScaleFor, scaleRender, type QualityLevel } from '../render/quality';
import { puddleStats, reflectStats, reflectionEdge, scaleReflections, scissorReflections, setPuddlePreset } from '../render/puddle';
import { assets } from '../assets/registry';
import { clearOccluder, clearSubjectOccluder, ditherVariant, installOccluderDither, NEAR_CUT, nearCutState, occluderFadeAt, occluderPatched, occluderState, pinDitherVariant, SUBJECT_OCC, subjectCone, subjectOccState, updateSubjectOccluder } from '../render/occluderDither';
import { DrawnOccluders } from '../render/drawnOccluders';
import { actorOnLines, type ActorOccluder } from '../render/actorOccluders';
import { bisector, solveCatchCam, type CatchCamPose, type CatchCamStats, type V3 } from '../actors/player/catchCam';
import { humanName, type Captor } from '../missions/runtime/retry';
import { REGION_DEFS } from '../data/regions';
import { REGION_LOADERS } from './regions';
import { RegionDisposal, RegionManager, disposeRegion, sliceBudgetNow, type SliceBudget } from './regionManager';
import type { AmbienceSpec, BuiltRegion, RegionAnchor, RegionBuildHook, RegionHint } from './region';
import { pickRespawnAim, yawToward, type RespawnAim } from './respawnAim';
import type { TestScene as World } from './testScene';
import { NoiseRingFx, RING_FLOOR_RAY, ringOnFloor, type NoiseRingState } from '../ui/hud/noiseRing3d';
import { GOAL_RING_DROP, GoalRingFx, goalRingFloor, TARGET_RING_LOOK, TELEGRAPH_RING_FROM, TELEGRAPH_RING_LOOK, TELEGRAPH_RING_RISE, type GoalRingState } from '../ui/hud/goalRing3d';
import { FIGHT_HUD, type FightFoe, type FightHud } from '../ui/hud/fightState';
import { RatBodyBox, ratBoxCorners, skinnedBodyPoints, type RatScreenRect } from '../ui/hud/ratBox';
import { CUT_FRAME, liftOverSubtitle, subtitleBoxScale, subtitleLimitFor } from '../narrative/cutsceneFrame';
import { CONNECTORS, connectorFor, connectorSeenKey, exitZone, type ConnectorRoute } from './connectors/defs';
import { atExit, tripMode, tripSpawn, type TripMode, type TripRecord, type TripStyle } from './connectors/trip';
import type { FreezeApi } from '../ui/freezeFrame';
import { bakeMeshStats, bakeStatus, swapBakeGeometry, setBakeAtlasOn, reapplyBake, removeBake, sampleBake, setBakeAmount, setBakeLook, setBakeShader } from '../render/bake';
import { ProbeSystem, probeSample, probeStatus, sampleProbeGrid, setProbeShader } from '../render/probes';
import { bakeSlot, encodeBake } from '../render/bakeData';
import { cardsOf } from '../render/reflectionCards';
import { setPackedRoughnessOn } from '../render/roughness';
import { encodeProbes } from '../render/probeData';
import { GRADE_FADE, type GradeLift } from '../render/grade';
import type { ReverbSpace } from '../audio/reverb';
import { segmentBoxChord } from '../audio/occlusion';
import { creatureDebug, creaturesOf } from './creatures/creatureSet';
import { beamFloorPoint } from './creatures/creatures';
import type { ClutterHit, ClutterLanding } from './clutter/clutter';
import type { ClutterSet } from './clutter/clutterSet';
import { clutterNoiseRadius } from '../systems/noise';
import { floorFootprint, type FootCollider } from './creatures/creatures';
import { BALLS, shouldSlip, type BallKicker } from './balls/balls';
import { SwingCordView } from './swingCordView';
import { ThreadLineView } from './threadLineView';
import type { TailHoldEnv, TailHoldSpot } from '../actors/boss/tailHoldRun';
import { THREAD_LINE } from '../actors/player/threadLine';
import { LauncherView } from './launcherView';
import type { FightTarget } from '../systems/fight';
import { HazardSystem } from './hazards/hazardSystem';
import { gasCycleAt } from '../systems/gasCycle';
import { HazardView, hazardPin } from './hazards/hazardView';
import type { GasCloudSpec } from '../systems/hazards';
import { GAS_PHASES, gasRingHud, type GasPhase, type GasRingHud } from '../systems/gasCycle';
import { equippedGadget, pouchItem, type SaveData } from '../meta/save';
import { hookRange, magnetRange, parryWindow, throwUses } from '../meta/workshop';
import { ThrowPouch, isThrowItem, type ThrowItem } from '../systems/throwables';
import { ThrowSystem } from './throwables/throwSystem';
import type { SwingCord } from '../systems/swing';

/** Progress of a region load (0..1 and a stage name). A returned promise is awaited: the loading screen repaints there. */
export type LoadProgress = (fraction: number, stage: string) => Promise<void> | void;

/**
 * Screen fade used while walking through a link (the DOM overlay in src/ui/fade.ts; absent in tests). With `cover`
 * (P2-112, src/ui/loading/director.ts) the walk runs behind the loading screen when the load will take long, else behind
 * the plain fade.
 */
export interface FadeApi {
  /** Animates the overlay to `opacity` (0 clear, 1 black) over `ms`; resolves when done. */
  to(opacity: number, ms: number): Promise<void>;
  /**
   * P2-182: holds the last drawn frame over the canvas instead of a dip to black (src/ui/freezeFrame.ts). Quick swaps
   * (connector trips, quick walks) hold it, swap under it and dissolve it into the new region's first frame.
   */
  freeze?: FreezeApi;
  cover?: {
    run<T>(info: { kind: 'travel'; region: string }, work: (progress: LoadProgress) => Promise<T>): Promise<T>;
  };
}

export interface LoadOptions {
  /** Called between the stages of the load (P2-112: feeds the loading screen's progress bar). */
  onProgress?: LoadProgress;
  /**
   * P7-356: a region prewarmed under a plain trip's cover still gets the swap's warm up draw (its programs and textures
   * are done, so it is short), which uploads the few things only a drawn frame does (the same counts as a plain load).
   */
  rewarm?: boolean;
  /** Anchor the player starts on. Default: the link back to `from`, else `start`, else the first `spawn*` anchor. */
  spawn?: string;
  /** The region the player is coming from (picks the arrival anchor through its link). */
  from?: string;
  /** An anchor the player faces on the spawn anchor, the camera behind (a mission checkpoint's `face`, P2-133). */
  face?: string;
  /** The rat's facing on the spawn anchor instead of the anchor's own (P2-076: out of a connector's pipe into the room). */
  yaw?: number;
  /** P7-258: a cutscene's cut under black: the colour grade cuts with the picture (no cross-fade after a background build). */
  cut?: boolean;
  /** P7-258: a carried light comes with the load (a cutscene's human with a flashlight): the carrier pool is shown first. */
  carried?: boolean;
}

/** What a walk through a link did (`travel`): the regions, the arrival anchor and, through a connector, the trip. */
export interface TravelResult {
  from: string;
  to: string;
  spawn: string | null;
  connector?: TripRecord;
}

/** A trip in progress through a connector (P2-076). */
interface ActiveTrip {
  route: ConnectorRoute;
  fromRegion: string;
  mode: TripMode;
  style: TripStyle;
  startSim: number;
  exit: Vec3Tuple;
  ready: boolean;
  handing: boolean;
  record: TripRecord;
  resolve: (r: TravelResult | null) => void;
}

/** P7-181: the acts a cutscene may play on a directed perched crow (no hop: it would turn him off his mark). */
const KARASU_ACTS: readonly KarasuIdleKind[] = ['still', 'tilt', 'preen', 'look', 'ruffle', 'lean'];
const round1 = (ms: number): number => Math.round(ms * 10) / 10;
/** P4-050: the longest a load waits for the run time actors' shape workers (0.1 to 0.6 s each, from the run's start). */
const SHAPE_WAIT_MS = 4000;
/** P7-008: the player's body worker started with the load (past this the player meshes it on the main thread as before). */
const PLAYER_SHAPE_WAIT_MS = 800;
/**
 * P7-114: the work a load under the loading screen does before it gives a frame back (the screen repaints, the bar moves).
 * Past this a task is long; the whole swap was one 1 to 2.4 s task. `?coverslice=<ms>` tunes it (debug).
 */
const COVER_SLICE_MS = 50;
/** P7-406: the progress of a cold first load that has no screen to feed (`load` slices it as a loading screen's). */
const noProgress: LoadProgress = () => undefined;
/**
 * P7-108: a retry's build ahead keeps a background trip's pace (a stage a frame) for this share of the caught flow's fade
 * (its first half: the picture is still half seen), then works in `COVER_SLICE_MS` slices as the black comes in. No fade
 * (reduced motion): slices at once.
 */
const RETRY_AHEAD_LIGHT = 0.5;
/** P7-114: the loading bar's place after each part of a covered load's compile (`RenderSystem.precompile` phases). */
const COVER_PHASES: Record<string, number> = { compiled: 0.5, depth: 0.55, programs: 0.6, textures: 0.66 };
/** P7-114: a yield that gives the next frame back only once `budgetMs` of work ran since the last one (a sliced load). */
const budgetStep = (budgetMs: SliceBudget): (() => Promise<void>) => {
  let at = performance.now();
  return async () => {
    if (performance.now() - at < sliceBudgetNow(budgetMs)) return;
    await nextFrame();
    at = performance.now();
  };
};
/** The next animation frame (a timer where there is none: tests). */
/** P7-448: the frame's share of a left region's sliced disposal (ms). */
const LEFT_DISPOSE_MS = 4;
const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });

/** Debug (P7-098): how many steps and render poses after a load are timed part by part. */
const AFTER_LOAD_PROFILE = 3;
/**
 * P2B-023: a cutscene key light's focus sits this far under its subject point, so the follow fill (0.45 m over its focus,
 * 0.35 m toward the camera) lights the subject from a little above, camera side.
 */
const KEY_RISE = 0.35;
/** Wall ms laps: each call returns the row so far with the time since the last call under `k`. */
const lapper = (): ((k: string) => Record<string, number>) => {
  const row: Record<string, number> = {};
  let t = performance.now();
  return (k) => {
    const now = performance.now();
    row[k] = Math.round((now - t) * 10) / 10;
    t = now;
    return row;
  };
};

/** What the render system needs from a region besides its objects. */
const setupOf = (built: BuiltRegion): NonNullable<Parameters<RenderSystem['setScene']>[2]> => ({
  practicals: built.practicals,
  shadow: built.shadow,
  groundY: built.groundY,
  indoor: built.indoor === true,
  ...(built.rainRoof ? { rainRoof: built.rainRoof } : {}),
  ...(built.ownLightning ? { ownLightning: true } : {}),
  ...(built.env ? { env: built.env } : {}),
  ...(built.exposureBoost ? { exposureBoost: built.exposureBoost } : {}),
  ...(built.ambientScale !== undefined ? { ambientScale: built.ambientScale } : {}),
  ...(built.rim ? { rim: built.rim } : {}),
  ...(built.ao === false ? { ao: false } : {}),
  ...(built.aoScale !== undefined ? { aoScale: built.aoScale } : {}),
  ...(built.look ? { look: built.look } : {}),
  wetFloor: built.wetFloor ?? built.indoor !== true,
  ...(built.reflectFloor !== undefined ? { reflectFloor: built.reflectFloor } : {}),
  region: built.id,
});

/** P6-016: how near a working gas chamber (m) the rat hears the music's gas layer. */
const GAS_MUSIC_RANGE = 6;

/** P2-076: a `pass` trip (debug) stays in the connector at least this long before it hands over (s of sim). */
const PASS_MIN_SEC = 0.25;
/** P7-356: climbables within this many metres (across) of a trip's arrival get their climb profile in the swap. */
const ARRIVAL_WARM_M = 1.5;
/** P2-182: what covers a quick region swap: the held last frame, or the black fade. */
type SwapCover = 'freeze' | 'black';

/** P2-151: a step count within 1e-6 of a whole number is that whole number (sim time differences are exact on the step grid). */
const onGrid = (k: number): number => {
  const r = Math.round(k);
  return Math.abs(k - r) < 1e-6 ? r : k;
};

/**
 * Region streaming runtime: asks the RegionManager to build and dispose regions (dynamic import per region, full
 * dispose of geometry, materials, textures and colliders), wraps the current one as a World the main loop can drive,
 * owns its physics world and player, keeps the render look (time, weather, era) in sync, and walks the player through
 * region links with a fade.
 */
/**
 * P7-097: the frame pinned behind the mission end card: the orbit pitch (rad, + lifts the camera) and a yaw offset from the
 * rat's facing (0: from behind, along its look). A three quarter view from the rat's side: at a mission's end the rat
 * usually faces a door or a wall (the goal), and the side view shows the street or the room it crossed.
 */
export const END_CAMERA = { pitch: 0.4, yawOff: -1.2 };
/** P5-034: a cutscene's down Gonzo's lantern rim, times his own (the storm's dark water needs his outline). */
export const CUT_GONZO_RIM = 2.6;

/** P2B-028: creature sounds play only within this distance of the rat (m). */
const CREATURE_HEAR = 3;

/** P2-025: the night exposure boost the vision cones were tuned in (the ramen kitchen's). */
const CONE_TUNED_BOOST = 0.7;

/**
 * P7-178: the taught crow dive's look up follows the crow into the first `diveU` of its dive (the stoop starts on screen),
 * then lets go quickly (`outTau`, s) so the view is back on the rat and the shadow well before the aim is fixed. At most
 * `max` s in all.
 */
/** P7-178 the taught dive's look; P7-207 `slide`/`rise`: the view's pivot moves this far toward the crow (m, clear of walls) and up. */
const TEACH_CAM = { diveU: 0.2, outTau: 0.1, max: 5, slide: 0.75, rise: 0.15, wallGap: 0.25 } as const;

export class RegionRuntime {
  readonly manager: RegionManager;
  private lastVariant: RegionVariant | null = null;
  /**
   * Debug (P2B-105): a held clock for the region's per frame visuals (tube and candle flicker, drips, sway). Null runs them on
   * the sim clock. Stills that must read the same on every run hold it, since a shot that lands in a tube's dip reads a
   * third darker. Kept across region loads until cleared (`region('visualClock', {at: null})`).
   */
  private visualHold: number | null = null;
  private travelling = false;
  /**
   * P7-227: performance.now() when a swap cover (`coverSwap`) went up over a region load this runtime runs itself, null when
   * none is up. Main's stuck cover guard waits on it (up to the load watchdog's 20 s, in case an error path never took it down).
   */
  swapCoveredAt: number | null = null;
  private shadowFollowing = false;
  private physics: PhysicsWorld | null = null;
  private player: PlayerSystem | null = null;
  /** P2-029: the escort following the player (Kobu in M07), or null. */
  private escort: EscortSystem | null = null;
  /** P4-084: followers held for a mission talk (`holdFollowers`), and the escort halted for it. */
  private followersHeld = false;
  private heldEscort: EscortSystem | null = null;
  /** P3-016: the group escort (four pups in a line on the player's trail), or null. */
  private pups: PupEscortSystem | null = null;
  /** P6-019: the mass escort (up to eight prisoners in a line on the player's trail), or null. */
  private prisoners: PrisonerEscortSystem | null = null;
  /** P4-011: young Shiro following young Tetsu (`actors/cat/kittenSystem.ts`), or null. */
  private kitten: KittenSystem | null = null;
  /** P6-011: the raid laid over the current region (`world/raid/raidRun.ts`), or null. */
  private raid: RaidRun | null = null;
  /** P6-038: the washed morning laid over the current region, or null. */
  private morning: MorningRun | null = null;
  /** P5-023: Ginko the ally on Haru's trail with her two commands (`actors/ai/allySystem.ts`), or null. */
  private ally: AllySystem | null = null;
  /** P3-014: the Dobu-kai rival rats of this region (made on the first spawn), or null. */
  private rivals: RivalSystem | null = null;
  /** P5-025: the region's boss (Gonzo), made on first use. */
  private boss: BossHost | null = null;
  /** P2-115: the floor noise ring and the rat's body screen box (both exist while a player does). */
  private noiseFx: NoiseRingFx | null = null;
  /** P4-057: the objective's ground ring (lives with the noise ring) and the floor found under its spot (cached per spot). */
  private goalFx: GoalRingFx | null = null;
  /** P4-067: the fight's target ring under the rat the soft lock picked (the goal ring's look in lantern red). */
  private targetFx: GoalRingFx | null = null;
  /** P4-082: the telegraph ring: a red ring that closes in on a rival's feet through its red flash (read at range). */
  private teleFx: GoalRingFx | null = null;
  private goalFloor: { key: string; y: number | null } | null = null;
  private ratBox: RatBodyBox | null = null;
  private debugDraw: ColliderDebugDraw | null = null;
  private props: PropWorld | null = null;
  /** P3-008: the region's masking zones and their noise windows (the region clock). */
  private noiseWindows: NoiseWindows | null = null;
  /** P4-005: the region's wind gust zones (on the noise windows' region clock) and their dust streaks (under the region root). */
  private gusts: Gusts | null = null;
  private gustView: GustView | null = null;
  private readonly gustCam = new THREE.Vector3();
  /** P6-023: a typhoon region's flying debris (on the same clock) and its draws. */
  private debris: DebrisField | null = null;
  private debrisView: DebrisView | null = null;
  /** P5-005: the region's current cues (foam, bubbles, ripples, splashes; under the region root) and its rafts. */
  private flowView: FlowView | null = null;
  private rafts: RaftField | null = null;
  /** P6-018: the region's conveyor belts. */
  private belts: BeltField | null = null;
  /** P5-005: the current the swimming rat was in last step (`flow:enter` fires on a change into one). */
  private flowIn: string | null = null;
  /** AI humans of the current region (spawned from `BuiltRegion.actors` and by the mission). */
  private guards: GuardSystem | null = null;
  private cats: CatSystem | null = null;
  /** P4-006: the region's crows (rooftop crows and perched NPC crows such as Karasu), or null without a physics world. */
  private crows: CrowSystem | null = null;
  /**
   * P4-006: a crow strike's knockback still running (direction, metres left); P4-013 a pedestrian's kick uses it too (`rate`,
   * m/s: the kick's own 0.4 m over 0.2 s).
   */
  private crowKnock: { dir: [number, number]; left: number; rate?: number } | null = null;
  /**
   * P7-178: a taught crow dive's look up (`crowTeach`): the follow camera turns to the crow overhead for `look` s of sim (a
   * cutscene shot's aim, the camera stays behind the rat), then lets go (the rig eases back). Null when none runs.
   */
  private crowTeachCam: { id: string; t: number; weight: number; off?: [number, number, number] } | null = null;
  /**
   * P7-179: a mission's local camera hint (`MissionScriptHost.cameraHint`): a yaw the follow camera turns to and holds like look
   * input, over the region's own guide, until the script clears it (M27's sill: the way out over the plank). Null when none.
   */
  private camHint: { yaw: number } | null = null;
  /** P4-013: the region's pedestrians (`actors/crowd`), or null without a physics world. */
  private crowd: CrowdSystem | null = null;
  /** P4-013: the tail meter of the man Haru tails; it outlives a region change while he is handed over to the next one. */
  private tail: TailTracker | null = null;
  private tailGuard: Guard | null = null;
  private checkpointsSeen = new Set<string>();
  /** Human navmesh of the current region (null when the region has no navSources), cached per region and variant while it is current. */
  private nav: HumanNav | null = null;
  private navCache: { key: string; sig: string; nav: HumanNav } | null = null;
  /** P7-356: the next region's navmesh built ahead under a plain trip's cover while the current region keeps its own. */
  private navAhead: { key: string; sig: string; nav: HumanNav } | null = null;
  /** P7-093: moves on at every `setupNav`, so a navmesh the worker finishes after its region's swap is dropped. */
  private navGen = 0;
  private navHelper: THREE.Object3D | null = null;
  /** Navmesh debug draw state survives region loads, like the collider draw. */
  private navDebugOn = false;
  /** Light sources of the current region (its lights, plus flashlights that register later) and the player's 10 Hz sample. */
  readonly lights = new LightRegistry();
  private readonly lightSampler = new PlayerLightSampler();
  private stopStep: (() => void) | null = null;
  /** Collider debug draw state survives region loads. */
  private colliderDebugOn = false;

  constructor(
    private readonly render: RenderSystem,
    private readonly getAspect: () => number,
    private readonly onWorld: (world: World, regionId: string) => void,
    private readonly game: Game,
    private readonly input: InputManager,
    private readonly fade?: FadeApi,
    private readonly saveStore?: SaveStore,
  ) {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('cullaudit') === '1') this.cullAudit.start(2);
    this.manager = new RegionManager(REGION_LOADERS, () => ({ quality: this.render.quality, setLook: (v) => {
        this.render.setVariant(v);
        this.lastVariant = this.render.variant;
      },
    }));
    this.manager.onStage = (id, stage) => this.markTrip(`${id} ${stage}`);
    // Wardrobe: whatever the save says is equipped shows on the rat, now and whenever the save changes.
    this.saveStore?.subscribe(() => {
      this.applyCosmetics();
      this.applyGadget();
    });
    // The subtitle box covers the bottom of the screen: the follow camera lifts the rat clear of it while it is up.
    this.game.bus.on('dialogue:line', (e) => {
      this.storyLineUp = !(e.dialogue ?? '').includes('_bark_');
    });
    this.game.bus.on('dialogue:end', () => {
      this.storyLineUp = false;
    });
    // P3-006 damage API: any system asks for damage on the bus; the health model here decides.
    this.game.bus.on('player:damage', (e) => {
      // P6-031: what ignores the short hit window after a hit (the falling letter: under it is a knock out).
      if (e.pierce) this.health.invulnT = 0;
      this.damagePlayer(e.n, e.source);
    });
    // P4-067: a rival's bite or lunge that lands on Haru holds the world a moment too (hit stop).
    this.game.bus.on('player:hurt', (e) => {
      if (e.knockout || !(e.source.startsWith('bite:') || e.source.startsWith('lunge:'))) return;
      this.game.bus.emit('fight:feel', { kind: 'hitstop', sec: MOVE.combat.hitStop.hurt, why: 'hurt' });
    });
    // P3-022: a fight on the bus keeps the HUD pips up until its last fight ends (or a mission start or restart).
    this.game.bus.on('fight:start', (e) => {
      this.fightIds.add(e.id);
      this.setFight(true);
    });
    this.game.bus.on('fight:end', (e) => {
      if (this.fightIds.delete(e.id) && this.fightIds.size === 0) this.setFight(false);
    });
    this.game.bus.on('mission:event', (e) => {
      if (e.type !== 'start' && e.type !== 'restart') return;
      if (this.fightIds.size > 0) this.setFight(false);
      this.fightIds.clear();
    });
    // P2B-015: no footsteps while a cutscene plays (a cutscene may load regions, so the flag lives here, not on the player).
    this.game.bus.on('cutscene:start', () => {
      this.cutscenePlaying = true;
    });
    this.game.bus.on('cutscene:end', () => {
      this.cutscenePlaying = false;
    });
    // Movement metrics probe (debug, read only): noise and mode changes of the player while a recording runs.
    this.game.bus.on('noise:emit', (e) => {
      // P2B-029: the rat's landings push the clutter round them (`stepClutter`).
      if (e.kind === 'land' && e.source === 'player' && this.clutterLandings.length < 8) this.clutterLandings.push({ pos: [e.pos[0], e.pos[1], e.pos[2]], radius: e.radius });
      if (this.moveRec.recording && e.source === 'player') this.moveRec.noise({ t: this.game.loop.simTime, kind: e.kind, radius: e.radius, surface: e.surface ?? null, pos: [e.pos[0], e.pos[1], e.pos[2]] });
    });
    this.game.bus.on('player:mode', (e) => {
      if (this.moveRec.recording) this.moveRec.mode({ t: this.game.loop.simTime, from: e.from, to: e.to, reason: e.reason });
    });
    // P4-012: a mission drives the rising water (start a rise on its timer, move the clock, hold a level).
    this.game.bus.on('water:rise', (e) => {
      const w = this.waterLevel;
      if (!w) return;
      if (e.rise) this.applyIslands(w.start(e.rise, e.t ?? 0));
      else if (typeof e.hold === 'number') this.applyIslands(w.hold(e.hold));
      else if (typeof e.t === 'number') this.applyIslands(w.seek(e.t));
      this.syncWaterLevel();
    });
    // P2-064: a launcher that fired flips from this sim time on (the drawing reads it per frame).
    this.game.bus.on('launcher:fire', (e) => this.launcherView?.fire(e.id, this.game.loop.simTime));
    // P5-095: Gonzo's charge and slam knock Haru back (the crow knock's mover).
    this.game.bus.on('gonzo:knock', (e) => {
      if (this.player?.snapshot().knockedOut) return;
      this.crowKnock = { dir: [e.dir[0], e.dir[1]], left: e.dist, rate: e.dist / Math.max(0.05, e.sec) };
    });
    // P5-028: the current slams Gonzo into the wall (and a charge meets one): a small shake by distance.
    this.game.bus.on('gonzo:slam', (e) => void this.player?.feelImpact(e.pos));
    this.game.bus.on('gonzo:stun', (e) => void this.player?.feelImpact(e.pos));
    // P6-028: Shiro's slam into steel shakes the roof the same way.
    this.game.bus.on('shiro:boss', (e) => {
      if (e.type === 'slam') void this.player?.feelImpact(e.pos);
    });
    // P6-029: the falling letter shakes the whole roof, wherever Haru stands on it.
    this.game.bus.on('roof:hazard', (e) => {
      if (e.type === 'down' && this.player) void this.player.feelImpact(this.player.snapshot().pos);
      // Under it the arm cannot start from inside the panel: a cut to the top of the orbit, over the letter, for the knock out's hold.
      if (e.type === 'knockout') this.player?.rig.snap(undefined, 0.85);
    });
    // P5-028: the floor changed (the arena's platforms sank): the rival nav grid is built again.
    this.game.bus.on('nav:changed', () => this.rivals?.invalidateGrid());
    // P4-009: every hide spot Haru tucks into counts for Shiro's search order this mission (hunting or not).
    this.game.bus.on('player:hide', (e) => {
      if (e.hidden) this.shiroMemory.use(e.spot);
    });
    // P5-033: a mission's step tracker is up (top left) from its first objective to its end: the boss framing keeps clear of it.
    this.game.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start' || e.type === 'start') this.missionTracker = true;
      else if (e.type === 'complete' || e.type === 'failed' || e.type === 'fail') this.missionTracker = false;
    });
    this.game.bus.on('subtitle:visible', (e) => {
      this.subtitleUp = e.visible;
      if (!e.visible) this.storyLineUp = false;
      if (this.player?.rig.setSubtitleFraming(e.visible || this.bossSubtitle) && this.game.loop.paused) this.player.reframe();
    });
  }

  /** Movement metrics probe (`region('moveMetrics')`, read only) and the support height it reports. */
  private readonly moveRec = new MoveRecorder();
  /** P2-076: the connector trip in progress, whether a load is the trip's own, the last trip (debug), the hazard clock. */
  private trip: ActiveTrip | null = null;
  private tripLoading = false;
  lastTrip: TripRecord | null = null;
  private hazardLast = 0;
  /**
   * P2-022: the live water flow zones of the current region (its `BuiltRegion.water` plus whatever a mission sets, a hose):
   * the player wades in them, and a rat swept off a zone's end is carried to its reset anchor (`stepWater`).
   */
  water = new WaterZones();
  /**
   * P4-012: the region's rising water (`BuiltRegion.risingWater`): stepped on the sim clock before the player (who floats on
   * its surface), driven by a mission through the bus `water:rise`; its zone joins `water`, its level goes to the region's view.
   */
  waterLevel: WaterLevel | null = null;
  private waterView: ((level: number) => void) | null = null;
  /** P4-012: carryable pups spawned in this region (debug `pupCarry`, later M28), freed with the region. */
  private pupCarries = new Map<string, PupCarry>();
  private moveSupport = 0;
  private movePrevFeet: Vec3Tuple | null = null;
  /** Debug sim hold (`region('simHold')`): pause the loop at the end of the first step at or after this sim time. */
  private holdAt: number | null = null;

  private subtitleUp = false;
  /** A story dialogue line (not a guard bark) is on screen. */
  private storyLineUp = false;

  /** Cosmetics currently on the player model, per slot, so a save change only touches the slots that changed. */
  private appliedCosmetics: Partial<Record<SocketName, CosmeticId | null>> = {};
  /** P2-017: the dish buff in force (the running mission's), applied to every new player and guard. */
  private buff: BuffEffects = { ...NO_BUFF };

  /**
   * P2-017: the active dish buff (null: none). Sets the player's tuning (stamina bar, noise, speed, gnaw speed; a full bar
   * stays full at the new size) and every guard's sight fill rate, now and after every region load. A call with the same
   * effects changes nothing (so debug tuning patches survive save changes).
   */
  setBuff(e: BuffEffects | null): void {
    const next = e ?? { ...NO_BUFF };
    if (JSON.stringify(next) === JSON.stringify(this.buff)) return;
    this.buff = { ...next };
    this.applyBuff();
  }

  get activeBuff(): BuffEffects {
    return { ...this.buff };
  }

  private applyBuff(): void {
    const b = this.buff;
    const p = this.player;
    if (p) {
      const t = p.tuning;
      const wasFull = p.stamina.value >= STAMINA.max * t.staminaMaxMul - 1e-6;
      t.staminaMaxMul = b.staminaMaxMul;
      t.noiseMul = b.noiseMul;
      t.speedMul = b.speedMul;
      t.gnawSpeedMul = b.gnawSpeedMul;
      const max = STAMINA.max * t.staminaMaxMul;
      if (wasFull || p.stamina.value > max) p.stamina.value = max;
    }
    // P3-006: Onigiri Bite raises the health max (a full bar stays full at the new size).
    setHealthMax(this.health, healthMaxFor(b.healthMax));
    // P4-017: Inari Broth shortens the regen delay; Dancing Bonito arms the cats' one sniff each (catDistract).
    setHealthRegen(this.health, b.regenAfter);
    this.catDistract.setSeconds(b.catDistractSec);
    this.guards?.setDetectionRate(b.detectionRate);
  }

  /**
   * P4-017: Dancing Bonito's cat distraction for the run (survives region loads): the first time each cat would pounce or
   * chase in a mission it sniffs for `seconds` instead. Hook for the cat brains (P4-009 Shiro, the generic CatSystem):
   * `catDistract.tryDistract(catId, simTime)` before committing. Reset by `resetCatDistract` on a mission start and end.
   */
  readonly catDistract = new CatDistract();

  /** P4-017: a mission starts or ends: every cat gets its one distraction back. */
  resetCatDistract(): void {
    this.catDistract.reset();
  }

  /**
   * P4-009: the hide spots Haru used this mission, which Shiro searches first (survives region loads and the caught flow's
   * restarts; reset by `resetShiroMemory` when a mission starts or completes).
   */
  readonly shiroMemory = new ShiroMemory();

  resetShiroMemory(): void {
    this.shiroMemory.reset();
  }

  /** P4-009: the ambush spots of the hunting mission in this region (resolved), and a debug plan for the labs. */
  private shiroSpots: AmbushSpot[] | null = null;
  private shiroDebugPlan: { goal: Vec3Tuple | null; spots: AmbushSpot[] } | null = null;

  /**
   * P4-009 mission hook (`MissionDef.shiro`, `MissionDef.ambushSpots`): the region's moving cat `walker` (default `shiro`)
   * hunts from `anchor` (default where it stands) in `state` (default stalk); the ambush spots are anchors (`at`, the
   * facing `yaw` or the anchor `face`, the `exits` it watches). The goal of the prediction is the objective marker
   * (`objectiveSource`). Returns the remover (the hunt stops, the spots go).
   */
  huntShiro(list: ReadonlyArray<{ walker?: string; anchor?: string; yaw?: number; state?: ShiroState; known?: Vec3Tuple }>, spots: ReadonlyArray<{ id: string; at: string; yaw?: number; face?: string; exits: readonly string[] }>): () => void {
    const cats = this.cats;
    if (!cats) return () => undefined;
    const resolved: AmbushSpot[] = [];
    for (const sp of spots) {
      const at = this.anchorPos(sp.at);
      if (!at) {
        console.warn(`ambush spot ${sp.id}: no anchor ${sp.at}`);
        continue;
      }
      const face = sp.face ? this.anchorPos(sp.face) : null;
      const yaw = sp.yaw ?? (face ? Math.atan2(face[0] - at[0], face[2] - at[2]) : 0);
      const exits = sp.exits.map((e) => ({ id: e, pos: this.anchorPos(e) })).filter((e): e is { id: string; pos: Vec3Tuple } => e.pos !== null);
      resolved.push({ id: sp.id, at, yaw, exits });
    }
    this.shiroSpots = resolved;
    const ids: string[] = [];
    for (const h of list) {
      const id = h.walker ?? 'shiro';
      const w = cats.walker(id);
      if (!w) {
        console.warn(`shiro hunt: no moving cat ${id} in ${this.regionId ?? 'the region'}`);
        continue;
      }
      const at = h.anchor ? this.anchorPose(h.anchor) : null;
      if (at) w.place(at.pos, h.yaw ?? at.yaw);
      if (cats.hunt(id, h.state ?? 'stalk', h.known)) ids.push(id);
    }
    return () => {
      if (this.cats !== cats) return;
      for (const id of ids) cats.stopHunt(id);
      this.shiroSpots = null;
    };
  }

  /**
   * P4-034 mission hook (`MissionScriptHost.shiro` lure, swoop, hold): the hunting white cat waits at a lure spot, is swooped
   * by a crow (blind, then a search; the crow flies the stoop at him), or is held crouched where he stands with the hunt over
   * (trapped). False when there is no hunting `shiro` (hold: no walker).
   */
  shiroCue(cue: ShiroCue): boolean {
    const cats = this.cats;
    if (!cats) return false;
    const w = cats.walker('shiro');
    const h = cats.hunter('shiro');
    if (cue.kind === 'hold') {
      if (!w) return false;
      if (h) cats.stopHunt('shiro');
      const p = w.pos;
      w.stageCrouch([p[0], p[1], p[2]], w.yaw, 0, 0.3);
      return true;
    }
    if (!h || !w) return false;
    if (cue.kind === 'lure') return h.lure({ id: cue.id, at: [...cue.at], yaw: cue.yaw, exits: [] });
    const ok = h.swooped(cue.seconds);
    if (ok && cue.crow) {
      const p = w.pos;
      this.crows?.swoop(cue.crow, [p[0], p[1] + 0.15, p[2]]);
    }
    return ok;
  }

  /**
   * P4-031 mission hook (`MissionScriptHost.shiro` drive): one step of a held moving cat driven from outside (M27's white cat
   * off the sofa into Mori's arms): the walker stays frozen for the cat system's own step, this call poses it. False when there
   * is no such cat.
   */
  driveCatWalker(id: string, o: { at: Vec3Tuple; yaw: number; dt: number; hold?: 'sit' | 'curl' | null; hop?: { t: number; from: Vec3Tuple; to: Vec3Tuple } | null; look?: { yaw: number; pitch: number } | null }): boolean {
    const w = this.cats?.walker(id);
    if (!w) return false;
    w.frozen = false;
    w.look = o.look ?? null;
    w.drive([...o.at], o.yaw, o.dt, { hold: o.hold ?? null, hop: o.hop ?? null });
    w.frozen = true;
    return true;
  }

  /**
   * P5-022 mission hook (`MissionScriptHost.marketCat` spawn): the hired market cat guarding the anchor `post` (facing the
   * anchor's yaw, `yaw`, or the anchor `face`), lurking at the anchor `lurk` until the ambush trigger (`cat:ambush`) when
   * given. Returns the remover (a no-op once the region changed or it was removed).
   */
  spawnMarketCat(spec: { id: string; post: string; face?: string; yaw?: number; lurk?: string; lurkYaw?: number }): () => void {
    const cats = this.cats;
    if (!cats) return () => undefined;
    const pose = (name: string, yaw?: number, face?: string): { at: Vec3Tuple; yaw: number } | null => {
      const p = this.anchorPose(name);
      if (!p) return null;
      const f = face ? this.anchorPos(face) : null;
      return { at: p.pos, yaw: yaw ?? (f ? Math.atan2(f[0] - p.pos[0], f[2] - p.pos[2]) : p.yaw) };
    };
    const post = pose(spec.post, spec.yaw, spec.face);
    if (!post) {
      console.warn(`market cat ${spec.id}: no anchor ${spec.post}`);
      return () => undefined;
    }
    const lurk = spec.lurk ? pose(spec.lurk, spec.lurkYaw) : null;
    const m = cats.spawnMarket({ id: spec.id, post, lurk });
    if (!m) return () => undefined;
    installOccluderDither(m.walker.object);
    let gone = false;
    return () => {
      if (gone || this.cats !== cats) return;
      gone = true;
      cats.removeWalker(spec.id);
    };
  }

  /** P5-022: read only snapshot of the market cats of this region. */
  marketCatInfo(id?: string): MarketCatInfo[] {
    return this.cats?.marketInfo(id) ?? [];
  }

  /** P4-009: read only snapshot of the hunters (Shiro) of this region. */
  shiroInfo(id?: string): ShiroInfo[] {
    return this.cats?.hunterInfo(id) ?? [];
  }

  /**
   * P4-028 mission hook (`MissionScriptHost.shiro` appear): a moving cat added to this region at run time (M23's white cat on
   * the fox statue), see-through for the camera like the region's own, held still when `hold` until a hunt starts on it.
   * Returns the remover (a no-op once the region changed or it was removed).
   */
  spawnCatWalker(spec: { id: string; look: 'shiro' | 'kit_shiro'; at: Vec3Tuple; yaw: number }, hold: boolean): () => void {
    const cats = this.cats;
    if (!cats) return () => undefined;
    const w = cats.spawnWalker({ id: spec.id, look: spec.look, at: [...spec.at], yaw: spec.yaw });
    if (!w) return () => undefined;
    installOccluderDither(w.object);
    w.frozen = hold;
    let gone = false;
    return () => {
      if (gone || this.cats !== cats) return;
      gone = true;
      cats.removeWalker(spec.id);
    };
  }

  /**
   * P4-028 (`MissionDef.removeActors`): takes an AI human the region spawned out. P4-031: or a crow (M27 takes the rooftops'
   * two flying crows out at dusk). P5-022: or a moving cat. False when there is none.
   */
  removeActor(id: string): boolean {
    if (this.guards?.remove(id)) return true;
    if (this.crows?.remove(id)) return true;
    // P5-022: or a moving cat of the region (CATLURELAB takes shiro_lab's white cat out).
    return this.cats?.removeWalker(id) ?? false;
  }

  /** P4-009: the prediction's inputs now: the objective marker and the ambush spots (the mission's, else a debug plan). */
  private shiroPlanNow(): { goal: Vec3Tuple | null; spots: readonly AmbushSpot[] } | null {
    if (this.shiroDebugPlan) return this.shiroDebugPlan;
    if (!this.shiroSpots) return null;
    return { goal: this.objectiveSource?.() ?? null, spots: this.shiroSpots };
  }

  /** P4-009: the rat as Shiro senses it (the cats' view, the hide spot it is in, a dodge roll). */
  private shiroPlayerView(): ShiroRatView | null {
    const v = this.catPlayerView();
    const p = this.player?.snapshot();
    if (!v || !p || !this.player) return null;
    return { ...v, dodging: this.player.combatAct === 'dodge', spot: p.hidden ? p.hideSpot : null };
  }
  /** Fixed interactables of the current region plus the ones missions add (talk spots). The player reads this array every step. */
  private liveInteractables: Interactable[] = [];
  /** P2-030: the region's gnawables plus the ones a mission added (`addGnawable`), the list the player reads. */
  private liveGnawables: Gnawable[] = [];
  /** P2-063: the region's swing cords plus any made at run time (`addSwingCord`), the list the player reads, and their drawing. */
  private liveSwingCords: SwingCord[] = [];
  /** P3-013: what Haru's bite and lunge can hit in this region (the region's own, plus rival rats added at run time). */
  private liveFightTargets: FightTarget[] = [];
  private cordView: SwingCordView | null = null;
  /** P3-017: the region root the cord view goes under when the first cord is made at run time (a region without cords). */
  private cordRoot: THREE.Object3D | null = null;
  /** P3-017: the region's Thread-Line hooks and zip lines drawn, plus the line in flight. */
  private threadView: ThreadLineView | null = null;
  /** P2-064: the region's spring launchers, drawn and flipped by the runtime (under the region root). */
  private launcherView: LauncherView | null = null;
  /** P3-007: the region's hazard volumes (gas clouds, heat zones, smoke) on the sim step, and their drawing (under the region root). */
  private hazards: HazardSystem | null = null;
  private hazardView: HazardView | null = null;
  /** P2-172: prop ids a mission holds in the mouth (no Drop at will), see `holdCarry`. */
  private heldCarry = new Set<string>();
  /** P3-034: the gadget a mission lends for its run (`lendGadget`), or null. */
  private lentGadget: string | null = null;
  /**
   * P4-007 throwables: the throws left on this job (per item; refilled at a mission start, a checkpoint restart and every load
   * outside a mission: `refillPouch`), the throwable a mission lends (`lendThrowable`), the save's pouch item and the save's
   * gadgets (cached when the save changes: `SaveStore.get` copies the whole save), a debug item (`region('throw', {op: 'stage'})`),
   * and the region's throw system (aim, marker, flights, puffs, fuses).
   */
  readonly pouch = new ThrowPouch();
  private lentThrowable: string | null = null;
  private savedPouch: string | null = null;
  private throwSave: Pick<SaveData, 'gadgets'> | null = null;
  private stagedThrowable: string | null = null;
  private throws: ThrowSystem | null = null;
  private readonly aimCam = new THREE.PerspectiveCamera(62, 16 / 9, 0.01, 50);
  /** P4-007: throwing is allowed now (main.ts: not in the den hub). */
  throwAllowed: () => boolean = () => true;

  /**
   * P3-017: puts the save's equipped gadget (when owned) in the player's slot: without it the gadget button does nothing.
   * P3-034: a gadget a mission lends for its run (`lendGadget`, M18: Denki's Thread-Line before it is owned) takes the slot.
   */
  applyGadget(): void {
    const p = this.player;
    if (!p || !this.saveStore) return;
    const sv = this.saveStore.get();
    // P4-007: the pouch item and the gadgets (upgrades: the Third pellet), read here once per save change, not per step.
    this.savedPouch = pouchItem(sv.gadgets);
    this.throwSave = { gadgets: sv.gadgets };
    // P4-010: playing as another rat (young Tetsu) the slot is empty whatever the save or the mission says.
    const id = loadoutFor(p.model.params.id, this.lentGadget, equippedGadget(sv.gadgets)).gadget;
    // P3-018: Denki's Long line upgrade reaches hooks 4 m away instead of 3. P5-012: his Wider parry window, 0.3 s.
    const range = hookRange(sv);
    const parry = parryWindow(sv);
    // P5-016: his Stronger pull, the magnet reaching 4.5 m.
    const pull = magnetRange(sv);
    if (p.equippedGadget !== id || p.threadRange !== range || p.parryWindow !== parry || p.magnetRange !== pull) p.setGadget(id, { hookRange: range, parryWindow: parry, magnetRange: pull });
  }

  /** Puts the equipped cosmetics from the save on the player's rat (`ratModel.setCosmetic`). */
  applyCosmetics(): void {
    const p = this.player;
    if (!p || !this.saveStore) return;
    // P4-010: only Haru wears the save's cosmetics; young Tetsu wears none (the save keeps them for Haru).
    const equipped: Partial<Record<SocketName, CosmeticId>> = loadoutFor(p.model.params.id, null, null).cosmetics ? this.saveStore.get().cosmetics.equipped : {};
    for (const slot of SOCKET_NAMES) {
      const id = equipped[slot] ?? null;
      if ((this.appliedCosmetics[slot] ?? null) === id) continue;
      p.model.setCosmetic(slot, id ? COSMETIC_MAKERS[id]() : null);
      this.appliedCosmetics[slot] = id;
    }
  }

  /** Mission hook: adds an interactable (a talk spot) to the current region. Returns the remover. */
  addInteractable(i: Interactable): () => void {
    const list = this.liveInteractables;
    list.push(i);
    return () => {
      const k = list.indexOf(i);
      if (k >= 0) list.splice(k, 1);
    };
  }

  /**
   * P2-172 mission hook: the rat cannot drop these props at will (no Drop prompt, interact does nothing with one in the mouth;
   * a deliver spot still takes it). M09 holds the capsule: a double tap of E after the Take dropped it under Mori's light.
   * Returns the remover.
   */
  /**
   * P3-034 mission hook (`MissionDef.gadget`): the gadget a mission lends for its run is in the player's slot (whatever the
   * save has equipped) until the remover. Bound per region by the mission runtime, like `holdCarry`.
   */
  lendGadget(id: string): () => void {
    this.lentGadget = id;
    this.applyGadget();
    return () => {
      if (this.lentGadget !== id) return;
      this.lentGadget = null;
      this.applyGadget();
    };
  }

  /**
   * P4-007 mission hook (`MissionDef.throwable`): the throwable a mission lends for its run is the ready one (whatever the
   * pouch holds) until the remover. Bound per region by the mission runtime, like `lendGadget`; the throws left are counted
   * per item, so re-lending it on the next region keeps the count.
   */
  lendThrowable(id: string): () => void {
    this.lentThrowable = id;
    return () => {
      if (this.lentThrowable === id) this.lentThrowable = null;
    };
  }

  /** P4-007: every throwable is full again (a mission start, a checkpoint restart, a load outside a mission). */
  refillPouch(): void {
    this.pouch.refill();
  }

  /**
   * P4-007: the ready throwable and the throws of it left: a debug staged one, else a lent one, else the save's pouch; none
   * while the player is not Haru (`loadoutFor`). Null when the pouch is empty.
   */
  throwItem(): { id: ThrowItem; left: number; max: number } | null {
    const p = this.player;
    if (!p) return null;
    if (this.throwSave === null && this.saveStore) {
      const sv = this.saveStore.get();
      this.savedPouch = pouchItem(sv.gadgets);
      this.throwSave = { gadgets: sv.gadgets };
    }
    const id = loadoutFor(p.model.params.id, null, null, this.stagedThrowable ?? this.lentThrowable ?? this.savedPouch).throwable;
    if (!isThrowItem(id)) return null;
    const max = throwUses(this.throwSave, id);
    return { id, left: this.pouch.left(id, max), max };
  }

  holdCarry(ids: readonly string[]): () => void {
    for (const id of ids) this.heldCarry.add(id);
    return () => {
      for (const id of ids) this.heldCarry.delete(id);
    };
  }

  /**
   * P2-172 mission hook: takes a region interactable out of the live list (no prompt, no use) until the remover puts it back
   * (a no-op once the region changed: that list went with it). M09 mutes the tobacco machine's Drop spot.
   */
  muteInteractable(id: string): () => void {
    const list = this.liveInteractables;
    const k = list.findIndex((i) => i.id === id);
    if (k < 0) return () => undefined;
    const [it] = list.splice(k, 1);
    return () => {
      if (it && this.liveInteractables === list && !list.includes(it)) list.push(it);
    };
  }

  /**
   * P2-030 mission hook: a gnawable (M07's glue trap paper, the cage's string) in the current region. Returns the remover
   * (a no-op once the region changed: that list went with it).
   */
  addGnawable(g: Gnawable): () => void {
    const list = this.liveGnawables;
    list.push(g);
    return () => {
      const k = list.indexOf(g);
      if (k >= 0) list.splice(k, 1);
    };
  }

  /**
   * P3-013 hook for the combat AI (P3-014): a rival rat joins the targets Haru's bite and lunge can hit in the current
   * region. Returns the remover.
   */
  addFightTarget(t: FightTarget): () => void {
    const list = this.liveFightTargets;
    list.push(t);
    return () => {
      const k = list.indexOf(t);
      if (k >= 0) list.splice(k, 1);
    };
  }

  /**
   * P2-063 hook: a swing cord made at run time (a hook's line, P3-017) in the current region: the player can grab it and
   * it is drawn. Returns the remover (a no-op once the region changed).
   */
  addSwingCord(c: SwingCord): () => void {
    const list = this.liveSwingCords;
    if (!this.cordView && this.cordRoot) {
      this.cordView = new SwingCordView([]);
      this.cordRoot.add(this.cordView.object);
    }
    const view = this.cordView;
    list.push(c);
    view?.add(c);
    return () => {
      const k = list.indexOf(c);
      if (k >= 0) list.splice(k, 1);
      view?.remove(c.id);
    };
  }

  /** Mission hook: adds loose props (carryable scraps) to the current region. Returns the remover (safe after the region changed). */
  addProps(specs: readonly PropSpec[]): () => void {
    const world = this.props;
    const player = this.player;
    for (const spec of specs) {
      world?.add(spec);
      // P4-078: the see-through dither patched now, not by the sweep up to 90 frames later: the first draw then uses the
      // patched program a load's stand-ins compiled (the unpatched one was a second compile in the add frame).
      if (world) installOccluderDither(spec.mesh);
    }
    return () => {
      if (!world || world !== this.props) return;
      // P3-035: one of them may be in the rat's mouth now (M20's capsule, picked up again off the floor): empty it first.
      if (player && player === this.player && specs.some((s) => s.id === player.carriedId())) player.holdInMouth(null);
      for (const spec of specs) world.remove(spec.id);
    };
  }

  /**
   * Mission hook (P2-021): adds a carryable prop to the current region straight into the rat's mouth (a carry does not
   * survive a region change: M04 gives the capsule back after the noren link or a checkpoint load). Returns the remover
   * (safe after the region changed; it empties the mouth first when the prop is still in it).
   */
  carryProp(spec: PropSpec): () => void {
    const world = this.props;
    const player = this.player;
    if (!world || !player) return () => undefined;
    world.add(spec);
    const prop = world.pickup(spec.id);
    if (prop) player.holdInMouth(prop);
    return () => {
      if (world !== this.props) return;
      if (player === this.player && player.carriedId() === spec.id) player.holdInMouth(null);
      world.remove(spec.id);
    };
  }

  /**
   * Mission hook (P5-014): picks the region's own carryable prop `id` up into the rat's mouth (M33's ledger after a load at
   * the checkpoint past its pickup). True when it is in the mouth now; false with no such prop free to take.
   */
  takeProp(id: string): boolean {
    const world = this.props;
    const player = this.player;
    if (!world || !player) return false;
    if (player.carriedId() === id) return true;
    const prop = world.pickup(id);
    if (!prop) return false;
    player.holdInMouth(prop);
    return true;
  }

  /**
   * Mission hook (P5-021): stows the current region's carryable prop `id` for good (M35's capsule tubes, each pulled into the
   * mouth): out of the mouth when it is there (no drop), then handed over (out of the world, never pulled or taken again).
   */
  stowProp(id: string): boolean {
    const world = this.props;
    if (!world?.get(id)) return false;
    const player = this.player;
    if (player && player.carriedId() === id) player.holdInMouth(null);
    world.deliver(id);
    return true;
  }

  /** Mission hook (P2-021): id of the prop in the rat's mouth, or null. */
  carryingId(): string | null {
    return this.player?.carriedId() ?? null;
  }

  /** Mission hook: sends guard `id` to search these spots. */
  tipGuard(id: string, spots: readonly Vec3Tuple[], maxSeconds?: number): boolean {
    return this.guards?.tipOff(id, spots, maxSeconds) ?? false;
  }

  /** Mission hook (P2-033): plays a staged act on guard `id` (M09's wrapper cutscene), null ends it. */
  actGuard(id: string, a: GuardAct | null): boolean {
    return this.guards?.act(id, a) ?? false;
  }

  /** Mission hook (P2-034): a seat guard `id` sits on while calm at home (M10's night cook at the counter), null takes it away. */
  seatGuard(id: string, seat: GuardSeat | null): boolean {
    return this.guards?.sit(id, seat) ?? false;
  }

  /** Mission hook (P4-030): a new route for guard `id` (M26's Mori walks from the bath to his locker). */
  routeGuard(id: string, route: readonly RoutePoint[], mode?: 'loop' | 'pingpong'): boolean {
    return this.guards?.route(id, route, mode) ?? false;
  }

  /** Mission hook: adds an object (hidden cheese) to the current scene. Returns the remover. */
  /** P6-006: nothing solid (world colliders) between two points, 3 cm short of `b`; false without a physics world. */
  lineClear(a: Vec3Tuple, b: Vec3Tuple): boolean {
    if (!this.physics) return false;
    const d: Vec3Tuple = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L = Math.hypot(d[0], d[1], d[2]);
    if (L < 0.04) return true;
    return this.physics.raycastWorld({ x: a[0], y: a[1], z: a[2] }, { x: d[0] / L, y: d[1] / L, z: d[2] / L }, L - 0.03) === null;
  }

  addObject(o: THREE.Object3D): () => void {
    const scene = this.world?.scene;
    scene?.add(o);
    // P4-078: patched for the see-through dither now (as the sweep would within 90 frames), so its first draw compiles only
    // the patched program (the one a load's stand-ins drew in the warm up).
    if (scene) installOccluderDither(o);
    return () => {
      o.removeFromParent();
    };
  }

  /**
   * Cutscene hook (P3-036): the current region's own staging (`BuiltRegion.cutsceneStage`); null resets it. P4-035: a `cat`
   * part stages a moving cat of the region's cat system (`CutsceneCats`, Shiro in CH3_end) in any region.
   */
  cutsceneStage(args: Record<string, unknown> | null, o?: { instant?: boolean }): void {
    // P5-033 (M40): a mission script's boss fight through `MissionScriptHost.stageRegion`: `{boss: {fight: 1|2|3, placeHaru,
    // seed}}` starts Gonzo's brain at that phase (`BossHost.startFight`), `{boss: {stop: true}}` ends it. Never the region's.
    // P6-012 (M41): a mission script's oath scroll through `MissionScriptHost.stageRegion`: `{raid: {scroll: true | [x, y, z],
    // yaw, carry}}` lays the raid's scroll (its spot, or there) and with `carry` puts it straight in the rat's mouth (a load
    // mid carry: the kitchen and the arcade, a checkpoint). Never the region's own staging.
    const raid = args?.['raid'];
    if (raid && typeof raid === 'object') {
      const r = raid as { scroll?: unknown; yaw?: unknown; carry?: unknown };
      if (this.raid && (r.scroll === true || Array.isArray(r.scroll))) {
        const id = this.raid.placeScroll(Array.isArray(r.scroll) ? (r.scroll as Vec3Tuple) : undefined, typeof r.yaw === 'number' ? r.yaw : undefined);
        if (id && r.carry === true) this.takeProp(id);
      }
      return;
    }
    const boss = args?.['boss'];
    if (boss && typeof boss === 'object') {
      const b = boss as { fight?: unknown; placeHaru?: unknown; seed?: unknown; stop?: unknown };
      if (b.stop === true) {
        this.boss?.stopFight();
        this.boss?.stopShiroFight();
      } else if (b.fight === 1 || b.fight === 2 || b.fight === 3) {
        // P6-031: whichever boss the region has: M49 starts Shiro's fight the same way.
        const o = { placeHaru: b.placeHaru === true, ...(typeof b.seed === 'number' ? { seed: b.seed } : {}) };
        if (this.boss?.gonzo) this.boss.startFight(b.fight, o);
        else this.boss?.startShiroFight(b.fight, o);
      }
      return;
    }
    if (args === null) {
      this.cutsceneCats.reset();
      this.removeCutSleepers();
      this.boss?.resetStage();
      // P7-181: a perched NPC crow a cutscene directed goes back to his own idles.
      for (const c of this.crows?.crows ?? []) if (c.idle?.isDirected) c.idle.direct(false);
    } else if (args['cat'] !== undefined) this.cutsceneCats.stage(args['cat'], o);
    // P7-359: `{sleeper: {at: [x, y, z], yaw, id?}}` curls a sleeping alley cat there (the region's cat system, M05_intro's fat
    // cat on the back alley's beer crates), taken out at the cutscene's end. Any other keys go on to the region's own staging.
    const sl = args?.['sleeper'];
    if (args && sl && typeof sl === 'object') {
      const c = sl as { at?: unknown; yaw?: unknown; id?: unknown };
      const id = typeof c.id === 'string' ? c.id : 'cut_sleeper';
      if (Array.isArray(c.at) && c.at.length === 3 && c.at.every((n) => typeof n === 'number') && !this.cutSleepers.has(id)) {
        const off = this.spawnCats([{ id, at: [c.at[0], c.at[1], c.at[2]] as Vec3Tuple, yaw: typeof c.yaw === 'number' ? c.yaw : 0, seed: 5 }]);
        this.cutSleepers.set(id, off);
      }
      const rest: Record<string, unknown> = { ...args };
      delete rest['sleeper'];
      if (!Object.keys(rest).length) return;
      this.built?.cutsceneStage?.(rest, o);
      return;
    }
    // P7-181: `{karasu: {face, act, side, id}}` directs a perched NPC crow (Karasu on his dish): his eye on the rat from now to the
    // cutscene's end, his body turned `face` rad on the perch, and an act (`tilt`, `ruffle`, `lean`, `look`, `preen`) at the
    // row's `t` (none on a jump past it: a skip or a start mid cutscene). Any other keys go on to the region's own staging.
    const kar = args?.['karasu'];
    if (args && kar && typeof kar === 'object') {
      const k = kar as { id?: unknown; face?: unknown; act?: unknown; side?: unknown };
      const idle = this.crows?.get(typeof k.id === 'string' ? k.id : 'karasu')?.idle;
      if (idle) {
        if (!idle.isDirected || typeof k.face === 'number') idle.direct(true, typeof k.face === 'number' ? k.face : undefined);
        if (typeof k.act === 'string' && !o?.instant && (KARASU_ACTS as readonly string[]).includes(k.act)) idle.act(k.act as KarasuIdleKind, k.side === -1 ? -1 : 1);
      }
      const rest: Record<string, unknown> = { ...args };
      delete rest['karasu'];
      if (!Object.keys(rest).length) return;
      this.built?.cutsceneStage?.(rest, o);
      return;
    }
    // P6-037 (M49): `{shiro: {...}}` is the roof's live boss staged by a cutscene (`BossHost.stageShiro`); the region's own staging never sees it.
    if (args?.['shiro'] !== undefined) {
      this.boss?.stageShiro(args['shiro'], o ?? {}, (n) => this.anchorPose(n));
      return;
    }
    // P5-034 (CH4_end): `{gonzo: {at, down: true, laugh, face, eyes, lightning, rim}}` is the region's live boss down on the
    // floor (`BossHost.stageDown`, spawned for a free roam play), never the CH2_end Gonzo rising in the chamber water (`rise`,
    // `to`, `x`, `z`: the region's own staging). `lightning` goes on to the region (its storm's one flash).
    const g = args?.['gonzo'];
    if (args && g && typeof g === 'object' && ((g as Record<string, unknown>)['down'] === true || typeof (g as Record<string, unknown>)['at'] === 'string' || this.boss?.staged)) {
      const rest: Record<string, unknown> = { ...args };
      delete rest['gonzo'];
      this.stageBossDown(g as Record<string, unknown>);
      if ((g as Record<string, unknown>)['lightning'] === true) rest['lightning'] = true;
      this.built?.cutsceneStage?.(rest, o);
      return;
    }
    this.built?.cutsceneStage?.(args, o);
  }

  /** P5-034: the cutscene's down Gonzo (`cutsceneStage({gonzo: {down}})`): placed at `at` (an anchor), his laugh, face and rim. */
  private stageBossDown(g: Record<string, unknown>): void {
    const face = (v: unknown): FacePreset | null | undefined => (v === null ? null : typeof v === 'string' && isFacePreset(v) ? v : undefined);
    const eyes = g['eyes'];
    // His eyes closing or closed are the sleepy face (the lids come down over the face's ease).
    const f = eyes === 'closing' || eyes === 'closed' ? 'sleepy' : g['laugh'] === true && g['face'] === undefined ? 'laugh' : face(g['face']);
    const o = { ...(typeof g['laugh'] === 'boolean' ? { laugh: g['laugh'] } : {}), ...(f !== undefined ? { face: f } : {}), rim: typeof g['rim'] === 'number' ? g['rim'] : CUT_GONZO_RIM };
    const an = typeof g['at'] === 'string' ? this.anchorPose(g['at']) : null;
    const boss = this.ensureBoss();
    if (!boss) return;
    if (an && (g['down'] === true || !boss.staged)) boss.stageDown([...an.pos], typeof g['yaw'] === 'number' ? g['yaw'] : an.yaw, o);
    else boss.stageMore(o);
  }
  /** P7-359: the sleeping cats a cutscene curled up (`cutsceneStage({sleeper})`), by id, with their removers. */
  private readonly cutSleepers = new Map<string, () => void>();
  private removeCutSleepers(): void {
    for (const off of this.cutSleepers.values()) off();
    this.cutSleepers.clear();
  }
  /** P4-035: the cats a cutscene stages (`cutsceneStage({cat})`). */
  private readonly cutsceneCats = new CutsceneCats({
    cats: () => this.cats,
    anchor: (name) => this.anchorPose(name),
    playerFeet: () => this.playerFeet(),
    patch: (w) => installOccluderDither(w.object),
  });

  /**
   * Cutscene hook (P3-032): hides the current region's object named `name` (searched under its root) and returns what shows
   * it again, or null when there is none. Only drawn things: colliders and actors' logic stay (the den's sleeping pups in
   * M16's flood scene, where the cast's four take their nests).
   */
  hideObject(name: string): (() => void) | null {
    const root = this.built?.root;
    const o = root?.getObjectByName(name);
    if (!o || !o.visible) return null;
    o.visible = false;
    return () => {
      o.visible = true;
    };
  }

  /**
   * Hub hook (P2-026): adds static colliders to the current region's physics world, all under one tag. Returns the
   * remover (safe after the region changed: that world is gone with its colliders).
   */
  addColliders(descs: readonly ColliderDesc[], tag: string): () => void {
    const physics = this.physics;
    physics?.addStatics(descs.map((d) => ({ ...d, tag })));
    return () => {
      if (physics && physics === this.physics) physics.removeStatics(tag);
    };
  }

  /** Feet position of the player, or null when the region has no player. */
  playerFeet(): Vec3Tuple | null {
    return this.player?.snapshot().pos ?? null;
  }

  /** P4-084: world points bounding the player rat as drawn now, rump and tail included (the talk two-shot), or null. */
  /** P4-084 attempt 3: the player's skinned body (left out of the talk shot's other rats by identity), or null. */
  playerSkinnedBody(): THREE.SkinnedMesh | null {
    return this.player?.model.mesh ?? null;
  }

  playerBodyPoints(): Vec3Tuple[] | null {
    const p = this.player;
    if (!p || !p.object.visible) return null;
    return skinnedBodyPoints(p.model.mesh, p.object);
  }

  /** Position of an anchor of the current region. */
  anchorPos(name: string): Vec3Tuple | null {
    const a = this.manager.anchor(name);
    return a ? [a.pos.x, a.pos.y, a.pos.z] : null;
  }

  /** Links of the current region that have an anchor, with their positions (the mission walks the player through them). */
  linkSpots(): Array<{ to: string; via: string; pos: Vec3Tuple; radius?: number }> {
    const out: Array<{ to: string; via: string; pos: Vec3Tuple; radius?: number }> = [];
    for (const l of this.manager.links()) {
      // P4-019: a link may fire somewhere else than its arrival anchor (the alley's roof ladder fires at the ladder's top).
      const pos = this.anchorPos(this.built?.linkAt?.[l.via] ?? l.via);
      const radius = this.built?.linkRadius?.[l.via];
      if (pos) out.push({ to: l.to, via: l.via, pos, ...(radius !== undefined ? { radius } : {}) });
    }
    return out;
  }

  private get built(): BuiltRegion | null {
    return this.manager.currentRegion;
  }

  /** P2B-012: the current region's looping ambience sources (the audio bus's ambience mixer plays them). */
  ambience(): readonly AmbienceSpec[] {
    const b = this.built;
    if (!b) return [];
    // P5-005: each current hums, louder for a faster one.
    const base = b.flows?.length ? [...(b.ambience ?? []), ...b.flows.map(currentHum)] : (b.ambience ?? []);
    // P6-011: the raid's own bed (the arcade's rain and the shouts far off).
    const ra = this.raid?.spec.ambience;
    const withRaid: AmbienceSpec[] = ra ? [...base, { id: ra.id, pos: [...ra.at], radius: ra.radius, gain: ra.gain, bed: true }] : base;
    // P6-038: the morning's own bed.
    const mo = this.morning?.spec.ambience;
    return mo ? [...withRaid, { id: mo.id, pos: [...mo.at] as Vec3Tuple, radius: mo.radius, gain: mo.gain, bed: true }] : withRaid;
  }

  /** P2B-013: the current region's reverb space (null: dry). */
  reverbSpace(): ReverbSpace | null {
    return this.built?.reverb ?? null;
  }

  /**
   * P2B-014: the solid thickness (m) between two points for sound occlusion: the physics world's walls, shutters,
   * counters and doors (`PhysicsWorld.soundThickness`) plus the region's sound only boxes. Null with no physics world.
   */
  soundRay(from: Vec3Tuple, to: Vec3Tuple): number | null {
    const physics = this.physics;
    if (!physics) return null;
    let m = physics.soundThickness({ x: from[0], y: from[1], z: from[2] }, { x: to[0], y: to[1], z: to[2] }).thickness;
    for (const b of this.built?.soundOccluders ?? []) m += segmentBoxChord(from, to, b.min, b.max);
    return m;
  }

  /** The look (time, weather, era) the current region was requested with. */
  currentVariant(): RegionVariant {
    return this.lastVariant ?? this.render.variant;
  }

  get regionId(): string | undefined {
    return this.manager.currentId;
  }

  /**
   * P7-114: the slice budget of a load under the loading screen (ms of work before a frame is given back), 0 for the old
   * one task load (`?coverslice=0`, the negative control and the A/B).
   */
  private coverSliceMs(): number {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('coverslice') : null;
    const n = q === null ? COVER_SLICE_MS : Number(q);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /**
   * P7-114: region `id` built (its build hooks run), compiled and uploaded under the loading screen in slices of `budgetMs`
   * (`RegionManager.preload` and `prewarm`, the plain trip's way), with progress steps between the parts. True when it is
   * ready to swap in without its warm up; false (a region built for another look, prewarm off) leaves the plain load to it.
   */
  private async coverAhead(id: string, variant: RegionVariant, progress: LoadProgress | undefined, budgetMs: number, again = false): Promise<boolean> {
    if (!progress) return false;
    const ready = (): boolean => {
      const b = this.manager.preloadedRegion(id);
      return b !== null && this.prewarmed.has(b) && this.manager.preloadedAs(id, variant);
    };
    if (ready()) return true;
    const t0 = performance.now();
    this.tripT0 = t0;
    this.tripMarks = [];
    await progress(0.25, 'build');
    await this.manager.preload(id, this.manager.variantFor(id, variant), { budgetMs, again });
    this.markTrip(`${id} built (cover)`);
    // One built ahead for another look (a background build started before a look change) is the plain load's to replace.
    if (!this.manager.preloadedRegion(id) || !this.manager.preloadedAs(id, variant)) return false;
    await progress(0.42, 'compile');
    await this.prewarm(id, variant, { budgetMs, progress });
    this.markTrip(`${id} prewarmed (cover)`);
    this.lastCoverAhead = { id, ms: Math.round(performance.now() - t0), ready: ready() };
    return ready();
  }
  /** P7-406: both copies of the region on screen fit the preset's GPU budget (`cutAheadPick` gives `full`), as `retryAhead`. */
  private reloadAheadFits(): boolean {
    const level = this.render.quality.level;
    const mem = textureMemory();
    const now = mem.textureMB >= 0 ? mem.textureMB + mem.renderbufferMB : cutAheadBaseMB(this.world?.scene ?? null, this.render.renderer, level);
    return cutAheadPick(level, now, CUT_AHEAD.regionMB[level], { lowMemory: lowMemoryDevice() }) === 'full';
  }

  /** Debug (P7-114): the last load made ready under the loading screen (`region('loadProfile')` says `coverAhead`). */
  lastCoverAhead: { id: string; ms: number; ready: boolean } | null = null;

  /**
   * P7-108: a checkpoint retry's region built ahead: a fresh copy of `id` (the region on screen for a same-region retry, as
   * `coverAhead` builds one for another look) built, hooked, compiled and uploaded in slices while the caught flow fades to
   * black (`RetryFlow.run`'s `ahead`). The reload under the black then swaps it in like a plain trip's region (`load`
   * awaits what is left of it): no rebuild and full warm up in the black. A fresh build, not the old region reset in place,
   * so nothing a run changed (actors, moved props, opened doors, lights, a script's pieces) can leak into the retry.
   * `fadeMs`: the fade's length (its first half keeps a background trip's pace). Skipped (the reload builds as before) on a
   * connector trip, while one is already under way, `?retryahead=0`, or on a Low preset on a small device (`cutAheadPick`).
   */
  retryAhead(id: string, input?: Record<string, string>, fadeMs = 0): void {
    if (!this.manager.has(id) || this.trip || this.travelling || this.retryJob || this.retryAheadOff) return;
    const variant = this.manager.variantFor(id, loadVariant(input, this.lastVariant ?? this.render.variant));
    // The look ahead's memory rule: `full` (uploaded too, the swap skips its warm up) only when both copies fit the preset's
    // GPU budget; else `programs` (built and compiled, nothing uploaded: the reload's warm up uploads with the old copy
    // still resident, the same peak as before); none on a Low preset on a small device.
    const level = this.render.quality.level;
    const mem = textureMemory();
    const now = mem.textureMB >= 0 ? mem.textureMB + mem.renderbufferMB : cutAheadBaseMB(this.world?.scene ?? null, this.render.renderer, level);
    const first = cutAheadPick(level, now, CUT_AHEAD.regionMB[level], { lowMemory: lowMemoryDevice() });
    if (!first) {
      this.lastRetryAhead = { id, ms: 0, mode: null, ready: false, skipped: `memory: ${now.toFixed(0)} MB resident on ${level}` };
      return;
    }
    const again = id === this.regionId;
    const gen = ++this.retryGen;
    const t0 = performance.now();
    // While the fade is still light (its first half) the build takes a background trip's pace (every stage its own frame:
    // the picture under the fade keeps moving), then the loading screen's slices as the black comes in.
    const lightMs = fadeMs * RETRY_AHEAD_LIGHT;
    const budget = (): number => (performance.now() - t0 < lightMs ? 0 : COVER_SLICE_MS);
    // Debug: the wall clock marks of the build and the compile (`region('connector').marks`, as a trip's).
    this.tripT0 = t0;
    this.tripMarks = [];
    let mode: CutAheadMode = first;
    const p = (async (): Promise<void> => {
      await this.manager.preload(id, variant, { budgetMs: budget, again });
      const built = this.manager.preloadedRegion(id);
      if (gen !== this.retryGen || !built || !this.manager.preloadedAs(id, variant)) return;
      // Checked again with what its own textures add, now that it is built (as the cutscene look ahead does).
      if (mode === 'full') mode = cutAheadPick(level, now, Math.max(cutAheadAddMB(built.root, this.world?.scene ?? null), CUT_AHEAD.regionMB[level]), { lowMemory: lowMemoryDevice() }) ?? 'programs';
      await this.prewarm(id, variant, { budgetMs: budget, programsOnly: mode === 'programs' });
    })()
      .catch(() => undefined)
      .then(() => {
        const b = this.manager.preloadedRegion(id);
        const ready = b !== null && this.manager.preloadedAs(id, variant) && (mode === 'programs' || this.prewarmed.has(b));
        this.lastRetryAhead = { id, ms: Math.round(performance.now() - t0), mode, ready };
        // Outlived (a load of another place came first, the mission left): what it built goes.
        if (gen !== this.retryGen) this.manager.drop(id);
      });
    this.retryJob = { id, variant, gen, p };
  }

  /** P7-108: the retry build under way (or done and not swapped in yet). */
  private retryJob: { id: string; variant: RegionVariant; gen: number; p: Promise<void> } | null = null;
  private retryGen = 0;
  /** Debug (P7-108): `?retryahead=0` turns the retry build ahead off (the A/B and the negative control). */
  private readonly retryAheadOff = typeof location !== 'undefined' && new URLSearchParams(location.search).get('retryahead') === '0';
  /** P7-445: how far each actor's drawn body reaches out of its cull sphere (`region('cullAudit')`, `?cullaudit=1` from boot). */
  private readonly cullAudit = new CullAudit(() => this.world?.scene ?? null, typeof location !== 'undefined' && new URLSearchParams(location.search).get('cullaudit') === '1');
  /** Debug (P7-108): the last retry build ahead (`region('loadProfile').retryAhead` on the load that took it). */
  lastRetryAhead: { id: string; ms: number; mode: CutAheadMode | null; ready: boolean; skipped?: string } | null = null;

  /**
   * P7-108: the load of `id` takes the retry build made ahead for it (waits for what is left of it, under the black): `full`
   * when a `full` copy with this look is ready (swapped in without its warm up). Any other load drops a retry build made for
   * another place.
   */
  private async takeRetryAhead(id: string, variant: RegionVariant): Promise<CutAheadMode | null> {
    const job = this.retryJob;
    if (!job) return null;
    this.retryJob = null;
    if (job.id !== id) {
      // Outlived (a skip to another place, the mission left): what it built goes (its own end drops it if still building).
      this.retryGen++;
      void job.p.then(() => this.manager.drop(job.id));
      return null;
    }
    // What is left of it runs out under the black (never a second build or compile beside it). A `programs` copy is taken
    // by `manager.prepare` below and warmed up (uploaded) as a plain load; a `full` one swaps in as a trip's region.
    await job.p;
    const b = this.manager.preloadedRegion(id);
    if (b === null || !this.manager.preloadedAs(id, variant)) return null;
    return this.prewarmed.has(b) ? 'full' : 'programs';
  }

  /**
   * P7-397: region `id` is loaded now with the look `input` asks for (as `load` would resolve it), and no trip is under way,
   * so a cutscene that only needs that place can play in it without a reload (the opening's M01_intro in CH1_intro's den).
   */
  isLoaded(id: string, input?: Record<string, string>): boolean {
    if (this.trip || this.travelling || !this.world) return false;
    return this.manager.isCurrent(id, loadVariant(input, this.lastVariant ?? this.render.variant));
  }

  async load(id: string, input?: Record<string, string>, loadOpts: LoadOptions = {}): Promise<void> {
    if (!this.manager.has(id)) throw new Error(`unknown region: ${id}`);
    let opts = loadOpts;
    this.endBlend = null; // P4-071: an end beat's ease never runs on into another place
    this.endCatchCam(); // P5-054: a catch cam never runs on into the reload
    // P7-226: a staged glance objective belongs to the region it was staged in (its marker goes with that region's root).
    this.lookObjective = null;
    this.lookMarker = null;
    glanceDebug.old = false;
    idleDebug.old = false;
    idleCadenceDebug.old = false;
    // Any other load (a restart, a debug load) cuts a connector trip short.
    if (this.trip && !this.tripLoading) this.endTrip('aborted');
    const requested = loadVariant(input, this.lastVariant ?? this.render.variant);
    const variant = this.manager.variantFor(id, requested);
    // P4-050: the actors the mission adds here at run time: their bodies are meshed in workers (from the run's start).
    const late = this.runtimeActorForecast(id);
    const lateShapes = late ? ActorStandIns.shapesAhead(late) : null;
    // P7-008: the player's body is meshed in a worker while the region builds (0.35 s on the main thread at a cold load;
    // usually done on the title already, `looksAhead`). A rat built ahead with the region (`prewarm`) has its shape.
    const playerShape = ratShapeAhead(resolveRatParams(this.playerVariant(variant.era)));
    await opts.onProgress?.(0.08, 'region');
    const shapes0 = { ...ratShapeStats };
    const tb = performance.now();
    // P7-114: a load under the loading screen builds, compiles and uploads the next region in slices before the swap (as a
    // plain trip does, `coverAhead`), so the screen keeps repainting; a reload of the region on screen builds in slices.
    // P7-406: the page's first load (nothing on screen yet: the title, a debug page) takes the same way with no screen to
    // feed. In one task its warm up compiled every program in a row (about 1 s for the den); sliced, the driver links them
    // in parallel and the build hooks and the nav worker overlap it.
    const cold = !opts.onProgress && !this.world && !this.regionId && !this.trip && !this.travelling;
    const progress: LoadProgress | undefined = opts.onProgress ?? (cold ? noProgress : undefined);
    const budget = progress && !this.trip && !this.travelling ? this.coverSliceMs() : 0;
    // The region on screen in another look too (M10 to M11 in the arcade, a mission's den to the hub): its programs are new.
    const again = id === this.regionId;
    // P7-108: a checkpoint retry's region was built ahead under the caught flow's fade (`retryAhead`): swapped in as is.
    const retryAhead = await this.takeRetryAhead(id, variant);
    // P7-406: a reload of the region on screen in the same look (M01's end dip to M02 in the den) builds its new copy beside
    // the shown one too when both copies fit the preset's GPU budget (the retry build ahead's rule): its warm up uploaded
    // every buffer in the swap task (one 0.3 s task under the dip). Without the room it builds and swaps as before.
    const sameLook = again && this.manager.isCurrent(id, variant);
    const aheadOk = !sameLook || (retryAhead === null && this.reloadAheadFits());
    const coverAhead = retryAhead === 'full' ? true : budget > 0 && aheadOk ? await this.coverAhead(id, variant, progress, budget, again) : null;
    // A region made ready under the cover swaps like a plain trip's (its warm up draw kept short), its grade cut, not faded.
    if (coverAhead) opts = { ...opts, rewarm: true, cut: true };
    const built = await this.manager.prepare(id, variant, opts.onProgress, coverAhead ? 0 : budget);
    const buildMs = round1(performance.now() - tb);
    // P7-202: a region built ahead on another preset (a preload before a quality switch) gets this preset's puddles.
    setPuddlePreset(built.root, this.render.quality);
    // P7-098: the build hooks, unless the background build of a connector trip ran them already.
    const th = performance.now();
    // P7-114: under the loading screen the hooks take the budgeted yield too (as in a background build).
    if (budget > 0) await this.runBuildHooks(id, built, variant, true, budgetStep(budget));
    else await this.runBuildHooks(id, built, variant, false);
    const hooksMs = round1(performance.now() - th);
    // P7-098: textures decode off the main thread (ImageBitmaps): a region is not drawn before its pixels are there (no
    // surface shows for a few frames without its texture). A background build waited in `prewarm`.
    const tw = performance.now();
    if (!this.prewarmed.has(built)) await assets.whenLoaded();
    const texWaitMs = round1(performance.now() - tw);
    // P4-050: their shapes (usually done long before: a cap, so a slow worker never holds a load).
    const tc = performance.now();
    if (lateShapes) await capWait(lateShapes, SHAPE_WAIT_MS);
    await capWait(playerShape, PLAYER_SHAPE_WAIT_MS);
    const shapeWaitMs = round1(performance.now() - tc);
    // The last point the screen may repaint: from the teardown to the warm up below everything runs in one go.
    await opts.onProgress?.(0.75, 'world');
    this.lastPoseSim = -1;
    this.shadowFollowing = false;
    // A region left by the last hand over and still waiting for its disposal goes first.
    this.disposeLeft();
    // Old region out: its physics and player first, then the manager disposes its meshes, materials and textures.
    const prof: Record<string, number> = {};
    let mark = performance.now();
    const lap = (k: string): void => {
      const t = performance.now();
      prof[k] = Math.round((t - mark) * 10) / 10;
      mark = t;
    };
    this.teardownPhysics();
    lap('teardown');
    // P7-098: a region made ready in the background (a connector hand over) is a swap under a held frame: the region left
    // behind (and the old rat and noise ring below) are disposed two frames later, not in the swap (1.5 ms of 7).
    // P2B-101: every other load disposes the old region right after the warm up, not before it: disposing it first freed
    // every shader program it shared with the new build, so a checkpoint reload of the same region recompiled them all
    // (M04's arcade: warm 430 ms alone, 1.5 s under load, control back 2.5 s after a catch). Still in this same task,
    // before `region:loaded`, so its bus listeners never hear the new region's events (a region's own dispose frees GPU
    // state too, so it cannot run earlier than the meshes).
    const background = this.prewarmed.has(built);
    const old = this.manager.commit(built, variant, true);
    // P7-448: per region caches keyed by the region's root held the old region alive (its whole scene graph) until the
    // next region with roaches or clutter: forgotten at the swap (the old region still steps while the new one builds).
    this.creatureLights = null;
    this.clutterPrev = null;
    // P2B-103: the old region stops listening (and talking) on the bus now, in the swap; only its GPU frees wait.
    if (old) {
      old.onLeave?.();
      this.releaseRegionBus(old);
    }
    // P7-193: the new region's High render scale (lifted when a region without one comes in).
    this.regionScaleOff?.();
    this.regionScaleOff = typeof built.highRenderScale === 'number' && built.highRenderScale < 1 ? scaleRender('high', built.highRenderScale) : null;
    if (old && background) this.leftBehind.push(old);
    const oldNow = old && !background ? old : null;
    lap('commit');
    this.lastVariant = requested;

    // P2-076: a region made ready in the background is drawn in the scene that was lit for it.
    const scene = this.render.takePrepared(built.root) ?? new THREE.Scene();
    if (built.root.parent !== scene) scene.add(built.root);
    const camera = new THREE.PerspectiveCamera(70, this.getAspect(), 0.02, 120);
    const world: World = {
      scene,
      camera,
      manualCamera: false,
      update: (t) => {
        built.update?.(this.visualHold ?? t, 1 / 60, this.render.look, camera);
        // P6-011: the raid's siren beacons turn on the visual clock.
        this.raid?.updateSirens(this.visualHold ?? t);
        // P4-005: the dust streaks on the region clock (a held sim holds them), facing this view's camera.
        if (this.gustView && this.noiseWindows) this.gustView.update(this.noiseWindows.clock, camera.getWorldPosition(this.gustCam), this.debris?.live());
        // P6-023: the debris in the air, and the typhoon rain's slant along the wind.
        if (this.debrisView && this.debris && this.noiseWindows) this.debrisView.update(this.debris.live(), this.noiseWindows.clock);
        if (this.gusts && this.noiseWindows) {
          const rain = typhoonRainAt(this.gusts.zones, this.playerFeet(), this.noiseWindows.clock);
          if (rain) this.render.setRainSlant(rain.dir, rain.slant);
        }
        // P5-005: the current cues on the sim clock.
        this.flowView?.update(this.visualHold ?? t);
      },
      pose: (t) => this.pose(world, t),
      resize: (w, h) => {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      },
    };
    this.world = world;
    this.setupPhysics(built, scene, opts, variant, lap);
    this.applyPose(world, 'default');
    this.render.variant = variant;
    this.sceneSetup = setupOf(built);
    // P2B-010: a background hand over (a connector trip) cross-fades the colour grade; a plain load cuts to it.
    this.render.setScene(scene, camera, this.sceneSetup, { gradeFade: background && !opts.cut ? GRADE_FADE.region : 0 });
    lap('setScene');
    this.onWorld(world, id);
    lap('onWorld');
    // The rat's see-through variant (camera against a wall) is a second shader program: compile it here with the rest,
    // not in the frame where the player first presses against a wall.
    const ratModel = this.player?.model;
    // P4-050: the run time actors' stand-ins (built ahead with a connector trip's precompile, else now), in the scene for
    // the warm up below (patched for the see-through) and parked after it; the last load's go after it (shared programs).
    const oldStandIns = this.standIns;
    this.standIns = null;
    let standInsNow: ActorStandIns | null = null;
    const preStandIns = this.prebuiltStandIns;
    this.prebuiltStandIns = null;
    if (preStandIns && preStandIns.built === built && background) this.standIns = preStandIns.standIns;
    else preStandIns?.standIns.dispose();
    // P4-050: rivals added later get their nav grid now (the first spawn built it: 0.1 s and more mid play).
    if ((late?.rivals ?? []).length > 0) prof['rivalGridMs'] = round1(this.ensureRivals()?.prepareGrid() ?? 0);
    if (!this.standIns && late) {
      const tsb = performance.now();
      standInsNow = new ActorStandIns(late);
      for (const o of standInsNow.objects) scene.add(o);
      this.standIns = standInsNow;
      prof['standInsMs'] = round1(performance.now() - tsb);
    }
    // See-through occluders (P2-071): patch the region's materials before the warm up compiles them; the rat is left alone.
    clearOccluder();
    installOccluderDither(scene, [this.player?.object, this.noiseFx?.object, this.goalFx?.object, this.targetFx?.object, this.teleFx?.object]);
    this.occluderSweep = 0;
    lap('dither');
    // P2-076: the new rat takes over the old one's programs before the old model is disposed (no recompile in the next frame).
    // P2-169: the new noise ring too (its two basic programs were freed with the old ring and linked again in the swap frame:
    // 15 to 130 ms waiting on the link under a busy GPU).
    if (this.player && this.retiredModels.length > 0) {
      const m = this.player.model;
      this.render.holdPrograms([this.player.object, ...this.player.warmParts, ...(this.noiseFx ? [this.noiseFx.object] : []), ...(this.goalFx ? [this.goalFx.object] : [])], [() => (m.setFade(0.5), () => m.setFade(1))]);
    }
    if (background) this.leftBehind.push(...this.retiredModels.splice(0));
    else for (const r of this.retiredModels.splice(0)) r.dispose();
    if (this.leftBehind.length > 0) void nextFrame().then(nextFrame).then(() => this.disposeLeftSliced());
    // P2B-003: the pooled carrier lights are hidden unless the mission brings a carried light here (shown before the warm up).
    if (this.carrierForecast?.(id) || opts.carried) showCarrierLights(built.root);
    // A region compiled and uploaded in the background (P2-076, `prewarm`) skips the warm up frame: it is its cost.
    if (!this.prewarmed.has(built) || opts.rewarm) {
      ratModel?.setFade(0.5);
      this.render.warm();
      ratModel?.setFade(1);
      // P5-070: the warm up draws, so it skips the player's hidden parts (the shield's floor arc). Compiled here by mesh, or
      // the first guard-up links one basic program. With a post stack the throw marker shares it; on Low it
      // does not (the arc is not tone mapped, the marker is).
      this.warmPlayerParts();
    }
    standInsNow?.park();
    // A background swap frees the old ones with the region it left (two frames later, P7-098).
    if (oldStandIns && background) this.leftBehind.push(oldStandIns);
    else oldStandIns?.dispose();
    lap('warm');
    // P7-234: a prop audit isolation never outlives its region.
    this.propIso?.off();
    this.propIso = null;
    if (oldNow) {
      disposeRegion(oldNow);
      lap('dispose');
    }
    // P6-038: the arcade's only day is the morning after the typhoon (the rooftops only with `MissionDef.morning`).
    if (id === 'shotengai' && this.render.variant.time === 'day') this.startMorning();
    this.game.bus.emit('region:loaded', { id });
    lap('loadedEvent');
    this.loadProfile = { region: id, ...(budget > 0 ? { budget } : {}), ...(again ? { again: 1 } : {}), ...(cold ? { cold: 1 } : {}), ...(retryAhead ? { retryAhead, retryAheadMs: this.lastRetryAhead?.ms ?? -1 } : coverAhead ? { coverAhead: 1 } : {}), buildMs, hooksMs, texWaitMs, shapeWaitMs, standIns: this.standIns?.labels.join(',') ?? '', ratShapes: ratShapeStats.built - shapes0.built, ratShapeMs: round1(ratShapeStats.ms - shapes0.ms), ...prof };
  }

  /** P2B-103: the bus scope each built region was handed in `onPhysics`. */
  private readonly regionBuses = new WeakMap<BuiltRegion, ScopedBus>();

  private releaseRegionBus(built: BuiltRegion): void {
    this.regionBuses.get(built)?.release();
  }

  /** Debug (P2B-103): the regions a hand over left behind, waiting for their GPU frees, and their listeners on the bus. */
  leftBehindInfo(): Array<{ id: string; listeners: number; released: boolean }> {
    return this.leftBehind.filter((x): x is BuiltRegion => 'root' in x && 'anchors' in x).map((b) => {
      const scope = this.regionBuses.get(b);
      return { id: b.id, listeners: scope?.listeners ?? 0, released: scope?.isReleased ?? true };
    });
  }

  /** P7-098: what a background swap left behind (the old region, the old rat model and noise ring), disposed after it. */
  private readonly leftBehind: Array<BuiltRegion | { dispose(): void }> = [];

  private disposeLeft(): void {
    // P7-448: a region whose sliced disposal is under way finishes it at once (a load came before the slices ended).
    const job = this.leftDisposal;
    this.leftDisposal = null;
    for (const x of this.leftBehind.splice(0)) {
      if (job && x === job.built) job.finish();
      else if ('root' in x && 'anchors' in x) disposeRegion(x);
      else x.dispose();
    }
  }

  /** P7-448: the region a trip left behind, being disposed a slice a frame (`RegionDisposal`). */
  private leftDisposal: RegionDisposal | null = null;
  private disposingLeft = false;
  /** Debug: the last left region's sliced disposal (steps, longest step and total ms), `region('connector').disposal`. */
  lastDisposal: { id: string; steps: number; longest: number; longestAt: string; ms: number } | null = null;

  /**
   * P7-448: what a background swap left behind, freed over frames: the old rat model and noise ring at once (small), the
   * old region `LEFT_DISPOSE_MS` a frame. On a phone at 4x the whole region's dispose sweep was one long frame after the
   * arrival. Anything still here when the next load starts is finished there (`disposeLeft`).
   */
  private async disposeLeftSliced(): Promise<void> {
    if (this.disposingLeft) return;
    this.disposingLeft = true;
    try {
      for (;;) {
        const x = this.leftBehind[0];
        if (!x) return;
        if (!('root' in x && 'anchors' in x)) {
          this.leftBehind.shift();
          x.dispose();
          continue;
        }
        const job = this.leftDisposal?.built === x ? this.leftDisposal : (this.leftDisposal = new RegionDisposal(x));
        const done = job.step(LEFT_DISPOSE_MS);
        if (done) {
          this.lastDisposal = { id: x.id, steps: job.stats.steps, longest: round1(job.stats.longest), longestAt: job.stats.longestAt, ms: round1(job.stats.ms) };
          if (this.leftBehind[0] === x) this.leftBehind.shift();
          if (this.leftDisposal === job) this.leftDisposal = null;
          continue;
        }
        await nextFrame();
        // A load in between finished it (and emptied the list); what that load left goes on its own schedule.
        if (this.leftDisposal !== job) return;
      }
    } finally {
      this.disposingLeft = false;
    }
  }

  /** Debug: wall ms of each synchronous stage of the last region swap (`region('loadProfile')`). */
  loadProfile: Record<string, number | string> | null = null;

  private world: World | null = null;
  /** P7-234 prop audit: the live isolation (debug only). */
  private propIso: PropIsolation | null = null;
  /** How long the drawn occluder index of this region took to build (ms, debug). */
  private drawnIndexMs = 0;
  /** Frames until the next occluder dither sweep (patches materials added after the load: spawned props, actors). */
  private occluderSweep = 0;
  /** Debug (P2B-003): the remover of a `region('renderScale')` render scale. */
  private debugScaleOff: (() => void) | null = null;
  /** P7-193: lifts the current region's High render scale (`BuiltRegion.highRenderScale`). */
  private regionScaleOff: (() => void) | null = null;
  /** Debug (P2B-003): the remover of a `region('reflectScale')` reflection scale. */
  private debugReflectOff: (() => void) | null = null;
  private sceneSetup: Parameters<RenderSystem['setScene']>[2] = null;

  /**
   * Quality preset change at runtime (settings menu). The render system rebuilds the post stack; the lighting rig and the
   * rain buffers are sized per preset, so the current scene goes through `setScene` again. P7-202: the planar puddle
   * reflections are added or removed in place (`setPuddlePreset`, High's render targets freed on the way down); the motes,
   * drips and steam are built for High's caps and drawn per frame by the preset.
   */
  /** Debug (P7-202): what the last live preset switch did to the region's puddles. */
  private lastPuddleSwitch: { planar: number; env: number; changed: number } | null = null;

  setQuality(level: QualityLevel): void {
    if (this.render.quality.level === level) return;
    this.render.setQuality(level);
    if (this.built) this.lastPuddleSwitch = setPuddlePreset(this.built.root, this.render.quality);
    this.built?.onQuality?.(this.render.quality);
    if (this.world && this.sceneSetup) {
      this.render.setScene(this.world.scene, this.world.camera, this.sceneSetup);
      this.render.warm();
      this.warmPlayerParts();
    }
  }

  /**
   * P7-225: a cutscene's staged human's programs made now, in the cut's black. P7-270: only his own (`warmObjects`); the
   * full warm up runs again only when a light changed since the swap's own warm up.
   */
  warmFrame(): void {
    this.lastWarmFrame = this.render.warmObjects(this.guards?.objects() ?? []);
  }
  /**
   * P7-399: these objects' programs made now (a cutscene cast placed under a cover in a region already drawn with the same
   * lights): `warmObjects`, the full warm up only when a light changed since the last one.
   */
  warmObjects(objects: readonly THREE.Object3D[]): void {
    this.lastWarmFrame = this.render.warmObjects(objects);
  }
  /**
   * P7-399: a beat that moves on while a background build or warm up does work (its slices, the precompile's slices, its
   * stages): a look ahead that waits on the GPU or a worker still beats each frame; one that stopped does not.
   */
  workBeat(): number {
    return this.manager.beats + this.render.precompileBeats + this.tripBeats;
  }
  private tripBeats = 0;
  /** Debug: what the last `warmFrame` did (`objects`, `full`, `none`). */
  lastWarmFrame: 'objects' | 'full' | 'none' | null = null;

  /** P5-070: the player's hidden parts (`player.warmParts`) compiled for the live scene and pipeline. */
  private warmPlayerParts(): void {
    if (this.player && this.player.warmParts.length > 0) this.render.holdPrograms(this.player.warmParts);
  }

  private lastPoseSim = -1;
  private lastPoseWall = -1;

  private setupPhysics(built: BuiltRegion, scene: THREE.Scene, opts: LoadOptions, variant: RegionVariant, lap: (k: string) => void = () => undefined): void {
    // P7-098: a rat model built ahead for this region (`prewarm`); one built for another region is dropped.
    // P4-010: the rat the running mission plays as (`MissionDef.playAs`, young Tetsu in the flashbacks), else Haru.
    const ratVariant = this.playerVariant(variant.era);
    let ahead = this.prebuiltRat?.built === built && this.prebuiltRat.model.params.id === ratVariant ? this.prebuiltRat.model : null;
    if (this.prebuiltRat && !ahead) this.prebuiltRat.model.dispose();
    this.prebuiltRat = null;
    const physics = new PhysicsWorld();
    physics.addStatics(built.colliders);
    lap('colliders');
    // A bulky carry cannot enter any squeeze gap (P2-091): a blocker only that rat collides with fills each opening.
    physics.addSqueezeBlockers((built.squeezeGaps ?? []).map(squeezeBlocker).filter((b): b is SqueezeBlockBox => b !== null));
    this.setupNav(built, scene, variant);
    lap('nav');
    const draw = new ColliderDebugDraw(physics);
    scene.add(draw.object);
    draw.setEnabled(this.colliderDebugOn);
    this.physics = physics;
    // The rig's rim light backs off walls the rat faces (a ray against world colliders, P2-047).
    this.render.setFocusClearance((o, d, max) => physics.raycastWorld({ x: o.x, y: o.y, z: o.z }, { x: d.x, y: d.y, z: d.z }, max, false)?.toi ?? null);
    this.debugDraw = draw;
    const props = new PropWorld(physics, this.game.bus, built.root);
    this.props = props;
    this.liveInteractables = [...(built.interactables ?? [])];
    this.liveGnawables = [...(built.gnawables ?? [])];
    // P5-005: the region's currents join its water zones (a `current` zone pushes only a swimmer).
    this.water = new WaterZones(waterZonesOf(built.water, built.flows));
    this.flowIn = null;
    this.flowView?.dispose();
    this.flowView = (built.flows?.length ?? 0) > 0 ? new FlowView(built.root, built.flows ?? [], built.flowCues ?? {}) : null;
    this.rafts?.dispose();
    this.rafts = (built.rafts?.length ?? 0) > 0 ? new RaftField(built.rafts ?? [], physics, built.root) : null;
    this.belts = (built.belts?.length ?? 0) > 0 ? new BeltField(built.belts ?? []) : null;
    const belts = this.belts;
    props.belt = belts ? (x, y, z, half) => belts.velocityAt(x, y, z, half) : null;
    // P4-032: props that float (M28's pups) ride the live water: its surface over them and its flow there.
    props.water = (x, z, bottom) => {
      const s = this.water.surfaceAt(x, z);
      if (!s) return null;
      const at = this.water.sample([x, Math.max(bottom, s.zone.floorY), z]);
      return { surface: s.y, flow: at ? [at.flow[0], at.flow[1]] : [0, 0] };
    };
    // P4-012: a region that can flood starts dry; a mission (or the debug `water` command) raises it.
    this.waterLevel = built.risingWater ? new WaterLevel(built.risingWater.spec) : null;
    this.waterView = built.risingWater?.show ?? null;
    this.waterView?.(0);
    // P2-063: swing cords are drawn by the runtime (the held one bends at the rat's paws); the view lives under the region's
    // root, so the region's dispose sweep frees it.
    this.liveSwingCords = [...(built.swingCords ?? [])];
    this.liveFightTargets = [...(built.fightTargets ?? [])];
    this.cordView?.dispose();
    this.cordView = null;
    this.cordRoot = built.root;
    if (this.liveSwingCords.length > 0) {
      this.cordView = new SwingCordView(this.liveSwingCords);
      built.root.add(this.cordView.object);
    }
    // P3-017: the Thread-Line's hooks and zip lines are drawn by the runtime (under the region root like the cords).
    this.threadView?.dispose();
    this.threadView = null;
    if ((built.hooks?.length ?? 0) > 0 || (built.zipLines?.length ?? 0) > 0 || built.tailHold) {
      this.threadView = new ThreadLineView(built.hooks ?? [], built.zipLines ?? []);
      built.root.add(this.threadView.object);
    }
    // P2-064: spring launchers (a spoon launcher is drawn here and flips when it fires).
    this.launcherView?.dispose();
    this.launcherView = null;
    if ((built.launchers?.length ?? 0) > 0) {
      this.launcherView = new LauncherView(built.launchers ?? []);
      built.root.add(this.launcherView.object);
    }
    // P3-007: gas, heat and smoke. The drawing is built now (the load's warm up compiles it) when the region has any, or says
    // a script will spray gas here (`gasReady`).
    this.hazardView?.dispose();
    this.hazardView = null;
    const hazards = new HazardSystem(built, {
      bus: this.game.bus,
      rat: () => {
        const p = this.player?.snapshot();
        return p ? { pos: p.pos, stamina: p.stamina, knockedOut: p.knockedOut } : null;
      },
      setBreath: (hold) => {
        if (this.player) this.player.breathHold = hold;
      },
      cough: (radius) => this.player?.cough(radius),
      // P6-014, P6-019: what gas acts on besides Haru: the pups and the prisoners (`gas:contact`).
      actors: () => this.lineViews(),
    });
    this.hazards = hazards;
    if (hazards.any || built.gasReady) this.hazardView = new HazardView(built.root, hazards, built.groundY ?? 0);
    // P4-007: throwables (the throw press, the marker, flights, pepper puffs, firecrackers), under the region root.
    this.throws?.dispose();
    this.throws = new ThrowSystem(built.root, {
      bus: this.game.bus,
      physics,
      pressed: () => this.input.pressed('throw'),
      aimPose: () => {
        const p = this.player;
        if (!p) return null;
        p.rig.applyTo(this.aimCam);
        this.aimCam.updateMatrixWorld(true);
        const d = this.aimCam.getWorldDirection(new THREE.Vector3());
        const c = this.aimCam.position;
        return { pos: [c.x, c.y, c.z], dir: [d.x, d.y, d.z] };
      },
      player: () => {
        const p = this.player?.snapshot();
        if (!p) return null;
        const free = (p.mode === 'ground' || p.mode === 'balance') && p.carrying === null && !p.knockedOut && p.stun <= 0 && p.slip <= 0 && !this.cutscenePlaying;
        return { pos: p.pos, yaw: p.yaw, free };
      },
      item: () => this.throwItem(),
      use: (id) => {
        const it = this.throwItem();
        return !!it && it.id === id && this.pouch.use(id, it.max);
      },
      enabled: () => this.throwAllowed(),
      guards: () => this.guards,
      cats: () => this.cats,
      // P5-023: with nothing to throw, the marker shows where Ginko's distract would send her.
      allyAim: () => (this.ally?.wantsAim() ? { range: { min: ALLY.distract.min, max: ALLY.distract.max } } : null),
    });
    // P4-005: wind gusts (their masking joins the noise windows below; the dust is drawn under the root, compiled at the load).
    this.gustView?.dispose();
    this.gustView = null;
    const gusts = built.gusts && built.gusts.length > 0 ? new Gusts(built.gusts) : null;
    this.gusts = gusts;
    if (gusts) this.gustView = new GustView(built.root, gusts.zones);
    // P6-023: flying debris in typhoon zones. The ray stops a piece at anything solid on its path that no shelter lists.
    this.debrisView?.dispose();
    this.debrisView = null;
    this.debris = null;
    if (gusts && gusts.zones.some((z) => debrisCount(z) > 0)) {
      this.debris = new DebrisField(gusts.zones, (from, dir, dist) => physics.raycastWorld({ x: from[0], y: from[1], z: from[2] }, { x: dir[0], y: 0, z: dir[1] }, dist, true)?.toi ?? null);
      this.debrisView = new DebrisView(built.root);
    }
    const ctx: VerbContext = {
      bus: this.game.bus,
      climbables: built.climbables ?? [],
      poles: built.poles ?? [],
      balanceLines: built.balanceLines ?? [],
      swingCords: this.liveSwingCords,
      addSwingCord: (c) => this.addSwingCord(c),
      hooks: built.hooks ?? [],
      zipLines: built.zipLines ?? [],
      pullables: built.pullables ?? [],
      slides: built.slides ?? [],
      launchers: built.launchers ?? [],
      squeezeGaps: built.squeezeGaps ?? [],
      gnawables: this.liveGnawables,
      interactables: this.liveInteractables,
      props,
      hideSpots: built.hideSpots ?? [],
      // No Hide prompt over a story line (barks keep it) or where nobody hostile is around (the den). A guard that is already on to
      // something (suspicious, investigating, searching, chasing) lifts the line rule: Ginko's "get under the fridge, now" is a story line.
      // P3-033: a Dobu-kai rat tailing or hunting Haru counts as someone hostile on to him (M17's shutter gap and the vending
      // pockets): it lifts the line rule like a guard on the hunt.
      // P4-009: Shiro hunting counts the same (the hide spots are what his search learns).
      hideAvailable: () => this.rivalsOnHim() || this.cats?.hunting() === true || ((this.guards?.positions().length ?? 0) > 0 && (!this.storyLineUp || this.guards?.onTheHunt() === true)),
      canDrop: (id: string) => !this.heldCarry.has(id),
      humans: () => this.guards?.positions() ?? [],
      // P6-051, P6-019: a rat held by what is being chewed: the region's escort or a prisoner of the line.
      ratPos: (who) => (this.escort?.id === who ? (this.escort.info().pos as Vec3Tuple) : (this.prisoners?.posOf(who) ?? null)),
      // P4-055: the hide peek view frames these (humans with senses, then Shiro on the hunt).
      threats: () => [
        ...(this.guards?.threats().map((t) => ({ pos: t.pos, yaw: t.yaw, kind: 'human' as const, alert: t.alert, ambient: t.ambient, sitting: t.sitting })) ?? []),
        ...(this.cats?.hunting() ? this.cats.eyes().filter((e) => 'music' in e).map((e) => ({ pos: e.pos, yaw: 0, kind: 'cat' as const, alert: true, ambient: false, sitting: false })) : []),
      ],
      fightTargets: this.liveFightTargets,
      nonCombatants: () => [...(this.guards?.positions() ?? []), ...(this.cats?.eyes().map((e) => e.pos) ?? [])],
      fightOn: () => this.fightIds.size > 0,
      fightThreat: () => this.rivals?.threatIn() ?? null,
      killVolumes: (this.liveKillVolumes = [...(built.killVolumes ?? [])]),
      // A cutscene's look at (P2-032) wins over the objective glance (P7-226: it is a held look, not a glance).
      lookAt: () => this.lookOverride,
      objective: () => this.lookObjective ?? this.objectiveSource?.() ?? null,
      // P7-179: a mission's camera hint wins over the region's guide.
      cameraGuide: (f: Vec3Tuple, facing: number) => {
        if (this.camHint) return { yaw: this.camHint.yaw, hold: true as const };
        return built.cameraGuide?.(f, facing) ?? null;
      },
      // P4-029: the kitten on young Tetsu's trail stays in the follow camera's view.
      cameraFollower: () => this.kitten?.cameraTarget() ?? null,
      // P7-294: a counting man looking up near the rat: the camera may turn a little to show him (never against look input).
      cameraAttend: () => this.guards?.scanAttend() ?? null,
      // P5-029: in a boss fight the boss camera frames Gonzo, his grunts near Haru and the danger (BossHost.cameraFrame).
      cameraBoss: (f: Vec3Tuple) => this.bossCamFrame(f),
      ...(built.tubeAt ? { tubeAt: (f: Vec3Tuple, behind?: { yaw: number; dist: number }) => built.tubeAt?.(f, behind) ?? null } : {}),
      water: (f: Vec3Tuple) => this.water.sample(f),
      waterSurface: (x: number, z: number) => this.water.surfaceAt(x, z)?.y ?? null,
      // P6-026: the wind leaves a rat a cutscene stands on her mark (M46's quay: a gust took him off the lip mid scene).
      ...(gusts ? { gust: (f: Vec3Tuple) => (this.cutscenePlaying ? null : gusts.at(f, this.noiseWindows?.clock ?? 0)) } : {}),
      // P2B-015: the claw foley's floor: wet in rain where the region's floor gets wet, plus its puddles and grates.
      foley: { muted: () => this.cutscenePlaying, wet: () => (built.wetFloor ?? built.indoor !== true) && WEATHER_PRESETS[this.render.variant.weather].rain > 0, groundY: built.groundY, spots: built.foleySpots ?? [], ...(built.foleyDamp ? { damp: true } : {}) },
    };
    for (const spec of built.props ?? []) props.add(spec);
    // P3-008: the masking zones, scheduled ones on the region clock from 0 at the load (the rumble and the light band read them).
    const windows = new NoiseWindows([...(built.masking ?? []), ...(built.gusts ?? []).map(gustMaskingZone), ...(built.belts ?? []).map(beltZone)]);
    this.noiseWindows = windows;
    // P4-005: the cloth near a gust zone snaps and leans with it (the wind reads the gust near the rat on the region clock).
    windGustSync.at = gusts ? () => gustLevelAt(gusts.zones, this.player ? this.player.snapshot().pos : null, windows.clock) : null;
    noiseWindowSync.envelope = windows.scheduled ? (name) => windows.envelope(name) : null;
    noiseWindowSync.band = windows.scheduled ? (zone) => windows.bandCue(zone) : null;
    lightMotionSync.window = noiseWindowSync.band;
    // P2B-101: a region left behind still listens on the bus until it is disposed; its physics world is freed by then.
    const live = (): boolean => this.physics === physics;
    // P2B-103: the region listens through a scope of its own, released the moment it stops being current (a reload of the
    // same build takes the earlier scope off first).
    this.releaseRegionBus(built);
    const regionBus = new ScopedBus(this.game.bus);
    this.regionBuses.set(built, regionBus);
    built.onPhysics?.({
      bus: regionBus,
      removeStatics: (tag) => (live() ? physics.removeStatics(tag) : 0),
      addStatics: (descs) => void (live() && physics.addStatics(descs)),
      // P5-019: the region's own staff schedule moves its AI humans (the koban's officers and Mori).
      guards: {
        info: () => (live() ? (this.guards?.info() ?? []) : []),
        route: (id, route, mode) => live() && (this.guards?.route(id, route, mode) ?? false),
        sit: (id, seat) => live() && (this.guards?.sit(id, seat) ?? false),
        tipOff: (id, spots, max) => live() && (this.guards?.tipOff(id, spots, max) ?? false),
        remove: (id) => live() && (this.guards?.remove(id) ?? false),
        cameras: () => (live() ? (this.guards?.cameras ?? []).map((c) => ({ id: c.id, pos: c.pos, off: c.off })) : []),
        fogCamera: (id) => {
          const c = live() ? this.guards?.camera(id) : undefined;
          c?.turnOff('fogged');
          return !!c;
        },
      },
      // P5-027: a sinking platform's collider; the arena's flood current in and out of the live water.
      moveStatic: (tag, pos, rot) => live() && physics.moveStatic(tag, pos, rot),
      water: {
        set: (z) => void (live() && this.water.set(z)),
        remove: (id) => live() && this.water.remove(id),
      },
      // P6-029: the Kurosawa roof: a restart's bolts, Shiro on its slick and at its steel.
      gnawAmount: (id, k) => {
        if (live()) this.player?.setGnawAmount(id, k);
      },
      shiro: () => (live() ? (this.boss?.shiro ?? null) : null),
      warm: (objects) => this.render.holdPrograms(objects),
    });
    this.checkpointsSeen = new Set();
    this.lights.clear();
    for (const src of collectRegionLights(built.root)) this.lights.add(src);
    // P3-029: stealth only sources (the M16 van's headlights while their sweep shines).
    for (const src of built.stealthLights ?? []) this.lights.add(src);
    this.lightSampler.level = 0.5;
    const spawnName = opts.spawn ?? (opts.from ? this.manager.arrivalAnchor(built, opts.from) : undefined) ?? this.manager.arrivalAnchor(built, '');
    this.arrivalAnchorName = spawnName ?? null;
    const start = spawnName ? built.anchors[spawnName] : undefined;
    if (built.colliders.length > 0 && start) {
      const pos = 'pos' in start ? start.pos : start;
      const faceAt = opts.face ? built.anchors[opts.face] : undefined;
      const facePos = faceAt ? ('pos' in faceAt ? faceAt.pos : faceAt) : undefined;
      const faced = facePos ? yawToward([pos.x, pos.z], [facePos.x, facePos.z]) : null;
      const yaw = faced ?? opts.yaw ?? ('pos' in start ? start.yaw : 0);
      lap('physicsRest');
      const player = new PlayerSystem(physics, this.input, [pos.x, pos.y, pos.z], yaw, ratVariant, ctx, ahead);
      ahead = null;
      lap('player');
      // P2-108: the drawn meshes without colliders (a shrine's torii and plate, a nest rim) can hide the rat too; the camera
      // asks this index every frame and dithers them like a collider in the way.
      const t0 = performance.now();
      player.drawnOccluders = this.drawnIndexes.get(built) ?? DrawnOccluders.build(built.root);
      this.drawnIndexes.set(built, player.drawnOccluders);
      this.drawnIndexMs = performance.now() - t0;
      scene.add(player.object);
      scene.add(player.dust.object);
      // P2-115: the noise ring is a depth tested ring on the floor (it never draws over the rat), and the HUD measures the
      // rat's real screen box from its skinned body.
      this.noiseFx = new NoiseRingFx();
      scene.add(this.noiseFx.object);
      this.goalFx = new GoalRingFx();
      scene.add(this.goalFx.object);
      this.targetFx = new GoalRingFx(TARGET_RING_LOOK);
      scene.add(this.targetFx.object);
      this.teleFx = new GoalRingFx(TELEGRAPH_RING_LOOK);
      scene.add(this.teleFx.object);
      this.ratBox = new RatBodyBox(player.model.mesh, player.model.shapeKey);
      // A face anchor wins over the spawn anchor's own camera yaw and opening arm (its pitch still applies). The camera aim is
      // picked after the first physics step, when scene queries see the new colliders (P2-133, `applyAim`).
      this.pendingAim = null;
      if ('pos' in start && faced !== null) {
        if (start.pitch !== undefined) player.rig.snap(yaw, start.pitch);
        this.pendingAim = { yaw, face: opts.face ?? '', ...(start.pitch !== undefined ? { pitch: start.pitch } : {}) };
      } else if ('pos' in start) this.openingCamera(player, start);
      this.player = player;
      this.appliedCosmetics = {};
      this.applyCosmetics();
      this.applyGadget();
    }
    ahead?.dispose();
    lap('playerRest');
    this.setupGuards(built, scene, physics);
    this.setupCats(built, scene, physics);
    this.setupCrows(built, scene, physics);
    this.setupCrowd(built, scene);
    lap('actors');
    // P2-159: guards and cats between the camera and the rat are dithered like a wall (their materials are patched with
    // the region's at the load, or at the spawn for later ones).
    if (this.player) this.player.actorOccluders = (from, to) => (this.actorOccOff ? null : actorOnLines(this.actorOccluderList(), from, to));
    this.applyBuff();
    // P2-076: timed hazards (a connector's drip) run on the sim clock from the first step after the load.
    this.hazardLast = this.game.loop.simTime;
    this.dripLast = this.hazardLast;
    for (const h of built.hazards ?? []) h.start(this.hazardLast);
    // One fixed-step system: player intent, guards (they queue their next position), then the physics step, then latch the new position for rendering.
    this.afterLoad = { steps: [], poses: [] };
    this.profileN = AFTER_LOAD_PROFILE;
    this.game.profileSteps(AFTER_LOAD_PROFILE);
    this.stopStep = this.game.addSystem((dt) => {
      // Debug (P7-098): the first steps after a load are timed part by part (`region('loadProfile').after`).
      const lap = this.afterLoad && this.afterLoad.steps.length < this.profileN ? lapper() : null;
      // P3-008: noise windows first, so this step's noises are heard through the zones that mask now.
      if (this.noiseWindows?.ticks) this.applyNoiseWindowChanges(this.noiseWindows.step(dt));
      if (this.gusts) this.applyGustChanges();
      // P4-012: the rising water steps before the rat, who floats on its surface this step.
      if (this.waterLevel?.rising) {
        this.applyIslands(this.waterLevel.step(dt));
        this.syncWaterLevel();
      }
      this.player?.preStep(dt);
      lap?.('pre');
      this.guards?.step(dt);
      // P6-011: the raid's sprayers leave their clouds (after the men moved).
      this.raid?.step(dt);
      this.morning?.step(dt);
      this.cats?.step(dt);
      // P3-023: automatic doors and the like see the walkers and the rat before this step's physics.
      if (built.stepActors) built.stepActors(dt, this.guards?.positions() ?? [], this.player ? this.player.snapshot().pos : null);
      lap?.('actors');
      physics.step(dt);
      lap?.('physics');
      props.step(dt);
      lap?.('props');
      this.player?.postStep(dt);
      lap?.('post');
      if (this.player && !this.player.snapshot().knockedOut && stepHealth(this.health, dt)) this.game.bus.emit('player:heal', { pips: this.health.pips, max: this.health.max });
      this.applyFollowerHold();
      this.escort?.step(dt);
      this.pups?.step(dt);
      this.prisoners?.step(dt);
      // P4-011: the kitten follows Tetsu's trail after his step.
      this.kitten?.step(dt);
      // P5-023: Ginko (her commands, her trail, her trip) after Haru's step.
      this.ally?.step(dt);
      // P3-014: the rivals step after Haru (they read where he is now and bite through the damage bus).
      this.rivals?.step(dt);
      // P5-025: Gonzo after Haru too (his strikes read where Haru is now).
      this.boss?.step(dt);
      // P5-095: Gonzo's body is solid to Haru (he has no collider): Haru is pushed out of it.
      this.bossPushOut();
      // P5-027: the region's hazards on him (the arena's current slam) after his own step.
      if (built.stepBoss) built.stepBoss(dt, this.boss?.gonzo ?? null, this.rivals ? this.rivals.rats.filter((r) => r.mode !== 'gone').map((r) => r.feet) : []);
      // P3-007: gas (breath, cough), heat and pups in gas, after the player's step and its health.
      hazards.step(dt);
      // P4-007: the throw press (the rat's position after its step), the lobs, the puffs and the fuses.
      this.throws?.step(dt);
      // P4-006: the crows read where the rat is now; a strike goes through the damage API, then its knockback runs.
      this.crows?.step(dt);
      this.stepCrowTeachCam(dt);
      // P4-013: pedestrians walk their lanes (a kick goes through the knock below); the tail meter reads where both are now.
      this.crowd?.step(dt);
      // P6-023: the debris reads where the rat is now; a hit goes through the damage API and the knock below.
      this.stepDebris();
      this.stepCrowKnock(dt);
      // P4-034: a moving platform (the tilting neon sign) carries the rat standing on it.
      if (built.carryRat && this.player && !this.player.snapshot().knockedOut) {
        const to = built.carryRat(this.player.controller.feetPosition());
        if (to) this.player.controller.setFeet(to[0], to[1], to[2]);
      }
      // P5-005: the rafts drift, bob and sink in the same slot; the one the rat stands on carries him (turn included).
      this.stepRafts(dt);
      this.stepBelts(dt);
      this.stepFlowEnter();
      this.stepTail(dt);
      this.stepWater();
      if (this.pendingAim) {
        const a0 = performance.now();
        this.applyAim();
        if (this.loadProfile) this.loadProfile['aim'] = Math.round((performance.now() - a0) * 10) / 10;
      }
      lap?.('aim');
      if (this.player) this.lightSampler.step(dt, () => this.sampleLight(this.player?.snapshot().pos ?? [0, 0, 0]));
      lap?.('light');
      this.checkCheckpoints(built);
      this.stepHazards(built);
      this.stepDrips(built);
      this.stepCreatures(built);
      this.stepClutter(built, dt);
      this.stepBalls(built, dt);
      this.stepTrip();
      this.stepKnockout(dt, built);
      this.sampleMove(dt);
      if (lap && this.afterLoad) this.afterLoad.steps.push(lap('rest'));
      if (this.holdAt !== null && this.game.loop.simTime >= this.holdAt - 1e-6) {
        this.holdAt = null;
        this.game.setPaused(true, true);
      }
    }, 'region');
  }

  /** One movement probe sample after the physics step (only while a recording runs). */
  private sampleMove(dt: number): void {
    const p = this.player;
    if (!p) return;
    const snap = p.snapshot();
    const f = snap.pos;
    if (snap.grounded) this.moveSupport = f[1];
    const prev = this.movePrevFeet ?? f;
    this.movePrevFeet = [f[0], f[1], f[2]];
    if (!this.moveRec.recording) return;
    const pv = p.rig.pivotPoint;
    const mv = this.input.axis('move');
    const scr = this.ratScreenAt(p.rig.last.position, p.rig.last.quaternion, p.rig.last.fov, f, snap.yaw);
    const vel: Vec3Tuple = [(f[0] - prev[0]) / dt, (f[1] - prev[1]) / dt, (f[2] - prev[2]) / dt];
    const sample: MoveSample = {
      t: this.game.loop.simTime,
      feet: [f[0], f[1], f[2]],
      vel,
      speed: Math.hypot(vel[0], vel[2]),
      mode: snap.mode,
      grounded: snap.grounded,
      support: this.moveSupport,
      pivot: [pv.x, pv.y, pv.z],
      cam: [p.rig.last.position.x, p.rig.last.position.y, p.rig.last.position.z],
      fov: p.rig.last.fov,
      arm: p.rig.last.length,
      move: Math.min(1, Math.hypot(mv.x, mv.y)),
      jump: this.input.down('jump'),
      sneak: snap.sneaking,
      sprint: snap.sprinting,
      stamina: snap.stamina,
      screenY: scr && scr.visible && scr.h > 0 ? (scr.y0 + scr.y1) / 2 / scr.h : null,
      flip: snap.flipping,
      stun: snap.stun,
      slip: snap.slip,
      wet: snap.wet,
      landSlide: snap.landSlide,
      spine: p.spineFlexDeg(),
      speedFx: snap.speedFx,
      clip: snap.landClip,
      camYaw: p.rig.camYaw,
      camTarget: p.rig.yaw,
      camPitch: Math.asin(Math.max(-1, Math.min(1, this.probeFwd.set(0, 0, -1).applyQuaternion(p.rig.last.quaternion).y))),
      camGuard: p.rig.last.guard,
      camDrop: p.rig.last.drop,
      camAnchor: p.rig.last.anchor,
      camLift: p.rig.last.lift,
      pivotGoal: [p.rig.last.goal.x, p.rig.last.goal.y, p.rig.last.goal.z],
      fovGoal: p.rig.last.fovGoal,
      camShake: p.rig.shakeDeg,
      heading: Math.hypot(vel[0], vel[2]) > 0.05 ? Math.atan2(vel[0], vel[2]) : null,
      followRate: p.rig.follow.rate,
      lookIdle: Number.isFinite(p.rig.follow.lookIdle) ? p.rig.follow.lookIdle : null,
      yaw: snap.yaw,
      turn: p.turnKind,
      lifts: p.animator.loco.planner.lifts,
      slide: p.animator.loco.meter?.openDrift ?? 0,
      preset: movePresetName(),
      ...this.bodySample(p),
    };
    if (snap.mode === 'balance') {
      const bi = p.balanceInfo();
      if (bi.line) Object.assign(sample, { line: bi.line, roll: bi.lean, tailSide: bi.tailSide });
    }
    this.moveRec.push(sample);
  }

  /** P2-103: the body weight of this step and the drawn tail and ears (`MoveSample` body fields). */
  private bodySample(p: PlayerSystem): Pick<MoveSample, 'bank' | 'bankH' | 'lean' | 'drop' | 'recover' | 'squash' | 'gather' | 'tailYaw' | 'tailPitch' | 'ear'> {
    const b = p.bodyProbe();
    const t = p.model.tailTipAngles();
    const ear = p.model.rigInfo.index['earL'];
    const earBack = ear === undefined ? 0 : (-(p.animator.out.e[ear * 3] as number) * 180) / Math.PI;
    return { ...b, tailYaw: t.yaw, tailPitch: t.pitch, ear: earBack };
  }

  /** The rat as the guards' eyes see it: speed class, size and whether it sits in a hide spot. */
  private playerView(): PlayerView | null {
    const p = this.player?.snapshot();
    if (!p) return null;
    const movement = p.speed < 0.05 ? 'still' : p.sprinting ? 'sprint' : p.sneaking || p.mode === 'squeeze' ? 'sneak' : 'walk';
    // Hidden only while tucked into a spot with the hide verb (standing in one proves nothing).
    return { pos: p.pos, movement, scale: p.scale, hidden: p.hidden, reared: p.reared };
  }

  private setupGuards(built: BuiltRegion, scene: THREE.Scene, physics: PhysicsWorld): void {
    const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
      const a = built.anchors[name];
      if (!a) return null;
      return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
    };
    // Where a guard looks after losing the rat: the region's hide spots and the corners of its floor.
    const spots: SearchCandidate[] = (built.hideSpots ?? []).map((h) => ({ pos: [h.pos[0], h.pos[1], h.pos[2]] as Vec3Tuple, kind: 'hide' as const, id: h.id }));
    const floor = new THREE.Box3();
    for (const m of built.navSources ?? []) if (m.userData['nav'] === 'floor') floor.expandByObject(m);
    if (!floor.isEmpty()) spots.push(...cornersOf([floor.min.x, built.groundY ?? 0, floor.min.z], [floor.max.x, built.groundY ?? 0, floor.max.z]));
    // P2-020: carried lights (flashlights, bike headlights) register with the stealth sampler and borrow the region's
    // pooled carrier lights (built under its root, so the load's warm up compiled them).
    const guards = new GuardSystem(
      this.game.bus,
      physics,
      this.nav,
      scene,
      anchor,
      {
        player: () => this.playerView(),
        light: () => this.lightSampler.level,
        occluded: this.occluder(),
        // P3-007: smoke cover: sight through grill smoke counts x0.25.
        smoke: (from, to) => this.hazards?.sight(from, to) ?? 1,
        masking: () => this.noiseWindows?.zonesNow() ?? built.masking ?? [],
        searchSpots: () => spots,
        addLight: (src) => this.addLight(src),
        escort: () => this.escort?.view() ?? null,
        // P5-023: Ginko is seen as a rat (an ally target: a catch of her fails the mission).
        escorts: () => (this.ally ? [...this.lineViews(), ...this.ally.views()] : this.lineViews()),
        // P4-011: the kitten is only looked at (a human walks over to it), never chased.
        // P6-011: and the raid's lying oath scroll.
        curios: () => (this.raid ? [...(this.kitten?.views() ?? []), ...this.raid.curios()] : (this.kitten?.views() ?? [])),
        // P3-012: the exterminator's sprayer (a puff over a bait box, or at a rat he sees).
        // P6-011: in a raid every sprayer's cloud hides the rat (the smoke rule) as well as hurting him.
        spawnGas: (spec) => this.spawnGas(this.raid ? { ...spec, hides: true } : spec),
      },
      findCarrierLights(built.root),
      (g) => this.addGnawable(g),
    );
    this.guards = guards;
    if (AI_TRACE.on) guards.startTrace(built.id);
    // P2-025: the cones are drawn with the region's exposure boost in the post pass. They were tuned in the kitchen (boost 0.7):
    // a brighter night region (the arcade's 1.5) dims their colour back to that, or the fan reads as a sheet of pale ice.
    const boost = built.exposureBoost ?? 1;
    guards.setConeTint(boost > CONE_TUNED_BOOST && this.currentVariant().time !== 'day' ? CONE_TUNED_BOOST / boost : 1);
    // P2-164: what a mission said it adds here, built and compiled during the connector trip: the guards go to the guard
    // system, the stand-ins are held until the next load (their programs stay alive for the real copies).
    const pre = this.prebuilt;
    this.prebuilt = null;
    this.warmHeld?.dispose();
    this.warmHeld = null;
    if (pre && pre.built === built) {
      guards.adoptLooks(pre.looks);
      this.warmHeld = pre.warm;
    } else if (pre) {
      pre.looks.forEach((l) => l.dispose());
      pre.warm?.dispose();
    }
    for (const spec of built.actors ?? []) {
      // P4-006: crows go to the crow system (`setupCrows`).
      if (isCrowSpawn(spec)) continue;
      // P5-025: Gonzo goes to the boss host.
      if (isGonzoSpawn(spec)) {
        if (!this.ensureBoss()?.spawnFrom(spec)) console.warn(`actor ${spec.id}: missing anchor`);
        continue;
      }
      // P6-028: so does Shiro the boss.
      if (isShiroBossSpawn(spec)) {
        if (!this.ensureBoss()?.spawnShiroFrom(spec)) console.warn(`actor ${spec.id}: missing anchor`);
        continue;
      }
      const r = guards.spawn(spec);
      if (!r.guard && !r.camera && r.missing.length > 0) console.warn(`actor ${spec.id}: missing anchors ${r.missing.join(', ')}`);
    }
  }

  /** The rat as a cat sees it: the guards' view plus whether it is in a squeeze gap (cats cannot squeeze). */
  private catPlayerView(): CatPlayerView | null {
    const v = this.playerView();
    const p = this.player?.snapshot();
    if (!v || !p) return null;
    return { ...v, squeezed: p.mode === 'squeeze' };
  }

  private setupCats(built: BuiltRegion, scene: THREE.Scene, physics: PhysicsWorld): void {
    // P2-025: every region with a physics world gets a (maybe empty) cat system, so a mission can add a cat later (`spawnCats`).
    const cats = new CatSystem(this.game.bus, physics, scene, {
      player: () => this.catPlayerView(),
      light: () => this.lightSampler.level,
      occluded: this.occluder(),
      smoke: (from, to) => this.hazards?.sight(from, to) ?? 1,
      masking: () => built.masking ?? [],
      // P4-017: Dancing Bonito's one sniff per cat per mission.
      distract: (id) => this.catDistract.tryDistract(id, this.game.loop.simTime),
    });
    this.cats = cats;
    // P4-009: what Shiro senses and reads when a mission (or a debug op) sets him hunting.
    const hides = (built.hideSpots ?? []).map((h) => ({ id: h.id, pos: [h.pos[0], h.pos[1], h.pos[2]] as Vec3Tuple }));
    cats.shiroEnv = {
      player: () => this.shiroPlayerView(),
      light: () => this.lightSampler.level,
      occluded: this.occluder(),
      smoke: (from, to) => this.hazards?.sight(from, to) ?? 1,
      masking: () => this.noiseWindows?.zonesNow() ?? built.masking ?? [],
      plan: () => this.shiroPlanNow(),
      hideSpots: () => hides,
      memory: this.shiroMemory,
      distract: (id, now) => this.catDistract.tryDistract(id, now),
      now: () => this.game.loop.simTime,
    };
    this.shiroSpots = null;
    this.shiroDebugPlan = null;
    // P4-008: the cat nav (built on its first use, after a physics step: ray queries only see colliders after one; the
    // rays only see the world, never the cats' own bodies). The region's squeeze gaps and balance lines are barriers a
    // cat never uses.
    if (built.catNav) {
      const spec = built.catNav;
      const known = new Set((spec.barriers ?? []).map((b) => b.id));
      const barriers: CatBarrier[] = [...(spec.barriers ?? [])];
      for (const g of built.squeezeGaps ?? []) if (!known.has(g.id)) barriers.push({ id: g.id, kind: 'squeeze', a: g.a, b: g.b, size: g.height });
      for (const l of built.balanceLines ?? []) {
        const a = l.points[0];
        const b = l.points[l.points.length - 1];
        if (a && b && !known.has(l.id)) barriers.push({ id: l.id, kind: 'wire', a, b, size: l.radius });
      }
      // The exact segment (the sight occluder keeps a 4 cm margin off its ends: the nav's arc is cut into short pieces).
      const blocked = (from: Vec3Tuple, to: Vec3Tuple): boolean => {
        const dx = to[0] - from[0];
        const dy = to[1] - from[1];
        const dz = to[2] - from[2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-5) return false;
        return physics.raycastWorld({ x: from[0], y: from[1], z: from[2] }, { x: dx / d, y: dy / d, z: dz / d }, d, false) !== null;
      };
      cats.navFactory = () => new CatNav({ surfaces: spec.surfaces, barriers }, blocked);
    }
    for (const spec of built.cats ?? []) cats.spawn(spec);
    for (const spec of built.catWalkers ?? []) cats.spawnWalker(spec);
  }

  /**
   * P4-006: the region's crows (`ActorSpawn` kind crow from `BuiltRegion.actors`; a mission adds its own through
   * `spawnActors`). Every region with a physics world gets a (maybe empty) crow system. Crows see the rat in the open: no
   * collider within 0.6 m over it (a ray up), not hidden or squeezed, and a clear line to the crow.
   */
  private setupCrows(built: BuiltRegion, scene: THREE.Scene, physics: PhysicsWorld): void {
    const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
      const a = built.anchors[name];
      if (!a) return null;
      return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
    };
    const occluded = this.occluder();
    const crows = new CrowSystem(this.game.bus, scene, anchor, {
      rat: () => {
        const p = this.player;
        if (!p) return null;
        const s = p.snapshot();
        return { pos: s.pos, hidden: s.hidden, squeezed: s.mode === 'squeeze' || s.mode === 'hide', dodging: p.combatAct === 'dodge', knockedOut: s.knockedOut, onLine: s.mode === 'balance' };
      },
      covered: (feet, h) => physics.raycastWorld({ x: feet[0], y: feet[1] + 0.03, z: feet[2] }, { x: 0, y: 1, z: 0 }, h - 0.03, false) !== null,
      blocked: (from, to) => occluded(from, to),
      floorAt: (x, z, fromY) => {
        const hit = physics.raycastWorld({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }, 40, false);
        return hit ? hit.point.y : null;
      },
      night: () => this.currentVariant().time === 'night',
      onHit: (id, e) => this.crowStrike(id, e),
    });
    this.crows = crows;
    for (const spec of built.actors ?? []) {
      if (!isCrowSpawn(spec)) continue;
      const r = crows.spawn(spec);
      if (!r.crow && r.missing.length > 0) console.warn(`actor ${spec.id}: missing anchors ${r.missing.join(', ')}`);
    }
  }

  /**
   * P4-006: a crow's strike landed on the rat (GAME.md "Chapter 3 systems", Crows): 1 pip through the damage API (a dodge's
   * invulnerable window still blocks it), the carried item dropped where it stands, and a 0.5 m knockback along the dive
   * over 0.25 s (`stepCrowKnock`).
   */
  private crowStrike(id: string, e: CrowEvent): void {
    const p = this.player;
    if (!p) return;
    const r = this.damagePlayer(CROW.hit.damage, `crow:${id}`);
    if (!r || r.blocked === 'invulnerable') return;
    const s = p.snapshot();
    const dir = e.dir ?? [Math.sin(s.yaw), Math.cos(s.yaw)];
    const carried = p.carriedId();
    if (carried && this.props && !r.knockout) {
      // The item falls out of the mouth beside the rat (the drop the player would make, without the press).
      const at: Vec3Tuple = [s.pos[0] - dir[0] * 0.06, s.pos[1] + 0.03, s.pos[2] - dir[1] * 0.06];
      p.debugCarry(null);
      this.props.drop(carried, at, s.yaw);
      this.game.bus.emit('item:drop', { id: carried, pos: at });
      this.game.bus.emit('sfx:play', { id: 'sfx_capsule_drop', pos: at, gain: 0.8 });
    }
    if (!r.knockout) this.crowKnock = { dir: [dir[0], dir[1]], left: CROW.hit.knock };
  }

  /**
   * P7-178: a taught crow dive (M22's first, `MissionScriptHost.crowTeach`): crow `id`, locking on the rat now, holds its lock
   * `hold` s longer, every other crow waits `calm` s, and the camera looks up at it (`weight` of the way). False
   * when it cannot (no such crow locking, another crow diving).
   */
  /** P7-179: sets or clears the mission's camera hint (`camHint`). */
  cameraHint(h: { yaw: number } | null): void {
    this.camHint = h ? { yaw: h.yaw } : null;
  }

  /** P7-207: every flying crow drops a lock and waits at least `secs` s (`MissionScriptHost.crowsCalm`). */
  crowsCalm(secs: number): void {
    this.crows?.calmAll(secs);
  }

  crowTeach(o: { id: string; hold: number; calm: number; weight?: number }): boolean {
    if (!this.crows?.teach(o.id, o.hold, o.calm)) return false;
    this.crowTeachCam = { id: o.id, t: 0, weight: Math.min(1, Math.max(0, o.weight ?? 0.8)) };
    return true;
  }

  /**
   * P7-178: the taught dive's look up, one fixed step: the view aims at the crow while it locks (the held lock the line is read
   * in) and into the start of its stoop (`TEACH_CAM.diveU`), then lets go (the rig eases back to the rat and the shadow). Over
   * early on a lost lock (cover) or a knock out.
   */
  private stepCrowTeachCam(dt: number): void {
    const k = this.crowTeachCam;
    const p = this.player;
    if (!k || !p) return;
    k.t += dt;
    const b = this.crows?.get(k.id)?.brain;
    const on = !!b && (b.mode === 'lock' || (b.mode === 'dive' && (b.diveU ?? 1) < TEACH_CAM.diveU));
    if (!b || !on || k.t >= TEACH_CAM.max || p.snapshot().knockedOut) {
      p.rig.setShot(null);
      this.crowTeachCam = null;
      return;
    }
    // P7-207: from between the ladder's grab rails (or any wall at the rat's back) the look up framed half the picture on a
    // rail and the hut wall: the view's pivot slides out toward the crow (eased), held short of any wall on the way.
    if (!k.off) {
      const f = p.controller.feetPosition();
      const dx = b.pos[0] - f[0];
      const dz = b.pos[2] - f[2];
      const len = Math.hypot(dx, dz);
      const dir = len > 0.05 ? { x: dx / len, z: dz / len } : { x: Math.sin(p.rig.camYaw), z: Math.cos(p.rig.camYaw) };
      const hit = this.physics?.raycastWorld({ x: f[0], y: f[1] + 0.2, z: f[2] }, { x: dir.x, y: 0, z: dir.z }, TEACH_CAM.slide + TEACH_CAM.wallGap, false) ?? null;
      const d = hit ? Math.max(0, hit.toi - TEACH_CAM.wallGap) : TEACH_CAM.slide;
      k.off = [dir.x * d, TEACH_CAM.rise, dir.z * d];
    }
    p.rig.setShot({ lookAt: [b.pos[0], b.pos[1], b.pos[2]], weight: k.weight, easeOut: true, outTau: TEACH_CAM.outTau, pivotOffset: k.off, easeOffset: true });
  }

  /** P7-178 read only: the taught dive's look up now (crow, time, length), or null. */
  crowTeachInfo(): { id: string; t: number; weight: number } | null {
    const k = this.crowTeachCam;
    return k ? { id: k.id, t: Math.round(k.t * 1000) / 1000, weight: k.weight } : null;
  }

  /** P4-006: the knockback, a few cm a step on the floor (never through a wall; stops when the rat leaves the floor). */
  private stepCrowKnock(dt: number): void {
    const k = this.crowKnock;
    const p = this.player;
    const physics = this.physics;
    if (!k || !p || !physics) return;
    const s = p.snapshot();
    if (s.knockedOut || s.mode !== 'ground') {
      this.crowKnock = null;
      return;
    }
    const want = Math.min(k.left, (k.rate ?? CROW.hit.knock / CROW.hit.knockTime) * dt);
    const f = p.controller.feetPosition();
    const hit = physics.raycastWorld({ x: f[0], y: f[1] + 0.04, z: f[2] }, { x: k.dir[0], y: 0, z: k.dir[1] }, want + 0.07, false);
    const d = hit ? Math.max(0, hit.toi - 0.07) : want;
    if (d > 1e-5) p.controller.setFeet(f[0] + k.dir[0] * d, f[1], f[2] + k.dir[1] * d);
    k.left -= want;
    if (k.left <= 1e-6 || d < want * 0.5) this.crowKnock = null;
  }

  /**
   * P4-013: the region's pedestrians: a (maybe empty) crowd system on every region with a physics world, the region's crowd
   * spawned at load when its `crowd` has a count. A kick pushes the rat with the crow knock's mover (0.4 m over 0.2 s).
   */
  private setupCrowd(built: BuiltRegion, scene: THREE.Scene): void {
    const crowd = new CrowdSystem(this.game.bus, scene, {
      rat: () => {
        const p = this.player;
        const v = this.playerView();
        if (!p || !v) return null;
        const s = p.snapshot();
        return { pos: s.pos, vel: [0, 0], open: s.grounded && !s.hidden && !s.knockedOut && s.mode === 'ground', movement: v.movement, hidden: v.hidden, scale: v.scale, reared: v.reared === true };
      },
      light: () => this.lightSampler.level,
      occluded: this.occluder(),
      kick: (dir, dist, time) => {
        if (this.player?.snapshot().knockedOut) return;
        this.crowKnock = { dir: [dir[0], dir[1]], left: dist, rate: dist / time };
      },
    });
    crowd.onSpawn = (o) => installOccluderDither(o);
    this.crowd = crowd;
    if (built.crowd?.count) crowd.spawn({ lanes: built.crowd.lanes, count: built.crowd.count, seed: built.crowd.seed ?? built.id });
  }

  /** P4-031 (`MissionScriptHost.crowd`): where the pedestrians walk now (the ones waiting out of sight left out). */
  crowdPositions(): Vec3Tuple[] {
    return (this.crowd?.info() ?? []).filter((p) => !p.away).map((p) => [p.pos[0], p.pos[1], p.pos[2]] as Vec3Tuple);
  }

  /** P4-013 mission hook: puts a crowd on lanes (default the region's). Returns the remover. */
  spawnCrowd(spec: Partial<CrowdSpec> & { count: number }): () => void {
    const sys = this.crowd;
    const lanes = spec.lanes ?? this.built?.crowd?.lanes ?? [];
    if (!sys || lanes.length === 0) return () => undefined;
    const ids = sys.spawn({ lanes, count: spec.count, seed: spec.seed ?? this.built?.crowd?.seed ?? this.built?.id ?? 'crowd' });
    return () => {
      if (this.crowd === sys) for (const id of ids) sys.remove(id);
    };
  }

  /** P4-013: HUD eyes for pedestrians whose meter fills (none while they have not noticed anything). */
  crowdEyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple }> {
    return this.crowd?.eyes() ?? [];
  }

  /**
   * P4-013: one step of the tail meter. The tailed man is the region's guard with `tail` (the first one); a meter is made for
   * him (a fresh one unless the last one waits for him over a hand over), and fed the rat and his eyes. He reaching his last
   * point with a hand over pauses it.
   */
  private stepTail(dt: number): void {
    let g: Guard | null = null;
    if (this.guards) for (const x of this.guards.guards) if (x.tailWalk) { g = x; break; }
    const tw = g?.tailWalk ?? null;
    if (g && tw) {
      const t = this.tail;
      if (g !== this.tailGuard) {
        // A man spawned again after a hand over picks up the waiting meter; anyone else (a restart, a new man) starts fresh.
        if (t && t.id === g.spec.id && t.handover && !t.meter.failed && !tw.ended) t.resume();
        else this.tail = new TailTracker(g.spec.id, this.game.bus);
        this.tailGuard = g;
      }
      const tr = this.tail;
      if (tr && tw.ended && tw.spec.handover && !tr.handover) tr.ended(tw.spec.handover);
    }
    // He left without a hand over (a mission took him out): no meter any more.
    if (!g && this.tail && !this.tail.handover) {
      this.tail = null;
      this.tailGuard = null;
    }
    const tr = this.tail;
    if (!tr) return;
    const s = this.player?.snapshot();
    const sn = g?.senses();
    tr.step(
      dt,
      s ? { pos: s.pos, hidden: s.hidden, lean: s.mode === 'balance' ? s.yaw : null } : null,
      g && sn ? { id: g.spec.id, pos: g.pos, yaw: g.gaze(), state: g.tailWalk?.aiState ?? 'patrol', cone: { half: sn.visionHalfAngleDeg, range: sn.visionRange }, eyeHeight: sn.eyeHeight, band: g.band() } : null,
      this.occluder(),
    );
  }

  /** P6-014: the gas cycle ring for the chamber nearest the rat (within 3 m), or null. */
  gasCycleHud(): GasRingHud | null {
    const h = this.hazards;
    if (!h || h.chambers.length === 0 || !this.player) return null;
    const p = this.player.snapshot();
    if (p.knockedOut) return null;
    return gasRingHud(h.chambers, p.pos, h.clock);
  }

  /** P4-013: the tail meter now (the HUD's eye and bands), or null when nobody is tailed. */
  tailInfo(): TailInfo | null {
    return this.tail?.info() ?? null;
  }

  /**
   * P2-025 mission hook: adds cats to the current region (M05's alley cat sleeps on the crates; the region itself has none,
   * so free roam stays quiet). Returns the remover, a no-op once the region changed.
   */
  spawnCats(list: readonly CatSpawn[]): () => void {
    const sys = this.cats;
    if (!sys) return () => undefined;
    const made: string[] = [];
    for (const spec of list) {
      const c = sys.spawn(spec);
      if (!c) continue;
      // Patch its materials for the see-through dither now (as a guard spawned by a mission), so they compile once.
      installOccluderDither(c.object);
      made.push(spec.id);
    }
    return () => {
      if (this.cats !== sys) return;
      for (const id of made) sys.remove(id);
    };
  }

  /**
   * P2-029 mission hook: an escort (Kobu) that follows the player on his trail in this region, replacing any earlier one.
   * Returns the remover (a no-op once the region changed). Needs a player and a physics world.
   */
  spawnEscort(spec: EscortSpec): () => void {
    const physics = this.physics;
    const built = this.built;
    const scene = built?.root.parent ?? null;
    if (!physics || !built || !scene || !this.player) return () => undefined;
    this.escort?.dispose();
    const esc = new EscortSystem(spec, {
      bus: this.game.bus,
      physics,
      scene,
      climbables: () => built.climbables ?? [],
      leader: () => this.leaderFrame(),
      sampleLight: (pos) => this.sampleLight(pos),
    });
    this.escort = esc;
    return () => {
      if (this.escort !== esc) return;
      esc.dispose();
      this.escort = null;
    };
  }

  /** P2-029: read only snapshot of the escort, or null when there is none. */
  escortInfo(): EscortInfo | null {
    return this.escort?.info() ?? null;
  }

  /**
   * P3-016 mission hook: the group escort (up to four pups in their nests, gathered by a squeak) in this region, replacing
   * any earlier one. Returns the remover (a no-op once the region changed). Needs a player and a physics world.
   */
  spawnPups(spec: PupSquadSpec): () => void {
    const physics = this.physics;
    const built = this.built;
    const scene = built?.root.parent ?? null;
    if (!physics || !built || !scene || !this.player) return () => undefined;
    this.pups?.dispose();
    const sys = new PupEscortSystem(spec, {
      bus: this.game.bus,
      physics,
      scene,
      climbables: () => built.climbables ?? [],
      leader: () => this.leaderFrame(),
      sampleLight: (pos) => this.sampleLight(pos),
    });
    this.pups = sys;
    return () => {
      if (this.pups !== sys) return;
      sys.dispose();
      this.pups = null;
    };
  }

  /**
   * P6-019 mission hook: the mass escort (up to eight prisoners in the region, called by a squeak, or `follow`: already in the line
   * behind Haru), replacing any earlier one. It rides the region's belts. In the Kujo facility the caged prisoners (stage props of
   * `CagedRats`) are staged away while it lives. Returns the remover (a no-op once the region changed).
   */
  spawnPrisoners(spec: PupSquadSpec): () => void {
    const physics = this.physics;
    const built = this.built;
    const scene = built?.root.parent ?? null;
    if (!physics || !built || !scene || !this.player) return () => undefined;
    this.prisoners?.dispose();
    const belts = this.belts;
    const sys = new PrisonerEscortSystem(
      spec,
      {
        bus: this.game.bus,
        physics,
        scene,
        // They never climb: no surface work for a climbable.
        climbables: () => [],
        leader: () => this.leaderFrame(),
        sampleLight: (pos) => this.sampleLight(pos),
      },
      belts
        ? (pos) => {
            const b = belts.at(pos);
            return b ? { id: b.id, speed: beltSpeed(b), velocity: beltVelocity(b) } : null;
          }
        : null,
    );
    this.prisoners = sys;
    if (built.id === 'kujo_facility') built.cutsceneStage?.({ kujo: { prisoners: false } });
    return () => {
      if (this.prisoners !== sys) return;
      sys.dispose();
      this.prisoners = null;
      if (built.id === 'kujo_facility') built.cutsceneStage?.({ kujo: { prisoners: true } });
    };
  }

  /** The rats of the group escorts as guards and hazards read them. */
  private lineViews(): EscortView[] {
    const pups = this.pups?.views() ?? [];
    return this.prisoners ? [...pups, ...this.prisoners.views()] : pups;
  }

  /**
   * P3-014 mission hook: Dobu-kai rival rats in this region (`actors/dobu`: an id already here is replaced). Returns the
   * remover (a no-op once the region changed). Needs a player and a physics world.
   */
  spawnRivals(list: readonly RivalSpec[]): () => void {
    const sys = this.ensureRivals();
    if (!sys) return () => undefined;
    const ids = sys.spawn(list).map((r) => r.id);
    return () => {
      if (this.rivals !== sys) return;
      for (const id of ids) sys.remove(id);
    };
  }

  /** The region's rival system (made on first use: a spawn, or a load whose mission adds rivals later, P4-050). */
  private ensureRivals(): RivalSystem | null {
    const physics = this.physics;
    const built = this.built;
    const scene = built?.root.parent ?? null;
    if (!physics || !built || !scene || !this.player) return null;
    if (!this.rivals) {
      this.rivals = new RivalSystem({
        bus: this.game.bus,
        physics,
        scene,
        foe: () => {
          const pl = this.player;
          const p = pl?.snapshot();
          if (!p || !pl) return null;
          // P5-006: how he moves (the camp's eyes use the guards' movement classes).
          const view = this.playerView();
          return { pos: p.pos, yaw: p.yaw, hidden: p.hidden, out: p.knockedOut, squeezing: p.mode === 'squeeze', dodging: pl.combatAct === 'dodge', speed: p.speed, ...(view ? { movement: view.movement, reared: view.reared === true } : {}) };
        },
        leader: () => this.leaderFrame(),
        balanceLines: built.balanceLines ?? [],
        addTarget: (t) => this.addFightTarget(t),
        squeezeGaps: built.squeezeGaps ?? [],
        bounds: built.ratNav,
        floorY: built.groundY ?? 0,
        // P5-028: more nav areas (the storm drains arena): a spawn inside one gets that area's grid.
        ...(built.ratNavAreas ? { areas: built.ratNavAreas } : {}),
        // P5-006 camp stealth: Haru's light (the 10 Hz sample), the masking now, the stealth light registry, the sentry lamps.
        light: () => this.lightSampler.level,
        masking: () => this.noiseWindows?.zonesNow() ?? built.masking ?? [],
        addLight: (src) => this.addLight(src),
        lamps: findSentryLamps(built.root),
        // The guards' cone colour rule (P2-025).
        coneTint: (built.exposureBoost ?? 1) > CONE_TUNED_BOOST && this.currentVariant().time !== 'day' ? CONE_TUNED_BOOST / (built.exposureBoost ?? 1) : 1,
        // P5-012: Haru's bottle-cap shield judges a strike before its damage.
        guard: (kind, from, by) => this.player?.guardStrike(kind, from, by) ?? 'none',
        // P5-027: the region slows them (the arena's flood).
        ...(built.actorSpeedMul ? { speedMul: (feet: Vec3Tuple) => built.actorSpeedMul?.(feet, 'rival') ?? 1 } : {}),
        // P7-185: the models the load built ahead (`runtimeActors` rivals with a `pool`).
        takeModel: (kind, carry) => this.standIns?.takeRival(kind, carry) ?? null,
      });
    }
    return this.rivals;
  }

  /** P5-025: the region's boss host (made on first use: a spawn). Needs a physics world and a built region. */
  private ensureBoss(): BossHost | null {
    const physics = this.physics;
    const built = this.built;
    const scene = built?.root.parent ?? null;
    if (!physics || !built || !scene) return null;
    if (!this.boss) {
      this.boss = new BossHost({
        bus: this.game.bus,
        physics,
        scene,
        foe: () => {
          const p = this.player?.snapshot();
          return p ? { pos: p.pos, yaw: p.yaw, grounded: p.grounded, out: p.knockedOut } : null;
        },
        damage: (n, source) => this.damagePlayer(n, source),
        guard: (kind, from, by) => this.player?.guardStrike(kind, from, by) ?? 'none',
        addTarget: (t) => this.addFightTarget(t),
        warm: (objects) => this.render.holdPrograms(objects),
        anchor: (name) => this.anchorPose(name),
        // P5-027: the region slows him (the arena's flood).
        ...(built.actorSpeedMul ? { speedMul: (feet: Vec3Tuple) => built.actorSpeedMul?.(feet, 'boss') ?? 1 } : {}),
        // P5-028: the brain's world: the arena, the grunts (the region's rivals), Haru back at a phase start.
        arena: () => this.built?.bossArena ?? null,
        // P7-147: his floor marks lie on the arena's drawn water, not under it.
        markY: (p: Vec3Tuple) => this.built?.bossArena?.markY?.(p) ?? p[1],
        rivals: () => this.ensureRivals(),
        resetHaru: (pose) => this.resetHaruAt(pose.pos, pose.yaw),
        // P6-028: Shiro's pin: Haru cannot move or act under the paw (a short stun, renewed each step, so a struggle lets go at once).
        pinHaru: (on) => this.pinHaru(on),
        struggle: () => this.input.pressed('attack') || this.input.pressed('jump') || this.input.pressed('dodge') || this.input.pressed('interact'),
        tailHold: () => this.tailHoldWorld(),
        shiroArena: () => this.built?.shiroArena ?? null,
        gustNow: () => this.gustNow(),
        windClock: (t) => {
          const nw = this.noiseWindows;
          if (nw) this.applyNoiseWindowChanges(nw.setClock(t));
        },
      });
    }
    return this.boss;
  }

  /** P6-031: the typhoon gust now, on the region clock: the first zone's push and warning. */
  private gustNow(): { level: number; warn: number } {
    const z = this.gusts?.zones[0];
    const g = z && this.noiseWindows ? gustStateAt(z, this.noiseWindows.clock) : null;
    return { level: g?.level ?? 0, warn: g?.warn ?? 0 };
  }

  /** P6-030: what the tail hold reads and does here. */
  private tailHoldWorld(): { spot: TailHoldSpot; env: TailHoldEnv } | null {
    const spot = this.built?.tailHold;
    const scene = this.built?.root;
    if (!spot || !scene) return null;
    return {
      spot,
      env: {
        bus: this.game.bus,
        scene,
        gadgetDown: () => this.input.down('gadget'),
        gadgetPressed: () => this.input.pressed('gadget'),
        stick: () => ({ move: this.input.axis('move').x, look: this.input.axis('look').x, pad: this.input.lastDevice === 'gamepad' }),
        toggle: () => settings.access.lineHoldToggle,
        gust: () => this.gustNow(),
        canAct: () => !this.cutscenePlaying && this.player?.snapshot().knockedOut !== true,
        lend: () => this.lendGadget(THREAD_LINE),
        hold: () => this.player?.stagger(0.05),
        brace: (how) => this.player?.setLineBrace(how),
        placeHaru: (pos, yaw) => this.resetHaruFor(pos, yaw),
        paws: () => this.player?.bracedPaws ?? null,
        camera: (pose) => this.setCutsceneCamera(pose),
        aspect: () => this.world?.camera.aspect ?? 16 / 9,
        warm: (objects) => this.render.holdPrograms(objects),
      },
    };
  }

  /** P6-030: Haru at a spot of the tail hold (the camera stays as it is: the run owns it). */
  private resetHaruFor(pos: Vec3Tuple, yaw: number): void {
    this.player?.place([pos[0], pos[1], pos[2]], yaw, CAMERA.pitch.default);
  }

  /** P6-028: Haru held under Shiro's paw (the cower pose, no move, no act), or let go. */
  private pinHaru(on: boolean): void {
    const p = this.player;
    if (!p) return;
    if (on) p.stagger(0.05);
    this.setPlayerPose(on ? 'cower' : null);
  }

  /** P5-028: Haru back at a boss phase's start: placed, full pips, the knock out over, the camera his. */
  private resetHaruAt(pos: Vec3Tuple, yaw: number): void {
    const p = this.player;
    if (!p) return;
    this.crowKnock = null;
    this.knockoutT = 0;
    p.place([pos[0], pos[1], pos[2]], yaw, CAMERA.pitch.default);
    fillHealth(this.health);
    if (this.world) this.world.manualCamera = false;
  }

  /** P5-095: pushes Haru out of Gonzo's body (a capsule along his heading; `bodyPushOut`), never into a wall. */
  private bossPushOut(): void {
    const b = this.boss?.solidBody();
    const p = this.player;
    if (!b || !p || !this.physics) return;
    const s = p.snapshot();
    if (s.knockedOut || s.hidden || (s.mode !== 'ground' && s.mode !== 'swim')) return;
    const f = p.controller.feetPosition();
    const push = bodyPushOut(b.feet, b.yaw, [f[0], f[1], f[2]], s.yaw ?? null, b.solid);
    if (!push) return;
    if (b.edges) {
      // P6-060: on a roof the rim and the walls win: each floor axis of the push goes as far as it may, so the part along a rim or a wall still moves him.
      if (this.pushRoom(f, push[0], push[1]) >= Math.hypot(push[0], push[1]) - 1e-6) p.controller.setFeet(f[0] + push[0], f[1], f[2] + push[1]);
      else {
        const x = Math.sign(push[0]) * this.pushRoom(f, push[0], 0);
        const z = Math.sign(push[1]) * this.pushRoom([f[0] + x, f[1], f[2]], 0, push[1]);
        if (Math.abs(x) + Math.abs(z) > 1e-5) p.controller.setFeet(f[0] + x, f[1], f[2] + z);
      }
    } else {
      const step = this.wallRoom(f, push[0], push[1]);
      if (step > 1e-5) {
        const d = Math.hypot(push[0], push[1]);
        p.controller.setFeet(f[0] + (push[0] / d) * step, f[1], f[2] + (push[1] / d) * step);
      }
    }
    this.bossPushes++;
  }

  /** P5-095: how far (m) the rat at `f` may go along (dx, dz), its length the most, before a wall. */
  private wallRoom(f: Vec3Tuple, dx: number, dz: number): number {
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return 0;
    const hit = this.physics?.raycastWorld({ x: f[0], y: f[1] + 0.04, z: f[2] }, { x: dx / d, y: 0, z: dz / d }, d + 0.04, false);
    return hit ? Math.max(0, hit.toi - 0.04) : d;
  }

  /** P6-060: `wallRoom` that also keeps floor under the rat's front, as the wind's edge guard does (`gustPush`). A wall ahead reads as floor here: `wallRoom` has it. */
  private pushRoom(f: Vec3Tuple, dx: number, dz: number): number {
    const room = this.wallRoom(f, dx, dz);
    const d = Math.hypot(dx, dz);
    if (room < 1e-6) return 0;
    const ahead = GUST.edgeAhead + RAT_BODY.radius;
    for (let k = 4; k > 0; k--) {
      const step = (room * k) / 4;
      const at = (step + ahead) / d;
      if (this.physics?.raycastWorld({ x: f[0] + dx * at, y: f[1] + 0.03, z: f[2] + dz * at }, { x: 0, y: -1, z: 0 }, 0.03 + GUST.edgeDrop, false)) return step;
    }
    return 0;
  }

  /** P5-095: pushes of Haru out of Gonzo's body so far (the debug read). */
  private bossPushes = 0;

  /** P5-025: the boss bar's state (Gonzo with his fight on), or null. */
  /** P5-029: the fixed arena camera of the negative control (`region('bossCam', {fixed})`), or null. */
  private bossCamFixed: { pos: Vec3Tuple; target: Vec3Tuple; fov: number } | null = null;

  /** P5-029: what the boss camera frames (null outside a boss fight, and while the fixed control camera holds). */
  private bossCamFrame(f: Vec3Tuple): BossFrameIn | null {
    if (this.bossCamFixed || !this.boss) return null;
    const fr = this.boss.cameraFrame(f, (id) => {
      const r = this.rivals?.get(id);
      return r ? { feet: r.feet, alive: r.alive(), winding: r.engaged() && r.brain.phase === 'windup' } : null;
    });
    return fr && this.missionTracker ? { ...fr, hud: [BOSS_CAM.tracker] } : fr;
  }

  /** P5-033: a mission's step tracker is on screen (a mission objective up): the boss framing keeps off it. */
  private missionTracker = false;
  /** P6-033: staging, `region('bossCam', {subtitle})`. */
  private bossSubtitle = false;

  /**
   * P5-029 read only: the boss fight's actors as the live camera sees them (`region('bossCam')`): Haru, Gonzo and every grunt
   * of his alive, each with its distance from Haru, its NDC centre (x right, y up), its NDC box (the rat box's 8 corners,
   * Gonzo's at his scale), its CSS pixel box, `front` (all of it before the camera) and `safe` (the centre inside
   * `BOSS_CAM.probeSafe`); the valve Haru turns and the water line at Haru (the flood's surface) the same way; the rig's plan.
   */
  bossCamProbe(): Record<string, unknown> | null {
    const w = this.world;
    const p = this.player;
    if (!w || !p) return null;
    const cam = w.camera;
    cam.updateMatrixWorld();
    const W = this.render.renderer.domElement.clientWidth || window.innerWidth;
    const H = this.render.renderer.domElement.clientHeight || window.innerHeight;
    const v = new THREE.Vector3();
    const r3 = (x: number): number => Math.round(x * 1000) / 1000;
    const S = BOSS_CAM.probeSafe;
    const haruFeet: Vec3Tuple = [p.object.position.x, p.object.position.y, p.object.position.z];
    const ndc = (q: Vec3Tuple): { x: number; y: number; front: boolean } => {
      v.set(q[0], q[1], q[2]).applyMatrix4(cam.matrixWorldInverse);
      const front = v.z < -0.02;
      v.set(q[0], q[1], q[2]).project(cam);
      return { x: v.x, y: v.y, front };
    };
    const corners = (feet: Vec3Tuple, yaw: number, scale: number): Vec3Tuple[] =>
      ratBoxCorners([0, 0, 0], yaw).map((c) => [feet[0] + c[0] * scale, feet[1] + c[1] * scale, feet[2] + c[2] * scale] as Vec3Tuple);
    const actor = (id: string, kind: string, feet: Vec3Tuple, yaw: number, scale: number): Record<string, unknown> => {
      const c = ndc([feet[0], feet[1] + 0.06 * scale, feet[2]]);
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      let front = c.front;
      for (const q of corners(feet, yaw, scale)) {
        const n = ndc(q);
        front = front && n.front;
        x0 = Math.min(x0, n.x);
        x1 = Math.max(x1, n.x);
        y0 = Math.min(y0, n.y);
        y1 = Math.max(y1, n.y);
      }
      const safe = front && Math.abs(c.x) <= S && Math.abs(c.y) <= S;
      const whole = front && x0 >= -1 && x1 <= 1 && y0 >= -1 && y1 <= 1;
      const px = [((x0 + 1) / 2) * W, ((1 - y1) / 2) * H, ((x1 + 1) / 2) * W, ((1 - y0) / 2) * H].map((q) => Math.round(q));
      return { id, kind, pos: feet.map(r3), dist: r3(Math.hypot(feet[0] - haruFeet[0], feet[2] - haruFeet[2])), ndc: [r3(c.x), r3(c.y)], box: [r3(x0), r3(y0), r3(x1), r3(y1)], px, front, safe, whole };
    };
    const actors: Array<Record<string, unknown>> = [actor('haru', 'haru', haruFeet, p.object.rotation.y, 1)];
    const g = this.boss?.gonzo ?? null;
    if (g && g.alive()) actors.push(actor(g.id, 'gonzo', g.feet, g.heading, GONZO.scale));
    const sb = this.boss?.shiro ?? null;
    if (sb) actors.push(actor(sb.id, 'shiro', sb.feet, sb.heading, SHIRO_BOSS.hudScale));
    for (const id of this.boss?.brain?.grunts ?? []) {
      const r = this.rivals?.get(id);
      if (r && r.alive()) actors.push(actor(id, 'grunt', r.feet, r.object.rotation.y, r.scale));
    }
    const point = (q: Vec3Tuple): Record<string, unknown> => {
      const n = ndc(q);
      return { pos: q.map(r3), ndc: [r3(n.x), r3(n.y)], front: n.front, safe: n.front && Math.abs(n.x) <= S && Math.abs(n.y) <= S };
    };
    // P6-033: drawn points, not a single anchor: `out` names every point past the screen's edge or behind the lens.
    const body = (pts: Array<[string, Vec3Tuple]> | null | undefined): Record<string, unknown> | null => {
      if (!pts) return null;
      const out: string[] = [];
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      let inN = 0;
      const core = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [name, q] of pts) {
        const n = ndc(q);
        if (n.front && Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1) inN++;
        else out.push(name);
        if (!n.front) continue;
        x0 = Math.min(x0, n.x);
        x1 = Math.max(x1, n.x);
        y0 = Math.min(y0, n.y);
        y1 = Math.max(y1, n.y);
        // `core`: the box without the tail: a tail tip under a panel is not the body under it.
        if (name.startsWith('tail')) continue;
        core[0] = Math.min(core[0] as number, n.x);
        core[1] = Math.min(core[1] as number, n.y);
        core[2] = Math.max(core[2] as number, n.x);
        core[3] = Math.max(core[3] as number, n.y);
      }
      return { n: pts.length, in: inN, out, box: [r3(x0), r3(y0), r3(x1), r3(y1)], core: core.map(r3), feet: pts.find((x) => x[0] === 'feet')?.[1] ?? null, sight: pts.filter((x) => x[0] === 'head' || x[0] === 'spine2' || x[0] === 'hips').map((x) => x[1]) };
    };
    const camPts = this.boss?.shiroCamPoints() ?? null;
    let bodies: Record<string, unknown> | null = null;
    if (camPts) {
      const tailN = p.model.tail.n;
      const q = new THREE.Vector3();
      const bone = (name: 'skull' | 'spine2' | 'hips'): Vec3Tuple => p.model.bone(name).getWorldPosition(q).toArray();
      const tip = p.model.tail.point(tailN - 1);
      bodies = { haru: body([['skull', bone('skull')], ['back', bone('spine2')], ['hips', bone('hips')], ['tail', [tip.x, tip.y, tip.z]], ['feet', haruFeet]]) };
      for (const [k, pts] of Object.entries(camPts)) bodies[k] = body(pts);
    }
    const hold = p.holdAt;
    const arena = this.built?.bossArena ?? null;
    const level = arena ? arena.level() : 0;
    return {
      on: p.rig.bossInfo.on,
      fixed: this.bossCamFixed !== null,
      off: bossCamDebug.off,
      // P5-033: the mission's tracker panel is in the framing's HUD list.
      tracker: this.missionTracker,
      fight: this.boss?.brain?.active === true || this.boss?.shiroBrain?.active === true,
      phase: this.boss?.brain?.phase ?? this.boss?.shiroBrain?.phase ?? 0,
      viewport: [W, H],
      cam: { pos: [cam.position.x, cam.position.y, cam.position.z].map(r3), fov: r3(cam.fov) },
      rig: p.rig.bossInfo,
      actors,
      bodies,
      clip: this.built?.shiroArena?.solidAt([cam.position.x, cam.position.y, cam.position.z]) ?? null,
      cuts: p.rig.bossCuts,
      valve: hold && hold.id.includes('valve') ? { id: hold.id, ...point(hold.pos) } : null,
      water: level > 0.03 ? { level: r3(level), swim: p.mode === 'swim', ...point([haruFeet[0], level, haruFeet[2]]) } : null,
    };
  }

  bossHud(): ReturnType<BossHost['hud']> {
    return this.boss?.hud() ?? null;
  }

  /** P6-030: the tail hold's HUD now, or null. */
  tailHoldHud(): ReturnType<BossHost['tailHud']> {
    return this.boss?.tailHud() ?? null;
  }

  /** P5-025 mission hook: the region's Gonzo (the boss brain and mission scripts drive him), or null. */
  get gonzo(): BossHost['gonzo'] {
    return this.boss?.gonzo ?? null;
  }

  /** P4-067 mission hook: a rival hunting Haru stands and faces him for `sec` s (0 ends the stare down: M17's lesson). */
  holdRival(id: string, sec: number): void {
    this.rivals?.get(id)?.setHold(sec);
  }

  /** P3-035 mission hook: these rival rats (every one without ids) stop fighting and run off unhurt (M20's grunts). */
  callOffRivals(ids?: readonly string[]): void {
    this.rivals?.callOff(ids);
  }

  /** P3-035 mission hook: a rival rat's mouth item now (M20's thief picks the dropped capsule up); null its own. */
  rivalCarry(id: string, carry: 'capsule' | null): void {
    this.rivals?.setCarry(id, carry);
  }

  /** P3-014: HUD eyes for the rival rats (a guard-like state and fill per rat). */
  rivalEyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'rat' }> {
    return this.rivals?.eyes() ?? [];
  }

  /** P3-033: a rival rat is on to Haru now (tailing, hunting, waiting at a gap or searching for him). */
  private rivalsOnHim(): boolean {
    return this.rivals?.rats.some((r) => r.mode === 'tail' || r.mode === 'hunt' || r.mode === 'blocked' || r.mode === 'search') ?? false;
  }

  /** P3-014: read only snapshot of the rival rats, or null without any. */
  rivalInfo(): (ReturnType<RivalSystem['info']> & { teleRing: GoalRingFx['last'] | null }) | null {
    const i = this.rivals?.info();
    // P4-082: with the telegraph ring drawn now.
    return i ? { ...i, teleRing: this.teleRingInfo() } : null;
  }

  /**
   * P4-084: holds the followers (the group escort's pups, an escort) where they are while a mission talk plays, so none
   * walks into the talk two-shot; off lets them follow again. Kept across a respawn of the pups or the escort.
   */
  holdFollowers(on: boolean): void {
    this.followersHeld = on;
    this.applyFollowerHold();
  }

  private applyFollowerHold(): void {
    if (this.pups && this.pups.line.holding !== this.followersHeld) this.pups.line.hold(this.followersHeld);
    if (this.prisoners && this.prisoners.line.holding !== this.followersHeld) this.prisoners.line.hold(this.followersHeld);
    if (this.ally && this.ally.brain.held !== this.followersHeld) this.ally.brain.held = this.followersHeld;
    const e = this.followersHeld ? this.escort : null;
    if (e === this.heldEscort) return;
    if (this.heldEscort) this.heldEscort.follower.halt = false;
    if (e) e.follower.halt = true;
    this.heldEscort = e;
  }

  /** P3-016: the group escort's counts for the HUD chip (with you, waiting, lost), or null without one. */
  pupCounts(): PupCounts | null {
    return this.pups?.counts() ?? null;
  }

  /** P6-019: the mass escort's counts for the HUD chip ("6 of 8 with you"), or null without one. */
  /** P6-026: a freed prisoner's authored run (`MissionScriptHost.runPrisoner`). */
  runPrisoner(id: string, path: ReadonlyArray<{ pos: Vec3Tuple; verb?: 'walk' | 'jump'; mode?: string }>, speed: number, endYaw: number): boolean {
    return this.prisoners?.run(id, path, speed, endYaw) ?? false;
  }

  /** P6-026: the rat is sneaking now (`MissionScriptHost.sneaking`). */
  playerSneaking(): boolean {
    return this.leaderFrame()?.sneaking ?? false;
  }

  /** The HUD's count: none for a line that follows nobody (P6-026). */
  prisonerChip(): PupCounts | null {
    return this.prisoners?.chip ? this.prisonerCounts() : null;
  }

  prisonerCounts(): PupCounts | null {
    return this.prisoners?.counts() ?? null;
  }

  /** P6-019: read only snapshot of the mass escort, or null. */
  prisonerInfo(): ReturnType<PrisonerEscortSystem['info']> | null {
    return this.prisoners?.info() ?? null;
  }

  /** P3-016: read only snapshot of the group escort, or null. */
  pupInfo(): ReturnType<PupEscortSystem['info']> | null {
    return this.pups?.info() ?? null;
  }

  /**
   * P6-011 raid state (GAME.md "Chapter 5 systems"): lays the raid over the current region (a raided mission's load,
   * `MissionDef.raid`, or the `region('raid')` staging). Returns the remover (a no-op once the region changed); null when the
   * region is never raided or nothing is loaded.
   */
  startRaid(): (() => void) | null {
    const built = this.built;
    const id = this.regionId;
    if (!built || !id || !isRaidRegion(id) || !this.guards) return null;
    if (this.raid) return this.stopRaidFn(this.raid);
    const run = new RaidRun(id, {
      bus: this.game.bus,
      root: built.root,
      anchors: built.anchors,
      physics: this.physics,
      guards: this.guards,
      props: this.props,
      spawnActors: (list) => this.spawnActors(list),
      spawnGas: (spec) => this.spawnGas(spec),
      sampleLight: (pos) => this.sampleLight(pos),
    });
    this.raid = run;
    return this.stopRaidFn(run);
  }

  private stopRaidFn(run: RaidRun): () => void {
    return () => {
      if (this.raid !== run) return;
      run.dispose();
      this.raid = null;
    };
  }

  /** P6-016: a gas chamber within `GAS_MUSIC_RANGE` m of the rat is warning, filling or full (the music's gas layer). */
  gasNear(): boolean {
    const h = this.hazards;
    const rat = this.playerFeet();
    if (!h || !rat || h.chambers.length === 0) return false;
    for (const c of h.chambers) {
      const x = Math.max(c.min[0], Math.min(c.max[0], rat[0]));
      const z = Math.max(c.min[2], Math.min(c.max[2], rat[2]));
      if (Math.hypot(x - rat[0], z - rat[2]) > GAS_MUSIC_RANGE) continue;
      const phase = gasCycleAt(c, h.clock).phase;
      if (phase === 'warning' || phase === 'fill' || phase === 'gas') return true;
    }
    return false;
  }

  /**
   * P6-038 epilogue morning (GAME.md "Chapter 5 systems"): lays the washed morning over the current region (`MissionDef.morning`,
   * or the `region('morning')` staging; the arcade is its morning on every day load). Returns the remover, null when the region
   * has no morning or nothing is loaded.
   */
  startMorning(): (() => void) | null {
    const built = this.built;
    const id = this.regionId;
    if (!built || !id || !isMorningRegion(id)) return null;
    if (this.morning) return this.stopMorningFn(this.morning);
    const run = new MorningRun(id, {
      bus: this.game.bus,
      root: built.root,
      anchors: built.anchors,
      physics: this.physics,
      guards: this.guards,
      quality: this.render.quality,
      spawnActors: (list) => this.spawnActors(list),
      playerFeet: () => this.playerFeet(),
      cameraX: () => this.world?.camera.position.x ?? null,
    });
    this.morning = run;
    return this.stopMorningFn(run);
  }

  private stopMorningFn(run: MorningRun): () => void {
    return () => {
      if (this.morning !== run) return;
      run.dispose();
      this.morning = null;
    };
  }

  /** P6-011: the raid is on in the current region (the HUD chip, the music bed). */
  raidOn(): boolean {
    return this.raid !== null;
  }

  /** P6-011: the raid shuts this link of the current region (the den's drain exit under the Kujo trap). */
  raidShut(via: string): boolean {
    return this.raid !== null && raidLinkShut(this.regionId, via);
  }

  /**
   * P4-011 hook: young Shiro, the kitten that follows the player (young Tetsu) on his trail, replacing any earlier one.
   * Returns the remover (a no-op once the region changed). Needs a player and a physics world.
   */
  spawnKitten(spec: KittenSpec): () => void {
    const physics = this.physics;
    const built = this.built;
    const scene = built?.root.parent ?? null;
    if (!physics || !built || !scene || !this.player) return () => undefined;
    this.kitten?.dispose();
    const sys = new KittenSystem(spec, {
      bus: this.game.bus,
      physics,
      scene,
      leader: () => this.leaderFrame(),
      sampleLight: (pos) => this.sampleLight(pos),
      route: (from, to) => this.nav?.findPath(from, to) ?? null,
    });
    this.kitten = sys;
    return () => {
      if (this.kitten !== sys) return;
      sys.dispose();
      this.kitten = null;
    };
  }

  /** P4-011: read only snapshot of the kitten, or null. */
  kittenInfo(): KittenInfo | null {
    return this.kitten?.info() ?? null;
  }

  /**
   * P5-023 hook: Ginko the ally on the player's trail (`actors/ai/allySystem.ts`), replacing any earlier one; her commands
   * (`ally_hold`, `ally_distract`) work while `commands` is on. Returns the remover (a no-op once the region changed).
   */
  spawnAlly(spec: AllySpec): () => void {
    const physics = this.physics;
    const built = this.built;
    const scene = built?.root.parent ?? null;
    if (!physics || !built || !scene || !this.player) return () => undefined;
    this.ally?.dispose();
    const sys = new AllySystem(spec, {
      bus: this.game.bus,
      physics,
      scene,
      leader: () => this.leaderFrame(),
      sampleLight: (pos) => this.sampleLight(pos),
      pressed: (action) => this.input.pressed(action),
      canCommand: () => {
        const p = this.player?.snapshot();
        return !!p && !p.knockedOut && !this.cutscenePlaying && this.throwAllowed();
      },
      aim: () => this.throws?.computeAim({ min: ALLY.distract.min, max: ALLY.distract.max })?.land ?? null,
      nav: { bounds: built.ratNav ?? null, floorY: built.groundY ?? 0, gaps: built.squeezeGaps ?? [], lines: built.balanceLines ?? [] },
      guards: () => {
        const g = this.guards;
        return g ? { bang: (at, r, reason) => g.bang(at, r, reason), info: () => g.info() } : null;
      },
    });
    this.ally = sys;
    this.applyFollowerHold();
    return () => {
      if (this.ally !== sys) return;
      sys.dispose();
      this.ally = null;
    };
  }

  /** P5-023: read only snapshot of Ginko the ally, or null. */
  allyInfo(): AllyInfo | null {
    return this.ally?.info() ?? null;
  }

  /** P5-023: the HUD chip's facts (her state word, pips, commands on), or null without her. */
  allyHud(): AllyHud | null {
    return this.ally?.hud() ?? null;
  }

  /** P5-023: a mission's word to Ginko: the commands on or off, her order. False without her. */
  allyAct(op: { commands?: boolean; order?: AllyOrder }): boolean {
    const a = this.ally;
    if (!a) return false;
    if (op.commands !== undefined) a.setCommands(op.commands);
    if (op.order) a.brain.setOrder(op.order);
    return true;
  }

  /**
   * P4-029 (M24): what a mission does with its kitten: `release` (fed: out of the basket toward Tetsu), `curl` (walk to `at`
   * and curl up asleep facing `yaw`), `nestle` (the same against the rat: beside his right flank, `side` m out, facing the way
   * he faces, as the debug `sleep` op), `place` (following again from `at`). False without a kitten.
   */
  kittenAct(op: KittenAct): boolean {
    const k = this.kitten;
    if (!k) return false;
    if (op.kind === 'release') k.release();
    else if (op.kind === 'curl') k.curlUp(op.at, op.yaw);
    else if (op.kind === 'nestle') {
      const s = this.player?.snapshot();
      if (!s) return false;
      const side = op.side ?? 0.12;
      k.curlUp([s.pos[0] - Math.cos(s.yaw) * side, s.pos[1], s.pos[2] + Math.sin(s.yaw) * side], s.yaw);
    } else k.place(op.at, op.yaw);
    return true;
  }

  /** P2-029: the player's step as the escort records it (the trail's leader frame), or null without a player. */
  private leaderFrame(): LeaderFrame<EscortPayload> | null {
    const p = this.player;
    if (!p) return null;
    const s = p.snapshot();
    const payload = p.replayPose();
    return { pos: s.pos, yaw: s.yaw, mode: s.mode, speed: s.speed, sneaking: s.sneaking, sprinting: s.sprinting, airJumps: s.airJumps, hidden: s.hidden, lineRadius: payload.line?.radius ?? null, payload };
  }

  /** P2-025: read only snapshot of the cats of this region (a mission's director reads the M05 cat's state). */
  catInfo(): CatInfo[] {
    return this.cats?.info() ?? [];
  }

  private readonly actorOccs: ActorOccluder[] = [];
  /** Negative control only (`region('actorOccluderOff')`, camera_actors): the camera ignores actors on the line. */
  private actorOccOff = false;
  /** P2-159: the actors the follow camera may have to see through (every guard and cat now), in a reused list. */
  private actorOccluderList(): ActorOccluder[] {
    const out = this.actorOccs;
    out.length = 0;
    if (this.guards) for (const g of this.guards.guards) out.push(g.occluder);
    if (this.cats) for (const c of this.cats.cats) out.push(c.occluder);
    if (this.cats) for (const w of this.cats.walkers) out.push(w.occluder);
    if (this.crowd) for (const w of this.crowd.walkers) out.push(w.occluder);
    this.pups?.occluders(out);
    this.prisoners?.occluders(out);
    this.kitten?.occluders(out);
    this.ally?.occluders(out);
    this.rivals?.occluders(out);
    this.boss?.occluders(out);
    return out;
  }

  /** P3-010: HUD eyes for the CCTV cameras of this region that are on (the lens, a guard-like state and fill). */
  cameraEyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'camera' }> {
    return this.guards?.cameraEyes() ?? [];
  }

  /** P4-006: HUD eyes for the crows locking on (suspicious, filling) or diving (alert); none while they circle. */
  crowEyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'crow' }> {
    return this.crows?.eyes() ?? [];
  }

  /** P4-006: read only snapshot of the crows of this region. */
  crowInfo(): CrowInfo[] {
    return this.crows?.info() ?? [];
  }

  /** HUD eyes for the cats of this region (a guard-like state and fill per cat). */
  catEyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; music?: string; pulse?: number }> {
    return this.cats?.eyes() ?? [];
  }

  /** P2-171: the context hint of the region's place the rat stands in (`BuiltRegion.hints`), or null. */
  contextHint(): RegionHint | null {
    const hints = this.manager.currentRegion?.hints;
    const p = hints && hints.length > 0 ? this.player?.snapshot().pos : undefined;
    if (!hints || !p) return null;
    const toward = this.trip?.route.to.region;
    return hints.find((h) => (h.toward === undefined || toward === undefined || h.toward === toward) && p[0] >= h.min[0] && p[0] <= h.max[0] && p[1] >= h.min[1] && p[1] <= h.max[1] && p[2] >= h.min[2] && p[2] <= h.max[2]) ?? null;
  }

  /** P2-065: a cat has the rat in its sight now (cats see in the dark; the light gem shows it). */
  catWatching(): boolean {
    return this.cats?.watching() ?? false;
  }

  /**
   * Mission hook: spawns AI humans in the current region (anchor names of this region). Returns the remover. Anchors that
   * do not exist skip that actor with a console warning.
   */
  spawnActors(list: readonly ActorSpawn[]): () => void {
    const made: string[] = [];
    const crowsMade: string[] = [];
    const crowSys = this.crows;
    let bossMade: BossHost | null = null;
    for (const spec of list) {
      // P5-025: Gonzo goes to the boss host (one at a time).
      if (isGonzoSpawn(spec)) {
        const host = this.ensureBoss();
        if (host?.spawnFrom(spec)) bossMade = host;
        else console.warn(`actor ${spec.id}: missing anchor`);
        continue;
      }
      // P6-028: so does Shiro the boss.
      if (isShiroBossSpawn(spec)) {
        const host = this.ensureBoss();
        if (host?.spawnShiroFrom(spec)) bossMade = host;
        else console.warn(`actor ${spec.id}: missing anchor`);
        continue;
      }
      // P4-006: a crow goes to the crow system.
      if (isCrowSpawn(spec)) {
        const c = crowSys?.spawn(spec);
        if (c?.crow) crowsMade.push(spec.id);
        else if (c && c.missing.length > 0) console.warn(`actor ${spec.id}: missing anchors ${c.missing.join(', ')}`);
        continue;
      }
      const r = this.guards?.spawn(spec);
      // P2-159: patch his materials for the see-through dither now, so they compile once (not again at the next sweep),
      // and fit his camera occluder boxes here rather than in the first frame he is on screen.
      if (r?.guard) {
        installOccluderDither(r.guard.object);
        void r.guard.occluder;
      }
      if (r?.guard || r?.camera) made.push(spec.id);
      else if (r && r.missing.length > 0) console.warn(`actor ${spec.id}: missing anchors ${r.missing.join(', ')}`);
    }
    return () => {
      for (const id of made) this.guards?.remove(id);
      if (this.crows === crowSys) for (const id of crowsMade) crowSys?.remove(id);
      if (bossMade && this.boss === bossMade) bossMade.removeGonzo();
    };
  }

  private occluder(): (from: Vec3Tuple, to: Vec3Tuple) => boolean {
    const physics = this.physics;
    if (!physics) return () => false;
    return (from, to) => {
      const dx = to[0] - from[0];
      const dy = to[1] - from[1];
      const dz = to[2] - from[2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 1e-4) return false;
      return physics.raycastWorld({ x: from[0], y: from[1], z: from[2] }, { x: dx / d, y: dy / d, z: dz / d }, d - RAY_MARGIN, false) !== null;
    };
  }

  /** Light level 0..1 at `pos` (feet): region and registered lights with shadow rays, plus the look's ambient. */
  sampleLight(pos: Vec3Tuple): number {
    return lightLevel(pos, this.lights.sources, this.ambientAt(pos), this.occluder());
  }

  /** The look's ambient at `pos` (feet), under the region's sky shade when it has one (P4-020: open air regions). */
  ambientAt(pos: Vec3Tuple): number {
    const ambient = ambientFromLook(this.render.look);
    const shade = this.built?.skyShade;
    const physics = this.physics;
    if (!shade || !physics) return ambient;
    return shadedAmbient(ambient, this.skyOpen(pos), shade);
  }

  /** P4-020: the share of the sky the rat's middle at `pos` (feet) sees through the colliders (1 without a sky shade). */
  skyOpen(pos: Vec3Tuple): number {
    const shade = this.built?.skyShade;
    const physics = this.physics;
    if (!shade || !physics) return 1;
    const p: Vec3Tuple = [pos[0], pos[1] + SAMPLE_HEIGHT, pos[2]];
    const through = shade.through ?? [];
    return skyOpenness(p, shade.reach, (from, d, dist) => {
      // A ray goes on past an open railing or a post (`SkyShade.through`), at most a few times.
      let o = { x: from[0], y: from[1], z: from[2] };
      let left = dist;
      for (let k = 0; k < 4 && left > 0; k++) {
        const hit = physics.raycastWorld(o, { x: d[0], y: d[1], z: d[2] }, left, false);
        if (!hit) return false;
        if (!hit.tag || !through.includes(hit.tag)) return true;
        const step = hit.toi + 0.02;
        o = { x: o.x + d[0] * step, y: o.y + d[1] * step, z: o.z + d[2] * step };
        left -= step;
      }
      return false;
    });
  }

  /** Debug: the level with shadow rays, the level with every ray treated as clear, and the lights whose ray was blocked. */
  lightDetail(pos: Vec3Tuple): { level: number; unshadowed: number; blocked: string[] } {
    const occ = this.occluder();
    const blocked: string[] = [];
    const ambient = this.ambientAt(pos);
    const level = lightLevel(pos, this.lights.sources, ambient, (from, to) => {
      const hit = occ(from, to);
      if (hit) blocked.push(this.lights.sources.find((s) => s.pos === from)?.id ?? '?');
      return hit;
    });
    return { level: Number(level.toFixed(4)), unshadowed: Number(lightLevel(pos, this.lights.sources, ambient, () => false).toFixed(4)), blocked };
  }

  /** The player's light at the last 10 Hz sample (0 dark to 1 lit), or null in a region without a player. */
  playerLight(): number | null {
    return this.player ? this.lightSampler.level : null;
  }

  /** Read only snapshot of the AI humans of this region (the HUD eyes, the debug API). */
  aiInfo(): GuardInfo[] {
    return this.guards?.info() ?? [];
  }

  /** Registers a moving or later light (a flashlight). Returns the remover; the registry is cleared on the next region load. */
  addLight(src: LightSource): () => void {
    return this.lights.add(src);
  }

  /** Builds (or reuses) the human navmesh after the colliders exist. Regions without navSources have none and drop the cached one. */
  /** The human navmesh input of a built region and its signature (computed once per built region, P2-076). */
  private navInputOf(built: BuiltRegion): { input: ReturnType<typeof navInputFromRegion> | null; sig: string } {
    let hit = this.navInputs.get(built);
    if (!hit) {
      const input = navReady() ? navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY }) : null;
      hit = { input, sig: input ? navSignature(input) : '' };
      this.navInputs.set(built, hit);
    }
    return hit;
  }

  /** Built regions whose programs, textures and buffers `prewarm` made ready (their load skips `RenderSystem.warm`). */
  private readonly prewarmed = new WeakSet<BuiltRegion>();
  /** P7-346 debug: the running program churn probe's stop. */
  private churnStop: (() => unknown) | null = null;
  /** Rat models (and noise rings, P2-169) of players torn down in a load, disposed at its end once the new ones hold their programs. */
  private readonly retiredModels: Array<{ dispose(): void }> = [];
  private readonly navInputs = new WeakMap<BuiltRegion, { input: ReturnType<typeof navInputFromRegion> | null; sig: string }>();
  /** P2-076: drawn occluder indexes built ahead (a connector trip builds the next region's while the rat walks). */
  private readonly drawnIndexes = new WeakMap<BuiltRegion, DrawnOccluders>();

  /**
   * P2-076: builds the human navmesh of a region that is not current yet (the next one of a connector trip) into the nav
   * cache, so the swap reuses it. Only while the current region has none (the connector), so nothing in use is dropped.
   */
  private async prebuildNav(built: BuiltRegion, variant: RegionVariant): Promise<void> {
    const key = `${built.id}|${variant.time}|${variant.weather}|${variant.era}`;
    if (this.navCache?.key === key || this.navAhead?.key === key) return;
    const { input, sig } = this.navInputOf(built);
    if (!input) return;
    // P7-093: recast's build runs in the nav worker (it was one 13 ms task in the kitchen, 50 ms and more under load); only
    // the import is here. A swap (`setupNav`) while it builds moves `navGen` on: the late navmesh is dropped then.
    const gen = this.navGen;
    const tw = performance.now();
    const ahead = await buildHumanNavAhead(input);
    if (gen !== this.navGen || this.manager.preloadedRegion(built.id) !== built) {
      ahead?.dispose();
      return;
    }
    if (ahead !== undefined) this.markTrip(`${built.id} nav worker ${round1(performance.now() - tw)} ms (build ${ahead?.info.buildMs ?? '-'} ms there, import ${ahead?.info.importMs ?? '-'} ms here)`);
    const nav = ahead === undefined ? buildHumanNav(input) : ahead;
    if (!nav) return;
    // P7-356: a region with a navmesh of its own (a plain trip, not a connector) keeps it; the new one waits beside it.
    this.navAhead?.nav.dispose();
    this.navAhead = { key, sig, nav };
    // P7-098: the first queries on a new navmesh are slow (a guard's spawn snap and first path, about 1 ms in the first
    // frame after a hand over): ask one of each now, in the background. Queries change nothing.
    const at = Object.values(built.anchors).map((a) => ('pos' in a ? a.pos : a));
    const a = at[0];
    const b = at[at.length - 1];
    if (a && b) {
      nav.closestPoint([a.x, a.y, a.z]);
      nav.findPath([a.x, a.y, a.z], [b.x, b.y, b.z]);
    }
  }

  private setupNav(built: BuiltRegion, scene: THREE.Scene, variant: RegionVariant): void {
    this.nav = null;
    this.navGen++;
    const { input, sig } = this.navInputOf(built);
    const key = `${built.id}|${variant.time}|${variant.weather}|${variant.era}`;
    // P7-356: the navmesh built ahead for this region takes the cache's place (the old region's goes); any other is dropped.
    const ahead = this.navAhead;
    this.navAhead = null;
    if (ahead && input && ahead.key === key && ahead.sig === sig && !ahead.nav.disposed) {
      if (this.navCache && this.navCache.nav !== ahead.nav) this.navCache.nav.dispose();
      this.navCache = ahead;
    } else ahead?.nav.dispose();
    const hit = this.navCache;
    if (hit && (!input || hit.key !== key || hit.sig !== sig || hit.nav.disposed)) {
      hit.nav.dispose();
      this.navCache = null;
    }
    if (!input) return;
    if (!this.navCache) {
      const nav = buildHumanNav(input);
      if (nav) this.navCache = { key, sig, nav };
    }
    this.nav = this.navCache?.nav ?? null;
    if (this.navDebugOn) this.showNavHelper(scene);
  }

  private showNavHelper(scene: THREE.Scene): void {
    this.hideNavHelper();
    if (!this.nav) return;
    this.navHelper = this.nav.createHelper();
    scene.add(this.navHelper);
  }

  private hideNavHelper(): void {
    if (this.navHelper && this.nav) this.nav.disposeHelper(this.navHelper);
    else if (this.navHelper) this.navHelper.removeFromParent();
    this.navHelper = null;
  }

  /** Debug: the nav debug draw on or off. Returns the new state. */
  setNavDebug(on: boolean): boolean {
    this.navDebugOn = on;
    if (on && this.world) this.showNavHelper(this.world.scene);
    else this.hideNavHelper();
    return on;
  }

  /**
   * Knocked out (P2-058): after `LANDING.knockoutHold` s of sim the rat restarts at the last checkpoint. A running mission
   * takes it through its normal restart path (`onKnockout` returns true); otherwise (free roam, the debug course) the rat
   * goes back to the anchor it arrived on.
   */
  private stepKnockout(dt: number, built: BuiltRegion): void {
    const p = this.player;
    if (!p || !p.snapshot().knockedOut) {
      this.knockoutT = 0;
      return;
    }
    this.knockoutT += dt;
    // P3-006: a knock out by damage holds shorter than a fall (the rat is back at the checkpoint within 2 s of the hit).
    const hold = p.knockCause === 'health' ? HEALTH.koHold : LANDING.knockoutHold;
    if (this.knockoutT < hold) return;
    this.knockoutT = 0;
    // P5-028: knocked out in the boss fight: the fight goes back to the phase's start (its checkpoint), Haru with full pips.
    if (this.boss?.retryKnockout()) return;
    if (this.onKnockout?.(p.knockCause)) return;
    const anchor = this.arrivalAnchorName ?? this.manager.arrivalAnchor(built, '') ?? 'start';
    if (!this.respawn(anchor)) this.respawn('start');
  }

  private knockoutT = 0;
  /**
   * P3-006: the rat's health for the whole run (it survives region changes; a new player per region would reset it). Full
   * again on a respawn, a mission start or a checkpoint restart (`refillHealth`); the max follows the dish buff.
   */
  private readonly health: HealthState = newHealth();
  /** P3-006: a fight is on (the HUD shows the pips even when full). Set by the fight systems; debug `region('health', {fight})`. */
  private fighting = false;
  /** P3-022: the fights on now (`fight:start` ids not ended yet). */
  private readonly fightIds = new Set<string>();

  /**
   * P3-006 damage API: `n` pips for `source`, through the health model (ignored in the invulnerable window, while knocked out
   * or with no rat). Landed damage emits `player:hurt` and makes the rat flinch; the last pip knocks it out (the caught flow
   * with "Knocked out", full pips at the checkpoint). Other systems usually emit `player:damage` instead of calling this.
   */
  damagePlayer(n: number, source: string): DamageResult | null {
    const p = this.player;
    if (!p || p.snapshot().knockedOut) return null;
    // P3-013: the dodge's first 0.25 s takes no damage (hazards still do).
    if (p.dodges(source)) return { applied: 0, blocked: 'invulnerable', pips: this.health.pips, max: this.health.max, knockout: false };
    const r = damageHealth(this.health, n, source);
    if (r.applied <= 0) return r;
    this.game.bus.emit('player:hurt', { n: r.applied, source, pips: r.pips, max: r.max, pos: p.snapshot().pos, knockout: r.knockout });
    p.hurt({ knockout: r.knockout });
    return r;
  }

  /** P3-006: full pips again (a mission start or checkpoint restart; a respawn does it itself). */
  refillHealth(): void {
    fillHealth(this.health);
  }

  /**
   * P3-007 gas spawn API (mission scripts through `MissionScriptHost.spawnGas`, the exterminator's sprayer, debug): a cloud at
   * `pos`, radius 0.6 to 1.2 m, drift up to 0.3 m/s, life 12 to 20 s. Returns its id (null with no region loaded). A region
   * without hazards builds the haze now (a one off compile; regions that expect gas set `BuiltRegion.gasReady`).
   */
  spawnGas(spec: GasCloudSpec): string | null {
    const h = this.hazards;
    const built = this.built;
    if (!h || !built) return null;
    const id = h.spawnGas(spec);
    if (!this.hazardView) this.hazardView = new HazardView(built.root, h, built.groundY ?? 0);
    return id;
  }

  /** P3-007: takes a gas cloud out (a script's clean up). */
  removeGas(id: string): boolean {
    return this.hazards?.removeGas(id) ?? false;
  }

  /** P3-006: the rat's health now, for the HUD and `state().player.health`. */
  healthFacts(): { pips: number; max: number; fight: boolean; invulnerable: number; sinceHit: number; lastSource: string | null; regenAfter: number } {
    const h = this.health;
    return { pips: h.pips, max: h.max, fight: this.fighting, invulnerable: Math.round(h.invulnT * 1000) / 1000, sinceHit: Math.round(h.sinceHit * 1000) / 1000, lastSource: h.lastSource, regenAfter: h.regenAfter };
  }

  /** P3-006: a fight starts or ends (the HUD keeps the pips up while one is on). */
  setFight(on: boolean): void {
    this.fighting = on;
  }
  /** The current region's kill volumes (the VerbContext reads this array; debug `killVolume` adds to it). */
  private liveKillVolumes: KillVolume[] = [];
  private arrivalAnchorName: string | null = null;
  /**
   * Set by the game: restarts a running mission from its checkpoint after a knock out (`cause`: a fall, a kill volume, the
   * last pip); returns false when no mission runs.
   */
  onKnockout: ((cause: 'fall' | 'volume' | 'health' | null) => boolean) | null = null;
  /** Set by the game: where the current objective is (the head glances at it when close). */
  objectiveSource: (() => Vec3Tuple | null) | null = null;
  /** P2B-015: a cutscene plays (between `cutscene:start` and `cutscene:end`): the claw foley is quiet. */
  private cutscenePlaying = false;
  /** P2-032: a cutscene's look at point for the player's head (null: the usual picks). */
  lookOverride: Vec3Tuple | null = null;
  /** P7-226 staging (`region('lookGlance', {objective})`): an objective point for the head's glance in place of the mission's. */
  private lookObjective: Vec3Tuple | null = null;
  private lookMarker: THREE.Mesh | null = null;
  /** P2-032: the cutscene camera's aim point while a cutscene owns the camera (cameraInfo checks the line from it). */
  private cutsceneAim: THREE.Vector3 | null = null;
  /** P2-174: the subtitle tilt the cutscene camera has now (rad). */
  private cutsceneTilt = 0;

  /** An anchor of the current region with its yaw (cutscene framing). */
  anchorPose(name: string): { pos: Vec3Tuple; yaw: number } | null {
    const a = this.built?.anchors[name];
    if (!a) return null;
    const pos = 'pos' in a ? a.pos : a;
    return { pos: [pos.x, pos.y, pos.z], yaw: 'pos' in a ? a.yaw : 0 };
  }

  /**
   * P2-032: is a camera at `pos` aiming at `target` clear of the world? `inside`: a sphere of `clearance` m (3 cm) at the
   * camera touches a collider; `lineBlocked`: a thin sweep from the target to the camera hits one first. No physics:
   * reported clear. P3-021: the den hub's talk camera asks for more clearance, since trims that stand off a wall (the
   * hatch's frame) have no collider of their own.
   */
  cameraProbe(pos: Vec3Tuple, target: Vec3Tuple, clearance = 0.03): { inside: boolean; lineBlocked: boolean; hit: number | null } {
    const ph = this.physics;
    if (!ph) return { inside: false, lineBlocked: false, hit: null };
    const c = { x: pos[0], y: pos[1], z: pos[2] };
    const inside = ph.sphereTouchesWorld(c, clearance);
    const dx = pos[0] - target[0];
    const dy = pos[1] - target[1];
    const dz = pos[2] - target[2];
    const len = Math.hypot(dx, dy, dz);
    const hit = len > 0.02 ? ph.castSphere({ x: target[0], y: target[1], z: target[2] }, { x: dx / len, y: dy / len, z: dz / len }, len, 0.008) : null;
    return { inside, lineBlocked: hit !== null, hit };
  }

  /**
   * P4-084 attempt 2: is a still shot (a talk two-shot) blocked: the camera in a wall or the line to its target cut
   * (`cameraProbe`, 10 cm), or a thing standing between the lens and the pair over the middle of the frame (a pillar or a
   * wall's edge: M04's arcade corner). Rays through a 5 by 3 grid of the frame (x 0.12 to 0.88, y 0.35 to 0.65) out to 85% of
   * the target's distance count a hit on a collider or a drawn mesh that is over the floor (`floorY` + 4 cm): 3 or more of
   * the middle 9 block the shot; otherwise the share of the 15 that hit is returned (a foreground edge, a cost to the shot).
   */
  stillShotBlocked(pose: { pos: Vec3Tuple; target: Vec3Tuple; fov: number }, aspect: number, floorY: number): boolean | number;
  stillShotBlocked(pose: { pos: Vec3Tuple; target: Vec3Tuple; fov: number }, aspect: number, floorY: number, detail: true): { blocked: boolean | number; rays: string[] };
  stillShotBlocked(pose: { pos: Vec3Tuple; target: Vec3Tuple; fov: number }, aspect: number, floorY: number, detail = false): boolean | number | { blocked: boolean | number; rays: string[] } {
    const rays: string[] = [];
    const probe = this.cameraProbe(pose.pos, pose.target, 0.1);
    if (probe.inside || probe.lineBlocked) return detail ? { blocked: true, rays: [`probe inside ${probe.inside} line ${probe.lineBlocked}`] } : true;
    const ph = this.physics;
    const built = this.built;
    const drawn = built ? this.drawnIndexes.get(built) : undefined;
    if (!ph && !drawn) return detail ? { blocked: false, rays: ['no physics, no drawn index'] } : false;
    const [px, py, pz] = pose.pos;
    let fx = pose.target[0] - px;
    let fy = pose.target[1] - py;
    let fz = pose.target[2] - pz;
    const dist = Math.hypot(fx, fy, fz) || 1;
    fx /= dist;
    fy /= dist;
    fz /= dist;
    // Camera right (level) and up.
    let rx = -fz;
    let rz = fx;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl;
    rz /= rl;
    const ux = -rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy;
    const tanV = Math.tan((pose.fov * Math.PI) / 360);
    const len = dist * 0.85;
    let hits = 0;
    let mid = 0;
    for (const sx of [0.12, 0.3, 0.5, 0.7, 0.88]) {
      for (const sy of [0.35, 0.5, 0.65]) {
        const a = (sx * 2 - 1) * tanV * aspect;
        const b = (1 - sy * 2) * tanV;
        let dx = fx + rx * a + ux * b;
        let dy = fy + uy * b;
        let dz = fz + rz * a + uz * b;
        const dl = Math.hypot(dx, dy, dz) || 1;
        dx /= dl;
        dy /= dl;
        dz /= dl;
        const end = { x: px + dx * len, y: py + dy * len, z: pz + dz * len };
        let t = ph ? ph.castSphere({ x: px, y: py, z: pz }, { x: dx, y: dy, z: dz }, len, 0.004) : null;
        const td = drawn ? drawn.segmentHit({ x: px, y: py, z: pz }, end) : null;
        if (td !== null && (t === null || td < t)) t = td;
        if (detail) rays.push(`${sx},${sy}: ${t === null ? '-' : `${t.toFixed(2)} y ${(py + dy * t).toFixed(2)}${td !== null && td === t ? ' drawn' : ''}`}`);
        if (t !== null && py + dy * t > floorY + 0.04) {
          hits++;
          if (sx > 0.2 && sx < 0.8) mid++;
        }
      }
    }
    const blocked = mid >= 3 ? true : hits / 15;
    return detail ? { blocked, rays: [`len ${len.toFixed(2)} floor ${floorY.toFixed(2)}`, ...rays] } : blocked;
  }

  /** P4-084: who holds the follow camera's framing now besides a talk shot: the hide peek or the fight framing (`CAMERA.foe`). */
  cameraHeld(): 'hide' | 'fight' | null {
    const p = this.player;
    if (!p) return null;
    if (p.snapshot().mode === 'hide') return 'hide';
    return p.rig.foeWeight > 0.02 ? 'fight' : null;
  }

  /**
   * P2-032: the cutscene owns the camera (pose and lens), or hands it back to the follow rig (null). P2-174: a shot that
   * plays lines (`opts.lines`) keeps the rat above the subtitle box (`liftOverSubtitle`: the view tips down, the camera
   * stays where the shot put it).
   */
  setCutsceneCamera(pose: { pos: Vec3Tuple; target: Vec3Tuple; fov: number } | null, opts?: { lines?: boolean; tilt?: number }): void {
    const w = this.world;
    if (!w) return;
    this.cutsceneTilt = 0;
    if (pose && opts?.lines && this.player) {
      const o = this.player.object;
      // P7-411: a bigger UI text size makes a taller subtitle box: the rat is kept higher (subtitleLimitFor). P7-430: so does
      // Subtitle size Large (subtitleBoxScale multiplies the two).
      const frame = { ...CUT_FRAME, limit: subtitleLimitFor(subtitleBoxScale(settings.access.textScale, settings.access.subtitleSize)) };
      const lifted = liftOverSubtitle(pose, ratBoxCorners([o.position.x, o.position.y, o.position.z], o.rotation.y), w.camera.aspect || 16 / 9, frame, opts.tilt ?? 1);
      pose = lifted.pose;
      this.cutsceneTilt = lifted.tilt;
    }
    if (!pose) {
      if (this.cutsceneAim) {
        this.cutsceneAim = null;
        w.manualCamera = false;
        if (this.player) {
          // Back to play: the follow camera starts from where it was, on the rat (no swoop from the cutscene pose).
          this.player.rig.settle({ feet: this.player.sync(1, 0) }, 40);
          this.player.rig.applyTo(w.camera);
        }
      }
      return;
    }
    w.manualCamera = true;
    this.cutsceneAim = (this.cutsceneAim ?? new THREE.Vector3()).set(...pose.target);
    w.camera.position.set(...pose.pos);
    w.camera.up.set(0, 1, 0);
    w.camera.lookAt(this.cutsceneAim);
    if (Math.abs(w.camera.fov - pose.fov) > 1e-3 || w.camera.near !== 0.02) {
      w.camera.fov = pose.fov;
      w.camera.near = 0.02;
      w.camera.updateProjectionMatrix();
    }
    w.camera.updateMatrixWorld();
  }

  /** P2B-023: the cutscene shot's key light (`ShotDef.key`): the follow fill aimed at `at`, scaled by `scale`; null: on the rat. */
  private cutsceneKey: { at: Vec3Tuple; scale: number; side: number } | null = null;
  /** P2B-023 debug (`region('cutsceneLook', {off})`): the shot's lifts parked while they are off. */
  private cutsceneLookParked: { exposure: number; lift: GradeLift | null; key: { at: Vec3Tuple; scale: number; side: number } | null } | null = null;

  setCutsceneKey(k: { at: Vec3Tuple; scale?: number; side?: number } | null): void {
    this.cutsceneKey = k ? { at: [k.at[0], k.at[1], k.at[2]], scale: k.scale ?? 1, side: k.side ?? 0 } : null;
    this.render.setKeyScale(this.cutsceneKey ? this.cutsceneKey.scale : 1);
  }

  /** P7-269 debug (`region('cutsceneKey', {scale?, side?, at?})`): change the shot key on screen for a quick A/B. */
  private debugCutsceneKey(a: Record<string, unknown>): Record<string, unknown> {
    const k = this.cutsceneKey;
    if (k) {
      const at = a['at'];
      this.setCutsceneKey({
        at: Array.isArray(at) && at.length === 3 ? [Number(at[0]), Number(at[1]), Number(at[2])] : k.at,
        scale: typeof a['scale'] === 'number' ? a['scale'] : k.scale,
        side: typeof a['side'] === 'number' ? a['side'] : k.side,
      });
    }
    return { key: this.cutsceneKey };
  }

  /**
   * P2B-023 debug: the render lifts of the cutscene shot on screen (exposure, grade lift, key light; its rain is the
   * weather, not a lift, so it stays); `{off: true}` takes them off (the region's gameplay look on the same frame, as it
   * would be in that weather), `{off: false}` puts them back.
   */
  private debugCutsceneLook(off: unknown): Record<string, unknown> {
    if (off === true && !this.cutsceneLookParked) {
      const l = this.render.cutsceneLook();
      this.cutsceneLookParked = { exposure: l.exposure, lift: l.lift, key: this.cutsceneKey };
      this.render.setExposureScale(1);
      this.render.setGradeLift(null, 0);
      this.setCutsceneKey(null);
    } else if (off === false && this.cutsceneLookParked) {
      const p = this.cutsceneLookParked;
      this.cutsceneLookParked = null;
      this.render.setExposureScale(p.exposure);
      this.render.setGradeLift(p.lift, 0);
      this.setCutsceneKey(p.key);
    }
    const l = this.render.cutsceneLook();
    return { ...l, keyAt: this.cutsceneKey ? this.cutsceneKey.at : null, off: this.cutsceneLookParked !== null };
  }

  /** P2-032 cutscene actor actions on the player rat: a forced pose state (null: back to normal) and a cosmetic. */
  setPlayerPose(state: string | null): boolean {
    if (!this.player) return false;
    // P4-035: `cower` (hunched, ears flat, trembling) is the idle state with the cower pose on.
    if (state === 'cower') {
      this.player.forcedState = 'idle';
      this.player.forcedCower = 1;
      return true;
    }
    if (state !== null && !(RAT_STATES as readonly string[]).includes(state)) return false;
    this.player.forcedState = state as RatState | null;
    this.player.forcedCower = 0;
    return true;
  }

  /** P2-121 cutscene action: a face preset on the player rat (`sleepy` shuts the eyes), null back to neutral. */
  setPlayerFace(preset: string | null): boolean {
    if (!this.player) return false;
    this.player.animator.face.setPreset(preset && isFacePreset(preset) ? preset : 'neutral');
    return true;
  }

  /**
   * P2-121: where the follow camera frames the player rat where it stands now (the rig settled on the rat with its opening
   * arm, as play starts): a cutscene shot that ends on it hands over to play with no camera pop. Null without a player.
   */
  followCameraPose(o: { subtitle?: boolean } = {}): { pos: Vec3Tuple; target: Vec3Tuple; fov: number } | null {
    const p = this.player;
    if (!p) return null;
    p.rig.settle({ feet: p.sync(1, 0) }, 40);
    const cam = this.followProbeCam;
    cam.aspect = this.getAspect();
    p.rig.applyTo(cam, 1);
    // The aim a short way along the view (in free air: a point at the rat's depth can sit under the floor, which the shot's
    // clear check would read as a blocked line).
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    // `subtitle`: the view tipped down as the rig tips it while a line is up (`CAMERA.subtitleTilt`): play that opens on a
    // line (M01's wake line) starts on this framing.
    if (o.subtitle) fwd.applyAxisAngle(new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), -CAMERA.subtitleTilt);
    const t = cam.position.clone().addScaledVector(fwd, 0.3);
    return { pos: [cam.position.x, cam.position.y, cam.position.z], target: [t.x, t.y, t.z], fov: cam.fov };
  }

  private readonly followProbeCam = new THREE.PerspectiveCamera(60, 16 / 9, 0.02, 120);

  equipPlayer(slot: string, id: string | null): boolean {
    if (!this.player || !(SOCKET_NAMES as readonly string[]).includes(slot)) return false;
    if (id !== null && !(id in COSMETIC_MAKERS)) return false;
    this.player.model.setCosmetic(slot as SocketName, id ? COSMETIC_MAKERS[id as CosmeticId]() : null);
    return true;
  }

  /** The move reference yaw of the follow rig (move input is relative to it). */
  moveYaw(): number | null {
    return this.player ? (this.player.rig.moveRef.locked ?? this.player.rig.yaw) : null;
  }

  /** Emits `mission:event` checkpoint once per zone the player enters. */
  private checkCheckpoints(built: BuiltRegion): void {
    const zones = built.checkpoints;
    const p = this.player;
    if (!zones || !p) return;
    const [x, y, z] = p.snapshot().pos;
    for (const c of zones) {
      if (this.checkpointsSeen.has(c.id)) continue;
      if (x >= c.min[0] && x <= c.max[0] && y >= c.min[1] && y <= c.max[1] && z >= c.min[2] && z <= c.max[2]) {
        this.checkpointsSeen.add(c.id);
        this.game.bus.emit('mission:event', { type: 'checkpoint', data: { id: c.id } });
      }
    }
  }

  private teardownPhysics(): void {
    this.cutsceneAim = null;
    // P6-011: the raid goes with its region (its men, statics and cards first, while the world is still there).
    this.raid?.dispose();
    this.raid = null;
    this.morning?.dispose();
    this.morning = null;
    this.throws?.dispose();
    this.throws = null;
    for (const p of this.pupCarries.values()) p.dispose();
    this.pupCarries.clear();
    this.hazards = null;
    if (this.player) this.player.breathHold = false;
    this.hideNavHelper();
    this.guards?.dispose();
    this.guards = null;
    this.cats?.dispose();
    this.cats = null;
    this.cutSleepers.clear();
    this.crows?.dispose();
    this.crows = null;
    this.crowKnock = null;
    if (this.crowTeachCam) this.player?.rig.setShot(null);
    this.crowTeachCam = null;
    this.camHint = null;
    this.crowd?.dispose();
    this.crowd = null;
    // P4-013: a tail meter outlives the region only while its man is handed over to the next one.
    if (this.tail && !this.tail.handover) this.tail = null;
    this.tailGuard = null;
    this.escort?.dispose();
    this.escort = null;
    this.pups?.dispose();
    this.pups = null;
    this.prisoners?.dispose();
    this.prisoners = null;
    this.kitten?.dispose();
    this.kitten = null;
    this.ally?.dispose();
    this.ally = null;
    this.rivals?.dispose();
    this.rivals = null;
    this.boss?.dispose();
    this.boss = null;
    this.nav = null;
    this.stopStep?.();
    this.stopStep = null;
    // P2-076: the old rat's model lives until the new rat holds its programs (end of `load`): three frees a shader program
    // when its last material goes, and the new rat's identical materials compiled theirs again in the first frame.
    if (this.player) this.retiredModels.push(this.player.model);
    // P5-069: the shield's floor arc materials are held the same way (its basic program was linked again in the swap frame).
    const gear = this.player?.dispose({ keepModel: true });
    if (gear) this.retiredModels.push(gear);
    this.player = null;
    // P2-169: the old noise ring is held like the old rat model (its materials keep their programs until the new ring has them).
    if (this.noiseFx) {
      this.noiseFx.object.removeFromParent();
      this.retiredModels.push(this.noiseFx);
    }
    this.noiseFx = null;
    if (this.goalFx) {
      this.goalFx.object.removeFromParent();
      this.retiredModels.push(this.goalFx);
    }
    this.goalFx = null;
    if (this.targetFx) {
      this.targetFx.object.removeFromParent();
      this.retiredModels.push(this.targetFx);
    }
    this.targetFx = null;
    if (this.teleFx) {
      this.teleFx.object.removeFromParent();
      this.retiredModels.push(this.teleFx);
    }
    this.teleFx = null;
    this.goalFloor = null;
    this.ratBox = null;
    this.props?.dispose();
    this.props = null;
    this.noiseWindows = null;
    this.gusts = null;
    this.gustView?.dispose();
    this.gustView = null;
    this.debris = null;
    this.debrisView?.dispose();
    this.debrisView = null;
    this.render.setRainSlant(null, 0);
    this.flowView?.dispose();
    this.flowView = null;
    this.rafts?.dispose();
    this.rafts = null;
    this.belts = null;
    this.flowIn = null;
    windGustSync.at = null;
    noiseWindowSync.envelope = null;
    noiseWindowSync.band = null;
    lightMotionSync.window = null;
    this.debugDraw?.dispose();
    this.debugDraw = null;
    this.render.setFocusClearance(null);
    this.physics?.dispose();
    this.physics = null;
  }

  /** Per render frame: interpolate the player, follow it with the camera unless a pose was set, refresh debug lines. */
  private pose(world: World, simTime: number): void {
    const lap = this.afterLoad && this.afterLoad.poses.length < this.profileN ? lapper() : null;
    try {
      this.poseParts(world, simTime, lap);
    } finally {
      if (lap && this.afterLoad) this.afterLoad.poses.push(lap('rest'));
    }
  }

  /** Debug (P7-098): the first steps and render poses after the last load, wall ms part by part. */
  private afterLoad: { steps: Array<Record<string, number>>; poses: Array<Record<string, number>> } | null = null;
  /** How many steps and poses `afterLoad` times (P7-185: `region('profileFrames', {n})` restarts it mid play). */
  private profileN = AFTER_LOAD_PROFILE;

  private poseParts(world: World, simTime: number, lap: ((k: string) => Record<string, number>) | null): void {
    if (this.guards) this.guards.sync((simTime - this.game.loop.simTime) / this.game.loop.stepSec);
    if (this.cats) this.cats.sync(onGrid((simTime - this.game.loop.simTime) / this.game.loop.stepSec));
    if (this.crows) this.crows.sync(onGrid((simTime - this.game.loop.simTime) / this.game.loop.stepSec));
    if (this.crowd) this.crowd.sync(onGrid((simTime - this.game.loop.simTime) / this.game.loop.stepSec));
    lap?.('actors');
    if (!world.manualCamera && this.built?.cameraRig?.(world.camera, simTime)) {
      const focus = this.built.lightFocus?.();
      if (focus) this.render.setFocus(focus.feet, focus.toCamera);
      this.updateProbes(world, simTime);
      this.debugDraw?.update();
      return;
    }
    const p = this.player;
    if (p) {
      // P2-151: whole steps are exact (in lockstep alpha is 1 and a frame is one step): the float difference of two large sim
      // times is off in its last bits by the sim time itself, and the chaotic tail amplified that into different runs.
      const alpha = onGrid((simTime - this.game.loop.simTime) / this.game.loop.stepSec);
      // Animation runs on simulated time, so pause freezes the rat and timeScale slows the gait with the world.
      // The first frame after a load poses one 60 Hz frame (P2-093): when a sim hold lands in that frame (a restart's first
      // steps all run in the long load frame), no later frame advances the render time, and the rat kept the old region's tail.
      const poseDt = this.lastPoseSim < 0 ? 1 / 60 : Math.max(0, onGrid((simTime - this.lastPoseSim) / this.game.loop.stepSec) * this.game.loop.stepSec);
      const animDt = Math.min(POSE_SLICE, poseDt);
      // P6-072: Haru is posed on all of the frame's sim time, in slices (`poseSlices`): a loaded frame at time scale 4 runs
      // up to 0.2 s of sim, and one call (0.1 s at most) left the drawn body behind the feet on a fast climb, out of the lens,
      // only under load. P7-377: by time only; the foot planner walks a long call through on its own 60 Hz steps.
      this.lastPoseSim = simTime;
      const feet = p.syncFrame(alpha, poseSlices(poseDt));
      this.cordView?.update(animDt, p.cordGrip());
      this.threadView?.update(p.threadLineDraw());
      this.launcherView?.update(simTime);
      lap?.('rat');
      this.escort?.sync(alpha, animDt);
      this.pups?.sync(alpha, animDt);
      this.prisoners?.sync(alpha, animDt);
      this.kitten?.sync(alpha);
      this.ally?.sync(alpha, animDt);
      this.rivals?.sync(alpha, animDt);
      this.boss?.sync(alpha, animDt);
      // P6-030: the tail hold's taut line ends on the tail as drawn this frame.
      const tailLine = this.boss?.tailLine() ?? null;
      if (tailLine) this.threadView?.update(tailLine);
      const now = performance.now();
      const frameDt = this.lastPoseWall < 0 ? 1 / 60 : Math.min(0.1, (now - this.lastPoseWall) / 1000);
      this.lastPoseWall = now;
      if (!world.manualCamera) {
        // The camera steps on the sim clock; a subtitle that comes up while the sim is held is framed at once (zero length step).
        // P7-196: a bigger UI text size makes a taller box: the tilt grows with it (P7-430: Subtitle size Large too).
        p.rig.subtitleTiltScale = subtitleBoxScale(settings.access.textScale, settings.access.subtitleSize);
        if (p.rig.setSubtitleFraming(this.subtitleUp || this.bossSubtitle) && this.game.loop.paused) p.reframe();
        p.rig.setDialogue(this.storyLineUp);
        p.updateCamera(world.camera, feet, frameDt);
        // P4-071: the end beat eases from the last drawn frame onto the end framing the rig was pinned to.
        this.blendEndCamera(world.camera);
        // P6-071: what hides Shiro from the camera just placed fades (the camera path is untouched).
        this.subjectOccluder(world.camera.position, frameDt);
        lap?.('camera');
      } else {
        clearOccluder();
        // P5-054: the catch cam keeps the captor and the rat framed while they settle.
        if (this.catchShot) this.aimCatchCam(world.camera);
      }
      // P6-054: a rat of the line against the lens just placed is not drawn.
      this.prisoners?.lensHide(world.camera.position);
      // P4-082: the telegraph ring faces the camera just placed.
      this.drawTelegraphRing([feet.x, feet.y, feet.z], world.manualCamera ? null : world.camera);
      // P4-007: the throw marker, the lobs and the puffs.
      this.throws?.sync(alpha);
      if (--this.occluderSweep <= 0) {
        this.occluderSweep = 90;
        installOccluderDither(world.scene, [p.object, this.noiseFx?.object, this.goalFx?.object, this.targetFx?.object, this.teleFx?.object]);
      }
      this.followShadow(world.manualCamera ? null : feet);
      // P2B-023: a cutscene shot's key light is the follow fill aimed at its subject (camera side, at the subject's height).
      const key = world.manualCamera ? this.cutsceneKey : null;
      if (key) this.focusScratch.set(key.at[0], key.at[1] - KEY_RISE, key.at[2]);
      else this.focusScratch.set(feet.x, feet.y, feet.z);
      this.toCamScratch.set(world.camera.position.x - this.focusScratch.x, 0, world.camera.position.z - this.focusScratch.z);
      if (key && key.side !== 0) {
        // P7-269: the key swung off the camera axis (positive: toward the camera's right, seen from the camera).
        const c = Math.cos(key.side);
        const sn = Math.sin(key.side);
        const x = this.toCamScratch.x;
        const z = this.toCamScratch.z;
        this.toCamScratch.set(x * c + z * sn, 0, -x * sn + z * c);
      }
      this.render.setFocus(this.focusScratch, this.toCamScratch, world.manualCamera ? 0 : p.rig.last.tunnel);
    }
    this.updateProbes(world, simTime);
    this.debugDraw?.update();
    this.drawnCam.pos.copy(world.camera.position);
    this.drawnCam.quat.copy(world.camera.quaternion);
    this.drawnCam.fov = world.camera.fov;
    this.drawnCam.set = true;
  }

  /** P4-071: the camera of the last posed frame (what the screen shows), where the end beat's ease starts. */
  private readonly drawnCam = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 60, set: false };
  /** P4-071: the end beat's camera ease (wall clock), from `drawnCam` onto the follow rig. */
  private endBlend: { off: THREE.Vector3; quat: THREE.Quaternion; fov: number; t0: number; ms: number } | null = null;
  private readonly endBlendQ = new THREE.Quaternion();
  private readonly endBlendArc = new THREE.Quaternion();
  private readonly endBlendV = new THREE.Vector3();
  private readonly endBlendW = new THREE.Vector3();

  /**
   * P4-071: the mission end beat's camera. Pins the rig on the end framing (`pinEndCamera`, P7-097: the same three quarter
   * view the results card shows) and, with `ms` > 0, eases the drawn camera there from the last frame on screen (a talk
   * two-shot or the follow camera), smoothstep on the wall clock, while the rig keeps following the rat. The ease swings
   * round the rig's pivot (direction slerped, arm length eased) and is pulled in where a wall stands in the way, so it never
   * passes through a wall the way a straight line between the two poses would. With 0 it cuts (under a black). False
   * without a player or while a cutscene owns the camera.
   */
  endBeatCamera(ms: number): boolean {
    const w = this.world;
    const p = this.player;
    if (!w || !p) return false;
    const from = this.drawnCam.set ? { pos: this.drawnCam.pos.clone(), quat: this.drawnCam.quat.clone(), fov: this.drawnCam.fov } : { pos: w.camera.position.clone(), quat: w.camera.quaternion.clone(), fov: w.camera.fov };
    if (!this.pinEndCamera()) return false;
    this.endBlend = ms > 0 ? { off: from.pos.sub(p.rig.pivotPoint), quat: from.quat, fov: from.fov, t0: performance.now(), ms } : null;
    if (this.endBlend) this.blendEndCamera(w.camera);
    return true;
  }

  // ---- P5-054: who caught you -------------------------------------------------------------------------------------

  /** The catch cam on screen: the fixed camera spot, the captor's live key point (the aim follows it and the rat). */
  private catchShot: { captor: string; kind: Captor['kind']; pos: THREE.Vector3; fov: number; point: () => THREE.Vector3 | null; pose: CatchCamPose; aims: number; lost: number; worst: { rat: number; captor: number } } | null = null;
  /** The last catch cam asked for (debug `region('catchCam')`), kept after it ends. */
  private catchLast: Record<string, unknown> | null = null;

  private guardById(id: string): Guard | null {
    return this.guards?.get(id) ?? null;
  }

  /**
   * P5-054: who a catch's `by` id is (a guard, a sleeping cat, Shiro, a CCTV camera, M07's cage) and, for a human, what took
   * his meter to alert. A scripted catch with no `how` from a man who was not alert (M26's locker) is "found".
   */
  captor(by: string, how: string | null): Captor | null {
    const g = this.guardById(by);
    if (g) {
      const cause = g.alertCause;
      const via = how === null && g.meter.state !== 'alert' ? 'found' : (cause?.via ?? 'sight');
      return { id: by, kind: 'human', name: humanName(g.spec.archetype), via, surface: via === 'noise' ? (cause?.surface ?? null) : null };
    }
    if (this.cats?.hunter(by)) return { id: by, kind: 'shiro', name: 'Shiro' };
    if (this.cats?.market(by)) return { id: by, kind: 'cat', name: 'The market cat' };
    if (this.cats?.get(by) || this.cats?.walker(by)) return { id: by, kind: 'cat', name: 'The cat' };
    if (this.guards?.cameras.some((c) => c.spec.id === by)) return { id: by, kind: 'camera', name: 'The camera' };
    if (by === 'cage') return { id: by, kind: 'trap', name: 'The trap' };
    return null;
  }

  /** The captor's key points in order of preference (a face, then lower on the body), live (bones move). */
  private captorPoints(by: string): Array<() => THREE.Vector3 | null> {
    const at = (o: THREE.Object3D | undefined | null, up = 0): (() => THREE.Vector3 | null) => () => {
      if (!o) return null;
      o.updateWorldMatrix(true, false);
      const v = o.getWorldPosition(new THREE.Vector3());
      v.y += up;
      return v;
    };
    const g = this.guardById(by);
    if (g) {
      const b = g.actor.model.bones;
      return [at(b.head, 0.04), at(b.chest), at(b.hips)];
    }
    const cat = this.cats?.get(by) ?? this.cats?.walker(by);
    if (cat) return [at(cat.model.bone('head')), at(cat.object, 0.12)];
    const cam = this.guards?.cameras.find((c) => c.spec.id === by);
    if (cam) {
      const p = cam.spec.pos;
      return [() => new THREE.Vector3(p[0], p[1], p[2])];
    }
    return [];
  }

  /** The rat's body centre now (its drawn root, a little up from the feet). */
  private ratCentre(): THREE.Vector3 | null {
    const o = this.player?.object;
    return o ? new THREE.Vector3(o.position.x, o.position.y + 0.05, o.position.z) : null;
  }

  /**
   * P5-054: the catch cam. Cuts the camera to a spot that frames the captor `by` (face, head or lens) and the rat
   * (`solveCatchCam` against the world colliders, the drawn meshes and the actor boxes) and holds it, aiming at both each
   * frame, until `endCatchCam`. False (the follow camera stays) without a captor in this region or a spot that fits.
   */
  catchCam(by: string): boolean {
    const w = this.world;
    const p = this.player;
    const ph = this.physics;
    const rat = this.ratCentre();
    this.catchShot = null;
    if (!w || !p || !ph || !rat || w.manualCamera) {
      this.catchLast = { by, ok: false, why: !w || !p ? 'no player' : w.manualCamera ? 'camera owned' : 'no physics' };
      return false;
    }
    const kind = this.captor(by, 'catch')?.kind ?? 'other';
    const fns = this.captorPoints(by);
    const pts = fns.map((f) => f()).filter((v): v is THREE.Vector3 => v !== null);
    if (pts.length === 0) {
      this.catchLast = { by, kind, ok: false, why: 'no captor point' };
      return false;
    }
    const occ = this.actorOccluderList().slice();
    const own = (id: string): boolean => id === `guard:${by}` || id === `cat:${by}` || id.endsWith(`:${by}`);
    const drawn = p.drawnOccluders;
    const v = (a: V3): { x: number; y: number; z: number } => ({ x: a[0], y: a[1], z: a[2] });
    const lineClear = (a: V3, b: V3): boolean => {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l = Math.hypot(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0);
      if (l < 1e-4) return true;
      const dir = { x: (d[0] ?? 0) / l, y: (d[1] ?? 0) / l, z: (d[2] ?? 0) / l };
      // Stop 6 cm short: the key point sits inside the captor's collider (a cat's body) or against a wall (a lens).
      const hit = ph.raycastWorld(v(a), dir, Math.max(0, l - 0.06), false);
      if (hit) return false;
      if (drawn && drawn.segmentHit(v(a), { x: b[0] - dir.x * 0.06, y: b[1] - dir.y * 0.06, z: b[2] - dir.z * 0.06 }) !== null) return false;
      return true;
    };
    const stats: CatchCamStats[] = [];
    const pose = solveCatchCam([rat.x, rat.y, rat.z], pts.map((q) => [q.x, q.y, q.z] as V3), w.camera.aspect || 16 / 9, {
      free: (q, r) => !ph.sphereTouchesWorld(v(q), r) && !(drawn?.sphereTouches(v(q), r) ?? false),
      sweep: (a, b, r) => {
        const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const l = Math.hypot(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0);
        if (l < 1e-4) return true;
        return ph.castSphere(v(a), { x: (d[0] ?? 0) / l, y: (d[1] ?? 0) / l, z: (d[2] ?? 0) / l }, l, r) === null;
      },
      sees: (a, b, what) => {
        if (!lineClear(a, b)) return false;
        // The captor's own boxes are skipped for both: its key point is inside them, and a stomp's shoe is over the rat.
        void what;
        const list = occ.filter((o) => !own(o.id));
        return actorOnLines(list, new THREE.Vector3(...a), [new THREE.Vector3(...b)], 0) === null;
      },
    }, stats);
    const r3 = (q: THREE.Vector3): number[] => [q.x, q.y, q.z].map((n) => Number(n.toFixed(3)));
    if (!pose) {
      this.catchLast = { by, kind, ok: false, why: 'no spot fits', rat: r3(rat), points: pts.map(r3), stats };
      return false;
    }
    // The point the pose was solved for (the first one that fit), live from now on.
    const which = pose.point;
    const point = fns[which] ?? (() => null);
    this.catchShot = { captor: by, kind, pos: new THREE.Vector3(...pose.pos), fov: pose.fov, point, pose, aims: 0, lost: 0, worst: { rat: 0, captor: 0 } };
    w.manualCamera = true;
    this.aimCatchCam(w.camera);
    this.catchLast = { by, kind, ok: true, point: which, pos: pose.pos.map((n) => Number(n.toFixed(3))), fov: pose.fov, ratNdc: pose.ratNdc.map((n) => Number(n.toFixed(3))), captorNdc: pose.captorNdc.map((n) => Number(n.toFixed(3))), score: Number(pose.score.toFixed(3)), rat: r3(rat), points: pts.map(r3), stats };
    return true;
  }

  /** The catch cam's per frame aim: from its fixed spot, along the bisector of the rat and the captor's live point. */
  private aimCatchCam(cam: THREE.PerspectiveCamera): void {
    const c = this.catchShot;
    if (!c) return;
    const rat = this.ratCentre();
    const q = c.point();
    if (!rat || !q) {
      c.lost++;
      return;
    }
    const f = bisector([c.pos.x, c.pos.y, c.pos.z], [rat.x, rat.y, rat.z], [q.x, q.y, q.z]);
    if (!f) {
      c.lost++;
      return;
    }
    c.aims++;
    cam.position.copy(c.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(c.pos.x + f[0], c.pos.y + f[1], c.pos.z + f[2]);
    if (Math.abs(cam.fov - c.fov) > 1e-3 || cam.near !== 0.02) {
      cam.fov = c.fov;
      cam.near = 0.02;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
    // The whole hold is checked, not only the cut: the worst |NDC| either point reached over every aimed frame.
    const n = (v: THREE.Vector3): number => {
      const q = v.clone().project(cam);
      return q.z > 1 ? 9 : Math.max(Math.abs(q.x), Math.abs(q.y));
    };
    c.worst.rat = Math.max(c.worst.rat, n(rat));
    c.worst.captor = Math.max(c.worst.captor, n(q));
  }

  /** P5-054: ends the catch cam (under the black, before the reload): the follow camera has the view again. */
  endCatchCam(): void {
    if (!this.catchShot) return;
    const c = this.catchShot;
    this.catchShot = null;
    if (this.catchLast) this.catchLast = { ...this.catchLast, aims: c.aims, lost: c.lost, worstNdc: { rat: Number(c.worst.rat.toFixed(3)), captor: Number(c.worst.captor.toFixed(3)) } };
    const w = this.world;
    if (!w) return;
    w.manualCamera = false;
    if (this.player) {
      this.player.rig.applyTo(w.camera);
    }
  }

  /** P5-054 debug: the catch cam on screen (or the last one), `region('catchCam')`. */
  catchCamInfo(): Record<string, unknown> | null {
    return this.catchShot ? { ...this.catchLast, active: true, aims: this.catchShot.aims, lost: this.catchShot.lost, worstNdc: { rat: Number(this.catchShot.worst.rat.toFixed(3)), captor: Number(this.catchShot.worst.captor.toFixed(3)) } } : this.catchLast ? { ...this.catchLast, active: false } : null;
  }

  /** P4-071: how far the end beat's camera ease is (0 to 1), null when none runs (`ui('state').endBeat.camera`). */
  get endBeatBlend(): number | null {
    const b = this.endBlend;
    return b ? Math.min(1, (performance.now() - b.t0) / b.ms) : null;
  }

  private blendEndCamera(cam: THREE.PerspectiveCamera): void {
    const b = this.endBlend;
    if (!b) return;
    const t = Math.min(1, Math.max(0, (performance.now() - b.t0) / b.ms));
    if (t >= 1) {
      this.endBlend = null;
      return;
    }
    const k = t * t * (3 - 2 * t);
    const pivot = this.player?.rig.pivotPoint;
    if (pivot) {
      // Round the pivot: the start offset's direction turned toward the rig's (slerp), its length eased to the rig's arm.
      const to = this.endBlendW.copy(cam.position).sub(pivot);
      const la = b.off.length();
      const lb = to.length();
      if (la > 1e-4 && lb > 1e-4) {
        const dir = this.endBlendV.copy(b.off).divideScalar(la);
        this.endBlendArc.setFromUnitVectors(dir, to.divideScalar(lb));
        this.endBlendQ.identity().slerp(this.endBlendArc, k);
        dir.applyQuaternion(this.endBlendQ);
        let len = la + (lb - la) * k;
        // A wall in the way pulls the camera in toward the pivot (as the follow rig's own arm does).
        const hit = this.physics?.castSphere({ x: pivot.x, y: pivot.y, z: pivot.z }, { x: dir.x, y: dir.y, z: dir.z }, len, 0.05) ?? null;
        if (hit !== null && hit < len) len = Math.max(0.12, hit - 0.03);
        cam.position.copy(pivot).addScaledVector(dir, len);
      }
    }
    this.endBlendQ.copy(cam.quaternion);
    cam.quaternion.copy(b.quat).slerp(this.endBlendQ, k);
    const fov = b.fov + (cam.fov - b.fov) * k;
    if (Math.abs(fov - cam.fov) > 1e-3) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  /** P2B-007 light probes: every character in the scene samples the region's grid, the player's sample drives the fill. */
  private readonly probes = new ProbeSystem();
  private lastProbeSim = -1;

  private updateProbes(world: World, simTime: number): void {
    const dt = this.lastProbeSim < 0 ? 0 : Math.min(0.1, Math.max(0, simTime - this.lastProbeSim));
    this.lastProbeSim = simTime;
    const grid = this.built ? (probeStatus(this.built.root)?.grid ?? null) : null;
    // P7-182: the probes light the characters on every preset (Low too), so the rat's colour does not change with it.
    const fill = this.probes.update(world.scene, grid, dt, this.player?.model.object ?? null, true, this.render.fillPresetColor, this.render.rimPresetColor);
    this.render.setFillProbe(fill);
  }

  private readonly focusScratch = new THREE.Vector3();
  private readonly toCamScratch = new THREE.Vector3();

  /** The key light shadow box follows the player (rat scale, about 5 m box) unless a fixed camera pose is in use. */
  private followShadow(feet: { x: number; y: number; z: number } | null): void {
    const sh = this.built?.shadow;
    if (!sh?.follow) return;
    if (feet) {
      this.render.setShadowCenter(new THREE.Vector3(feet.x, feet.y, feet.z));
      this.shadowFollowing = true;
    } else if (this.shadowFollowing) {
      this.render.setShadowCenter(sh.center);
      this.shadowFollowing = false;
    }
  }

  /**
   * Walks the player through the link at anchor `via` of the current region. A link served by a connector (P2-076,
   * `connectors/defs.ts`) loads the connector and the trip goes on there (`style`: `walk` the player crosses it, the game;
   * `pass` the hand over runs as soon as the next region is ready, debug scripts; `off` the old cut). Any other link: fade
   * out, build the target (a preloaded copy is reused), arrive on the target's matching anchor, fade in. Returns the region
   * it arrived in, or null when there is no such link, a transition is already running, or the trip was cut short.
   */
  async travel(via: string, o: { style?: TripStyle; mode?: TripMode; to?: string } = {}): Promise<TravelResult | null> {
    const from = this.regionId;
    // P3-035: one anchor can lead to two regions (the alley's drain: the den, or the storm drains in M20): `to` picks one.
    const link = this.manager.linkVia(via, o.to);
    if (!from || !link || this.travelling || !this.manager.has(link.to)) return null;
    const route = o.style === 'off' ? null : connectorFor(from, via);
    if (route && route.to.region === link.to && this.manager.has(route.def.id)) return this.connectorTrip(from, route, o.style ?? 'walk', o.mode);
    this.travelling = true;
    try {
      const variant = this.lastVariant ?? this.render.variant;
      const cover = this.fade?.cover;
      if (cover) {
        // P2-112: the loading screen (or the plain fade for a quick load) covers the walk; it fades back by itself.
        this.tripT0 = performance.now();
        this.tripMarks = [];
        this.markTrip('start');
        await cover.run({ kind: 'travel', region: link.to }, async (progress) => {
          await this.manager.preload(link.to, this.manager.variantFor(link.to, variant));
          this.markTrip(`${link.to} built`);
          // P7-356: compiled, uploaded and its arrival built in slices under the cover (as a connector trip does), so the
          // swap skips its warm up: in one task it was 0.75 to 1.3 s on a phone (4x throttle), the loading screen frozen.
          await this.prewarm(link.to, variant);
          this.markTrip('swap');
          await this.load(link.to, undefined, { from, onProgress: progress, rewarm: true });
          this.markTrip('swapped');
          this.warmArrivalSurfaces();
        });
      } else {
        await Promise.all([this.fade?.to(1, 160), this.manager.preload(link.to, this.manager.variantFor(link.to, variant))]);
        await this.load(link.to, undefined, { from });
        void this.fade?.to(0, 240);
      }
      const spawn = this.built ? (this.manager.arrivalAnchor(this.built, from) ?? null) : null;
      return { from, to: link.to, spawn };
    } finally {
      this.travelling = false;
    }
  }

  /**
   * P2-076: into a connector. The connector is small: it loads under a short plain fade (never the loading screen), the rat
   * starts on the end it came in by (a repeat trip nearer the far end), and the next region builds in the background while
   * the rat crosses (`stepTrip` hands over at the far end once it is resident). Resolves when the rat arrives, or null when
   * another load cut the trip short.
   */
  private async connectorTrip(from: string, route: ConnectorRoute, style: TripStyle, modeOverride?: TripMode): Promise<TravelResult | null> {
    this.travelling = true;
    this.tripT0 = performance.now();
    this.tripMarks = [];
    this.markTrip('start');
    // P7-313: the next region's arriving humans are meshed in a worker while the connector builds and the rat crosses.
    void this.arrivalShapesAhead(route.to.region).catch(() => false);
    const variant = this.lastVariant ?? this.render.variant;
    const seen = this.saveStore?.get().eventsSeen.includes(connectorSeenKey(route.def.id)) ?? false;
    const mode = tripMode(seen, modeOverride);
    let cover: SwapCover | null = null;
    let entrySwapMs: number | null = null;
    try {
      // Built and its shaders compiled while the rat is still at the mouth (a moment, no long frame), then a short fade.
      await this.manager.preload(route.def.id, this.manager.variantFor(route.def.id, variant));
      await this.prewarm(route.def.id, variant);
      this.markTrip('connector ready');
      cover = await this.coverSwap(160);
      this.markTrip('covered');
      this.tripLoading = true;
      const s0 = performance.now();
      await this.load(route.def.id, undefined, { spawn: tripSpawn(route.from, mode) });
      entrySwapMs = round1(performance.now() - s0);
      this.markTrip('swapped');
    } catch (e) {
      if (cover) void this.uncoverSwap(cover, 0);
      throw e;
    } finally {
      this.tripLoading = false;
      this.travelling = false;
    }
    // The climb profiles of the connector's stack and towels (a long frame the player would otherwise feel at the first
    // climb). P7-098: one climbable a frame, from the next frame on (all at once they were a 41 ms frame in the dissolve).
    if (style === 'walk' && this.player) void this.warmSurfacesSpread(this.player);
    // P2-164: the next region's background work (a build when it is not preloaded, its compile, a mission's guards) waits
    // for the fade in: started in the swap task it made the frames under the black longer (the fade in is CSS and keeps
    // going, but the connector's first frames and the screen behind it waited).
    const shown = cover ? this.uncoverSwap(cover, 240) : Promise.resolve();
    const exit = this.anchorPos(route.to.exit) ?? [0, 0, 0];
    const record: TripRecord = { id: route.def.id, from, to: route.to.region, mode, style, seconds: null, readyAfter: null, hits: 0, swapMs: null, entrySwapMs, result: 'running' };
    this.lastTrip = record;
    return new Promise<TravelResult | null>((resolve) => {
      const trip: ActiveTrip = { route, fromRegion: from, mode, style, startSim: this.game.loop.simTime, exit, ready: false, handing: false, record, resolve };
      this.trip = trip;
      this.game.bus.emit('connector:trip', { phase: 'start', id: route.def.id, from, to: route.to.region, mode });
      const target = route.to.region;
      void shown
        .then(() => (this.trip === trip ? this.manager.preload(target, this.manager.variantFor(target, variant)) : undefined))
        .then(() => (this.trip === trip ? this.prewarm(target, variant) : undefined))
        .then(() => {
          if (this.trip !== trip) return;
          trip.ready = true;
          record.readyAfter = Number((this.game.loop.simTime - trip.startSim).toFixed(3));
        })
        .catch(() => undefined);
    });
  }

  /**
   * P7-258: a cutscene's look ahead. Builds the region of the next shot in the background (the build, its build hooks, its
   * textures decoded) and compiles its shader programs (`prewarm`), so the cut to it is a short swap under the black dip.
   * Two levels, by the GPU memory left under the preset's budget (`cutAheadMode`): `full` also uploads its textures and
   * buffers (the swap skips the warm up), `programs` uploads nothing (the swap's warm up uploads, as the old cut did). `input` is the look the cut loads it with (the same variant, or the load builds it again).
   * Resolves true once it is ready, false when it was not built (memory, a connector trip, the region is current).
   */
  async preloadAhead(id: string, input?: Record<string, string>, o: { carried?: boolean } = {}): Promise<boolean> {
    if (!this.manager.has(id) || this.regionId === id || this.trip || this.travelling) return false;
    const variant = this.manager.variantFor(id, loadVariant(input, this.lastVariant ?? this.render.variant));
    const gen = this.aheadGen; // `dropAhead` moves it on: a look ahead outlived by its cutscene drops what it built
    const rec: CutAheadRecord = { id, asked: performance.now(), mode: null, ready: null, skipped: null, gpuMB: null, addMB: null, peakMB: null };
    this.cutAheadLog.push(rec);
    if (this.cutAheadLog.length > 12) this.cutAheadLog.shift();
    const first = this.cutAheadMode(rec, 0);
    if (!first) return false;
    this.aheadIds.add(id);
    // Debug: the wall clock marks of the build and the compile (`region('connector').marks`, as a trip's).
    this.tripT0 = rec.asked;
    this.tripMarks = [];
    await this.manager.preload(id, variant);
    this.markTrip(`${id} built`);
    if (gen !== this.aheadGen || !this.aheadIds.has(id)) {
      this.manager.drop(id);
      return false;
    }
    const built = this.manager.preloadedRegion(id);
    if (!built) return false;
    // Checked again now that it is built and before anything is uploaded: what its own textures add (`cutAheadAddMB`,
    // at least the preset's measured share of a region) picks the level, or none (dropped: the cut loads it the old way).
    const add = Math.max(cutAheadAddMB(built.root, this.world?.scene ?? null), CUT_AHEAD.regionMB[this.render.quality.level]);
    rec.addMB = add;
    const mode = this.cutAheadMode(rec, add);
    if (!mode) {
      this.aheadIds.delete(id);
      this.manager.drop(id);
      return false;
    }
    rec.mode = mode;
    // A carried light the cut brings (a flashlight) is compiled with the region: shown on the pool now, not at the cut.
    await this.prewarm(id, variant, { programsOnly: mode === 'programs', carried: o.carried === true, cut: true });
    if (gen !== this.aheadGen || this.manager.preloadedRegion(id) !== built) return false;
    rec.ready = Math.round(performance.now() - rec.asked);
    const mem = textureMemory();
    if (mem.textureMB >= 0) rec.peakMB = Math.round((mem.textureMB + mem.renderbufferMB) * 10) / 10;
    return true;
  }

  /** P7-258: a cutscene ended or was skipped: what it built ahead and did not use goes (unless the mission needs it). */
  dropAhead(): void {
    this.aheadGen++;
    for (const id of this.aheadIds) if (this.manager.preloadedRegion(id)) this.manager.drop(id);
    this.aheadIds.clear();
  }

  /**
   * P7-258: the look ahead's level for a region whose own textures take `addMB` (0 before the build: is there room for the
   * programs level at all?), against the preset's GPU memory budget and what is resident now (measured where the debug
   * probe runs, else the estimate `cutAheadBaseMB`). Null (with the reason in `rec`): none, the old dip.
   */
  private cutAheadMode(rec: CutAheadRecord, addMB: number): CutAheadMode | null {
    if (this.cutAheadQuery === '0') {
      rec.skipped = 'off';
      return null;
    }
    if (this.cutAheadQuery === 'full' || this.cutAheadQuery === 'programs') return this.cutAheadQuery;
    const level = this.render.quality.level;
    const mem = textureMemory();
    const now = mem.textureMB >= 0 ? mem.textureMB + mem.renderbufferMB : cutAheadBaseMB(this.world?.scene ?? null, this.render.renderer, level);
    rec.gpuMB = Math.round(now * 10) / 10;
    const mode = cutAheadPick(level, now, addMB, { lowMemory: lowMemoryDevice() });
    if (!mode) rec.skipped = `memory: Low preset on a small device (${CUT_AHEAD.budgetMB[level]} MB budget, ${now.toFixed(0)} MB resident)`;
    return mode;
  }

  /** P7-258: regions a cutscene asked for ahead (dropped at its end when unused). */
  private readonly aheadIds = new Set<string>();
  private aheadGen = 0;
  /** Debug (P7-258): the cutscene look aheads, newest last (`region('cutAhead')`). */
  private readonly cutAheadLog: CutAheadRecord[] = [];
  /**
   * P7-258 `NEZUMI_QUERY=cutahead=`: `0` no look ahead (the negative control: the old dip), `full` or `programs` that level
   * with no memory check (to measure what each costs).
   */
  private readonly cutAheadQuery = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('cutahead') : null;

  /**
   * P2-076: compiles a preloaded region's shader programs (and the rat's, for that region's lights, both plain and
   * see-through) and uploads its textures in the background, so the swap to it has no long frame (`RenderSystem.precompile`).
   */
  private async prewarm(id: string, variant: RegionVariant, o: { programsOnly?: boolean; carried?: boolean; cut?: boolean; budgetMs?: SliceBudget; progress?: LoadProgress } = {}): Promise<void> {
    const programsOnly = o.programsOnly === true;
    const built = this.manager.preloadedRegion(id);
    if (!built || this.prewarmOff) return;
    const t0 = performance.now();
    // P7-114: under the loading screen (`budgetMs`) the steps below give a frame back only once that much work ran.
    const step = o.budgetMs ? budgetStep(o.budgetMs) : nextFrame;
    const progress = o.progress;
    // P2-164: what the mission adds the moment this region loads (the M02 cook, stand-ins of the lid and scraps), built now
    // so their bodies and programs are not made in the first frame after the hand over. They join the root for the compile
    // and its draw pass (after the wetness, as things added after a load have none), then leave it again.
    this.dropPrebuilt();
    const arrival = this.arrivalForecast?.(id) ?? null;
    // P2B-003: carried lights forecast for this region: the hidden carrier pool is shown before the compile below.
    if (this.carrierForecast?.(id) || o.carried) showCarrierLights(built.root);
    // P7-098: one body a frame (the cook is about 27 ms), then the stand-ins, so no frame of the trip carries them all.
    const looks: GuardLook[] = [];
    this.markTrip(`${id} prewarm`);
    // P7-313: the humans' mesh arrays come from a worker (started with the trip): building them here was one 25 to 30 ms
    // task (the M02 cook), 106 to 179 ms on a loaded machine, at the start of the trip.
    let shaped = false;
    await capWait(this.arrivalShapesAhead(id).then((ok) => (shaped = ok)), SHAPE_WAIT_MS);
    this.markTrip(`${id} shapes ${shaped ? 'ready' : 'not ready'}`);
    for (const spec of arrival?.actors ?? []) {
      // P3-010: a camera has no human body to build ahead (it is a few boxes, built on spawn).
      if (!isHumanSpawn(spec)) continue;
      const tl = performance.now();
      looks.push(buildGuardLook(spec, this.game.bus));
      this.markTrip(`${id} look ${spec.id} ${round1(performance.now() - tl)} ms`);
      await step();
    }
    const tw = performance.now();
    const warm = arrival?.warm?.() ?? null;
    if (warm) this.markTrip(`${id} warm ${round1(performance.now() - tw)} ms`);
    if (looks.length > 0 || warm) await step();
    // P4-050: the run time actors' stand-ins, their shapes from the workers, in a frame of their own.
    const late = this.runtimeActorForecast(id);
    let standIns: ActorStandIns | null = null;
    if (late) {
      await capWait(ActorStandIns.shapesAhead(late), SHAPE_WAIT_MS);
      await step();
      standIns = new ActorStandIns(late);
      await step();
    }
    if (this.manager.preloadedRegion(id) !== built || this.prewarmOff) {
      looks.forEach((l) => l.dispose());
      warm?.dispose();
      standIns?.dispose();
      return;
    }
    if (standIns) this.prebuiltStandIns = { built, standIns };
    this.markTrip(`${id} arrival built`);
    if (looks.length > 0 || warm) this.prebuilt = { built, looks, warm };
    // P7-098: the next rat's model too (1.2 ms of the swap): the region's player takes it at the load. In a frame of its
    // own: the build's last stage (a merge of all its parts) ends the frame before.
    if (built.colliders.length > 0) {
      await step();
      if (this.manager.preloadedRegion(id) !== built) return;
      this.prebuiltRat = { built, model: new RatModel(this.playerVariant(variant.era)) };
      this.markTrip(`${id} next rat built`);
    }
    const parts = [...looks.flatMap((l) => [l.actor.object, l.cone.object]), ...(warm?.objects ?? []), ...(standIns?.objects ?? [])];
    const p = this.player;
    const extras: THREE.Object3D[] = [];
    for (const o of [p?.object, p?.dust.object, this.noiseFx?.object, this.goalFx?.object, this.targetFx?.object, this.teleFx?.object]) if (o) extras.push(o);
    const ring = this.noiseFx;
    const goal = this.goalFx;
    const target = this.targetFx;
    const tele = this.teleFx;
    const fade = [
      ...(p
        ? [
            (): (() => void) => {
              p.model.setFade(0.5);
              return () => p.model.setFade(1);
            },
          ]
        : []),
      // P2-169: the noise ring compiled and drawn shown, even when the rat is quiet during the compile.
      ...(ring ? [(): (() => void) => ring.showAll()] : []),
      ...(goal ? [(): (() => void) => goal.showAll()] : []),
      ...(target ? [(): (() => void) => target.showAll()] : []),
      ...(tele ? [(): (() => void) => tele.showAll()] : []),
    ];
    const v = this.manager.variantFor(id, variant);
    // P7-098: what later features add to the build (`addBuildHook`) goes in before the compile and upload below.
    await this.runBuildHooks(id, built, v, true, step);
    // The region's texture files decoded, so the compile below uploads them (not the first frame that draws them).
    await assets.whenLoaded();
    if (this.manager.preloadedRegion(id) !== built || this.prewarmOff) return;
    // P7-093: the navmesh builds in its worker while the compile below runs (P7-258: a cutscene's cut builds it under its black).
    const navJob = o.cut ? null : this.prebuildNav(built, v).catch(() => undefined);
    this.markTrip(`${id} precompile`);
    let stats: Awaited<ReturnType<RenderSystem['precompile']>>;
    try {
      stats = await this.render.precompile(built.root, setupOf(built), v, extras, fade, (scene) => {
        for (const o of parts) built.root.add(o);
        installOccluderDither(scene, []);
      }, { programsOnly, ...(o.budgetMs ? { budgetMs: o.budgetMs } : {}), ...(progress ? { onPhase: (ph: string) => progress(COVER_PHASES[ph] ?? 0.5, 'compile') } : {}) });
    } finally {
      for (const o of parts) o.removeFromParent();
    }
    // The navmesh and the drawn occluder index too (each a few ms, in frames of their own).
    this.markTrip(`${id} precompiled (longest slice ${stats.longest.ms} ms, ${stats.longest.phase}; slowest upload ${JSON.stringify(stats.slowUpload)})`);
    if (this.manager.preloadedRegion(id) === built) {
      // P7-258: programs only (a cutscene's look ahead short of memory): the load still warms up (uploads), not skipped.
      if (!programsOnly) this.prewarmed.add(built);
      await navJob;
      this.markTrip(`${id} nav`);
      if (o.budgetMs) await step();
      else await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (!this.drawnIndexes.has(built)) this.drawnIndexes.set(built, DrawnOccluders.build(built.root));
      this.markTrip(`${id} drawn index`);
    }
    this.lastPrewarm = { id, ...stats, ms: Math.round(performance.now() - t0) };
  }

  /**
   * P7-313: starts the worker builds of the mesh arrays of the humans a mission adds when region `id` loads (its arrival
   * forecast), so `prewarm` only wraps them in buffers. Resolves true once every one is cached (or there are none).
   */
  private arrivalShapesAhead(id: string): Promise<boolean> {
    const arrival = this.arrivalForecast?.(id) ?? null;
    const jobs: Array<Promise<boolean>> = [];
    for (const spec of arrival?.actors ?? []) {
      if (!isHumanSpawn(spec)) continue;
      jobs.push(humanShapeAhead(spec.archetype, { ...(spec.bareHands ? { bareHands: true } : {}), ...(spec.carry ? { carry: spec.carry } : {}) }));
    }
    return Promise.all(jobs).then((r) => r.every(Boolean));
  }

  private prewarmOff = false;
  private readonly buildHooks: RegionBuildHook[] = [];
  /** Regions whose build hooks have run (once per built region). */
  private readonly hooked = new WeakSet<BuiltRegion>();

  /**
   * P7-098: adds work to every region build that must stay out of the swap frame (`RegionBuildHook`: P2B-010's grade
   * cross-fade, P2B-006's baked lighting). Returns the remover.
   */
  addBuildHook(hook: RegionBuildHook): () => void {
    this.buildHooks.push(hook);
    return () => {
      const i = this.buildHooks.indexOf(hook);
      if (i >= 0) this.buildHooks.splice(i, 1);
    };
  }

  private async runBuildHooks(id: string, built: BuiltRegion, variant: RegionVariant, background: boolean, slice: () => Promise<void> = nextFrame): Promise<void> {
    if (this.buildHooks.length === 0 || this.hooked.has(built)) return;
    this.hooked.add(built);
    for (const h of [...this.buildHooks]) await h({ id, built, variant, background, slice });
    this.markTrip(`${id} build hooks`);
  }
  /** Debug (P7-098): the build hook probe's calls (`region('buildHookProbe', {on})`). */
  private hookProbe: { off: () => void; calls: Array<{ id: string; background: boolean; precompile: string | null; at: number }> } | null = null;
  /** Debug (P7-098): wall clock marks of the last connector trip, ms after its start (`region('connector').marks`). */
  private tripMarks: Array<[string, number]> = [];
  private tripT0 = 0;
  private markTrip(what: string): void {
    this.tripBeats++;
    if (this.tripMarks.length < 100) this.tripMarks.push([what, Math.round((performance.now() - this.tripT0) * 10) / 10]);
  }
  /** P2-164: a mission's arrival content built for a preloaded region (`prewarm`), handed over when that region loads. */
  private prebuilt: { built: BuiltRegion; looks: GuardLook[]; warm: { objects: THREE.Object3D[]; dispose(): void } | null } | null = null;
  /** P2-164: the stand-ins of the last arrival, held until the next load. */
  private warmHeld: { dispose(): void } | null = null;
  private arrivalForecast: ((region: string) => RegionArrival | null) | null = null;

  /**
   * P2-164: who knows what is added to a region the moment it loads (the mission runtime): a connector trip builds and
   * compiles it with the region in the background.
   */
  setArrivalForecast(fn: ((region: string) => RegionArrival | null) | null): void {
    this.arrivalForecast = fn;
  }

  /** P2B-003: whether a load of `region` brings a carried light (the mission runtime): its carrier pool is shown. */
  setCarrierForecast(fn: ((region: string) => boolean) | null): void {
    this.carrierForecast = fn;
  }

  private carrierForecast: ((region: string) => boolean) | null = null;

  /** P4-050: starts the worker builds of these actors' bodies (cached for the page; a no-op once built). */
  prepareActorShapes(looks: RuntimeActorLooks): void {
    void ActorStandIns.shapesAhead(looks);
  }

  /** P4-050: the looks of the actors the running mission adds to a region at run time (`MissionDef.runtimeActors`). */
  setRuntimeActorForecast(fn: ((region: string) => RuntimeActorLooks | null) | null): void {
    this.mainActorForecast = fn;
  }

  private mainActorForecast: ((region: string) => RuntimeActorLooks | null) | null = null;
  /** Debug (P4-050): looks added to the forecast per region (`region('standIns', {extra})`). */
  private actorForecastExtra: Record<string, RuntimeActorLooks> | null = null;
  private runtimeActorForecast(region: string): RuntimeActorLooks | null {
    const main = this.mainActorForecast?.(region) ?? null;
    const extra = this.actorForecastExtra?.[region] ?? null;
    const warm = main?.warm ?? extra?.warm;
    const l: RuntimeActorLooks = { cats: [...(main?.cats ?? []), ...(extra?.cats ?? [])], rivals: [...(main?.rivals ?? []), ...(extra?.rivals ?? [])], ...(warm ? { warm } : {}) };
    return ActorStandIns.empty(l) ? null : l;
  }
  /** P4-050: the run time actors' stand-ins of the current region, held (parked) until the next load keeps their programs. */
  private standIns: ActorStandIns | null = null;
  /** P4-050: stand-ins built and compiled with a preloaded region (a connector trip), taken by its load. */
  private prebuiltStandIns: { built: BuiltRegion; standIns: ActorStandIns } | null = null;

  /**
   * P4-010: which rat the player is at the next load: the running mission's `playAs` (the mission runtime), else Haru. The
   * player is built per region load, so a mission that plays as young Tetsu swaps the rat at its load and the first load
   * after it ends (the den, the next mission) brings Haru back. The save is never touched.
   */
  setPlayerForecast(fn: ((era?: string) => string | null) | null): void {
    this.playerForecast = fn;
  }

  /**
   * P7-008: the bodies the first load meshes, in workers while the title shows: the player's look and what these regions'
   * builds make (the den's sleeping pups). Cached for the session; a load that comes first waits for them (no double work).
   */
  looksAhead(regionIds: readonly string[]): Promise<unknown> {
    const jobs: Promise<unknown>[] = [ratShapeAhead(resolveRatParams(this.playerVariant()))];
    for (const id of regionIds) if (this.manager.has(id)) jobs.push(this.manager.shapesAhead(id, this.render.variant));
    return Promise.all(jobs).catch(() => undefined);
  }

  /** P4-029: called with the era of the load (a flashback's rat only in its own era). */
  private playerForecast: ((era?: string) => string | null) | null = null;

  /** P4-011: a debug override of the player's rat (`region('playAs')`), staging only. */
  private debugPlayAs: RatVariantId | null = null;
  /** P7-308: textures the `leakTexture` debug command holds on the GPU (negative control for the texture counts). */
  private readonly debugLeakedTextures: THREE.Texture[] = [];

  private playerVariant(era?: string): RatVariantId {
    const id = this.debugPlayAs ?? this.playerForecast?.(era) ?? null;
    return id && isRatVariantId(id) ? id : 'haru';
  }

  /** P4-010: the rat on screen is not Haru (young Tetsu): no gadget, no throwable and no cosmetics on him, the save untouched. */
  get loadoutLocked(): boolean {
    return this.player ? loadoutFor(this.player.model.params.id, null, null).locked : false;
  }

  /**
   * P5-067: the gadget in the player's slot now (a mission's lent gadget wins over the save: the shield M33, M38 and M40
   * force, M18's Thread-Line; null for young Tetsu), or undefined with no player (the HUD then reads the save).
   */
  get slotGadget(): string | null | undefined {
    return this.player ? this.player.equippedGadget : undefined;
  }

  /** P7-098: the rat model built with the next region in the background, taken by its player at the load. */
  private prebuiltRat: { built: BuiltRegion; model: RatModel } | null = null;

  private dropPrebuilt(): void {
    this.prebuiltRat?.model.dispose();
    this.prebuiltRat = null;
    const pre = this.prebuilt;
    this.prebuilt = null;
    pre?.looks.forEach((l) => l.dispose());
    pre?.warm?.dispose();
    this.prebuiltStandIns?.standIns.dispose();
    this.prebuiltStandIns = null;
  }
  /** Debug: the last background shader compile (`region('connector').prewarm`). */
  lastPrewarm: Record<string, unknown> | null = null;

  /** P2-076: each sim step of a trip: at the far end (or at once for a `pass` trip) with the next region resident, hand over. */
  private stepTrip(): void {
    const trip = this.trip;
    if (!trip || trip.handing || !trip.ready) return;
    const p = this.player?.snapshot();
    const elapsed = this.game.loop.simTime - trip.startSim;
    const arrived = trip.style === 'pass' ? elapsed >= PASS_MIN_SEC : !!p && p.grounded && atExit(p.pos, trip.exit, exitZone(trip.route.def, trip.route.to));
    if (!arrived) return;
    trip.handing = true;
    trip.record.seconds = Number(elapsed.toFixed(3));
    void this.handOver(trip);
  }

  /** P2-076: the far end of a connector: a short fade, the swap to the (already built) next region, its link anchor. */
  private async handOver(trip: ActiveTrip): Promise<void> {
    this.markTrip('hand over');
    const cover = await this.coverSwap(140);
    this.markTrip('covered');
    if (this.trip !== trip) {
      void this.uncoverSwap(cover, 0);
      return;
    }
    const to = trip.route.to;
    const t0 = performance.now();
    this.tripLoading = true;
    try {
      await this.load(to.region, undefined, { from: trip.fromRegion, ...(to.arrive ? { spawn: to.arrive } : {}) });
    } catch (e) {
      this.tripLoading = false;
      void this.uncoverSwap(cover, 0);
      this.endTrip('aborted');
      throw e;
    }
    this.tripLoading = false;
    trip.record.swapMs = round1(performance.now() - t0);
    this.markTrip('swapped');
    this.warmArrivalSurfaces();
    this.firstStepAhead(to.region, trip.record);
    // P2-182: the held frame (or the black) dissolves into the next region's first drawn frame.
    void this.uncoverSwap(cover, 260);
    const spawn = to.arrive ?? (this.built ? (this.manager.arrivalAnchor(this.built, trip.fromRegion) ?? null) : null);
    // A first full walk through marks the connector crossed: the next trips are short.
    if (trip.mode === 'full' && trip.style === 'walk' && this.saveStore) {
      const key = connectorSeenKey(trip.route.def.id);
      if (!this.saveStore.get().eventsSeen.includes(key)) this.saveStore.update((d) => void d.eventsSeen.push(key));
    }
    this.endTrip('arrived', { from: trip.fromRegion, to: to.region, spawn, connector: trip.record });
  }

  /**
   * P7-356: right after a trip's swap, still under its cover: the climb profiles by the arrival (the rat may start on one).
   * The rest are built on the first walk up to them, as before: spread in the background (`warmSurfacesSpread`) one slice
   * of a tall surface was a 254 ms frame on a phone, seconds after the arrival.
   */
  private warmArrivalSurfaces(): void {
    const p = this.player;
    if (!p) return;
    this.markTrip(`arrival surfaces ${p.warmSurfacesNear(ARRIVAL_WARM_M)}`);
  }

  /** P7-098: the player's climb profiles worked out in the background, about 6 ms a frame. */
  private async warmSurfacesSpread(p: PlayerSystem): Promise<void> {
    const steps = p.surfaceWarmSteps();
    for (;;) {
      await nextFrame();
      if (this.player !== p) return;
      const t0 = performance.now();
      while (performance.now() - t0 < 6) if (steps.next().done) return;
    }
  }

  /**
   * P7-098: the new region's first fixed step, run in a task of its own right after the swap, before the next frame. That
   * step carries the mission's arrival (M02: the cook, the lid, the scraps), the guards' and the physics' first steps
   * (about 8 ms); in the first frame of the new region they came on top of the rat's settle (17 ms in all). The swap's
   * frame has the room. It is the very step that frame would have run (same sim time, `FixedStepLoop.stepAhead`), so the
   * first frame shows the same rat and cook; it only runs one step fewer. Skipped when a frame came first or the sim is held.
   */
  private firstStepAhead(region: string, record: TripRecord): void {
    const frame = this.game.loop.frames;
    setTimeout(() => {
      if (this.game.loop.frames !== frame || this.regionId !== region || this.trip) return;
      const t0 = performance.now();
      if (this.game.loop.stepAhead()) record.stepAheadMs = round1(performance.now() - t0);
    }, 0);
  }

  /**
   * P2-182: covers a quick swap. The last drawn frame is held over the canvas (`FadeApi.freeze`), so the player never sees a
   * plain black screen; without a freeze (tests) or when no frame comes (a hidden tab) it is the black fade of `ms`.
   */
  private async coverSwap(ms: number): Promise<SwapCover> {
    this.swapCoveredAt = performance.now();
    const freeze = this.fade?.freeze;
    if (freeze && (await freeze.hold())) return 'freeze';
    await this.fade?.to(1, ms);
    return 'black';
  }

  /** P2-182: takes a `coverSwap` away over `ms` (a held frame waits for the new region's first frame, then dissolves). */
  private uncoverSwap(cover: SwapCover, ms: number): Promise<void> {
    this.swapCoveredAt = null;
    if (cover === 'freeze') return this.fade?.freeze?.release(ms) ?? Promise.resolve();
    return this.fade?.to(0, ms) ?? Promise.resolve();
  }

  private endTrip(result: 'arrived' | 'aborted', value: TravelResult | null = null): void {
    const trip = this.trip;
    if (!trip) return;
    this.trip = null;
    trip.record.result = result;
    this.game.bus.emit('connector:trip', { phase: result === 'arrived' ? 'end' : 'abort', id: trip.route.def.id, from: trip.fromRegion, to: trip.route.to.region, mode: trip.mode, seconds: trip.record.seconds });
    trip.resolve(result === 'arrived' ? value : null);
  }

  /**
   * P2-022: a rat wading into a flow zone's sweep box (the water pouring off the zone's end) is carried off: it is placed
   * on the zone's reset anchor (`respawn`, the camera snaps with it) and `water:swept` tells the mission and the HUD.
   */
  /** P3-008: a scheduled zone's phase changes: its cue sounds, the shake at a window's start, and a `noise:window` event. */
  private applyNoiseWindowChanges(changes: readonly NoisePhaseChange[]): void {
    const nw = this.noiseWindows;
    if (!nw) return;
    for (const c of changes) {
      const z = nw.zone(c.zone);
      if (!z) continue;
      let falls: string[] | undefined;
      if (c.to === 'window') {
        if (z.sfx?.window) this.game.bus.emit('sfx:play', { id: z.sfx.window, pos: z.center });
        if (z.shake) falls = this.shakeProps(z.shake, c.window.index, `${this.regionId ?? ''}|${c.zone}`);
      } else if (c.to === 'warning' && z.sfx?.warning) this.game.bus.emit('sfx:play', { id: z.sfx.warning, pos: z.center });
      const r3 = (n: number): number => Math.round(n * 1000) / 1000;
      this.game.bus.emit('noise:window', { zone: c.zone, from: c.from, to: c.to, clock: r3(nw.clock), start: r3(c.window.start), end: r3(c.window.end), factor: z.factor, ...(falls ? { falls } : {}) });
    }
  }

  /**
   * P6-023: the debris field on the region clock. Each piece's life goes out as `debris:event`; a hit costs a pip through the
   * damage API (a dodge's invulnerable window still blocks it), knocks the rat back along the wind (the crow knock's mover)
   * and stuns it; a blocked piece crashes where it stopped.
   */
  private stepDebris(): void {
    const f = this.debris;
    const nw = this.noiseWindows;
    if (!f || !nw) return;
    const p = this.player;
    const snap = p?.snapshot();
    const feet = this.playerFeet();
    let rat: { feet: Vec3Tuple; safe: boolean } | null = null;
    if (snap && feet && !snap.knockedOut) {
      const safe = snap.mode === 'hide' || snap.mode === 'squeeze' || (this.gusts?.zones.some((z) => shelterAt(z, feet) !== null) ?? false);
      rat = { feet, safe };
    }
    for (const e of f.step(nw.clock, rat)) this.debrisEvent(e, feet);
  }

  private debrisEvent(e: DebrisEvent, feet: Vec3Tuple | null): void {
    const pc = e.piece;
    const bus = this.game.bus;
    const r3 = (n: number): number => Math.round(n * 1000) / 1000;
    bus.emit('debris:event', { what: e.what, id: pc.id, kind: pc.kind, zone: pc.zone, clock: r3(e.clock), pos: [r3(e.pos[0]), r3(e.pos[1]), r3(e.pos[2])], dir: pc.dir, ...(pc.blockedBy ? { blockedBy: pc.blockedBy } : {}) });
    if (e.what === 'telegraph') {
      // The whoosh from the point of the path nearest the rat (the tell is for him).
      const s = feet ? Math.max(0, Math.min(pc.stop, (feet[0] - pc.from[0]) * pc.dir[0] + (feet[2] - pc.from[2]) * pc.dir[1])) : pc.stop / 2;
      bus.emit('sfx:play', { id: 'sfx_debris_fly_whoosh', pos: [pc.from[0] + pc.dir[0] * s, pc.from[1], pc.from[2] + pc.dir[1] * s], gain: 0.9 });
    } else if (e.what === 'crash' && pc.kind !== 'tarp') {
      bus.emit('sfx:play', { id: 'sfx_debris_crash_metal', pos: e.pos, gain: 0.8 });
    } else if (e.what === 'hit') {
      const h = debrisHit(pc);
      const r = this.damagePlayer(h.pips, `debris:${pc.kind}`);
      if (r && r.blocked !== 'invulnerable' && !r.knockout) {
        this.crowKnock = { dir: h.dir, left: h.knock, rate: h.knock / h.time };
        this.player?.stagger(h.stun);
      }
    }
  }

  /** P6-023: the HUD's edge arrow: the typhoon gust at the rat now, or null. */
  gustHud(): TyphoonCue | null {
    const g = this.gusts;
    const nw = this.noiseWindows;
    return g && nw ? typhoonCue(g.zones, this.playerFeet(), nw.clock) : null;
  }

  /** P4-005: the gust zones' phase changes on the region clock as `gust:phase` events (the whistle is the masking zone's cue). */
  private applyGustChanges(): void {
    const g = this.gusts;
    const nw = this.noiseWindows;
    if (!g || !nw) return;
    const r3 = (n: number): number => Math.round(n * 1000) / 1000;
    for (const c of g.changes(nw.clock)) this.game.bus.emit('gust:phase', { zone: c.zone.id, from: c.from, to: c.to, clock: r3(nw.clock), warning: r3(c.state.warning), start: r3(c.state.start), end: r3(c.state.end) });
  }

  /** P3-008: the shake at a window's start: shakeable props within reach of a pillar may fall (seeded per window). */
  private shakeProps(shake: ShakeSpec, windowIndex: number, seed: string): string[] {
    const props = this.props;
    if (!props) return [];
    const loose: Array<{ id: string; pos: Vec3Tuple }> = [];
    for (const p of props.all()) {
      if (!p.spec.shakeable || p.carried || p.delivered) continue;
      const t = p.body.translation();
      loose.push({ id: p.spec.id, pos: [t.x, t.y, t.z] });
    }
    const falls = shakeFalls(shake, loose, windowIndex, seed);
    const v = shake.push ?? 1.0;
    for (const f of falls) {
      const p = props.get(f.id);
      if (!p) continue;
      p.body.setLinvel({ x: f.dir[0] * v, y: 0.2, z: f.dir[1] * v }, true);
      p.body.setAngvel({ x: f.dir[1] * 4, y: 0, z: -f.dir[0] * 4 }, true);
    }
    return falls.map((f) => f.id);
  }

  /** P6-018: the conveyor belts after the rat's step: the one he stands on carries him (the rafts' carry hook). */
  private stepBelts(dt: number): void {
    const bf = this.belts;
    const p = this.player;
    if (!bf || !p) return;
    const snap = p.snapshot();
    const feet = snap.knockedOut ? null : p.controller.feetPosition();
    const out = bf.step(dt, feet, snap.mode === 'ground');
    const bus = this.game.bus;
    if (out.boarded && feet) bus.emit('belt:ride', { id: out.boarded.id, phase: 'board', pos: [...feet] });
    if (out.left && feet) bus.emit('belt:ride', { id: out.left.id, phase: 'off', pos: [...feet] });
    if (out.carried) p.platformCarry(out.carried.to, [out.carried.to[0], out.carried.to[2]], 0, out.carried.move);
  }

  /**
   * P5-005: one step of the rafts after the rat's (`RaftField`): the rat standing on one (ground mode) is carried by its move;
   * `raft:board` when he steps on, `raft:sink` (with a 1.0 m splash noise, its sound and a foam splash) when one starts down.
   */
  private stepRafts(dt: number): void {
    const rf = this.rafts;
    if (!rf) return;
    const p = this.player;
    const snap = p?.snapshot();
    const feet = p && snap && !snap.knockedOut ? p.controller.feetPosition() : null;
    const standing = snap?.mode === 'ground';
    const out = rf.step(dt, feet, standing, (x, z) => {
      const s = this.water.surfaceAt(x, z);
      const at = s ? this.water.sample([x, s.y - 0.05, z]) : null;
      return at ? Math.hypot(at.flow[0], at.flow[1]) : 0;
    });
    if (out.carried && p) p.platformCarry(out.carried, out.pivot, out.dyaw, out.move);
    const bus = this.game.bus;
    if (out.boarded) {
      const r = out.boarded;
      const pos: Vec3Tuple = [r.pose.x, r.pose.top, r.pose.z];
      bus.emit('raft:board', { id: r.spec.id, kind: r.spec.kind, sinks: r.spec.sinks === true, pos });
      bus.emit('mission:event', { type: 'raft_board', data: { id: r.spec.id } });
      bus.emit('sfx:play', { id: 'sfx_raft_bob', pos });
    }
    for (const r of out.sank) {
      const pos: Vec3Tuple = [r.pose.x, r.spec.surface, r.pose.z];
      bus.emit('raft:sink', { id: r.spec.id, pos });
      bus.emit('mission:event', { type: 'raft_sink', data: { id: r.spec.id } });
      bus.emit('noise:emit', { kind: 'drop', pos, radius: RAFT.splash, surface: 'water', source: 'raft' });
      bus.emit('sfx:play', { id: 'sfx_raft_sink', pos });
      this.flowView?.splash(r.pose.x, r.pose.z, this.game.loop.simTime, Math.max(r.spec.half[0], r.spec.half[1]) + 0.1);
    }
  }

  /** P5-005: `flow:enter` when the swimming rat comes into a current. */
  private stepFlowEnter(): void {
    const p = this.player;
    if (!p || !this.flowView) return;
    const snap = p.snapshot();
    const sample = snap.knockedOut ? null : this.water.sample(snap.pos);
    const r = stepFlowEnter(this.flowIn, sample, snap.mode === 'swim');
    this.flowIn = r.now;
    if (!r.entered) return;
    const z = r.entered;
    const dir: [number, number] = z.dir ? [z.dir[0], z.dir[1]] : [1, 0];
    this.game.bus.emit('flow:enter', { id: z.id, speed: z.strength, dir, pos: snap.pos });
    this.game.bus.emit('mission:event', { type: 'flow_enter', data: { id: z.id, speed: z.strength } });
  }

  private stepWater(): void {
    const p = this.player;
    if (!p || this.water.list().length === 0) return;
    const s = p.snapshot();
    if (s.knockedOut || (s.mode !== 'ground' && s.mode !== 'air' && s.mode !== 'swim')) return;
    const zone = this.water.sweptAt(s.pos);
    const anchor = zone?.sweep?.anchor;
    if (!zone || !anchor) return;
    this.game.bus.emit('water:swept', { zone: zone.id, anchor, pos: s.pos });
    if (!this.respawn(anchor)) this.respawn('start');
  }

  /** P4-012: the rising water's zone into the live zones (or out of them while dry) and its level to the region's view. */
  private syncWaterLevel(): void {
    const w = this.waterLevel;
    if (!w) return;
    const z = w.zone();
    if (z) this.water.set(z);
    else this.water.remove('rising_water');
    this.waterView?.(w.level);
  }

  /** P4-012: islands that went under (or came up) this step, lowest first, on the bus. */
  private applyIslands(list: IslandChange[]): void {
    for (const c of list) this.game.bus.emit('water:island', { id: c.id, under: c.under, top: c.top, level: Math.round(c.level * 10000) / 10000 });
  }

  /** P2-076: every strike of the region's timed hazards this step: its sound, the event, and a splash on a rat inside its box. */
  /**
   * P2B-025: a drip's sound at each landing (`DripEmitter.sfx`, positioned at the splash) while the rat is within its
   * `hear` radius, from the same timing the drawn drops use (`dripLandingsIn`), on the sim clock.
   */
  private dripLast = 0;
  private stepDrips(built: BuiltRegion): void {
    const t1 = this.game.loop.simTime;
    const t0 = this.dripLast;
    this.dripLast = t1;
    const list = built.drips;
    if (!list || list.length === 0 || !(t1 > t0) || t1 - t0 > 1) return;
    const feet = this.player?.snapshot().pos ?? null;
    if (!feet) return;
    const weather = this.render.variant.weather;
    for (const e of list) {
      if (!e.sfx) continue;
      const r = e.hear ?? 4;
      for (const l of dripLandingsIn(e, weather, t0, t1, 2)) {
        if (Math.hypot(l.pos[0] - feet[0], l.pos[1] - feet[1], l.pos[2] - feet[2]) > r) continue;
        this.game.bus.emit('sfx:play', { id: e.sfx, pos: l.pos, gain: 0.25 + 0.2 * hashDrip(e.id, Math.round(l.t * 100)) });
      }
    }
  }

  /**
   * P2B-028: the region's small creatures on its visual clock. Cockroaches scatter from the rat's feet, the guards' feet and
   * the floor pool of any lit carried light (a flashlight, a headlight); their skitters and the moths' flutters play as
   * quiet positioned one-shots within `CREATURE_HEAR` of the rat. Nothing here reaches the AI, the nav or the light gem.
   */
  private creatureLights: { root: THREE.Object3D; lights: THREE.SpotLight[]; at: number } | null = null;
  private stepCreatures(built: BuiltRegion): void {
    const set = creaturesOf(built.root);
    if (!set) return;
    const feet = this.player?.snapshot().pos ?? null;
    const threats: Vec3Tuple[] = [];
    if (feet) threats.push([feet[0], feet[1], feet[2]]);
    if (set.hasRoaches) {
      if (this.guards) for (const p of this.guards.positions()) threats.push([p[0], p[1], p[2]]);
      // Carried lights: found once a second (a guard may add one), their pools on each zone's floor.
      const now = this.game.loop.simTime;
      if (!this.creatureLights || this.creatureLights.root !== built.root || now - this.creatureLights.at > 1) this.creatureLights = { root: built.root, lights: findCarrierLights(built.root), at: now };
      for (const l of this.creatureLights.lights) {
        if (!l.visible || l.intensity <= 0) continue;
        l.getWorldPosition(this.creatureV0);
        l.target.getWorldPosition(this.creatureV1);
        const d = this.creatureV1.sub(this.creatureV0).normalize();
        for (const z of set.zones) {
          const p = beamFloorPoint([this.creatureV0.x, this.creatureV0.y, this.creatureV0.z], [d.x, d.y, d.z], z.world.zone.y, l.distance || 6);
          if (p) threats.push(p);
        }
      }
    }
    const t = this.visualHold ?? this.game.loop.simTime;
    const sounds = set.update(t, { threats, share: this.render.quality.creatureShare, reduced: this.render.reducedMotion });
    if (!feet) return;
    for (const s of sounds) {
      if (Math.hypot(s.pos[0] - feet[0], s.pos[1] - feet[1], s.pos[2] - feet[2]) > CREATURE_HEAR) continue;
      this.game.bus.emit('sfx:play', { id: s.kind === 'skitter' ? 'sfx_creature_roach_skitter' : 'sfx_creature_moth_flutter', pos: s.pos, gain: s.kind === 'skitter' ? 0.06 : 0.04 });
    }
  }
  private readonly creatureV0 = new THREE.Vector3();

  /**
   * P2B-029: the region's loose clutter, after the physics step. The rat (feet, heading, the step's velocity, grounded) and
   * its landings push the caps, coins, butts and receipts near it; each reaction plays a quiet tick (`sfx_clutter_*`, gain
   * by speed) and makes a tiny noise (kind `clutter`, source `clutter`, `clutterNoiseRadius`, at most 0.38 m).
   */
  private readonly clutterLandings: ClutterLanding[] = [];
  private clutterPrev: { root: THREE.Object3D; feet: Vec3Tuple } | null = null;
  private readonly clutterWired = new WeakSet<ClutterSet>();
  private readonly clutterLog = { ticks: 0, noises: 0, last: [] as Array<ClutterHit & { t: number; radius: number; gain: number }> };
  private stepClutter(built: BuiltRegion, dt: number): void {
    const set = built.clutter;
    const landings = this.clutterLandings.splice(0);
    if (!set) return;
    if (!this.clutterWired.has(set)) {
      set.setColliders(built.colliders as readonly FootCollider[]);
      this.clutterWired.add(set);
    }
    const snap = this.player?.snapshot() ?? null;
    let rat = null;
    if (snap) {
      const f = snap.pos;
      const prev = this.clutterPrev && this.clutterPrev.root === built.root ? this.clutterPrev.feet : f;
      let vx = (f[0] - prev[0]) / dt;
      let vz = (f[2] - prev[2]) / dt;
      // A teleport or respawn is not a push.
      if (Math.hypot(vx, vz) > 6) vx = vz = 0;
      this.clutterPrev = { root: built.root, feet: [f[0], f[1], f[2]] };
      rat = { pos: [f[0], f[1], f[2]] as const, yaw: snap.yaw, vel: [vx, vz] as const, grounded: snap.grounded && !snap.hidden };
    }
    const hits = set.step(dt, rat, landings);
    for (const h of hits) {
      const metal = h.sound === 'metal';
      const gain = Math.round(Math.min(metal ? 0.1 : 0.07, (metal ? 0.025 : 0.018) + (metal ? 0.07 : 0.05) * h.speed) * 1000) / 1000;
      this.game.bus.emit('sfx:play', { id: metal ? 'sfx_clutter_tick_metal' : 'sfx_clutter_scuff_paper', pos: h.pos, gain });
      const radius = clutterNoiseRadius(h.speed, h.sound);
      this.game.bus.emit('noise:emit', { kind: 'clutter', pos: h.pos, radius, source: 'clutter' });
      this.clutterLog.ticks++;
      this.clutterLog.noises++;
      this.clutterLog.last.push({ ...h, t: Math.round(this.game.loop.simTime * 1000) / 1000, radius: Math.round(radius * 1000) / 1000, gain });
      if (this.clutterLog.last.length > 40) this.clutterLog.last.shift();
    }
  }
  private readonly creatureV1 = new THREE.Vector3();

  /**
   * P3-009: the region's steel balls, after the physics step. A ball box that tipped over or landed after a fall spills
   * (`world:balls`, a 3 m knock noise, the spill sound, and every human who hears it whatever masks it or sees it goes to
   * sweep it up: `GuardSystem.spill`); the rat's feet and pushes and the humans' shoes act on the balls; a push clicks
   * (`sfx_steel_ball_roll_single`) and makes a clutter sized noise; a run over 3 or more balls slips the rat (`shouldSlip`).
   */
  private ballsWired: object | null = null;
  private ballPrev: { root: THREE.Object3D; feet: Vec3Tuple } | null = null;
  private readonly ballGuardPrev = new Map<string, Vec3Tuple>();
  private ballSoundT = -1;
  private ballNoiseT = -1;
  private readonly ballLog = { spills: 0, slips: 0, ticks: 0, noises: 0, called: [] as Array<{ id: string; how: string; t: number }> };
  private stepBalls(built: BuiltRegion, dt: number): void {
    const field = built.balls;
    const physics = this.physics;
    if (!field || !physics) return;
    if (this.ballsWired !== field) {
      const colliders = built.colliders as readonly FootCollider[];
      field.setWorld({
        floorAt: (x, z, y) => physics.raycastWorld({ x, y: y + 0.02, z }, { x: 0, y: -1, z: 0 }, 3, true)?.point.y ?? null,
        blocksAt: (fy) => floorFootprint(colliders, fy),
      });
      this.ballsWired = field;
      this.ballGuardPrev.clear();
      Object.assign(this.ballLog, { spills: 0, slips: 0, ticks: 0, noises: 0, called: [] });
    }
    const t = this.game.loop.simTime;
    const snap = this.player?.snapshot() ?? null;
    let rat = null;
    let speed = 0;
    if (snap) {
      const f = snap.pos;
      const prev = this.ballPrev && this.ballPrev.root === built.root ? this.ballPrev.feet : f;
      let vx = (f[0] - prev[0]) / dt;
      let vz = (f[2] - prev[2]) / dt;
      // A teleport or respawn is not a push.
      if (Math.hypot(vx, vz) > 6) vx = vz = 0;
      this.ballPrev = { root: built.root, feet: [f[0], f[1], f[2]] };
      speed = Math.hypot(vx, vz);
      rat = { pos: [f[0], f[1], f[2]] as const, yaw: snap.yaw, vel: [vx, vz] as const, grounded: snap.grounded && !snap.hidden && snap.mode === 'ground' };
    }
    const kickers: BallKicker[] = [];
    for (const g of this.guards?.guards ?? []) {
      const p = g.pos;
      const q = this.ballGuardPrev.get(g.spec.id) ?? p;
      kickers.push({ pos: [p[0], p[1], p[2]], vel: [(p[0] - q[0]) / dt, (p[2] - q[2]) / dt] });
      this.ballGuardPrev.set(g.spec.id, [p[0], p[1], p[2]]);
    }
    const props = this.props;
    const out = field.step(dt, t, {
      rat,
      kickers,
      box: (id) => {
        const p = props?.get(id);
        if (!p || p.carried || p.delivered) return null;
        const tr = p.body.translation();
        const r = p.body.rotation();
        const v = p.body.linvel();
        return { pos: [tr.x, tr.y, tr.z], quat: [r.x, r.y, r.z, r.w], vel: [v.x, v.y, v.z] };
      },
    });
    const bus = this.game.bus;
    for (const sp of out.spills) {
      this.ballLog.spills++;
      bus.emit('world:balls', { id: sp.id, phase: 'spill', pos: sp.pos, dir: sp.dir, count: sp.count, how: sp.how });
      bus.emit('sfx:play', { id: 'sfx_steel_ball_spill', pos: sp.pos, gain: 0.9 });
      // GAME.md: the spill is heard 3 m off (cats, pups and masking as any noise) ...
      bus.emit('noise:emit', { kind: 'knock', pos: sp.center, radius: BALLS.spillNoise, source: `ball_box:${sp.id}` });
      // ... and staff who hear it (masking ignored) or see it go and sweep it up.
      for (const c of this.guards?.spill(sp.center, BALLS.spillNoise) ?? []) this.ballLog.called.push({ ...c, t: Math.round(t * 1000) / 1000 });
    }
    for (const h of out.hits) {
      // Clicks: at most one every 0.05 s (a spill is one burst, its own sound); the rat's pushes also make a tiny noise.
      if (t - this.ballSoundT >= 0.05) {
        this.ballSoundT = t;
        this.ballLog.ticks++;
        bus.emit('sfx:play', { id: 'sfx_steel_ball_roll_single', pos: h.pos, gain: Math.round(Math.min(0.3, 0.05 + 0.2 * h.speed) * 1000) / 1000 });
      }
      if (h.why === 'push' && t - this.ballNoiseT >= 0.1) {
        this.ballNoiseT = t;
        this.ballLog.noises++;
        bus.emit('noise:emit', { kind: 'clutter', pos: h.pos, radius: clutterNoiseRadius(h.speed, 'metal'), source: 'balls' });
      }
    }
    if (snap && this.player && shouldSlip({ count: out.underFeet, speed, sneaking: snap.sneaking, grounded: !!rat?.grounded, slipping: snap.slip > 0 })) {
      if (this.player.slip({ time: BALLS.slipTime, noise: BALLS.slipNoise, balls: out.underFeet })) {
        this.ballLog.slips++;
        field.slip.clear();
      }
    }
  }

  private stepHazards(built: BuiltRegion): void {
    const list = built.hazards;
    const t1 = this.game.loop.simTime;
    const t0 = this.hazardLast;
    this.hazardLast = t1;
    if (!list || list.length === 0) return;
    const p = this.player;
    const feet = p?.snapshot().pos ?? null;
    for (const h of list) {
      for (const s of h.strikes(t0, t1)) {
        const inside = !!feet && feet[0] >= h.hit.min[0] && feet[0] <= h.hit.max[0] && feet[1] >= h.hit.min[1] && feet[1] <= h.hit.max[1] && feet[2] >= h.hit.min[2] && feet[2] <= h.hit.max[2];
        let hit = false;
        if (inside && p) {
          // Off the line to the side the rat leans (its facing's left by default).
          hit = p.splash(1) !== 'none';
          if (hit && this.trip) this.trip.record.hits++;
        }
        if (h.sfx) this.game.bus.emit('sfx:play', { id: h.sfx, pos: s.pos, gain: 0.8 });
        if (hit && h.hitSfx && feet) this.game.bus.emit('sfx:play', { id: h.hitSfx, pos: feet });
        this.game.bus.emit('hazard:strike', { id: h.id, pos: s.pos, n: s.n, last: s.last, hit });
      }
    }
  }

  /** Debug (read only): the connector trip in progress, the last one, and which connectors the save has crossed. */
  connectorInfo(): Record<string, unknown> {
    const t = this.trip;
    const seen = this.saveStore?.get().eventsSeen ?? [];
    return {
      active: t ? { id: t.route.def.id, from: t.fromRegion, to: t.route.to.region, mode: t.mode, style: t.style, elapsed: Number((this.game.loop.simTime - t.startSim).toFixed(3)), ready: t.ready, handing: t.handing, exit: t.exit, exitRadius: exitZone(t.route.def, t.route.to).exitRadius, hits: t.record.hits } : null,
      last: this.lastTrip,
      seen: CONNECTORS.filter((d) => seen.includes(connectorSeenKey(d.id))).map((d) => d.id),
      prewarm: this.lastPrewarm,
      precompile: this.render.precompileState,
      marks: this.tripMarks,
      marksAt: this.tripT0,
      resident: this.manager.resident(),
      leftBehind: this.leftBehindInfo(),
      disposal: this.lastDisposal,
    };
  }

  /** Debug: what is resident, and the GPU and physics counts the leak check compares. */
  memory(topN = 5): Record<string, unknown> {
    const info = this.render.renderer.info;
    const gpu = textureMemory(topN);
    return {
      geometries: info.memory.geometries,
      // Created and not disposed BufferGeometry (debug registry, -1 when off): exact, unlike the drawn-only renderer count.
      liveGeometries: liveGeometryCount(),
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      // Debug: one line per compiled program (name, id-free cache key) so a count that moves can be diffed (region_leak.js prints the change).
      programKeys: (info.programs ?? []).map((p) => `${p.name}|${p.cacheKey}`),
      colliders: this.physics?.colliderCount() ?? 0,
      physicsWorlds: PhysicsWorld.live,
      navMeshes: HumanNav.live,
      // P7-220: GPU memory the way verify's perf gate counts it (textures, renderbuffers; -1 when the probe is off).
      textureMB: gpu.textureMB,
      renderbufferMB: gpu.renderbufferMB,
      ...(topN > 5 ? { gpuTop: gpu.top, gpuRenderbuffers: gpu.renderbuffers } : {}),
      registryTextures: assets.residentCount,
      registryFileTextures: assets.residentFileCount,
      // P5-045: texture files still loading (their GPU upload comes later): a leak check settles on 0 before it counts.
      textureFilesLoading: assets.filesLoading,
      // P7-198: KTX2 in use, the GPU formats the resident KTX2 textures got, webp textures left, and the audio twin.
      compressed: assets.compressedStats(),
      // Rigged character models (P2-042): parsed models, how many users hold them, and their textures.
      registryModels: assets.modelStats.models,
      modelUsers: assets.modelIds().reduce((n, id) => n + assets.modelRefCount(id), 0),
      modelTextures: assets.modelStats.textures,
      regions: this.manager.resident(),
    };
  }

  /** Debug: for every compiled program that a scene material uses, the objects using it ("mesh name:material type"). Programs without an owner here belong to the post passes. */
  private programOwners(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    const r = this.render.renderer;
    this.world?.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of mats) {
        const key = (r.properties.get(m) as { currentProgram?: { name: string; cacheKey: string } }).currentProgram;
        if (!key) continue;
        const at = o.getWorldPosition(new THREE.Vector3());
        (out[`${key.name}|${key.cacheKey.slice(0, 60)}`] ??= []).push(`${o.name || o.type}:${m.type}${m.transparent ? ':T' : ''}@${at.x.toFixed(1)},${at.y.toFixed(1)},${at.z.toFixed(1)}`);
      }
    });
    return out;
  }

  /** Debug (P5-069): the objects drawing with program `id`, each as its name and up to 3 parent names, then the material. */
  private programUsers(id: number): string[] {
    const out: string[] = [];
    const r = this.render.renderer;
    this.world?.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of mats) {
        const p = (r.properties.get(m) as { currentProgram?: { id: number } }).currentProgram;
        if (!p || p.id !== id) continue;
        const chain: string[] = [];
        for (let q: THREE.Object3D | null = o; q && chain.length < 4; q = q.parent) chain.push(q.name || q.type);
        out.push(`${chain.join('<')}:${m.type}${m.name ? `(${m.name})` : ''}`);
      }
    });
    return out;
  }

  /** Debug: region specific commands (`debug.region`). Falls back to player commands. */
  regionCommand(cmd: string, args?: unknown): unknown {
    if (this.built?.debugCommand) {
      const r = this.built.debugCommand(cmd, args);
      if (r !== undefined) return r;
    }
    const a = (args ?? {}) as Record<string, unknown>;
    // P4-055 read only: the region's hide spots (regions without their own `hideSpots` command: sento, the shrine).
    if (cmd === 'hideSpots') return this.built?.hideSpots ?? [];
    // P4-011 staging: the rat the player is at the next load outside a mission (`young_tetsu` for the flashback rooms; null
    // back to the forecast). Read: `{}` returns the override.
    if (cmd === 'playAs') {
      if ('variant' in a) this.debugPlayAs = typeof a['variant'] === 'string' && isRatVariantId(a['variant']) ? a['variant'] : null;
      return this.debugPlayAs;
    }
    // P7-258: the cutscene look aheads (newest last), what is resident and the budget check's numbers.
    if (cmd === 'cutAhead') {
      // `{drop: true}`: drops the look aheads (as a cutscene's end does).
      if (a['drop'] === true) {
        this.dropAhead();
        return this.manager.resident();
      }
      // `{preload: id}`: a look ahead of that region now (as a cutscene asks for one), with what it put on the GPU.
      if (typeof a['preload'] === 'string') {
        const id = a['preload'];
        const before = gpuTextureSummary(this.render.renderer);
        const mb0 = textureMemory();
        return this.preloadAhead(id, undefined, { carried: a['carried'] === true }).then((ok) => {
          const mb1 = textureMemory();
          return { ok, record: this.cutAheadLog[this.cutAheadLog.length - 1] ?? null, mbBefore: mb0.textureMB + mb0.renderbufferMB, mbAfter: mb1.textureMB + mb1.renderbufferMB, added: diffSummary(before, gpuTextureSummary(this.render.renderer)) };
        });
      }
      const mem = textureMemory();
      const level = this.render.quality.level;
      return { sliceGaps: [...this.manager.sliceGaps].sort((x, y) => y.ms - x.ms).slice(0, 12), lastPrewarm: this.lastPrewarm, lastWarmFrame: this.lastWarmFrame, log: this.cutAheadLog.map((r) => ({ ...r })), resident: this.manager.resident(), building: this.manager.resident().length > 0 && [...this.aheadIds].some((id) => this.manager.building(id)), query: this.cutAheadQuery, level, budgetMB: CUT_AHEAD.budgetMB[level], gpuMB: mem.textureMB >= 0 ? Math.round((mem.textureMB + mem.renderbufferMB) * 10) / 10 : null, estimateMB: Math.round(cutAheadBaseMB(this.world?.scene ?? null, this.render.renderer, level) * 10) / 10 };
    }
    if (cmd === 'memory') {
      const topN = typeof a['top'] === 'number' ? a['top'] : 5;
      return a['owners'] === true ? { ...this.memory(topN), programOwners: this.programOwners() } : this.memory(topN);
    }
    // P4-074 read only: for each named dialogue speaker, the nearest drawn actor (`nearestSpeaker`, from `at` or the rat's
    // feet): its distance, its voice range and the names of the objects that draw that speaker.
    if (cmd === 'speakersNear' && this.world) {
      const feet = this.player?.snapshot().pos ?? null;
      const at = Array.isArray(a['at']) ? (a['at'] as Vec3Tuple) : feet;
      const out: Record<string, { dist: number; range: number; names: string[] } | null> = {};
      for (const sp of Array.isArray(a['speakers']) ? (a['speakers'] as string[]) : []) {
        const hit = at ? nearestSpeaker(this.world.scene, sp, [at]) : null;
        const names: string[] = [];
        this.world.scene.traverseVisible((o) => {
          if (speakerIdsOf(o).includes(sp)) names.push(o.name);
        });
        out[sp] = hit ? { ...hit, names } : null;
      }
      return out;
    }
    // Read only, for the autopilot and the AI scenarios: every guard (or the one named `id`) with state, meter, position, gaze and cone.
    if (cmd === 'aiCones') {
      // Debug: show or hide the vision cones on the floor (on by default).
      if (a['on'] === undefined) return [...[...(this.guards?.guards ?? [])].map((g) => ({ id: g.spec.id, ...g.cone.describe() })), ...(this.guards?.cameras ?? []).map((c) => ({ id: c.id, camera: true, ...c.cone.describe() }))];
      this.guards?.setConesVisible(a['on'] !== false);
      // P5-006: the camp rivals' cones too.
      this.rivals?.setConesVisible(a['on'] !== false);
      return { on: a['on'] !== false };
    }
    if (cmd === 'raid') {
      // P6-011: read only by default (the raid's men, sprayers, clouds, sirens, trap, van, scroll; null when off). Staging (never
      // whitelisted for the autopilot): `{on: true|false}` lays the raid over the current region or takes it off,
      // `{scroll: true | [x, y, z], yaw}` lays the oath scroll (its spot, or there), `{sirens: false|true}` hides or shows the
      // siren cards (a same page A/B), `{patchAt: s, floorY}` adds where each beam's patch lies on the floor at s; the sirens turn on the visual clock (`region('visualClock', {at})` holds them).
      if (a['on'] === true && !this.raid) this.startRaid();
      if (a['on'] === false && this.raid) {
        this.raid.dispose();
        this.raid = null;
      }
      if (this.raid && typeof a['sirens'] === 'boolean') this.raid.showSirens(a['sirens']);
      if (this.raid && (a['scroll'] === true || Array.isArray(a['scroll']))) this.raid.placeScroll(Array.isArray(a['scroll']) ? (a['scroll'] as Vec3Tuple) : undefined, typeof a['yaw'] === 'number' ? a['yaw'] : undefined);
      if (this.raid && typeof a['patchAt'] === 'number') return { ...this.raid.info(), patches: this.raid.patchesAt(a['patchAt'], typeof a['floorY'] === 'number' ? a['floorY'] : 0) };
      return this.raid ? this.raid.info() : null;
    }
    if (cmd === 'morning') {
      // P6-038: read only by default (what the morning laid: decals, puddles, debris, crew, cameos, skyline; null when off). Staging:
      // `{on: true|false}` lays it over the current region or takes it off.
      if (a['on'] === true && !this.morning) this.startMorning();
      if (a['on'] === false && this.morning) {
        this.morning.dispose();
        this.morning = null;
      }
      return this.morning ? this.morning.info() : null;
    }
    if (cmd === 'aiState') return this.guards?.info(typeof a['id'] === 'string' ? a['id'] : undefined) ?? [];
    // Read only (P3-012): the bait boxes the exterminators laid in this region (where, by whom).
    if (cmd === 'baitBoxes') return this.guards?.baitBoxes ?? [];
    // P4-015 sleepers (`actors/ai/sleeper.ts`): read only by default (each sleeper's phase, wake meter, snoring, look left,
    // shouted; the snoring spots); `{probe: [x, y, z]}` adds the snore masking factor for a noise made there. Staging only
    // (never whitelisted for the autopilot): `{op: 'wake', id?}` wakes one now.
    if (cmd === 'sleepers') {
      const g = this.guards;
      if (!g) return { sleepers: [], snorers: [] };
      if (a['op'] === 'wake') return { woke: g.wakeSleeper(typeof a['id'] === 'string' ? a['id'] : undefined) };
      const sleepers = g.info().filter((i) => i.sleep).map((i) => ({ id: i.id, pos: i.pos, state: i.state, meter: i.meter, ...i.sleep }));
      const probe = Array.isArray(a['probe']) ? (a['probe'] as Vec3Tuple) : null;
      return { sleepers, snorers: g.snorers(), ...(probe ? { probe: { at: probe, factor: g.snoreFactor(probe) } } : {}) };
    }
    // P3-010 CCTV cameras: read only by default (every camera, or `id`). Staging only (never whitelisted for the autopilot):
    // `{off: true}` cuts it as a mission would (no gnaw), `{sweepT}` sets its sweep clock (stills at a fixed pan).
    if (cmd === 'cctv') {
      const id = typeof a['id'] === 'string' ? a['id'] : undefined;
      const cam = id ? this.guards?.camera(id) : this.guards?.cameras[0];
      if (cam && a['off'] === true) cam.turnOff('mission');
      if (cam && typeof a['sweepT'] === 'number') cam.setSweepClock(a['sweepT']);
      return this.guards?.cameraInfo(id) ?? [];
    }
    // P4-006: the crows (`actors/crow/crowDebug.ts`): with no op a read only snapshot; staging ops spawn, remove, stage,
    // release, karasu, talk (scenarios and stills, never whitelisted for the autopilot).
    // P4-013 crowds (`actors/crowd`): with no op a read only snapshot (the walkers, the region's lanes). Staging only: `spawn`
    // {count, lanes?, seed?} (lanes default the region's), `clear`, `stage` {id, s} (walker id at s m along his lane now).
    if (cmd === 'crowd') {
      const sys = this.crowd;
      if (!sys) return { walkers: [], lanes: [] };
      const op = a['op'];
      if (op === 'spawn') {
        const lanes = Array.isArray(a['lanes']) ? (a['lanes'] as CrowdSpec['lanes']) : (this.built?.crowd?.lanes ?? []);
        if (lanes.length === 0) return { ids: [] };
        return { ids: sys.spawn({ lanes, count: typeof a['count'] === 'number' ? a['count'] : 6, seed: typeof a['seed'] === 'string' ? a['seed'] : (this.built?.crowd?.seed ?? this.built?.id ?? 'crowd') }) };
      }
      if (op === 'clear') {
        sys.clear();
        return { walkers: [] };
      }
      if (op === 'stage') return { ok: sys.stage(String(a['id'] ?? ''), Number(a['s'] ?? 0)) };
      return { walkers: sys.info(), lanes: (this.built?.crowd?.lanes ?? []).map((l) => ({ id: l.id, points: l.points })) };
    }
    // P4-031: a sight line against the physics world as the AI and the tail meter test it (`occluder`): read only,
    // `{from, to}` gives what the line hits first (its tag and point) or clear.
    if (cmd === 'sightRay') {
      const from = a['from'] as Vec3Tuple | undefined;
      const to = a['to'] as Vec3Tuple | undefined;
      const physics = this.physics;
      if (!physics || !Array.isArray(from) || !Array.isArray(to)) return null;
      const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
      if (d < 1e-4) return { clear: true };
      const hit = physics.raycastWorld({ x: from[0], y: from[1], z: from[2] }, { x: (to[0] - from[0]) / d, y: (to[1] - from[1]) / d, z: (to[2] - from[2]) / d }, d - RAY_MARGIN, false);
      return hit ? { clear: false, tag: hit.tag ?? null, surface: hit.surface, toi: +hit.toi.toFixed(3), point: [+hit.point.x.toFixed(3), +hit.point.y.toFixed(3), +hit.point.z.toFixed(3)] } : { clear: true };
    }
    // P4-013 tail a human: the tail meter (`tailInfo`) and the tailed man's walk (`GuardInfo.tail`). Read only; staging
    // `{op: 'reset'}` drops the meter (a fresh one starts with the next step while he is there).
    if (cmd === 'tail') {
      if (a['op'] === 'reset') {
        this.tail = null;
        this.tailGuard = null;
        return { ok: true };
      }
      let target: GuardInfo | null = null;
      if (this.guards) for (const g of this.guards.guards) if (g.tailWalk) { target = g.info(); break; }
      return { meter: this.tailInfo(), target: target ? { id: target.id, pos: target.pos, yaw: target.yaw, bodyYaw: target.bodyYaw, state: target.state, meter: target.meter, sees: target.sees, legs: target.legs, ...(target.tail ? { tail: target.tail } : {}) } : null };
    }
    if (cmd === 'crows') {
      if (!this.crows) return { crows: [] };
      // P7-178: a taught dive (staging, never whitelisted for the autopilot): `{op: 'teach', id, hold, calm, weight}`.
      if (a['op'] === 'teach') {
        const n = (k: string, d: number): number => (typeof a[k] === 'number' ? (a[k] as number) : d);
        return { ok: this.crowTeach({ id: String(a['id'] ?? ''), hold: n('hold', 1.2), calm: n('calm', 5), weight: n('weight', 0.8) }), teach: this.crowTeachInfo() };
      }
      const r = crowDebug(a, this.crows, { player: () => this.player?.snapshot().pos ?? null });
      return a['op'] === undefined && r && typeof r === 'object' ? { ...(r as Record<string, unknown>), teach: this.crowTeachInfo() } : r;
    }
    // P4-008: the moving cats and the cat nav (`actors/cat/catDebug.ts`): catNav, catPath, catWalker (read only), catGo,
    // catPlace, catStage, catHold, catProbe, catClip (staging for scenarios and stills, never whitelisted for the autopilot).
    // P6-062: the read only cat anatomy probe (its own model of a look, never a cat in the scene; whitelisted for the autopilot).
    if (cmd === 'catAnatomy') return catAnatomyCommand(a);
    if (cmd.startsWith('cat') && this.cats) {
      const r = shiroDebug(cmd, a, this.cats, { render: this.render, patch: (o) => installOccluderDither(o) });
      if (r !== undefined) return r;
    }
    // P4-009 Shiro the hunter (`actors/cat/catDebug.ts` shiroHuntDebug): read only with no op; staging ops for scenarios.
    if (cmd === 'shiro') {
      if (!this.cats) return null;
      return shiroHuntDebug(a, this.cats, {
        anchor: (n) => this.anchorPos(n),
        setPlan: (plan) => {
          this.shiroDebugPlan = plan;
        },
        objective: () => this.objectiveSource?.() ?? null,
        memory: this.shiroMemory,
      });
    }
    // P5-022 the hired market cat (`actors/cat/catDebug.ts` marketCatDebug): read only with no op; staging ops for scenarios.
    if (cmd === 'marketCat') {
      if (!this.cats) return null;
      return marketCatDebug(a, this.cats, {
        anchor: (n) => this.anchorPose(n),
        ambush: (id) => this.game.bus.emit('cat:ambush', { ...(id ? { id } : {}), by: 'debug' }),
        patch: (o) => installOccluderDither(o),
      });
    }
    // Read only (P2-023): every cat (or the one named `id`): state, wake and sight meters, attention, leap.
    if (cmd === 'catState') return this.cats?.info(typeof a['id'] === 'string' ? a['id'] : undefined) ?? [];
    // Staging for review stills only (never whitelisted for the autopilot): holds cat `id` (default the first) in a pose at a
    // fixed clock: {pose: asleep | stirred | awake | crouch | pounce | land | caught, t, windup, look: {yaw, pitch}, at, yaw,
    // tilt (extra body pitch, nose down, for a leap still)}
    // (`at` moves it, e.g. onto the floor for a rat height still); {pose: null} lets it go.
    if (cmd === 'catLab') {
      const c = typeof a['id'] === 'string' ? this.cats?.get(a['id']) : this.cats?.cats.next().value;
      if (!c) return false;
      const pose = a['pose'];
      const at = a['at'] as Vec3Tuple | undefined;
      if (Array.isArray(at)) c.place(at, typeof a['yaw'] === 'number' ? a['yaw'] : c.yaw);
      if (pose === null || pose === undefined) c.frozen = null;
      else {
        const look = a['look'] as { yaw: number; pitch: number } | undefined;
        c.frozen = { pose: pose as CatPoseName, t: typeof a['t'] === 'number' ? a['t'] : 1.3, windup: typeof a['windup'] === 'number' ? a['windup'] : pose === 'crouch' ? 0.32 : null, look: look ?? null, ...(typeof a['tilt'] === 'number' ? { tilt: a['tilt'] } : {}) };
      }
      return { id: c.spec.id, pose: c.frozen?.pose ?? null, pos: c.pos, yaw: c.yaw, stats: c.model.stats() };
    }
    // Staging for flow checks only (never whitelisted for the autopilot): wakes cat `id` as if a loud noise came from the rat.
    if (cmd === 'catWake') {
      const c = typeof a['id'] === 'string' ? this.cats?.get(a['id']) : this.cats?.cats.next().value;
      const p = this.player?.snapshot().pos;
      if (!c || !p) return false;
      return c.forceWake([p[0], p[1], p[2]]);
    }
    // Staging for review shots only (never whitelisted for the autopilot): the guard `id` spots the rat now, as if it had been seen.
    // P2B-016: `at` (a point) says where he thinks it is instead of the rat's feet; `level` adds only that much to his meter.
    if (cmd === 'aiAlert') {
      const g = this.guards?.get(typeof a['id'] === 'string' ? a['id'] : 'cook');
      const p = this.player?.snapshot().pos;
      if (!g || !p) return false;
      const at = Array.isArray(a['at']) ? ([Number(a['at'][0]), Number(a['at'][1]), Number(a['at'][2])] as Vec3Tuple) : p;
      g.forceAlert(at, typeof a['level'] === 'number' ? a['level'] : 1);
      return true;
    }
    // Staging for flow checks only (never whitelisted for the autopilot, P2-113): adds a kill volume box {min, max} to the
    // current region; a rat that walks into it is knocked out the normal way (P2-058).
    if (cmd === 'killVolume') {
      const min = a['min'] as Vec3Tuple | undefined;
      const max = a['max'] as Vec3Tuple | undefined;
      if (!Array.isArray(min) || !Array.isArray(max)) return false;
      this.liveKillVolumes.push({ min, max });
      return this.liveKillVolumes.length;
    }
    // Staging for review shots and region checks only (never whitelisted for the autopilot): puts one AI human into the current region.
    // P2-029 escort: `{op: 'spawn', at?, yaw?, stuck?, id?}` (staging: by default 0.45 m behind the rat), `{op: 'stick'}`,
    // `{op: 'free'}`, `{op: 'remove'}`; no op (or `info`) is the read only snapshot (null without an escort).
    if (cmd === 'escort') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      if (op === 'spawn') {
        const snap = this.player?.snapshot();
        if (!snap) return null;
        const yaw = typeof a['yaw'] === 'number' ? a['yaw'] : snap.yaw;
        const named = typeof a['at'] === 'string' ? this.anchorPos(a['at']) : null;
        const at: Vec3Tuple = Array.isArray(a['at']) ? [Number(a['at'][0]), Number(a['at'][1]), Number(a['at'][2])] : named ? [named[0], named[1], named[2]] : [snap.pos[0] - Math.sin(snap.yaw) * 0.45, snap.pos[1], snap.pos[2] - Math.cos(snap.yaw) * 0.45];
        this.spawnEscort({ at, yaw, ...(a['stuck'] === true ? { stuck: true } : {}), ...(typeof a['id'] === 'string' ? { id: a['id'] } : {}) });
        return this.escortInfo();
      }
      if (op === 'stick') this.escort?.stick();
      else if (op === 'free') this.escort?.free();
      else if (op === 'remove') {
        this.escort?.dispose();
        this.escort = null;
        return null;
      }
      return this.escortInfo();
    }
    // P3-016 group escort (staging, never whitelisted for the autopilot): `{op: 'spawn', pups: [{id, at, yaw}] }` (default: the
    // region's `pup_nest_1..4` anchors, else four nests in a row 0.6 m in front of the rat), `{op: 'gas', id}` (the gas contact, as the hazard system will send it),
    // `{op: 'grab', id}` (as a guard's catch), `{op: 'remove'}`; no op (or `info`) is the read only snapshot (null without one).
    // P3-014 Dobu-kai rivals. No op (or `info`) is the read only snapshot the autopilot may read (rats: mode, phase, attack,
    // strikeIn, health, token ...; fights; tokens; the nav grid; a log). Staging (never for the autopilot): `{op: 'spawn',
    // rats: [{id, kind, at: [x, y, z] | anchor, yaw, group, aware, tail, run, carry}]}` (P3-015: `tail: true | {keep}` tails Haru;
    // `run: '<BuiltRegion.rivalRoutes name>' | {points}` is a thief's scripted run, `carry: 'capsule'`), `{op: 'remove', id?}`, `{op: 'windup', id, attack}`
    // (that rat winds up now: frame sequences of the telegraphs), `{op: 'path', id, to: [x, y, z]}` (a nav grid query).
    // P5-025 Gonzo the boss (`actors/boss/bossHost.ts` lists the staging ops: spawn, remove, place, move, walk, idle, react,
    // hit, health, face, fight, seek). No op (or `info`) is his read only snapshot, null without him.
    // P5-029 the boss camera probe (read only with no args): every actor of the fight (Haru, Gonzo, the grunts), the valve
    // Haru turns and the water line, each with its NDC centre and box from the live camera, its distance from Haru and
    // whether it is in the safe box; the rig's plan and view turn. Debug: {off: true} turns the boss framing off, {fixed:
    // {pos, target} | false} holds a fixed arena camera (the negative control: gonzo_cam with NEZUMI_QUERY=gonzoCamFixed=1).
    // P5-098: {snap: 'take'} returns the rig's no snap record since the last take (per sim step maxima) and starts a new one;
    // {raw: true} drops attempt 2's boss rules (no ledge drop framing, elevation and move rate caps) for the negative control.
    if (cmd === 'bossCam') {
      if (a['snap'] === 'take') return this.player?.rig.takeBossSnap() ?? null;
      if (typeof a['off'] === 'boolean') bossCamDebug.off = a['off'];
      if (typeof a['raw'] === 'boolean') bossCamDebug.raw = a['raw'];
      // P6-033: a mission's tracker in the framing's HUD list with no mission (M49 does not exist yet).
      if (typeof a['tracker'] === 'boolean') this.missionTracker = a['tracker'];
      // P6-033: the framing as if a line were up, all the time: a line's own length runs on the wall clock, this does not.
      if (typeof a['subtitle'] === 'boolean') {
        this.bossSubtitle = a['subtitle'];
        this.player?.rig.setSubtitleFraming(this.subtitleUp || this.bossSubtitle);
      }
      if (a['fixed'] === false) {
        this.bossCamFixed = null;
        this.setCutsceneCamera(null);
      } else if (a['fixed'] && typeof a['fixed'] === 'object') {
        const fx = a['fixed'] as { pos: Vec3Tuple; target: Vec3Tuple; fov?: number };
        this.bossCamFixed = { pos: fx.pos, target: fx.target, fov: fx.fov ?? CAMERA.fov.base };
        this.setCutsceneCamera(this.bossCamFixed);
      }
      return this.bossCamProbe();
    }
    // P5-028 read only: the boss fight (Gonzo's state, his brain, the arena's water and valves; Haru's pushes out of his body).
    if (cmd === 'boss') {
      const r = this.boss?.read() ?? null;
      return r ? { ...r, pushes: this.bossPushes, staged: this.boss?.staged ?? null } : null;
    }
    // P6-031 read only: Shiro's fight (his state, his brain). P6-060: `pushes` as `boss`.
    if (cmd === 'shiroFight') {
      const r = this.boss?.shiroRead() ?? null;
      return r ? { ...r, pushes: this.bossPushes } : null;
    }
    // P6-028: staging for Shiro the boss (`BossHost.shiroCommand`).
    if (cmd === 'shiroBoss') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      if (op === 'info' && !this.boss) return null;
      return this.ensureBoss()?.shiroCommand(a) ?? null;
    }
    // P6-030: staging for the tail hold (`BossHost.tailCommand`).
    if (cmd === 'tailHold') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      if (op === 'info' && !this.boss) return null;
      return this.ensureBoss()?.tailCommand(a) ?? null;
    }
    if (cmd === 'gonzo') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      if (op === 'info' && !this.boss) return null;
      return this.ensureBoss()?.command(a) ?? null;
    }
    if (cmd === 'rivals') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      if (op === 'spawn') {
        const list = Array.isArray(a['rats']) ? (a['rats'] as Array<Record<string, unknown>>) : [];
        const specs: RivalSpec[] = [];
        list.forEach((r, i) => {
          const anchor = typeof r['anchor'] === 'string' ? this.anchorPose(r['anchor']) : null;
          const at = Array.isArray(r['at']) ? (r['at'] as number[]) : anchor ? anchor.pos : null;
          if (!at) return;
          specs.push({
            id: typeof r['id'] === 'string' ? r['id'] : `dobu_${i + 1}`,
            kind: r['kind'] === 'thief' ? 'thief' : 'grunt',
            at: [Number(at[0]), Number(at[1]), Number(at[2])],
            yaw: typeof r['yaw'] === 'number' ? r['yaw'] : (anchor?.yaw ?? 0),
            ...(typeof r['group'] === 'string' ? { group: r['group'] } : {}),
            ...(r['aware'] === true ? { aware: true } : {}),
            // P4-067: `hold` s of stare down (an aware rat stands and faces Haru; a hit ends it).
            ...(typeof r['hold'] === 'number' ? { hold: r['hold'] } : {}),
            // P3-015: `tail: true | {keep}`, `run: '<route name>' | {points}`, `carry: 'capsule'`.
            ...(r['tail'] === true ? { tail: {} } : r['tail'] && typeof r['tail'] === 'object' ? { tail: typeof (r['tail'] as Record<string, unknown>)['keep'] === 'number' ? { keep: (r['tail'] as Record<string, number>)['keep'] as number } : {} } : {}),
            ...(() => {
              const run = r['run'];
              const pts = typeof run === 'string' ? this.built?.rivalRoutes?.[run] : run && typeof run === 'object' ? ((run as Record<string, unknown>)['points'] as Array<{ at: number[]; move?: string }> | undefined) : undefined;
              if (!pts || pts.length < 2) return {};
              return { run: { points: pts.map((q) => ({ at: [Number(q.at[0]), Number(q.at[1]), Number(q.at[2])] as Vec3Tuple, ...(q.move === 'hop' || q.move === 'drop' ? { move: q.move } : {}) })) } };
            })(),
            ...(r['carry'] === 'capsule' ? { carry: 'capsule' as const } : {}),
            // P5-006 camp: `route: {points, start}`, `pair: {lead, gap}`, `sentry: {sweep, period, aim, seed}`, `post: true`, `down: s`.
            ...campFields(r),
          });
        });
        this.spawnRivals(specs);
        return this.rivalInfo();
      }
      if (op === 'remove') {
        this.rivals?.remove(typeof a['id'] === 'string' ? a['id'] : undefined);
        return this.rivalInfo();
      }
      // P4-067: `hold {id, sec}`: a stare down now (0 ends one).
      if (op === 'hold' && typeof a['id'] === 'string') {
        this.holdRival(a['id'], typeof a['sec'] === 'number' ? a['sec'] : 0);
        return this.rivalInfo();
      }
      if (op === 'windup' && typeof a['id'] === 'string') {
        const r = this.rivals?.get(a['id']);
        if (!r) return null;
        r.brain.force(a['attack'] === 'lunge' ? 'lunge' : 'bite');
        return r.info();
      }
      if (op === 'path' && typeof a['id'] === 'string' && Array.isArray(a['to'])) {
        const r = this.rivals?.get(a['id']);
        const g = this.rivals?.navGrid();
        if (!r || !g) return null;
        const to = (a['to'] as number[]).map(Number) as Vec3Tuple;
        const p = g.findPath(r.feet, to, { step: 0.035, hopUp: 0.25, drop: 1, squeeze: a['squeeze'] === true });
        return { found: p.found, squeeze: p.squeeze, mouth: p.mouth, points: p.points.length };
      }
      return this.rivalInfo();
    }
    // P5-006 Dobu-kai camp stealth. No op (or `info`) is the read only snapshot the bots may read (every camp rat: act, the shared
    // meter and its state, the last sight's rate and reason, gaze, the route station and pause, the pair gap; a sentry's lamp:
    // phase on, sputter or gap, the flame, gapLeft, nextGapIn, aim; the whistles blown). Staging (never for the autopilot):
    // `{op: 'spawn'}` spawns the region's camp (`BuiltRegion.campSpawns`; `ids` picks some; `rats` adds specs as `rivals`
    // spawn does), `{op: 'remove'}`, `{op: 'down', id, sec}` (knocked down: a body), `{op: 'takedown', id, at}` (P5-011), `{op: 'wake', id}`,
    // `{op: 'flicker', id, to: 'gap' | 'sputter', offset}` (the lamp's next gap in `offset` s), `{op: 'meter', id, value}`.
    if (cmd === 'camp') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      const sys = this.rivals;
      if (op === 'spawn') {
        const want = Array.isArray(a['ids']) ? (a['ids'] as unknown[]).map(String) : null;
        const specs = (this.built?.campSpawns ?? []).filter((sp) => !want || want.includes(sp.id));
        if (specs.length > 0) this.spawnRivals(specs);
        if (Array.isArray(a['rats'])) this.regionCommand('rivals', { op: 'spawn', rats: a['rats'] });
        return this.rivals?.campInfo() ?? null;
      }
      if (op === 'remove') {
        if (sys) for (const r of [...sys.rats]) if (r.camp) sys.remove(r.id);
        return sys?.campInfo() ?? null;
      }
      const r = typeof a['id'] === 'string' ? sys?.get(a['id']) : null;
      if (op === 'down' && r) r.knockDown(typeof a['sec'] === 'number' ? a['sec'] : Infinity);
      // P5-011 staging (stills): `{op: 'takedown', id, at?}` puts it down as a sneak bite does, `at` s into its stun (27 s and
      // on is the stir tell).
      else if (op === 'takedown' && r) {
        r.takeDown('debug');
        if (typeof a['at'] === 'number') r.seekStun(a['at']);
      }
      else if (op === 'wake' && r) r.wakeUp();
      else if (op === 'flicker' && r) r.seekFlicker(a['to'] === 'sputter' ? 'sputter' : 'gap', typeof a['offset'] === 'number' ? a['offset'] : 0);
      else if (op === 'meter' && r) r.stageMeter(typeof a['value'] === 'number' ? a['value'] : 0);
      return sys?.campInfo() ?? null;
    }
    // P4-011 staging (never whitelisted for the autopilot): young Shiro. No op reads the info. `spawn {at?, yaw?, basket?,
    // entry?, asleep?}` (at: 0.5 m behind the rat; basket and entry: the region's `kitten_basket`, `kitten_entry` anchors); `place {at, yaw}`;
    // `seen {by}` (a bolt without a human); `sleep {at?, yaw?, side?}` (curled against the rat's right flank by default); `wake`;
    // P4-029: `spawn {inBasket, keepIn}` (sat in the basket, held there), `release` (out of the basket now);
    // `hold {on}` (holds the pose for stills); `remove`.
    if (cmd === 'kitten') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      const snap = this.player?.snapshot();
      const v3 = (x: unknown): Vec3Tuple | null => (Array.isArray(x) && x.length === 3 ? [Number(x[0]), Number(x[1]), Number(x[2])] : null);
      if (op === 'spawn') {
        if (!snap) return null;
        const at = v3(a['at']) ?? ([snap.pos[0] - Math.sin(snap.yaw) * 0.5, snap.pos[1], snap.pos[2] - Math.cos(snap.yaw) * 0.5] as Vec3Tuple);
        const basket = v3(a['basket']) ?? this.anchorPose('kitten_basket')?.pos ?? at;
        const entry = v3(a['entry']) ?? this.anchorPose('kitten_entry')?.pos ?? null;
        this.spawnKitten({ at, yaw: typeof a['yaw'] === 'number' ? a['yaw'] : snap.yaw, basket, ...(entry ? { entry } : {}), ...(a['asleep'] === true ? { asleep: true } : {}), ...(a['inBasket'] === true ? { inBasket: true } : {}), ...(a['keepIn'] === true ? { keepIn: true } : {}) });
        return this.kittenInfo();
      }
      const k = this.kitten;
      if (!k) return null;
      if (op === 'place') {
        const at = v3(a['at']);
        if (at) k.place(at, typeof a['yaw'] === 'number' ? a['yaw'] : k.walker.yaw);
      } else if (op === 'seen') k.seen(typeof a['by'] === 'string' ? a['by'] : 'debug');
      else if (op === 'sleep') {
        // Against the rat: beside his right flank, facing the way he faces, so its curl (toward its left) wraps toward him.
        const s0 = snap;
        const side = typeof a['side'] === 'number' ? a['side'] : 0.12;
        const at = v3(a['at']) ?? (s0 ? ([s0.pos[0] - Math.cos(s0.yaw) * side, s0.pos[1], s0.pos[2] + Math.sin(s0.yaw) * side] as Vec3Tuple) : k.walker.pos);
        k.sleep(at, typeof a['yaw'] === 'number' ? a['yaw'] : (s0?.yaw ?? k.walker.yaw));
      } else if (op === 'wake') k.wake();
      else if (op === 'release') k.release();
      else if (op === 'hold') k.walker.frozen = a['on'] !== false;
      else if (op === 'remove') {
        k.dispose();
        this.kitten = null;
        return null;
      }
      return this.kittenInfo();
    }
    // P5-023 staging (never whitelisted for the autopilot): Ginko the ally. No op reads the info. `spawn {at?, yaw?, behind?,
    // pips?, commands?, order?}` (at: 1.0 m behind the rat); `commands {on}`; `order {order}`; `hit {by}` (a guard saw her);
    // `distract {to}` (as the button, to a point); `remove`.
    if (cmd === 'ally') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      const v3 = (x: unknown): Vec3Tuple | null => (Array.isArray(x) && x.length === 3 ? [Number(x[0]), Number(x[1]), Number(x[2])] : null);
      if (op === 'spawn') {
        const snap = this.player?.snapshot();
        if (!snap) return null;
        const at = v3(a['at']) ?? ([snap.pos[0] - Math.sin(snap.yaw) * 1.0, snap.pos[1], snap.pos[2] - Math.cos(snap.yaw) * 1.0] as Vec3Tuple);
        const order = a['order'] === 'wait' ? 'wait' : a['order'] === 'follow' ? 'follow' : null;
        this.spawnAlly({
          at,
          yaw: typeof a['yaw'] === 'number' ? a['yaw'] : snap.yaw,
          ...(typeof a['behind'] === 'number' ? { behind: a['behind'] } : {}),
          ...(typeof a['pips'] === 'number' ? { pips: a['pips'] } : {}),
          ...(a['commands'] === false ? { commands: false } : {}),
          ...(order ? { order } : {}),
        });
        return this.allyInfo();
      }
      const al = this.ally;
      if (!al) return null;
      // Read only: where the distract would send her now (the marker's aim, 1 to 5 m), as the press would read it.
      if (op === 'aim') return this.throws?.computeAim({ min: ALLY.distract.min, max: ALLY.distract.max }) ?? null;
      // Read only (framing checks): her drawn body's screen box (CSS px, the tail left out), whether all of it is in front of
      // the lens, and the lens's distance to her nearest drawn vertex (m).
      if (op === 'screen') {
        if (!this.world) return null;
        const cam = this.world.camera;
        const W = this.render.renderer.domElement.clientWidth || window.innerWidth;
        const H = this.render.renderer.domElement.clientHeight || window.innerHeight;
        al.body.model.mesh.skeleton.update();
        const r = al.body.model.drawnScreen(cam, W, H);
        const near = al.body.model.nearestDrawn(cam.getWorldPosition(new THREE.Vector3()));
        return { ...r, lens: +near.body.toFixed(4), shown: al.body.object.visible };
      }
      // Read only: her way from where she stands to `{to}` as a send would take it (the nav grid round corners), or null.
      if (op === 'route') {
        const to = v3(a['to']);
        return to ? { points: al.routeTo(to), gridMs: al.info().gridMs } : null;
      }
      // Negative control (framing checks): `{at}` draws her body pinned at a point (null lets go).
      if (op === 'pin') {
        al.pin = v3(a['at']);
        return this.allyInfo();
      }
      if (op === 'commands') al.setCommands(a['on'] !== false);
      else if (op === 'order') al.brain.setOrder(a['order'] === 'wait' ? 'wait' : 'follow');
      else if (op === 'hit') al.brain.hit(typeof a['by'] === 'string' ? a['by'] : 'debug');
      else if (op === 'distract') {
        const to = v3(a['to']);
        if (to) return { ...al.brain.distract(to), info: this.allyInfo() };
      } else if (op === 'remove') {
        al.dispose();
        this.ally = null;
        return null;
      }
      return this.allyInfo();
    }
    if (cmd === 'pupLine') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      if (op === 'spawn') {
        const snap = this.player?.snapshot();
        if (!snap) return null;
        const list = Array.isArray(a['pups']) ? (a['pups'] as Array<Record<string, unknown>>) : null;
        const fx = Math.sin(snap.yaw);
        const fz = Math.cos(snap.yaw);
        const named = [1, 2, 3, 4].map((n) => this.anchorPose(`pup_nest_${n}`)).filter((x): x is { pos: Vec3Tuple; yaw: number } => x !== null);
        const pups = list
          ? list.map((p, i) => {
              const at = Array.isArray(p['at']) ? (p['at'] as number[]) : [snap.pos[0], snap.pos[1], snap.pos[2]];
              return { id: typeof p['id'] === 'string' ? p['id'] : `pup${i + 1}`, nest: [Number(at[0]), Number(at[1]), Number(at[2])] as Vec3Tuple, yaw: typeof p['yaw'] === 'number' ? p['yaw'] : snap.yaw + Math.PI };
            })
          : named.length > 0
            ? named.map((n, i) => ({ id: `pup${i + 1}`, nest: n.pos, yaw: n.yaw }))
            : [0, 1, 2, 3].map((i) => {
              const side = (i - 1.5) * 0.22;
              return { id: `pup${i + 1}`, nest: [snap.pos[0] + fx * 0.6 + fz * side, snap.pos[1], snap.pos[2] + fz * 0.6 - fx * side] as Vec3Tuple, yaw: snap.yaw + Math.PI };
            });
        this.spawnPups({ pups });
        return this.pupInfo();
      }
      if (op === 'gas' && typeof a['id'] === 'string') this.game.bus.emit('gas:contact', { actorId: a['id'], source: 'debug' });
      else if (op === 'grab' && typeof a['id'] === 'string') this.game.bus.emit('escort:grabbed', { id: a['id'], by: 'debug', how: 'grab' });
      else if (op === 'remove') {
        this.pups?.dispose();
        this.pups = null;
        return null;
      }
      return this.pupInfo();
    }
    // P6-019 mass escort (staging; the autopilot reads it with no op): `{op: 'spawn', rats: [{id, at, yaw, look, caged}], caged, follow}`
    // (default: the anchors prisoner_1..8, else two rows of four in front of the rat), `free` ({ids}: all without), `count`, `remove`,
    // `gas` and `grab` ({id}); no op is the snapshot.
    if (cmd === 'prisoners') {
      const op = typeof a['op'] === 'string' ? a['op'] : 'info';
      if (op === 'spawn') {
        const snap = this.player?.snapshot();
        if (!snap) return null;
        const list = Array.isArray(a['rats']) ? (a['rats'] as Array<Record<string, unknown>>) : null;
        const caged = a['caged'] === true;
        const fx = Math.sin(snap.yaw);
        const fz = Math.cos(snap.yaw);
        const named = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => this.anchorPose(`prisoner_${n}`)).filter((x): x is { pos: Vec3Tuple; yaw: number } => x !== null);
        const pups = list
          ? list.map((p, i) => {
              const at = Array.isArray(p['at']) ? (p['at'] as number[]) : [snap.pos[0], snap.pos[1], snap.pos[2]];
              return { id: typeof p['id'] === 'string' ? p['id'] : `prisoner_${i + 1}`, nest: [Number(at[0]), Number(at[1]), Number(at[2])] as Vec3Tuple, yaw: typeof p['yaw'] === 'number' ? p['yaw'] : snap.yaw + Math.PI, caged: p['caged'] === true || caged, ...(typeof p['look'] === 'number' ? { look: p['look'] } : {}) };
            })
          : named.length > 0
            ? named.map((n, i) => ({ id: `prisoner_${i + 1}`, nest: n.pos, yaw: n.yaw, caged }))
            : [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
                const side = ((i % 4) - 1.5) * 0.3;
                const d = 0.7 + Math.floor(i / 4) * 0.4;
                return { id: `prisoner_${i + 1}`, nest: [snap.pos[0] + fx * d + fz * side, snap.pos[1], snap.pos[2] + fz * d - fx * side] as Vec3Tuple, yaw: snap.yaw + Math.PI, caged };
              });
        this.spawnPrisoners({ pups, ...(a['follow'] === true ? { follow: true } : {}) });
        return this.prisonerInfo();
      }
      if (op === 'free') return this.prisoners?.free(Array.isArray(a['ids']) ? (a['ids'] as string[]) : undefined) ?? [];
      if (op === 'count') return this.prisonerCounts();
      if (op === 'gas' && typeof a['id'] === 'string') this.game.bus.emit('gas:contact', { actorId: a['id'], source: 'debug' });
      else if (op === 'grab' && typeof a['id'] === 'string') this.game.bus.emit('escort:grabbed', { id: a['id'], by: 'debug', how: 'grab' });
      else if (op === 'remove') {
        this.prisoners?.dispose();
        this.prisoners = null;
        if (this.built?.id === 'kujo_facility') this.built.cutsceneStage?.({ kujo: { prisoners: true } });
        return null;
      }
      return this.prisonerInfo();
    }
    // Staging for review shots only (never whitelisted for the autopilot, P2B-031): guard `id` starts the arm idle `act` now (it plays
    // only while he is calm and standing); no `act` returns what plays.
    if (cmd === 'aiIdle') {
      const g = this.guards?.get(typeof a['id'] === 'string' ? a['id'] : 'cook');
      if (!g) return false;
      const act = a['act'];
      if (act === 'wipe' || act === 'scratch' || act === 'sweep' || act === 'cap') g.actor.anim.forceIdle(act);
      const m = g.actor.model;
      const w = (o: THREE.Object3D): Vec3Tuple => {
        const v = o.getWorldPosition(new THREE.Vector3());
        return [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
      };
      m.object.updateMatrixWorld(true);
      return { ...g.actor.anim.idleAct, handL: w(m.sockets.handL), handR: w(m.sockets.handR), towel: w(m.bones.towel) };
    }
    // Debug (P2B-031): the AI trace of this page (`aitrace=1`): every region's guard inputs since the page loaded.
    if (cmd === 'aiTrace') return AI_TRACE.runs;
    if (cmd === 'aiSpawn') {
      const spec = a['spec'] as ActorSpawn | undefined;
      if (!spec || !this.guards) return false;
      this.spawnActors([spec]);
      return this.guards.get(spec.id) !== undefined;
    }
    // Staging only (never whitelisted for the autopilot, P2-065): takes guard `id` out of the region again (the move_course look up station).
    if (cmd === 'aiRemove') return typeof a['id'] === 'string' ? (this.guards?.remove(a['id']) ?? false) : false;
    // Staging for camera checks only (never whitelisted for the autopilot, P2-159): stands guard `id` at `at` facing `yaw` now.
    if (cmd === 'aiStage') {
      const g = this.guards?.get(typeof a['id'] === 'string' ? a['id'] : 'cook');
      const at = a['at'] as Vec3Tuple | undefined;
      if (!g || !Array.isArray(at)) return false;
      g.stage([Number(at[0]), Number(at[1]), Number(at[2])], typeof a['yaw'] === 'number' ? a['yaw'] : g.yaw);
      return true;
    }
    // Read only (P2-159): which actors the camera sees through now. `meshHits` is the ground truth, a ray against each
    // actor's skinned mesh as drawn (three's Raycaster, debug only) from the camera to the rat's skull, back top, hips and
    // body centre; `blockedBy` is the camera's own bone box answer, `dither` and `ditherOn` the see-through state.
    if (cmd === 'cameraActors') return this.cameraActors();
    // P7-108 read only: what a checkpoint retry must put back (actors, moving bodies, interactables), for the retry checks.
    if (cmd === 'retryDigest') return this.retryDigest();
    // P7-108 read only: the last retry build ahead (region, wall ms, ready, or why it was skipped) and one under way.
    if (cmd === 'retryAhead') return { last: this.lastRetryAhead, job: this.retryJob ? { id: this.retryJob.id, gen: this.retryJob.gen } : null, off: this.retryAheadOff };
    // Negative control only (P2-159): `{on: true}` makes the camera ignore guards and cats on the line (kept across loads).
    if (cmd === 'actorOccluderOff') return (this.actorOccOff = a['on'] === true);
    if (cmd === 'navInfo') return this.nav ? { present: true, ...this.nav.info, cacheKey: this.navCache?.key ?? null, debugDraw: this.navHelper !== null } : { present: false };
    if (cmd === 'navPath') {
      // Read only: the human navmesh path between two points (corner points), its length and whether the end could be reached.
      const from = a['from'] as Vec3Tuple | undefined;
      const to = a['to'] as Vec3Tuple | undefined;
      if (!this.nav || !from || !to) return { ok: false, path: null, length: 0 };
      const path = this.nav.findPath(from, to);
      const length = path ? path.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - (path[i] as Vec3Tuple)[0], q[1] - (path[i] as Vec3Tuple)[1], q[2] - (path[i] as Vec3Tuple)[2]), 0) : 0;
      return { ok: path !== null, path, length: Number(length.toFixed(3)) };
    }
    if (cmd === 'navClosest') {
      const p = a['pos'] as Vec3Tuple | undefined;
      return this.nav && p ? this.nav.closestPoint(p) : null;
    }
    if (cmd === 'navDebug') return { on: this.setNavDebug(a['on'] !== false) };
    if (cmd === 'gusts') {
      // P4-005: the wind gust zones on the region clock (the noise windows' clock): each zone's phase, push envelope and
      // times, and at the rat its zone, push, carried push, masking and the balance tip meter. `{clock: s}` sets the clock;
      // `{seek: 'warning' | 'gust' | 'quiet', offset, zone}` moves it to the next such moment of a zone (default the first).
      const nw = this.noiseWindows;
      const g = this.gusts;
      if (!nw || !g) return { region: this.regionId, clock: nw ? nw.clock : null, zones: [] };
      if (typeof a['clock'] === 'number' && Number.isFinite(a['clock'])) this.applyNoiseWindowChanges(nw.setClock(a['clock']));
      // P6-023 staging: `{debris: false}` stops new pieces (a push measured alone), `{debris: true}` starts them again.
      if (this.debris && typeof a['debris'] === 'boolean') this.debris.enabled = a['debris'];
      const seek = a['seek'];
      if (seek === 'warning' || seek === 'gust' || seek === 'quiet') {
        const z = typeof a['zone'] === 'string' ? g.zone(a['zone']) : (g.zones[0] ?? null);
        const off = typeof a['offset'] === 'number' ? a['offset'] : 0;
        if (z) this.applyNoiseWindowChanges(nw.setClock(gustSeek(z, nw.clock, seek) + off));
      }
      const r3 = (n: number): number => Math.round(n * 1000) / 1000;
      const feet = this.playerFeet();
      const at = feet ? g.at(feet, nw.clock) : null;
      const snap = this.player?.snapshot();
      const bal = this.player?.balanceInfo();
      return {
        region: this.regionId,
        clock: r3(nw.clock),
        numbers: GUST,
        typhoon: TYPHOON,
        debrisNumbers: DEBRIS,
        zones: g.zones.map((z) => {
          const st = gustStateAt(z, nw.clock);
          return { id: z.id, min: z.min, max: z.max, dir: z.dir, typhoon: z.typhoon !== undefined, shelters: z.typhoon?.shelters ?? [], strength: z.strength ?? (z.typhoon ? TYPHOON.push : GUST.push), phase: st.phase, level: r3(st.level), warn: r3(st.warn), warning: r3(st.warning), start: r3(st.start), end: r3(st.end), index: st.index, nextWarning: r3(gustSeek(z, nw.clock, 'warning')) };
        }),
        atRat: feet
          ? {
              zone: at?.zone ?? null,
              phase: at?.phase ?? null,
              level: at ? r3(at.level) : 0,
              push: at ? [r3(at.push[0]), r3(at.push[1])] : [0, 0],
              shelter: at?.shelter ?? null,
              typhoon: at?.typhoon ?? false,
              stun: snap?.stun ?? 0,
              carry: snap?.gustCarry ?? [0, 0],
              masking: Number(maskingAt(nw.zonesNow(), feet).toFixed(3)),
              mode: snap?.mode ?? null,
              balance: bal && bal.line ? { line: bal.line, tip: bal.gustTip, lean: bal.lean, gustLean: bal.gustLean, v: bal.v } : null,
            }
          : null,
        view: this.gustView ? { ...this.gustView.drawn, visible: this.gustView.mesh.visible } : null,
        // P6-023: the debris pool now, the next `{plan: n}` gusts of each zone (read only), and the rain's slant.
        debris: this.debris
          ? {
              enabled: this.debris.enabled,
              stats: this.debris.stats,
              live: this.debris.live().map((l) => ({ id: l.piece.id, kind: l.piece.kind, flying: l.flying, s: r3(l.s), pos: l.pos.map(r3), stop: r3(l.piece.stop), blockedBy: l.piece.blockedBy })),
              view: this.debrisView?.drawn ?? null,
              plan:
                typeof a['plan'] === 'number'
                  ? this.debris.zones.flatMap((z) => {
                      const k = gustStateAt(z, nw.clock).index;
                      const debris = this.debris as DebrisField;
                      return Array.from({ length: a['plan'] as number }, (_, n) =>
                        debris.plan(z, k + n).map((q) => ({ id: q.id, kind: q.kind, gust: q.gust, telegraph: r3(q.telegraph), launch: r3(q.launch), from: q.from.map(r3), dir: q.dir, stop: r3(q.stop), blockedBy: q.blockedBy, reach: q.reach, floor: q.floor })),
                      ).flat();
                    })
                  : null,
            }
          : null,
        rain: g.zones.some((z) => z.typhoon) ? { ...typhoonRainAt(g.zones, feet, nw.clock), now: this.render.rainSlantNow() } : null,
        windBoost: this.built?.wind ? Number(this.built.wind.boostNow().toFixed(3)) : null,
      };
    }
    if (cmd === 'propPlace') {
      // P6-018 staging: puts a loose prop at `{id, pos}` at rest (a can dropped on a belt's start); read back its pos and speed.
      const pr = this.props?.get(String(a['id']));
      if (!pr) return null;
      const to = a['pos'] as Vec3Tuple | undefined;
      if (to) {
        pr.body.setTranslation({ x: to[0], y: to[1], z: to[2] }, true);
        pr.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        pr.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
      const t = pr.body.translation();
      const w = pr.body.linvel();
      return { pos: [t.x, t.y, t.z], vel: [w.x, w.y, w.z] };
    }
    if (cmd === 'masking') {
      // P3-008: every masking zone with its factor now and its next window, on the region clock. `{clock: s}` sets the
      // clock; `{seek: 'warning' | 'window' | 'quiet', offset, zone}` moves it to the next such moment of a scheduled zone.
      const nw = this.noiseWindows;
      if (!nw) return { region: this.regionId, clock: null, zones: [] };
      if (typeof a['clock'] === 'number' && Number.isFinite(a['clock'])) this.applyNoiseWindowChanges(nw.setClock(a['clock']));
      const seek = a['seek'];
      if (seek === 'warning' || seek === 'window' || seek === 'quiet') {
        const id = typeof a['zone'] === 'string' ? a['zone'] : null;
        const z = nw.zones.find((q, i) => q.schedule && (id === null || (q.id ?? `zone_${i}`) === id));
        const off = typeof a['offset'] === 'number' ? a['offset'] : 0;
        if (z?.schedule) {
          const c = clockFor(z.schedule);
          const now = nw.clock;
          const st = c.at(now);
          let k = st.current.index;
          let t = now;
          if (seek === 'quiet') t = st.phase === 'quiet' ? now : st.current.end;
          else {
            const key = seek === 'warning' ? 'warning' : 'start';
            while (c.windowOf(k)[key] <= now) k++;
            t = c.windowOf(k)[key];
          }
          this.applyNoiseWindowChanges(nw.setClock(t + off));
        }
      }
      const feet = this.playerFeet();
      // The shakeable props and where they are now (a can the shake dropped lies on the floor).
      const shakeable: Array<{ id: string; pos: Vec3Tuple }> = [];
      for (const p of this.props?.all() ?? []) {
        if (!p.spec.shakeable) continue;
        const t = p.body.translation();
        shakeable.push({ id: p.spec.id, pos: [Number(t.x.toFixed(3)), Number(t.y.toFixed(3)), Number(t.z.toFixed(3))] });
      }
      return { region: this.regionId, ...nw.probe(), atRat: feet ? Number(maskingAt(nw.zonesNow(), feet).toFixed(3)) : null, shakeable };
    }
    if (cmd === 'lightMotion') {
      // P2B-026: the region's flickers and sweeps now (`{trigger: id}` starts a headlight pass now, `{calm: bool|null}`
      // forces the no flashing look on or gives it back to the settings); each one's screen box in the current camera.
      const set = this.built?.lightMotion ?? null;
      if ('calm' in a) lightMotionCalm.force = typeof a['calm'] === 'boolean' ? a['calm'] : null;
      const triggered = set && typeof a['trigger'] === 'string' ? set.trigger(a['trigger'], typeof a['at'] === 'number' ? a['at'] : undefined) : null;
      const dk = a['darkest'] as { from?: number; to?: number; id?: string } | undefined;
      if (set && dk) return { region: this.regionId, darkest: set.darkest(dk.from ?? 0, dk.to ?? 30, dk.id) };
      const camera = this.world?.camera;
      if (camera) camera.updateMatrixWorld();
      return { region: this.regionId, ...(set ? set.probe(camera ?? undefined) : { t: null, calm: lightMotionCalm.force ?? lightMotionCalm.on, flickers: [], sweeps: [] }), ...(triggered !== null ? { triggered } : {}) };
    }
    if (cmd === 'wind') {
      // P2B-027: the region's wind now (strength, gust, amplitude, each region's strength in this weather) and each swaying
      // piece's hem move and screen box. `{reduced: bool|null}` forces reduced motion's half amplitude (null: the setting);
      // `{near: [[x,y,z], ...], r, from, sec}` the largest move of any swaying vertex within r of each point over a time span.
      const set = this.built?.wind ?? null;
      if ('reduced' in a) windEnv.forceReduced = typeof a['reduced'] === 'boolean' ? a['reduced'] : null;
      const camera = this.world?.camera;
      if (camera) camera.updateMatrixWorld();
      const weather = windEnv.weather ?? this.lastVariant?.weather ?? 'clear';
      if (!set) return { region: this.regionId, weather, strength: null, regions: Object.fromEntries(Object.keys(WIND_REGION_SCALE).map((r) => [r, Number(windStrength(weather, r).toFixed(3))])), items: [] };
      const near = Array.isArray(a['near']) ? (a['near'] as Vec3Tuple[]) : null;
      const r = typeof a['r'] === 'number' ? a['r'] : 0.02;
      const from = typeof a['from'] === 'number' ? a['from'] : 0;
      const sec = typeof a['sec'] === 'number' ? a['sec'] : 30;
      // `{fixed: true}`: every route point the rat holds (balance line points, climbable patches, poles): the largest wind
      // move of any swaying vertex within 3 cm of them over the time span (the brief: under 1 cm).
      let fixed: { points: number; worst: number; worstAt: Vec3Tuple | null; worstId: string | null } | null = null;
      if (a['fixed'] === true && this.built) {
        const pts: Array<{ id: string; p: Vec3Tuple }> = [];
        for (const l of this.built.balanceLines ?? []) for (const p of l.points) pts.push({ id: l.id, p: [p[0], p[1], p[2]] });
        for (const c of this.built.climbables ?? []) {
          const side: Vec3Tuple = [-c.normal[1], 0, c.normal[0]];
          for (const fy of [0, 0.5, 1]) for (const fx of [-1, 0, 1]) pts.push({ id: c.id, p: [c.base[0] + side[0] * c.halfWidth * fx, c.base[1] + c.height * fy, c.base[2] + side[2] * c.halfWidth * fx] });
        }
        for (const pl of this.built.poles ?? []) for (const f of [0, 0.5, 1]) pts.push({ id: pl.id, p: [pl.foot[0] + (pl.top[0] - pl.foot[0]) * f, pl.foot[1] + (pl.top[1] - pl.foot[1]) * f, pl.foot[2] + (pl.top[2] - pl.foot[2]) * f] });
        fixed = { points: pts.length, worst: 0, worstAt: null, worstId: null };
        for (const q of pts) {
          const m = set.maxMoveNear(q.p, 0.03, from, sec);
          if (m > fixed.worst) fixed = { ...fixed, worst: Number(m.toFixed(4)), worstAt: q.p, worstId: q.id };
        }
      }
      return { ...set.probe(camera ?? undefined), counts: set.counts(), ...(near ? { near: near.map((p) => ({ at: p, maxMove: Number(set.maxMoveNear(p, r, from, sec).toFixed(4)) })) } : {}), ...(fixed ? { fixed } : {}) };
    }
    if (cmd === 'balls') {
      // P3-009: the region's steel balls: boxes (spilled: when, how, where, which way), balls out, awake, inside a solid
      // (must be 0), the draw count, the slip window and feet counters, clicks by kind, the step cost (ms: last, worst,
      // mean while awake, worst and mean with every ball awake), the runtime's log (spills, slips, clicks, noises, staff
      // called). `{balls: true}` lists every ball [x, y, z, awake]; `{bench: true}` (or a number of steps) runs a copy of
      // the sim through a full spill at `at` (default the first box's rest spot) and reports its step cost; `{resetCost}`,
      // `{resetFeet}` (the feet counters: ball steps, different balls, most in the slip window).
      const field = this.built?.balls;
      if (!field) return { region: this.regionId, none: true };
      if (a['resetCost'] === true) field.resetCost();
      if (a['resetFeet'] === true) field.resetFeet();
      const out: Record<string, unknown> = { region: this.regionId, ...field.info(a['balls'] === true), log: { ...this.ballLog, called: [...this.ballLog.called] }, meshes: 1 };
      if (a['bench'] === true || typeof a['bench'] === 'number') {
        const box = field.props[0];
        const at = (Array.isArray(a['at']) ? a['at'] : box ? [box.pos[0], box.pos[1], box.pos[2]] : [0, 0.05, 0]) as [number, number, number];
        const dir = (Array.isArray(a['dir']) ? a['dir'] : [1, 0]) as [number, number];
        out['bench'] = field.bench(at, dir, typeof a['bench'] === 'number' ? a['bench'] : 120);
      }
      return out;
    }
    if (cmd === 'clutter') {
      // P2B-029: the region's reactive clutter now: items, the live bodies (place, speed, rim roll, age, travel), pool
      // counters, the step cost (ms: last, worst, mean while live, worst and mean with a full pool), reactions by kind and the
      // last ticks with their noise radius and gain. `{near: [x, z], r}` lists resting items there (index, id, pos);
      // `{bench: n}` promotes the n items nearest the rat with seeded pushes as if the rat stood by each (a cost probe that
      // fills the pool; debug only); `{resetCost: true}`; `{matrices: true}` checks every drawn instance matrix is finite and
      // equals the sim's.
      const set = this.built?.clutter;
      if (!set) return { region: this.regionId, none: true };
      if (a['resetCost'] === true) set.resetCost();
      const out: Record<string, unknown> = { region: this.regionId };
      if (Array.isArray(a['near'])) {
        const [x, z] = a['near'] as [number, number];
        const r = typeof a['r'] === 'number' ? a['r'] : 0.3;
        out['near'] = set.sim.itemsNear(x, z, r).map((it) => ({ index: it.index, id: it.id, live: it.live, pos: [it.pos.x, it.pos.y, it.pos.z].map((v) => Math.round(v * 10000) / 10000) }));
      }
      if (typeof a['bench'] === 'number') {
        const feet = this.player?.snapshot().pos;
        if (feet) {
          const n = Math.min(a['bench'], 24);
          const list = set.sim.itemsNear(feet[0], feet[2], 3.5).filter((it) => !it.live);
          list.sort((p, q) => Math.hypot(p.pos.x - feet[0], p.pos.z - feet[2]) - Math.hypot(q.pos.x - feet[0], q.pos.z - feet[2]));
          let k = 0;
          for (const it of list) {
            if (set.sim.live >= n) break;
            const ang = (k++ * 2.399) % (2 * Math.PI);
            set.sim.promote(it.index, [it.pos.x, it.pos.y, it.pos.z], [Math.sin(ang) * 0.6, Math.cos(ang) * 0.6]);
          }
        }
      }
      if (a['matrices'] === true) {
        const m = new THREE.Matrix4();
        const s = new THREE.Matrix4();
        let bad = 0;
        let worst = 0;
        for (let i = 0; i < set.count; i++) {
          const d = set.drawnMatrix(i, m);
          set.sim.matrixOf(i, s);
          if (!d || !d.elements.every((v) => Number.isFinite(v))) bad++;
          else for (let k = 0; k < 16; k++) worst = Math.max(worst, Math.abs((d.elements[k] as number) - (s.elements[k] as number)));
        }
        out['matrices'] = { count: set.count, notFinite: bad, worstDiff: worst };
      }
      const c = set.cost;
      const r4 = (v: number): number => Math.round(v * 10000) / 10000;
      return {
        ...out,
        items: set.count,
        meshes: set.meshes.length,
        live: set.sim.live,
        pool: 24,
        bodies: set.sim.bodiesInfo(),
        stats: { ...set.sim.stats },
        cost: { last: r4(c.last), max: r4(c.max), meanLive: r4(c.meanLive), liveSteps: c.liveSteps, fullMax: r4(c.fullMax), fullMean: r4(c.fullMean), fullSteps: c.fullSteps },
        hits: { ...set.hitCount },
        ticks: this.clutterLog.ticks,
        noises: this.clutterLog.noises,
        last: this.clutterLog.last.slice(-12),
      };
    }
    if (cmd === 'creatures') {
      // P2B-028: the region's moths and cockroaches now (counts against the preset share, each roach's state and place, the
      // sounds made, the update's ms). `{on}` shows or hides them (same page A/B), `{reduced: bool|null}` and
      // `{share: number|null}` force reduced motion or a preset share (null gives them back), `{place: {id, at: [x, z],
      // heading}}` stages a resting roach on free floor (it scatters once a threat is in range and the clock moves),
      // `{freeAt: [x, z]}` says whether a roach could stand there and what blocks it, `{resetMax: true}`.
      if (typeof a['on'] === 'boolean') creatureDebug.on = a['on'];
      if ('reduced' in a) creatureDebug.reduced = typeof a['reduced'] === 'boolean' ? a['reduced'] : null;
      if ('share' in a) creatureDebug.share = typeof a['share'] === 'number' ? a['share'] : null;
      const set = this.built ? creaturesOf(this.built.root) : null;
      if (!set) return { region: this.regionId, none: true };
      if (a['resetMax'] === true) set.maxMs = 0;
      const pl = a['place'] as { id?: string; at?: [number, number]; heading?: number } | undefined;
      const placed = pl && typeof pl.id === 'string' && Array.isArray(pl.at) ? set.place(pl.id, pl.at, pl.heading ?? 0) : null;
      if (Array.isArray(a['freeAt'])) return { region: this.regionId, freeAt: set.freeAt(a['freeAt'] as [number, number]) };
      return { region: this.regionId, ...set.probe(), ...(placed !== null ? { placed } : {}) };
    }
    if (cmd === 'frameGrab') {
      // Debug (P2B-026): the next drawn frame's pixels in a screen box (`rect` x0, y0, x1, y1 in 0..1, y down), scaled to at
      // most `w` px wide: a promise of {w, h, rgb} (0..255). Scripts diff two held frames in one place (a flicker, a sweep).
      const r = Array.isArray(a['rect']) ? (a['rect'] as number[]) : [0, 0, 1, 1];
      const maxW = typeof a['w'] === 'number' ? a['w'] : 160;
      return new Promise((resolve) => {
        this.render.afterNextRender((canvas) => {
          const cw = canvas.width;
          const ch = canvas.height;
          const x0 = Math.max(0, Math.floor((r[0] ?? 0) * cw));
          const y0 = Math.max(0, Math.floor((r[1] ?? 0) * ch));
          const sw = Math.max(1, Math.min(cw - x0, Math.ceil(((r[2] ?? 1) - (r[0] ?? 0)) * cw)));
          const sh = Math.max(1, Math.min(ch - y0, Math.ceil(((r[3] ?? 1) - (r[1] ?? 0)) * ch)));
          const w = Math.max(1, Math.min(maxW, sw));
          const h = Math.max(1, Math.round((sh * w) / sw));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const g = c.getContext('2d', { willReadFrequently: true });
          if (!g) return resolve(null);
          g.drawImage(canvas, x0, y0, sw, sh, 0, 0, w, h);
          const d = g.getImageData(0, 0, w, h).data;
          const rgb: number[] = [];
          for (let i = 0; i < d.length; i += 4) rgb.push(d[i] as number, d[i + 1] as number, d[i + 2] as number);
          resolve({ w, h, rgb });
        });
      });
    }
    if (cmd === 'visualClock') {
      // Debug (P2B-105): `{at: seconds}` holds the region visuals' clock there, `{at: null}` gives it back to the sim clock.
      if ('at' in a) this.visualHold = typeof a['at'] === 'number' && Number.isFinite(a['at']) ? a['at'] : null;
      // P2B-025: the drips, steam and lens drops follow the held clock too.
      atmosphereClock.hold = this.visualHold;
      return { held: this.visualHold };
    }
    if (cmd === 'lightAt') {
      // Light level at `pos` (default: the player's feet) now, not the 10 Hz sample.
      const pos = (a['pos'] as Vec3Tuple | undefined) ?? this.playerFeet();
      if (!pos) return null;
      return a['detail'] === true ? this.lightDetail(pos) : Number(this.sampleLight(pos).toFixed(4));
    }
    // P2B-006 (debug, staging): take the player's light sample now (as its 10 Hz step does), so `state().player.light` can be
    // read twice on one held step (the bake on and off: the gem never reads materials or vertex data).
    if (cmd === 'lightResample') {
      const pos = this.playerFeet();
      if (!pos) return null;
      this.lightSampler.level = this.sampleLight(pos);
      return this.playerSnapshot()?.light ?? null;
    }
    if (cmd === 'lightInfo') {
      // P4-020: with `pos` the ambient there under the region's sky shade, and the sky share it sees.
      const at = a['pos'] as Vec3Tuple | undefined;
      if (at) return { ambient: Number(this.ambientAt(at).toFixed(4)), sky: Number(this.skyOpen(at).toFixed(4)), level: Number(this.sampleLight(at).toFixed(4)) };
      return { ambient: Number(ambientFromLook(this.render.look).toFixed(4)), sources: this.lights.sources.map((s) => ({ id: s.id, kind: s.kind, pos: s.pos, intensity: Number(s.intensity.toFixed(3)), distance: s.distance, decay: s.decay })), sampled: this.playerLight() };
    }
    if (cmd === 'lightBench') {
      // 1000 samples around `pos` timed with performance.now: ms per call.
      const n = typeof a['n'] === 'number' ? Math.min(20000, Math.max(1, a['n'])) : 1000;
      const base = (a['pos'] as Vec3Tuple | undefined) ?? this.playerFeet() ?? [0, 0, 0];
      let sink = 0;
      const t0 = performance.now();
      for (let i = 0; i < n; i++) sink += this.sampleLight([base[0] + (i % 17) * 0.05, base[1], base[2] + (i % 13) * 0.05]);
      const ms = performance.now() - t0;
      return { calls: n, totalMs: Number(ms.toFixed(3)), msPerCall: Number((ms / n).toFixed(5)), sources: this.lights.sources.length, sink: Number(sink.toFixed(3)) };
    }
    // Scales the readability fill and rim lights (0 = off). They are a render aid and must never change the light level.
    if (cmd === 'readability') return this.render.setReadabilityScale(typeof a['scale'] === 'number' ? a['scale'] : 1);
    // The follow lights now: position and intensity of the fill and the rim (P2-047: the rim backs off walls).
    if (cmd === 'rigInfo') return this.render.rigInfo();
    // Negative control for the leak checks: dispose becomes a no-op while on (debug only, off by default).
    if (cmd === 'geometrySummary') return liveGeometrySummary(typeof a['deep'] === 'number' ? a['deep'] : 1);
    // P3-040: the textures on the GPU now, by type, name, size (and creation site with captureStacks), to diff a count.
    if (cmd === 'gpuTextures') return gpuTextureSummary(this.render.renderer);
    // P7-270: which meshes of the live scene use each named texture (mesh names, triangles), the biggest users first.
    if (cmd === 'textureUsers' && this.world) {
      const users = new Map<string, Array<{ mesh: string; tris: number }>>();
      this.world.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const tris = Math.round((mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0) / 3) * ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1);
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          for (const v of Object.values(m as unknown as Record<string, unknown>)) {
            const t = v as THREE.Texture | null;
            if (!t || !t.isTexture) continue;
            const key = t.name || '(no name)';
            const list = users.get(key) ?? [];
            list.push({ mesh: `${o.parent?.name ?? ''}/${o.name}`, tris });
            users.set(key, list);
          }
        }
      });
      const out: Record<string, string[]> = {};
      for (const [k, list] of users) out[k] = list.sort((x, y) => y.tris - x.tris).slice(0, 8).map((u) => `${u.mesh} ${u.tris}`);
      return out;
    }
    // P7-308: uploads every texture the live scene's materials and uniforms hold (and its environment and background), so a
    // leak check counts loaded textures and not drawn ones (renderer.info.memory.textures only counts what a frame drew, which
    // moves with the camera and with load timing). Disposed textures and ones without image data are skipped. Returns the count.
    if (cmd === 'uploadSceneTextures' && this.world) {
      const seen = new Set<THREE.Texture>();
      const take = (v: unknown): void => {
        const t = v as THREE.Texture | null | undefined;
        if (!t || !(t as { isTexture?: boolean }).isTexture || seen.has(t) || t.isRenderTargetTexture || wasDisposed(t) || !t.image) return;
        seen.add(t);
      };
      const scene = this.world.scene;
      take(scene.environment);
      take(scene.background);
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const m of mats) {
          for (const v of Object.values(m as unknown as Record<string, unknown>)) take(v);
          const u = (m as THREE.ShaderMaterial).uniforms;
          if (u) for (const k of Object.keys(u)) take(u[k]?.value);
        }
      });
      for (const t of seen) this.render.renderer.initTexture(t);
      return seen.size;
    }
    // P7-308 negative control for the texture counts: a texture on the GPU that nothing disposes (debug only; `{clear: true}` frees them).
    if (cmd === 'leakTexture') {
      if (a['clear'] === true) {
        for (const t of this.debugLeakedTextures) t.dispose();
        this.debugLeakedTextures.length = 0;
      } else {
        const t = new THREE.DataTexture(new Uint8Array([255, 0, 255, 255]), 1, 1);
        t.name = 'debug_leaked_texture';
        t.needsUpdate = true;
        this.render.renderer.initTexture(t);
        this.debugLeakedTextures.push(t);
      }
      return this.debugLeakedTextures.length;
    }
    // P3-040: objects of the scene drawn now whose material holds a texture that was disposed (a stale reference: three
    // uploads it again, and that GPU texture is never freed).
    if (cmd === 'staleTextures') {
      const out: string[] = [];
      this.world?.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const m of mats) {
          for (const [k, v] of Object.entries(m)) {
            const t = v as THREE.Texture | null;
            if (t && (t as { isTexture?: boolean }).isTexture && wasDisposed(t)) out.push(`${o.name || o.type} (${o.parent?.name ?? ''}) ${m.name || m.type}.${k} = ${t.name}`);
          }
          const u = (m as THREE.ShaderMaterial).uniforms;
          if (u) for (const [k, v] of Object.entries(u)) {
            const t = v?.value as THREE.Texture | null;
            if (t && (t as { isTexture?: boolean }).isTexture && wasDisposed(t)) out.push(`${o.name || o.type} (${o.parent?.name ?? ''}) ${m.name || m.type}.uniforms.${k} = ${t.name}`);
          }
        }
      });
      return out;
    }
    // P3-040: `textureWatch` records what the game was doing at each upload of a disposed texture (`reuploads`);
    // `stacks: true` also keeps each texture's creation stack for `gpuTextures` (minified in a build).
    if (cmd === 'textureWatch') {
      setTextureStacks(a['stacks'] === true);
      setReuploadContext(() => `region ${this.regionId} trip ${this.trip ? this.trip.route.def.id : '-'} precompile ${JSON.stringify(this.render.precompileState)} leftBehind ${this.leftBehind.length}`);
      return null;
    }
    if (cmd === 'reuploads') return reuploadLog().filter((r) => !/PMREM/.test(r.name));
    if (cmd === 'captureStacks') {
      setCaptureStacks(a['on'] === true);
      return null;
    }
    if (cmd === 'suppressDispose') {
      setSuppressDispose(a['on'] === true);
      return { suppressDispose: a['on'] === true };
    }
    // P2-076: `style` walk (the game), pass (default here: placed in a connector, handed over once the next region is
    // ready) or off; `mode` full or short forces the trip's length; `to` picks the region when one anchor leads to two (P4-018:
    // the rooftops' ladder_top leads to the alley and the arcade's roof walkway).
    if (cmd === 'travel') return this.travel(String(a['via'] ?? ''), { style: (a['style'] as TripStyle | undefined) ?? 'pass', ...(a['mode'] === 'full' || a['mode'] === 'short' ? { mode: a['mode'] } : {}), ...(typeof a['to'] === 'string' ? { to: a['to'] } : {}) });
    // Read only (P2-076): the connector trip now, the last one and the connectors crossed.
    if (cmd === 'connector') return this.connectorInfo();
    // P4-050: the run time actors' stand-ins held for this region and the ones built with a preloaded region; `{extra:
    // {region: {cats, rivals}}}` adds looks to the mission's forecast (null clears it), to test a load path no mission takes.
    if (cmd === 'standIns') {
      if (a['extra'] !== undefined) this.actorForecastExtra = (a['extra'] as Record<string, RuntimeActorLooks> | null) ?? null;
      return { held: this.standIns?.labels ?? [], prebuilt: this.prebuiltStandIns ? { region: this.prebuiltStandIns.built.id, labels: this.prebuiltStandIns.standIns.labels } : null, extra: this.actorForecastExtra };
    }
    // P2-022 water: read the live flow zones and the water at the rat; `waterZone` sets ({zone}) or removes ({remove: id}) one.
    if (cmd === 'water') {
      // P4-012: `{level}` holds the rising water at a level (m over the floor), `{rise: {from, to, over}, at?}` starts a rise
      // (`at` s already run), `{at}` alone moves the running rise's clock. The read adds the rising water (level, clock, islands).
      const wl = this.waterLevel;
      if (wl) {
        const r = a['rise'] as { from?: unknown; to?: unknown; over?: unknown } | undefined;
        if (r && typeof r === 'object') this.applyIslands(wl.start({ from: Number(r.from ?? 0), to: Number(r.to ?? 0.45), over: Number(r.over ?? 270) }, typeof a['at'] === 'number' ? a['at'] : 0));
        else if (typeof a['level'] === 'number') this.applyIslands(wl.hold(a['level']));
        else if (typeof a['at'] === 'number') this.applyIslands(wl.seek(a['at']));
        this.syncWaterLevel();
      }
      const feet = this.player?.snapshot().pos ?? null;
      const at = feet ? this.water.sample(feet) : null;
      const r4 = (n: number): number => Math.round(n * 10000) / 10000;
      const rising = wl ? { level: r4(wl.level), surface: r4(wl.surface), t: r4(wl.t), rising: wl.rising, rise: wl.riseSpec, islands: wl.islands().map((i) => ({ id: i.id, top: i.top, under: i.under, ...(i.at ? { at: i.at } : {}) })) } : null;
      const p = this.player?.snapshot();
      return { zones: this.water.list().map((z) => ({ ...z })), at: at ? { zone: at.zone.id, depth: at.depth, slow: at.slow, flow: at.flow } : null, rising, swim: p ? p.swim : null };
    }
    // P5-005 currents: the region's flows (box, direction, speed, surface, hum) and at the rat: the current, its flow, the
    // carried push, the stroke noise factor and the swim. `{show: false}` hides the cue sheet (the perf check's baseline).
    if (cmd === 'flows') {
      if (typeof a['show'] === 'boolean' && this.flowView) this.flowView.mesh.visible = a['show'];
      const b = this.built;
      const r4 = (n: number): number => Math.round(n * 10000) / 10000;
      const snap = this.player?.snapshot() ?? null;
      const at = snap ? this.water.sample(snap.pos) : null;
      const cur = at && at.zone.current === true ? at : null;
      return {
        region: this.regionId,
        numbers: CURRENT,
        flows: (b?.flows ?? []).map((f) => ({ ...f, hum: currentHum(f) })),
        cues: this.flowView ? { visible: this.flowView.mesh.visible, ...this.flowView.drawn } : null,
        in: this.flowIn,
        atRat: snap
          ? { zone: cur ? cur.zone.id : null, flow: cur ? [r4(cur.flow[0]), r4(cur.flow[1])] : null, speed: cur ? r4(Math.hypot(cur.flow[0], cur.flow[1])) : 0, carry: snap.waterCarry, mode: snap.mode, strokeMul: cur && snap.mode === 'swim' ? CURRENT.strokeMask : 1, swim: snap.swim }
          : null,
      };
    }
    // P5-005 rafts: each raft's pose, path, drift, sink phase and rider. Staging (setups only): `{op: 'stage', id, s | end,
    // dir, dwell, hold, reset}` puts a raft at a place on its path; `{show: false}` hides the meshes (the perf baseline).
    if (cmd === 'rafts') {
      const rf = this.rafts;
      if (!rf) return { region: this.regionId, numbers: RAFT, shown: false, rafts: [] };
      if (typeof a['show'] === 'boolean') rf.show(a['show']);
      if (a['op'] === 'stage' && typeof a['id'] === 'string') {
        const ok = rf.stage(a['id'], {
          ...(typeof a['s'] === 'number' ? { s: a['s'] } : {}),
          ...(a['end'] === 'a' || a['end'] === 'b' ? { end: a['end'] } : {}),
          ...(a['dir'] === 1 || a['dir'] === -1 ? { dir: a['dir'] } : {}),
          ...(typeof a['dwell'] === 'number' ? { dwell: a['dwell'] } : {}),
          ...(typeof a['hold'] === 'boolean' ? { hold: a['hold'] } : {}),
          ...(a['reset'] === true ? { reset: true } : {}),
        });
        if (!ok) return { ok: false, reason: `no raft ${a['id']}` };
      }
      return { region: this.regionId, numbers: RAFT, ...rf.snapshot() };
    }
    if (cmd === 'waterZone') {
      if (typeof a['remove'] === 'string') return this.water.remove(a['remove']);
      const z = a['zone'] as FlowZone | undefined;
      if (!z || typeof z.id !== 'string') return null;
      this.water.set(z);
      return z.id;
    }
    // P7-185: time the next `n` steps and render poses part by part (read them in `loadProfile.after`).
    if (cmd === 'profileFrames') {
      this.profileN = Math.max(1, Math.min(2000, Number(a['n'] ?? 300)));
      this.afterLoad = { steps: [], poses: [] };
      this.game.profileSteps(this.profileN);
      return this.profileN;
    }
    // P7-313: the last background builds with their longest stretches between slices (wall clock ms).
    if (cmd === 'buildLog') return this.manager.buildLog.map((b) => ({ ...b, gaps: [...b.gaps].sort((x, y) => y.ms - x.ms).slice(0, 8) }));
    if (cmd === 'loadProfile') return this.loadProfile ? { ...this.loadProfile, after: { ...this.afterLoad, game: this.game.stepProfile } } : null;
    // Negative control (P2-076): no background shader compile before a connector swap.
    if (cmd === 'prewarmOff') return (this.prewarmOff = a['on'] === true);
    // Debug (P7-098): a build hook that only records when it ran ({on: true} adds it, {on: false} removes it; returns the calls).
    if (cmd === 'buildHookProbe') {
      if (a['on'] === true && !this.hookProbe) {
        const calls: Array<{ id: string; background: boolean; precompile: string | null; at: number }> = [];
        const off = this.addBuildHook(async (job) => {
          await job.slice();
          calls.push({ id: job.id, background: job.background, precompile: (this.render.precompileState?.['phase'] as string | undefined) ?? null, at: performance.now() });
        });
        this.hookProbe = { off, calls };
      } else if (a['on'] === false && this.hookProbe) {
        this.hookProbe.off();
        const calls = this.hookProbe.calls;
        this.hookProbe = null;
        return calls;
      }
      return this.hookProbe?.calls ?? [];
    }
    // Debug, in page only (P2-076): three's program objects (name, cacheKey, usedTimes, the GL handle).
    if (cmd === 'programsRaw') return this.render.renderer.info.programs ?? [];
    // Debug, read only (P5-069): the scene objects whose material draws with three's program `id` ("name<parent<...:type").
    if (cmd === 'programUsers') return this.programUsers(Number(a['id']));
    if (cmd === 'renderTimes') return { render: [...this.render.renderTimes], cpu: recentCpuMs() };
    // Debug (P7-346): which materials look their program up again during play, `{on: true}` starts, `{on: false}` reports.
    if (cmd === 'programChurn') {
      if (a['on'] === true && this.world) {
        this.churnStop?.();
        const r = this.render.renderer;
        this.churnStop = startProgramChurn([this.world.scene], (m) => r.properties.get(m) as Record<string, unknown>);
        return true;
      }
      const out = this.churnStop?.() ?? null;
      this.churnStop = null;
      return out;
    }
    // Debug (P7-305): the frame trace, `{on: true}` starts it (cleared), `{on: false}` stops it; no argument reads it.
    if (cmd === 'frameTrace') {
      if (typeof a['on'] === 'boolean') {
        const was = frameTraceTake();
        setFrameTrace(a['on']);
        EventBus.timer = a['on'] ? frameTraceEvent : null;
        return was;
      }
      return frameTraceTake();
    }
    // Staging (P2-076, never whitelisted for the autopilot): marks connector `id` as crossed or not in the save.
    if (cmd === 'connectorSeen') {
      const key = connectorSeenKey(String(a['id'] ?? ''));
      this.saveStore?.update((d) => {
        d.eventsSeen = d.eventsSeen.filter((x) => x !== key);
        if (a['seen'] === true) d.eventsSeen.push(key);
      });
      return this.connectorInfo();
    }
    if (cmd === 'links') return this.manager.links();
    // Read only (P4-019): the walk-onto link spots a mission's trigger uses (positions from `linkAt` where a region sets it).
    if (cmd === 'linkSpots') return this.linkSpots();
    if (cmd === 'preload') return this.manager.preload(String(a['id']), this.manager.variantFor(String(a['id']), this.lastVariant ?? this.render.variant)).then(() => this.manager.resident());
    if (cmd === 'needed') {
      this.manager.setNeeded(Array.isArray(a['ids']) ? (a['ids'] as unknown[]).map(String) : []);
      return this.manager.resident();
    }
    if (cmd === 'regionDefs') return Object.values(REGION_DEFS).map((d) => ({ id: d.id, exists: this.manager.has(d.id), anchors: d.anchors }));
    if (cmd === 'anchors') return Object.keys(this.built?.anchors ?? {});
    // Read only movement probe (TECH.md "How it is measured"): `{start: true}` records every fixed step, `{stop: true}` returns the
    // samples and the summary (`{stop: true, samples: false}` only the summary), no args reports the state. Whitelisted for the autopilot.
    if (cmd === 'moveMetrics') {
      const t = this.game.loop.simTime;
      if (a['start'] === true) {
        this.moveRec.start(t);
        // Planted foot drift while recording (P2-102 turn in place): the IK's slide meter on the player's legs.
        if (this.player) this.player.animator.loco.meter = new SlideMeter();
        return { recording: true, t };
      }
      if (a['stop'] === true) {
        if (this.player) this.player.animator.loco.meter = null;
        const r = this.moveRec.stop();
        return a['samples'] === false ? { t0: r.t0, t, summary: r.summary, noises: r.noises, modes: r.modes } : { ...r, t };
      }
      return { recording: this.moveRec.recording, count: this.moveRec.count, t };
    }
    // Debug timing aid for measurement scripts and frame sequences (never whitelisted for the autopilot): `{at: simSeconds}` pauses
    // the loop at the end of the first fixed step at or after that time, `{release: true}` resumes (an armed hold stays armed, so
    // `{at}` then `{release}` runs on to the next hold), `{cancel: true}` disarms, no args reports.
    // P2B-015 claw foley probe (read only): the gait's foot plants (touch downs) and cycles, the footsteps and foley sounds
    // played and their wall ms; `{reset: true}` zeroes the counters first.
    if (cmd === 'foley' && this.player) {
      const p = this.player;
      if (typeof a['bench'] === 'number') return p.foleyBench(Math.max(1, Math.min(2000, Math.round(a['bench']))));
      if (a['reset'] === true) p.foley.resetStats();
      const st = p.foley.stats;
      return { ...st, ms: Math.round(st.ms * 10000) / 10000, maxMs: Math.round(st.maxMs * 10000) / 10000, msPerSound: st.sounds > 0 ? Math.round((st.ms / st.sounds) * 10000) / 10000 : null, downs: p.animator.loco.planner.downs, cycles: Math.round((p.animator.phase / (Math.PI * 2)) * 1000) / 1000, gait: p.animator.state, muted: p.foley.muted, wet: p.foley.env?.wet() ?? false, spots: p.foley.env?.spots.length ?? 0 };
    }
    if (cmd === 'simHold') {
      if (a['cancel'] === true) this.holdAt = null;
      if (typeof a['at'] === 'number') this.holdAt = a['at'];
      if (a['release'] === true) this.game.setPaused(false);
      return { t: this.game.loop.simTime, paused: this.game.loop.paused, holdAt: this.holdAt };
    }
    // Read only, for the autopilot: an anchor position of the current region, and the camera yaw that move input is relative to.
    if (cmd === 'anchorPos') return this.anchorPos(String(a['name'] ?? ''));
    // Movement preset (P2-101, TECH.md "Movement presets"): `{name}` picks a preset (its plain numbers), `{set: {'ground.t90Walk':
    // 0.3}}` changes values of the active one, `{get: true}` lists every value; live on the next sim step. Setup for scripts
    // (like a respawn); not saved (the Controls setting is the player's choice).
    if (cmd === 'movePreset') {
      if (a['name'] !== undefined && !setMovePreset(a['name'])) return { error: `unknown preset ${String(a['name'])}`, presets: [...MOVE_PRESET_NAMES] };
      const bad: string[] = [];
      const set = a['set'];
      if (set && typeof set === 'object') for (const [k, v] of Object.entries(set as Record<string, unknown>)) if (typeof v !== 'number' || !setMoveValue(k, v)) bad.push(k);
      return { name: movePresetName(), default: DEFAULT_MOVE_PRESET, edited: movePresetEdited(), ...(bad.length > 0 ? { rejected: bad } : {}), ...(a['get'] === true ? { values: Object.fromEntries(activeMoveValues()) } : {}) };
    }
    // The yaw move input is relative to: the camera yaw, or the reference locked while a direction is held (P2-059).
    if (cmd === 'cameraYaw') return this.player ? this.player.rig.moveBase : null;
    // P7-226: the head look probe (what the head looks at, the glance's weight, the head's turn). Staging: `{objective:
    // [x, y, z] | null}` sets the point the glance goes to in place of the mission objective (null: the mission's again).
    if (cmd === 'lookGlance' && this.player) {
      // `{old: true}` (negative control): the look rules before P7-226.
      if (typeof a['old'] === 'boolean') glanceDebug.old = a['old'];
      if ('objective' in a) {
        const o = a['objective'];
        this.lookObjective = Array.isArray(o) && o.length === 3 ? ([+o[0], +o[1], +o[2]] as Vec3Tuple) : null;
        // A small orange marker on the staged point, so a still shows where the objective is (shots only).
        if (this.lookMarker) {
          this.lookMarker.removeFromParent();
          this.lookMarker.geometry.dispose();
          (this.lookMarker.material as THREE.Material).dispose();
          this.lookMarker = null;
        }
        const root = this.built?.root;
        if (this.lookObjective && root) {
          const m = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.07, 10), new THREE.MeshBasicMaterial({ color: 0xff7a1a }));
          m.rotation.x = Math.PI;
          m.position.set(this.lookObjective[0], this.lookObjective[1] + 0.035, this.lookObjective[2]);
          root.add(m);
          this.lookMarker = m;
        }
      }
      return { objective: this.lookObjective, old: glanceDebug.old, ...this.player.lookInfo() };
    }
    // P7-254: the idle life probe (the beat on now, the shot's hold on the head, the breath, the head against the facing in
    // deg from `lookInfo`). `{old: true}` (negative control): the idle before P7-254 (the head's sine nod and its rise).
    if (cmd === 'idleLife' && this.player) {
      if (typeof a['old'] === 'boolean') idleDebug.old = a['old'];
      const an = this.player.animator;
      const li = this.player.lookInfo();
      return { old: idleDebug.old, state: an.state, beat: an.lifeBeat, shotW: Math.round(an.shotW * 1000) / 1000, breath: Math.round(this.player.model.breath * 1e6) / 1e6, head: li.head, look: li.strength };
    }
    // P7-293: every rat and cat body in the scene, sampled now (head pitch and yaw against the facing in deg, the idle beat,
    // clips with weight, the shot's hold and the look at): the idle cadence probe for the hub clan, mission rats and cats.
    if (cmd === 'idleActors') return idleProbeRows();
    // P7-293 negative control: `{old: true}` puts back the idle cadence from before P7-293 (rats: beats every 1.6 to 5.5 s,
    // any kind again at once, one sniff; cats: a glance every 5.5 s, ear and tail flicks every 3 to 6 s, the breath tipping
    // the head). Returns the switch.
    if (cmd === 'idleCadence') {
      if (typeof a['old'] === 'boolean') idleCadenceDebug.old = a['old'];
      return { old: idleCadenceDebug.old };
    }
    if (cmd === 'anchorYaw') {
      const an = this.manager.anchor(String(a['name'] ?? ''));
      return an && 'yaw' in an ? (an as { yaw: number }).yaw : null;
    }
    if (cmd === 'ratPose' && this.player) {
      // Read only (P2-087): the drawn rat in the world (fur top and bottom over the feet, tail tip, eye height) plus the
      // player's mode, the ceiling over the feet and the IK weight, for teleport and rear up checks.
      const p = this.player;
      const f = p.controller.feetPosition();
      const up = this.physics?.raycastWorld({ x: f[0], y: f[1] + 0.02, z: f[2] }, { x: 0, y: 1, z: 0 }, 1) ?? null;
      return { ...p.model.poseBounds(), mode: p.mode, ceiling: up ? +(up.toi + 0.02).toFixed(4) : null, ik: +p.animator.loco.weight.toFixed(3), ratState: p.animator.state, ...(a['detail'] ? { loco: p.animator.loco.info(), offset: [...p.animator.out.offset].map((x) => +x.toFixed(4)), root: [...p.animator.out.root].map((x) => +x.toFixed(4)), hipsW: p.model.bone('hips').getWorldPosition(new THREE.Vector3()).toArray().map((x) => +x.toFixed(4)), clips: p.animator.clips.info(), hipsL: p.model.bone('hips').position.toArray().map((x) => +x.toFixed(4)), hipsQ: p.model.bone('hips').quaternion.toArray().map((x) => +x.toFixed(4)), objRot: [p.model.object.rotation.x, p.model.object.rotation.y, p.model.object.rotation.z, p.object.rotation.x, p.object.rotation.y].map((x) => +x.toFixed(4)), surface: p.surfaceInfo(), paws: (['pawL', 'pawR'] as const).map((n) => p.model.bone(n).getWorldPosition(new THREE.Vector3()).toArray().map((x) => +x.toFixed(4))), toes: (['toesL', 'toesR'] as const).map((n) => p.model.bone(n).getWorldPosition(new THREE.Vector3()).toArray().map((x) => +x.toFixed(4))), snout: p.model.bone('skull').localToWorld(new THREE.Vector3(0, -0.004, 0.086)).toArray().map((x) => +x.toFixed(4)), ledge: p.ledgeInfo() } : {}) };
    }
    if (cmd === 'ratScale' && this.player) {
      // World scale of the rat mesh (P2-071: must stay uniform in every mode).
      const v = new THREE.Vector3();
      this.player.object.updateMatrixWorld(true);
      this.player.model.mesh.getWorldScale(v);
      return { x: +v.x.toFixed(5), y: +v.y.toFixed(5), z: +v.z.toFixed(5) };
    }
    if (cmd === 'hazards') {
      // P3-007: the hazard volumes: gas clouds (pos, radius, strength, age, life, drift), heat zones, smoke volumes, the rat
      // (which cloud, zone, smoke it is in, breath held, out of breath, cough and heat clocks), counters and the drawing.
      // Staging (never whitelisted for the autopilot): `{spawn: GasCloudSpec}` sprays a cloud through the spawn API, `{remove:
      // id}`, `{clear: true}` every cloud, `{smoke: false|true}` the smoke volumes off or on (the AI's eyes and the drawing),
      // `{draw: false|true}` hides or shows the drawing only (a same page GPU A/B).
      const h = this.hazards;
      if (!h) return { none: true };
      let spawned: string | null = null;
      if (a['spawn'] && typeof a['spawn'] === 'object') spawned = this.spawnGas({ source: 'debug', ...(a['spawn'] as GasCloudSpec) });
      if (typeof a['remove'] === 'string') h.removeGas(a['remove']);
      if (a['clear'] === true) for (const c of [...h.clouds]) h.removeGas(c.id);
      if (typeof a['smoke'] === 'boolean') h.smokeOn = a['smoke'];
      // P4-004 steam staging: `{steam: 'thick' | 'thin', id?}` moves the region clock to the middle of that phase of steam
      // volume `id` (or the first), `{steamClock: s}` sets the clock, `{steamHold: true|false}` holds it (stills).
      if (a['steam'] === 'thick' || a['steam'] === 'thin') h.seekSteam(a['steam'], typeof a['id'] === 'string' ? a['id'] : undefined);
      if (typeof a['steamClock'] === 'number') h.clock = a['steamClock'];
      if (typeof a['steamHold'] === 'boolean') h.steamHold = a['steamHold'];
      if (typeof a['draw'] === 'boolean') hazardPin.on = a['draw'];
      return { region: this.regionId, ...h.info(), ...(spawned ? { spawned } : {}), view: this.hazardView ? { ...this.hazardView.drawn, on: hazardPin.on } : null };
    }
    if (cmd === 'gasCycle') {
      // P6-014 probe: the gas cycle chambers (phase, progress, seconds left, density, thick, offset), the region clock, the
      // rat's chamber pip clock, the lamps (render only level and light) and the HUD ring. Staging (never whitelisted for the
      // autopilot): `{seek: phase, id?, at?}` moves the region clock to `at` (0 to 1, default 0) of that phase of chamber `id`
      // (or the first): one clock, so every chamber (and any steam) moves with it; `{clock: s}` sets the clock; `{hold:
      // true|false}` holds it (stills; the same hold as the steam's).
      const h = this.hazards;
      if (!h) return { none: true };
      let sought: boolean | null = null;
      if (typeof a['seek'] === 'string' && (GAS_PHASES as readonly string[]).includes(a['seek'])) sought = h.seekGasCycle(a['seek'] as GasPhase, typeof a['id'] === 'string' ? a['id'] : undefined, typeof a['at'] === 'number' ? a['at'] : 0);
      if (typeof a['clock'] === 'number') h.clock = a['clock'];
      if (typeof a['hold'] === 'boolean') h.steamHold = a['hold'];
      const info = h.info();
      return {
        region: this.regionId,
        clock: info['clock'],
        hold: h.steamHold,
        chambers: info['chambers'],
        rat: info['rat'],
        log: info['log'],
        lamps: this.hazardView?.chamberView.describe(h.clock) ?? [],
        hud: this.gasCycleHud(),
        ...(sought !== null ? { sought } : {}),
      };
    }
    if (cmd === 'damage') {
      // P3-006: staged damage through the real damage API (`player:damage` on the bus): {n (default 1), source (default debug)}.
      const n = typeof a['n'] === 'number' ? a['n'] : 1;
      const source = typeof a['source'] === 'string' ? a['source'] : 'debug';
      const before = this.health.pips;
      this.game.bus.emit('player:damage', { n, source });
      return { ...this.healthFacts(), lost: before - this.health.pips, knockedOut: this.player?.snapshot().knockedOut ?? false };
    }
    if (cmd === 'combat') {
      // P3-013 read: the player's combat act, the lunge window, hits landed and the fight targets (dummies report their
      // hits). `{reset: true}` clears the dummies' hit logs (setup, never whitelisted for the autopilot).
      if (a['reset'] === true) for (const t of this.liveFightTargets) (t as { reset?: () => void }).reset?.();
      const targets = this.liveFightTargets.map((t) => ({ id: t.id, kind: t.kind, alive: t.alive(), body: t.body(), ...((t as { info?: () => object }).info?.() ?? {}) }));
      return { player: this.player?.combatInfo() ?? null, targets };
    }
    if (cmd === 'fight') {
      // P3-022 staging: emits the fight or rival chase bus events as the combat systems will. {on: true|false, kind:
      // 'fight' (default) | 'chase', id (default 'debug'), foes (default 1), by, outcome (fight: won, fled, lost, abort;
      // chase: won, escaped, lost, abort; default fled / escaped)}. Returns the fights on now and the HUD fight flag.
      const kind = a['kind'] === 'chase' ? 'chase' : 'fight';
      const id = typeof a['id'] === 'string' ? a['id'] : 'debug';
      const by = typeof a['by'] === 'string' ? a['by'] : 'debug';
      const outcome = typeof a['outcome'] === 'string' ? a['outcome'] : null;
      if (kind === 'fight') {
        if (a['on'] === true) this.game.bus.emit('fight:start', { id, foes: typeof a['foes'] === 'number' ? a['foes'] : 1, by });
        else if (a['on'] === false) {
          const o = outcome === 'won' || outcome === 'lost' || outcome === 'abort' ? outcome : 'fled';
          this.game.bus.emit('fight:end', { id, outcome: o });
        }
      } else if (a['on'] === true) this.game.bus.emit('chase:start', { id, by });
      else if (a['on'] === false) {
        const o = outcome === 'won' || outcome === 'lost' || outcome === 'abort' ? outcome : 'escaped';
        this.game.bus.emit('chase:end', { id, outcome: o });
      }
      return { fights: [...this.fightIds], fight: this.fighting };
    }
    if (cmd === 'throw') {
      // P4-007 read: the ready throwable and the throws left, whether the marker shows, the aim (landing point, distance,
      // clamped), the lobs in flight, the pepper puffs, the lit fuses and the last events. Staging (scripts only, never
      // whitelisted for the autopilot): `{op: 'stage', item, left}` readies an item (null clears it), `{op: 'refill'}`.
      if (a['op'] === 'stage') {
        const item = a['item'];
        this.stagedThrowable = typeof item === 'string' && isThrowItem(item) ? item : null;
        const it = this.throwItem();
        if (it && typeof a['left'] === 'number') this.pouch.setLeft(it.id, it.max, a['left']);
      }
      if (a['op'] === 'refill') this.refillPouch();
      // Read only: `{probe: true}` works out the aim from the follow camera now (after a cameraPlace, before a step ran).
      if (a['probe'] === true && this.throws) {
        const aim = this.throws.computeAim();
        return aim ? { land: aim.land.map((v) => Number(v.toFixed(3))), dist: Number(aim.dist.toFixed(3)), clamped: aim.clamped } : null;
      }
      const it = this.throwItem();
      return { item: it?.id ?? null, left: it?.left ?? 0, max: it?.max ?? 0, enabled: this.throwAllowed(), lent: this.lentThrowable, pouch: this.savedPouch, ...(this.throws?.info() ?? {}) };
    }
    if (cmd === 'catDistract') {
      // P4-017 read: Dancing Bonito's cat distraction (seconds armed, cats that used theirs, sniffing now, log). `{try: id}`
      // asks as a cat about to pounce would (staging for the scenario only, never whitelisted for the autopilot).
      const now = this.game.loop.simTime;
      const tried = typeof a['try'] === 'string' ? this.catDistract.tryDistract(a['try'], now) : null;
      return { ...this.catDistract.info(now), ...(tried !== null ? { tried } : {}) };
    }
    if (cmd === 'health') {
      // P3-006: reads the health; `fight` true/false keeps the HUD pips up as in a fight; `refill` true fills them.
      if (typeof a['fight'] === 'boolean') this.setFight(a['fight']);
      if (a['refill'] === true) fillHealth(this.health);
      return this.healthFacts();
    }
    if (cmd === 'cameraProbe') {
      // P4-035 (read only): the cutscene camera probe for a pose, `{pos, target, clearance?}` (what `safePose` asks).
      const pos = a['pos'] as Vec3Tuple | undefined;
      const target = a['target'] as Vec3Tuple | undefined;
      if (!pos || !target) return null;
      return this.cameraProbe(pos, target, typeof a['clearance'] === 'number' ? a['clearance'] : 0.03);
    }
    if (cmd === 'cutsceneStage') {
      // P4-035 staging (stills of a cutscene's staging): `{args}` as a shot's `do: 'stage'` (null: its end), `instant`;
      // `{pose}` a cutscene pose on the player (`cower` included). Returns the staged cats.
      if (a['args'] !== undefined) this.cutsceneStage(a['args'] === null ? null : (a['args'] as Record<string, unknown>), { instant: a['instant'] === true });
      if (a['pose'] !== undefined) this.setPlayerPose(typeof a['pose'] === 'string' ? a['pose'] : null);
      return this.cats?.walkerInfo() ?? [];
    }
    // P6-051: the chew: what can be chewed here, the drawn mouth and the clips on the rat (read only).
    if (cmd === 'gnaw' && this.player) return { ...this.player.gnawInfo(), amounts: this.player.gnawAmounts(), gnawables: this.liveGnawables.map((g) => ({ id: g.id, kind: g.kind, pos: [...g.pos], prompt: gnawPrompt(g), rescue: g.rescue?.who ?? null })) };
    if (cmd === 'playerState' && this.player) {
      // Forces a rat state on the player (climb, carry, gnaw ...); `{state: null}` returns to velocity driven gait.
      const st = a['state'];
      this.player.forcedState = typeof st === 'string' && (RAT_STATES as readonly string[]).includes(st) ? (st as RatState) : null;
      return { state: this.player.forcedState };
    }
    if (cmd === 'gaitProbe' && this.player) {
      // P4-072: the sprint gait probe. `{op: 'start'}` starts recording (what the drawn legs do while sprint is active),
      // `{op: 'stop'}` ends it, `{}` reads the summary (gait states, pair share, block order, flight share, rate).
      // `{op: 'open', reach}` (staging) gives the yaw of the longest clear, level run from the rat's feet (up to `reach` m).
      if (a['op'] === 'start') this.player.setGaitProbe(true);
      if (a['op'] === 'stop') this.player.setGaitProbe(false);
      // `{op: 'carryNow'}`: the carried thing's lowest point over the feet now (m), null with an empty mouth.
      if (a['op'] === 'carryNow') return this.player.carryLow();
      if (a['op'] === 'open' && this.physics) return this.openRun(typeof a['reach'] === 'number' ? a['reach'] : 4, a['all'] === true);
      // `{op: 'stage', what: 'ramp' | 'wet' | null}` (move_course only): a 10 degree ramp up and down along the run lane, or a
      // wet tile patch 0.5 mm over it; null takes them away. Colliders only (nothing drawn): for the probe, never for shots.
      if (a['op'] === 'stage' && this.physics) return this.stageGaitLane(a['what'] === 'ramp' || a['what'] === 'wet' ? a['what'] : null);
      // `{op: 'stamina', value, exhausted?}`: sets the stamina bar (0..1 of a full bar), winded only with `exhausted: true`.
      if (a['op'] === 'stamina' && typeof a['value'] === 'number') {
        this.player.stamina.value = Math.max(0, a['value']);
        this.player.stamina.exhausted = a['exhausted'] === true;
        return { ...this.player.stamina };
      }
      const s = this.player.gaitProbe?.summary() ?? null;
      return s ? { ...s, gallop: isGallop(s), exhausted: this.player.snapshot().exhausted, tired: Math.round(this.player.animator.tired * 100) / 100 } : null;
    }
    if (cmd === 'playerInfo' && this.player) {
      // Verb state for scripts and screenshots: the snapshot plus gnaw progress and where the loose props are.
      const props = [...(this.props?.all() ?? [])].map((p) => {
        const t = p.body.translation();
        return { id: p.spec.id, pos: [t.x, t.y, t.z], carried: p.carried, delivered: p.delivered };
      });
      const dust = this.player.dust.object;
      return { ...this.player.snapshot(), gnaw: this.player.gnawAmounts(), props, cosmetics: { ...this.appliedCosmetics }, dust: { alive: this.player.dust.alive, inScene: dust.parent !== null }, tuning: { ...this.player.tuning }, buff: { ...this.buff } };
    }
    if (cmd === 'playerCarry' && this.player && this.props) {
      // Debug (move_feel carry row): a small test item in the rat's mouth, or out of it again (removed from the world).
      // P4-085 (UI checks): `id` names it like a mission prop (`item_fish_cake`: the carry chip reads FISH CAKE).
      const id = typeof a['id'] === 'string' && /^item_[a-z0-9_]+$/.test(a['id']) ? a['id'] : 'debug_carry_item';
      if (a['on'] === false) {
        this.player.debugCarry(null);
        if (this.props.get(id)) this.props.remove(id);
        return { carrying: null };
      }
      if (!this.props.get(id)) {
        const f = this.player.snapshot().pos;
        this.props.add({ id, shape: 'box', half: [0.012, 0.005, 0.005], pos: [f[0], f[1] + 0.005, f[2]], mass: 0.01, mesh: new THREE.Group(), carry: { bulky: false } });
      }
      const prop = this.props.pickup(id);
      return { carrying: prop ? this.player.debugCarry(prop) : this.player.snapshot().carrying };
    }
    if (cmd === 'pupCarry' && this.player && this.props) {
      // P4-012 (pup_carry_swim): a carryable pup (bulky, Pick up pup) lying at `at` (default 12 cm ahead of the rat), in look
      // `look`; `take: true` puts it straight in the mouth (setup); `remove: true` takes every spawned pup away (out of the
      // mouth too). Returns the pup's id and where it lies, and what the rat carries.
      const player = this.player;
      const props = this.props;
      if (a['remove'] === true) {
        const held = player.carriedId();
        for (const [id, pc] of this.pupCarries) {
          if (held === id) player.debugCarry(null);
          if (props.get(id)) props.remove(id);
          pc.dispose();
        }
        this.pupCarries.clear();
        return { removed: true, carrying: player.carriedId() };
      }
      const snap = player.snapshot();
      const p = a['at'];
      const at: Vec3Tuple = Array.isArray(p) ? [Number(p[0]), Number(p[1]), Number(p[2])] : [snap.pos[0] + Math.sin(snap.yaw) * 0.14, snap.pos[1], snap.pos[2] + Math.cos(snap.yaw) * 0.14];
      const id = `pup_carry_${this.pupCarries.size + 1}`;
      const pc = makePupCarry(id, at, typeof a['yaw'] === 'number' ? a['yaw'] : snap.yaw + Math.PI / 2, typeof a['look'] === 'number' ? a['look'] : this.pupCarries.size);
      this.pupCarries.set(id, pc);
      props.add(pc.spec);
      if (a['take'] === true) {
        const prop = props.pickup(id);
        if (prop) player.debugCarry(prop);
      }
      return { id, pos: at, carrying: player.carriedId() };
    }
    if (cmd === 'debugItem' && this.props) {
      // Debug (P2B-011 audio_probe): a small carryable test item lying at `pos` (default 12 cm ahead of the rat), so a
      // scenario can walk to it and pick it up with the real interact button. `{remove: true}` takes it out again.
      const id = 'debug_pickup_item';
      if (this.props.get(id)) this.props.remove(id);
      if (a['remove'] === true) return { id: null };
      const snap = this.player?.snapshot();
      const p = a['pos'];
      const at: Vec3Tuple = Array.isArray(p) ? [Number(p[0]), Number(p[1]), Number(p[2])] : snap ? [snap.pos[0] + Math.sin(snap.yaw) * 0.12, snap.pos[1], snap.pos[2] + Math.cos(snap.yaw) * 0.12] : [0, 0, 0];
      this.props.add({ id, shape: 'box', half: [0.012, 0.005, 0.005], pos: [at[0], at[1] + 0.006, at[2]], mass: 0.01, mesh: new THREE.Group(), carry: { bulky: false } });
      return { id, pos: at };
    }
    if (cmd === 'playerTuning' && this.player) {
      // Reads or patches the tuning (speedMul, noiseMul, gnawSpeedMul, staminaMaxMul, scale).
      for (const k of Object.keys(this.player.tuning) as Array<keyof typeof this.player.tuning>) if (typeof a[k] === 'number') this.player.tuning[k] = a[k] as number;
      return { ...this.player.tuning };
    }
    if (cmd === 'cameraSettings') {
      // Reads or patches the camera settings (sensitivity, invertX, invertY, follow, distance); the settings UI uses the same store.
      const patch: Partial<CameraSettings> = {};
      if (typeof a['sensitivity'] === 'number') patch.sensitivity = a['sensitivity'];
      if (typeof a['invertX'] === 'boolean') patch.invertX = a['invertX'];
      if (typeof a['invertY'] === 'boolean') patch.invertY = a['invertY'];
      if (a['follow'] === 'off' || a['follow'] === 'gentle' || a['follow'] === 'strong') patch.follow = a['follow'];
      // P7-237: the Camera distance setting ('near' 0.7 m, 'far' 0.85 m walk arm).
      if (a['distance'] === 'near' || a['distance'] === 'far') patch.distance = a['distance'];
      // P2-105: `shake` sets the Accessibility "Camera shake" setting (the reply carries it as `shake`).
      if (typeof a['shake'] === 'boolean') settings.setAccess({ cameraShake: a['shake'] });
      const cam = Object.keys(patch).length > 0 ? settings.setCamera(patch).camera : { ...settings.camera };
      // P7-196: the camera shakes the game asked for and started since the page loaded (Reduce motion or Camera shake off: none start).
      return { ...cam, shake: settings.access.cameraShake, shakes: this.player ? { ...this.player.shakeStats } : null, shakeDeg: this.player ? this.player.rig.shakeDeg : 0 };
    }
    if (cmd === 'cameraImpact' && this.player) {
      // Debug (P2-105): an impact at `at` (world m; default the rat's feet), as a stomp's contact would be felt: the camera
      // shakes by distance and preset (off with the Camera shake setting). Nothing else in the game reacts. Returns the strength.
      const at = Array.isArray(a['at']) ? (a['at'] as Vec3Tuple) : this.player.snapshot().pos;
      return { strength: this.player.feelImpact([Number(at[0]), Number(at[1]), Number(at[2])]) };
    }
    if (cmd === 'cameraPlace' && this.player && this.world) {
      // Debug: puts the rat at `feet` facing `yaw`, sets the camera pitch and lets the spring arm settle (stills and clip checks).
      const feet = a['feet'] as [number, number, number] | undefined;
      const yaw = typeof a['yaw'] === 'number' ? a['yaw'] : this.player.snapshot().yaw;
      const pitch = typeof a['pitch'] === 'number' ? a['pitch'] : undefined;
      if (feet) this.player.place(feet, yaw, pitch);
      else this.player.rig.snap(yaw, pitch);
      // `camYaw` (a camera yaw other than the rat's facing) and `arm` (an opening arm), as a spawn anchor sets them (P2-114, P2-133).
      if (typeof a['camYaw'] === 'number') this.player.rig.snap(a['camYaw'], pitch);
      if (typeof a['arm'] === 'number') this.player.rig.setOpening(a['arm']);
      this.world.manualCamera = false;
      const f = this.player.sync(1, 0);
      this.player.rig.settle({ feet: f }, 40);
      this.player.rig.applyTo(this.world.camera);
      return this.cameraInfo();
    }
    if (cmd === 'cameraAim' && this.player) {
      // Debug: sets the target yaw and pitch directly (no smoothing jump); returns camera info. `keep: true` only moves the
      // targets (the camera eases there and the follow keeps running: the auto follow measurement's 90 degree offset).
      if (a['keep'] === true) {
        this.player.rig.aim(typeof a['yaw'] === 'number' ? a['yaw'] : undefined, typeof a['pitch'] === 'number' ? a['pitch'] : undefined);
        return this.cameraInfo();
      }
      this.player.rig.snap(typeof a['yaw'] === 'number' ? a['yaw'] : this.player.rig.yaw, typeof a['pitch'] === 'number' ? a['pitch'] : this.player.rig.pitch);
      return this.cameraInfo();
    }
    // P7-179: set or clear the mission camera hint by hand (`{yaw}`, or no yaw to clear); returns the hint now.
    if (cmd === 'cameraHint') {
      this.cameraHint(typeof a['yaw'] === 'number' ? { yaw: a['yaw'] } : null);
      return this.camHint;
    }
    if (cmd === 'cameraShot' && this.player) {
      // Cutscene hook: `{pivotOffset, lookAt, weight, distance}` or `{clear: true}`.
      this.player.rig.setShot(a['clear'] ? null : (a as CameraShot));
      return { ok: true };
    }
    if (cmd === 'ratPoints' && this.player) {
      // Read only (P2-114): world points on the drawn rat (skull, the middle of the back at its top, the hips) for
      // occlusion probes with `cameraSees`, plus the back height over the feet.
      const p = this.player;
      const b = p.model.poseBounds();
      const at = (name: 'skull' | 'spine2' | 'hips'): number[] => p.model.bone(name).getWorldPosition(new THREE.Vector3()).toArray().map((x) => +x.toFixed(4));
      const mid = at('spine2');
      // P2-076 attempt 2: the drawn tail's points (root to tip, world), for near lens checks.
      const tail: number[][] = [];
      for (let i = 0; i < p.model.tail.n; i++) {
        const q = p.model.tail.point(i);
        tail.push([+q.x.toFixed(4), +q.y.toFixed(4), +q.z.toFixed(4)]);
      }
      return { feet: b.feet, head: at('skull'), back: [mid[0] ?? 0, +(b.feet[1] + b.bodyTop).toFixed(4), mid[2] ?? 0], hips: at('hips'), bodyTop: b.bodyTop, tail };
    }
    if ((cmd === 'propIsolate' || cmd === 'propCost') && this.world) {
      // Debug (P7-234 prop audit): `{min, max}` a world box. propCost reads the triangles, draws, materials and textures of
      // the static geometry in it; propIsolate also shows only that box (clipping planes, the rest hidden, a grey
      // background; `neutral` adds a soft sky and key light, `from` the camera side) and returns the cost. `{off: true}`.
      if (a['off'] === true) {
        this.propIso?.off();
        return { ok: true };
      }
      const box = { min: a['min'], max: a['max'] } as PropBox;
      if (!Array.isArray(box.min) || !Array.isArray(box.max)) return { ok: false, error: 'needs {min, max}' };
      const cost = propCost(this.world.scene, box);
      if (cmd === 'propIsolate') {
        this.propIso ??= new PropIsolation(this.world.scene, this.render.renderer);
        this.propIso.isolate(box, { neutral: a['neutral'] === true, ...(typeof a['background'] === 'number' ? { background: a['background'] } : {}), ...(Array.isArray(a['from']) ? { from: a['from'] as [number, number, number] } : {}) });
      }
      return { ok: true, ...cost };
    }
    if (cmd === 'surfaceQuality' && this.world) {
      // Debug (P7-253 quality sweep): texels per screen pixel, stretch, filtering, mips, flat colour and faceting of what the
      // camera sees (a grid of rays, `cols` x `rows`), judged at buffer height `heightPx`. Own chunk (three-mesh-bvh).
      const world = this.world;
      const renderer = this.render.renderer;
      return import('../debug/surfaceQuality').then((m) =>
        m.surfaceQuality(world.scene, world.camera, renderer, {
          ...(typeof a['cols'] === 'number' ? { cols: a['cols'] } : {}),
          ...(typeof a['rows'] === 'number' ? { rows: a['rows'] } : {}),
          ...(typeof a['heightPx'] === 'number' ? { heightPx: a['heightPx'] } : {}),
        }),
      );
    }
    if (cmd === 'floorCensus' && this.world) {
      // Debug (P7-333): the gloss setup of each floor material the camera sees (roughness, env map, wet spec, env sheen at the
      // view angle), plus the look's wetness and env intensity. Own chunk.
      const world = this.world;
      const look = this.render.look;
      const env = this.built?.env ?? null;
      return import('../debug/floorCensus').then((m) => ({
        wetness: look.wetness,
        envIntensity: look.lighting.envIntensity,
        env,
        ...m.floorCensus(world.scene, world.camera, {
          ...(typeof a['cols'] === 'number' ? { cols: a['cols'] } : {}),
          ...(typeof a['rows'] === 'number' ? { rows: a['rows'] } : {}),
        }),
      }));
    }
    if ((cmd === 'fitCoverage' || cmd === 'fitSpots') && this.world) {
      // Debug (P7-187 fit shoot): `fitCoverage` = the share of the camera's view each image id covers; `fitSpots {ids}` = where the
      // ids sit in the built scene. Own chunk.
      const world = this.world;
      return import('../debug/fitProbe').then((m) =>
        cmd === 'fitSpots'
          ? m.fitSpots(world.scene, Array.isArray(a['ids']) ? (a['ids'] as string[]) : [])
          : m.fitCoverage(world.scene, world.camera, { ...(typeof a['cols'] === 'number' ? { cols: a['cols'] } : {}), ...(typeof a['rows'] === 'number' ? { rows: a['rows'] } : {}) }),
      );
    }
    // Debug (P7-445): `{on: true, every}` samples every `every`th frame, `{on: false}` stops, `{reset: true}` clears, `{sample:
    // true}` measures now; returns the rows (mesh label, worst vertex distance over the cull sphere's radius, culled).
    if (cmd === 'cullAudit') {
      if (a['reset'] === true) this.cullAudit.reset();
      if (a['on'] === true) this.cullAudit.start(typeof a['every'] === 'number' ? a['every'] : 1);
      if (a['on'] === false) this.cullAudit.stop();
      if (a['sample'] === true) this.cullAudit.sample();
      return { on: this.cullAudit.on, rows: this.cullAudit.report() };
    }
    if (cmd === 'drawStats' && this.world) {
      // Debug (P2-119): draw calls and triangles of the next frame by pass (main, shadow, reflections) and by object.
      // P7-391: `{player: true}` counts only the player's rat and its worn cosmetics.
      return captureDrawStats(this.world.scene, this.world.camera, 2, a['player'] === true && this.player ? this.player.model.object : this.world.scene);
    }
    if (cmd === 'perfSamples') return lastPerfSamples();
    // Debug (P2B-003 cost ablation): `{smaa, bloom}` booleans turn those post passes off and on.
    if (cmd === 'postToggle') {
      this.render.debugPost({ ...(typeof a['smaa'] === 'boolean' ? { smaa: a['smaa'] } : {}), ...(typeof a['bloom'] === 'boolean' ? { bloom: a['bloom'] } : {}) });
      return true;
    }
    // Debug (P2B-003): each frame drawn `n` times (1 to 6; 1 is normal), so `debug.perf` GPU ms / n is the cost at full clock.
    if (cmd === 'gpuStress') return (this.render.gpuStress = Math.max(1, Math.min(6, Math.round(Number(a['n'] ?? 1)))));
    // Debug (P2B-102): wall ms of `n` back to back draws of the current frame between two GPU syncs, `reps` times.
    if (cmd === 'gpuBench') {
      const n = Math.max(1, Math.min(64, Math.round(Number(a['n'] ?? 8))));
      const reps = Math.max(1, Math.min(20, Math.round(Number(a['reps'] ?? 1))));
      const out: number[] = [];
      for (let i = 0; i < reps; i++) {
        const ms = this.render.benchFrames(n);
        if (ms === null) return null;
        out.push(Math.round(ms * 1000) / 1000);
      }
      return out;
    }
    // P2B-006 baked light: what the build hook did (`state`, hashes, ms); `{on}` fades it in or out without a recompile (A/B
    // in one page); `{op: 'compute'}` traces a new bake of the current build (the bake tool, `harness/bin/bakelight.mjs`, on a
    // page with `?bake=0`), loaded on demand so normal play never fetches the tracer.
    if (cmd === 'catchCam') {
      // P5-054: the catch cam on screen or the last one (read only). Staging for shots only (never the autopilot): `{by}`
      // frames that captor and the rat now as the caught flow does, `{end: true}` hands the view back; `{captor: id}` reads
      // the toast's captor facts (kind, name, what filled the meter).
      if (typeof a['captor'] === 'string') return this.captor(a['captor'], typeof a['how'] === 'string' ? a['how'] : 'catch');
      if (a['end'] === true) {
        this.endCatchCam();
        return this.catchCamInfo();
      }
      if (typeof a['by'] === 'string') {
        const ok = this.catchCam(a['by']);
        return { ok, ...this.catchCamInfo() };
      }
      return this.catchCamInfo();
    }
    if (cmd === 'endCamera') {
      // P7-097: the pinned frame behind the end card (`{pitch, yawOff}` try another one); returns the camera info.
      const ok = this.pinEndCamera({ ...(typeof a['pitch'] === 'number' ? { pitch: a['pitch'] } : {}), ...(typeof a['yawOff'] === 'number' ? { yawOff: a['yawOff'] } : {}) });
      return { ok, ...this.cameraInfo() };
    }
    if (cmd === 'flashbackLook') {
      // P4-010 (read only): the era's presentation as resolved: the sepia grade (FLASHBACK_KEY), grain, vignette, exposure.
      const l = this.render.look;
      const g = this.render.debugGrade({}) as { key?: string } | null;
      return { era: this.render.variant.era, flashback: l.flashback, sepia: l.flashback ? 1 : 0, grain: l.grain, vignette: l.lighting.vignette, exposure: l.lighting.exposure, grade: g?.key ?? null };
    }
    if (cmd === 'grade') {
      // P2B-010 probe: the active grade key and blend; `{on}` A/B (the LUT out of the pass and back), `{override, fade}`
      // the P7-097 cutscene hook (a grades.json key or a partial grade; null back to the region's), `{lift}` the P7-097 lift
      // layered on the grade that is up (toe, gain, lift, gamma; null takes it off).
      return this.render.debugGrade({
        ...(typeof a['on'] === 'boolean' ? { on: a['on'] } : {}),
        ...(a['override'] !== undefined ? { override: a['override'] as NonNullable<Parameters<RenderSystem['debugGrade']>[0]>['override'] } : {}),
        ...(a['lift'] !== undefined ? { lift: a['lift'] as NonNullable<Parameters<RenderSystem['debugGrade']>[0]>['lift'] } : {}),
        ...(typeof a['fade'] === 'number' ? { fade: a['fade'] } : {}),
      });
    }
    if (cmd === 'particles') {
      // P2B-025: live particle counts against the preset's caps (rain, drips, steam, lens drops, motes), the lens drops'
      // switches and the steam's light per emitter. `{resetMax: true}` clears the update time's maximum; `{on: false}` holds
      // them all off (a same page A/B), `{on: true}` back.
      if (a['resetMax'] === true) atmosphereInfo.maxMs = 0;
      if (typeof a['on'] === 'boolean') atmospherePin.on = a['on'];
      return this.render.particleInfo();
    }
    if (cmd === 'volumes') {
      // P2B-024: the light shafts and motes: what the last frame drew, per volume; `{on: false}` holds them off (A/B), `{on: true}` or null back.
      const on = a['on'];
      const tune = a['tune'] as { strength?: number; moteGain?: number; budget?: number } | undefined;
      return this.render.debugVolumes({ ...(on === true || on === false || on === null ? { on } : {}), ...(tune ? { tune } : {}) });
    }
    if (cmd === 'glare') {
      // P2B-032: the glare: what the last frame drew, each slot's occlusion (`vis`), the preset's mode and flags; `{on: false}`
      // holds it off (A/B), `{on: true}` or null back; `{tune: {strength}}` scales every source (look iteration only).
      const on = a['on'];
      const tune = a['tune'] as { strength?: number } | undefined;
      return this.render.debugGlare({ ...(on === true || on === false || on === null ? { on } : {}), ...(tune ? { tune } : {}) });
    }
    if (cmd === 'reflections') {
      // P2B-009 debug A/B: `{ssr}` / `{cards}` pin either off (false) or back to the look (null); reports what is built.
      const info = this.render.debugReflections({
        ...(a['ssr'] !== undefined ? { ssr: a['ssr'] as boolean | null } : {}),
        ...(a['cards'] !== undefined ? { cards: a['cards'] as boolean | null } : {}),
        ...(typeof a['focusRadius'] === 'number' ? { focusRadius: a['focusRadius'] } : {}),
      });
      const cards = this.built ? cardsOf(this.built.root) : null;
      // P7-202: the region's puddle films with a planar reflection child and without, and the last live switch's result.
      const puddles = this.built ? { ...puddleStats(this.built.root), lastSwitch: this.lastPuddleSwitch } : null;
      return { ...info, cards: cards ? cards.stats() : null, puddles };
    }
    if (cmd === 'roughness' && this.built) {
      // P2B-008 debug A/B: packed roughness patch on or off for every material of the region (`{on}`), else the status.
      return setPackedRoughnessOn(this.built.root, typeof a['on'] === 'boolean' ? a['on'] : null);
    }
    if (cmd === 'bake' && this.built) {
      const built = this.built;
      if (a['op'] === 'compute') {
        const variant = this.currentVariant();
        const practicalScale = this.render.look.lighting.practicals;
        return import('../render/bakeTrace').then(async (m) => {
          const lights = m.regionTraceLights(built.root, built.practicals, practicalScale);
          const out = await m.computeBake(built.root, lights, { region: built.id, time: bakeSlot(variant) }, () => new Promise<void>((r) => setTimeout(r, 0)), built.bakeLook ?? {});
          const bytes = encodeBake(out.header, out.splits, out.rgba);
          let s = '';
          for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return { header: out.header, stats: out.stats, hookHash: bakeStatus(built.root)?.hash ?? null, data: btoa(s) };
        });
      }
      if (a['op'] === 'remove') return removeBake(built.root);
      if (a['op'] === 'shader') return setBakeShader(built.root, a['on'] !== false, String(a['match'] ?? ''));
      if (a['op'] === 'reapply') {
        // P7-145: `atlas: false` reapplies with every target on split geometry (the atlas A/B; `true` puts it back).
        if (typeof a['atlas'] === 'boolean') setBakeAtlasOn(a['atlas']);
        return reapplyBake(built.root).then((st) => st?.state ?? null);
      }
      if (a['op'] === 'swap') return swapBakeGeometry(built.root, String(a['match'] ?? ''), a['original'] !== false);
      if (a['op'] === 'meshes') return bakeMeshStats(built.root, this.world?.camera ?? null);
      if (a['op'] === 'sample' && Array.isArray(a['at'])) return sampleBake(built.root, a['at'] as [number, number, number], Number(a['r'] ?? 0.2), Number(a['max'] ?? 24));
      if (typeof a['on'] === 'boolean') setBakeAmount(built.root, a['on'] ? 1 : 0);
      if (a['look'] && typeof a['look'] === 'object') setBakeLook(built.root, a['look'] as Record<string, number>, bakeStatus(built.root)?.bounceMax ?? 0);
      const st = bakeStatus(built.root);
      if (!st) return null;
      const { uniforms, restore, ...rest } = st;
      return { ...rest, amount: uniforms ? uniforms.bakeAmt.value : 0, ab: !!restore };
    }
    // P2B-007 light probes: what the hook found (state, hashes, grid), the per frame CPU cost (`usMean`, `usMax`, actors;
    // `{reset: true}` starts a new window), the player's smoothed sample and the fill. `{on}` pins them on or off on this
    // page (null: quality and grid decide again); `{shader}` leaves the term out of the actors' programs (GPU A/B only, they
    // recompile); `{at: [x, y, z]}` reads the raw grid there; `{op: 'compute'}` traces a new
    // probe grid of the current build (the bake tool, `harness/bin/bakelight.mjs`).
    if (cmd === 'probes' && this.built) {
      const built = this.built;
      if (a['op'] === 'compute') {
        const variant = this.currentVariant();
        const practicalScale = this.render.look.lighting.practicals;
        return import('../render/bakeTrace').then(async (m) => {
          const lights = m.regionTraceLights(built.root, built.practicals, practicalScale);
          const out = await m.computeProbes(built.root, built, lights, { region: built.id, time: bakeSlot(variant) }, () => new Promise<void>((r) => setTimeout(r, 0)));
          const bytes = encodeProbes(out.header, out.bytes);
          let s = '';
          for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return { header: out.header, stats: out.stats, hookHash: probeStatus(built.root)?.hash ?? null, data: btoa(s) };
        });
      }
      if (typeof a['on'] === 'boolean' || a['on'] === null) this.probes.pinned = a['on'] as boolean | null;
      if (typeof a['shader'] === 'boolean') setProbeShader(a['shader']);
      const st = probeStatus(built.root);
      const r3 = (v: number): number => Math.round(v * 1000) / 1000;
      const sampleOut = (x: { faces: Float32Array; direct: Float32Array }): Record<string, number[]> => ({ ao: [0, 1, 2, 3, 4, 5].map((k) => r3(x.faces[k * 4 + 3] ?? 1)), bounce: [0, 1, 2, 3, 4, 5].map((k) => [0, 1, 2].map((c) => r3(x.faces[k * 4 + c] ?? 0))).flat(), direct: Array.from(x.direct, r3) });
      if (Array.isArray(a['at'])) {
        const g = st?.grid;
        if (!g) return null;
        const [x, y, z] = a['at'] as number[];
        return sampleOut(sampleProbeGrid(g, Number(x), Number(y), Number(z), probeSample()));
      }
      const ps = this.probes.playerSample;
      const fill = this.render.rigInfo();
      const { grid: _grid, ...rest } = st ?? { region: built.id, time: this.currentVariant().time, state: 'none' as const };
      return { ...rest, ...(st?.grid ? { ref: r3(st.grid.ref), refColor: st.grid.refColor.map(r3) } : {}), pinned: this.probes.pinned, cpu: this.probes.stats(a['reset'] === true), player: ps ? sampleOut(ps) : null, fill };
    }
    // Debug only (P2B-004 lighting spike, off unless called): AO, vertex bake and probe options, measured by
    // harness/bin/lightspike.mjs. Loaded on demand, so normal play never fetches it.
    if (cmd === 'lightSpike' && this.world && this.built) {
      const world = this.world;
      const built = this.built;
      return import('../render/lightSpike').then((m) =>
        m.lightSpike({ renderer: this.render.renderer, scene: world.scene, camera: world.camera, root: built.root, rat: this.player?.model.mesh ?? null, post: this.render.debugPostStack(), region: built.id }, a),
      );
    }
    if (cmd === 'drawToggle' && this.world) {
      // Debug (P2B-003): hide draws whose drawStats label matches `match` (visible false) or show them again (visible true).
      return toggleDraws(this.world.scene, String(a['match'] ?? '^$'), a['visible'] === true);
    }
    // Debug (P2B-003): the planar reflection scissor on or off (A/B), and what the last reflection drew.
    if (cmd === 'reflectScissor') {
      if (typeof a['on'] === 'boolean') scissorReflections(a['on']);
      return { ...reflectStats };
    }
    // Debug (P2B-003): the planar reflection target scale (`{k}`, 1 lifts it), as the den hub sets.
    if (cmd === 'reflectScale') {
      this.debugReflectOff?.();
      this.debugReflectOff = Number(a['k'] ?? 1) < 1 ? scaleReflections(Number(a['k'])) : null;
      return reflectionEdge(1000) / 1000;
    }
    // Debug (P2B-003): a render scale for one preset (`{level, k}`; k 1 lifts it), as the den hub sets for High.
    if (cmd === 'renderScale') {
      const level = String(a['level'] ?? 'high');
      if (!isQualityLevel(level)) return null;
      this.debugScaleOff?.();
      this.debugScaleOff = Number(a['k'] ?? 1) < 1 ? scaleRender(level, Number(a['k'])) : null;
      return renderScaleFor(level);
    }
    // Debug (P2B-023): the cutscene shot's render lifts and key light (`{off}` A/B on one frame).
    if (cmd === 'cutsceneLook') return this.debugCutsceneLook(a['off']);
    if (cmd === 'cutsceneKey') return this.debugCutsceneKey(a);
    // Debug (P2B-005): the screen space AO: `{on}` pins it on or off (null: the look decides again); returns what is built.
    // Debug (P2B-019 look passes): the region's render only look numbers (`{look: {envScale, hemiGround, fogColor, fogScale,
    // bloomScale, fillScale, vignette}, aoScale, exposureBoost}` laid over the build's), then what is in force.
    if (cmd === 'regionLook') return this.render.debugRegionLook({ ...(a['look'] && typeof a['look'] === 'object' ? { look: a['look'] as RegionLook } : {}), ...(typeof a['aoScale'] === 'number' ? { aoScale: a['aoScale'] } : {}), ...(typeof a['exposureBoost'] === 'number' ? { exposureBoost: a['exposureBoost'] } : {}) });
    if (cmd === 'ao') return this.render.debugAo(typeof a['on'] === 'boolean' ? a['on'] : a['on'] === null ? null : undefined);
    // Debug (P2B-003): pins the see-through dither's discard programs on or off (`on` null: the fade drives them again).
    if (cmd === 'ditherVariant') return pinDitherVariant(typeof a['on'] === 'boolean' ? a['on'] : null);
    // Debug (P4-023): the frame's non finite pixels and what is under them (a black block's source: one NaN pixel blooms).
    if (cmd === 'nanPixels' && this.world) return findNanPixels(this.render.renderer, this.world.scene, this.world.camera);
    // Debug (P7-344): what a ray through each screen point passes (`{points: [[x, y]]}`, CSS px), nearest first.
    if (cmd === 'pickAt' && this.world && Array.isArray(a['points'])) return pickAt(this.render.renderer, this.world.scene, this.world.camera, a['points'] as Array<[number, number]>);
    if (cmd === 'lightToggle' && this.world) return toggleLights(this.world.scene, typeof a['match'] === 'string' ? a['match'] : null, a['visible'] === true);
    if (cmd === 'drawnTop') {
      // Read only (P2-114): the highest drawn opaque surface of the region (the rat and see-through films excluded) under
      // `n` points on a ring of radius `r` round (x, z), cast down from `from` m. Soft props without colliders (a nest rim).
      return this.drawnTop(Number(a['x'] ?? 0), Number(a['z'] ?? 0), Number(a['r'] ?? 0), Math.max(1, Math.min(256, Number(a['n'] ?? 32))), Number(a['from'] ?? 0.4));
    }
    if (cmd === 'cameraInfo') return this.cameraInfo();
    if (cmd === 'cameraArmHit' && this.player && this.world && this.physics) {
      // Debug (P7-167): what the arm meets: a sphere (`radius`, default the arm probe's 4 cm) swept from the pivot toward the
      // camera for `len` (default the arm's wanted length). Names the collider (centre, shape, tag) or null when clear.
      const pv = this.player.rig.pivotPoint;
      const c = this.world.camera.position;
      const d = { x: c.x - pv.x, y: c.y - pv.y, z: c.z - pv.z };
      const L = Math.hypot(d.x, d.y, d.z);
      if (L < 1e-4) return null;
      const len = typeof a['len'] === 'number' ? a['len'] : Math.max(L, this.player.rig.last.desired);
      const r = typeof a['radius'] === 'number' ? a['radius'] : 0.04;
      return this.physics.castSphereInfo({ x: pv.x, y: pv.y, z: pv.z }, { x: d.x / L, y: d.y / L, z: d.z / L }, len, r);
    }
    // P4-055 read only (autopilot whitelist, shot timing only): the hide peek camera has reached its spot.
    if (cmd === 'peekSettled') return { settled: this.player?.rig.peekSettled ?? true };
    // P4-055 debug, read only: every camera spot the hide peek judges now, best first.
    if (cmd === 'peekTrace' && this.player) {
      const f = this.player.snapshot().pos;
      return this.player.rig.peekTrace({ x: f[0], y: f[1], z: f[2] }, a['all'] === true);
    }
    if (cmd === 'ratScreen') return this.ratScreen();
    // P4-075 read only: the screen box of the threat the hide peek frames (verify's as played hide check), or null.
    if (cmd === 'peekThreatScreen') return this.peekThreatScreen();
    // P4-075 debug: the hide peek's last decisions (solve, adopt, cut) on the hide's clock.
    if (cmd === 'peekLog') return [...(this.player?.rig.peekLog ?? [])];
    // P5-060 debug (negative control): {on: true} turns the camera's low rim lift (CAMERA.rim) off (raft_edge_cam must then fail).
    if (cmd === 'rimLiftOff') {
      rimDebug.off = a['on'] === true;
      return { on: rimDebug.off };
    }
    // P6-054 debug (negative control): {on: true} the pole swing never cuts (m44_stand_pole must then fail).
    if (cmd === 'poleCutOff') {
      poleCamDebug.noCut = a['on'] === true;
      return { on: poleCamDebug.noCut };
    }
    // P7-294 debug (negative control): {on: true} a counting man's scan reads the old way (no stir, sweep, look cone, cues, nudge).
    if (cmd === 'scanOld') {
      watchScanDebug.old = a['on'] === true;
      return { on: watchScanDebug.old };
    }
    // P7-231 debug (negative control): {on: true} the old wall rules (top down lift, overlook yaw stop, swing back after a
    // look) come back (camera_corner_turn must then fail).
    if (cmd === 'cameraWallOld') {
      wallCamDebug.old = a['on'] === true;
      return { on: wallCamDebug.old };
    }
    // P7-271 debug (negative control): {on: true} no tip out over a rat in a corner (CAMERA.tipOut; camera_corner_turn's view
    // pitch check must then fail).
    if (cmd === 'cameraTipOff') {
      tipOutDebug.off = a['on'] === true;
      return { on: tipOutDebug.off };
    }
    // P6-054 debug (negative control): {on: true} no line rat is hidden at the lens (prisoner_lens_hide must then fail).
    if (cmd === 'lensHideOff') {
      lensHideDebug.off = a['on'] === true;
      return { on: lensHideDebug.off };
    }
    // P4-075 debug (negative control): {on: true} makes the hide peek ignore the HUD (camera_tight must then fail).
    if (cmd === 'peekHudOff') {
      peekDebug.hudOff = a['on'] === true;
      return { on: peekDebug.hudOff };
    }
    // P5-021 debug (negative control): {on: true} makes the hide peek frame no threat (m35_keypad's officer check must then fail).
    if (cmd === 'peekThreatOff') {
      peekDebug.threatOff = a['on'] === true;
      return { on: peekDebug.threatOff };
    }
    // P6-003 debug: the idle's state; {wet: 0..1} sets the coat (as if he had swum or stood in the rain).
    // {nearMiss: true} sends the event a guard giving up sends (Haru's reaction bark, scenario haru_bark_face).
    if (cmd === 'ratIdle' && this.player) {
      if (a['nearMiss'] === true) this.game.bus.emit('ai:state', { id: 'debug', from: 'investigate', to: 'return', reason: 'searched' });
      return this.player.idleDebug(typeof a['wet'] === 'number' ? a['wet'] : undefined);
    }
    if (cmd === 'ratDrawn' && this.player && this.world) {
      // Read only (P2-114 attempt 2): the drawn rat's screen box (posed fur and eye vertices, the tail excluded) for the
      // live camera, in CSS pixels, plus `frac`, its height as a share of the frame height.
      const W = this.render.renderer.domElement.clientWidth || window.innerWidth;
      const H = this.render.renderer.domElement.clientHeight || window.innerHeight;
      const r = this.player.model.drawnScreen(this.world.camera, W, H);
      // P2-105: where the tail tip is on screen (CSS px), for the jump headroom checks.
      const tip = new THREE.Vector3(...this.player.model.poseBounds().tailTip).project(this.world.camera);
      return { ...r, frac: +((r.y1 - r.y0) / H).toFixed(4), tail: [+((tip.x * 0.5 + 0.5) * W).toFixed(1), +((-tip.y * 0.5 + 0.5) * H).toFixed(1)] };
    }
    if (cmd === 'ratNear' && this.player && this.world) {
      // Read only (P2-076 attempt 3): how far the live lens is from the nearest drawn body and tail vertex (m), plus the
      // drawn box's share of the frame height, for the tube near lens checks.
      const n = this.player.model.nearestDrawn(this.world.camera.getWorldPosition(new THREE.Vector3()));
      return { body: +n.body.toFixed(4), tail: +n.tail.toFixed(4) };
    }
    if (cmd === 'ratBox') return this.ratBodyScreen() ?? null;
    // Read only (P5-010, framing checks): world points projected with the live camera, in CSS px: `front` when the point is
    // ahead of the lens, `on` when it is inside the frame too, `dist` its distance from the lens (m).
    if (cmd === 'screenOf' && Array.isArray(a['points']) && this.world) {
      const cam = this.world.camera;
      const W = this.render.renderer.domElement.clientWidth || window.innerWidth;
      const H = this.render.renderer.domElement.clientHeight || window.innerHeight;
      cam.updateMatrixWorld();
      const lens = cam.getWorldPosition(new THREE.Vector3());
      const v = new THREE.Vector3();
      const pts = (a['points'] as unknown[]).map((p) => {
        const q = Array.isArray(p) ? (p as number[]).map(Number) : [0, 0, 0];
        v.set(q[0] ?? 0, q[1] ?? 0, q[2] ?? 0);
        const dist = v.distanceTo(lens);
        v.project(cam);
        const x = (v.x * 0.5 + 0.5) * W;
        const y = (-v.y * 0.5 + 0.5) * H;
        const front = v.z > -1 && v.z < 1;
        return { x: +x.toFixed(1), y: +y.toFixed(1), front, on: front && x >= 0 && x <= W && y >= 0 && y <= H, dist: +dist.toFixed(3) };
      });
      return { w: W, h: H, lens: [+lens.x.toFixed(3), +lens.y.toFixed(3), +lens.z.toFixed(3)], pts };
    }
    // Read only (P4-084 attempt 2): the still shot check of a pose {pos, target, fov} (true blocked, else the foreground share).
    if (cmd === 'stillShotBlocked' && Array.isArray(a['pos']) && Array.isArray(a['target'])) {
      const pose = { pos: a['pos'] as Vec3Tuple, target: a['target'] as Vec3Tuple, fov: typeof a['fov'] === 'number' ? (a['fov'] as number) : 50 };
      return this.stillShotBlocked(pose, this.world?.camera.aspect || 16 / 9, typeof a['floorY'] === 'number' ? (a['floorY'] as number) : pose.target[1] - 0.05, true);
    }
    if (cmd === 'ratRay') return this.ratRay();
    // Read only (P2-150): the nose stop (hold back and target, m) and how deep the drawn snout is in a wall (m).
    if (cmd === 'noseStop') return this.player?.noseStop() ?? null;
    // Read only (P2-061): the balance line the rat is on, where along it, its speed, lean and the tail's side angle.
    if (cmd === 'balanceInfo') return this.player?.balanceInfo() ?? null;
    // Read only (P2-064): the slide ridden (speed along it, lean, time on it), the launches and each launcher's flip.
    if (cmd === 'slide') return { ...(this.player?.slideInfo() ?? {}), launchers: this.launcherView?.info(this.game.loop.simTime) ?? [] };
    if (cmd === 'swing') {
      // P2-063: read the swing (the cord held, angle and arc in degrees, grip, plane heading) and the drawn cords; with
      // `cord` it is a stage (setup, like a respawn): the rat hangs on that cord at `theta` (deg), `omega` (rad/s), grip
      // `d` (m), plane heading `yaw` (rad).
      if (typeof a['cord'] === 'string' && this.player) {
        const c = this.liveSwingCords.find((x) => x.id === a['cord']);
        if (!c) return { ok: false, error: `no swing cord ${String(a['cord'])}` };
        const num = (k: string): number | undefined => (typeof a[k] === 'number' ? (a[k] as number) : undefined);
        const th = num('theta');
        const d = num('d');
        const w = num('omega');
        const y = num('yaw');
        this.player.hangOnCord(c, { ...(th !== undefined ? { theta: (th * Math.PI) / 180 } : {}), ...(d !== undefined ? { d } : {}), ...(w !== undefined ? { omega: w } : {}), ...(y !== undefined ? { yaw: y } : {}) });
      }
      return { ok: true, swing: this.player?.swingInfo() ?? null, cords: this.cordView?.info() ?? [] };
    }
    if (cmd === 'gadget') {
      // P3-017: read the Thread-Line state (the gadget in the slot, what it aims at, the line in flight or held, the zip
      // slide). With `owned` (ids) and or `equipped` (an id or null) it is a stage (setup, never whitelisted for the
      // autopilot): the save's gadgets are set, and the slot follows.
      // P5-012: `upgrades` ({id: level}) stages built upgrades too (the shield's Wider parry window).
      if (this.saveStore && (Array.isArray(a['owned']) || 'equipped' in a || (a['upgrades'] && typeof a['upgrades'] === 'object'))) {
        this.saveStore.update((d) => {
          if (Array.isArray(a['owned'])) d.gadgets.owned = (a['owned'] as unknown[]).map(String);
          if ('equipped' in a) d.gadgets.equipped = typeof a['equipped'] === 'string' ? a['equipped'] : null;
          if (a['upgrades'] && typeof a['upgrades'] === 'object') d.gadgets.upgrades = { ...d.gadgets.upgrades, ...(a['upgrades'] as Record<string, number>) };
        });
        this.applyGadget();
      }
      const g = this.saveStore?.get().gadgets ?? null;
      return { ok: true, save: g ? { owned: g.owned, equipped: g.equipped, upgrades: { ...g.upgrades } } : null, ...(this.player?.gadgetInfo() ?? {}), shield: this.player?.shieldInfo() ?? null };
    }
    if (cmd === 'magnet') {
      // P5-016 (read): the magnet charm on the player (range, aim, the pull in flight, the charm) and the region's pullables
      // (where each lies now, free or not). `{reset: true}` is a setup (never whitelisted for the autopilot): a pull under way
      // is dropped, a pulled item taken out of the mouth, and every pullable put back on its spot.
      const list = this.built?.pullables ?? [];
      if (a['reset'] === true && this.player && this.props) {
        this.player.cancelPull();
        const held = this.player.carriedId();
        if (held && list.some((p) => p.id === held)) this.player.debugCarry(null);
        for (const p of list) this.props.restore(p.id);
      }
      const r = (x: number): number => Math.round(x * 1000) / 1000;
      const items = list.map((p) => {
        const prop = this.props?.get(p.id);
        const t = prop?.body.translation();
        return { id: p.id, kind: p.kind, free: !!prop && !prop.carried && !prop.delivered, at: t ? [r(t.x), r(t.y), r(t.z)] : null, grille: p.grille ?? null, drop: p.drop ?? null };
      });
      return { ...(this.player?.magnetInfo() ?? {}), carrying: this.player?.carriedId() ?? null, pullables: items };
    }
    // P6-071 negative control (shiro_cam `shiroCamFadeOff=1`): no subject cone, so a blocker of Shiro stays drawn.
    if (cmd === 'subjectFade') {
      this.subjectFadeOff = a['on'] === false;
      if (this.subjectFadeOff) clearSubjectOccluder();
      return { on: !this.subjectFadeOff };
    }
    if (cmd === 'cameraSees' && Array.isArray(a['point'])) return this.cameraSees(a['point'] as [number, number, number], a['faded'] === true);
    if (cmd === 'playerLoadout') {
      // P4-010 (read only): who the player is and what is on him: the rat variant, the locked loadout of a flashback (young
      // Tetsu), the cosmetic worn in each slot and the gadget in his slot, beside the save's own loadout (never changed).
      const p = this.player;
      const sv = this.saveStore?.get() ?? null;
      const worn = Object.fromEntries(SOCKET_NAMES.map((s) => [s, p?.model.cosmeticIn(s) ? (this.appliedCosmetics[s] ?? 'other') : null]));
      return { variant: p?.model.params.id ?? null, locked: this.loadoutLocked, worn, gadget: p?.equippedGadget ?? null, save: sv ? { equipped: { ...sv.cosmetics.equipped }, gadget: sv.gadgets.equipped } : null };
    }
    if (cmd === 'playerCosmetics' && this.player) {
      const ids = (a['ids'] ?? {}) as Partial<Record<SocketName, CosmeticId | null>>;
      for (const [slot, id] of Object.entries(ids) as Array<[SocketName, CosmeticId | null]>) {
        this.player.model.setCosmetic(slot, id ? COSMETIC_MAKERS[id]() : null);
      }
      return { ok: true };
    }
    return undefined;
  }

  /**
   * P2-115: the HUD draws the noise ring through this (null hides it). P2-131: the ring lies on the floor under the rat (a
   * ray down from the feet), fading as the rat rises over it, so it never floats in the air under a jump.
   */
  setNoiseRing(s: NoiseRingState | null): void {
    if (!s || !this.noiseFx) {
      this.noiseFx?.set(s);
      return;
    }
    const y = s.pos[1];
    let x = s.pos[0];
    let z = s.pos[2];
    // P2-150: under the drawn body, which the nose stop may hold back from the feet point at a wall.
    const drawn = this.player?.object.position;
    if (drawn && Math.hypot(drawn.x - x, drawn.z - z) < 0.2) {
      x = drawn.x;
      z = drawn.z;
    }
    // P2-061: on a balance line the ring is on the floor under the line (like a jump: it fades with the height over it),
    // never on the wire itself: the ray starts under the line.
    const under = this.player?.mode === 'balance' ? 2 * (this.player.lineRadius() ?? 0) + 0.004 : -0.02;
    const hit = this.physics?.raycastWorld({ x, y: y - under, z }, { x: 0, y: -1, z: 0 }, RING_FLOOR_RAY + 0.02, false) ?? null;
    // P4-012: a swimming rat's ring lies on the water's surface over it, not on the floor under the water.
    const swimSurface = this.player?.mode === 'swim' ? (this.player.snapshot().swim?.surface ?? null) : null;
    const floor = swimSurface !== null ? { y: swimSurface + 0.002, fade: 1 } : ringOnFloor(y, hit ? hit.point.y : this.physics ? null : y);
    // P2-076 attempt 2: in a tube (a connector's pipe) only on the floor strip.
    const strip = this.built?.tubeAt?.([x, y, z]) ?? null;
    // P3-008: inside a zone that masks now the ring draws the masked radius in its own tint.
    const masked = this.noiseWindows ? maskingAt(this.noiseWindows.zonesNow(), [x, y, z]) : 1;
    // P7-207: while a crow's dive shadow is on the roof the teal noise ring fades out, so the shadow and its ring read alone.
    const duckWant = this.crows?.anyDiving() ? 0 : 1;
    this.noiseDuck += (duckWant - this.noiseDuck) * (duckWant < this.noiseDuck ? 0.25 : 0.08);
    if (Math.abs(this.noiseDuck - duckWant) < 0.01) this.noiseDuck = duckWant;
    const duck = this.noiseDuck;
    this.noiseFx.set({ ...s, pos: [x, floor.y, z], opacity: s.opacity * floor.fade * duck, pulse: floor.fade > 0 && duck > 0.5 ? s.pulse : null, strip, masked: masked < 0.999 ? masked : null });
  }
  /** P7-207: 0..1, the noise ring's strength under crow dives (eased per HUD frame). */
  private noiseDuck = 1;

  /**
   * P4-057: the HUD draws the objective's ground ring through this (null hides it). The ring lies on the floor under the spot
   * (a ray down from just over it, cached while the spot stays put); a spot with no floor close under it (a hook in the air)
   * gets no ring, only the marker.
   */
  setGoalRing(s: GoalRingState | null): void {
    const fx = this.goalFx;
    if (!fx) return;
    if (!s) {
      fx.set(null, 0);
      return;
    }
    const key = `${s.pos[0].toFixed(2)},${s.pos[1].toFixed(2)},${s.pos[2].toFixed(2)}`;
    if (this.goalFloor?.key !== key) {
      const hit = this.physics?.raycastWorld({ x: s.pos[0], y: s.pos[1] + 0.3, z: s.pos[2] }, { x: 0, y: -1, z: 0 }, 0.3 + GOAL_RING_DROP + 0.02, false) ?? null;
      this.goalFloor = { key, y: goalRingFloor(s.pos[1], hit ? hit.point.y : this.physics ? null : s.pos[1]) };
    }
    const floorY = this.goalFloor.y;
    fx.set(floorY === null ? null : { ...s, floorY }, performance.now() / 1000);
  }

  /**
   * P4-067: the fight's target ring under the rat the soft lock picked (null hides it). It lies on the floor at the rat's feet
   * (they walk on the floor the nav grid gives them), depth tested like the goal ring.
   */
  setTargetRing(s: GoalRingState | null): void {
    const fx = this.targetFx;
    if (!fx) return;
    fx.set(s ? { ...s, floorY: s.pos[1] } : null, performance.now() / 1000);
  }

  /**
   * P4-082: the telegraph ring round the nearest rival in its red flash at least `RIVAL_FEEL.far.from` m from Haru (up close
   * the coat's flash reads; far off the rat is small): upright round its body, facing the camera, it closes in from
   * `TELEGRAPH_RING_LOOK.max` to `min` as the strike comes. Hidden otherwise.
   */
  private drawTelegraphRing(feet: Vec3Tuple | null, camera: THREE.Camera | null): void {
    const fx = this.teleFx;
    if (!fx) return;
    let best: { pos: Vec3Tuple; u: number; d: number } | null = null;
    if (feet && camera && this.rivals) {
      for (const r of this.rivals.rats) {
        if (!r.flashing()) continue;
        const q = r.feet;
        const d = Math.hypot(q[0] - feet[0], q[2] - feet[2]);
        if (d < RIVAL_FEEL.far.from || (best && best.d <= d)) continue;
        best = { pos: q, u: Math.max(0, Math.min(1, (r.brain.strikeIn ?? 0) / RIVAL_FEEL.lead)), d };
      }
    }
    const L = TELEGRAPH_RING_LOOK;
    // Upright round the rat's body, facing the camera: a floor ring 4 m off is edge on from a rat's eye height.
    // Smaller nearer Haru (the rat is bigger on screen there): 0.6 of the size at 1.2 m, all of it from 4 m.
    const k = best ? 0.6 + 0.4 * Math.min(1, (best.d - RIVAL_FEEL.far.from) / (RIVAL_FEEL.far.to - RIVAL_FEEL.far.from)) : 1;
    fx.set(best ? { pos: best.pos, radius: (TELEGRAPH_RING_FROM + (L.max - TELEGRAPH_RING_FROM) * best.u) * k, floorY: best.pos[1] + TELEGRAPH_RING_RISE } : null, performance.now() / 1000);
    if (best && camera) fx.faceCamera(camera.quaternion);
  }

  /** P4-082: what the telegraph ring shows now (debug). */
  teleRingInfo(): GoalRingFx['last'] | null {
    return this.teleFx ? { ...this.teleFx.last } : null;
  }

  /** P4-067: what the target ring shows now (debug and the HUD's describe). */
  targetRingInfo(): GoalRingFx['last'] | null {
    return this.targetFx ? { ...this.targetFx.last } : null;
  }

  /**
   * P4-067: the HUD's fight layer (`ui/hud/fightState.ts`): the fight on, the soft lock's rat, the rivals fighting Haru within
   * `FIGHT_HUD.show` m, the counter window, a lunge's stamina. Null with no player or no rival fighting him.
   */
  fightHud(): FightHud | null {
    const p = this.player;
    const sys = this.rivals;
    const boss = this.boss?.gonzo ?? null;
    // P6-031: Shiro's phases 1 and 2 put the strip up with their hint; phase 3 has the tail hold's card.
    const sb = this.boss?.shiroBrain;
    const shiroOn = sb?.active === true && sb.phase < 3;
    if (!p || (!sys && !boss && !shiroOn)) return null;
    const snap = p.snapshot();
    const feet = snap.pos;
    const flat = (a: Vec3Tuple): number => Math.hypot(a[0] - feet[0], a[2] - feet[2]);
    const c = p.combatInfo();
    const lock = p.lockInfo();
    const foes: FightFoe[] = [];
    let near = false;
    // P5-025: Gonzo fighting Haru puts the strip up (his health is the boss bar, not pips).
    const bossNear = (!!boss && boss.engaged()) || shiroOn;
    if (bossNear) near = true;
    for (const r of sys?.rats ?? []) {
      if (!r.engaged()) continue;
      const pos = r.feet;
      const d = flat(pos);
      if (d > FIGHT_HUD.show) continue;
      if (d <= FIGHT_HUD.near) near = true;
      const b = r.brain;
      foes.push({ id: r.id, pos, health: b.health, max: b.maxHealth, stunned: r.stunned(), windup: r.flashing() ? (b.attack ?? 'bite') : null, locked: lock?.id === r.id, ...(r.sinceBlock < FIGHT_HUD.blocked ? { blocked: true } : {}) });
    }
    if (foes.length === 0 && this.fightIds.size === 0 && !bossNear) return null;
    const on = this.fightIds.size > 0 || near;
    const ratLock = lock && (foes.some((f) => f.id === lock.id) || (bossNear && boss?.id === lock.id)) ? lock : null;
    const sh = p.shieldInfo();
    // P5-095: in Gonzo's fight the guard row is his hint (he has no guard).
    const hint = bossNear ? (this.boss?.hint() ?? null) : null;
    const rows = shiroOn ? (this.boss?.stripRows() ?? null) : null;
    return { on, lock: ratLock, foes, counter: c.counter, lungeReady: (snap.stamina ?? 1) >= MOVE.combat.lunge.stamina - 1e-6, chain: c.chain, shield: sh.equipped, guard: sh.up, ...(hint ? { hint } : {}), ...(rows ? { rows } : {}) };
  }

  /** P4-057: what the goal ring shows now (debug and the HUD's describe). */
  goalRingInfo(): GoalRingFx['last'] | null {
    return this.goalFx ? { ...this.goalFx.last } : null;
  }

  /** What the floor noise ring shows now (debug and the HUD's describe). */
  noiseRingInfo(): NoiseRingFx['last'] | null {
    return this.noiseFx ? { ...this.noiseFx.last } : null;
  }

  /**
   * P2-115: the rat's screen box in CSS px for the live camera, from points of its skinned body (tail excluded), with the
   * canvas size. The HUD keeps every element off it; verify checks it on every shot. Null without a player or a camera.
   */
  ratBodyScreen(): (RatScreenRect & { w: number; h: number }) | null {
    const p = this.player;
    const w = this.world;
    if (!p || !w || !this.ratBox) return null;
    if (!p.object.visible || p.model.fadeValue < 0.05) return null;
    const W = this.render.renderer.domElement.clientWidth || window.innerWidth;
    const H = this.render.renderer.domElement.clientHeight || window.innerHeight;
    this.ratBox.refresh(p.object);
    w.camera.updateMatrixWorld();
    const r = this.ratBox.screenRect(w.camera, W, H);
    return r ? { ...r, w: W, h: H } : null;
  }

  /**
   * Debug: the rat's screen rectangle in CSS pixels of the canvas (its oriented body box, 9 cm wide, 12 cm tall with
   * ears, 26 cm with the tail, projected with the live camera), plus the canvas size. `visible` is false when any
   * corner is behind the camera. The subtitle overlap check in the verify harness reads it.
   */
  ratScreen(): { x0: number; y0: number; x1: number; y1: number; w: number; h: number; visible: boolean } | undefined {
    const p = this.player;
    const w = this.world;
    if (!p || !w) return undefined;
    return this.projectRat(w.camera, [p.object.position.x, p.object.position.y, p.object.position.z], p.object.rotation.y);
  }

  /**
   * P4-075 (read only): the threat the hide peek frames (`cameraInfo.peek.target`, a human or a hunting cat) as a screen box:
   * an upright box round his feet (`PEEK.personR` wide and `personH` tall; a cat `PEEK.catR`, `catH`), projected with the
   * live camera; `inFrame` when all of it is on screen; `seen` how many of the heights the peek frames on him the camera sees
   * (drawn meshes in front of a point hide it); `near` his distance from the rat (m; within `PEEK.promptNear` the Leave prompt
   * over the rat is no HUD to keep off him). Null when the peek frames no threat.
   */
  peekThreatScreen(): { box: [number, number, number, number]; w: number; h: number; inFrame: boolean; seen: number; of: number; kind: string; near: number } | null {
    const p = this.player;
    const w = this.world;
    const t = p?.rig.peekInfo.target;
    if (!p || !w || !t || t.kind !== 'threat') return null;
    const cat = Math.max(...t.heights) < 0.5;
    const r = cat ? PEEK.catR : PEEK.personR;
    const top = cat ? PEEK.catH : PEEK.personH;
    const cam = w.camera;
    cam.updateMatrixWorld();
    const W = this.render.renderer.domElement.clientWidth || window.innerWidth;
    const H = this.render.renderer.domElement.clientHeight || window.innerHeight;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let front = true;
    const v = new THREE.Vector3();
    for (const dx of [-r, r])
      for (const dz of [-r, r])
        for (const dy of [0, top]) {
          v.set(t.x + dx, t.y + dy, t.z + dz).project(cam);
          if (v.z > 1 || v.z < -1) front = false;
          x0 = Math.min(x0, (v.x * 0.5 + 0.5) * W);
          x1 = Math.max(x1, (v.x * 0.5 + 0.5) * W);
          y0 = Math.min(y0, (-v.y * 0.5 + 0.5) * H);
          y1 = Math.max(y1, (-v.y * 0.5 + 0.5) * H);
        }
    let seen = 0;
    for (const hgt of t.heights) {
      const at = new THREE.Vector3(t.x, t.y + hgt, t.z);
      const n = at.clone().project(cam);
      const ray = this.cameraRay(at);
      if (n.z < 1 && Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1 && ray && !ray.blocked) seen++;
    }
    const box: [number, number, number, number] = [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)];
    const f = p.snapshot().pos;
    const near = Number(Math.hypot(t.x - f[0], t.z - f[2]).toFixed(3));
    return { box, w: W, h: H, inFrame: front && x0 >= 0 && y0 >= 0 && x1 <= W && y1 <= H, seen, of: t.heights.length, kind: cat ? 'cat' : 'human', near };
  }

  /**
   * The rat's screen rectangle for the camera of the last fixed step and the rat where that step left it (the movement
   * probe's framing, P2-059): the same at any frame rate, unlike the live camera between render frames.
   */
  private ratScreenAt(pos: THREE.Vector3, q: THREE.Quaternion, fov: number, feet: Vec3Tuple, yaw: number): ReturnType<RegionRuntime['ratScreen']> {
    const w = this.world;
    if (!w) return undefined;
    const cam = this.probeCam;
    cam.aspect = w.camera.aspect;
    cam.near = w.camera.near;
    cam.far = w.camera.far;
    cam.fov = fov;
    cam.position.copy(pos);
    cam.quaternion.copy(q);
    cam.updateProjectionMatrix();
    return this.projectRat(cam, feet, yaw);
  }

  private readonly probeCam = new THREE.PerspectiveCamera();
  private readonly probeFwd = new THREE.Vector3();

  private projectRat(cam: THREE.PerspectiveCamera, feet: Vec3Tuple, yaw: number): { x0: number; y0: number; x1: number; y1: number; w: number; h: number; visible: boolean } {
    cam.updateMatrixWorld();
    const W = this.render.renderer.domElement.clientWidth || window.innerWidth;
    const H = this.render.renderer.domElement.clientHeight || window.innerHeight;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let visible = true;
    const v = new THREE.Vector3();
    for (const c of ratBoxCorners(feet, yaw)) {
      v.set(...c);
      v.project(cam);
      if (v.z > 1 || v.z < -1) visible = false;
      const sx = (v.x * 0.5 + 0.5) * W;
      const sy = (-v.y * 0.5 + 0.5) * H;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy);
      y1 = Math.max(y1, sy);
    }
    return { x0, y0, x1, y1, w: W, h: H, visible };
  }

  /**
   * Debug: a ray from the camera to the rat's centre (6 cm up, the middle of its 12 cm box) against the drawn meshes of the region (opaque ones; the rat,
   * sprites, particles and see-through decals are skipped). `blocked` is true when something is drawn in front of the
   * rat's centre, which physics colliders cannot tell (a nest rim has none). `by` names the blocking mesh.
   */
  ratRay(): { blocked: boolean; dist: number; hitDist: number | null; by: string | null } | undefined {
    const p = this.player;
    if (!p) return undefined;
    return this.cameraRay(new THREE.Vector3(p.object.position.x, p.object.position.y + 0.06, p.object.position.z));
  }

  /**
   * Debug (P2-056, read only): can the live camera see a world point? `inView` when it projects inside the frame, `blocked`
   * when a drawn opaque mesh lies on the line before it (the rear up check: the floor behind a crate).
   */
  cameraSees(point: [number, number, number], faded = false): { inView: boolean; blocked: boolean; by: string | null; dist: number; through?: string[] } | undefined {
    const w = this.world;
    if (!w) return undefined;
    const t = new THREE.Vector3(...point);
    w.camera.updateMatrixWorld();
    const ndc = t.clone().project(w.camera);
    const inView = ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
    const r = this.cameraRay(t, faded);
    return r ? { inView, blocked: r.blocked, by: r.by, dist: r.dist, ...(faded ? { through: r.through } : {}) } : undefined;
  }

  /** P6-071: this frame's subject line (lines blocked of the core points), for `cameraInfo` and the shiro_cam log. */
  private subjectLine = { n: 0, blocked: 0 };
  /** P6-071 negative control (`region('subjectFade', {on: false})`). */
  private subjectFadeOff = false;

  /**
   * P6-071 per render frame: Shiro's core points (`BossHost.shiroSight`) seen from the real render camera. A world solid or
   * a drawn occluder on the line to any of them (the last 4 cm left out) fades the subject cone in (`updateSubjectOccluder`);
   * outside his fight the cone is off.
   */
  private subjectOccluder(cam: THREE.Vector3, dt: number): void {
    const sight = this.subjectFadeOff ? null : (this.boss?.shiroSight() ?? null);
    const ph = this.physics;
    if (!sight || !ph) {
      if (subjectOccState.on > 0 || subjectOccState.target > 0) clearSubjectOccluder();
      this.subjectLine = { n: 0, blocked: 0 };
      return;
    }
    const drawn = this.player?.drawnOccluders ?? null;
    let blocked = 0;
    const end = new THREE.Vector3();
    for (const q of sight.core) {
      const dx = q[0] - cam.x;
      const dy = q[1] - cam.y;
      const dz = q[2] - cam.z;
      const l = Math.hypot(dx, dy, dz);
      if (l < 0.1) continue;
      const far = l - 0.04;
      const hit = ph.raycastWorld({ x: cam.x, y: cam.y, z: cam.z }, { x: dx / l, y: dy / l, z: dz / l }, far) !== null;
      end.set(cam.x + (dx / l) * far, cam.y + (dy / l) * far, cam.z + (dz / l) * far);
      if (hit || (drawn && drawn.segmentHit(cam, end) !== null)) blocked++;
    }
    this.subjectLine = { n: sight.core.length, blocked };
    const cone = subjectCone(cam, sight.core, sight.feetY);
    updateSubjectOccluder(cam, cone.center, cone.radius, cone.floor, blocked > 0, dt);
  }

  /** Opaque drawn meshes a probe ray may stop on (no sprites, films or hidden things). */
  private static drawnOpaque(h: THREE.Intersection): boolean {
    const o = h.object as THREE.Mesh;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    return o.isMesh === true && o.visible && !!m && m.visible !== false && !m.transparent && m.opacity >= 0.99 && m.depthWrite !== false;
  }

  private drawnTop(x: number, z: number, r: number, n: number, from: number): { top: number; at: [number, number] | null; by: string | null } {
    const root = this.built?.root;
    let top = -Infinity;
    let at: [number, number] | null = null;
    let by: string | null = null;
    if (!root) return { top, at, by };
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const px = x + Math.cos(ang) * r;
      const pz = z + Math.sin(ang) * r;
      ray.set(new THREE.Vector3(px, from, pz), down);
      ray.far = from + 1;
      const hit = ray.intersectObject(root, true).find((h) => RegionRuntime.drawnOpaque(h));
      if (hit && hit.point.y > top) {
        top = hit.point.y;
        at = [+px.toFixed(3), +pz.toFixed(3)];
        by = `${hit.object.name || hit.object.type}/${hit.object.parent?.name ?? ''}`;
      }
    }
    return { top: +top.toFixed(4), at, by };
  }

  /**
   * `faded` (P6-071): a hit on a dithered material where a see-through cone cuts at least `SUBJECT_OCC.seenThrough` of its
   * pixels now (`occluderFadeAt`) is seen through, as the player sees it; `through` names those.
   */
  private cameraRay(target: THREE.Vector3, faded = false): { blocked: boolean; dist: number; hitDist: number | null; by: string | null; through: string[] } | undefined {
    const w = this.world;
    const root = this.built?.root;
    if (!w || !root) return undefined;
    const from = w.camera.position;
    const dir = target.clone().sub(from);
    const dist = dir.length();
    dir.normalize();
    const ray = new THREE.Raycaster(from.clone(), dir, 0, dist);
    // (Sprites in the region need the camera to be hit tested; without it three logs an error per sprite.)
    ray.camera = w.camera;
    const hits = ray.intersectObject(root, true).filter((h) => {
      const o = h.object as THREE.Mesh;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      return o.isMesh === true && o.visible && !!m && m.visible !== false && !m.transparent && m.opacity >= 0.99 && m.depthWrite !== false;
    });
    const name = (h: THREE.Intersection): string => `${h.object.name || h.object.type}/${h.object.parent?.name ?? ''}`;
    const through: string[] = [];
    const seenThrough = (h: THREE.Intersection): boolean => {
      if (!faded) return false;
      const o = h.object as THREE.Mesh;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || !occluderPatched(m) || occluderFadeAt(h.point) < SUBJECT_OCC.seenThrough) return false;
      through.push(name(h));
      return true;
    };
    const first = hits.find((h) => h.distance < dist - 0.03 && !seenThrough(h));
    return { blocked: !!first, dist: Number(dist.toFixed(3)), hitDist: first ? Number(first.distance.toFixed(3)) : null, by: first ? name(first) : null, through };
  }

  /** Debug: where the follow camera is and whether it touches world geometry (it must never). */
  /**
   * P4-072 staging: from the rat's feet, the yaw (16 headings) of the longest clear, level run up to `reach` m: a 4 cm
   * sphere swept at 6 cm over the feet, and the floor every 0.1 m within 6 cm of the feet's height. For the sprint probe.
   */
  private stageGaitLane(what: 'ramp' | 'wet' | null): { staged: string | null } {
    const physics = this.physics;
    const tag = 'gait_probe_stage';
    if (!physics || this.built?.id !== 'move_course') return { staged: null };
    physics.removeStatics(tag);
    if (!what) return { staged: null };
    // Along the run lane (x -7.6, north from its anchor at z 0); the lane is 15 m of open tile.
    const x = -7.6;
    const half = 0.6;
    if (what === 'wet') {
      physics.addStatics([boxFromBounds([x - half, -0.01, 0.2], [x + half, 0.0005, 13.5], { surface: 'tile', tag, wet: true })]);
      return { staged: what };
    }
    const th = (10 * Math.PI) / 180;
    const run = 5;
    const rise = run * Math.tan(th);
    const t = 0.05;
    // A slab whose top runs from (z0, y0) to (z1, y1): centre under the top's middle by half its thickness along its normal.
    const slab = (z0: number, y0: number, z1: number, y1: number): ColliderDesc => {
      const a = Math.atan2(y1 - y0, z1 - z0);
      const q = [-Math.sin(a / 2), 0, 0, Math.cos(a / 2)] as [number, number, number, number];
      const ny = Math.cos(a);
      const nz = -Math.sin(a);
      return { shape: 'box', pos: [x, (y0 + y1) / 2 - ny * t, (z0 + z1) / 2 - nz * t], half: [half, t, Math.hypot(z1 - z0, y1 - y0) / 2], rot: q, surface: 'wood', tag };
    };
    const z0 = 0.4;
    const top = z0 + run;
    physics.addStatics([slab(z0, 0, top, rise), boxFromBounds([x - half, 0, top], [x + half, rise, top + 0.6], { surface: 'wood', tag }), slab(top + 0.6, rise, top + 0.6 + run, 0)]);
    return { staged: what };
  }

  private openRun(reach: number, all = false): { yaw: number; dist: number; all?: { yaw: number; dist: number }[] } | null {
    const physics = this.physics;
    const player = this.player;
    if (!physics || !player) return null;
    const f = player.snapshot().pos;
    let best = { yaw: 0, dist: -1 };
    const list: { yaw: number; dist: number }[] = [];
    for (let i = 0; i < 16; i++) {
      const yaw = (i / 16) * Math.PI * 2;
      const dx = Math.sin(yaw);
      const dz = Math.cos(yaw);
      const hit = physics.castSphere({ x: f[0], y: f[1] + 0.06, z: f[2] }, { x: dx, y: 0, z: dz }, reach, 0.04);
      let dist = hit === null ? reach : Math.max(0, hit - 0.05);
      for (let d = 0.1; d <= dist; d += 0.1) {
        const g = physics.groundHeight(f[0] + dx * d, f[2] + dz * d, f[1] + 0.06);
        if (g === null || Math.abs(g - f[1]) > 0.06) {
          dist = d - 0.1;
          break;
        }
      }
      if (dist > best.dist) best = { yaw, dist };
      list.push({ yaw: Math.round(yaw * 1000) / 1000, dist: Math.round(dist * 100) / 100 });
    }
    return { yaw: Math.round(best.yaw * 1000) / 1000, dist: Math.round(best.dist * 100) / 100, ...(all ? { all: list } : {}) };
  }

  cameraInfo(): Record<string, unknown> | undefined {
    const p = this.player;
    const w = this.world;
    if (!p || !w || !this.physics) return undefined;
    const c = w.camera.position;
    const st = p.rig.last;
    const pv = p.rig.pivotPoint;
    const pivot = { x: pv.x, y: pv.y, z: pv.z };
    const dx = c.x - pivot.x;
    const dy = c.y - pivot.y;
    const dz = c.z - pivot.z;
    const len = Math.hypot(dx, dy, dz);
    // The camera sphere (2 cm, the near plane is at 2 cm) must be free, and so must the line from the rat to the camera.
    // A cutscene camera (P2-032) is checked on the line from its own aim point instead.
    const inside = this.physics.sphereTouchesWorld(c, 0.02);
    const aim = this.cutsceneAim;
    const from = aim ? { x: aim.x, y: aim.y, z: aim.z } : pivot;
    const ax = c.x - from.x;
    const ay = c.y - from.y;
    const az = c.z - from.z;
    const alen = Math.hypot(ax, ay, az);
    const lineHit = alen > 0.01 ? this.physics.castSphere(from, { x: ax / alen, y: ay / alen, z: az / alen }, alen, 0.005) : null;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(w.camera.quaternion);
    return {
      pos: [c.x, c.y, c.z],
      dir: [dir.x, dir.y, dir.z],
      yaw: p.rig.yaw,
      pitch: p.rig.pitch,
      /** Visible (smoothed) camera yaw, the move reference locked while a direction is held, and the auto follow state (P2-059). */
      camYaw: p.rig.camYaw,
      moveYaw: p.rig.moveRef.locked,
      /** P2-076 attempt 3: on a tube rail the view's look offset (rad, eased; it springs back to 0) and whether it rides one. */
      /** P2-163: the ledge overlook (on, weight, the view's turn toward the facing in rad). */
      overlook: p.rig.overlookInfo,
      /** P7-231: the player owns the yaw (look since the last stick push), the wall pull (arm pulled in, lens opened) and its weight. */
      wallPull: p.rig.wallPullInfo,
      // P7-294: the watcher nudge (turning toward a counting man who looked up off screen).
      attend: p.rig.attendInfo,
      hookAim: p.rig.hookAimInfo,
      /** P4-055: the hide peek view (weights, the framed target, the plan, the view's yaw turn off the orbit). */
      peek: p.rig.peekInfo,
      // P4-067: the fight framing's weight (a rival framed beside the rat).
      foe: p.rig.foeWeight,
      tube: { rail: p.rig.railOn, look: Number(p.rig.tubeView.toFixed(4)), heading: p.rig.tubeRail.heading, at: p.rig.tubeRail.rail },
      /** P7-237: the Camera distance setting (the free arm's scale: near 0.7 m, far 0.85 m walk arm). */
      distance: settings.camera.distance,
      follow: { mode: settings.camera.follow, lookIdle: Number.isFinite(p.rig.follow.lookIdle) ? Number(p.rig.follow.lookIdle.toFixed(3)) : null, rate: Number(p.rig.follow.rate.toFixed(4)) },
      lead: [p.rig.lead.x, p.rig.lead.z],
      /** Raw look input the rig has applied so far (sum over fixed steps, before sensitivity and invert). */
      lookIn: { x: p.rig.lookIn.x, y: p.rig.lookIn.y },
      length: len,
      /** P4-055 attempt 3: the orbit pivot the arm starts at, and the last near face share judged (CAMERA.faceSwing). */
      pivot: [pivot.x, pivot.y, pivot.z],
      face: p.rig.faceNow,
      /** P4-076: the near wall and near face shares of the view as drawn (`CameraRig.viewShares`). */
      faceTrace: p.rig.faceTrace,
      shares: p.rig.viewShares({ x: c.x, y: c.y, z: c.z }, { x: dir.x, y: dir.y, z: dir.z }, p.object.position),
      ratOpacity: p.model.fadeValue,
      /** What the renderer really has: every material of the rat (fur, eyes), so a shot can be checked against the number. */
      ratMaterials: (Array.isArray(p.model.mesh.material) ? p.model.mesh.material : [p.model.mesh.material]).map((m) => ({ opacity: m.opacity, transparent: m.transparent })),
      desired: st.desired,
      lift: st.lift,
      /** P5-060: the pivot's low rim lift (m, CAMERA.rim: a low face right behind the rat, the quay behind a raft's edge). */
      rim: Number(p.rig.rimLift.toFixed(4)),
      /** P6-054: cuts the pole swing took so far (CAMERA.poleSwing). */
      poleCuts: p.rig.poleCuts,
      fov: w.camera.fov,
      near: w.camera.near,
      /** Camera to the rat's body centre (4 cm over the feet). */
      toRat: Math.hypot(c.x - p.object.position.x, c.y - p.object.position.y - 0.04, c.z - p.object.position.z),
      tunnel: st.tunnel,
      through: st.through,
      /** P2B-101: the view tilts of the last step (rad): feet anchoring, framing guard, ledge drop weight, subtitle framing. */
      framing: { anchor: Number(st.anchor.toFixed(4)), guard: Number(st.guard.toFixed(4)), drop: Number(st.drop.toFixed(4)), subtitle: p.rig.subtitleInfo },
      /** The see-through dither strength right now (0 off, up to OCCLUDER.maxFade) and whether it is fading in. */
      dither: Number(occluderState.on.toFixed(3)),
      ditherOn: occluderState.target > 0,
      ditherVariant: ditherVariant(),
      /** P2-108: a drawn mesh without a collider blocks the line to the rat's back or head (it is dithered), the index size and build time. */
      drawn: { blocked: p.drawnBlocked, triangles: p.drawnOccluders?.triangles ?? 0, buildMs: Number(this.drawnIndexMs.toFixed(1)) },
      // P6-071: Shiro's subject cone: core lines blocked now, the fade.
      subject: { ...this.subjectLine, on: Number(subjectOccState.on.toFixed(3)) },
      /** P2-157: the drawn mesh with a triangle within 1.5 near planes of the camera (about the near plane's corner: the view cuts into it), or null. */
      nearCut: p.drawnOccluders?.touchedBy(c, w.camera.near * 1.5) ?? null,
      /** P7-344: drawn only detail near the lens (the near cut is on) and the cut's fade now. */
      nearDrawn: { on: p.nearCut, fade: Number(nearCutState.on.toFixed(3)), by: p.nearCut ? (p.drawnOccluders?.touchedBy(c, NEAR_CUT.radius) ?? null) : null },
      inside,
      lineBlocked: lineHit !== null,
      // A blocked line is fine while the rig keeps the camera beyond it and the occluder is dithered away (P2-071).
      clear: !inside && (lineHit === null || (!aim && st.through)),
      manual: w.manualCamera,
      cutscene: aim ? { aim: [aim.x, aim.y, aim.z], subtitleTilt: Number(this.cutsceneTilt.toFixed(4)) } : null,
      /** P2-133: the last checkpoint respawn aim (facing, camera yaw, arm, the rig's lift and arm, candidates tried). */
      respawnAim: this.lastAim,
    };
  }

  /**
   * P7-108 debug: the region's live state a checkpoint retry resets: every actor's root (guards, cats, crows, rivals...),
   * every moving physics body (dynamic props, kinematic doors and bodies) and the interactables, rounded to 1 cm.
   */
  private retryDigest(): Record<string, unknown> | null {
    if (!this.world || !this.physics) return null;
    const r = (v: number): number => Math.round(v * 100) / 100;
    const actors = this.actorOccluderList()
      .map((o) => {
        const at = o.root.getWorldPosition(new THREE.Vector3());
        return { id: o.id, pos: [r(at.x), r(at.y), r(at.z)] };
      })
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const bodies: Array<{ kind: string; pos: number[] }> = [];
    let fixed = 0;
    this.physics.world.forEachRigidBody((b) => {
      if (b.isFixed()) return void fixed++;
      const t = b.translation();
      bodies.push({ kind: b.isDynamic() ? 'dynamic' : 'kinematic', pos: [r(t.x), r(t.y), r(t.z)] });
    });
    bodies.sort((a, b) => a.pos[0]! - b.pos[0]! || a.pos[2]! - b.pos[2]! || a.pos[1]! - b.pos[1]!);
    return {
      region: this.regionId ?? null,
      actors,
      bodies,
      fixedBodies: fixed,
      colliders: this.physics.world.colliders.len(),
      interactables: this.liveInteractables.map((i) => i.id).sort(),
      children: this.built?.root.children.length ?? 0,
    };
  }

  private cameraActors(): Record<string, unknown> | null {
    const p = this.player;
    const w = this.world;
    if (!p || !w) return null;
    const cam = w.camera.position;
    const b = p.model.poseBounds();
    const bone = (name: 'skull' | 'hips'): THREE.Vector3 => p.model.bone(name).getWorldPosition(new THREE.Vector3());
    const centre = new THREE.Vector3(p.object.position.x, b.feet[1] + 0.04, p.object.position.z);
    const pts: Record<string, THREE.Vector3> = { head: bone('skull'), back: new THREE.Vector3(p.object.position.x, b.feet[1] + b.bodyTop, p.object.position.z), hips: bone('hips'), centre };
    const ray = new THREE.Raycaster();
    const actors: Array<{ id: string; pos: number[]; hits: string[] }> = [];
    for (const o of this.actorOccluderList()) {
      const mesh = o.fit.mesh;
      o.root.updateMatrixWorld(true);
      // The skinned bounds move with the pose (a leap moves the root bone): recompute them for the ray's early out.
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
      const hits: string[] = [];
      for (const [name, pt] of Object.entries(pts)) {
        const d = pt.distanceTo(cam);
        ray.set(cam, pt.clone().sub(cam).normalize());
        ray.near = 0;
        ray.far = Math.max(0, d - 0.01);
        if (ray.intersectObject(mesh, false).length > 0) hits.push(name);
      }
      const at = o.root.getWorldPosition(new THREE.Vector3());
      actors.push({ id: o.id, pos: [+at.x.toFixed(3), +at.y.toFixed(3), +at.z.toFixed(3)], hits });
    }
    return { blockedBy: p.actorBlocked, dither: Number(occluderState.on.toFixed(3)), ditherOn: occluderState.target > 0, toRat: +centre.distanceTo(cam).toFixed(3), actors };
  }

  /** Debug: show or hide the Rapier collider lines. Returns the new state. */
  setColliderDebug(on: boolean): boolean {
    this.colliderDebugOn = on;
    this.debugDraw?.setEnabled(on);
    return on;
  }

  get colliderDebug(): boolean {
    return this.colliderDebugOn;
  }

  colliderCount(): number {
    return this.physics?.colliderCount() ?? 0;
  }

  playerSnapshot(): (PlayerSnapshot & { variant: string; light: number; health: { pips: number; max: number; fight: boolean }; combat: { act: string; t: number; sinceDodge: number | null; lock: string | null; chain: number; counter: boolean; perfect: boolean }; shield: { equipped: boolean; up: boolean; upT: number | null; window: number; blocks: number; perfects: number } }) | undefined {
    const p = this.player;
    const h = this.health;
    if (!p) return undefined;
    const c = p.combatInfo();
    const sh = p.shieldInfo();
    return { ...p.snapshot(), variant: p.model.params.id, light: Number(this.lightSampler.level.toFixed(3)), health: { pips: h.pips, max: h.max, fight: this.fighting }, combat: { act: c.act, t: c.t, sinceDodge: c.sinceDodge, lock: c.lock, chain: c.chain, counter: c.counter, perfect: c.perfect }, shield: { equipped: sh.equipped, up: sh.up, upT: sh.upT, window: sh.window, blocks: sh.blocks, perfects: sh.perfects } };
  }

  /** P2-027 (the wardrobe preview): puts the player at `feet` facing `yaw` (a turn where he stands), camera behind him. */
  placePlayer(feet: Vec3Tuple, yaw: number): boolean {
    if (!this.player) return false;
    this.player.place([feet[0], feet[1], feet[2]], yaw);
    return true;
  }

  /** Debug and checkpoints: puts the player on a named anchor and hands the camera back to the follow rig. */
  respawn(anchor = 'start'): boolean {
    const a = this.built?.anchors[anchor];
    if (!a || !this.player || !this.world) return false;
    const pos = 'pos' in a ? a.pos : a;
    const yaw = 'pos' in a ? a.yaw : this.player.snapshot().yaw;
    // P2-151: a respawn starts from the anchor's pitch or the default one, never the pitch the player last looked at.
    this.player.place([pos.x, pos.y, pos.z], yaw, ('pos' in a ? a.pitch : undefined) ?? CAMERA.pitch.default);
    // P3-006: back at a checkpoint (or the anchor after a free roam knock out) with full pips.
    fillHealth(this.health);
    if ('pos' in a) this.openingCamera(this.player, a);
    this.world.manualCamera = false;
    return true;
  }

  /** P2-133: a spawn that faces a checkpoint's `face` anchor; its camera aim is picked after the first physics step. */
  private pendingAim: { yaw: number; face: string; pitch?: number } | null = null;
  /** The last respawn aim picked (debug and checks). */
  lastAim: (RespawnAim & { yaw: number; face: string; tried: number }) | null = null;

  /**
   * P2-133: the camera for a respawn facing `pendingAim.yaw`: straight behind at the walk arm when that is free, else the
   * nearest yaw and a shorter opening arm that keep the camera low (no lift to a top down view of the floor), so the view looks
   * toward the goal (`pickRespawnAim`). Each candidate is settled on the real rig; the chosen one is left settled.
   */
  private applyAim(): void {
    const aim = this.pendingAim;
    this.pendingAim = null;
    const p = this.player;
    if (!aim || !p) return;
    const feet = p.sync(1, 0);
    const walk = CAMERA.distance.walk;
    let tried = 0;
    const settle = (camYaw: number, arm: number): { lift: number; length: number } => {
      tried++;
      p.rig.snap(camYaw, aim.pitch);
      if (arm < walk - 1e-6) p.rig.setOpening(arm);
      const s = p.rig.settle({ feet }, 30);
      return { lift: s.lift, length: s.length };
    };
    const pick = pickRespawnAim(aim.yaw, settle, { walk, minArm: CAMERA.minArm });
    settle(pick.camYaw, pick.arm);
    this.lastAim = { ...pick, yaw: aim.yaw, face: aim.face, tried };
  }

  /**
   * P7-097: pins the frame behind the end card. The sim is paused under the results, so the follow camera would freeze
   * wherever its smoothing was on the last step (mid turn, against a wall). Instead it is settled at `END_CAMERA` (a three
   * quarter view from the rat's side, looking a little down) with the respawn aim's free yaw and arm choice
   * (`pickRespawnAim`): the same frame every run for the same final pose. False without a player or while a cutscene owns the camera.
   */
  pinEndCamera(o: { pitch?: number; yawOff?: number } = {}): boolean {
    const p = this.player;
    const w = this.world;
    if (!p || !w || w.manualCamera) return false;
    const feet = p.sync(1, 0);
    const walk = CAMERA.distance.walk;
    const settle = (camYaw: number, arm: number): { lift: number; length: number } => {
      p.rig.snap(camYaw, o.pitch ?? END_CAMERA.pitch);
      if (arm < walk - 1e-6) p.rig.setOpening(arm);
      const st = p.rig.settle({ feet }, 30);
      return { lift: st.lift, length: st.length };
    };
    const pick = pickRespawnAim(p.snapshot().yaw + (o.yawOff ?? END_CAMERA.yawOff), settle, { walk, minArm: CAMERA.minArm });
    settle(pick.camYaw, pick.arm);
    p.rig.applyTo(w.camera, 1);
    return true;
  }

  /** An anchor's own camera (P2-114): its orbit pitch, an orbit yaw other than the rat's facing, and an opening arm. */
  private openingCamera(player: PlayerSystem, a: RegionAnchor): void {
    if (a.pitch !== undefined || a.camYaw !== undefined) player.rig.snap(a.camYaw ?? a.yaw, a.pitch);
    if (a.arm !== undefined) player.rig.setOpening(a.arm);
  }

  private applyPose(world: World, name: string): boolean {
    const p = this.built?.cameraPoses[name];
    if (!p) return false;
    world.camera.position.set(...p.pos);
    world.camera.lookAt(new THREE.Vector3(...p.target));
    world.manualCamera = true;
    return true;
  }

  /** `debug.setCamera('name')` or `'region.name'`. Returns false when the pose is unknown. */
  setPose(name: string): boolean {
    if (!this.world) return false;
    const short = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
    return this.applyPose(this.world, short);
  }

  poses(): string[] {
    return this.built ? Object.keys(this.built.cameraPoses).map((k) => `${this.built?.id}.${k}`) : [];
  }

  setTime(time: string): void {
    this.render.setVariant(parseVariant({ time }, this.render.variant));
  }

  setWeather(weather: string): void {
    this.render.setVariant(parseVariant({ weather }, this.render.variant));
  }

  setEra(era: string): void {
    this.render.setVariant(parseVariant({ era }, this.render.variant));
  }
}

/** P5-006: the camp fields of a staged rival spec (`region('rivals', {op: 'spawn'})`): route, pair, sentry, post, down. */
function campFields(r: Record<string, unknown>): Partial<RivalSpec> {
  const out: Partial<RivalSpec> = {};
  const v3 = (x: unknown): Vec3Tuple | null => (Array.isArray(x) && x.length === 3 ? [Number(x[0]), Number(x[1]), Number(x[2])] : null);
  const route = r['route'] as Record<string, unknown> | undefined;
  if (route && Array.isArray(route['points'])) {
    const pts = (route['points'] as unknown[]).map(v3).filter((p): p is Vec3Tuple => p !== null);
    if (pts.length >= 2) out.route = { points: pts, ...(typeof route['start'] === 'number' ? { start: route['start'] } : {}), ...(typeof route['pause'] === 'number' ? { pause: route['pause'] } : {}) };
  }
  const pair = r['pair'] as Record<string, unknown> | undefined;
  if (pair && typeof pair['lead'] === 'string') out.pair = { lead: pair['lead'], ...(typeof pair['gap'] === 'number' ? { gap: pair['gap'] } : {}) };
  const sentry = r['sentry'];
  if (sentry === true) out.sentry = {};
  else if (sentry && typeof sentry === 'object') {
    const o = sentry as Record<string, unknown>;
    out.sentry = {
      ...(typeof o['sweep'] === 'number' ? { sweep: o['sweep'] } : {}),
      ...(typeof o['period'] === 'number' ? { period: o['period'] } : {}),
      ...(typeof o['aim'] === 'number' ? { aim: o['aim'] } : {}),
      ...(typeof o['seed'] === 'string' ? { seed: o['seed'] } : {}),
      ...(typeof o['floorY'] === 'number' ? { floorY: o['floorY'] } : {}),
    };
  }
  if (out.sentry) out.kind = 'sentry';
  if (r['post'] === true) out.post = true;
  if (typeof r['down'] === 'number') out.down = r['down'];
  // P5-011: a boss never taken down by a sneak bite.
  if (r['noTakedown'] === true) out.noTakedown = true;
  return out;
}
