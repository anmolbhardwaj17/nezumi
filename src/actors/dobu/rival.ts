import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { FightBody, FightHit, FightTarget } from '../../systems/fight';
import type { SqueezeGap } from '../../systems/squeeze';
import type { RatGrid, GridPath, GridRules } from '../../world/nav/ratGrid';
import { makeRatGround } from '../player/ratGround';
import { makeTailCollide } from '../player/tailCollide';
import { COSMETIC_MAKERS, RAT_VARIANTS, RatAnimator, RatModel, resolveRatParams, type RatMotion, type RatParams } from '../rat';
import type { GroundFn } from '../rat/feet';
import { SkinnedOccluder, type ActorOccluder } from '../../render/actorOccluders';
import type { Trail } from '../ai/follower';
import { advanceStation, firstBlock, shouldLose, tailPick, tailSpeed, ThiefRun, type RoutePoint } from './chase';
import { FightBrain, type BrainEvent, type BrainIntent, type FightGroup, type FightPhase } from './fightBrain';
import { DOBU, type RivalKind } from './tuning';
import type { LightSource } from '../../systems/light';
import type { MaskingZone, Stimulus } from '../ai/hearing';
import type { Movement } from '../ai/tuning';
import type { AiState } from '../ai/brain';
import { ConeView } from '../ai/coneView';
import type { Beam } from '../ai/beam';
import { CAMP, CampMind, LampFlicker, PatrolRoute, PatrolWalker, campTuning, lampBeam, sweepYaw, type CampAct, type CampPeer, type LampPhase } from './camp';
import { makeSentryHeadgear, SentryLampLight, type SentryHeadgear, type SentryLampPool } from './sentryLamp';
import { TAKEDOWN, TakedownStun, type StunPhase, type TakedownSubject } from '../../systems/takedown';
import { SHIELD } from '../../systems/shield';


/** P5-012: a rat that met a perfect block is knocked back from Haru at this speed (m/s, it decays like any knockback). */
const PARRY_KNOCK = 0.9;
/**
 * P3-014 a Dobu-kai rival rat (GAME.md "Chapter 2 systems"; the move set is in `tuning.ts`): the shared rat rig with the
 * `dobu` variant, its own kinematic locomotion on the rat nav grid (`world/nav/ratGrid.ts`: walk, run, hop up 0.25 m, drop
 * 1 m, never a squeeze), simple senses (sight in a wide cone, a clear line from its eyes), and the fight brain
 * (`fightBrain.ts`). It is a `FightTarget` for Haru's bite and lunge and bites back through the bus
 * (`player:damage {n, source: 'bite:<id>' | 'lunge:<id>'}`; the region runtime asks the dodge first).
 *
 * Modes: `idle` (at home, the sight meter fills while it sees Haru), `hunt` (it knows where he is: the brain fights him
 * when it sees him, else it runs to where it saw him last), `blocked` (the only way to him is through a squeeze gap it is
 * too big for: it waits at the gap's mouth, `too_big`), `search` (at his last seen spot, looking round), `return` (lost
 * him: back home), `flee` (beaten: runs off), `gone`. It loses him when it has not seen him for `lose.unseen` s and has no
 * path to where it saw him last (GAME.md "Tail and lose").
 *
 * P3-015 two more modes: `tail` (keeps its own gap, 3 to 5 m, behind Haru on his trail; stops when he stops; never
 * attacks; waits before a segment it cannot do, a squeeze or a balance line; loses him by the same rule and then taunts
 * and walks home) and `run` (the thief's scripted run along authored points with a prop in the mouth, a lead kept on
 * Haru, `thief:lost` when he falls more than 8 m behind for 6 s, `thief:goal` at the end). Rules in `chase.ts`.
 *
 * No collider (like Kobu and the pups): it keeps off walls by the grid and off the other rats and Haru by itself.
 */
export type RivalMode = 'idle' | 'hunt' | 'blocked' | 'search' | 'return' | 'flee' | 'gone' | 'tail' | 'run' | 'patrol' | 'sentry' | 'wary' | 'investigate' | 'look' | 'down';

/** P5-006: the rival mode a camp act shows as (`rival:state`). */
const CAMP_MODE: Record<CampAct, RivalMode> = { patrol: 'patrol', watch: 'sentry', track: 'sentry', wary: 'wary', investigate: 'investigate', look: 'look', return: 'return', hunt: 'hunt', down: 'down', search: 'search' };

export interface RivalSpec {
  id: string;
  kind?: RivalKind;
  /** Feet and heading at the spawn (its home). */
  at: Vec3Tuple;
  yaw: number;
  /** The rats of a group share one attack token and one fight (default `dobu`). */
  group?: string;
  /** Starts knowing where Haru is (a fight lab, an ambush): hunts at once. */
  aware?: boolean;
  /**
   * P3-033: an aware rat first stands this long (s) facing Haru (M17's ambush: the stare down while the lines play), then
   * hunts. A hit ends the hold at once.
   */
  hold?: number;
  /** P3-015: tails Haru from the start, keeping `keep` m behind him on his trail (default seeded in 3.5 to 4.5 m). */
  tail?: { keep?: number };
  /**
   * P3-015: the thief's scripted run (starts at once from the first point; `aware` and `tail` are ignored). P3-035: `wait`
   * s standing at the first point before he sets off (a restart's breath), and `from`: he starts there instead and the rival
   * system puts a nav grid path from it (through `via`, M20's dropped capsule) to the first point in front of the route (M20's
   * grab, wherever Haru stood).
   */
  run?: { points: readonly RoutePoint[]; wait?: number; from?: Vec3Tuple; via?: readonly Vec3Tuple[] };
  /** P3-035: a bite or lunge only staggers him while he runs (M20's thief must get away: he is never beaten in the chase). */
  tough?: boolean;
  /** P3-015: a prop in the mouth (the thief's stolen capsule), in place of the look's mouth item. */
  carry?: 'capsule';
  /**
   * P5-006 camp stealth (GAME.md "Chapter 4 systems"): a patrol route, a loop through its corners (a two point route walks there
   * and back) walked at 1.0 m/s with a 2 s look at each corner, from `start` m along it. The rat sees and hears with the camp's
   * senses (`camp.ts`) and fills the shared detection meter.
   */
  route?: { points: readonly Vec3Tuple[]; start?: number; /** P5-011: the look at each corner (s, default `CAMP.patrol.pause` 2): a pacing grunt. */ pause?: number };
  /** P5-006: walks a body (`gap` m, default 0.6) behind rival `lead` on the lead's route: a patrol pair (they share an alarm). */
  pair?: { lead: string; gap?: number };
  /**
   * P5-006: a lookout on a tower (kind `sentry`): it never moves, swings its lighter lamp `sweep` rad either side of `yaw` every
   * `period` s, aimed `aim` m out on the floor at `floorY`, and its flame flickers on a `seed` (default its id).
   */
  sentry?: { sweep?: number; period?: number; aim?: number; seed?: string; floorY?: number };
  /** P5-006: stands its post (no route) with the camp's senses. */
  post?: boolean;
  /** P5-006: spawns down (stunned or asleep) for this many s (a body the camp finds; Infinity: until woken). */
  down?: number;
  /** P5-011: never taken down by a sneak bite (a boss). Sentries never are (they stand on towers). */
  noTakedown?: boolean;
  /** P5-028: its windups last at least this long (s): Gonzo's grunts (every strike in the boss fight telegraphed 0.8 s or more). */
  minTell?: number;
}

/** What a rival reads of Haru each step. */
export interface FoeView {
  pos: Vec3Tuple;
  yaw: number;
  hidden: boolean;
  /** Knocked out (the fight is lost for him). */
  out: boolean;
  /** Crawling through a squeeze gap (a Dobu-kai rat cannot follow: too big). */
  squeezing?: boolean;
  /** Rolling (his dodge): a strike that misses him while he rolls was dodged. */
  dodging?: boolean;
  /** P3-015: his horizontal speed (m/s), the tail's feed forward. */
  speed?: number;
  /** P5-006: how he moves now (still, sneak, walk, sprint: the camp's eyes) and whether he is reared up. */
  movement?: Movement;
  reared?: boolean;
}

export interface RivalEnv {
  bus: EventBus<GameEvents>;
  physics: PhysicsWorld;
  scene: THREE.Object3D;
  grid(): RatGrid | null;
  foe(): FoeView | null;
  /** The other rivals (separation). */
  others(): readonly RivalRat[];
  /** The region's squeeze gaps (a rat that sees Haru crawl into one waits at its mouth). */
  gaps: readonly SqueezeGap[];
  /** P3-015: Haru's trail as the rival system records it (tailing rats walk it), or null. */
  trail(): Trail | null;
  /** P5-006 camp: Haru's light now (0 dark to 1 lit; the 10 Hz sample). Default 0.5. */
  light?(): number;
  /** P5-006 camp: the region's sentry lamp pool and the stealth light registry. */
  lamps?: SentryLampPool | null;
  addLight?(src: LightSource): () => void;
  /** P5-006 camp: the floor height (a sentry's cone and aim), and whether the floor cones are shown. */
  floorY?: number;
  cones?(): boolean;
  /** P5-006: the cones' colour factor (the guards' rule: 1 / the region's night exposure boost). */
  coneTint?: number;
  /**
   * P5-012: Haru's bottle-cap shield judges a strike of `kind` from this rat (at `from`, its feet) before any damage:
   * `block` (spent on the cap), `perfect` (a perfect block: this rat staggers) or `none` (the damage goes on).
   */
  guard?(kind: 'bite' | 'lunge', from: Vec3Tuple, by: string): 'none' | 'block' | 'perfect';
  /**
   * P5-027: the speed factor of its moves with the feet here (the arena's flood: x0.6 wading); applied to the steered moves
   * (hunt, fight, flee, tail), not to a scripted route's kinematic steps. Default 1.
   */
  speedMul?(feet: Vec3Tuple): number;
  /** P7-185: a model of this look built ahead with the region's load (`ActorStandIns.takeRival`), or null to build one. */
  takeModel?(kind: RivalKind, carry?: RivalSpec['carry']): RatModel | null;
}

export interface RivalInfo {
  id: string;
  kind: RivalKind;
  group: string;
  mode: RivalMode;
  pos: Vec3Tuple;
  yaw: number;
  speed: number;
  meter: number;
  sees: boolean;
  phase: FightPhase;
  attack: string | null;
  t: number;
  /** Seconds until the strike starts (in a windup), else null: the telegraph a player reads. */
  strikeIn: number | null;
  health: number;
  max: number;
  token: boolean;
  alive: boolean;
  /** Distance to Haru (m), or null. */
  dist: number | null;
  /** Why it cannot reach Haru (`too_big`: only a squeeze gap leads to him), and that gap. */
  blocked: string | null;
  gap: string | null;
  unseen: number;
  hits: number;
  bitHaru: number;
  /** Strikes Haru rolled out of. */
  dodged: number;
  /** P5-012: strikes spent on Haru's shield, and strikes it lost to a perfect block. */
  shieldBlocked: number;
  parried: number;
  /** P4-067: stunned by a lunge (the finisher window) and its seconds left; the coat's flash drawn now; seconds since a hit. */
  stunned: boolean;
  stun: number;
  flash: { kind: 'none' | 'hit' | 'telegraph' | 'guard'; k: number };
  hitAgo: number | null;
  /** P4-082: braced against bites now (a bite is blocked), and the bites it blocked. */
  guard: boolean;
  blocks: number;
  /** P4-067: fighting Haru now (the soft lock and the target ring take it). */
  engaged: boolean;
  /** P3-015 tail: its own gap, the gap now along the trail, its station, what blocks it (null: none). */
  tail: { keep: number; gap: number; station: number; on: boolean; block: string | null; blockAt: Vec3Tuple | null } | null;
  /** P3-015 thief run: arc and length of the route, Haru's place on it, how far behind he is, the far timer, lost, done. */
  run: { s: number; length: number; foeS: number; behind: number; speed: number; farT: number; lost: boolean; done: boolean; points: RoutePoint[] } | null;
  /** P7-185: its body is drawn (false while a new rat waits for its settle, or gone). */
  shown?: boolean;
  /** P5-006 camp senses and act (null: not a camp rat). */
  camp: CampInfo | null;
}

/** P5-006: a camp rat's snapshot (`region('camp')`, the bots). */
export interface CampInfo {
  role: 'grunt' | 'sentry';
  act: CampAct;
  /** The shared meter: value, state, the last known spot, seconds since he was last seen or heard. */
  meter: number;
  state: string;
  lastKnown: Vec3Tuple | null;
  unseenFor: number;
  /** This step's sight of Haru: the fill rate and why (seen, out_of_cone, blocked ...). */
  rate: number;
  reason: string | null;
  /** Gaze yaw (body plus the look). */
  gaze: number;
  goal: Vec3Tuple | null;
  /** Patrol: station on the route, its length, paused at a corner (seconds left), corners turned; the pair's lead and the gap to its partner (m, feet). */
  route: { s: number; length: number; pause: number; corner: number; turns: number } | null;
  lead: string | null;
  partnerGap: number | null;
  /** A sentry's lamp: phase, flame, gap left, next gap in, where it aims, its lens and direction. */
  lamp: { phase: LampPhase; factor: number; gapLeft: number; nextGapIn: number; aim: Vec3Tuple; lens: Vec3Tuple; dir: Vec3Tuple; yaw: number } | null;
  /** Down: seconds left (null: up). */
  down: number | null;
  bodies: string[];
  /** P5-011: a takedown's stun: seconds in, seconds left, phase (down, stir, woke); null when not taken down. Held still by a spring (s). */
  stun: { t: number; left: number; phase: StunPhase } | null;
  seized: number;
}

