import * as THREE from 'three';
import type { SfxId } from '../../assets/ids.generated';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { FightBody, FightHit, FightTarget } from '../../systems/fight';
import type { DamageResult } from '../../systems/health';
import { makeRatGround } from '../player/ratGround';
import { makeTailCollide } from '../player/tailCollide';
import { COSMETIC_MAKERS, RatAnimator, RatModel, type RatMotion } from '../rat';
import type { FacePreset } from '../rat/face/presets';
import type { GroundFn } from '../rat/feet';
import { SkinnedOccluder, type ActorOccluder } from '../../render/actorOccluders';
import { probePose } from '../rat/clips/probe';
import { idleCadenceDebug, vnoise } from '../rat/idleMotion';
import { applyDamage, barsLeft, maxTicks, newGonzoHealth, reactionFor, setTicks, ticksFor, type GonzoHealth, type GonzoReaction } from './gonzoHealth';
import { chargeTouches, haruPoints, inBiteCone, junkArc, knockFor, moveLength, phaseAt, slamRingRadius, strikeAt } from './gonzoMoves';
import { GonzoFx } from './gonzoFx';
import { GONZO, GONZO_RIM, type GonzoAct, type GonzoMove, type GonzoPhase } from './tuning';

/** Haru as Gonzo sees him (the runtime's player snapshot). */
export interface GonzoFoe {
  pos: Vec3Tuple;
  yaw: number;
  grounded: boolean;
  out: boolean;
}

export interface GonzoEnv {
  bus: EventBus<GameEvents>;
  physics: PhysicsWorld;
  scene: THREE.Object3D;
  foe(): GonzoFoe | null;
  /** The damage API (`RegionRuntime.damagePlayer`): pips off Haru, or a dodge's invulnerable window. */
  damage(n: number, source: string): DamageResult | null;
  /** P5-012: Haru's bottle-cap shield judges a blockable strike first (the bite, the junk). */
  guard?(kind: 'bite' | 'lunge', from: Vec3Tuple, by: string): 'none' | 'block' | 'perfect';
  /** P5-027: his speed factor with the feet here (the arena's flood: x0.6 wading, x0.5 in the current). Default 1. */
  speedMul?(feet: Vec3Tuple): number;
  /** P7-147: the height his floor marks lie at over a point (the arena's drawn water, `BossArena.markY`). Default the point's own. */
  markY?(at: Vec3Tuple): number;
}

export interface GonzoSpec {
  id?: string;
  at: Vec3Tuple;
  yaw: number;
  /** The boss fight is on: the bar shows and he fights Haru within `GONZO.engageRange` (the soft lock, the strip). */
  fight?: boolean;
}

/** A move's options: where the charge runs (a yaw; default at Haru), where the junk goes (default Haru's feet). */
export interface GonzoMoveOpts {
  yaw?: number;
  to?: Vec3Tuple;
}

export interface GonzoInfo {
  id: string;
  pos: Vec3Tuple;
  yaw: number;
  act: GonzoAct;
  phase: GonzoPhase;
  t: number;
  move: GonzoMove | null;
  health: { ticks: number; max: number; bars: number; barsLeft: number; perBar: number; wallStuns: number };
  stunned: boolean;
  parried: boolean;
  alive: boolean;
  fight: boolean;
  face: string;
  /** P7-147: his drawn scale (the rat rig's `gonzo` variant). */
  scale: number;
  flash: { kind: string; k: number };
  fx: GonzoFx['shown'];
  charge: { yaw: number; len: number; ran: number; wall: boolean } | null;
  junk: { t: number; to: Vec3Tuple } | null;
  hits: number;
  struck: number;
  log: Array<{ t: number; kind: string; data?: unknown }>;
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (a: Vec3Tuple, b: Vec3Tuple): number => Math.atan2(b[0] - a[0], b[2] - a[2]);
const r3 = (v: readonly number[]): Vec3Tuple => [Number((v[0] ?? 0).toFixed(3)), Number((v[1] ?? 0).toFixed(3)), Number((v[2] ?? 0).toFixed(3))];

/** The clip each act or move plays (override clips; the bite's snap and the flinch are additive on top). */
const MOVE_CLIP: Record<GonzoMove, string> = { charge: 'gonzo_scrape', slam: 'gonzo_slam', roar: 'gonzo_roar', throw: 'gonzo_throw', bite: 'rear_back' };
/**
 * P7-141: the driven additive loops that carry a face past the eyes and brows (the jaw and the head: a growl with the teeth
 * bared, a head back laugh with the jaw pumping, a wince with the head turned away and the jaw clamped). Only while he stands,
 * walks or reels: a move's own clip poses the head and jaw.
 */
const FACE_CLIP: Partial<Record<FacePreset, string>> = { snarl: 'gonzo_face_snarl', laugh: 'gonzo_face_laugh', pain: 'gonzo_face_pain' };
/** The face loops' common length (s): each clip in library.ts loops on it. */
const FACE_CLIP_LOOP = 1.2;
const OVERRIDES = ['gonzo_scrape', 'gonzo_charge_head', 'gonzo_slam', 'gonzo_roar', 'gonzo_throw', 'rear_back', 'stagger', 'gonzo_stun', 'gonzo_stun_stir', 'gonzo_fall'];

/**
 * P5-025 Gonzo as a real actor (GAME.md "Chapter 4 systems", Boss: Gonzo): the `gonzo` rat (scale 1.55, gold tooth, the
 * pull-tab chain) on the shared rig, his moves (`GONZO_MOVES`: the charge, the slam, the roar, the junk throw, the bite)
 * with their telegraphs and world effects, health in 3 bars (`gonzoHealth.ts`), hit reactions by state (flinch, stagger,
 * the wall stun's slump, the fall), a fight target for Haru's bite and lunge, and his strikes on Haru through the damage
 * API (1 pip each; the shield judges the bite and the junk). No brain: the boss brain (a later task) or staging starts the
 * moves (`startMove`). Stepped on the sim clock (clips too: `clipClock = 'step'`), drawn per frame (`sync`).
 */
export class GonzoActor implements FightTarget {
  readonly kind = 'rat' as const;
  readonly id: string;
  readonly model: RatModel;
  readonly anim: RatAnimator;
  readonly object = new THREE.Group();
  readonly fx: GonzoFx;
  readonly health: GonzoHealth = newGonzoHealth();
  fightOn: boolean;
  private readonly ground: GroundFn;
  private pos: Vec3Tuple;
  private prev: Vec3Tuple;
  private yaw: number;
  private prevYaw: number;
  private speed = 0;
  private turn = 0;
  private act: GonzoAct = 'idle';
  private actT = 0;
  private actLen = Infinity;
  private move: GonzoMove | null = null;
  private phase: GonzoPhase = 'hold';
  private clock = 0;
  private walkTo: Vec3Tuple | null = null;
  /** The charge under way: its heading, the line's length, the distance run, whether it met a wall, Haru struck. */
  private charge: { yaw: number; len: number; ran: number; wall: boolean; struck: boolean; skid: number } | null = null;
  private slamAt: Vec3Tuple | null = null;
  private slamStruck = false;
  private biteStruck = false;
  private throwTo: Vec3Tuple | null = null;
  private junk: { t: number; from: Vec3Tuple; to: Vec3Tuple } | null = null;
  /** The right paw's last drawn point (world): the junk sits in it and leaves from it. */
  private readonly pawAt = new THREE.Vector3();
  private parried = false;
  /** m/s of the bounce back off a wall (decays to 0 in 0.25 s). */
  private recoil = 0;
  private hitAgo = Infinity;
  private hitHeavy = false;
  private painT = 0;
  private laughT = 0;
  private faceForced: FacePreset | null = null;
  private faceShown = '';
  private flashShown = { kind: 'none', k: 0 };
  private hits = 0;
  private struck = 0;
  private settle = true;
  private breatheW = 0;
  /** P7-141: the face clips' weights (`FACE_CLIP`: the jaw and head of a snarl, a laugh, pain), eased toward the face shown. */
  private readonly faceW: Record<string, number> = {};
  private faceClipT = 0;
  /** P7-293: the breath loop's own clock (s), run at a wandering rate. */
  private breathT = 0;
  private looking = false;
  private readonly lookAt = new THREE.Vector3();
  private occ: ActorOccluder | null = null;
  private readonly log: Array<{ t: number; kind: string; data?: unknown }> = [];
  /** P5-027: carried by the arena's current (his reaction holds until he hits the wall). */
  private carried = false;
  /** P5-028: a hit on a wall (the charge's stun, the current's slam): a splash and dust ring at his front for 0.45 s. */
  private impact: { at: Vec3Tuple; t: number; r: number } | null = null;

