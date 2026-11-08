import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { KinematicBody, PhysicsWorld } from '../../physics/world';
import { SkinnedOccluder, type ActorOccluder } from '../../render/actorOccluders';
import { DetectionMeter } from '../ai/detection';
import { maskingAt, type MaskingZone } from '../ai/hearing';
import { perceive } from '../ai/perception';
import { ARCHETYPES, NOTICE_FLOOR, THRESHOLDS, type Movement } from '../ai/tuning';
import { CAT, CatBrain, flatDist, leapAt, leapPitch, yawTo, type CatSense, type CatState, type CatTransition } from './catBrain';
import { CatModel } from './catModel';
import { leapLift, sightBlocked } from './catReach';
import { CAT_POSE_DEFS, catPose, copyCatPose, emptyCatPose, lerpCatPose, type CatPose, type CatPoseName } from './catPoses';
import { CatWalker, type CatWalkerInfo, type CatWalkerSpawn } from './catWalker';
import type { CatNav } from '../../world/nav/catNav';
import { CAT_CHAIN, catBoneIndex } from './catRig';
import { THROW, senseOpen, sneezePose } from '../../systems/throwables';
import { ShiroHunter, type ShiroEnv, type ShiroInfo } from './shiro';
import { MarketCat, type MarketCatInfo, type MarketCatSpawn } from './marketCat';
import { lureTakes, type FishScrap } from '../../systems/foodLure';
import type { ShiroState } from './shiroBrain';

/**
 * A sleeping alley cat in the world (P2-023): the model, the brain, a sight meter and a kinematic cylinder so the rat walks
 * round it, never through it. `CatSystem` owns the cats of a region (spawned from `BuiltRegion.cats`), listens to noise,
 * steps them on the fixed step (after the guards, before the physics step) and draws them per render frame.
 */
export interface CatSpawn {
  id: string;
  /** Feet on the surface it sleeps on (a crate top, a step). */
  at: Vec3Tuple;
  yaw: number;
  /** A per cat offset for its breathing, twitches and flicks (default from the position). */
  seed?: number;
  /**
   * P2-025: a light sleeper (M05's alley cat): each noise it hears adds `lightSleep` times its loudness again to the wake
   * meter (so loud noises weigh much more, quiet ones less). It does not widen its hearing: a sneak that does not reach it
   * stays silent. Default none (the plain `CAT_WAKE` sleeper).
   */
  lightSleep?: number;
}

/** The rat as the cat sees it. */
export interface CatPlayerView {
  pos: Vec3Tuple;
  movement: Movement;
  hidden: boolean;
  /** In a squeeze gap: cats cannot squeeze, so a rat in one is out of reach. */
  squeezed: boolean;
  scale: number;
  reared?: boolean;
}

export interface CatEnv {
  player(): CatPlayerView | null;
  /** Light level at the rat (0..1, the 10 Hz sample). */
  light(): number;
  occluded(from: Vec3Tuple, to: Vec3Tuple): boolean;
  /** P3-007: the sight factor along a ray (0.25 through grill smoke, else 1). None: no smoke. */
  smoke?(from: Vec3Tuple, to: Vec3Tuple): number;
  masking(): readonly MaskingZone[];
  /**
   * P4-017/P4-009 Dancing Bonito: the cat is about to crouch for a pounce: the seconds it sniffs the air instead (its one
   * distraction this mission, `RegionRuntime.catDistract.tryDistract`), else 0. None: never distracted.
   */
  distract?(id: string): number;
}

/** Read only state of a cat for the debug API, scripts and the HUD eye. */
export interface CatInfo {
  id: string;
  state: CatState;
  pos: Vec3Tuple;
  yaw: number;
  /** Wake meter (0 to `CAT_WAKE.wake`). */
  wake: number;
  /** Sight meter while awake (0..1). */
  sight: number;
  perceived: boolean;
  sinceRat: number;
  stateTime: number;
  age: number;
  home: Vec3Tuple;
  attend: Vec3Tuple | null;
  aim: Vec3Tuple | null;
  leap: { from: Vec3Tuple; to: Vec3Tuple; time: number } | null;
  caught: boolean;
  /** The last step found a clear leap to the rat (its arc tested). */
  clear: boolean;
  /** For the HUD eye: a guard-like state and fill. */
  eye: { state: string; meter: number };
  /** P4-007: seconds of pepper blindness left (its eyes give nothing), 0 when it sees. */
  peppered: number;
  /** P4-017: seconds of Dancing Bonito's sniff left (it ignores the rat), 0 when none. */
  sniffing: number;
}

const POSE_FOR: Record<CatState, CatPoseName> = {
  asleep: 'asleep',
  stirred: 'stirred',
  awake: 'awake',
  crouch: 'crouch',
  pounce: 'pounce',
  land: 'land',
  caught: 'caught',
  return: 'pounce',
  settle: 'asleep',
};
/** How fast the drawn pose follows each state's pose (1/s). */
const BLEND: Record<CatState, number> = { asleep: 2.2, stirred: 5, awake: 6, crouch: 10, pounce: 16, land: 12, caught: 12, return: 14, settle: 2.6 };

