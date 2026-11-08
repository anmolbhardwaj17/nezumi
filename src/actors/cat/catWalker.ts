import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { KinematicBody, PhysicsWorld } from '../../physics/world';
import { SkinnedOccluder, type ActorOccluder } from '../../render/actorOccluders';
import type { CatNav, CatPath } from '../../world/nav/catNav';
import { catBodyPlan, CatGaitClock, copyPlan, emptyPaws, emptyPlan, gaitRig, lerpPlan, pinPlan, solvePlan, type CatBodyInput, type CatBodyPlan, type CatGaitRig, type CatPawStates, type LegId } from './catGait';
import type { CatLook } from './catLook';
import { CatModel } from './catModel';
import { CAT_SPEED, CatMover, type CatGaitWant, type CatHopDrive, type CatMoverState } from './catMover';
import { emptyCatPose, type CatPose } from './catPoses';

/**
 * P4-008: a moving cat (Shiro, the kitten) in the world: the model on the standing rig, a `CatMover` on the region's cat
 * nav, the gait clock and the body pose (`catGait.ts`), a kinematic cylinder so the rat walks round him. No senses yet:
 * the hunter brain (P4-009) gives it orders (`go`); scenarios and stills use the debug staging (`stage`). Stepped by
 * `CatSystem` with the sleeping cats.
 */
export interface CatWalkerSpawn {
  id: string;
  look: Exclude<CatLook, 'tabby'>;
  at: Vec3Tuple;
  yaw: number;
  seed?: number;
  /** P6-028: the wet coat (`CatModelOptions.wet`), and no shadow cast. */
  wet?: boolean;
  shadow?: boolean;
}

export interface CatWalkerInfo {
  id: string;
  look: CatLook;
  pos: Vec3Tuple;
  yaw: number;
  speed: number;
  mode: CatMoverState['mode'];
  progress: number;
  gait: CatGaitWant;
  surface: string | null;
  done: boolean;
  /** What it is flying now (prep, air, land), and every link flown since the last order. */
  flight: { kind: string; link?: string; from: Vec3Tuple; to: Vec3Tuple; rise: number; dist: number } | null;
  flown: CatMover['flown'];
  /** The last order's path (quoted by scenarios): moves with their gaps and rises, or why there is none. */
  path: { found: boolean; reason?: string; needs?: string[]; moves: Array<{ via: string; to: Vec3Tuple; surface: string; gap?: number; rise?: number; link?: string }> } | null;
  paws: Record<string, { toe: Vec3Tuple; stance: boolean }>;
  frozen: boolean;
  age: number;
  /** P4-035: the pin's weight (0 none, 1 the paw down). */
  pin: number;
}

const COLLIDER = { radius: 0.13, height: 0.3 };
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const r3 = (v: Vec3Tuple): Vec3Tuple => [+v[0].toFixed(3), +v[1].toFixed(3), +v[2].toFixed(3)];
/** Pose blend at a change of mode (s): a stand to a walk, the crouch into the air, the landing back to a walk. */
const MODE_BLEND = 0.12;
/** P4-035: the pin's paw comes down (and lifts off) over this (s). */
const PIN_EASE = 0.35;