  constructor(
    spec: GonzoSpec,
    private readonly env: GonzoEnv,
  ) {
    this.id = spec.id ?? 'gonzo';
    this.fightOn = spec.fight === true;
    this.model = new RatModel('gonzo');
    this.model.setCosmetic('neck', COSMETIC_MAKERS.silverChain());
    this.model.setRim(...GONZO_RIM);
    this.anim = new RatAnimator(this.model, 41);
    this.anim.clipClock = 'step';
    this.model.tailCollide = makeTailCollide(env.physics);
    this.ground = makeRatGround(env.physics, 0.35);
    this.anim.setGround(this.ground);
    const g = this.ground(spec.at[0], spec.at[2], spec.at[1] + 0.2);
    this.pos = [spec.at[0], g ? g.y : spec.at[1], spec.at[2]];
    this.prev = [...this.pos];
    this.yaw = spec.yaw;
    this.prevYaw = spec.yaw;
    this.object.name = `boss_${this.id}`;
    this.object.userData['speaker'] = 'gonzo';
    this.object.rotation.order = 'YXZ';
    this.object.add(this.model.object);
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    this.object.position.set(...this.pos);
    this.object.rotation.set(0, this.yaw, 0);
    env.scene.add(this.object);
    this.fx = new GonzoFx(env.scene, env.markY ? (p) => env.markY?.(p) ?? p[1] : null);
  }

  /** Meshes a program warm up compiles on their own (the hidden effects). */
  get warmParts(): readonly THREE.Mesh[] {
    return this.fx.parts;
  }

  get feet(): Vec3Tuple {
    return [...this.pos];
  }

  get heading(): number {
    return this.yaw;
  }

  /** P5-029: the move under way, its phase and the charge's line (the boss camera's danger and look ahead). */
  get moveNow(): { act: GonzoAct; move: GonzoMove | null; phase: GonzoPhase; charge: { yaw: number; len: number; ran: number } | null } {
    const c = this.charge;
    return { act: this.act, move: this.move, phase: this.phase, charge: c ? { yaw: c.yaw, len: c.len, ran: c.ran } : null };
  }

  get currentAct(): GonzoAct {
    return this.act;
  }

  // ---- FightTarget

  body(): FightBody {
    const a = GONZO.body.ahead;
    return { id: this.id, pos: [this.pos[0] + Math.sin(this.yaw) * a, this.pos[1], this.pos[2] + Math.cos(this.yaw) * a], radius: GONZO.body.radius, height: GONZO.body.height };
  }

  alive(): boolean {
    return this.act !== 'fall' && this.health.ticks > 0;
  }

  /** Stunned (the finisher window): a wall stun's slump, or reeling from a perfect block. */
  stunned(): boolean {
    return this.alive() && (this.act === 'stun' || (this.act === 'stagger' && this.parried));
  }

  engaged(): boolean {
    if (!this.alive() || !this.fightOn) return false;
    const f = this.env.foe();
    return !!f && flat(f.pos, this.pos) <= GONZO.engageRange;
  }

  /** Gonzo is never taken down (GAME.md: "Gonzo ... cannot be taken down"). */
  takedown(): null {
    return null;
  }

