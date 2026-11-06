import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import { balanceHalf, lineGround, type BalanceLine } from '../../systems/balance';
import type { Climbable } from '../../systems/climb';
import { PlayerLightSampler } from '../../systems/light';
import { makeRatGround } from '../player/ratGround';
import { makeTailCollide } from '../player/tailCollide';
import { COSMETIC_MAKERS, RatAnimator, RatModel, type ClimbSurface, type RatMotion, type RatParams, type RatState, type RatVariantId } from '../rat';
import { ClimbSurfaceDriver } from '../rat/spine/climbProfile';
import type { GroundFn } from '../rat/feet';
import type { PlayerView } from './guard';
import { rescueAt, rescuePath, rescuePhase, type RescuePath } from './rescueBeat';
import { RELEASE_BEAT } from '../../systems/gnawSets';
import { EscortFollower, type EscortBark, type EscortState, type FollowerOut, type LeaderFrame, type TrailSample } from './follower';
import type { Movement } from './tuning';
import { SkinnedOccluder, type ActorOccluder } from '../../render/actorOccluders';

/**
 * The escort (P2-029): Kobu, on the rat model (the `kobu` variant with his tail bandage), following Haru by replaying his
 * trail (`follower.ts`). Each sim step the region runtime records Haru's step (`leader()`), the follower moves Kobu along
 * the trail, and this class turns the replayed sample into the same driven motion on Kobu's own animator: the gait at
 * the replayed speed, the climb pose and the surface follow on the same climbable (his own profile at his scale), the
 * crawl through a squeeze, the balance stance on the same line, the tuck in a hide spot. No collider (he is smaller than
 * the rat's capsule and walks where Haru walked). The guards see him as a second target (`view()`, `GuardEnv.escort`).
 */

/** What Haru's step adds to the trail for the escort to draw the same move (`PlayerSystem.replayPose`). */
export interface EscortPayload {
  climb: ClimbSurface | null;
  climbable: Climbable | null;
  line: BalanceLine | null;
  vy: number;
  fall: number;
  /** Haru's model scale (the climb lift is scaled from it to Kobu's). */
  scale: number;
}

export interface EscortSpec {
  id?: string;
  variant?: RatVariantId;
  /** Where he starts (feet) and his heading. */
  at: Vec3Tuple;
  yaw: number;
  /** He starts stuck (a glue trap); `free()` or the `freeOn` mission event lets him go. */
  stuck?: boolean;
  /** The `mission:event` type that frees him (default `escort_free`). */
  freeOn?: string;
  /** Dialogue prefix of his barks (default `M07`: `M07_bark_kobu_<state>`). */
  barkPrefix?: string;
  /**
   * P2-030: start this far (m) behind the player instead of at `at` (a region load mid escort: the den after the pipe),
   * where there is room (else beside or on the player, as after a teleport).
   */
  behind?: number;
  /** P2-030: with `behind`, turned this far (rad, + to the player's left) off straight behind: out of the follow camera's line. */
  behindTurn?: number;
  /** P3-016: a look of its own (a pup) instead of `variant`'s. */
  look?: Partial<RatParams>;
  /**
   * P3-016: driven from outside (a pup of `PupEscortSystem`): the owner moves it with `apply` instead of `step`, and it
   * neither listens for the free and spotted events nor barks.
   */
  external?: boolean;
  /** P3-016: the squeak sound id (default Kobu's; P5-023 Ginko's call). */
  squeakSfx?: EscortSqueakSfx;
  /** P3-016: a guard who grabs it takes it away (a pup is lost) rather than catching the player (a failed run). */
  taken?: boolean;
  /** P6-019: sat up it keeps its head to itself (no turn to Haru: on a grown rat's `sit_up` a Haru behind it threw the nose at the ceiling). */
  noSitLook?: boolean;
}

export type EscortSqueakSfx = 'sfx_kobu_squeak' | 'sfx_pup_squeak' | 'sfx_ginko_squeak';

