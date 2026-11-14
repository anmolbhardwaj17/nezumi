import * as THREE from 'three';
import { CLIPS } from './clips/library';
import { HeadLook } from './clips/lookAt';
import { ClipPlayer } from './clips/player';
import { BonePose, HEAD_SHARES } from './clips/rig';
import { FOOT_GAITS, type GroundFn } from './feet';
import { applyTired, GALLOP_FLEX, lerpPose, neutralPose, pickLocomotion, type RatPose, type RatState, solveGait, STRIDE, TIRED } from './gait';
import { RatLocomotion } from './locomotion';
import { DEFAULT_TAIL_STEP } from './tail';
import type { RatModel } from './ratModel';
import { GLANCE, RatFace, type FaceRigBones } from './face/faceRig';
import { SurfaceFollow, type SurfaceDrive } from './spine/surfaceFollow';
import { PoleWrap } from './poleWrap';
import { IDLE_LIFE, idleCadenceDebug, idleDebug, IdleMotion, idleSeed, type IdleBeat } from './idleMotion';
import { dirAngles, facingOf, registerIdleProbe, type IdleProbeEntry } from '../../debug/idleProbe';

export interface RatMotion {
  /** Horizontal ground speed in m/s (or climb speed in m/s while climbing). */
  speed: number;
  sneak?: boolean;
  sprint?: boolean;
  airborne?: boolean;
  /** Turn rate in rad/s (leans the body into turns). */
  turn?: number;
  /** Forces a state (climb, carry, gnaw ... driven by verbs or debug). */
  forced?: RatState | null;
  /** 0 to 1: squeeze crawl or hide tuck, shown as the `crawl` clip (a low long pose), never as a scale. */
  crawl?: number;
  /** Sideways lean (rad, + leans to the rat's left), on a balance line: the body rolls, the tail counters it (P2-055). */
  lean?: number;
  /**
   * On a balance line (P2-061): `on` 0..1 (eased here), the paws close in to `half` m either side of the body's middle
   * line (the line under it), the `balance` pose (crouched, head level on the line) and the tail held out behind on
   * `TAIL_BALANCE_LINE`, countering the lean. Null or left out: off.
   */
  balance?: { on: number; half: number } | null;
  /** P2-030: 0..1 the `cower` pose (Kobu frozen while Haru sneaks: hunched into a ball, ears flat), eased here. */
  cower?: number;
  /** Reared up on the hind legs (P2-056): the rear_up clip holds while true, and the nose twitches. */
  rear?: boolean;
  /** Climbing (P2-056): the surface the rat is on, or null. The body turns onto it (`CLIMB_POSE`). */
  climb?: ClimbSurface | null;
  /**
   * A surface transition (P2-081): the spine follows the surface path of a corner, edge or pipe (`SurfaceFollow`). While
   * it has weight it owns the trunk and replaces the rigid quarter turn of `CLIMB_POSE`.
   */
  surface?: SurfaceDrive | null;
  /** 0..1 progress over an edge (P2-081): drives the `crest` clip (the pull up's limbs) while the body arches over. */
  crest?: number | null;
  /**
   * Body weight (P2-103): bank, lean, gathers and follow-through, stepped on the owner's sim clock (the player's
   * `bodyWeight.ts`) and drawn here on the gait. Null or left out: none (labs, NPC rats).
   */
  body?: BodyPoseIn | null;
  /** Gait life 0..1 (P2-103, `GAIT_LIFE`): the stride's rise and fall, step roll and steadied head. 0 or left out: the plain gait (labs). */
  life?: number;
  /** Skid pose weight 0..1 (P2-103): the skid-turn slides on the braced legs (the `skid` clip) instead of galloping. */
  skid?: number;
  /**
   * In the air (P2-127): the body's vertical speed (m/s, + up) and its downward acceleration (m/s2, the jump's gravity of
   * this step), from the owner's sim. The tail lifts on the way up and lowers into the landing with the vertical speed,
   * and falls with the body (no lag from the fall itself). Left out: the tail held up as on the way up, falling slowly.
   */
  vy?: number;
  fall?: number;
  /**
   * Hanging on a cord (P2-063): the `swing` clip's time (s, its 1.2 s pumping loop), set by the owner from the swing's
   * phase (knees up at the forward peak, legs out behind at the back peak). Null or left out: the clip fades out.
   */
  swing?: number | null;
  /**
   * Riding a slide (P2-064): `on` 0..1 (eased here with `SLIDE_FADE`) holds the `slide` clip (crouched, legs braced, the
   * feet riding with the body); on a rail (`rail`) nothing is under the tail but the rail, so it is held out, not laid on
   * the floor. Null or left out: off.
   */
  slide?: { on: number; rail: boolean } | null;
  /**
   * Swimming (P4-012): `on` 0..1 (eased here with `SWIM_FADE`) holds the `swim` clip (paddling, head up, the tail a rudder)
   * at the owner's stroke time `t` (s on the clip's loop, `SWIM_STROKE`). Null or left out: off.
   */
  swim?: { on: number; t: number } | null;
  /**
   * P4-072: something in the mouth. Sprinting with it is the gallop (never the carry trot sped up), with the carry's head
   * lift on it (`CARRY_GALLOP_HEAD`) so the load clears the floor and the forelegs.
   */
  carry?: boolean;
  /** P4-072: stamina run out: the trot gets the tired look (`applyTired`), eased in and out over `TIRED.fade` s. */
  tired?: boolean;
  /**
   * P5-012: 0..1 the shield guard (the owner eases it): the left foreleg, with the bottle cap strapped to it, comes up in
   * front of the chest over the walking IK (`GUARD_ARM`); the other three legs keep walking.
   */
  guard?: number;
  /**
   * P4-072: the top speed of the sprint now (m/s; 0 or left out when not sprinting). A sprint capped low (a balance line,
   * wading, a slow buff) gallops on a short stride (`gallopStride`); the speeding up and slowing down of a full sprint keep
   * the full stride.
   */
  sprintTop?: number;
  /**
   * P7-254: the shot owns the head (a cutscene, a line on screen): the idle's head settle and its beats (looks aside, sniffs,
   * ear flicks, weight shifts) fade out over `IDLE_LIFE.shotTau`, so only the talk, look and listen poses move the head.
   * The breath in the body stays.
   */
  shot?: boolean;
}

/**
 * P5-012 the shield guard's left foreleg (euler YXZ in each bone's rest frame, rad): the shoulder and the upper arm swing
 * forward and in, the forearm comes up across the front of the chest (the cap on its outside faces the foe), the paw curls.
 * Set after the foot IK, so the raised leg leaves the walk to the other three.
 */
export const GUARD_ARM: ReadonlyArray<readonly [string, number, number, number]> = [
  ['shoulderL', -0.15, 0, -0.05],
  ['upperArmL', -0.95, 0.1, -0.16],
  ['forearmL', -0.62, 0, 0],
  ['pawL', 0.35, 0, 0],
];

/** P4-072: head lift (rad, nose up) on the gallop while carrying, the carry trot's own lift (`GAITS.carry.headDown`). */
export const CARRY_GALLOP_HEAD = 0.25;