const COLLIDER = { radius: 0.15, height: 0.2 };
/** P4-007: the bones the sneeze nods, and how long the clip plays (s). */
const HEAD = catBoneIndex('head');
// P6-063: the sneeze's chest nod spreads over the two neck bones.
const NECK = [catBoneIndex('neck1'), catBoneIndex('neck2')] as const;
const CAT_SNEEZE_SPAN = THROW.sneeze.again + THROW.sneeze.windup + THROW.sneeze.snap + THROW.sneeze.recover + 0.05;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** World yaw of the head in a named pose, relative to the body: the yaws of the spine chain add up. */
const headYawOf = (name: CatPoseName): number => {
  const d = CAT_POSE_DEFS[name];
  let y = d.root?.rot?.[0] ?? 0;
  for (const b of CAT_CHAIN) y += d.bones[b]?.[0] ?? 0;
  return y;
};

export class CatActor {
  readonly brain: CatBrain;
  readonly model: CatModel;
  readonly sight: DetectionMeter;
  readonly object = new THREE.Group();
  pos: Vec3Tuple;
  yaw: number;
  private prev: Vec3Tuple;
  private prevYaw: number;
  private age = 0;
  private perceived = false;
  /** P2-065: its open eyes register the rat this step (a sight rate over the notice floor), whatever the light. */
  private seeing = false;
  /** The last step found a clear leap to the rat. */
  private clear = false;
  private readonly body: KinematicBody | null;
  private bodyOn = true;
  private readonly pose: CatPose = emptyCatPose();
  private readonly target: CatPose = emptyCatPose();
  private first = true;
  private look = { yaw: 0, pitch: 0 };
  private ears = 0;
  private readonly seed: number;
  private readonly off: () => void;
  /** Ambient masking at the cat (a noisy alley hears less), from the last step. */
  private maskingNow = 1;
  /** P4-007: seconds of pepper blindness left, and seconds since the sneeze began (-1: none playing). */
  private blindT = 0;
  private sneezeT = -1;
  /** P4-017: seconds of the bonito sniff left (it pays the rat no mind). */
  private sniffT = 0;
  /** Debug stills (`region('catLab')`): a fixed pose and clock, the brain is not stepped. */
  frozen: { pose: CatPoseName; t: number; windup: number | null; look: { yaw: number; pitch: number } | null; tilt?: number } | null = null;

  constructor(
    readonly spec: CatSpawn,
    private readonly bus: EventBus<GameEvents>,
    physics: PhysicsWorld | null,
  ) {
    this.pos = [...spec.at];
    this.prev = [...spec.at];
    this.yaw = spec.yaw;
    this.prevYaw = spec.yaw;
    this.seed = spec.seed ?? spec.at[0] * 3.7 + spec.at[2] * 1.9;
    this.brain = new CatBrain(spec.at, spec.yaw, spec.lightSleep ?? 0);
    this.sight = new DetectionMeter('cat');
    this.model = new CatModel();
    this.object.name = `cat:${spec.id}`;
    this.object.add(this.model.object);
    this.body = physics ? physics.createKinematicCylinder([spec.at[0], spec.at[1], spec.at[2]], COLLIDER.radius, COLLIDER.height) : null;
    this.off = bus.on('noise:emit', (e) => this.onNoise(e));
    this.computePose(0);
    this.sync(1);
  }

  get state(): CatState {
    return this.brain.state;
  }

  /** P2-065: its open eyes register the rat this step (`CatSystem.watching`). */
  get seesRat(): boolean {
    return this.seeing && this.frozen === null;
  }

  private occ: ActorOccluder | null = null;
  /** P2-159: its body as bone space boxes, for the follow camera's see-through check (fitted on first use). */
  get occluder(): ActorOccluder {
    if (!this.occ) this.occ = { id: `cat:${this.spec.id}`, root: this.object, fit: new SkinnedOccluder(this.model.mesh) };
    return this.occ;
  }

  private onNoise(e: GameEvents['noise:emit']): void {
    if (this.frozen) return;
    const src = e.source ?? '';
    // Its own world: humans walking about and other cats are part of the alley's noise.
    if (src.startsWith('human:') || src.startsWith('cat:')) return;
    const ear: Vec3Tuple = [this.pos[0], this.pos[1] + 0.12, this.pos[2]];
    const d = Math.hypot(e.pos[0] - ear[0], e.pos[1] - ear[1], e.pos[2] - ear[2]);
    const t = this.brain.hear(e.kind, d, e.radius * this.maskingNow, e.pos, src === 'player');
    if (t) this.onTransition(t);
  }