export interface EscortEnv {
  bus: EventBus<GameEvents>;
  physics: PhysicsWorld;
  scene: THREE.Object3D;
  climbables(): readonly Climbable[];
  /** Haru this step (null when the region has no player). */
  leader(): LeaderFrame<EscortPayload> | null;
  /** Light level 0..1 at a point (the stealth sampler). */
  sampleLight(pos: Vec3Tuple): number;
}

/** What a guard's eyes read of the escort: the rat view plus his own light level. */
export interface EscortView extends PlayerView {
  id: string;
  light: number;
  /** P3-016: a catch takes it (a pup lost, `escort:grabbed`), never a caught player. */
  taken?: boolean;
  /** P5-023: Ginko the ally: a catch of her is no pup lost (her owner fails the mission). */
  ally?: boolean;
}

export interface EscortInfo {
  id: string;
  state: EscortState;
  pos: Vec3Tuple;
  yaw: number;
  /** Trail length (m) between him and Haru. */
  gap: number;
  verb: string;
  mode: string;
  rate: number;
  speed: number;
  hidden: boolean;
  stuck: boolean;
  /** P6-051: a rescue gnaw: teeth on what holds him, the steps it gave, the release beat's part, his face. */
  rescue?: { helped: boolean; stage: number; phase: string | null; face: string };
  light: number;
  /** The verbs he replayed, in order (repeats folded), the last 64. */
  verbs: string[];
  /** The trail's segments now (verb, followable or why not, still open). */
  segments: Array<{ verb: string; ok: boolean; why?: string; open: boolean }>;
  squeaks: number;
  barks: string[];
  /** Times a guard went alert while he was in sight (`escort_spotted`). */
  spotted: number;
  /** The drawn body's mean height over its feet (m), the climb or crawl at a glance. */
  drawn: { crawl: number; climb: boolean; surface: number };
}

const r3 = (v: readonly number[]): Vec3Tuple => [Number((v[0] ?? 0).toFixed(3)), Number((v[1] ?? 0).toFixed(3)), Number((v[2] ?? 0).toFixed(3))];
/** Haru within this distance (m) gets looked at while Kobu stands. */
const LOOK_RANGE = 1.0;

export class EscortSystem {
  readonly id: string;
  readonly model: RatModel;
  readonly anim: RatAnimator;
  readonly object = new THREE.Group();
  readonly follower = new EscortFollower<EscortPayload>();
  private readonly surfaceDriver: ClimbSurfaceDriver;
  private readonly ground: GroundFn;
  private readonly light = new PlayerLightSampler();
  private readonly offs: Array<() => void> = [];
  private readonly prefix: string;
  private readonly lookAt = new THREE.Vector3();
  private looking = false;
  private out: FollowerOut<EscortPayload> | null = null;
  private prev: Vec3Tuple;
  private cur: Vec3Tuple;
  private prevYaw: number;
  private curYaw: number;
  private speed = 0;
  private vy = 0;
  private turn = 0;
  private flatten = 0;
  private tuck = 0;
  private settle = true;
  private readonly verbs: string[] = [];
  private readonly barks: string[] = [];
  private squeaks = 0;
  private spotted = 0;
  private haruScale = 1;
  private facePreset = 'neutral';
  private readonly squeakSfx: EscortSqueakSfx;
  /**
   * P5-023: an act drawn over the replayed verb by an outside owner (Ginko): `rattle` works the head down at a tin lid (the
   * gnaw state), `hurt` cowers with the scared face.
   */
  act: 'rattle' | 'hurt' | null = null;
  private readonly external: boolean;
  private readonly taken: boolean;
  private readonly noSitLook: boolean;
  /** P3-016: sat up on its haunches (a pup told to wait): the `sit_up` clip. */
  private sitting = false;
  private sitShown = false;
  /** P6-051: Haru's teeth are on what holds him: he heaves against it (`trapped_strain`) and watches her. */
  private helped = false;
  private strainShown = false;
  /** P6-019: the belt under him moves him this far this sim step (m, x and z): no walk of his own, and his planted feet go with it. */
  private rideMove: [number, number] = [0, 0];
  /** P6-051: the binding has given this many steps: the face turns from scared to hoping. */
  private helpStage = 0;
  /** P6-051: the release beat: time into it, his path to Haru's side, the heading he started on, the nuzzle shown. */
  private rescue: { t: number; path: RescuePath; yaw0: number; nuzzle: boolean } | null = null;