/** What the animator reads of the owner's body weight (P2-103, `BodyWeight` in src/actors/player/bodyWeight.ts). */
export interface BodyPoseIn {
  /** Shoulder and hips bank (rad, + left side down). */
  bankS: number;
  bankH: number;
  /** Lean (rad, + nose down), hips drop (m, + down), head dip (rad, + nose down). */
  lean: number;
  drop: number;
  headDip: number;
  /** Tail flick (rad, + up) and ear flick (rad, + forward). */
  tail: number;
  ear: number;
  /** Jump crouch 0..1: the back bunches and the pelvis tucks for the push. */
  bunch: number;
}

/**
 * Gait life (P2-103, Anmol 2026-10-10 "feels too flat"): on top of the solved gait, for rats whose owner asks for it
 * (`RatMotion.life`). At a walk or trot the body rises and falls `walkBob` m more with each step (twice a cycle, highest
 * mid stance) and the shoulders and hips roll `walkRoll` rad against each other with the diagonal pairs; in the gallop
 * the girdles rise `gallopLift` times higher in each flight (the foot IK's see-saw), the body rides `gallopRaise` m
 * higher (less crouched), lifts up to `gallopExt` m more in the extended flight and rolls `gallopRoll`. The head is steadied against the bob: the neck takes back `headSteady`
 * of the front's rise and fall (the skull stays level) and `headRoll` of the shoulders' roll. `leanPivot` is how far ahead
 * of the hips (m at scale 1) a lean turns the body, so the middle of the back stays put. In a jump gather the back
 * bunches `gatherBunch` rad (summed over the spine) and the pelvis tucks `gatherTuck` rad at the full crouch.
 */
export const GAIT_LIFE = { walkBob: 0.0035, walkRoll: 0.075, gallopLift: 0.9, gallopRaise: 0.0045, gallopExt: 0.007, gallopRoll: 0.03, headSteady: 0.65, neck: 0.032, headRoll: 0.6, leanPivot: 0.035, tailFlick: 2.4, gatherBunch: 0.32, gatherTuck: 0.12 } as const;

/** What the rat climbs: a flat wall or a pole, with where its surface is in the feet frame. */
export interface ClimbSurface {
  kind: 'wall' | 'pole';
  /** Distance (m, world) from the feet point to the climbed surface, straight ahead (the wall face, the pole's near line). */
  surface?: number;
  /** Height (m, world) of the hind feet over the feet point: the player slides the body down the wall near the top. */
  lift?: number;
  /**
   * P2-062: a round pole's radius (m, world). Its near line is `surface` ahead of the feet point, its axis `radius` past
   * that along the body's up: the limbs wrap round it (`PoleWrap`). Left out (a cable on a counter front): no wrap.
   */
  radius?: number;
  /** P2-062: extra tail lift (rad) off the climbed surface, so the tail hangs clear of a pole leaning on under the rump. */
  tailLift?: number;
}

/**
 * Climb pose (P2-056, GAME.md "Spine in moves": the spine follows the surface on walls, pipes and poles): the climb clips
 * are poses on the body's floor plane; the animator turns the body nose up a quarter turn about the hips so that plane is
 * the climbed surface `surface` m in front of the feet point (the player's `CLIMB.offset`), the back straight along it,
 * the hind feet `lift` m over the feet point (so the rump stays off the floor at the bottom of a climb). On a pole the
 * plane sits `poleSink` past the pole's near line (the folded limbs wrap round it, the belly touches it). P2-062: on a
 * round pole (`ClimbSurface.radius`) `roundSink` more: the wrapped limbs pull the flanks in, so the belly lies on it.
 */
export const CLIMB_POSE = { surface: 0.033, lift: 0.045, poleSink: 0.013, roundSink: 0.005 } as const;

/**
 * Rear up nose twitch (P2-056, GAME.md 6 to 10 Hz): the skull nods and turns a little and the whiskers fan at `hz`,
 * scaled by the rear_up clip's weight, so it fades in and out with the pose.
 */
export const NOSE_TWITCH = { hz: 8, pitch: 0.07, yaw: 0.035, whisker: 0.3 } as const;

/**
 * Spine bend into turns (P2-055, GAME.md "Rat anatomy": 25 degrees or more at a 3 rad/s running turn, each of the middle
 * four spine bones 3 or more; 12 or more walking at 2 rad/s): the whole back yaws toward the inside by `k` x the turn
 * rate (rad per rad/s), at most `max`, spread evenly over the spine bones; the pelvis turns out by a quarter of it, so the
 * body bends round the turn like a bow about its middle.
 */
export const SPINE_TURN: { k: Partial<Record<RatState, number>>; max: number } = {
  k: { run: 0.2, walk: 0.14, carry: 0.12, sneak: 0.12, idle: 0.05 },
  max: 0.75,
};
/**
 * Tail balance (P2-055): it swings `turn` rad per rad/s to the outside of a turn, `lean` rad per rad of lean to the side
 * opposite a lean (in a jump: `TAIL_AIR`); while it balances it is up to `hold` times stiffer (held, not dragged).
 */
export const TAIL_BALANCE = { turn: 0.35, lean: 5, hold: 2.5 } as const;

/**
 * Tail on a balance line (P2-061): the rest curve blends to a line held out behind (pitch `base` rad at the rump to
 * `tip` at the tip, + up, hips frame), no floor under it, held `hold` times stiffer; the balance weight eases in and out
 * with `tau` s. Its swing against the lean is `TAIL_BALANCE.lean`.
 */
export const TAIL_BALANCE_LINE = { base: 0.12, tip: 0.02, hold: 1.5, tau: 0.08 } as const;

/**
 * Tail in a jump (P2-127): in the air the tail's rest curve blends (time constant `tau` s) to a soft line, up and back
 * from the rump with the tip trailing flatter: pitch `rise.base` at the rump to `rise.tip` at the tip (rad, + up, hips
 * frame) while the rat goes up, easing to `fall` as it comes down at `fallSpeed` m/s (smoothstep), so the tail lowers
 * into the landing. It also curls `curl` rad per segment to one side, so seen from behind (the follow camera) it reads as
 * a curve, not a straight line. The old air lift curled the whole rest curve past vertical, and the falling body left
 * the light tail behind: a pole. In the air the tail's gravity is its own plus the body's (`RatMotion.fall`): it falls with the body.
 */
export const TAIL_AIR = { rise: { base: 0.7, tip: -0.05 }, fall: { base: 0.2, tip: -0.2 }, fallSpeed: 2.2, curl: 0.08, tau: 0.06 } as const;

/** The tail's jump line at vertical speed `vy` (m/s, + up; undefined: on the way up): rump and tip pitch (rad). */
export function tailAirLine(vy: number | undefined): { base: number; tip: number } {
  const k0 = vy === undefined || vy >= 0 ? 0 : Math.min(1, -vy / TAIL_AIR.fallSpeed);
  const k = k0 * k0 * (3 - 2 * k0);
  const R = TAIL_AIR.rise;
  const F = TAIL_AIR.fall;
  return { base: R.base + (F.base - R.base) * k, tip: R.tip + (F.tip - R.tip) * k };
}

/**
 * Idle sniff (P2-057, GAME.md "Spine in moves": the back arches when sniffing): standing still this long (s) the rat
 * sniffs (the additive `sniff` clip), then again every `every` s while it stays idle.
 */
export const SNIFF = { first: 2.2, every: 4.5 } as const;

/** The idle tail sway starts this long (s) after the rat stops and fades in over `fade` s (P2-103 follow-through). */
export const IDLE_SWAY = { after: 0.8, fade: 1.2 } as const;