export class CatWalker {
  readonly model: CatModel;
  readonly mover: CatMover;
  readonly object = new THREE.Group();
  private readonly G: CatGaitRig;
  private readonly clock = new CatGaitClock();
  private readonly pose: CatPose = emptyCatPose();
  private readonly target = emptyPlan();
  private readonly from = emptyPlan();
  private readonly drawn = emptyPlan();
  private blendT = 1;
  private lastMode: CatMoverState['mode'] = 'stand';
  private narrow = 0;
  private readonly paws: CatPawStates = emptyPaws();
  private prev: Vec3Tuple;
  private prevYaw: number;
  private age = 0;
  private readonly body: KinematicBody | null;
  private readonly seed: number;
  private lastPath: CatPath | null = null;
  private state: CatMoverState;
  /** Debug stills: the pose is held (the loop does not step it). */
  frozen = false;
  /** The head's look at (relative to the body), for the brain and stills. */
  look: { yaw: number; pitch: number; neck?: number } | null = null;
  /** P4-009: the pounce tell in the crouch (0..1, eased toward `tellWant`) and a forced tail flick (0..1). */
  tellWant = 0;
  private tell = 0;
  flick = 0;
  /** P4-009: pupils (1 resting, under 0.5 slits on the hunt). */
  pupil = 1.1;
  /** P4-009: eye opening over the look's calm lids (0..1 more), e.g. wide in the tell. */
  eyeWide = 0;
  /**
   * P4-035: a fore paw held down on a world point (Shiro's pin in CH3_end), null lets go. The paw comes down and lifts off
   * over `PIN_EASE` while the walker steps (`pinWeight`).
   */
  pin: { leg: LegId; at: Vec3Tuple } | null = null;
  private pinK = 0;
  private pinLast: { leg: LegId; at: Vec3Tuple } | null = null;
  /**
   * P6-028: an owner's pose over the gait (the boss clips, `ShiroBossActor`): `planHook` may replace the plan before the pin and the mode blend,
   * `poseHook` adjusts the solved pose. Null on every other cat.
   */
  planHook: ((plan: CatBodyPlan, dt: number) => void) | null = null;
  poseHook: ((pose: CatPose) => void) | null = null;

  constructor(
    readonly spec: CatWalkerSpawn,
    private readonly nav: () => CatNav | null,
    physics: PhysicsWorld | null,
  ) {
    this.model = new CatModel({ look: spec.look, ...(spec.wet ? { wet: true } : {}), ...(spec.shadow === false ? { shadow: false } : {}) });
    this.G = gaitRig(this.model.look.rig);
    this.mover = new CatMover(spec.at, spec.yaw);
    this.object.name = `cat:${spec.id}`;
    this.object.add(this.model.object);
    this.prev = [...spec.at];
    this.prevYaw = spec.yaw;
    this.seed = spec.seed ?? spec.at[0] * 2.3 + spec.at[2] * 1.7;
    this.body = physics ? physics.createKinematicCylinder([spec.at[0], spec.at[1], spec.at[2]], COLLIDER.radius, COLLIDER.height) : null;
    this.state = this.mover.state();
    this.computePose(0, true);
    this.sync(1);
  }

  get pos(): Vec3Tuple {
    return this.mover.pos;
  }

  get yaw(): number {
    return this.mover.yaw;
  }

  private occ: ActorOccluder | null = null;
  /** P2-159: its body as bone space boxes for the follow camera's see-through check. */
  get occluder(): ActorOccluder {
    if (!this.occ) this.occ = { id: `cat:${this.spec.id}`, root: this.object, fit: new SkinnedOccluder(this.model.mesh) };
    return this.occ;
  }

  /** An order: go to `to` on the cat nav at a gait. Returns the path (found or why not). */
  go(to: Vec3Tuple, gait: CatGaitWant = 'walk'): CatPath {
    const nav = this.nav();
    const path = nav ? nav.path(this.mover.pos, to) : { found: false, steps: [], cost: 0, reason: 'no cat nav in this region' };
    this.lastPath = path;
    this.mover.follow(path, gait);
    return path;
  }

  /** P4-009: crouch where it stands (Shiro's ambush and the pounce tell), turning to `faceYaw`; `tell` 0..1. */
  crouch(faceYaw: number | null, tell = 0): void {
    this.mover.crouch(faceYaw);
    this.tellWant = tell;
  }

  /** P4-009: the pounce leap from where it stands to `to`. */
  leap(to: Vec3Tuple): { time: number; from: Vec3Tuple; to: Vec3Tuple } {
    const f = this.mover.leap(to);
    this.tellWant = 0;
    this.lastPath = null;
    return { time: f.arc.time, from: f.from, to: f.to };
  }