  step(dt: number, env: CatEnv): void {
    this.prev = [...this.pos];
    this.prevYaw = this.yaw;
    this.age += dt;
    // P4-007: the sneeze plays on and the pepper wears off.
    if (this.sneezeT >= 0) this.sneezeT = this.sneezeT + dt > CAT_SNEEZE_SPAN ? -1 : this.sneezeT + dt;
    if (this.blindT > 0) this.blindT = Math.max(0, this.blindT - dt);
    if (this.frozen) {
      this.computePose(dt);
      return;
    }
    this.maskingNow = maskingAt(env.masking(), this.pos);
    const pv = env.player();
    if (this.sniffT > 0) this.sniffT = Math.max(0, this.sniffT - dt);
    const sense = this.sense(dt, pv, env);
    let t = this.brain.tick(dt, sense);
    // P4-017: its first pounce of the mission with Dancing Bonito on is a sniff of the air instead.
    if (t && t.to === 'crouch' && env.distract) {
      const sec = env.distract(this.spec.id);
      if (sec > 0) {
        this.brain.sniff();
        this.sniffT = sec;
        this.bus.emit('cat:state', { id: this.spec.id, from: 'crouch', to: 'awake', reason: 'sniff', meter: +this.brain.meter.value.toFixed(3) });
        t = null;
      }
    }
    if (t) {
      // A leap ends exactly on its spot.
      if ((t.from === 'pounce' || t.from === 'return') && this.brain.leap) this.pos = [...this.brain.leap.to];
      this.onTransition(t, pv);
    }
    this.move(dt, sense);
    this.updateBody(pv);
    this.computePose(dt);
  }