/** The two looks: a grunt (the `dobu` variant with its bandana and chain) and the thief (paler, leaner, a toothpick). */
const LOOKS: Record<RivalKind, { look: Partial<RatParams>; wear: ReadonlyArray<readonly ['head' | 'neck' | 'mouth', keyof typeof COSMETIC_MAKERS]> }> = {
  grunt: { look: { ...RAT_VARIANTS.dobu }, wear: [['neck', 'silverChain'], ['head', 'bandana']] },
  thief: { look: { ...RAT_VARIANTS.dobu, id: 'dobu_thief', fur: 0x6f6152, belly: 0x9a8b78, build: 0.84, scale: 1.16, earDamage: 0.2, scar: false, seed: 71 }, wear: [['mouth', 'toothpick']] },
  // P5-006 the lookout: a lean, darker grunt (the lighter lamp and the bandana go on in `rivalModel`).
  sentry: { look: { ...RAT_VARIANTS.dobu, id: 'dobu_sentry', fur: 0x4e4232, belly: 0x76654e, build: 0.88, scale: 1.14, earDamage: 0.3, earDamageSide: 'right', scar: false, seed: 83 }, wear: [['neck', 'silverChain']] },
};

/**
 * P3-035: a rival's drawn rat (its kind's look and wear, the carried prop in the mouth). Missions build one ahead in a region's
 * arrival (`MissionScript.arrivalFor`), so the shape's meshing and the programs are ready before the rats step out.
 */
/** P4-050: a rival kind's full rat params (what `rivalModel` builds; its shape can be built ahead in a worker). */
export function rivalParams(kind: RivalKind): RatParams {
  return resolveRatParams({ ...LOOKS[kind].look });
}

export function rivalModel(kind: RivalKind, carry?: RivalSpec['carry']): RatModel {
  const L = LOOKS[kind];
  const model = new RatModel({ ...L.look });
  for (const [slot, id] of L.wear) model.setCosmetic(slot, COSMETIC_MAKERS[id]());
  if (carry) model.setCosmetic('mouth', COSMETIC_MAKERS[carry]());
  // P5-006: the lookout's bandana and lighter lamp.
  if (kind === 'sentry') model.setCosmetic('head', makeSentryHeadgear().cosmetic);
  return model;
}

/**
 * P4-067 the rival's hit and telegraph feel: the hit flash (s, emissive colour), the squash (s, depth for a bite and for a
 * lunge or finisher), the telegraph's red coat pulse (emissive colour, strength at the flash's start and end, rad/s).
 * P4-082: the red flash lights `lead` s before the strike (any attack), brighter by `far` with the distance from Haru
 * (`telegraphGain`), and a blocked bite's squash depth (`block`).
 */
export const RIVAL_FEEL = { flash: 0.1, hit: [0.95, 0.9, 0.8] as const, squashFor: 0.18, squash: [0.14, 0.24] as const, red: [1, 0.1, 0.04] as const, tele: [0.18, 0.55] as const, pulse: 28, lead: 0.35, far: { from: 1.2, to: 4, gain: 2.6 }, block: 0.06 } as const;

/**
 * P4-082: the telegraph's strength by the rat's distance from Haru (m): 1 up close, rising to `1 + far.gain` from `far.to` m
 * on (the camera sits behind Haru, so a rat far from him is small on screen; its red pulse must still read).
 */
export function telegraphGain(d: number): number {
  const F = RIVAL_FEEL.far;
  const u = Math.max(0, Math.min(1, (d - F.from) / (F.to - F.from)));
  return 1 + F.gain * u;
}

const r3 = (v: readonly number[]): Vec3Tuple => [Number((v[0] ?? 0).toFixed(3)), Number((v[1] ?? 0).toFixed(3)), Number((v[2] ?? 0).toFixed(3))];
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (a: Vec3Tuple, b: Vec3Tuple): number => Math.atan2(b[0] - a[0], b[2] - a[2]);

/** Distance (m, on the floor plane) from a jaw point to Haru's body capsule along his heading (`DOBU.haru`). */
export function jawDistance(jaw: readonly [number, number], f: Pick<FoeView, 'pos' | 'yaw'>): number {
  const fx = Math.sin(f.yaw);
  const fz = Math.cos(f.yaw);
  const H = DOBU.haru;
  const ax = f.pos[0] - fx * H.back;
  const az = f.pos[2] - fz * H.back;
  const len = H.back + H.front;
  const u = Math.max(0, Math.min(len, (jaw[0] - ax) * fx + (jaw[1] - az) * fz));
  return Math.hypot(jaw[0] - (ax + fx * u), jaw[1] - (az + fz * u));
}

/** The Dobu-kai's way over the nav grid: walk, hop up 0.25 m, drop 1 m, never a squeeze. */
export const DOBU_RULES: GridRules = { step: DOBU.move.step, hopUp: DOBU.move.hopUp, drop: DOBU.move.drop, squeeze: false };

export class RivalRat implements FightTarget {
  readonly kind: 'rat' = 'rat';
  readonly ratKind: RivalKind;
  readonly model: RatModel;
  readonly anim: RatAnimator;
  readonly object = new THREE.Group();
  readonly brain: FightBrain;
  readonly home: Vec3Tuple;
  readonly homeYaw: number;
  mode: RivalMode = 'idle';
  private readonly ground: GroundFn;
  private pos: Vec3Tuple;
  private prev: Vec3Tuple;
  private yaw: number;
  private prevYaw: number;
  private vel: [number, number] = [0, 0];
  private knock: [number, number] = [0, 0];
  private dashYaw = 0;
  private speed = 0;
  private turn = 0;
  private meter = 0;
  private sees = false;
  private lastSeen: Vec3Tuple | null = null;
  private unseen = 0;
  private modeT = 0;
  private path: GridPath | null = null;
  private pathGoal: Vec3Tuple | null = null;
  private pathAge = Infinity;
  private recheckT = 0;
  private blockedBy: { why: string; gap: string | null; mouth: Vec3Tuple | null } | null = null;
  /** Blocked: why, the gap and the spot at its mouth it waits on (kept while it walks there). */
  private waitAt: { why: string; gap: string | null; mouth: Vec3Tuple | null } | null = null;
  private hop: { from: Vec3Tuple; to: Vec3Tuple; t: number; len: number } | null = null;
  private vy = 0;
  private fleeTo: Vec3Tuple | null = null;
  private telegraph: string | null = null;
  private lookAt = new THREE.Vector3();
  private readonly lensW = new THREE.Vector3();
  private looking = false;
  private faceShown = '';
  private settle = true;
  private lastBark = -Infinity;
  private clock = 0;
  private fightBarked = false;
  private hits = 0;
  private bitHaru = 0;
  /** P5-012: strikes spent on Haru's shield, and strikes lost to his perfect block. */
  private shieldBlocks = 0;
  private parriedBy = 0;
  /** Haru rolled during this strike (a miss is then a dodge: `rival:attack` dodged, M17's dodge_ok). */
  private rolled = false;
  /** Strikes Haru dodged by rolling out of them. */
  private dodgedBy = 0;
  private occ: ActorOccluder | null = null;
  /** P4-067: sim seconds since Haru's last hit landed (the flash and the squash), its kind, and the stun left (a lunge's). */
  private hitAgo = Infinity;
  private hitHeavy = false;
  private stunT = 0;
  /** P4-067: the coat's flash drawn now (debug and the shots' read: 0 none, `hit` white, `telegraph` red, `guard` P4-082 blue grey). */
  private flashShown: { kind: 'none' | 'hit' | 'telegraph' | 'guard'; k: number } = { kind: 'none', k: 0 };
  /** P4-082: sim seconds since a bite met its guard, the shove's time left, and the bites blocked. */
  private blockAgo = Infinity;
  private shoveT = 0;
  /** P4-082: seconds a stunned grunt stays wary: no new stun until this runs out (its stun plus `DOBU.guard.wary`). */
  private waryT = 0;
  private blocks = 0;
  /** Events of this step for the system (fight bookkeeping). */
  readonly stepEvents: BrainEvent[] = [];
  /**
   * P3-033: events of a hit taken between two of its steps (Haru's bite lands in his own step, before the rivals'): handed to
   * the next step's `stepEvents`, so the system sees `hurt` and `beaten` (the beaten rat's `dobu_beaten` was lost before).
   */
  private readonly hitEvents: BrainEvent[] = [];
  private stepping = false;
  /** P3-033: seconds of the ambush's stare down left (`RivalSpec.hold`). */
  private holdT = 0;
  /** P3-015 tail: its own gap, its station on the trail, the gap now, what blocks it. */
  private readonly tailKeep: number;
  private station = 0;
  private onTrail = false;
  private tailGap = 0;
  private tailBlock: { why: string; index: number; pos: Vec3Tuple; gap: string | null } | null = null;
  /** Lost him while tailing (the taunt, not the lost line) and gave up for good (it does not take him up again). */
  private lostWas: 'tail' | 'hunt' = 'hunt';
  private gaveUp = false;
  /** P3-015 thief run, its chase id while open, and whether the body is in a hop or drop arc. */
  readonly run: ThiefRun | null;
  private chaseOpen = false;
  private runAir = false;
  /** P5-006 camp: the senses and decisions, the route walker (a lead) or the lead's id (a pair's follower). */
  readonly camp: CampMind | null;
  private readonly walker: PatrolWalker | null;
  private readonly pairLead: string | null;
  private readonly pairGap: number;
  /** P5-006 a sentry's lamp: the flicker clock, its light, the headgear, the sweep clock, where it aims (world). */
  private readonly flicker: LampFlicker | null;
  private lamp: SentryLampLight | null = null;
  private headgear: SentryHeadgear | null = null;
  private sweepT = 0;
  private aimPt: Vec3Tuple;
  private lens: Vec3Tuple = [0, 0, 0];
  /** The lens offset from the feet in the body's frame (measured off the drawn model; a default before the first frame). */
  private lensLocal: Vec3Tuple = [0, 0.1, 0.09];
  private lampDir: Vec3Tuple = [0, -1, 0];
  private lampPhase: LampPhase = 'on';
  /** P5-006: the look added to the heading (a corner's look round, a search sweep), and its base while it looks. */
  private lookOff = 0;
  private lookBase = 0;
  /** P5-006: the floor cone (camp rats), the seconds left down, the step's whistle (for the system), the return target. */
  private cone: ConeView | null = null;
  private downT = 0;
  /** P5-011: a takedown's stun clock (null: not taken down), the hold of Haru's spring (s), the dazed sway after the wake (s). */
  private stunClock: TakedownStun | null = null;
  private seizeT = 0;
  private dazedT = 0;
  /** P5-011: the side a downed rat lies on (+1 its right: the `slump` clip, -1 its left: `slump_left`). */
  private slumpSide: 1 | -1 = 1;
  whistleAt: Vec3Tuple | null = null;
  private campReturn: Vec3Tuple | null = null;

