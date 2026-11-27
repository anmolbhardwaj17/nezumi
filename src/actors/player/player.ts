import * as THREE from 'three';
import type { InputManager } from '../../core/input';
import type { PhysicsWorld } from '../../physics/world';
import type { RatController } from '../../physics/ratController';
import { cameraArmScale, settings } from '../../core/settings';
import type { SfxId } from '../../assets/ids.generated';
import type { NoiseKind, Vec3Tuple } from '../../core/events';
import { atBottom, atTop, CLIMB, climbFeet, climbStickAxes, climbStickLatch, climbTopExit, findClimbable, findPole, isThin, poleAtTop, poleAxis, poleFace, poleFeet, stepClimb, stepPole, tangentOf, toLocal, type Climbable, type ClimbPole, type ClimbState, type PoleState } from '../../systems/climb';
import { coolGnaw, DELICATE, findGnawable, newGnaw, stepGnaw, type Gnawable, type GnawProgress } from '../../systems/gnaw';
import { RELEASE_CAM, rescueCameraYaw, rescueSide } from '../ai/rescueBeat';
import { gnawClipName, gnawPrompt, gnawSetOf, gnawStage, gnawStand, gnawWord, RELEASE_BEAT, type GnawSet } from '../../systems/gnawSets';
import { HoldUse, pickFocus, type HoldEvent, type Interactable } from '../../systems/interact';
import { HIDE, nearestHuman, hideFeet, hideIdle, hideFits, hideInteractable, hideYaw, leavesHide, type HideSpot } from '../../systems/hide';
import { nextSneak } from '../../systems/sneak';
import { actionRadius, landRadius, MOVE_NOISE, StepCounter, stepRadius, SURFACE_INFO, type MoveStyle, type Surface } from '../../systems/noise';
import { BALANCE, BALANCE_GAIN, climbBase, GNAW, GNAW_EVERY, landBase, landGain, LEDGE_GRAB, LEDGE_PULLUP, RUSTLE, RUSTLE_EVERY, skidBase, SPEED_GAIN, speedClass, stepBase, WADE } from '../../audio/foley';
import { now as foleyNow, PlayerFoley } from './foley';
import type { Prop } from '../../systems/props';
import { canSprint, newStamina, STAMINA, stepStamina, type StaminaState } from '../../systems/stamina';
import { balanceHalf, lineAt, lineGround, lineTop, resetSway, stepSway, type BalanceLine } from '../../systems/balance';
import { NEAR_CUT, OCCLUDER, updateOccluder } from '../../render/occluderDither';
import type { DrawnOccluders } from '../../render/drawnOccluders';
import { findSqueeze, squeezeAt, squeezePoint, stepSqueeze, type SqueezeEntry, type SqueezeProgress } from '../../systems/squeeze';
import { CAMERA, CameraRig, ratFade, type CameraFrameInput, type CameraFrameState, type CameraGuideAt } from './cameraRig';
import { PEEK, peekDebug, type PeekTarget } from './hidePeek';
import type { BossFrameIn } from './bossCam';
import { makeTailCollide } from './tailCollide';
import { makeRatGround } from './ratGround';
import { ClimbSurfaceDriver } from '../rat/spine/climbProfile';
import type { GroundFn, GroundHit } from '../rat/feet';
import { LOOK_PICK, LookChooser, type LookKind, type LookPoint } from '../rat/lookTargets';
import { GLANCE_LOOK, GlanceEnvelope, glanceDebug, LookBlend } from '../rat/lookGlance';
import { LOOK } from '../rat/clips/lookAt';
import { faceForEmotion } from '../rat/face';
import { loadedDialogue } from '../../narrative/dialogueData';
import { IdleLife } from './idleLife';
import { GaitRecorder } from '../rat/gaitProbe';
import { RUN_FROM, RUN_HOLD } from '../rat/gait';
import { hangFeet, ledgeClimbable, ledgeTangent, senseClimbOut, senseLedge, senseLedgeAhead, senseLip, slideLedge, type LedgeHit, type LipHit } from './ledge';
import { bedDepth, findsFloor, floatFeetY, floats, stepStroke, stepSwimStamina, stepSwimVel, swimTopSpeed, swimTurn, type SwimClock } from './swim';
import { perchVelocity, sensePerch } from './perch';
import { nextMode, noSense, type ModeReason, type ModeResult, type PlayerMode } from './playerMode';
import { newRear, stepRear, type RearState } from './rear';
import { defaultTuning, type PlayerTuning, type VerbContext } from './verbs';
import { CLIMB_POSE, RatAnimator, RatModel, SWIM_STROKE, WHEEL_TURN, type ClimbSurface, type RatMotion, type RatState, type RatVariantId } from '../rat';
import { activeMove, impactShake, LANDING, landingShake, MOVE, SHAKE, type LandingKind } from './moveTuning';
import { landSlide, WET, wetPreset, wetSlip, type WetSlipCause } from './wetTiles';
import { classifyLanding, jumpGravity, landingNoiseMul, releaseCut, releaseCuts, stepGround, stepVelocity, turnToward, wrapDelta, type JumpKind, type TurnKind, type V2 } from './motion';
import { DustPuffs } from './dust';
import { noseStopTarget, stepNoseBack } from './noseStop';
import { gatherStep, gatherTakeoff, newBodyWeight, recoverFor, resetBodyWeight, squashGain, stepBodyWeight, BODY } from './bodyWeight';
import { findBalance, newBalance, stepBalance, type BalanceHit, type BalanceState, type BalanceStep } from './balance';
import { stepCarry, type WaterSample } from '../../systems/water';
import { inCurrent, strokeNoiseMul } from '../../systems/currents';
import { GUST, groundPush, type GustAt } from '../../systems/gusts';
import { RAT_BODY } from '../../physics/ratController';
import { KICK_HINT, kickHintEvent, kickHintStep, newKickHint } from './kickHint';
import { BODY_REACH, chimneyVel, facesAcross, kickable, kickMotion, senseChimney, senseTopLand, senseWall, sameWall, stepTouch, topLandVel, WALL_SENSE, type TopLand, type WallHit, type WallTouch } from './wallKick';
import { senseCord, type CordHit, type SwingCord } from '../../systems/swing';
import { cordBelowPaws, feetOffset, feetVelocity, GRIP, gripRange, pendulumLength, releaseVelocity, stepSwing, swingArc, swingForward, type SwingState } from './swing';
import { assistPump, landSide, releaseCue, releaseReady, steerYaw } from './swingAssist';
import { selectHook, selectZip, stepSway as stepZipSway, stepZip, THREAD_LINE, zipAt, type HookAim, type ThreadAim, type ZipAim, type ZipSlide } from './threadLine';
import { THREAD_DRAW, type ZipLine } from '../../systems/threadLine';
import { findSlide, slideAt, slideLength, type SlideHit } from '../../systems/slide';
import { launcherNoise, launchVelocity, padUnder, type Launcher } from '../../systems/launcher';
import { newSlide, slideTarget, slideVelocity, stepSlide, type SlideState, type SlideStepResult } from './slide';
import type { FightBody, FightTarget } from '../../systems/fight';
import { aimLunge, biteOpen, cancelCombat, COMBAT, counterOpen, dashing, dashSpeed, engaged, firstHit, guardFree, invulnerable, jawVolume, landHit, lockTarget, lungeOpen, newCombat, peaceful, steppingIn, stepCombat, takedownBiteDue, takedownSpring, type CombatState } from './combat';
import { biteSpot, napePoint, pickTakedown, snoutAt, TAKEDOWN, takedownNoise, type TakedownSubject } from '../../systems/takedown';
import { bookBlock, guardLimits, judgeBlock, lowerShield, newShield, SHIELD, stepShield, type BlockResult, type ShieldState } from '../../systems/shield';
import { ShieldGear } from './shieldView';
import { MAGNET, MAGNET_ID, arcPoint, landingFor, mouthPoint, pullPrompt, pullRefusal, selectPull, type Crossing, type PullAim, type PullTarget } from '../../systems/magnet';
import { MagnetGear } from './magnetView';

const UP_AXIS = new THREE.Vector3(0, 1, 0);
/** P5-012: how fast the raised guard squares up to the soft lock's rat (rad/s) while the stick is centred. */
const GUARD_TURN = 6;
/** Movement tunables in m/s (P2-057: they live in moveTuning.ts, the one tuning table). */
export const PLAYER_SPEED = MOVE.speed;
/** Speed factor while a bulky or any item is held in the mouth. */
export const CARRY_SPEED_MUL = MOVE.carryMul;
/** P2-030: the HUD prompt of a gnawable (a pseudo interactable at the bite point; the HUD draws the gnaw button). */
const gnawFocus = (g: Gnawable, prompt: string): Interactable => ({ id: `gnaw:${g.id}`, kind: 'generic', pos: g.pos, radius: g.reach ?? 0.13, prompt });
/** P3-017: the Thread-Line's prompt over the hook it aims at ("Hook") or where its loop would catch a zip line ("Zip line"). */
/** P5-016: the magnet's prompt over the item it would pull ("Pull key", the gadget button's glyph). */
const magnetFocus = (a: PullAim): Interactable => ({ id: `magnet:${a.pull.id}`, kind: 'generic', pos: a.at, radius: 0, prompt: pullPrompt(a.pull) });

const threadFocus = (a: ThreadAim): Interactable =>
  a.kind === 'hook' ? { id: `hook:${a.hook.id}`, kind: 'generic', pos: a.hook.point, radius: 0, prompt: 'Hook' } : { id: `zip:${a.line.id}`, kind: 'generic', pos: a.at, radius: 0, prompt: 'Zip line' };

/** rad/s the body turns on its own in a verb (a landing roll along its run, gnaw toward the bite point). */
const VERB_TURN_RATE = MOVE.verbTurnRate;
/** Seconds after leaving the ground in which a jump still works and the ground mode holds. */
const COYOTE = MOVE.coyote;
/** Steps of grounded history a fall height is measured from (the movement probe's `SUPPORT_LOOKBACK`). */
const SUPPORT_STEPS = 6;
/** P7-207: a stickless dodge avoids a roll whose path has no floor within this far (m) under the feet. */
const DODGE_DROP = 0.3;
/** P7-207: ... and the floor must go on this far (m) past the roll's end. */
const DODGE_EDGE_MARGIN = 0.25;
const LAND_CLIPS = ['land_squash', 'land_roll', 'crouch_land', 'hard_land'] as const;
/** Pull up and climb top mantle time (s, P2-109: MOVE.ledge.pull). */
const MANTLE_TIME = MOVE.ledge.pull;
/**
 * P2-151: hang framing. The camera frames a point `drop` m under the feet and `out` m off the face while hanging (the
 * drawn body hangs about 10 cm down the face from feet at the top), eased with `tau` s (scaled by the rat's scale). The
 * pull up takes `pull` of it away; the rest eases out with `tauOut` after it, while the hind body follows the front up.
 */
const HANG_CAM = { drop: 0.13, out: 0.03, tau: 0.12, pull: 0.5, tauOut: 0.3 } as const;
/** Hang: forward held this long pulls up on its own. */
const HANG_AUTO_PULL = MOVE.ledge.autoPull;
const SQUEAK_COOLDOWN = 1.6;
/** Climb pose: hind feet to front paws along the wall (m at scale 1): at the top the front paws are at the top edge. */
const CLIMB_REACH = 0.08;
/** 60 Hz pose frames run at once on the first pose at a new place (P2-123): the verlet tail is at rest after about 0.2 s. */
const SETTLE_FRAMES = 12;
/** P6-075: a slice's drawn move past this (m, at scale 1, the foot planner's teleport limit) is a teleport: not spread. */
const SLICE_SNAP = 0.25;
/** P6-003: pressing any of these cancels an idle on that step (the look stick does not). */
const IDLE_INPUTS = ['jump', 'interact', 'squeak', 'gnaw', 'dodge', 'attack', 'gadget', 'rear', 'sneak', 'sprint', 'block'] as const;
/**
 * Drawn occluders (P2-108): the camera checks the line to the rat's back top (this high over the feet, m at scale 1) and
 * to its eyes, leaving the last `DRAWN_CLEAR` m out (what the rat stands in or brushes past is not in the way), and keeps
 * the dither on `DRAWN_HOLD` s after the last blocked frame.
 */
const DRAWN_BACK = 0.065;
const DRAWN_CLEAR = 0.03;
const DRAWN_HOLD = 0.25;
/**
 * P2-159: actors (guards, cats) between the camera and the rat are dithered like a wall: the same lines (back top, eyes,
 * body centre), the dither held `ACTOR_HOLD` s after the last blocked frame and faded in over `OCCLUDER.actorTau`.
 */
const ACTOR_HOLD = 0.3;

/** P2-076: how long a drip on the floor stops the rat (s). */
const SPLASH_STUN = 0.3;
/**
 * P3-009: a slip on steel balls (the slip itself, its length and noise, come from `world/balls`): the run's speed is kept
 * at `keep` and dies at `decel` (m/s^2) while the feet go from under the rat, and the body swings round by up to `spin`
 * rad/s (seeded side) as the hind end slides out.
 */
const SLIP = { keep: 0.75, decel: 2.2, spin: 1.4 } as const;
/** P4-004: seconds after a wet slip before the next one can start (`wetSlipCool`). */
const WET_SLIP_COOL = 0.3;
/** P2-063: on a cord the camera follows this share of the feet's way from the bottom of the swing's arc. */
const SWING_CAM = { follow: 0.6 } as const;

export interface PlayerSnapshot {
  pos: [number, number, number];
  yaw: number;
  grounded: boolean;
  /** Current gait state of the rat model. */
  ratState: RatState;
  /** Verb state machine mode. */
  mode: PlayerMode;
  /** P7-174: the Thread-Line has a hook or zip line in reach (the Hook / Zip line prompt could show) or its line is in flight. */
  threadReach: boolean;
  /** P7-214: the flow (m/s, x and z) of the current the rat swims in, or null (the HUD's current cue, `icon_current_arrow`). */
  currentFlow?: [number, number] | null;
  /** 0 to 1 (more with a dish buff). */
  stamina: number;
  /** P2-017: the bar's size (1, or more with a dish buff). */
  staminaMax: number;
  exhausted: boolean;
  /** P3-007: holding the breath in a gas cloud (the bar drains 0.25 a second and does not refill). */
  holdingBreath: boolean;
  /** Prop id in the mouth, or null. */
  carrying: string | null;
  /** P5-041: the carried prop's items.json id (`carry.itemId`), or null (the HUD carry chip shows its name). */
  carryingItem: string | null;
  carryingBulky: boolean;
  /** P2-172: the carry can be dropped at will (false while a mission holds it in the mouth: no Drop prompt). */
  canDrop: boolean;
  /** Seconds until the next squeak is allowed. */
  squeakCooldown: number;
  /** Interact prompt target id, or null. */
  focus: string | null;
  /** P5-027: a hold to use under way (a valve wheel): the interactable and its progress 0..1, or null. */
  hold: { id: string; k: number } | null;
  /** Horizontal speed of the last fixed step (m/s) and how the rat is moving: what a guard's eyes see (AI perception). */
  speed: number;
  sneaking: boolean;
  sprinting: boolean;
  /** The rat's size relative to Haru (1), from the tuning. */
  scale: number;
  /** Tucked into a hide spot (the hide verb): the one fact the guards' eyes read. */
  hidden: boolean;
  /** Id of the hide spot the rat is in, or null. */
  hideSpot: string | null;
  /** Reared up on the hind legs (P2-056): looks over things, quiet, 1.3x as easy for a guard to see. */
  reared: boolean;
  /** Speed effect 0 to 1 (P2-057): 1 at a gallop of 2.2 m/s or more (camera pull back, dust every stride). */
  speedFx: number;
  /** The last landing (P2-058): fall height (m), kind, touch down speed (m/s), soft (sneak held). Null before the first. */
  lastLanding: PlayerLanding | null;
  /** A hard landing's stun (s left): no move, no jump. */
  stun: number;
  /** P3-009: a slip on steel balls (s left; it is a stun with the run's speed sliding on). P4-004: a wet floor slip too. */
  slip: number;
  /** P4-004: the floor under the feet is a wet one (the last grounded step). */
  wet: boolean;
  /** P4-004: the wet landing slide left (s). */
  landSlide: number;
  /** P4-004 slow gnaw: the delicate gnawable in reach or in the teeth, its progress and tear meter (the HUD's two bars). */
  gnawMeter: { id: string; progress: number; tear: number; torn: boolean } | null;
  /** P6-051: the plain gnawable in reach or in the teeth: its progress, the binding's step and word (the HUD's ring on the key). */
  gnawRing: { id: string; progress: number; stage: number; word: string; held: boolean } | null;
  /** P6-051: the teeth are on something, or a rescue's release beat plays (the HUD hides the goal ring). */
  chewing: boolean;
  /** Knocked out by a fall over 6 m or a kill volume: lying still until the restart puts the rat back (`place`). */
  knockedOut: boolean;
  /** The double jump is still available in this air time. */
  airJumps: number;
  /**
   * P3-002: seconds since the rat touched a wall it can kick off now (in the air, inside the kick window, not the wall
   * just kicked off), or null.
   */
  wallTouch: number | null;
  /** P5-076: a chimney flight is on (a dart to a wall, or a kick flying across to the other wall). */
  chimney: boolean;
  /** The double jump flip is playing. */
  flipping: boolean;
  /** The landing clip playing now (land_squash, land_roll, crouch_land, hard_land), or null. */
  landClip: string | null;
  /** P2-022: the flow zone the rat is wading in (its id), or null when dry; the water depth over the feet (m). */
  wading: string | null;
  waterDepth: number;
  /** P2-022: the speed the water is carrying the rat at (m/s, x and z). */
  waterCarry: [number, number];
  /** P4-005: the gust zone the feet are in (its id) and the push the wind gives the rat now (m/s, x and z). */
  gust: string | null;
  gustCarry: [number, number];
  /**
   * P4-012: swimming (mode `swim`): the water's surface (m), its depth over the floor under the feet (m), tired (0 stamina:
   * the slow paddle and a pip every 2 s) and the stroke phase 0..1. Null out of the water.
   */
  swim: { surface: number; bed: number; tired: boolean; stroke: number } | null;
}

export interface PlayerLanding {
  height: number;
  kind: LandingKind;
  speed: number;
  soft: boolean;
}

/** Facing helpers (yaw 0 faces +z, yaw PI faces -z, like three.js rotation.y). */
export const forwardOf = (yaw: number): [number, number] => [Math.sin(yaw), Math.cos(yaw)];
export const rightOf = (yaw: number): [number, number] => [-Math.cos(yaw), Math.sin(yaw)];
/** P2-150: how fast the held furthest snout reach lets go (m/s). */
const NOSE_PEAK_DECAY = 0.05;

/** Smallest signed angle from a to b. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
/**
 * P5-096: the wheel turn's drawn spot. While a hold on a wheel runs (`Interactable.turn`) the body is drawn from the feet to
 * the spot in front of the wheel where `wheel_turn`'s paws meet its rim, at `speed` (m/s, at least `minT` s), the gait
 * stepping as it moves; after the hold it hops back to the feet over `outT` s.
 */
const WHEEL_DRAW = { speed: 0.8, minT: 0.2, outT: 0.25 } as const;

/** The same ledge face (P2-109): the same top and wall plane. */
const sameLedge = (a: LedgeHit, b: LedgeHit): boolean =>
  Math.abs(a.top - b.top) < 0.01 &&
  a.normal[0] * b.normal[0] + a.normal[1] * b.normal[1] > 0.99 &&
  Math.abs((a.hang[0] - b.hang[0]) * a.normal[0] + (a.hang[2] - b.hang[2]) * a.normal[1]) < 0.01;

/**
 * Hanging from a ledge (P2-109): the edge held, how long forward has been held (auto pull up), the feet where the paws
 * caught the edge and the catch ease from there to the hang (0..1), and the shimmy input along the edge (-1..1, + right).
 */
interface Hang {
  ledge: LedgeHit;
  /** The ledge as a climbable for the look (surface follow, climb pose at its top); kept while the shimmy runs along it. */
  look: Climbable;
  hold: number;
  from: Vec3Tuple;
  c: number;
  side: number;
}

interface Mantle {
  from: Vec3Tuple;
  to: Vec3Tuple;
  t: number;
}

/**
 * P4-005: the wind's push eases toward its target (the gust's envelope already ramps; this only smooths the edge guard and a
 * sneak press) and fades in the air and out of a zone within a few steps.
 */
function stepGustCarry(cur: readonly [number, number], target: readonly [number, number] | null, dt: number): [number, number] {
  const goal = target ?? [0, 0];
  const k = 1 - Math.exp(-dt / (target ? 0.05 : 0.12));
  const nx = cur[0] + (goal[0] - cur[0]) * k;
  const nz = cur[1] + (goal[1] - cur[1]) * k;
  return Math.abs(nx) + Math.abs(nz) < 1e-5 ? [0, 0] : [nx, nz];
}

/** P6-023: how long after the push last went over a rim the rat's fall still counts as blown off (s). */
const GUST_OVER_HOLD = 0.3;

/**
 * The player rat: the procedural rat model driven by the kinematic controller, the verb state machine (see
 * playerMode.ts) and a follow camera. Reads actions from the InputManager inside fixed steps only.
 *
 * Step order each fixed step: `preStep` (sense, decide the mode, move or drive the body), `physics.step`, `postStep`
 * (latch the position, footstep cadence). Verbs that need the world (climb, squeeze, gnaw, carry, interact) get it
 * through the optional `VerbContext`; without one the rat only walks and jumps.
 */
export class PlayerSystem {
  readonly object = new THREE.Group();
  readonly controller: RatController;
  /** Spring arm camera. Its target yaw is what movement is relative to. */
  readonly rig: CameraRig;
  private facing: number;
  private prev: THREE.Vector3;
  private cur: THREE.Vector3;
  private readonly tmp = new THREE.Vector3();
  /** The visible rat (variant, cosmetics sockets, tail). */
  readonly model: RatModel;
  readonly animator: RatAnimator;
  /** P6-003: Haru's idles, wet coat and the face of what he says. */
  private readonly idle: IdleLife;
  /** Horizontal velocity from the last fixed step (m/s), what the gait follows. */
  private velocity = 0;
  /**
   * Nose stop (P2-150, noseStop.ts): how far the drawn body sits back along its heading from the capsule so the snout
   * stops at a wall (m), this sim step and the one before (render frames interpolate), and its rate (m/s).
   */
  private noseBack = 0;
  private noseBackPrev = 0;
  private noseRate = 0;
  /** The hold back of the last drawn frame (m), topped up included. */
  private drawnBack = 0;
  /** Full 3D speed of the last step (used for climb and squeeze gait). */
  private speed3 = 0;
  private turnRate = 0;
  private sneaking = false;
  /** Sneak wanted by the player: the button held, or the toggle state (settings.controls.toggleSneak). */
  private sneakWanted = false;
  private sprinting = false;
  /** Debug: a state that overrides the one picked by the verbs (`debug.region('playerState', {state})`). */
  forcedState: RatState | null = null;
  /** P4-035: a cutscene's cower (0..1: hunched into a ball, ears flat, trembling; Haru pinned under Shiro's paw in CH3_end). */
  forcedCower = 0;
  /** P4-072 debug: records the drawn gait while sprinting (`region('gaitProbe')`); null when no probe runs. */
  gaitProbe: GaitRecorder | null = null;
  private gaitProbeSeen = 0;
  /** P6-075: pose time of this render frame's slices so far (the gait probe records once a frame). */
  private gaitFrameDt = 0;
  /** P4-072: the top speed of the sprint this step (m/s, 0 when not sprinting): a capped sprint gallops on a short stride. */
  private sprintTop = 0;
  private readonly gaitBox = new THREE.Box3();

  readonly tuning: PlayerTuning = defaultTuning();
  readonly stamina: StaminaState = newStamina();
  /** P3-007: in a gas cloud (the region's hazard system sets it each step): the breath is held, stamina drains and does not refill. */
  breathHold = false;
  mode: PlayerMode = 'ground';
  /**
   * Starts full, as after `place` (P2-123): a rat spawned a few mm over its floor (an M02 restart lands it on the drain
   * grate 1.4 mm down) keeps the ground mode over that drop instead of showing the air pose (tail up) for a step or two.
   */
  private coyote: number = COYOTE;
  private fallSpeed = 0;
  /** The jump's gravity of the last free move step (m/s2, down): the animator lets the tail fall with the body (P2-127). */
  private airGravity = 0;
  private airSprint = false;
  /** Horizontal momentum (m/s, world x and z): eased toward the stick, skids to a stop (P2-057, `stepVelocity`). */
  private vel: V2 = [0, 0];
  /** Facing driven presets (P2-102): the S curve speed up state, the turn under way (reversal, in place) and its side. */
  private groundAcc = 0;
  private turnKindNow: TurnKind = 'none';
  private turnPrev: TurnKind = 'none';
  private turnSide = 1;
  /** The jump in progress: what kind (for its gravity), whether the release cut it, how long it was held, where it started. */
  private jumpKind: JumpKind = 'none';
  private jumpCut = false;
  private jumpReleased = false;
  private jumpHeld = 0;
  /** P2-103: how long the button was held from the press when it was let go (-1: still held), and the gather's length (s). */
  private relHeld = -1;
  private gatherDur = 0;
  private takeoffY = 0;
  private takeoffSpeed = 0;
  /** Seconds since the rat last had support, and the double jumps left in this air time. */
  private airT = 0;
  private airJumps = 1;
  /** A jump press is kept this long (s) for the landing frame (jump buffer); a press is used once. */
  private bufferT = 0;
  private jumpFresh = true;
  /** Highest feet height since the last support (fall height of the next landing). */
  private peakY = 0;
  /** P2-065: the last step was in the ground mode without ground under it (a short drop inside the coyote time). */
  private coyoteAir = false;
  /** P2-065: seconds of climbing movement since the last climb noise pulse. */
  private climbNoiseT = 0;
  /** P2-065: this skid stop already scuffed (one pulse per stop; re-armed once the rat is slow or the stick is held). */
  private skidDone = false;
  /** Grounded feet heights of the last few steps, as [step, y] (the support a fall is measured from). */
  private readonly supportHist: Array<[number, number]> = [];
  private stepN = 0;
  /** Landing aftermath (P2-058): roll (velocity carried), crouch (slowed), hard stun, knocked out. */
  private rollT = 0;
  private rollVel: V2 = [0, 0];
  /** P3-009: a slip on steel balls: time left, the sliding speed, the swing of the body (rad/s), slips so far. */
  private slipT = 0;
  private slipVel: V2 = [0, 0];
  private slipSpin = 0;
  private slips = 0;
  /** P4-004: how fast the slip's slide slows (m/s2): the balls' `SLIP.decel` or the wet floor's `WET.slipDecel`. */
  private slipDecel: number = SLIP.decel;
  /** P4-004 wet tiles: the floor under the feet is a wet one (this grounded step), and the slip under way is a wet one. */
  private onWet = false;
  private slipWet = false;
  /** P4-004: after a wet slip ends, no new one for this long (s): a turn held through it does not chain slips. */
  private wetSlipCool = 0;
  /** P4-004: the wet landing slide (`landSlide`): time left, its slowing, its velocity; a roll's waits for the roll to end. */
  private landSlideT = 0;
  private landSlideA = 0;
  private landSlideVel: V2 = [0, 0];
  private landSlidePending: number | null = null;
  private crouchT = 0;
  private stunT = 0;
  private knockedOut = false;
  private knockCauseNow: 'fall' | 'volume' | 'health' = 'fall';
  /** P3-006: hits taken by this player (flinches and the knock out), for the probe. */
  hurts = 0;
  private lastLanding: PlayerLanding | null = null;
  private flipT = 0;
  private speedFx = 0;
  /** Dust puffs behind the hind feet at a gallop (world space, added to the scene next to `object`). */
  readonly dust = new DustPuffs();
  /** P2B-015: claw foley (foot plants, landings, skids, climbs, ledges, wading, gnawing, squeezing). */
  readonly foley = new PlayerFoley(() => this.ctx?.bus ?? null);
  private strideCycle = -1;
  /**
   * Body weight (P2-103, `bodyWeight.ts`): bank, lean, gathers and follow-through, stepped on the sim clock in `postStep`
   * and drawn by the animator (`RatMotion.body`). The movement probe reads it.
   */
  readonly body = newBodyWeight();
  /** Jump gather (P2-103): steps of the gather under way (0: none), the step it is on (1-based), and the press time carried into the jump. */
  private gatherN = 0;
  private gatherK = 0;
  private heldAtTakeoff = 0;
  private relPending = -1;
  /** Landing recovery left (s): speed capped at `BODY.recover.cap` (P2-103). */
  private recoverT = 0;
  /** The squash depth of the last normal landing (mm, the land_squash clip's hips drop times its gain) for the probe. */
  private squashMm = 0;
  /** The move stick tilt read this step (the body weight's run gather). */
  private stickNow = 0;
  /** Horizontal speed added by a wall kick, fading out (m/s along x, z). */
  private kick: [number, number] = [0, 0];
  /**
   * P3-002 wall kick: the wall touched in the air (the kick window runs from the touch), the wall last kicked off and how
   * long it stays locked (s), the stick lock after a kick (s), and the horizontal move the last free step wanted (m/s).
   */
  private wallTouch: WallTouch | null = null;
  private kickLock: { hit: WallHit; t: number } | null = null;
  /** P5-078: the one-time chimney hint (hops with no kick), and the clock to its next chimney sense. */
  private kickHint = newKickHint();
  private kickHintT = 0;
  private kickCtl = 0;
  private pushDir: [number, number] = [0, 0];
  /**
   * P5-076: a jump pressed in the air is kept this long for a wall kick (`MOVE.wallKick.buffer`), and the chimney flight:
   * the way across (`dir`), the least speed along it (m/s), the wall it flies at and its age (s).
   */
  private kickBufT = 0;
  private chimneyFlight: { dir: [number, number]; along: number; to: WallHit; t: number } | null = null;
  /** P5-078: a chimney flight that cleared the top of the wall ahead lands on that top (`senseTopLand`). */
  private topLand: TopLand | null = null;
  /** P5-082: seconds left of the hold on a chimney top (or floor) after a flight or a top landing: a jump goes straight up. */
  private topHoldT = 0;
  /** P5-082: the top landing a hold began from: a rat that touched down on the lip goes on in to its stop depth. */
  private topSettle: TopLand | null = null;
  /** P2-022: the speed a flow zone carries the rat at (m/s along x, z), easing to the water's flow and fading out of it. */
  private waterCarry: [number, number] = [0, 0];
  /** P2-022: the water at the feet this step (wading), or null. */
  private wading: WaterSample | null = null;
  /** P4-005: the wind gust's push on the ground (m/s along x, z, eased) and the gust at the feet this step. */
  private gustCarry: [number, number] = [0, 0];
  private gustNow: GustAt | null = null;
  /** P6-023: a typhoon push went over a rim this long ago at most (s left): the rat leaving the floor now was blown off. */
  private gustOverT = 0;
  private gustOverZone = '';
  /**
   * P4-012 swimming: the water under the feet this step (its surface, the floor under it and the depth between, sensed in
   * ground, air and swim), the edge a climb out pulls up onto, the drown pip clock and the paddle stroke phase (0..1).
   */
  private swimWater: { surface: number; floor: number | null; bed: number } | null = null;
  private swimOutLedge: LedgeHit | null = null;
  private readonly swimClock: SwimClock = { drownT: 0 };
  private strokePhase = 0;
  private climbLock = 0;
  private ledgeLock = 0;
  /** P2-175: the rim a rising jump is held at (the lip catch) last step, or null; the stick held toward the facing then. */
  private lip: LipHit | null = null;
  private lipStick = false;
  /**
   * P2-176: the run a lip hold took out (speed toward the rim's face, its top and outward normal), given back once the feet
   * rise over the top with the stick still held, so the rat carries on onto the top instead of landing perched on its
   * corner with no speed (it then slid off a 14 cm spice board). Cleared on landing, a verb or a teleport.
   */
  private lipCarry: { top: number; normal: [number, number]; speed: number } | null = null;
  /** P2-179: the way back onto the top while perched on its corner (`sensePerch`), or null. */
  private perch: [number, number] | null = null;
  /**
   * The climb: the climbable (a pole's face toward the rat, P2-062) and where on it. On a pole `pole` holds the pole, its
   * state and the latched circling direction (`dir`, +1 when stick right turns theta up, 0 while the stick is centred);
   * `from` and `t` ease the feet from where the grab caught them onto the climb line (`CLIMB.catch`).
   */
  /** `stick`: the stick direction that is "up" on this climb (P2-171, latched at the grab: `climbStickLatch`). */
  private climbing: { c: Climbable; s: ClimbState; pole?: { p: ClimbPole; s: PoleState; dir: number }; from: Vec3Tuple | null; t: number; stick: [number, number] } | null = null;
  /** P2-171: the raw move stick of this step (the climb's up latch is taken from it at the grab). */
  private stickRaw = { x: 0, y: 0 };
  /** One face object per pole (P2-062), so the surface follow keeps the same climbable while the rat circles. */
  private readonly poleFaces = new Map<string, Climbable>();
  /** The climbable a climb_top mantle goes over (P2-081: the surface follow keeps arching the body over its edge). */
  private mantleClimb: Climbable | null = null;
  /** P2-081: the climbable the visual spine is following (walking up to it, on it, over its top). */
  private readonly surfaceDriver: ClimbSurfaceDriver;
  private readonly ratGround: GroundFn;
  private hanging: Hang | null = null;
  /** The ledge a pull up goes over (P2-109, debug read). */
  private mantleLedge: LedgeHit | null = null;
  /** In the air, a ledge this jump will catch (P2-109, the look only): the drawn body reaches onto its face already. */
  private reachLedge: { hit: LedgeHit; look: Climbable } | null = null;
  private mantle: Mantle | null = null;
  /**
   * P2-151: hang framing weight (0..1, eased on the sim clock) and the face's normal. Hanging, the drawn body lies down the
   * face under the feet (which are at the top), so the camera frames a point `HANG_CAM.drop` m under the feet and
   * `HANG_CAM.out` m off the face; the pull up eases it back to the feet as the body comes up over the edge.
   */
  private hangCam = 0;
  private hangCamN: [number, number] = [0, 0];
  private readonly camFeet = new THREE.Vector3();
  private readonly camTube = new THREE.Vector3();
  private squeezing: { entry: SqueezeEntry; p: SqueezeProgress } | null = null;
  /** P2-061: on a balance line (the line, where along it, speed, lean), the last step's way off it, and the re-snap lock (s). */
  private balancing: BalanceState | null = null;
  private balanceStep: BalanceStep = { off: 0, end: false, turn: 0 };
  private balanceLock = 0;
  /**
   * P2-063 cord swing: the pendulum (`swing.ts`), the feet where the grab caught them and the catch ease (0..1), the swing
   * angle and grip of the step before (the render interpolates the body's tilt between them), and whether the last step
   * asked to let go at the bottom. `cordLock`: the cord just let go of, not taken again for `MOVE.swing.lock` s.
   */
  private swinging: { s: SwingState; from: Vec3Tuple; c: number; prevTheta: number; drop: boolean; catchT?: number; p0?: number; land?: 1 | -1 | 0; held?: number | null; yaw0?: number; minArc?: number } | null = null;
  private cordLock: { id: string; t: number } | null = null;
  /** The drawn swing tilt (rad, + forward) and the swing clip's time (s), eased back to upright after a release. */
  private swingPitch = 0;
  private swingClipT = 0;
  /**
   * P3-017 Thread-Line: the gadget equipped (and owned; `setGadget`), a press used once; what it would fire at now (the
   * prompt); the line in flight (`t` s of `MOVE.thread.fire`); the line holding the rat (a hook's, or the loop on a zip
   * line: a swing cord made at run time and its remover); the slide down a zip line (`dir` +1 when downhill is along the
   * line, the whirr's clock, `end` when it ran out or hit something).
   */
  private gadget: string | null = null;
  /** P3-018: the hook range (m) from the save's upgrades (Denki's Long line: 4 m), or the base `MOVE.thread.range`. */
  private hookRange: number = MOVE.thread.range;
  private gadgetFresh = true;
  private threadAim: ThreadAim | null = null;
  private threadFire: { aim: ThreadAim; t: number } | null = null;
  private threadHold: { cord: SwingCord; remove: () => void; kind: 'hook' | 'zip'; pending: boolean } | null = null;
  private zipping: { line: ZipLine; z: ZipSlide; dir: number; whirrT: number; end: boolean } | null = null;
  /** The drawn line reeling back after a let go (render clock): toward the paws from `to`, `k` 1 to 0. */
  private threadBack: { to: Vec3Tuple; k: number } | null = null;
  /** The paws on the last drawn pose (between the front paws), while a line is in flight or reeling back. */
  private pawsNow: Vec3Tuple | null = null;
  /** P6-030: braced on the tail hold's line (`setLineBrace`). */
  private lineBraced = false;
  private lineHaul = false;
  /** The held cord's grip for the cord view (world m, from the last drawn pose): paws, hind feet, or null. */
  private gripNow: { id: string; paws: Vec3Tuple; feet: Vec3Tuple; d: number } | null = null;
  /**
   * P2-064 slides: the ride (where on the slide, its speed, the lean), the last step's result (the low end reached, and
   * whether a floor is there to run out onto), the re-catch lock after leaving one (s), the run out's ease left (s), and the
   * drawn body's pitch onto the slope (rad, + nose down, eased on the render clock).
   */
  private sliding: SlideState | null = null;
  private slideStep: SlideStepResult = { end: false, over: 0 };
  private slideDrop = false;
  private slideLock = 0;
  private runOutT = 0;
  private slidePitch = 0;
  /** P2-064 spring launchers: the last one fired (id, sim step) and how many fired, for the probe. */
  private lastLaunch: { id: string; step: number; vel: Vec3Tuple } | null = null;
  launches = 0;
  private gnawing: Gnawable | null = null;
  /** P6-051: the chew under way: its set, its clip and the spot the body is drawn to. */
  private chew: { set: GnawSet; clip: string; spot: { x: number; z: number; yaw: number; dist: number } } | null = null;
  /** P6-051: seconds the HUD keeps the goal ring off after a rescue. */
  private goalRingOffT = 0;
  /** P6-051: the release beat of a rescue: time left (s), the rat it frees and where the look goes. */
  private gnawBeat: { left: number; who: string; cam: { yaw: number; arm: number; pitch: number; close: number; rate: number } } | null = null;
  private readonly gnawProgress = new Map<string, GnawProgress>();
  private carried: Prop | null = null;
  /** Hide verb: the spot chosen with interact (taken on the next mode decision), and the spot the rat is tucked into. */
  private hideRequest: HideSpot | null = null;
  private hiding: { spot: HideSpot; t: number; from: Vec3Tuple; armed: boolean; yaw0: number; yaw1: number } | null = null;
  /** Smoothed 0..1 tuck of the hide pose, and the same as the camera framing input. */
  private tuck = 0;
  /** An interact press is used up until a step sees the action released (a frame with several fixed steps keeps `pressed` true). */
  private interactFresh = true;
  /** This step's interact press is the one that left a hiding place: it must not start anything else. */
  private interactSpent = false;
  /** P5-027: a hold to use under way (a valve wheel: interact held 3 s). */
  private readonly holdUse = new HoldUse();
  /**
   * P5-096: the wheel turn (`WHEEL_DRAW`): how far (0..1, this step and the last) the body is drawn from the feet to the
   * spot in front of the wheel, the spot and the facing that looks at the wheel, whether the clip plays, and the drawn
   * body's speed this step (the gait steps while it moves). Looks only: the capsule and the camera's feet stay put.
   */
  private wheelW = 0;
  private wheelWPrev = 0;
  private wheelSpot: { x: number; z: number; yaw: number; dist: number } | null = null;
  private wheelClip = false;
  private wheelGlide = 0;
  /** The wheel draw weight of the frame drawn last (0 off a wheel). */
  private wheelDrawn = 0;
  private squeakCooldown = 0;
  private focusId: string | null = null;
  private focusPrompt: string | null = null;
  /** P2-030: the gnawable in reach this step (the HUD shows "Gnaw" over it when nothing to interact with is). */
  private gnawSeen: Gnawable | null = null;
  private readonly steps = new StepCounter();
  private style: MoveStyle = 'walk';
  /** Smoothed 0..1 flatten amount while squeezing. */
  private flatten = 0;
  /** Smoothed climb tilt 0..1. */
  private tilt = 0;
  /**
   * P2-062: on a leaning pole (a broom) the whole drawn rat tilts so its up is the pole's axis (`leanW` eased 0..1 toward
   * the last leaning axis `leanAxis`): the climb pose is drawn along the handle, not standing upright beside it.
   */
  private leanW = 0;
  private readonly leanAxis = new THREE.Vector3(0, 1, 0);
  private readonly leanQ = new THREE.Quaternion();
  private readonly yawQ = new THREE.Quaternion();
  private surface: Surface = 'concrete';
  /** Rear up (P2-056, `rear.ts`): hold or tap `rear` on the ground. */
  private rear: RearState = newRear();
  /** P3-013 combat verbs (`combat.ts`): the act under way (dodge, bite, lunge, recovery), and a press used once each. */
  private readonly combat: CombatState = newCombat();
  private dodgeFresh = true;
  /** P4-067: the rat the soft lock picked last (a near tie keeps it; the HUD's target ring). */
  private lockId: string | null = null;
  private attackFresh = true;
  /** P5-011: the rat a takedown holds still now (released if the act ends before its bite), and the Takedown prompt's rat. */
  private tdSeized: string | null = null;
  private takedownPrompt: { id: string; pos: Vec3Tuple } | null = null;
  /** P3-013: hits this player landed (bites and lunges), for the probe. */
  combatHits = 0;
  /**
   * P5-012 bottle-cap shield (`systems/shield.ts`): the guard, the perfect block window from the save (Denki's Wider parry
   * window: 0.3 s), a blocked lunge's shove back (direction, time into it), the heading to the soft lock's rat (the guard
   * squares up to it), the drawn guard weight (render clock) and the cap and floor arc (`ShieldGear`).
   */
  private readonly shield: ShieldState = newShield();
  private parryWin: number = SHIELD.perfect;
  private shove: { dir: [number, number]; t: number } | null = null;
  private lockYaw: number | null = null;
  private guardW = 0;
  private readonly shieldGear: ShieldGear;
  /**
   * P5-016 the magnet charm: its pull range (Denki's Stronger pull: 4.5 m), the item it would pull now (the prompt), and the
   * pull under way: the item taken out of the prop world flies `MAGNET.pull` s from where it lay (`from`) to the mouth or its
   * marked drop (`to`; the mouth is read live), flat while still in a grille (`flatTo`), drawn in `root`.
   */
  private pullRangeM: number = MAGNET.range;
  private magnetAim: PullAim | null = null;
  private pulling: { aim: PullAim; prop: Prop; t: number; tPrev: number; from: Vec3Tuple; to: Vec3Tuple; land: 'mouth' | 'drop'; flatTo: number; root: THREE.Object3D | null; q0: THREE.Quaternion } | null = null;
  private readonly magnetGear: MagnetGear;
  private readonly pullV = new THREE.Vector3();
  private readonly pullQ = new THREE.Quaternion();

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly input: InputManager,
    feet: [number, number, number],
    yaw: number,
    variant: RatVariantId = 'haru',
    private ctx: VerbContext | null = null,
    /** P7-098: a model of `variant` built ahead (a connector trip's background build), so the swap does not build one. */
    model: RatModel | null = null,
  ) {
    this.controller = physics.createRat(feet, 'player');
    this.rig = new CameraRig(physics, yaw);
    // P4-055: the hide peek judges its lines against drawn meshes too (umbrellas, signs, cloth have no colliders).
    this.rig.drawnBlocked = (a, b) => (this.drawnOccluders ? this.drawnOccluders.segmentHit(a, b) !== null : false);
    this.facing = yaw;
    this.cur = new THREE.Vector3(...feet);
    this.prev = this.cur.clone();
    this.model = model ?? new RatModel(variant);
    this.animator = new RatAnimator(this.model);
    this.animator.clipClock = 'step';
    this.idle = new IdleLife({ clips: this.animator.clips, face: this.animator.face, bus: () => this.ctx?.bus ?? null, feet: () => [this.cur.x, this.cur.y, this.cur.z], facing: () => this.facing });
    this.model.tailCollide = makeTailCollide(physics);
    // P2-054: feet plant on (and the tail lies on) the real colliders, found by short rays down.
    this.ratGround = makeRatGround(physics);
    // P2-061: on a balance line the feet stand on the line itself (its round top), not on the floor far under it.
    this.animator.setGround((x, z, y) => this.footGround(x, z, y));
    this.surfaceDriver = new ClimbSurfaceDriver(this.animator.surface, this.model.params.scale);
    this.listen(ctx);
    this.object.add(this.model.object);
    this.shieldGear = new ShieldGear(this.object, this.model);
    this.magnetGear = new MagnetGear(this.object, this.model);
    this.object.rotation.order = 'YXZ';
    this.object.position.copy(this.cur);
    this.object.rotation.y = yaw;
  }

  /** P6-003 debug (`region('ratIdle', {wet})`): sets the wet coat, returns the idle's state. */
  idleDebug(wet?: number): ReturnType<IdleLife['info']> {
    if (wet !== undefined) this.idle.coat.level = wet;
    return this.idle.info();
  }

  /** Swaps the world the verbs act on (region reload keeps the player object). */
  setContext(ctx: VerbContext | null): void {
    this.ctx = ctx;
    this.listen(ctx);
  }

  /** P2B-015: the claw foley of this step (`PlayerFoley`): every foot the gait planted since the last frame. */
  /**
   * P4-072 probe: the lowest vertex of the carried thing's meshes over the drawn feet (m), null with an empty mouth.
   * Whisker lines are left out (they may brush the floor). Skinned parts use their bones as posed now. Debug only: it
   * visits every vertex.
   */
  carryLow(): number | null {
    if (!this.carried) return null;
    const load = this.carried.spec.mesh;
    load.updateMatrixWorld(true);
    let low = Infinity;
    const v = this.gaitBox.min;
    load.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const pos = mesh.isMesh ? mesh.geometry?.getAttribute('position') : undefined;
      if (!pos) return;
      const sk = o as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh) sk.skeleton.update();
      for (let i = 0; i < pos.count; i++) low = Math.min(low, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
    });
    return Number.isFinite(low) ? low - this.object.position.y : null;
  }

  /** P4-072: starts (or stops) the sprint gait probe. */
  setGaitProbe(on: boolean): void {
    this.gaitProbe = on ? new GaitRecorder() : null;
    this.gaitProbeSeen = this.animator.loco.planner.downs;
  }

  /** P4-072: one animator frame into the gait probe (state, drawn speed, sprint, feet in stance and this frame's touch downs). */
  private recordGait(dt: number): void {
    const pl = this.animator.loco.planner;
    const fresh = pl.downs - this.gaitProbeSeen;
    this.gaitProbeSeen = pl.downs;
    const downs: { foot: number; t: number }[] = [];
    const evs = pl.events;
    for (let k = evs.length - 1; k >= 0 && downs.length < fresh; k--) {
      const e = evs[k] as (typeof evs)[number];
      if (e.kind === 'down') downs.push({ foot: e.foot, t: e.t });
    }
    const v = this.animator.loco.vel;
    const ik = this.animator.loco.weight > 0.5 && pl.initialised;
    const carryLow = this.carryLow();
    this.gaitProbe?.frame({ state: this.animator.state, speed: Math.hypot(v.x, v.z), sprinting: this.sprinting && (this.mode === 'ground' || this.mode === 'balance'), skid: this.turnKindNow === 'skid' || this.animator.clips.weightOf('skid') > 0.02, carryLow, stance: ik ? pl.feet.map((f) => f.stance) : null, downs, dt, at: () => ({ pos: this.pos3().map((x) => Math.round(x * 1000) / 1000), why: `ik ${this.animator.loco.weight.toFixed(2)} planner ${pl.initialised} mode ${this.mode} clips ${this.animator.clips.bodyWeight().toFixed(2)} grounded ${this.controller.grounded}` }) });
  }

  private foleyPlants(): void {
    const pl = this.animator.loco.planner;
    const fresh = pl.downs - this.foley.seenDowns;
    this.foley.seenDowns = pl.downs;
    if (fresh <= 0) return;
    const f = this.foley;
    f.stats.plants += fresh;
    const onLine = this.mode === 'balance' && this.balancing !== null;
    const grounded = this.mode === 'ground' && this.controller.grounded;
    if (f.muted || !(grounded || onLine) || !this.ctx) {
      f.stats.gated += fresh;
      return;
    }
    const gain = SPEED_GAIN[speedClass(this.animator.state)];
    // The newest `fresh` touch downs, oldest first (the planner keeps its last 64 events).
    const evs = pl.events;
    let k = evs.length - 1;
    const downs: number[] = [];
    while (k >= 0 && downs.length < fresh) {
      if ((evs[k] as (typeof evs)[number]).kind === 'down') downs.push(k);
      k--;
    }
    f.stats.gated += fresh - downs.length;
    for (let i = downs.length - 1; i >= 0; i--) {
      const t0 = foleyNow();
      const p = (evs[downs[i] as number] as (typeof evs)[number]).pos;
      const pos: Vec3Tuple = [p.x, p.y, p.z];
      f.stats.steps++;
      if (onLine && this.balancing) {
        f.play(BALANCE, pos, gain * BALANCE_GAIN, this.balancing.line.surface, t0);
        continue;
      }
      if (this.wading) {
        f.play(WADE, pos, gain, 'water', t0);
        continue;
      }
      const g = this.physics.groundBelow(p.x, p.y, p.z);
      const s = f.surfaceAt(p.x, p.y, p.z, g.surface, g.wet);
      f.play(stepBase(s), pos, gain, s, t0);
    }
  }

  /**
   * P2B-015 debug bench (read only for the game: it plays `n` footsteps at the feet): wall ms of `n` surface rays, then of
   * `n` footstep sounds (pick, jitter, emit, the bus's start), each timed as one block so the timer's coarse steps do not
   * matter.
   */
  foleyBench(n: number): { n: number; rayMs: number; soundMs: number; perStepMs: number } {
    const f = this.pos3();
    let s: Surface = 'tile';
    const t0 = foleyNow();
    for (let i = 0; i < n; i++) s = this.physics.surfaceBelow(f[0] + (i % 7) * 0.001, f[1], f[2]);
    const t1 = foleyNow();
    const fs = this.foley.surfaceAt(f[0], f[1], f[2], s);
    for (let i = 0; i < n; i++) this.foley.play(stepBase(fs), f, 0.35, fs);
    const t2 = foleyNow();
    const r = (x: number): number => Math.round(x * 10000) / 10000;
    return { n, rayMs: r((t1 - t0) / n), soundMs: r((t2 - t1) / n), perStepMs: r((t2 - t0) / n) };
  }

  /** P2B-015: one claw scuff on what the rat climbs (a pole or pipe rings, cloth rustles): the grab, then one a second. */
  private climbScuff(): void {
    if (this.foley.muted || !this.climbing) return;
    this.foley.play(climbBase(this.climbing.c.kind), this.pos3(), 0.7, this.climbing.c.kind);
  }

  /** P2B-015: the landing's foley: by kind (a roll and a hard landing have their own), louder from higher. */
  private foleyLand(kind: LandingKind, height: number, soft: boolean, lineSurface?: Surface): void {
    const t0 = foleyNow();
    const pos = this.pos3();
    const s = lineSurface ?? this.foley.surfaceAt(pos[0], pos[1], pos[2], this.surface, this.onWet);
    const gain = landGain(height) * (soft ? 0.6 : 1);
    if (kind === 'roll') this.foley.emit('sfx_rat_land_roll', pos, gain, s, t0);
    else if (kind === 'hard') this.foley.emit('sfx_rat_land_hard', pos, gain, s, t0);
    else this.foley.play(landBase(s), pos, gain, s, t0);
  }

  /**
   * P2-055: the head turns toward noises the rat hears (not its own). P2-105: impacts shake the camera: a stomp's contact
   * or a heavy prop knock within `SHAKE.range` of the rat, a hit on the rat.
   */
  private listen(ctx: VerbContext | null): void {
    this.unlisten?.();
    // P2B-015: the region's floor for the claw foley (and whether a cutscene plays: then no footsteps).
    this.foley.env = ctx?.foley ?? null;
    if (!ctx) {
      this.unlisten = null;
      return;
    }
    const offs = [

      // P6-003: Haru's face follows the emotion of the line he says; he does not wash while a rat talks to him (a human's
      // bark is not talk: it must not drop the tense pose).
      ctx.bus.on('dialogue:line', (e) => {
        const seconds = e.seconds ?? 2;
        if (e.speaker === 'haru') {
          const line = e.dialogue ? loadedDialogue(e.dialogue)?.lines[e.index] : undefined;
          this.idle.say(faceForEmotion(line?.emotion), seconds);
        } else if (!e.dialogue?.includes('_bark_')) this.idle.say('neutral', seconds);
      }),
      ctx.bus.on('dialogue:end', () => this.idle.hush()),
      ctx.bus.on('noise:emit', (e) => {
        // P4-011: the kitten's bell rings on every step it takes behind him: not worth a look each time (its mew is).
        if (e.source === 'player' || e.kind === 'bell') return;
        this.looks.hear({ x: e.pos[0], y: e.pos[1], z: e.pos[2] }, this.lookClock);
        if (e.kind === 'knock' && e.radius >= SHAKE.knockRadius && !(e.source ?? '').startsWith('human:')) this.feelImpact(e.pos);
      }),
      ctx.bus.on('ai:attack', (e) => {
        if (e.phase !== 'contact') return;
        if (e.hit) this.feelImpact(this.pos3());
        else if (e.spot) this.feelImpact(e.spot);
      }),
    ];
    this.unlisten = () => offs.forEach((off) => off());
  }

  /** Camera shake for an impact at `at` (world m): a stomp, a hit, a heavy prop landing near (P2-105, `impactShake`). */
  feelImpact(at: Vec3Tuple): number {
    const f = this.pos3();
    const k = impactShake(Math.hypot(at[0] - f[0], at[2] - f[2]), activeMove().cam);
    this.shakeCamera(k);
    return k;
  }

  /** P7-196: camera shakes asked for (`asked`) and started (`started`); the cameraSettings probe reports them. */
  readonly shakeStats = { asked: 0, started: 0 };

  /**
   * Starts a camera shake of `strength` unless it is 0, the Camera shake setting is off or (P7-196) Reduce motion is on (it
   * never cuts a stronger shake short).
   */
  private shakeCamera(strength: number): void {
    if (!(strength > 0)) return;
    this.shakeStats.asked++;
    if (settings.access.cameraShake === false || settings.access.reduceMotion) return;
    this.shakeStats.started++;
    this.rig.shake(strength);
  }

  /**
   * Picks what the head looks at this frame (P2-055): the rat she freed, the threat when tense, the pup carry's head up,
   * a cutscene's look at, then a fresh sound, a guard in sight, and the glance at the objective or an interactable.
   * P7-226: the glance is brief and subtle (`GlanceEnvelope`, `GLANCE_LOOK`): only in the cone ahead, in line of sight,
   * never while running or jumping, with the head taking part of the angle up to a turn limit; every change of target
   * turns through `LookBlend` instead of snapping.
   */
  private chooseLook(dt: number): void {
    this.lookClock += dt;
    const look = this.animator.look;
    const head = this.model.socketWorld('eyes', this.lookTmp);
    const eyes = { x: head.x, y: head.y, z: head.z };
    const old = glanceDebug.old;
    let want: LookPoint | null = null;
    let key = '';
    let glanceW = 0;
    // P6-051: through the release beat she looks at the rat she freed.
    const freed = this.gnawBeat ? (this.ctx?.ratPos?.(this.gnawBeat.who) ?? null) : null;
    const threat = this.idle.threat;
    if (freed) {
      want = { x: freed[0], y: freed[1] + 0.05, z: freed[2] };
      key = 'freed';
    } else if (this.mode !== 'ground' && this.mode !== 'air' && this.mode !== 'balance') {
      want = null;
    } else if (threat && this.idle.director.tense) {
      // P6-003: tense, he watches the threat (a cat too, which `humans` leaves out).
      want = { x: threat[0], y: threat[1] + LOOK_PICK.guardHeight, z: threat[2] };
      key = 'threat';
    } else if (this.carried?.spec.carry?.itemId === 'pup') {
      // P4-012: a pup held by the scruff: the head stays up (looking ahead and up) so the pup hangs clear of the floor.
      const f = forwardOf(this.facing);
      want = { x: head.x + f[0] * 0.35, y: head.y + 0.16, z: head.z + f[1] * 0.35 };
      key = 'pup';
    } else {
      const sc = this.model.params.scale;
      const guards = (this.ctx?.humans?.() ?? []).map((h) => ({ x: h[0], y: h[1], z: h[2] }));
      const items = this.interactables()
        .filter((i) => i.enabled?.() !== false)
        .map((i) => ({ x: i.pos[0], y: i.pos[1], z: i.pos[2] }));
      // A cutscene's look at (P2-032) is a held look under the rules it was framed with (no glance, no sight check).
      const held = this.ctx?.lookAt?.() ?? null;
      const obj = held ?? this.ctx?.objective?.() ?? null;
      const canGlance = (this.mode === 'ground' || this.mode === 'balance') && !this.sprinting && this.animator.state !== 'run';
      const pick = this.looks.pick(this.lookClock, { pos: eyes, yaw: this.facing }, guards, items, sc, obj ? { x: obj[0], y: obj[1] + 0.03, z: obj[2] } : null, {
        sees: (p) => this.lookSees(eyes, p, sc),
        glance: canGlance,
        old: old || held !== null,
      });
      const glancePick = !old && held === null && pick && (pick.kind === 'objective' || pick.kind === 'interactable') ? pick : null;
      glanceW = this.glance.step(dt, glancePick !== null);
      if (glancePick) {
        this.glancePoint = { ...glancePick.pos };
        this.glanceKind = glancePick.kind;
      }
      if (pick && !glancePick) {
        want = pick.pos;
        key = pick.kind;
      } else if (this.glance.active && this.glancePoint) {
        want = this.glancePoint;
        key = this.glanceKind;
      }
    }
    const isGlance = !old && want !== null && (key === 'objective' || key === 'interactable');
    look.weight = isGlance ? glanceW : 1;
    look.gain = isGlance ? GLANCE_LOOK.gain : 1;
    look.limit = isGlance ? GLANCE_LOOK.turnLimit : LOOK.maxYaw;
    const at = old ? want : this.lookBlend.step(dt, eyes, want, key, this.model.params.scale);
    this.lookKind = at ? key : null;
    look.target = at ? (look.target ?? this.lookTarget).set(at.x, at.y, at.z) : null;
  }

  /** P7-226: a clear line from the eyes to `p` (lifted `losLift`); a hit within `losSlack` of it is the target itself. */
  private lookSees(eyes: LookPoint, p: LookPoint, scale: number): boolean {
    const dx = p.x - eyes.x;
    const dy = p.y + GLANCE_LOOK.losLift * scale - eyes.y;
    const dz = p.z - eyes.z;
    const L = Math.hypot(dx, dy, dz);
    if (L < 0.05 * scale) return true;
    const hit = this.physics.raycastWorld(eyes, { x: dx / L, y: dy / L, z: dz / L }, L);
    return hit === null || hit.toi >= L - GLANCE_LOOK.losSlack * scale;
  }

  /**
   * P6-003: the idles (`idleLife.ts`), one fixed step at a time at the top of `preStep`, so input cancels on the step it
   * arrives. Anything that owns the rat (a verb, a body clip, sneak, a carry, a fight, a cutscene) makes him not free.
   * The look stick does not count as input: a player may orbit the camera to watch him wash.
   */
  private stepIdleLife(dt: number): void {
    const I = this.input;
    const mv = I.axis('move');
    const quiet = Math.hypot(mv.x, mv.y) < 0.05 && !IDLE_INPUTS.some((a) => I.pressed(a));
    const c = this.animator.clips;
    const free =
      quiet &&
      this.mode === 'ground' &&
      this.controller.grounded &&
      this.velocity < 0.05 &&
      !this.sneaking &&
      !this.sprinting &&
      this.carried === null &&
      !this.rear.up &&
      Math.max(this.flatten, this.tuck) < 0.02 &&
      !this.knockedOut &&
      this.forcedState === null &&
      this.forcedCower === 0 &&
      !this.shield.up &&
      !this.foley.muted &&
      (this.ctx?.fightThreat?.() ?? null) === null &&
      (this.idle.owning || c.bodyWeight() < 0.05);
    const f = this.cur;
    this.idle.step(dt, {
      free,
      swimming: this.mode === 'swim',
      wetFloor: () => {
        const s = this.foley.surfaceAt(f.x, f.y, f.z, this.surface, this.onWet);
        return s === 'water' || s.endsWith('_wet');
      },
      threats: () => this.ctx?.threats?.() ?? [],
      at: [f.x, f.y, f.z],
      scale: this.model.params.scale,
    });
  }

  /**
   * P7-226 probe: what the head looks at and how far it is turned. `head` is the skull's direction against the body's
   * facing (deg, yaw in the facing's sense, pitch + up); `turn` the look layer's own share of it (deg); `kind` the pick.
   */
  lookInfo(): { kind: string | null; glance: { phase: string; w: number }; target: number[] | null; strength: number; turn: [number, number]; head: [number, number]; facing: number } {
    const look = this.animator.look;
    const d = this.model.bone('skull').getWorldDirection(new THREE.Vector3());
    let yaw = Math.atan2(d.x, d.z) - this.facing;
    yaw -= Math.PI * 2 * Math.round(yaw / (Math.PI * 2));
    const deg = (r: number): number => Math.round((r * 1800) / Math.PI) / 10;
    return {
      kind: look.target ? this.lookKind : null,
      glance: { phase: this.glance.phase, w: Math.round(this.glance.w * 1000) / 1000 },
      target: look.target ? look.target.toArray().map((x) => Math.round(x * 1000) / 1000) : null,
      strength: Math.round(look.strength * 1000) / 1000,
      turn: [deg(look.yaw * look.strength), deg(-look.pitch * look.strength)],
      head: [deg(yaw), deg(Math.asin(Math.max(-1, Math.min(1, d.y))))],
      facing: Math.round(this.facing * 1000) / 1000,
    };
  }

  private unlisten: (() => void) | null = null;
  readonly looks = new LookChooser();
  /** P7-226: the objective glance's envelope, the look point's blend over a change of target, and the glance's point. */
  private readonly glance = new GlanceEnvelope();
  private readonly lookBlend = new LookBlend();
  private glancePoint: LookPoint | null = null;
  private glanceKind: LookKind = 'objective';
  /** P7-226 probe: what the look target is now (the pick, `threat`, `freed`, `pup`, or a glance easing out). */
  private lookKind: string | null = null;
  private lookClock = 0;
  private readonly lookTmp = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();

  /** The ground the feet and the tail stand on: the balance line under them while balancing, else the colliders. */
  private footGround(x: number, z: number, y: number): GroundHit | null {
    const b = this.balancing;
    if (b && this.mode === 'balance') {
      const h = lineGround(b.line, x, z, y);
      if (h) return h;
    }
    return this.ratGround(x, z, y);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Events

  private pos3(): Vec3Tuple {
    const f = this.controller.feetPosition();
    return [f[0], f[1], f[2]];
  }

  private sfx(id: SfxId, loop?: 'start' | 'stop', surface?: string): void {
    this.ctx?.bus.emit('sfx:play', { id, pos: this.pos3(), ...(loop ? { loop } : {}), ...(surface ? { surface } : {}) });
  }

  private noise(kind: NoiseKind, radius: number, extra: { lure?: boolean } = {}): void {
    this.ctx?.bus.emit('noise:emit', { kind, pos: this.pos3(), radius, surface: this.surface, ...(extra.lure ? { lure: true } : {}), source: 'player' });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Fixed step

  /** Fixed step, before `physics.step`: reads input, decides the verb mode and queues the controller move. */
  preStep(dt: number): void {
    // Clip time runs on sim steps (P2-058): a clip started on step k is at (n - k) steps on step n whatever was rendered.
    this.animator.stepClips(dt);
    this.stepIdleLife(dt);
    // P6-030: braced on the tail hold's line the mouse steers the needle: the hold owns the view.
    if (!this.lineBraced) this.rig.applyLook(this.input.axis('look'), settings.camera);
    this.sneakWanted = nextSneak(this.sneakWanted, this.input.down('sneak'), this.input.pressed('sneak'), settings.controls.toggleSneak);
    this.squeakCooldown = Math.max(0, this.squeakCooldown - dt);
    this.climbLock = Math.max(0, this.climbLock - dt);
    this.ledgeLock = Math.max(0, this.ledgeLock - dt);
    this.balanceLock = Math.max(0, this.balanceLock - dt);
    this.slideLock = Math.max(0, this.slideLock - dt);
    if (this.cordLock) {
      this.cordLock.t -= dt;
      if (this.cordLock.t <= 0) this.cordLock = null;
    }
    this.kickCtl = Math.max(0, this.kickCtl - dt);
    if (this.kickLock) {
      this.kickLock.t -= dt;
      if (this.kickLock.t <= 0) this.kickLock = null;
    }

    if (!this.input.pressed('interact')) this.interactFresh = true;
    this.interactSpent = false;
    const mv = this.input.axis('move');
    this.stickRaw = { x: mv.x, y: mv.y };
    // P2-171: on a climb the stick is read in the frame latched at the grab (forward when the camera faced the surface).
    const climbAxes = (): { up: number; side: number } => (this.climbing ? climbStickAxes(mv, this.climbing.stick) : { up: mv.y, side: mv.x });
    // Move input is relative to the camera yaw locked when the direction started (P2-059): auto follow never bends the path.
    const refYaw = this.rig.moveYaw(mv.x, mv.y);
    const [fx, fz] = forwardOf(refYaw);
    const [rx, rz] = rightOf(refYaw);
    let dx = fx * mv.y + rx * mv.x;
    let dz = fz * mv.y + rz * mv.x;
    // P2-076 attempt 3: in a tube (a connector's pipe) a rat steering outward near the wall turns along the pipe instead,
    // so its snout never meets the curved wall (the nose stop then snapped the drawn body 0.15 m back toward the lens).
    if (this.mode === 'ground' && this.rig.tubeAimed) {
      const l0 = Math.hypot(dx, dz);
      if (l0 > 0.3) {
        const [sx, sz] = this.tubeSteer([dx / l0, dz / l0]);
        dx = sx * l0;
        dz = sz * l0;
      }
    }
    const len = Math.hypot(dx, dz);
    const mag = Math.min(1, len);
    const moveDir: [number, number] = len > 0.3 ? [dx / len, dz / len] : [0, 0];
    this.stickNow = mag;
    // A press is used once (a frame with several fixed steps keeps `pressed` true), then kept for the jump buffer.
    if (!this.input.pressed('jump')) this.jumpFresh = true;
    const jumpPressed = this.input.pressed('jump') && this.jumpFresh;
    if (jumpPressed) {
      this.jumpFresh = false;
      this.bufferT = MOVE.buffer;
      if (this.mode === 'air') this.kickBufT = MOVE.wallKick.buffer;
    }
    if (this.mode !== 'air') {
      // P5-078: a flight or top landing that ended off the air (the landing itself spends the speed across, `enter`).
      this.kickBufT = 0;
      this.chimneyFlight = null;
      this.topLand = null;
      if (this.mode === 'ground') this.topHoldT = Math.max(0, this.topHoldT - dt);
      else this.topHoldT = 0;
    } else this.topHoldT = 0;
    if (this.topHoldT <= 0) this.topSettle = null;
    const feet = this.pos3();
    // P4-005: the wind gust at the feet this step (the ground push and the lean on a line read it).
    this.gustNow = this.ctx?.gust?.(this.controller.feetPosition()) ?? null;
    this.landTimers(dt);
    this.checkKill(feet);
    const stunned = this.stunT > 0 || this.knockedOut;
    if (stunned) this.bufferT = this.kickBufT = 0;

    // Stamina: sprint only while moving on the ground, never while sneaking or with the mouth working.
    const footed = this.mode === 'ground' || this.mode === 'balance';
    // P2-062: the sprint climb (up only, not while sliding) spends stamina like a gallop.
    const climbSprint = this.mode === 'climb' && climbAxes().up > 0.15 && !this.input.down('sneak');
    // P5-012: the shield's guard (held `block`, the shield in the slot): up, no sprint, and the stamina does not refill.
    const guardStep = stepShield(
      this.shield,
      {
        want: this.gadget === SHIELD.id && this.input.down('block') && !this.knockedOut,
        // Like a dodge, the guard may cut a bite past its hit window or a lunge's recovery after a hit (not a miss's opening).
        can: this.mode === 'ground' && this.controller.grounded && !stunned && guardFree(this.combat) && this.gatherN === 0 && this.slipT <= 0 && this.rollT <= 0 && this.hideRequest === null,
        exhausted: this.stamina.exhausted,
      },
      dt,
    );
    if (guardStep.raised) {
      if (this.combat.act !== 'none') cancelCombat(this.combat);
      this.ctx?.bus.emit('player:shield', { phase: 'up', pos: feet });
    }
    if (guardStep.lowered) this.ctx?.bus.emit('player:shield', { phase: guardStep.dropped ? 'drop' : 'down', pos: feet });
    const wantsSprint = this.input.down('sprint') && guardLimits(this.shield.up).sprint && (climbSprint || (!this.sneakWanted && len > 0.1 && footed));
    const wasExhausted = this.stamina.exhausted;
    let sprintActive: boolean;
    if (this.mode === 'swim') {
      // P4-012: swimming drains the bar (more sprinting) and never refills it; at 0 a pip every 2 s.
      const sw = stepSwimStamina(this.stamina, this.swimClock, { dt, sprint: this.input.down('sprint') && len > 0.1 && !this.knockedOut });
      sprintActive = sw.sprintActive;
      if (sw.pip && !this.knockedOut) this.ctx?.bus.emit('player:damage', { n: 1, source: 'drown', pos: feet });
    } else {
      this.swimClock.drownT = 0;
      sprintActive = stepStamina(this.stamina, { dt, sprinting: wantsSprint, maxMul: this.tuning.staminaMaxMul, holdBreath: this.breathHold && !this.knockedOut });
      // P5-012: holding the guard is effort: the bar waits to refill as after a sprint.
      if (this.shield.up) this.stamina.delay = Math.max(this.stamina.delay, STAMINA.regenDelay);
    }
    if (wasExhausted !== this.stamina.exhausted) this.ctx?.bus.emit('stamina:exhausted', { exhausted: this.stamina.exhausted });
    this.sneaking = this.sneakWanted && footed;
    this.sprinting = sprintActive;

    // Coyote time: the ground mode and the jump survive a few frames after leaving a ledge.
    if (this.controller.grounded) this.coyote = COYOTE;
    else this.coyote = Math.max(0, this.coyote - dt);
    const supported = this.controller.grounded || (this.mode !== 'ground' && this.mode !== 'air');
    this.airT = supported ? 0 : this.airT + dt;

    // ---- Sense, then decide.
    const sense = noSense();
    const buffered = this.bufferT > 0 && !stunned;
    // On a slide (P2-064) a press is kept like on the floor: a jump pressed just before landing on one jumps on the catch.
    sense.jumpPressed = footed || this.mode === 'slide' ? buffered : jumpPressed;
    // P6-011: a tap jump carry (the oath scroll) has no double jump.
    sense.airJump = this.mode === 'air' && buffered && this.airJumps > 0 && this.airT >= MOVE.double.minAir && this.carried?.spec.carry?.tapJump !== true;
    sense.grounded = this.mode === 'ground' ? this.controller.grounded || this.coyote > 0 : this.controller.grounded;
    sense.carrying = this.carried !== null;
    sense.gnawHeld = this.input.down('gnaw');
    sense.gnawBeat = this.gnawBeat !== null;
    const world = this.ctx;
    // P4-012: the water under the feet (ground, air and swim): its surface, the floor under it and the depth between. Deep
    // enough (over 0.08 m) floats a walking rat, or a falling one once down at the float depth; a swimmer stands up where
    // the floor comes up, and climbs out onto an edge the stick pushes it into (0.12 m or less over the surface).
    this.swimWater = null;
    this.swimOutLedge = null;
    if (world?.waterSurface && (this.mode === 'ground' || this.mode === 'air' || this.mode === 'swim')) {
      const surface = world.waterSurface(feet[0], feet[2]);
      if (surface !== null && feet[1] < surface + 0.02) {
        const down = this.physics.raycastWorld({ x: feet[0], y: surface + 0.01, z: feet[2] }, { x: 0, y: -1, z: 0 }, 3);
        const floor = down ? surface + 0.01 - down.toi : null;
        this.swimWater = { surface, floor, bed: bedDepth(surface, floor) };
      }
    }
    const sw = this.swimWater;
    if (sw && this.mode === 'ground') sense.swimEntry = floats(sw.bed) && feet[1] < sw.surface - MOVE.swim.float + 0.01;
    else if (sw && this.mode === 'air') sense.swimEntry = this.controller.verticalSpeed <= 0 && floats(sw.bed) && feet[1] <= sw.surface - MOVE.swim.float + 1e-4;
    if (this.mode === 'swim') {
      this.bufferT = 0;
      sense.jumpPressed = false;
      sense.swimFloor = !sw || findsFloor(sw.bed);
      if (sw && !stunned && len > 0.3) {
        const l = senseClimbOut(this.physics, feet, moveDir, sw.surface);
        // Only an edge the stick pushes into, square on within about 60 degrees.
        this.swimOutLedge = l && -(moveDir[0] * l.normal[0] + moveDir[1] * l.normal[1]) >= 0.5 ? l : null;
        sense.swimOut = this.swimOutLedge !== null;
      }
    }
    let gnawTarget: Gnawable | null = null;
    let climbTarget: Climbable | null = null;
    let poleHit: { pole: ClimbPole; s: PoleState } | null = null;
    let squeezeEntry: SqueezeEntry | null = null;
    let ledge: LedgeHit | null = null;
    if (world) {
      if (this.mode === 'ground' || this.mode === 'gnaw') {
        gnawTarget = findGnawable(world.gnawables, this.gnawProgress, feet);
        sense.gnawTarget = gnawTarget !== null;
      }
      this.gnawSeen = this.carried === null ? gnawTarget : null;
      if (this.mode === 'ground' || this.mode === 'air' || this.mode === 'swim') {
        if (this.climbLock <= 0) climbTarget = findClimbable(world.climbables, feet, moveDir);
        // P2-062: a free standing pole (from the floor, a prop under its foot, or grabbed from the air).
        if (this.climbLock <= 0 && !climbTarget && world.poles && world.poles.length > 0) poleHit = findPole(world.poles, feet, moveDir);
        sense.climbEntry = climbTarget !== null || poleHit !== null;
      }
      if (this.mode === 'ground') {
        const f = findSqueeze(world.squeezeGaps, feet, moveDir, { carryingBulky: this.carried?.spec.carry?.bulky === true, scale: this.tuning.scale });
        squeezeEntry = f.entry;
        sense.squeezeEntry = f.entry !== null;
        if (f.blocked && jumpPressed === false && this.blockedTimer <= 0) {
          world.bus.emit('player:blocked', { verb: 'squeeze', reason: f.blocked });
          this.blockedTimer = 1;
        }
      }
    }
    this.blockedTimer = Math.max(0, this.blockedTimer - dt);
    // P2-061: balance lines. A slack rope sways under the rat on it and settles when nobody is; a line catches the feet
    // walked onto along it or landed on (falling); on a line the last step said whether the rat steps off or ran off an end.
    const lines = world?.balanceLines ?? [];
    for (const l of lines) stepSway(l, dt, this.mode === 'balance' && this.balancing?.line === l ? { speed: this.balancing.v, walk: MOVE.balance.walk } : null);
    let balanceHit: BalanceHit | null = null;
    if (lines.length > 0 && this.balanceLock <= 0 && !stunned) {
      if (this.mode === 'ground') balanceHit = findBalance(lines, feet, { kind: 'walk', dir: len > 0.3 ? moveDir : null });
      else if (this.mode === 'air' && this.controller.verticalSpeed <= 0) balanceHit = findBalance(lines, feet, { kind: 'land', vyStep: this.controller.verticalSpeed * dt });
      sense.balanceEntry = balanceHit !== null;
    }
    if (this.mode === 'balance') {
      sense.balanceOff = this.balanceStep.off !== 0;
      sense.balanceEnd = this.balanceStep.end;
    }
    // P2-064: a slide catches the feet stepped onto it moving downhill (the run, or the stick pushing down it) or landed on
    // falling; riding, the last step said whether its low end was reached (a floor there: the run out, else a drop).
    const slides = world?.slides ?? [];
    let slideHit: SlideHit | null = null;
    if (slides.length > 0 && this.slideLock <= 0 && !stunned) {
      const sc = this.tuning.scale;
      const runAlong = (d: [number, number]): number => this.vel[0] * d[0] + this.vel[1] * d[1];
      if (this.mode === 'ground' && this.controller.grounded) {
        const along = (d: [number, number]): number => Math.max(runAlong(d), len > 0.3 ? (moveDir[0] * d[0] + moveDir[1] * d[1]) * mag * PLAYER_SPEED.walk : 0);
        slideHit = findSlide(slides, feet, { kind: 'walk', along }, sc);
      } else if (this.mode === 'air' && this.controller.verticalSpeed <= 0) slideHit = findSlide(slides, feet, { kind: 'land', vyStep: this.controller.verticalSpeed * dt, along: runAlong }, sc);
      sense.slideEntry = slideHit !== null;
    }
    if (this.mode === 'slide') {
      sense.slideEnd = this.slideStep.end && !this.slideDrop;
      sense.slideOff = this.slideStep.end && this.slideDrop;
    }
    // P2-064: a spring launcher fires on a landing on its pad from `MOVE.launcher.minFall` m or more, or a jump pressed
    // standing on it.
    const pads = world?.launchers ?? [];
    let padHit: Launcher | null = null;
    if (pads.length > 0 && !stunned && this.controller.grounded) {
      const on = padUnder(pads, feet);
      if (on && this.mode === 'ground' && buffered && this.gatherN === 0) padHit = on;
      else if (on && this.mode === 'air' && this.peakY - feet[1] >= MOVE.launcher.minFall - 1e-6) padHit = on;
      sense.launch = padHit !== null;
    }
    // P2-063: a swing cord touched in the air (the body within `MOVE.swing.grab` of it) is grabbed; swinging, sneak held at
    // the cord's bottom lets go, and a knock out drops the rat off it.
    let cordHit: CordHit | null = null;
    const cords = world?.swingCords ?? [];
    if (this.mode === 'air' && cords.length > 0 && !stunned) {
      cordHit = senseCord(cords, this.cordSensePoints(feet), MOVE.swing.grab, this.cordLock?.id ?? null);
      sense.swingEntry = cordHit !== null;
    }
    if (this.mode === 'swing') sense.swingDrop = (this.swinging?.drop ?? true) || stunned;
    // P3-017: the Thread-Line (once owned): what it aims at, the line in flight, `gadget` letting go of a held line.
    this.threadStep(dt, feet, stunned, sense);
    // P5-016: the magnet charm (in the slot): what it would pull, a press pulls it, the item in flight lands.
    this.magnetStep(dt, feet, stunned);
    const facingVec = forwardOf(this.facing);
    // P5-078: hops in a chimney with no kick bring up a one-time hint (on the floor or in the air, sensed every 0.1 s).
    if (!this.kickHint.done) {
      let inCh = this.kickHint.inChimney;
      if ((this.mode === 'ground' || this.mode === 'air') && world && !stunned) {
        this.kickHintT -= dt;
        if (this.kickHintT <= 0) {
          this.kickHintT = KICK_HINT.sense;
          const f = facingVec;
          const ray = (o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, m: number, solid?: boolean) => this.physics.raycastWorld(o, d, m, solid);
          inCh = senseChimney(ray, feet, [f, [f[1], -f[0]]], world.climbables) !== null;
        }
      } else inCh = false;
      if (kickHintStep(this.kickHint, inCh, dt)) this.ctx?.bus.emit('player:hint', { id: KICK_HINT.id, text: KICK_HINT.text });
    }
    // P3-002: a wall met in the air (flown into, or the stick pushing into it) opens the kick window; a press inside
    // it kicks off the wall (before the double jump). A press with a kickable wall close ahead along the flight is kept
    // for the touch instead of firing the double jump (a chimney pressed a moment early still kicks).
    // P5-076: a press is kept `MOVE.wallKick.buffer` s for a kick. In a chimney the chain is the jump button only: a press
    // darts to a wall (or kicks the one touched), and a kick's flight across holds every press for the wall ahead.
    if (this.mode === 'air' && world && !stunned) {
      const ray = (o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, m: number, solid?: boolean) => this.physics.raycastWorld(o, d, m, solid);
      const dirs: Array<readonly [number, number]> = [];
      if (Math.hypot(this.pushDir[0], this.pushDir[1]) > 0.05) dirs.push(this.pushDir);
      if (len > 0.3) dirs.push(moveDir);
      // Not the facing alone: a rat that only hangs by a wall (let go from a ledge, nothing pushing it in) has not met it.
      this.wallTouch = stepTouch(this.wallTouch, senseWall(ray, feet, dirs, world.climbables), dt);
      // A low wall (its top within the double jump and the grab) with the stick held into it, or one the double jump alone
      // clears, is got onto: the press stays the double jump there (M01's dais beside the ladder, a rat let go from a hang).
      const canDouble = this.airJumps > 0 && this.airT >= MOVE.double.minAir;
      const onto = (h: WallHit): boolean =>
        canDouble && h.top !== null && (h.top <= WALL_SENSE.clearTop || (len > 0.3 && -(moveDir[0] * h.normal[0] + moveDir[1] * h.normal[1]) > 0.5));
      const kickPress = buffered || this.kickBufT > 0;
      sense.wallKick = kickPress && kickable(this.wallTouch, this.kickLock) && !(this.wallTouch && onto(this.wallTouch.hit));
      const C = MOVE.wallKick.chimney;
      // P5-076: the chimney flight follows the wall ahead (pressed into it once there); it ends over that wall's top, on
      // the next kick or after `C.flight` s.
      const fl = this.chimneyFlight;
      if (fl) {
        fl.t += dt;
        const ahead = fl.t <= C.flight ? senseWall(ray, feet, [fl.dir], world.climbables, C.width) : null;
        if (!ahead) {
          this.chimneyFlight = null;
          // P5-078: the feet cleared the top of the wall ahead: land on that top, not past its far side.
          if (fl.t <= C.flight) this.topLand = senseTopLand(ray, feet, fl.to);
        } else fl.to = ahead;
      }
      const tl = this.topLand;
      if (tl) {
        tl.t += dt;
        // Over: too long, or the feet fell under the top (the wall is met again and the chain goes on).
        if (tl.t > C.topTime || feet[1] < tl.topY - 0.03 || this.chimneyFlight) this.topLand = null;
      }
      // P5-082: while a top landing runs a press never kicks (a mashed press kicked off the wall being landed on and sent
      // the rat back across the chimney over both tops) nor darts; it is kept for the landing, which jumps straight up.
      if (this.topLand) sense.wallKick = false;
      const v = Math.hypot(this.vel[0], this.vel[1]);
      const locked = (h: WallHit): boolean => this.kickLock !== null && sameWall(this.kickLock.hit, h);
      const tw = this.wallTouch;
      if (!sense.wallKick && kickPress && !this.topLand) {
        const flt = this.chimneyFlight;
        if (flt) {
          // Flying across: the press waits for the wall ahead. There it kicks (the window opened again for a rat pressed
          // into it a while), or, near the top (the double jump alone clears it), it is the double jump up and over.
          sense.airJump = false;
          if (tw?.now === true && sameWall(tw.hit, flt.to)) {
            if (onto(tw.hit)) sense.airJump = true;
            else if (!locked(tw.hit)) {
              this.wallTouch = { hit: tw.hit, age: 0, now: true };
              sense.wallKick = true;
            }
          }
        } else {
          // In a chimney (sensed ahead, behind and to both sides): a press kicks the wall touched (its window is opened
          // again), else darts to the wall the stick or the flight points at, or the nearer one.
          const f = facingVec;
          const prefer: [number, number] | null = len > 0.3 ? moveDir : v > 0.2 ? [this.vel[0] / v, this.vel[1] / v] : null;
          const ch = senseChimney(ray, feet, [f, [-f[0], -f[1]], [f[1], -f[0]], [-f[1], f[0]]], world.climbables, prefer);
          if (ch && tw?.now === true && (sameWall(tw.hit, ch.to) || sameWall(tw.hit, ch.other)) && !locked(tw.hit) && !onto(tw.hit)) {
            this.wallTouch = { hit: tw.hit, age: 0, now: true };
            sense.wallKick = true;
          } else if (ch && !locked(ch.to) && !onto(ch.to)) {
            const dir: [number, number] = [-ch.to.normal[0], -ch.to.normal[1]];
            const a = this.vel[0] * dir[0] + this.vel[1] * dir[1];
            if (Math.hypot(this.vel[0] - a * dir[0], this.vel[1] - a * dir[1]) < C.axial) {
              this.chimneyFlight = { dir, along: C.seek, to: ch.to, t: 0 };
              this.kickBufT = Math.max(this.kickBufT, MOVE.wallKick.buffer);
              sense.airJump = false;
            }
          }
        }
      }
      if (!sense.wallKick && !this.chimneyFlight && sense.airJump && v > 0.2) {
        const ahead = senseWall(ray, feet, [[this.vel[0] / v, this.vel[1] / v]], world.climbables, Math.min(WALL_SENSE.aheadMax, v * MOVE.wallKick.buffer));
        if (ahead && !onto(ahead) && !(this.kickLock && sameWall(this.kickLock.hit, ahead))) sense.airJump = false;
      }
    } else {
      this.wallTouch = null;
      this.chimneyFlight = null;
      this.topLand = null;
    }
    // P2-175: the stick held toward the facing, as a ledge grab wants it (the lip catch in `moveFree` reads it).
    this.lipStick = len > 0.3 && moveDir[0] * facingVec[0] + moveDir[1] * facingVec[1] > 0.5;
    if (this.mode === 'air' && this.ledgeLock <= 0 && world && len > 0.3 && moveDir[0] * facingVec[0] + moveDir[1] * facingVec[1] > 0.5) {
      ledge = senseLedge(this.physics, feet, facingVec);
      sense.ledge = ledge !== null;
      const vy = this.controller.verticalSpeed;
      // Not while the double jump's flip turns the body (it would fight the surface follow); the grab still snaps on.
      this.reachFor(this.flipT > 0 ? null : (ledge ?? this.lip?.ledge ?? senseLedgeAhead(this.physics, feet, facingVec, vy, jumpGravity(this.jumpKind, vy, this.jumpCut))));
    } else if (this.mode === 'air') this.reachFor(null);
    if (this.mode === 'hang' && this.hanging) {
      // P2-109: forward (into the wall) held pulls up, sideways shimmies along the edge, a jump pulls up or, with the stick
      // held away from the wall, kicks back off it; sneak lets go. Back alone does nothing (a back and jump is a kick).
      const h = this.hanging;
      const n = h.ledge.normal;
      const tg = ledgeTangent(n);
      const into = len > 0.3 ? -(moveDir[0] * n[0] + moveDir[1] * n[1]) : 0;
      const side = len > 0.3 ? moveDir[0] * tg[0] + moveDir[1] * tg[1] : 0;
      h.hold = into > 0.5 && into >= Math.abs(side) ? h.hold + dt : 0;
      h.side = Math.abs(side) > 0.5 && Math.abs(side) > into ? Math.sign(side) * mag : 0;
      sense.hangKick = jumpPressed && into < -0.3;
      sense.hangPull = jumpPressed || h.hold >= HANG_AUTO_PULL;
      sense.hangDrop = this.input.pressed('sneak');
    }
    if (this.mode === 'mantle') sense.mantleDone = (this.mantle?.t ?? 1) >= 1;
    if (this.mode === 'climb' && this.climbing) {
      // Sneak held slides down (P2-062): it steps off at the bottom like pushing down.
      const up = this.input.down('sneak') ? -1 : climbAxes().up;
      const pl = this.climbing.pole;
      sense.climbTop = pl ? poleAtTop(pl.p, pl.s, up) : atTop(this.climbing.c, this.climbing.s, up);
      sense.climbBottom = atBottom(this.climbing.s, up);
    }
    if (this.mode === 'squeeze') sense.squeezeDone = this.squeezing?.p.done != null;
    // Hide: a spot picked with interact last step; leaving by moving or any action (after the keys that started it were let go).
    sense.hideEntry = this.hideRequest !== null && hideFits(this.hideRequest, this.carried?.spec.carry?.bulky === true);
    if (this.mode !== 'ground') this.hideRequest = null;
    if (this.mode === 'hide' && this.hiding) {
      // The slide into the spot is driven (no ground contact signal while it runs).
      if (this.hiding.t < HIDE.tuck + 0.1) sense.grounded = true;
      const intent = { move: len, jump: jumpPressed, interact: this.input.pressed('interact') && this.interactFresh, squeak: this.input.pressed('squeak'), gnaw: this.input.down('gnaw') };
      if (hideIdle(intent)) this.hiding.armed = true;
      sense.hideLeave = this.hiding.armed && this.hiding.t >= HIDE.tuck && leavesHide(intent);
      if (sense.hideLeave && intent.interact) {
        this.interactFresh = false;
        this.interactSpent = true;
      }
    }

    if (stunned) {
      // Stunned on the floor: no verb, no jump; the rat only stays on the ground (or falls off it). It still floats.
      sense.climbEntry = sense.squeezeEntry = sense.gnawTarget = sense.hideEntry = sense.ledge = sense.balanceEntry = sense.swingEntry = sense.slideEntry = sense.launch = sense.swimOut = false;
    }
    if (this.gatherN > 0) sense.jumpPressed = false;
    if (this.mode === 'swing') sense.jumpPressed = this.assistRelease(sense.jumpPressed, stunned, dt);
    let r = nextMode(this.mode, sense);
    r = this.gather(r, jumpPressed, stunned, dt);
    if (r.mode !== this.mode || r.reason === 'double_jump' || r.reason === 'wall_kick' || r.reason === 'launch') this.enter(r, { gnawTarget, climbTarget, poleHit, squeezeEntry, ledge, feet, balanceHit, cordHit, slideHit, padHit });
    // Jump buffer: a press kept from the air jumps on the landing frame itself (on the floor or on a balance line).
    const landed = (r.reason === 'land' && this.mode === 'ground') || (r.reason === 'balance_on' && this.mode === 'balance') || (r.reason === 'slide_on' && this.mode === 'slide');
    if (landed && this.bufferT > 0 && this.stunT <= 0 && !this.knockedOut) {
      sense.jumpPressed = true;
      sense.grounded = true;
      sense.balanceEntry = sense.balanceOff = sense.balanceEnd = false;
      sense.slideEntry = sense.slideEnd = sense.slideOff = sense.launch = false;
      const again = nextMode(this.mode, sense);
      if (again.reason === 'jump') this.enter(again, { gnawTarget, climbTarget, poleHit: null, squeezeEntry, ledge, feet, balanceHit: null });
    }
    // Variable jump: letting go while still rising cuts the jump (a tap is a 0.2 m hop).
    // The height counts from the press (P2-103): a gathered jump plays the button as it was held from the press, shifted by
    // the gather, so a release is acted on once the jump has been in the air as long as the button was held (`relHeld`
    // s after the press). Without a gather that is the step the release is seen, as before.
    if (this.mode === 'air' && this.jumpKind === 'ground' && !this.jumpReleased) {
      if (this.relHeld < 0 && !this.input.down('jump')) this.relHeld = this.jumpHeld + this.gatherDur;
      if (this.relHeld >= 0 && this.jumpHeld >= this.relHeld - 1e-9) {
        this.jumpReleased = true;
        if (releaseCuts(this.relHeld)) {
          this.jumpCut = true;
          const vy = this.controller.verticalSpeed;
          const cut = releaseCut(vy, this.relHeld, feet[1] - this.takeoffY);
          if (cut !== vy) this.controller.setVerticalSpeed(cut);
        }
      }
    }

    // Rear up: only standing on the ground; any move input (or a jump, a verb) drops it at once.
    const wasReared = this.rear.up;
    this.rear = stepRear(this.rear, { down: this.input.down('rear'), move: len, can: this.mode === 'ground' && this.controller.grounded && this.hideRequest === null && !stunned && !this.shield.up }, dt);
    const reared = this.rear.up;
    if (reared !== wasReared) this.ctx?.bus.emit('player:rear', { up: reared });
    // A landing this step may have just stunned the rat: it acts on that at once.
    const held = this.stunT > 0 || this.knockedOut;
    // P3-013: dodge, bite and lunge on the floor (the dash itself is driven in `moveFree`).
    this.combatStep(dt, moveDir, len, sprintActive, held, feet);

    // ---- Act in the (possibly new) mode.
    switch (this.mode) {
      case 'ground':
      case 'air':
        // Reared or stunned, the rat stands still (a small stick tilt under the rear drop threshold does not walk it).
        if (reared || held) this.moveFree(dt, 0, 0, 0, 0, false);
        else this.moveFree(dt, dx, dz, len, mag, sprintActive);
        break;
      case 'hang':
        this.holdHang(dt);
        break;
      case 'mantle':
        this.runMantle(dt);
        break;
      case 'climb': {
        // The latched frame's right on the screen, in the world (the camera's right for a forward latch).
        const st = this.climbing?.stick ?? [0, 1];
        const sr: [number, number] = [rx * st[1] - fx * st[0], rz * st[1] - fz * st[0]];
        const tan = this.climbing ? tangentOf(this.climbing.c) : ([0, 0] as const);
        const ax = climbAxes();
        this.runClimb(dt, ax.up, ax.side * (sr[0] * tan[0] + sr[1] * tan[1]), ax.side, sr, sprintActive);
        break;
      }
      case 'squeeze':
        this.runSqueeze(dt, dx, dz);
        break;
      case 'gnaw':
        this.runGnaw(dt);
        break;
      case 'hide':
        this.runHide(dt);
        break;
      case 'balance':
        this.runBalance(dt, held ? null : moveDir[0] !== 0 || moveDir[1] !== 0 ? moveDir : null, held ? 0 : mag, sprintActive);
        break;
      case 'swing': {
        // P2-063: the stick along the swing pumps it; sprint climbs up the cord, sneak down.
        const fw = this.swinging ? swingForward(this.swinging.s.yaw) : ([0, 0] as [number, number]);
        const stickPump = held ? 0 : (moveDir[0] * fw[0] + moveDir[1] * fw[1]) * mag;
        // P4-056: on a Thread-Line hook a stick held either way pumps with the swing (`assistPump`).
        const pump = this.threadHold?.kind === 'hook' && this.swinging ? assistPump(stickPump, this.swinging.s.omega) : stickPump;
        const climb = held ? 0 : this.sneakWanted ? -1 : this.input.down('sprint') ? 1 : 0;
        // P7-203: on a Thread-Line hook, once caught, the stick turns the swing's plane toward it (`MOVE.thread.steer`).
        const sw = this.swinging;
        const steer = !held && sw && sw.c >= 1 && this.threadHold?.kind === 'hook' ? steerYaw(sw.s.yaw, sw.yaw0 ?? sw.s.yaw, moveDir, mag, dt) : null;
        this.runSwing(dt, pump, climb, steer);
        break;
      }
      case 'zip':
        this.runZip(dt);
        break;
      case 'swim':
        // P4-012: paddling; reared, stunned or knocked out the rat only floats.
        if (held) this.runSwim(dt, 0, 0, 0, 0, false);
        else this.runSwim(dt, dx, dz, len, mag, sprintActive);
        break;
      case 'slide': {
        // P2-064: sneak brakes; the stick across leans the feet over a gutter's channel.
        const st = this.sliding;
        const left = st ? slideAt(st.path, st.s).left : ([0, 0] as [number, number]);
        const lean = held || len <= 0.3 ? 0 : (moveDir[0] * left[0] + moveDir[1] * left[1]) * mag;
        this.runSlide(dt, lean, !held && this.sneakWanted);
        break;
      }
    }

    this.bufferT = Math.max(0, this.bufferT - dt);
    this.kickBufT = Math.max(0, this.kickBufT - dt);
    // On a balance line too (P2-158): squeak (its noise sounds on the line's surface) and interact, but no hide prompt.
    const usesHands = (this.mode === 'ground' || this.mode === 'balance' || this.mode === 'swim') && !held;
    if (!usesHands) this.holdEvent(this.holdUse.cancel());
    if (usesHands) this.interactAndSqueak(feet, dt);
    else if (this.mode === 'hide' && this.hiding && this.hiding.t >= HIDE.tuck) {
      // Tucked in: the only prompt is the way out (interact leaves, see `runHide`).
      const i = this.hideSpotPrompt(this.hiding.spot);
      this.setFocus({ ...i, kind: 'generic' });
    } else if (this.mode === 'gnaw' && this.gnawing) {
      // P2-030: while gnawing, the prompt stays over the bite point; P6-051: the ring on its key shows how far through it is.
      const g = this.gnawing;
      this.setFocus(this.gnawBeat ? null : gnawFocus(g, gnawPrompt(g)), 'gnaw');
    } else if (this.threadAim && this.mode === 'air') this.setFocus(threadFocus(this.threadAim), 'gadget');
    else if (this.releaseCueOn()) {
      // P4-056: the release cue over the swinging rat: "Let go" with the jump glyph.
      const f = this.pos3();
      this.setFocus({ id: 'swing_release', prompt: this.swinging?.held != null ? 'Letting go' : 'Let go', pos: [f[0], f[1] + 0.12, f[2]], radius: 0, kind: 'generic' }, 'jump');
    } else if (this.focusId !== null) this.setFocus(null);
  }

  /**
   * P3-013 combat verbs (GAME.md "Chapter 2 systems", `combat.ts`): fresh `dodge` and `attack` presses, on the floor only.
   * Starts the dodge (stamina, the scuffle noise, the roll clip), the bite or the lunge (aimed at a rat target in front),
   * and closes the jaws on the first fight target they reach in a bite's hit window or along the lunge's dash.
   */
  private combatStep(dt: number, moveDir: [number, number], len: number, sprintActive: boolean, held: boolean, feet: Vec3Tuple): void {
    const c = this.combat;
    if (!this.input.pressed('dodge')) this.dodgeFresh = true;
    if (!this.input.pressed('attack')) this.attackFresh = true;
    const dodgeP = this.input.pressed('dodge') && this.dodgeFresh;
    const attackP = this.input.pressed('attack') && this.attackFresh;
    if (dodgeP) this.dodgeFresh = false;
    if (attackP) this.attackFresh = false;
    if (c.act !== 'none' && (this.mode !== 'ground' || held)) cancelCombat(c);
    const can = this.mode === 'ground' && this.controller.grounded && !held && this.gatherN === 0 && this.slipT <= 0 && this.rollT <= 0 && this.hideRequest === null;
    const targets = this.fightTargets();
    const bodies = targets.map((t) => t.body());
    // P3-037: only in a fight (a rat target near or a fight on) and never at a human's ankle or a cat (combat is vs rats).
    const canBite = can && this.carried === null && engaged(feet, bodies, this.ctx?.fightOn?.() === true) && !peaceful(feet, bodies, this.ctx?.nonCombatants?.() ?? []);
    // P4-067: the soft lock: the nearest rat in front that fights Haru (the HUD's target ring shows it).
    const lockable = targets.filter((t) => t.engaged?.() !== false).map((t) => t.body());
    const lock = canBite || this.mode === 'ground' ? lockTarget(feet, this.facing, lockable, this.lockId) : null;
    this.lockId = lock?.id ?? null;
    this.lockYaw = lock?.yaw ?? null;
    const threat = this.ctx?.fightThreat?.() ?? null;
    // P5-011 sneak takedown: sneaking behind an unaware or suspicious rat within `TAKEDOWN.range`, attack springs at its nape.
    // P7-348: the prompt reads the very same pick (`tdOpen`), so it never shows where a press would throw a plain bite.
    // Not while a takedown already runs.
    const subjects: TakedownSubject[] = [];
    if (this.sneaking && this.mode === 'ground' && c.act !== 'takedown') for (const t of targets) {
      const s = t.takedown?.();
      if (s) subjects.push(s);
    }
    const tdOpen = canBite ? pickTakedown(feet, subjects) : null;
    // P5-011: a plain bite at a camp grunt that is not fighting him yet (from the front, or one that is alert) steps in and
    // turns onto it like a locked bite, so it lands and starts the fight. The ring and the camera keep to rats that fight.
    const campRats = lock || tdOpen ? [] : targets.filter((t) => t.engaged?.() !== true && t.takedown?.() != null).map((t) => t.body());
    const biteLock = lock ?? (campRats.length > 0 ? lockTarget(feet, this.facing, campRats, null) : null);
    const tdAim = tdOpen ? { id: tdOpen.id, ...biteSpot(feet, tdOpen, this.tuning.scale) } : null;
    this.takedownPrompt = tdOpen ? { id: tdOpen.id, pos: napePoint(tdOpen) } : null;
    const r = stepCombat(
      c,
      {
        // P5-012: no dodge while the shield's guard is up.
        dodge: dodgeP && guardLimits(this.shield.up).dodge,
        attack: attackP,
        attackHeld: this.input.down('attack'),
        can,
        canBite,
        galloping: sprintActive && this.velocity >= COMBAT.lunge.gallop,
        stamina: this.stamina.value,
        stick: len > 0.3 ? moveDir : null,
        dodgeSafe: (d) => this.dodgeFloorAhead(feet, d),
        facing: this.facing,
        aim: aimLunge(feet, this.facing, bodies),
        lock: biteLock ? { yaw: biteLock.yaw, step: biteLock.step } : null,
        threat,
        takedown: tdAim ? { id: tdAim.id, spot: tdAim.spot, yaw: tdAim.yaw } : null,
      },
      dt,
    );
    // P5-011: a takedown that ended (or was cut off the floor) before its bite lets its rat go.
    if (this.tdSeized && (c.act !== 'takedown' || c.td?.id !== this.tdSeized)) {
      const was = this.tdSeized;
      this.tdSeized = null;
      if (c.hit !== was) targets.find((t) => t.id === was)?.release?.();
    }
    const bus = this.ctx?.bus;
    // The scuffle sounds on the floor under the feet now (the footstep's surface may be stale on a fresh start).
    if (r.start) this.surface = this.physics.surfaceBelow(feet[0], feet[1], feet[2]);
    const loud = SURFACE_INFO[this.surface].loud * this.tuning.noiseMul;
    if (r.start) {
      this.rear = newRear();
      this.recoverT = 0;
      // P5-012: an attack takes the guard down for the act (held, it comes back up when the act ends).
      if (this.shield.up) {
        lowerShield(this.shield);
        bus?.emit('player:shield', { phase: 'down', pos: this.pos3() });
      }
      bus?.emit('player:combat', { act: r.start, phase: 'start', pos: this.pos3(), ...(r.start === 'lunge' ? { kind: c.lungeKind ?? 'dodge', cost: r.cost } : {}), ...(r.start === 'bite' ? { chain: c.chain } : {}), ...(r.start === 'takedown' && c.td ? { target: c.td.id, cost: 0 } : {}) });
    }
    if (r.start === 'dodge') {
      this.spendStamina(r.cost);
      this.animator.clips.stop('bite');
      this.animator.clips.play(c.side > 0 ? 'dodge_roll' : 'dodge_roll_left');
      this.noise('scuffle', COMBAT.dodge.noise * loud);
      this.sfx('sfx_rat_dodge_roll', undefined, this.surface);
      if (r.perfect) {
        // P4-067: a perfect dodge: the world slows for a breath and the counter window opens.
        bus?.emit('player:combat', { act: 'dodge', phase: 'perfect', pos: this.pos3() });
        bus?.emit('fight:feel', { kind: 'slowmo', sec: COMBAT.perfect.slowFor, k: COMBAT.perfect.slow, why: 'perfect_dodge' });
        this.sfx('sfx_combat_perfect_dodge');
      }
    } else if (r.start === 'bite') {
      this.animator.clips.play('bite');
      this.noise('scuffle', COMBAT.bite.noise * loud);
      this.sfx('sfx_combat_whoosh');
    } else if (r.start === 'lunge') {
      if (r.cost > 0) this.spendStamina(r.cost);
      this.animator.clips.stop('bite');
      this.animator.clips.play('lunge');
      this.noise('scuffle', COMBAT.lunge.noise * loud);
      this.sfx('sfx_rat_lunge');
    }
    if (r.start === 'takedown' && c.td) {
      // P5-011: the spring and the bite at the nape: no stamina, a 0.4 m scuffle times the floor; the rat is held still.
      const tgt = targets.find((t) => t.id === c.td?.id);
      tgt?.seize?.(TAKEDOWN.seize);
      this.tdSeized = c.td.id;
      this.animator.clips.stop('bite');
      this.animator.clips.play('nape_bite');
      this.noise('scuffle', takedownNoise(loud));
      this.sfx('sfx_combat_whoosh');
    }
    if (takedownBiteDue(c) && c.td) {
      const td = c.td;
      const tgt = targets.find((t) => t.id === td.id);
      const subj = tgt?.takedown?.() ?? null;
      const snout = snoutAt(feet, this.facing, this.tuning.scale);
      const nape = subj ? napePoint(subj) : null;
      const gap = nape ? Math.hypot(snout[0] - nape[0], snout[1] - nape[2]) : Infinity;
      if (tgt && gap <= TAKEDOWN.tol && tgt.takeDown?.('haru', feet) === true) {
        c.hit = td.id;
        this.tdSeized = null;
        this.combatHits++;
        this.sfx('sfx_takedown_nape_bite');
        bus?.emit('fight:feel', { kind: 'hitstop', sec: COMBAT.hitStop.bite, why: 'takedown' });
        bus?.emit('player:combat', { act: 'takedown', phase: 'hit', target: td.id, pos: this.pos3() });
      } else {
        // The jaws closed on air (a wall stopped the spring, or the rat was gone): it is free and knows he is there.
        c.hit = `miss:${td.id}`;
        this.tdSeized = null;
        tgt?.release?.();
        bus?.emit('player:combat', { act: 'takedown', phase: 'miss', target: td.id, pos: this.pos3(), ...(Number.isFinite(gap) ? { kind: `gap ${gap.toFixed(3)}` } : {}) });
      }
    }
    if (r.miss) bus?.emit('player:combat', { act: 'lunge', phase: 'miss', pos: this.pos3() });
    if (!biteOpen(c) && !lungeOpen(c)) return;
    const kind = c.act === 'lunge' ? 'lunge' : 'bite';
    // P4-067: a locked bite closes its jaws toward the locked rat (the body turns there at `lock.turn`).
    const yaw = kind === 'lunge' ? Math.atan2(c.dir[0], c.dir[1]) : (c.aim ?? this.facing);
    const v = jawVolume(feet, yaw, this.tuning.scale);
    const hit = firstHit(v, bodies);
    if (!hit) return;
    const target = targets[bodies.indexOf(hit)] as FightTarget;
    const dx = hit.pos[0] - feet[0];
    const dz = hit.pos[2] - feet[2];
    const dl = Math.hypot(dx, dz);
    const dir: [number, number] = dl > 1e-6 ? [dx / dl, dz / dl] : [Math.sin(yaw), Math.cos(yaw)];
    const L = COMBAT.lunge;
    const finisher = target.stunned?.() === true;
    const lungeKind = kind === 'lunge' ? (c.lungeKind ?? 'dodge') : undefined;
    // P4-082: the combo's finisher lunge and a counter break a braced rat's guard (the guard soaks `guard.breakSoak` of it).
    const breaker = lungeKind === 'finisher' || lungeKind === 'counter';
    const guardBreak = !finisher && breaker && target.guards?.('bite') === true;
    // P4-067: a hit on a stunned rat (the finisher window) does double damage.
    const n = Math.max(1, (kind === 'lunge' ? L.damage : COMBAT.bite.damage) * (finisher ? 2 : 1) - (guardBreak ? COMBAT.guard.breakSoak : 0));
    const knock = kind === 'lunge' ? L.knock * (c.lungeKind === 'finisher' || c.lungeKind === 'counter' || finisher ? 1.4 : 1) : COMBAT.bite.knock;
    const H = COMBAT.hitStop;
    // P4-082: a braced rat blocks a bite or a plain lunge (no damage); a blocked bite still counts for the combo, whose third
    // attack, the finisher lunge, breaks the guard.
    const guarded = !finisher && target.guards?.(kind, breaker) === true;
    if (guarded && target.blockHit) {
      target.blockHit({ by: 'haru', kind, n: 0, dir, knock, stagger: 0, pos: [...v.b] });
      landHit(c, target.id);
      if (kind === 'lunge') this.vel = [0, 0];
      this.sfx('sfx_combat_block');
      bus?.emit('fight:feel', { kind: 'hitstop', sec: H.block, why: 'block' });
      bus?.emit('fight:hit', { target: target.id, by: 'haru', kind, n: 0, pos: [...v.b], landed: false, blocked: true, knock, stop: H.block });
      bus?.emit('player:combat', { act: kind, phase: 'block', target: target.id, pos: this.pos3(), ...(kind === 'bite' ? { chain: c.chain } : {}) });
      return;
    }
    const landed = target.takeHit({ by: 'haru', kind, n, dir, knock, stagger: kind === 'lunge' ? L.stagger : COMBAT.bite.stagger, pos: [...v.b], ...(finisher ? { finisher: true } : {}), ...(guardBreak ? { guardBreak: true } : {}) });
    landHit(c, target.id);
    if (kind === 'lunge') this.vel = [0, 0];
    const stop = !landed ? 0 : finisher ? H.finisher : kind === 'lunge' ? H.lunge : H.bite;
    if (landed) {
      this.combatHits++;
      this.sfx(finisher ? 'sfx_combat_finisher' : kind === 'lunge' ? 'sfx_combat_hit_heavy' : 'sfx_combat_bite');
      bus?.emit('fight:feel', { kind: 'hitstop', sec: stop, why: finisher ? 'finisher' : kind });
      // A lunge or a finisher that lands thumps the camera a little (the Camera shake setting).
      if (finisher || kind === 'lunge') this.shakeCamera(finisher ? SHAKE.hurt : SHAKE.hurt * 0.6);
    }
    bus?.emit('fight:hit', { target: target.id, by: 'haru', kind, n, pos: [...v.b], landed, knock, stop, ...(finisher ? { finisher: true } : {}), ...(lungeKind ? { lunge: lungeKind } : {}), ...(guardBreak && landed ? { guardBreak: true } : {}) });
    bus?.emit('player:combat', { act: kind, phase: 'hit', target: target.id, pos: this.pos3(), ...(lungeKind ? { kind: lungeKind } : {}), ...(kind === 'bite' ? { chain: c.chain } : {}) });
  }

  /** The fight targets the jaws can reach now (alive ones of the region's live list). */
  private fightTargets(): FightTarget[] {
    const all = this.ctx?.fightTargets;
    if (!all || all.length === 0) return [];
    return all.filter((t) => t.alive());
  }

  /** P3-013: a combat verb's stamina (a share of the bar), at most what is left; the regen waits as after a sprint. */
  private spendStamina(cost: number): void {
    this.stamina.value = Math.max(0, this.stamina.value - cost);
    this.stamina.delay = STAMINA.regenDelay;
    if (this.stamina.value <= 0 && !this.stamina.exhausted) {
      this.stamina.exhausted = true;
      this.ctx?.bus.emit('stamina:exhausted', { exhausted: true });
    }
  }

  /**
   * P7-207: floor all along a dodge roll's path from `feet` along `dir` (rays down at a third, two thirds and the end of
   * `COMBAT.dodge.dist`, and `DODGE_EDGE_MARGIN` past it, each finding a floor within `DODGE_DROP` m under the feet): false
   * at a gap or an edge (the roll must not end at the lip of a drop, like the rooftops' ladder gap).
   */
  private dodgeFloorAhead(feet: readonly number[], dir: [number, number]): boolean {
    const dist = COMBAT.dodge.dist;
    const y = feet[1] ?? 0;
    for (const k of [1 / 3, 2 / 3, 1, 1 + DODGE_EDGE_MARGIN / dist]) {
      const x = (feet[0] ?? 0) + dir[0] * dist * k;
      const z = (feet[2] ?? 0) + dir[1] * dist * k;
      if (!this.physics.raycastWorld({ x, y: y + 0.1, z }, { x: 0, y: -1, z: 0 }, 0.1 + DODGE_DROP)) return false;
    }
    return true;
  }

  /**
   * P3-013: damage asked for while the dodge's first 0.25 s runs is dodged (the region runtime asks before the health
   * model). Hazards (gas, heat) are not dodged. Emits `player:dodged`. True when the damage is dodged.
   */
  dodges(source: string): boolean {
    if (source === 'gas' || source === 'heat' || source === 'neon_letter' || !invulnerable(this.combat)) return false;
    this.ctx?.bus.emit('player:dodged', { source, pos: this.pos3() });
    return true;
  }

  /**
   * P5-012: a rival's strike of `kind` from a rat at `from` (its feet), `by` its id, reaches Haru: the shield's guard judges
   * it (`judgeBlock`) before any damage. `block`: the strike is spent on the cap (its stamina cost; a lunge shoves Haru back
   * 0.4 m; at 0 stamina the guard drops next step). `perfect`: no cost, the world slows to 0.3 for 0.15 s with a clang (the
   * rival staggers itself). `none`: no shield, the guard down, or a hit from the side or behind; the damage goes on as before.
   */
  guardStrike(kind: 'bite' | 'lunge', from: Vec3Tuple, by: string): BlockResult {
    if (this.gadget !== SHIELD.id || this.knockedOut || invulnerable(this.combat)) return 'none';
    const feet = this.pos3();
    const bus = this.ctx?.bus;
    const j = judgeBlock(this.shield, { feet, facing: this.facing, from, kind, window: this.parryWin });
    if (j.result === 'none') {
      if (j.miss !== 'down') bus?.emit('player:shield', { phase: 'open', by, kind, miss: j.miss ?? undefined, pos: feet });
      return 'none';
    }
    bookBlock(this.shield, j.result);
    if (j.result === 'perfect') {
      this.shieldGear.flash('perfect');
      this.sfx('sfx_shield_parry_ring');
      bus?.emit('player:shield', { phase: 'perfect', by, kind, cost: 0, pos: feet });
      bus?.emit('fight:feel', { kind: 'slowmo', sec: SHIELD.slow.sec, k: SHIELD.slow.k, why: 'perfect_block' });
      return 'perfect';
    }
    this.spendStamina(j.cost);
    this.shieldGear.flash('block');
    this.sfx('sfx_shield_block_clang');
    if (kind === 'lunge') {
      const dx = feet[0] - from[0];
      const dz = feet[2] - from[2];
      const l = Math.hypot(dx, dz);
      this.shove = { dir: l > 1e-6 ? [dx / l, dz / l] : [-Math.sin(this.facing), -Math.cos(this.facing)], t: 0 };
    }
    bus?.emit('player:shield', { phase: 'block', by, kind, cost: j.cost, pos: feet });
    bus?.emit('fight:feel', { kind: 'hitstop', sec: COMBAT.hitStop.block, why: 'shield' });
    return 'block';
  }

  /** P5-012 debug read: the shield's guard (in the slot, up, how long, the perfect window, blocks and perfect blocks). */
  shieldInfo(): { equipped: boolean; up: boolean; upT: number | null; fresh: boolean; window: number; blocks: number; perfects: number; shove: boolean; gear: { worn: boolean; arc: boolean; flash: string | null } } {
    const s = this.shield;
    const r = (x: number): number => Math.round(x * 1000) / 1000;
    return { equipped: this.gadget === SHIELD.id, up: s.up, upT: Number.isFinite(s.upT) ? r(s.upT) : null, fresh: s.fresh, window: this.parryWin, blocks: s.blocks, perfects: s.perfects, shove: this.shove !== null, gear: this.shieldGear.info() };
  }

  /** P3-014: the combat act under way (none, dodge, bite, lunge, recover): the rivals read whether Haru is rolling. */
  get combatAct(): string {
    return this.combat.act;
  }

  /** P3-013 debug read: the combat act under way, its time, the lunge window and the hits landed. */
  combatInfo(): { act: string; t: number; invulnerable: boolean; sinceDodge: number | null; queued: boolean; hit: string | null; missed: boolean; side: number; dir: [number, number]; hits: number; targets: FightBody[]; lock: string | null; chain: number; buffered: boolean; perfect: boolean; counter: boolean; lungeKind: string | null; step: number; takedown: { id: string; spot: Vec3Tuple; yaw: number } | null; prompt: string | null } {
    const c = this.combat;
    const r = (x: number): number => Math.round(x * 10000) / 10000;
    return { act: c.act, t: r(c.t), invulnerable: invulnerable(c), sinceDodge: Number.isFinite(c.sinceDodge) ? r(c.sinceDodge) : null, queued: c.queued, hit: c.hit, missed: c.missed, side: c.side, dir: [r(c.dir[0]), r(c.dir[1])], hits: this.combatHits, targets: this.fightTargets().map((t) => t.body()), lock: this.lockId, chain: c.chain, buffered: c.buffered, perfect: c.perfect, counter: counterOpen(c), lungeKind: c.lungeKind, step: r(c.step), takedown: c.td ? { id: c.td.id, spot: [r(c.td.spot[0]), r(c.td.spot[1]), r(c.td.spot[2])], yaw: r(c.td.yaw) } : null, prompt: this.takedownPrompt?.id ?? null };
  }

  /**
   * P4-067: the rival the fight camera frames beside Haru: the soft lock's rat, else the nearest rat fighting him (within
   * `CAMERA.foe.near`), only while a fight is on or one hunts him; null otherwise.
   */
  private cameraFoe(feet: { x: number; z: number }): Vec3Tuple | null {
    const all = this.fightTargets().filter((t) => t.kind === 'rat' && t.engaged?.() === true);
    if (all.length === 0) return null;
    const locked = this.lockId ? all.find((t) => t.id === this.lockId) : undefined;
    let best: Vec3Tuple | null = locked ? locked.body().pos : null;
    if (!best) {
      let bd = Infinity;
      for (const t of all) {
        const p = t.body().pos;
        const d = Math.hypot(p[0] - feet.x, p[2] - feet.z);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    }
    return best && Math.hypot(best[0] - feet.x, best[2] - feet.z) <= CAMERA.foe.near ? best : null;
  }

  /**
   * P4-067: the soft lock's rat (id and feet) while it fights Haru, or null: the HUD's target ring and the fight camera.
   */
  lockInfo(): { id: string; pos: Vec3Tuple } | null {
    if (!this.lockId) return null;
    const t = this.fightTargets().find((x) => x.id === this.lockId);
    return t ? { id: t.id, pos: t.body().pos } : null;
  }

  private blockedTimer = 0;

  /**
   * Jump gather (P2-103, TECH.md "Movement presets", Gather): a fresh jump press standing on the ground holds the take off
   * `body.gatherSteps` steps (Weighty 3, Balanced 2, Snappy 0) while the hips sink (`gatherStep`); the press step is the
   * first gather step. The jump height still counts from the press (the held time is carried into the jump). A coyote
   * press (not on the ground any more), a buffered landing jump and a double jump never gather; leaving the support
   * during the gather takes off on that step as a ground jump. Returns the mode change to make this step.
   */
  private gather(r: ModeResult, fresh: boolean, stunned: boolean, dt: number): ModeResult {
    const P = activeMove();
    if (this.gatherN > 0) {
      if (stunned || (r.mode !== 'ground' && r.reason !== 'fall')) {
        this.cancelGather();
        return r;
      }
      this.gatherK++;
      // A release during the gather is kept for the jump (the time from the press).
      if (this.relPending < 0 && !this.input.down('jump')) this.relPending = (this.gatherK - 1) * dt;
      if (this.gatherK > this.gatherN || r.reason === 'fall' || !this.controller.grounded) {
        this.heldAtTakeoff = (this.gatherK - 1) * dt;
        this.gatherN = this.gatherK = 0;
        return { mode: 'air', reason: 'jump' };
      }
      gatherStep(this.body, this.gatherK, this.gatherN, P);
      return r;
    }
    if (r.reason === 'jump' && this.mode === 'ground' && fresh && this.controller.grounded && P.body.gatherSteps > 0) {
      this.gatherN = Math.round(P.body.gatherSteps);
      this.gatherK = 1;
      this.relPending = -1;
      this.bufferT = 0;
      gatherStep(this.body, 1, this.gatherN, P);
      return { mode: 'ground', reason: 'stay' };
    }
    return r;
  }

  private cancelGather(): void {
    this.gatherN = this.gatherK = 0;
    gatherTakeoff(this.body);
  }

  /**
   * Walking, sprinting, sneaking, jumping and falling: the normal controller move with momentum (P2-057). The stick sets a
   * target velocity, `stepVelocity` eases or skids toward it (less in the air), a landing roll carries its speed, a
   * crouch landing slows the rat, and the jump's own gravity (`jumpGravity`) is passed to the controller.
   */
  private moveFree(dt: number, dx: number, dz: number, len: number, mag: number, sprintActive: boolean): void {
    const air = this.mode === 'air';
    // P3-002: just after a wall kick the stick does not steer (the push off is committed).
    if (air && this.kickCtl > 0) dx = dz = len = mag = 0;
    const sprint = air ? this.airSprint : sprintActive;
    // P2-022: wading in a flow zone slows every ground speed, and the water carries the rat along (`waterCarry`).
    const water = air ? null : (this.ctx?.water?.(this.controller.feetPosition()) ?? null);
    this.wading = water;
    // P5-012: with the shield's guard up the rat walks at `SHIELD.walkMul` of his speed.
    const mul = this.tuning.speedMul * (this.carried ? CARRY_SPEED_MUL : 1) * (water ? water.slow : 1) * (air ? 1 : guardLimits(this.shield.up).speedMul);
    let speed = (sprint ? PLAYER_SPEED.sprint : this.sneakWanted && !air ? PLAYER_SPEED.sneak : PLAYER_SPEED.walk) * mul;
    // In the air the top speed is the take off speed or a walk, whichever is more.
    if (air) speed = Math.max(PLAYER_SPEED.walk * mul, this.takeoffSpeed);
    if (this.crouchT > 0) speed *= LANDING.crouchMul;
    this.style = sprint ? 'sprint' : this.sneakWanted ? 'sneak' : 'walk';
    this.sprintTop = sprint && !air ? speed : 0;
    const stick = len > 1e-4;
    // P4-004: a wet floor under the feet: the brakes and the side grip of the preset are scaled (`wetPreset`), and a gallop
    // stop or a sharp turn at speed slips.
    if (air) this.onWet = false;
    else {
      const f = this.controller.feetPosition();
      this.onWet = this.physics.groundBelow(f[0], f[1], f[2]).wet;
    }
    const P = this.onWet ? wetPreset(activeMove()) : activeMove();
    const cb = this.combat;
    if (!air && this.onWet && this.mode === 'ground' && this.slipT <= 0 && this.wetSlipCool <= 0 && this.rollT <= 0 && this.stunT <= 0 && this.landSlideT <= 0 && !dashing(cb)) {
      const cause = wetSlip({ vel: this.vel, stick: stick ? [dx / len, dz / len] : null, sneak: this.style === 'sneak' });
      if (cause) this.slipOnWet(cause);
    }
    if (!air && cb.act === 'takedown' && cb.td) {
      // P5-011: the takedown springs to the bite spot beside the rat's shoulder (eased, capped), then plants for the bite;
      // the body turns onto the bite's heading. The stick does not steer it.
      const td = cb.td;
      const f = this.controller.feetPosition();
      if (takedownSpring(cb)) {
        const left = Math.max(dt, TAKEDOWN.step - cb.t);
        const ex = td.spot[0] - f[0];
        const ez = td.spot[2] - f[2];
        const d = Math.hypot(ex, ez);
        const sp = Math.min(TAKEDOWN.speed, d / left);
        this.vel = d > 1e-5 ? [(ex / d) * sp, (ez / d) * sp] : [0, 0];
      } else this.vel = [0, 0];
      const d = angleDelta(this.facing, td.yaw);
      const turn = Math.sign(d) * Math.min(Math.abs(d), COMBAT.lock.turn * dt);
      this.facing += turn;
      this.turnRate = turn / dt;
      this.groundAcc = 0;
      this.turnKindNow = 'none';
    } else if (!air && dashing(cb)) {
      // P3-013: the dodge roll and the lunge's dash carry the body on their own ease out profile; the stick does not steer.
      // The dodge keeps the heading (the rat keeps facing its foe); the lunge turns onto its line.
      const D = cb.act === 'dodge' ? COMBAT.dodge : null;
      const sp = D ? dashSpeed(D.dist, D.time, cb.t, dt) : dashSpeed(COMBAT.lunge.dist, COMBAT.lunge.dash, cb.t, dt);
      this.vel = [cb.dir[0] * sp, cb.dir[1] * sp];
      let turn = 0;
      if (!D) {
        const d = angleDelta(this.facing, Math.atan2(cb.dir[0], cb.dir[1]));
        turn = Math.sign(d) * Math.min(Math.abs(d), COMBAT.lunge.turnRate * dt);
      }
      this.facing += turn;
      this.turnRate = turn / dt;
      this.groundAcc = 0;
      this.turnKindNow = 'none';
    } else if (this.rollT > 0) {
      // Rolling: the body barrels along the run, the speed carried, the stick does not steer it.
      this.vel = [this.rollVel[0], this.rollVel[1]];
      const want = Math.atan2(this.vel[0], this.vel[1]);
      const d = angleDelta(this.facing, want);
      const turn = Math.sign(d) * Math.min(Math.abs(d), VERB_TURN_RATE * dt);
      this.facing += turn;
      this.turnRate = turn / dt;
      this.groundAcc = 0;
      this.turnKindNow = 'none';
    } else if (this.slipT > 0 && !air) {
      // P3-009: slipping on steel balls: the run slides on and dies, the stick does nothing, the hind end swings out.
      const v = Math.hypot(this.slipVel[0], this.slipVel[1]);
      const k = v > 1e-6 ? Math.max(0, v - this.slipDecel * dt) / v : 0;
      this.slipVel = [this.slipVel[0] * k, this.slipVel[1] * k];
      this.vel = [this.slipVel[0], this.slipVel[1]];
      const turn = this.slipSpin * dt * Math.min(1, this.slipT / 0.25);
      this.facing += turn;
      this.turnRate = turn / dt;
      this.groundAcc = 0;
      this.turnKindNow = 'none';
    } else if (this.landSlideT > 0 && !air) {
      // P4-004: a landing on a wet floor slides on along the run (`WET.landSlide` m), the stick does not steer it.
      const v = Math.hypot(this.landSlideVel[0], this.landSlideVel[1]);
      const k = v > 1e-6 ? Math.max(0, v - this.landSlideA * dt) / v : 0;
      this.landSlideVel = [this.landSlideVel[0] * k, this.landSlideVel[1] * k];
      this.vel = [this.landSlideVel[0], this.landSlideVel[1]];
      this.turnRate = 0;
      this.groundAcc = 0;
      this.turnKindNow = 'none';
    } else if (!air && P.ground.facing >= 0.5) {
      // Weighty and Balanced (P2-102): the rat runs where it faces, with momentum, skids, arcs, pivots and turns in place.
      const g = stepGround(
        { vel: this.vel, facing: this.facing, acc: this.groundAcc, turn: this.turnKindNow, side: this.turnSide },
        { dir: stick ? [dx / len, dz / len] : null, speed: stick ? speed * mag : 0, sneak: this.style === 'sneak', speedMul: mul },
        dt,
        P,
      );
      this.turnRate = (g.facing - this.facing) / dt;
      this.facing = g.facing;
      this.vel = g.vel;
      this.groundAcc = g.acc;
      this.turnKindNow = g.turn;
      this.turnSide = g.side;
    } else if (air && this.chimneyFlight) {
      // P5-076: a chimney flight goes across whatever the stick says; the stick only drifts it along the walls.
      const k = stick ? (speed * mag) / len : 0;
      this.vel = chimneyVel(this.vel, this.chimneyFlight.dir, this.chimneyFlight.along, [dx * k, dz * k], dt);
      this.turnRate = 0;
      this.groundAcc = 0;
      this.turnKindNow = 'none';
    } else if (air && this.topLand) {
      // P5-078: over the top of the wall ahead: on across to the stop depth, then straight down onto the top.
      const k = stick ? (speed * mag) / len : 0;
      this.vel = topLandVel(this.vel, this.topLand, this.controller.feetPosition(), [dx * k, dz * k], dt);
      this.turnRate = 0;
      this.groundAcc = 0;
      this.turnKindNow = 'none';
    } else {
      if (stick) {
        const target = Math.atan2(dx, dz);
        if (P.ground.facing >= 0.5) {
          // In the air the facing driven presets turn the body at their rate for the speed (the velocity is the air rule's).
          const next = turnToward(this.facing, target, Math.hypot(this.vel[0], this.vel[1]), dt, mul, P);
          this.turnRate = (next - this.facing) / dt;
          this.facing = next;
        } else {
          const d = angleDelta(this.facing, target);
          const turn = Math.sign(d) * Math.min(Math.abs(d), P.turn.rate * dt);
          this.facing += turn;
          this.turnRate = turn / dt;
        }
      } else {
        this.turnRate = 0;
      }
      const k = stick ? (speed * mag) / len : 0;
      this.vel = stepVelocity(this.vel, [dx * k, dz * k], dt, { air, stick, speedMul: mul }, P);
      this.groundAcc = 0;
      this.turnKindNow = 'none';
    }
    // P5-082: touched down on the lip of a top (the feet met it before the stop depth): on in to the depth, stick idle.
    if (!air && this.topSettle && !stick) {
      const ts = this.topSettle;
      const f = this.controller.feetPosition();
      const left = ts.depth - (ts.plane - (f[0] * ts.normal[0] + f[2] * ts.normal[1]));
      const dir: [number, number] = [-ts.normal[0], -ts.normal[1]];
      const a = left > 0.002 ? Math.min(MOVE.wallKick.chimney.topSeek, left / dt) : 0;
      const cur = this.vel[0] * dir[0] + this.vel[1] * dir[1];
      this.vel = [this.vel[0] + (a - cur) * dir[0], this.vel[1] + (a - cur) * dir[1]];
      if (a === 0) this.topSettle = null;
    }
    // P3-013: planted for a bite, slowed in a lunge's recovery (most after a miss: the opening).
    if (!air && steppingIn(cb) && cb.aim !== null) {
      // P4-067: a locked bite steps in toward its rat on an ease out (the stick does not steer it).
      const sp = dashSpeed(cb.step, COMBAT.lock.stepTime, cb.t, dt);
      this.vel = [Math.sin(cb.aim) * sp, Math.cos(cb.aim) * sp];
    } else if (!air && (cb.act === 'bite' || cb.act === 'recover')) {
      const cap = (cb.act === 'bite' ? COMBAT.bite.slow : cb.missed ? COMBAT.lunge.slow : 0.5) * PLAYER_SPEED.walk * mul;
      const v = Math.hypot(this.vel[0], this.vel[1]);
      if (v > cap) this.vel = [(this.vel[0] * cap) / v, (this.vel[1] * cap) / v];
    }
    if (!air && cb.act === 'bite' && cb.aim !== null) {
      // P4-067: the soft lock turns the body onto the locked rat.
      const d = angleDelta(this.facing, cb.aim);
      const turn = Math.sign(d) * Math.min(Math.abs(d), COMBAT.lock.turn * dt);
      this.facing += turn;
      this.turnRate = turn / dt;
    }
    // P5-012: a blocked lunge shoves Haru back along the strike (eased out over `SHIELD.shoveTime`, the stick does not
    // steer it); the raised guard squares up to the soft lock's rat while the stick is centred.
    if (this.shove && !air && !dashing(cb)) {
      const sh = this.shove;
      const sp = dashSpeed(SHIELD.shove, SHIELD.shoveTime, sh.t, dt);
      this.vel = [sh.dir[0] * sp, sh.dir[1] * sp];
      sh.t += dt;
      if (sh.t >= SHIELD.shoveTime - 1e-9) this.shove = null;
    } else if (this.shove) this.shove = null;
    if (!air && this.shield.up && !stick && this.lockYaw !== null && !dashing(cb)) {
      const d = angleDelta(this.facing, this.lockYaw);
      const turn = Math.sign(d) * Math.min(Math.abs(d), GUARD_TURN * dt);
      this.facing += turn;
      this.turnRate = turn / dt;
    }
    // P2-064: the run out off a slide's low end eases back to the stick's speed (at least a walk) in `runOutTau` s.
    if (this.runOutT > 0 && !air) {
      const want = Math.max(PLAYER_SPEED.walk * mul, stick ? speed * mag : 0);
      const v = Math.hypot(this.vel[0], this.vel[1]);
      if (v > want) {
        const k = (want + (v - want) * Math.exp(-dt / MOVE.slide.runOutTau)) / v;
        this.vel = [this.vel[0] * k, this.vel[1] * k];
      }
    }
    // Landing recovery (P2-103): for a moment after a 0.25 to 0.6 m landing the speed is capped (a jump is still allowed).
    if (this.recoverT > 0 && !air) {
      const cap = BODY.recover.cap * speed;
      const v = Math.hypot(this.vel[0], this.vel[1]);
      if (v > cap) this.vel = [(this.vel[0] * cap) / v, (this.vel[1] * cap) / v];
    }
    // P2-179: perched on a corner (the centre past a top's edge), the stick toward the top steps the rat on at once, and a
    // still rat settles back onto it, instead of turning in place or creeping off the round of the capsule.
    if (!air && this.rollT <= 0 && this.gatherN === 0 && !dashing(cb)) {
      this.perch = sensePerch(this.physics, this.controller.feetPosition(), this.perch);
      if (this.perch) this.vel = perchVelocity(this.vel, this.perch, stick ? [dx / len, dz / len] : null, dt);
    } else this.perch = null;
    // Push off (P2-103): a skid-turn or pivot that ends with the stick held plants and pushes (an additive pose).
    if (!air && (this.turnPrev === 'skid' || this.turnPrev === 'pivot') && this.turnKindNow === 'none' && stick) {
      this.animator.clips.play('push_off');
    }
    // P4-004: a slip's splash replaces the skid's scuff.
    if (!air && this.rollT <= 0 && this.slipT <= 0 && !dashing(cb)) this.skidScuff(stick);
    this.turnPrev = this.turnKindNow;
    this.kick[0] *= Math.exp(-3 * dt);
    this.kick[1] *= Math.exp(-3 * dt);
    if (air) this.fallSpeed = Math.max(this.fallSpeed, -this.controller.verticalSpeed);
    const g = jumpGravity(this.mode === 'air' ? this.jumpKind : 'none', this.controller.verticalSpeed, this.jumpCut);
    this.airGravity = g;
    this.catchLip(dt, air, g);
    // A bulky carry runs into the squeeze mouth blockers (P2-091): the refusal is physical, not only the prompt.
    this.controller.setBulky(this.carried?.spec.carry?.bulky === true);
    // The water's push rides on top of the rat's own run (out of the water, and in the air, it fades in a few frames).
    // P5-005: a current (`FlowZone.current`) pushes only a swimmer: a rat standing or wading in one is not carried.
    this.waterCarry = stepCarry(this.waterCarry, water && water.zone.current !== true ? water.flow : null, dt);
    // P4-005: a wind gust pushes a rat on the ground along its direction (a sneaking rat braces; never over an edge).
    this.gustCarry = stepGustCarry(this.gustCarry, air ? null : this.gustPush(), dt);
    if (this.gustOverT > 0) {
      this.gustOverT = Math.max(0, this.gustOverT - dt);
      if (air && this.jumpKind === 'none') {
        this.gustOverT = 0;
        this.ctx?.bus.emit('player:blown_off', { what: 'ledge', zone: this.gustOverZone, pos: this.pos3(), style: this.style });
      }
    }
    this.pushDir = [this.vel[0] + this.kick[0], this.vel[1] + this.kick[1]];
    this.controller.step(dt, this.vel[0] + this.kick[0] + this.waterCarry[0] + this.gustCarry[0], this.vel[1] + this.kick[1] + this.waterCarry[1] + this.gustCarry[1], g, MOVE.jump.terminal);
    if (this.jumpKind === 'ground') this.jumpHeld += dt;
  }

  /**
   * P4-012 swimming (`swim.ts`): the body turns toward the stick at the swim rate and paddles where it faces (slower while it
   * turns), the speed easing to 0.55 m/s (0.8 sprinting, 0.3 tired, x0.8 carrying); the feet ride the float height under
   * the surface (`RatController.swimStep`: walls and edges still stop it); a flow zone carries the swimmer like a wader.
   * Each paddle stroke while moving is a 0.6 m splash on water.
   */
  private runSwim(dt: number, dx: number, dz: number, len: number, mag: number, sprintActive: boolean): void {
    const S = MOVE.swim;
    const w = this.swimWater;
    const feet = this.controller.feetPosition();
    const stick = len > 0.3;
    const top = swimTopSpeed({ sprint: sprintActive, tired: this.stamina.exhausted, carrying: this.carried !== null, speedMul: this.tuning.speedMul });
    let target: V2 = [0, 0];
    if (stick) {
      const want = Math.atan2(dx, dz);
      const next = swimTurn(this.facing, want, dt);
      this.turnRate = (next - this.facing) / dt;
      this.facing = next;
      // Paddling goes where the body points: a hard turn swims on slowly round it.
      const along = Math.max(0.2, Math.cos(wrapDelta(this.facing, want)));
      const f = forwardOf(this.facing);
      target = [f[0] * top * mag * along, f[1] * top * mag * along];
    } else this.turnRate = 0;
    this.vel = stepSwimVel(this.vel, target, dt);
    this.style = sprintActive ? 'sprint' : 'walk';
    this.sprinting = sprintActive;
    this.groundAcc = 0;
    this.turnKindNow = 'none';
    // The water's flow carries the swimmer (the sample counts feet anywhere from the floor to the surface).
    const sample = this.ctx?.water?.(feet) ?? null;
    this.wading = sample;
    this.waterCarry = stepCarry(this.waterCarry, sample ? sample.flow : null, dt);
    this.gustCarry = stepGustCarry(this.gustCarry, null, dt);
    this.controller.setBulky(this.carried?.spec.carry?.bulky === true);
    this.pushDir = [this.vel[0], this.vel[1]];
    const surface = w ? w.surface : feet[1] + S.float;
    this.controller.swimStep(dt, this.vel[0] + this.waterCarry[0], this.vel[1] + this.waterCarry[1], floatFeetY(surface, w ? w.floor : null), S.rise);
    // Paddle strokes: the clip's clock, and a splash a stroke while moving.
    const sp = Math.hypot(this.vel[0], this.vel[1]);
    const st = stepStroke(this.strokePhase, sp, dt);
    this.strokePhase = st.phase;
    this.surface = 'water';
    if (st.stroke && sp > S.quiet) {
      // P5-005: the rushing water of a current masks a stroke to x0.5.
      this.noise('step', S.noise * this.tuning.noiseMul * strokeNoiseMul(sample));
      if (!this.foley.muted) this.foley.play(WADE, this.pos3(), 0.45 + 0.4 * Math.min(1, sp / S.sprint), 'water', foleyNow());
    }
  }

  /**
   * P2-175 lip catch: rising toward the rim of an overhang this jump can grab (the stick held toward it, as for a ledge
   * grab), the body is held at the rim's face instead of going in under it; once the chest is level with the face the
   * ledge grab (or a landing on top) takes over. Only the speed toward the face is held back. The air speed after it
   * follows the real move (`postStep`), so the hold also takes the run's momentum out.
   */
  private catchLip(dt: number, air: boolean, g: number): void {
    const holding = this.lip !== null;
    this.lip = null;
    // A jump still gathering on the floor counts too, with the take off speed it is about to leave with (pressed with the
    // snout at the rim, the run carried the feet in under it before they left the floor).
    const gathering = !air && this.gatherN > 0 && this.mode === 'ground';
    this.carryOverLip(air, gathering, holding);
    if (!(air || gathering) || !this.lipStick || this.ledgeLock > 0 || !this.ctx) return;
    const vy = gathering ? MOVE.jump.v0 : this.controller.verticalSpeed;
    const sp = Math.hypot(this.vel[0], this.vel[1]);
    if (vy <= 0 || sp < 0.05) return;
    const feet = this.controller.feetPosition();
    const lip = senseLip(this.physics, feet, [this.vel[0] / sp, this.vel[1] / sp], vy, gathering ? MOVE.jump.rise : g, { speed: sp, step: sp * dt, holding, delay: gathering ? (this.gatherN - this.gatherK + 1) * dt : 0, from: gathering ? feet[1] : this.takeoffY });
    if (!lip) return;
    this.lip = lip;
    const [nx, nz] = lip.ledge.normal;
    const toward = -(this.vel[0] * nx + this.vel[1] * nz);
    const allowed = Math.max(0, lip.room) / dt;
    if (toward <= allowed) return;
    const cut = toward - allowed;
    this.vel = [this.vel[0] + nx * cut, this.vel[1] + nz * cut];
    this.lipCarry = { top: lip.ledge.top, normal: [nx, nz], speed: Math.max(this.lipCarry?.speed ?? 0, toward) };
  }

  /**
   * P2-176: after a lip hold, the feet up over the rim's top with the stick still held toward it: the speed toward the face
   * the hold took out comes back (the jump goes on onto the top, as one that was never held). A hold that ends below the
   * top (the ledge grab takes over, or the jump falls back) gives nothing back.
   */
  private carryOverLip(air: boolean, gathering: boolean, holding: boolean): void {
    const c = this.lipCarry;
    if (!c) return;
    if (!(air || gathering) || !this.lipStick) {
      this.lipCarry = null;
      return;
    }
    if (!air || holding || this.controller.feetPosition()[1] < c.top - 0.005) return;
    this.lipCarry = null;
    const [nx, nz] = c.normal;
    const toward = -(this.vel[0] * nx + this.vel[1] * nz);
    if (toward >= c.speed) return;
    const add = c.speed - toward;
    this.vel = [this.vel[0] - nx * add, this.vel[1] - nz * add];
  }

  /** Counts down the landing aftermath (roll, crouch, stun) and the flip. */
  private landTimers(dt: number): void {
    this.rollT = Math.max(0, this.rollT - dt);
    this.crouchT = Math.max(0, this.crouchT - dt);
    this.stunT = Math.max(0, this.stunT - dt);
    if (this.slipT > 0 && this.slipT - dt <= 0 && this.slipWet) this.wetSlipCool = WET_SLIP_COOL;
    this.slipT = Math.max(0, this.slipT - dt);
    if (this.slipT <= 0) this.slipWet = false;
    this.wetSlipCool = Math.max(0, this.wetSlipCool - dt);
    // P4-004: the wet landing slide runs on the ground only; a roll's starts when the roll ends, with the speed it carried.
    if (this.mode !== 'ground') this.landSlideT = 0;
    else this.landSlideT = Math.max(0, this.landSlideT - dt);
    if (this.landSlidePending !== null && (this.mode !== 'ground' || this.rollT <= 0)) {
      const fall = this.landSlidePending;
      this.landSlidePending = null;
      if (this.mode === 'ground') this.startLandSlide(fall);
    }
    this.flipT = Math.max(0, this.flipT - dt);
    this.recoverT = Math.max(0, this.recoverT - dt);
    this.goalRingOffT = Math.max(0, this.goalRingOffT - dt);
    // P4-004: delicate gnawables' tear meters cool while the teeth are not on them.
    for (const [id, p] of this.gnawProgress) if (p.tear > 0 && !(this.mode === 'gnaw' && this.gnawing?.id === id)) coolGnaw(p, dt);
    this.runOutT = this.mode === 'ground' ? Math.max(0, this.runOutT - dt) : 0;
  }

  /** A kill volume (a drop into the void, a deep drain) knocks the rat out at once (P2-058). */
  private checkKill(feet: Vec3Tuple): void {
    if (this.knockedOut) return;
    for (const k of this.ctx?.killVolumes ?? []) {
      if (feet[0] >= k.min[0] && feet[0] <= k.max[0] && feet[1] >= k.min[1] && feet[1] <= k.max[1] && feet[2] >= k.min[2] && feet[2] <= k.max[2]) {
        this.knockOut(Math.max(0, this.peakY - feet[1]), 'volume');
        return;
      }
    }
  }

  /** Knocked out: the rat lies still; whoever runs the world restarts it at the last checkpoint (`player:knockout`). */
  private knockOut(height: number, cause: 'fall' | 'volume' | 'health'): void {
    this.knockedOut = true;
    this.knockCauseNow = cause;
    cancelCombat(this.combat);
    this.vel = [0, 0];
    this.rollT = this.crouchT = 0;
    this.stunT = LANDING.stun;
    this.animator.clips.play('hard_land');
    this.sfx('sfx_rat_knockout');
    this.ctx?.bus.emit('player:knockout', { height, cause, pos: this.pos3() });
  }

  /** What knocked the rat out (a fall, a kill volume, its last health pip), or null while it is up. */
  get knockCause(): 'fall' | 'volume' | 'health' | null {
    return this.knockedOut ? this.knockCauseNow : null;
  }

  /**
   * P3-006: damage landed (the region runtime's health model decided it): the hurt squeak, a camera shake (Camera shake
   * setting), and a flinch; the last pip knocks the rat out instead (cause `health`, the caught flow follows).
   */
  hurt(o: { knockout: boolean }): void {
    if (this.knockedOut) return;
    this.sfx('sfx_rat_hurt');
    this.shakeCamera(Math.max(SHAKE.hurt, activeMove().cam.shakeImpact));
    this.hurts++;
    if (o.knockout) {
      this.knockOut(0, 'health');
      return;
    }
    this.animator.clips.play('flinch');
  }

  private enter(r: ModeResult, s: { gnawTarget: Gnawable | null; climbTarget: Climbable | null; poleHit?: { pole: ClimbPole; s: PoleState } | null; squeezeEntry: SqueezeEntry | null; ledge: LedgeHit | null; feet: Vec3Tuple; balanceHit?: BalanceHit | null; cordHit?: CordHit | null; slideHit?: SlideHit | null; padHit?: Launcher | null }): void {
    const from = this.mode;
    const bus = this.ctx?.bus;
    const reach = this.reachLedge;
    // P2-175: a lip hold lasts only through one free move (a grab, climb or any verb ends it).
    if (r.mode !== 'air' && r.mode !== 'ground') this.lip = this.lipCarry = null;
    // Leaving a mode.
    // Off a balance line (P2-061): the run along it carries into the next mode (a jump, a step off, the floor at its end).
    const bal = from === 'balance' ? this.balancing : null;
    const offSide = this.balanceStep.off;
    if (bal) {
      const at = lineAt(bal.line, bal.s);
      this.vel = [at.dir[0] * bal.v, at.dir[1] * bal.v];
    }
    // Off a slide (P2-064): a jump or a drop off its end keeps the ride's horizontal speed; the run out at the low end
    // carries the whole ride's speed on along the floor (the slide bends onto it there).
    const sl = from === 'slide' ? this.sliding : null;
    if (sl) {
      const at = slideAt(sl.path, sl.s);
      const h = r.reason === 'slide_end' ? sl.v : sl.v * Math.cos(at.slope);
      this.vel = [at.dir[0] * h, at.dir[1] * h];
      this.slideLock = MOVE.slide.catch * 4;
      this.sfx('sfx_gutter_slide', 'stop');
    }
    // A landing is classed by its fall height (P2-058): the event carries `land_roll`, `land_hard` ... for the others. A
    // landing on a balance line is always a normal one (its noise, its squash): the line catches the rat.
    if (from === 'air' && r.mode === 'balance') this.landOnLine(s.balanceHit?.line ?? null);
    // A landing on a slide is a normal landing too (its noise on the slide's surface), then the ride.
    if (from === 'air' && r.mode === 'slide' && s.slideHit) {
      this.surface = s.slideHit.path.surface;
      this.landOnLine(null);
    }
    // P5-078, P5-082: landed during a chimney flight or a top landing (on the top of the wall ahead, or back on the
    // chimney's floor): the speed across is spent here, before a buffered press jumps on this same step, and the rat is
    // held `hold` s: a jump then goes straight up, so mashing jump never hops him off a thin top's far side.
    if (from === 'air' && r.mode === 'ground') {
      const fd: readonly [number, number] | null = this.chimneyFlight?.dir ?? (this.topLand ? [-this.topLand.normal[0], -this.topLand.normal[1]] : null);
      if (fd) {
        const a = this.vel[0] * fd[0] + this.vel[1] * fd[1];
        if (a > 0) this.vel = [this.vel[0] - a * fd[0], this.vel[1] - a * fd[1]];
        this.topHoldT = MOVE.wallKick.chimney.hold;
        this.topSettle = this.topLand;
      }
    }
    const reason = from === 'air' && r.mode === 'ground' ? this.land() : r.reason;
    if (from === 'hide' && r.reason !== 'hide_out') this.leaveHide();
    this.mode = r.mode;
    if (r.mode !== 'air' || from !== 'air') this.reachLedge = null;
    // The hang clip is held: anything but hanging or the pull up that follows lets it go (P2-056: a pull up that ended
    // before it was fully faded in left ledge_hang under the walk and the next climb, the rat climbed head down).
    if (r.mode !== 'hang' && r.mode !== 'mantle') this.animator.clips.stop('ledge_hang');
    // P6-051: every way out of the verb ends the chew (the floor went from under her: a tilting sign).
    if (r.mode !== 'gnaw') this.chewEnd();
    // Squeezing and hiding use the short capsule (the model shows it as a crawl pose, never a squash).
    this.controller.setLow(r.mode === 'squeeze' || r.mode === 'hide');
    bus?.emit('player:mode', { from, to: r.mode, reason });
    // P5-078: the chimney hint counts jumps off the floor, landings back on it and kicks.
    if (r.reason === 'wall_kick') kickHintEvent(this.kickHint, 'kick');
    else if (r.reason === 'jump' && from === 'ground') kickHintEvent(this.kickHint, 'jump');
    else if (from === 'air' && r.mode === 'ground') kickHintEvent(this.kickHint, 'land');
    // The double jump comes back with support: landing, a ledge grab, a climb, a cord (not a jump off a wall).
    if (r.mode === 'ground' || r.mode === 'hang' || r.mode === 'climb' || r.mode === 'mantle' || r.mode === 'balance' || r.mode === 'swing' || r.mode === 'zip' || r.mode === 'slide' || r.mode === 'swim') this.airJumps = 1;
    // P4-012: in and out of the water (missions and the HUD listen).
    if (r.mode === 'swim' && from !== 'swim') bus?.emit('player:swim', { swimming: true, reason });
    else if (from === 'swim' && r.mode !== 'swim') bus?.emit('player:swim', { swimming: false, reason });
    if (r.mode !== 'slide') {
      this.sliding = null;
      this.slideStep = { end: false, over: 0 };
      this.slideDrop = false;
    }
    if (r.mode !== 'balance') {
      this.balancing = null;
      this.balanceStep = { off: 0, end: false, turn: 0 };
    }
    if (r.mode !== 'air') {
      this.jumpKind = 'none';
      this.jumpCut = false;
    }

    switch (r.reason) {
      case 'jump': {
        // P5-082: held on a chimney top: straight up, no speed carried across or along.
        if (this.topHoldT > 0 && from === 'ground') {
          this.vel = [0, 0];
          this.topHoldT = 0;
          this.topSettle = null;
        }
        this.controller.jump(MOVE.jump.v0, true);
        this.coyote = 0;
        this.fallSpeed = 0;
        this.bufferT = 0;
        this.airSprint = this.sprinting;
        this.jumpKind = 'ground';
        this.jumpCut = false;
        this.jumpReleased = false;
        // The height counts from the press (P2-103): the jump knows how long the gather took and whether the button was
        // already let go in it (see the variable jump in `preStep`).
        this.jumpHeld = 0;
        this.gatherDur = this.heldAtTakeoff;
        this.relHeld = this.relPending;
        // P6-011: with a tap jump carry (the oath scroll) every ground jump is a tap: the press counts as let go at once.
        if (this.carried?.spec.carry?.tapJump === true) this.relHeld = this.relHeld >= 0 ? Math.min(this.relHeld, this.gatherDur) : this.gatherDur;
        this.heldAtTakeoff = 0;
        this.relPending = -1;
        gatherTakeoff(this.body);
        this.takeoffY = s.feet[1];
        this.takeoffSpeed = Math.hypot(this.vel[0], this.vel[1]);
        this.rollT = 0;
        this.sfx('sfx_rat_jump');
        this.noise('jump', actionRadius('jump', this.surface, this.tuning.noiseMul));
        break;
      }
      case 'double_jump':
        // Once per air time: a forward flip that adds about 0.25 m above where it was pressed (P2-057).
        this.controller.setVerticalSpeed(MOVE.double.v);
        this.jumpKind = 'double';
        this.jumpCut = false;
        this.airJumps = 0;
        // P5-076: a chimney flight goes on (it presses the rat onto the top of the wall ahead).
        this.bufferT = this.kickBufT = 0;
        this.fallSpeed = 0;
        this.flipT = MOVE.double.flip;
        this.animator.clips.play('flip');
        this.sfx('sfx_rat_flip_whoosh');
        // A whoosh in the air: no surface under it.
        this.ctx?.bus.emit('noise:emit', { kind: 'jump', pos: this.pos3(), radius: MOVE.double.noise * this.tuning.noiseMul, source: 'player' });
        break;
      case 'wall_kick': {
        // P3-002: push off the wall touched in the air with the hind legs, turned away from it: `MOVE.wallKick.out` m/s
        // along its normal and `up` m/s up (about 0.26 m above the kick, landing about 0.55 m out). The press is spent,
        // the double jump stays as it was (a kick never gives it back), the stick is locked for a moment and this wall
        // for `lock` s, so only two walls (a chimney) take the rat up.
        const hit = this.wallTouch?.hit;
        if (!hit) break;
        const k = kickMotion(hit.normal);
        this.animator.clips.play('wall_kick');
        this.reachFor(null);
        this.facing = Math.atan2(hit.normal[0], hit.normal[1]);
        this.turnRate = 0;
        // The nose stop held the drawn body back from the wall it faced; turned away, that hold would push the rump into it.
        this.noseBack = this.noseBackPrev = this.drawnBack = 0;
        this.kick = [0, 0];
        this.vel = k.vel;
        this.takeoffSpeed = MOVE.wallKick.out;
        this.takeoffY = s.feet[1];
        this.jumpKind = 'kick';
        this.jumpCut = false;
        this.controller.setVerticalSpeed(k.vy);
        this.coyote = 0;
        this.bufferT = 0;
        this.fallSpeed = 0;
        this.airSprint = false;
        this.flipT = 0;
        this.animator.clips.stop('flip');
        this.kickCtl = MOVE.wallKick.control;
        this.kickLock = { hit, t: MOVE.wallKick.lock };
        this.wallTouch = null;
        this.kickBufT = 0;
        // P5-076: a wall facing this one across a chimney: the kick flies to it whatever the stick says.
        this.chimneyFlight = null;
        this.topLand = null;
        if (this.ctx) {
          const W = MOVE.wallKick.chimney.width;
          const f0 = this.pos3();
          const across = senseWall((o, d, m, solid) => this.physics.raycastWorld(o, d, m, solid), f0, [hit.normal], this.ctx.climbables, W - BODY_REACH);
          if (across && facesAcross(across, hit) && across.dist + hit.dist <= W + 1e-6) this.chimneyFlight = { dir: [hit.normal[0], hit.normal[1]], along: MOVE.wallKick.out, to: across, t: 0 };
        }
        // Claws on the wall: the scuff and its noise are the wall's surface (TECH.md "Stealth balance": 1.0 m on tile).
        this.sfx('sfx_rat_wall_kick_scuff', undefined, hit.surface);
        this.ctx?.bus.emit('noise:emit', { kind: 'jump', pos: [...hit.point], radius: MOVE_NOISE.wallKick * SURFACE_INFO[hit.surface].loud * this.tuning.noiseMul, surface: hit.surface, source: 'player' });
        break;
      }
      case 'fall':
        this.fallSpeed = 0;
        this.airSprint = this.sprinting;
        this.takeoffSpeed = Math.hypot(this.vel[0], this.vel[1]);
        this.jumpKind = 'none';
        break;
      case 'grab_ledge':
        // P2-053 pose clips: hanging and pulling up are clips over the climb gait (the head stays the gait's). The back
        // stretches as the paws catch the edge (the additive reach, P2-057).
        // P2-109: the hang is the climb pose at the top of the ledge's face (the surface follow on `ledgeClimbable`, front
        // paws on the edge), as at the top of a towel; the feet ease from where the paws caught the edge to the hang
        // (`MOVE.ledge.catch`): no snap.
        // The look the reach already showed is kept (no second snap).
        if (s.ledge) {
          const look = reach && sameLedge(reach.hit, s.ledge) ? reach.look : null;
          this.hanging = { ledge: s.ledge, look: look ?? ledgeClimbable(this.physics, s.ledge), hold: 0, from: [...s.feet], c: 0, side: 0 };
          if (!look) this.animator.snapSurface();
        }
        this.fallSpeed = 0;
        this.vel = [0, 0];
        if (s.ledge) this.facing = Math.atan2(-s.ledge.normal[0], -s.ledge.normal[1]);
        // P2B-015: the paws catch the edge.
        if (s.ledge && !this.foley.muted) this.foley.play(LEDGE_GRAB, this.pos3(), 0.8, this.physics.surfaceBelow(s.ledge.land[0], s.ledge.land[1], s.ledge.land[2]));
        break;
      case 'pull_up':
        // P2B-015: the scrabble of the pull up, on what the ledge's top is made of.
        if (this.hanging && !this.foley.muted) {
          const l = this.hanging.ledge.land;
          this.foley.play(LEDGE_PULLUP, this.pos3(), 0.8, this.physics.surfaceBelow(l[0], l[1], l[2]));
        }
        // P2-109: the climb top mantle over the ledge's edge (MOVE.ledge.pull): the surface follow arches the back over
        // the edge and the crest clip plays the pull up's limbs. From where the feet are (a pull up during the catch
        // starts there, not at the hang).
        if (this.hanging) this.mantle = { from: [...s.feet], to: this.hanging.ledge.land, t: 0 };
        this.mantleLedge = this.hanging?.ledge ?? null;
        this.mantleClimb = this.hanging?.look ?? null;
        this.hanging = null;
        break;
      case 'hang_jump': {
        // P2-109: jump with the stick held away from the wall: push off it with the hind legs, turned away from it, up and
        // back (about 0.11 m up, landing about 0.45 m out from a 0.6 m ledge). The double jump is still there (the grab gave
        // it back); the same edge is locked for a moment so the rat does not catch it again on the way up.
        const n = this.hanging?.ledge.normal ?? [-Math.sin(this.facing), -Math.cos(this.facing)];
        this.animator.clips.play('wall_kick');
        this.animator.dropSurface();
        this.hanging = null;
        this.ledgeLock = 0.4;
        this.facing = Math.atan2(n[0], n[1]);
        this.vel = [n[0] * MOVE.ledge.kickOut, n[1] * MOVE.ledge.kickOut];
        this.controller.setVerticalSpeed(MOVE.ledge.kickUp);
        this.jumpKind = 'none';
        this.coyote = 0;
        this.bufferT = 0;
        this.fallSpeed = 0;
        this.airSprint = false;
        this.takeoffY = s.feet[1];
        this.takeoffSpeed = MOVE.ledge.kickOut;
        this.sfx('sfx_rat_jump');
        this.noise('jump', actionRadius('jump', this.surface, this.tuning.noiseMul));
        break;
      }
      case 'let_go':
        this.hanging = null;
        this.ledgeLock = 0.4;
        this.vel = [0, 0];
        this.takeoffSpeed = 0;
        this.jumpKind = 'none';
        this.controller.setVerticalSpeed(0);
        break;
      case 'swim_in': {
        // P4-012: into the water. A fall keeps its run (the water slows it); a hard one splashes (its landing noise on water).
        const fall = from === 'air' ? Math.max(0, this.peakY - s.feet[1]) : 0;
        this.fallSpeed = 0;
        this.strokePhase = 0;
        this.swimClock.drownT = 0;
        this.surface = 'water';
        this.controller.setVerticalSpeed(0);
        if (from === 'air') this.noise('land', landRadius('water', fall, this.tuning.noiseMul));
        if (!this.foley.muted) this.foley.play(WADE, this.pos3(), from === 'air' ? 1 : 0.6, 'water', foleyNow());
        break;
      }
      case 'swim_stand':
        this.vel = [this.vel[0] * 0.5, this.vel[1] * 0.5];
        break;
      case 'swim_out': {
        // P4-012: the pull up out of the water onto the edge (the ledge pull up's mantle, from the floating feet).
        const l = this.swimOutLedge;
        if (l) {
          this.mantle = { from: [...s.feet], to: l.land, t: 0 };
          this.mantleLedge = l;
          this.mantleClimb = ledgeClimbable(this.physics, l);
          this.facing = Math.atan2(-l.normal[0], -l.normal[1]);
          if (!this.foley.muted) this.foley.play(LEDGE_PULLUP, this.pos3(), 0.8, this.physics.surfaceBelow(l.land[0], l.land[1], l.land[2]));
        }
        this.vel = [0, 0];
        this.waterCarry = [0, 0];
        break;
      }
      case 'mantle_done':
        this.mantle = null;
        this.mantleLedge = null;
        this.mantleClimb = null;
        this.fallSpeed = 0;
        break;
      case 'climb_start':
        if (s.climbTarget) {
          const l = toLocal(s.climbTarget, s.feet);
          this.climbing = { c: s.climbTarget, s: { u: l.u, h: Math.max(0, l.h) }, from: [...s.feet], t: 0, stick: climbStickLatch(this.stickRaw) };
          this.facing = Math.atan2(-s.climbTarget.normal[0], -s.climbTarget.normal[1]);
        } else if (s.poleHit) {
          // P2-062: on a pole the rat faces its axis; its face (the climb look and the surface follow) turns with it.
          const p = s.poleHit.pole;
          const ps = { ...s.poleHit.s };
          this.climbing = { c: this.poleFaceOf(p, ps.theta), s: { u: 0, h: ps.h }, pole: { p, s: ps, dir: 0 }, from: [...s.feet], t: 0, stick: climbStickLatch(this.stickRaw) };
          this.facing = ps.theta + Math.PI;
        }
        if (this.climbing) {
          // The grab; then a pulse every second of climbing (postStep). Claws on the thing itself: no floor surface.
          this.noise('climb', MOVE_NOISE.climbPerSec * this.tuning.noiseMul);
          this.climbScuff();
          this.climbNoiseT = 0;
        }
        this.fallSpeed = 0;
        break;
      case 'climb_top': {
        const cl = this.climbing;
        const pl = cl?.pole;
        if (cl && pl && pl.p.exit) this.mantle = { from: poleFeet(pl.p, pl.s), to: [...pl.p.exit], t: 0 };
        else if (cl) this.mantle = { from: climbFeet(cl.c, cl.s.u, cl.s.h), to: climbTopExit(cl.c, cl.s.u), t: 0 };
        // A pole's top is no edge to arch over: its mantle is the plain climb pose (only flat patches keep the follow).
        this.mantleClimb = cl && !pl ? cl.c : null;
        this.climbing = null;
        break;
      }
      case 'climb_bottom':
        // P6-017: he is still facing the pole: a stick away turns him through it, and that first step took it again.
        this.climbing = null;
        this.climbLock = 0.6;
        break;
      case 'climb_jump': {
        // P2-062: out along the rat's back (the wall's normal, or straight out from a pole's axis), turned away from it and
        // pushing off with the hind legs like the hang's kick back: `CLIMB.kickOff` m/s out (kept like a jump's run, the
        // stick steers it as in any jump) and `CLIMB.kickUp` m/s up: 0.2 m up, back at the take off height 0.35 m out.
        // The press is spent (no buffered double jump right after it); the double jump is still there for later.
        const pl = this.climbing?.pole;
        const n: [number, number] = pl ? [Math.sin(pl.s.theta), Math.cos(pl.s.theta)] : (this.climbing?.c.normal ?? [0, 0]);
        this.animator.clips.play('wall_kick');
        this.animator.dropSurface();
        this.facing = Math.atan2(n[0], n[1]);
        this.kick = [0, 0];
        this.vel = [n[0] * CLIMB.kickOff, n[1] * CLIMB.kickOff];
        this.takeoffSpeed = CLIMB.kickOff;
        this.takeoffY = s.feet[1];
        this.jumpKind = 'other';
        this.controller.setVerticalSpeed(CLIMB.kickUp);
        this.climbing = null;
        this.climbLock = 0.35;
        this.coyote = 0;
        this.bufferT = 0;
        this.fallSpeed = 0;
        this.airSprint = false;
        this.sfx('sfx_rat_jump');
        this.noise('jump', actionRadius('jump', this.surface, this.tuning.noiseMul));
        break;
      }
      case 'squeeze_in':
        if (s.squeezeEntry) {
          this.squeezing = { entry: s.squeezeEntry, p: { s: 0, done: null } };
          this.facing = Math.atan2(s.squeezeEntry.dir[0], s.squeezeEntry.dir[1]);
          this.sfx('sfx_rat_squeeze');
          this.noise('squeeze', actionRadius('squeeze', this.surface, this.tuning.noiseMul));
        }
        break;
      case 'squeeze_out': {
        const sq = this.squeezing;
        this.squeezing = null;
        // P4-059: through to the other mouth (not backed out): missions read which gap and which way.
        if (sq && sq.p.done === 'forward') this.ctx?.bus.emit('player:squeezed', { gap: sq.entry.gap.id, from: sq.entry.from, to: sq.entry.from === 'a' ? 'b' : 'a', pos: this.controller.feetPosition() });
        break;
      }
      case 'gnaw_start':
        this.gnawing = s.gnawTarget;
        // P2B-015: the bites play while gnawing (postStep), the first one now.
        if (s.gnawTarget) {
          const set = gnawSetOf(s.gnawTarget.kind);
          this.chewStart(s.gnawTarget, set);
          this.foley.gnawT = 0;
          if (!this.foley.muted) this.foley.play(set.sfx, this.pos3(), 0.6, this.surface);
        }
        break;
      case 'gnaw_end':
        this.chewEnd();
        this.gnawing = null;
        break;
      case 'hide_in':
        if (this.hideRequest) {
          this.hiding = { spot: this.hideRequest, t: 0, from: s.feet, armed: false, yaw0: this.facing, yaw1: hideYaw(this.hideRequest, this.facing) };
          // P4-055 attempt 2: no snap to the spot's `view` yaw any more (a 0.6 m camera pop under the M18 roof vent): the hide
          // peek turns the camera to a spot that frames the rat and the threat or the way out, at a capped rate.
          this.sfx('sfx_hide_rustle');
          bus?.emit('player:hide', { hidden: true, spot: this.hideRequest.id, kind: this.hideRequest.kind });
        }
        this.hideRequest = null;
        this.velocity = 0;
        break;
      case 'hide_out':
        this.leaveHide();
        break;
      case 'balance_on':
        // P2-061: onto the line where it caught the feet (the snap eases out), the speed along it carried on.
        if (s.balanceHit) {
          const b = newBalance(s.balanceHit, s.feet, this.facing);
          const at = lineAt(b.line, b.s);
          const along = this.vel[0] * at.dir[0] + this.vel[1] * at.dir[1];
          const cap = MOVE.balance.sprint * this.tuning.speedMul;
          b.v = Math.max(-cap, Math.min(cap, along));
          this.balancing = b;
          this.surface = b.line.surface;
          this.balanceStep = { off: 0, end: false, turn: 0 };
        }
        this.fallSpeed = 0;
        this.coyote = COYOTE;
        this.jumpKind = 'none';
        this.rollT = this.crouchT = 0;
        break;
      case 'balance_end':
        // Off an end of the line onto whatever is there (a platform at its height, or nothing: then a fall).
        this.balanceLock = MOVE.balance.lock;
        this.controller.setVerticalSpeed(0);
        this.coyote = COYOTE;
        break;
      case 'swing_grab':
        if (s.cordHit) this.grabCord(s.cordHit, s.feet);
        break;
      case 'slide_on':
        // P2-064: onto the slide where it caught the feet, the run along its downhill direction carried in.
        if (s.slideHit) {
          const at = slideAt(s.slideHit.path, s.slideHit.s);
          const along = Math.max(0, this.vel[0] * at.dir[0] + this.vel[1] * at.dir[1]);
          this.sliding = newSlide(s.slideHit, s.feet, along, this.tuning.scale);
          this.slideStep = { end: false, over: 0 };
          this.slideDrop = false;
          this.surface = s.slideHit.path.surface;
          this.facing = at.heading;
          this.turnRate = 0;
          this.sfx('sfx_gutter_slide', 'start', this.surface);
        }
        this.fallSpeed = 0;
        this.coyote = COYOTE;
        this.jumpKind = 'none';
        this.rollT = this.crouchT = this.recoverT = 0;
        this.gatherN = this.gatherK = 0;
        this.reachFor(null);
        this.noseBack = this.noseBackPrev = this.drawnBack = 0;
        break;
      case 'slide_end':
        // The run out (P2-064): onto the floor at the ride's speed, eased back to a run (`moveFree`); never a landing.
        this.controller.setVerticalSpeed(0);
        this.coyote = COYOTE;
        this.runOutT = MOVE.slide.runOut;
        this.peakY = s.feet[1];
        break;
      case 'slide_off': {
        // Over a drop at the low end: into the air with the ride's velocity (its horizontal part set above).
        const v = sl ? slideVelocity(sl) : ([0, 0, 0] as Vec3Tuple);
        this.controller.setVerticalSpeed(v[1]);
        this.takeoffSpeed = Math.hypot(this.vel[0], this.vel[1]);
        this.takeoffY = s.feet[1];
        this.jumpKind = 'none';
        this.coyote = 0;
        this.fallSpeed = 0;
        this.airSprint = false;
        break;
      }
      case 'launch':
        if (s.padHit) this.fireLauncher(s.padHit, s.feet);
        break;
      case 'swing_jump':
      case 'swing_drop':
      case 'hook_release':
        this.letGoCord(r.reason === 'swing_jump', s.feet);
        break;
      case 'hook_grab':
      case 'zip_grab': {
        const aim = this.threadFire?.aim ?? null;
        this.threadFire = null;
        if (aim?.kind === 'hook') this.hookOn(aim, s.feet);
        else if (aim?.kind === 'zip') this.zipOn(aim, s.feet);
        break;
      }
      case 'zip_jump':
      case 'zip_drop':
      case 'zip_end':
        this.letGoZip(r.reason === 'zip_jump', s.feet);
        break;
      case 'balance_off': {
        // The stick held across the line: a little hop off to that side (P2-061), the line locked for a moment.
        const side = offSide || 1;
        const at = bal ? lineAt(bal.line, bal.s) : null;
        const left: [number, number] = at ? [at.dir[1], -at.dir[0]] : rightOf(this.facing).map((x) => -x) as [number, number];
        const B = MOVE.balance;
        this.vel = [this.vel[0] + left[0] * side * B.stepOut, this.vel[1] + left[1] * side * B.stepOut];
        this.controller.setVerticalSpeed(B.stepUp);
        this.balanceLock = B.lock;
        this.jumpKind = 'none';
        this.coyote = 0;
        this.bufferT = 0;
        this.fallSpeed = 0;
        this.airSprint = false;
        this.takeoffY = s.feet[1];
        this.takeoffSpeed = Math.hypot(this.vel[0], this.vel[1]);
        break;
      }
      default:
        break;
    }
    if (this.mode !== 'swing' && this.mode !== 'zip') this.swinging = null;
    if (this.mode !== 'zip') this.zipping = null;
    // P3-017: a Thread-Line held only while on it (any other way off lets go of it).
    if (this.threadHold && !this.swinging) this.dropThread();
  }

  /**
   * A landing on a balance line (P2-061): the line catches the rat whatever the fall, so it is a normal landing (its noise
   * on the line's surface, its squash), recorded like any other landing.
   */
  private landOnLine(line: BalanceLine | null): void {
    const v = this.fallSpeed;
    const feet = this.pos3();
    if (line) this.surface = line.surface;
    const height = Math.max(0, this.peakY - feet[1]);
    const speed = Math.hypot(this.vel[0], this.vel[1]);
    const soft = this.sneakWanted;
    this.lastLanding = { height: Math.round(height * 10000) / 10000, kind: 'normal', speed: Math.round(speed * 10000) / 10000, soft };
    this.peakY = feet[1];
    this.kick = [0, 0];
    this.flipT = 0;
    if (v > 0.8) {
      if (!this.foley.muted) this.foleyLand('normal', height, soft, this.surface);
      this.noise('land', landRadius(this.surface, height, this.tuning.noiseMul) * landingNoiseMul('normal', soft));
    }
    if (v > 1.0) {
      const gain = squashGain(height, activeMove());
      this.animator.clips.play('land_squash', { gain });
      this.squashMm = Math.round(BODY.squash.depthMm * gain * this.model.params.scale * 1000) / 1000;
    }
  }

  /** P2-065: the touch down of a drop inside the coyote time: the landing noise of its fall (a normal landing). */
  private coyoteLanding(drop: number): void {
    if (drop < MOVE_NOISE.coyoteLandFrom) return;
    const f = this.pos3();
    this.surface = this.physics.surfaceBelow(f[0], f[1], f[2]);
    if (!this.foley.muted) this.foleyLand('normal', drop, this.sneakWanted);
    this.noise('land', landRadius(this.surface, drop, this.tuning.noiseMul) * landingNoiseMul('normal', this.sneakWanted));
  }

  /**
   * P2-065 (TECH.md "Other move noises"): one scuff of `MOVE_NOISE.skid` m times the surface when a skid-turn starts, and
   * when the stick is let go at a gallop (`MOVE_NOISE.skidFrom` m/s or more: the sprint skid stop). Sneak never scuffs.
   */
  private skidScuff(stick: boolean): void {
    const v = Math.hypot(this.vel[0], this.vel[1]);
    const turnStart = this.turnKindNow === 'skid' && this.turnPrev !== 'skid';
    const stopStart = !stick && !this.skidDone && v >= MOVE_NOISE.skidFrom && this.style !== 'sneak';
    if (turnStart || stopStart) {
      this.noise('skid', actionRadius('skid', this.surface, this.tuning.noiseMul));
      // P2B-015: the scuff of the claws, on the floor's own surface (a splash in water).
      if (!this.foley.muted) {
        const t0 = foleyNow();
        const p = this.pos3();
        const fs = this.wading ? 'water' : this.foley.surfaceAt(p[0], p[1], p[2], this.surface);
        this.foley.play(skidBase(fs), p, SPEED_GAIN[speedClass(this.animator.state)], fs, t0);
      }
      this.skidDone = true;
    } else if (stick || v < MOVE_NOISE.skidRearm) this.skidDone = false;
  }

  /**
   * On a balance line (P2-061): the stick along the line (within 70 degrees of it) runs the rat along it at the balance
   * speeds, across it for 0.5 s steps off (next step's mode change); the body is driven onto the line's top (no gravity).
   */
  private runBalance(dt: number, dir: [number, number] | null, mag: number, sprintActive: boolean): void {
    const b = this.balancing;
    if (!b) {
      this.controller.step(dt, 0, 0);
      return;
    }
    this.style = sprintActive ? 'sprint' : this.sneakWanted ? 'sneak' : 'walk';
    const mul = this.tuning.speedMul * (this.carried ? CARRY_SPEED_MUL : 1);
    this.sprintTop = sprintActive ? MOVE.balance.sprint * mul : 0;
    this.balanceStep = stepBalance(b, { dir, mag, style: this.style, speedMul: mul, gust: this.gustNow ? this.gustNow.push : null }, dt);
    if (this.balanceStep.gustThrown && this.gustNow?.typhoon) this.ctx?.bus.emit('player:blown_off', { what: 'line', zone: this.gustNow.zone, pos: this.pos3(), style: this.style, line: b.line.id });
    if (this.balanceStep.gustThrown) this.ctx?.bus.emit('player:gust', { what: 'thrown', zone: this.gustNow?.zone ?? '', line: b.line.id, pos: this.pos3(), side: this.balanceStep.off, speed: Math.abs(b.v), style: this.style });
    this.facing = b.facing;
    this.turnRate = this.balanceStep.turn;
    const top = lineTop(b.line, b.s);
    this.controller.driveTo(top[0] + b.snap[0], top[1] + b.snap[1], top[2] + b.snap[2]);
    this.surface = b.line.surface;
  }

  /**
   * P4-005: the push a wind gust gives the rat on the ground now (m/s, x z), or null with no gust here. A sneaking rat
   * braces (no push), and the push alone never carries the feet over an edge: when the floor `GUST.edgeAhead` m along the
   * push is more than `GUST.edgeDrop` m under the feet, the push's part toward it is dropped (the claws hold at the rim).
   * P6-023: a typhoon gust pushes a sneaking rat at x0.3 and carries any other rat over the rim (`groundPush`).
   */
  private gustPush(): [number, number] | null {
    const g = this.gustNow;
    if (!g || g.level <= 0 || this.lineBraced) return null;
    if (this.sneakWanted && !g.typhoon) return [0, 0];
    const f = this.controller.feetPosition();
    const sp = Math.hypot(g.push[0], g.push[1]);
    if (sp < 1e-6) return [0, 0];
    const ux = g.push[0] / sp;
    const uz = g.push[1] / sp;
    const ahead = GUST.edgeAhead + RAT_BODY.radius;
    const hit = this.physics.raycastWorld({ x: f[0] + ux * ahead, y: f[1] + 0.03, z: f[2] + uz * ahead }, { x: 0, y: -1, z: 0 }, 0.03 + GUST.edgeDrop, false);
    const r = groundPush(g, { sneak: this.sneakWanted, floorAhead: hit !== null });
    if (r.over) {
      this.gustOverT = GUST_OVER_HOLD;
      this.gustOverZone = g.zone;
    }
    return r.push;
  }

  /** The radius of the balance line the rat is on (m), or null when it is on none (P2-061). */
  lineRadius(): number | null {
    return this.mode === 'balance' && this.balancing ? this.balancing.line.radius : null;
  }

  /** Debug read (P2-061): the balance line the rat is on, where along it, its speed, the lean and the drawn tail's side angle (deg). */
  balanceInfo(): { line: string | null; s: number; v: number; lean: number; tailSide: number; sway: number; gustTip: number; gustLean: number } {
    const b = this.balancing;
    const r = (x: number): number => Math.round(x * 10000) / 10000;
    // The drawn tail from its base to the 7th point, in the body frame (deg, + left), like the lab's tail probe.
    const t = this.model.tail;
    const a = t.point(0);
    const p = t.point(Math.min(6, t.n - 1));
    const dx = p.x - a.x;
    const dz = p.z - a.z;
    const left = dx * Math.cos(this.facing) - dz * Math.sin(this.facing);
    const back = -(dx * Math.sin(this.facing) + dz * Math.cos(this.facing));
    const sway = b?.line.sway ? b.line.sway.amp * Math.sin(b.line.sway.phase) : 0;
    return { line: b?.line.id ?? null, s: r(b?.s ?? 0), v: r(b?.v ?? 0), lean: r(((b?.lean ?? 0) * 180) / Math.PI), tailSide: r((Math.atan2(left, back) * 180) / Math.PI), sway: r(sway), gustTip: r(b?.gustTip ?? 0), gustLean: r(((b?.gustLean ?? 0) * 180) / Math.PI) };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Slides and spring launchers (P2-064)

  /**
   * Riding a slide (P2-064): the ride steps (`stepSlide`: the slope's pull, sneak's brake, the lean), the feet are driven
   * onto its line (no gravity, like a balance line), the body faces down it. At the low end the next step runs out onto
   * the floor, or drops off it when nothing is there. It scrapes (`MOVE_NOISE.slide` times its surface) every
   * `MOVE_NOISE.slideEvery` s while it moves.
   */
  private runSlide(dt: number, lean: number, sneak: boolean): void {
    const st = this.sliding;
    if (!st) {
      this.controller.step(dt, 0, 0);
      return;
    }
    this.slideStep = stepSlide(st, { sneak, lean }, dt);
    const at = slideAt(st.path, st.s);
    this.facing = at.heading;
    this.turnRate = 0;
    this.style = sneak ? 'sneak' : 'walk';
    this.surface = st.path.surface;
    const p = slideTarget(st);
    this.controller.driveTo(p[0], p[1], p[2]);
    if (this.slideStep.end) {
      // A floor just past the low end (within a few cm under it): the run out; else the rat drops off the end.
      const o = { x: p[0] + at.dir[0] * 0.05, y: p[1] + 0.04, z: p[2] + at.dir[1] * 0.05 };
      this.slideDrop = this.physics.raycastWorld(o, { x: 0, y: -1, z: 0 }, 0.1) === null;
    }
    st.noiseT += dt;
    if (st.v > 0.3 && st.noiseT >= MOVE_NOISE.slideEvery - 1e-9) {
      st.noiseT = 0;
      this.noise('skid', MOVE_NOISE.slide * SURFACE_INFO[this.surface].loud * this.tuning.noiseMul);
    }
  }

  /**
   * A spring launcher fires (P2-064): the throw's take off (`launchVelocity`: 1.1 m over the pad, its throw along its
   * direction), the double jump there for later, the launch clip, the boing and its noise (`launcherNoise`, a metal spoon
   * 2.8 m) at the pad, and `launcher:fire` for the drawing (the spoon flips).
   */
  private fireLauncher(l: Launcher, feet: Vec3Tuple): void {
    const v = launchVelocity(l);
    this.launch(v, [feet[0], l.pad[1], feet[2]], false, l.surface);
    this.facing = Math.atan2(l.dir[0], l.dir[1]);
    this.turnRate = 0;
    this.rollT = this.crouchT = this.recoverT = 0;
    this.flipT = 0;
    this.animator.clips.stop('flip');
    this.animator.clips.play('launch');
    this.reachFor(null);
    this.noseBack = this.noseBackPrev = this.drawnBack = 0;
    this.launches++;
    this.lastLaunch = { id: l.id, step: this.stepN, vel: [...v] };
    this.ctx?.bus.emit('sfx:play', { id: 'sfx_spoon_boing', pos: [...l.pad], surface: l.surface });
    this.ctx?.bus.emit('noise:emit', { kind: 'jump', pos: [...l.pad], radius: launcherNoise(l, this.tuning.noiseMul), surface: l.surface, source: 'player' });
    this.ctx?.bus.emit('launcher:fire', { id: l.id, pos: [...l.pad] });
  }

  /** Debug read (P2-064): the slide ridden (id, kind, arc length, speed along it, lean, time on it) and the last launch. */
  slideInfo(): { slide: string | null; kind: string | null; s: number; v: number; side: number; t: number; length: number; runOut: number; launches: number; lastLaunch: { id: string; vel: Vec3Tuple } | null } {
    const st = this.mode === 'slide' ? this.sliding : null;
    const r = (x: number): number => Math.round(x * 10000) / 10000;
    return {
      slide: st?.path.id ?? null,
      kind: st?.path.kind ?? null,
      s: r(st?.s ?? 0),
      v: r(st?.v ?? 0),
      side: r(st?.side ?? 0),
      t: r(st?.t ?? 0),
      length: r(st ? slideLength(st.path) : 0),
      runOut: r(this.runOutT),
      launches: this.launches,
      lastLaunch: this.lastLaunch ? { id: this.lastLaunch.id, vel: this.lastLaunch.vel.map(r) as Vec3Tuple } : null,
    };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Cord swing (P2-063)

  /** Where the body touches a cord from (world m): its middle, its chest and its head, as it flies. */
  private cordSensePoints(feet: Vec3Tuple): Vec3Tuple[] {
    const sc = this.model.params.scale;
    const [fx, fz] = forwardOf(this.facing);
    const at = (fwd: number, up: number): Vec3Tuple => [feet[0] + fx * fwd * sc, feet[1] + up * sc, feet[2] + fz * fwd * sc];
    return [at(0, 0.045), at(0.07, 0.05), at(0.13, 0.05)];
  }

  /**
   * P2-063: a cord touched in the air. The swing's plane is the way the rat flies (its facing when nearly still); the
   * paws take the cord where it was touched (within the grip limits); the angle is where the body is from the pivot and
   * the run along the plane becomes the swing's speed (capped at the full arc), so a running jump grabs a swing already
   * going. The feet ease onto the cord in `MOVE.swing.catch` s. The cord creaks.
   */
  private grabCord(h: CordHit, feet: Vec3Tuple): void {
    const S = MOVE.swing;
    const sc = this.model.params.scale;
    const v = Math.hypot(this.vel[0], this.vel[1]);
    const yaw = v > 0.2 ? Math.atan2(this.vel[0], this.vel[1]) : this.facing;
    const [fx, fz] = swingForward(yaw);
    const [lo, hi] = gripRange(h.cord);
    const d = Math.min(hi, Math.max(lo, h.s));
    const p = h.cord.pivot;
    const mid = [feet[0], feet[1] + 0.045 * sc, feet[2]];
    const along = ((mid[0] as number) - p[0]) * fx + ((mid[2] as number) - p[2]) * fz;
    const theta = Math.max(-S.maxArc, Math.min(S.maxArc, Math.atan2(along, Math.max(0.05, p[1] - (mid[1] as number)))));
    const len = pendulumLength(d, sc);
    let omega = (this.vel[0] * fx + this.vel[1] * fz) / len;
    // No more than the full arc's energy from the run.
    const arc = swingArc(theta, omega, len);
    if (arc > S.maxArc) {
      const room = Math.max(0, (2 * S.g * (Math.cos(theta) - Math.cos(S.maxArc))) / len);
      omega = Math.sign(omega) * Math.sqrt(room);
    }
    this.startSwing({ cord: h.cord, yaw, theta, omega, d, scale: sc, dropT: 0 }, feet, S.catch);
    this.creak();
  }

  /** Onto a cord's swing (a grab, a hook's line, a zip line's loop): the feet ease from where they are over `catchT` s. */
  private startSwing(st: SwingState, feet: Vec3Tuple, catchT: number): void {
    // The drawn tilt eases from where it is (a Thread-Line throw has already leaned the body toward its hook).
    this.swinging = { s: st, from: [...feet], c: 0, prevTheta: st.theta, drop: false, catchT, p0: this.swingPitch, yaw0: st.yaw };
    this.facing = st.yaw;
    this.turnRate = 0;
    this.vel = [0, 0];
    this.kick = [0, 0];
    this.fallSpeed = 0;
    this.flipT = 0;
    this.animator.clips.stop('flip');
    this.reachFor(null);
    this.noseBack = this.noseBackPrev = this.drawnBack = 0;
  }

  /** The cord creaks (P2-065 "Other move noises": `MOVE_NOISE.cordCreak`, no surface: the knot on the beam). */
  private creak(): void {
    this.sfx('sfx_rat_cord_creak');
    this.noise('climb', MOVE_NOISE.cordCreak * this.tuning.noiseMul);
  }

  /**
   * Off the cord (P2-063): a jump throws with the swing's velocity plus `releaseUp` m/s up (`releaseVelocity`), the double
   * jump there for later; letting go at the bottom drops with the swing's velocity. The cord is locked for a moment.
   */
  private letGoCord(jump: boolean, feet: Vec3Tuple): void {
    const sw = this.swinging;
    if (!sw) return;
    const st = sw.s;
    const v = jump ? releaseVelocity(st) : feetVelocity(st.yaw, st.theta, st.omega, st.d, st.scale);
    this.launch(v, feet, jump, st.cord.surface);
    this.cordLock = { id: st.cord.id, t: MOVE.swing.lock };
    // P3-017: a Thread-Line's line reels back to the paws.
    if (this.threadHold) this.dropThread();
  }

  /** Into the air off a cord or a line with velocity `v` (world m/s): a jump (its sound and noise on `surface`) or a drop. */
  private launch(v: Vec3Tuple, feet: Vec3Tuple, jump: boolean, surface: Surface): void {
    this.vel = [v[0], v[2]];
    this.controller.setVerticalSpeed(v[1]);
    const h = Math.hypot(v[0], v[2]);
    if (h > 0.2) this.facing = Math.atan2(v[0], v[2]);
    this.kick = [0, 0];
    this.takeoffSpeed = h;
    this.takeoffY = feet[1];
    this.jumpKind = jump ? 'other' : 'none';
    this.jumpCut = false;
    this.coyote = 0;
    this.bufferT = 0;
    this.fallSpeed = 0;
    this.airSprint = false;
    this.airJumps = 1;
    if (jump) {
      this.sfx('sfx_rat_jump');
      this.noise('jump', actionRadius('jump', surface, this.tuning.noiseMul));
    }
  }

  /**
   * Swinging (P2-063): the pendulum steps with the pump and the climb (`stepSwing`), the feet are driven onto the arc (no
   * gravity, like the climb), eased from the grab. A swing that would carry the body into a solid stops there and swings
   * back. A turn at a peak with an arc worth it creaks.
   */
  private runSwing(dt: number, pump: number, climb: number, steer: number | null = null): void {
    const sw = this.swinging;
    if (!sw) {
      this.controller.step(dt, 0, 0);
      return;
    }
    const st = sw.s;
    const before = { theta: st.theta, omega: st.omega, d: st.d, yaw: st.yaw };
    // P7-203: the steered plane heading (a solid in the way below puts it back with the swing).
    if (steer !== null) st.yaw = steer;
    sw.prevTheta = st.theta;
    const r = stepSwing(st, { pump, climb }, dt);
    sw.drop = r.drop;
    const p = st.cord.pivot;
    const sc = st.scale;
    const at = (theta: number, d: number): Vec3Tuple => {
      const o = feetOffset(st.yaw, theta, d, sc);
      return [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
    };
    let target = at(st.theta, st.d);
    if (sw.c >= 1) {
      // The body's middle along the move: a solid in the way stops the swing (it bounces back a little).
      const cur = this.controller.feetPosition();
      const mx = target[0] - cur[0];
      const my = target[1] - cur[1];
      const mz = target[2] - cur[2];
      const m = Math.hypot(mx, my, mz);
      if (m > 1e-5) {
        const hit = this.physics.raycastWorld({ x: cur[0], y: cur[1] + 0.045 * sc, z: cur[2] }, { x: mx / m, y: my / m, z: mz / m }, m + 0.03 * sc);
        if (hit) {
          st.theta = before.theta;
          st.d = before.d;
          st.yaw = before.yaw;
          st.omega = -0.3 * before.omega;
          target = at(st.theta, st.d);
        }
      }
    }
    if (r.turned) this.creak();
    sw.c = Math.min(1, sw.c + dt / (sw.catchT ?? MOVE.swing.catch));
    if (sw.c >= 1) this.settleThread();
    const k = smooth(sw.c);
    const f = sw.from;
    this.controller.driveTo(f[0] + (target[0] - f[0]) * k, f[1] + (target[1] - f[1]) * k, f[2] + (target[2] - f[2]) * k);
    this.facing = st.yaw;
    this.turnRate = 0;
    this.surface = st.cord.surface;
  }

  /**
   * P2-063: hangs the rat on `cord` now, still or swinging (`theta`, `omega`, grip `d` from the pivot, plane heading
   * `yaw`): a teleport like `place`, for a respawn onto a cord, a gadget's line made at run time and the debug stage.
   */
  hangOnCord(cord: SwingCord, o: { d?: number; theta?: number; omega?: number; yaw?: number } = {}): void {
    const sc = this.model.params.scale;
    const yaw = o.yaw ?? this.facing;
    const [lo, hi] = gripRange(cord);
    const d = Math.min(hi, Math.max(lo, o.d ?? hi));
    const theta = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, o.theta ?? 0));
    const off = feetOffset(yaw, theta, d, sc);
    const feet: [number, number, number] = [cord.pivot[0] + off[0], cord.pivot[1] + off[1], cord.pivot[2] + off[2]];
    this.place(feet, yaw);
    this.mode = 'swing';
    this.swinging = { s: { cord, yaw, theta, omega: o.omega ?? 0, d, scale: sc, dropT: 0 }, from: feet, c: 1, prevTheta: theta, drop: false };
    this.swingPitch = theta;
    this.swingClipT = 0;
    this.airJumps = 1;
    this.ctx?.bus.emit('player:mode', { from: 'ground', to: 'swing', reason: 'swing_grab' });
    this.settleNext = true;
    this.noseBack = this.noseBackPrev = this.drawnBack = 0;
    const at2 = this.sync(1, 1 / 60);
    this.rig.settle(this.cameraInput(at2), 40);
  }

  /** Debug read (P2-063): the cord held, the angle and its rate, the arc (deg), the grip (m) and the plane heading. */
  swingInfo(): { cord: string; theta: number; omega: number; arc: number; d: number; yaw: number; pivot: Vec3Tuple } | null {
    const sw = this.mode === 'swing' ? this.swinging : null;
    if (!sw) return null;
    const st = sw.s;
    const r = (x: number): number => Math.round(x * 10000) / 10000;
    const D = 180 / Math.PI;
    return { cord: st.cord.id, theta: r(st.theta * D), omega: r(st.omega), arc: r(swingArc(st.theta, st.omega, pendulumLength(st.d, st.scale)) * D), d: r(st.d), yaw: r(st.yaw), pivot: [...st.cord.pivot] };
  }

  /** The held cord's grip from the last drawn pose (P2-063, the cord view bends the cord there), or null. */
  cordGrip(): { id: string; paws: Vec3Tuple; feet: Vec3Tuple; d: number } | null {
    return this.gripNow;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Thread-Line (P3-017, GAME.md "Chapter 2 systems")

  /**
   * The gadget in Haru's slot (the save's equipped gadget, if owned), or null. Without the Thread-Line the `gadget` button
   * does nothing and no hook or zip line prompt shows.
   */
  setGadget(id: string | null, opts: { hookRange?: number; parryWindow?: number; magnetRange?: number } = {}): void {
    this.gadget = id;
    this.hookRange = opts.hookRange ?? MOVE.thread.range;
    // P5-016: the magnet's range (Stronger pull) and the charm on the right foreleg while it is in the slot.
    this.pullRangeM = opts.magnetRange ?? MAGNET.range;
    this.magnetGear.wear(id === MAGNET_ID);
    if (id !== MAGNET_ID) this.magnetAim = null;
    // P5-012: the shield's perfect window (Denki's upgrade) and the cap on the foreleg while it is in the slot.
    this.parryWin = opts.parryWindow ?? SHIELD.perfect;
    this.shieldGear.wear(id === SHIELD.id);
    if (id !== SHIELD.id) lowerShield(this.shield);
    if (id !== THREAD_LINE) {
      this.threadAim = null;
      this.threadFire = null;
    }
  }

  get equippedGadget(): string | null {
    return this.gadget;
  }

  /** P5-016: the magnet charm's pull range now (m). */
  get magnetRange(): number {
    return this.pullRangeM;
  }

  /** P5-012: the shield's perfect block window now (s). */
  get parryWindow(): number {
    return this.parryWin;
  }

  /** P3-018: the Thread-Line's hook range now (m). */
  get threadRange(): number {
    return this.hookRange;
  }

  /** The line's flight test: nothing solid between `a` and `b` (3 cm short of `b`, the hook's own beam). */
  private lineClear(a: Vec3Tuple, b: Vec3Tuple): boolean {
    const d: Vec3Tuple = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L = Math.hypot(d[0], d[1], d[2]);
    if (L < 0.04) return true;
    return this.physics.raycastWorld({ x: a[0], y: a[1], z: a[2] }, { x: d[0] / L, y: d[1] / L, z: d[2] / L }, L - 0.03) === null;
  }

  /** The swing angle of a line from the rat's middle to `p` along the facing (rad, - when `p` is ahead, as a cord's theta). */
  private lineLean(p: Vec3Tuple): number {
    const f = this.cur;
    const [fx, fz] = forwardOf(this.facing);
    const along = (f.x - p[0]) * fx + (f.z - p[2]) * fz;
    return Math.atan2(along, Math.max(0.05, p[1] - f.y - 0.045 * this.model.params.scale));
  }

  /** Where the paws reach up from (world m): over the feet by the swing clip's grip height. */
  private pawsReach(feet: Vec3Tuple): Vec3Tuple {
    return [feet[0], feet[1] + GRIP.y * this.model.params.scale, feet[2]];
  }

  /**
   * Per step, sensing (P3-017): what the Thread-Line aims at (the nearer of a hook and a zip line), a fresh `gadget` press
   * fires the line at it (it flies `MOVE.thread.fire` s, then `hookGrab` or `zipGrab` takes the rat onto it), and on a
   * held line the press lets go (`gadgetRelease`). The line in flight is dropped when the rat leaves the free modes or is
   * stunned.
   */
  private threadStep(dt: number, feet: Vec3Tuple, stunned: boolean, sense: ReturnType<typeof noSense>): void {
    // P6-030: braced on the tail hold's line the button is the hold's, not a throw.
    if (this.lineBraced) {
      this.threadAim = null;
      this.gadgetFresh = false;
      return;
    }
    if (!this.input.pressed('gadget')) this.gadgetFresh = true;
    const press = this.input.pressed('gadget') && this.gadgetFresh && this.gadget === THREAD_LINE;
    if (press) this.gadgetFresh = false;
    const free = this.mode === 'ground' || this.mode === 'air' || this.mode === 'balance';
    if (press && this.threadHold && (this.mode === 'swing' || this.mode === 'zip')) sense.gadgetRelease = true;
    if (this.mode === 'zip') sense.zipEnd = (this.zipping?.end ?? true) || stunned;
    const w = this.ctx;
    const armed = this.gadget === THREAD_LINE && w !== null && free && !stunned && this.threadFire === null;
    this.threadAim = null;
    if (armed && ((w.hooks?.length ?? 0) > 0 || (w.zipLines?.length ?? 0) > 0)) {
      const paws = this.pawsReach(feet);
      const clear = (a: Vec3Tuple, b: Vec3Tuple): boolean => this.lineClear(a, b);
      const hook = selectHook(w.hooks ?? [], paws, this.facing, clear, this.hookRange);
      const zip = selectZip(w.zipLines ?? [], paws, clear);
      const zd = zip ? Math.hypot(zip.at[0] - paws[0], zip.at[1] - paws[1], zip.at[2] - paws[2]) : Infinity;
      this.threadAim = hook && hook.dist <= zd ? hook : zip;
    }
    if (press && this.threadAim) {
      this.threadFire = { aim: this.threadAim, t: 0 };
      this.threadBack = null;
      this.sfx('sfx_thread_line_fire');
      this.ctx?.bus.emit('player:gadget', { id: THREAD_LINE, kind: this.threadAim.kind, target: this.threadAim.kind === 'hook' ? this.threadAim.hook.id : this.threadAim.line.id });
    }
    const f = this.threadFire;
    if (!f) return;
    if (!free || stunned) {
      this.threadFire = null;
      return;
    }
    f.t += dt;
    if (f.t >= MOVE.thread.fire - 1e-9) {
      sense.hookGrab = f.aim.kind === 'hook';
      sense.zipGrab = f.aim.kind === 'zip';
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Magnet charm (P5-016, GAME.md "Chapter 4 systems")

  /** The region's pullables lying free now (their props' live bodies). */
  private pullTargets(): PullTarget[] {
    const props = this.ctx?.props;
    const out: PullTarget[] = [];
    if (!props) return out;
    for (const pull of this.ctx?.pullables ?? []) {
      const p = props.get(pull.id);
      if (!p || p.carried || p.delivered) continue;
      const t = p.body.translation();
      out.push({ pull, at: [t.x, t.y, t.z] });
    }
    return out;
  }

  /**
   * What the straight line from the mouth to an item crosses (stopping `MAGNET.short` short of its middle): each grille of
   * the item's own (its collider's tag) gives its gap and the line looks on past it; anything else is solid and ends it.
   * `near`: how far from the mouth the nearest grille's mouth side face is (m), or 0: the item is out of the grille there.
   */
  private pullLine(from: Vec3Tuple, t: PullTarget): { crossings: Crossing[]; near: number } {
    const d: Vec3Tuple = [t.at[0] - from[0], t.at[1] - from[1], t.at[2] - from[2]];
    const L = Math.hypot(d[0], d[1], d[2]);
    const out: Crossing[] = [];
    if (L < 0.03) return { crossings: out, near: 0 };
    const dir = { x: d[0] / L, y: d[1] / L, z: d[2] / L };
    const remain = L - MAGNET.short;
    const g = t.pull.grille;
    let gone = 0;
    let near = 0;
    for (let i = 0; i < 8 && gone < remain - 1e-4; i++) {
      const o = { x: from[0] + dir.x * gone, y: from[1] + dir.y * gone, z: from[2] + dir.z * gone };
      const hit = this.physics.raycastWorld(o, dir, remain - gone);
      if (!hit) break;
      if (g && hit.tag === g.tag) {
        out.push(g.gap);
        if (near === 0) near = gone + hit.toi;
        gone += hit.toi + (g.depth ?? MAGNET.grilleDepth);
        continue;
      }
      out.push(null);
      break;
    }
    return { crossings: out, near };
  }

  /**
   * Per step, sensing (P5-016): with the magnet in the slot, the item it would pull (standing or on a balance line, the mouth
   * empty, not swimming, no pull under way); a fresh `gadget` press pulls it (or says why not: `player:blocked` verb
   * `magnet`); the item in flight moves on and lands.
   */
  private magnetStep(dt: number, feet: Vec3Tuple, stunned: boolean): void {
    this.stepPull(dt, feet);
    const press = this.input.pressed('gadget') && this.gadgetFresh && this.gadget === MAGNET_ID;
    if (press) this.gadgetFresh = false;
    this.magnetAim = null;
    const w = this.ctx;
    if (this.gadget !== MAGNET_ID || !w || ((w.pullables?.length ?? 0) === 0 && !press)) return;
    const free = (this.mode === 'ground' || this.mode === 'balance') && !stunned && !this.knockedOut && this.pulling === null && this.combat.act === 'none';
    const swimming = this.mode === 'swim';
    const carrying = this.carried !== null;
    const targets = this.pullTargets();
    const from = mouthPoint(feet, this.facing, this.model.params.scale);
    const cross = (t: PullTarget): Crossing[] => this.pullLine(from, t).crossings;
    if (free && !swimming && !carrying) this.magnetAim = selectPull(targets, from, this.facing, this.pullRangeM, cross);
    if (!press) return;
    if (this.magnetAim) this.startPull(this.magnetAim, from);
    else w.bus.emit('player:blocked', { verb: 'magnet', reason: pullRefusal({ swimming, carrying, free }, targets, from, this.facing, this.pullRangeM, cross) ?? 'none' });
  }

  /** The pull starts: the item leaves the prop world (drawn where it lay), the clink where it snaps loose. */
  private startPull(aim: PullAim, from: Vec3Tuple): void {
    const props = this.ctx?.props;
    const lying = props?.get(aim.pull.id);
    if (!props || !lying) return;
    const root = lying.spec.mesh.parent;
    const q0 = lying.spec.mesh.quaternion.clone();
    const prop = props.pickup(aim.pull.id);
    if (!prop) return;
    root?.add(prop.spec.mesh);
    prop.spec.mesh.position.set(...aim.at);
    const land = landingFor(aim.pull, true) === 'drop' ? 'drop' : 'mouth';
    // Through a grille the item flies straight until it is out of it (the grille is at the item's end of the line).
    const near = aim.via === 'grille' ? this.pullLine(from, aim).near : 0;
    // Its back end clears the face 3 cm later (a 5 cm tube's half length and a hair).
    const flatTo = near > 0 ? Math.min(0.6, Math.max(0, (aim.dist - near + 0.03) / aim.dist)) : 0;
    const to: Vec3Tuple = land === 'drop' && aim.pull.drop ? [...aim.pull.drop] : from;
    this.pulling = { aim, prop, t: 0, tPrev: 0, from: [...aim.at], to, land, flatTo, root, q0 };
    this.magnetAim = null;
    this.clink(aim.pull.id, aim.at, 'start');
    this.ctx?.bus.emit('magnet:pull', { id: aim.pull.id, kind: aim.pull.kind, via: aim.via, dist: Math.round(aim.dist * 1000) / 1000, to: land, range: this.pullRangeM });
  }

  /** A clink of the pull (`MAGNET.noise` m, metal): the noise, the sound and the event. */
  private clink(id: string, pos: Vec3Tuple, phase: 'start' | 'land'): void {
    const bus = this.ctx?.bus;
    bus?.emit('noise:emit', { kind: 'interact', pos: [...pos], radius: MAGNET.noise, surface: 'metal', source: 'player' });
    bus?.emit('sfx:play', { id: 'sfx_magnet_pull_clink', pos: [...pos] });
    bus?.emit('magnet:clink', { id, phase, pos: [...pos] });
  }

  /** The item in flight: its clock; at `MAGNET.pull` s it lands in the mouth (the carry), at its drop, or at the feet. */
  private stepPull(dt: number, feet: Vec3Tuple): void {
    const p = this.pulling;
    if (!p) return;
    p.tPrev = p.t;
    p.t += dt;
    if (p.land === 'mouth') p.to = mouthPoint(feet, this.facing, this.model.params.scale);
    if (p.t < MAGNET.pull - 1e-9) return;
    this.pulling = null;
    const props = this.ctx?.props;
    const id = p.prop.spec.id;
    p.prop.spec.mesh.removeFromParent();
    // The mouth filled or Haru went into the water meanwhile: it drops at his feet.
    const land = p.land === 'drop' ? 'drop' : landingFor({}, this.carried === null && this.mode !== 'swim');
    let at: Vec3Tuple;
    if (land === 'mouth') {
      p.prop.spec.mesh.quaternion.identity();
      this.carry(p.prop);
      at = p.to;
    } else {
      const f = forwardOf(this.facing);
      at = land === 'drop' ? p.to : [feet[0] + f[0] * 0.09, feet[1] + p.prop.halfHeight + 0.012, feet[2] + f[1] * 0.09];
      props?.drop(id, at, this.facing);
    }
    this.clink(id, at, 'land');
    this.ctx?.bus.emit('magnet:land', { id, to: land, pos: [...at] });
  }

  /** Per render frame: the item in flight along its arc (the mouth read from the drawn pose), turning to its carry pose. */
  private drawPull(): void {
    const p = this.pulling;
    if (!p) return;
    const mesh = p.prop.spec.mesh;
    const mouth = this.model.sockets.mouth;
    let to = p.to;
    if (p.land === 'mouth') {
      mouth.updateWorldMatrix(true, false);
      mouth.getWorldPosition(this.pullV);
      to = [this.pullV.x, this.pullV.y, this.pullV.z];
    }
    const u = Math.min(1, (p.tPrev + (p.t - p.tPrev) * this.alpha + this.alpha / 60) / MAGNET.pull);
    const at = arcPoint(p.from, to, u, p.flatTo);
    mesh.position.set(at[0], at[1], at[2]);
    // From how it lay to how it sits in the mouth (the socket's turn and the carry's `mouthRot`), after the grille.
    const k = Math.min(1, Math.max(0, (u - p.flatTo) / Math.max(0.1, 1 - p.flatTo)));
    if (p.land === 'mouth') {
      mouth.getWorldQuaternion(this.pullQ);
      const c = p.prop.spec.carry;
      this.pullQ.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(c?.mouthRot ?? [0, 0, 0]))));
      mesh.quaternion.copy(p.q0).slerp(this.pullQ, k * k * (3 - 2 * k));
    } else mesh.quaternion.copy(p.q0);
    // A quarter turn over the flight about the level line across it (0 at both ends): a flat key shows its face mid air.
    const dx = to[0] - p.from[0];
    const dz = to[2] - p.from[2];
    const dl = Math.hypot(dx, dz);
    if (dl > 1e-3) {
      this.pullV.set(dz / dl, 0, -dx / dl);
      mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(this.pullV, 2 * Math.PI * k * (1 - k)));
    }
  }

  /** P5-016 debug (`region('magnet', {reset})`): drops a pull under way at once (the item back to the prop world). */
  cancelPull(): string | null {
    const p = this.pulling;
    if (!p) return null;
    this.pulling = null;
    p.prop.spec.mesh.removeFromParent();
    return p.prop.spec.id;
  }

  /**
   * Holds the rat on a Thread-Line cord. While the line reels him in (the catch ease) it is drawn taut from the paws to
   * the hook (`threadLineDraw`); once he hangs from it the cord joins the region's live cords (`settleThread`), so the cord
   * view draws it bending at the paws.
   */
  private holdThread(cord: SwingCord, kind: 'hook' | 'zip'): void {
    this.dropThread();
    this.threadHold = { cord, remove: (): void => undefined, kind, pending: true };
  }

  /** The catch is done: the held line becomes a drawn cord. */
  private settleThread(): void {
    const h = this.threadHold;
    if (!h || !h.pending) return;
    h.pending = false;
    h.remove = this.ctx?.addSwingCord?.(h.cord) ?? ((): void => undefined);
  }

  /** Lets go of the Thread-Line: its cord goes and the drawn line reels back to the paws from where it held. */
  private dropThread(): void {
    const h = this.threadHold;
    if (!h) return;
    this.threadHold = null;
    h.remove();
    if (h.kind === 'zip') this.sfx('sfx_thread_line_whirr', 'stop');
    this.threadBack = { to: [...h.cord.pivot], k: 1 };
  }

  /**
   * The line reached the hook (P3-017): Haru swings from it as on a cord (P2-063) at the line's length. The swing's plane
   * runs through the rat and the hook (the rat's run when it is right under it), the angle is where the body is, the run
   * along the plane (and a fall along the arc) becomes the swing, capped at the full arc. A hook farther than the line's
   * length reels the rat in at `MOVE.thread.reel` m/s (the catch ease takes that long). The line creaks.
   */
  private hookOn(aim: HookAim, feet: Vec3Tuple): void {
    const S = MOVE.swing;
    const sc = this.model.params.scale;
    const p = aim.hook.point;
    // The line's length: from the hook to the paws where the rat is now (its feet stay put), less the lift off a support.
    const T = MOVE.thread;
    const reach = Math.hypot(p[0] - feet[0], p[1] - feet[1], p[2] - feet[2]) - GRIP.y * sc;
    const d = Math.min(T.lenMax, Math.max(T.lenMin, reach - (this.mode === 'air' ? 0 : T.lift)));
    const cord: SwingCord = { id: `thread:${aim.hook.id}`, pivot: [...p], length: d + S.endKeep, surface: aim.hook.surface ?? 'metal', radius: THREAD_DRAW.radius, color: THREAD_DRAW.color, glow: THREAD_DRAW.glow };
    this.holdThread(cord, 'hook');
    const mid: Vec3Tuple = [feet[0], feet[1] + 0.045 * sc, feet[2]];
    const ox = mid[0] - p[0];
    const oz = mid[2] - p[2];
    const oh = Math.hypot(ox, oz);
    const v = Math.hypot(this.vel[0], this.vel[1]);
    const yaw = oh > 0.1 ? Math.atan2(-ox, -oz) : v > 0.2 ? Math.atan2(this.vel[0], this.vel[1]) : this.facing;
    const [fx, fz] = swingForward(yaw);
    const along = ox * fx + oz * fz;
    const theta = Math.max(-S.maxArc, Math.min(S.maxArc, Math.atan2(along, Math.max(0.05, p[1] - mid[1]))));
    const len = pendulumLength(d, sc);
    const vy = this.mode === 'air' ? this.controller.verticalSpeed : 0;
    let omega = ((this.vel[0] * fx + this.vel[1] * fz) * Math.cos(theta) + vy * Math.sin(theta)) / len;
    if (swingArc(theta, omega, len) > S.maxArc) {
      const room = Math.max(0, (2 * S.g * (Math.cos(theta) - Math.cos(S.maxArc))) / len);
      omega = Math.sign(omega) * Math.sqrt(room);
    }
    const o = feetOffset(yaw, theta, d, sc);
    const gap = Math.hypot(p[0] + o[0] - feet[0], p[1] + o[1] - feet[1], p[2] + o[2] - feet[2]);
    this.startSwing({ cord, yaw, theta, omega, d, scale: sc, dropT: 0 }, feet, Math.max(S.catch, gap / MOVE.thread.reel));
    // P4-056: the hook's landing side (the swing assist holds a jump until the swing can throw there).
    if (this.swinging) {
      this.swinging.land = landSide(aim.hook.land);
      // P7-203: the hook's own release arc (`HookPoint.releaseArc`), if it has one.
      if (aim.hook.releaseArc !== undefined) this.swinging.minArc = aim.hook.releaseArc;
    }
    this.creak();
  }

  /**
   * P4-056 swing assist: on a hook with a landing side a jump press is held (`held` s) until the swing can throw there
   * (`releaseReady`); the cue prompt shows while a press would be honoured. Returns whether the swing lets go this step.
   */
  private assistRelease(pressed: boolean, stunned: boolean, dt: number): boolean {
    const sw = this.swinging;
    const side = sw?.land ?? 0;
    if (!sw || side === 0 || this.threadHold?.kind !== 'hook') return pressed;
    if (stunned) {
      sw.held = null;
      return pressed;
    }
    if (pressed && (sw.held === null || sw.held === undefined)) sw.held = 0;
    if (sw.held === null || sw.held === undefined) return false;
    const st = sw.s;
    if (releaseReady(st.theta, st.omega, pendulumLength(st.d, st.scale), side, sw.held, sw.minArc)) {
      sw.held = null;
      return true;
    }
    sw.held += dt;
    return false;
  }

  /** P4-056: the release cue is up (on a hook with a landing side, the swing big enough for a held jump to cross). */
  private releaseCueOn(): boolean {
    const sw = this.mode === 'swing' ? this.swinging : null;
    if (!sw || !sw.land || this.threadHold?.kind !== 'hook' || sw.c < 1) return false;
    const st = sw.s;
    return releaseCue(st.theta, st.omega, pendulumLength(st.d, st.scale), sw.minArc);
  }

  /**
   * The loop caught the zip line (P3-017): Haru hangs `MOVE.thread.zip.thread` m under it from his paws (pulled up to it
   * at `reel` m/s), facing down the line, and slides; the run along the line's downhill way carries in (never uphill).
   * The loop is a cord whose pivot slides along the line (`runZip`), so the body hangs and sways as on a cord.
   */
  private zipOn(aim: ZipAim, feet: Vec3Tuple): void {
    const S = MOVE.swing;
    const Z = MOVE.thread.zip;
    const sc = this.model.params.scale;
    const t = zipAt(aim.line, aim.s).t;
    const dir = t[1] <= 0 ? 1 : -1;
    const hx = t[0] * dir;
    const hz = t[2] * dir;
    const yaw = Math.hypot(hx, hz) > 1e-6 ? Math.atan2(hx, hz) : this.facing;
    const run = this.vel[0] * hx + this.vel[1] * hz;
    const cord: SwingCord = { id: `zip:${aim.line.id}`, pivot: [...aim.at], length: Z.thread + S.endKeep, surface: aim.line.surface, radius: THREAD_DRAW.radius, color: THREAD_DRAW.color, glow: THREAD_DRAW.glow };
    this.holdThread(cord, 'zip');
    this.zipping = { line: aim.line, z: { s: aim.s, v: dir * Math.min(Z.max, Math.max(0, run)) }, dir, whirrT: MOVE_NOISE.zipEvery, end: false };
    const o = feetOffset(yaw, 0, Z.thread, sc);
    const gap = Math.hypot(aim.at[0] + o[0] - feet[0], aim.at[1] + o[1] - feet[1], aim.at[2] + o[2] - feet[2]);
    this.startSwing({ cord, yaw, theta: 0, omega: 0, d: Z.thread, scale: sc, dropT: 0 }, feet, Math.max(S.catch, gap / MOVE.thread.reel));
    this.sfx('sfx_thread_line_zip');
    this.sfx('sfx_thread_line_whirr', 'start');
  }

  /**
   * On a zip line (P3-017): the slide steps (`stepZip`), the loop (the cord's pivot) moves with it, the body sways under
   * it from the slide's pull and hangs from the paws; the feet are driven onto that (eased in from the grab, like the
   * swing). Something solid in the way ends the slide (the rat drops off). The line whirrs while it moves.
   */
  private runZip(dt: number): void {
    const zp = this.zipping;
    const sw = this.swinging;
    if (!zp || !sw) {
      this.controller.step(dt, 0, 0);
      return;
    }
    const st = sw.s;
    sw.prevTheta = st.theta;
    const r = stepZip(zp.z, zp.line, dt);
    const at = zipAt(zp.line, zp.z.s);
    const h = Math.hypot(at.t[0], at.t[2]);
    if (h > 1e-6) st.yaw = Math.atan2(at.t[0] * zp.dir, at.t[2] * zp.dir);
    stepZipSway(st, pendulumLength(st.d, st.scale), r.accel * zp.dir * h, dt);
    const pv = st.cord.pivot;
    pv[0] = at.p[0];
    pv[1] = at.p[1];
    pv[2] = at.p[2];
    const sc = st.scale;
    const o = feetOffset(st.yaw, st.theta, st.d, sc);
    const target: Vec3Tuple = [pv[0] + o[0], pv[1] + o[1], pv[2] + o[2]];
    let blocked = false;
    if (sw.c >= 1) {
      const cur = this.controller.feetPosition();
      const mx = target[0] - cur[0];
      const my = target[1] - cur[1];
      const mz = target[2] - cur[2];
      const m = Math.hypot(mx, my, mz);
      if (m > 1e-5) blocked = this.physics.raycastWorld({ x: cur[0], y: cur[1] + 0.045 * sc, z: cur[2] }, { x: mx / m, y: my / m, z: mz / m }, m + 0.03 * sc) !== null;
    }
    zp.end = r.end || blocked;
    zp.whirrT += dt;
    if (Math.abs(zp.z.v) > 0.3 && zp.whirrT >= MOVE_NOISE.zipEvery - 1e-9) {
      zp.whirrT = 0;
      this.noise('climb', MOVE_NOISE.zipWhirr * this.tuning.noiseMul);
    }
    if (blocked) return;
    sw.c = Math.min(1, sw.c + dt / (sw.catchT ?? MOVE.swing.catch));
    if (sw.c >= 1) this.settleThread();
    const k = smooth(sw.c);
    const f = sw.from;
    this.controller.driveTo(f[0] + (target[0] - f[0]) * k, f[1] + (target[1] - f[1]) * k, f[2] + (target[2] - f[2]) * k);
    this.facing = st.yaw;
    this.turnRate = 0;
    this.surface = zp.line.surface;
  }

  /** Off a zip line (P3-017): the slide's speed along the line plus the body's sway, plus the jump's lift for a jump. */
  private letGoZip(jump: boolean, feet: Vec3Tuple): void {
    const zp = this.zipping;
    const sw = this.swinging;
    if (zp && sw) {
      const st = sw.s;
      const t = zipAt(zp.line, zp.z.s).t;
      const fv = feetVelocity(st.yaw, st.theta, st.omega, st.d, st.scale);
      const v = zp.z.v;
      this.launch([t[0] * v + fv[0], t[1] * v + fv[1] + (jump ? MOVE.swing.releaseUp : 0), t[2] * v + fv[2]], feet, jump, zp.line.surface);
    }
    this.zipping = null;
    this.dropThread();
  }

  /**
   * The Thread-Line drawn this frame (render only, `world/threadLineView.ts`): the line in flight (from the paws toward
   * the hook or the zip line, `k` of the way), reeling back after a let go, or null. While it holds the rat the line is a
   * swing cord (the cord view draws it); `loop` is where the loop rides a zip line, with the line's direction there.
   */
  threadLineDraw(): { from: Vec3Tuple; to: Vec3Tuple; loop: { at: Vec3Tuple; dir: Vec3Tuple } | null } | null {
    const zp = this.mode === 'zip' ? this.zipping : null;
    const loop = zp && this.threadHold ? { at: [...this.threadHold.cord.pivot] as Vec3Tuple, dir: zipAt(zp.line, zp.z.s).t } : null;
    const from = this.pawsNow;
    const f = this.threadFire;
    if (f && from) {
      const goal = f.aim.kind === 'hook' ? f.aim.hook.point : f.aim.at;
      const k = Math.min(1, Math.max(0, (f.t + this.alpha * (1 / 60)) / MOVE.thread.fire));
      return { from, to: [from[0] + (goal[0] - from[0]) * k, from[1] + (goal[1] - from[1]) * k, from[2] + (goal[2] - from[2]) * k], loop };
    }
    const h = this.threadHold;
    if (h?.pending && from) return { from, to: [...h.cord.pivot], loop };
    const b = this.threadBack;
    if (b && from) return { from, to: [from[0] + (b.to[0] - from[0]) * b.k, from[1] + (b.to[1] - from[1]) * b.k, from[2] + (b.to[2] - from[2]) * b.k], loop };
    return loop ? { from: loop.at, to: loop.at, loop } : null;
  }

  /**
   * P6-030 the tail hold: Haru braced on the line, leaned back with the paws out on it (`haul`, the `line_haul` clip), or still where he stands after a let go (`still`). No gust moves
   * him and `gadget` and the look are the hold's. A stun renewed each step holds every other verb, as the pin does (`RegionRuntime`).
   */
  setLineBrace(how: 'haul' | 'still' | null): void {
    this.lineBraced = how !== null;
    const haul = how === 'haul';
    if (haul === this.lineHaul) return;
    this.lineHaul = haul;
    if (haul) this.animator.clips.play('line_haul');
    else this.animator.clips.stop('line_haul');
  }

  /** P6-030: the paws as last drawn while braced on a line (the taut line starts here), or null. */
  get bracedPaws(): Vec3Tuple | null {
    return this.lineBraced ? this.pawsNow : null;
  }

  /** Debug read (P3-017): the gadget, what it aims at, the line in flight, the line held and the slide down a zip line. */
  gadgetInfo(): Record<string, unknown> {
    const r = (x: number): number => Math.round(x * 10000) / 10000;
    const a = this.threadAim;
    const zp = this.mode === 'zip' ? this.zipping : null;
    return {
      gadget: this.gadget,
      range: this.hookRange,
      aim: a ? (a.kind === 'hook' ? { kind: 'hook', id: a.hook.id, dist: r(a.dist), len: r(a.len), point: a.hook.point.map(r) } : { kind: 'zip', id: a.line.id, s: r(a.s) }) : null,
      firing: this.threadFire ? { kind: this.threadFire.aim.kind, t: r(this.threadFire.t) } : null,
      holding: this.threadHold ? { kind: this.threadHold.kind, cord: this.threadHold.cord.id, len: r(this.swinging?.s.d ?? this.threadHold.cord.length - MOVE.swing.endKeep), pivot: this.threadHold.cord.pivot.map(r) } : null,
      zip: zp ? { line: zp.line.id, s: r(zp.z.s), v: r(zp.z.v), speed: r(Math.abs(zp.z.v)), theta: r(((this.swinging?.s.theta ?? 0) * 180) / Math.PI) } : null,
      magnet: this.magnetInfo(),
    };
  }

  /** P5-016 debug read (`region('gadget').magnet`, `region('magnet')`): the range, the aim, the pull in flight, the charm. */
  magnetInfo(): Record<string, unknown> {
    const r = (x: number): number => Math.round(x * 1000) / 1000;
    const a = this.magnetAim;
    const p = this.pulling;
    return {
      equipped: this.gadget === MAGNET_ID,
      range: this.pullRangeM,
      aim: a ? { id: a.pull.id, kind: a.pull.kind, dist: r(a.dist), via: a.via } : null,
      pulling: p ? { id: p.aim.pull.id, t: r(p.t), to: p.land, at: p.prop.spec.mesh.position.toArray().map(r) } : null,
      charm: this.magnetGear.info(),
    };
  }

  /**
   * Touch down (P2-058, TECH.md "Landings and falls"): the fall height since the last support and the touch down speed
   * pick the landing, which plays its clip (a pose, never a scale), makes its noise and sets what follows (roll, crouch,
   * stun, knock out). Returns the mode change reason: `land` for a normal landing, `land_<kind>` for the others.
   */
  private land(): ModeReason {
    const v = this.fallSpeed;
    const feet = this.pos3();
    this.surface = this.physics.surfaceBelow(...feet);
    const height = Math.max(0, this.peakY - feet[1]);
    const speed = Math.hypot(this.vel[0], this.vel[1]);
    const kind = classifyLanding(height, speed);
    const soft = this.sneakWanted;
    this.lastLanding = { height: Math.round(height * 10000) / 10000, kind, speed: Math.round(speed * 10000) / 10000, soft };
    // P4-004: a wet floor under the landing (the slide on comes after the kind's own aftermath, below). P5-055: the landing
    // event says the surface and the wet floor (the VFX kit's dust or droplets).
    const wetLand = this.physics.groundBelow(...feet).wet;
    this.ctx?.bus.emit('player:land', { height: this.lastLanding.height, kind, pos: feet, surface: this.surface, wet: wetLand });
    this.peakY = feet[1];
    this.fallSpeed = 0;
    this.kick = [0, 0];
    this.flipT = 0;
    this.onWet = wetLand;
    this.landSlidePending = null;
    this.landSlideT = 0;
    if (kind !== 'knockout' && v > 0.8) {
      if (!this.foley.muted) this.foleyLand(kind, height, soft);
      this.noise('land', landRadius(this.surface, height, this.tuning.noiseMul) * landingNoiseMul(kind, soft));
    }
    if (wetLand && (kind === 'normal' || kind === 'crouch')) this.startLandSlide(height);
    else if (wetLand && kind === 'roll') this.landSlidePending = height;
    // Camera shake by preset (P2-105): hard landings, rolls and crouches from over 1 m; off with the Camera shake setting.
    this.shakeCamera(landingShake(kind, height, activeMove().cam));
    switch (kind) {
      case 'normal': {
        // The squash: the hips drop and the legs fold for a moment, an additive pose (rubric 15: never a mesh scale), deeper
        // from higher (P2-103); 0.25 to 0.6 m falls slow the rat for a moment (the landing recovery, jumps still allowed).
        const P = activeMove();
        const gain = squashGain(height, P);
        if (v > 1.0) {
          this.animator.clips.play('land_squash', { gain });
          this.squashMm = Math.round(BODY.squash.depthMm * gain * this.model.params.scale * 1000) / 1000;
        }
        // The landing recovery's speed cap would eat a wet landing's slide on.
        this.recoverT = this.landSlideT > 0 ? 0 : recoverFor(height, P);
        return 'land';
      }
      case 'roll':
        this.rollT = LANDING.rollTime;
        this.rollVel = [this.vel[0] * LANDING.rollKeep, this.vel[1] * LANDING.rollKeep];
        this.animator.clips.play('land_roll');
        return 'land_roll';
      case 'crouch':
        this.crouchT = LANDING.crouchTime;
        this.animator.clips.play('crouch_land');
        return 'land_crouch';
      case 'hard':
        this.stunT = LANDING.stun;
        this.vel = [0, 0];
        this.animator.clips.play('hard_land');
        return 'land_hard';
      case 'knockout':
        this.knockOut(height, 'fall');
        return 'land_knockout';
    }
  }

  /**
   * The reach for a ledge (P2-109, the look only): keeps the same face while it is the same ledge, so the surface follow
   * runs on (it fades in from the air pose about the feet, its wall eased in with them).
   */
  private reachFor(hit: LedgeHit | null): void {
    if (!hit) {
      this.reachLedge = null;
      return;
    }
    if (this.reachLedge && sameLedge(this.reachLedge.hit, hit)) {
      this.reachLedge.hit = hit;
      return;
    }
    this.reachLedge = { hit, look: ledgeClimbable(this.physics, hit) };
  }

  private holdHang(dt: number): void {
    const h = this.hanging;
    if (!h) return;
    this.turnRate = 0;
    if (h.c < 1) {
      // The catch: from where the paws caught the edge to the hang.
      h.c = Math.min(1, h.c + dt / MOVE.ledge.catch);
      const k = smooth(h.c);
      const to = hangFeet(h.ledge);
      this.controller.driveTo(h.from[0] + (to[0] - h.from[0]) * k, h.from[1] + (to[1] - h.from[1]) * k, h.from[2] + (to[2] - h.from[2]) * k);
      return;
    }
    if (h.side !== 0) {
      // Shimmy (P2-109): along the edge at `MOVE.ledge.shimmy`, stopping where the edge ends or something is in the way.
      const next = slideLedge(this.physics, h.ledge, h.side * MOVE.ledge.shimmy * dt);
      if (next) {
        h.ledge = next;
        this.facing = Math.atan2(-next.normal[0], -next.normal[1]);
      }
    }
    this.controller.driveTo(...hangFeet(h.ledge));
  }

  private runMantle(dt: number): void {
    const m = this.mantle;
    if (!m) return;
    m.t = Math.min(1, m.t + dt / MANTLE_TIME);
    // Up first, then over the edge.
    const up = smooth(Math.min(1, m.t * 1.6));
    const over = smooth(Math.max(0, (m.t - 0.35) / 0.65));
    this.controller.driveTo(m.from[0] + (m.to[0] - m.from[0]) * over, m.from[1] + (m.to[1] - m.from[1]) * up, m.from[2] + (m.to[2] - m.from[2]) * over);
    this.turnRate = 0;
  }

  /**
   * `up` is the forward axis (up the wall), `sideRaw` the right axis already projected on the surface tangent. P2-062:
   * sneak held slides down (`CLIMB.speedSlide`), sprint climbs up faster while the stamina lasts (`sprint`). On a pole
   * `stickX` circles it: the way is latched when the stick goes over (+1 when the rat then moves toward the camera's
   * right, `camRight`), so holding it goes on round the pole at `POLE.circle` even as the rat passes behind it.
   */
  private runClimb(dt: number, up: number, sideRaw: number, stickX = 0, camRight: [number, number] = [1, 0], sprint = false): void {
    const cl = this.climbing;
    if (!cl) return;
    const slide = this.input.down('sneak');
    const upIn = Math.abs(up) > 0.15 ? Math.max(-1, Math.min(1, up)) : 0;
    let target: Vec3Tuple;
    const pl = cl.pole;
    if (pl) {
      if (Math.abs(stickX) < 0.2) pl.dir = 0;
      else if (pl.dir === 0) {
        // d(feet)/d(theta) is (cos theta, -sin theta): stick right goes the way that moves the rat to the camera's right.
        const along = Math.cos(pl.s.theta) * camRight[0] - Math.sin(pl.s.theta) * camRight[1];
        pl.dir = Math.sign(stickX) * (along >= 0 ? 1 : -1);
      }
      const circle = pl.dir * Math.min(1, Math.abs(stickX));
      pl.s = stepPole(pl.p, pl.s, { up: upIn, circle, sprint: sprint && upIn > 0, slide }, dt);
      cl.s = { u: 0, h: pl.s.h };
      this.poleFaceOf(pl.p, pl.s.theta);
      this.facing = pl.s.theta + Math.PI;
      this.turnRate = 0;
      target = poleFeet(pl.p, pl.s);
    } else {
      const side = Math.max(-1, Math.min(1, sideRaw));
      cl.s = stepClimb(cl.c, cl.s, { up: upIn, side, sprint: sprint && upIn > 0, slide }, dt);
      target = climbFeet(cl.c, cl.s.u, cl.s.h);
      this.turnRate = 0;
    }
    // The grab eases the feet onto the climb line (from the floor, a prop under a pole's foot or the air): no snap.
    if (cl.from) {
      cl.t += dt;
      const k = Math.min(1, cl.t / CLIMB.catch);
      const e = k * k * (3 - 2 * k);
      if (k >= 1) cl.from = null;
      else target = [cl.from[0] + (target[0] - cl.from[0]) * e, cl.from[1] + (target[1] - cl.from[1]) * e, cl.from[2] + (target[2] - cl.from[2]) * e];
    }
    this.controller.driveTo(...target);
  }

  /** The face of a pole toward radial yaw `theta` (one object per pole, updated in place; P2-062). */
  private poleFaceOf(p: ClimbPole, theta: number): Climbable {
    const out = this.poleFaces.get(p.id);
    const f = poleFace(p, theta, (CLIMB_POSE.poleSink + CLIMB_POSE.roundSink) * this.model.params.scale, out);
    if (!out) this.poleFaces.set(p.id, f);
    return f;
  }

  /** P2-062: is this pole upright enough for the surface follow (its profile is a vertical wall)? */
  private static upright(p: ClimbPole): boolean {
    return poleAxis(p).dir[1] > 0.999;
  }

  private runSqueeze(dt: number, dx: number, dz: number): void {
    const sq = this.squeezing;
    if (!sq) return;
    const along = Math.max(-1, Math.min(1, dx * sq.entry.dir[0] + dz * sq.entry.dir[1]));
    sq.p = stepSqueeze(sq.p, sq.entry, along, dt);
    this.controller.driveTo(...squeezePoint(sq.entry, sq.p.s));
    this.turnRate = 0;
  }

  /** P6-051: the teeth start on `g`: the set's clip at the bite's height, the body drawn so the mouth meets the bite. */
  private chewStart(g: Gnawable, set: GnawSet): void {
    const f = this.controller.feetPosition();
    const st = gnawStand(f, g.pos, set, this.model.params.scale);
    const clip = gnawClipName(set.id, st.height);
    this.chew = { set, clip, spot: { x: st.x, z: st.z, yaw: st.yaw, dist: Math.hypot(st.x - f[0], st.z - f[2]) } };
    this.animator.clips.play(clip);
    if (g.rescue) this.rescueEvent(g, 'chew');
  }

  /** P6-051: the teeth come off (let go, or the beat is over): the clip and the draw ease out. */
  private chewEnd(): void {
    if (!this.chew) return;
    this.animator.clips.stop(this.chew.clip);
    this.animator.clips.stop('gnaw_release');
    const g = this.gnawing;
    if (g?.rescue && !this.gnawBeat && !this.gnawProgress.get(g.id)?.done) this.rescueEvent(g, 'pause');
    this.chew = null;
    this.gnawBeat = null;
  }

  private rescueEvent(g: Gnawable, phase: 'chew' | 'pause' | 'stage' | 'release', extra: { beat?: number } = {}): void {
    if (!g.rescue) return;
    const stage = this.gnawProgress.get(g.id)?.stage ?? 0;
    const f = this.controller.feetPosition();
    const sp = this.chew?.spot;
    // `by`: where she is drawn (the rat comes to her body, not to the feet point).
    this.ctx?.bus.emit('gnaw:rescue', { who: g.rescue.who, id: g.id, phase, stage, by: sp ? [sp.x, f[1], sp.z] : [...f], yaw: sp?.yaw ?? this.facing, ...extra });
  }

  private runGnaw(dt: number): void {
    const g = this.gnawing;
    this.controller.step(dt, 0, 0);
    this.turnRate = 0;
    if (!g) return;
    // P6-051: the release beat: the teeth are off, she sits back and watches the rat she freed until it ends.
    if (this.gnawBeat) {
      this.gnawBeat.left -= dt;
      if (this.gnawBeat.left <= 0) this.gnawBeat = null;
      return;
    }
    // Face the bite point.
    const f = this.controller.feetPosition();
    const want = Math.atan2(g.pos[0] - f[0], g.pos[2] - f[2]);
    this.facing += Math.sign(angleDelta(this.facing, want)) * Math.min(Math.abs(angleDelta(this.facing, want)), VERB_TURN_RATE * dt);
    let p = this.gnawProgress.get(g.id);
    if (!p) {
      p = newGnaw();
      this.gnawProgress.set(g.id, p);
    }
    const res = stepGnaw(g, p, dt, this.tuning.gnawSpeedMul);
    if (res.pulse) {
      // P4-004: careful teeth on a delicate one are quieter (x0.5).
      this.noise('gnaw', actionRadius('gnaw', this.surface, this.tuning.noiseMul) * (g.delicate ? DELICATE.noise : 1));
      this.ctx?.bus.emit('gnaw:progress', { id: g.id, progress: p.amount, ...(g.delicate ? { tear: Math.round(p.tear * 1000) / 1000 } : {}), pos: [...g.pos], kind: g.kind });
    }
    // P6-051: the binding weakens in steps: the owner shows it, the HUD ring names it, a held rat feels it.
    const stage = gnawStage(p.amount);
    if (stage > p.stage && stage < 3) {
      p.stage = stage;
      g.onStage?.(stage);
      this.ctx?.bus.emit('gnaw:stage', { id: g.id, stage, kind: g.kind, word: gnawWord(gnawSetOf(g.kind), stage), pos: [...g.pos] });
      if (g.rescue) this.rescueEvent(g, 'stage');
    }
    if (res.finished) {
      if (res.torn) {
        // P4-004: the tear meter filled: the page tears, and it still comes free (the item completes).
        this.sfx('sfx_paper_tear');
        this.ctx?.bus.emit('gnaw:torn', { id: g.id, progress: Math.round(p.amount * 1000) / 1000 });
      } else this.sfx('sfx_rat_gnaw_snap');
      p.stage = 3;
      this.ctx?.bus.emit('gnaw:progress', { id: g.id, progress: 1 });
      this.ctx?.bus.emit('gnaw:done', { id: g.id, ...(g.delicate ? { torn: res.torn } : {}), pos: [...g.pos], kind: g.kind });
      g.onDone?.({ torn: res.torn });
      if (g.rescue) {
        // The release: the teeth come off, she sits back; the rat has `beat` seconds to tear free and thank her.
        const beat = g.rescue.beat ?? RELEASE_BEAT.seconds;
        const sp = this.chew?.spot;
        const yaw = sp?.yaw ?? this.facing;
        const rat = this.ctx?.ratPos?.(g.rescue.who) ?? null;
        const side = rat ? rescueSide(rat, sp ? [sp.x, 0, sp.z] : f, yaw) : 1;
        // The goal ring stays off through the thanks too: the step is done, it would flash back on the freed trap.
        this.goalRingOffT = beat + 7;
        this.gnawBeat = { left: beat, who: g.rescue.who, cam: { yaw: rescueCameraYaw(yaw, side), arm: 0, pitch: RELEASE_CAM.pitch, close: RELEASE_CAM.arm, rate: RELEASE_CAM.rate } };
        if (this.chew) this.animator.clips.stop(this.chew.clip);
        this.animator.clips.play('gnaw_release');
        this.rescueEvent(g, 'release', { beat });
      } else this.animator.clips.play('gnaw_snap');
    }
  }

  /** Tucked in: slides to the middle of the spot (collisions ignored over the few cm), then keeps still. */
  private runHide(dt: number): void {
    const h = this.hiding;
    if (!h) return;
    h.t += dt;
    this.turnRate = 0;
    if (h.t < HIDE.tuck + dt) {
      const k = smooth(Math.min(1, h.t / HIDE.tuck));
      const [fx, fy, fz] = h.from;
      const to = hideFeet(h.spot, h.yaw1);
      this.controller.driveTo(fx + (to[0] - fx) * k, fy + (to[1] - fy) * k, fz + (to[2] - fz) * k);
      // P2-172: a lengthwise slot turns the body to lie along it while it tucks in (shortest way round).
      if (h.yaw1 !== h.yaw0) {
        const turn = Math.atan2(Math.sin(h.yaw1 - h.yaw0), Math.cos(h.yaw1 - h.yaw0));
        const next = h.yaw0 + turn * k;
        this.turnRate = (next - this.facing) / dt;
        this.facing = next;
      }
    } else this.controller.step(dt, 0, 0);
  }

  private leaveHide(): void {
    const h = this.hiding;
    this.hiding = null;
    if (h) this.ctx?.bus.emit('player:hide', { hidden: false, spot: h.spot.id, kind: h.spot.kind });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Interact, carry, squeak (on the ground and on a balance line)

  private interactables(): Interactable[] {
    const w = this.ctx;
    if (!w) return [];
    // A hide spot is tucked into from the ground only (the mode machine drops a hide request anywhere else).
    const hide = this.mode !== 'balance' && (w.hideAvailable ? w.hideAvailable() : true);
    return [...w.interactables, ...(w.props?.interactables() ?? []), ...(hide ? (w.hideSpots ?? []).map((h) => this.hideSpotPrompt(h)) : [])];
  }

  /** The Hide prompt of a spot; the one the rat is tucked into reads "Leave" (interact comes out). */
  private hideSpotPrompt(h: HideSpot): Interactable {
    const i = hideInteractable(h);
    return this.hiding?.spot.id === h.id ? { ...i, prompt: 'Leave' } : i;
  }

  private setFocus(f: Interactable | null, action?: 'gnaw' | 'gadget' | 'jump' | 'attack'): void {
    const id = f?.id ?? null;
    const prompt = f?.prompt ?? null;
    if (id === this.focusId && prompt === this.focusPrompt) return;
    this.focusId = id;
    this.focusPrompt = prompt;
    this.ctx?.bus.emit('interact:focus', { id, prompt: f ? f.prompt : null, ...(f ? { pos: f.pos } : {}), ...(f && action ? { action } : {}) });
  }

  private interactAndSqueak(feet: Vec3Tuple, dt: number): void {
    const w = this.ctx;
    if (!w) return;
    const focus = pickFocus(this.interactables(), feet, forwardOf(this.facing), this.carried !== null);
    // P5-027: a hold under way steps with interact still held on the same focus (letting go, the focus moving or the feet
    // moving cancel it); done, it uses the interactable as a press would.
    if (this.holdUse.active) {
      const ev = this.holdUse.step(dt, this.input.down('interact'), focus?.id ?? null, feet);
      this.holdEvent(ev);
      if (ev?.kind === 'done' && focus) {
        w.bus.emit('interact:use', { id: focus.id, kind: focus.kind });
        focus.use?.();
      }
    }
    const td = this.mode === 'ground' && this.combat.act === 'none' ? this.takedownPrompt : null;
    // P5-011: sneaking behind a rat a takedown is open on (within 0.8 m): "Takedown" with the attack button's glyph, over its
    // nape. It wins over the other prompts (attack and interact are separate buttons; the pill names the one that matters).
    if (td) this.setFocus({ id: `takedown:${td.id}`, prompt: 'Takedown', pos: td.pos, radius: 0, kind: 'generic' }, 'attack');
    // While carrying, the prompt for dropping shows when nothing else is in reach. P2-030: with nothing to use in reach, a
    // gnawable in reach shows its prompt (the gnaw button's glyph, what the chew does in plain words): a player sees where the teeth work.
    else if (!focus && this.gnawSeen && this.mode === 'ground') this.setFocus(gnawFocus(this.gnawSeen, gnawPrompt(this.gnawSeen)), 'gnaw');
    // P3-017: with nothing to use in reach, the Thread-Line's hook or zip line in reach shows its prompt (the gadget button).
    else if (!focus && this.threadAim) this.setFocus(threadFocus(this.threadAim), 'gadget');
    // P5-016: with nothing to use in reach, the magnet's item in range shows "Pull ..." with the gadget button.
    else if (!focus && this.magnetAim) this.setFocus(magnetFocus(this.magnetAim), 'gadget');
    else this.setFocus(focus);
    if (this.input.pressed('interact') && this.interactFresh && !this.interactSpent) {
      this.interactFresh = false;
      if (focus?.hold && !this.carried) this.holdEvent(this.holdUse.begin(focus, feet));
      else this.useInteract(focus, feet);
    }
    if (this.input.pressed('squeak')) this.squeak(feet);
  }

  /**
   * P5-096: a hold on a wheel (`Interactable.turn`) plays `wheel_turn` and draws the body to the spot in front of the wheel
   * (the clip's `WHEEL_TURN.z`), facing it; letting go, or the turn done, stops the clip and eases the body back to the feet.
   */
  private stepWheelTurn(dt: number): void {
    this.wheelWPrev = this.wheelW;
    const turn = this.holdUse.active ? this.holdUse.turn : null;
    const f = this.cur;
    // P6-051: the chew draws the body the same way, so the mouth meets the bite; the feet point stays put.
    const chew = this.chew?.spot ?? null;
    if (chew) this.wheelSpot = chew;
    if (turn && !this.wheelClip) {
      const x = turn.at[0] + turn.normal[0] * WHEEL_TURN.z;
      const z = turn.at[2] + turn.normal[1] * WHEEL_TURN.z;
      this.wheelSpot = { x, z, yaw: Math.atan2(-turn.normal[0], -turn.normal[1]), dist: Math.hypot(x - f.x, z - f.z) };
      this.wheelClip = true;
      this.animator.clips.play('wheel_turn');
    } else if (!turn && this.wheelClip) {
      this.wheelClip = false;
      this.animator.clips.stop('wheel_turn');
    }
    const spot = this.wheelSpot;
    if (!spot) {
      this.wheelGlide = 0;
      return;
    }
    const drawing = this.wheelClip || chew !== null;
    if (drawing) this.wheelW = Math.min(1, this.wheelW + dt / Math.max(WHEEL_DRAW.minT, spot.dist / WHEEL_DRAW.speed));
    else this.wheelW = Math.max(0, this.wheelW - dt / WHEEL_DRAW.outT);
    // The gait steps on the way in; the way back is a short hop off the wheel (no steps: they would walk backward).
    this.wheelGlide = this.wheelClip ? (Math.abs(smooth(this.wheelW) - smooth(this.wheelWPrev)) * spot.dist) / dt : 0;
    if (this.wheelW === 0 && !drawing) this.wheelSpot = null;
  }

  /** P5-029: the interactable held now (a valve's turn) and where it is, or null (the boss camera probe). */
  get holdAt(): { id: string; pos: Vec3Tuple } | null {
    const pos = this.holdUse.active ? this.holdUse.pos : null;
    const id = this.holdUse.id;
    return pos && id ? { id, pos } : null;
  }

  /** P5-027: a hold's start, progress and end for the debug read (`snapshot().hold`). */
  private holdShown: { id: string; k: number } | null = null;
  private holdEvent(ev: HoldEvent | null): void {
    if (!ev) return;
    this.holdShown = ev.kind === 'start' || ev.kind === 'step' ? { id: ev.id, k: ev.k } : null;
  }

  private useInteract(focus: Interactable | null, feet: Vec3Tuple): void {
    const w = this.ctx;
    if (!w) return;
    if (focus?.kind === 'hide') {
      // The mode changes at the next decision; a bulky carry fits only a roomy spot (P2-033).
      const spot = w.hideSpots?.find((h) => hideInteractable(h).id === focus.id) ?? null;
      if (spot && hideFits(spot, this.carried?.spec.carry?.bulky === true)) this.hideRequest = spot;
      return;
    }
    if (focus?.kind === 'pickup') {
      const prop = w.props?.pickup(focus.id) ?? null;
      if (prop) this.carry(prop);
      return;
    }
    if (focus && this.carried && focus.acceptsCarry) {
      const id = this.carried.spec.id;
      w.props?.deliver(id);
      this.model.sockets.mouth.remove(this.carried.spec.mesh);
      this.carried = null;
      w.bus.emit('item:deliver', { id, at: focus.id });
      w.bus.emit('interact:use', { id: focus.id, kind: focus.kind });
      this.sfx('sfx_capsule_drop');
      focus.use?.();
      return;
    }
    if (focus) {
      w.bus.emit('interact:use', { id: focus.id, kind: focus.kind });
      this.noise('interact', actionRadius('interact', this.surface, this.tuning.noiseMul));
      focus.use?.();
      return;
    }
    if (this.carried && this.canDrop()) {
      // P4-012: nothing is let go in the water (a pup would go under): the carry waits for dry footing.
      if (this.mode === 'swim') {
        w.bus.emit('player:blocked', { verb: 'drop', reason: 'swimming' });
        return;
      }
      this.drop(feet);
    }
  }

  /** P2-172: whether the carry may be dropped at will (a mission can hold it in the mouth, `VerbContext.canDrop`). */
  private canDrop(): boolean {
    return this.carried !== null && (this.ctx?.canDrop?.(this.carried.spec.id) ?? true);
  }

  private carry(prop: Prop): void {
    this.carried = prop;
    const c = prop.spec.carry;
    const mesh = prop.spec.mesh;
    // P5-055: where it lay (the pickup sparkle), before it moves into the mouth.
    const at = mesh.getWorldPosition(new THREE.Vector3());
    mesh.position.set(...(c?.mouthPos ?? [0, -0.004, 0.004]));
    mesh.quaternion.setFromEuler(new THREE.Euler(...(c?.mouthRot ?? [0, 0, 0])));
    this.model.sockets.mouth.add(mesh);
    this.ctx?.bus.emit('item:pickup', { id: prop.spec.id, ...(c?.itemId ? { itemId: c.itemId } : {}), bulky: c?.bulky === true, pos: [at.x, at.y, at.z] });
    this.sfx('sfx_rat_pickup');
  }

  private drop(feet: Vec3Tuple): void {
    const p = this.carried;
    if (!p) return;
    const f = forwardOf(this.facing);
    const at: Vec3Tuple = [feet[0] + f[0] * 0.09, feet[1] + p.halfHeight + 0.012, feet[2] + f[1] * 0.09];
    this.carried = null;
    this.ctx?.props?.drop(p.spec.id, at, this.facing);
    this.ctx?.bus.emit('item:drop', { id: p.spec.id, pos: at });
    this.sfx('sfx_capsule_drop');
    this.noise('drop', actionRadius('drop', this.surface, this.tuning.noiseMul));
  }

  private squeak(feet: Vec3Tuple): void {
    if (this.carried) {
      this.ctx?.bus.emit('player:blocked', { verb: 'squeak', reason: 'mouth_full' });
      return;
    }
    if (this.squeakCooldown > 0) {
      this.ctx?.bus.emit('player:blocked', { verb: 'squeak', reason: 'cooldown' });
      return;
    }
    this.squeakCooldown = SQUEAK_COOLDOWN;
    this.sfx('sfx_rat_squeak_short');
    this.ctx?.bus.emit('noise:emit', { kind: 'squeak', pos: feet, radius: actionRadius('squeak', this.surface, this.tuning.noiseMul), surface: this.surface, lure: true, source: 'player' });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // After the physics step

  /** Fixed step, after `physics.step`: latches the committed position for render interpolation and the footstep cadence. */
  postStep(dt = 1 / 60): void {
    this.prev.copy(this.cur);
    const f = this.controller.feetPosition();
    this.cur.set(f[0], f[1], f[2]);
    const moved = Math.hypot(this.cur.x - this.prev.x, this.cur.z - this.prev.z);
    this.velocity = moved / dt;
    this.speed3 = Math.hypot(moved, this.cur.y - this.prev.y) / dt;
    this.noseBackPrev = this.noseBack;
    this.noseBack = stepNoseBack(this.noseBack, this.noseTarget(f), dt);
    this.noseRate = (this.noseBack - this.noseBackPrev) / dt;
    this.stepWheelTurn(dt);
    const free = this.mode === 'ground' || this.mode === 'air';
    if (free) {
      // In the air momentum follows what really happened: a wall takes the speed away (the slide along it stays), so the
      // rat does not shoot on over the top. On the ground the stick keeps driving into the obstacle and the controller
      // slides round it (P2-057: zeroing it there left the rat creeping round a 3 cm shelf leg it met head on, M02).
      const ax = (this.cur.x - this.prev.x) / dt;
      const az = (this.cur.z - this.prev.z) / dt;
      const want = Math.hypot(this.vel[0], this.vel[1]);
      const kicked = Math.abs(this.kick[0]) + Math.abs(this.kick[1]) + Math.abs(this.waterCarry[0]) + Math.abs(this.waterCarry[1]) + Math.abs(this.gustCarry[0]) + Math.abs(this.gustCarry[1]) > 0.02;
      // Not on the touch down step: the floor contact can shave that step's horizontal move, which is no wall, and the
      // landing (roll or crouch) reads this speed (P2-058: a loaded run once rolled at 0.56 m/s and was a crouch).
      if (this.mode === 'air' && !this.controller.grounded && !kicked && this.velocity < want - 1e-3) this.vel = [ax, az];
      // Fall height: the highest point since the last support (the support itself while standing). The round capsule
      // tips over an edge for a few steps while still grounded (about 2 cm down, sometimes with a one step bump on the
      // corner), so the support is the highest grounded feet height of the last `SUPPORT_STEPS` steps: the same height the
      // movement probe measures a drop from.
      this.stepN++;
      if (this.controller.grounded && this.mode === 'ground') {
        // P2-065: a short drop inside the coyote time (a 0.2 m walk off) never enters the air mode, so `land()` does not
        // run; its touch down still makes the landing noise of its fall (a normal landing, soft with sneak held).
        if (this.coyoteAir) this.coyoteLanding(this.peakY - f[1]);
        this.peakY = f[1];
        this.supportHist.push([this.stepN, f[1]]);
      } else if (!this.controller.grounded) {
        for (const [n, y] of this.supportHist) if (n > this.stepN - SUPPORT_STEPS) this.peakY = Math.max(this.peakY, y);
        this.peakY = Math.max(this.peakY, f[1]);
      }
      this.coyoteAir = this.mode === 'ground' && !this.controller.grounded;
      while (this.supportHist.length > 0 && (this.supportHist[0] as [number, number])[0] <= this.stepN - SUPPORT_STEPS) this.supportHist.shift();
    } else if (this.mode === 'swim') {
      // P4-012: afloat the paddle keeps its speed and the water its carry; the water is the support (no fall after it).
      this.peakY = f[1];
      this.supportHist.length = 0;
      this.coyoteAir = false;
    } else {
      this.vel = [0, 0];
      this.waterCarry = [0, 0];
      this.gustCarry = [0, 0];
      this.wading = null;
      this.groundAcc = 0;
      this.turnKindNow = 'none';
      this.peakY = f[1];
      this.supportHist.length = 0;
      this.coyoteAir = false;
    }
    // Speed effect: 0 to 1 over 1.4 to 2.2 m/s on the ground, held in the air, eased.
    const fxWant = this.mode === 'ground' && dashing(this.combat) ? this.speedFx : this.mode === 'ground' ? Math.min(1, Math.max(0, (this.velocity - MOVE.speedFx.from) / (MOVE.speedFx.full - MOVE.speedFx.from))) : this.mode === 'air' ? this.speedFx : 0;
    this.speedFx += (fxWant - this.speedFx) * (1 - Math.exp(-dt / MOVE.speedFx.tau));
    const onLine = this.mode === 'balance' && this.balancing !== null;
    if (((this.mode === 'ground' && this.controller.grounded) || onLine) && this.ctx) {
      const n = this.steps.advance(moved, this.style);
      if (n > 0) {
        // On a balance line the steps sound on the line and are half a footstep (P2-061, TECH.md "Stealth balance").
        let wetStep = false;
        if (!onLine) {
          const g = this.physics.groundBelow(f[0], f[1], f[2]);
          this.surface = g.surface;
          wetStep = g.wet;
        }
        // P4-004: steps on a wet floor sound like water, x1.1 of the surface's own noise.
        const k = onLine ? MOVE.balance.noise : wetStep ? WET.stepNoise : 1;
        // P2-065: a footstep grows with the ground speed, 1.4 m at a trot to 3.0 m at a gallop on tile (`footstepRadius`).
        const v = onLine && this.balancing ? Math.abs(this.balancing.v) : this.velocity;
        // P2B-015: the footstep SOUND plays from each foot plant of the gait (`foleyPlants`); this is the noise only.
        // P3-013: a dodge or a lunge makes its own scuffle noise, not footsteps.
        if (!dashing(this.combat)) for (let i = 0; i < n; i++) this.noise('step', stepRadius(this.surface, this.style, this.tuning.noiseMul, v) * k);
      }
    } else if (this.mode !== 'ground' && this.mode !== 'balance') {
      this.steps.reset();
    }
    // P2-065: a pole or towel climb scrabbles: one `MOVE_NOISE.climbPerSec` pulse for every second it moves (no surface).
    if (this.mode === 'climb' && this.speed3 > 0.05) {
      this.climbNoiseT += dt;
      if (this.climbNoiseT >= MOVE_NOISE.climbEvery - 1e-9) {
        this.climbNoiseT -= MOVE_NOISE.climbEvery;
        this.noise('climb', MOVE_NOISE.climbPerSec * this.tuning.noiseMul);
        this.climbScuff();
      }
    } else if (this.mode !== 'climb') this.climbNoiseT = 0;
    // P2B-015: gnaw bites while gnawing, a fur rustle while crawling through a squeeze gap.
    if (this.mode === 'gnaw' && this.gnawing && !this.foley.muted) {
      // P6-051: bites at the set's rhythm, its own sound; none in the release beat.
      const set = this.chew?.set;
      const every = set?.biteEvery ?? GNAW_EVERY;
      this.foley.gnawT += dt;
      if (this.foley.gnawT >= every - 1e-9 && !this.gnawBeat) {
        this.foley.gnawT -= every;
        this.foley.play(set?.sfx ?? GNAW, this.pos3(), 0.6, this.surface);
      }
    } else this.foley.gnawT = 0;
    if (this.mode === 'squeeze' && this.speed3 > 0.02 && !this.foley.muted) {
      this.foley.rustleT += dt;
      if (this.foley.rustleT >= RUSTLE_EVERY - 1e-9) {
        this.foley.rustleT -= RUSTLE_EVERY;
        this.foley.play(RUSTLE, this.pos3(), 0.5, this.surface);
      }
    } else if (this.mode !== 'squeeze') this.foley.rustleT = 0;
    // Body weight (P2-103) on the sim clock: what the probe reads is what the next frames draw.
    const onSlide = this.mode === 'slide' && this.sliding !== null;
    const onGround = (this.mode === 'ground' && this.controller.grounded) || onLine || onSlide;
    const turning = this.turnKindNow === 'skid' || this.turnKindNow === 'pivot';
    const lineVel: V2 = [0, 0];
    if (onLine && this.balancing) {
      const at = lineAt(this.balancing.line, this.balancing.s);
      lineVel[0] = at.dir[0] * this.balancing.v;
      lineVel[1] = at.dir[1] * this.balancing.v;
    }
    if (onSlide && this.sliding) {
      const v = slideVelocity(this.sliding);
      lineVel[0] = v[0];
      lineVel[1] = v[2];
    }
    // The body swings round over its feet in a pivot or skid-turn: a foot it leaves out of reach steps at once, through the
    // turn and its push off, instead of pulling the body down into it (FootPlanner.eager).
    if (turning) this.animator.loco.planner.eager = 0.3;
    stepBodyWeight(this.body, { vel: free || this.mode === 'swim' ? this.vel : lineVel, facing: this.facing, yawRate: this.turnRate, ground: onGround, stick: this.stickNow, turning, sprint: this.sprinting }, dt, activeMove());
    // P2-151: the hang framing (see `hangCam`): full while hanging, back to the feet over the pull up.
    {
      const l = this.hanging?.ledge ?? this.mantleLedge;
      if (l) this.hangCamN = [l.normal[0], l.normal[1]];
      const want = this.mode === 'hang' && this.hanging ? 1 : this.mode === 'mantle' && this.mantleLedge && this.mantle ? 1 - HANG_CAM.pull * smooth(this.mantle.t) : 0;
      this.hangCam += (want - this.hangCam) * (1 - Math.exp(-dt / (this.mode === 'ground' ? HANG_CAM.tauOut : HANG_CAM.tau)));
      if (this.hangCam < 1e-4) this.hangCam = 0;
    }
    // The follow camera steps here, on the sim clock (P2-059): render frames only interpolate it (`updateCamera`).
    this.rig.update(dt, this.cameraInput(this.cur, dt));
  }

  /**
   * P2-029: what an escort replaying this step needs to draw the same driven move (`actors/ai/escort.ts`): the climb pose
   * surface (lift at Haru's scale), the climbable the spine follows (climb, mantle, hang or a reach for a ledge), the
   * balance line under the feet, the vertical speed and this step's jump gravity.
   */
  replayPose(): { climb: ClimbSurface | null; climbable: Climbable | null; line: BalanceLine | null; vy: number; fall: number; scale: number } {
    const reach = this.mode === 'air' ? (this.reachLedge?.look ?? null) : null;
    const pl = this.climbing?.pole;
    const followed = !pl || PlayerSystem.upright(pl.p);
    const climbable = this.mode === 'climb' ? (followed ? (this.climbing?.c ?? null) : null) : this.mode === 'mantle' ? this.mantleClimb : this.mode === 'hang' ? (this.hanging?.look ?? null) : reach;
    return {
      climb: this.climbSurface(),
      climbable,
      line: this.mode === 'balance' && this.balancing ? this.balancing.line : null,
      vy: this.controller.verticalSpeed,
      fall: this.mode === 'air' ? this.airGravity : 0,
      scale: this.model.params.scale,
    };
  }

  /**
   * The surface the rat is climbing, for the climb pose (P2-056): the wall in front of the feet point (`CLIMB.offset`),
   * the hind feet lifted at the bottom so the rump stays off the floor and lowered toward the top so the front paws reach
   * the top edge when the mantle starts. P2-117: a cable or rope is climbed as a pole (the limbs wrap round it, the belly
   * on it): the feet point is `CLIMB.offset` out from its climb line, and the pole's sink is taken back so the body's
   * floor plane is that line, as in the surface follow's profile (`ClimbSurfaceDriver`).
   */
  private climbSurface(): ClimbSurface | null {
    const cl = this.climbing;
    const sc = this.model.params.scale;
    const reach = CLIMB_REACH * sc;
    // P2-109: hanging from a ledge is the climb pose at the top (the hind feet lowered so the front paws are on the edge).
    if ((this.mode === 'hang' && this.hanging) || (this.mode === 'air' && this.reachLedge)) return { kind: 'wall', surface: CLIMB.offset, lift: -reach };
    if (this.mode !== 'climb' || !cl) return null;
    const pl = cl.pole;
    const height = pl ? poleAxis(pl.p).len : cl.c.height;
    const lift = CLIMB_POSE.lift * sc - (CLIMB_POSE.lift * sc + reach) * Math.min(1, Math.max(0, cl.s.h / Math.max(reach * 2, height)));
    // P2-062: a free pole. The feet are `CLIMB.offset` out from its near line (the body's floor plane `poleSink` past it,
    // the belly on the pole) and the limbs wrap round it (`radius`, the animator's pole wrap).
    if (pl) {
      // A leaning pole runs on under the rump: the tail is held out from it by the lean (and a little), so it hangs clear.
      const lean = Math.acos(Math.min(1, poleAxis(pl.p).dir[1]));
      return { kind: 'pole', surface: CLIMB.offset, lift, radius: pl.p.radius, ...(lean > 0.02 ? { tailLift: lean + 0.15 } : {}) };
    }
    if (isThin(cl.c)) return { kind: 'pole', surface: CLIMB.offset - CLIMB_POSE.poleSink * sc, lift };
    return { kind: 'wall', surface: CLIMB.offset, lift };
  }

  /**
   * P2-081: the surface follow's drive for this frame (walking up to a climbable, climbing it, going over its top and
   * walking off on top), from the interpolated feet; null lets it fade out. Also sets the crest progress (read next).
   */
  private surfaceDrive(dt: number): ReturnType<ClimbSurfaceDriver['update']> {
    // P2-109: a ledge hang follows the ledge's face as a climb at its top, its pull up as a climb top mantle.
    const reach = this.mode === 'air' ? (this.reachLedge?.look ?? null) : null;
    // P2-062: a leaning pole (a broom) is drawn with the rigid climb pose tilted onto it, not followed (its face is no wall).
    const pl = this.climbing?.pole;
    const followed = !pl || PlayerSystem.upright(pl.p);
    const climbing = this.mode === 'climb' ? (followed ? (this.climbing?.c ?? null) : null) : this.mode === 'mantle' ? this.mantleClimb : this.mode === 'hang' ? (this.hanging?.look ?? null) : reach;
    const mode = this.mode === 'climb' || this.mode === 'mantle' ? this.mode : this.mode === 'hang' || reach ? 'climb' : this.mode === 'ground' && this.controller.grounded ? 'ground' : 'other';
    // A reach or a catch still out from the face keeps the body to the feet (the profile's wall eased in with them).
    let shift = 0;
    if (climbing && (reach || this.mode === 'hang')) {
      const d = (this.tmp.x - climbing.base[0]) * climbing.normal[0] + (this.tmp.z - climbing.base[2]) * climbing.normal[1];
      shift = Math.max(0, d - CLIMB.offset);
    }
    if (this.mode === 'climb' && !climbing) return this.surfaceDriver.update(dt, { mode: 'other', feet: [this.tmp.x, this.tmp.y, this.tmp.z], facing: this.facing, climbing: null }, [], this.ratGround);
    return this.surfaceDriver.update(dt, { mode, feet: [this.tmp.x, this.tmp.y, this.tmp.z], facing: this.facing, climbing, shift }, this.walkUpTo(), this.ratGround);
  }

  /**
   * The climbables the rat may be walking up to (the surface follow bends the front up them before the climb starts):
   * the region's patches plus the face toward the feet of every upright pole close by (P2-062).
   */
  private walkUpTo(): readonly Climbable[] {
    const list = this.ctx?.climbables ?? [];
    const poles = this.ctx?.poles;
    if (!poles || poles.length === 0) return list;
    const out = [...list];
    for (const p of poles) {
      if (!PlayerSystem.upright(p)) continue;
      const dx = this.tmp.x - p.foot[0];
      const dz = this.tmp.z - p.foot[2];
      if (dx * dx + dz * dz > 0.6 * 0.6) continue;
      out.push(this.poleFaceOf(p, Math.atan2(dx, dz)));
    }
    return out;
  }

  /**
   * P2-076: builds the surface follow profiles of every climbable and upright pole of the region now (100 ms or more for a
   * tall pole), so the rat's first walk up to one is not a long frame. A connector calls it while its fade is still black.
   */
  warmSurfaces(): void {
    for (const _ of this.surfaceWarmSteps());
  }

  /**
   * P7-356: the profiles of the climbables and upright poles within `r` m (across) of the feet, now. The swap of a trip
   * runs it under its cover: the rat arriving at the foot of the alley's 7.4 m ladder built that profile in its first
   * drawn frames (216 ms on a phone, the first frame after the cover lifted). Returns how many it warmed.
   */
  warmSurfacesNear(r: number): number {
    const [fx, fy, fz] = this.controller.feetPosition();
    const near = (x: number, y0: number, z: number, h: number): boolean => (fx - x) ** 2 + (fz - z) ** 2 <= r * r && fy >= y0 - r && fy <= y0 + h + r;
    let n = 0;
    for (const c of this.ctx?.climbables ?? []) {
      if (!near(c.base[0], c.base[1], c.base[2], c.height)) continue;
      this.surfaceDriver.warm(c, this.ratGround);
      n++;
    }
    for (const p of this.ctx?.poles ?? []) {
      if (!PlayerSystem.upright(p) || !near(p.foot[0], p.foot[1], p.foot[2], p.top[1] - p.foot[1])) continue;
      const face = this.poleFaceOf(p, Math.atan2(fx - p.foot[0], fz - p.foot[2]));
      this.surfaceDriver.warm(face, this.ratGround);
      n++;
    }
    return n;
  }

  /**
   * P7-098: `warmSurfaces` a slice per `next()` (a tall pole is about 40 ms in one go), so a caller can spread it over
   * frames. The profiles come out the same.
   */
  *surfaceWarmSteps(): Generator<void, void> {
    for (const c of this.ctx?.climbables ?? []) yield* this.surfaceDriver.warmSteps(c, this.ratGround);
    for (const p of this.ctx?.poles ?? []) if (PlayerSystem.upright(p)) yield* this.surfaceDriver.warmSteps(this.poleFaceOf(p, p.arc?.mid ?? 0), this.ratGround);
  }

  /** Debug read (P2-109): the ledge held or pulled up over (top, wall normal, hang feet), else null. */
  ledgeInfo(): { top: number; normal: [number, number]; hang: Vec3Tuple; reach: boolean } | null {
    const l = this.hanging?.ledge ?? this.mantleLedge ?? this.reachLedge?.hit ?? null;
    return l ? { top: l.top, normal: [...l.normal], hang: [...l.hang], reach: this.mode === 'air' && this.reachLedge !== null } : null;
  }

  /** Debug read (P2-081): the surface follow on the climbable the rat is at. */
  surfaceInfo(): { climbable: string | null; weight: number; bent: number; s: number; target: number; crest: number } {
    const f = this.animator.surface;
    const r = (x: number): number => +x.toFixed(4);
    return { climbable: this.surfaceDriver.climbable?.id ?? null, weight: r(f.weight), bent: r(f.bent), s: r(f.s), target: r(f.sTarget), crest: r(this.animator.crestWeight) };
  }

  /** The gait state the animator should show for the current verb mode (null lets velocity decide). */
  private verbState(): RatState | null {
    switch (this.mode) {
      case 'hang':
      case 'mantle':
      case 'climb':
      // P2-063: hanging on a cord is the climb gait under the swing clip (as in the clip lab); under a zip line too (P3-017).
      case 'swing':
      case 'zip':
        return 'climb';
      case 'squeeze':
        return 'sneak';
      case 'gnaw':
        return 'gnaw';
      case 'hide':
        return 'sneak';
      case 'ground':
        // P4-072: sprinting with it, or still going faster than a trot, is the gallop (never the carry trot sped up).
        return this.carried && this.velocity > 0.06 && !this.sprinting && this.velocity <= (this.animator.state === 'run' ? RUN_HOLD : RUN_FROM) ? 'carry' : null;
      case 'air':
        // Reaching for a ledge this jump will catch (P2-109): already the climb pose on its face.
        return this.reachLedge ? 'climb' : null;
      default:
        return null;
    }
  }

  /**
   * P6-072, P6-075: poses one render frame on all of its sim time, one `sync` per slice (`poseSlices`). What counts once
   * per render frame (the gait probe's frame) is done on the last slice with the frame's whole time; what is driven by
   * events or phases (touch downs, foley, stride dust) is seen once whatever the slicing.
   */
  syncFrame(alpha: number, slices: readonly number[]): THREE.Vector3 {
    const n = Math.max(1, slices.length);
    let feet = this.tmp;
    for (let k = 0; k < n; k++) {
      this.sliceAt = 1 / (n - k);
      feet = this.sync(alpha, slices[k] ?? 0, k === n - 1);
    }
    this.sliceAt = 1;
    return feet;
  }

  /**
   * P6-075: the share of the way from where the last slice drew the body to where this frame draws it that the slice being
   * posed covers: 1 / (slices left), so equal slices of the frame's move (1: the frame's last slice, or a lone `sync`).
   */
  private sliceAt = 1;
  /** P6-075: where the last `sync` drew the body (its object position and yaw). */
  private readonly drawnLast = { x: 0, y: 0, z: 0, yaw: 0, ok: false };

  /**
   * Per render frame (or per slice of one, `syncFrame`). `alpha` is the fraction of the next step already elapsed; the pose
   * runs on `animDt` s of sim. `frameEnd` false: a slice of a render frame that is not its last. Returns the interpolated
   * feet position.
   */
  sync(alpha: number, animDt = 0, frameEnd = true): THREE.Vector3 {
    this.alpha = Math.min(1, Math.max(0, alpha));
    this.tmp.lerpVectors(this.prev, this.cur, this.alpha);
    this.object.position.copy(this.tmp);
    // P2-150: the drawn body sits back from the capsule so the snout stops at a wall (the camera keeps the feet point).
    const back = this.noseBackPrev + (this.noseBack - this.noseBackPrev) * this.alpha;
    this.drawnBack = back;
    if (back > 0) {
      this.object.position.x -= Math.sin(this.facing) * back;
      this.object.position.z -= Math.cos(this.facing) * back;
    }
    this.object.rotation.y = this.facing;
    const driven = this.mode === 'climb' || this.mode === 'squeeze' || this.mode === 'hang' || this.mode === 'mantle';
    const onCord = this.onLine();
    // Flatten while squeezing, tilt the body onto the wall while climbing.
    const dtv = animDt > 0 ? animDt : 1 / 60;
    this.flatten += ((this.mode === 'squeeze' ? 1 : 0) - this.flatten) * (1 - Math.exp(-14 * dtv));
    this.tilt += ((this.mode === 'climb' || this.mode === 'hang' || this.mode === 'mantle' ? 1 : 0) - this.tilt) * (1 - Math.exp(-10 * dtv));
    this.tuck += ((this.mode === 'hide' ? 1 : 0) - this.tuck) * (1 - Math.exp(-9 * dtv));
    // P2-071: no scale here, ever (VERIFY.md rubric 15). Squeeze and hide are the crawl pose on the rig (`crawl` below).
    this.object.rotation.set(0, this.facing, 0);
    const lp = this.mode === 'climb' ? this.climbing?.pole : undefined;
    if (lp && !PlayerSystem.upright(lp.p)) {
      const d = poleAxis(lp.p).dir;
      this.leanAxis.set(d[0], d[1], d[2]);
    }
    this.leanW += ((lp && !PlayerSystem.upright(lp.p) ? 1 : 0) - this.leanW) * (1 - Math.exp(-10 * dtv));
    if (this.leanW < 1e-3) this.leanW = 0;
    if (this.leanW > 0) {
      this.yawQ.setFromAxisAngle(UP_AXIS, this.facing);
      this.leanQ.setFromUnitVectors(UP_AXIS, this.leanAxis).multiply(this.yawQ);
      this.object.quaternion.copy(this.yawQ).slerp(this.leanQ, this.leanW);
    }
    // P2-063: on a cord the whole body tilts with the swing about its feet point (so the paws stay on the cord), eased in
    // over the grab's catch; after a release it eases back upright.
    const sw = this.onLine() ? this.swinging : null;
    const fire = this.threadFire;
    if (sw) {
      const p0 = sw.p0 ?? 0;
      this.swingPitch = p0 + (sw.prevTheta + (sw.s.theta - sw.prevTheta) * this.alpha - p0) * smooth(sw.c);
    } else if (fire && fire.aim.kind === 'hook') {
      // P3-017: throwing the line the body leans toward the hook, eased in over the line's flight.
      const k = Math.min(1, (fire.t + this.alpha / 60) / MOVE.thread.fire);
      this.swingPitch = this.lineLean(fire.aim.hook.point) * smooth(k);
    } else if (this.swingPitch !== 0) {
      this.swingPitch *= Math.exp(-dtv / 0.06);
      if (Math.abs(this.swingPitch) < 1e-3) this.swingPitch = 0;
    }
    // P2-064: on a slide the drawn body lies on its slope (nose down the slide), eased on and off.
    const slideWant = this.mode === 'slide' && this.sliding ? slideAt(this.sliding.path, this.sliding.s).slope : 0;
    this.slidePitch += (slideWant - this.slidePitch) * (1 - Math.exp(-dtv / 0.05));
    if (Math.abs(this.slidePitch) < 1e-4 && slideWant === 0) this.slidePitch = 0;
    if (this.swingPitch !== 0 || this.slidePitch !== 0) this.object.rotation.x = this.slidePitch - this.swingPitch;
    // P5-096: turning a wheel the body is drawn at the spot in front of it, facing it (the feet point stays put).
    const ww = this.wheelSpot ? this.wheelWPrev + (this.wheelW - this.wheelWPrev) * this.alpha : 0;
    this.wheelDrawn = ww;
    if (ww > 0 && this.wheelSpot) {
      const k = smooth(ww);
      const sp = this.wheelSpot;
      this.object.position.x += (sp.x - this.object.position.x) * k;
      this.object.position.z += (sp.z - this.object.position.z) * k;
      const dy = Math.atan2(Math.sin(sp.yaw - this.facing), Math.cos(sp.yaw - this.facing));
      this.object.rotation.y = this.facing + dy * k;
    }
    // P6-075: a slice that is not its frame's last is drawn part way from where the last slice drew the body to where this
    // frame draws it, so the slices see the frame's move spread over their time (all of it on the first slice read as a
    // burst of speed to the foot planner, and none on the others as a stop). A slice that would move more than
    // `SLICE_SNAP` is a teleport (the planner's own limit): drawn where it lands at once.
    const last = this.drawnLast;
    if (this.sliceAt < 1 && last.ok) {
      const o = this.object.position;
      const f = this.sliceAt;
      if (Math.hypot(o.x - last.x, o.y - last.y, o.z - last.z) * f <= SLICE_SNAP * this.model.params.scale) {
        o.set(last.x + (o.x - last.x) * f, last.y + (o.y - last.y) * f, last.z + (o.z - last.z) * f);
        if (this.leanW === 0) this.object.rotation.y = last.yaw + Math.atan2(Math.sin(this.object.rotation.y - last.yaw), Math.cos(this.object.rotation.y - last.yaw)) * f;
      }
    }
    if (animDt > 0) {
      this.object.updateMatrixWorld(true);
      this.chooseLook(animDt);
      // P5-012: the guard pose eases up and down (`SHIELD.raiseTime`, `lowerTime`).
      const gWant = this.shield.up ? 1 : 0;
      this.guardW = gWant > this.guardW ? Math.min(1, this.guardW + animDt / SHIELD.raiseTime) : Math.max(0, this.guardW - animDt / SHIELD.lowerTime);
      const motion = (h: number): RatMotion => ({
        // The drawn body's own speed: held back at a wall it stands still while the capsule walks the last centimetres.
        speed: onCord || this.mode === 'slide' || this.mode === 'swim' ? 0 : driven ? this.speed3 : Math.max(0, this.velocity - this.noseRate) + this.wheelGlide,
        sneak: this.sneaking,
        sprint: this.sprinting,
        airborne: !this.controller.grounded && this.mode === 'air',
        turn: this.turnRate,
        forced: this.forcedState ?? this.verbState(),
        ...(this.forcedCower > 0 ? { cower: this.forcedCower } : {}),
        crawl: Math.max(this.flatten, this.tuck),
        rear: this.rear.up,
        climb: this.climbSurface(),
        surface: this.surfaceDrive(h),
        crest: this.surfaceDriver.crest,
        // P2-103: the body weight drawn on the pose, the gait's life (not in a crawl or on a wall) and the skid pose.
        body: this.mode === 'ground' || this.mode === 'air' || this.mode === 'balance' ? this.body : null,
        life: this.mode === 'ground' || this.mode === 'air' || this.mode === 'balance' ? 1 - Math.max(this.flatten, this.tuck) : 0,
        // P2-061: on a balance line the feet close in on it, the balance pose and the tail held out against the lean.
        balance: this.mode === 'balance' && this.balancing ? { on: 1, half: balanceHalf(this.balancing.line.radius, this.model.params.scale) } : null,
        lean: this.mode === 'balance' && this.balancing ? this.balancing.lean : 0,
        skid: this.mode === 'ground' && this.turnKindNow === 'skid' ? 1 : 0,
        // P2-127: the tail in a jump lifts on the way up, lowers into the landing and falls with the body.
        vy: this.controller.verticalSpeed,
        fall: this.mode === 'air' ? this.airGravity : 0,
        swing: this.swingClipTime(h),
        slide: this.mode === 'slide' && this.sliding ? { on: 1, rail: this.sliding.path.kind === 'rail' } : null,
        // P4-012: paddling at the stroke's phase.
        swim: this.mode === 'swim' ? { on: 1, t: this.strokePhase * SWIM_STROKE } : null,
        carry: this.carried !== null,
        sprintTop: this.sprinting && (this.mode === 'ground' || this.mode === 'balance') ? this.sprintTop : 0,
        // P4-072: run out of stamina the trot looks tired (head low, a pant), it does not cycle faster.
        tired: this.stamina.exhausted && (this.mode === 'ground' || this.mode === 'balance'),
        // P5-012: the shield's guard raises the left foreleg.
        guard: this.guardW,
        // P7-254: a cutscene or a line on screen owns his head (the idle's head settle and beats fade out; he still breathes).
        shot: this.foley.muted || this.idle.speaking,
      });
      // P2-123: the first pose at a new place (a spawn, a restart, a teleport) is settled at once: the verlet tail comes to
      // rest on the floor, the feet plant and the eases finish over a few 60 Hz frames here, so the pose a moment later no
      // longer depends on how the next sim steps fall into render frames.
      // P4-072: a load in the mouth is kept off the ground (the gallop's head dips lower than the carry trot's).
      this.animator.loco.load = this.carried ? this.carried.spec.mesh : null;
      if (this.settleNext) {
        this.settleNext = false;
        for (let i = 0; i < SETTLE_FRAMES; i++) this.animator.update(1 / 60, motion(1 / 60));
        // P2B-015: the feet planted while settling at a new place make no sound.
        this.foley.seenDowns = this.animator.loco.planner.downs;
      }
      this.animator.update(animDt, motion(animDt));
      this.shieldGear.update(this.guardW, animDt);
      // P6-075: the gait probe judges render frames: one record a frame, on its last slice, with the frame's whole time.
      this.gaitFrameDt += animDt;
      if (frameEnd) {
        if (this.gaitProbe) this.recordGait(this.gaitFrameDt);
        this.gaitFrameDt = 0;
      }
      this.gripNow = this.readGrip();
      // P3-017: the Thread-Line in flight or reeling back runs from the paws; the reel back takes 0.12 s.
      this.pawsNow = this.threadFire || this.threadBack || this.threadHold?.pending || this.lineBraced ? this.readPaws() : null;
      if (this.threadBack) {
        this.threadBack.k -= animDt / 0.12;
        if (this.threadBack.k <= 0) this.threadBack = null;
      }
      this.foleyPlants();
      this.measureTip(animDt);
      // The step's hold back was found with the last frame's head; a head that whipped round since (a Snappy turn) can
      // reach further now: hold the body back that much more on this frame (never less).
      const fresh = this.noseTarget([this.tmp.x, this.tmp.y, this.tmp.z]);
      if (fresh > back + 1e-4 && this.wheelDrawn === 0) {
        this.object.position.x -= Math.sin(this.facing) * (fresh - back);
        this.object.position.z -= Math.cos(this.facing) * (fresh - back);
        this.object.updateMatrixWorld(true);
        this.drawnBack = fresh;
      }
      this.strideDust();
      this.dust.update(animDt);
    }
    const dl = this.drawnLast;
    dl.x = this.object.position.x;
    dl.y = this.object.position.y;
    dl.z = this.object.position.z;
    dl.yaw = this.object.rotation.y;
    dl.ok = true;
    this.drawPull();
    return this.tmp;
  }

  /**
   * P2-063: the swing clip's time for this frame, or null off a cord. With an arc the clip follows the swing's phase (the
   * clip's forward peak at 0.3 s on the swing's forward peak, its back peak at 0.9 s); hanging nearly still it settles on
   * its rest pose. The time moves the short way round its 1.2 s loop at no more than 3 clip seconds a second.
   */
  private swingClipTime(dt: number): number | null {
    // P3-017: throwing the Thread-Line the rat already reaches up into the hanging pose (still), so the line it catches
    // runs from paws held over the head.
    if (this.threadFire && !this.onLine()) {
      this.swingClipT = 0;
      return 0;
    }
    const sw = this.onLine() ? this.swinging : null;
    if (!sw) return null;
    const st = sw.s;
    const len = pendulumLength(st.d, st.scale);
    const loop = 1.2;
    const want = swingArc(st.theta, st.omega, len) >= 0.17 ? 0.3 + (0.6 * Math.atan2(-st.omega * Math.sqrt(len / MOVE.swing.g), st.theta)) / Math.PI : Math.round(this.swingClipT / 0.6) * 0.6;
    const d = ((((want - this.swingClipT) % loop) + loop * 1.5) % loop) - loop / 2;
    const max = 3 * Math.max(dt, 1e-3);
    this.swingClipT = (((this.swingClipT + Math.max(-max, Math.min(max, d))) % loop) + loop) % loop;
    return this.swingClipT;
  }

  /** P2-063: the held cord's grip on the drawn pose: the paws (between the front paws) and the hind feet (between the toes). */
  private readGrip(): { id: string; paws: Vec3Tuple; feet: Vec3Tuple; d: number } | null {
    const sw = this.onLine() ? this.swinging : null;
    if (!sw) return null;
    const m = this.model;
    const a = m.bone('pawL').getWorldPosition(this.gripA);
    const b = m.bone('pawR').getWorldPosition(this.gripB);
    const paws: Vec3Tuple = [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2];
    m.bone('toesL').getWorldPosition(a);
    m.bone('toesR').getWorldPosition(b);
    // Below the paws the cord runs down the belly to the hind feet (`cordBelowPaws`, in the rat's own frame).
    const o = m.object;
    const pl = o.worldToLocal(this.gripC.set(...paws));
    const tl = o.worldToLocal(a.add(b).multiplyScalar(0.5));
    const lo = cordBelowPaws([pl.x, pl.y, pl.z], [tl.x, tl.y, tl.z], m.params.scale);
    const fw = o.localToWorld(this.gripC.set(...lo));
    return { id: sw.s.cord.id, paws, feet: [fw.x, fw.y, fw.z], d: sw.s.d };
  }

  /** Between the front paws on the drawn pose (world m). */
  private readPaws(): Vec3Tuple {
    const a = this.model.bone('pawL').getWorldPosition(this.gripA);
    const b = this.model.bone('pawR').getWorldPosition(this.gripB);
    return [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2];
  }

  /** Hanging from a line: a cord or a hook's line (swing), or a zip line (P3-017). */
  private onLine(): boolean {
    return this.mode === 'swing' || this.mode === 'zip';
  }

  private readonly gripA = new THREE.Vector3();
  private readonly gripB = new THREE.Vector3();
  private readonly gripC = new THREE.Vector3();

  /** A dust puff behind the hind feet on every gallop stride at speed (the speed effect, P2-057). */
  private strideDust(): void {
    const cyc = Math.floor(this.animator.phase / (Math.PI * 2));
    const fresh = cyc !== this.strideCycle;
    this.strideCycle = cyc;
    if (!fresh || this.animator.state !== 'run' || !this.controller.grounded || this.mode !== 'ground' || this.speedFx < 0.5) return;
    const sc = this.model.params.scale;
    const [fx, fz] = forwardOf(this.facing);
    const [rx, rz] = rightOf(this.facing);
    const p = this.tmp;
    for (const side of [-1, 1]) {
      this.dust.spawn(p.x - fx * 0.07 * sc + rx * side * 0.025 * sc, p.y + 0.018 * sc, p.z - fz * 0.07 * sc + rz * side * 0.025 * sc, this.speedFx, [-fx * 0.25, 0.12, -fz * 0.25]);
    }
  }

  /**
   * Per render frame: puts the spring arm camera (stepped in `postStep`, collision checked there) on the three camera,
   * interpolated between the last two steps like the rat, then fades the rat and dithers occluders for that view.
   */
  updateCamera(camera: THREE.PerspectiveCamera, feet: THREE.Vector3, dt: number): CameraFrameState {
    const st = this.rig.last;
    this.rig.applyTo(camera, this.alpha);
    this.model.setFade(ratFade(st.length));
    // See-through occluders (P2-071): dither whatever sits between the camera and the rat's body instead of pulling in.
    // P2-150: the drawn body, which the nose stop may hold back from the feet point at a wall.
    const body = this.drawnFeet.set(this.object.position.x, feet.y, this.object.position.z);
    this.occCenter.set(body.x, feet.y + 0.04, body.z);
    this.occDir.copy(camera.position).sub(this.occCenter);
    const dist = this.occDir.length();
    let blocked = st.through;
    if (!blocked && dist > 0.12) {
      this.occDir.multiplyScalar(1 / dist);
      blocked = this.physics.castSphere(this.occCenter, this.occDir, dist - 0.03, 0.006) !== null;
    }
    // P2-108: drawn things without a collider (the shrine's torii, plate and omamori, a cloth, a nest rim) on the line to
    // the rat's back or head: dithered the same way, held a moment so the fade does not flicker on thin parts.
    this.drawnBlocked = !blocked && dist > 0.12 && this.drawnLineBlocked(camera.position, body);
    if (this.drawnBlocked) this.drawnHold = DRAWN_HOLD;
    else this.drawnHold = Math.max(0, this.drawnHold - dt);
    if (this.drawnHold > 0) blocked = true;
    // P2-159: a guard or a cat on the line (they have no world collider and are not in the drawn index): asked every frame,
    // whatever else blocks, so the hold runs on when a wall and an actor take turns.
    this.actorBlocked = dist > 0.12 ? this.actorLineBlocked(camera.position, body) : null;
    if (this.actorBlocked) this.actorHold = ACTOR_HOLD;
    else this.actorHold = Math.max(0, this.actorHold - dt);
    const actor = this.actorHold > 0;
    if (actor) blocked = true;
    // In a tunnel a thin cone is always on, for things on the line that have no collider (glow strips, slot cheeks).
    const tunnel = !blocked && st.tunnel > 0.5;
    // P7-344: thin drawn detail (no collider) a few cm in front of the lens fills a flat band across the view: cut it while
    // nothing solid is as close (so it never cuts a wall the camera hugs, nor a squeeze slot).
    this.nearCut = st.tunnel <= 0.5 && !!this.drawnOccluders && this.drawnOccluders.sphereTouches(camera.position, NEAR_CUT.radius) && !this.physics.sphereTouchesWorld(camera.position, NEAR_CUT.radius);
    updateOccluder(camera.position, this.occCenter, feet.y, blocked || tunnel, dt, tunnel ? OCCLUDER.lineRadius : OCCLUDER.radius, actor ? OCCLUDER.actorTau : OCCLUDER.tau, this.nearCut);
    return st;
  }

  /**
   * Re-frames the camera without advancing time (a zero length step): used while the sim is paused when something the
   * framing reads changed (a subtitle that came up right after a restart gets its framing at once, CAMERA.subtitleCut).
   */
  reframe(): void {
    this.rig.update(0, this.cameraInput(this.cur, 0));
  }

  /** P2-076 attempt 3 (`CAMERA.tube.wall`): the move direction with its outward part cut near a tube's wall. */
  private tubeSteer(dir: [number, number]): [number, number] {
    const t = this.ctx?.tubeAt?.([this.cur.x, this.cur.y, this.cur.z]);
    if (!t || t.side === undefined) return dir;
    const rx = -Math.cos(t.yaw);
    const rz = Math.sin(t.yaw);
    const lat = dir[0] * rx + dir[1] * rz;
    if (lat * t.side <= 0) return dir;
    const W = CAMERA.tube.wall;
    const k = Math.min(1, Math.max(0, (t.halfWidth - W.margin - Math.abs(t.side)) / W.ease));
    const x = dir[0] - rx * lat * (1 - k);
    const z = dir[1] - rz * lat * (1 - k);
    const l = Math.hypot(x, z);
    return l > 1e-3 ? [x / l, z / l] : [0, 0];
  }

  /** What the follow camera frames this frame (the squeeze and hide framing, a guard to keep the hide view away from). */
  /** P6-017: climbing down a pole (the stick back in the climb's latched frame, or the sneak slide): `CAMERA.poleSwing`. */
  private poleGoingDown(): boolean {
    const cl = this.climbing;
    if (this.mode !== 'climb' || !cl?.pole) return false;
    return this.input.down('sneak') || climbStickAxes(this.input.axis('move'), cl.stick).up < -0.15;
  }

  /** P7-364: the hanging rat's points (paws, the middle, feet, hind feet on the cord, tail tip) for the swing guard; reused. */
  private readonly swingPts = [0, 1, 2, 3, 4].map(() => ({ x: 0, y: 0, z: 0 }));

  /**
   * P7-364 (`CAMERA.swingCam`): the swing as the camera frames it: the plane heading, whether the stick steers it (a
   * Thread-Line hook), how far back the arc reaches from the framed point (the part `SWING_CAM.follow` does not follow) and
   * the drawn rat's points (from the last render: the paws and the hind feet on the cord, the feet, the tail tip).
   */
  private swingFrame(sw: NonNullable<PlayerSystem['swinging']>, tip: { x: number; y: number; z: number }): NonNullable<CameraFrameInput['swing']> {
    const st = sw.s;
    const len = pendulumLength(st.d, st.scale);
    const arc = Math.min(Math.PI / 2, swingArc(st.theta, st.omega, len));
    const at = this.object.position;
    const g = this.gripNow;
    const set = (i: number, x: number, y: number, z: number): void => {
      const o = this.swingPts[i] as { x: number; y: number; z: number };
      o.x = x;
      o.y = y;
      o.z = z;
    };
    const paws = g?.paws ?? [at.x, at.y + 0.2, at.z];
    const hind = g?.feet ?? [at.x, at.y, at.z];
    set(0, paws[0], paws[1], paws[2]);
    set(1, (paws[0] + at.x) / 2, (paws[1] + at.y) / 2, (paws[2] + at.z) / 2);
    set(2, at.x, at.y, at.z);
    set(3, hind[0], hind[1], hind[2]);
    set(4, tip.x, tip.y, tip.z);
    return { yaw: st.yaw, steers: this.threadHold?.kind === 'hook', reach: (1 - SWING_CAM.follow) * len * Math.sin(arc), pts: this.swingPts };
  }

  private cameraInput(feetIn: THREE.Vector3, dt = 0): CameraFrameInput {
    // P2-151: hanging from a ledge the camera frames the body down the face, not the feet at the top.
    const hw = this.hangCam * this.model.params.scale;
    let feet = hw > 0 ? this.camFeet.set(feetIn.x + this.hangCamN[0] * HANG_CAM.out * hw, feetIn.y - HANG_CAM.drop * hw, feetIn.z + this.hangCamN[1] * HANG_CAM.out * hw) : feetIn;
    // P2-063: on a cord the camera frames the swing, not the swinging feet: a point between the bottom of the arc and the
    // feet (`SWING_CAM`), so the view stays steady while the rat swings across it.
    const sw = this.onLine() ? this.swinging : null;
    if (sw) {
      const p = sw.s.cord.pivot;
      const by = p[1] - (sw.s.d + GRIP.y * sw.s.scale);
      const k = SWING_CAM.follow;
      feet = this.camFeet.set(p[0] + (feetIn.x - p[0]) * k, by + (feetIn.y - by) * k, p[2] + (feetIn.z - p[2]) * k);
    }
    const avoid = this.tuck > 0.05 ? nearestHuman(this.ctx?.humans?.() ?? [], feet.x, feet.z, HIDE.cameraAvoidRange) : null;
    // P4-055: hidden, the peek view frames the threat (an alerted one first: his distance counts half), else the way out.
    const frame = this.tuck > 0.05 ? this.peekThreat(feet) : null;
    // Every human near the rat (5 m) as sight blockers; a seated one twice (his hips, and his knees and feet `PEEK.sitReach` m ahead).
    const people = frame
      ? (this.ctx?.threats?.() ?? [])
          // (P4-075: 5 m: the far pass puts the camera up to 3.5 m out, and it must keep out of their legs there too.)
          .filter((t) => t.kind === 'human' && Math.hypot(t.pos[0] - feet.x, t.pos[2] - feet.z) < 5)
          .flatMap((t) => {
            const at = { x: t.pos[0], y: t.pos[1], z: t.pos[2], r: t.sitting ? PEEK.sitR : PEEK.personR };
            return t.sitting ? [at, { ...at, x: at.x + Math.sin(t.yaw) * PEEK.sitReach, z: at.z + Math.cos(t.yaw) * PEEK.sitReach }] : [at];
          })
      : null;
    // P4-075: where the rat comes to rest in its hide spot (the peek solves round it from its first step).
    const restAt = this.hiding && this.tuck > 0.05 ? hideFeet(this.hiding.spot, this.hiding.yaw1) : null;
    const rest = restAt ? { x: restAt[0], y: restAt[1], z: restAt[2] } : null;
    // The rat's motion over the last step (zero when settling after a teleport).
    const k = dt > 0 ? 1 / dt : 0;
    // A balance line is walked like the floor (P2-061): the camera follows it as it does the ground.
    // A slide too (P2-064): the camera follows the ride like a run.
    const free = this.mode === 'ground' || this.mode === 'air' || this.mode === 'balance' || this.mode === 'slide';
    const motion = {
      vx: (this.cur.x - this.prev.x) * k,
      vy: (this.cur.y - this.prev.y) * k,
      vz: (this.cur.z - this.prev.z) * k,
      supported: this.controller.grounded || !free || this.mode === 'balance' || this.mode === 'slide',
      free,
    };
    // P2-136: the drawn tail tip relative to the drawn feet (the pose is from the last render frame), for the framing guard.
    const tip = this.model.tail.point(this.model.tail.n - 1);
    const at = this.object.position;
    // P2-150: from the feet point the camera follows, not the drawn body the nose stop holds back from it.
    const bx = Math.sin(this.facing) * this.drawnBack;
    const bz = Math.cos(this.facing) * this.drawnBack;
    const tail = { x: tip.x - at.x - bx, y: tip.y - at.y, z: tip.z - at.z - bz };
    // P6-051: the release beat holds a close two shot of Haru and the rat she freed, once nobody looks round.
    const beatCam = this.gnawBeat ? this.gnawBeat.cam : null;
    const guideAt: CameraGuideAt = beatCam ?? this.ctx?.cameraGuide?.([feet.x, feet.y, feet.z], this.facing) ?? null;
    // P5-083: a guide may carry the arm and orbit pitch to frame with (the keypad framing a man who comes for the rat).
    const guide = typeof guideAt === 'number' || guideAt === null ? guideAt : guideAt.yaw;
    const guideFrame = typeof guideAt === 'object' && guideAt !== null && 'arm' in guideAt ? { arm: guideAt.arm, pitch: guideAt.pitch, ...(guideAt.close !== undefined ? { close: guideAt.close } : {}), ...(guideAt.rate !== undefined ? { rate: guideAt.rate } : {}) } : null;
    // P7-179: a held guide (a mission's camera hint) keeps its yaw like look input does.
    const guideHold = typeof guideAt === 'object' && guideAt !== null && 'hold' in guideAt;
    // P2-076 attempt 3: in a tube the camera rides a rail behind the rat along the pipe (CAMERA.tube). It frames the drawn
    // body, which the nose stop may hold back from the feet point (P2-150): the rat nosing the pipe wall at a bend sat
    // 0.15 m nearer the lens than the feet, its tail 0.2 m from it.
    const T = CAMERA.tube;
    let camFeet = feet;
    let tube: { heading: number; rail?: [number, number] } | undefined;
    const t0 = this.ctx?.tubeAt?.([feet.x, feet.y, feet.z]);
    if (t0 && this.ctx?.tubeAt) {
      // Only the part of the hold back along the pipe counts, and the pivot keeps within `pivotSide` of the centre line:
      // a rat turning round in the pipe noses the side wall, and a pivot shifted toward that wall cut the arm (the camera
      // then swung across the pipe onto the rat's flank).
      const ax = Math.sin(t0.yaw);
      const az = Math.cos(t0.yaw);
      const back = this.noseBack * Math.cos(this.facing - t0.yaw);
      const side = t0.side ?? 0;
      const pull = side - Math.max(-T.pivotSide, Math.min(T.pivotSide, side));
      camFeet = this.camTube.set(feet.x - ax * back + Math.cos(t0.yaw) * pull, feet.y, feet.z - az * back - Math.sin(t0.yaw) * pull);
      const hit = this.ctx.tubeAt([camFeet.x, camFeet.y, camFeet.z], { yaw: this.rig.tubeAim, dist: T.length * Math.cos(CAMERA.tunnel.pitch) });
      if (hit) tube = { heading: hit.heading ?? hit.yaw, ...(hit.rail ? { rail: hit.rail } : {}) };
    }
    // P4-029: a follower to keep in view (the kitten), only within `CAMERA.follower.near` of the feet.
    const fl = this.ctx?.cameraFollower?.() ?? null;
    const follower = fl && Math.hypot(fl[0] - camFeet.x, fl[2] - camFeet.z) <= CAMERA.follower.near ? { x: fl[0], y: fl[1], z: fl[2] } : null;
    // P7-294: a watcher looking up near the rat (M11's bagman): the camera may turn a little to show him (CAMERA.attend).
    const at0 = this.ctx?.cameraAttend?.() ?? null;
    const attend = at0 ? { x: at0[0], y: at0[1], z: at0[2] } : null;
    // P7-203: the hook the Thread-Line aims at (or flies to) from the floor or a deck: the view tilts up to show it.
    const ta = this.mode === 'ground' || this.mode === 'balance' ? (this.threadFire?.aim ?? this.threadAim) : null;
    // P7-437: a crow diving at the rat (or lined up for it in its lock) is framed the same way: the swoop stays in view.
    const sky0 = ta?.kind === 'hook' ? null : (this.ctx?.cameraSky?.() ?? null);
    const aim = ta?.kind === 'hook' ? { x: ta.hook.point[0], y: ta.hook.point[1], z: ta.hook.point[2] } : sky0 ? { x: sky0[0], y: sky0[1], z: sky0[2] } : null;
    // P4-067: in a fight the rival Haru fights shares the frame (the soft lock's rat, else the nearest rival fighting him).
    const foeAt = this.cameraFoe(camFeet);
    const foe = foeAt ? { x: foeAt[0], y: foeAt[1], z: foeAt[2] } : null;
    // P5-029: a boss fight frames Gonzo, the grunts near Haru and the danger (the region's), plus the valve Haru turns (a
    // hold under way) and, swimming, the water's surface (the camera stays over it).
    const bossAt = this.ctx?.cameraBoss?.([camFeet.x, camFeet.y, camFeet.z]) ?? null;
    let boss: BossFrameIn | null = null;
    if (bossAt) {
      const hp = this.holdUse.active ? this.holdUse.pos : null;
      const subjects = hp ? [...bossAt.subjects, { id: 'valve', x: hp[0], y: hp[1], z: hp[2], r: 0.08, w: 3, must: true }] : bossAt.subjects;
      const swimY = this.mode === 'swim' ? (this.ctx?.waterSurface?.(feet.x, feet.z) ?? null) : null;
      boss = { subjects, danger: bossAt.danger, swim: swimY, ...(bossAt.hud ? { hud: bossAt.hud } : {}), ...(bossAt.farArms ? { farArms: bossAt.farArms } : {}), ...(bossAt.cut ? { cut: true } : {}), ...(bossAt.haruLow !== undefined ? { haruLow: bossAt.haruLow } : {}), ...(bossAt.liftRate !== undefined ? { liftRate: bossAt.liftRate } : {}), ...(bossAt.avoid ? { avoid: bossAt.avoid } : {}) };
    }
    // P5-060: falling (off a jump, or walked off an edge) over deep water (floating depth), its surface: a fall into it beside
    // a low face keeps the rim lift (CAMERA.rim).
    let water: number | null = null;
    if ((this.mode === 'air' || this.mode === 'ground') && !this.controller.grounded && this.ctx?.waterSurface) {
      const ws = this.ctx.waterSurface(feet.x, feet.z);
      if (ws !== null) {
        const down = this.physics.raycastWorld({ x: feet.x, y: ws + 0.01, z: feet.z }, { x: 0, y: -1, z: 0 }, 3);
        if (floats(bedDepth(ws, down ? ws + 0.01 - down.toi : null))) water = ws;
      }
    }
    return { feet: camFeet, sneak: this.sneaking, sprint: this.sprinting, squeeze: this.flatten, hide: this.tuck, rear: this.rear.up ? 1 : 0, poleDown: this.poleGoingDown(), ...(this.mode === 'climb' && this.climbing?.pole ? { poleTop: this.climbing.pole.p.top[1], poleUp: climbStickAxes(this.input.axis('move'), this.climbing.stick).up > 0.15 && !this.input.down('sneak') } : {}), ...(this.mode === 'swim' ? { swim: true } : {}), ...(water !== null ? { water } : {}), ...(sw ? { line: true, swing: this.swingFrame(sw, tip) } : {}), ...(follower ? { follower } : {}), ...(attend ? { attend } : {}), ...(aim ? { aim } : {}), ...(foe ? { foe } : {}), ...(boss ? { boss } : {}), motion, follow: settings.camera.follow, armScale: cameraArmScale(settings.camera.distance), facing: this.facing, tail, guide, ...(guideFrame ? { guideFrame } : {}), ...(guideHold ? { guideHold } : {}), ...(tube || this.noseBack <= 0 ? {} : { bodyBack: this.noseBack }), ...(tube ? { tube } : {}), ...(avoid ? { avoid } : {}), ...(frame ? { frame, people } : {}), ...(rest ? { hideRest: rest } : {}), ...(rest && this.hiding?.spot.peek ? { peekHold: this.hiding.spot.peek } : {}) };
  }

  /** P4-055: the threat the hide peek frames (`ctx.threats`, within `PEEK.range`; an alerted one at half its distance), or null. */
  private peekThreat(feet: { x: number; y: number; z: number }): PeekTarget | null {
    // P5-021 negative control (`region('peekThreatOff', {on: true})`, m35_keypad's m35framingneg): no threat is framed.
    if (peekDebug.threatOff) return null;
    let best: PeekTarget | null = null;
    let bestD = Infinity;
    for (const t of this.ctx?.threats?.() ?? []) {
      if (t.ambient) continue;
      const d = Math.hypot(t.pos[0] - feet.x, t.pos[2] - feet.z);
      if (d > (t.alert ? PEEK.rangeAlert : PEEK.range)) continue;
      const k = t.alert ? d * 0.5 : d;
      if (k < bestD) {
        bestD = k;
        best = { x: t.pos[0], y: t.pos[1], z: t.pos[2], heights: t.kind === 'cat' ? [0.08, 0.22] : PEEK.humanHeights, kind: 'threat' };
      }
    }
    return best;
  }

  /** Render interpolation fraction of the last `sync` (the camera uses the same one). */
  private alpha = 1;
  /** The next posed frame is the first at a new place: settle it first (P2-123, `SETTLE_FRAMES`). */
  private settleNext = true;

  private readonly occCenter = new THREE.Vector3();
  private readonly drawnFeet = new THREE.Vector3();
  private readonly occDir = new THREE.Vector3();
  /** P2-108: the region's drawn occluder index (set by RegionRuntime), this frame's answer and the hold left (s). */
  drawnOccluders: DrawnOccluders | null = null;
  drawnBlocked = false;
  private drawnHold = 0;
  private readonly drawnA = new THREE.Vector3();
  private readonly drawnB = new THREE.Vector3();

  /**
   * P2-159: the actors that can hide the rat (set by RegionRuntime: its guards and cats). Returns the id of the first one
   * on a segment from `from` to any of `to`, or null.
   */
  actorOccluders: ((from: THREE.Vector3, to: readonly THREE.Vector3[]) => string | null) | null = null;
  /** P7-344: drawn only detail is within `NEAR_CUT.radius` of the camera this frame (the near cut dithers it away). */
  nearCut = false;
  /** This frame's actor on the line (an id such as `cat:cat`), and the hold left (s). */
  actorBlocked: string | null = null;
  private actorHold = 0;
  private readonly actorEnds = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  /** The actor on the line from the camera to the rat's back top, eyes or body centre (the last 3 cm left out), or null. */
  private actorLineBlocked(cam: THREE.Vector3, feet: THREE.Vector3): string | null {
    const ask = this.actorOccluders;
    if (!ask) return null;
    const sc = this.tuning.scale;
    const [back, eyes, mid] = this.actorEnds as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    back.set(feet.x, feet.y + DRAWN_BACK * sc, feet.z);
    this.model.socketWorld('eyes', eyes);
    mid.copy(this.occCenter);
    for (const e of this.actorEnds) {
      const len = e.distanceTo(cam);
      if (len > DRAWN_CLEAR) e.sub(cam).multiplyScalar((len - DRAWN_CLEAR) / len).add(cam);
    }
    return ask(cam, this.actorEnds);
  }

  /** True when a drawn mesh lies on the line from the camera to the rat's back top or its eyes (the last 3 cm left out). */
  private drawnLineBlocked(cam: THREE.Vector3, feet: THREE.Vector3): boolean {
    const idx = this.drawnOccluders;
    if (!idx) return false;
    const short = (to: THREE.Vector3): boolean => {
      const d = this.drawnB.copy(to).sub(cam);
      const len = d.length();
      if (len < 0.08) return false;
      d.multiplyScalar((len - DRAWN_CLEAR) / len).add(cam);
      return idx.segmentHit(cam, d) !== null;
    };
    const sc = this.tuning.scale;
    if (short(this.drawnA.set(feet.x, feet.y + DRAWN_BACK * sc, feet.z))) return true;
    return short(this.model.socketWorld('eyes', this.drawnA));
  }

  /**
   * Nose stop target (P2-150) for this step: on the ground, gnawing, or in the air with no ledge to reach for (the ledge
   * look turns the body onto the face itself), the hold back that keeps the snout out of the wall ahead; 0 in the driven
   * verbs (climb, hang, mantle, squeeze, hide), which place the body themselves.
   */
  private noseTarget(feet: readonly [number, number, number]): number {
    // P2-061: on a balance line too, so a line that runs up to a wall never puts the snout in it (its own end posts and
    // platforms sit under the snout's rays).
    const on = this.mode === 'ground' || this.mode === 'gnaw' || this.mode === 'balance' || (this.mode === 'air' && this.reachLedge === null);
    if (!on) return 0;
    // P4-012: with something bulky in the mouth a squeeze mouth is a wall too (the carry, a pup across the snout, would go
    // into the drawer slot the capsule may not enter).
    const bulky = this.carried?.spec.carry?.bulky === true;
    const ray = (o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, m: number, solid?: boolean) => {
      const w = this.physics.raycastWorld(o, d, m, solid);
      if (!bulky) return w;
      const b = this.physics.raycastBulky(o, d, m, solid);
      return b && (!w || b.toi < w.toi) ? b : w;
    };
    return noseStopTarget(ray, feet, this.facing, this.model.params.scale, this.tipLocal, this.turnRate);
  }

  /**
   * Where the drawn snout tip is now in the body's own frame (x left, z forward, y up, from the feet point; the hold back
   * taken out): the nose stop's next target starts from it (P2-150). The tip bead is skinned to the skull alone.
   */
  private measureTip(dt: number): void {
    const m = this.model;
    if (!this.tipRest) {
      const pos = m.mesh.geometry.getAttribute('position');
      const r = m.ranges['nose'];
      let best = -1;
      if (r) for (let i = r[0]; i < r[1]; i++) if (best < 0 || pos.getZ(i) > pos.getZ(best)) best = i;
      const skull = m.skeletonDef.bones.find((b) => b.name === 'skull');
      const h = skull ? skull.head : [0, 0, 0];
      const tip = best >= 0 ? [pos.getX(best), pos.getY(best), pos.getZ(best)] : [...m.landmarks.nose];
      this.tipRest = new THREE.Vector3((tip[0] ?? 0) - (h[0] ?? 0), (tip[1] ?? 0) - (h[1] ?? 0), (tip[2] ?? 0) - (h[2] ?? 0));
    }
    const skull = m.bone('skull');
    skull.updateWorldMatrix(true, false);
    const v = this.tipTmp.copy(this.tipRest).applyMatrix4(skull.matrixWorld);
    this.object.worldToLocal(v);
    // The gallop reaches the head out and back every stride: hold the stride's furthest reach (letting go at 5 cm/s), so a
    // sprint into a wall is checked against the head's next reach, not the one it happened to have on the last frame.
    this.tipPeak = Math.max(v.z, this.tipPeak - NOSE_PEAK_DECAY * dt);
    this.tipLocal = [v.x, v.y, this.tipPeak];
  }
  private tipPeak = 0;
  private tipRest: THREE.Vector3 | null = null;
  private readonly tipTmp = new THREE.Vector3();
  private tipLocal: [number, number, number] | null = null;

  /**
   * Nose stop probe (P2-150): the hold back now (m), its target, and how deep the drawn snout is inside a wall (m): the
   * deepest of the snout's front vertices (the nose bead and the body mesh's last 3 cm of snout), posed as last drawn, and
   * that vertex's rest position (model space).
   */
  noseStop(): { back: number; target: number; depth: number; tip: [number, number, number]; deepest: number[] | null; head: number[] | null; turn: number } {
    const m = this.model;
    if (!this.snoutIdx) {
      const pos = m.mesh.geometry.getAttribute('position');
      const idx: number[] = [];
      const nose = m.ranges['nose'];
      if (nose) for (let i = nose[0]; i < nose[1]; i++) idx.push(i);
      const body = m.ranges['body'];
      const zMin = m.landmarks.nose[2] - 0.03;
      if (body) for (let i = body[0]; i < body[1]; i++) if (pos.getZ(i) > zMin) idx.push(i);
      this.snoutIdx = idx;
    }
    m.mesh.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let depth = 0;
    let tip: [number, number, number] = [0, 0, 0];
    let best = -Infinity;
    const [fx, fz] = forwardOf(this.facing);
    let deepest = -1;
    for (const i of this.snoutIdx) {
      m.mesh.getVertexPosition(i, v);
      m.mesh.localToWorld(v);
      const d = this.physics.pointDepth(v);
      if (d > depth) {
        depth = d;
        deepest = i;
      }
      const ahead = v.x * fx + v.z * fz;
      if (ahead > best) {
        best = ahead;
        tip = [v.x, v.y, v.z];
      }
    }
    const pos = m.mesh.geometry.getAttribute('position');
    const at = deepest >= 0 ? [pos.getX(deepest), pos.getY(deepest), pos.getZ(deepest)].map((x) => +x.toFixed(4)) : null;
    return { back: this.noseBack, target: this.noseTarget(this.controller.feetPosition()), depth, tip, deepest: at, head: this.tipLocal ? this.tipLocal.map((x) => +x.toFixed(4)) : null, turn: +this.turnRate.toFixed(2) };
  }
  private snoutIdx: number[] | null = null;

  /**
   * P3-009: the rat ran over steel balls and slips (`world/balls` decides when): on the floor only, not while it already
   * slips, is knocked out or stunned. For `time` s it cannot move, jump or act (a stun); its run slides on (`SLIP`) with the
   * legs going from under it (clip `slip`), a scrabble on metal and a noise of `noise` m. Returns whether it slipped.
   */
  slip(o: { time: number; noise: number; balls: number }): boolean {
    if (this.knockedOut || this.mode !== 'ground' || !this.controller.grounded || this.slipT > 0 || this.stunT > 0 || this.rollT > 0) return false;
    this.slipT = o.time;
    this.stunT = Math.max(this.stunT, o.time);
    this.slipVel = [this.vel[0] * SLIP.keep, this.vel[1] * SLIP.keep];
    this.slipDecel = SLIP.decel;
    this.slipWet = false;
    this.slips++;
    // The hind end goes out to one side: alternate sides, fixed per slip (no shared random numbers).
    this.slipSpin = (this.slips % 2 ? 1 : -1) * SLIP.spin;
    this.animator.clips.play('slip');
    // The claws scrabble on the balls: the metal skid foley.
    if (!this.foley.muted) this.foley.play(skidBase('metal'), this.pos3(), SPEED_GAIN[speedClass(this.animator.state)], 'metal', foleyNow());
    this.noise('skid', o.noise);
    const speed = Math.round(Math.hypot(this.vel[0], this.vel[1]) * 1000) / 1000;
    this.ctx?.bus.emit('player:slip', { pos: this.pos3(), balls: o.balls, speed });
    return true;
  }

  /** P6-023: a debris hit: the rat cannot move, jump or act for `time` s (the hurt's flinch plays over it). */
  stagger(time: number): void {
    if (!this.knockedOut) this.stunT = Math.max(this.stunT, time);
  }

  /**
   * P4-004 wet tiles: a gallop stop or a turn of more than 90 degrees at 1.6 m/s or more on a wet floor (`wetSlip`): for
   * `WET.slipTime` s the rat cannot move, jump or act (a stun) while its run slides on at `WET.slipDecel` with the legs out
   * (clip `slip_wet`), the hind end swinging out; a splash noise of `WET.splash` m and the wet skid foley.
   */
  private slipOnWet(cause: WetSlipCause): void {
    this.slipT = WET.slipTime;
    this.stunT = Math.max(this.stunT, WET.slipTime);
    this.slipVel = [this.vel[0], this.vel[1]];
    this.slipDecel = WET.slipDecel;
    this.slipWet = true;
    this.slips++;
    this.slipSpin = (this.slips % 2 ? 1 : -1) * WET.slipSpin;
    this.animator.clips.play('slip_wet');
    if (!this.foley.muted) this.foley.emit('sfx_rat_slip_wet', this.pos3(), 0.8, 'tile_wet', foleyNow());
    this.ctx?.bus.emit('noise:emit', { kind: 'skid', pos: this.pos3(), radius: WET.splash, surface: 'water', source: 'player' });
    const speed = Math.round(Math.hypot(this.vel[0], this.vel[1]) * 1000) / 1000;
    this.ctx?.bus.emit('player:slip', { pos: this.pos3(), balls: 0, speed, wet: cause });
  }

  /** P4-004: the wet landing slide from a `fall` m landing, along the run (nothing when it is too slow or too low). */
  private startLandSlide(fall: number): void {
    const v = Math.hypot(this.vel[0], this.vel[1]);
    const ls = landSlide(fall, v);
    if (!ls) return;
    this.landSlideT = ls.time;
    this.landSlideA = ls.decel;
    this.landSlideVel = [this.vel[0], this.vel[1]];
    this.recoverT = 0;
  }

  /**
   * P3-007: the rat coughs in gas (the hazard system decides when: the bar is empty in a cloud): a `cough` noise of `radius`
   * m from the mouth (the floor does not change it) and the cough sound. The pip goes through the damage API, not here.
   */
  cough(radius: number): void {
    if (this.knockedOut) return;
    this.noise('cough', radius);
    this.ctx?.bus.emit('sfx:play', { id: 'sfx_rat_cough', pos: this.pos3(), gain: 0.8 });
  }

  /**
   * P2-076: a drop of water (a connector's drip) lands on the rat. On a balance line it hops off to `side` (the P2-061 step
   * off, as if the stick had been held across for 0.5 s); on the floor it flinches (a short stun, no move or jump). Returns
   * what it did.
   */
  splash(side: 1 | -1 = 1): 'off_line' | 'flinch' | 'none' {
    if (this.knockedOut) return 'none';
    if (this.mode === 'balance') {
      this.balanceStep = { ...this.balanceStep, off: side };
      return 'off_line';
    }
    if (this.mode === 'ground') {
      this.stunT = Math.max(this.stunT, SPLASH_STUN);
      return 'flinch';
    }
    return 'none';
  }

  /**
   * P5-005: a moving platform (a floating raft) carried the standing rat this step, after its own step: the feet go to `to`
   * (the deck's move: turned `dyaw` about `pivot`, then moved by `move`), the body turns with the deck, and the planted paws
   * move with it (`RatLocomotion.carry`), so riding reads as standing still on the deck.
   */
  platformCarry(to: Vec3Tuple, pivot: [number, number], dyaw: number, move: Vec3Tuple): void {
    this.controller.setFeet(to[0], to[1], to[2]);
    this.facing += dyaw;
    this.animator.loco.carry({ x: pivot[0], z: pivot[1] }, dyaw, { x: move[0], y: move[1], z: move[2] });
  }

  /**
   * Respawn, checkpoint or teleport: moves the rat and its camera without interpolation, and shows it posed for the new
   * place at once (P2-087): the gait, IK, feet, body adapt, crawl and tail snap (no crossfade from where it was), and
   * feet inside a squeeze gap start the crawl there. `pitch` sets the camera's orbit pitch; the camera is settled.
   */
  place(feet: [number, number, number], yaw: number, pitch?: number): void {
    this.idle.reset();
    this.lip = this.lipCarry = this.perch = null;
    if (this.mode === 'hide') this.leaveHide();
    this.mode = 'ground';
    this.hideRequest = null;
    this.climbing = this.hanging = this.mantle = this.squeezing = this.gnawing = null;
    this.chew = null;
    this.gnawBeat = null;
    this.balancing = null;
    this.balanceStep = { off: 0, end: false, turn: 0 };
    this.balanceLock = 0;
    this.swinging = null;
    this.cordLock = null;
    this.swingPitch = 0;
    this.sliding = null;
    this.slideStep = { end: false, over: 0 };
    this.slideDrop = false;
    this.slideLock = 0;
    this.runOutT = 0;
    this.slidePitch = 0;
    this.swingClipT = 0;
    this.gripNow = null;
    // P3-017: a teleport lets go of the Thread-Line (no reel back) and drops a line in flight.
    this.dropThread();
    this.zipping = null;
    this.threadFire = null;
    this.threadAim = null;
    this.threadBack = null;
    this.pawsNow = null;
    this.mantleClimb = null;
    this.mantleLedge = null;
    this.reachLedge = null;
    this.hangCam = 0;
    this.leanW = 0;
    this.surfaceDriver.reset();
    this.kick = [0, 0];
    this.wallTouch = this.kickLock = null;
    this.chimneyFlight = null;
    this.topLand = null;
    this.topHoldT = 0;
    this.topSettle = null;
    this.kickBufT = 0;
    this.kickCtl = 0;
    this.pushDir = [0, 0];
    this.waterCarry = [0, 0];
    this.gustCarry = [0, 0];
    this.gustNow = null;
    this.gustOverT = 0;
    this.wading = null;
    this.facing = yaw;
    this.rear = newRear();
    cancelCombat(this.combat);
    this.combat.sinceDodge = Infinity;
    lowerShield(this.shield);
    this.shove = null;
    // A squeeze slot is too low to stand in: placed inside one, the rat is crawling through it.
    const inGap = this.ctx ? squeezeAt(this.ctx.squeezeGaps, feet, forwardOf(yaw), this.tuning.scale) : null;
    if (inGap && this.carried?.spec.carry?.bulky !== true) {
      this.mode = 'squeeze';
      this.squeezing = { entry: inGap.entry, p: { s: inGap.s, done: null } };
      this.facing = Math.atan2(inGap.entry.dir[0], inGap.entry.dir[1]);
      feet = squeezePoint(inGap.entry, inGap.s);
    }
    // P2-061: placed on a balance line (within a couple of cm of its top), the rat is balancing on it; every line rests.
    const lines = this.ctx?.balanceLines ?? [];
    resetSway(lines);
    if (this.mode === 'ground' && lines.length > 0) {
      const hit = findBalance(lines, feet, { kind: 'land', vyStep: 0 });
      if (hit && Math.abs(hit.side) <= 0.02 && Math.abs(hit.dy) <= 0.02) {
        this.mode = 'balance';
        this.balancing = newBalance(hit, feet, yaw);
        this.balancing.snap = [0, 0, 0];
        feet = lineTop(hit.line, hit.s);
        this.surface = hit.line.surface;
      }
    }
    // P4-012: placed in water deep enough to float, the rat is swimming, at the float height under the surface.
    this.swimWater = null;
    this.swimOutLedge = null;
    this.swimClock.drownT = 0;
    this.strokePhase = 0;
    const surface = this.mode === 'ground' ? (this.ctx?.waterSurface?.(feet[0], feet[2]) ?? null) : null;
    if (surface !== null && feet[1] < surface) {
      const down = this.physics.raycastWorld({ x: feet[0], y: surface + 0.01, z: feet[2] }, { x: 0, y: -1, z: 0 }, 3);
      const floor = down ? surface + 0.01 - down.toi : null;
      const bed = bedDepth(surface, floor);
      if (floats(bed)) {
        this.mode = 'swim';
        this.swimWater = { surface, floor, bed };
        feet = [feet[0], floatFeetY(surface, floor), feet[2]];
        this.surface = 'water';
      }
    }
    this.controller.setLow(this.mode === 'squeeze');
    this.controller.setFeet(...feet);
    this.cur.set(...feet);
    this.prev.copy(this.cur);
    this.rig.snap(yaw, pitch);
    this.velocity = this.speed3 = this.turnRate = 0;
    this.coyote = COYOTE;
    this.fallSpeed = 0;
    this.vel = [0, 0];
    this.groundAcc = 0;
    this.turnKindNow = 'none';
    this.jumpKind = 'none';
    this.jumpCut = false;
    this.airT = 0;
    this.airJumps = 1;
    this.bufferT = 0;
    this.peakY = feet[1];
    this.supportHist.length = 0;
    this.rollT = this.crouchT = this.stunT = this.flipT = 0;
    this.slipT = 0;
    this.slipVel = [0, 0];
    this.slipWet = false;
    this.wetSlipCool = 0;
    this.landSlideT = 0;
    this.landSlidePending = null;
    this.recoverT = 0;
    this.gatherN = this.gatherK = 0;
    this.heldAtTakeoff = 0;
    this.relPending = -1;
    this.relHeld = -1;
    this.gatherDur = 0;
    this.turnPrev = 'none';
    resetBodyWeight(this.body);
    this.knockedOut = false;
    this.speedFx = 0;
    this.dust.clear();
    this.flatten = this.mode === 'squeeze' ? 1 : 0;
    this.tilt = 0;
    this.tuck = 0;
    this.animator.snap();
    this.settleNext = true;
    this.looks.clear();
    this.glance.reset();
    this.lookBlend.reset();
    this.glancePoint = null;
    // P2-151: the look chooser's clock and the step noise count start again (a respawn is the same whatever came before).
    this.lookClock = 0;
    this.steps.reset();
    this.squashMm = 0;
    // A respawn or teleport starts rested (P2-151: a sprint's leftover stamina carried into the next run).
    const winded = this.stamina.exhausted;
    Object.assign(this.stamina, newStamina(STAMINA.max * this.tuning.staminaMaxMul));
    if (winded) this.ctx?.bus.emit('stamina:exhausted', { exhausted: false });
    this.model.setFade(1);
    // P2-150: the nose stop starts settled at the new place.
    this.tipPeak = 0;
    this.noseBack = this.noseBackPrev = this.noseTarget(feet);
    this.noseRate = 0;
    // P5-096: a teleport ends a wheel turn's drawn spot at once.
    if (this.wheelClip) this.animator.clips.stop('wheel_turn');
    this.wheelClip = false;
    this.wheelSpot = null;
    this.wheelW = this.wheelWPrev = this.wheelGlide = this.wheelDrawn = 0;
    // Pose now, so even a frame drawn before the next step (a paused game, a shot) shows the rat at the new place.
    this.object.rotation.y = this.facing;
    const at = this.sync(1, 1 / 60);
    this.rig.settle(this.cameraInput(at), 40);
  }

  /**
   * Body weight for the movement probe (P2-103), this sim step: shoulder and hips bank and lean (deg), hips drop (mm), the
   * landing recovery left (s), the last landing's squash depth (mm) and whether a jump gather is under way.
   */
  bodyProbe(): { bank: number; bankH: number; lean: number; drop: number; recover: number; squash: number; gather: boolean } {
    const d = 180 / Math.PI;
    const b = this.body;
    return { bank: b.bankS * d, bankH: b.bankH * d, lean: b.lean * d, drop: b.drop * 1000, recover: this.recoverT, squash: this.squashMm, gather: this.gatherN > 0 };
  }

  /** The ground turn under way (P2-102): none, a skid-turn, a pivot or a turn in place (probe and tests). */
  get turnKind(): TurnKind {
    return this.turnKindNow;
  }

  snapshot(): PlayerSnapshot {
    const f = this.controller.feetPosition();
    return {
      pos: f,
      yaw: this.facing,
      // On a balance line the rat stands on it (the body is driven, so the controller does not report it).
      grounded: this.controller.grounded || this.mode === 'balance' || this.mode === 'slide',
      ratState: this.animator.state,
      mode: this.mode,
      threadReach: this.threadAim !== null || this.threadFire !== null,
      currentFlow: this.mode === 'swim' && inCurrent(this.wading) ? ([this.wading?.flow[0] ?? 0, this.wading?.flow[1] ?? 0] as [number, number]) : null,
      stamina: this.stamina.value,
      staminaMax: STAMINA.max * this.tuning.staminaMaxMul,
      exhausted: this.stamina.exhausted || !canSprint(this.stamina),
      holdingBreath: this.breathHold && !this.knockedOut,
      carrying: this.carried?.spec.id ?? null,
      carryingItem: this.carried?.spec.carry?.itemId ?? null,
      carryingBulky: this.carried?.spec.carry?.bulky === true,
      // P4-012: nothing is let go in the water, so the HUD shows no Drop prompt there.
      canDrop: this.canDrop() && this.mode !== 'swim',
      squeakCooldown: this.squeakCooldown,
      focus: this.focusId,
      hold: this.holdShown ? { id: this.holdShown.id, k: Math.round(this.holdShown.k * 1000) / 1000 } : null,
      speed: this.velocity,
      sneaking: this.sneaking,
      sprinting: this.sprinting,
      scale: this.tuning.scale,
      hidden: this.mode === 'hide',
      hideSpot: this.hiding?.spot.id ?? null,
      reared: this.rear.up,
      speedFx: Math.round(this.speedFx * 1000) / 1000,
      lastLanding: this.lastLanding ? { ...this.lastLanding } : null,
      stun: Math.round(this.stunT * 1000) / 1000,
      slip: Math.round(this.slipT * 1000) / 1000,
      wet: this.onWet,
      landSlide: Math.round(this.landSlideT * 1000) / 1000,
      gnawMeter: this.gnawMeter(),
      gnawRing: this.gnawRing(),
      chewing: (this.mode === 'gnaw' && this.gnawing?.delicate !== true) || this.goalRingOffT > 0,
      knockedOut: this.knockedOut,
      airJumps: this.airJumps,
      wallTouch: this.mode === 'air' && kickable(this.wallTouch, this.kickLock) && this.wallTouch ? Math.round(this.wallTouch.age * 1000) / 1000 : null,
      chimney: this.chimneyFlight !== null,
      flipping: this.flipT > 0,
      landClip: LAND_CLIPS.find((c) => this.animator.clips.isPlaying(c)) ?? null,
      wading: this.wading?.zone.id ?? null,
      waterDepth: Math.round((this.wading?.depth ?? 0) * 1000) / 1000,
      waterCarry: [Math.round(this.waterCarry[0] * 1000) / 1000, Math.round(this.waterCarry[1] * 1000) / 1000],
      gust: this.gustNow?.zone ?? null,
      gustCarry: [Math.round(this.gustCarry[0] * 1000) / 1000, Math.round(this.gustCarry[1] * 1000) / 1000],
      swim:
        this.mode === 'swim' && this.swimWater
          ? { surface: Math.round(this.swimWater.surface * 1000) / 1000, bed: Math.round(this.swimWater.bed * 1000) / 1000, tired: this.stamina.exhausted, stroke: Math.round(this.strokePhase * 1000) / 1000 }
          : null,
    };
  }

  /**
   * Mission hook (P2-021, `RegionRuntime.carryProp`): puts a prop already picked up from the prop world in the mouth (it
   * emits `item:pickup` like a real pickup), or empties the mouth (null) without a drop.
   */
  holdInMouth(prop: Prop | null): string | null {
    return this.debugCarry(prop);
  }

  /** Id of the prop in the mouth, or null (cheap: the travel gate asks every step). */
  carriedId(): string | null {
    return this.carried?.spec.id ?? null;
  }

  /** Debug (`region('playerCarry')`): puts a picked up prop in the mouth, or empties the mouth (null) without a drop. */
  debugCarry(prop: Prop | null): string | null {
    if (prop) this.carry(prop);
    else if (this.carried) {
      this.model.sockets.mouth.remove(this.carried.spec.mesh);
      this.carried = null;
    }
    return this.carried?.spec.id ?? null;
  }

  /** Summed pitch of the spine bones in the pose drawn last frame (deg, + flexed: the bunch before a jump and on landing). */
  spineFlexDeg(): number {
    const ri = this.model.rigInfo;
    let sum = 0;
    for (const i of ri.spine) sum += this.animator.out.e[i * 3] as number;
    return Math.round((sum * 180) / Math.PI * 10) / 10;
  }

  /** P4-004: the two bar meter of the delicate gnawable being gnawed or in reach, or null. */
  private gnawMeter(): { id: string; progress: number; tear: number; torn: boolean } | null {
    const g = this.mode === 'gnaw' ? this.gnawing : this.gnawSeen;
    if (!g?.delicate) return null;
    const p = this.gnawProgress.get(g.id);
    const r = (x: number): number => Math.round(x * 1000) / 1000;
    return { id: g.id, progress: r(p?.amount ?? 0), tear: r(p?.tear ?? 0), torn: p?.torn ?? false };
  }

  /** P6-051: the ring on the prompt's key: the plain gnawable in reach or in the teeth (progress kept after letting go), or null. */
  private gnawRing(): { id: string; progress: number; stage: number; word: string; held: boolean } | null {
    if (this.gnawBeat) return null;
    const held = this.mode === 'gnaw';
    const g = held ? this.gnawing : this.gnawSeen;
    if (!g || g.delicate) return null;
    const amount = this.gnawProgress.get(g.id)?.amount ?? 0;
    const stage = gnawStage(amount);
    return { id: g.id, progress: Math.round(amount * 1000) / 1000, stage, word: gnawWord(gnawSetOf(g.kind), stage), held };
  }

  /** P6-051: `region('gnaw')`: the drawn mouth, the clips on the body, the chew under way and the release beat. */
  gnawInfo(): { mouth: Vec3Tuple; clips: string[]; set: string | null; clip: string | null; drawn: number; beat: number | null } {
    const m = this.model.socketWorld('mouth', new THREE.Vector3());
    return { mouth: [m.x, m.y, m.z], clips: this.animator.clips.info().map((l) => l.name), set: this.chew?.set.id ?? null, clip: this.chew?.clip ?? null, drawn: this.wheelDrawn, beat: this.gnawBeat?.left ?? null };
  }

  /** P6-029: sets a gnawable's progress (0 to 1, 1 is done): a restart gives back or takes away what the teeth did. */
  setGnawAmount(id: string, k: number): void {
    const p = this.gnawProgress.get(id) ?? newGnaw();
    p.amount = Math.max(0, Math.min(1, k));
    // P6-031: the noise pulse's clock starts over too: a fight replayed in one page had its first pulse on another step (shiro_replay).
    p.sincePulse = newGnaw().sincePulse;
    p.done = p.amount >= 1;
    p.stage = p.done ? 3 : gnawStage(p.amount);
    this.gnawProgress.set(id, p);
  }

  /** Gnaw progress per gnawable id (0 to 1), for debug and the HUD. */
  gnawAmounts(): Record<string, number> {
    const o: Record<string, number> = {};
    for (const [id, p] of this.gnawProgress) o[id] = p.amount;
    return o;
  }

  /**
   * `keepModel` leaves the rat's model (its materials and so its shader programs) for the caller to dispose later (P2-076),
   * and returns the floor arc's materials kept the same way (P5-069); without it everything goes now and it returns null.
   */
  dispose(o: { keepModel?: boolean } = {}): { dispose(): void } | null {
    // P3-017: a rat taken away mid zip stops the whirr loop (the region's cords go with the region).
    if (this.threadHold?.kind === 'zip') this.sfx('sfx_thread_line_whirr', 'stop');
    this.threadHold = null;
    this.unlisten?.();
    this.unlisten = null;
    this.physics.removeRat(this.controller);
    // P5-012: the cap and the floor arc are the player's (taken off a kept model too).
    const shieldGear = this.shieldGear.retire();
    // P5-016: the magnet charm off the kept model; its warm up charm is held the same way. An item in flight goes with the region.
    const magnetGear = this.magnetGear.retire();
    this.pulling?.prop.spec.mesh.removeFromParent();
    this.pulling = null;
    const gear = { dispose: (): void => (shieldGear.dispose(), magnetGear.dispose()) };
    if (!o.keepModel) {
      this.model.dispose();
      gear.dispose();
    }
    this.dust.dispose();
    this.object.removeFromParent();
    return o.keepModel ? gear : null;
  }

  /** P5-069: meshes a program warm up compiles on their own (hidden until used, so `renderer.compile` skips them in place). */
  get warmParts(): readonly THREE.Object3D[] {
    // P5-016: the magnet charm's warm up mesh too (the charm shows only once the magnet is in the slot).
    return [...this.shieldGear.parts, ...this.magnetGear.parts];
  }
}
