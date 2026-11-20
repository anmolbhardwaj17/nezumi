import * as THREE from 'three';
import { LOUD_SPEAKER_RANGE } from '../../narrative/speakers';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { KinematicBody, PhysicsWorld } from '../../physics/world';
import { LANE_HALF_WIDTH, LaneNav, type GuardNav } from '../../world/nav/laneNav';
import { SkinnedOccluder, type ActorOccluder } from '../../render/actorOccluders';
import { HumanActor } from '../human/actor';
import { HUMAN_VARIANTS } from '../human/params';
import type { HumanMotion } from '../human/animator';
import { idleAllowedInAi, type IdleContext } from '../human/idleLayer';
import { hashSeed } from '../../core/rng';
import { FLASHLIGHT_HOLD, FLASHLIGHT_PITCH, Flashlight, WORN_LAMP, handMount } from '../human/flashlight';
import { HoseJet, hoseNozzleLocal, hoseStream, type HoseStream } from '../human/hoseJet';
import type { LightSource } from '../../systems/light';
import type { GasCloudSpec } from '../../systems/hazards';
import { disposeBaitBox, makeBaitBox } from './baitBox';
import { BAIT_WORK, SPRAY_AT_RAT, WorkClock, sprayAtRatCloud, wantsSpray, type WorkEvent } from './humanWork';
import { SWEEP } from '../human/gait';

/** P4-014: one stroke of the sweep (half a cycle of `SWEEP.rate`), s. */
const SWEEP_STROKE = 0.5 / SWEEP.rate;
import type { Beam } from './beam';
import { BikeRider } from './bikeRider';
import type { BikeEvent, BikePhase } from './bikeRide';
import type { CarrierHost } from './carrierLights';
import { Brain, bearing, type AiState, type BrainCommand, type RoutePoint } from './brain';
import { AIM_OFFSET, Attack, COMBAT, crewFootCatch, type AttackPhase } from './combat';
import { ConeView } from './coneView';
import { DetectionMeter } from './detection';
import { FOLLOW, PathFollower, turnToward, wrapAngle, type Locomotion } from './follow';
import { cappedGain, DISTRACTION_GAIN, guardGain, hear, stimulusFromNoise, type MaskingZone } from './hearing';
import { hypot2 } from './math';
import { GLANCE, GlanceClock, countingSenses, glanceSeed, type GlanceNow } from './glance';
import { humanBand, LookUp } from './lookUp';
import { SCAN, WatchScan, scanCues, watchScanDebug, type ScanPhase } from './watchScan';
import { LookWash } from './lookWash';
import { BUMP, facesPoint, perceive, sighted, walkedInto, type Perception } from './perception';
import { chooseSearchSpots, type SearchCandidate } from './search';
import { StompShadow } from './stompShadow';
import type { ActorSpawn, ResolvedSpawn } from './spawn';
import { ARCHETYPE_PACE, ARCHETYPES, LOOK_UP, NOTICE_FLOOR, SEARCH_REVEAL_RADIUS, SEARCH_SPOT_RADIUS, THRESHOLDS, type ArchetypeTuning, type Movement } from './tuning';
import type { SfxId } from '../../assets/ids.generated';
import { SLEEPER, SleeperBrain, sleeperSenses, type SleeperEvent, type SleeperPhase } from './sleeper';
import { noiseDistance, noiseMasking } from './hearing';
import { TailWalk, nextAware } from './tailWalk';
import { THROW, senseOpen } from '../../systems/throwables';

/**
 * P2-164: what a guard draws (his body, the sight cone, the stomp shadow), apart from his brain and body in the physics world,
 * so it can be built and its shader programs compiled before his region is shown: a mission that spawns him the moment
 * the region loads (the M02 cook) used to build him (about 27 ms) and compile his 8 programs (about 50 ms, many times
 * that on a busy GPU) in the first frame after a connector's hand over, on the black.
 */
export interface GuardLook {
  /** `guardLookKey` of the spawn it was built for: a guard takes it only when his own key matches. */
  readonly key: string;
  readonly actor: HumanActor;
  readonly cone: ConeView;
  readonly shadow: StompShadow;
  dispose(): void;
}

type LookSpec = Pick<ResolvedSpawn, 'id' | 'archetype'> & { overrides?: ResolvedSpawn['overrides']; bareHands?: boolean; carry?: 'basket' };

/** What a guard's look depends on: his id (the gait's time offset), the body (P2-034: with or without what he holds) and the senses (the cone's reach). */
export function guardLookKey(spec: LookSpec): string {
  return `${spec.id}|${spec.archetype}|${JSON.stringify(spec.overrides ?? {})}${spec.bareHands ? '|bare' : ''}${spec.carry ? `|${spec.carry}` : ''}`;
}

/** Builds the drawn parts of a guard for `spec` (the same objects his constructor would make). */
export function buildGuardLook(spec: LookSpec, bus: EventBus<GameEvents>): GuardLook {
  const variant = HUMAN_VARIANTS[spec.archetype];
  const { walkSpeed: _walk, ...senses } = spec.overrides ?? {};
  const actor = new HumanActor(spec.archetype, bus, spec.id.length * 1.7, { ...(spec.bareHands ? { bareHands: true } : {}), ...(spec.carry ? { carry: spec.carry } : {}) });
  actor.object.name = `guard:${spec.id}`;
  // P4-074: the dialogue speaker this human draws (his lines are spoken as his archetype: `mori`, `priest`, `dogcatcher`).
  actor.object.userData['speaker'] = spec.archetype;
  actor.object.userData['speakerRange'] = LOUD_SPEAKER_RANGE;
  const cone = new ConeView({ ...ARCHETYPES[variant.archetype], ...senses });
  const shadow = new StompShadow();
  actor.object.add(shadow.object);
  return {
    key: guardLookKey(spec),
    actor,
    cone,
    shadow,
    dispose: () => {
      shadow.dispose();
      cone.dispose();
      cone.object.removeFromParent();
      actor.object.removeFromParent();
      actor.dispose();
    },
  };
}

/** The rat as a guard's eyes see it this step. */
export interface PlayerView {
  /** Feet position. */
  pos: Vec3Tuple;
  movement: Movement;
  /** Rat size relative to Haru (1). */
  scale: number;
  /** In a hide spot: only found by a guard that searches that very spot. */
  hidden: boolean;
  /** Reared up on the hind legs (seen 1.3x as easily). */
  reared?: boolean;
}

/** What a guard needs from the world each step (the region runtime supplies it). */
export interface GuardEnv {
  /** The rat, or null when the region has no player. */
  player(): PlayerView | null;
  /** Light level at the rat, 0..1 (the player's 10 Hz sample, raw, no gem step). */
  light(): number;
  /** True when a world collider lies between two points (eye to rat ray). */
  occluded(from: Vec3Tuple, to: Vec3Tuple): boolean;
  /** P3-007: the sight factor along a ray (smoke cover: 0.25 through grill smoke, else 1). None: no smoke. */
  smoke?(from: Vec3Tuple, to: Vec3Tuple): number;
  /** Ambient noise that masks what guards hear. */
  masking(): readonly MaskingZone[];
  /** Hide spots and room corners a guard checks after losing the rat (positions at feet height). */
  searchSpots?(): readonly SearchCandidate[];
  /** P2-020: registers a carried light (flashlight, headlight) with the region's stealth light sampler; returns the remover. */
  addLight?(src: LightSource): () => void;
  /**
   * P2-029: the escort (Kobu) following the rat, a second target the eyes see like the rat, with its own light level. A
   * guard that goes alert while it is in sight emits `mission:event` `escort_spotted`; the chase and the attack go after
   * whichever of the two the meter last filled from.
   */
  escort?(): EscortTarget | null;
  /**
   * P3-016: more escort targets (the pups of a group escort), seen the same way; the strongest sight among them all counts.
   * A target with `taken` is carried off when caught (`escort:grabbed`, a pup lost), never a caught player.
   */
  escorts?(): readonly EscortTarget[];
  /**
   * P4-011: things he only walks over to look at when he sees them (young Shiro, the kitten): seen like the rat with their
   * own light, but they never fill his meter. Seeing one for `CURIOUS.notice` (sight rate times seconds) sends a calm or
   * wary guard on a look chore to it (`ai:curious`); a chase or a search is not interrupted.
   */
  curios?(): readonly EscortTarget[];
  /**
   * P3-012: a gas cloud from his sprayer (the exterminator's puff over a bait box or at a rat he sees; `RegionRuntime.spawnGas`).
   * Returns the cloud's id, or null when the region has no hazards. None: he sprays nothing.
   */
  spawnGas?(spec: GasCloudSpec): string | null;
}

/** P4-011: a curious sight (`GuardEnv.curios`): how much seeing counts, where he stands to look and for how long. */
export const CURIOUS = {
  /** Sight rate (per s) times seconds in sight before he goes to look. */
  notice: 0.2,
  /** He stops this far (m) short of it, facing it, and looks for `seconds`. */
  standOff: 0.55,
  seconds: 3,
  /** The same target again only after this long (s). */
  again: 8,
} as const;

/** P2-029 / P3-016: an escort as a guard's eyes see it (`EscortView`). */
export type EscortTarget = PlayerView & { id: string; light: number; taken?: boolean; ally?: boolean };

/** Read only snapshot of a guard for the debug API and the autopilot (`region('aiState')`). */
/**
 * P5-074: why a man counting money has his head up now (null while he counts with his eyes on the cash): his own glance on
 * the schedule, a noise he heard (a look up at a noise from above, or one that stirred him off the cash), or he saw the rat.
 */
export type CountWhy = 'glance' | 'heard' | 'seen' | null;

export interface GuardInfo {
  id: string;
  archetype: string;
  pos: Vec3Tuple;
  /** Where the eyes point (body yaw plus the head sweep); 0 faces +z. */
  yaw: number;
  bodyYaw: number;
  state: AiState;
  /** Detection meter 0..1. */
  meter: number;
  lastKnown: Vec3Tuple | null;
  /** Where he is walking to, or null. */
  goal: Vec3Tuple | null;
  /** The rat is in his central or peripheral cone, in range and in line of sight right now (`zone` says which). */
  sees: boolean;
  zone: Perception['zone'];
  /** Why he does not see the rat when he does not (out_of_range, out_of_cone, hidden, blocked; P4-007 peppered: blind from pepper). */
  blind: Perception['reason'] | 'peppered';
  /** P3-007: the meter fill per second his eyes give for the rat this step (`perceive`, before the detection_rate buff; through smoke x0.25). */
  rate: number;
  cone: { half: number; range: number; periphHalf: number; periphRange: number };
  /** Seconds in the current state. */
  stateTime: number;
  /** Simulated seconds since the guard spawned (the clock scripts time reactions with). */
  age: number;
  /** What the legs do: walk, turn (stepping on the spot) or idle, and the signed turn rate (rad/s). */
  legs: Locomotion;
  turn: number;
  /** P2-065: he is looking up at a noise from above (seconds of the hold left, the point), his head pitch (deg, + up, the
   * head bone's forward as drawn) and the gaze band he sees in now (degrees below and above horizontal). */
  lookUp: { left: number; at: Vec3Tuple | null };
  headPitch: number;
  band: { down: number; up: number };
  /** Stomp or grab in progress (`none`, `windup`, `recover`, `grab`), seconds into it, and where the foot comes down. */
  attack: AttackPhase;
  attackT: number;
  stompSpot: Vec3Tuple | null;
  /** The rat was caught (the mission fails). */
  caught: boolean;
  /** The spot being searched, and the spots chosen when the search started. */
  searchAt: Vec3Tuple | null;
  searchSpots: Vec3Tuple[];
  /** P3-009: the spill chore he is on (its middle, the spot he sweeps from, sweeping now), or null. */
  chore?: { at: Vec3Tuple; spot: Vec3Tuple; sweeping: boolean; idle: string | null } | null;
  /** P2-020: the rat is inside his own beam now (flashlight or headlight; 0 outside, up to 1 in its core). */
  beam: number;
  /** P2-020: his flashlight (lens, direction, on), or null. */
  flashlight: { on: boolean; pos: Vec3Tuple; dir: Vec3Tuple; calls: number } | null;
  /** P2-025: a sweeper's hose stream on the floor this step (where the jet lands, where the water runs to), or none. */
  hose?: HoseStream | null;
  /** P2-020: a bicycle patrol's ride (phase, lap slot, metres along the lane and its length, speed, next lap start). */
  bike: { phase: BikePhase; lap: number; s: number; length: number; speed: number; nextStart: number } | null;
  /** Off stage (a bicycle patrol between laps): not drawn, sees and hears nothing, no HUD eye. */
  away: boolean;
  /** P2-034: sitting on his seat now (`Guard.sit`): calm at home on the stool. */
  seated?: boolean;
  /** P3-011: an ambient walker (the pachinko customer): perceives nothing, no HUD eye, no cone. */
  ambient?: boolean;
  /**
   * P3-011: counting money on his seat (the bagman): looking up now (a glance, or at a noise from above), the head lift 0..1,
   * the glance window (index, start, end on his age clock) running or next, and whether the counting senses apply now.
   */
  counting?: { up: boolean; lift: number; window: number; start: number; end: number; eyesDown: boolean; why: CountWhy; left: number } | null;
  /**
   * P7-294: how his scan reads (a counting man only, `watchScan.ts`): the phase (`beat` the stir before his glance, `look`), the
   * eased beat and sweep (rad, drawn on the pose and taken back out of `yaw`), the look cone's strength and whether it is drawn.
   */
  scan?: { phase: ScanPhase; beat: number; sweep: number; tall: number; t: number; wash: { drawn: boolean; strength: number; heat: number; yaw: number } | null } | null;
  /** P2-029: what he makes of the escort now (null without one), and which target the meter last filled from. */
  escort?: { sees: boolean; zone: Perception['zone']; blind: Perception['reason']; rate: number } | null;
  focus?: 'player' | 'escort';
  /**
   * P3-012: the job he is doing at his route point (`humanWork.ts`: laying bait, checking a lamp), its clock and pose, and
   * whether the bait box is in his hand; and his spray at a rat (seconds into it, seconds since the last one). Null when none.
   */
  work?: { kind: string; t: number; pose: string; holding: boolean } | null;
  spray?: { t: number; since: number } | null;
  /**
   * P4-015: a sleeper (`sleeper.ts`): asleep, stirred or awake (looking round), the wake meter, snoring, the seconds of the look
   * left, whether he shouted this time.
   */
  sleep?: { phase: SleeperPhase; wake: number; snoring: boolean; look: number; shouted: boolean };
  /**
   * P4-013: a tailed man (`HumanSpawn.tail`): his look-back phase (walk, tell, look), the look coming up and the seconds to it,
   * the route point he walks to, whether he reached the last one, and how aware of the rat he is.
   */
  tail?: { phase: 'walk' | 'tell' | 'look'; look: number; untilLook: number; next: number; ended: boolean; aware: string; headTurn: number };
  /** P4-007: seconds of pepper blindness left (perception off; `blind` reads `peppered` meanwhile), 0 when he sees. */
  peppered?: number;
  /**
   * P4-039: the meter he gained during his current (or last) pepper blind spell, split by sense (`PEPPER_SENSES`): `heard`
   * from noises (hearing stays on), `seen` from anything else (sight, the close senses). `seen` must stay 0.
   */
  pepperGain?: { heard: number; seen: number };
}

const BODY_RADIUS = 0.22;

/** P6-013: the breath sound's gain at `dist` m from the rat: full within 2 m, down to 0.3 at the edge of `heard`. */
export const breathGain = (dist: number, heard: number): number => (dist <= 2 ? 1 : 1 - 0.7 * Math.min(1, (dist - 2) / Math.max(0.01, heard - 2)));
/** P4-007: the whole sneeze clip (both sneezes and the recovery, s), after which it stops playing. */
const SNEEZE_SPAN = THROW.sneeze.again + THROW.sneeze.windup + THROW.sneeze.snap + THROW.sneeze.recover + 0.05;

/**
 * P3-009 (GAME.md "Chapter 2 systems", steel balls): staff who hear or see a spill of steel balls go and sweep it up,
 * whatever masks the noise: `seconds` of sweeping from a spot `standOff` from the spill's middle on his side, turned
 * `broomYaw` right of it so the broom (left hand, ahead of his left foot) works on the spill.
 */
export const SPILL_SWEEP = { seconds: 8, standOff: 0.75, broomYaw: 0.45 } as const;

