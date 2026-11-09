import * as THREE from 'three';
import { LOUD_SPEAKER_RANGE } from '../../narrative/speakers';
import type { SfxId } from '../../assets/ids.generated';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { ActorOccluder } from '../../render/actorOccluders';
import type { DamageResult } from '../../systems/health';
import { catBoneIndex } from '../cat/catRig';
import { CatWalker } from '../cat/catWalker';
import { copyPlan, emptyPlan, gaitRig, lerpPlan, type CatBodyPlan, type CatGaitRig } from '../cat/catGait';
import { makeRatGround } from '../player/ratGround';
import type { GroundFn } from '../rat/feet';
import { armSwing, clipPlan, PIN_LEG, type ClipState, type ShiroClip } from './shiroClips';
import { ShiroFx } from './shiroFx';
import { SHIRO_BOSS, type ShiroAct, type ShiroPhase } from './shiroTuning';
import type { FightBody } from '../../systems/fight';
import { loseWill, newShiroWill, pinOver, setWill, willMax, willSegments, type ShiroWill } from './shiroWill';

/** Haru as Shiro sees him. */
export interface ShiroFoe {
  pos: Vec3Tuple;
  yaw: number;
  grounded: boolean;
  out: boolean;
}

export interface ShiroEnv {
  bus: EventBus<GameEvents>;
  physics: PhysicsWorld;
  scene: THREE.Object3D;
  foe(): ShiroFoe | null;
  /** The damage API (`RegionRuntime.damagePlayer`): pips off Haru, or a dodge's invulnerable window. */
  damage(n: number, source: string): DamageResult | null;
  /** Held under his paw this step (true, every step of the pin: no move, no act, the cower pose) or let go (false, once). */
  pinHaru?(on: boolean): void;
  /** A struggle button is down now. */
  struggle?(): boolean;
}

export interface ShiroSpec {
  id?: string;
  at: Vec3Tuple;
  yaw: number;
  /** The boss fight is on: the bar shows. */
  fight?: boolean;
}

export interface ShiroPounceOpts {
  /** A gust carries it: the reach is 1.5x and the ring shows where it lands. */
  gust?: boolean;
  /** It ends in this steel (a tank leg, the mast: `{id, x, z, r}`): a slam, not a landing. */
  into?: { id: string; x: number; z: number; r: number };
}

export interface ShiroInfo {
  id: string;
  pos: Vec3Tuple;
  yaw: number;
  act: ShiroAct;
  phase: ShiroPhase;
  t: number;
  mode: string;
  will: { ticks: number; max: number; bars: number; segments: number; perBar: number };
  stunned: boolean;
  fight: boolean;
  fx: ShiroFx['shown'];
  aim: Vec3Tuple | null;
  pin: { t: number; press: number | null; at: Vec3Tuple } | null;
  bellOff: boolean;
  slams: number;
  pins: number;
  frozen: boolean;
  log: Array<{ t: number; kind: string; data?: unknown }>;
}

/**
 * P6-031 a tell's end, one step past its number: a brain starts a move before his step in the same sim step, so that step is the tell's first frame on screen, and 0.8 s of
 * sim would show 47 steps. The rule is at least 0.8 s.
 */
const TELL_STEP = 1 / 60 - 1e-6;
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (a: Vec3Tuple, b: Vec3Tuple): number => Math.atan2(b[0] - a[0], b[2] - a[2]);
const r3 = (v: readonly number[]): Vec3Tuple => [Number((v[0] ?? 0).toFixed(3)), Number((v[1] ?? 0).toFixed(3)), Number((v[2] ?? 0).toFixed(3))];
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
/** A move starts by easing from the pose it left: this long (s), a slam at once. */
const BLEND = 0.14;
/** P6-067 the fling off the lip as the claws let go into the tail hang: how high (m) and for how long (s). Part of the pose, not the fight. */
const SHIRO_HANG_FLING = { height: 0.1, time: 0.3 };

/**
 * P6-028 Shiro as a boss (GAME.md "Chapter 5 systems", Boss: Shiro; art call 4): a moving cat (`CatWalker`) in the wet coat, its clips
 * (`shiroClips.ts`) laid over the gaits, his moves with their tells, the landing ring, the pin on Haru through the damage API (1 pip) and his will
 * on the boss bar. Haru's bites do not hurt him: he is no fight target. No brain: the brain (P6-031) or staging starts the moves. On the roof he
 * walks straight lines (the brain's task adds the cat nav). Stepped on the sim clock, drawn per frame (`sync`).
 */
export class ShiroBossActor {
  readonly id: string;
  readonly walker: CatWalker;
  readonly fx: ShiroFx;
  readonly will: ShiroWill = newShiroWill();
  fightOn: boolean;
  private readonly G: CatGaitRig;
  private readonly ground: GroundFn;
  private act: ShiroAct = 'idle';
  private phase: ShiroPhase = 'hold';
  private actT = 0;
  private age = 0;
  private clock = 0;
  private goal: Vec3Tuple | null = null;
  /** The floor he last stood on (m). */
  private floor: number;
  /** The ring's centre, the leap's landing, the steel it ends in. */
  private aim: Vec3Tuple | null = null;
  private landing: Vec3Tuple | null = null;
  private into: ShiroPounceOpts['into'] | null = null;
  private struck = false;
  private pin: { t: number; press: number | null; at: Vec3Tuple; wasDown: boolean } | null = null;
  private pinEnd = 0;
  /** A clip's path: from, to, and what it does between them. */
  private path: { from: Vec3Tuple; to: Vec3Tuple; yaw: number; yaw0: number } | null = null;
  private readonly clipOut: ClipState = {};
  private blendT = 1;
  private blendFor = BLEND;
  private readonly lastPlan: CatBodyPlan = emptyPlan();
  private readonly fromPlan: CatBodyPlan = emptyPlan();
  private hasLast = false;
  private bellOff = false;
  private bellFall: { from: Vec3Tuple; to: Vec3Tuple; t: number } | null = null;
  private sprayAt: { at: Vec3Tuple; t: number; speed: number; seed: number; yaw?: number; wide?: number } | null = null;
  private slams = 0;
  private pins = 0;
  private frozen = false;
  private fxHeld = false;
  private pawK = 0;
  private readonly log: Array<{ t: number; kind: string; data?: unknown }> = [];