  /** P4-009: stop where it is (out of a crouch too), turning on the spot to `faceYaw` when given. */
  halt(faceYaw: number | null = null): void {
    this.mover.stand(faceYaw);
    this.tellWant = 0;
  }

  /**
   * P4-009 debug stills: from `at` facing `yaw`, crouched (`tell` 0 the ambush wait, 1 the pounce tell) for `seconds` of
   * fixed steps, held. Deterministic.
   */
  stageCrouch(at: Vec3Tuple, yaw: number, tell: number, seconds: number, dt = 1 / 60): void {
    this.place(at, yaw);
    this.age = 0;
    this.tell = 0;
    this.crouch(yaw, tell);
    let t = 0;
    while (t + dt <= seconds + 1e-9) {
      this.age += dt;
      this.advance(dt);
      t += dt;
    }
    this.prev = [...this.mover.pos];
    this.prevYaw = this.mover.yaw;
    this.frozen = true;
  }

  /** Puts it somewhere standing still, no order. */
  place(at: Vec3Tuple, yaw: number): void {
    const nav = this.nav();
    this.mover.place(at, yaw, nav?.surfaceAt(at)?.id ?? null);
    this.prev = [...at];
    this.prevYaw = yaw;
    this.lastPath = null;
    this.state = this.mover.state();
    this.computePose(0, true);
    this.body?.setFeet(at[0], at[1], at[2]);
  }

  step(dt: number): void {
    this.prev = [...this.mover.pos];
    this.prevYaw = this.mover.yaw;
    if (this.frozen) return;
    this.age += dt;
    this.advance(dt);
    const p = this.mover.pos;
    this.body?.setFeet(p[0], p[1], p[2]);
  }

  /**
   * P4-011: one step driven from outside instead of `step` (the kitten on its leader's trail): the feet are put at `pos`
   * facing `yaw`, `hold` keeps a held pose (sit, curl asleep), `hop` poses a hop in progress. The gait clock and the body
   * pose run as in `step`.
   */
  drive(pos: Vec3Tuple, yaw: number, dt: number, o: { hold?: 'sit' | 'curl' | null; hop?: CatHopDrive | null } = {}): void {
    this.prev = [...this.mover.pos];
    this.prevYaw = this.mover.yaw;
    if (this.frozen) return;
    this.age += dt;
    this.mover.drive(pos, yaw, dt, o);
    this.state = this.mover.state();
    this.afterMove(dt);
    this.body?.setFeet(pos[0], pos[1], pos[2]);
  }

  /** One step of the mover, the gait clock and the pose (no physics). */
  private advance(dt: number): void {
    this.state = this.mover.step(dt);
    this.afterMove(dt);
  }

  private afterMove(dt: number): void {
    const s = this.state;
    // P4-035: the pin eases in and out (its last point is kept for the lift off).
    if (this.pin) this.pinLast = { leg: this.pin.leg, at: [...this.pin.at] };
    this.pinK = Math.max(0, Math.min(1, this.pinK + (this.pin ? dt : -dt) / PIN_EASE));
    if (this.pinK === 0 && !this.pin) this.pinLast = null;
    // P4-009: the tell eases in fast and out at once when it leaves the crouch.
    const tw = s.mode === 'crouch' ? this.tellWant : 0;
    this.tell = tw > this.tell ? Math.min(tw, this.tell + dt / 0.12) : tw;
    // The clock runs on the feet's distance; turning on the spot shuffles the paws round.
    this.clock.advance(s.mode === 'turn' ? Math.abs(s.turn) * dt * 0.09 : s.moved, Math.max(s.speed, s.mode === 'turn' ? 0.4 : 0), this.model.look.scale, this.model.look.stride ?? 1);
    // The surface under the feet now (the nav's rectangles; a ledge over the floor wins by height).
    // The paws go into one line as the forepaws reach a ledge (a point a stride ahead of the feet) and stay so while on it.
    const grounded = s.mode === 'move' || s.mode === 'stand' || s.mode === 'turn';
    const nav = this.nav();
    const at = (k: number): Vec3Tuple => [s.pos[0] + Math.sin(s.yaw) * k, s.pos[1], s.pos[2] + Math.cos(s.yaw) * k];
    // Ahead of the fore paws, under the feet, and back under the hind paws (they leave the ledge last).
    const want = grounded && nav && [0.14, 0, -0.2].some((k) => nav.surfaceAt(at(k), 0.01)?.ledge) ? 1 : 0;
    this.narrow += (want - this.narrow) * Math.min(1, dt * 10);
    this.computePose(dt, false);
  }