/**
 * P2-033: a staged act a mission plays on a guard (M09's wrapper cutscene: Mori bends to the floor, picks something up and
 * studies it). While an act runs the guard stands where he is: no perception, no brain, no path; the meter cools. `state`
 * and `amount`/`target` drive the body like any motion (`HumanMotion`, `reach` bends to a floor point ahead, `peer` crouches),
 * `yaw` turns him on the spot. `hold` puts an object in a hand (null takes it back out; missing keeps what he holds).
 * `act(null)` ends it and he goes on with what his brain was doing.
 */
export interface GuardAct {
  /** P3-012: also the work poses `spray` (a sprayer's wand at the floor), `kneel` (`target` is the left hand's floor point) and `lamp` (looking up). */
  state: 'idle' | 'look' | 'reach' | 'peer' | 'spray' | 'kneel' | 'lamp' | 'cradle';
  amount?: number;
  target?: { z: number; y: number };
  yaw?: number;
  hold?: { side: 'L' | 'R'; object: THREE.Object3D; pos?: Vec3Tuple; rot?: Vec3Tuple } | null;
}

/**
 * P2-034: a seat a guard sits on while he is calm at home (M10's night cook drinking at the counter). Unlike an act he
 * keeps his senses and his brain: whatever makes him suspicious gets him up and his brain takes over (he walks off the
 * stool to look); calm and back home (within `SEAT.reach` of `pos`) he sits down again. `pos` is the stool (his root goes
 * under his hips there), `yaw` where he faces on it (a mission turns him on the stool by setting a new yaw: he swivels at
 * `turnRate`), `seat` and `counter` the heights of the stool top and the counter, `footZ`/`handZ` the sit pose's reach
 * (`solveSit`). His eyes are lower while he sits (`SEAT.eye` over the seat).
 */
export interface GuardSeat {
  pos: Vec3Tuple;
  yaw: number;
  seat: number;
  counter: number;
  footZ?: number;
  handZ?: number;
  /** Swivel rate on the stool (rad/s), default `SEAT.turnRate`. */
  turnRate?: number;
  /**
   * P3-011: he counts money while he sits (the bagman): eyes on the cash with the counting senses (`glance.ts`), a glance up
   * on a seeded schedule (his id) with his full seated senses, bus `ai:glance` at each change.
   */
  count?: boolean;
}

/** P2-034 seat rules: how close to the stool he sits down, how fast he slides onto it and swivels, eye height over the seat. */
export const SEAT = { reach: 0.3, settle: 6, turnRate: 1.5, eye: 0.74, hands: 4 } as const;
/**
 * P2-030: when an alert counts as the escort spotted: the meter filled from him (the focus), or he was seen clearly beside
 * the rat (his own sight rate at least `rate` per second: Kobu in a lamp pool 1.5 m in front of the cook reads about 0.19).
 * A glimpse at the edge of the cone or in the dark (under 0.1) is not. A clear sight in the last `memory` seconds counts
 * (the alert comes when the meter tops out, a moment after his best look at the pup).
 */
export const ESCORT_SEEN = { rate: 0.15, memory: 1.5 } as const;
/** P6-047: seconds after giving up a rat out of his reach (`HumanSpawn.reachGiveUp`) in which his eyes add nothing to the meter. */
export const REACH_SHRUG = 8;

const escortSight = (p: Perception): NonNullable<GuardInfo['escort']> => {
  const sees = sighted(p) && p.rate >= NOTICE_FLOOR;
  return { sees, zone: sees ? p.zone : 'none', blind: p.reason, rate: Number(p.rate.toFixed(4)) };
};
/** Mori's baked torch points this far down in his hold (items.ts, d = (0, -0.28, 0.96)). */
const BAKED_TORCH_PITCH = Math.atan2(0.28, 0.96);
const r3 = (v: readonly number[]): Vec3Tuple => [Number((v[0] ?? 0).toFixed(3)), Number((v[1] ?? 0).toFixed(3)), Number((v[2] ?? 0).toFixed(3))];
const smoothK = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/**
 * One AI human in the world: the actor kit body, a kinematic collider in the `ai` group, a brain (pure state machine),
 * a detection meter fed by perception (cone, light, movement, occlusion) and by hearing (noises), and navmesh path
 * following. `step` runs in the fixed step before `physics.step`; `sync` interpolates the visual for a render frame.
 */
export class Guard {
  /** P2B-031: the spawn data he was made from (the AI trace records it). */
  sourceSpec: ActorSpawn | null = null;
  readonly actor: HumanActor;
  readonly brain: Brain;
  readonly meter: DetectionMeter;
  readonly tuning: ArchetypeTuning;
  readonly walkSpeed: number;
  private readonly body: KinematicBody | null;
  private readonly follower = new PathFollower();
  pos: Vec3Tuple;
  yaw: number;
  private prev: Vec3Tuple;
  private arrived = true;
  private age = 0;
  /** P7-320: age (s) from which another walk into the rat counts (`BUMP.again`). */
  private bumpAgain = 0;
  private serial = -1;
  private heard = false;
  /** P5-054: the floor of the last noise he heard (`noise:emit` surface), for the caught toast's "Too loud on tile". */
  private heardSurface: string | null = null;
  /**
   * P5-054: what took his meter to alert the last time it got there: a sight (seen, found by a search, staged) or a noise
   * (with the floor it came off). Read by the caught flow's toast (`RegionRuntime.captor`). Null until he was alert once.
   */
  alertCause: { via: 'sight' | 'noise'; surface: string | null } | null = null;
  private perception: Perception | null = null;
  /** P2-029: what the eyes made of the escort this step (null without one), and which target the meter last filled from. */
  private escortPerception: Perception | null = null;
  private focus: 'player' | 'escort' = 'player';
  /** P3-016: the id of the escort target the meter last filled from (with several, the one he goes after). */
  private focusEscort: string | null = null;
  /** P2-030: guard age (s) when he last saw the escort clearly (`ESCORT_SEEN.rate`). */
  private escortClearAt = -Infinity;
  /** P5-023: the id of the escort seen clearly then (the `escort_spotted` names it). */
  private escortClearId: string | null = null;
  /** P4-011: how much he has seen of each curious target, and when he last went to look at it (guard age). */
  private readonly curioSeen = new Map<string, number>();
  private readonly curioAt = new Map<string, number>();
  private mode: Locomotion = 'idle';
  private turn = 0;
  readonly attack = new Attack();
  /** P2-065: guards look up at a noise from 1 m or more above their feet (P6-013: the tuning's `lookUpRise` when it has one). */
  readonly lookUp: LookUp;
  private readonly shadow: StompShadow;
  /** The pale wedge on the floor where he is looking (added to the scene by the guard system). */
  readonly cone: ConeView;
  private caught = false;
  private caughtHow: 'stomp' | 'grab' | null = null;
  /** P6-047: last step he stood alert as close as he could get to a rat he saw out of his reach (`BrainSense.outOfReach`). */
  private reachBlocked = false;
  /** P6-047: seconds left in which his eyes give the meter nothing, after he gave up a rat out of reach (`REACH_SHRUG`). */
  private shrugT = 0;
  private caughtT = 0;
  private lastSpots: Vec3Tuple[] = [];
  /** He has been alert since he was last calm (patrol, idle or return): a search that ends in alert again is then a re-spot, not a detection. */
  private chased = false;
  /** Called when this guard goes alert (not when it re-spots the rat after a search): the system calls the others. */
  onAlert: ((g: Guard, at: Vec3Tuple) => void) | null = null;
  private readonly offBus: () => void;
  private readonly tmp = new THREE.Vector3();
  /** P2-020: the flashlight in his right hand (a pooled carrier light), its light and the sampler registration. */
  readonly torch: Flashlight | null = null;
  private readonly torchLight: THREE.SpotLight | null = null;
  private readonly torchOff: (() => void) | null = null;
  /** P2-025: a sweeper's hose: the drawn jet (added to the scene by the guard system), the nozzle in the hand socket, the stream. */
  readonly hose: HoseJet | null = null;
  private readonly nozzle: { pos: THREE.Vector3; dir: THREE.Vector3 } | null = null;
  private stream: HoseStream | null = null;
  /** P2-020: a bicycle patrol's bike, and the senses he has while riding (`officer_bike`). */
  readonly bike: BikeRider | null = null;
  private readonly rideTuning: ArchetypeTuning | null = null;
  /** What the guard system puts in the scene: the body, or a holder with the body and the bike. */
  readonly object: THREE.Object3D;
  /** Where he steps off and back on (beside the bike), while the bike is parked. */
  private side: { pos: Vec3Tuple; yaw: number } | null = null;
  /** P3-011: an ambient walker (`HumanSpawn.ambient`): walks and sits, perceives nothing. P6-038: also true for a `crew` man. */
  readonly ambient: boolean;
  /** P6-038: a cleanup crew man (`HumanSpawn.crew`): senses run, the brain never sees a meter over calm, he catches only a rat at his feet. */
  readonly crew: boolean;
  /** P4-015: a sleeper (`HumanSpawn.sleep`): his wake meter and look round, his senses sitting up, the snore sound's clock. */
  readonly sleeper: SleeperBrain | null = null;
  private readonly sleepSenses: ArchetypeTuning | null = null;
  private snoreT = 0;
  /** P6-013: his gear's breath sound (`HumanVariant.breath`) and its clock (s since the last one). */
  private readonly breath: { sfx: SfxId; every: number; heard: number } | null;
  private breathT = 0;
  /** P4-015: the snore masking at a noise source (the system's sleepers), and the shout's call (the system sends the attendant). */
  snoreAt: ((at: Vec3Tuple) => number) | null = null;
  onShout: ((g: Guard, at: Vec3Tuple) => string | null) | null = null;
  /** P4-015: the bark archetype (Mori at the bath barks as `mori`). */
  private readonly barkArch: string;
  /** P5-019: what `ai:state` carries for the barks (the archetype, and the bank's chapter when the spawn names one). */
  private readonly barkTag: { archetype: string; barkChapter?: number };
  /** P4-013: a man Haru tails (`HumanSpawn.tail`): his one way walk, the look-back schedule and his awareness. */
  readonly tailWalk: TailWalk | null = null;
  /** P4-007: seconds of pepper blindness left, and seconds since the sneeze began (-1: none playing). */
  private blindT = 0;
  private sneezeT = -1;
  /** P4-039: the meter gained in the current or last blind spell, by sense (`GuardInfo.pepperGain`). */
  private pepperGain = { heard: 0, seen: 0 };

  constructor(
    readonly spec: ResolvedSpawn,
    private readonly bus: EventBus<GameEvents>,
    private readonly physics: PhysicsWorld | null,
    private readonly nav: GuardNav | null,
    private readonly carriers: CarrierHost | null = null,
    /** P2-164: his body, cone and stomp shadow built ahead (`buildGuardLook`, a connector trip's background compile). */
    look: GuardLook | null = null,
  ) {
    const variant = HUMAN_VARIANTS[spec.archetype];
    const { walkSpeed, ...senses } = spec.overrides;
    this.tuning = { ...ARCHETYPES[variant.archetype], ...senses };
    this.lookUp = new LookUp(this.tuning.lookUpRise ?? LOOK_UP.minRise);
    // P6-013: a gear sound on his age clock (the hazmat filter breath), its phase seeded by his id.
    this.breath = variant.breath ?? null;
    if (this.breath) this.breathT = ((hashSeed(`breath:${spec.id}`) % 1000) / 1000) * this.breath.every;
    const pace = ARCHETYPE_PACE[variant.archetype];
    this.walkSpeed = walkSpeed ?? pace?.walkSpeed ?? FOLLOW.walkSpeed;
    const parts = look && look.key === guardLookKey(spec) ? look : buildGuardLook(spec, bus);
    if (parts !== look) look?.dispose();
    this.actor = parts.actor;
    // P2B-031: his own idle rhythm (arms only: never read by perception).
    this.actor.anim.idleSeed = hashSeed(`idle:${spec.id}`);
    this.object = this.actor.object;
    this.shadow = parts.shadow;
    // P3-012: a lamp worn on the body (the exterminator's chest torch, the maintenance worker's headlamp): the body draws the
    // housing and the cone, he gets the light on the lamp's bone at its lens.
    const worn = spec.flashlight && carriers ? this.actor.model.lampLocal : null;
    if (worn && carriers) {
      const opt = typeof spec.flashlight === 'object' ? spec.flashlight : {};
      const bone = worn.bone === 'head' ? 'head' : 'chest';
      this.torchLight = carriers.take();
      this.torch = new Flashlight(
        {
          ...WORN_LAMP[bone],
          beamAlpha: 0,
          ...(opt.intensity !== undefined ? { intensity: opt.intensity } : {}),
          ...(opt.angle !== undefined ? { angle: opt.angle } : {}),
          ...(opt.range !== undefined ? { range: opt.range } : {}),
        },
        this.torchLight,
        `flashlight:${spec.id}`,
      );
      this.torch.object.position.copy(worn.pos);
      this.torch.object.quaternion.copy(worn.quat);
      this.actor.model.bones[worn.bone].add(this.torch.object);
      this.torchOff = carriers.register(this.torch.source);
    }
    // P2-020: a flashlight in the right hand. Mori's torch (and its drawn beam) is part of his body: he only gets the light.
    if (spec.flashlight && carriers && !worn) {
      const opt = typeof spec.flashlight === 'object' ? spec.flashlight : {};
      const baked = variant.holdR?.item === 'flashlight';
      const hold = baked && variant.holdR ? variant.holdR.pose : FLASHLIGHT_HOLD;
      if (!baked) this.actor.anim.setHold('R', hold, 0.2);
      this.torchLight = carriers.take();
      this.torch = new Flashlight(
        {
          ...(baked ? { torch: false, beamAlpha: 0 } : {}),
          ...(opt.intensity !== undefined ? { intensity: opt.intensity } : {}),
          ...(opt.angle !== undefined ? { angle: opt.angle } : {}),
          ...(opt.range !== undefined ? { range: opt.range } : {}),
        },
        this.torchLight,
        `flashlight:${spec.id}`,
      );
      const m = handMount('R', hold, opt.pitch ?? (baked ? BAKED_TORCH_PITCH : FLASHLIGHT_PITCH));
      this.torch.object.position.copy(m.pos);
      this.torch.object.quaternion.copy(m.quat);
      this.actor.model.sockets.handR.add(this.torch.object);
      this.torchOff = carriers.register(this.torch.source);
    }
    // P2-025: a sweeper's hose: the jet leaves the brass nozzle his right hand holds (the variant's hold pose).
    if (spec.hose) {
      this.hose = new HoseJet();
      const n = hoseNozzleLocal(variant.holdR?.pose ?? FLASHLIGHT_HOLD);
      this.nozzle = { pos: new THREE.Vector3(...n.pos), dir: new THREE.Vector3(...n.dir) };
    }
    // P2-020: a bicycle patrol. The holder carries the body and the bike; he starts off stage at the head of his lane.
    if (spec.bike && carriers) {
      this.bike = new BikeRider(spec.bike, carriers, spec.id);
      this.rideTuning = { ...ARCHETYPES.officer_bike, ...senses };
      const holder = new THREE.Group();
      holder.name = `patrol:${spec.id}`;
      holder.add(this.actor.object, this.bike.object);
      this.object = holder;
      this.actor.object.visible = false;
    }
    // Stand on the navmesh when there is one (the anchor may sit a few cm off it).
    // P3-011: a man spawned on his seat stays on it (a chair by a table can lie off the navmesh's agent margin).
    const onSeat = (!!spec.seat && hypot2(spec.seat.pos, spec.pos) < SEAT.reach) || !!spec.sleep;
    const snapped = onSeat ? null : (nav?.closestPoint(spec.pos) ?? null);
    this.pos = snapped ? [snapped[0], spec.pos[1], snapped[2]] : [...spec.pos];
    this.prev = [...this.pos];
    this.yaw = spec.yaw;
    // Spawned somewhere other than his first route point: he has not arrived anywhere yet (the brain would take the default `true` for
    // standing at that point and wait there before walking to it).
    const first = spec.route[0]?.pos;
    this.arrived = !first || hypot2(first, this.pos) < 0.35;
    this.meter = new DetectionMeter(variant.archetype, this.tuning);
    this.brain = new Brain({ route: spec.route, mode: spec.mode, home: { pos: this.pos, yaw: spec.yaw }, ...(pace ? { pace } : {}), ...(spec.reachGiveUp !== undefined ? { reachGiveUp: spec.reachGiveUp } : {}) });
    this.cone = parts.cone;
    // P3-034: a man on a catwalk: his wedge is drawn on the catwalk only (not as a sheet out in the air past its edges).
    this.cone.ground = spec.walkway && nav instanceof LaneNav ? (x, z) => nav.across(x, z) <= LANE_HALF_WIDTH : null;
    this.body = physics ? physics.createKinematicCylinder(this.pos, BODY_RADIUS, 1.7) : null;
    if (this.bike) {
      this.pos = [...this.bike.pos];
      this.prev = [...this.pos];
      this.yaw = this.bike.yaw;
      this.cone.setSuppressed(true);
    }
    this.place();
    this.updateTorch();
    this.offBus = bus.on('noise:emit', (e) => this.onNoise(e));
    // P3-011: an ambient walker has no cone; a seat from the spawn data (the bagman's desk, the customer's stool).
    this.crew = spec.crew === true;
    this.ambient = spec.ambient === true || this.crew;
    if (this.ambient) this.cone.setSuppressed(true);
    // P7-305: a cutscene's staged man (CH1_intro's officer) never shows the player's stealth wedge in a shot.
    if (spec.staged) this.cone.setSuppressed(true);
    if (spec.seat) this.sit(spec.seat);
    this.barkArch = spec.bark?.as ?? variant.bark ?? spec.archetype;
    // P5-019: a spawn may speak from another chapter's bank (the koban's officers: CH2), whatever the mission. P6-013: else the
    // variant's own bank (the Chapter 5 humans speak CH5 lines in the labs too).
    const barkChapter = spec.bark?.chapter ?? variant.barkChapter;
    this.barkTag = { archetype: this.barkArch, ...(barkChapter !== undefined ? { barkChapter } : {}) };
    // P4-015: a sleeper sits on his seat asleep: no cone until he wakes; his senses sitting up are the short seated ones.
    if (spec.sleep) {
      this.sleeper = new SleeperBrain();
      this.sleepSenses = sleeperSenses(this.tuning, spec.sleep.seat);
      this.cone.setSuppressed(true);
      this.snoreT = (hashSeed(`snore:${spec.id}`) % 1000) / 1000 * SLEEPER.snore.every;
    }
    // P4-013: a tailed man walks his route once (from the first point when he stands on it). His torch stays off unless given one.
    if (spec.tail) {
      const pts = spec.route.map((r) => [r.pos[0], r.pos[1], r.pos[2]] as Vec3Tuple);
      this.tailWalk = new TailWalk(spec.id, pts, spec.tail);
      const first = pts[0];
      if (!first || hypot2(first, this.pos) > 0.35) this.tailWalk.next = 0;
      if (!spec.flashlight) this.actor.model.setBeam(false);
      if (this.tailWalk.goal) {
        this.plan(this.tailWalk.goal);
        this.serial = -2;
      }
    }
  }