  constructor(
    spec: ShiroSpec,
    private readonly env: ShiroEnv,
  ) {
    this.id = spec.id ?? 'shiro_boss';
    this.fightOn = spec.fight === true;
    this.ground = makeRatGround(env.physics, 0.35);
    const g = this.ground(spec.at[0], spec.at[2], spec.at[1] + 0.2);
    const at: Vec3Tuple = [spec.at[0], g ? g.y : spec.at[1], spec.at[2]];
    this.floor = at[1];
    // P6-060: no cylinder on his walker: a moving kinematic body carries Haru's character controller along, with no rim or wall check (off the gap, a 9.6 m fall). His body is `SHIRO_BOSS.solid`, pushed out with the region's checks.
    this.walker = new CatWalker({ id: this.id, look: 'shiro', at, yaw: spec.yaw, wet: true, shadow: false, seed: 7 }, () => null, null);
    this.G = gaitRig(this.walker.model.look.rig);
    this.walker.object.name = `boss_${this.id}`;
    this.walker.object.userData['speaker'] = 'shiro';
    // P6-037: a cat's voice carries (`LOUD_SPEAKER_RANGE`, as `cat:<id>`): his taunt reaches Haru across the roof.
    this.walker.object.userData['speakerRange'] = LOUD_SPEAKER_RANGE;
    this.walker.planHook = (plan, dt): void => this.onPlan(plan, dt);
    this.walker.poseHook = (pose): void => armSwing(pose, this.clipOut.arm ?? 0, this.clipOut.out ?? 0);
    this.walker.pupil = 0.6;
    env.scene.add(this.walker.object);
    this.fx = new ShiroFx(env.scene, this.walker.model.shape.bell?.r ?? 0.012, SHIRO_BOSS.swipe.half);
    this.walker.repose();
    this.walker.sync(1);
  }

  /** Meshes a program warm up compiles on their own (the hidden effects). */
  get warmParts(): readonly THREE.Object3D[] {
    return this.fx.parts;
  }

  get object(): THREE.Object3D {
    return this.walker.object;
  }

  get occluder(): ActorOccluder {
    return this.walker.occluder;
  }

  get feet(): Vec3Tuple {
    return [...this.walker.pos];
  }

  get heading(): number {
    return this.walker.yaw;
  }

  /**
   * P6-060: he is on the floor with a body to stop a rat: not in the air (the leap, a hop, the drop), not holding Haru (the pin), not on the wall or over the lip. Haru's feet are
   * under the paw in a pin, and a pounce that lands on him is a catch.
   */
  get solid(): boolean {
    const a = this.act;
    return a === 'idle' || a === 'stalk' || a === 'walk' || a === 'run' || a === 'ambush' || a === 'swipe' || a === 'slam' || a === 'stun' || a === 'shake' || a === 'sit' || a === 'walk_away' || (a === 'pounce' && this.phase === 'tell');
  }

  get currentAct(): ShiroAct {
    return this.act;
  }

  /** The move under way (the boss camera, the brain). */
  get moveNow(): { act: ShiroAct; phase: ShiroPhase; aim: Vec3Tuple | null; t: number } {
    return { act: this.act, phase: this.phase, aim: this.aim ? [...this.aim] : null, t: this.actT };
  }

  /** Down from a slam: 2.5 s, open to Haru. */
  stunned(): boolean {
    return this.act === 'slam' || this.act === 'stun';
  }

  /** In a tell or a strike. */
  get striking(): boolean {
    return (this.act === 'pounce' || this.act === 'swipe') && this.phase !== 'recover';
  }

  private say(kind: string, data?: unknown): void {
    this.log.push({ t: Number(this.clock.toFixed(3)), kind, ...(data !== undefined ? { data } : {}) });
    if (this.log.length > 60) this.log.shift();
  }

  private emit(type: string, data: Record<string, unknown> = {}): void {
    this.say(type, data);
    this.env.bus.emit('shiro:boss', { id: this.id, type, pos: r3(this.walker.pos), data });
  }

  private sfx(id: SfxId, up = 0.15, gain?: number): void {
    const p = this.walker.pos;
    this.env.bus.emit('sfx:play', { id, pos: [p[0], p[1] + up, p[2]], ...(gain !== undefined ? { gain } : {}) });
  }

  private setAct(a: ShiroAct, phase: ShiroPhase, blend = BLEND): void {
    this.act = a;
    this.phase = phase;
    this.actT = 0;
    this.blendFor = blend;
    if (this.hasLast) {
      copyPlan(this.fromPlan, this.lastPlan);
      this.blendT = blend > 0 ? 0 : 1;
    }
  }

  /** Clears a move's state (not the pin's: `letGo` does that). */
  private clearMove(): void {
    this.goal = null;
    this.aim = null;
    this.landing = null;
    this.into = null;
    this.path = null;
    this.struck = false;
    this.walker.tellWant = 0;
    this.fx.setRing(null, 0, 0);
    this.fx.setArc(null, 0, 0, 0);
  }

  /** Stands where he is, facing `yaw` when given. */
  idle(yaw: number | null = null): void {
    this.letGo();
    this.clearMove();
    this.walker.halt(yaw);
    this.setAct('idle', 'hold');
  }

  /** The low stalk (`stalk`), a walk or a run to `to`, a straight line on the roof. Already on that gait it only turns to the new goal. */
  goTo(to: Vec3Tuple, gait: 'stalk' | 'walk' | 'run' = 'stalk'): void {
    if (this.act === gait && this.goal) {
      this.goal = [...to];
      return;
    }
    this.letGo();
    this.clearMove();
    this.walker.halt();
    this.goal = [...to];
    this.walker.mover.gait = gait;
    this.setAct(gait, 'hold');
  }

  /** P6-031 off the catwalk's deck: a plain leap down to `to`, no strike and no tell. */
  hop(to: Vec3Tuple): void {
    this.letGo();
    this.clearMove();
    this.walker.leap(to);
    this.setAct('hop', 'strike');
  }

  /** Belly down behind cover, facing `yaw`. */
  ambush(yaw: number | null = null): void {
    this.letGo();
    this.clearMove();
    this.walker.crouch(yaw, 0);
    this.setAct('ambush', 'hold');
  }

  /** The longest pounce now (m). */
  static reach(gust: boolean): number {
    const P = SHIRO_BOSS.pounce;
    return P.reach * (gust ? P.gustMul : 1);
  }