  takeHit(h: FightHit): boolean {
    if (!this.alive()) return false;
    const stunned = this.stunned();
    const n = ticksFor(h.kind, stunned);
    const out = applyDamage(this.health, n);
    const reaction: GonzoReaction = reactionFor(this.act, this.phase, h.kind, stunned);
    this.hits++;
    this.hitAgo = 0;
    this.hitHeavy = h.kind === 'lunge' || stunned;
    this.painT = GONZO.painFor;
    this.laughT = 0;
    if (reaction === 'flinch') this.anim.clips.play('flinch');
    else if (reaction === 'jolt') this.anim.clips.play('flinch', { gain: 0.5 });
    else if (reaction === 'stagger') this.setAct('stagger', GONZO.react.stagger);
    this.env.bus.emit('gonzo:hit', { id: this.id, kind: h.kind, ticks: out.applied, left: this.health.ticks, max: maxTicks(this.health), bars: barsLeft(this.health), reaction, stunned, gated: out.gated });
    this.note('hit', { kind: h.kind, ticks: out.applied, reaction, stunned, left: this.health.ticks });
    if (out.beaten) {
      this.setAct('fall', Infinity);
      this.env.bus.emit('gonzo:bar', { id: this.id, bar: out.broke ?? this.health.bars - 1, left: 0 });
      this.env.bus.emit('fight:feel', { kind: 'slowmo', sec: GONZO.feel.beaten.sec, k: GONZO.feel.beaten.k, why: 'gonzo_beaten' });
      this.sfx('sfx_rat_body_slump', 1);
    } else if (out.broke !== null) {
      this.env.bus.emit('gonzo:bar', { id: this.id, bar: out.broke, left: barsLeft(this.health) });
      this.env.bus.emit('fight:feel', { kind: 'slowmo', sec: GONZO.feel.bar.sec, k: GONZO.feel.bar.k, why: 'gonzo_bar' });
    }
    return true;
  }

  // ---- Moves

  /** Starts a move now (a brain's pick or staging). Refused while beaten, stunned or reeling. */
  startMove(move: GonzoMove, o: GonzoMoveOpts = {}): boolean {
    if (!this.alive() || this.act === 'stun' || this.act === 'stagger') return false;
    const f = this.env.foe();
    this.clearMove();
    this.move = move;
    if (move === 'charge') {
      const yaw = o.yaw ?? (f ? yawTo(this.pos, f.pos) : this.yaw);
      this.yaw = yaw;
      this.prevYaw = yaw;
      this.charge = { yaw, len: this.lineLength(yaw), ran: 0, wall: false, struck: false, skid: 0 };
      this.setAct('charge', Infinity);
      this.sfx('sfx_gonzo_charge_scrape', 0.9);
    } else {
      if (f && move !== 'roar') {
        this.yaw = move === 'throw' && o.to ? yawTo(this.pos, o.to) : yawTo(this.pos, f.pos);
        this.prevYaw = this.yaw;
      }
      if (move === 'throw') this.throwTo = o.to ? [...o.to] : f ? [...f.pos] : [this.pos[0] + Math.sin(this.yaw) * 1.5, this.pos[1], this.pos[2] + Math.cos(this.yaw) * 1.5];
      this.setAct(move, moveLength(move));
      if (move === 'bite') this.sfx('sfx_dobu_growl_crouch', 1);
    }
    return true;
  }

  /** Walks to `to` at `GONZO.move.walk` (staging; the brain's repositioning). */
  walk(to: Vec3Tuple): void {
    if (!this.alive()) return;
    this.clearMove();
    this.walkTo = [...to];
    this.setAct('walk', Infinity);
  }

  /** Back to standing idle (cuts a move or a reaction; never gets up from the fall). */
  idle(): void {
    if (!this.alive()) return;
    this.clearMove();
    this.setAct('idle', Infinity);
  }

  /** Staging: health to `ticks` left (the boss bar at full, 2 bars, 1 bar) and the wall stuns met; null keeps one. */
  setHealth(ticks: number | null, wallStuns: number | null = null): void {
    if (ticks !== null) setTicks(this.health, ticks);
    if (wallStuns !== null) this.health.wallStuns = Math.max(0, Math.round(wallStuns));
    if (this.health.ticks > 0 && this.act === 'fall') this.setAct('idle', Infinity);
  }

  /** Staging and reactions: a stun (a wall), a stagger (`parried` the perfect block's 2.0 s one) or the fall. */
  react(kind: 'stun' | 'stagger' | 'fall', o: { sec?: number; parried?: boolean } = {}): void {
    this.clearMove();
    if (kind === 'stun') this.setAct('stun', o.sec ?? GONZO.charge.stun);
    else if (kind === 'stagger') this.setAct('stagger', o.sec ?? (o.parried ? GONZO.bite.parryStagger : GONZO.react.stagger), o.parried === true);
    else {
      setTicks(this.health, 0);
      this.setAct('fall', Infinity);
    }
  }

  /** A face forced on (debug stills: snarl, laugh, pain; the head looks ahead meanwhile), null gives the face back to his state. */
  forceFace(p: FacePreset | null): void {
    this.faceForced = p;
  }

  /**
   * P5-034 (CH4_end): down and beaten for a cutscene: the fall's lie on his right side (settled at once when he was not down
   * yet), `laugh` the stir loop over the lie (the head lifts and shakes: a wet laugh) with the laugh face, `face` a forced
   * face, `rim` a rim light strength (times his lantern rim; 1 his own). Never his fight: the brain is stopped first.
   */
  stageDown(o: { laugh?: boolean; face?: FacePreset | null; rim?: number }): void {
    this.fightOn = false;
    if (this.act !== 'fall') {
      this.react('fall');
      // The fall's 1.4 s run on the clip clock now, so the first frame drawn is the lie.
      for (let i = 0; i < 100; i++) this.anim.stepClips(1 / 60);
      this.settle = true;
    }
    this.impact = null;
    this.carried = false;
    if (o.laugh === true) this.anim.clips.play('gonzo_stun_stir');
    else if (o.laugh === false && this.anim.clips.isPlaying('gonzo_stun_stir')) {
      // The stir took the override from the fall: the lie comes back held at its end (a cut: the next shot starts on it).
      this.anim.clips.stop('gonzo_stun_stir');
      this.anim.clips.play('gonzo_fall');
      for (let i = 0; i < 100; i++) this.anim.stepClips(1 / 60);
      this.settle = true;
    }
    if (o.face !== undefined) this.faceForced = o.face;
    if (o.rim !== undefined) {
      const k = Math.max(0, Math.min(4, o.rim));
      this.model.setRim(GONZO_RIM[0] * k, GONZO_RIM[1] * k, GONZO_RIM[2] * k);
    }
  }

  /** P3-033 style: places him (staging), on the floor under `at`. */
  place(at: Vec3Tuple, yaw: number): void {
    const g = this.ground(at[0], at[2], at[1] + 0.2);
    this.pos = [at[0], g ? g.y : at[1], at[2]];
    this.prev = [...this.pos];
    this.yaw = yaw;
    this.prevYaw = yaw;
    this.object.position.set(...this.pos);
    this.object.rotation.set(0, yaw, 0);
    this.object.updateMatrixWorld(true);
    this.anim.snap();
    this.settle = true;
  }