/** Speed (m/s) from which the walk and run gaits' tail wave is at full size (P2-103: below it, it shrinks to nothing). */
export const TAIL_WAVE_FULL = 1.0;

/** Skid pose fade in and out (s, linear in weight; 6 frames in is under the clips' 0.15 rad per frame rule). */
export const SKID_FADE = { in: 0.1, out: 0.18 } as const;
/** P2-064: the slide clip's weight eases in and out over these times (s): quick onto the slide, a little softer off it. */
export const SLIDE_FADE = { in: 0.1, out: 0.16 } as const;
/** P4-012: the swim clip's weight eases in and out over these times (s). */
export const SWIM_FADE = { in: 0.2, out: 0.2 } as const;
/** P2-030: the cower pose eases in and out with this time constant (s): a flinch, quicker than the balance stance. */
export const COWER_TAU = 0.08;

/**
 * P7-169: an elder's bearing (`RatParams.elder`, Tetsu after the ending): standing still, a body pose on the base (as the
 * owner's body weight would give) with the back humped (`bunch`), the pelvis tucked, the head hung low (`headDip`), the
 * ears and the tail a little down, the hips a few mm lower; and the idle clock (breathing, sway) at `clock` of real time.
 */
export const ELDER = { pose: { bankS: 0, bankH: 0, lean: 0.04, drop: 0.003, headDip: 0.38, tail: -0.12, ear: -0.12, bunch: 1.6 }, clock: 0.6 } as const;

/** Tail stiffness multiplier while it follows a surface (P2-081). */
const SURFACE_TAIL_HOLD = 30;

const BLEND_RATE = 16;
/** After a state change the gait pose crossfades for this long (s); then it follows the solver exactly. */
const STATE_FADE = 0.3;

/**
 * Drives one RatModel. Layers (TECH.md "Rat rig"): the procedural gait (state from motion, phase advanced by distance
 * travelled so feet keep pace with the ground, poses blended), then the pose clips (`clips`: crossfaded keyframe clips
 * with bone masks, the crawl as a driven layer, additive squash), then the head look at (`look`), then the verlet tail.
 */
export class RatAnimator {
  state: RatState = 'idle';
  /** Gait phase in radians. */
  phase: number;
  /** Free running clock in seconds (idle sniffing, whisker twitch). */
  time: number;
  readonly pose: RatPose = neutralPose();
  /** Pose clips over the gait (P2-053): `clips.play('flip')`, `clips.stop('ledge_hang')` ... */
  readonly clips: ClipPlayer;
  /** Head and neck look at, after the clips: set `look.target` to a world point (a sound) or null. */
  readonly look = new HeadLook();
  /**
   * The face rig (P2-073): presets (`face.setPreset('scared')`), blinks, eye aim, ears, whiskers and nose. The eyes follow
   * the head's look target (`look.target`) or a glance (`glance`).
   */
  readonly face: RatFace;
  /**
   * A glance (P2-073): the eyes go to this world point at once and the head follows only past `GLANCE.lead` (30 degrees);
   * with `glanceHead` false only the eyes move. It overrides `look.target` while set (sounds, interactables, guards and
   * the speaker in a talk: driven by the next task). Null: the eyes follow `look.target`.
   */
  glance: THREE.Vector3 | null = null;
  glanceHead = true;
  private readonly faceBones: FaceRigBones;
  private readonly glanceTmp = new THREE.Vector3();
  private readonly aimTmp: [number, number] = [0, 0];
  /** Foot planting, body adapt and leg IK (P2-054): runs under the clips, gives way to clips that own the body. */
  readonly loco: RatLocomotion;
  /** Surface following spine (P2-081): corners, edges, pipes; driven by `RatMotion.surface`. */
  readonly surface: SurfaceFollow;
  /** P2-062: the limbs closed round a pole (after the surface follow's feet). */
  readonly poleWrap: PoleWrap;
  private readonly wrapAxis = new THREE.Vector3();
  private readonly wrapUp = new THREE.Vector3();
  /** The crest clip weight this frame (P2-081). */
  crestWeight = 0;
  /** The gait as bones, and the final layered pose written to the model this frame. */
  readonly base: BonePose;
  readonly out: BonePose;
  private readonly target: RatPose = neutralPose();
  private first = true;
  private first2 = true;
  /** The swing clip's last time (P2-063): held while it fades out. */
  private swingT = 0;
  /** P2-109: the next update puts the body on the surface at once (a ledge grab: the paws slap onto the edge). */
  private surfaceSnap = false;
  /** P2-109: the next update lets go of the surface at once (a kick back off a ledge turns the rat round in one step). */
  private surfaceDrop = false;
  private state0: RatState | null = null;
  private leanNow = 0;
  private turnS = 0;
  /** The tail's jump line weight and its last line in the air (P2-127, `TAIL_AIR`): it blends out on the line it had. */
  private tailAirW = 0;
  private readonly tailAirNow = { base: TAIL_AIR.rise.base, tip: TAIL_AIR.rise.tip };
  /** P2-061: the balance line weight 0..1 (eased with `TAIL_BALANCE_LINE.tau`). */
  balanceW = 0;
  /** P2-030: the cower weight 0..1 (eased with `COWER_TAU`). */
  cowerW = 0;
  private sinceChange = 0;
  private rearOn = false;
  /**
   * P7-254: the idle's life that does not loop (`IdleMotion`: the breath in the body, the head's settle, beats on random
   * gaps), seeded per rat. `shotW` is the shot's hold on the head (0..1, `RatMotion.shot`), `breathW` the breath's weight
   * (in while idle, out while moving), `lifeBeat` the beat drawn this frame (the probe).
   */
  readonly idleLife: IdleMotion;
  shotW = 0;
  private breathW = 0;
  lifeBeat: IdleBeat | null = null;
  private lastBeat: IdleBeat | null = null;
  /** Seconds standing idle, and when the next sniff is due (idle seconds; before P7-254, `idleDebug.old`). */
  private idleT = 0;
  private nextSniff: number = SNIFF.first;
  /** The climb clip being driven (or fading out), and the turn onto the surface this frame (0 to 1). */
  private climbClip: 'climb_wall' | 'climb_pole' | null = null;
  climbWeight = 0;
  /** The rear up weight this frame (0 to 1) and the twitch angle written on the skull (rad, + nose down). */
  rearWeight = 0;
  twitch = 0;
  /**
   * Who advances the clip times: `frame` (default) each `update` with the frame's dt; `step` only `stepClips`, called
   * from the owner's fixed sim step (the player, P2-058), so a clip started on a sim step is at the same time on every
   * run whatever the render frames were (frame sequences shoot the same pose from every camera).
   */
  clipClock: 'frame' | 'step' = 'frame';

  constructor(readonly model: RatModel, private readonly timeOffset = 0) {
    this.time = timeOffset;
    this.phase = timeOffset * 3.1;
    this.clips = new ClipPlayer(model.rigInfo, CLIPS);
    this.base = new BonePose(model.rigInfo);
    this.out = new BonePose(model.rigInfo);
    this.loco = new RatLocomotion(model);
    this.surface = new SurfaceFollow(model);
    this.poleWrap = new PoleWrap(model);
    const p = model.params;
    this.face = new RatFace(p.id, p.seed * 31 + Math.round(timeOffset * 1000), p.cloudyEye);
    this.face.browScale = p.browSize;
    const ri = model.rigInfo;
    this.faceBones = { earL: ri.index['earL'] ?? 0, earR: ri.index['earR'] ?? 0, skull: ri.head[ri.head.length - 1] as number };
    this.idleLife = new IdleMotion(idleSeed(p.id, p.seed * 977 + Math.round(timeOffset * 1000)));
    this.idleProbe = registerIdleProbe({ kind: 'rat', object: model.object, look: p.id, sample: () => this.probeSample() });
  }