  /**
   * The pounce at `to`: the 0.8 s crouch and butt wiggle with the ring on the floor at the spot (cut to his reach), then the leap. It is
   * refused in the middle of a strike or while he is down.
   */
  pounce(to: Vec3Tuple, o: ShiroPounceOpts = {}): boolean {
    if (!this.free()) return false;
    this.letGo();
    this.clearMove();
    const p = this.walker.pos;
    const y = yawTo(p, to);
    const reach = ShiroBossActor.reach(o.gust === true);
    const d = Math.min(reach, flat(p, to));
    const c: Vec3Tuple = [p[0] + Math.sin(y) * d, to[1], p[2] + Math.cos(y) * d];
    // P6-031 from the higher of the two floors: a pounce up onto the catwalk lands on its deck, not on the roof under it.
    const g = this.ground(c[0], c[2], Math.max(p[1], to[1]) + 0.3);
    this.aim = [c[0], g ? g.y : to[1], c[2]];
    this.into = o.into ?? null;
    // Fore paws on the ring's centre; into steel, the arc is cut with his nose on it (`hitAt` of the way), so it aims past that.
    const P = SHIRO_BOSS.pounce;
    // P6-031 into steel the ring stays on Haru and the flight runs on to the steel past him: measured along the line.
    const along = o.into ? (o.into.x - p[0]) * Math.sin(y) + (o.into.z - p[2]) * Math.cos(y) : 0;
    const land = o.into ? Math.max(0, along - o.into.r - P.nose) / P.hitAt : Math.max(0, d - P.pawAhead);
    this.landing = [p[0] + Math.sin(y) * land, this.aim[1], p[2] + Math.cos(y) * land];
    this.walker.crouch(y, 1);
    this.setAct('pounce', 'tell');
    this.walker.pupil = 0.42;
    this.emit('tell', { move: 'pounce', aim: r3(this.aim), gust: o.gust === true, into: o.into?.id ?? null });
    this.sfx('sfx_shiro_bell_tick', 0.18, 0.7);
    return true;
  }

  /** The swipe: the 0.8 s paw raise (facing `yaw`, default at Haru), then the 0.6 m arc. */
  swipe(yaw?: number): boolean {
    if (!this.free()) return false;
    this.letGo();
    this.clearMove();
    this.walker.halt();
    const f = this.env.foe();
    const face = yaw ?? (f ? yawTo(this.walker.pos, f.pos) : this.walker.yaw);
    this.path = { from: this.feet, to: this.feet, yaw: face, yaw0: this.walker.yaw };
    this.setAct('swipe', 'tell');
    this.emit('tell', { move: 'swipe', yaw: Number(face.toFixed(3)) });
    this.sfx('sfx_cat_hiss', 0.2, 0.7);
    return true;
  }

  /** No move under way that cannot be cut. */
  private free(): boolean {
    return this.act === 'idle' || this.act === 'stalk' || this.act === 'walk' || this.act === 'run' || this.act === 'ambush' || this.act === 'sit' || this.act === 'shake' || (this.act === 'pounce' && this.phase === 'recover') || (this.act === 'swipe' && this.phase === 'recover');
  }

  /** The slam into steel from where he is: the clang reel, then down 2.5 s in all. `post` names the steel. */
  slam(post: string | null = null, yaw: number | null = null): void {
    this.letGo();
    const p = this.feet;
    const y = yaw ?? this.walker.yaw;
    this.clearMove();
    const back: Vec3Tuple = [p[0] - Math.sin(y) * SHIRO_BOSS.slam.recoil, p[1], p[2] - Math.cos(y) * SHIRO_BOSS.slam.recoil];
    back[1] = this.floor;
    this.path = { from: p, to: back, yaw: y, yaw0: y };
    this.setAct('slam', 'strike', 0.05);
    this.slams++;
    this.emit('slam', { post, slams: this.slams });
    this.sfx('sfx_water_tank_boom', 0.2);
    this.sprayAt = { at: [p[0] + Math.sin(y) * 0.2, p[1] + 0.2, p[2] + Math.cos(y) * 0.2], t: 0, speed: 1.5, seed: this.slams, yaw: y + Math.PI, wide: 2.6 };
    this.env.bus.emit('fight:feel', { kind: 'hitstop', sec: SHIRO_BOSS.slam.stop, why: 'shiro_slam' });
  }

  /** The pin on Haru where he is: 1 pip through the damage API, the paw on his back. False when it does not land (a dodge's window). */
  pinNow(): boolean {
    const f = this.env.foe();
    if (!f || f.out) return false;
    const r = this.env.damage(SHIRO_BOSS.pin.cost, 'pin:shiro');
    if (!r || r.applied <= 0) {
      this.emit('pin_miss', { blocked: r?.blocked ?? null });
      return false;
    }
    this.clearMove();
    this.pins++;
    const at: Vec3Tuple = [f.pos[0], f.pos[1] + 0.07, f.pos[2]];
    this.pin = { t: 0, press: null, at, wasDown: this.env.struggle?.() === true };
    this.walker.pin = { leg: PIN_LEG, at };
    this.walker.halt();
    const p = this.walker.pos;
    this.path = { from: this.feet, to: this.feet, yaw: yawTo(p, f.pos), yaw0: this.walker.yaw };
    this.setAct('pin', 'hold');
    this.emit('pin', { pips: r.pips, knockout: r.knockout });
    this.sfx('sfx_cat_growl', 0.2);
    return true;
  }

  /** Lets Haru go (any pin under way). */
  private letGo(): void {
    if (!this.pin) return;
    this.emit('pin_end', { t: Number(this.pin.t.toFixed(3)), press: this.pin.press });
    this.pin = null;
    this.walker.pin = null;
    this.env.pinHaru?.(false);
  }

  /** The wet dog shake, head to tail. */
  shake(): void {
    this.letGo();
    this.clearMove();
    this.walker.halt();
    this.setAct('shake', 'hold');
  }

  /** The slip: backward from where he stands to the lip `edge`, facing away from it, into the claws' hold. */
  slip(edge: Vec3Tuple): void {
    this.letGo();
    const p = this.feet;
    this.clearMove();
    this.walker.halt();
    const y = yawTo(edge, p);
    this.path = { from: p, to: [...edge], yaw: y, yaw0: this.walker.yaw };
    this.setAct('slip', 'strike');
    this.emit('slip', { edge: r3(edge) });
    this.sfx('sfx_cat_claws_slip_wet', 0.1);
  }

  /** Hangs by the claws at the lip `edge`, facing the roof (`yaw`). */
  hangClaws(edge?: Vec3Tuple, yaw?: number): void {
    this.letGo();
    const p = this.feet;
    const y = yaw ?? this.walker.yaw;
    this.clearMove();
    this.path = { from: p, to: edge ?? p, yaw: y, yaw0: y };
    this.setAct('hang_claws', 'hold');
    this.emit('hang_claws');
  }