  /** P5-027: the flood's slow on his walk and his charge (1 dry). */
  private waterMul(): number {
    const k = this.env.speedMul?.(this.pos) ?? 1;
    return Number.isFinite(k) ? Math.max(0.05, Math.min(1, k)) : 1;
  }

  /** P5-027 (`BossBody`): carried by the current, his reaction (the stagger) holds until `carry(false)`. */
  carry(on: boolean): void {
    if (this.carried === on) return;
    this.carried = on;
    this.note('carry', { on });
  }

  get isCarried(): boolean {
    return this.carried;
  }

  /**
   * P5-027 (`BossBody`): moved by (dx, dz) along the floor, his heading kept (the current tumbles him sideways). A wall within his
   * body's radius plus the move stops him against it (`wall`); no floor there (a drop, a step up) is `blocked`.
   */
  shove(dx: number, dz: number): 'moved' | 'wall' | 'blocked' {
    const d = Math.hypot(dx, dz);
    if (d < 1e-9) return 'moved';
    const dir = { x: dx / d, y: 0, z: dz / d };
    const b = this.body().pos;
    const reach = GONZO.body.radius + 0.02;
    const hit = this.env.physics.raycastWorld({ x: b[0], y: this.pos[1] + 0.07, z: b[2] }, dir, reach + d, true);
    let step = d;
    let wall = false;
    if (hit && hit.toi <= reach + d) {
      step = Math.max(0, hit.toi - reach);
      wall = true;
    }
    const x = this.pos[0] + dir.x * step;
    const z = this.pos[2] + dir.z * step;
    const g = this.ground(x, z, this.pos[1] + 0.12);
    if (!g || Math.abs(g.y - this.pos[1]) > 0.1) return 'blocked';
    this.pos = [x, g.y, z];
    return wall ? 'wall' : 'moved';
  }

  /** P5-027 (`BossBody`): knocked out (the current slammed him into the wall): the fall, beaten. */
  knockOut(at?: Vec3Tuple): void {
    this.carried = false;
    this.react('fall');
    this.setImpact(0.6, at);
  }

  /** The wall hit's ring at `at` (default his body's front: the side that met the wall), `r` m out. */
  private setImpact(r: number, at?: Vec3Tuple): void {
    const b = this.body().pos;
    this.impact = { at: at ? [at[0], this.pos[1], at[2]] : [b[0] + Math.sin(this.yaw) * 0.1, this.pos[1], b[2] + Math.cos(this.yaw) * 0.1], t: 0, r };
  }

  private clearMove(): void {
    this.move = null;
    this.charge = null;
    this.slamAt = null;
    this.slamStruck = false;
    this.biteStruck = false;
    this.throwTo = null;
    this.walkTo = null;
    this.speed = 0;
  }

  private setAct(act: GonzoAct, len: number, parried = false): void {
    const from = this.act;
    if (act === 'stagger' || act === 'stun' || act === 'fall') this.clearMove();
    this.act = act;
    this.actT = 0;
    this.actLen = len;
    this.parried = act === 'stagger' && parried;
    this.phase = this.move ? phaseAt(this.move, 0) : 'hold';
    // The clips: every override of the last act out, this act's in.
    const want = this.move ? MOVE_CLIP[this.move] : act === 'stagger' ? 'stagger' : act === 'stun' ? 'gonzo_stun' : act === 'fall' ? 'gonzo_fall' : null;
    for (const c of OVERRIDES) if (c !== want && this.anim.clips.isPlaying(c)) this.anim.clips.stop(c);
    if (want) this.anim.clips.play(want);
    if (act === 'stun' || act === 'fall' || act === 'stagger') this.fx.hideAll();
    this.env.bus.emit('gonzo:act', { id: this.id, from, act, phase: this.phase, move: this.move });
    this.note('act', { from, act, len: Number.isFinite(len) ? len : null });
  }

  /**
   * P5-028: whether a walk of `dist` m along `yaw` is open from where he stands (a floor he can step on, no wall or prop in the
   * way of his body): the brain backs out of a stuck walk along an open way.
   */
  canStep(yaw: number, dist: number): boolean {
    const dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    const hit = this.env.physics.raycastWorld({ x: this.pos[0], y: this.pos[1] + 0.07, z: this.pos[2] }, dir, dist + GONZO.body.radius + 0.05, true);
    if (hit) return false;
    for (const k of [0.5, 1]) {
      const g = this.ground(this.pos[0] + dir.x * dist * k, this.pos[2] + dir.z * dist * k, this.pos[1] + 0.12);
      if (!g || g.y - this.pos[1] > 0.1 || this.pos[1] - g.y > GONZO.move.stepDown) return false;
    }
    return true;
  }

  /** P5-028: the charge line's length along `yaw` from where he stands (the brain charges only at a wall in reach). */
  chargeLength(yaw: number): number {
    return this.lineLength(yaw);
  }

  /** P5-115: the charge line's length along `yaw` if he stood at `at` (the brain looks for a spot with a wall in reach). */
  chargeLengthFrom(at: Vec3Tuple, yaw: number): number {
    return this.lineLength(yaw, at);
  }

  /** The charge line's length: his nose to the first wall along `yaw`, at most `maxDist` m. */
  private lineLength(yaw: number, at: Vec3Tuple = this.pos): number {
    const dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    const o = { x: at[0] + dir.x * GONZO.nose, y: at[1] + 0.07, z: at[2] + dir.z * GONZO.nose };
    const hit = this.env.physics.raycastWorld(o, dir, GONZO.charge.maxDist, true);
    return hit ? hit.toi : GONZO.charge.maxDist;
  }

  // ---- Sim

