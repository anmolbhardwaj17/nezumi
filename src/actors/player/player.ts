import * as THREE from 'three';
import type { InputManager } from '../../core/input';
import type { PhysicsWorld } from '../../physics/world';
import type { RatController } from '../../physics/ratController';
import { settings } from '../../core/settings';
import type { SfxId } from '../../assets/ids.generated';
import type { NoiseKind, Vec3Tuple } from '../../core/events';
import { atBottom, atTop, CLIMB, climbFeet, climbTopExit, findClimbable, stepClimb, tangentOf, toLocal, type Climbable, type ClimbState } from '../../systems/climb';
import { findGnawable, newGnaw, stepGnaw, type Gnawable, type GnawProgress } from '../../systems/gnaw';
import { pickFocus, type Interactable } from '../../systems/interact';
import { HIDE, nearestHuman, hideIdle, hideInteractable, leavesHide, type HideSpot } from '../../systems/hide';
import { nextSneak } from '../../systems/sneak';
import { actionRadius, landRadius, StepCounter, stepRadius, SURFACE_INFO, type MoveStyle, type Surface } from '../../systems/noise';
import type { Prop } from '../../systems/props';
import { canSprint, newStamina, stepStamina, type StaminaState } from '../../systems/stamina';
import { OCCLUDER, updateOccluder } from '../../render/occluderDither';
import { findSqueeze, squeezeAt, squeezePoint, stepSqueeze, type SqueezeEntry, type SqueezeProgress } from '../../systems/squeeze';
import { CameraRig, ratFade, type CameraFrameInput, type CameraFrameState } from './cameraRig';
import { makeTailCollide } from './tailCollide';
import { makeRatGround } from './ratGround';
import { LookChooser } from '../rat/lookTargets';
import { senseLedge, type LedgeHit } from './ledge';
import { nextMode, noSense, type ModeResult, type PlayerMode } from './playerMode';
import { newRear, stepRear, type RearState } from './rear';
import { defaultTuning, type PlayerTuning, type VerbContext } from './verbs';
import { CLIMB_POSE, RatAnimator, RatModel, type ClimbSurface, type RatState, type RatVariantId } from '../rat';

/** Movement tunables in m/s. A running rat is fast for its size, so these feel big on a 0.2 m body. */
export const PLAYER_SPEED = { walk: 0.9, sneak: 0.4, sprint: 1.8 } as const;
export const PLAYER_JUMP_SPEED = 1.9; // about 18 cm peak
/** Speed factor while a bulky or any item is held in the mouth. */
export const CARRY_SPEED_MUL = 0.8;
const TURN_RATE = 14; // rad/s the body turns toward its movement direction
/** Seconds after leaving the ground in which a jump still works and the ground mode holds. */
const COYOTE = 0.08;
const MANTLE_TIME = 0.34;
/** Hang: forward held this long pulls up on its own. */
const HANG_AUTO_PULL = 0.18;
const SQUEAK_COOLDOWN = 1.6;
/** Climb pose: hind feet to front paws along the wall (m at scale 1): at the top the front paws are at the top edge. */
const CLIMB_REACH = 0.08;

export interface PlayerSnapshot {
  pos: [number, number, number];
  yaw: number;
  grounded: boolean;
  /** Current gait state of the rat model. */
  ratState: RatState;
  /** Verb state machine mode. */
  mode: PlayerMode;
  /** 0 to 1 (more with a dish buff). */
  stamina: number;
  exhausted: boolean;
  /** Prop id in the mouth, or null. */
  carrying: string | null;
  carryingBulky: boolean;
  /** Seconds until the next squeak is allowed. */
  squeakCooldown: number;
  /** Interact prompt target id, or null. */
  focus: string | null;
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
}

/** Facing helpers (yaw 0 faces +z, yaw PI faces -z, like three.js rotation.y). */
export const forwardOf = (yaw: number): [number, number] => [Math.sin(yaw), Math.cos(yaw)];
export const rightOf = (yaw: number): [number, number] => [-Math.cos(yaw), Math.sin(yaw)];