  private computePose(dt: number, snap: boolean): void {
    const s = this.state;
    const moving = s.mode === 'move' || s.mode === 'turn';
    const inp: CatBodyInput = {
      mode: moving ? 'move' : (s.mode as CatBodyInput['mode']),
      t: s.progress,
      speed: s.mode === 'turn' ? 0.4 : s.speed,
      weights: this.mover.weights(),
      phases: this.clock.phase,
      vy: s.vy,
      jump: s.flight ? { kind: s.flight.kind === 'walk' ? 'leap' : s.flight.kind, rise: s.flight.rise, dist: s.flight.dist } : null,
      narrow: this.narrow,
      turn: s.turn,
      life: this.age,
      seed: this.seed,
      scale: this.model.look.scale,
      strideMul: this.model.look.stride ?? 1,
      pupil: this.pupil,
      // Wider in the air and on a landing (attention), the look's calm lids otherwise.
      eyeOpen: Math.min(1, (s.mode === 'air' || s.mode === 'prep' ? this.model.look.eyeOpen + 0.2 : this.model.look.eyeOpen) + this.eyeWide),
      look: this.look,
      tell: this.tell,
      flick: this.flick,
    };
    catBodyPlan(this.G, inp, this.target);
    this.planHook?.(this.target, dt);
    if (this.pinK > 0 && this.pinLast) {
      const k = this.pinK * this.pinK * (3 - 2 * this.pinK);
      pinPlan(this.target, this.pinLast.leg, this.toCat(this.pinLast.at), k);
    }
    const group = (m: string): string => (m === 'turn' ? 'move' : m);
    if (snap) {
      copyPlan(this.drawn, this.target);
      this.blendT = 1;
    } else {
      // A change of mode eases the body and the paw goals from where they were drawn; the legs are solved after, so a
      // planted paw stays planted through the blend.
      if (group(s.mode) !== group(this.lastMode)) {
        copyPlan(this.from, this.drawn);
        this.blendT = 0;
      }
      this.blendT = Math.min(1, this.blendT + dt / MODE_BLEND);
      if (this.blendT >= 1) copyPlan(this.drawn, this.target);
      else lerpPlan(this.drawn, this.from, this.target, this.blendT * this.blendT * (3 - 2 * this.blendT));
    }
    this.lastMode = s.mode;
    solvePlan(this.G, this.drawn, this.pose, this.paws);
    this.poseHook?.(this.pose);
  }

  /** P6-028: poses it again now, with no time passing (an owner's hook changed). */
  repose(): void {
    this.computePose(0, true);
  }

  /**
   * Debug staging (frame sequences): from `at` facing `yaw`, an order to `to` at `gait`, run `seconds` of fixed steps
   * (the last one partial) and hold that pose. Deterministic: the same call poses the same cat.
   */
  stage(at: Vec3Tuple, yaw: number, to: Vec3Tuple | null, gait: CatGaitWant, seconds: number, dt = 1 / 60): CatPath | null {
    this.place(at, yaw);
    this.age = 0;
    this.tell = 0;
    for (const g of ['walk', 'stalk', 'run'] as const) this.clock.phase[g] = 0;
    const path = to ? this.go(to, gait) : null;
    let t = 0;
    while (t + dt <= seconds + 1e-9) {
      this.age += dt;
      this.advance(dt);
      t += dt;
    }
    const rest = seconds - t;
    if (rest > 1e-6) {
      this.age += rest;
      this.advance(rest);
    }
    this.prev = [...this.mover.pos];
    this.prevYaw = this.mover.yaw;
    this.frozen = true;
    const p = this.mover.pos;
    this.body?.setFeet(p[0], p[1], p[2]);
    return path;
  }