  step(dt: number): void {
    if (dt <= 0) return;
    this.clock += dt;
    this.hitAgo += dt;
    this.painT = Math.max(0, this.painT - dt);
    this.laughT = Math.max(0, this.laughT - dt);
    this.prev = [...this.pos];
    this.prevYaw = this.yaw;
    this.turn = 0;
    this.actT += dt;
    if (this.move) {
      const ph = this.move === 'charge' ? this.chargePhase() : phaseAt(this.move, this.actT);
      if (ph !== this.phase) {
        this.phase = ph;
        this.env.bus.emit('gonzo:act', { id: this.id, from: this.act, act: this.act, phase: ph, move: this.move });
        this.note('phase', { move: this.move, phase: ph });
      }
    }
    switch (this.act) {
      case 'walk':
        this.stepWalk(dt);
        break;
      case 'charge':
        this.stepCharge(dt);
        break;
      case 'slam':
        this.stepSlam();
        break;
      case 'roar':
        if (this.actT - dt < GONZO.roar.tell && this.actT >= GONZO.roar.tell) {
          this.sfx('sfx_gonzo_roar', 1);
          this.env.bus.emit('gonzo:roar', { id: this.id, pos: [...this.pos] });
        }
        break;
      case 'throw':
        this.stepThrow(dt);
        break;
      case 'bite':
        this.stepBite(dt);
        break;
      case 'stun':
        // The last 0.6 s: he stirs (the head shakes, the paws paddle) on top of the lie, then gets up.
        if (this.actT >= this.actLen - 0.6 && this.actT - dt < this.actLen - 0.6) this.anim.clips.play('gonzo_stun_stir');
        break;
      default:
        break;
    }
    this.stepJunk(dt);
    if (this.impact) {
      this.impact.t += dt;
      if (this.impact.t > 0.45) this.impact = null;
    }
    // The bounce off a wall: a short slide back from it while he goes down.
    if (this.recoil > 0) {
      this.advance(-this.recoil * dt);
      this.recoil = Math.max(0, this.recoil - (GONZO.charge.recoil / 0.25) * dt);
    }
    if (this.act !== 'fall' && this.actT >= this.actLen && !this.carried) this.endAct();
    this.anim.stepClips(dt);
  }

  private chargePhase(): GonzoPhase {
    const c = this.charge;
    if (!c) return 'recover';
    if (this.actT < GONZO.charge.tell) return 'tell';
    return c.skid > 0 ? 'recover' : 'strike';
  }

  private endAct(): void {
    this.clearMove();
    this.parried = false;
    this.setAct('idle', Infinity);
  }

  private stepWalk(dt: number): void {
    const to = this.walkTo;
    if (!to) return this.endAct();
    const d = flat(this.pos, to);
    if (d < 0.04) {
      this.speed = 0;
      return this.endAct();
    }
    const want = yawTo(this.pos, to);
    const dy = wrap(want - this.yaw);
    const maxTurn = GONZO.move.turnRate * dt;
    const step = Math.max(-maxTurn, Math.min(maxTurn, dy));
    this.yaw = wrap(this.yaw + step);
    this.turn = step / dt;
    this.speed = Math.abs(dy) > 0.9 ? 0.15 : Math.min(GONZO.move.walk * this.waterMul(), d / dt);
    this.advance(this.speed * dt);
  }

  /**
   * Moves the feet `dist` m along the heading, onto the floor there; false when there is no floor (a drop or a wall). P5-028: he
   * steps up at most 0.1 m and down at most `GONZO.move.stepDown` (off a ramp's side, never off the walkway).
   */
  private advance(dist: number): boolean {
    const x = this.pos[0] + Math.sin(this.yaw) * dist;
    const z = this.pos[2] + Math.cos(this.yaw) * dist;
    // A probe on a seam between two floors (a ramp's top edge under the walkway's) can hit an edge face: look 2 cm on.
    const g = this.ground(x, z, this.pos[1] + 0.12) ?? this.ground(x + Math.sin(this.yaw) * 0.02 * Math.sign(dist || 1), z + Math.cos(this.yaw) * 0.02 * Math.sign(dist || 1), this.pos[1] + 0.12);
    if (!g || g.y - this.pos[1] > 0.1 || this.pos[1] - g.y > GONZO.move.stepDown) return false;
    this.pos = [x, g.y, z];
    return true;
  }

  private stepCharge(dt: number): void {
    const c = this.charge;
    if (!c) return this.endAct();
    if (this.actT < GONZO.charge.tell) return;
    if (this.actT - dt < GONZO.charge.tell) {
      // The run starts: the scrape gives way to the gallop with the head down.
      this.anim.clips.stop('gonzo_scrape');
      this.anim.clips.play('gonzo_charge_head');
      this.sfx('sfx_combat_whoosh', 1);
    }
    if (c.skid > 0) {
      c.skid += dt;
      this.speed = Math.max(0, this.speed - (GONZO.charge.speed / GONZO.charge.skid) * dt);
      if (this.speed > 0) this.advance(this.speed * dt);
      if (c.skid >= GONZO.charge.skid) this.endAct();
      return;
    }
    const mul = this.waterMul();
    this.speed = Math.min(GONZO.charge.speed * mul, this.speed + GONZO.charge.accel * mul * dt);
    let step = this.speed * dt;
    // A wall ahead within the nose and this step: he meets it (the wall stun).
    const dir = { x: Math.sin(c.yaw), y: 0, z: Math.cos(c.yaw) };
    const hit = this.env.physics.raycastWorld({ x: this.pos[0] + dir.x * 0.02, y: this.pos[1] + 0.07, z: this.pos[2] + dir.z * 0.02 }, dir, GONZO.nose + step + 0.01, true);
    const wall = hit !== null && hit.toi <= GONZO.nose - 0.02 + step;
    if (wall && hit) step = Math.max(0, hit.toi - (GONZO.nose - 0.02));
    const moved = this.advance(step);
    c.ran += moved ? step : 0;
    const f = this.env.foe();
    if (!c.struck && f && !f.out && chargeTouches(this.pos, c.yaw, f.pos, f.yaw)) {
      c.struck = true;
      this.strikeHaru('charge', GONZO.charge.damage, null);
    }
    if (!wall && !moved) {
      // No floor ahead (a drop): he stops short of it (a skid, no stun).
      c.skid = 1e-6;
      this.speed = Math.min(this.speed, 1);
      return;
    }
    if (wall) {
      c.wall = true;
      this.health.wallStuns++;
      this.speed = 0;
      this.env.bus.emit('gonzo:stun', { id: this.id, why: 'wall', sec: GONZO.charge.stun, wallStuns: this.health.wallStuns, pos: [...this.pos] });
      this.env.bus.emit('fight:feel', { kind: 'hitstop', sec: GONZO.feel.wallStop, why: 'gonzo_wall' });
      this.sfx('sfx_combat_hit_heavy', 1);
      this.sfx('sfx_junk_clatter', 0.8);
      this.setAct('stun', GONZO.charge.stun);
      this.recoil = GONZO.charge.recoil;
      this.setImpact(0.35);
      return;
    }
    if (c.ran >= GONZO.charge.maxDist) c.skid = 1e-6;
  }