  /** P7-293 probe (`region('idleActors')`): kept here so the weak registry keeps it as long as this rat lives. */
  readonly idleProbe: IdleProbeEntry;
  private readonly probeDir = new THREE.Vector3();

  private probeSample(): ReturnType<IdleProbeEntry['sample']> {
    const d = this.model.bone('skull').getWorldDirection(this.probeDir);
    const a = dirAngles(d, facingOf(this.model.object));
    const clips = this.clips
      .info()
      .filter((l) => l.w > 0.05)
      .map((l) => l.name);
    return { ...a, beat: this.lifeBeat, clips, state: this.state, shotW: Math.round(this.shotW * 100) / 100, lookW: Math.round(this.look.strength * 100) / 100 };
  }

  private readonly tailFollow = {
    targets: [] as readonly THREE.Vector3[],
    weight: 0,
    push: (p: { x: number; y: number; z: number }, r: number): boolean => this.surface.pushOut(p, r),
  };

  /** One fixed sim step of clip time (only with `clipClock` 'step'). */
  stepClips(dt: number): void {
    if (this.clipClock === 'step') this.clips.update(dt);
  }

  /** The ground the feet stand on (a short ray down, world); null is flat ground at the rat's own height. */
  setGround(g: GroundFn | null): void {
    this.loco.ground = g;
    this.model.tailGround = g;
  }

  /** A teleport or respawn: feet are planted again under the body. */
  resetFeet(): void {
    this.loco.reset();
  }

  /**
   * A ledge grab (P2-109): on the next update the surface follow and the climb pose take the body at once instead of
   * fading in from the air pose (a partly bent air pose put the head through the ledge while the feet caught it).
   */
  snapSurface(): void {
    this.surfaceSnap = true;
  }

  /** A kick back off a ledge (P2-109): the surface follow, the climb pose and the crest let go at once on the next update. */
  dropSurface(): void {
    this.surfaceDrop = true;
  }

  /**
   * A teleport, respawn, checkpoint restart or region arrival (P2-087): the next `update` shows the new place at once.
   * No crossfade from the old gait, no eased turn or lean, the crawl at its amount, no clips, the head looking ahead,
   * feet planted under the home spots with the IK at full weight, the body adapt and the tail laid out from scratch.
   */
  snap(): void {
    // P2-109: the gait clock starts again too, so a respawned pose (the idle breathing and tail sway on `time`) does not
    // depend on how long the rat lived before (move_feel's tail rows moved with the runs before them).
    this.time = this.timeOffset;
    this.phase = this.timeOffset * 3.1;
    this.first = true;
    this.first2 = true;
    this.state0 = null;
    this.balanceW = 0;
    this.cowerW = 0;
    this.sinceChange = STATE_FADE;
    this.turnS = 0;
    this.leanNow = 0;
    this.rearOn = false;
    this.idleT = 0;
    this.stillT = 0;
    this.nextSniff = SNIFF.first;
    this.idleLife.reset();
    this.breathW = 0;
    this.shotW = 0;
    this.wasIdle = false;
    this.lifeBeat = null;
    this.lastBeat = null;
    this.model.setBreath(0);
    this.rearWeight = 0;
    this.climbClip = null;
    this.climbWeight = 0;
    this.skidW = 0;
    this.slideW = 0;
    this.swimW = 0;
    this.tiredW = 0;
    this.twitch = 0;
    this.clips.clear();
    this.look.reset();
    this.face.snap();
    // P2-151: the face clocks and the foot planner's memory restart too (bit for bit the same respawn every time).
    this.face.restart();
    this.frontFresh = true;
    this.loco.reset();
    this.surface.reset();
    this.crestWeight = 0;
    this.model.resetTail();
  }

  /**
   * Turns the climb pose onto the climbed surface (weight `w`): a quarter turn nose up about the hips, the body's floor
   * plane moved onto the surface in front of the feet point, the hind feet at `lift` over it, the tail hanging free.
   */
  private onSurface(out: BonePose, w: number, cl: ClimbSurface | null): void {
    const sc = this.model.params.scale;
    const hr = this.model.rigInfo.hipsRest;
    const hy = (hr[1] as number) + (out.offset[1] as number);
    const hz = (hr[2] as number) + (out.offset[2] as number);
    const hindZ = ((this.loco.homeSpots()[2]?.z ?? (hr[2] as number) * sc) as number) / sc;
    // On a pole the limbs fold round it, so the body's floor plane lies past the pole's near line: the belly hugs it.
    const surface = ((cl?.surface ?? CLIMB_POSE.surface) + (cl?.kind === 'pole' ? (CLIMB_POSE.poleSink + (cl.radius !== undefined ? CLIMB_POSE.roundSink : 0)) * sc : 0)) / sc;
    const lift = (cl?.lift ?? CLIMB_POSE.lift) / sc;
    // After the turn a body point (y, z) about the hips H lands at (H.y + z - H.z, H.z + H.y - y): the floor plane (y 0)
    // at H.z + H.y, the hind feet at H.y + hindZ - H.z.
    const ez = surface - hz - hy;
    const ey = lift - hy - (hindZ - hz);
    out.root[0] = (out.root[0] as number) - (Math.PI / 2) * w;
    out.offset[1] = (out.offset[1] as number) + ey * w;
    out.offset[2] = (out.offset[2] as number) + ez * w;
    out.tail.floor *= 1 - w;
  }

  /** The skid clip's weight (P2-103, faded by `SKID_FADE`). */
  private skidW = 0;
  /** P4-072: the tired look's weight (stamina run out), eased by `TIRED.fade`. */
  private tiredW = 0;
  /** P4-072 read: the tired look's weight now (0..1). */
  get tired(): number {
    return this.tiredW;
  }
  /** P2-064: the slide clip's weight (faded by `SLIDE_FADE`) and whether the slide is a rail. */
  slideW = 0;
  private slideRail = false;
  /** P4-012: the swim clip's weight (faded by `SWIM_FADE`) and its last stroke time. */
  swimW = 0;
  private swimT = 0;
  /** Seconds standing idle in a row (the idle tail sway fades in after `IDLE_SWAY.after`). */
  private stillT = 0;
  /** Running mean of the front's height over the gait (m), the level the steadied head keeps (P2-103). */
  private frontMean = 0;
  /** P2-151: the next `applyLife` starts the running mean at the front's height (`first` is already spent by then). */
  private frontFresh = true;