  /** The senses he has now: the archetype's, or the bicycle's while he rides (P2-020). */
  senses(): ArchetypeTuning {
    if (this.sleepSenses) return this.sleepSenses;
    if (this.seated && this.seatSenses) return this.countSenses && this.eyesDown() ? this.countSenses : this.seatSenses;
    return this.rideTuning && this.bike?.ride.mounted ? this.rideTuning : this.tuning;
  }

  /** The beam his eyes use now: the headlight while riding, else his flashlight (P2-020). */
  private beamNow(): Beam | null {
    if (this.bike?.ride.mounted) return this.bike.beam();
    if (this.bike && this.bike.ride.phase !== 'onfoot') return null;
    return this.torch?.beam() ?? null;
  }

  /** Re-reads the flashlight's world lens and direction (after the body's pose or root moved). */
  private updateTorch(): void {
    if (!this.torch) return;
    this.actor.object.updateMatrixWorld(true);
    this.torch.update();
  }

  /**
   * Debug staging (review shots, music checks): fills the meter as if the rat had just been seen at `at`; `level` (P2B-016)
   * adds only that much (0.45 makes a calm guard suspicious).
   */
  forceAlert(at: Vec3Tuple, level = 1): void {
    const was = this.meter.state;
    this.meter.stimulate(level, [at[0], at[1], at[2]]);
    this.heard = false;
    this.noteAlert(was, 'sight');
  }

  /** P5-054: records what filled the meter when it just crossed into alert. */
  private noteAlert(was: string, via: 'sight' | 'noise'): void {
    if (was !== 'alert' && this.meter.state === 'alert') this.alertCause = { via, surface: via === 'noise' ? this.heardSurface : null };
  }

  /**
   * P4-030: a mission gives him a new route (`Brain.setRoute`: M26's Mori leaves the bath for his locker). Calm, he walks it
   * at once. Not for a sleeper, an ambient walker, a tailed man or a bicycle patrol. False when refused.
   */
  setRoute(route: readonly RoutePoint[], mode?: 'loop' | 'pingpong'): boolean {
    if (this.sleeper || this.ambient || this.bike || this.spec.tail) return false;
    this.brain.setRoute(route, mode);
    // He has not arrived anywhere yet: `arrived` still describes the old goal.
    this.serial = -1;
    this.arrived = false;
    return true;
  }

  /** A mission tips him off: search these spots now (walk to each, look around). Not while he chases or holds a catch. */
  tipOff(spots: readonly Vec3Tuple[], maxSeconds?: number): boolean {
    if (this.caught || this.ambient || this.sleeper) return false;
    const t = this.brain.beginSearch(spots, { meter: this.meter.value, lastKnown: this.meter.lastKnown, heard: this.heard, pos: this.pos, arrived: false, unseenFor: this.meter.unseenFor }, maxSeconds);
    if (!t) return false;
    this.lastSpots = spots.map((p) => [...p] as Vec3Tuple);
    this.bus.emit('ai:state', { id: this.spec.id, from: t.from, to: t.to, reason: t.reason, ...this.barkTag });
    // He has not arrived anywhere yet: `arrived` still describes the old goal (a patrol wait), and the brain would take it as the first spot.
    this.serial = -1;
    this.arrived = false;
    return true;
  }

  /**
   * P3-009: a spill of steel balls at `at` (its middle) made a noise of `radius`: when he hears it (within the radius times
   * his hearing, masking ignored) or sees the spot (in his wide cone and range with a clear line), he goes and sweeps it up
   * (`SPILL_SWEEP`). Not while he chases, searches, holds a catch, acts or rides. Returns how he noticed, or null.
   */
  attendSpill(at: Vec3Tuple, radius: number, env: GuardEnv): 'heard' | 'seen' | null {
    if (this.caught || this.acting || this.bike || this.ambient || this.sleeper || this.actor.model.variant.noChores) return null;
    const sn = this.senses();
    const d = hypot2(this.pos, at);
    let how: 'heard' | 'seen' | null = d <= radius * sn.hearing ? 'heard' : null;
    if (!how && d <= sn.visionRange && senseOpen('sight', this.blindT > 0)) {
      const off = Math.abs(wrapAngle(bearing(this.pos, at) - this.gaze()));
      const eye: Vec3Tuple = [this.pos[0], this.pos[1] + sn.eyeHeight, this.pos[2]];
      if (off <= (sn.peripheralHalfAngleDeg * Math.PI) / 180 && !env.occluded(eye, [at[0], at[1] + 0.03, at[2]])) how = 'seen';
    }
    if (!how) return null;
    const away = d > 1e-3 ? [(this.pos[0] - at[0]) / d, (this.pos[2] - at[2]) / d] : [Math.sin(this.yaw + Math.PI), Math.cos(this.yaw + Math.PI)];
    const spot: Vec3Tuple = [at[0] + (away[0] as number) * SPILL_SWEEP.standOff, this.pos[1], at[2] + (away[1] as number) * SPILL_SWEEP.standOff];
    const face = wrapAngle(bearing(spot, at) - SPILL_SWEEP.broomYaw);
    const t = this.brain.beginChore(
      { spot, at: [at[0], at[1], at[2]], face, seconds: SPILL_SWEEP.seconds },
      { meter: this.meter.value, lastKnown: this.meter.lastKnown, heard: this.heard, pos: this.pos, arrived: false, unseenFor: this.meter.unseenFor },
    );
    if (!t) return null;
    this.bus.emit('ai:state', { id: this.spec.id, from: t.from, to: t.to, reason: t.reason, ...this.barkTag });
    this.bus.emit('ai:sweep', { id: this.spec.id, phase: 'called', pos: spot, at: [at[0], at[1], at[2]], how });
    this.sweeping = false;
    this.onChore = true;
    // He has not arrived anywhere yet: `arrived` still describes the old goal.
    this.serial = -1;
    this.arrived = false;
    return how;
  }