  private stepSlam(): void {
    const s = strikeAt('slam');
    if (this.actT < s) return;
    if (!this.slamAt) {
      // The paw comes down 0.2 m ahead of the feet (x 1.55): the ring's centre.
      const a = 0.13 * GONZO.scale;
      this.slamAt = [this.pos[0] + Math.sin(this.yaw) * a, this.pos[1], this.pos[2] + Math.cos(this.yaw) * a];
      this.sfx('sfx_gonzo_slam', 1);
      this.env.bus.emit('gonzo:strike', { id: this.id, move: 'slam', phase: 'impact', pos: [...this.slamAt] });
    }
    const u = this.actT - s;
    const r = slamRingRadius(u);
    const f = this.env.foe();
    if (!this.slamStruck && f && !f.out && u <= GONZO.slam.ringTime + 1e-6) {
      const d = flat(f.pos, this.slamAt);
      // The ring hits a rat on the floor as it passes him (a jump over it or a dodge beats it).
      if (d <= r + 0.03 && d >= r - 0.3 && f.grounded && Math.abs(f.pos[1] - this.slamAt[1]) < 0.12) {
        this.slamStruck = true;
        this.strikeHaru('slam', GONZO.slam.damage, null);
      }
    }
  }

  private stepThrow(dt: number): void {
    const rel = GONZO.throwJunk.release;
    if (this.actT - dt < rel && this.actT >= rel && this.throwTo) {
      const from: Vec3Tuple = this.pawAt.lengthSq() > 0 ? [this.pawAt.x, this.pawAt.y, this.pawAt.z] : [this.pos[0], this.pos[1] + 0.2, this.pos[2]];
      const g = this.ground(this.throwTo[0], this.throwTo[2], this.throwTo[1] + 0.3);
      const to: Vec3Tuple = [this.throwTo[0], g ? g.y : this.throwTo[1], this.throwTo[2]];
      this.junk = { t: 0, from, to };
      this.sfx('sfx_junk_throw', 1);
      this.env.bus.emit('gonzo:strike', { id: this.id, move: 'throw', phase: 'release', pos: [...to] });
    }
  }

  private stepJunk(dt: number): void {
    const j = this.junk;
    if (!j) return;
    j.t += dt;
    if (j.t < GONZO.throwJunk.flight) return;
    this.junk = null;
    this.env.bus.emit('sfx:play', { id: 'sfx_junk_clatter', pos: [...j.to], gain: 1 });
    const f = this.env.foe();
    const reach = GONZO.throwJunk.shadow / 2 + 0.03;
    const hit = !!f && !f.out && flat(f.pos, j.to) <= reach && Math.abs(f.pos[1] - j.to[1]) < 0.2;
    this.env.bus.emit('gonzo:strike', { id: this.id, move: 'throw', phase: 'land', pos: [...j.to], ...(hit ? {} : { landed: false }) });
    if (hit) this.strikeHaru('throw', GONZO.throwJunk.damage, j.from);
  }

  private stepBite(dt: number): void {
    const B = GONZO.bite;
    if (this.actT - dt < B.tell && this.actT >= B.tell) {
      // The snap: out of the rear back with the jaws.
      this.anim.clips.stop('rear_back');
      this.anim.clips.play('bite');
      this.sfx('sfx_combat_whoosh', 0.9);
    }
    if (this.actT >= B.tell && this.actT < B.tell + B.strike) this.advance((B.dash / B.strike) * dt);
    if (!this.biteStruck && this.actT >= B.tell + B.shut) {
      this.biteStruck = true;
      const f = this.env.foe();
      const apex: Vec3Tuple = [this.pos[0] + Math.sin(this.yaw) * B.apexAhead, this.pos[1], this.pos[2] + Math.cos(this.yaw) * B.apexAhead];
      if (f && !f.out && inBiteCone(apex, this.yaw, haruPoints(f.pos, f.yaw))) {
        this.sfx('sfx_combat_bite', 1);
        this.strikeHaru('bite', B.damage, this.pos);
      } else this.env.bus.emit('gonzo:strike', { id: this.id, move: 'bite', phase: 'miss', pos: [...this.pos] });
    }
  }

  /** A strike reached Haru: the shield first for the bite and the junk (a perfect block on the bite staggers him), then 1 pip. */
  private strikeHaru(move: GonzoMove, n: number, guardFrom: Vec3Tuple | null): void {
    let blocked: 'none' | 'block' | 'perfect' = 'none';
    if (guardFrom && this.env.guard) blocked = this.env.guard(move === 'bite' ? 'bite' : 'lunge', guardFrom, this.id);
    if (blocked !== 'none') {
      this.env.bus.emit('gonzo:strike', { id: this.id, move, phase: blocked === 'perfect' ? 'parried' : 'blocked', pos: [...this.pos] });
      if (blocked === 'perfect' && move === 'bite') this.react('stagger', { parried: true });
      return;
    }
    const r = this.env.damage(n, `gonzo:${move}`);
    const dodged = r?.blocked === 'invulnerable';
    const landed = !!r && r.applied > 0;
    if (landed) {
      this.struck++;
      this.laughT = 1.4;
      // P5-095: the charge and the slam throw Haru back (the bite and the junk do not).
      const f = this.env.foe();
      const k = f && !r.knockout ? knockFor(move, { pos: this.pos, yaw: this.yaw, chargeYaw: this.charge?.yaw ?? this.yaw, slamAt: this.slamAt }, f.pos) : null;
      if (k) this.env.bus.emit('gonzo:knock', { id: this.id, move, dir: k.dir, dist: k.dist, sec: k.sec });
    }
    this.env.bus.emit('gonzo:strike', { id: this.id, move, phase: landed ? 'hit' : dodged ? 'dodged' : 'miss', pos: [...this.pos] });
    this.note('strike', { move, landed, dodged });
  }