  constructor(
    spec: EscortSpec,
    private readonly env: EscortEnv,
  ) {
    this.id = spec.id ?? 'kobu';
    this.prefix = spec.barkPrefix ?? 'M07';
    this.squeakSfx = spec.squeakSfx ?? 'sfx_kobu_squeak';
    this.external = spec.external === true;
    this.taken = spec.taken === true;
    this.noSitLook = spec.noSitLook === true;
    const variant = spec.variant ?? 'kobu';
    this.model = new RatModel(spec.look ? { ...spec.look } : variant);
    if (variant === 'kobu' && !spec.look) this.model.setCosmetic('tail', COSMETIC_MAKERS.bandage());
    this.anim = new RatAnimator(this.model, 23);
    this.model.tailCollide = makeTailCollide(env.physics);
    const rg = makeRatGround(env.physics);
    // On a balance line his feet stand on the line's round top (as Haru's do), else on the colliders under them.
    this.ground = (x: number, z: number, y: number) => {
      const line = this.out?.sample.payload?.line;
      if (line && this.out?.sample.verb === 'balance') {
        const h = lineGround(line, x, z, y);
        if (h) return h;
      }
      return rg(x, z, y);
    };
    this.anim.setGround(this.ground);
    this.surfaceDriver = new ClimbSurfaceDriver(this.anim.surface, this.model.params.scale);
    for (const c of env.climbables()) this.surfaceDriver.warm(c, this.ground);
    this.object.name = `escort_${this.id}`;
    this.object.rotation.order = 'YXZ';
    this.object.add(this.model.object);
    // A small actor: no shadow casting (as the clan and the pups), so he never darkens a whole nest or a lamp pool.
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    env.scene.add(this.object);
    // P2-030: world checks for the pure follower: room behind Haru after a teleport, and a free sidestep out of her way.
    this.follower.world = { place: (l, want) => this.placeNear(l, want), free: (a, b) => this.freeStep(a, b) };
    const leader = env.leader();
    let at: Vec3Tuple = [...spec.at];
    if (spec.behind !== undefined && leader) {
      const a = leader.yaw + Math.PI - (spec.behindTurn ?? 0);
      const want: Vec3Tuple = [leader.pos[0] + Math.sin(a) * spec.behind, leader.pos[1], leader.pos[2] + Math.cos(a) * spec.behind];
      at = this.placeNear(leader.pos, want) ?? [...leader.pos];
    }
    this.follower.start(at, spec.yaw, leader?.pos ?? null, { stuck: spec.stuck === true });
    this.prev = [...at];
    this.cur = [...at];
    this.prevYaw = spec.yaw;
    this.curYaw = this.follower.yaw;
    this.object.position.set(...at);
    this.object.rotation.y = this.curYaw;
    this.object.updateMatrixWorld(true);
    const freeOn = spec.freeOn ?? 'escort_free';
    if (!this.external)
      this.offs.push(
      env.bus.on('mission:event', (e) => {
        if (e.type === freeOn) this.free();
        else if (e.type === 'escort_spotted') {
          this.spotted++;
          if (this.follower.barkNow('spotted')) this.say('spotted');
        }
      }),
    );
    // P6-022: a rat of a line is held by a cage as Kobu is by glue: the rescue beat runs on an external body too.
    this.offs.push(
      env.bus.on('gnaw:rescue', (e) => {
        if (e.who === this.id) this.onRescue(e);
      }),
    );
  }

