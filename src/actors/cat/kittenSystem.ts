import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { ActorOccluder } from '../../render/actorOccluders';
import { installOccluderDither } from '../../render/occluderDither';
import { PlayerLightSampler } from '../../systems/light';
import { ACTION_RADIUS } from '../../systems/noise';
import type { CatPath, CatPathStep } from '../../world/nav/catNav';
import type { EscortView } from '../ai/escort';
import type { LeaderFrame } from '../ai/follower';
import { CatWalker, type CatWalkerInfo } from './catWalker';
import { bellRadius, KittenBrain, type KittenEvent, type KittenOut, type KittenState } from './kitten';

/**
 * Young Shiro in the world (P4-011): the pure follower (`kitten.ts`, the rules are in its header) and its body, the
 * `kit_shiro` look on the standing cat rig (`CatWalker`, no collider: like Kobu it steps aside when Tetsu walks into it).
 * On Tetsu's trail the body is driven (`CatWalker.drive`: the walk, the hop's air pose, the sit); the bolt to the basket
 * and the hop out of it are walker orders on a path the owner gives (the human navmesh route to the basket's rim, then a
 * jump in). The region runtime steps it after Tetsu (`step`), draws it per frame (`sync`) and hands the guards its view as
 * a curious target (`views`, `GuardEnv.curios`): a human who sees it walks over to look (`ai:curious`) and it bolts.
 *
 * Bus out: `kitten:state`; `noise:emit` kind `bell` (0.6 m x the surface under it, every step) and `mew` (1.5 m), source
 * `kitten:<id>`, with `sfx_kitten_bell_jingle` and `sfx_kitten_mew`. Bus in: `ai:curious` for this kitten.
 */

export interface KittenSpec {
  id?: string;
  /** Feet and heading at the spawn. */
  at: Vec3Tuple;
  yaw: number;
  /** Feet in its basket (on the blanket). */
  basket: Vec3Tuple;
  /** The floor spot it jumps into the basket from (and lands on hopping out); default the rim on the side it comes from. */
  entry?: Vec3Tuple;
  /** Radius of the basket's rim (m): without an `entry` the bolt's path ends this far plus a little out, then it jumps in. */
  basketRim?: number;
  /** Start asleep, curled (M24's ending). */
  asleep?: boolean;
  /** P4-029: start sitting in the basket (on `basket`, not `at`): M24's hungry kitten. */
  inBasket?: boolean;
  /** P4-029: it stays in the basket however close Tetsu comes until `release` (KittenBrain.keepIn). */
  keepIn?: boolean;
  /**
   * P4-029: the fur's albedo times this (default 1). The past alley's day is drawn at 1.45 exposure (P4-026): a white kitten
   * there burns to a flat cream cut out; M24 spawns it at 0.7 so its shading reads.
   */
  tone?: number;
}

/** P4-029: what a mission script asks of its kitten (`MissionScriptHost.kittenAct`). */
export type KittenAct = { kind: 'release' } | { kind: 'curl'; at: Vec3Tuple; yaw: number } | { kind: 'nestle'; side?: number } | { kind: 'place'; at: Vec3Tuple; yaw: number };