  private sfx(id: SfxId, gain?: number): void {
    this.env.bus.emit('sfx:play', { id, pos: [this.pos[0], this.pos[1] + 0.1, this.pos[2]], ...(gain !== undefined ? { gain } : {}) });
  }

  private note(kind: string, data?: unknown): void {
    this.log.push({ t: Number(this.clock.toFixed(3)), kind, ...(data !== undefined ? { data } : {}) });
    if (this.log.length > 40) this.log.shift();
  }

  // ---- Drawing

  /** Per render frame: interpolate between the last two steps, pose the body, draw the effects. */
  sync(alpha: number, animDt: number): void {
    const a = Math.min(1, Math.max(0, alpha));
    const p: Vec3Tuple = [this.prev[0] + (this.pos[0] - this.prev[0]) * a, this.prev[1] + (this.pos[1] - this.prev[1]) * a, this.prev[2] + (this.pos[2] - this.prev[2]) * a];
    const yaw = this.prevYaw + wrap(this.yaw - this.prevYaw) * a;
    this.object.position.set(...p);
    // Reeling: a slow sway on his feet (the finisher window reads at a glance after a perfect block).
    const sway = this.act === 'stagger' ? Math.sin(this.clock * 7) * (this.parried ? 0.07 : 0.04) * Math.min(1, (this.actLen - this.actT) / 0.25) : 0;
    this.object.rotation.set(0, yaw, sway);
    this.drawFeel();
    this.drawFx(p, yaw);
    if (animDt <= 0) return;
    this.object.updateMatrixWorld(true);
    const f = this.env.foe();
    const look = !!f && this.faceForced === null && this.alive() && this.act !== 'stun' && !(this.act === 'charge' && this.phase !== 'tell') && this.act !== 'roar' && flat(f.pos, p) < GONZO.lookRange;
    if (look && f) {
      this.lookAt.set(f.pos[0], f.pos[1] + 0.05, f.pos[2]);
      this.anim.look.target = this.lookAt;
    } else if (this.looking) this.anim.look.target = null;
    this.looking = look;
    const face = this.faceForced ?? this.faceNow();
    if (face !== this.faceShown) {
      this.faceShown = face;
      this.anim.face.setPreset(face);
    }
    // Idle breathing (a driven additive loop) while he stands, eased in and out.
    const bw = this.act === 'idle' ? 1 : 0;
    this.breatheW += Math.max(-animDt * 3, Math.min(animDt * 3, bw - this.breatheW));
    // P7-293: the breath's clock runs at a wandering rate (no fixed 1.8 s loop); `idleCadenceDebug.old`: the plain clock.
    this.breathT += animDt * (idleCadenceDebug.old ? 1 : 1 + 0.3 * vnoise(this.clock * 0.45, 41));
    this.anim.clips.drive('gonzo_breathe', this.breatheW, (idleCadenceDebug.old ? this.clock : this.breathT) % 1.8);
    // P7-141: the face's jaw and head (eased in and out over about 0.2 s).
    const faceOk = this.act === 'idle' || this.act === 'walk' || this.act === 'stagger';
    this.faceClipT += animDt;
    for (const [preset, clip] of Object.entries(FACE_CLIP)) {
      const want = faceOk && face === preset ? 1 : 0;
      const w0 = this.faceW[clip] ?? 0;
      const w = w0 + Math.max(-animDt * 5, Math.min(animDt * 5, want - w0));
      this.faceW[clip] = w;
      if (w > 0 || w0 > 0) this.anim.clips.drive(clip, w, this.faceClipT % FACE_CLIP_LOOP);
    }
    const run = this.act === 'charge' && this.phase !== 'tell';
    const motion: RatMotion = { speed: this.speed, sprint: run, turn: this.turn, forced: null, life: 1 };
    if (this.settle) {
      this.settle = false;
      for (let i = 0; i < 30; i++) this.anim.update(1 / 60, { ...motion, speed: 0 });
    }
    this.anim.update(animDt, motion);
    // The right paw's point for the junk (drawn this frame).
    this.object.updateMatrixWorld(true);
    this.model.bone('pawR').getWorldPosition(this.pawAt);
  }

  private faceNow(): FacePreset {
    if (this.act === 'fall' || this.act === 'stun') return 'pain';
    if (this.painT > 0) return 'pain';
    if (this.act === 'stagger') return this.parried ? 'surprised' : 'pain';
    if (this.laughT > 0) return 'laugh';
    if (this.act === 'charge' || this.act === 'slam' || this.act === 'roar' || this.act === 'bite') return 'snarl';
    if (this.act === 'throw') return 'angry';
    return 'smug';
  }

  /** The coat: white on a hit, a red pulse through the bite's tell, a stronger red through the unblockable tells. */
  private drawFeel(): void {
    const L = GONZO.look;
    let kind = 'none';
    let k = 0;
    let rgb: [number, number, number] = [0, 0, 0];
    const tellK = (): number => {
      if (!this.move || this.phase !== 'tell') return -1;
      const s = strikeAt(this.move);
      return Math.max(0, Math.min(1, this.actT / Math.max(1e-3, s)));
    };
    if (this.hitAgo < L.flash) {
      k = 1 - this.hitAgo / L.flash;
      kind = 'hit';
      rgb = [L.hit[0] * k, L.hit[1] * k, L.hit[2] * k];
    } else if (this.move === 'bite' || this.move === 'charge' || this.move === 'slam') {
      const u = tellK();
      if (u >= 0) {
        // A faint pulse through the tell; the bite's red flash (the parry cue) over its last `flashFrom` share.
        const range = this.move === 'bite' ? L.bite : L.heavy;
        const ramp = Math.max(0, (u - L.flashFrom) / (1 - L.flashFrom));
        k = (range[0] + (range[1] - range[0]) * ramp) * (0.75 + 0.25 * Math.cos(this.clock * L.pulse));
        kind = this.move === 'bite' ? 'bite' : 'heavy';
        rgb = [L.red[0] * k, L.red[1] * k, L.red[2] * k];
      }
    }
    if (kind !== this.flashShown.kind || Math.abs(k - this.flashShown.k) > 1e-3) {
      this.model.setFlash(rgb[0], rgb[1], rgb[2]);
      this.flashShown = { kind, k };
    }
    const sq = this.hitAgo < 0.18 ? (1 - this.hitAgo / 0.18) ** 2 * (this.hitHeavy ? 0.12 : 0.07) : 0;
    this.object.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
  }