  /** P6-051: someone is chewing what holds him. He heaves with it, feels each step give, and tears free on the release. */
  private onRescue(e: GameEvents['gnaw:rescue']): void {
    const at: Vec3Tuple = [this.cur[0], this.cur[1] + 0.05, this.cur[2]];
    if (e.phase === 'chew') this.helped = true;
    else if (e.phase === 'pause') this.helped = false;
    else if (e.phase === 'stage') {
      this.helpStage = e.stage;
      this.anim.clips.play('trapped_jolt');
      this.env.bus.emit('sfx:play', { id: this.squeakSfx, pos: at });
      this.env.bus.emit('sfx:play', { id: 'sfx_trapped_struggle', pos: at, gain: 0.6 });
    } else {
      this.helped = false;
      this.helpStage = 3;
      this.free();
      this.follower.quietStart();
      this.anim.clips.play('rescue_slip');
      this.env.bus.emit('sfx:play', { id: 'sfx_trapped_struggle', pos: at });
      this.rescue = { t: 0, path: rescuePath(this.cur, e.by, e.yaw, e.beat ?? RELEASE_BEAT.seconds, this.curYaw), yaw0: this.curYaw, nuzzle: false };
    }
  }

  /** P6-051: one step of the release beat: he goes to Haru's side and nuzzles; at its end his follower starts from there. */
  private stepRescue(dt: number): void {
    const r = this.rescue;
    if (!r) return;
    r.t += dt;
    const phase = rescuePhase(r.path, r.t);
    const at = rescueAt(r.path, r.t, r.yaw0);
    // `apply` has just written the follower's own spot, which is still where he was held: the path's spot wins, also on the
    // last step, where his follower takes over from it.
    this.cur = at.pos;
    this.curYaw = at.yaw;
    if (phase === 'done') {
      this.rescue = null;
      this.anim.clips.stop('rescue_nuzzle');
      this.follower.start(at.pos, at.yaw, this.env.leader()?.pos ?? null);
      this.follower.quietStart();
      return;
    }
    if (phase === 'nuzzle' && !r.nuzzle) {
      r.nuzzle = true;
      this.anim.clips.play('rescue_nuzzle');
      this.env.bus.emit('sfx:play', { id: 'sfx_rescue_nuzzle', pos: [at.pos[0], at.pos[1] + 0.05, at.pos[2]] });
    }
  }

  /** P6-022: his release beat is playing (the owner of a line rat takes him back when it ends). */
  get rescuing(): boolean {
    return this.rescue !== null;
  }

  /** P6-022: where the drawn body stands, its heading. */
  get standing(): { pos: Vec3Tuple; yaw: number } {
    return { pos: [...this.cur], yaw: this.curYaw };
  }

  get state(): EscortState {
    return this.follower.state;
  }

  /**
   * P2-030: can he step from `a` to `b` (a sidestep)? No wall between them at his body's height, and floor under `b` within
   * 3 cm of `a`'s (no stepping off a shelf or into a trench).
   */
  private freeStep(a: Vec3Tuple, b: Vec3Tuple): boolean {
    const ph = this.env.physics;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return true;
    const wall = ph.raycastWorld({ x: a[0], y: a[1] + 0.03, z: a[2] }, { x: dx / len, y: 0, z: dz / len }, len + 0.04, false);
    if (wall) return false;
    const floor = ph.raycastWorld({ x: b[0], y: a[1] + 0.06, z: b[2] }, { x: 0, y: -1, z: 0 }, 0.12, false);
    return !!floor && Math.abs(floor.point.y - a[1]) < 0.03;
  }