export interface KittenEnv {
  bus: EventBus<GameEvents>;
  physics: PhysicsWorld;
  scene: THREE.Object3D;
  /** Tetsu's step (the trail's leader frame). */
  leader(): LeaderFrame | null;
  sampleLight(pos: Vec3Tuple): number;
  /** A walking route on the floor (the human navmesh), or null. */
  route(from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple[] | null;
}

export interface KittenInfo {
  id: string;
  state: KittenState;
  pos: Vec3Tuple;
  yaw: number;
  gap: number;
  speed: number;
  hold: string | null;
  /** The hop in progress (how far through it, take off, landing), or null. */
  hop: { t: number; from: Vec3Tuple; to: Vec3Tuple } | null;
  hidden: boolean;
  /** P4-029: held in its basket until released (M24's hungry kitten). */
  keepIn: boolean;
  /** P4-029: walking to its sleeping spot beside Tetsu (`curlUp`). */
  curling: boolean;
  light: number;
  bells: number;
  mews: number;
  follower: string;
  verb: string;
  blockedBy: string[];
  /** The last few trail segments (debug): id, verb, why not followable, sample range, heights at both ends. */
  segments: string[];
  walker: Pick<CatWalkerInfo, 'mode' | 'progress' | 'flown'> & { path: CatWalkerInfo['path'] };
  log: Array<{ t: number; kind: string; from?: string; to?: string; reason?: string; radius?: number }>;
}

/** The kitten's size to a human's eyes against the rat's (`perception.sizeFactor` caps it at 1.5). */
const KITTEN_SIZE = 2;
/** Walker gait speed scale: the bolt is a 1.6 m/s gallop, and from about 0.9 m/s (a kitten's legs are short) it bounds. */
const KITTEN_PACE = 0.5;
const r3 = (v: readonly number[]): Vec3Tuple => [+(v[0] ?? 0).toFixed(3), +(v[1] ?? 0).toFixed(3), +(v[2] ?? 0).toFixed(3)];

export class KittenSystem {
  readonly id: string;
  readonly brain: KittenBrain;
  readonly walker: CatWalker;
  private readonly light = new PlayerLightSampler();
  private readonly offs: Array<() => void> = [];
  private readonly log: KittenInfo['log'] = [];
  private out: KittenOut | null = null;
  private clock = 0;
  /** The walker is on an order (the bolt, the hop out of the basket). */
  private ordered: 'bolt' | 'out' | null = null;
  private readonly basket: Vec3Tuple;
  private readonly rim: number;