/** Smallest signed angle from a to b. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

interface Mantle {
  from: Vec3Tuple;
  to: Vec3Tuple;
  t: number;
}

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
  /** Horizontal velocity from the last fixed step (m/s), what the gait follows. */
  private velocity = 0;
  /** Full 3D speed of the last step (used for climb and squeeze gait). */
  private speed3 = 0;
  private turnRate = 0;
  private sneaking = false;
  /** Sneak wanted by the player: the button held, or the toggle state (settings.controls.toggleSneak). */
  private sneakWanted = false;
  private sprinting = false;
  /** Debug: a state that overrides the one picked by the verbs (`debug.region('playerState', {state})`). */
  forcedState: RatState | null = null;

  readonly tuning: PlayerTuning = defaultTuning();
  readonly stamina: StaminaState = newStamina();
  mode: PlayerMode = 'ground';
  private coyote = 0;
  private fallSpeed = 0;
  private airSprint = false;
  /** Horizontal speed added by a wall kick, fading out (m/s along x, z). */
  private kick: [number, number] = [0, 0];
  private climbLock = 0;
  private ledgeLock = 0;
  private climbing: { c: Climbable; s: ClimbState } | null = null;
  private hanging: { ledge: LedgeHit; hold: number } | null = null;
  private mantle: Mantle | null = null;
  private squeezing: { entry: SqueezeEntry; p: SqueezeProgress } | null = null;
  private gnawing: Gnawable | null = null;
  private readonly gnawProgress = new Map<string, GnawProgress>();
  private carried: Prop | null = null;
  /** Hide verb: the spot chosen with interact (taken on the next mode decision), and the spot the rat is tucked into. */
  private hideRequest: HideSpot | null = null;
  private hiding: { spot: HideSpot; t: number; from: Vec3Tuple; armed: boolean } | null = null;
  /** Smoothed 0..1 tuck of the hide pose, and the same as the camera framing input. */
  private tuck = 0;
  /** An interact press is used up until a step sees the action released (a frame with several fixed steps keeps `pressed` true). */
  private interactFresh = true;
  /** This step's interact press is the one that left a hiding place: it must not start anything else. */
  private interactSpent = false;
  private squeakCooldown = 0;
  private focusId: string | null = null;
  private focusPrompt: string | null = null;
  private readonly steps = new StepCounter();
  private style: MoveStyle = 'walk';
  /** Smoothed 0..1 flatten amount while squeezing. */
  private flatten = 0;
  /** Smoothed climb tilt 0..1. */
  private tilt = 0;
  private surface: Surface = 'concrete';
  /** Rear up (P2-056, `rear.ts`): hold or tap `rear` on the ground. */
  private rear: RearState = newRear();

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly input: InputManager,
    feet: [number, number, number],
    yaw: number,
    variant: RatVariantId = 'haru',
    private ctx: VerbContext | null = null,
  ) {
    this.controller = physics.createRat(feet, 'player');
    this.rig = new CameraRig(physics, yaw);
    this.facing = yaw;
    this.cur = new THREE.Vector3(...feet);
    this.prev = this.cur.clone();
    this.model = new RatModel(variant);
    this.animator = new RatAnimator(this.model);
    this.model.tailCollide = makeTailCollide(physics);
    // P2-054: feet plant on (and the tail lies on) the real colliders, found by short rays down.
    this.animator.setGround(makeRatGround(physics));
    this.listen(ctx);
    this.object.add(this.model.object);
    this.object.rotation.order = 'YXZ';
    this.object.position.copy(this.cur);
    this.object.rotation.y = yaw;
  }

  /** Swaps the world the verbs act on (region reload keeps the player object). */
  setContext(ctx: VerbContext | null): void {
    this.ctx = ctx;
    this.listen(ctx);
  }

  /** P2-055: the head turns toward noises the rat hears (not its own). */
  private listen(ctx: VerbContext | null): void {
    this.unlisten?.();
    this.unlisten = ctx
      ? ctx.bus.on('noise:emit', (e) => {
          if (e.source === 'player') return;
          this.looks.hear({ x: e.pos[0], y: e.pos[1], z: e.pos[2] }, this.lookClock);
        })
      : null;
  }

  /** Picks what the head looks at this frame: a fresh sound, a guard, an interactable close by (P2-055). */
  private chooseLook(dt: number): void {
    this.lookClock += dt;
    const look = this.animator.look;
    if (this.mode !== 'ground' && this.mode !== 'air') {
      look.target = null;
      return;
    }
    const head = this.model.socketWorld('eyes', this.lookTmp);
    const guards = (this.ctx?.humans?.() ?? []).map((h) => ({ x: h[0], y: h[1], z: h[2] }));
    const items = this.interactables()
      .filter((i) => i.enabled?.() !== false)
      .map((i) => ({ x: i.pos[0], y: i.pos[1], z: i.pos[2] }));
    const pick = this.looks.pick(this.lookClock, { pos: { x: head.x, y: head.y, z: head.z }, yaw: this.facing }, guards, items, this.model.params.scale);
    if (!pick) {
      look.target = null;
      return;
    }
    look.target = (look.target ?? this.lookTarget).set(pick.pos.x, pick.pos.y, pick.pos.z);
  }

  private unlisten: (() => void) | null = null;
  readonly looks = new LookChooser();
  private lookClock = 0;
  private readonly lookTmp = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();

  // ---------------------------------------------------------------------------------------------------------------
  // Events

  private pos3(): Vec3Tuple {
    const f = this.controller.feetPosition();
    return [f[0], f[1], f[2]];
  }

  private sfx(id: SfxId, loop?: 'start' | 'stop'): void {
    this.ctx?.bus.emit('sfx:play', loop ? { id, pos: this.pos3(), loop } : { id, pos: this.pos3() });
  }

  private noise(kind: NoiseKind, radius: number, extra: { lure?: boolean } = {}): void {
    this.ctx?.bus.emit('noise:emit', { kind, pos: this.pos3(), radius, surface: this.surface, ...(extra.lure ? { lure: true } : {}), source: 'player' });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Fixed step

  /** Fixed step, before `physics.step`: reads input, decides the verb mode and queues the controller move. */
  preStep(dt: number): void {
    this.rig.applyLook(this.input.axis('look'), settings.camera);
    this.sneakWanted = nextSneak(this.sneakWanted, this.input.down('sneak'), this.input.pressed('sneak'), settings.controls.toggleSneak);
    this.squeakCooldown = Math.max(0, this.squeakCooldown - dt);
    this.climbLock = Math.max(0, this.climbLock - dt);
    this.ledgeLock = Math.max(0, this.ledgeLock - dt);

    if (!this.input.pressed('interact')) this.interactFresh = true;
    this.interactSpent = false;
    const mv = this.input.axis('move');
    const [fx, fz] = forwardOf(this.rig.yaw);
    const [rx, rz] = rightOf(this.rig.yaw);
    const dx = fx * mv.y + rx * mv.x;
    const dz = fz * mv.y + rz * mv.x;
    const len = Math.hypot(dx, dz);
    const mag = Math.min(1, len);
    const moveDir: [number, number] = len > 0.3 ? [dx / len, dz / len] : [0, 0];
    const jumpPressed = this.input.pressed('jump');
    const feet = this.pos3();

    // Stamina: sprint only while moving on the ground, never while sneaking or with the mouth working.
    const wantsSprint = this.input.down('sprint') && !this.sneakWanted && len > 0.1 && this.mode === 'ground';
    const wasExhausted = this.stamina.exhausted;
    const sprintActive = stepStamina(this.stamina, { dt, sprinting: wantsSprint, maxMul: this.tuning.staminaMaxMul });
    if (wasExhausted !== this.stamina.exhausted) this.ctx?.bus.emit('stamina:exhausted', { exhausted: this.stamina.exhausted });
    this.sneaking = this.sneakWanted && this.mode === 'ground';
    this.sprinting = sprintActive;

    // Coyote time: the ground mode and the jump survive a few frames after leaving a ledge.
    if (this.controller.grounded) this.coyote = COYOTE;
    else this.coyote = Math.max(0, this.coyote - dt);

    // ---- Sense, then decide.
    const sense = noSense();
    sense.jumpPressed = jumpPressed;
    sense.grounded = this.mode === 'ground' ? this.controller.grounded || this.coyote > 0 : this.controller.grounded;
    sense.carrying = this.carried !== null;
    sense.gnawHeld = this.input.down('gnaw');
    const world = this.ctx;
    let gnawTarget: Gnawable | null = null;
    let climbTarget: Climbable | null = null;
    let squeezeEntry: SqueezeEntry | null = null;
    let ledge: LedgeHit | null = null;
    if (world) {
      if (this.mode === 'ground' || this.mode === 'gnaw') {
        gnawTarget = findGnawable(world.gnawables, this.gnawProgress, feet);
        sense.gnawTarget = gnawTarget !== null;
      }
      if (this.mode === 'ground' || this.mode === 'air') {
        if (this.climbLock <= 0) climbTarget = findClimbable(world.climbables, feet, moveDir);
        sense.climbEntry = climbTarget !== null;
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
    const facingVec = forwardOf(this.facing);
    if (this.mode === 'air' && this.ledgeLock <= 0 && world && len > 0.3 && moveDir[0] * facingVec[0] + moveDir[1] * facingVec[1] > 0.5) {
      ledge = senseLedge(this.physics, feet, facingVec);
      sense.ledge = ledge !== null;
    }
    if (this.mode === 'hang' && this.hanging) {
      const n = this.hanging.ledge.normal;
      const into = len > 0.3 ? -(moveDir[0] * n[0] + moveDir[1] * n[1]) : 0;
      this.hanging.hold = into > 0.3 ? this.hanging.hold + dt : 0;
      sense.hangPull = jumpPressed || this.hanging.hold >= HANG_AUTO_PULL;
      sense.hangDrop = this.input.pressed('sneak') || into < -0.5;
    }
    if (this.mode === 'mantle') sense.mantleDone = (this.mantle?.t ?? 1) >= 1;
    if (this.mode === 'climb' && this.climbing) {
      sense.climbTop = atTop(this.climbing.c, this.climbing.s, mv.y);
      sense.climbBottom = atBottom(this.climbing.s, mv.y);
    }
    if (this.mode === 'squeeze') sense.squeezeDone = this.squeezing?.p.done != null;
    // Hide: a spot picked with interact last step; leaving by moving or any action (after the keys that started it were let go).
    sense.hideEntry = this.hideRequest !== null && this.carried?.spec.carry?.bulky !== true;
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

    const r = nextMode(this.mode, sense);
    if (r.mode !== this.mode) this.enter(r, { gnawTarget, climbTarget, squeezeEntry, ledge, feet });

    // Rear up: only standing on the ground; any move input (or a jump, a verb) drops it at once.
    this.rear = stepRear(this.rear, { down: this.input.down('rear'), move: len, can: this.mode === 'ground' && this.controller.grounded && this.hideRequest === null }, dt);
    const reared = this.rear.up;

    // ---- Act in the (possibly new) mode.
    switch (this.mode) {
      case 'ground':
      case 'air':
        // Reared, the rat stands still on its hind feet (a small stick tilt under the drop threshold does not walk it).
        if (reared) this.moveFree(dt, 0, 0, 0, 0, false);
        else this.moveFree(dt, dx, dz, len, mag, sprintActive);
        break;
      case 'hang':
        this.holdHang();
        break;
      case 'mantle':
        this.runMantle(dt);
        break;
      case 'climb':
        this.runClimb(dt, mv.y, mv.x * (this.climbing ? rx * tangentOf(this.climbing.c)[0] + rz * tangentOf(this.climbing.c)[1] : 0));
        break;
      case 'squeeze':
        this.runSqueeze(dt, dx, dz);
        break;
      case 'gnaw':
        this.runGnaw(dt);
        break;
      case 'hide':
        this.runHide(dt);
        break;
    }

    if (this.mode === 'ground') this.interactAndSqueak(feet);
    else if (this.mode === 'hide' && this.hiding && this.hiding.t >= HIDE.tuck) {
      // Tucked in: the only prompt is the way out (interact leaves, see `runHide`).
      const i = this.hideSpotPrompt(this.hiding.spot);
      this.setFocus({ ...i, kind: 'generic' });
    } else if (this.focusId !== null) this.setFocus(null);
  }

  private blockedTimer = 0;

  /** Walking, sprinting, sneaking, jumping and falling: the normal controller move. */
  private moveFree(dt: number, dx: number, dz: number, len: number, mag: number, sprintActive: boolean): void {
    const air = this.mode === 'air';
    const sprint = air ? this.airSprint : sprintActive;
    let speed = sprint ? PLAYER_SPEED.sprint : this.sneakWanted && !air ? PLAYER_SPEED.sneak : PLAYER_SPEED.walk;
    speed *= this.tuning.speedMul * (this.carried ? CARRY_SPEED_MUL : 1);
    this.style = sprint ? 'sprint' : this.sneakWanted ? 'sneak' : 'walk';
    if (len > 1e-4) {
      const target = Math.atan2(dx, dz);
      const d = angleDelta(this.facing, target);
      const turn = Math.sign(d) * Math.min(Math.abs(d), TURN_RATE * dt);
      this.facing += turn;
      this.turnRate = turn / dt;
    } else {
      this.turnRate = 0;
    }
    const k = len > 1e-4 ? (speed * mag) / len : 0;
    this.kick[0] *= Math.exp(-3 * dt);
    this.kick[1] *= Math.exp(-3 * dt);
    if (air) this.fallSpeed = Math.max(this.fallSpeed, -this.controller.verticalSpeed);
    this.controller.step(dt, dx * k + this.kick[0], dz * k + this.kick[1]);
  }

  private enter(r: ModeResult, s: { gnawTarget: Gnawable | null; climbTarget: Climbable | null; squeezeEntry: SqueezeEntry | null; ledge: LedgeHit | null; feet: Vec3Tuple }): void {
    const from = this.mode;
    const bus = this.ctx?.bus;
    // Leaving a mode.
    if (from === 'climb') this.sfx('sfx_rat_climb_loop', 'stop');
    if (from === 'gnaw') this.sfx('sfx_rat_gnaw_loop', 'stop');
    if (from === 'air' && r.mode === 'ground') this.land();
    if (from === 'hide' && r.reason !== 'hide_out') this.leaveHide();
    this.mode = r.mode;
    // The hang clip is held: anything but hanging or the pull up that follows lets it go (P2-056: a pull up that ended
    // before it was fully faded in left ledge_hang under the walk and the next climb, the rat climbed head down).
    if (r.mode !== 'hang' && r.mode !== 'mantle') this.animator.clips.stop('ledge_hang');
    // Squeezing and hiding use the short capsule (the model shows it as a crawl pose, never a squash).
    this.controller.setLow(r.mode === 'squeeze' || r.mode === 'hide');
    bus?.emit('player:mode', { from, to: r.mode, reason: r.reason });

    switch (r.reason) {
      case 'jump':
        this.controller.jump(PLAYER_JUMP_SPEED, true);
        this.coyote = 0;
        this.fallSpeed = 0;
        this.airSprint = this.sprinting;
        this.sfx('sfx_rat_jump');
        this.noise('jump', actionRadius('jump', this.surface, this.tuning.noiseMul));
        break;
      case 'fall':
        this.fallSpeed = 0;
        this.airSprint = this.sprinting;
        break;
      case 'grab_ledge':
        // P2-053 pose clips: hanging and pulling up are clips over the climb gait (the head stays the gait's).
        this.animator.clips.play('ledge_hang');
        if (s.ledge) this.hanging = { ledge: s.ledge, hold: 0 };
        this.fallSpeed = 0;
        if (s.ledge) this.facing = Math.atan2(-s.ledge.normal[0], -s.ledge.normal[1]);
        break;
      case 'pull_up':
        this.animator.clips.play('pull_up');
        if (this.hanging) this.mantle = { from: this.hanging.ledge.hang, to: this.hanging.ledge.land, t: 0 };
        this.hanging = null;
        break;
      case 'let_go':
        this.animator.clips.stop('ledge_hang');
        this.hanging = null;
        this.ledgeLock = 0.4;
        this.controller.setVerticalSpeed(0);
        break;
      case 'mantle_done':
        this.mantle = null;
        this.fallSpeed = 0;
        break;
      case 'climb_start':
        if (s.climbTarget) {
          const l = toLocal(s.climbTarget, s.feet);
          this.climbing = { c: s.climbTarget, s: { u: l.u, h: Math.max(0, l.h) } };
          this.facing = Math.atan2(-s.climbTarget.normal[0], -s.climbTarget.normal[1]);
          this.sfx('sfx_rat_climb_loop', 'start');
          this.noise('climb', actionRadius('climb', this.surface, this.tuning.noiseMul));
        }
        this.fallSpeed = 0;
        break;
      case 'climb_top':
        if (this.climbing) this.mantle = { from: climbFeet(this.climbing.c, this.climbing.s.u, this.climbing.s.h), to: climbTopExit(this.climbing.c, this.climbing.s.u), t: 0 };
        this.climbing = null;
        break;
      case 'climb_bottom':
        this.climbing = null;
        break;
      case 'climb_jump': {
        const n = this.climbing?.c.normal ?? [0, 0];
        this.kick = [n[0] * CLIMB.kickOff, n[1] * CLIMB.kickOff];
        this.controller.setVerticalSpeed(CLIMB.kickUp);
        this.climbing = null;
        this.climbLock = 0.35;
        this.fallSpeed = 0;
        this.airSprint = false;
        this.sfx('sfx_rat_jump');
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
      case 'squeeze_out':
        this.squeezing = null;
        break;
      case 'gnaw_start':
        this.gnawing = s.gnawTarget;
        if (s.gnawTarget) this.sfx('sfx_rat_gnaw_loop', 'start');
        break;
      case 'gnaw_end':
        this.gnawing = null;
        break;
      case 'hide_in':
        if (this.hideRequest) {
          this.hiding = { spot: this.hideRequest, t: 0, from: s.feet, armed: false };
          this.sfx('sfx_hide_rustle');
          bus?.emit('player:hide', { hidden: true, spot: this.hideRequest.id, kind: this.hideRequest.kind });
        }
        this.hideRequest = null;
        this.velocity = 0;
        break;
      case 'hide_out':
        this.leaveHide();
        break;
      default:
        break;
    }
  }

  private land(): void {
    const v = this.fallSpeed;
    this.surface = this.physics.surfaceBelow(...this.pos3());
    // A normal landing squashes the body for a moment (an additive pose clip, never a scale). P2-058 picks roll, crouch and hard.
    if (v > 1.0) this.animator.clips.play('land_squash');
    if (v > 0.8) {
      this.sfx('sfx_rat_land');
      this.noise('land', landRadius(this.surface, v, this.tuning.noiseMul));
    }
    this.fallSpeed = 0;
    this.kick = [0, 0];
  }

  private holdHang(): void {
    const h = this.hanging;
    if (!h) return;
    this.controller.driveTo(...h.ledge.hang);
    this.turnRate = 0;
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

  /** `up` is the forward axis (up the wall), `sideRaw` the right axis already projected on the surface tangent. */
  private runClimb(dt: number, up: number, sideRaw: number): void {
    const cl = this.climbing;
    if (!cl) return;
    const side = Math.max(-1, Math.min(1, sideRaw));
    cl.s = stepClimb(cl.c, cl.s, { up: Math.abs(up) > 0.15 ? Math.max(-1, Math.min(1, up)) : 0, side }, dt);
    this.controller.driveTo(...climbFeet(cl.c, cl.s.u, cl.s.h));
    this.turnRate = 0;
  }

  private runSqueeze(dt: number, dx: number, dz: number): void {
    const sq = this.squeezing;
    if (!sq) return;
    const along = Math.max(-1, Math.min(1, dx * sq.entry.dir[0] + dz * sq.entry.dir[1]));
    sq.p = stepSqueeze(sq.p, sq.entry, along, dt);
    this.controller.driveTo(...squeezePoint(sq.entry, sq.p.s));
    this.turnRate = 0;
  }

  private runGnaw(dt: number): void {
    const g = this.gnawing;
    this.controller.step(dt, 0, 0);
    this.turnRate = 0;
    if (!g) return;
    // Face the bite point.
    const f = this.controller.feetPosition();
    const want = Math.atan2(g.pos[0] - f[0], g.pos[2] - f[2]);
    this.facing += Math.sign(angleDelta(this.facing, want)) * Math.min(Math.abs(angleDelta(this.facing, want)), TURN_RATE * dt);
    let p = this.gnawProgress.get(g.id);
    if (!p) {
      p = newGnaw();
      this.gnawProgress.set(g.id, p);
    }
    const res = stepGnaw(g, p, dt, this.tuning.gnawSpeedMul);
    if (res.pulse) {
      this.noise('gnaw', actionRadius('gnaw', this.surface, this.tuning.noiseMul));
      this.ctx?.bus.emit('gnaw:progress', { id: g.id, progress: p.amount });
    }
    if (res.finished) {
      this.sfx('sfx_rat_gnaw_snap');
      this.ctx?.bus.emit('gnaw:progress', { id: g.id, progress: 1 });
      this.ctx?.bus.emit('gnaw:done', { id: g.id });
      g.onDone?.();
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
      this.controller.driveTo(fx + (h.spot.pos[0] - fx) * k, fy + (h.spot.pos[1] - fy) * k, fz + (h.spot.pos[2] - fz) * k);
    } else this.controller.step(dt, 0, 0);
  }

  private leaveHide(): void {
    const h = this.hiding;
    this.hiding = null;
    if (h) this.ctx?.bus.emit('player:hide', { hidden: false, spot: h.spot.id, kind: h.spot.kind });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Interact, carry, squeak (ground only)

  private interactables(): Interactable[] {
    const w = this.ctx;
    if (!w) return [];
    const hide = w.hideAvailable ? w.hideAvailable() : true;
    return [...w.interactables, ...(w.props?.interactables() ?? []), ...(hide ? (w.hideSpots ?? []).map((h) => this.hideSpotPrompt(h)) : [])];
  }

  /** The Hide prompt of a spot; the one the rat is tucked into reads "Leave" (interact comes out). */
  private hideSpotPrompt(h: HideSpot): Interactable {
    const i = hideInteractable(h);
    return this.hiding?.spot.id === h.id ? { ...i, prompt: 'Leave' } : i;
  }

  private setFocus(f: Interactable | null): void {
    const id = f?.id ?? null;
    const prompt = f?.prompt ?? null;
    if (id === this.focusId && prompt === this.focusPrompt) return;
    this.focusId = id;
    this.focusPrompt = prompt;
    this.ctx?.bus.emit('interact:focus', { id, prompt: f ? f.prompt : null, ...(f ? { pos: f.pos } : {}) });
  }

  private interactAndSqueak(feet: Vec3Tuple): void {
    const w = this.ctx;
    if (!w) return;
    const focus = pickFocus(this.interactables(), feet, forwardOf(this.facing), this.carried !== null);
    // While carrying, the prompt for dropping shows when nothing else is in reach.
    this.setFocus(focus);
    if (this.input.pressed('interact') && this.interactFresh && !this.interactSpent) {
      this.interactFresh = false;
      this.useInteract(focus, feet);
    }
    if (this.input.pressed('squeak')) this.squeak(feet);
  }

  private useInteract(focus: Interactable | null, feet: Vec3Tuple): void {
    const w = this.ctx;
    if (!w) return;
    if (focus?.kind === 'hide') {
      // The mode changes at the next decision; a bulky carry cannot be tucked in with.
      const spot = w.hideSpots?.find((h) => hideInteractable(h).id === focus.id) ?? null;
      if (spot && this.carried?.spec.carry?.bulky !== true) this.hideRequest = spot;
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
    if (this.carried) this.drop(feet);
  }

  private carry(prop: Prop): void {
    this.carried = prop;
    const c = prop.spec.carry;
    const mesh = prop.spec.mesh;
    mesh.position.set(...(c?.mouthPos ?? [0, -0.004, 0.004]));
    mesh.quaternion.setFromEuler(new THREE.Euler(...(c?.mouthRot ?? [0, 0, 0])));
    this.model.sockets.mouth.add(mesh);
    this.ctx?.bus.emit('item:pickup', { id: prop.spec.id, ...(c?.itemId ? { itemId: c.itemId } : {}), bulky: c?.bulky === true });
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
    if (this.mode === 'ground' && this.controller.grounded && this.ctx) {
      const n = this.steps.advance(moved, this.style);
      if (n > 0) {
        this.surface = this.physics.surfaceBelow(f[0], f[1], f[2]);
        for (let i = 0; i < n; i++) {
          this.noise('step', stepRadius(this.surface, this.style, this.tuning.noiseMul));
          this.sfx(SURFACE_INFO[this.surface].step);
        }
      }
    } else if (this.mode !== 'ground') {
      this.steps.reset();
    }
  }

  /**
   * The surface the rat is climbing, for the climb pose (P2-056): the wall in front of the feet point (`CLIMB.offset`),
   * the hind feet lifted at the bottom so the rump stays off the floor and lowered toward the top so the front paws reach
   * the top edge when the mantle starts. Every climbable is a flat patch today (poles come with P2-062).
   */
  private climbSurface(): ClimbSurface | null {
    const cl = this.climbing;
    if (this.mode !== 'climb' || !cl) return null;
    const sc = this.model.params.scale;
    const reach = CLIMB_REACH * sc;
    const lift = CLIMB_POSE.lift * sc - (CLIMB_POSE.lift * sc + reach) * Math.min(1, Math.max(0, cl.s.h / Math.max(reach * 2, cl.c.height)));
    return { kind: 'wall', surface: CLIMB.offset, lift };
  }

  /** The gait state the animator should show for the current verb mode (null lets velocity decide). */
  private verbState(): RatState | null {
    switch (this.mode) {
      case 'hang':
      case 'mantle':
      case 'climb':
        return 'climb';
      case 'squeeze':
        return 'sneak';
      case 'gnaw':
        return 'gnaw';
      case 'hide':
        return 'sneak';
      case 'ground':
        return this.carried && this.velocity > 0.06 ? 'carry' : null;
      default:
        return null;
    }
  }

  /** Per render frame. `alpha` is the fraction of the next step already elapsed. Returns the interpolated feet position. */
  sync(alpha: number, animDt = 0): THREE.Vector3 {
    this.tmp.lerpVectors(this.prev, this.cur, Math.min(1, Math.max(0, alpha)));
    this.object.position.copy(this.tmp);
    this.object.rotation.y = this.facing;
    const driven = this.mode === 'climb' || this.mode === 'squeeze' || this.mode === 'hang' || this.mode === 'mantle';
    // Flatten while squeezing, tilt the body onto the wall while climbing.
    const dtv = animDt > 0 ? animDt : 1 / 60;
    this.flatten += ((this.mode === 'squeeze' ? 1 : 0) - this.flatten) * (1 - Math.exp(-14 * dtv));
    this.tilt += ((this.mode === 'climb' || this.mode === 'hang' || this.mode === 'mantle' ? 1 : 0) - this.tilt) * (1 - Math.exp(-10 * dtv));
    this.tuck += ((this.mode === 'hide' ? 1 : 0) - this.tuck) * (1 - Math.exp(-9 * dtv));
    // P2-071: no scale here, ever (VERIFY.md rubric 15). Squeeze and hide are the crawl pose on the rig (`crawl` below).
    this.object.rotation.x = 0;
    if (animDt > 0) {
      this.object.updateMatrixWorld(true);
      this.chooseLook(animDt);
      this.animator.update(animDt, {
        speed: driven ? this.speed3 : this.velocity,
        sneak: this.sneaking,
        sprint: this.sprinting,
        airborne: !this.controller.grounded && this.mode === 'air',
        turn: this.turnRate,
        forced: this.forcedState ?? this.verbState(),
        crawl: Math.max(this.flatten, this.tuck),
        rear: this.rear.up,
        climb: this.climbSurface(),
      });
    }
    return this.tmp;
  }

  /** Per render frame: places the spring arm camera behind the rat (collision checked against the world). */
  updateCamera(camera: THREE.PerspectiveCamera, feet: THREE.Vector3, dt: number): CameraFrameState {
    // Inside a squeeze gap the rig drops its pivot to the flattened body and levels the arm.
    const st = this.rig.update(dt, this.cameraInput(feet));
    this.rig.applyTo(camera);
    this.model.setFade(ratFade(st.length));
    // See-through occluders (P2-071): dither whatever sits between the camera and the rat's body instead of pulling in.
    this.occCenter.set(feet.x, feet.y + 0.04, feet.z);
    this.occDir.copy(st.position).sub(this.occCenter);
    const dist = this.occDir.length();
    let blocked = st.through;
    if (!blocked && dist > 0.12) {
      this.occDir.multiplyScalar(1 / dist);
      blocked = this.physics.castSphere(this.occCenter, this.occDir, dist - 0.03, 0.006) !== null;
    }
    // In a tunnel a thin cone is always on, for things on the line that have no collider (glow strips, slot cheeks).
    const tunnel = !blocked && st.tunnel > 0.5;
    updateOccluder(st.position, this.occCenter, feet.y, blocked || tunnel, dt, tunnel ? OCCLUDER.lineRadius : OCCLUDER.radius);
    return st;
  }

  /** What the follow camera frames this frame (the squeeze and hide framing, a guard to keep the hide view away from). */
  private cameraInput(feet: THREE.Vector3): CameraFrameInput {
    const avoid = this.tuck > 0.05 ? nearestHuman(this.ctx?.humans?.() ?? [], feet.x, feet.z, HIDE.cameraAvoidRange) : null;
    return { feet, sneak: this.sneaking, sprint: this.sprinting, squeeze: this.flatten, hide: this.tuck, rear: this.rear.up ? 1 : 0, ...(avoid ? { avoid } : {}) };
  }

  private readonly occCenter = new THREE.Vector3();
  private readonly occDir = new THREE.Vector3();

  /**
   * Respawn, checkpoint or teleport: moves the rat and its camera without interpolation, and shows it posed for the new
   * place at once (P2-087): the gait, IK, feet, body adapt, crawl and tail snap (no crossfade from where it was), and
   * feet inside a squeeze gap start the crawl there. `pitch` sets the camera's orbit pitch; the camera is settled.
   */
  place(feet: [number, number, number], yaw: number, pitch?: number): void {
    if (this.mode === 'climb') this.sfx('sfx_rat_climb_loop', 'stop');
    if (this.mode === 'gnaw') this.sfx('sfx_rat_gnaw_loop', 'stop');
    if (this.mode === 'hide') this.leaveHide();
    this.mode = 'ground';
    this.hideRequest = null;
    this.climbing = this.hanging = this.mantle = this.squeezing = this.gnawing = null;
    this.kick = [0, 0];
    this.facing = yaw;
    this.rear = newRear();
    // A squeeze slot is too low to stand in: placed inside one, the rat is crawling through it.
    const inGap = this.ctx ? squeezeAt(this.ctx.squeezeGaps, feet, forwardOf(yaw), this.tuning.scale) : null;
    if (inGap && this.carried?.spec.carry?.bulky !== true) {
      this.mode = 'squeeze';
      this.squeezing = { entry: inGap.entry, p: { s: inGap.s, done: null } };
      this.facing = Math.atan2(inGap.entry.dir[0], inGap.entry.dir[1]);
      feet = squeezePoint(inGap.entry, inGap.s);
    }
    this.controller.setLow(this.mode === 'squeeze');
    this.controller.setFeet(...feet);
    this.cur.set(...feet);
    this.prev.copy(this.cur);
    this.rig.snap(yaw, pitch);
    this.velocity = this.speed3 = this.turnRate = 0;
    this.coyote = COYOTE;
    this.fallSpeed = 0;
    this.flatten = this.mode === 'squeeze' ? 1 : 0;
    this.tilt = 0;
    this.tuck = 0;
    this.animator.snap();
    this.looks.clear();
    this.model.setFade(1);
    // Pose now, so even a frame drawn before the next step (a paused game, a shot) shows the rat at the new place.
    this.object.rotation.y = this.facing;
    const at = this.sync(1, 1 / 60);
    this.rig.settle(this.cameraInput(at), 40);
  }

  snapshot(): PlayerSnapshot {
    const f = this.controller.feetPosition();
    return {
      pos: f,
      yaw: this.facing,
      grounded: this.controller.grounded,
      ratState: this.animator.state,
      mode: this.mode,
      stamina: this.stamina.value,
      exhausted: this.stamina.exhausted || !canSprint(this.stamina),
      carrying: this.carried?.spec.id ?? null,
      carryingBulky: this.carried?.spec.carry?.bulky === true,
      squeakCooldown: this.squeakCooldown,
      focus: this.focusId,
      speed: this.velocity,
      sneaking: this.sneaking,
      sprinting: this.sprinting,
      scale: this.tuning.scale,
      hidden: this.mode === 'hide',
      hideSpot: this.hiding?.spot.id ?? null,
      reared: this.rear.up,
    };
  }

  /** Gnaw progress per gnawable id (0 to 1), for debug and the HUD. */
  gnawAmounts(): Record<string, number> {
    const o: Record<string, number> = {};
    for (const [id, p] of this.gnawProgress) o[id] = p.amount;
    return o;
  }

  dispose(): void {
    this.unlisten?.();
    this.unlisten = null;
    this.physics.removeRat(this.controller);
    this.model.dispose();
    this.object.removeFromParent();
  }
}