  /** P2-030: a spot near `want` (behind Haru after a teleport) he can stand on and walk to Haru from, or null. */
  private placeNear(leader: Vec3Tuple, want: Vec3Tuple): Vec3Tuple | null {
    const yaw = Math.atan2(want[0] - leader[0], want[2] - leader[2]);
    const r = Math.hypot(want[0] - leader[0], want[2] - leader[2]);
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
      const p: Vec3Tuple = [leader[0] + Math.sin(yaw + turn) * r, leader[1], leader[2] + Math.cos(yaw + turn) * r];
      if (this.freeStep(leader, p)) return p;
    }
    return null;
  }

  /** A trap holds him (until `free` or the free event). */
  stick(): void {
    this.follower.stick();
  }

  free(): void {
    this.follower.free(this.env.leader()?.pos ?? null);
  }

  private say(b: EscortBark): void {
    this.barks.push(b);
    if (this.barks.length > 32) this.barks.shift();
    this.env.bus.emit('escort:bark', { id: this.id, who: this.id, state: b, prefix: this.prefix });
  }

  /** One sim step, after Haru's (`PlayerSystem.postStep`): record his step, move along the trail, sample the light. */
  step(dt: number): void {
    const leader = this.env.leader();
    if (leader) this.follower.trail.record(leader, dt);
    this.apply(this.follower.step(dt, leader), dt);
  }

  /**
   * P3-016: moves the body to a follower's out for this sim step (its own follower's in `step`, or an owner's: a pup of the
   * line). Events become bus events (state, squeak, bark); an external body only plays its squeaks.
   */
  apply(o: FollowerOut<EscortPayload>, dt: number): void {
    const leader = this.env.leader();
    if (leader) this.haruScale = leader.payload?.scale ?? this.haruScale;
    this.out = o;
    this.prev = this.cur;
    this.prevYaw = this.curYaw;
    this.cur = [...o.pos];
    this.curYaw = o.yaw;
    this.stepRescue(dt);
    const dx = this.cur[0] - this.prev[0];
    const dy = this.cur[1] - this.prev[1];
    const dz = this.cur[2] - this.prev[2];
    const climbing = o.sample.verb === 'climb' || o.sample.verb === 'hang';
    this.speed = (climbing ? Math.hypot(dx, dy, dz) : Math.hypot(dx - this.rideMove[0], dz - this.rideMove[1])) / dt;
    this.vy = dy / dt;
    const dyaw = Math.atan2(Math.sin(this.curYaw - this.prevYaw), Math.cos(this.curYaw - this.prevYaw));
    this.turn = dyaw / dt;
    const v = o.sample.verb;
    if (this.verbs[this.verbs.length - 1] !== v) {
      this.verbs.push(v);
      if (this.verbs.length > 64) this.verbs.shift();
    }
    for (const e of o.events) {
      if (e.kind === 'state' && !this.external) this.env.bus.emit('escort:state', { id: this.id, from: e.from, to: e.to });
      else if (e.kind === 'squeak') this.squeak(e.reason);
      else if (e.kind === 'bark' && !this.external) this.say(e.bark);
    }
    this.light.step(dt, () => this.env.sampleLight(this.cur));
  }

  /** It squeaks (left behind, stuck): the sound and the HUD's direction hint. */
  squeak(reason: 'behind' | 'stuck'): void {
    this.squeaks++;
    const at: Vec3Tuple = [this.cur[0], this.cur[1] + 0.05, this.cur[2]];
    this.env.bus.emit('sfx:play', { id: this.squeakSfx, pos: at });
    this.env.bus.emit('escort:squeak', { id: this.id, pos: at, reason });
  }

  /**
   * P6-019: a belt carries him (`velocity` m/s, x and z; null: none) this sim step: call before `apply`. His speed is then his own
   * over the belt, so a carried rat stands, and his planted feet ride with it.
   */
  setRide(velocity: readonly [number, number] | null, dt: number): void {
    this.rideMove = velocity ? [velocity[0] * dt, velocity[1] * dt] : [0, 0];
    if (velocity) this.anim.loco.carry({ x: this.cur[0], z: this.cur[2] }, 0, { x: this.rideMove[0], y: 0, z: this.rideMove[1] });
  }

  /** P3-016: sat up and waiting (the `sit_up` clip once it stands). */
  setSitting(on: boolean): void {
    this.sitting = on;
  }

  /** P3-016: drawn or not (a lost pup is gone). */
  setVisible(on: boolean): void {
    this.object.visible = on;
  }

  get visible(): boolean {
    return this.object.visible;
  }

  /** P6-054: hidden for being right against the lens (`LENS_HIDE`); the body stays in the world, only its model is not drawn. */
  setLensHidden(on: boolean): void {
    this.model.object.visible = !on;
  }

  get lensHidden(): boolean {
    return !this.model.object.visible;
  }

  private occ: ActorOccluder | null = null;
  /** P3-016: its body as bone space boxes for the follow camera's see-through check (a pup right behind Haru, under the lens). */
  get occluder(): ActorOccluder {
    if (!this.occ) this.occ = { id: `escort:${this.id}`, root: this.object, fit: new SkinnedOccluder(this.model.mesh) };
    return this.occ;
  }

  /** How the guards' eyes see him (null while there is no step yet). */
  view(): EscortView | null {
    const o = this.out;
    if (!o) return null;
    const v = o.sample.verb;
    const movement: Movement = this.speed < 0.05 ? 'still' : o.sample.sprint ? 'sprint' : o.sample.sneak || v === 'squeeze' ? 'sneak' : 'walk';
    return { id: this.id, pos: [...this.cur], movement, scale: this.model.params.scale / Math.max(0.1, this.haruScale), hidden: o.hidden, light: this.light.level, ...(this.taken ? { taken: true } : {}) };
  }

  /** The gait state for the replayed verb (null lets the speed decide), as Haru's `verbState`. */
  private verbState(s: TrailSample<EscortPayload>): RatState | null {
    if (this.follower.isStuck) return 'idle';
    switch (s.mode) {
      case 'hang':
      case 'mantle':
      case 'climb':
        return 'climb';
      case 'squeeze':
      case 'hide':
        return 'sneak';
      case 'air':
        return s.payload?.climb ? 'climb' : null;
      default:
        return null;
    }
  }

  /** Per render frame: interpolate between the last two steps and pose the body with the replayed motion. */
  sync(alpha: number, animDt: number): void {
    const o = this.out;
    const a = Math.min(1, Math.max(0, alpha));
    const p: Vec3Tuple = [this.prev[0] + (this.cur[0] - this.prev[0]) * a, this.prev[1] + (this.cur[1] - this.prev[1]) * a, this.prev[2] + (this.cur[2] - this.prev[2]) * a];
    const yaw = this.prevYaw + Math.atan2(Math.sin(this.curYaw - this.prevYaw), Math.cos(this.curYaw - this.prevYaw)) * a;
    this.object.position.set(...p);
    this.object.rotation.set(0, yaw, 0);
    if (animDt <= 0 || !o) return;
    this.object.updateMatrixWorld(true);
    const s = o.sample;
    const pl = s.payload;
    const k = 1 - Math.exp(-14 * animDt);
    this.flatten += ((s.verb === 'squeeze' ? 1 : 0) - this.flatten) * k;
    // P2-030: stuck in the glue he cowers and tugs (below), never the low tuck: that read as a rat lying dead on the trap.
    this.tuck += ((o.hidden ? 1 : 0) - this.tuck) * (1 - Math.exp(-9 * animDt));
    const sc = this.model.params.scale;
    const ratio = sc / Math.max(0.1, this.haruScale);
    const climb = pl?.climb ? { ...pl.climb, ...(pl.climb.lift !== undefined ? { lift: pl.climb.lift * ratio } : {}) } : null;
    const climbingNow = s.verb === 'climb' || s.verb === 'hang';
    const mode = s.mode === 'climb' || s.mode === 'mantle' ? s.mode : s.mode === 'hang' || (s.mode === 'air' && pl?.climbable) ? 'climb' : s.mode === 'ground' ? 'ground' : 'other';
    const climbable = climbingNow || s.mode === 'air' ? (pl?.climbable ?? null) : null;
    const surface = this.surfaceDriver.update(animDt, { mode, feet: p, facing: yaw, climbing: climbable }, this.env.climbables(), this.ground);
    // Standing, the head turns to Haru close by (a pup watching the big brother).
    const leader = this.env.leader();
    const near = !!leader && o.rate === 0 && !climbingNow && !(this.noSitLook && this.sitting) && Math.hypot(leader.pos[0] - p[0], leader.pos[2] - p[2]) < LOOK_RANGE;
    if (near && leader) {
      this.lookAt.set(leader.pos[0], leader.pos[1] + 0.06, leader.pos[2]);
      this.anim.look.target = this.lookAt;
    } else if (this.looking) this.anim.look.target = null;
    this.looking = near;
    const ground = s.verb === 'walk' || s.verb === 'jump' || s.verb === 'balance';
    const stuck = this.follower.isStuck;
    const cowering = (o.state === 'freeze' || stuck) && o.rate === 0 && s.verb === 'walk' && !this.rescue;
    // P6-051: Haru chewing what holds him: he heaves against it instead of cowering.
    const strain = this.helped && stuck;
    if (strain !== this.strainShown) {
      this.strainShown = strain;
      if (strain) this.anim.clips.play('trapped_strain');
      else this.anim.clips.stop('trapped_strain');
    }
    const motion: RatMotion = {
      speed: this.speed,
      // Cowering stands on the plain idle (the cower pose goes on top), not on the low sneak crouch.
      sneak: s.sneak && !cowering,
      sprint: s.sprint,
      airborne: s.verb === 'jump',
      turn: this.turn,
      forced: this.act === 'rattle' ? 'gnaw' : this.verbState(s),
      crawl: Math.max(this.flatten, this.tuck),
      climb: s.mode === 'climb' || s.mode === 'hang' || (s.mode === 'air' && pl?.climb) ? climb : null,
      surface,
      crest: this.surfaceDriver.crest,
      life: ground ? 1 - Math.max(this.flatten, this.tuck) : 0,
      balance: s.verb === 'balance' && pl?.line ? { on: 1, half: balanceHalf(pl.line.radius, sc) } : null,
      lean: 0,
      vy: this.vy,
      fall: s.verb === 'jump' ? (pl?.fall ?? 0) : 0,
      // P2-030: frozen while Haru sneaks he cowers (hunched into a ball, ears flat), never the flat sneak crouch.
      // Stuck, the cower eases off and back in: a little pull against the glue every second or so.
      cower: this.act === 'hurt' ? 0.85 : cowering && !strain ? (stuck ? 0.7 + 0.3 * Math.cos(this.anim.time * 5.2) : 1) : 0,
    };
    // Scared face while he cowers or is stuck in the glue; his own cheerful face otherwise. P6-051: it turns to hope as the
    // binding gives, and to joy in the release.
    const scared = (o.state === 'freeze' || o.state === 'stuck' || this.act === 'hurt') && !this.rescue;
    const face = this.rescue ? 'laugh' : scared ? (this.helpStage >= 1 && stuck ? 'surprised' : 'scared') : 'neutral';
    if (face !== this.facePreset) {
      this.facePreset = face;
      this.anim.face.setPreset(face);
    }
    // P3-016: a pup told to wait sits up on its haunches once it has stopped.
    const sit = this.sitting && o.rate === 0 && s.verb === 'walk' && !stuck;
    if (sit !== this.sitShown) {
      this.sitShown = sit;
      if (sit) this.anim.clips.play('sit_up');
      else this.anim.clips.stop('sit_up');
    }
    if (this.settle) {
      this.settle = false;
      for (let i = 0; i < 30; i++) this.anim.update(1 / 60, { ...motion, speed: 0 });
    }
    this.anim.update(animDt, motion);
  }

  info(): EscortInfo {
    const o = this.out;
    const segs = this.follower.trail.segments.map((s) => ({ verb: s.verb, ok: s.followable, ...(s.why ? { why: s.why } : {}), open: s.open }));
    return {
      id: this.id,
      state: this.follower.state,
      pos: r3(this.cur),
      yaw: Number(this.curYaw.toFixed(3)),
      gap: Number((o?.gap ?? 0).toFixed(3)),
      verb: o?.sample.verb ?? 'walk',
      mode: o?.sample.mode ?? 'ground',
      rate: Number((o?.rate ?? 0).toFixed(3)),
      speed: Number(this.speed.toFixed(3)),
      hidden: o?.hidden ?? false,
      stuck: this.follower.isStuck,
      // P6-051: what the scenario reads of a rescue.
      rescue: { helped: this.helped, stage: this.helpStage, phase: this.rescue ? rescuePhase(this.rescue.path, this.rescue.t) : null, face: this.facePreset },
      light: Number(this.light.level.toFixed(3)),
      verbs: [...this.verbs],
      segments: segs,
      squeaks: this.squeaks,
      barks: [...this.barks],
      spotted: this.spotted,
      drawn: { crawl: Number(Math.max(this.flatten, this.tuck).toFixed(3)), climb: this.anim.state === 'climb', surface: Number(this.anim.surface.weight.toFixed(3)) },
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.object.removeFromParent();
    this.model.dispose();
  }
}