  /** P4-035: the pin's weight now (0 lifted, 1 down). */
  get pinWeight(): number {
    return this.pinK;
  }

  /** A world point in cat space (x its left, y up from the feet, z forward; the look's scale undone). */
  private toCat(p: Vec3Tuple): [number, number, number] {
    const o = this.mover.pos;
    const y = this.mover.yaw;
    const s = this.model.look.scale;
    const dx = p[0] - o[0];
    const dz = p[2] - o[2];
    return [(dx * Math.cos(y) - dz * Math.sin(y)) / s, (p[1] - o[1]) / s, (dx * Math.sin(y) + dz * Math.cos(y)) / s];
  }

  sync(alpha: number): void {
    const a = Math.max(0, Math.min(1, alpha));
    const p = this.mover.pos;
    this.object.position.set(this.prev[0] + (p[0] - this.prev[0]) * a, this.prev[1] + (p[1] - this.prev[1]) * a, this.prev[2] + (p[2] - this.prev[2]) * a);
    this.object.rotation.y = this.prevYaw + wrap(this.mover.yaw - this.prevYaw) * a;
    this.model.apply(this.pose);
  }

  info(): CatWalkerInfo {
    const s = this.state;
    const f = s.flight;
    const P = this.lastPath;
    const paws: CatWalkerInfo['paws'] = {};
    for (const [k, v] of Object.entries(this.paws)) paws[k] = { toe: r3(v.toe), stance: v.stance };
    return {
      id: this.spec.id,
      look: this.spec.look,
      pos: r3(this.mover.pos),
      yaw: +this.mover.yaw.toFixed(3),
      speed: +s.speed.toFixed(3),
      mode: s.mode,
      progress: +s.progress.toFixed(3),
      gait: this.mover.gait,
      surface: s.surface,
      done: !this.mover.busy,
      flight: f ? { kind: f.kind, ...(f.link ? { link: f.link } : {}), from: r3(f.from), to: r3(f.to), rise: +f.rise.toFixed(3), dist: +f.dist.toFixed(3) } : null,
      flown: this.mover.flown.map((x) => ({ ...x, from: r3(x.from), to: r3(x.to) })),
      path: P
        ? {
            found: P.found,
            ...(P.reason ? { reason: P.reason } : {}),
            ...(P.needs ? { needs: P.needs } : {}),
            moves: P.steps.map((st) => ({ via: st.via, to: r3(st.pos), surface: st.surface, ...(st.gap !== undefined ? { gap: st.gap } : {}), ...(st.rise !== undefined ? { rise: st.rise } : {}), ...(st.link ? { link: st.link } : {}) })),
          }
        : null,
      paws,
      frozen: this.frozen,
      age: +this.age.toFixed(3),
      pin: +this.pinK.toFixed(3),
    };
  }

  /** World position of the toe of a leg (from the posed bones), for contact probes. */
  toeWorld(leg: 'LF' | 'RF' | 'LH' | 'RH', out = new THREE.Vector3()): THREE.Vector3 {
    const bone = this.model.bone(leg[1] === 'F' ? `wrist${leg[0]}` : `hock${leg[0]}`);
    const rig = this.model.look.rig;
    const name = bone.name.slice(4);
    const bh = rig.bones.find((b) => b.name === name)?.head ?? [0, 0, 0];
    const t = rig.toes[leg];
    this.object.updateMatrixWorld(true);
    return out.set(t[0] - bh[0], t[1] - bh[1], t[2] - bh[2]).applyMatrix4(bone.matrixWorld);
  }

  dispose(): void {
    this.body?.dispose();
    this.model.dispose();
    this.object.removeFromParent();
  }
}

/** Speeds for docs and tests. */
export const CAT_WALKER_SPEED = CAT_SPEED;