  private drawFx(p: Vec3Tuple, yaw: number): void {
    const fx = this.fx;
    const c = this.charge;
    if (c && this.act === 'charge' && this.phase === 'tell') {
      const k = Math.min(1, this.actT / 0.12);
      const from: Vec3Tuple = [p[0] + Math.sin(c.yaw) * GONZO.nose, p[1], p[2] + Math.cos(c.yaw) * GONZO.nose];
      fx.setLine(from, c.yaw, c.len, k, this.clock);
    } else if (c && this.act === 'charge' && this.phase === 'strike') {
      // The line stays under the run ahead of him, fading.
      const from: Vec3Tuple = [p[0] + Math.sin(c.yaw) * GONZO.nose, p[1], p[2] + Math.cos(c.yaw) * GONZO.nose];
      fx.setLine(from, c.yaw, Math.max(0, c.len - c.ran), 0.5, this.clock);
    } else fx.setLine(null, yaw, 0, 0, 0);
    if (this.act === 'slam') {
      const s = strikeAt('slam');
      const a = 0.13 * GONZO.scale;
      const at: Vec3Tuple = this.slamAt ?? [p[0] + Math.sin(yaw) * a, p[1], p[2] + Math.cos(yaw) * a];
      const reach = this.actT < s ? Math.min(1, Math.max(0, (this.actT - GONZO.slam.rise * 0.5) / 0.2)) * (0.75 + 0.25 * Math.cos(this.clock * GONZO.look.pulse)) : Math.max(0, 1 - (this.actT - s) / 0.15);
      const u = this.actT - s;
      const ringK = u > 0 ? Math.max(0, 1 - u / (GONZO.slam.ringTime + 0.15)) : 0;
      fx.setSlam(at, reach, slamRingRadius(u), ringK);
    } else if (this.impact) {
      // P5-028: the wall hit's ring (a splash of dust and water off the wall), out to `r` in 0.25 s, fading by 0.45 s.
      const k = Math.min(1, this.impact.t / 0.25);
      fx.setSlam(this.impact.at, 0, 0.08 + (this.impact.r - 0.08) * (1 - (1 - k) ** 2), Math.max(0, 1 - this.impact.t / 0.45));
    } else fx.setSlam(null, 0, 0, 0);
    // The junk: in the paw from the scoop to the release, then on its arc; its shadow at the spot.
    if (this.act === 'throw' && this.actT >= GONZO.throwJunk.scoop * 0.8 && this.actT < GONZO.throwJunk.release) {
      fx.setJunk([this.pawAt.x, this.pawAt.y + 0.02, this.pawAt.z], this.actT * 2);
    } else if (this.junk) {
      const k = this.junk.t / GONZO.throwJunk.flight;
      fx.setJunk(junkArc(this.junk.from, [this.junk.to[0], this.junk.to[1] + 0.025, this.junk.to[2]], k), this.junk.t * 14);
    } else fx.setJunk(null, 0);
    if (this.junk) fx.setShadow(this.junk.to, Math.min(1, this.junk.t / GONZO.throwJunk.flight));
    else if (this.act === 'throw' && this.throwTo && this.actT >= GONZO.throwJunk.scoop) fx.setShadow(this.throwTo, 0.05);
    else fx.setShadow(null, 0);
  }

  /**
   * The drawn pose measured (debug, frame sequences; call on a held frame): the lowest paw and body points over his floor
   * (m, negative under it), a limb's depth into the torso, the right paw's height over the skull (the slam's raised paw),
   * the override clip on top and its weight.
   */
  probe(): { floor: number; body: number; torso: number; part: string; pawOverSkull: number; pawOverShoulder: number; skull: Vec3Tuple; clip: string | null; weight: number } {
    this.object.updateMatrixWorld(true);
    this.model.mesh.skeleton.update();
    const p = probePose(this.model);
    const v = new THREE.Vector3();
    const paw = this.model.bone('pawR').getWorldPosition(v).y;
    const skullW = this.model.bone('skull').getWorldPosition(new THREE.Vector3());
    const skull = skullW.y;
    const shoulder = this.model.bone('upperArmR').getWorldPosition(v).y;
    const clip = this.anim.clips.current();
    return { floor: Number((p.groundMin - this.pos[1]).toFixed(4)), body: Number((p.bodyMin - this.pos[1]).toFixed(4)), torso: Number(p.torsoDepth.toFixed(4)), part: p.groundPart, pawOverSkull: Number((paw - skull).toFixed(3)), pawOverShoulder: Number((paw - shoulder).toFixed(3)), skull: r3(skullW.toArray()), clip, weight: clip ? Number(this.anim.clips.weightOf(clip).toFixed(3)) : 0 };
  }

  /** The see-through boxes for the follow camera (Gonzo between the lens and Haru). */
  get occluder(): ActorOccluder {
    if (!this.occ) this.occ = { id: `boss:${this.id}`, root: this.object, fit: new SkinnedOccluder(this.model.mesh) };
    return this.occ;
  }

  info(): GonzoInfo {
    const h = this.health;
    return {
      id: this.id,
      pos: r3(this.pos),
      yaw: Number(this.yaw.toFixed(3)),
      act: this.act,
      phase: this.phase,
      t: Number(this.actT.toFixed(3)),
      move: this.move,
      health: { ticks: h.ticks, max: maxTicks(h), bars: h.bars, barsLeft: barsLeft(h), perBar: h.perBar, wallStuns: h.wallStuns },
      stunned: this.stunned(),
      parried: this.parried,
      alive: this.alive(),
      fight: this.fightOn,
      face: this.faceShown,
      scale: this.model.params.scale,
      flash: { ...this.flashShown, k: Number(this.flashShown.k.toFixed(3)) },
      fx: { ...this.fx.shown },
      charge: this.charge ? { yaw: Number(this.charge.yaw.toFixed(3)), len: Number(this.charge.len.toFixed(2)), ran: Number(this.charge.ran.toFixed(2)), wall: this.charge.wall } : null,
      junk: this.junk ? { t: Number(this.junk.t.toFixed(3)), to: r3(this.junk.to) } : null,
      hits: this.hits,
      struck: this.struck,
      log: this.log.slice(-20),
    };
  }

  dispose(): void {
    this.object.removeFromParent();
    this.fx.dispose();
    this.model.dispose();
  }
}