  /**
   * The claws let go and the line holds: he hangs by the tail, its end at `at` (default past the lip he hung from), twisted round to face out, paws
   * on the wall.
   */
  hangTail(at?: Vec3Tuple): void {
    const p = this.feet;
    const H = SHIRO_BOSS.hangTail;
    const y = this.walker.yaw;
    const out: Vec3Tuple = at ?? [p[0] - Math.sin(y) * H.out, p[1] - H.down, p[2] - Math.cos(y) * H.out];
    this.clearMove();
    this.path = { from: p, to: out, yaw: wrap(y + Math.PI), yaw0: y };
    this.setAct('hang_tail', 'hold', SHIRO_BOSS.hangTail.twist);
    this.emit('hang_tail', { at: r3(out) });
    this.sfx('sfx_cat_hiss', 0.1, 0.6);
  }

  /** Pulled up by the line to the lip `edge`, where he twists, catches it and hauls himself over onto his belly, facing the roof. */
  pullUp(edge: Vec3Tuple): void {
    const p = this.feet;
    const y = this.walker.yaw;
    this.clearMove();
    this.path = { from: p, to: [...edge], yaw: wrap(y + Math.PI), yaw0: y };
    this.setAct('pull_up', 'strike');
    this.emit('pull_up');
  }

  /**
   * P6-030 a missed window: from the claws' hold at the lip he hauls himself back onto the roof, the pull up's last move, and stands `pullUp.in` m
   * inside the lip facing it. The brain or the tail hold slips him again from there.
   */
  climbBack(edge: Vec3Tuple): void {
    const y = this.walker.yaw;
    this.clearMove();
    this.path = { from: this.feet, to: [...edge], yaw: y, yaw0: y };
    this.setAct('climb_back', 'strike');
    this.emit('climb_back');
    this.sfx('sfx_cat_claws_slip_wet', 0.1, 0.7);
  }

  /** P6-030 a let go: the line is gone and he drops to `to`, the sign frame under the lip, and lands there. */
  drop(to: Vec3Tuple): void {
    const p = this.feet;
    const y = this.walker.yaw;
    this.clearMove();
    this.path = { from: p, to: [...to], yaw: y, yaw0: y };
    this.setAct('drop', 'strike', 0.1);
    this.emit('drop', { to: r3(to) });
    this.sfx('sfx_cat_hiss', 0.1, 0.8);
  }

  /** Sits, wet through, facing `yaw`. */
  sit(yaw: number | null = null): void {
    this.letGo();
    this.clearMove();
    this.walker.halt();
    const p = this.feet;
    const y = yaw ?? this.walker.yaw;
    this.path = { from: p, to: p, yaw: y, yaw0: this.walker.yaw };
    this.setAct('sit', 'hold', 0.25);
  }

  /** He looks, then walks away to `to` and leaves the bell where he stood. */
  walkAway(to: Vec3Tuple): void {
    this.letGo();
    this.clearMove();
    this.walker.halt();
    this.goal = [...to];
    this.walker.mover.gait = 'walk';
    this.setAct('walk_away', 'hold', 0.25);
    this.emit('walk_away', { to: r3(to) });
  }

  /** Takes `n` ticks of his will (a slam, a bolt). */
  loseWill(n = 1): void {
    const o = loseWill(this.will, n);
    this.emit('will', { ticks: o.ticks, broke: o.broke, beaten: o.beaten });
  }

  setWill(ticks: number): void {
    setWill(this.will, ticks);
  }

  /** The bell back on his collar and off the floor (a fight reset). */
  bellOn(): void {
    this.bellOff = false;
    this.bellFall = null;
    this.walker.model.setBellGone(false);
    this.fx.setBell(null);
  }

  /** A fight or a phase reset: he stands at `at`, every move and clock cleared, his will at `ticks`. */
  reset(at: Vec3Tuple, yaw: number, ticks = willMax(this.will)): void {
    this.letGo();
    this.clearMove();
    this.setWill(ticks);
    this.bellOn();
    this.sprayAt = null;
    this.fx.hideAll();
    this.walker.frozen = false;
    this.frozen = false;
    this.fxHeld = false;
    this.walker.pin = null;
    this.floor = at[1];
    this.walker.place(at, yaw);
    this.act = 'idle';
    this.phase = 'hold';
    this.actT = 0;
    this.blendT = 1;
    this.hasLast = false;
    // P6-031: nothing of the last fight is left: a reset plays from the same clocks.
    this.age = 0;
    this.clock = 0;
    this.pinEnd = 0;
    this.slams = 0;
    this.pins = 0;
    this.log.length = 0;
    this.walker.repose();
  }

  /** P6-031 his tail as a bite's target: a short body behind his haunches, from where he stands (the sim's, never the drawn pose). */
  tailBody(): FightBody {
    const p = this.walker.pos;
    const y = this.walker.yaw;
    const B = SHIRO_BOSS.tail;
    return { id: `${this.id}_tail`, pos: [p[0] - Math.sin(y) * B.back, p[1], p[2] - Math.cos(y) * B.back], radius: B.r, height: B.h };
  }

  /** The tail's end in the world now (the Thread-Line ties on here). */
  tailTip(out = new THREE.Vector3()): THREE.Vector3 {
    this.walker.sync(1);
    return this.walker.model.bonePos(`tail7`, out);
  }

  /** P6-030 points on his body as last drawn: the HUD keeps off them in any pose, a hang included. */
  bodyPoints(): Vec3Tuple[] {
    const m = this.walker.model;
    const v = new THREE.Vector3();
    return (['head', 'neck1', 'hips', 'tail3', 'tail7'] as const).map((b) => r3(m.bonePos(b, v).toArray()));
  }

  /** P6-033 his body as last drawn, named, for the framing checks: head to tail tip, the top of his ears, the four paws. */
  drawnPoints(): Array<[string, Vec3Tuple]> {
    const m = this.walker.model;
    const v = new THREE.Vector3();
    // P6-063: neck1 and spine3 are the P2-023 neck and chest joints (the same points as before the chain grew).
    const out: Array<[string, Vec3Tuple]> = (['head', 'neck1', 'spine3', 'hips', 'tail3', 'tail7'] as const).map((b) => [b, r3(m.bonePos(b, v).toArray())]);
    const head = m.bonePos('head', v);
    out.push(['ears', r3([head.x, head.y + 0.09, head.z])]);
    for (const leg of ['LF', 'RF', 'LH', 'RH'] as const) out.push([leg, r3(this.walker.toeWorld(leg, v).toArray())]);
    return out;
  }