  /** Sight while its eyes are open, the close sense, and the facts the brain needs. */
  private sense(dt: number, pv: CatPlayerView | null, env: CatEnv): CatSense {
    const st = this.brain.state;
    // P4-007: blind from pepper its eyes give nothing (nor its close sense: it is busy sneezing).
    const eyesOpen = (st === 'awake' || st === 'crouch' || st === 'land') && senseOpen('sight', this.blindT > 0);
    let rate = 0;
    if (pv && eyesOpen) {
      // The line of sight starts at the eye over the body or at the head leant out toward the rat (a cat on a crate looks
      // down over its edge; a line from 0.18 m eyes over the middle of the crate is cut by the crate top).
      const feet = this.pos;
      const p = perceive(
        { archetype: 'cat', pos: feet, yaw: this.yaw + this.look.yaw },
        { pos: pv.pos, movement: pv.movement, hidden: pv.hidden || pv.squeezed, scale: pv.scale, ...(pv.reared ? { reared: true } : {}) },
        { light: env.light(), occluded: (_from, to) => sightBlocked(feet, to, env.occluded), ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      rate = p.rate;
      this.seeing = rate >= NOTICE_FLOOR;
      this.sight.update(dt, rate > 0 ? { rate, pos: pv.pos } : null);
    } else if (!eyesOpen && this.brain.sleeping) this.sight.reset();
    if (!pv || !eyesOpen) this.seeing = false;
    const close = !!pv && senseOpen('close', this.blindT > 0) && !pv.hidden && !pv.squeezed && flatDist(pv.pos, this.pos) < CAT.closeSense && Math.abs(pv.pos[1] - this.pos[1]) < 0.5;
    this.perceived = !!pv && eyesOpen && this.sniffT <= 0 && ((this.sight.value >= THRESHOLDS.suspicious && rate >= NOTICE_FLOOR) || close);
    let clear = false;
    let lift = 0;
    // A pounce needs a clear leap: its own arc is tested (only once awake and the rat is near enough to matter).
    if (pv && !this.brain.sleeping && flatDist(pv.pos, this.pos) <= CAT.pounceRange + CAT.cancelSlack + 0.05) {
      const l = leapLift(this.pos, pv.pos, env.occluded);
      clear = l !== null;
      lift = l ?? 0;
    }
    this.clear = clear;
    return { perceived: this.perceived, rat: pv ? { pos: pv.pos, squeezed: pv.squeezed, hidden: pv.hidden } : null, pos: this.pos, yaw: this.yaw, clear, lift };
  }

  private move(dt: number, s: CatSense): void {
    const b = this.brain;
    const turnTo = (want: number, rate: number = CAT.turnRate): void => {
      const d = wrap(want - this.yaw);
      this.yaw = wrap(this.yaw + clamp(d, -rate * dt, rate * dt));
    };
    if (b.state === 'awake' || b.state === 'land') {
      // Turn the body to the rat it perceives; to a noise only when the head cannot reach round to it.
      if (s.perceived && s.rat) turnTo(yawTo(this.pos, s.rat.pos));
      else if (b.attend && Math.abs(wrap(yawTo(this.pos, b.attend) - this.yaw)) > 1.1) turnTo(yawTo(this.pos, b.attend), CAT.turnRate * 0.6);
    } else if (b.state === 'crouch' && b.aim) turnTo(yawTo(this.pos, b.aim), CAT.turnRate * 1.5);
    else if ((b.state === 'pounce' || b.state === 'return') && b.leap) {
      this.pos = leapAt(b.leap, b.stateT);
      if (flatDist(b.leap.from, b.leap.to) > 0.05) this.yaw = yawTo(b.leap.from, b.leap.to);
    } else if (b.state === 'settle') turnTo(b.homeYaw, 2);
  }

  /** The cylinder follows the cat; it is off in the air and while a rat stands where it would land (never shoved into it). */
  private updateBody(pv: CatPlayerView | null): void {
    if (!this.body) return;
    const air = this.brain.state === 'pounce' || this.brain.state === 'return' || this.brain.state === 'caught';
    const onRat = !!pv && flatDist(pv.pos, this.pos) < COLLIDER.radius + 0.06 && Math.abs(pv.pos[1] - this.pos[1]) < COLLIDER.height;
    const want = !air && !onRat;
    if (want !== this.bodyOn) {
      this.body.collider.setEnabled(want);
      this.bodyOn = want;
    }
    this.body.setFeet(this.pos[0], this.pos[1], this.pos[2]);
  }

  private onTransition(t: CatTransition, pv?: CatPlayerView | null): void {
    const b = this.brain;
    this.bus.emit('cat:state', { id: this.spec.id, from: t.from, to: t.to, reason: t.reason, meter: +b.meter.value.toFixed(3) });
    const at = (p: Vec3Tuple, up = 0.15): Vec3Tuple => [p[0], p[1] + up, p[2]];
    if (t.to === 'awake' && t.reason === 'woke') {
      this.bus.emit('sfx:play', { id: 'sfx_cat_wake_chirp', pos: at(this.pos) });
      this.sight.reset();
    }
    if (t.to === 'crouch') {
      this.bus.emit('ai:attack', { id: this.spec.id, phase: 'windup', ...(b.aim ? { spot: [...b.aim] as Vec3Tuple } : {}) });
      // The growl warns; it is not a detection (a crouch called off costs the player nothing).
      if (!b.reported) this.bus.emit('sfx:play', { id: 'sfx_cat_growl', pos: at(this.pos) });
    }
    if (t.to === 'pounce' && b.leap) {
      // A committed crouch (it launched): the raw event the mission runtime counts as a detection (a carried capsule seen
      // fails M04 from here), once per awake spell.
      if (!b.reported) {
        b.reported = true;
        this.bus.emit('mission:event', { type: 'detected', data: { by: this.spec.id } });
      }
      this.bus.emit('ai:attack', { id: this.spec.id, phase: 'pounce', spot: [...b.leap.to] });
      this.bus.emit('sfx:play', { id: 'sfx_cat_pounce', pos: at(this.pos) });
    }
    if (t.from === 'pounce' && b.leap) {
      const hit = t.to === 'caught';
      this.bus.emit('ai:attack', { id: this.spec.id, phase: 'contact', spot: [...b.leap.to], hit });
      if (hit) {
        this.bus.emit('ai:caught', { id: this.spec.id, how: 'pounce' });
        const rp = pv?.pos ?? b.leap.to;
        this.bus.emit('sfx:play', { id: 'sfx_stinger_fail', pos: at(rp, 0.2) });
        // The mission runtime turns this into a failed run with reason `caught` (the caught flow back to the checkpoint).
        this.bus.emit('mission:event', { type: 'caught', data: { by: this.spec.id, how: 'pounce' } });
      }
    }
  }

  /** The drawn pose for this step: the state's pose with its life, eased from the last one. */
  private computePose(dt: number): void {
    const b = this.brain;
    const fz = this.frozen;
    const name = fz ? fz.pose : POSE_FOR[b.state];
    const t = fz ? fz.t : this.age;
    // Head and ears toward what it attends to.
    let lookGoal: { yaw: number; pitch: number } | null = null;
    let earGoal = 0;
    const attend = b.state === 'crouch' ? b.aim : b.attend;
    if (fz) lookGoal = fz.look;
    else if (attend && (b.state === 'stirred' || b.state === 'awake' || b.state === 'crouch' || b.state === 'land')) {
      const base = headYawOf(name);
      const want = wrap(yawTo(this.pos, attend) - this.yaw - base);
      const d = Math.max(0.05, flatDist(this.pos, attend));
      const pitch = Math.atan2(this.pos[1] + 0.17 - attend[1], d);
      const lim = b.state === 'stirred' ? 0.9 : 1.2;
      lookGoal = { yaw: clamp(want, -lim, lim), pitch: clamp(pitch * 0.8, -0.4, b.state === 'stirred' ? 0.2 : 0.6) };
      earGoal = wrap(want - lookGoal.yaw);
    }
    const k = this.first ? 1 : 1 - Math.exp(-6 * dt);
    const lg = lookGoal ?? { yaw: 0, pitch: 0 };
    this.look.yaw += (lg.yaw - this.look.yaw) * k;
    this.look.pitch += (lg.pitch - this.look.pitch) * k;
    this.ears += (earGoal - this.ears) * Math.min(1, k * 2);
    const windup = fz ? fz.windup : b.state === 'crouch' ? b.stateT : null;
    catPose(name, { t, seed: this.seed, look: lookGoal || this.look.yaw !== 0 ? this.look : null, ears: this.ears, windup }, this.target);
    // In the air the body pitches along the arc: a leap down off its crate dives nose first (never rears up), a hop up
    // lifts the nose only a little.
    if ((b.state === 'pounce' || b.state === 'return') && b.leap && !fz) this.target.rootRot[1] += leapPitch(b.leap, b.stateT);
    if (fz?.tilt) this.target.rootRot[1] += fz.tilt;
    if (this.first || fz) {
      copyCatPose(this.pose, this.target);
      this.first = false;
    } else lerpCatPose(this.pose, this.pose, this.target, 1 - Math.exp(-BLEND[b.state] * dt));
    // P4-007: a sneeze from pepper nods the head (on top of the eased pose) and screws the eyes shut while it is blind.
    let eyeGoal = this.target.eyeOpen;
    if (this.sneezeT >= 0 && !fz) {
      const o = sneezePose(this.sneezeT, this.blindT);
      this.pose.rot[HEAD * 3 + 1] = (this.pose.rot[HEAD * 3 + 1] ?? 0) + o.head * 0.8;
      for (const n of NECK) this.pose.rot[n * 3 + 1] = (this.pose.rot[n * 3 + 1] ?? 0) + o.chest * 0.4;
      eyeGoal = Math.min(eyeGoal, o.eyes);
    } else if (this.blindT > 0 && !fz) eyeGoal = Math.min(eyeGoal, 0.15);
    // Breathing and the eyes follow at once (they are their own rhythm).
    this.pose.breath = this.target.breath;
    this.pose.eyeOpen += (eyeGoal - this.pose.eyeOpen) * Math.min(1, fz ? 1 : k * 1.5);
  }

  /** P4-007: seconds of pepper blindness left. */
  get pepperLeft(): number {
    return this.blindT;
  }

  /**
   * P4-007: it breathed a pepper puff: a sneeze (the nod, the sound) and `seconds` blind. A sleeping cat sneezes itself
   * awake (attending to the puff). Returns true.
   */
  pepper(seconds: number, puff: string, at: Vec3Tuple): boolean {
    if (this.frozen) return false;
    if (this.brain.sleeping) this.forceWake(at);
    this.blindT = Math.max(this.blindT, seconds);
    this.sneezeT = 0;
    this.seeing = false;
    this.perceived = false;
    this.bus.emit('sfx:play', { id: 'sfx_cat_sneeze', pos: [this.pos[0], this.pos[1] + 0.15, this.pos[2]] });
    this.bus.emit('ai:sneeze', { id: this.spec.id, kind: 'cat', pos: [...this.pos], seconds, puff });
    return true;
  }

  /**
   * P4-007: the firecracker went off at `at` (`radius` m, masking ignored, its 1.5x hearing): asleep it wakes, awake it turns
   * its head to the spot (its attention there). Returns what it did, or null when it did not hear it.
   */
  hearBang(at: Vec3Tuple, radius: number): { did: 'look' | 'wake' | 'none'; dist: number } | null {
    if (this.frozen) return null;
    const ear: Vec3Tuple = [this.pos[0], this.pos[1] + 0.12, this.pos[2]];
    const dist = Math.hypot(at[0] - ear[0], at[1] - ear[1], at[2] - ear[2]);
    if (dist > radius * CAT.hearing) return null;
    if (this.brain.sleeping) return { did: this.forceWake(at) ? 'wake' : 'none', dist };
    const st = this.brain.state;
    if (st !== 'awake' && st !== 'land') return { did: 'none', dist };
    this.brain.attend = [at[0], at[1], at[2]];
    return { did: 'look', dist };
  }

  /** Per render frame: interpolate between the last two steps and pose the model. */
  sync(alpha: number): void {
    const a = clamp(alpha, 0, 1);
    this.object.position.set(this.prev[0] + (this.pos[0] - this.prev[0]) * a, this.prev[1] + (this.pos[1] - this.prev[1]) * a, this.prev[2] + (this.pos[2] - this.prev[2]) * a);
    this.object.rotation.y = this.prevYaw + wrap(this.yaw - this.prevYaw) * a;
    this.model.apply(this.pose);
  }

  info(): CatInfo {
    const b = this.brain;
    const st = b.state;
    // The red eye only once it commits (the leap); the crouch is the orange warning, filling as the wind up runs out.
    const eye =
      st === 'pounce' || st === 'caught'
        ? { state: 'alert', meter: 1 }
        : st === 'crouch'
          ? { state: 'investigate', meter: Math.min(0.99, 0.6 + 0.4 * (b.stateT / CAT.windup)) }
        : st === 'awake' || st === 'land'
          ? { state: this.perceived ? 'investigate' : 'suspicious', meter: Math.max(0.3, this.sight.value) }
          : st === 'stirred'
            ? { state: 'suspicious', meter: Math.min(1, b.meter.value / 1.5) }
            : { state: 'idle', meter: Math.min(0.29, b.meter.value / 1.5) };
    const r3 = (v: Vec3Tuple): Vec3Tuple => [+v[0].toFixed(3), +v[1].toFixed(3), +v[2].toFixed(3)];
    return {
      id: this.spec.id,
      state: st,
      pos: r3(this.pos),
      yaw: +this.yaw.toFixed(3),
      wake: +b.meter.value.toFixed(3),
      sight: +this.sight.value.toFixed(3),
      perceived: this.perceived,
      sinceRat: +b.sinceRat.toFixed(2),
      stateTime: +b.stateT.toFixed(3),
      age: +this.age.toFixed(3),
      home: r3(b.home),
      attend: b.attend ? r3(b.attend) : null,
      aim: b.aim ? r3(b.aim) : null,
      leap: b.leap ? { from: r3(b.leap.from), to: r3(b.leap.to), time: +b.leap.time.toFixed(3) } : null,
      caught: b.caught && st === 'caught',
      clear: this.clear,
      eye,
      peppered: +this.blindT.toFixed(3),
      sniffing: +this.sniffT.toFixed(3),
    };
  }

  /** Debug stills only: puts the cat (and its spot) somewhere else, e.g. on the floor in a lamp pool for a rat height still. */
  place(at: Vec3Tuple, yaw: number): void {
    this.pos = [...at];
    this.prev = [...at];
    this.yaw = yaw;
    this.prevYaw = yaw;
    this.brain.home = [...at];
    this.brain.homeYaw = yaw;
    this.body?.setFeet(at[0], at[1], at[2]);
  }

  /** Debug: wake it now as if a loud noise came from `at`. */
  forceWake(at: Vec3Tuple): boolean {
    const t = this.brain.forceWake(at);
    if (t) this.onTransition(t);
    return t !== null;
  }

  dispose(): void {
    this.off();
    this.body?.dispose();
    this.model.dispose();
    this.object.removeFromParent();
  }
}

/** The cats of the current region: the sleepers (`CatActor`) and, since P4-008, the moving cats (`CatWalker`). */
export class CatSystem {
  private readonly list = new Map<string, CatActor>();
  private readonly walkersById = new Map<string, CatWalker>();
  /** P4-009: Shiro hunters on their walkers (by walker id). */
  private readonly huntersById = new Map<string, ShiroHunter>();
  /** P4-009: what a hunter senses and reads (set by the region runtime). P5-022: the market cats sense with it too. */
  shiroEnv: ShiroEnv | null = null;
  /** P5-022: the hired market cats on their walkers (by walker id). */
  private readonly marketById = new Map<string, MarketCat>();
  private readonly offAmbush: () => void;
  private readonly offTurn: () => void;
  /**
   * P4-008: the region's cat nav, built on first use from the factory the runtime sets (`BuiltRegion.catNav`): its clear
   * test casts rays at the colliders, and Rapier answers queries on new colliders only after the first physics step.
   */
  navFactory: (() => CatNav) | null = null;
  private navBuilt: CatNav | null = null;
  get nav(): CatNav | null {
    if (!this.navBuilt && this.navFactory) this.navBuilt = this.navFactory();
    return this.navBuilt;
  }

  constructor(
    private readonly bus: EventBus<GameEvents>,
    private readonly physics: PhysicsWorld | null,
    private readonly scene: THREE.Object3D,
    private readonly env: CatEnv,
  ) {
    // P5-022: the ambush trigger springs every lurking market cat (or the one named).
    this.offAmbush = bus.on('cat:ambush', (e) => {
      for (const m of this.marketById.values()) if (!e.id || e.id === m.id) m.ambush();
    });
    // P5-024: a market cat turned for good (M38): it rests at its new post and no longer hunts the rat.
    this.offTurn = bus.on('cat:turn', (e) => {
      for (const m of this.marketById.values()) if (!e.id || e.id === m.id) m.brain.turn(e.post ?? null);
    });
  }

  spawn(spec: CatSpawn): CatActor | null {
    if (this.list.has(spec.id)) return null;
    const c = new CatActor(spec, this.bus, this.physics);
    this.scene.add(c.object);
    this.list.set(spec.id, c);
    return c;
  }

  get(id: string): CatActor | undefined {
    return this.list.get(id);
  }

  /** P4-008: a moving cat (Shiro, the kitten) on the region's cat nav. Null when the id is taken. */
  spawnWalker(spec: CatWalkerSpawn): CatWalker | null {
    if (this.walkersById.has(spec.id) || this.list.has(spec.id)) return null;
    const w = new CatWalker(spec, () => this.nav, this.physics);
    this.scene.add(w.object);
    this.walkersById.set(spec.id, w);
    return w;
  }

  walker(id?: string): CatWalker | undefined {
    return id ? this.walkersById.get(id) : this.walkersById.values().next().value;
  }

  get walkers(): IterableIterator<CatWalker> {
    return this.walkersById.values();
  }

  /**
   * P4-009: Shiro's hunter brain on the moving cat `id` (made on first use), started in `state` (stalk: he knows where Haru
   * is). Null without that walker or the runtime's hunter env.
   */
  hunt(id: string, state: ShiroState = 'stalk', known?: Vec3Tuple): ShiroHunter | null {
    const w = this.walkersById.get(id);
    if (!w || !this.shiroEnv) return null;
    let h = this.huntersById.get(id);
    if (!h) {
      h = new ShiroHunter(w, () => this.nav, this.bus, this.shiroEnv);
      this.huntersById.set(id, h);
    }
    w.frozen = false;
    h.start(state, known);
    return h;
  }

  /** P4-009: a hunter is after the rat (any state but off or done): the hide verb is offered as with a guard about. */
  hunting(): boolean {
    for (const h of this.huntersById.values()) if (h.state !== 'idle' && h.state !== 'caught') return true;
    for (const m of this.marketById.values()) if (m.brain.hunting && m.state !== 'caught') return true;
    return false;
  }

  /**
   * P5-022: the hired market cat (the `market` look) at its post, or lurking at `lurk` until the ambush trigger. Null when
   * the id is taken or there is no sensing env yet.
   */
  spawnMarket(spec: MarketCatSpawn): MarketCat | null {
    const env = this.shiroEnv;
    if (!env) return null;
    const start = spec.lurk ?? spec.post;
    const w = this.spawnWalker({ id: spec.id, look: 'market', at: [...start.at], yaw: start.yaw });
    if (!w) return null;
    const m = new MarketCat(w, spec, () => this.nav, this.bus, env);
    this.marketById.set(spec.id, m);
    return m;
  }

  market(id?: string): MarketCat | undefined {
    return id ? this.marketById.get(id) : this.marketById.values().next().value;
  }

  marketInfo(id?: string): MarketCatInfo[] {
    const out: MarketCatInfo[] = [];
    for (const m of this.marketById.values()) if (!id || m.id === id) out.push(m.info());
    return out;
  }

  /**
   * P5-022 the food lure: the scraps lying now. Every market cat that is not hunting and not busy with a scrap takes the
   * nearest fresh scrap within 6 m (`lureTakes`) and goes to eat it; the cats' eat, ate and leave events keep each scrap's
   * takers and eaters. Shiro (a hunter) is never turned. Returns the ids each scrap turned this step.
   */
  lure(scraps: readonly FishScrap[]): Array<{ scrap: string; cats: string[] }> {
    const out: Array<{ scrap: string; cats: string[] }> = [];
    const byId = new Map(scraps.map((s) => [s.id, s]));
    for (const m of this.marketById.values()) {
      for (const e of m.scrapEvents) {
        const sc = byId.get(e.scrap);
        if (!sc) continue;
        if (e.type === 'eat') sc.startEating(m.id);
        else if (e.type === 'ate') sc.finish(m.id);
        else sc.drop(m.id);
      }
      m.scrapEvents.length = 0;
      const b = m.brain;
      // Its scrap is no longer on the floor: back to its post.
      if (b.scrap && !byId.has(b.scrap.id)) b.scrapGone(b.scrap.id);
      if (m.walker.frozen) continue;
      const me = { id: m.id, pos: m.walker.pos, hunting: b.hunting, busy: !b.lurable };
      let best: FishScrap | null = null;
      let bd = Infinity;
      for (const sc of scraps) {
        if (sc.gone || !lureTakes(me, sc)) continue;
        const d = Math.hypot(sc.at[0] - me.pos[0], sc.at[2] - me.pos[2]);
        if (d < bd) {
          bd = d;
          best = sc;
        }
      }
      if (best && m.lure({ id: best.id, at: best.at })) {
        best.take(m.id);
        const row = out.find((r) => r.scrap === best.id);
        if (row) row.cats.push(m.id);
        else out.push({ scrap: best.id, cats: [m.id] });
      }
    }
    return out;
  }

  hunter(id?: string): ShiroHunter | undefined {
    return id ? this.huntersById.get(id) : this.huntersById.values().next().value;
  }

  /** P4-009: takes the hunter brain off a walker (it stands where it is, a plain moving cat again). */
  stopHunt(id: string): boolean {
    const h = this.huntersById.get(id);
    if (!h) return false;
    h.stop();
    h.dispose();
    this.huntersById.delete(id);
    return true;
  }

  hunterInfo(id?: string): ShiroInfo[] {
    const out: ShiroInfo[] = [];
    for (const h of this.huntersById.values()) if (!id || h.id === id) out.push(h.info());
    return out;
  }

  removeWalker(id: string): boolean {
    const w = this.walkersById.get(id);
    if (!w) return false;
    this.huntersById.get(id)?.dispose();
    this.huntersById.delete(id);
    this.marketById.get(id)?.dispose();
    this.marketById.delete(id);
    w.dispose();
    this.walkersById.delete(id);
    return true;
  }

  walkerInfo(id?: string): CatWalkerInfo[] {
    const out: CatWalkerInfo[] = [];
    for (const w of this.walkersById.values()) if (!id || w.spec.id === id) out.push(w.info());
    return out;
  }

  /** P2-025: takes one cat out (a mission's remover). Not from inside the cats' own step. */
  remove(id: string): boolean {
    const c = this.list.get(id);
    if (!c) return false;
    c.dispose();
    this.list.delete(id);
    return true;
  }

  get cats(): IterableIterator<CatActor> {
    return this.list.values();
  }

  get count(): number {
    return this.list.size;
  }

  step(dt: number): void {
    for (const c of this.list.values()) c.step(dt, this.env);
    // P4-009: a hunter senses and orders before its walker moves.
    for (const h of this.huntersById.values()) h.step(dt);
    for (const m of this.marketById.values()) m.step(dt);
    for (const w of this.walkersById.values()) w.step(dt);
  }

  sync(alpha: number): void {
    for (const c of this.list.values()) c.sync(alpha);
    for (const w of this.walkersById.values()) w.sync(alpha);
  }

  info(id?: string): CatInfo[] {
    const out: CatInfo[] = [];
    for (const c of this.list.values()) if (!id || c.spec.id === id) out.push(c.info());
    return out;
  }

  /**
   * P4-007: a pepper puff: every cat standing in it that has not breathed it yet sneezes and is blind `seconds`. A moving cat
   * (Shiro) in it gets the `ai:sneeze` event (kind `walker`) and its sound: how he reacts is the Shiro hunter task (P4-009).
   */
  pepper(puff: { id: string; at: Vec3Tuple; contains(feet: Vec3Tuple): boolean; touch(id: string): boolean }, seconds: number): string[] {
    const out: string[] = [];
    for (const c of this.list.values()) {
      if (!puff.contains(c.pos) || !puff.touch(c.spec.id)) continue;
      if (c.pepper(seconds, puff.id, puff.at)) out.push(c.spec.id);
    }
    for (const w of this.walkersById.values()) {
      if (!puff.contains(w.pos) || !puff.touch(w.spec.id)) continue;
      this.bus.emit('sfx:play', { id: 'sfx_cat_sneeze', pos: [w.pos[0], w.pos[1] + 0.2, w.pos[2]] });
      this.bus.emit('ai:sneeze', { id: w.spec.id, kind: 'walker', pos: [...w.pos], seconds, puff: puff.id });
      // P4-009: Shiro is blind 3 s (he loses his lock), then searches.
      this.huntersById.get(w.spec.id)?.pepper(seconds);
      // P5-022: a market cat is blind 3 s too, then goes back to its post.
      this.marketById.get(w.spec.id)?.pepper(seconds);
      out.push(w.spec.id);
    }
    return out;
  }

  /**
   * P4-007: the firecracker went off: sleeping cats wake, awake ones look at the spot (`CatActor.hearBang`). Moving cats are
   * listed (`did: 'none'`) for the Shiro hunter task (P4-009), which decides what he does.
   */
  bang(at: Vec3Tuple, radius: number): Array<{ id: string; kind: 'cat' | 'walker'; did: 'look' | 'wake' | 'none'; dist: number }> {
    const out: Array<{ id: string; kind: 'cat' | 'walker'; did: 'look' | 'wake' | 'none'; dist: number }> = [];
    for (const c of this.list.values()) {
      const h = c.hearBang(at, radius);
      if (h) out.push({ id: c.spec.id, kind: 'cat', did: h.did, dist: Number(h.dist.toFixed(2)) });
    }
    for (const w of this.walkersById.values()) {
      // P4-009: Shiro looks at the bang 2 s.
      const h = this.huntersById.get(w.spec.id);
      if (h) {
        const r = h.hearBang(at, radius);
        if (r) out.push({ id: w.spec.id, kind: 'walker', did: r.did, dist: Number(r.dist.toFixed(2)) });
        continue;
      }
      // P5-022: a market cat looks at the bang 2 s (it leaves a scrap for it).
      const m = this.marketById.get(w.spec.id);
      if (m) {
        const r = m.hearBang(at, radius);
        if (r) out.push({ id: w.spec.id, kind: 'walker', did: r.did, dist: Number(r.dist.toFixed(2)) });
        continue;
      }
      const d = Math.hypot(at[0] - w.pos[0], at[1] - w.pos[1], at[2] - w.pos[2]);
      if (d <= radius * CAT.hearing) out.push({ id: w.spec.id, kind: 'walker', did: 'none', dist: Number(d.toFixed(2)) });
    }
    return out;
  }

  /**
   * P2-065: some cat has the rat in its sight now (eyes open, a sight rate over the notice floor). Cats see in the dark, so
   * the light gem's Hidden does not hide the rat from them: the HUD says so on the gem while this is true.
   */
  watching(): boolean {
    for (const c of this.list.values()) if (c.seesRat) return true;
    for (const h of this.huntersById.values()) if (h.seesRat) return true;
    for (const m of this.marketById.values()) if (m.seesRat) return true;
    return false;
  }

  /** HUD eyes (`EyeSource`): one per cat, with a guard-like state so the eye reads the same. */
  eyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; music?: string; pulse?: number }> {
    const out: Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; music?: string; pulse?: number }> = [...this.list.values()].map((c) => {
      const i = c.info();
      return { id: i.id, state: i.eye.state, meter: i.eye.meter, pos: c.pos };
    });
    // P4-009: Shiro's eye (red in a chase); `music` is the state the music director reads (chase on the hunt).
    for (const h of this.huntersById.values()) {
      const e = h.eye();
      out.push({ id: h.id, state: e.state, meter: e.meter, pos: [...h.walker.pos], music: e.music, ...(e.pulse ? { pulse: e.pulse } : {}) });
    }
    // P5-022: the market cats' eyes.
    for (const m of this.marketById.values()) {
      const e = m.eye();
      out.push({ id: m.id, state: e.state, meter: e.meter, pos: [...m.walker.pos], music: e.music, ...(e.pulse ? { pulse: e.pulse } : {}) });
    }
    return out;
  }

  dispose(): void {
    for (const c of this.list.values()) c.dispose();
    this.list.clear();
    for (const h of this.huntersById.values()) h.dispose();
    this.huntersById.clear();
    for (const m of this.marketById.values()) m.dispose();
    this.marketById.clear();
    this.offAmbush();
    this.offTurn();
    for (const w of this.walkersById.values()) w.dispose();
    this.walkersById.clear();
  }
}

/** The cat's archetype row (sight) for reference in docs and tests. */
export const CAT_SIGHT = ARCHETYPES.cat;