  /**
   * Gait life (P2-103, `GAIT_LIFE`): the stride's rise and fall and the step roll on the base pose, and the head steadied
   * against both. Only for moving ground gaits with the foot IK on; `life` 0 leaves the pose as it was.
   */
  private applyLife(base: BonePose, state: RatState, life: number, h: number): void {
    const L = GAIT_LIFE;
    const sc = this.model.params.scale;
    const ri = this.model.rigInfo;
    const ik = this.loco.weight;
    const trot = state === 'walk' || state === 'carry' || state === 'sneak';
    const k = life * ik * (trot || state === 'run' ? 1 : 0);
    // The front's height this frame (m): the gait's own bob and the gallop's front lift, plus what life adds.
    let rise = 0;
    let rollS = 0;
    let rollH = 0;
    if (k > 1e-4) {
      const a = this.phase;
      if (trot) {
        // Twice a cycle, zero mean (|sin| averages 2 / PI): highest in mid stance like the gait's own bob.
        const slow = Math.min(1, this.loco.vel.length() / 0.45);
        rise = L.walkBob * sc * k * slow * (Math.abs(Math.sin(a)) - 2 / Math.PI) * (state === 'sneak' ? 0.4 : 1);
        rollS = L.walkRoll * k * slow * Math.sin(a) * (state === 'sneak' ? 0.5 : 1);
        rollH = -rollS;
      } else {
        // Rides higher, and the whole body lifts in the extended flight (the back stretched out, both pairs off the floor).
        const ext = Math.max(0, -Math.cos(Math.PI * 2 * (a / (Math.PI * 2) - GALLOP_FLEX.at)));
        // Full from a run of 1.4 m/s (a sprint starting from a stand gallops in place at first: no bounce there).
        const fast = Math.min(1, this.loco.vel.length() / 1.4);
        rise = (L.gallopRaise + L.gallopExt * ext) * sc * k * fast;
        rollS = L.gallopRoll * k * Math.sin(a);
        rollH = -rollS * 0.6;
      }
      base.offset[1] += rise / sc;
      base.root[2] -= rollH;
      const nS = ri.spine.length;
      for (const b of ri.spine) base.e[b * 3 + 2] = (base.e[b * 3 + 2] as number) - (rollS - rollH) / nS;
    }
    // Steady the head: the neck takes back part of the front's rise and fall about its running mean (the skull stays level).
    const front = this.pose.bob * sc + this.loco.gaitF + rise;
    this.frontMean = this.frontFresh ? front : this.frontMean + (front - this.frontMean) * (1 - Math.exp(-h / 0.25));
    this.frontFresh = false;
    if (life > 1e-4) {
      const dev = (front - this.frontMean) * life;
      const nod = Math.max(-0.3, Math.min(0.3, (L.headSteady * dev) / (L.neck * sc)));
      const neck = ri.head[0];
      const skull = ri.head[ri.head.length - 1];
      if (neck !== undefined && skull !== undefined && neck !== skull) {
        base.e[neck * 3] = (base.e[neck * 3] as number) + nod;
        base.e[skull * 3] = (base.e[skull * 3] as number) - nod;
      }
      if (skull !== undefined) base.e[skull * 3 + 2] = (base.e[skull * 3 + 2] as number) + L.headRoll * rollS;
    }
  }

  /** The owner's body weight on the base pose (P2-103): bank (hips, then the spine twist to the shoulders), lean, drops, flicks. */
  private applyBody(base: BonePose, b: BodyPoseIn): void {
    const ri = this.model.rigInfo;
    const sc = this.model.params.scale;
    const nS = ri.spine.length;
    // Bank: the whole body rolls with the hips, the spine twists the shoulders on to their own (leading) bank; the head
    // keeps half of it level.
    base.root[2] -= b.bankH;
    for (const s of ri.spine) base.e[s * 3 + 2] = (base.e[s * 3 + 2] as number) - (b.bankS - b.bankH) / nS;
    const skull = ri.head[ri.head.length - 1];
    if (skull !== undefined) base.e[skull * 3 + 2] = (base.e[skull * 3 + 2] as number) + 0.5 * b.bankS;
    // Lean about a point `leanPivot` ahead of the hips (the middle of the back stays put), then the drops.
    base.root[0] += b.lean;
    base.offset[1] += b.lean * GAIT_LIFE.leanPivot - b.drop / sc;
    ri.head.forEach((i, k) => {
      base.e[i * 3] = (base.e[i * 3] as number) + (b.headDip - b.lean) * (HEAD_SHARES[k] ?? 0);
    });
    // The jump crouch: the back bunches over the folded legs, the pelvis tucks, the tail lifts a little for the push.
    if (b.bunch > 1e-4) {
      for (const s of ri.spine) base.e[s * 3] = (base.e[s * 3] as number) + (GAIT_LIFE.gatherBunch * b.bunch) / nS;
      base.e[ri.hips * 3] = (base.e[ri.hips * 3] as number) - GAIT_LIFE.gatherTuck * b.bunch;
      base.tail.lift += 0.3 * b.bunch;
    }
    // Follow-through: the tail flicks up, the ears tip forward.
    base.tail.lift += b.tail * GAIT_LIFE.tailFlick;
    for (const n of ['earL', 'earR']) {
      const i = ri.index[n];
      if (i !== undefined) base.e[i * 3] = (base.e[i * 3] as number) + b.ear;
    }
  }

  /** Eyes on a world point (or ahead), then the face frame drawn on the model. */
  private aimEyes(target: THREE.Vector3 | null, h: number): void {
    const f = this.face;
    if (target) {
      this.model.rig.updateMatrixWorld(true);
      f.aim = this.model.eyeAim(target, this.aimTmp);
    } else f.aim = null;
    this.model.applyFace(f.solve(h));
  }

  /**
   * P7-254: steps the idle life (`IdleMotion`) and layers it on the gait target. The breath (in while idle, eased out when
   * the rat moves) arches the back with the pelvis tipped back by all of it, so the middle of the back rises and the chest
   * and head keep their angle, lifts the body and swells the flanks (`RatModel.setBreath`). Weighted by the head's
   * freedom (no shot owning it, no look at), the head's settle, the look aside, the weight shift and the whiskers. Returns
   * the ear flicks to put on the bones, or null.
   */
  private stepIdleLife(h: number, state: RatState, m: RatMotion): { l: number; r: number } | null {
    const shotWant = m.shot ? 1 : 0;
    this.shotW = this.first ? shotWant : this.shotW + (shotWant - this.shotW) * (1 - Math.exp(-h / IDLE_LIFE.shotTau));
    const idle = state === 'idle' && !idleDebug.old;
    this.breathW = this.first ? (idle ? 1 : 0) : this.breathW + ((idle ? 1 : 0) - this.breathW) * (1 - Math.exp(-h / 0.25));
    if (this.breathW < 1e-3) this.breathW = 0;
    if (idle) this.idleLife.step(this.model.params.elder ? h * ELDER.clock : h);
    else if (this.lifeBeat !== null || this.wasIdle) this.idleLife.interrupt();
    this.wasIdle = idle;
    const s = this.idleLife.sample();
    this.lifeBeat = idle ? s.beat : null;
    const t = this.target;
    const B = IDLE_LIFE.breath;
    const br = this.breathW > 0 ? s.breath * this.breathW : 0;
    // The arch only where no clip owns the body (a sit up, a reared pose keeps its own back): there the counter turn of the
    // head would be left on its own and nod it with every breath. The flanks breathe under any pose.
    // The pelvis tips back by `tip` of the arch and the front spine bones by the rest, so the chest (and the neck, the head
    // and a look's limits on them) keeps its angle and the shoulders keep their place: a bow with both ends level and
    // still, the middle of the back rising (P7-260; the whole tip on the pelvis lifted the head 5 mm a breath).
    const arch = br * (1 - Math.min(1, this.clips.bodyWeight()));
    t.spineFlex += arch * B.flex;
    t.hipsPitch -= arch * B.flex * B.tip;
    t.chestPitch -= arch * B.flex * (1 - B.tip);
    // The whole body's rise carries the head with it: under a look at (a cutscene's near target) it stays out, so the
    // head holds on its target; the back's bow and the flanks still breathe.
    t.bob += arch * B.bob * (1 - Math.min(1, this.look.strength));
    this.model.setBreath(br * B.flank);
    if (!idle) return null;
    const hw = (1 - this.shotW) * (1 - Math.min(1, this.look.strength));
    if (hw < 1e-3) return null;
    t.headPitch += s.head.pitch * hw;
    t.headYaw += s.head.yaw * hw;
    t.headRoll += s.head.roll * hw;
    t.whisker += s.whisker * hw;
    t.hipsRoll += s.shift * hw;
    return s.ear.l !== 0 || s.ear.r !== 0 ? { l: s.ear.l * hw, r: s.ear.r * hw } : null;
  }

