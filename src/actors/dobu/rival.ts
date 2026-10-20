import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { FightBody, FightHit, FightTarget } from '../../systems/fight';
import type { SqueezeGap } from '../../systems/squeeze';
import type { RatGrid, GridPath, GridRules } from '../../world/nav/ratGrid';
import { makeRatGround } from '../player/ratGround';
import { makeTailCollide } from '../player/tailCollide';
import { COSMETIC_MAKERS, RAT_VARIANTS, RatAnimator, RatModel, type RatMotion, type RatParams } from '../rat';
import type { GroundFn } from '../rat/feet';
import { SkinnedOccluder, type ActorOccluder } from '../../render/actorOccluders';
import { FightBrain, type BrainEvent, type BrainIntent, type FightGroup, type FightPhase } from './fightBrain';
import { DOBU, type RivalKind } from './tuning';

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
 * path to where it saw him last (GAME.md "Tail and lose"; P3-015 builds the tailing on top).
 *
 * No collider (like Kobu and the pups): it keeps off walls by the grid and off the other rats and Haru by itself.
 */
export type RivalMode = 'idle' | 'hunt' | 'blocked' | 'search' | 'return' | 'flee' | 'gone';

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
}

/** The two looks: a grunt (the `dobu` variant with its bandana and chain) and the thief (paler, leaner, a toothpick). */
const LOOKS: Record<RivalKind, { look: Partial<RatParams>; wear: ReadonlyArray<readonly ['head' | 'neck' | 'mouth', keyof typeof COSMETIC_MAKERS]> }> = {
  grunt: { look: { ...RAT_VARIANTS.dobu }, wear: [['neck', 'silverChain'], ['head', 'bandana']] },
  thief: { look: { ...RAT_VARIANTS.dobu, id: 'dobu_thief', fur: 0x6f6152, belly: 0x9a8b78, build: 0.84, scale: 1.16, earDamage: 0.2, scar: false, seed: 71 }, wear: [['mouth', 'toothpick']] },
};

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
  private looking = false;
  private faceShown = '';
  private settle = true;
  private lastBark = -Infinity;
  private clock = 0;
  private fightBarked = false;
  private hits = 0;
  private bitHaru = 0;
  /** Haru rolled during this strike (a miss is then a dodge: `rival:attack` dodged, M17's dodge_ok). */
  private rolled = false;
  /** Strikes Haru dodged by rolling out of them. */
  private dodgedBy = 0;
  private occ: ActorOccluder | null = null;
  /** Events of this step for the system (fight bookkeeping). */
  readonly stepEvents: BrainEvent[] = [];

  constructor(
    readonly spec: RivalSpec,
    readonly group: FightGroup,
    private readonly env: RivalEnv,
  ) {
    this.ratKind = spec.kind ?? 'grunt';
    const L = LOOKS[this.ratKind];
    this.model = new RatModel({ ...L.look });
    for (const [slot, id] of L.wear) this.model.setCosmetic(slot, COSMETIC_MAKERS[id]());
    this.anim = new RatAnimator(this.model, 11 + (spec.id.length % 7));
    this.anim.clipClock = 'step';
    this.model.tailCollide = makeTailCollide(env.physics);
    this.ground = makeRatGround(env.physics, 0.3);
    this.anim.setGround(this.ground);
    this.brain = new FightBrain(spec.id, this.ratKind, group);
    this.home = [...spec.at];
    this.homeYaw = spec.yaw;
    const g = this.ground(spec.at[0], spec.at[2], spec.at[1] + 0.15);
    this.pos = [spec.at[0], g ? g.y : spec.at[1], spec.at[2]];
    this.prev = [...this.pos];
    this.yaw = spec.yaw;
    this.prevYaw = spec.yaw;
    this.object.name = `rival_${spec.id}`;
    this.object.rotation.order = 'YXZ';
    this.object.add(this.model.object);
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    this.object.position.set(...this.pos);
    this.object.rotation.set(0, this.yaw, 0);
    env.scene.add(this.object);
    if (spec.aware) {
      const f = env.foe();
      this.meter = 1;
      if (f) this.lastSeen = [...f.pos];
      this.setMode('hunt', 'aware');
    }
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

  takeHit(h: FightHit): boolean {
    if (!this.alive()) return false;
    const ev: BrainEvent[] = [];
    this.brain.takeHit(h.n, h.stagger, ev);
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
    if (this.mode !== 'hunt' && this.brain.alive) this.setMode('hunt', 'bitten');
    this.handle(ev);
    return true;
  }

  // ---- Modes and events

  private setMode(to: RivalMode, reason: string): void {
    if (to === this.mode) return;
    const from = this.mode;
    this.mode = to;
    this.modeT = 0;
    this.env.bus.emit('rival:state', { id: this.id, from, to, reason });
    if (to === 'hunt' && (from === 'idle' || from === 'return' || from === 'search')) this.bark('alert');
    if (to === 'return' && reason === 'lost') this.bark('lost', true);
  }

  /** A bark (the CH2 `dobu_<kind>` lines): at most one every 2.5 s per rat (`force` skips that, the lost line). */
  private bark(state: string, force = false): void {
    if (!force && this.clock - this.lastBark < 2.5) return;
    this.lastBark = this.clock;
    this.env.bus.emit('rival:bark', { id: this.id, archetype: `dobu_${this.ratKind}`, state });
  }

  private sfx(id: 'sfx_rat_squeal_windup' | 'sfx_dobu_growl_crouch' | 'sfx_combat_whoosh' | 'sfx_rat_lunge' | 'sfx_combat_bite' | 'sfx_rat_squeak_alarm', gain?: number): void {
    this.env.bus.emit('sfx:play', { id, pos: [this.pos[0], this.pos[1] + 0.06, this.pos[2]], ...(gain !== undefined ? { gain } : {}) });
  }

  private handle(events: BrainEvent[]): void {
    for (const e of events) {
      this.stepEvents.push(e);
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
    this.clock += dt;
    this.modeT += dt;
    this.stepEvents.length = 0;
    this.prev = [...this.pos];
    this.prevYaw = this.yaw;
    this.anim.stepClips(dt);
    if (this.mode === 'gone') return;
    const f = this.env.foe();
    if (f?.out && this.mode === 'hunt') this.calm('foe_out');
    this.see(dt, f);
    const dist = f ? flat(f.pos, this.pos) : null;
    // Mode changes.
    if (this.mode === 'idle' && this.meter >= 1) this.setMode('hunt', 'seen');
    if (this.mode === 'return' && this.meter >= 1) this.setMode('hunt', 'seen');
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

  /** Lost him: back home. */
  private lose(): void {
    this.brain.group.release(this.id);
    this.meter = 0;
    this.path = null;
    this.setMode('return', 'lost');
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
  private move(dt: number, intent: BrainIntent, f: FoeView | null, goal: Vec3Tuple | null, goalSpeed: number, fighting: boolean): void {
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
      if (s && flat(s, this.pos) > 0.03) {
        const a = yawTo(this.pos, s);
        const left = flat(goal, this.pos);
        const v = Math.min(goalSpeed, left > M.runFrom ? goalSpeed : Math.max(M.walk, Math.min(goalSpeed, left * 3)));
        want = [Math.sin(a) * v, Math.cos(a) * v];
      }
    } else if (this.mode === 'search') {
      // Looking round: a slow turn on the spot.
      face = this.yaw + 1.2 * dt * 5;
    } else if (this.mode === 'blocked') face = this.lastSeen ? yawTo(this.pos, this.lastSeen) : null;
    else if (this.mode === 'idle') face = this.homeYaw;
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
    const nx = this.pos[0] + this.vel[0] * dt;
    const nz = this.pos[2] + this.vel[1] * dt;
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
    const ev: BrainEvent[] = [];
    this.brain.landed(ev);
    // The snout meets him: the snap stops dead (it never runs on into his body).
    this.vel = [0, 0];
    this.bitHaru++;
    this.sfx('sfx_combat_bite');
    const n = kind === 'lunge' ? DOBU.lunge.damage : DOBU.bite.damage;
    this.env.bus.emit('player:damage', { n, source: `${kind}:${this.id}`, pos: [jx, this.pos[1] + 0.04, jz] });
    this.handle(ev);
  }

  // ---- Drawing

  /** Per render frame: interpolate between the last two steps and pose the body. */
  sync(alpha: number, animDt: number): void {
    if (this.mode === 'gone') return;
    const a = Math.min(1, Math.max(0, alpha));
    const p: Vec3Tuple = [this.prev[0] + (this.pos[0] - this.prev[0]) * a, this.prev[1] + (this.pos[1] - this.prev[1]) * a, this.prev[2] + (this.pos[2] - this.prev[2]) * a];
    const yaw = this.prevYaw + wrap(this.yaw - this.prevYaw) * a;
    this.object.position.set(...p);
    this.object.rotation.set(0, yaw, 0);
    if (animDt <= 0) return;
    this.object.updateMatrixWorld(true);
    const f = this.env.foe();
    const fighting = this.mode === 'hunt' || this.mode === 'blocked';
    const near = !!f && fighting && flat(f.pos, p) < 3 && this.brain.phase !== 'strike';
    if (near && f) {
      this.lookAt.set(f.pos[0], f.pos[1] + 0.06, f.pos[2]);
      this.anim.look.target = this.lookAt;
    } else if (this.looking) this.anim.look.target = null;
    this.looking = near;
    const face = this.mode === 'flee' ? 'scared' : fighting ? 'angry' : this.mode === 'search' ? 'suspicious' : 'neutral';
    if (face !== this.faceShown) {
      this.faceShown = face;
      this.anim.face.setPreset(face);
    }
    const airborne = this.hop !== null;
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
    }
    this.anim.update(animDt, motion);
  }

  /** The see-through boxes for the follow camera (a rival between the lens and Haru). */
  get occluder(): ActorOccluder {
    if (!this.occ) this.occ = { id: `rival:${this.id}`, root: this.object, fit: new SkinnedOccluder(this.model.mesh) };
    return this.occ;
  }

  /** The HUD eye: a guard-like state and the sight meter. */
  eye(): { id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'rat' } | null {
    if (this.mode === 'gone' || this.mode === 'flee') return null;
    const state = this.mode === 'hunt' || this.mode === 'blocked' ? 'alert' : this.mode === 'search' ? 'search' : this.mode === 'return' ? 'return' : this.meter >= 0.5 ? 'suspicious' : 'patrol';
    return { id: this.id, state, meter: this.mode === 'hunt' || this.mode === 'blocked' ? 1 : this.meter, pos: [...this.pos], kind: 'rat' };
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
    };
  }

  dispose(): void {
    this.brain.group.release(this.id);
    this.object.removeFromParent();
    this.model.dispose();
  }
}