  /** P6-030 the tail's end as last drawn (`sync` ran this frame): the taut line ends here, on the mesh of the same frame. */
  tailDrawn(out = new THREE.Vector3()): THREE.Vector3 {
    return this.walker.model.bonePos(`tail7`, out);
  }

  /** The clip that drives the body now, or null when the walker's own gaits do. */
  private clipNow(): { clip: ShiroClip; t: number } | null {
    const t = this.actT;
    switch (this.act) {
      case 'swipe':
        return this.phase === 'tell' ? { clip: 'swipe_tell', t } : { clip: 'swipe', t: t - SHIRO_BOSS.swipe.tell };
      case 'slam':
      case 'stun':
        return { clip: 'slam', t };
      case 'pin':
        return { clip: 'pin', t };
      case 'shake':
        return { clip: 'shake', t };
      case 'slip':
        return { clip: 'slip', t };
      case 'hang_claws':
        return { clip: 'hang_claws', t };
      case 'hang_tail':
        return { clip: 'hang_tail', t };
      case 'pull_up':
        return { clip: 'pull_up', t };
      case 'climb_back':
        // The last move of the pull up: over the lip, onto his belly.
        return { clip: 'pull_up', t: SHIRO_BOSS.pullUp.time - SHIRO_BOSS.climbBack.time + t };
      case 'drop':
        return this.phase === 'strike' ? { clip: 'hang_tail', t: t + 1 } : { clip: 'slam', t: 1.2 + t };
      default:
        return null;
    }
  }