  private wasIdle = false;

  /**
   * P7-293: one sniff, never the same twice: the nose up (`sniff`) or down to the floor (`sniff_low`) by the beat's side,
   * at a speed from its length (a long beat sniffs slowly) and a size from its amount. Before P7-293 (`idleCadenceDebug`)
   * the same up sniff every time.
   */
  private playSniff(): void {
    if (idleCadenceDebug.old) {
      this.clips.play('sniff');
      return;
    }
    const s = this.idleLife.sample();
    const speed = Math.min(1.15, Math.max(0.7, 1.4 / Math.max(0.5, s.dur)));
    const gain = 0.45 + 0.55 * Math.min(1, Math.max(0, (s.amt - 0.6) / 0.4));
    this.clips.play(s.side > 0 ? 'sniff' : 'sniff_low', { speed, gain });
  }

  update(dt: number, m: RatMotion): RatState {
    const h = Math.min(Math.max(dt, 0), 0.1);
    const state = m.forced ?? pickLocomotion(m, this.state === 'run');
    this.state = state;
    // P7-169: an elder's idle runs slower (breathing and sway).
    this.time += this.model.params.elder ? h * ELDER.clock : h;
    // Ground per gait cycle: the foot gait's stride (scaled with the rat, so feet keep pace with the ground), else the table.
    const stride = (FOOT_GAITS[state]?.stride ?? STRIDE[state]) * (FOOT_GAITS[state] ? this.model.params.scale * this.loco.strideScale : 1);
    const moving = state !== 'idle' && state !== 'gnaw' && state !== 'air';
    if (moving) this.phase += (Math.PI * 2 * Math.max(0, m.speed) * h) / stride;
    else if (state === 'air') this.phase += h * 10;
    this.phase %= Math.PI * 2 * 64;
    if (state !== this.state0) this.sinceChange = 0;
    this.sinceChange += h;
    // On a climbed surface the clip owns the body; under it the gait is a sneak (a near pose, so the crossfades stay short).
    const cl = m.climb ?? null;
    solveGait(state === 'climb' && cl ? 'sneak' : state, this.phase, this.time, this.target);
    // P2-103: the idle tail sway comes in only after the rat has stood a moment (`IDLE_SWAY`), so a stop's follow-through
    // settles on a still rest instead of a moving one.
    // The gait's tail wave fades with the speed, so a stop does not freeze the tail out to one side of a wave.
    if (state === 'run' || state === 'walk' || state === 'carry') this.target.tailYaw *= Math.min(1, Math.max(0, m.speed) / TAIL_WAVE_FULL);
    // P4-072: a gallop with something in the mouth keeps the carry's head lift; a tired trot hangs its head and pants.
    if (state === 'run' && m.carry) this.target.headPitch -= CARRY_GALLOP_HEAD;
    const tiredWant = m.tired && (state === 'walk' || state === 'carry' || state === 'idle') ? 1 : 0;
    this.tiredW = this.first ? tiredWant : this.tiredW + Math.max(-h / TIRED.fade, Math.min(h / TIRED.fade, tiredWant - this.tiredW));
    if (this.tiredW > 0) applyTired(this.target, this.tiredW, this.time);
    this.stillT = state === 'idle' ? this.stillT + h : 0;
    if (state === 'idle') {
      const k = Math.min(1, Math.max(0, (this.stillT - IDLE_SWAY.after) / IDLE_SWAY.fade));
      this.target.tailYaw *= k * k * (3 - 2 * k);
    }
    const idle = this.stepIdleLife(h, state, m);
    // The turn rate is smoothed (it comes from fixed steps and jumps), everything it drives eases with it.
    const k = this.first ? 1 : 1 - Math.exp(-BLEND_RATE * h);
    this.turnS += (Math.max(-6, Math.min(6, m.turn ?? 0)) - this.turnS) * k;
    const turn = this.turnS;
    this.target.hipsRoll -= turn * 0.02;
    this.target.headYaw += turn * 0.04;
    // The back bends into the turn (the pelvis turns out by a quarter: more swings the outer haunch onto its planted foot).
    const bend = Math.max(-SPINE_TURN.max, Math.min(SPINE_TURN.max, turn * (SPINE_TURN.k[state] ?? 0)));
    this.target.spineYaw += bend;
    this.target.hipsYaw -= bend * 0.25;
    // The tail swings to the outside of a turn and against a lean; the loose verlet chain then lags further out and whips back.
    const lean = Math.max(-0.6, Math.min(0.6, m.lean ?? 0));
    this.target.tailYaw -= turn * TAIL_BALANCE.turn + lean * TAIL_BALANCE.lean;
    // In a jump the tail takes its soft line up and back (P2-127), lowering as the rat comes down.
    this.tailAirW += ((state === 'air' ? 1 : 0) - this.tailAirW) * (this.first ? 1 : 1 - Math.exp(-h / TAIL_AIR.tau));
    if (state === 'air') Object.assign(this.tailAirNow, tailAirLine(m.vy));
    // On a balance line (P2-061) the tail is held out behind on its own line; in a jump off it the air line takes over.
    const bal = m.balance ?? null;
    this.balanceW += ((bal ? Math.min(1, Math.max(0, bal.on)) : 0) - this.balanceW) * (this.first ? 1 : 1 - Math.exp(-h / TAIL_BALANCE_LINE.tau));
    if (this.balanceW < 1e-4) this.balanceW = 0;
    const bw = this.balanceW * (1 - this.tailAirW);
    const tw = this.tailAirW + bw;
    if (bw > 0) {
      const base = (this.tailAirW * this.tailAirNow.base + bw * TAIL_BALANCE_LINE.base) / tw;
      const tip = (this.tailAirW * this.tailAirNow.tip + bw * TAIL_BALANCE_LINE.tip) / tw;
      this.model.setTailAir(tw, base, tip, (TAIL_AIR.curl * this.tailAirW) / tw, bw / tw);
    } else this.model.setTailAir(this.tailAirW, this.tailAirNow.base, this.tailAirNow.tip, TAIL_AIR.curl);
    this.loco.narrow = this.balanceW;
    if (bal) this.loco.narrowHalf = bal.half;
    // Leaving the ground upward: the back bunches for the push (an additive pose, the jump itself is not delayed).
    if (state === 'air' && this.state0 !== 'air' && this.state0 !== null && this.loco.vel.y > 0.25) this.clips.play('bunch');
    this.state0 = state;
    this.first = false;
    // A new state crossfades in; within a state the pose is exactly the solver's (a lag would flatten the fast gallop flex).
    lerpPose(this.pose, this.target, this.sinceChange < STATE_FADE ? k : 1);
    this.model.poseToBones(this.pose, this.base);
    // P7-254: an ear flick is one ear's (the gait pose moves both ears together).
    if (idle && (idle.l !== 0 || idle.r !== 0)) {
      const ri = this.model.rigInfo;
      for (const [n, v, side] of [['earL', idle.l, 1], ['earR', idle.r, -1]] as const) {
        const i = ri.index[n];
        if (i === undefined || v === 0) continue;
        this.base.e[i * 3] = (this.base.e[i * 3] as number) - v * 0.7;
        this.base.e[i * 3 + 2] = (this.base.e[i * 3 + 2] as number) + side * v * 0.5;
      }
    }
    // A lean rolls the whole body (left side down for a positive lean).
    this.leanNow += (lean - this.leanNow) * k;
    this.base.root[2] -= this.leanNow;
    // An active tail: it holds its swing out of a turn, against a lean and up in a jump instead of trailing loose.
    this.base.tail.stiffness *= (1 + TAIL_BALANCE.hold * Math.min(1, Math.abs(turn) / 3 + Math.abs(this.leanNow) * 6 + (state === 'air' ? 1 : 0))) * (1 + TAIL_BALANCE_LINE.hold * this.balanceW);
    // P2-081: the surface follow moves its lead and chain first; a bent body takes the feet off the walking IK.
    const snapS = this.first2 || (this.surfaceSnap && !!m.surface);
    if (this.surfaceDrop && !m.surface) {
      this.surface.reset();
      if (this.climbClip) this.clips.drive(this.climbClip, 0, 0);
      this.climbClip = null;
      this.clips.drive('crest', 0, 0);
      this.crestWeight = 0;
      this.surfaceDrop = false;
    }
    this.surface.drive(m.surface ?? null, snapS ? 0 : h);
    // Feet: planted world points, the body follows them (ramps, steps); the IK gives way to clips that own the body.
    // The gait's life rests while the skid pose takes the body.
    const life = Math.min(1, Math.max(0, m.life ?? 0)) * (1 - this.skidW);
    this.loco.liftMul = 1 + GAIT_LIFE.gallopLift * life * Math.min(1, this.loco.vel.length() / 1.4);
    this.loco.sprintTop = m.sprintTop ?? 0;
    this.loco.plan(h, state, this.phase / (Math.PI * 2), Math.max(0, m.speed), (1 - this.clips.bodyWeight()) * (1 - this.surface.bent));
    this.loco.adaptBody(this.base);
    // P2-103: the body weight and the gait's life on the pose (before the clips, so landings and flips layer on top).
    this.applyLife(this.base, state, life, h);
    if (m.body) this.applyBody(this.base, m.body);
    else if (this.model.params.elder && state === 'idle' && !m.rear) this.applyBody(this.base, ELDER.pose);
    // The squeeze crawl and hide tuck follow the crawl amount, in step with the gait (one clip second per gait cycle).
    const ct = this.phase / (Math.PI * 2);
    if (this.first2) this.clips.drive('crawl', m.crawl ?? 0, ct);
    else this.clips.driveToward('crawl', m.crawl ?? 0, ct, h, this.base);
    // The skid (P2-103): braced legs while a skid-turn slides on, faded in and out by the owner's amount.
    // Its own quick fade (`SKID_FADE`): the distance limited crossfade took a quarter second from the gallop, so the first
    // half of a skid still galloped.
    const skid = Math.min(1, Math.max(0, m.skid ?? 0));
    if (skid > 0 || this.skidW > 0) {
      const rate = h / (skid > this.skidW ? SKID_FADE.in : SKID_FADE.out);
      this.skidW = this.first2 ? skid : this.skidW + Math.max(-rate, Math.min(rate, skid - this.skidW));
      this.clips.drive('skid', this.skidW, 0);
    }
    // P2-064: the slide pose, faded in and out by its own rate (like the skid).
    const sl = m.slide ?? null;
    const slideWant = sl ? Math.min(1, Math.max(0, sl.on)) : 0;
    if (sl) this.slideRail = sl.rail;
    if (slideWant > 0 || this.slideW > 0) {
      const rate = h / (slideWant > this.slideW ? SLIDE_FADE.in : SLIDE_FADE.out);
      this.slideW = this.first2 ? slideWant : this.slideW + Math.max(-rate, Math.min(rate, slideWant - this.slideW));
      if (this.slideW < 1e-4) this.slideW = 0;
      // A rail rides on the legs closed in on the bar (`slide_rail`), a gutter on the plain slide pose.
      this.clips.drive(this.slideRail ? 'slide_rail' : 'slide', this.slideW, 0);
      this.clips.drive(this.slideRail ? 'slide' : 'slide_rail', 0, 0);
    }
    // P4-012: the swim pose (paddling), faded in and out by its own rate, at the owner's stroke time.
    const swm = m.swim ?? null;
    const swimWant = swm ? Math.min(1, Math.max(0, swm.on)) : 0;
    if (swm) this.swimT = swm.t;
    if (swimWant > 0 || this.swimW > 0) {
      const rate = h / (swimWant > this.swimW ? SWIM_FADE.in : SWIM_FADE.out);
      this.swimW = this.first2 ? swimWant : this.swimW + Math.max(-rate, Math.min(rate, swimWant - this.swimW));
      if (this.swimW < 1e-4) this.swimW = 0;
      this.clips.drive('swim', this.swimW, this.swimT);
    }
    // P2-061: the balance pose (an additive clip on the gait), driven by the balance weight on the gait clock.
    if (this.balanceW > 0 || this.clips.weightOf('balance') > 0) this.clips.drive('balance', this.balanceW, ct);
    // P2-030: the cower (Kobu frozen), eased in and out, trembling on the free clock.
    const cw = Math.min(1, Math.max(0, m.cower ?? 0));
    this.cowerW = this.first ? cw : this.cowerW + (cw - this.cowerW) * (1 - Math.exp(-h / COWER_TAU));
    if (this.cowerW < 1e-4) this.cowerW = 0;
    if (this.cowerW > 0 || this.clips.weightOf('cower') > 0) this.clips.drive('cower', this.cowerW, this.time % 0.24);
    // Climbing: the wall or pole clip, driven with the same clock; it fades out when the rat leaves the surface. On a
    // surface transition (P2-081) the climb pose comes in as the body bends onto the wall, before the climb starts.
    const bentWant = this.surface.bent;
    const want = cl ? (cl.kind === 'pole' ? 'climb_pole' : 'climb_wall') : bentWant > 1e-3 ? 'climb_wall' : null;
    const wantW = cl ? 1 : bentWant;
    if (want && this.climbClip && this.climbClip !== want) this.clips.drive(this.climbClip, 0, ct);
    if (want) this.climbClip = want;
    if (this.climbClip) {
      const w = snapS ? (want ? wantW : 0) : this.clips.driveToward(this.climbClip, want ? wantW : 0, ct, h, this.base);
      if (snapS) this.clips.drive(this.climbClip, w, ct);
      if (w <= 1e-4 && !want) this.climbClip = null;
    }
    // Over an edge (P2-081): the pull up's limbs (`crest`), driven by the owner's progress, over the climb pose.
    const crest = m.crest ?? null;
    if (crest !== null || this.crestWeight > 1e-4) {
      const on = crest !== null ? Math.sin(Math.PI * Math.min(1, Math.max(0, crest))) : 0;
      const cw = Math.min(1, on * 2.2);
      const dur = this.clips.duration('crest');
      this.crestWeight = this.first2 ? cw : this.crestWeight + (cw - this.crestWeight) * Math.min(1, h * 14);
      this.clips.drive('crest', this.crestWeight, dur * Math.min(1, Math.max(0, crest ?? 1)));
    }
    // P2-063: hanging on a cord, the swing clip at the owner's time; it fades in and out with its own fades.
    const swingT = m.swing ?? null;
    if (swingT !== null || this.clips.weightOf('swing') > 0) {
      if (swingT !== null) this.swingT = swingT;
      if (this.first2) this.clips.drive('swing', swingT !== null ? 1 : 0, this.swingT);
      else this.clips.driveToward('swing', swingT !== null ? 1 : 0, this.swingT, h, this.base);
    }
    this.first2 = false;
    if (snapS) this.surfaceSnap = false;
    // Rear up (P2-056): a held clip while the owner says so; it fades back to the gait when let go.
    const rear = m.rear === true;
    if (rear && !this.rearOn) this.clips.play('rear_up');
    else if (!rear && this.rearOn) this.clips.stop('rear_up');
    this.rearOn = rear;
    // Standing still with nothing holding its attention: a sniff now and then (not while reared, crawling, climbing, in a
    // body clip or looking at something: the look at keeps its 40 degree pitch limit). P7-254: on the idle life's sniff
    // beat (random gaps), never in a shot; before it (`idleDebug.old`) every `SNIFF.every` s.
    const sniffFree = state === 'idle' && !rear && (m.crawl ?? 0) < 0.05 && !cl && this.clips.bodyWeight() < 0.05 && this.look.target === null;
    if (!idleDebug.old) {
      if (sniffFree && this.lifeBeat === 'sniff' && this.lastBeat !== 'sniff' && this.shotW < 0.5) this.playSniff();
      this.lastBeat = this.lifeBeat;
    } else if (sniffFree) {
      this.idleT += h;
      if (this.idleT >= this.nextSniff) {
        this.clips.play('sniff');
        this.nextSniff = this.idleT + SNIFF.every;
      }
    } else {
      this.idleT = 0;
      this.nextSniff = SNIFF.first;
    }
    if (this.clipClock === 'frame') this.clips.update(h);
    this.clips.apply(this.base, this.out);
    this.climbWeight = this.climbClip ? this.clips.weightOf(this.climbClip) : 0;
    // The rigid quarter turn of the climb pose only where no surface follow owns the trunk (the lab's in place climb).
    const sw = this.surface.weight;
    if (this.climbWeight > 1e-4 && sw < 1 - 1e-4) this.onSurface(this.out, this.climbWeight * (1 - sw), cl);
    if (cl?.tailLift && this.climbWeight > 1e-4) this.out.tail.lift += cl.tailLift * this.climbWeight;
    // A following tail lies on the surface it follows (pushed out of it), not on the plane of the feet.
    // It is held to the way it came: stiffer toward its targets than the loose floor tail, so it does not fold at an edge.
    if (sw > 1e-4) {
      this.out.tail.floor *= 1 - sw;
      this.out.tail.stiffness *= 1 + SURFACE_TAIL_HOLD * sw;
    }
    // On a balance line nothing is under the tail: it is held out, not laid on the floor far below (P2-061).
    if (this.balanceW > 0) this.out.tail.floor *= 1 - this.balanceW;
    // On a rail (P2-064) the floor is far under the tail too.
    if (this.slideW > 0 && this.slideRail) this.out.tail.floor *= 1 - this.slideW;
    this.rearWeight = this.clips.weightOf('rear_up');
    this.twitch = 0;
    if (this.rearWeight > 1e-3) {
      const w = this.rearWeight;
      const ph = Math.PI * 2 * NOSE_TWITCH.hz * this.time;
      const ri = this.model.rigInfo;
      const skull = ri.head[ri.head.length - 1] as number;
      this.twitch = NOSE_TWITCH.pitch * w * Math.sin(ph);
      this.out.e[skull * 3] = (this.out.e[skull * 3] as number) + this.twitch;
      this.out.e[skull * 3 + 1] = (this.out.e[skull * 3 + 1] as number) + NOSE_TWITCH.yaw * w * Math.sin(ph * 0.5 + 0.8);
      this.out.whisker = Math.min(1, Math.max(0, this.out.whisker + NOSE_TWITCH.whisker * w * Math.sin(ph + 1.2)));
    }
    // Face (P2-073): the preset blend and life, then its ears, head tilt and whisker fan on the pose; sniffing (the idle
    // sniff and the rear up) twitches the nose and whiskers.
    this.face.sniff = Math.max(this.clips.weightOf('sniff'), this.rearWeight * 0.8);
    this.face.update(h);
    this.face.applyPose(this.out, this.faceBones);
    this.model.writeBones(this.out);
    this.surface.applyTrunk(this.out.offset);
    this.loco.solve(h);
    this.surface.placeFeet(this.loco.weight);
    // P5-012: the shield guard raises the left foreleg over the walking IK.
    const gw = Math.min(1, Math.max(0, m.guard ?? 0));
    if (gw > 1e-3) this.applyGuard(gw);
    // P2-062: on a round pole the paws and feet close round it from both sides (the climb pose's weight).
    if (cl?.kind === 'pole' && cl.radius !== undefined && this.climbWeight > 1e-3) {
      const o = this.model.object;
      o.updateMatrixWorld(true);
      this.wrapAxis.set(0, 0, (cl.surface ?? CLIMB_POSE.surface) + cl.radius).applyMatrix4(o.matrixWorld);
      this.wrapUp.set(0, 1, 0).transformDirection(o.matrixWorld);
      this.poleWrap.apply(this.wrapAxis, this.wrapUp, cl.radius, this.climbWeight);
    }
    // A glance overrides the look target for this frame only (the owner's target object is left as it was).
    const own = this.look.target;
    if (this.glance) {
      this.look.target = this.glanceTmp.copy(this.glance);
      this.look.lead = this.glanceHead ? GLANCE.lead : Math.PI;
    } else this.look.lead = 0;
    this.look.apply(this.model, h, this.out.look);
    const aimAt = this.look.target;
    this.look.target = own;
    this.loco.clearHead(h);
    this.aimEyes(aimAt, h);
    this.surface.updateTail();
    this.tailFollow.targets = this.surface.tailTargets;
    this.tailFollow.weight = this.surface.tailWeight;
    this.model.tailFollow = this.surface.tailWeight > 1e-4 ? this.tailFollow : null;
    // In the air the tail falls with the body (P2-127): the fall itself never swings it up.
    this.model.updateTail(h, state === 'air' && m.fall !== undefined ? { gravity: DEFAULT_TAIL_STEP.gravity + Math.max(0, m.fall) } : {});
    return state;
  }

  private readonly guardQ = new THREE.Quaternion();
  private readonly guardE = new THREE.Euler(0, 0, 0, 'YXZ');

  /** P5-012: the left foreleg toward the guard pose (`GUARD_ARM`) by weight `w`, over whatever the gait and the IK set. */
  private applyGuard(w: number): void {
    for (const [name, x, y, z] of GUARD_ARM) {
      const b = this.model.bones[name];
      if (!b) continue;
      this.guardE.set(x, y, z, 'YXZ');
      this.guardQ.setFromEuler(this.guardE);
      b.quaternion.slerp(this.guardQ, w);
    }
  }
}