  constructor(
    readonly spec: KittenSpec,
    private readonly env: KittenEnv,
  ) {
    this.id = spec.id ?? 'kit_shiro';
    this.basket = [...spec.basket];
    this.rim = spec.basketRim ?? 0.18;
    const lead = env.leader();
    this.brain = new KittenBrain(spec.at, spec.yaw, lead?.pos ?? null);
    this.brain.follower.world = { place: (l, want) => this.placeNear(l, want), free: (a, b) => this.freeStep(a, b) };
    this.walker = new CatWalker({ id: this.id, look: 'kit_shiro', at: spec.at, yaw: spec.yaw }, () => null, null);
    this.walker.mover.pace = KITTEN_PACE;
    if (spec.tone !== undefined && spec.tone !== 1) {
      const k = spec.tone;
      this.walker.object.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) if (mat instanceof THREE.MeshStandardMaterial && mat.vertexColors) mat.color.setScalar(k);
      });
    }
    installOccluderDither(this.walker.object);
    void this.walker.occluder;
    env.scene.add(this.walker.object);
    if (spec.asleep) this.sleep(spec.at, spec.yaw);
    else if (spec.inBasket) {
      this.walker.mover.place(this.basket, spec.yaw);
      this.brain.inBasket(this.basket, spec.yaw);
      this.brain.keepIn = spec.keepIn === true;
    }
    this.offs.push(
      env.bus.on('ai:curious', (e) => {
        if (e.target !== this.id) return;
        const ev: KittenEvent[] = [];
        if (this.brain.seen(e.id, ev)) this.emit(ev);
      }),
    );
  }

  get state(): KittenState {
    return this.brain.state;
  }

  /** One sim step after Tetsu's. */
  step(dt: number): void {
    this.clock += dt;
    if (this.curl) return this.stepCurl(dt);
    const leader = this.env.leader();
    const o = this.brain.step(dt, leader);
    this.out = o;
    const st = this.brain.state;
    if (st === 'bolt' || st === 'out') {
      if (this.ordered !== st) this.order(st, leader?.pos ?? null);
      this.walker.step(dt);
      const p = this.walker.pos;
      this.brain.setPose(p, this.walker.yaw);
      const ev: KittenEvent[] = [];
      if (!this.walker.mover.busy) {
        this.ordered = null;
        if (st === 'bolt') this.brain.arrived(p, this.walker.yaw, ev);
        else this.brain.landed(p, this.walker.yaw, leader?.pos ?? null, ev);
      }
      // The bell rings on the run too.
      this.ringRun(dt, ev);
      this.emit([...o.events, ...ev]);
    } else {
      this.ordered = null;
      this.walker.drive(o.pos, o.yaw, dt, { hold: o.hold, hop: o.hop });
      this.emit(o.events);
    }
    this.light.step(dt, () => this.env.sampleLight(this.walker.pos));
  }

  /** P4-029: the walk to the sleeping spot (`curlUp`), then the curled sleep there. */
  private curl: { at: Vec3Tuple; yaw: number } | null = null;

  private stepCurl(dt: number): void {
    const c = this.curl;
    if (!c) return;
    this.walker.step(dt);
    this.brain.setPose(this.walker.pos, this.walker.yaw);
    const ev: KittenEvent[] = [];
    this.ringRun(dt, ev);
    if (!this.walker.mover.busy) {
      this.curl = null;
      this.walker.mover.place(c.at, c.yaw);
      this.brain.sleep(c.at, c.yaw, ev);
    }
    this.emit(ev);
    this.light.step(dt, () => this.env.sampleLight(this.walker.pos));
  }

  private runBell = 0;
  private lastRun: Vec3Tuple | null = null;
  private ringRun(_dt: number, ev: KittenEvent[]): void {
    const p = this.walker.pos;
    if (this.lastRun) this.runBell += Math.hypot(p[0] - this.lastRun[0], p[1] - this.lastRun[1], p[2] - this.lastRun[2]);
    this.lastRun = [...p];
    while (this.runBell >= 0.12) {
      this.runBell -= 0.12;
      this.brain.bells++;
      ev.push({ kind: 'bell', pos: [...p] });
    }
  }

  /** The walker's order: the bolt (the floor route to the basket's rim, then a jump in) or the hop out toward Tetsu. */
  private order(kind: 'bolt' | 'out', leader: Vec3Tuple | null): void {
    this.ordered = kind;
    this.lastRun = null;
    this.runBell = 0;
    const from = this.walker.pos;
    const w = this.walker;
    w.mover.place(from, w.yaw);
    const B = this.basket;
    let path: CatPath;
    if (kind === 'bolt') {
      // The rim point on the side it comes from, a step outside it.
      const ax = from[0] - B[0];
      const az = from[2] - B[2];
      const al = Math.hypot(ax, az) || 1;
      const edge: Vec3Tuple = this.spec.entry ? [...this.spec.entry] : [B[0] + (ax / al) * (this.rim + 0.08), 0, B[2] + (az / al) * (this.rim + 0.08)];
      edge[1] = this.floorY(edge);
      const route = this.env.route([from[0], from[1], from[2]], edge) ?? [edge];
      const steps: CatPathStep[] = route.slice(route.length > 1 ? 1 : 0).map((p) => ({ pos: [p[0], edge[1], p[2]], surface: 'floor', via: 'walk' }));
      const last = steps[steps.length - 1];
      if (!last || Math.hypot(last.pos[0] - edge[0], last.pos[2] - edge[2]) > 0.02) steps.push({ pos: edge, surface: 'floor', via: 'walk' });
      steps.push({ pos: [...B], surface: 'basket', via: 'jump', from: edge, rise: B[1] - edge[1], gap: Math.hypot(B[0] - edge[0], B[2] - edge[2]) });
      path = { found: true, steps, cost: 0 };
      w.mover.follow(path, 'run');
    } else {
      // Out toward Tetsu, onto the floor just past the rim.
      const to = leader ?? [B[0], 0, B[2] + 1];
      const ax = to[0] - B[0];
      const az = to[2] - B[2];
      const al = Math.hypot(ax, az) || 1;
      const land: Vec3Tuple = this.spec.entry ? [...this.spec.entry] : [B[0] + (ax / al) * (this.rim + 0.12), 0, B[2] + (az / al) * (this.rim + 0.12)];
      land[1] = this.floorY(land);
      path = { found: true, steps: [{ pos: land, surface: 'floor', via: 'jump', from: [...from], rise: land[1] - from[1], gap: Math.hypot(land[0] - from[0], land[2] - from[2]) }], cost: 0 };
      w.mover.follow(path, 'walk');
    }
  }

  /** The floor's height under a point (a ray down from 0.3 m over it). */
  private floorY(p: Vec3Tuple): number {
    return this.env.physics.raycastWorld({ x: p[0], y: p[1] + 0.3, z: p[2] }, { x: 0, y: -1, z: 0 }, 0.6, false)?.point.y ?? p[1];
  }

  private emit(events: readonly KittenEvent[]): void {
    const bus = this.env.bus;
    const src = `kitten:${this.id}`;
    for (const e of events) {
      if (e.kind === 'state') {
        bus.emit('kitten:state', { id: this.id, from: e.from, to: e.to, reason: e.reason, pos: r3(this.brain.pos) });
        this.note({ t: +this.clock.toFixed(2), kind: 'state', from: e.from, to: e.to, reason: e.reason });
      } else if (e.kind === 'bell') {
        const surface = this.env.physics.surfaceBelow(e.pos[0], e.pos[1] + 0.05, e.pos[2]);
        const radius = bellRadius(surface);
        bus.emit('noise:emit', { kind: 'bell', pos: [...e.pos], radius, surface, source: src });
        bus.emit('sfx:play', { id: 'sfx_kitten_bell_jingle', pos: [e.pos[0], e.pos[1] + 0.06, e.pos[2]], gain: 0.4, surface });
        this.note({ t: +this.clock.toFixed(2), kind: 'bell', radius: +radius.toFixed(3) });
      } else {
        bus.emit('noise:emit', { kind: 'mew', pos: [...e.pos], radius: ACTION_RADIUS.mew, source: src });
        bus.emit('sfx:play', { id: 'sfx_kitten_mew', pos: [e.pos[0], e.pos[1] + 0.1, e.pos[2]] });
        this.note({ t: +this.clock.toFixed(2), kind: 'mew', radius: ACTION_RADIUS.mew });
      }
    }
  }

  private note(e: KittenInfo['log'][number]): void {
    this.log.push(e);
    if (this.log.length > 96) this.log.shift();
  }

  /** Per render frame. */
  sync(alpha: number): void {
    this.walker.sync(alpha);
  }

  /** What a human's eyes read (a curious target): on Tetsu's trail only (bolting, in the basket or asleep it is not news). */
  views(): EscortView[] {
    if (!this.brain.following) return [];
    const o = this.out;
    const speed = o?.speed ?? 0;
    return [{ id: this.id, pos: [...this.walker.pos], movement: speed < 0.05 ? 'still' : speed > 1.5 ? 'sprint' : 'walk', scale: KITTEN_SIZE, hidden: this.brain.hidden, light: this.light.level }];
  }

  /**
   * P4-029: where the follow camera keeps it in view (`CameraFrameInput.follower`): its body while it walks or sits on
   * Tetsu's trail, null otherwise (in its basket, bolting, hidden, curled up asleep, or left behind).
   */
  cameraTarget(): Vec3Tuple | null {
    const st = this.brain.state;
    if (this.curl || this.brain.hidden || (st !== 'follow' && st !== 'sit')) return null;
    return [...this.walker.pos];
  }

  occluders(out: ActorOccluder[]): void {
    out.push(this.walker.occluder);
  }

  /** Staging: put it at `at` following Tetsu. */
  place(at: Vec3Tuple, yaw: number): void {
    this.ordered = null;
    this.curl = null;
    this.walker.mover.place(at, yaw);
    const ev: KittenEvent[] = [];
    this.brain.place(at, yaw, this.env.leader()?.pos ?? null, ev);
    this.emit(ev);
  }

  /**
   * P4-029 (M24's ending): it walks (a hop when the spot is higher or lower) to `at`, then curls up asleep there facing `yaw`
   * (the owner picks the spot against Tetsu's flank). Off the trail while it walks.
   */
  curlUp(at: Vec3Tuple, yaw: number): void {
    this.ordered = null;
    this.lastRun = null;
    this.runBell = 0;
    const w = this.walker;
    const from = w.pos;
    w.mover.place(from, w.yaw);
    const to: Vec3Tuple = [at[0], at[1], at[2]];
    const rise = to[1] - from[1];
    const gap = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const step: CatPathStep = Math.abs(rise) > 0.03 ? { pos: to, surface: 'floor', via: 'jump', from: [...from], rise, gap } : { pos: to, surface: 'floor', via: 'walk' };
    w.mover.follow({ found: true, steps: [step], cost: 0 }, 'walk');
    this.curl = { at: to, yaw };
  }

  /** P4-029: out of the basket now (M24: fed), hopping out toward Tetsu. */
  release(): void {
    const ev: KittenEvent[] = [];
    this.brain.release(ev);
    this.emit(ev);
  }

  /** The curled sleep at `at` (against Tetsu: the owner picks the spot beside him). */
  sleep(at: Vec3Tuple, yaw: number): void {
    this.ordered = null;
    this.curl = null;
    this.walker.mover.place(at, yaw);
    const ev: KittenEvent[] = [];
    this.brain.sleep(at, yaw, ev);
    this.emit(ev);
  }

  wake(): void {
    const ev: KittenEvent[] = [];
    this.brain.wake(this.env.leader()?.pos ?? null, ev);
    this.emit(ev);
  }

  /** As a human seeing it (staging the bolt without one). */
  seen(by: string): boolean {
    const ev: KittenEvent[] = [];
    const ok = this.brain.seen(by, ev);
    this.emit(ev);
    return ok;
  }

  /** P2-030 (as the escort): may it step from `a` to `b` (no wall between, floor at the same height)? */
  private freeStep(a: Vec3Tuple, b: Vec3Tuple): boolean {
    const ph = this.env.physics;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return true;
    if (ph.raycastWorld({ x: a[0], y: a[1] + 0.03, z: a[2] }, { x: dx / len, y: 0, z: dz / len }, len + 0.06, false)) return false;
    const floor = ph.raycastWorld({ x: b[0], y: a[1] + 0.06, z: b[2] }, { x: 0, y: -1, z: 0 }, 0.12, false);
    return !!floor && Math.abs(floor.point.y - a[1]) < 0.03;
  }

  private placeNear(leader: Vec3Tuple, want: Vec3Tuple): Vec3Tuple | null {
    const yaw = Math.atan2(want[0] - leader[0], want[2] - leader[2]);
    const r = Math.hypot(want[0] - leader[0], want[2] - leader[2]);
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
      const p: Vec3Tuple = [leader[0] + Math.sin(yaw + turn) * r, leader[1], leader[2] + Math.cos(yaw + turn) * r];
      if (this.freeStep(leader, p)) return p;
    }
    return null;
  }

  info(): KittenInfo {
    const o = this.out;
    const f = this.brain.follower;
    const w = this.walker.info();
    return {
      id: this.id,
      state: this.brain.state,
      pos: r3(this.walker.pos),
      yaw: +this.walker.yaw.toFixed(3),
      gap: +(o?.gap ?? 0).toFixed(3),
      speed: +(this.ordered ? w.speed : (o?.speed ?? 0)).toFixed(3),
      hold: o?.hold ?? null,
      hop: o?.hop ? { t: +o.hop.t.toFixed(3), from: r3(o.hop.from), to: r3(o.hop.to) } : null,
      hidden: this.brain.hidden,
      keepIn: this.brain.keepIn,
      curling: this.curl !== null,
      light: +this.light.level.toFixed(3),
      bells: this.brain.bells,
      mews: this.brain.mews,
      follower: f.state,
      verb: o?.state && this.brain.following ? f.trail.at(f.cursor).verb : 'none',
      blockedBy: f.trail.segments.filter((s) => !s.followable).map((s) => s.why ?? 'blocked').slice(-4),
      segments: f.trail.segments.slice(-6).map((s) => `${s.id}:${s.verb}${s.followable ? '' : `(${s.why})`} ${s.first}-${s.last} y ${f.trail.at(Math.max(f.trail.first, s.first)).pos[1].toFixed(2)}..${f.trail.at(s.last).pos[1].toFixed(2)}`),
      walker: { mode: w.mode, progress: w.progress, flown: w.flown, path: w.path },
      log: [...this.log],
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.walker.dispose();
  }
}