  private onPlan(plan: CatBodyPlan, dt: number): void {
    const c = this.clipNow();
    this.clipOut.arm = 0;
    this.clipOut.out = 0;
    this.clipOut.struggle = this.pin && this.pin.press !== null ? 1 : 0;
    if (c) clipPlan(this.G, c.clip, c.t, this.age, plan, this.clipOut);
    if (this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + (this.blendFor > 0 ? dt / this.blendFor : 1));
      if (this.blendT < 1) lerpPlan(plan, this.fromPlan, plan, smooth(this.blendT));
    }
    if (this.act === 'hang_tail' && this.actT < SHIRO_HANG_FLING.time) {
      // P6-067: the claws let go and he flings up off the lip as he twists: the paws and the head clear the lip (keyart_m49_save_shiro).
      const f = SHIRO_HANG_FLING.height * Math.sin((Math.PI * this.actT) / SHIRO_HANG_FLING.time);
      plan.pose.rootPos[1] += f;
      plan.legs.LF.ty += f;
      plan.legs.RF.ty += f;
      plan.legs.LH.ty += f;
      plan.legs.RH.ty += f;
    }
    // His bob sits lower than a kitten's tail: up off the roof in the sit.
    if (this.act === 'sit') {
      plan.pose.rot[catBoneIndex('tail0') * 3 + 1] = (plan.pose.rot[catBoneIndex('tail0') * 3 + 1] as number) + 0.3;
      // P6-067: the seated hind paw's pad dips under the roof at the sit's own heel angle.
      plan.legs.LH.ty += 0.007;
      plan.legs.RH.ty += 0.007;
    }
    copyPlan(this.lastPlan, plan);
    this.hasLast = true;
  }

  /** The feet this step, for the acts that drive them: follows the floor (never into a hang). */
  private floorAt(x: number, z: number, y: number): number {
    const g = this.ground(x, z, y + 0.3);
    if (g) this.floor = g.y;
    return g ? g.y : y;
  }

  /** One step along a straight line at `speed`, turning first. Returns the next feet and yaw. */
  private walkOn(to: Vec3Tuple, speed: number, dt: number): { pos: Vec3Tuple; yaw: number; there: boolean } {
    const p = this.walker.pos;
    const d = flat(p, to);
    const want = d > 0.02 ? yawTo(p, to) : this.walker.yaw;
    const turn = wrap(want - this.walker.yaw);
    const yaw = wrap(this.walker.yaw + clamp(turn, -SHIRO_BOSS.move.turnRate * dt, SHIRO_BOSS.move.turnRate * dt));
    const go = Math.abs(turn) > 1 ? 0 : Math.min(d, speed * dt);
    const x = p[0] + Math.sin(yaw) * go;
    const z = p[2] + Math.cos(yaw) * go;
    return { pos: [x, this.floorAt(x, z, p[1]), z], yaw, there: d < 0.03 };
  }

  step(dt: number): void {
    if (this.frozen) return;
    this.clock += dt;
    this.age += dt;
    this.actT += dt;
    const w = this.walker;
    const S = SHIRO_BOSS;
    let drive: { pos: Vec3Tuple; yaw: number; hold?: 'sit' } | null = null;
    switch (this.act) {
      case 'idle':
      case 'ambush':
        break;
      case 'hop':
        if (w.mover.mode !== 'air' && w.mover.mode !== 'land') {
          this.floor = w.pos[1];
          this.idle();
        }
        break;
      case 'stalk':
      case 'walk':
      case 'run': {
        const speed = this.act === 'stalk' ? S.move.stalk : this.act === 'run' ? S.move.run : S.move.walk;
        const g = this.goal;
        if (!g) break;
        const n = this.walkOn(g, speed, dt);
        drive = n;
        if (n.there) this.idle();
        break;
      }
      case 'pounce':
        this.stepPounce(dt);
        break;
      case 'swipe': {
        const P = this.path;
        drive = { pos: this.feet, yaw: w.yaw };
        if (P) {
          const turn = wrap(P.yaw - w.yaw);
          drive.yaw = wrap(w.yaw + clamp(turn, -S.move.turnRate * dt, S.move.turnRate * dt));
        }
        if (this.phase === 'tell' && this.actT >= S.swipe.tell + TELL_STEP) {
          this.phase = 'strike';
          this.emit('strike', { move: 'swipe' });
          this.sfx('sfx_cat_pounce', 0.2, 0.7);
        }
        if (this.phase === 'strike') {
          const u = (this.actT - S.swipe.tell) / S.swipe.strike;
          const y = drive.yaw;
          const f = this.feet;
          const step = (S.swipe.lunge / S.swipe.strike) * dt;
          const x = f[0] + Math.sin(y) * step;
          const z = f[2] + Math.cos(y) * step;
          drive.pos = [x, this.floorAt(x, z, f[1]), z];
          if (u >= 0.5 && !this.struck) {
            this.struck = true;
            if (this.inSwipe()) {
              this.pinNow();
              break;
            }
          }
          if (u >= 1) this.phase = 'recover';
        }
        if (this.phase === 'recover' && this.actT >= S.swipe.tell + S.swipe.strike + S.swipe.recover) {
          this.idle();
          drive = null;
        }
        break;
      }
      case 'slam':
      case 'stun': {
        const P = this.path;
        if (P) {
          const u = smooth(this.actT / S.slam.fall);
          const b = smooth(this.actT / 0.3);
          const x = P.from[0] + (P.to[0] - P.from[0]) * b;
          const z = P.from[2] + (P.to[2] - P.from[2]) * b;
          drive = { pos: [x, P.from[1] + (P.to[1] - P.from[1]) * u, z], yaw: P.yaw };
        }
        if (this.act === 'slam' && this.actT >= S.slam.reel) {
          this.act = 'stun';
          this.phase = 'hold';
          this.emit('stunned', { sec: S.slam.stun });
        }
        if (this.actT >= S.slam.stun - 1e-9) {
          this.emit('stun_end');
          this.idle();
          drive = null;
        }
        break;
      }
      case 'pin': {
        const P = this.pin;
        if (P) {
          P.t += dt;
          const down = this.env.struggle?.() === true;
          if (down && !P.wasDown && P.press === null) {
            P.press = P.t;
            this.emit('struggle', { t: Number(P.t.toFixed(3)) });
          }
          P.wasDown = down;
          this.env.pinHaru?.(true);
          if (pinOver(P.t, P.press)) {
            this.letGo();
            this.pinEnd = 0;
            this.phase = 'recover';
          }
        } else {
          this.pinEnd += dt;
          if (this.pinEnd >= S.pin.release) {
            this.idle();
            break;
          }
        }
        const tp = this.path;
        if (tp) {
          const t = wrap(tp.yaw - w.yaw);
          drive = { pos: this.feet, yaw: wrap(w.yaw + clamp(t, -S.move.turnRate * dt, S.move.turnRate * dt)) };
        }
        break;
      }
      case 'shake': {
        drive = { pos: this.feet, yaw: w.yaw };
        const prev = this.actT - dt;
        // Three bursts of spray as the twist runs.
        for (const b of [0.2, 0.42, 0.64]) {
          if (prev < b && this.actT >= b) {
            const p = this.feet;
            this.sprayAt = { at: [p[0], p[1] + 0.2, p[2]], t: 0, speed: 1.0, seed: b * 10 };
          }
        }
        if (this.actT >= S.shake.time) {
          this.idle();
          drive = null;
        }
        break;
      }
      case 'slip': {
        const P = this.path;
        if (P) {
          const k = clamp(this.actT / S.slip.time, 0, 1);
          // It starts slow on the wet lead and runs away from him.
          const u = k * k;
          const x = P.from[0] + (P.to[0] - P.from[0]) * u;
          const z = P.from[2] + (P.to[2] - P.from[2]) * u;
          drive = { pos: [x, P.from[1] + (P.to[1] - P.from[1]) * u, z], yaw: wrap(P.yaw0 + wrap(P.yaw - P.yaw0) * smooth(k / 0.3)) };
          if (k >= 1) {
            this.hangClaws(P.to, P.yaw);
            drive = { pos: [...P.to], yaw: P.yaw };
          }
        }
        break;
      }
      case 'hang_claws': {
        const P = this.path;
        if (P) drive = { pos: [...P.to], yaw: P.yaw };
        break;
      }
      case 'hang_tail': {
        const P = this.path;
        if (P) {
          const u = smooth(this.actT / S.hangTail.twist);
          // Off the wall first, so the body clears it as he twists.
          const off = smooth(this.actT / (S.hangTail.twist * 0.4));
          const x = P.from[0] + (P.to[0] - P.from[0]) * off;
          const z = P.from[2] + (P.to[2] - P.from[2]) * off;
          const k = clamp(this.actT / S.hangTail.twist, 0, 1);
          drive = { pos: [x, P.from[1] + (P.to[1] - P.from[1]) * u, z], yaw: wrap(P.yaw0 + Math.PI * smooth(k)) };
        }
        break;
      }
      case 'pull_up': {
        const P = this.path;
        if (P) {
          const U = S.pullUp;
          const t = this.actT;
          const top: Vec3Tuple = [P.from[0], P.to[1] + U.over, P.from[2]];
          const face = wrap(P.yaw);
          const fx = Math.sin(face);
          const fz = Math.cos(face);
          const end: Vec3Tuple = [P.to[0] + fx * U.in, P.to[1], P.to[2] + fz * U.in];
          const at = (a: Vec3Tuple, b: Vec3Tuple, k: number): Vec3Tuple => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
          const flipK = smooth((t - U.top) / U.flip);
          let pos: Vec3Tuple;
          if (t < U.top) pos = at(P.from, top, smooth(t / U.top));
          else if (t < U.top + U.flip + U.hold) pos = at(top, P.to, flipK);
          else pos = at(P.to, end, smooth((t - U.top - U.flip - U.hold) / (U.time - U.top - U.flip - U.hold)));
          drive = { pos, yaw: wrap(P.yaw0 + Math.PI * flipK) };
          if (t >= U.time) {
            this.act = 'ambush';
            this.phase = 'hold';
            this.path = null;
            this.emit('pulled_up');
            w.place(end, face);
            w.crouch(null, 0);
            drive = null;
          }
        }
        break;
      }
      case 'climb_back': {
        const P = this.path;
        if (P) {
          const fx = Math.sin(P.yaw);
          const fz = Math.cos(P.yaw);
          const end: Vec3Tuple = [P.to[0] + fx * S.pullUp.in, P.to[1], P.to[2] + fz * S.pullUp.in];
          const k = smooth(this.actT / S.climbBack.time);
          drive = { pos: [P.to[0] + (end[0] - P.to[0]) * k, P.to[1] + (end[1] - P.to[1]) * k, P.to[2] + (end[2] - P.to[2]) * k], yaw: P.yaw };
          if (this.actT >= S.climbBack.time) {
            this.act = 'ambush';
            this.phase = 'hold';
            this.path = null;
            this.emit('climbed_back');
            w.place(end, P.yaw);
            w.crouch(null, 0);
            drive = null;
          }
        }
        break;
      }
      case 'drop': {
        const P = this.path;
        if (P) {
          if (this.phase === 'strike') {
            const k = clamp(this.actT / S.drop.time, 0, 1);
            const u = k * k;
            drive = { pos: [P.from[0] + (P.to[0] - P.from[0]) * k, P.from[1] + (P.to[1] - P.from[1]) * u, P.from[2] + (P.to[2] - P.from[2]) * k], yaw: P.yaw };
            if (k >= 1) {
              this.phase = 'recover';
              this.actT = 0;
              this.floor = P.to[1];
              this.emit('landed', { at: r3(P.to) });
              this.sfx('sfx_cat_pounce', 0.1);
            }
          } else {
            drive = { pos: [...P.to], yaw: P.yaw };
            if (this.actT >= S.drop.land) {
              this.path = null;
              this.act = 'idle';
              this.phase = 'hold';
              w.place(P.to, P.yaw);
              w.halt();
              drive = null;
            }
          }
        }
        break;
      }
      case 'sit': {
        const P = this.path;
        const t = P ? wrap(P.yaw - w.yaw) : 0;
        drive = { pos: this.feet, yaw: wrap(w.yaw + clamp(t, -3 * dt, 3 * dt)), hold: 'sit' };
        break;
      }
      case 'walk_away': {
        const g = this.goal;
        if (this.actT >= S.bell.drop && !this.bellOff) this.dropBell();
        drive = { pos: this.feet, yaw: w.yaw };
        if (g && this.actT >= S.walkAway.wait) {
          const n = this.walkOn(g, S.move.walk, dt);
          drive = n;
          if (n.there) {
            this.emit('gone');
            this.goal = null;
          }
        }
        break;
      }
    }
    this.stepFx(dt);
    if (this.act === 'idle' || this.act === 'ambush' || this.act === 'pounce' || this.act === 'hop' || drive === null) w.step(dt);
    else w.drive(drive.pos, drive.yaw, dt, drive.hold ? { hold: drive.hold } : {});
  }

  private inSwipe(): boolean {
    const f = this.env.foe();
    if (!f || f.out) return false;
    const p = this.walker.pos;
    const S = SHIRO_BOSS.swipe;
    return flat(p, f.pos) <= S.reach && Math.abs(f.pos[1] - p[1]) < 0.3 && Math.abs(wrap(yawTo(p, f.pos) - this.walker.yaw)) <= S.half;
  }

  private stepPounce(_dt: number): void {
    const S = SHIRO_BOSS.pounce;
    const w = this.walker;
    if (this.phase === 'tell') {
      if (this.actT >= S.tell + TELL_STEP && this.landing) {
        this.phase = 'strike';
        const f = w.leap(this.landing);
        this.emit('leap', { to: r3(f.to), time: Number(f.time.toFixed(3)) });
        this.sfx('sfx_cat_pounce', 0.2);
      }
      return;
    }
    if (this.phase === 'strike') {
      const st = w.mover.state();
      if (this.into && st.mode === 'air' && st.progress >= S.hitAt) {
        const post = this.into;
        w.drive(this.feet, w.yaw, 0);
        // P6-031: only a rat that left the ring makes a slam of it: one still on it is under his paws (GAME.md: he dodges away at the last moment).
        const f = this.env.foe();
        const a = this.aim as Vec3Tuple;
        const dist = f ? flat(f.pos, a) : Infinity;
        if (f && !f.out && dist <= S.ring && Math.abs(f.pos[1] - a[1]) < 0.25) {
          this.emit('land', { at: r3(a), hit: true, dist: Number(dist.toFixed(3)) });
          this.aim = null;
          this.into = null;
          this.fx.setRing(null, 0, 0);
          const q = this.feet;
          q[1] = this.floor;
          w.drive(q, w.yaw, 0);
          if (this.pinNow()) return;
        }
        this.slam(post.id, yawTo(this.feet, [post.x, 0, post.z]));
        return;
      }
      if (st.mode !== 'air') {
        const f = this.env.foe();
        const a = this.aim as Vec3Tuple;
        const hit = !!f && !f.out && flat(f.pos, a) <= S.ring && Math.abs(f.pos[1] - a[1]) < 0.25;
        this.emit('land', { at: r3(a), hit, dist: f ? Number(flat(f.pos, a).toFixed(3)) : null });
        this.floor = w.pos[1];
        this.aim = null;
        this.fx.setRing(null, 0, 0);
        if (hit && this.pinNow()) return;
        this.actT = 0;
        this.phase = 'recover';
      }
      return;
    }
    if (this.actT >= S.recover && w.mover.mode !== 'land' && w.mover.mode !== 'air') this.idle();
  }

  private dropBell(): void {
    this.bellOff = true;
    const out = new THREE.Vector3();
    const b = this.walker.model.shape.bell;
    this.walker.sync(1);
    if (b) out.set(b.center[0], b.center[1], b.center[2]).applyMatrix4(this.walker.model.bone('neck1').matrixWorld.clone().multiply(this.bindInv('neck1')));
    else this.walker.model.bonePos('neck1', out);
    const f = this.feet;
    this.bellFall = { from: [out.x, out.y, out.z], to: [out.x + 0.02, f[1], out.z + 0.015], t: 0 };
    this.walker.model.setBellGone(true);
    this.emit('bell', { at: r3(this.bellFall.to) });
    this.sfx('sfx_shiro_bell_tick', 0.05);
  }

  /** A bone's bind matrix inverse: its rest head moved to the origin (cat space). */
  private bindInv(name: string): THREE.Matrix4 {
    const h = this.walker.model.look.rig.bones.find((b) => b.name === name)?.head ?? [0, 0, 0];
    return new THREE.Matrix4().makeTranslation(-h[0], -h[1], -h[2]);
  }

  private stepFx(dt: number): void {
    if (this.sprayAt) {
      this.sprayAt.t += dt;
      if (this.sprayAt.t >= 0.7) this.sprayAt = null;
    }
    if (this.bellFall) this.bellFall.t += dt;
    this.fx.stepGlint(dt);
  }

  /** P6-037: a cutscene's staging. The head's look (`walker.look`, null his own), the bell's glint or its taking away, drawn or not. */
  stageLook(head: { yaw: number; pitch: number } | null): void {
    this.walker.look = head;
  }

  stageGlint(on: boolean): void {
    this.fx.setGlint(on);
  }

  /** The bell picked up off the floor (he keeps his collar without it). */
  stageBellTaken(): void {
    this.bellFall = null;
    this.fx.setBell(null);
    this.fx.setGlint(false);
  }

  setDrawn(on: boolean): void {
    this.walker.object.visible = on;
  }

  /** Debug (the perf check): every effect drawn at once, whatever he is doing. */
  fxAll(on: boolean): void {
    this.fxHeld = on;
    if (!on) return;
    const p = this.feet;
    // The swipe's arc is left out: it shares the ring's draw budget, a move shows one or the other.
    this.fx.setRing([p[0] + 0.8, p[1], p[2]], SHIRO_BOSS.pounce.ring, 1);
    this.fx.setSpray([p[0], p[1] + 0.2, p[2]], 0.2, 1, 1);
    this.fx.setBell([p[0], p[1], p[2] + 0.5]);
  }

  sync(alpha: number): void {
    this.walker.sync(alpha);
    if (this.fxHeld) return;
    const S = SHIRO_BOSS;
    // The ring tightens onto the spot over the tell and stays through the leap.
    if (this.act === 'pounce' && this.aim && this.phase !== 'recover') {
      const p = this.phase === 'tell' ? clamp(this.actT / S.pounce.tell, 0, 1) : 1;
      const pulseK = this.phase === 'tell' ? 0.8 + 0.2 * Math.sin(this.actT * 22) : 1;
      this.fx.setRing(this.aim, S.pounce.ring * (1.5 - 0.5 * smooth(p)), (0.35 + 0.65 * smooth(p / 0.5)) * pulseK);
    } else this.fx.setRing(null, 0, 0);
    // P6-031: the swipe's arc fills out from his feet over the tell, so it reads from the front too, and stays through the strike.
    if (this.act === 'swipe' && this.phase !== 'recover' && this.path) {
      const k = this.phase === 'tell' ? clamp(this.actT / S.swipe.tell, 0, 1) : 1;
      const pulseK = this.phase === 'tell' ? 0.8 + 0.2 * Math.sin(this.actT * 22) : 1;
      this.fx.setArc(this.feet, this.path.yaw, (S.swipe.reach + S.swipe.lunge) * (0.55 + 0.45 * smooth(k)), (0.4 + 0.6 * smooth(k / 0.5)) * pulseK);
    } else this.fx.setArc(null, 0, 0, 0);
    this.setSwipePaw();
    const sp = this.sprayAt;
    if (sp) this.fx.setSpray(sp.at, sp.t, sp.speed, sp.seed, { ...(sp.yaw !== undefined ? { yaw: sp.yaw } : {}), ...(sp.wide !== undefined ? { wide: sp.wide } : {}) });
    else this.fx.setSpray(null, 0, 0, 0);
    const b = this.bellFall;
    if (b) {
      const u = clamp(b.t / S.bell.fall, 0, 1);
      this.fx.setBell([b.from[0] + (b.to[0] - b.from[0]) * u, b.from[1] + (b.to[1] - b.from[1]) * u * u, b.from[2] + (b.to[2] - b.from[2]) * u], 0.7);
    } else if (!this.bellOff) this.fx.setBell(null);
  }

  /** P6-031 the raised paw thickens with the tell, a shape that reads from the front at the play camera. */
  private setSwipePaw(): void {
    const S = SHIRO_BOSS.swipe;
    let k = 0;
    if (this.act === 'swipe' && this.phase === 'tell') k = smooth(this.actT / 0.24);
    else if (this.act === 'swipe' && this.phase === 'strike') k = 1 - smooth((this.actT - S.tell) / S.strike);
    if (k === this.pawK) return;
    this.pawK = k;
    const m = this.walker.model;
    m.bone('elbowR').scale.setScalar(1 + S.pawArm * k);
    m.bone('wristR').scale.setScalar(1 + S.pawHand * k);
  }

  /** Staging: from `at` facing `yaw`, runs `begin` then `sec` of fixed steps and holds that pose (a frame of a sequence, exact and repeatable). */
  stage(at: Vec3Tuple, yaw: number, begin: () => void, sec: number): void {
    this.reset(at, yaw, this.will.ticks);
    this.age = 0;
    this.clock = 0;
    begin();
    const steps = Math.round(sec * 60);
    for (let i = 0; i < steps; i++) this.step(1 / 60);
    this.frozen = true;
    this.walker.frozen = true;
    this.sync(1);
  }

  /** Back to the loop after a held frame. */
  thaw(): void {
    this.frozen = false;
    this.walker.frozen = false;
  }

  info(): ShiroInfo {
    const P = this.pin;
    return {
      id: this.id,
      pos: r3(this.walker.pos),
      yaw: Number(this.walker.yaw.toFixed(3)),
      act: this.act,
      phase: this.phase,
      t: Number(this.actT.toFixed(3)),
      mode: this.walker.mover.mode,
      will: { ticks: this.will.ticks, max: willMax(this.will), bars: this.will.bars, segments: willSegments(this.will), perBar: this.will.perBar },
      stunned: this.stunned(),
      fight: this.fightOn,
      fx: { ...this.fx.shown },
      aim: this.aim ? r3(this.aim) : null,
      pin: P ? { t: Number(P.t.toFixed(3)), press: P.press, at: r3(P.at) } : null,
      bellOff: this.bellOff,
      slams: this.slams,
      pins: this.pins,
      frozen: this.frozen,
      log: [...this.log],
    };
  }

  /**
   * The posed mesh (CPU skinned): the lowest vertex over the floor in `box` (x0, z0, x1, z1 at height `floor`): under 0 is through the floor. Every
   * paw's toe; the bell's world centre. Debug (the frame checks).
   */
  probe(box: readonly [number, number, number, number] | null = null, floor = 0): Record<string, unknown> {
    const w = this.walker;
    w.sync(1);
    const mesh = w.model.mesh;
    w.object.updateMatrixWorld(true);
    mesh.skeleton.update();
    const P = mesh.geometry.getAttribute('position');
    const v = new THREE.Vector3();
    let low = Infinity;
    let lowAt: Vec3Tuple = [0, 0, 0];
    const b = box ?? [-1e6, -1e6, 1e6, 1e6];
    for (let i = 0; i < P.count; i++) {
      mesh.getVertexPosition(i, v);
      v.applyMatrix4(mesh.matrixWorld);
      if (v.x >= b[0] && v.x <= b[2] && v.z >= b[1] && v.z <= b[3] && v.y < low) { low = v.y; lowAt = r3(v.toArray()); }
    }
    const toes: Record<string, number[]> = {};
    for (const leg of ['LF', 'RF', 'LH', 'RH'] as const) toes[leg] = r3(w.toeWorld(leg).toArray());
    const tail = this.tailTip();
    return { low: Number((low - floor).toFixed(4)), lowAt, toes, tail: r3(tail.toArray()), head: r3(w.model.bonePos('head').toArray()) };
  }

  dispose(): void {
    this.letGo();
    this.fx.dispose();
    this.walker.dispose();
  }
}