  /**
   * P4-011: the curious targets (`GuardEnv.curios`, the kitten): each one in sight adds its sight rate x dt; past
   * `CURIOUS.notice` a calm, suspicious or investigating guard walks over to look at it (a look chore: he stops
   * `CURIOUS.standOff` m short, faces it and looks `CURIOUS.seconds`) and emits `ai:curious`. Out of sight the count
   * runs down. Nothing here touches his meter.
   */
  private stepCurios(dt: number, env: GuardEnv): void {
    const list = env.curios?.() ?? [];
    if (list.length === 0) return;
    const st = this.brain.state;
    const free = !this.caught && !this.acting && !this.bike && (st === 'idle' || st === 'patrol' || st === 'suspicious' || st === 'investigate' || st === 'return');
    const cmd = this.brain.command;
    for (const t of list) {
      const per = perceive(
        { archetype: this.actor.model.variant.archetype, pos: this.pos, yaw: this.gaze(), bodyYaw: this.yaw, tuning: this.senses(), searchAt: cmd.searchAt, band: this.band(), beam: this.beamNow() },
        { pos: t.pos, movement: t.movement, hidden: t.hidden, scale: t.scale },
        { light: t.light, occluded: env.occluded, ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      const seen = sighted(per) && per.rate >= NOTICE_FLOOR;
      const n = Math.max(0, (this.curioSeen.get(t.id) ?? 0) + (seen ? per.rate * dt : -0.1 * dt));
      this.curioSeen.set(t.id, n);
      if (!free || n < CURIOUS.notice || this.age - (this.curioAt.get(t.id) ?? -Infinity) < CURIOUS.again) continue;
      const d = hypot2(this.pos, t.pos);
      const k = d > 1e-3 ? Math.max(0, d - CURIOUS.standOff) / d : 0;
      const spot: Vec3Tuple = [this.pos[0] + (t.pos[0] - this.pos[0]) * k, this.pos[1], this.pos[2] + (t.pos[2] - this.pos[2]) * k];
      const tr = this.brain.beginChore(
        { spot, at: [t.pos[0], t.pos[1], t.pos[2]], face: bearing(spot, t.pos), seconds: CURIOUS.seconds, look: true },
        { meter: this.meter.value, lastKnown: this.meter.lastKnown, heard: this.heard, pos: this.pos, arrived: false, unseenFor: this.meter.unseenFor },
      );
      if (!tr) continue;
      this.curioAt.set(t.id, this.age);
      this.curioSeen.set(t.id, 0);
      this.bus.emit('ai:state', { id: this.spec.id, from: tr.from, to: tr.to, reason: tr.reason, ...this.barkTag });
      this.bus.emit('ai:curious', { id: this.spec.id, target: t.id, at: [t.pos[0], t.pos[1], t.pos[2]], spot });
      // He has not arrived anywhere yet: `arrived` still describes the old goal.
      this.serial = -1;
      this.arrived = false;
      break;
    }
  }

  /** P3-009: on the spill chore (walking to it or sweeping), and sweeping now. */
  private onChore = false;
  private sweeping = false;

  /** P3-009: the chore events: `sweep` when he starts sweeping, `done` or `abort` when the chore ends. */
  private choreEvents(t: { to: string; reason: string } | null): void {
    if (!this.onChore) return;
    const c = this.brain.choreNow;
    const sweep = this.brain.command.sweep;
    if (sweep && !this.sweeping) this.bus.emit('ai:sweep', { id: this.spec.id, phase: 'sweep', pos: [...this.pos], ...(c ? { at: [...c.at] as Vec3Tuple } : {}) });
    this.sweeping = sweep;
    if (!c) {
      this.onChore = false;
      this.sweeping = false;
      const done = !!t && t.reason === 'swept';
      this.bus.emit('ai:sweep', { id: this.spec.id, phase: done ? 'done' : 'abort', pos: [...this.pos] });
      // Swept up: back to work calm (the spill's noise left the meter part full).
      if (done) this.meter.calm(0.1);
    }
  }

  /** Another guard shouted: go and look where he saw the rat (a calm guard goes straight to investigate). */
  called(at: Vec3Tuple): void {
    if (this.caught || this.ambient || this.sleeper) return;
    this.heardSurface = null;
    this.hearGain(DISTRACTION_GAIN, at);
  }

  /** A heard noise or call fills the meter. P4-039: hearing stays on while peppered (`PEPPER_SENSES`); the gain is counted. */
  private hearGain(gain: number, at: Vec3Tuple): void {
    const blind = this.blindT > 0;
    if (!senseOpen('hearing', blind)) return;
    const v0 = this.meter.value;
    const was = this.meter.state;
    this.meter.stimulate(gain, [at[0], at[1], at[2]]);
    this.heard = true;
    this.noteAlert(was, 'noise');
    if (blind) this.pepperGain.heard += this.meter.value - v0;
  }

  private occ: ActorOccluder | null = null;
  /** P2-159: his body as bone space boxes, for the follow camera's see-through check (fitted on first use). */
  get occluder(): ActorOccluder {
    if (!this.occ) this.occ = { id: `guard:${this.spec.id}`, root: this.actor.object, fit: new SkinnedOccluder(this.actor.model.mesh) };
    return this.occ;
  }

  /** Debug staging only (P2-159 camera_actors): stand him at `at` facing `yaw` now (no walk in between). */
  stage(at: Vec3Tuple, yaw: number): void {
    this.pos = [...at];
    this.prev = [...at];
    this.yaw = yaw;
    this.body?.setFeet(at[0], at[1], at[2]);
    this.place();
  }

  get state(): AiState {
    return this.brain.state;
  }

  /** P2-033: the staged act running now (a mission's cutscene), or null. */
  private acting: GuardAct | null = null;
  private held: { side: 'L' | 'R'; object: THREE.Object3D } | null = null;

  /** P2-033: plays a staged act (see `GuardAct`), or ends it (null). Not while he holds a catch or rides. False when refused. */
  act(a: GuardAct | null): boolean {
    if (a && (this.caught || this.bike)) return false;
    this.acting = a;
    if (a && a.hold !== undefined) this.hold(a.hold);
    if (!a) {
      // Back to his brain: replan the goal he had and let the meter run again.
      this.serial = -1;
      this.arrived = false;
    }
    return true;
  }

  /** P2-033: an object in his left or right hand (its own position and turn in the hand socket's frame), or nothing. */
  private hold(h: GuardAct['hold']): void {
    if (this.held) this.held.object.removeFromParent();
    this.held = null;
    if (!h) return;
    const socket = h.side === 'L' ? this.actor.model.sockets.handL : this.actor.model.sockets.handR;
    h.object.position.set(...(h.pos ?? [0, 0, 0]));
    h.object.rotation.set(...(h.rot ?? [0, 0, 0]));
    socket.add(h.object);
    this.held = { side: h.side, object: h.object };
  }

  /** P2-034: the seat he sits on while calm at home (see `GuardSeat`), or none. Not on a bicycle. False when refused. */
  private seatSpec: GuardSeat | null = null;
  private seated = false;

  /** P4-055: sitting (on a seat or asleep on one): his knees and feet reach well forward of `pos` (the hide peek's sight lines). */
  get sitting(): boolean {
    return this.seated || this.sleeper !== null;
  }
  /** The sit pose's hand reach and height now (eased, so a change of `handZ` or `counter` moves the arms, never snaps them). */
  private seatHands = { z: 0, y: 0 };
  private seatSenses: ArchetypeTuning | null = null;

  sit(s: GuardSeat | null): boolean {
    if (s && this.bike) return false;
    const fresh = !this.seatSpec;
    this.seatSpec = s ? { ...s, pos: [...s.pos] } : null;
    this.seatSenses = s ? { ...this.tuning, eyeHeight: s.seat + SEAT.eye } : null;
    // P3-011: counting money on the seat: the counting senses and his glance rhythm (seeded by his id, on his age clock).
    this.countSenses = s?.count && this.seatSenses ? countingSenses(this.seatSenses) : null;
    if (s?.count && !this.glance) this.glance = new GlanceClock(glanceSeed(this.spec.id));
    if (!s?.count) {
      this.glance = null;
      this.glanceNow = null;
      this.scan = null;
      this.wash?.dispose();
      this.wash = null;
    } else if (!this.scan) {
      this.scan = new WatchScan();
      this.wash = new LookWash(this.spec.id);
      // Spawned already (a later sit): join his scene; at spawn the guard system adds it.
      this.actor.object.parent?.add(this.wash.object);
    }
    if (!s) this.seated = false;
    else if (fresh) this.seatHands = { z: s.handZ ?? 0.42, y: s.counter };
    return true;
  }

  /** P2-034: sitting on his seat now. */
  get isSeated(): boolean {
    return this.seated;
  }

  /** P3-011: the counting rhythm (a seat with `count`), where it is now, the counting senses and the eased head lift. */
  private glance: GlanceClock | null = null;
  private glanceNow: GlanceNow | null = null;
  private countSenses: ArchetypeTuning | null = null;
  private countLift = 0;
  /** P7-294: the scan's performance and cues (a counting seat only) and its soft look cone (added to the scene by the system). */
  private scan: WatchScan | null = null;
  wash: LookWash | null = null;
  /** P7-294: sim seconds since his current look began, and whether the rat was near him then (the camera nudge reads it). */
  private scanNear = false;
  private glanceUp = false;
  /** P5-074: what last stirred him (a heard noise or a sight of the rat), for the HUD's reason while he is up. */
  private stirredBy: 'heard' | 'seen' = 'seen';
  /**
   * P5-074: seconds the counting clock runs behind his age clock. A noise or a sight that stirred him off the cash pushes his
   * next glance back so he counts at least `GLANCE.count[0]` s once he settles (a fresh window, never a short tail of one).
   */
  private glanceOff = 0;
  private stirred = false;

  /** P5-074: why his head is up now (null while he counts with his eyes on the cash). */
  private countWhy(): CountWhy {
    if (!this.glance) return null;
    const s = this.brain.state;
    const calm = s === 'idle' || s === 'patrol' || s === 'return';
    if (!calm || !this.seated) return this.stirredBy;
    if (this.lookUp.active) return 'heard';
    if (this.glanceNow?.up) return 'glance';
    return this.countLift >= 0.5 ? 'glance' : null;
  }

  /** P5-074: seconds until he looks up (counting) or back down (a glance, or the hold of a look up at a noise). */
  private countLeft(): number {
    const g = this.glanceNow;
    if (!g) return 0;
    const at = this.age - this.glanceOff;
    if (this.lookUp.active) return Math.max(this.lookUp.left, g.up ? g.window.end - at : 0);
    return Math.max(0, (g.up ? g.window.end : g.window.start) - at);
  }

  /** P3-011: looking up from the cash now: a glance on his schedule, or a noise from above he turned to. */
  private looksUp(): boolean {
    return (this.glanceNow?.up ?? false) || this.lookUp.active;
  }

  /** P3-011: seated counting with his eyes on the cash (the counting senses apply): the head lift is under half. */
  private eyesDown(): boolean {
    if (!this.glance || !this.seated) return false;
    return this.countLift < 0.5 && !this.looksUp();
  }

  /** P3-011: advances the counting rhythm on his age clock; `ai:glance` when a glance starts or ends while he sits counting. */
  private stepGlance(dt: number): void {
    if (!this.glance) return;
    const st = this.brain.state;
    // Stirred by a noise or the rat (a look up, or off calm) until he sits calm with his head free again; his first sit is not.
    const stirred = this.lookUp.active || !(st === 'idle' || st === 'patrol' || st === 'return') || (this.stirred && !this.seated);
    if (this.stirred && !stirred) {
      // Settled again: a full counting window from here (unless a glance of his own is running).
      const g = this.glance.at(this.age - this.glanceOff);
      const left = g.window.start - (this.age - this.glanceOff);
      if (!g.up && left < GLANCE.count[0]) this.glanceOff += GLANCE.count[0] - left;
    }
    this.stirred = stirred;
    this.glanceNow = this.glance.at(this.age - this.glanceOff);
    const up = this.looksUp();
    const target = this.lookUp.active ? 1 : this.glanceNow.lift;
    this.countLift += (target - this.countLift) * (1 - Math.exp(-12 * dt));
    // A glance that just ended: the clock already points at the next window.
    const w = this.glanceNow.window.index;
    if (this.seated && up !== this.glanceUp) this.bus.emit('ai:glance', { id: this.spec.id, up, pos: [...this.pos], window: up || this.glanceNow.up ? w : w - 1, why: up ? (this.lookUp.active ? 'heard' : 'glance') : null });
    this.glanceUp = this.seated && up;
  }

  /**
   * P7-294: the scan's performance and cues (`watchScan.ts`), after the glance clock: bus `ai:scan` on each edge (the stir before
   * his glance, a look up, back to the cash) and, while the rat is within `SCAN.cueRange` m of him, its sound: a cough as he
   * stirs, a murmured "hm?" and a rising sting as he looks up, a release as he looks back down. Senses untouched.
   */
  private stepScan(dt: number, env: GuardEnv): void {
    const sc = this.scan;
    if (!sc) return;
    const st = this.brain.state;
    const calm = this.seated && (st === 'idle' || st === 'patrol' || st === 'return') && !this.caught && !!this.glanceNow;
    const g = this.glanceNow;
    const events = sc.step(dt, calm && g && !watchScanDebug.old ? { calm, why: this.countWhy(), left: this.countLeft(), lift: this.countLift, window: g.window.index } : null);
    if (!events.length) return;
    const head = this.headPoint();
    const rat = env.player()?.pos ?? null;
    const dist = rat ? Math.hypot(rat[0] - head[0], rat[1] - head[1], rat[2] - head[2]) : Infinity;
    const near = dist <= SCAN.cueRange;
    for (const e of events) {
      if (e.type === 'look') this.scanNear = near;
      this.bus.emit('ai:scan', { id: this.spec.id, phase: e.type, ...(e.type === 'look' ? { why: e.why } : {}), pos: r3(head), dist: Number.isFinite(dist) ? Number(dist.toFixed(2)) : -1, near });
      if (!near) continue;
      for (const c of scanCues(e)) this.bus.emit('sfx:play', { id: c.id, pos: head, gain: c.gain });
    }
  }

  /** P7-294: his eyes, about (the seated eye height over his feet): where the scan's cues sound from. */
  private headPoint(): Vec3Tuple {
    const eye = this.seatSpec ? this.seatSpec.seat + SEAT.eye : this.tuning.eyeHeight;
    return [this.pos[0], this.pos[1] + eye, this.pos[2]];
  }

  /** P7-294: a counting man in the first `SCAN.nudge` s of a look begun with the rat near: the point the camera may turn to. */
  scanAttend(): Vec3Tuple | null {
    const sc = this.scan;
    if (!sc || sc.phase !== 'look' || !this.scanNear || sc.t > SCAN.nudge) return null;
    return this.headPoint();
  }

  /**
   * P2-034: the seated motion, or null when he does not sit this step (no seat, not calm, away from home, walking). Calm and
   * at the stool he slides onto it and sits; he swivels toward the seat's yaw, or toward a noise he looks up at.
   */
  private seatMotion(dt: number, c: BrainCommand): HumanMotion | null {
    const s = this.seatSpec;
    const calm = c.state === 'idle' || c.state === 'patrol' || c.state === 'return';
    if (!s || !calm || this.caught) {
      this.seated = false;
      return null;
    }
    if (!this.seated) {
      const walking = c.goal !== null && !this.follower.done;
      if (walking || hypot2(this.pos, s.pos) > SEAT.reach) return null;
      this.seated = true;
    }
    const k = 1 - Math.exp(-SEAT.settle * dt);
    this.pos = [this.pos[0] + (s.pos[0] - this.pos[0]) * k, this.pos[1] + (s.pos[1] - this.pos[1]) * k, this.pos[2] + (s.pos[2] - this.pos[2]) * k];
    const up = this.lookUp.at;
    const want = up && hypot2(this.pos, up) > 0.05 ? bearing(this.pos, up) : s.yaw;
    const r = turnToward(this.yaw, want, s.turnRate ?? SEAT.turnRate, dt);
    this.yaw = r.yaw;
    this.turn = Math.abs(wrapAngle(want - this.yaw)) > 0.02 ? r.turn : 0;
    this.mode = 'idle';
    const h = 1 - Math.exp(-SEAT.hands * dt);
    this.seatHands.z += ((s.handZ ?? 0.42) - this.seatHands.z) * h;
    this.seatHands.y += (s.counter - this.seatHands.y) * h;
    return {
      state: 'sit',
      seat: s.seat,
      counter: this.seatHands.y,
      handZ: this.seatHands.z,
      ...(s.footZ !== undefined ? { footZ: s.footZ } : {}),
      ...(s.count ? { count: this.countLift } : {}),
      ...(s.count && this.scan ? { scan: this.scan.pose() } : {}),
      turn: this.turn * 0.3,
    };
  }

  /** P2-033: one step of a staged act: he stands, turns to its yaw, sees and thinks nothing; the meter cools. */
  private stepAct(dt: number, a: GuardAct): void {
    this.meter.update(dt, null);
    this.perception = null;
    this.prev = [...this.pos];
    let turn = 0;
    // Turning to the act's yaw steps on the spot first (the turn gait); the act's own pose plays once he faces it.
    const turning = a.yaw !== undefined && Math.abs(wrapAngle(a.yaw - this.yaw)) > 0.05;
    if (a.yaw !== undefined) {
      const r = turnToward(this.yaw, a.yaw, FOLLOW.turnRate * 0.6, dt);
      this.yaw = r.yaw;
      turn = r.turn;
    }
    this.mode = turning ? 'turn' : 'idle';
    this.turn = turn;
    this.place();
    this.body?.setFeet(this.pos[0], this.pos[1], this.pos[2]);
    const motion: HumanMotion = turning ? { state: 'turn', turn } : { state: a.state, turn, ...(a.amount !== undefined ? { amount: a.amount } : {}), ...(a.target ? { target: a.target } : {}) };
    this.actor.update(dt, motion);
    this.updateTorch();
    this.cone.step(this.pos, this.gaze(), this.brain.state, () => false, this.band().down);
  }

  // ---- P3-012: work at route points (`humanWork.ts`) and the spray at a rat.

  /** The job at the route point he waits at now, the point it is for (so it runs once per stop), and the box in his hand. */
  private work: WorkClock | null = null;
  private workPoint: RoutePoint | null = null;
  private workStepped = false;
  /** P4-014: seconds into the current sweep stroke (a sound each way). */
  private strokeT = 0;
  private heldBait: THREE.Mesh | null = null;
  private baitAt: Vec3Tuple | null = null;
  /** He carries a sprayer (the exterminator: the wand in his hand); seconds into a spray at a rat (-1: none), when it began, at what. */
  private get sprays(): boolean {
    return this.actor.model.variant.holdR?.item === 'spray_wand';
  }
  private sprayT = -1;
  private sprayAt = -Infinity;
  private sprayTarget: Vec3Tuple | null = null;
  private sprayPuffed = false;

  private workEvent(phase: 'start' | 'place' | 'puff' | 'end', kind: 'bait' | 'lamp' | 'spray' | 'sweep', extra: { at?: Vec3Tuple; gas?: string | null; target?: 'bait' | 'rat'; yaw?: number } = {}): void {
    this.bus.emit('ai:work', { id: this.spec.id, kind, phase, pos: [...this.pos], ...extra });
  }

  /** The bait box in his left hand while he kneels (made from the shared box geometry), or back out of it. */
  private holdBait(on: boolean): void {
    if (on && !this.heldBait) {
      const m = makeBaitBox(`bait_box:held:${this.spec.id}`);
      // Under the palm, its lid toward the wrist (the hand hangs down in the socket's bind frame).
      m.position.set(0, -0.11, 0.012);
      this.actor.model.sockets.handL.add(m);
      this.heldBait = m;
    } else if (!on) this.dropHeldBait();
  }

  private dropHeldBait(): void {
    if (!this.heldBait) return;
    disposeBaitBox(this.heldBait);
    this.heldBait = null;
  }

  /** Ends the job he is on (called away, or the stop is over). */
  private endWork(): void {
    if (!this.work) return;
    this.onWorkEvents(this.work.end());
    this.work = null;
    this.holdBait(false);
  }

  private onWorkEvents(events: WorkEvent[], env?: GuardEnv): void {
    const w = this.work;
    if (!w) return;
    for (const e of events) {
      if (e.type === 'start') {
        this.workEvent('start', w.kind, w.spec.at ? { at: [...w.spec.at] as Vec3Tuple } : {});
        if (w.kind === 'bait') this.holdBait(true);
      } else if (e.type === 'place') {
        // The box goes on the floor under his left hand.
        const hand = this.actor.model.socketWorld('handL', this.tmp);
        const at: Vec3Tuple = [hand.x, this.pos[1], hand.z];
        this.baitAt = at;
        this.holdBait(false);
        this.workEvent('place', 'bait', { at: [...at] as Vec3Tuple, yaw: this.yaw });
        this.bus.emit('sfx:play', { id: 'sfx_bait_box_set', pos: [at[0], at[1] + 0.05, at[2]] });
      } else if (e.type === 'puff') {
        const at = this.baitAt ?? [this.pos[0], this.pos[1], this.pos[2]];
        // P3-031: it drifts out from the box past him (away from the wall he faced while kneeling).
        const out = [this.pos[0] - at[0], this.pos[2] - at[2]];
        const len = Math.hypot(out[0] ?? 0, out[1] ?? 0);
        const drift: Vec3Tuple = len > 1e-3 ? [((out[0] ?? 0) / len) * BAIT_WORK.drift, 0, ((out[1] ?? 0) / len) * BAIT_WORK.drift] : [0, 0, 0];
        const gas = env?.spawnGas?.({ pos: [at[0], at[1] + BAIT_WORK.lift, at[2]], radius: BAIT_WORK.radius, life: BAIT_WORK.life, drift, source: `sprayer:${this.spec.id}` }) ?? null;
        this.workEvent('puff', 'bait', { at: [...at] as Vec3Tuple, gas, target: 'bait' });
        this.bus.emit('sfx:play', { id: 'sfx_gas_spray_hiss', pos: [at[0], at[1] + 0.3, at[2]] });
      } else if (e.type === 'end') this.workEvent('end', w.kind);
    }
  }

  /**
   * The pose while he does the job of the route point he waits at (patrol, standing at it), or null when there is none. He
   * first turns to the point's facing (or the lamp); the job's clock runs once he faces it.
   */
  private workMotion(dt: number, c: BrainCommand, env: GuardEnv): HumanMotion | null {
    const dwell = this.brain.dwellPoint;
    if (!dwell) this.workPoint = null;
    const spec = dwell?.work;
    if (!dwell || !spec || this.caught || this.lookUp.active) return null;
    if (this.workPoint !== dwell) {
      this.endWork();
      this.workPoint = dwell;
      this.work = new WorkClock(spec);
      this.baitAt = null;
    }
    const w = this.work;
    if (!w || w.done) return null;
    this.workStepped = true;
    const face = spec.kind === 'lamp' && spec.at ? bearing(this.pos, spec.at) : c.face;
    if (face !== null && w.t === 0) {
      const diff = Math.abs(wrapAngle(face - this.yaw));
      if (diff > 0.05) {
        const r = turnToward(this.yaw, face, FOLLOW.turnRate, dt);
        this.yaw = r.yaw;
        this.turn = r.turn;
        this.mode = 'turn';
        return { state: 'turn', turn: r.turn };
      }
    }
    this.turn = 0;
    this.mode = 'idle';
    this.onWorkEvents(w.step(dt), env);
    // P4-014: a stroke sound each way of the sweep (the broom on gravel, the deck brush on wet tile), at the tool's foot.
    if (spec.kind === 'sweep') {
      this.strokeT += dt;
      if (this.strokeT >= SWEEP_STROKE) {
        this.strokeT -= SWEEP_STROKE;
        const brush = this.actor.model.variant.holdR?.item === 'deck_brush';
        const c = Math.cos(this.yaw);
        const sn = Math.sin(this.yaw);
        this.bus.emit('sfx:play', { id: brush ? 'sfx_deck_brush_scrub' : 'sfx_broom_sweep_gravel', pos: [this.pos[0] + 0.45 * sn - 0.1 * c, this.pos[1] + 0.02, this.pos[2] + 0.45 * c + 0.1 * sn] });
      }
    }
    const p = w.pose();
    if (w.done) {
      this.work = null;
      return null;
    }
    return { state: p.state, amount: p.amount, ...(p.state === 'kneel' ? { target: { z: BAIT_WORK.hand[1] + 0.08, y: 0.08 } } : {}) };
  }

  /** One step of the spray at a rat: start it when he wants to (`wantsSpray`), the puff, the end. */
  private stepSpray(dt: number, env: GuardEnv, pv: PlayerView | null): void {
    if (!this.sprays || this.acting || this.bike) return;
    const st = this.brain.state;
    const calm = st === 'idle' || st === 'patrol' || st === 'return';
    const per = this.perception;
    const sees = !!pv && !!per && sighted(per) && per.rate >= NOTICE_FLOOR;
    if (this.sprayT < 0) {
      if (!pv || !wantsSpray({ calm, sees, dist: hypot2(this.pos, pv.pos), sinceLast: this.age - this.sprayAt, busy: this.attack.busy || this.caught })) return;
      this.endWork();
      this.sprayT = 0;
      this.sprayAt = this.age;
      this.sprayPuffed = false;
      this.sprayTarget = [pv.pos[0], pv.pos[1], pv.pos[2]];
      this.workEvent('start', 'spray', { at: [...this.sprayTarget] as Vec3Tuple, target: 'rat' });
      return;
    }
    this.sprayT += dt;
    // He keeps aiming at the rat while he sees it.
    if (pv && sees) this.sprayTarget = [pv.pos[0], pv.pos[1], pv.pos[2]];
    if (!this.sprayPuffed && this.sprayT >= SPRAY_AT_RAT.puff && this.sprayTarget) {
      this.sprayPuffed = true;
      const cloud = sprayAtRatCloud(this.pos, this.sprayTarget);
      const gas = env.spawnGas?.({ pos: cloud.pos, radius: SPRAY_AT_RAT.radius, life: SPRAY_AT_RAT.life, drift: cloud.drift, source: `sprayer:${this.spec.id}` }) ?? null;
      this.workEvent('puff', 'spray', { at: cloud.pos, gas, target: 'rat' });
      this.bus.emit('sfx:play', { id: 'sfx_gas_spray_hiss', pos: [cloud.pos[0], cloud.pos[1] + 0.2, cloud.pos[2]] });
    }
    if (this.sprayT >= SPRAY_AT_RAT.seconds || this.caught) {
      this.sprayT = -1;
      this.workEvent('end', 'spray');
    }
  }

  /** The spray pose at the rat: he stands and turns to it. */
  private sprayMotion(dt: number): HumanMotion {
    const at = this.sprayTarget;
    let turn = 0;
    if (at) {
      const r = turnToward(this.yaw, bearing(this.pos, at), FOLLOW.turnRate * 1.2, dt);
      this.yaw = r.yaw;
      turn = r.turn;
    }
    this.turn = turn;
    this.mode = 'idle';
    return { state: 'spray', amount: 1, turn: turn * 0.3 };
  }

  /** World yaw the eyes point along: the body plus the sweep of pelvis, spine, chest and head (a walking head cancels out). */
  gaze(): number {
    const p = this.actor.anim.pose;
    // P7-294: a counting man's scan sweep is drawn only: his senses keep the gaze they had (`HumanAnimator.scanYaw`).
    return wrapAngle(this.yaw + p.pelvisYaw + p.spineYaw + p.chestYaw + p.headYaw - this.actor.anim.scanYaw);
  }

  private onNoise(e: GameEvents['noise:emit']): void {
    // P3-011: an ambient walker hears nothing.
    if (this.ambient) return;
    // P4-007: the firecracker's bang reaches him through `hearBang` (masking ignored, he goes to look), never as a plain noise.
    if (e.kind === 'bang') return;
    // P4-015: a sleeper hears through his wake meter (other humans' shouts too).
    if (this.sleeper) return this.sleeperHear(e);
    // Humans do not investigate each other's footsteps or stomps. P4-013: a pedestrian's shriek (a shout that lures) they do.
    if ((e.source ?? '').startsWith('human:') && !(e.kind === 'shout' && e.lure === true)) return;
    // Off stage (a bicycle patrol between laps) he hears nothing in the region.
    if (this.bike?.ride.away) return;
    const stim = stimulusFromNoise(e);
    // P4-015: a noise made by a snoring sleeper is half lost in the snore.
    stim.radius *= this.snoreAt?.(e.pos) ?? 1;
    const sn = this.senses();
    const h = hear(stim, { archetype: this.actor.model.variant.archetype, pos: this.pos, hearing: sn.hearing, height: sn.eyeHeight }, this.maskingZones);
    // P2-065: a noise he hears from 1 m or more above his feet makes him look up at it (turn, band, head), whatever it adds.
    if (h.heard && !this.caught && this.lookUp.hear(e.pos, this.pos[1])) this.stirredBy = 'heard';
    // P4-029: the kitten's bell or mew takes him to investigate at most, never to alert (not a detection of the rat).
    const gain = cappedGain(stim, guardGain(stim, h), this.meter.value);
    if (gain <= 0) return;
    this.heardSurface = e.surface ?? null;
    this.stirredBy = 'heard';
    this.hearGain(gain, e.pos);
  }

  /**
   * P6-013: the hazmat filter breath every `every` s on his age clock, from his mask: bus `ai:breath` each time (the distance to the
   * rat and whether he is within `heard` m), and the sound only when the rat is that close (louder the closer, 0.3 at the edge).
   * Not while off stage.
   */
  private stepBreath(dt: number, env: GuardEnv, b: { sfx: SfxId; every: number; heard: number }): void {
    if (this.bike?.ride.away) return;
    this.breathT += dt;
    if (this.breathT < b.every) return;
    this.breathT -= b.every;
    const mouth: Vec3Tuple = [this.pos[0] + Math.sin(this.yaw) * 0.12, this.pos[1] + this.tuning.eyeHeight - 0.08, this.pos[2] + Math.cos(this.yaw) * 0.12];
    const rat = env.player()?.pos ?? null;
    const dist = rat ? Math.hypot(rat[0] - mouth[0], rat[1] - mouth[1], rat[2] - mouth[2]) : Infinity;
    const heard = dist <= b.heard;
    this.bus.emit('ai:breath', { id: this.spec.id, pos: r3(mouth), dist: Number.isFinite(dist) ? Number(dist.toFixed(2)) : -1, heard, age: Number(this.age.toFixed(2)) });
    if (heard) this.bus.emit('sfx:play', { id: b.sfx, pos: mouth, gain: Number(breathGain(dist, b.heard).toFixed(3)) });
  }

  /** Masking zones of the region, set by the system each step (hearing happens when the noise event fires). */
  maskingZones: readonly MaskingZone[] = [];

  step(dt: number, envIn: GuardEnv): void {
    // P4-039: a blind spell's meter rise inside the step is never from hearing (noises arrive through `onNoise` between
    // steps): it is counted as `seen`, which the rule (`PEPPER_SENSES`) keeps at 0.
    const blindAtStart = this.blindT > 0;
    const v0 = this.meter.value;
    this.stepOnce(dt, envIn);
    if (blindAtStart) this.pepperGain.seen += Math.max(0, this.meter.value - v0);
  }

  private stepOnce(dt: number, envIn: GuardEnv): void {
    this.age += dt;
    this.maskingZones = envIn.masking();
    if (this.breath) this.stepBreath(dt, envIn, this.breath);
    let env = envIn;
    // P4-007: a sneeze plays on; while blind from pepper his eyes give nothing (the rat, the escorts, the curious sights).
    if (this.sneezeT >= 0) this.sneezeT = this.sneezeT + dt > SNEEZE_SPAN ? -1 : this.sneezeT + dt;
    const blind = this.blindT > 0;
    if (blind) {
      this.blindT = Math.max(0, this.blindT - dt);
      // P4-039 (`PEPPER_SENSES`): sight and the close senses are off: no rat, escort or curio to perceive or find by search.
      if (!senseOpen('sight', true) && !senseOpen('close', true)) env = { ...envIn, player: () => null, escort: () => null, escorts: () => [], curios: () => [] };
      if (this.blindT === 0) this.endBlind();
    }
    // P4-031: a staged act plays on an ambient man too (M27's Mori at home with the white cat: no senses, cone or barks).
    if (this.ambient && !this.crew && !this.acting) return this.stepAmbient(dt);
    if (this.sleeper) return this.stepSleeper(dt, env, this.sleeper);
    if (this.tailWalk) return this.stepTail(dt, env, this.tailWalk);
    this.stepGlance(dt);
    this.stepScan(dt, envIn);
    if (this.bike?.ride.away) return this.stepAway(dt);
    if (this.acting) return this.stepAct(dt, this.acting);
    if (blind && !this.caught && !this.bike) return this.stepBlind(dt, env);
    const a = this.senses();
    const pv = env.player();
    if (this.caught) {
      // The rat is caught: he holds the pose. A mission turns the catch into a failed run and rebuilds the region on Retry; where nothing
      // acts on it (a region without a mission, the lab script) he stands down after `COMBAT.holdCaught` seconds and goes back to work.
      this.prev = [...this.pos];
      this.caughtT += dt;
      if (this.caughtT >= COMBAT.holdCaught) {
        this.caught = false;
        this.caughtHow = null;
        this.caughtT = 0;
        this.attack.reset();
        this.meter.reset();
        this.heard = false;
        this.brain.standDown();
        this.bus.emit('ai:state', { id: this.spec.id, from: 'alert', to: 'return', reason: 'stood_down', ...this.barkTag });
        this.serial = -1;
      } else {
        this.actor.update(dt, this.attackMotion());
        this.shadow.update(this.attack, this.actor.object.position.y);
        return;
      }
    }
    const cmd = this.brain.command;
    // ---- Look up (P2-065): the hold runs down; the point he goes after keeps it up while it is up high.
    const st = this.brain.state;
    const after = st === 'suspicious' || st === 'investigate' || st === 'alert' || st === 'search';
    this.lookUp.step(dt, this.pos, a.eyeHeight, after ? this.meter.lastKnown : null);
    // ---- See: perception feeds the meter.
    let sight: { rate: number; pos: Vec3Tuple } | null = null;
    this.perception = null;
    if (pv) {
      const per = perceive(
        { archetype: this.actor.model.variant.archetype, pos: this.pos, yaw: this.gaze(), bodyYaw: this.yaw, tuning: a, searchAt: cmd.searchAt, band: this.band(), beam: this.beamNow() },
        { pos: pv.pos, movement: pv.movement, hidden: pv.hidden, scale: pv.scale, reared: pv.reared === true },
        { light: env.light(), occluded: env.occluded, ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      this.perception = per;
      if (per.rate >= NOTICE_FLOOR) {
        sight = { rate: per.rate, pos: [pv.pos[0], pv.pos[1], pv.pos[2]] };
        this.heard = false;
        this.focus = 'player';
      }
    }
    // P2-029: the escort is seen the same way (its own light); the stronger sight fills the meter and becomes the focus.
    // P3-016: every escort target (Kobu, the pups of a group escort): the best seen one is the escort this step.
    const one = env.escort?.() ?? null;
    const many = env.escorts?.() ?? [];
    const targets: readonly EscortTarget[] = one ? (many.length > 0 ? [one, ...many] : [one]) : many;
    this.escortPerception = null;
    let ev: EscortTarget | null = null;
    for (const t of targets) {
      const per = perceive(
        { archetype: this.actor.model.variant.archetype, pos: this.pos, yaw: this.gaze(), bodyYaw: this.yaw, tuning: a, searchAt: cmd.searchAt, band: this.band(), beam: this.beamNow() },
        { pos: t.pos, movement: t.movement, hidden: t.hidden, scale: t.scale },
        { light: t.light, occluded: env.occluded, ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      if (ev && this.escortPerception && per.rate <= this.escortPerception.rate) continue;
      ev = t;
      this.escortPerception = per;
    }
    // The focus stays on the escort it filled from last (a pup that walked out of sight is still the one he goes after).
    if (this.focus === 'escort' && this.focusEscort && ev?.id !== this.focusEscort) {
      const kept = targets.find((t) => t.id === this.focusEscort);
      if (kept && !(this.escortPerception && this.escortPerception.rate >= NOTICE_FLOOR)) ev = kept;
    }
    if (ev && this.escortPerception) {
      const per = this.escortPerception;
      if (sighted(per) && per.rate >= ESCORT_SEEN.rate) {
        this.escortClearAt = this.age;
        this.escortClearId = ev.id;
      }
      if (per.rate >= NOTICE_FLOOR && (!sight || per.rate > sight.rate)) {
        sight = { rate: per.rate, pos: [ev.pos[0], ev.pos[1], ev.pos[2]] };
        this.heard = false;
        this.focus = 'escort';
        this.focusEscort = ev.id;
      }
    }
    // P6-047: he just gave up a rat he could not reach: for a few seconds he walks off and pays it no mind (noises still count).
    if (this.shrugT > 0) {
      this.shrugT = Math.max(0, this.shrugT - dt);
      sight = null;
    }
    const wasState = this.meter.state;
    this.meter.update(dt, sight);
    if (sight) this.noteAlert(wasState, 'sight');
    // P4-011: the kitten: seen, never in the meter; seen long enough, he goes over to look at it.
    this.stepCurios(dt, env);
    // A guard standing on the spot he searches finds a rat that is right there, hidden or only keeping still in the dark.
    if (pv && cmd.searchAt && this.foundBySearch(cmd.searchAt, pv, env)) {
      const was = this.meter.state;
      this.meter.stimulate(1, [pv.pos[0], pv.pos[1], pv.pos[2]]);
      this.noteAlert(was, 'sight');
      this.heard = false;
      this.focus = 'player';
    } else if (
      pv &&
      !this.bike &&
      !this.crew &&
      this.shrugT <= 0 &&
      this.meter.value < BUMP.floor &&
      this.age >= this.bumpAgain &&
      walkedInto({ prev: this.prev, feet: this.pos, dt, rat: pv.pos, hidden: pv.hidden }) &&
      !this.shoeBlocked(pv.pos, env)
    ) {
      // P7-320: he walked into the rat in the open: he feels it on his shoe and looks down (`BUMP`). Only a rat his shoe can
      // touch: not one behind a wall, a cabinet face or a slot lintel (the same two rays that keep his stomp off a slotted rat).
      this.bumpAgain = this.age + BUMP.again;
      const was = this.meter.state;
      this.meter.stimulate(Math.max(0, BUMP.floor - this.meter.value), [pv.pos[0], pv.pos[1], pv.pos[2]]);
      this.noteAlert(was, 'sight');
      this.heard = false;
      this.focus = 'player';
      this.bus.emit('ai:bump', { id: this.spec.id, pos: [pv.pos[0], pv.pos[1], pv.pos[2]], meter: this.meter.value });
    } else if (ev && cmd.searchAt && this.foundBySearch(cmd.searchAt, ev, env)) {
      this.meter.stimulate(1, [ev.pos[0], ev.pos[1], ev.pos[2]]);
      this.heard = false;
      this.focus = 'escort';
      this.focusEscort = ev.id;
    }
    // The target the chase and the attack go after: the escort when the meter last filled from it.
    const tv: PlayerView | null = this.focus === 'escort' && ev ? ev : pv;

    // ---- Think.
    const t = this.brain.tick(dt, {
      // P6-038: a crew man's brain never sees a meter over calm: he notices, and works on.
      meter: this.crew ? Math.min(this.meter.value, THRESHOLDS.suspicious - 0.01) : this.meter.value,
      lastKnown: this.meter.lastKnown,
      heard: this.heard,
      pos: this.pos,
      arrived: this.arrived,
      unseenFor: this.meter.unseenFor,
      searchSpots: () => this.pickSearchSpots(env),
      outOfReach: this.reachBlocked,
    });
    if (t) this.onTransition(t, tv);
    this.choreEvents(t);
    // P3-012: the spray at a rat he sees (an exterminator, not calm).
    this.stepSpray(dt, env, pv);
    // P2-020: the bike runs its ride (brakes when he is no longer calm, takes him back on once he is home beside it).
    if (this.bike) this.stepBikeRide(dt);
    const c = this.brain.command;
    if (c.goalSerial !== this.serial) {
      this.serial = c.goalSerial;
      this.plan(c.goal);
    }

    // ---- Attack: stomp or grab when the rat is in reach. A wall, a crate or a partition between his shoes and the rat (a ray at the
    // height of a foot) means he cannot reach it: a rat in a squeeze slot is safe, whatever he sees over the top.
    const near = !!tv && hypot2(this.pos, tv.pos) < 1.2;
    // A ceiling within 25 cm over the rat (a squeeze slot lintel, under a fridge) also keeps a shoe off it: no room to stomp.
    const walled =
      near &&
      !!tv &&
      (env.occluded([this.pos[0], this.pos[1] + 0.1, this.pos[2]], [tv.pos[0], tv.pos[1] + 0.06, tv.pos[2]]) || env.occluded([tv.pos[0], tv.pos[1] + 0.06, tv.pos[2]], [tv.pos[0], tv.pos[1] + 0.25, tv.pos[2]]));
    const visible = !!tv && !tv.hidden && !walled && (this.meter.unseenFor < 0.5 || hypot2(this.pos, tv.pos) <= COMBAT.pointBlank);
    const onBike = !!this.bike?.ride.controls;
    const events = this.attack.tick(
      dt,
      { pos: this.pos, yaw: this.yaw },
      tv && !walled ? { pos: tv.pos, rise: tv.pos[1] - this.pos[1] } : null,
      this.brain.state === 'alert' && visible && !onBike && this.sprayT < 0,
    );
    // P6-038: the only way a crew man catches: the rat runs into his feet.
    if (this.crew && !this.caught && !!pv && crewFootCatch({ feet: this.pos, rat: pv.pos, movement: pv.movement, hidden: pv.hidden })) this.onCaught('grab', pv);
    for (const e of events) {
      if (e.type === 'windup') {
        this.shadow.start(e.spot, this.pos[1]);
        this.bus.emit('ai:attack', { id: this.spec.id, phase: 'windup', spot: [...e.spot] });
      } else if (e.type === 'contact') this.bus.emit('ai:attack', { id: this.spec.id, phase: 'contact', spot: [...e.spot], hit: e.hit });
      else if (e.type === 'grab_start' || e.type === 'grab_abort') this.bus.emit('ai:attack', { id: this.spec.id, phase: e.type });
      else if (e.type === 'caught') {
        if (this.focus === 'escort' && ev?.taken) this.onTaken(e.how, ev);
        else this.onCaught(e.how, tv, this.focus === 'escort' && ev ? ev.id : null);
      }
    }

    // ---- Move.
    this.prev = [...this.pos];
    const engaged = !onBike && this.brain.state === 'alert' && visible && !!tv && hypot2(this.pos, tv.pos) <= COMBAT.standOff && tv.pos[1] - this.pos[1] <= COMBAT.maxRise;
    // P6-047: standing as close as he gets (arrived), he sees the rat (not hidden, registered within 0.5 s) and cannot go for it.
    this.reachBlocked = !onBike && this.brain.state === 'alert' && !!tv && !tv.hidden && this.meter.unseenFor < 0.5 && this.arrived && !engaged && !this.attack.busy;
    const motion = onBike
      ? this.bikeMotion()
      : this.attack.busy
        ? this.attackMotion(tv)
        : this.sprayT >= 0
          ? this.sprayMotion(dt)
          : engaged && tv
            ? this.faceRat(dt, tv)
            : (this.workMotion(dt, c, env) ?? this.seatMotion(dt, c) ?? this.move(dt, c));
    if (!this.workStepped) this.endWork();
    this.workStepped = false;
    motion.lookUp = this.lookUp.pitch;
    motion.idle = this.attack.busy || engaged ? null : this.idleContext();
    if (!onBike) this.stickToFloor();
    this.arrived = c.goal === null || this.follower.done;
    this.place();
    this.body?.setFeet(this.pos[0], this.pos[1], this.pos[2]);
    this.actor.update(dt, motion);
    if (this.bike?.ride.mounted) this.bike.setCrank(this.actor.anim.cycle);
    this.updateTorch();
    this.shadow.update(this.attack, this.pos[1]);
    // P3-011: counting with his eyes on the cash, the wedge shows the counting senses.
    if (this.glance) this.cone.setFocus(this.eyesDown() ? { half: GLANCE.counting.halfAngle, range: GLANCE.counting.range } : null);
    // P7-294: his look warms the floor under his gaze (fading in with his head), not a flat pale sheet.
    // Counting (and the stir) the narrow wedge stays, soft and green as on the watch meter.
    if (this.scan) {
      const ph = this.scan.phase;
      this.cone.setGlow(!this.seated || ph === 'off' ? null : ph === 'look' ? { k: Math.max(0.5, this.countLift), tone: this.scan.why === 'glance' ? 'glance' : 'stirred' } : { k: 0.8, tone: 'count' });
    }
    this.cone.step(this.pos, this.gaze(), this.brain.state, env.occluded, this.band().down);
    // P2-025: the hose runs while he works; once he goes to look at something (or chases, searches, attacks) it is off.
    if (this.hose) {
      const s = this.brain.state;
      const working = (s === 'idle' || s === 'patrol' || s === 'suspicious' || s === 'return') && !this.attack.busy && !this.caught;
      this.stream = hoseStream(this.pos, this.yaw, this.age, working);
    }
  }

  // ---- P4-007: pepper and the firecracker (`systems/throwables.ts`, `world/throwables/throwSystem.ts`).

  /** Seconds of pepper blindness left (0: he sees). */
  get pepperLeft(): number {
    return this.blindT;
  }

  /**
   * P4-007: he breathed a pepper puff: a sneeze (the clip, the sound and a bark) and `seconds` blind. A sleeper in it sneezes
   * himself awake. Returns false when he cannot be peppered (off stage).
   */
  pepper(seconds: number, puff: string): boolean {
    if (this.bike?.ride.away) return false;
    if (this.sleeper && this.sleeper.phase !== 'awake') this.wakeSleeper();
    // P4-039: a new blind spell counts its meter gains from zero (a second puff while blind adds to the same spell).
    if (this.blindT <= 0) this.pepperGain = { heard: 0, seen: 0 };
    this.blindT = Math.max(this.blindT, seconds);
    this.sneezeT = 0;
    this.perception = null;
    this.escortPerception = null;
    // A stomp or a grab winding up is broken off: he cannot see where to put his foot.
    if (!this.caught) {
      this.attack.reset();
      this.shadow.update(this.attack, this.pos[1]);
    }
    this.cone.setSuppressed(true);
    const head: Vec3Tuple = [this.pos[0], this.pos[1] + this.senses().eyeHeight, this.pos[2]];
    this.bus.emit('sfx:play', { id: 'sfx_human_sneeze', pos: head });
    this.bus.emit('ai:sneeze', { id: this.spec.id, kind: 'human', pos: [...this.pos], seconds, puff, ...(this.ambient ? {} : { archetype: this.barkArch }) });
    return true;
  }

  /** The pepper wore off: his cone is back (unless he is asleep again or off stage). */
  private endBlind(): void {
    this.cone.setSuppressed(this.sleeper ? this.sleeper.phase !== 'awake' : !!this.bike?.ride.away);
  }

  /**
   * P4-007: the firecracker went off at `at` (a bang of `radius` m): heard through any masking (his hearing factor only), a
   * sleeper wakes and an awake man walks over to look at the spot (a look chore: he stops `THROW.firecracker.standOff` short,
   * faces it and looks `THROW.firecracker.look` s). A man chasing or searching keeps on the rat; an ambient walker, a man off
   * stage, on a staged act or tailed by Haru only hears it. Returns what he did, or null when it did not reach him.
   */
  hearBang(at: Vec3Tuple, radius: number, reason = 'bang'): { did: 'look' | 'wake' | 'none'; dist: number } | null {
    if (this.bike?.ride.away) return null;
    const sn = this.sleeper ? (this.sleepSenses ?? this.senses()) : this.senses();
    const dist = noiseDistance(at, this.pos, this.sleeper ? SLEEPER.height : sn.eyeHeight);
    if (dist > radius * sn.hearing) return null;
    if (this.sleeper) return { did: this.sleeper.phase !== 'awake' && this.wakeSleeper() ? 'wake' : 'none', dist };
    if (this.ambient || this.caught || this.acting || this.tailWalk || this.bike) return { did: 'none', dist };
    if (!this.caught && this.lookUp.hear(at, this.pos[1])) this.stirredBy = 'heard';
    const F = THROW.firecracker;
    const d = hypot2(this.pos, at);
    const k = d > 1e-3 ? Math.max(0, d - F.standOff) / d : 0;
    const spot: Vec3Tuple = [this.pos[0] + (at[0] - this.pos[0]) * k, this.pos[1], this.pos[2] + (at[2] - this.pos[2]) * k];
    const tr = this.brain.beginChore(
      { spot, at: [at[0], at[1], at[2]], face: bearing(spot, at), seconds: F.look, look: true, reason },
      { meter: this.meter.value, lastKnown: this.meter.lastKnown, heard: this.heard, pos: this.pos, arrived: false, unseenFor: this.meter.unseenFor },
    );
    if (!tr) return { did: 'none', dist };
    this.bus.emit('ai:state', { id: this.spec.id, from: tr.from, to: tr.to, reason: tr.reason, ...this.barkTag });
    // He has not arrived anywhere yet: `arrived` still describes the old goal.
    this.serial = -1;
    this.arrived = false;
    return { did: 'look', dist };
  }

  /** The sneeze on top of a motion while one plays (`HumanMotion.sneeze`). */
  private withSneeze(m: HumanMotion): HumanMotion {
    if (this.sneezeT >= 0) m.sneeze = { t: this.sneezeT, blind: this.blindT };
    return m;
  }

  /**
   * P4-007: one step blind from pepper: he stands where he is, sneezing and screwing up his eyes, sees nothing (the meter
   * cools), does not think or attack; he still hears (a noise fills his meter and he acts on it once he can see).
   */
  private stepBlind(dt: number, env: GuardEnv): void {
    this.perception = null;
    this.escortPerception = null;
    this.meter.update(dt, null);
    this.prev = [...this.pos];
    this.mode = 'idle';
    this.turn = 0;
    this.stickToFloor();
    this.place();
    this.body?.setFeet(this.pos[0], this.pos[1], this.pos[2]);
    this.actor.update(dt, this.withSneeze({ state: 'idle', turn: 0, lookUp: this.lookUp.pitch, idle: null }));
    this.updateTorch();
    this.shadow.update(this.attack, this.pos[1]);
    this.cone.step(this.pos, this.gaze(), this.brain.state, env.occluded, this.band().down);
  }

  // ---- P4-015: a sleeper (`sleeper.ts`).

  /** A noise reaches a sleeper: his wake meter, by its distance to his body and its radius after his hearing, masking and snores. */
  private sleeperHear(e: GameEvents['noise:emit']): void {
    const sl = this.sleeper;
    if (!sl) return;
    // Other humans' steps and stomps never wake him; another sleeper's shout does.
    if ((e.source ?? '').startsWith('human:') && e.kind !== 'shout') return;
    if (e.source === `human:${this.spec.id}`) return;
    const snore = e.kind === 'shout' ? 1 : (this.snoreAt?.(e.pos) ?? 1);
    const tuning = this.tuning;
    // P7-162: each zone read where it says (`at`: the listener, the noise or both) and for the kinds it masks, as `hear` does;
    // a source only zone (a conveyor's hum over the rat's steps) read at the sleeper masked noises it never covered.
    const radius = e.radius * tuning.hearing * noiseMasking(this.maskingZones, { kind: e.kind, pos: e.pos }, this.pos) * snore;
    const dist = noiseDistance(e.pos, this.pos, SLEEPER.height);
    const ev = sl.hear(e.kind, dist, radius, e.radius);
    if (ev) this.onSleeperEvent(ev, null);
  }

  /** Staging (scripts): wakes a sleeper now. False when he is not a sleeper or already awake. */
  wakeSleeper(): boolean {
    const ev = this.sleeper?.wakeNow() ?? null;
    if (ev) this.onSleeperEvent(ev, null);
    return !!ev;
  }

  private sleepEvent(phase: GameEvents['ai:sleeper']['phase'], extra: Partial<GameEvents['ai:sleeper']> = {}): void {
    this.bus.emit('ai:sleeper', { id: this.spec.id, phase, wake: Number((this.sleeper?.meter.value ?? 0).toFixed(3)), pos: [...this.pos], ...extra });
  }

  private onSleeperEvent(e: SleeperEvent, pv: PlayerView | null): void {
    if (e.type === 'stir') this.sleepEvent('stir', { by: e.by, dist: Number(e.dist.toFixed(3)) });
    else if (e.type === 'calm') this.sleepEvent('calm');
    else if (e.type === 'wake') {
      this.meter.reset();
      this.cone.setSuppressed(false);
      this.sleepEvent('wake', { by: e.by, dist: Number(e.dist.toFixed(3)) });
      // He sits up: "what?" (the suspicious bark).
      this.bus.emit('ai:state', { id: this.spec.id, from: 'idle', to: 'suspicious', reason: 'woke', ...this.barkTag });
    } else if (e.type === 'shout') {
      const at: Vec3Tuple = pv ? [pv.pos[0], pv.pos[1], pv.pos[2]] : (this.meter.lastKnown ?? [...this.pos]);
      const head: Vec3Tuple = [this.pos[0], this.pos[1] + (this.sleepSenses?.eyeHeight ?? 1.2), this.pos[2]];
      this.bus.emit('ai:state', { id: this.spec.id, from: 'suspicious', to: 'alert', reason: 'spotted', ...this.barkTag });
      this.bus.emit('noise:emit', { kind: 'shout', pos: head, radius: SLEEPER.shoutRadius, source: `human:${this.spec.id}` });
      this.bus.emit('mission:event', { type: 'detected', data: { by: this.spec.id } });
      this.bus.emit('sfx:play', { id: 'sfx_stinger_detected', pos: head });
      const called = this.onShout?.(this, at) ?? null;
      this.sleepEvent('shout', { at: [...at] as Vec3Tuple, ...(called ? { called } : {}) });
    } else if (e.type === 'doze') {
      this.meter.reset();
      this.perception = null;
      this.cone.setSuppressed(true);
      this.cone.setFocus(null);
      this.sleepEvent('doze');
      this.bus.emit('ai:state', { id: this.spec.id, from: this.sleeper?.shouted ? 'alert' : 'suspicious', to: 'idle', reason: 'dozed', ...this.barkTag });
    }
  }

  /**
   * P4-015: one step of a sleeper: asleep he sees nothing (his wake meter runs on noises, `sleeperHear`) and snores; woken he sits up
   * and looks round with his seated senses, and seeing the rat he shouts (once) and calls the attendant; then he dozes off again.
   */
  private stepSleeper(dt: number, env: GuardEnv, sl: SleeperBrain): void {
    const seat = this.spec.sleep;
    const awake = sl.phase === 'awake';
    const pv = awake ? env.player() : null;
    this.perception = null;
    let sight: { rate: number; pos: Vec3Tuple } | null = null;
    if (pv && this.sleepSenses) {
      const per = perceive(
        { archetype: this.actor.model.variant.archetype, pos: this.pos, yaw: this.gaze(), bodyYaw: this.yaw, tuning: this.sleepSenses, searchAt: null, band: this.band(), beam: null },
        { pos: pv.pos, movement: pv.movement, hidden: pv.hidden, scale: pv.scale, reared: pv.reared === true },
        { light: env.light(), occluded: env.occluded, ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      this.perception = per;
      if (per.rate >= NOTICE_FLOOR) sight = { rate: per.rate, pos: [pv.pos[0], pv.pos[1], pv.pos[2]] };
    }
    this.meter.update(dt, sight);
    for (const e of sl.step(dt, awake ? this.meter.value : 0)) this.onSleeperEvent(e, pv);
    // The snore sound while he sleeps (its masking is `snoreFactor`, through the system).
    if (sl.snoring) {
      this.snoreT += dt;
      if (this.snoreT >= SLEEPER.snore.every) {
        this.snoreT -= SLEEPER.snore.every;
        this.bus.emit('sfx:play', { id: 'sfx_bather_snore', pos: [this.pos[0], this.pos[1] + 1.0, this.pos[2]] });
      }
    }
    this.prev = [...this.pos];
    this.mode = 'idle';
    this.turn = 0;
    this.place();
    this.body?.setFeet(this.pos[0], this.pos[1], this.pos[2]);
    const phase = sl.phase;
    this.actor.update(dt, this.withSneeze({ state: 'doze', seat: seat?.seat ?? 0.42, footZ: seat?.footZ ?? 0.4, amount: phase === 'asleep' ? 1 : phase === 'stirred' ? 0.72 : 0, look: phase === 'awake' ? 1 : 0, idle: null }));
    if (phase === 'awake' && this.blindT <= 0) {
      const s = SLEEPER.seated;
      this.cone.setFocus({ half: s.visionHalfAngleDeg, range: s.visionRange });
      this.cone.step(this.pos, this.gaze(), sl.shouted ? 'alert' : 'suspicious', env.occluded, this.band().down);
    }
  }

  /**
   * P4-013: one step of a tailed man (`TailWalk`): he walks his route once at his pace; on his look-back schedule he slows and
   * turns his head (the 1 s tell), stops, turns round and looks back along the street, then turns and walks on. He sees and hears
   * as his archetype does; noticing the rat (his meter at 0.3) he stops and faces the spot until he calms (under 0.2); alert is
   * the tail's fail "Seen" (the mission acts on it). He never chases or attacks. Bus `tail:look` (tell, look, resume) and
   * `tail:end` (the last point, with the hand over).
   */
  private stepTail(dt: number, env: GuardEnv, tw: TailWalk): void {
    const a = this.senses();
    const pv = env.player();
    // ---- See (the rat only: a tailed man has no escort to watch).
    this.perception = null;
    let sight: { rate: number; pos: Vec3Tuple } | null = null;
    if (pv) {
      const per = perceive(
        { archetype: this.actor.model.variant.archetype, pos: this.pos, yaw: this.gaze(), bodyYaw: this.yaw, tuning: a, searchAt: null, band: this.band(), beam: this.beamNow() },
        { pos: pv.pos, movement: pv.movement, hidden: pv.hidden, scale: pv.scale, reared: pv.reared === true },
        { light: env.light(), occluded: env.occluded, ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      this.perception = per;
      if (per.rate >= NOTICE_FLOOR) sight = { rate: per.rate, pos: [pv.pos[0], pv.pos[1], pv.pos[2]] };
    }
    this.meter.update(dt, sight);
    this.heard = false;
    // ---- Aware: the state events (barks, the HUD eye, the detection on alert).
    const was = tw.aiState;
    tw.aware = nextAware(this.meter.value, tw.aware);
    const now = tw.aiState;
    if (now !== was) this.onTransition({ from: was, to: now, reason: sight ? 'seen' : now === 'patrol' || now === 'idle' ? 'calmed' : 'heard' }, pv);
    const aware = tw.aware !== 'calm';
    // ---- The look-back schedule (held while he is aware or has arrived).
    tw.clock.hold = aware || tw.ended;
    for (const e of tw.clock.step(dt)) {
      if (e.type === 'tell') tw.tellSide = (hashSeed(`tell:${this.spec.id}:${e.index}`) & 1) === 0 ? 1 : -1;
      if (e.type === 'look') tw.lookYaw = wrapAngle(this.yaw + Math.PI);
      if (e.type === 'resume') tw.lookYaw = null;
      this.bus.emit('tail:look', { id: this.spec.id, phase: e.type, index: e.index, pos: [...this.pos] as Vec3Tuple, yaw: Number(this.yaw.toFixed(3)) });
    }
    // ---- Move.
    this.prev = [...this.pos];
    let motion: HumanMotion;
    const faceTo = (want: number, rest: 'idle' | 'look'): HumanMotion => {
      const diff = Math.abs(wrapAngle(want - this.yaw));
      const r = turnToward(this.yaw, want, FOLLOW.turnRate, dt);
      this.yaw = r.yaw;
      this.turn = diff > 0.02 ? r.turn : 0;
      this.mode = diff > 0.45 ? 'turn' : 'idle';
      return diff > 0.45 ? { state: 'turn', turn: r.turn } : { state: rest, turn: this.turn };
    };
    const lk = this.meter.lastKnown;
    if (aware && lk && hypot2(lk, this.pos) > 0.05) motion = faceTo(bearing(this.pos, lk), 'idle');
    else if (aware || tw.ended) {
      this.mode = 'idle';
      this.turn = 0;
      motion = { state: 'idle', turn: 0 };
    } else if (tw.phase === 'look' && tw.lookYaw !== null) motion = faceTo(tw.lookYaw, 'look');
    else {
      // Walking on (the tell slows him); a new route point once he reached the one he walked to.
      if (this.follower.done && tw.goal) {
        if (tw.arrive()) {
          this.bus.emit('tail:end', { id: this.spec.id, pos: [...this.pos] as Vec3Tuple, ...(tw.spec.handover ? { handover: { ...tw.spec.handover } } : {}) });
          this.follower.setPath(null);
        } else if (tw.goal) this.plan(tw.goal);
      }
      if (tw.goal && !this.follower.done) {
        const st = this.follower.step(this.pos, this.yaw, dt, this.walkSpeed * tw.pace);
        this.pos = st.pos;
        this.yaw = st.yaw;
        this.mode = st.mode;
        this.turn = st.turn;
        motion = st.mode !== 'walk' ? { state: 'turn', turn: st.turn } : { state: 'walk', speed: Math.max(0.3, st.speed), turn: st.turn };
      } else {
        this.mode = 'idle';
        this.turn = 0;
        motion = { state: 'idle', turn: 0 };
      }
      motion.headTurn = tw.headTurn;
    }
    motion.lookUp = this.lookUp.pitch;
    motion.idle = null;
    this.stickToFloor();
    this.arrived = this.follower.done;
    this.place();
    this.body?.setFeet(this.pos[0], this.pos[1], this.pos[2]);
    this.actor.update(dt, motion);
    this.updateTorch();
    this.cone.step(this.pos, this.gaze(), now, env.occluded, this.band().down);
  }

  /**
   * P3-011: one step of an ambient walker: his route and his seat, nothing seen or heard (the meter stays empty), no attack,
   * no idle acts, no state events (no barks).
   */
  private stepAmbient(dt: number): void {
    this.perception = null;
    this.meter.update(dt, null);
    this.brain.tick(dt, { meter: 0, lastKnown: null, heard: false, pos: this.pos, arrived: this.arrived, unseenFor: Infinity });
    const c = this.brain.command;
    if (c.goalSerial !== this.serial) {
      this.serial = c.goalSerial;
      this.plan(c.goal);
    }
    this.prev = [...this.pos];
    const motion = this.seatMotion(dt, c) ?? this.move(dt, c);
    motion.idle = null;
    this.stickToFloor();
    this.arrived = c.goal === null || this.follower.done;
    this.place();
    this.body?.setFeet(this.pos[0], this.pos[1], this.pos[2]);
    this.actor.update(dt, motion);
  }

  /** P2-025: the drawn jet from the nozzle in his hand (world) to the stream's landing point, after the body is placed. */
  private updateHose(): void {
    if (!this.hose || !this.nozzle) return;
    const stream = this.stream;
    if (!stream) {
      this.hose.object.visible = false;
      return;
    }
    const socket = this.actor.model.sockets.handR;
    this.actor.object.updateMatrixWorld(true);
    const p = this.tmp.copy(this.nozzle.pos);
    socket.localToWorld(p);
    const q = socket.getWorldQuaternion(this.hoseQ);
    const d = this.hoseDir.copy(this.nozzle.dir).applyQuaternion(q);
    this.hose.update(p, d, stream, this.age);
  }
  private readonly hoseQ = new THREE.Quaternion();
  private readonly hoseDir = new THREE.Vector3();

  /**
   * P2-020: off stage between laps. The ride's clock runs (the bell, the next lap); the meter cools; nothing is seen or
   * heard; the body waits at the head of the lane, hidden.
   */
  private stepAway(dt: number): void {
    const bike = this.bike as BikeRider;
    this.meter.update(dt, null);
    this.prev = [...this.pos];
    this.perception = null;
    const ev = bike.step(dt, this.age, { stop: false, mount: false });
    this.onBikeEvents(ev);
    if (!bike.ride.away) {
      // He rides in this step.
      this.pos = [...bike.pos];
      this.prev = [...this.pos];
      this.yaw = bike.yaw;
      this.actor.object.visible = true;
      this.cone.setSuppressed(false);
    }
    this.place();
    this.body?.setFeet(this.pos[0], this.pos[1], this.pos[2]);
  }

  /** P2-020: one step of the ride while he is on stage (riding, braking, stepping off, on foot, getting back on). */
  private stepBikeRide(dt: number): void {
    const bike = this.bike as BikeRider;
    const home = this.brain.cfg.home.pos;
    const calm = this.brain.state === 'idle';
    const mount = bike.ride.phase === 'onfoot' && calm && this.arrived && hypot2(this.pos, home) < 0.35;
    const ev = bike.step(dt, this.age, { stop: !calm, mount });
    if (bike.ride.phase === 'dismounting' && !this.side) this.side = bike.sideSpot();
    this.onBikeEvents(ev);
  }

  private onBikeEvents(ev: BikeEvent[]): void {
    const bike = this.bike as BikeRider;
    for (const e of ev) {
      const at: Vec3Tuple = [...bike.pos];
      this.bus.emit('ai:bike', { id: this.spec.id, phase: e.type, lap: e.lap, pos: at });
      if (e.type === 'bell') this.bus.emit('sfx:play', { id: 'sfx_bicycle_bell', pos: [at[0], at[1] + 1, at[2]] });
      else if (e.type === 'enter') this.bus.emit('sfx:play', { id: 'sfx_bicycle_pass', pos: [at[0], at[1] + 0.5, at[2]] });
      else if (e.type === 'dismounted') {
        // On foot now: home is beside the bike; whatever the brain wants (a point to investigate, home) is planned from here.
        const side = this.side ?? bike.sideSpot();
        this.pos = [...side.pos];
        this.brain.setHome(side.pos, side.yaw);
        this.serial = -1;
        this.arrived = false;
      } else if (e.type === 'mounted') {
        this.side = null;
        this.pos = [...bike.pos];
        this.yaw = bike.yaw;
      } else if (e.type === 'exit') {
        this.side = null;
        this.pos = [...bike.pos];
        this.prev = [...this.pos];
        this.yaw = bike.yaw;
        this.actor.object.visible = false;
        this.cone.setSuppressed(true);
        this.meter.calm(0);
        // Calm and at home at the head of the lane for the next lap.
        this.brain.setHome(this.pos, this.yaw);
      }
    }
  }

  /** P2-020: the pose while the bike places him: pedalling, braking, stepping off to the side, stepping back on. */
  private bikeMotion(): HumanMotion {
    const bike = this.bike as BikeRider;
    const r = bike.ride;
    this.mode = 'idle';
    this.turn = 0;
    if (r.phase === 'riding' || r.phase === 'braking') {
      this.pos = [...bike.pos];
      this.yaw = bike.yaw;
      return { state: 'ride', speed: r.speed };
    }
    const side = this.side ?? bike.sideSpot();
    if (r.phase === 'dismounting') {
      // A beat with the feet still on the pedals, then a sideways step off.
      const k = smoothK((r.t - 0.3) / Math.max(0.1, r.cfg.dismount - 0.3));
      this.pos = [bike.pos[0] + (side.pos[0] - bike.pos[0]) * k, bike.pos[1], bike.pos[2] + (side.pos[2] - bike.pos[2]) * k];
      this.yaw = bike.yaw;
      return r.t < 0.3 ? { state: 'ride', speed: 0 } : { state: 'turn', turn: 0 };
    }
    // Mounting: a step back over the frame, then the ride pose.
    const k = smoothK(r.t / Math.max(0.1, r.cfg.mount * 0.6));
    this.pos = [side.pos[0] + (bike.pos[0] - side.pos[0]) * k, bike.pos[1], side.pos[2] + (bike.pos[2] - side.pos[2]) * k];
    this.yaw = bike.yaw;
    return k < 1 ? { state: 'turn', turn: 0 } : { state: 'ride', speed: 0 };
  }

  /** P7-320: a collider between his shoe and the rat, or a ceiling within 25 cm over it (a slot, under a cabinet). */
  private shoeBlocked(rat: Vec3Tuple, env: GuardEnv): boolean {
    const low: Vec3Tuple = [rat[0], rat[1] + 0.06, rat[2]];
    return env.occluded([this.pos[0], this.pos[1] + 0.1, this.pos[2]], low) || env.occluded(low, [rat[0], rat[1] + 0.25, rat[2]]);
  }

  /** Close to a rat he can reach: stands his ground and turns to face it (the stomp or the grab starts from here). */
  private faceRat(dt: number, pv: PlayerView): HumanMotion {
    // Turn a little past the rat: the stomping foot is the right one, so it lands on the rat when he looks slightly to its left.
    const want = bearing(this.pos, pv.pos) + AIM_OFFSET;
    const diff = Math.abs(wrapAngle(want - this.yaw));
    const r = turnToward(this.yaw, want, FOLLOW.turnRate * 1.4, dt);
    this.yaw = r.yaw;
    this.turn = r.turn;
    this.mode = diff > 0.45 ? 'turn' : 'idle';
    return diff > 0.45 ? { state: 'turn', turn: r.turn } : { state: 'idle', turn: r.turn };
  }

  /** Pose while an attack runs: the stomp timeline, or the reach of a grab. The body stays put. */
  private attackMotion(pv?: PlayerView | null): HumanMotion {
    this.mode = 'idle';
    this.turn = 0;
    if (this.attack.phase === 'grab' || (this.caught && this.caughtHow === 'grab')) {
      // Face the rat and reach for it.
      if (pv) this.yaw = turnToward(this.yaw, bearing(this.pos, pv.pos), FOLLOW.turnRate * 1.5, 1 / 60).yaw;
      return { state: 'reach', amount: 1, target: { z: Math.min(0.5, Math.max(0.2, pv ? hypot2(pv.pos, this.pos) : 0.3)), y: 0.05 } };
    }
    return { state: 'stomp', stompZ: COMBAT.landZ };
  }

  private onTransition(t: { from: string; to: string; reason: string }, pv: PlayerView | null): void {
    if (t.reason === 'seen') this.stirredBy = 'seen';
    // P6-047: he gave up a rat he could not reach: calm, and blind to it for a few seconds while he walks back to work.
    if (t.reason === 'out_of_reach') {
      this.meter.calm(0);
      this.shrugT = REACH_SHRUG;
      this.reachBlocked = false;
    }
    this.bus.emit('ai:state', { id: this.spec.id, from: t.from, to: t.to, reason: t.reason, ...this.barkTag });
    if (t.to !== 'alert' && t.to !== 'search') this.chased = false;
    if (t.to === 'alert') {
      // A re-spot after a search that followed a chase is not a new detection; a search a mission tipped him off to is not a chase.
      const respot = t.from === 'search' && this.chased;
      this.chased = true;
      if (!respot) {
        // The raw event the mission runtime counts as a detection (M01 pups use it too).
        this.bus.emit('mission:event', { type: 'detected', data: { by: this.spec.id } });
        this.bus.emit('sfx:play', { id: 'sfx_stinger_detected', pos: [this.pos[0], this.pos[1] + 1, this.pos[2]] });
        this.onAlert?.(this, pv ? [pv.pos[0], pv.pos[1], pv.pos[2]] : (this.meter.lastKnown ?? this.pos));
      }
      // P2-029: the pup was spotted (M07's optional "Kobu is never spotted"). P2-030: only a real sighting of him counts: he
      // is in sight and it was his sight that filled the meter (the focus), not any alert while he happened to be in view.
      // A clear sight of him beside the rat in the last moments counts too (his own rate at least `ESCORT_SEEN.rate`).
      const ep = this.escortPerception;
      const clear = (ep !== null && sighted(ep) && ep.rate >= NOTICE_FLOOR && this.focus === 'escort') || this.age - this.escortClearAt <= ESCORT_SEEN.memory;
      // P5-023: which escort (Ginko loses a pip when it is her).
      const who = ep && this.focus === 'escort' && this.focusEscort ? this.focusEscort : this.escortClearId;
      if (clear) this.bus.emit('mission:event', { type: 'escort_spotted', data: { by: this.spec.id, ...(who ? { id: who } : {}) } });
    }
    // Gave up searching: back to work calm, so the return walk is not met by a half full meter.
    if (t.from === 'search' && t.to === 'return') this.meter.calm(0.1);
    // P4-087: the same after an investigation that found nothing (not a chore). With a half full meter he went straight back to
    // suspicious, faced the rat, refilled to investigate and looked round the same spot again, for ever (M24's old cook stood
    // under a still rat on the counter for 120 s, barking every few seconds).
    if (t.from === 'investigate' && t.to === 'return' && t.reason === 'searched') this.meter.calm(0.1);
  }

  /**
   * P3-016: he caught a pup (an escort that is `taken`): it is carried off (`escort:grabbed`, the group escort loses it and
   * a mission hears `mission:event` `pup_lost`). The run goes on: he holds the catch pose, then stands down as after any
   * catch nobody acts on.
   */
  private onTaken(how: 'stomp' | 'grab', t: EscortTarget): void {
    this.caught = true;
    this.caughtHow = how;
    this.focus = 'player';
    this.focusEscort = null;
    this.bus.emit('escort:grabbed', { id: t.id, by: this.spec.id, how });
    // P5-023: Ginko (an `ally` target) is no pup: her owner fails the mission on the grab ("Ginko is hurt").
    if (!t.ally) this.bus.emit('mission:event', { type: 'pup_lost', data: { id: t.id, by: this.spec.id, how } });
  }

  private onCaught(how: 'stomp' | 'grab', pv: PlayerView | null, escort: string | null = null): void {
    this.caught = true;
    this.caughtHow = how;
    this.bus.emit('ai:caught', { id: this.spec.id, how });
    this.bus.emit('sfx:play', { id: 'sfx_stinger_fail', pos: pv ? [pv.pos[0], pv.pos[1] + 0.2, pv.pos[2]] : [this.pos[0], 0.2, this.pos[2]] });
    // The mission runtime turns this into a failed mission with reason `caught`.
    this.bus.emit('mission:event', { type: 'caught', data: { by: this.spec.id, how, ...(escort ? { escort } : {}) } });
  }

  /** Standing on the spot he searches, within reach of a rat that is on (or very near) it. */
  private foundBySearch(at: Vec3Tuple, pv: PlayerView, env: GuardEnv): boolean {
    if (hypot2(this.pos, pv.pos) > SEARCH_REVEAL_RADIUS || hypot2(at, pv.pos) > SEARCH_SPOT_RADIUS) return false;
    if (Math.abs(pv.pos[1] - this.pos[1]) > 0.5) return false;
    // A rat that is tucked into a hiding place is only found by a guard that faces it.
    if (pv.hidden && !facesPoint(this.yaw, this.pos, pv.pos)) return false;
    const eye: Vec3Tuple = [this.pos[0], this.pos[1] + this.tuning.eyeHeight, this.pos[2]];
    return !env.occluded(eye, [pv.pos[0], pv.pos[1] + 0.06, pv.pos[2]]);
  }

  /** Hide spots and corners near where the rat was last known that he can walk to, nearest first. */
  private pickSearchSpots(env: GuardEnv): Vec3Tuple[] {
    const origin = this.meter.lastKnown ?? this.pos;
    const nav = this.nav;
    // A guard cannot stand in a hide spot under a table or inside a pocket, but he can stand beside it and look in.
    const reachable = (c: SearchCandidate): boolean => {
      if (!nav) return true;
      const path = nav.findPath(this.pos, c.pos);
      const end = path?.[path.length - 1];
      return !!end && hypot2(end, c.pos) < (c.kind === 'hide' ? 1.1 : 0.7);
    };
    const chosen = chooseSearchSpots(origin, env.searchSpots?.() ?? [], reachable);
    this.lastSpots = chosen.map((c) => [c.pos[0], c.pos[1], c.pos[2]] as Vec3Tuple);
    return this.lastSpots.map((p) => [...p] as Vec3Tuple);
  }

  /** Path to a goal along the navmesh (straight line without one). A goal inside furniture goes to the nearest walkable spot. */
  private plan(goal: Vec3Tuple | null): void {
    if (!goal) return void this.follower.setPath(null);
    if (!this.nav) return void this.follower.setPath([this.pos, goal]);
    let path = this.nav.findPath(this.pos, goal);
    if (!path) {
      const near = this.nav.closestPoint(goal);
      if (near) path = this.nav.findPath(this.pos, near);
    }
    // P3-011: walking to his seat (a stool by a machine, a chair at a desk), the last bit off the navmesh goes straight to it.
    const seat = this.seatSpec;
    const end = path?.[path.length - 1];
    if (path && end && seat && hypot2(goal, seat.pos) < 0.05 && hypot2(end, seat.pos) > 0.02 && hypot2(end, seat.pos) < 0.9) path = [...path, [seat.pos[0], end[1], seat.pos[2]]];
    this.follower.setPath(path);
  }

  /**
   * Feet follow the floor under them: the navmesh heights are voxel rounded (a floor at 0 reads 0.05) and a path keeps the
   * height of the points it was asked for, so the real height comes from a ray down onto the world colliders.
   */
  private stickToFloor(): void {
    if (!this.physics) return;
    // P2-034: his stool stands where he sits (a ray down from his hips would land on its seat or post).
    if (this.seatSpec && hypot2(this.pos, this.seatSpec.pos) < SEAT.reach + 0.1) return;
    const hit = this.physics.raycastWorld({ x: this.pos[0], y: this.pos[1] + 0.4, z: this.pos[2] }, { x: 0, y: -1, z: 0 }, 0.9, false);
    if (hit && Math.abs(hit.point.y - this.pos[1]) > 0.02) this.pos = [this.pos[0], hit.point.y, this.pos[2]];
  }

  /**
   * His gaze band now (P2-065): normal or looking up while calm; once he is after something (suspicious, investigating,
   * chasing, searching) he also looks down at the floor round his shoes. Only a calm guard has the blind ring at his feet.
   */
  band(): { down: number; up: number } {
    const s = this.tailWalk ? this.tailWalk.aiState : this.brain.state;
    // P3-012: checking a lamp overhead he looks up too.
    return humanBand(this.lookUp.active || this.work?.kind === 'lamp', !(s === 'idle' || s === 'patrol' || s === 'return') || this.brain.command.searchAt !== null);
  }

  private move(dt: number, c: BrainCommand): HumanMotion {
    // P2-065: a calm guard who looks up at a noise from above stops where he is and turns toward it (his route waits).
    const calm = c.state === 'idle' || c.state === 'patrol' || c.state === 'return';
    const up = this.lookUp.at;
    if (calm && up && hypot2(this.pos, up) > 0.05) {
      const want = bearing(this.pos, up);
      const diff = Math.abs(wrapAngle(want - this.yaw));
      const r = turnToward(this.yaw, want, FOLLOW.turnRate, dt);
      this.yaw = r.yaw;
      this.turn = diff > 0.02 ? r.turn : 0;
      this.mode = diff > 0.45 ? 'turn' : 'idle';
      return diff > 0.45 ? { state: 'turn', turn: r.turn } : { state: 'idle', turn: this.turn };
    }
    if (c.goal && !this.follower.done) {
      const run = c.chase;
      const s = this.follower.step(this.pos, this.yaw, dt, run ? Math.max(COMBAT.chaseSpeed, this.walkSpeed) : this.walkSpeed);
      this.pos = s.pos;
      this.yaw = s.yaw;
      this.mode = s.mode;
      this.turn = s.turn;
      if (s.mode !== 'walk') return { state: 'turn', turn: s.turn };
      return run ? { state: 'run', speed: Math.max(0.3, s.speed), turn: s.turn } : { state: 'walk', speed: Math.max(0.3, s.speed), turn: s.turn };
    }
    // Standing: turn toward what the brain wants him to face, otherwise keep the heading.
    if (c.face !== null) {
      const diff = Math.abs(wrapAngle(c.face - this.yaw));
      if (diff > 0.02) {
        const r = turnToward(this.yaw, c.face, FOLLOW.turnRate, dt);
        this.yaw = r.yaw;
        this.turn = r.turn;
        // A big turn steps in place; a small one just swivels.
        if (diff > 0.45) {
          this.mode = 'turn';
          return { state: 'turn', turn: r.turn };
        }
      } else this.turn = 0;
    } else this.turn = 0;
    this.mode = 'idle';
    return { state: c.lookAround ? 'look' : 'idle', turn: this.turn };
  }

  private readonly idleCtx: IdleContext = { ok: false, counter: null, force: null };
  private readonly idleCounter = { x: 0, y: 0, z: 0 };
  /**
   * P2B-031: what his arm idles may do now. Calm (not suspicious, investigating, chasing or searching) allows one; the route point
   * he waits at may offer a counter to wipe (world point, turned into his root frame). Written after his move, read only by the
   * animator: nothing here feeds perception.
   */
  private idleContext(): IdleContext {
    const ctx = this.idleCtx;
    // P3-009: sweeping up a spill plays the broom act (held) whatever his state allows otherwise.
    const sweep = this.brain.command.sweep && !this.caught;
    ctx.ok = !this.caught && (idleAllowedInAi(this.brain.state) || sweep);
    ctx.force = sweep ? 'sweep' : null;
    ctx.counter = null;
    const c = this.brain.dwellPoint?.idle?.counter;
    if (ctx.ok && c) {
      const dx = c[0] - this.pos[0];
      const dz = c[2] - this.pos[2];
      const cs = Math.cos(this.yaw);
      const sn = Math.sin(this.yaw);
      this.idleCounter.x = dx * cs - dz * sn;
      this.idleCounter.y = c[1] - this.pos[1];
      this.idleCounter.z = dx * sn + dz * cs;
      ctx.counter = this.idleCounter;
    }
    return ctx;
  }

  /** Puts the visual root on the logical position (the model faces +z, so `rotation.y` is the yaw). */
  private place(): void {
    this.actor.object.position.set(this.pos[0], this.pos[1], this.pos[2]);
    this.actor.object.rotation.y = this.yaw;
    this.actor.object.updateMatrixWorld(true);
  }

  /** Render frame: the visual root between the previous and the current step. */
  sync(alpha: number): void {
    const k = Math.min(1, Math.max(0, alpha));
    this.tmp.set(this.prev[0] + (this.pos[0] - this.prev[0]) * k, this.prev[1] + (this.pos[1] - this.prev[1]) * k, this.prev[2] + (this.pos[2] - this.prev[2]) * k);
    this.actor.object.position.copy(this.tmp);
    this.cone.place(this.tmp.x, this.tmp.y, this.tmp.z);
    if (this.bike) {
      this.bike.sync(alpha);
      if (this.bike.ride.mounted) this.actor.object.rotation.y = this.bike.object.rotation.y;
    }
    if (this.torch) this.updateTorch();
    this.updateHose();
    this.placeWash();
  }

  /** P7-294: the look cone on his eyes (render frame), its strength the head lift, red when something stirred him. */
  private placeWash(): void {
    const w = this.wash;
    if (!w) return;
    const sc = this.scan;
    const on = !!sc && sc.phase === 'look' && this.seated && !this.ambient;
    w.strength = on ? this.countLift : 0;
    w.heat = sc?.why === 'heard' || sc?.why === 'seen' ? 1 : 0;
    this.actor.object.updateMatrixWorld(true);
    w.place(this.actor.model.sockets.head);
  }

  info(): GuardInfo {
    const per = this.perception;
    const a = this.tuning;
    const sees = !!per && sighted(per) && per.rate >= NOTICE_FLOOR;
    return {
      id: this.spec.id,
      archetype: this.spec.archetype,
      pos: [Number(this.pos[0].toFixed(3)), Number(this.pos[1].toFixed(3)), Number(this.pos[2].toFixed(3))],
      yaw: Number(this.gaze().toFixed(3)),
      bodyYaw: Number(this.yaw.toFixed(3)),
      state: this.tailWalk ? this.tailWalk.aiState : this.brain.state,
      meter: Number(this.meter.value.toFixed(3)),
      lastKnown: this.meter.lastKnown ? [...this.meter.lastKnown] : null,
      goal: this.brain.command.goal ? [...this.brain.command.goal] : null,
      sees,
      zone: sees ? (per?.zone ?? 'none') : 'none',
      blind: this.blindT > 0 ? 'peppered' : (per?.reason ?? 'out_of_range'),
      rate: Number((per?.rate ?? 0).toFixed(4)),
      cone: { half: a.visionHalfAngleDeg, range: a.visionRange, periphHalf: a.peripheralHalfAngleDeg, periphRange: a.peripheralRange },
      stateTime: Number(this.brain.stateTime.toFixed(2)),
      age: Number(this.age.toFixed(3)),
      legs: this.mode,
      turn: Number(this.turn.toFixed(2)),
      attack: this.attack.phase,
      attackT: Number(this.attack.t.toFixed(2)),
      stompSpot: this.attack.spot ? [Number(this.attack.spot[0].toFixed(3)), Number(this.attack.spot[1].toFixed(3)), Number(this.attack.spot[2].toFixed(3))] : null,
      caught: this.caught,
      lookUp: { left: Number(this.lookUp.left.toFixed(2)), at: this.lookUp.at ? [...this.lookUp.at] : null },
      headPitch: Number(this.headPitchDeg().toFixed(1)),
      band: this.band(),
      searchAt: this.brain.command.searchAt ? [...this.brain.command.searchAt] : null,
      searchSpots: this.lastSpots.map((p) => [...p] as Vec3Tuple),
      chore: this.brain.choreNow ? { at: r3(this.brain.choreNow.at), spot: r3(this.brain.choreNow.spot), sweeping: this.brain.command.sweep, idle: this.actor.anim.idleAct.act } : null,
      beam: Number((per?.beam ?? 0).toFixed(3)),
      flashlight: this.torch ? { on: this.torch.on, pos: r3(this.torch.source.pos), dir: r3(this.torch.source.dir ?? [0, 0, 1]), calls: this.torch.drawCalls } : null,
      bike: this.bike
        ? { phase: this.bike.ride.phase, lap: this.bike.ride.lap, s: Number(this.bike.ride.s.toFixed(3)), length: Number(this.bike.lane.length.toFixed(3)), speed: Number(this.bike.ride.speed.toFixed(3)), nextStart: Number(this.bike.ride.nextStart.toFixed(3)) }
        : null,
      away: !!this.bike?.ride.away,
      ...(this.seatSpec ? { seated: this.seated } : {}),
      ...(this.ambient ? { ambient: true } : {}),
      ...(this.glance && this.glanceNow
        ? { counting: { up: this.looksUp(), lift: Number(this.countLift.toFixed(3)), window: this.glanceNow.window.index, start: Number((this.glanceNow.window.start + this.glanceOff).toFixed(3)), end: Number((this.glanceNow.window.end + this.glanceOff).toFixed(3)), eyesDown: this.eyesDown(), why: this.countWhy(), left: Number(this.countLeft().toFixed(2)) } }
        : {}),
      ...(this.scan
        ? {
            scan: {
              phase: this.scan.phase,
              beat: Number(this.scan.beatW.toFixed(3)),
              sweep: Number(this.scan.yaw.toFixed(3)),
              tall: Number(this.scan.tallW.toFixed(3)),
              t: Number(this.scan.t.toFixed(2)),
              wash: this.wash ? (({ drawn, strength, heat, yaw }) => ({ drawn, strength, heat, yaw }))(this.wash.describe()) : null,
            },
          }
        : {}),
      escort: this.escortPerception ? escortSight(this.escortPerception) : null,
      focus: this.focus,
      ...(this.hose ? { hose: this.stream ? { ...this.stream, from: [...this.stream.from] as [number, number], to: [...this.stream.to] as [number, number] } : null } : {}),
      work: this.work ? { kind: this.work.kind, t: Number(this.work.t.toFixed(2)), pose: this.work.pose().state, holding: this.work.holding } : null,
      ...(this.sprays ? { spray: { t: Number(this.sprayT.toFixed(2)), since: Number((this.age - this.sprayAt).toFixed(2)) } } : {}),
      ...(this.tailWalk
        ? {
            tail: {
              phase: this.tailWalk.phase,
              look: this.tailWalk.clock.index,
              untilLook: Number(this.tailWalk.clock.untilLook.toFixed(2)),
              next: this.tailWalk.next,
              ended: this.tailWalk.ended,
              aware: this.tailWalk.aware,
              headTurn: Number(this.tailWalk.headTurn.toFixed(3)),
            },
          }
        : {}),
      ...(this.sleeper
        ? { sleep: { phase: this.sleeper.phase, wake: Number(this.sleeper.meter.value.toFixed(3)), snoring: this.sleeper.snoring, look: Number(this.sleeper.lookLeft.toFixed(2)), shouted: this.sleeper.shouted } }
        : {}),
      peppered: Number(this.blindT.toFixed(3)),
      pepperGain: { heard: Number(this.pepperGain.heard.toFixed(4)), seen: Number(this.pepperGain.seen.toFixed(4)) },
    };
  }

  /** The head's forward as drawn (deg above horizontal, + up): the model faces +z, so the head bone's local +z. */
  headPitchDeg(): number {
    const head = this.actor.model.bones?.head;
    if (!head) return 0;
    head.updateWorldMatrix(true, false);
    const e = head.matrixWorld.elements;
    const fx = e[8] ?? 0;
    const fy = e[9] ?? 0;
    const fz = e[10] ?? 0;
    const len = Math.hypot(fx, fy, fz) || 1;
    return (Math.asin(Math.max(-1, Math.min(1, fy / len))) * 180) / Math.PI;
  }

  dispose(): void {
    this.offBus();
    this.dropHeldBait();
    this.shadow.dispose();
    this.cone.dispose();
    this.body?.dispose();
    this.torchOff?.();
    this.torch?.dispose();
    if (this.torchLight) this.carriers?.give(this.torchLight);
    this.bike?.dispose();
    this.hose?.dispose();
    this.wash?.dispose();
    this.object.removeFromParent();
    this.actor.object.removeFromParent();
    this.actor.dispose();
  }
}