  constructor(
    readonly spec: RivalSpec,
    readonly group: FightGroup,
    private readonly env: RivalEnv,
  ) {
    this.ratKind = spec.kind ?? (spec.sentry ? 'sentry' : 'grunt');
    this.model = env.takeModel?.(this.ratKind, spec.carry) ?? rivalModel(this.ratKind, spec.carry);
    // A tailing rat keeps its own gap (seeded in the range when the spec does not say).
    const k = DOBU.tail.keep;
    let hk = 0;
    for (let i = 0; i < spec.id.length; i++) hk = (hk * 31 + spec.id.charCodeAt(i)) >>> 0;
    this.tailKeep = spec.tail?.keep ?? k[0] + (k[1] - k[0]) * ((hk % 1000) / 999);
    this.run = spec.run ? new ThiefRun(spec.run.points) : null;
    if (this.run && spec.run?.wait) this.run.hold = spec.run.wait;
    this.anim = new RatAnimator(this.model, 11 + (spec.id.length % 7));
    this.anim.clipClock = 'step';
    this.model.tailCollide = makeTailCollide(env.physics);
    this.ground = makeRatGround(env.physics, 0.3);
    this.anim.setGround(this.ground);
    this.brain = new FightBrain(spec.id, this.ratKind, group);
    // P5-028: a boss fight's grunts telegraph longer (`RivalSpec.minTell`).
    if (spec.minTell !== undefined) this.brain.minWindup = spec.minTell;
    this.home = [...spec.at];
    this.homeYaw = spec.yaw;
    const g = this.ground(spec.at[0], spec.at[2], spec.at[1] + 0.15);
    this.pos = [spec.at[0], g ? g.y : spec.at[1], spec.at[2]];
    this.prev = [...this.pos];
    this.yaw = spec.yaw;
    this.prevYaw = spec.yaw;
    this.object.name = `rival_${spec.id}`;
    // P4-074: the dialogue speaker this rat draws (`dobu_grunt`, `dobu_thief`).
    this.object.userData['speaker'] = `dobu_${this.ratKind}`;
    this.object.rotation.order = 'YXZ';
    this.object.add(this.model.object);
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    this.object.position.set(...this.pos);
    this.object.rotation.set(0, this.yaw, 0);
    env.scene.add(this.object);
    if (this.run) {
      const p = this.run.pose(0);
      this.pos = [...p.pos];
      this.prev = [...p.pos];
      this.yaw = p.yaw;
      this.prevYaw = p.yaw;
      this.object.position.set(...this.pos);
      this.object.rotation.set(0, this.yaw, 0);
      this.setMode('run', 'scripted');
    } else if (spec.tail) {
      this.setMode('tail', 'spawn');
    } else if (spec.aware) {
      const f = env.foe();
      this.meter = 1;
      if (f) this.lastSeen = [...f.pos];
      this.holdT = Math.max(0, spec.hold ?? 0);
      this.setMode('hunt', 'aware');
    }
    // P5-006 camp stealth: the camp's senses, a route (a lead), a partner (a follower), a sentry's lamp.
    const isCamp = !this.run && !spec.tail && !spec.aware && (!!spec.route || !!spec.pair || !!spec.sentry || spec.post === true);
    this.camp = isCamp ? new CampMind(this.ratKind === 'sentry' ? 'sentry' : 'grunt') : null;
    this.walker = isCamp && spec.route && !spec.pair ? new PatrolWalker(new PatrolRoute(spec.route.points), spec.route.start ?? 0, CAMP.patrol.speed, spec.route.pause ?? CAMP.patrol.pause) : null;
    this.pairLead = isCamp && spec.pair ? spec.pair.lead : null;
    this.pairGap = spec.pair?.gap ?? CAMP.patrol.gap;
    this.flicker = isCamp && this.ratKind === 'sentry' ? new LampFlicker(spec.sentry?.seed ?? spec.id) : null;
    this.aimPt = [this.pos[0] + Math.sin(this.yaw) * (spec.sentry?.aim ?? CAMP.sentry.aim), spec.sentry?.floorY ?? env.floorY ?? 0, this.pos[2] + Math.cos(this.yaw) * (spec.sentry?.aim ?? CAMP.sentry.aim)];
    if (this.camp) {
      // A pair's follower starts in its slot a body behind its lead (when the lead is already here).
      const sl = this.pairLead ? this.slot() : null;
      if (sl) {
        const g3 = this.ground(sl.pos[0], sl.pos[2], sl.pos[1] + 0.15);
        this.pos = [sl.pos[0], g3 ? g3.y : sl.pos[1], sl.pos[2]];
        this.prev = [...this.pos];
        this.yaw = sl.yaw;
        this.prevYaw = sl.yaw;
        this.object.position.set(...this.pos);
        this.object.rotation.set(0, this.yaw, 0);
      }
      if (this.walker) {
        const p = this.walker.pose();
        const g2 = this.ground(p.pos[0], p.pos[2], p.pos[1] + 0.15);
        this.pos = [p.pos[0], g2 ? g2.y : p.pos[1], p.pos[2]];
        this.prev = [...this.pos];
        this.yaw = p.yaw;
        this.prevYaw = p.yaw;
        this.object.position.set(...this.pos);
        this.object.rotation.set(0, this.yaw, 0);
      }
      if (this.ratKind === 'sentry') {
        this.headgear = makeSentryHeadgear();
        this.model.setCosmetic('head', this.headgear.cosmetic);
        this.object.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.castShadow = false;
        });
        const pool = env.lamps ?? null;
        if (pool) this.lamp = new SentryLampLight(pool.take(), spec.id, env.addLight ? (src) => (env.addLight as (s: LightSource) => () => void)(src) : null);
      }
      const tune = campTuning(this.camp.role, this.scale);
      const floor = env.floorY ?? 0;
      this.cone = new ConeView(this.camp.role === 'sentry' ? { ...tune, eyeHeight: Math.max(tune.eyeHeight, this.pos[1] - floor + tune.eyeHeight) } : tune);
      this.cone.visible = env.cones ? env.cones() : true;
      // A sentry's wide cone from up on its tower spreads over the floor: drawn faint (its lamp's pool is the cue that matters).
      this.cone.tint = (env.coneTint ?? 1) * (this.camp.role === 'sentry' ? CAMP.sentryCone : 1);
      env.scene.add(this.cone.object);
      this.setMode(this.camp.role === 'sentry' ? 'sentry' : 'patrol', 'spawn');
      if (spec.down !== undefined && spec.down > 0) this.knockDown(spec.down);
    }
  }

  /** P5-006: a camp rat on its camp business (not hunting, searching for him after a fight, waiting at a gap, fleeing or gone). P5-011: a dazed `search` after a takedown is camp business. */
  private get campActive(): boolean {
    if (this.camp === null) return false;
    if (this.mode === 'search') return this.camp.act === 'search';
    return this.mode !== 'hunt' && this.mode !== 'blocked' && this.mode !== 'flee' && this.mode !== 'gone';
  }

  /** P5-006: knocked down (stunned or asleep) for `sec` s (Infinity: until `wakeUp`): a body the camp finds. */
  knockDown(sec: number): void {
    if (!this.camp) return;
    this.brain.group.release(this.id);
    this.camp.knockDown();
    this.downT = sec;
    this.stunClock = null;
    this.seizeT = 0;
    this.drainCamp();
  }

  /** P5-006: up again after being down. P5-011 `dazed`: a takedown's stun ran out: it wakes dazed and searches the spot. */
  wakeUp(dazed = false): void {
    if (!this.camp || this.camp.act !== 'down') return;
    this.downT = 0;
    this.stunClock = null;
    this.lookBase = this.yaw;
    this.camp.wake(dazed, this.pos);
    if (dazed) {
      this.dazedT = TAKEDOWN.dazed;
      this.env.bus.emit('takedown:wake', { id: this.id, pos: [...this.pos] });
    }
    this.drainCamp();
  }

  // ---- P5-011 sneak takedown (`systems/takedown.ts`)

  /** What Haru reads for a takedown: a camp grunt on its business (not a sentry, a boss, down or fighting); else null. */
  takedown(): TakedownSubject | null {
    const m = this.camp;
    if (!m || this.ratKind !== 'grunt' || this.spec.noTakedown) return null;
    const st = m.meter.state;
    const can = this.alive() && this.campActive && m.act !== 'down' && m.act !== 'hunt';
    return { id: this.id, pos: [...this.pos], yaw: this.yaw, scale: this.scale, state: st, can };
  }

  /** P5-011: Haru springs at it: it stands still (no senses, no steps) for `sec` s or until the bite. */
  seize(sec: number): void {
    if (!this.camp || this.camp.act === 'down') return;
    this.seizeT = Math.max(this.seizeT, sec);
    this.speed = 0;
    this.vel = [0, 0];
  }

  /** P5-011: the bite at the nape: down for `TAKEDOWN.stun` s (the slump), the stir tell at the end, then a dazed search. */
  takeDown(by: string, from?: Vec3Tuple): boolean {
    if (!this.camp || this.camp.act === 'down' || !this.alive()) return false;
    // It rolls onto the side away from Haru (onto its right when he bit from its left).
    this.slumpSide = from && (from[0] - this.pos[0]) * -Math.cos(this.yaw) + (from[2] - this.pos[2]) * Math.sin(this.yaw) > 0 ? -1 : 1;
    this.knockDown(TAKEDOWN.stun);
    this.stunClock = new TakedownStun(TAKEDOWN.stun);
    this.sfx('sfx_rat_body_slump');
    this.env.bus.emit('takedown:done', { id: this.id, by, pos: [...this.pos], sec: TAKEDOWN.stun });
    return true;
  }

  /** P5-011 staging (stills): moves a takedown's stun clock to `t` s (the stir tell from `stun - stir` on). */
  seekStun(t: number): void {
    const sc = this.stunClock;
    if (!sc) return;
    sc.t = Math.max(0, Math.min(sc.length - 1e-3, t));
    this.downT = sc.left;
    if (sc.phase === 'down' && sc.t >= sc.length - TAKEDOWN.stir) {
      sc.phase = 'stir';
      this.anim.clips.play(this.slumpSide > 0 ? 'slump_stir' : 'slump_stir_left');
    }
  }

  /** P5-011: the slump clips let go (up again). */
  private stopSlump(): void {
    for (const c of ['slump', 'slump_left', 'slump_stir', 'slump_stir_left']) this.anim.clips.stop(c);
  }

  /** P5-011: the takedown missed: free again, and it knows Haru is right there (it turns and fights). */
  release(): void {
    if (this.seizeT <= 0 || !this.camp || this.camp.act === 'down') return;
    this.seizeT = 0;
    if (this.alive()) this.enterHunt('grabbed');
  }

  /** P5-006: a heard noise (the system hands every `noise:emit`), through the masking where it stands. */
  hearNoise(stim: Stimulus, zones: readonly MaskingZone[]): void {
    if (!this.camp || !this.campActive) return;
    this.camp.hear(stim, { pos: this.pos, yaw: this.yaw + this.lookOff, scale: this.scale }, zones);
    this.drainCamp();
  }

  /** P5-006: a whistle called it: a camp grunt hunts Haru at `at`, a sentry turns its lamp there; any other rival hunts too. */
  calledTo(at: Vec3Tuple): void {
    if (!this.alive() || this.mode === 'run' || this.mode === 'hunt') return;
    if (this.camp) {
      if (!this.campActive) return;
      this.camp.called(at);
      this.drainCamp();
      return;
    }
    this.lastSeen = [...at];
    this.meter = 1;
    this.unseen = 0;
    if (!this.gaveUp) this.setMode('hunt', 'whistle');
  }

  /** P5-006 staging: the camp meter set to `v` at Haru's spot (the HUD eye and cone shots). */
  stageMeter(v: number): void {
    if (!this.camp || !this.campActive) return;
    const f = this.env.foe();
    const m = this.camp.meter;
    if (v < m.value) m.calm(v);
    else if (v > m.value) m.stimulate(v - m.value, f ? [...f.pos] : [...this.pos]);
  }

  /** P5-006 staging: moves the lamp's flicker clock (`gap` or `sputter` in `offset` s). */
  seekFlicker(to: 'gap' | 'sputter', offset = 0): void {
    this.flicker?.seek(to, offset);
  }

  /** P5-006: the patrol walker (a lead's), for its follower. */
  get patrol(): PatrolWalker | null {
    return this.walker;
  }

  /** P3-015: the chase id of a thief run (`chase:start` / `chase:end`). */
  get chaseId(): string {
    return `chase:${this.id}`;
  }

  get id(): string {
    return this.spec.id;
  }

  get scale(): number {
    return this.model.params.scale;
  }

  get feet(): Vec3Tuple {
    return [...this.pos];
  }

  // ---- FightTarget

  body(): FightBody {
    return { id: this.id, pos: [...this.pos], radius: DOBU.body.radius, height: DOBU.body.height };
  }

  alive(): boolean {
    return this.brain.alive && this.mode !== 'gone' && this.mode !== 'flee';
  }

  /** P4-067: stands and faces Haru for `sec` s (a stare down, as `RivalSpec.hold`; 0 ends one now). Only while it hunts him. */
  setHold(sec: number): void {
    if (this.mode !== 'hunt' || !this.brain.alive) return;
    this.holdT = Math.max(0, sec);
  }

  /** P4-067: stunned by a lunge (the finisher window: the next hit that lands does double damage). */
  stunned(): boolean {
    return this.alive() && this.stunT > 0 && this.brain.phase === 'stagger';
  }

  /**
   * P4-082: braced now: a grunt blocks bites and lunges, except while it recovers from a strike that missed (Haru dodged it:
   * the punish window) or is stunned. A guard breaker (`breaker`: the combo's finisher lunge, a counter) is never blocked. A
   * running thief is not braced (bites stagger him).
   */
  guards(kind: 'bite' | 'lunge', breaker = false): boolean {
    if (!this.alive() || this.mode === 'run') return false;
    if (kind === 'lunge' && breaker) return false;
    if (!DOBU.guard.kinds.includes(this.ratKind)) return false;
    if (this.stunT > 0) return false;
    return !(this.brain.phase === 'recover' && !this.brain.hit);
  }

  /**
   * P5-012: its strike met Haru's perfect block: no damage, the token goes back, it counts as a strike that missed, and it
   * staggers `SHIELD.stagger` s stunned (a hit on it then is a finisher; its guard is open), knocked a little back from
   * him. It stays wary after, as after any stun.
   */
  parried(): void {
    if (!this.alive()) return;
    const kind = this.brain.attack ?? 'bite';
    const ev: BrainEvent[] = [];
    this.brain.parry(SHIELD.stagger, ev);
    this.stunT = SHIELD.stagger;
    this.waryT = SHIELD.stagger + DOBU.guard.wary;
    this.vel = [0, 0];
    this.hop = null;
    const f = this.env.foe();
    if (f) {
      const dx = this.pos[0] - f.pos[0];
      const dz = this.pos[2] - f.pos[2];
      const d = Math.hypot(dx, dz);
      if (d > 1e-6) this.knock = [(dx / d) * PARRY_KNOCK, (dz / d) * PARRY_KNOCK];
    }
    this.parriedBy++;
    if (this.telegraph) this.anim.clips.stop(this.telegraph);
    this.telegraph = null;
    this.anim.clips.stop('lunge');
    this.anim.clips.play('stagger');
    this.env.bus.emit('rival:attack', { id: this.id, kind, phase: 'parried', pos: r3(this.pos) });
    this.handle(ev);
  }

  /** P4-082: a bite met the guard: no damage; it is shoved back along the bite (not while it winds up or strikes) and knows where Haru is. */
  blockHit(h: FightHit): void {
    if (!this.alive()) return;
    // A bite ends a stare down; the rat squares up a moment before its first attack (as after a hit).
    if (this.holdT > 0) this.brain.cooldown = Math.max(this.brain.cooldown, 0.6);
    this.holdT = 0;
    this.blockAgo = 0;
    this.blocks++;
    const ph = this.brain.phase;
    if (ph !== 'windup' && ph !== 'strike') {
      this.knock = [h.dir[0] * h.knock, h.dir[1] * h.knock];
      this.shoveT = DOBU.guard.shove;
    }
    const f = this.env.foe();
    if (f) {
      this.lastSeen = [...f.pos];
      this.meter = 1;
      this.unseen = 0;
    }
    if (this.mode !== 'hunt' && this.mode !== 'run' && this.ratKind !== 'sentry') this.enterHunt('bitten');
  }

  /** P4-082: the red telegraph flash is on (the last `RIVAL_FEEL.lead` s of a windup, hunting Haru). */
  flashing(): boolean {
    const si = this.brain.strikeIn;
    return this.mode === 'hunt' && this.brain.phase === 'windup' && si !== null && si <= RIVAL_FEEL.lead + 1e-9;
  }

  /** P4-082: sim seconds since a bite met its guard (Infinity: never). */
  get sinceBlock(): number {
    return this.blockAgo;
  }

  /** P4-067: fighting Haru now (hunting him or waiting for him at a gap): the soft lock, the ring and the fight camera. */
  engaged(): boolean {
    return this.alive() && (this.mode === 'hunt' || this.mode === 'blocked');
  }

  /**
   * P4-067: seconds until this rat's strike is due on Haru (its telegraph's time left, 0 while it strikes with the jaws not
   * closed yet), when he is within the strike's reach; else null.
   */
  threatIn(): number | null {
    if (!this.alive() || this.mode !== 'hunt') return null;
    const f = this.env.foe();
    if (!f || f.out) return null;
    const b = this.brain;
    const reach = b.attack === 'lunge' ? DOBU.lunge.dist + 0.4 : DOBU.bite.dash + 0.45;
    if (flat(f.pos, this.pos) > reach) return null;
    if (b.phase === 'windup') return b.strikeIn;
    if (b.phase === 'strike' && !b.hit) return 0;
    return null;
  }

  takeHit(h: FightHit): boolean {
    if (!this.alive()) return false;
    this.holdT = 0;
    this.hitAgo = 0;
    this.hitHeavy = h.kind === 'lunge' || h.finisher === true;
    if (this.mode === 'run' && this.run && this.spec.tough) {
      // P3-035: a tough thief staggers and runs on, unhurt (M20: he must get away).
      this.hits++;
      this.run.hold = Math.max(this.run.hold, h.stagger);
      this.anim.clips.play('stagger');
      this.bark('hurt');
      return true;
    }
    const ev: BrainEvent[] = [];
    // P4-067: a lunge that lands stuns it (a finisher's double damage comes in `h.n`). P4-082: not again while it is wary after
    // a stun (a guarded rat: the lunge staggers it like a bite).
    const stun = h.kind === 'lunge' && (this.waryT <= 0 || !DOBU.guard.kinds.includes(this.ratKind));
    this.brain.takeHit(h.n, stun ? h.stagger : Math.min(h.stagger, DOBU.guard.waryStagger), ev);
    this.stunT = stun && this.brain.alive ? h.stagger : 0;
    if (stun) this.waryT = h.stagger + DOBU.guard.wary;
    this.hits++;
    this.knock = [h.dir[0] * h.knock, h.dir[1] * h.knock];
    this.hop = null;
    // A rat bitten out of nowhere knows where Haru is now.
    const f = this.env.foe();
    if (f) {
      this.lastSeen = [...f.pos];
      this.meter = 1;
      this.unseen = 0;
    }
    if (this.mode === 'run' && this.run) {
      // The thief staggers and runs on (a beaten thief drops the chase: Haru caught him).
      this.run.hold = Math.max(this.run.hold, h.stagger);
      this.knock = [0, 0];
      if (!this.brain.alive) this.endChase('won');
    } else if (this.mode !== 'hunt' && this.brain.alive && this.ratKind !== 'sentry') this.enterHunt('bitten');
    this.handle(ev);
    return true;
  }

  /** On the hunt now (a camp rat's mind goes with it: alert, no more camp senses until it loses him). */
  private enterHunt(reason: string): void {
    if (this.camp && this.camp.act !== 'hunt') {
      if (this.camp.act === 'down') {
        this.downT = 0;
        this.stunClock = null;
        this.camp.wake();
        this.stopSlump();
      }
      this.seizeT = 0;
      this.camp.called(this.env.foe()?.pos ?? this.pos);
      this.camp.act = 'hunt';
      this.camp.events.length = 0;
    }
    this.setMode('hunt', reason);
  }

  // ---- Modes and events

  private setMode(to: RivalMode, reason: string): void {
    if (to === this.mode) return;
    const from = this.mode;
    this.mode = to;
    this.modeT = 0;
    this.env.bus.emit('rival:state', { id: this.id, from, to, reason });
    if (to === 'hunt' && (from === 'idle' || from === 'return' || from === 'search' || from === 'patrol' || from === 'wary' || from === 'investigate' || from === 'look')) this.bark('alert');
    if (to === 'return' && reason === 'lost') this.bark(this.lostWas === 'tail' ? 'taunt' : 'lost', true);
    // P5-006: a camp rat's hunt that ended goes back to its route (its mind calms).
    if (this.camp && to === 'return' && this.camp.act === 'hunt') {
      this.camp.lostHunt(reason);
      this.campReturn = null;
      this.drainCamp();
    }
  }

  /** A bark (the CH2 `dobu_<kind>` lines): at most one every 2.5 s per rat (`force` skips that, the lost line). */
  private bark(state: string, force = false): void {
    if (!force && this.clock - this.lastBark < 2.5) return;
    this.lastBark = this.clock;
    this.env.bus.emit('rival:bark', { id: this.id, archetype: `dobu_${this.ratKind}`, state });
  }

  private sfx(id: 'sfx_rat_squeal_windup' | 'sfx_dobu_growl_crouch' | 'sfx_combat_whoosh' | 'sfx_rat_lunge' | 'sfx_combat_bite' | 'sfx_rat_squeak_alarm' | 'sfx_rat_body_slump' | 'sfx_dobu_grunt_stir', gain?: number): void {
    this.env.bus.emit('sfx:play', { id, pos: [this.pos[0], this.pos[1] + 0.06, this.pos[2]], ...(gain !== undefined ? { gain } : {}) });
  }

  private handle(events: BrainEvent[]): void {
    for (const e of events) {
      (this.stepping ? this.stepEvents : this.hitEvents).push(e);
      const at = r3(this.pos);
      if (e.kind === 'windup') {
        this.telegraph = e.attack === 'lunge' ? 'crouch_coil' : 'rear_back';
        this.anim.clips.play(this.telegraph);
        this.sfx(e.attack === 'lunge' ? 'sfx_dobu_growl_crouch' : 'sfx_rat_squeal_windup');
        this.env.bus.emit('rival:attack', { id: this.id, kind: e.attack, phase: 'windup', pos: at });
        if (!this.fightBarked) {
          this.fightBarked = true;
          this.bark('fight', true);
        }
      } else if (e.kind === 'strike') {
        if (this.telegraph) this.anim.clips.stop(this.telegraph);
        this.telegraph = null;
        // The strike goes along the heading the windup ended on (it faced him): a dodge takes Haru out of its line.
        this.dashYaw = this.yaw;
        this.rolled = this.env.foe()?.dodging === true;
        this.anim.clips.play(e.attack === 'lunge' ? 'lunge' : 'bite');
        this.sfx(e.attack === 'lunge' ? 'sfx_rat_lunge' : 'sfx_combat_whoosh');
        this.env.bus.emit('rival:attack', { id: this.id, kind: e.attack, phase: 'strike', pos: at });
      } else if (e.kind === 'recover') {
        this.env.bus.emit('rival:attack', { id: this.id, kind: e.attack, phase: e.hit ? 'hit' : 'miss', pos: at });
        // A miss while Haru rolled out of it is a dodge (a dodge inside the jaws is `player:dodged`, the system reports that).
        if (!e.hit && this.rolled) {
          this.dodgedBy++;
          this.env.bus.emit('rival:attack', { id: this.id, kind: e.attack, phase: 'dodged', pos: at });
          this.env.bus.emit('mission:event', { type: 'dodge_ok', data: { by: this.id, kind: e.attack } });
        }
        this.rolled = false;
      } else if (e.kind === 'hurt') {
        if (this.telegraph) this.anim.clips.stop(this.telegraph);
        this.telegraph = null;
        this.anim.clips.stop('lunge');
        if (e.health > 0) {
          this.anim.clips.play('stagger');
          this.bark('hurt');
        }
      } else if (e.kind === 'beaten') {
        this.anim.clips.play('stagger');
        this.sfx('sfx_rat_squeak_alarm', 0.8);
        this.setMode('flee', 'beaten');
      }
    }
  }

  // ---- Senses

  private see(dt: number, f: FoeView | null): void {
    let sees = false;
    if (f && !f.hidden && !f.out) {
      const d = flat(f.pos, this.pos);
      const off = Math.abs(wrap(yawTo(this.pos, f.pos) - this.yaw));
      const S = DOBU.sight;
      if (d <= S.range && (off <= S.half || d <= S.near) && Math.abs(f.pos[1] - this.pos[1]) < 1.5) sees = this.clearLine(f.pos);
    }
    this.sees = sees;
    if (sees && f) {
      this.lastSeen = [...f.pos];
      this.unseen = 0;
      this.meter = Math.min(1, this.meter + DOBU.sight.fill * dt);
    } else {
      this.unseen += dt;
      if (this.mode === 'idle' || this.mode === 'return') this.meter = Math.max(0, this.meter - DOBU.sight.decay * dt);
    }
  }

  private clearLine(to: Vec3Tuple): boolean {
    const o = { x: this.pos[0], y: this.pos[1] + DOBU.sight.eye * this.scale, z: this.pos[2] };
    const dx = to[0] - o.x;
    const dy = to[1] + 0.05 - o.y;
    const dz = to[2] - o.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return true;
    const hit = this.env.physics.raycastWorld(o, { x: dx / len, y: dy / len, z: dz / len }, len, false);
    return !hit || hit.toi >= len - 0.05;
  }

  // ---- Paths

  /**
   * Can it reach Haru at `goal`? Not while he crawls through a squeeze gap (too big: it waits at that gap's mouth on its
   * own side), else as the nav grid says (`planTo`). Sets `blockedBy`.
   */
  private reach(goal: Vec3Tuple, f: FoeView | null, dt: number): GridPath | null {
    if (f?.squeezing) {
      let best: { gap: SqueezeGap; d: number } | null = null;
      for (const g of this.env.gaps) {
        const d = Math.min(flat(g.a, f.pos), flat(g.b, f.pos));
        if (!best || d < best.d) best = { gap: g, d };
      }
      if (best && best.d < 0.6) {
        const g = best.gap;
        const mouth = flat(g.a, this.pos) <= flat(g.b, this.pos) ? g.a : g.b;
        const grid = this.env.grid();
        const m = grid ? grid.nearest(mouth[0], mouth[2], 0.3, mouth[1]) : -1;
        this.blockedBy = { why: 'too_big', gap: g.id, mouth: m >= 0 && grid ? grid.findPath(this.pos, mouth, DOBU_RULES).points.at(-1) ?? [...mouth] : [...mouth] };
        this.path = null;
        return null;
      }
    }
    return this.planTo(goal, dt);
  }

  /** A path to `goal` (replanned every 0.35 s or when the goal moves 0.2 m), or null with no grid. */
  private planTo(goal: Vec3Tuple, dt: number): GridPath | null {
    const grid = this.env.grid();
    if (!grid) return null;
    this.pathAge += dt;
    // A found path is replanned every 0.35 s (or when the goal moved 0.2 m); a failed search (a full sweep of the grid) waits 1 s.
    const keep = this.path && !this.path.found ? 1.0 : 0.35;
    if (this.path && this.pathGoal && this.pathAge < keep && flat(this.pathGoal, goal) < 0.2) return this.path;
    this.pathAge = 0;
    this.pathGoal = [...goal];
    let p = grid.findPath(this.pos, goal, DOBU_RULES);
    this.blockedBy = null;
    if (!p.found) {
      // Why: a way exists only through a squeeze gap (too big), or none at all.
      const sq = grid.hasSqueezes ? grid.findPath(this.pos, goal, { ...DOBU_RULES, squeeze: true }) : p;
      if (sq.found && sq.squeeze) {
        this.blockedBy = { why: 'too_big', gap: sq.squeeze, mouth: sq.mouth };
        const mouth = sq.mouth ?? goal;
        p = grid.findPath(this.pos, mouth, DOBU_RULES);
      } else this.blockedBy = { why: 'no_path', gap: null, mouth: null };
    }
    this.path = p;
    return p;
  }

  /** The point to steer at: the farthest of the next path points with a straight walk to it. */
  private steerPoint(p: GridPath): Vec3Tuple | null {
    const grid = this.env.grid();
    const pts = p.points;
    if (!grid || pts.length === 0) return null;
    // Drop the points already passed.
    while (pts.length > 1 && flat(pts[0] as Vec3Tuple, this.pos) < 0.08) pts.shift();
    let best = pts[0] as Vec3Tuple;
    for (let i = 1; i < Math.min(pts.length, 24); i++) {
      const q = pts[i] as Vec3Tuple;
      if (Math.abs(q[1] - this.pos[1]) > DOBU.move.step) break;
      if (!grid.lineClear(this.pos, q, DOBU.move.step)) break;
      best = q;
    }
    return best;
  }

  // ---- The step

  step(dt: number): void {
    this.stepping = true;
    try {
      this.whistleAt = null;
      this.stepBody(dt);
      if (this.camp) this.stepCone();
    } finally {
      this.stepping = false;
    }
  }

  private stepBody(dt: number): void {
    this.clock += dt;
    this.modeT += dt;
    this.hitAgo += dt;
    this.blockAgo += dt;
    this.waryT = Math.max(0, this.waryT - dt);
    if (this.stunT > 0) this.stunT = this.brain.phase === 'stagger' ? Math.max(0, this.stunT - dt) : 0;
    this.stepEvents.length = 0;
    this.stepEvents.push(...this.hitEvents);
    this.hitEvents.length = 0;
    this.prev = [...this.pos];
    this.prevYaw = this.yaw;
    this.anim.stepClips(dt);
    if (this.mode === 'gone') return;
    const f = this.env.foe();
    if (this.mode === 'run') {
      this.runStep(dt, f);
      return;
    }
    // P5-006: a camp rat on its camp business (patrol, watch, wary, investigate, look, return, down).
    if (this.campActive) {
      this.campStep(dt, f);
      return;
    }
    if (f?.out && this.mode === 'hunt') this.calm('foe_out');
    this.see(dt, f);
    // P3-033: the ambush's stare down: it stands and faces him, no attack, then hunts.
    if (this.holdT > 0 && this.mode === 'hunt') {
      this.holdT -= dt;
      this.move(dt, this.brain.step(dt, { dist: null }).intent, f, null, 0, false);
      return;
    }
    const dist = f ? flat(f.pos, this.pos) : null;
    // Mode changes (a rat that gave up a tail does not take him up again).
    if (this.mode === 'idle' && this.meter >= 1 && !this.gaveUp) this.setMode(this.spec.tail ? 'tail' : 'hunt', 'seen');
    if (this.mode === 'return' && this.meter >= 1 && !this.gaveUp) this.setMode('hunt', 'seen');
    if (this.mode === 'tail') {
      this.tailStep(dt, f);
      return;
    }
    // Blocked or searching and it sees him again: back on the hunt if there is a way to him now (checked at most twice a second).
    this.recheckT -= dt;
    if ((this.mode === 'search' || this.mode === 'blocked') && this.sees && f && !f.squeezing && this.recheckT <= 0) {
      this.recheckT = 0.5;
      const p = this.env.grid()?.findPath(this.pos, f.pos, DOBU_RULES);
      if (!p || p.found) this.setMode('hunt', 'seen');
    }
    // Hunting: is there a way to him (or to where it saw him)? Only through a squeeze gap: it is too big and waits there.
    if (this.mode === 'hunt') {
      const goal = this.sees && f ? f.pos : this.lastSeen;
      if (goal) {
        this.reach(goal, this.sees ? f : null, dt);
        if (this.blockedBy) this.block();
      }
    }
    // The fight brain: a foe to fight when it sees him (or he is right beside it), and the strike in hand plays out.
    const engaged = this.mode === 'hunt' && !!f && !f.out && (this.sees || (dist !== null && dist < 0.6));
    const busy = this.brain.phase === 'windup' || this.brain.phase === 'strike' || this.brain.phase === 'recover' || this.brain.phase === 'stagger' || this.brain.phase === 'flee';
    const { intent, events } = this.brain.step(dt, { dist: engaged || (busy && dist !== null) ? dist : null });
    this.handle(events);
    // Hunting someone it cannot see: run to where it saw him; with no way there, wait at the gap, then lose him.
    let goal: Vec3Tuple | null = null;
    let speed = 0;
    if (this.mode === 'hunt' && !engaged && !busy && this.lastSeen) {
      const p = this.planTo(this.lastSeen, dt);
      if (this.blockedBy) this.block();
      else if (p && flat(this.lastSeen, this.pos) < DOBU.lose.arrive) this.setMode('search', 'arrived');
      else {
        goal = this.lastSeen;
        speed = DOBU.move.run;
      }
    }
    if (this.mode === 'blocked') {
      const mouth = this.waitAt?.mouth ?? null;
      if (mouth && flat(mouth, this.pos) > 0.12) {
        goal = mouth;
        speed = DOBU.move.run;
      }
      if (this.unseen >= DOBU.lose.unseen) this.lose();
    }
    if (this.mode === 'search') {
      if (this.unseen >= DOBU.lose.unseen && this.modeT >= DOBU.lose.search * 0.5) this.lose();
    }
    if (this.mode === 'return') {
      if (flat(this.home, this.pos) < 0.12) {
        this.setMode('idle', 'home');
        this.bark('back_to_work', true);
      } else {
        goal = this.home;
        speed = DOBU.move.walk;
      }
    }
    if (this.mode === 'flee') this.fleeStep(f);
    this.move(dt, intent, f, goal, speed, engaged || busy);
    if (this.brain.phase === 'strike' && f?.dodging) this.rolled = true;
    this.bite(f);
  }

  /** No way to him but a squeeze gap (or none): wait at the gap's mouth, lose him if he stays out of sight. */
  private block(): void {
    if (this.mode !== 'hunt' || !this.blockedBy) return;
    // A strike in hand plays out first.
    const ph = this.brain.phase;
    if (ph === 'windup' || ph === 'strike' || ph === 'stagger' || ph === 'flee') return;
    this.brain.group.release(this.id);
    this.waitAt = { ...this.blockedBy, mouth: this.blockedBy.mouth ? [...this.blockedBy.mouth] : null };
    this.setMode('blocked', this.blockedBy.why);
    this.env.bus.emit('rival:blocked', { id: this.id, why: this.blockedBy.why, gap: this.blockedBy.gap, pos: r3(this.pos) });
  }

  /** Lost him: `rival:lost`, back home (a hunt's lost line; a tail's taunt). */
  private lose(why = this.waitAt?.why ?? 'unseen', gap: string | null = this.waitAt?.gap ?? null): void {
    this.brain.group.release(this.id);
    this.env.bus.emit('rival:lost', { id: this.id, was: this.lostWas, why, gap, pos: r3(this.pos), unseen: Number(this.unseen.toFixed(2)) });
    this.meter = 0;
    this.path = null;
    this.setMode('return', 'lost');
  }

  // ---- P5-006 camp stealth

  /** The camp's eyes: where it looks (heading plus the look). */
  private get gaze(): number {
    return wrap(this.yaw + this.lookOff);
  }

  /** The partner of a patrol pair: the lead (for a follower) or the follower (for a lead), or null. */
  private partner(): RivalRat | null {
    if (this.pairLead) return this.env.others().find((o) => o.id === this.pairLead) ?? null;
    return this.env.others().find((o) => o.pairLead === this.id) ?? null;
  }

  /** A follower's slot on its lead's route (a body behind), with the leg's heading; null without a lead walking a route. */
  private slot(): { pos: Vec3Tuple; yaw: number; leadPaused: boolean } | null {
    const lead = this.partner();
    const w = lead?.patrol;
    if (!lead || !w) return null;
    const p = w.route.at(w.s - this.pairGap);
    return { pos: p.pos, yaw: p.yaw, leadPaused: !w.walking };
  }

  /** A follower is in its slot and patrolling (its lead waits for it otherwise). */
  private get inSlot(): boolean {
    if (!this.camp || this.camp.act !== 'patrol') return false;
    const sl = this.slot();
    return !sl || flat(sl.pos, this.pos) <= CAMP.patrol.slot + 0.03;
  }

  /** The lamp's beam now (a sentry's lamp lit or sputtering), or null. */
  private lampNow(): Beam | null {
    if (!this.flicker || this.flicker.phase === 'gap' || this.mode === 'down') return null;
    return lampBeam(this.lens, this.aimPt);
  }

  /** Turns the heading toward `want` at `rate` rad/s. */
  private turnTo(want: number, rate: number, dt: number): void {
    const dy = wrap(want - this.yaw);
    const m = rate * dt;
    this.yaw = wrap(this.yaw + Math.max(-m, Math.min(m, dy)));
  }

  /** Moves the feet toward `p` (a kinematic step along a route: at most `max` m/s, so it closes a small lag), on the ground. */
  private chaseTo(p: Vec3Tuple, max: number, dt: number): void {
    const d = flat(p, this.pos);
    const step = max * dt;
    if (d <= step) {
      this.placeAt(p, dt);
      return;
    }
    const k = step / d;
    this.placeAt([this.pos[0] + (p[0] - this.pos[0]) * k, p[1], this.pos[2] + (p[2] - this.pos[2]) * k], dt);
  }

  /** Puts the feet at `p` (a kinematic step along a route), on the ground under it. */
  private placeAt(p: Vec3Tuple, dt: number): void {
    const g = this.ground(p[0], p[2], this.pos[1] + 0.06);
    const y = g && Math.abs(g.y - p[1]) < 0.08 ? g.y : p[1];
    this.speed = Math.hypot(p[0] - this.pos[0], p[2] - this.pos[2]) / dt;
    this.vel = [(p[0] - this.pos[0]) / dt, (p[2] - this.pos[2]) / dt];
    this.pos = [p[0], y, p[2]];
    this.vy = 0;
  }

  /** One step of camp business: senses, then the body as the act says, then the lamp. */
  private campStep(dt: number, f: FoeView | null): void {
    const mind = this.camp as CampMind;
    // The lamp's flicker (its phase changes go on the bus).
    if (this.flicker) {
      this.flicker.advance(dt);
      const ph = this.flicker.phase;
      if (ph !== this.lampPhase) {
        // The lighter struck again (the flame catches): its click at the lens.
        if (this.lampPhase === 'gap' && ph === 'on') this.env.bus.emit('sfx:play', { id: 'sfx_lighter_flick', pos: [...this.lens], gain: 0.7 });
        this.lampPhase = ph;
        this.env.bus.emit('dobu:lamp', { id: this.id, phase: ph });
      }
    }
    if (mind.act === 'down') {
      const sc = this.stunClock;
      if (sc) {
        // P5-011: a takedown's stun: the stir tell over its last seconds (a small shake, `grunt_waking`), then a dazed search.
        const ch = sc.step(dt);
        this.downT = sc.left;
        if (ch === 'stir') {
          this.anim.clips.play(this.slumpSide > 0 ? 'slump_stir' : 'slump_stir_left');
          this.env.bus.emit('takedown:stir', { id: this.id, pos: [...this.pos], left: Number(sc.left.toFixed(3)) });
          this.env.bus.emit('mission:event', { type: 'grunt_waking', data: { id: this.id } });
          this.sfx('sfx_dobu_grunt_stir');
        } else if (ch === 'wake') this.wakeUp(true);
      } else if (Number.isFinite(this.downT)) {
        this.downT -= dt;
        if (this.downT <= 0) this.wakeUp();
      }
      this.speed = 0;
      this.vel = [0, 0];
      this.lookOff = 0;
      this.updateLamp(0);
      return;
    }
    if (this.seizeT > 0) {
      // P5-011: Haru springs at it: it stands frozen (no senses, no steps) until the bite or the hold runs out.
      this.seizeT = Math.max(0, this.seizeT - dt);
      this.speed = 0;
      this.vel = [0, 0];
      return;
    }
    if (this.dazedT > 0) this.dazedT = Math.max(0, this.dazedT - dt);
    const peers: CampPeer[] = [];
    for (const o of this.env.others()) if (o !== this) peers.push({ id: o.id, pos: o.feet, down: o.mode === 'down', scale: o.scale });
    const foe = f && !f.out ? { pos: f.pos, movement: f.movement ?? (f.speed !== undefined && f.speed > 1.6 ? 'sprint' : f.speed !== undefined && f.speed > 0.05 ? 'walk' : 'still'), hidden: f.hidden, out: f.out, ...(f.reared ? { reared: true } : {}) } : null;
    const env = { light: this.env.light ? this.env.light() : 0.5, occluded: (a: Vec3Tuple, b: Vec3Tuple) => this.occluded(a, b) };
    mind.sense(dt, { pos: this.pos, yaw: this.gaze, scale: this.scale }, foe, env, this.lampNow(), peers);
    mind.stepLook(dt);
    this.drainCamp();
    if (!this.campActive) return;
    if (mind.role === 'sentry') this.sentryBody(dt);
    else this.gruntBody(dt);
    this.updateLamp(dt);
  }

  /** A sentry never moves: it sweeps its lamp, or turns it on the spot it tracks. */
  private sentryBody(dt: number): void {
    const mind = this.camp as CampMind;
    const S = this.spec.sentry ?? {};
    const floor = S.floorY ?? this.env.floorY ?? 0;
    this.speed = 0;
    this.vel = [0, 0];
    this.lookOff = 0;
    if (mind.act === 'track' && mind.meter.lastKnown) {
      const lk = mind.meter.lastKnown;
      this.turnTo(yawTo(this.pos, lk), CAMP.sentry.track, dt);
      // The beam's aim slides to the spot (where he was, on the floor or on what he stood on).
      const k = Math.min(1, dt * 6);
      const ty = Math.max(floor, lk[1]);
      this.aimPt = [this.aimPt[0] + (lk[0] - this.aimPt[0]) * k, this.aimPt[1] + (ty - this.aimPt[1]) * k, this.aimPt[2] + (lk[2] - this.aimPt[2]) * k];
    } else {
      this.sweepT += dt;
      const want = sweepYaw(this.homeYaw, this.sweepT, S.sweep ?? CAMP.sentry.sweep, S.period ?? CAMP.sentry.period);
      this.turnTo(want, CAMP.sentry.track, dt);
      const aim = S.aim ?? CAMP.sentry.aim;
      const target: Vec3Tuple = [this.pos[0] + Math.sin(this.yaw) * aim, floor, this.pos[2] + Math.cos(this.yaw) * aim];
      const k = Math.min(1, dt * 6);
      this.aimPt = [this.aimPt[0] + (target[0] - this.aimPt[0]) * k, floor, this.aimPt[2] + (target[2] - this.aimPt[2]) * k];
    }
    this.turn = wrap(this.yaw - this.prevYaw) / dt;
  }

  /** A grunt's body by its act: the route (kinematic), a stop to look, a walk to a spot, a look round, the walk back. */
  private gruntBody(dt: number): void {
    const mind = this.camp as CampMind;
    const M = DOBU.move;
    let goal: Vec3Tuple | null = null;
    let speed = 0;
    let face: number | null = null;
    const act = mind.act;
    if (act === 'patrol') {
      this.lookOff = 0;
      if (this.walker) {
        // Off its route (back from a search): it walks there first, the walker held. On it, it walks the route; a lead
        // waits for its partner (in its slot and patrolling) before it walks on.
        const at = this.walker.pose();
        if (flat(at.pos, this.pos) > CAMP.patrol.join) {
          goal = at.pos;
          speed = CAMP.patrol.speed;
        } else {
          const p = this.partner();
          this.walker.step(dt, p !== null && !p.inSlot);
          const pose = this.walker.pose();
          this.chaseTo(pose.pos, CAMP.patrol.speed + 0.6, dt);
          this.turnTo(pose.yaw, M.turnRate * 0.7, dt);
          this.lookOff = pose.look;
        }
      } else if (this.pairLead) {
        const sl = this.slot();
        if (sl && flat(sl.pos, this.pos) > CAMP.patrol.join) {
          goal = sl.pos;
          speed = CAMP.patrol.speed * 1.3;
        } else if (sl) {
          this.chaseTo(sl.pos, CAMP.patrol.speed + 0.6, dt);
          this.turnTo(sl.yaw, M.turnRate * 0.7, dt);
          // At a corner the follower looks the other way from its lead.
          const lead = this.partner();
          this.lookOff = sl.leadPaused && lead ? -lead.lookOff : 0;
        } else face = this.homeYaw;
      } else {
        // A post: stands at home, facing out.
        if (flat(this.home, this.pos) > 0.12) {
          goal = this.home;
          speed = CAMP.patrol.speed;
        } else face = this.homeYaw;
      }
    } else if (act === 'wary') {
      this.lookOff = 0;
      const lk = mind.meter.lastKnown;
      if (lk) face = yawTo(this.pos, lk);
    } else if (act === 'investigate') {
      this.lookOff = 0;
      const g = mind.goal;
      const arrive = mind.bodyGoal ? CAMP.investigate.body : CAMP.investigate.arrive;
      if (!g || flat(g, this.pos) <= arrive) {
        this.lookBase = this.yaw;
        mind.arrived();
        this.drainCamp();
      } else {
        const p = this.planTo(g, dt);
        if (!p || !p.found || this.blockedBy) {
          // No way there (a squeeze it is too big for, or none): it looks from where it stands.
          this.lookBase = g ? yawTo(this.pos, g) : this.yaw;
          mind.arrived();
          this.drainCamp();
        } else {
          goal = g;
          speed = CAMP.investigate.speed;
        }
      }
    } else if (act === 'look') {
      const u = mind.lookT / CAMP.investigate.look;
      this.lookOff = 0;
      face = this.lookBase + CAMP.investigate.sweep * Math.sin(2 * Math.PI * u);
    } else if (act === 'search') {
      // P5-011: up from a takedown, dazed: it stands on the spot and looks round, wide and slow (one sweep each way).
      const u = mind.lookT / TAKEDOWN.search;
      this.lookOff = 0;
      if (this.dazedT <= 0) face = this.lookBase + CAMP.investigate.sweep * 1.4 * Math.sin(2 * Math.PI * u);
    } else if (act === 'return') {
      this.lookOff = 0;
      if (!this.campReturn) {
        if (this.walker) {
          this.walker.s = this.walker.route.nearest(this.pos);
          this.walker.pauseLeft = 0;
          this.walker.corner = -1;
          this.campReturn = this.walker.route.at(this.walker.s).pos;
        } else if (!this.pairLead) this.campReturn = [...this.home];
      }
      const target = this.pairLead ? (this.slot()?.pos ?? this.home) : (this.campReturn ?? this.home);
      if (flat(target, this.pos) <= CAMP.patrol.slot) {
        this.campReturn = null;
        mind.returned();
        this.drainCamp();
      } else {
        goal = target;
        speed = CAMP.patrol.speed;
      }
    }
    if (goal) {
      // Walking (not fighting): the foe is left out so it never turns to face him on its own.
      this.move(dt, this.brain.step(dt, { dist: null }).intent, null, goal, speed, false, true);
      return;
    }
    if (face !== null) this.turnTo(face, M.turnRate * 0.6, dt);
    if (act !== 'patrol' || (!this.walker && !this.pairLead) || face !== null) {
      // Standing: brake to a stop.
      this.vel = [0, 0];
      this.speed = 0;
    }
    this.turn = wrap(this.yaw - this.prevYaw) / dt;
  }

  /** The sentry's lamp: its lens on the head, its beam to the aim point, the flame's strength. */
  private updateLamp(_dt: number): void {
    if (!this.flicker) return;
    const c = Math.cos(this.yaw);
    const sn = Math.sin(this.yaw);
    const L = this.lensLocal;
    this.lens = [this.pos[0] + L[0] * c + L[2] * sn, this.pos[1] + L[1], this.pos[2] - L[0] * sn + L[2] * c];
    const dx = this.aimPt[0] - this.lens[0];
    const dy = this.aimPt[1] - this.lens[1];
    const dz = this.aimPt[2] - this.lens[2];
    const l = Math.max(1e-6, Math.hypot(dx, dy, dz));
    this.lampDir = [dx / l, dy / l, dz / l];
    const factor = this.mode === 'down' || this.mode === 'gone' ? 0 : this.flicker.factor;
    this.lamp?.aim(this.lens, this.lampDir, factor);
  }

  /** Hands the mind's events on: act changes are modes, meter changes `rival:detect`, barks, a whistle, a body found. */
  private drainCamp(): void {
    const mind = this.camp;
    if (!mind) return;
    const evs = mind.events.splice(0);
    for (const e of evs) {
      if (e.kind === 'act') {
        if (e.to === 'hunt') {
          const lk = mind.meter.lastKnown ?? this.env.foe()?.pos ?? null;
          if (lk) this.lastSeen = [...lk];
          this.meter = 1;
          this.unseen = 0;
          this.campReturn = null;
          this.setMode('hunt', e.reason);
        } else {
          if (e.to === 'return' || e.to === 'patrol') this.campReturn = null;
          const to = CAMP_MODE[e.to];
          if (to !== this.mode) this.setMode(to, e.reason);
          // P5-011: a downed rat slumps flat (a takedown, or asleep); up again the slump and its stir let go.
          if (e.to === 'down') this.anim.clips.play(this.slumpSide > 0 ? 'slump' : 'slump_left');
          if (e.from === 'down') this.stopSlump();
        }
      } else if (e.kind === 'meter') {
        this.env.bus.emit('rival:detect', { id: this.id, from: e.from, to: e.to, act: mind.act, reason: 'meter', meter: Number(mind.meter.value.toFixed(3)) });
        // A pair shares what one of them found (investigating and up).
        const rank = (x: string): number => (x === 'alert' ? 3 : x === 'investigating' ? 2 : x === 'suspicious' ? 1 : 0);
        if (rank(e.to) > rank(e.from) && rank(e.to) >= 2 && mind.meter.lastKnown) {
          const p = this.partner();
          if (p?.camp) {
            p.camp.share(mind.meter.value, mind.meter.lastKnown);
            p.drainCamp();
          }
        }
      } else if (e.kind === 'bark') this.bark(e.state, e.state === 'whistle' || e.state === 'body_found');
      else if (e.kind === 'whistle') {
        this.whistleAt = [...e.at];
      } else if (e.kind === 'body') this.env.bus.emit('rival:body', { id: this.id, body: e.id, pos: r3(e.pos) });
    }
  }

  /** A clear line between two points (the camp's eyes and the cone): a solid in between blocks it. */
  private occluded(a: Vec3Tuple, b: Vec3Tuple): boolean {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-4) return false;
    return this.env.physics.raycastWorld({ x: a[0], y: a[1], z: a[2] }, { x: dx / d, y: dy / d, z: dz / d }, d - 0.04, false) !== null;
  }

  /** The cone's colour state: calm, wary (amber), on the hunt (red). */
  private coneState(): AiState {
    const m = this.camp;
    if (!m) return 'patrol';
    if (this.mode === 'hunt' || this.mode === 'blocked') return 'alert';
    if (this.mode === 'search' && m.act !== 'search') return 'search';
    switch (m.act) {
      case 'wary':
        return 'suspicious';
      case 'investigate':
      case 'look':
      case 'search':
        return 'investigate';
      case 'track':
        return m.meter.state === 'alert' || m.whistled ? 'alert' : m.meter.state === 'investigating' ? 'investigate' : 'suspicious';
      case 'return':
        return 'return';
      default:
        return 'patrol';
    }
  }

  /** The floor cone follows the gaze (a sentry's sits on the floor under its tower). */
  private stepCone(): void {
    const cone = this.cone;
    if (!cone) return;
    // In a fight the pips, the ring and the red flash are the cues: a grunt on the hunt draws no floor cone.
    // A sentry that has whistled shows where it looks with its lamp, not a red sheet over the floor under its tower.
    const fighting = (this.camp?.role === 'grunt' && (this.mode === 'hunt' || this.mode === 'blocked' || (this.mode === 'search' && this.camp.act !== 'search'))) || (this.camp?.role === 'sentry' && this.coneState() === 'alert');
    const hide = fighting || this.mode === 'down' || this.mode === 'gone' || this.mode === 'flee' || !(this.env.cones ? this.env.cones() : true);
    cone.visible = !hide;
    if (hide) return;
    const floor = this.spec.sentry?.floorY ?? this.env.floorY ?? 0;
    const foot: Vec3Tuple = this.camp?.role === 'sentry' ? [this.pos[0], floor, this.pos[2]] : this.pos;
    cone.step(foot, this.gaze, this.coneState(), (a, b) => this.occluded(a, b), this.camp?.role === 'sentry' ? 90 : CAMP.band.grunt.down);
  }

  /** P5-006: shows or hides the floor cone. */
  setConeVisible(on: boolean): void {
    if (this.cone) this.cone.visible = on && this.mode !== 'down' && this.mode !== 'gone';
  }

  // ---- P3-015 tail

  /**
   * One step of tailing: walk Haru's trail to its own gap behind him; out of sight for `tail.closeAfter` s it closes in
   * along the trail (at a walk) to see him again; it waits before what it cannot do; it loses him by the rule.
   */
  private tailStep(dt: number, f: FoeView | null): void {
    const trail = this.env.trail();
    let goal: Vec3Tuple | null = null;
    let speed = 0;
    let reach = true;
    if (trail && trail.length > 0) {
      const st = advanceStation(trail, this.station, this.pos);
      this.station = st.station;
      this.onTrail = st.on;
      const closing = this.unseen >= DOBU.tail.closeAfter;
      const keep = closing ? DOBU.tail.closeTo : this.tailKeep;
      // Steer at a point a little further on than its gap (the speed keeps the gap), never past a block.
      const steer = tailPick(trail, this.station, Math.max(DOBU.tail.closeTo, keep - 0.5), this.pos);
      const pick = tailPick(trail, this.station, keep, this.pos);
      if (pick && steer) {
        this.tailGap = pick.gap;
        const block = steer.block ?? pick.block;
        if (block && !this.tailBlock) {
          const at = trail.at(block.index).pos;
          const gap = block.why === 'too_big' ? this.gapNear(trail, block.index) : null;
          this.tailBlock = { why: block.why, index: block.index, pos: [...at], gap };
          this.env.bus.emit('rival:blocked', { id: this.id, why: block.why, gap, pos: r3(this.pos) });
        } else if (!block && this.tailBlock) this.tailBlock = null;
        goal = steer.pos;
        speed = tailSpeed(pick.gap, keep, f?.speed ?? 0);
        if (closing) speed = Math.min(speed, DOBU.move.walk);
      }
      // The spot it knows he went to is his trail's end (it followed him there): no path when the trail on from its
      // station goes through something it cannot do, the grid does not join them, or it got there and he is not there.
      const head = (trail.last as NonNullable<typeof trail.last>).pos;
      const grid = this.env.grid();
      const blocked = this.tailBlock !== null || firstBlock(trail, this.station + 1) !== null;
      reach = !blocked && (!grid || grid.connected(this.pos, head, DOBU_RULES)) && flat(head, this.pos) > DOBU.lose.arrive + 0.1;
    }
    // Lose: unseen for 5 s and no path to where it knows he went.
    if (shouldLose(this.unseen, reach)) {
      this.lostWas = 'tail';
      this.gaveUp = true;
      this.lose(this.tailBlock?.why ?? 'unseen', this.tailBlock?.gap ?? null);
      return;
    }
    const intent = this.brain.step(dt, { dist: null }).intent;
    this.move(dt, intent, f, goal, speed, false, true);
  }

  /** The squeeze gap nearest a trail sample (the one Haru crawled into), or null. */
  private gapNear(trail: Trail, index: number): string | null {
    const p = trail.at(Math.min(trail.end - 1, index + 1)).pos;
    let best: { id: string; d: number } | null = null;
    for (const g of this.env.gaps) {
      const d = Math.min(flat(g.a, p), flat(g.b, p));
      if (!best || d < best.d) best = { id: g.id, d };
    }
    return best && best.d < 0.8 ? best.id : null;
  }

  // ---- P3-015 thief run

  /** One step of the thief's scripted run: the route sets the body; lost and goal come out as bus events. */
  private runStep(dt: number, f: FoeView | null): void {
    const run = this.run;
    if (!run) return;
    this.see(dt, f);
    if (!this.chaseOpen && !run.done && !run.lost) {
      this.chaseOpen = true;
      this.env.bus.emit('chase:start', { id: this.chaseId, by: this.id });
    }
    const events = run.step(dt, f && !f.out ? f.pos : null);
    const pose = run.pose(run.s);
    let y = pose.pos[1];
    if (!pose.air) {
      const g = this.ground(pose.pos[0], pose.pos[2], y + 0.06);
      if (g && Math.abs(g.y - y) < 0.05) y = g.y;
    }
    this.vy = (y - this.pos[1]) / dt;
    this.speed = run.speed;
    this.runAir = pose.air;
    const dy = wrap(pose.yaw - this.yaw);
    const maxTurn = DOBU.move.turnRate * 1.5 * dt;
    this.yaw = wrap(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, dy)));
    this.turn = wrap(this.yaw - this.prevYaw) / dt;
    this.pos = [pose.pos[0], y, pose.pos[2]];
    for (const e of events) {
      if (e === 'lost') {
        this.env.bus.emit('thief:lost', { id: this.id, behind: Number(run.behind.toFixed(2)), pos: r3(this.pos) });
        this.endChase('lost');
        this.bark('taunt', true);
      } else {
        this.env.bus.emit('thief:goal', { id: this.id, behind: Number(run.behind.toFixed(2)), lost: run.lost, pos: r3(this.pos) });
        this.endChase('won');
        this.setMode('gone', 'goal');
        this.object.visible = false;
      }
    }
  }

  /** Closes the thief's chase once: `won` (Haru kept up to the goal, or beat him), `lost` (he got away), `abort`. */
  private endChase(outcome: 'won' | 'lost' | 'abort'): void {
    if (!this.chaseOpen) return;
    this.chaseOpen = false;
    this.env.bus.emit('chase:end', { id: this.chaseId, outcome });
  }

  /**
   * P3-035: what it carries in the mouth now (M20's thief picks the dropped capsule up off the floor); null puts its look's own
   * mouth item back (the thief's toothpick).
   */
  setCarry(carry: RivalSpec['carry'] | null): void {
    const own = LOOKS[this.ratKind].wear.find(([slot]) => slot === 'mouth')?.[1];
    const id = carry ?? own;
    this.model.setCosmetic('mouth', id ? COSMETIC_MAKERS[id]() : null);
  }

  /**
   * P3-035: called off (M20: "Run, boys, run!" once the thief has the capsule): it stops fighting and runs off unhurt, gone
   * after `flee.gone` s like a beaten rat. A thief on his run, a fleeing or gone rat is left as it is.
   */
  runOff(reason = 'called_off'): void {
    if (this.mode === 'run' || this.mode === 'flee' || this.mode === 'gone') return;
    const ev: BrainEvent[] = [];
    this.brain.runOff(ev);
    if (this.telegraph) this.anim.clips.stop(this.telegraph);
    this.telegraph = null;
    this.holdT = 0;
    this.fleeTo = null;
    this.path = null;
    this.setMode('flee', reason);
  }

  /** The fight is over for the foe (knocked out): calm down and go home. */
  private calm(reason: string): void {
    this.brain.group.release(this.id);
    this.meter = 0;
    this.lastSeen = null;
    this.path = null;
    this.setMode('return', reason);
  }

  private fleeStep(f: FoeView | null): void {
    if (this.modeT >= DOBU.flee.gone) {
      this.setMode('gone', 'fled');
      this.object.visible = false;
      return;
    }
    if (this.fleeTo || !f) return;
    // Somewhere 2.5 to 6 m away from Haru, as far as it can get on its own way.
    const grid = this.env.grid();
    const away = yawTo(f.pos, this.pos);
    let best: Vec3Tuple | null = null;
    let bd = -1;
    for (const r of [5, 4, 3, 2.5]) {
      for (const da of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6]) {
        const p: Vec3Tuple = [this.pos[0] + Math.sin(away + da) * r, this.pos[1], this.pos[2] + Math.cos(away + da) * r];
        if (grid && !grid.walkable(p[0], p[2])) continue;
        const d = flat(p, f.pos);
        if (d > bd && (!grid || grid.findPath(this.pos, p, DOBU_RULES).found)) {
          bd = d;
          best = p;
        }
      }
      if (best) break;
    }
    this.fleeTo = best ?? [this.pos[0] + Math.sin(away) * 3, this.pos[1], this.pos[2] + Math.cos(away) * 3];
  }

  /** Moves the body for this step (no collider: the grid keeps it off walls). */
  private move(dt: number, intent: BrainIntent, f: FoeView | null, goal: Vec3Tuple | null, goalSpeed: number, fighting: boolean, exact = false): void {
    const M = DOBU.move;
    // A hop or drop in flight finishes first.
    if (this.hop) {
      const h = this.hop;
      h.t += dt;
      const u = Math.min(1, h.t / h.len);
      const up = Math.max(0, h.to[1] - h.from[1]);
      const arc = 4 * (up + 0.04) * u * (1 - u);
      const y = h.from[1] + (h.to[1] - h.from[1]) * u + arc;
      this.vy = (y - this.pos[1]) / dt;
      this.pos = [h.from[0] + (h.to[0] - h.from[0]) * u, y, h.from[2] + (h.to[2] - h.from[2]) * u];
      this.speed = Math.hypot(h.to[0] - h.from[0], h.to[2] - h.from[2]) / h.len;
      if (u >= 1) {
        this.hop = null;
        this.vy = 0;
      }
      return;
    }
    let want: [number, number] = [0, 0];
    let face: number | null = null;
    let free = false;
    const foe = f ? f.pos : null;
    const toFoe = foe ? yawTo(this.pos, foe) : this.yaw;
    if (this.mode === 'flee' && this.fleeTo) {
      const p = this.planTo(this.fleeTo, dt);
      const s = p ? this.steerPoint(p) : this.fleeTo;
      if (s && flat(s, this.pos) > 0.05) {
        const a = yawTo(this.pos, s);
        want = [Math.sin(a) * DOBU.flee.speed, Math.cos(a) * DOBU.flee.speed];
      }
    } else if (fighting && foe) {
      switch (intent.move) {
        case 'toward': {
          const p = this.planTo(foe, dt);
          const s = p && p.found ? this.steerPoint(p) : foe;
          if (s) {
            const a = yawTo(this.pos, s);
            want = [Math.sin(a) * intent.speed, Math.cos(a) * intent.speed];
          }
          break;
        }
        case 'circle': {
          const d = Math.max(1e-3, flat(foe, this.pos));
          const rx = (this.pos[0] - foe[0]) / d;
          const rz = (this.pos[2] - foe[2]) / d;
          // Tangent (counter clockwise seen from above for dir +1) plus a pull back into the band.
          const tx = -rz * intent.dir;
          const tz = rx * intent.dir;
          const k = Math.max(-1, Math.min(1, (intent.want - d) * 4));
          want = [(tx * 0.8 + rx * k) * intent.speed, (tz * 0.8 + rz * k) * intent.speed];
          // The body walks its circle (no crab walk: the feet follow the heading); the head looks at him (the look at).
          // Standing in the band with nothing to correct, it turns to face him.
          if (Math.hypot(want[0], want[1]) < 0.08) face = toFoe;
          break;
        }
        case 'face':
          face = toFoe;
          break;
        case 'dash':
          want = [Math.sin(this.dashYaw) * intent.speed, Math.cos(this.dashYaw) * intent.speed];
          face = this.dashYaw;
          free = true;
          break;
        case 'knock':
          want = [this.knock[0], this.knock[1]];
          free = true;
          break;
        default:
          break;
      }
    } else if (goal) {
      const p = this.planTo(goal, dt);
      const s = p && p.found ? this.steerPoint(p) : null;
      const left = flat(goal, this.pos);
      if (s && flat(s, this.pos) > 0.03) {
        const a = yawTo(this.pos, s);
        // P3-015: a tailing rat goes at the speed its gap asks for (slowing into the goal); a hunt or a walk home runs or walks.
        const v = exact ? Math.min(goalSpeed, left * 4) : Math.min(goalSpeed, left > M.runFrom ? goalSpeed : Math.max(M.walk, Math.min(goalSpeed, left * 3)));
        want = [Math.sin(a) * v, Math.cos(a) * v];
      }
      // A tailing rat standing still keeps an eye on him.
      if (exact && foe && Math.hypot(want[0], want[1]) < 0.05) face = toFoe;
    } else if ((this.mode === 'tail' || this.holdT > 0) && foe) {
      face = toFoe;
    } else if (this.mode === 'search') {
      // Looking round: a slow turn on the spot.
      face = this.yaw + 1.2 * dt * 5;
    } else if (this.mode === 'blocked') face = this.lastSeen ? yawTo(this.pos, this.lastSeen) : null;
    else if (this.mode === 'idle') face = this.homeYaw;
    // P4-082: a blocked bite shoves it back along the bite (the knockback taken as it is), facing Haru.
    if (this.shoveT > 0) {
      this.shoveT = Math.max(0, this.shoveT - dt);
      if (intent.phase !== 'windup' && intent.phase !== 'strike' && this.mode !== 'flee') {
        want = [this.knock[0], this.knock[1]];
        free = true;
        if (foe) face = toFoe;
      }
    }
    // The knockback decays.
    const kd = Math.exp(-DOBU.knockDecay * dt);
    this.knock = [this.knock[0] * kd, this.knock[1] * kd];
    // Accelerate toward the wanted velocity (a dash and a knockback are taken as they are).
    if (free) this.vel = [...want];
    else {
      const dx = want[0] - this.vel[0];
      const dz = want[1] - this.vel[1];
      const dl = Math.hypot(dx, dz);
      const speeding = Math.hypot(want[0], want[1]) > Math.hypot(this.vel[0], this.vel[1]);
      const a = (speeding ? M.accel : M.brake) * dt;
      if (dl <= a) this.vel = [...want];
      else this.vel = [this.vel[0] + (dx / dl) * a, this.vel[1] + (dz / dl) * a];
    }
    // Keep off the other rats and off Haru (no colliders between them).
    this.separate(foe, intent.phase === 'strike');
    // The heading: toward the face target, else along the motion.
    const sp = Math.hypot(this.vel[0], this.vel[1]);
    const wantYaw = face ?? (sp > 0.06 ? Math.atan2(this.vel[0], this.vel[1]) : this.yaw);
    const dy = wrap(wantYaw - this.yaw);
    const maxTurn = M.turnRate * dt * (intent.phase === 'strike' ? 0 : 1);
    this.yaw = wrap(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, dy)));
    this.turn = wrap(this.yaw - this.prevYaw) / dt;
    this.advance(dt);
  }

  private separate(foe: Vec3Tuple | null, striking: boolean): void {
    for (const o of this.env.others()) {
      if (o === this || o.mode === 'gone') continue;
      const q = o.feet;
      const d = flat(q, this.pos);
      if (d < 0.2 && d > 1e-4) {
        const k = (0.2 - d) * 6;
        this.vel = [this.vel[0] + ((this.pos[0] - q[0]) / d) * k, this.vel[1] + ((this.pos[2] - q[2]) / d) * k];
      }
    }
    if (foe && !striking) {
      const d = flat(foe, this.pos);
      if (d < 0.2 && d > 1e-4) {
        const k = (0.2 - d) * 6;
        this.vel = [this.vel[0] + ((this.pos[0] - foe[0]) / d) * k, this.vel[1] + ((this.pos[2] - foe[2]) / d) * k];
      }
    }
  }

  /** Moves the feet by the velocity over the grid: blocked cells stop it (it slides along a wall), a step up or down becomes a hop. */
  private advance(dt: number): void {
    const grid = this.env.grid();
    const sm = this.env.speedMul?.(this.pos) ?? 1;
    const mul = Number.isFinite(sm) ? Math.max(0.05, Math.min(1, sm)) : 1;
    const nx = this.pos[0] + this.vel[0] * dt * mul;
    const nz = this.pos[2] + this.vel[1] * dt * mul;
    const ok = (x: number, z: number): boolean => !grid || grid.walkable(x, z);
    let x = nx;
    let z = nz;
    if (!ok(x, z)) {
      if (ok(nx, this.pos[2])) {
        z = this.pos[2];
        this.vel[1] = 0;
      } else if (ok(this.pos[0], nz)) {
        x = this.pos[0];
        this.vel[0] = 0;
      } else {
        x = this.pos[0];
        z = this.pos[2];
        this.vel = [0, 0];
      }
    }
    // Floor under the new spot: a walk follows it; a higher or lower cell within the move set is a hop or a drop.
    const gh = grid ? grid.heightAt(x, z) : null;
    const M = DOBU.move;
    if (gh !== null && Math.abs(gh - this.pos[1]) > M.step + 0.01) {
      const dh = gh - this.pos[1];
      if ((dh > 0 && dh <= M.hopUp) || (dh < 0 && -dh <= M.drop)) {
        // Hop onto the cell's middle a little further on.
        const a = Math.atan2(this.vel[0], this.vel[1]);
        const to: Vec3Tuple = [x + Math.sin(a) * 0.06, gh, z + Math.cos(a) * 0.06];
        this.hop = { from: [...this.pos], to, t: 0, len: M.hopTime * (dh < 0 ? 0.6 + Math.min(0.6, -dh) : 1) };
        this.speed = Math.hypot(this.vel[0], this.vel[1]);
        return;
      }
      // Too high (or too deep): stay.
      x = this.pos[0];
      z = this.pos[2];
      this.vel = [0, 0];
    }
    const g = this.ground(x, z, this.pos[1] + 0.06);
    const y = g ? g.y : (gh ?? this.pos[1]);
    this.speed = Math.hypot(x - this.pos[0], z - this.pos[2]) / dt;
    this.pos = [x, y, z];
    this.vy = 0;
  }

  /** The strike's jaws: a circle ahead of the feet; on Haru it bites (the region runtime asks his dodge first). */
  private bite(f: FoeView | null): void {
    if (!f || f.out || !this.brain.jawsOpen) return;
    const ahead = DOBU.jaw.ahead * this.scale;
    const jx = this.pos[0] + Math.sin(this.yaw) * ahead;
    const jz = this.pos[2] + Math.cos(this.yaw) * ahead;
    if (jawDistance([jx, jz], f) > DOBU.jaw.r + DOBU.haru.r || Math.abs(f.pos[1] - this.pos[1]) > 0.15) return;
    const kind = this.brain.attack ?? 'bite';
    // P5-012: Haru's shield judges the strike first: a perfect block staggers this rat, a block spends it on the cap.
    const guard = this.env.guard?.(kind, [...this.pos], this.id) ?? 'none';
    if (guard === 'perfect') {
      this.parried();
      return;
    }
    const ev: BrainEvent[] = [];
    this.brain.landed(ev);
    // The snout meets him: the snap stops dead (it never runs on into his body).
    this.vel = [0, 0];
    if (guard === 'block') {
      this.shieldBlocks++;
      this.env.bus.emit('rival:attack', { id: this.id, kind, phase: 'blocked', pos: r3(this.pos) });
      this.handle(ev);
      return;
    }
    this.bitHaru++;
    this.sfx('sfx_combat_bite');
    const n = kind === 'lunge' ? DOBU.lunge.damage : DOBU.bite.damage;
    this.env.bus.emit('player:damage', { n, source: `${kind}:${this.id}`, pos: [jx, this.pos[1] + 0.04, jz] });
    this.handle(ev);
  }

  // ---- Drawing

  /** P7-185: true until a posed frame has settled the body (30 still updates: 10 to 20 ms). */
  get settlePending(): boolean {
    return this.settle;
  }

  /**
   * Per render frame: interpolate between the last two steps and pose the body. `holdSettle` (P7-185: the frame of its
   * spawn, or another new rat settles this frame) keeps the body hidden and unposed for this frame, so the spawn's frame
   * builds and a group stepping out at once settles one rat per frame after it.
   */
  sync(alpha: number, animDt: number, holdSettle = false): void {
    if (this.mode === 'gone') return;
    const a = Math.min(1, Math.max(0, alpha));
    const p: Vec3Tuple = [this.prev[0] + (this.pos[0] - this.prev[0]) * a, this.prev[1] + (this.pos[1] - this.prev[1]) * a, this.prev[2] + (this.pos[2] - this.prev[2]) * a];
    const yaw = this.prevYaw + wrap(this.yaw - this.prevYaw) * a;
    this.object.position.set(...p);
    // P4-067: a stunned rat sways on its feet (a slow roll), so the finisher window reads at a glance. P5-011: up from a
    // takedown it sways slower for `TAKEDOWN.dazed` s (dazed), and in the stir tell it shivers where it lies.
    let sway = this.stunT > 0 ? Math.sin(this.clock * 9) * 0.07 * Math.min(1, this.stunT / 0.2) : 0;
    if (this.dazedT > 0) sway += Math.sin(this.clock * 5) * 0.08 * Math.min(1, this.dazedT / 0.6);
    if (this.stunClock?.phase === 'stir') sway += Math.sin(this.clock * 31) * 0.035 * (0.6 + 0.4 * Math.sin(this.clock * 4.5));
    this.object.rotation.set(0, yaw, sway);
    this.drawFeel();
    this.drawCamp(p);
    if (animDt <= 0) return;
    if (this.settle && holdSettle) {
      this.model.object.visible = false;
      return;
    }
    this.object.updateMatrixWorld(true);
    const f = this.env.foe();
    const fighting = this.mode === 'hunt' || this.mode === 'blocked';
    // A tailing rat watches him too (the head look at), from further off.
    const near = !!f && ((fighting && flat(f.pos, p) < 3) || (this.mode === 'tail' && flat(f.pos, p) < 6)) && this.brain.phase !== 'strike';
    // P5-006: a camp rat's head looks where its eyes do (a corner's look round, a wary stare at the spot).
    const campLook = !near && this.campActive && this.mode !== 'down' && this.mode !== 'sentry' && Math.abs(this.lookOff) > 0.02;
    const wary = !near && this.camp && this.mode === 'wary' ? this.camp.meter.lastKnown : null;
    if (near && f) {
      this.lookAt.set(f.pos[0], f.pos[1] + 0.06, f.pos[2]);
      this.anim.look.target = this.lookAt;
    } else if (wary) {
      this.lookAt.set(wary[0], wary[1] + 0.06, wary[2]);
      this.anim.look.target = this.lookAt;
    } else if (campLook) {
      const g = yaw + this.lookOff;
      this.lookAt.set(p[0] + Math.sin(g) * 2, p[1] + 0.06, p[2] + Math.cos(g) * 2);
      this.anim.look.target = this.lookAt;
    } else if (this.looking) this.anim.look.target = null;
    this.looking = near || !!wary || campLook;
    const campFace = this.mode === 'down' || this.dazedT > 0 ? 'sleepy' : (this.mode === 'search' && this.camp?.act === 'search') || this.mode === 'wary' || this.mode === 'investigate' || this.mode === 'look' || (this.mode === 'sentry' && this.camp?.act === 'track') ? 'suspicious' : null;
    const face = campFace ?? (this.mode === 'flee' ? 'scared' : this.stunT > 0 ? 'surprised' : fighting ? 'angry' : this.mode === 'search' || this.mode === 'tail' ? 'suspicious' : this.mode === 'run' ? 'smug' : 'neutral');
    if (face !== this.faceShown) {
      this.faceShown = face;
      this.anim.face.setPreset(face);
    }
    const airborne = this.hop !== null || (this.mode === 'run' && this.runAir);
    const motion: RatMotion = {
      speed: this.brain.phase === 'strike' ? 0 : this.speed,
      sprint: this.speed > 1.8,
      airborne,
      turn: this.turn,
      forced: null,
      life: airborne ? 0 : 1,
      vy: this.vy,
      fall: airborne ? 30 : 0,
    };
    if (this.settle) {
      this.settle = false;
      for (let i = 0; i < 30; i++) this.anim.update(1 / 60, { ...motion, speed: 0 });
      this.model.object.visible = true;
    }
    this.anim.update(animDt, motion);
  }

  /** P5-006: the lamp's light on the drawn lens and the flame's glow; the floor cone on the drawn feet. */
  private drawCamp(p: Vec3Tuple): void {
    if (this.cone) {
      const floor = this.spec.sentry?.floorY ?? this.env.floorY ?? 0;
      this.cone.place(p[0], this.camp?.role === 'sentry' ? floor : p[1], p[2]);
    }
    const hg = this.headgear;
    if (!hg) return;
    const f = this.lamp?.strength ?? (this.flicker && this.mode !== 'down' ? this.flicker.factor : 0);
    hg.flame.emissiveIntensity = 5 * f;
    hg.lens.visible = true;
    this.object.updateMatrixWorld(true);
    hg.lens.getWorldPosition(this.lensW);
    // The lens in the body's frame, for the sim's light source (measured off the drawn head, so the light and the flame agree).
    const c = Math.cos(this.object.rotation.y);
    const sn = Math.sin(this.object.rotation.y);
    const dx = this.lensW.x - p[0];
    const dz = this.lensW.z - p[2];
    this.lensLocal = [dx * c - dz * sn, this.lensW.y - p[1], dx * sn + dz * c];
    this.lamp?.draw(this.lensW);
  }

  /**
   * P4-067 hit and telegraph feel on the drawn rat (from the sim clock, so a hit stop holds it): a white flash for
   * `FEEL.flash` s after a hit and a squash that springs back (a heavier one for a lunge), a red pulse on the coat through a
   * telegraph that brightens to the strike.
   */
  private drawFeel(): void {
    const F = RIVAL_FEEL;
    let k = 0;
    let kind: 'none' | 'hit' | 'telegraph' | 'guard' = 'none';
    let rgb: [number, number, number] = [0, 0, 0];
    if (this.hitAgo < F.flash) {
      k = 1 - this.hitAgo / F.flash;
      kind = 'hit';
      rgb = [F.hit[0] * k, F.hit[1] * k, F.hit[2] * k];
    } else if (this.blockAgo < F.flash && this.brain.phase !== 'windup') {
      // P4-082: a bite met the guard: a short cool flash (not the white of a hit).
      k = 1 - this.blockAgo / F.flash;
      kind = 'guard';
      const g = DOBU.guard.flash;
      rgb = [g[0] * k, g[1] * k, g[2] * k];
    } else if (this.flashing()) {
      // P4-082: the red flash comes the same `lead` s before every strike (a lunge's longer crouch starts unlit), so "dodge
      // on the red flash" times a bite and a lunge alike.
      const u = Math.min(1, 1 - (this.brain.strikeIn ?? 0) / F.lead);
      // P4-082: brighter the farther it stands from Haru (small on screen), so the flash reads at range.
      const f = this.env.foe();
      const gain = f ? telegraphGain(flat(f.pos, this.pos)) : 1;
      k = (F.tele[0] + (F.tele[1] - F.tele[0]) * u * (0.75 + 0.25 * Math.cos(this.brain.t * F.pulse))) * gain;
      kind = 'telegraph';
      rgb = [F.red[0] * k, F.red[1] * k, F.red[2] * k];
    }
    if (kind !== this.flashShown.kind || Math.abs(k - this.flashShown.k) > 1e-3) {
      this.model.setFlash(rgb[0], rgb[1], rgb[2]);
      this.flashShown = { kind, k };
    }
    const sq = this.hitAgo < F.squashFor ? (1 - this.hitAgo / F.squashFor) ** 2 * (this.hitHeavy ? F.squash[1] : F.squash[0]) : this.blockAgo < F.squashFor ? (1 - this.blockAgo / F.squashFor) ** 2 * F.block : 0;
    this.object.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
  }

  /** The see-through boxes for the follow camera (a rival between the lens and Haru). */
  get occluder(): ActorOccluder {
    if (!this.occ) this.occ = { id: `rival:${this.id}`, root: this.object, fit: SkinnedOccluder.of(this.model.mesh) };
    return this.occ;
  }

  /** The HUD eye: a guard-like state and the sight meter. */
  eye(): { id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'rat' } | null {
    if (this.mode === 'gone' || this.mode === 'flee' || this.mode === 'down') return null;
    // P5-006: a camp rat shows the shared meter's state (suspicious, investigating, alert) and fill.
    const m = this.camp;
    if (m && this.campActive) {
      const st = m.meter.state;
      const state = st === 'alert' ? 'alert' : m.act === 'investigate' || m.act === 'look' || m.act === 'search' || st === 'investigating' ? 'investigate' : st === 'suspicious' || m.act === 'wary' ? 'suspicious' : m.act === 'return' ? 'return' : 'patrol';
      return { id: this.id, state, meter: Number(m.meter.value.toFixed(3)), pos: [...this.pos], kind: 'rat' };
    }
    const hot = this.mode === 'hunt' || this.mode === 'blocked' || this.mode === 'run';
    const state = hot ? 'alert' : this.mode === 'tail' ? 'suspicious' : this.mode === 'search' ? 'search' : this.mode === 'return' ? 'return' : this.meter >= 0.5 ? 'suspicious' : 'patrol';
    return { id: this.id, state, meter: hot ? 1 : this.mode === 'tail' ? Math.max(0.6, this.meter) : this.meter, pos: [...this.pos], kind: 'rat' };
  }

  info(): RivalInfo {
    const f = this.env.foe();
    const b = this.brain.info();
    return {
      id: this.id,
      kind: this.ratKind,
      group: this.group.id,
      mode: this.mode,
      pos: r3(this.pos),
      yaw: Number(this.yaw.toFixed(3)),
      speed: Number(this.speed.toFixed(3)),
      meter: Number(this.meter.toFixed(3)),
      sees: this.sees,
      phase: b.phase,
      attack: b.attack,
      t: b.t,
      strikeIn: b.strikeIn,
      health: b.health,
      max: b.max,
      token: b.token,
      alive: this.alive(),
      dist: f ? Number(flat(f.pos, this.pos).toFixed(3)) : null,
      blocked: this.mode === 'blocked' ? (this.waitAt?.why ?? null) : null,
      gap: this.mode === 'blocked' ? (this.waitAt?.gap ?? null) : null,
      unseen: Number(Math.min(99, this.unseen).toFixed(2)),
      hits: this.hits,
      bitHaru: this.bitHaru,
      dodged: this.dodgedBy,
      shieldBlocked: this.shieldBlocks,
      parried: this.parriedBy,
      stunned: this.stunned(),
      stun: Number(this.stunT.toFixed(3)),
      flash: { kind: this.flashShown.kind, k: Number(this.flashShown.k.toFixed(3)) },
      hitAgo: Number.isFinite(this.hitAgo) ? Number(this.hitAgo.toFixed(3)) : null,
      guard: this.guards('bite'),
      blocks: this.blocks,
      engaged: this.engaged(),
      tail: this.spec.tail ? { keep: Number(this.tailKeep.toFixed(3)), gap: Number(this.tailGap.toFixed(3)), station: this.station, on: this.onTrail, block: this.tailBlock?.why ?? null, blockAt: this.tailBlock ? r3(this.tailBlock.pos) : null } : null,
      run: this.run
        ? { s: Number(this.run.s.toFixed(3)), length: Number(this.run.length.toFixed(3)), foeS: Number(this.run.foeS.toFixed(3)), behind: Number(this.run.behind.toFixed(3)), speed: Number(this.run.speed.toFixed(3)), farT: Number(this.run.farT.toFixed(3)), lost: this.run.lost, done: this.run.done, points: this.run.points.map((q) => ({ at: [...q.at] as Vec3Tuple, ...(q.move ? { move: q.move } : {}) })) }
        : null,
      camp: this.campInfo(),
      shown: this.object.visible && this.model.object.visible,
    };
  }

  /** P5-006: the camp snapshot (null: not a camp rat). */
  campInfo(): CampInfo | null {
    const m = this.camp;
    if (!m) return null;
    const w = this.walker;
    const p = this.partner();
    const fl = this.flicker;
    return {
      role: m.role,
      act: m.act,
      meter: Number(m.meter.value.toFixed(3)),
      state: m.meter.state,
      lastKnown: m.meter.lastKnown ? r3(m.meter.lastKnown) : null,
      unseenFor: Number(Math.min(99, m.meter.unseenFor).toFixed(2)),
      rate: Number((m.last?.rate ?? 0).toFixed(4)),
      reason: m.last?.reason ?? null,
      gaze: Number(this.gaze.toFixed(3)),
      goal: m.goal ? r3(m.goal) : null,
      route: w ? { s: Number(w.s.toFixed(3)), length: Number(w.route.length.toFixed(3)), pause: Number(w.pauseLeft.toFixed(2)), corner: w.corner, turns: w.turns } : null,
      lead: this.pairLead,
      partnerGap: p ? Number(flat(p.feet, this.pos).toFixed(3)) : null,
      lamp: fl
        ? { phase: fl.phase, factor: Number((this.mode === 'down' ? 0 : fl.factor).toFixed(3)), gapLeft: Number(fl.gapLeft.toFixed(2)), nextGapIn: Number(fl.nextGapIn.toFixed(2)), aim: r3(this.aimPt), lens: r3(this.lens), dir: r3(this.lampDir), yaw: Number(this.yaw.toFixed(3)) }
        : null,
      down: m.act === 'down' ? Number((Number.isFinite(this.downT) ? this.downT : 9999).toFixed(2)) : null,
      bodies: [...m.bodies],
      stun: this.stunClock ? { t: Number(this.stunClock.t.toFixed(2)), left: Number(this.stunClock.left.toFixed(2)), phase: this.stunClock.phase } : null,
      seized: Number(this.seizeT.toFixed(3)),
    };
  }

  dispose(): void {
    this.endChase('abort');
    this.brain.group.release(this.id);
    this.object.removeFromParent();
    this.model.dispose();
    // P5-006: the lamp goes back to the pool, the cone off the floor.
    if (this.lamp) {
      this.lamp.dispose();
      this.env.lamps?.give(this.lamp.light);
      this.lamp = null;
    }
    this.cone?.dispose();
    this.cone = null;
  }
}
