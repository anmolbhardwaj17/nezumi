import * as THREE from 'three';
import { HEAD_SHARES, type BonePose } from './clips/rig';
import { FOOT_GAITS, FootPlanner, isFront, type GroundFn, type GroundHit, type Vec3 } from './feet';
import { contactWorld, LegSolver, legDefs, REACH, type LegBones, type LegDef } from './footIk';
import { solveGait, type RatState } from './gait';
import type { RatModel } from './ratModel';

/**
 * The foot IK layer of the rat (P2-054): the foot planner (`feet.ts`) plants each foot at a world point found by a short
 * ray down, the body adapts its hips and shoulders to where the feet stand (ramps, steps), and the leg solver
 * (`footIk.ts`) bends every leg onto its foot. Owned by `RatAnimator`; `plan` and `adaptBody` run before the clips,
 * `solve` after `writeBones`. A `SlideMeter` (debug) measures how far each planted foot drifts per step.
 */

/** States whose legs the IK drives (feet on the ground). Climb, gnaw and air keep their posed legs. */
const IK_STATES: ReadonlySet<RatState> = new Set(['idle', 'walk', 'sneak', 'run', 'carry']);
/** IK fades in and out over this long (s). */
const IK_FADE = 0.1;
/** Body adapt: how fast the hips and shoulders follow the feet (1/s), and the largest pitch the feet may set (rad). */
const ADAPT = { rate: 22, maxPitch: 0.6, maxLift: 0.06 } as const;
/** A girdle sits down into planted feet it cannot reach by up to `max` (m at scale 1); the dip eases out over `ease` s. */
const SIT = { max: 0.02, ease: 0.08 } as const;
const AXIS_X = new THREE.Vector3(1, 0, 0);
/** Share of the body's ground pitch the head takes back (it stays nearer level than the body). */
const HEAD_LEVEL = 0.6;
/** Landings stay inside this share of the leg's reach (the girdle still moves a little before the foot is down). */
const LAND_REACH = 1.0;
/** Girdle roll on uneven ground: the share of a left/right step taken by tilting the girdle, and the largest tilt (rad). */
const ROLL = { share: 0.6, max: 0.35 } as const;
/** Body frame z (m at scale 1) of the points under the belly that the body keeps clear of, and the belly's height over the feet per gait. */
const BELLY_SAMPLES = [-0.035, -0.015, 0.005, 0.02] as const;
const BELLY_CLEAR: Partial<Record<RatState, number>> = { idle: 0.012, walk: 0.009, carry: 0.009, sneak: 0.004, run: 0.009 };
/**
 * The gallop's body motion (P2-055, m at scale 1): each girdle rises `lift` while both its feet are in the air and sits
 * down on them while they are planted (the bound's see-saw), and the body surges `surge` back and forth twice a stride so
 * each pair of feet stays under its girdle a little longer (it slows over the planted feet and shoots forward in the
 * flight). `at` puts the slowest moments at the middle of the front and the hind stance.
 */
/** Rest z of the haunch lobes' centre (ratShape TORSO), m at scale 1. */
const HAUNCH_Z = -0.055;
export const GALLOP_BODY = { lift: 0.012, surge: 0.007, at: -0.16 } as const;

/** Flat ground at the rat's own height (the default when no ground query is given). */
export function flatGround(y: () => number): GroundFn {
  const hit: GroundHit = { y: 0, nx: 0, ny: 1, nz: 0 };
  return () => {
    hit.y = y();
    return hit;
  };
}

export interface StepRecord {
  foot: number;
  /** Largest distance of the contact from where it landed while planted (m, world). */
  drift: number;
  /** Where it landed (world). */
  at: Vec3;
  /** Frames the foot was planted (a step is counted from 2 frames). */
  frames: number;
}

/** Measures foot slide per planted step from the posed bones (after the IK), only while the IK owns the legs fully. */
export class SlideMeter {
  readonly steps: StepRecord[] = [];
  private readonly open: Array<{ start: THREE.Vector3; drift: number; frames: number; plant: Vec3 } | null> = [null, null, null, null];
  enabled = true;

  sample(i: number, stance: boolean, full: boolean, plant: Vec3, actual: THREE.Vector3): void {
    const o = this.open[i];
    if (!stance || !full) {
      if (o && o.frames >= 2) this.steps.push({ foot: i, drift: o.drift, at: { ...o.plant }, frames: o.frames });
      this.open[i] = null;
      return;
    }
    if (!o || o.plant.x !== plant.x || o.plant.z !== plant.z) {
      if (o && o.frames >= 2) this.steps.push({ foot: i, drift: o.drift, at: { ...o.plant }, frames: o.frames });
      this.open[i] = { start: actual.clone(), drift: 0, frames: 1, plant: { ...plant } };
      return;
    }
    o.drift = Math.max(o.drift, o.start.distanceTo(actual));
    o.frames++;
  }

  clear(): void {
    this.steps.length = 0;
    this.open.fill(null);
  }
}

export class RatLocomotion {
  readonly planner = new FootPlanner();
  readonly legs: LegDef[];
  readonly bones: LegBones[];
  readonly strain = [0, 0, 0, 0];
  /** Smoothed IK weight (0 posed legs, 1 the IK owns them). */
  weight = 0;
  /** Ground query (world); null is flat ground at the rat's own height. */
  ground: GroundFn | null = null;
  meter: SlideMeter | null = null;
  /** World velocity and yaw rate of the body, from its own motion (smoothed). */
  readonly vel = new THREE.Vector3();
  yawRate = 0;
  /** Smoothed girdle heights over the body's floor (m, world) from the feet: hind, front. */
  liftH = 0;
  liftF = 0;
  private absH = 0;
  private absF = 0;
  private raise = 0;
  /** Girdle rolls (rad, + lifts the left side): hips, shoulders. */
  rollH = 0;
  rollF = 0;
  /** The gallop's girdle lifts (hind, front) and surge this frame (m, world). */
  gaitH = 0;
  gaitF = 0;
  surge = 0;
  private homes: Vec3[] | null = null;
  /** Girdle joints (upper arm, thigh heads) in the body frame: standing, and as posed last frame (a bent spine moves them). */
  private girdleRest: Vec3[] = [];
  private readonly girdle: Vec3[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }));
  private girdleValid = false;
  private surgeLast = 0;
  private readonly homeNow: Vec3[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }));
  private readonly girdleW: Vec3[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }));
  private readonly solver = new LegSolver();
  private readonly lastPos = new THREE.Vector3();
  private lastYaw = 0;
  private haveLast = false;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tiltQ = new THREE.Quaternion();
  private readonly need = [0, 0, 0, 0];
  /** Reach left per leg after the last solve (share of the leg). */
  readonly margin = [1, 1, 1, 1];
  private dropH = 0;
  private dropF = 0;
  private readonly flat: GroundFn;
  private planned = false;

  constructor(readonly model: RatModel) {
    this.legs = legDefs(model.skeletonDef);
    this.bones = this.legs.map((d) => ({ upper: model.bone(d.upper), lower: model.bone(d.lower), end: model.bone(d.end), toes: d.toes ? model.bone(d.toes) : null }));
    this.flat = flatGround(() => this.model.object.getWorldPosition(this.tmpV).y);
  }

  private groundFn(): GroundFn {
    return this.ground ?? this.flat;
  }

  /** Home contact spots (body frame, scaled): where each foot stands in the idle pose. */
  homeSpots(): Vec3[] {
    if (this.homes) return this.homes;
    const m = this.model;
    const saved = m.mesh.skeleton.bones.map((b) => [b.position.clone(), b.quaternion.clone()] as const);
    const objSaved = [m.object.position.clone(), m.object.quaternion.clone()] as const;
    m.object.position.set(0, 0, 0);
    m.object.quaternion.identity();
    m.applyPose(solveGait('idle', 0, 0));
    m.object.updateMatrixWorld(true);
    const out = this.legs.map((d, i) => {
      const c = contactWorld(d, (this.bones[i] as LegBones).end, new THREE.Vector3());
      // The contact's own rest height is added back by the solver: the home spot is on the floor under it.
      return { x: c.x, y: 0, z: c.z };
    });
    this.girdleRest = this.bones.map((b) => {
      const p = b.upper.getWorldPosition(new THREE.Vector3());
      return { x: p.x, y: p.y, z: p.z };
    });
    m.mesh.skeleton.bones.forEach((b, i) => {
      const s = saved[i];
      if (!s) return;
      b.position.copy(s[0]);
      b.quaternion.copy(s[1]);
    });
    m.object.position.copy(objSaved[0]);
    m.object.quaternion.copy(objSaved[1]);
    m.object.updateMatrixWorld(true);
    // Left and right homes mirror exactly (the measured ones differ by float noise).
    for (const [a, b] of [
      [0, 1],
      [2, 3],
    ] as const) {
      const pa = out[a] as Vec3;
      const pb = out[b] as Vec3;
      const x = (Math.abs(pa.x) + Math.abs(pb.x)) / 2;
      const z = (pa.z + pb.z) / 2;
      pa.x = Math.sign(pa.x) * x;
      pb.x = Math.sign(pb.x) * x;
      pa.z = pb.z = z;
    }
    this.homes = out;
    return out;
  }

  /**
   * Home spots this frame: the standing ones moved sideways with their girdle (a back bent into a turn carries the
   * shoulders in and the hips out, and the feet land under them, not under the straight body).
   */
  private homesNow(): Vec3[] {
    const homes = this.homeSpots();
    for (let i = 0; i < 4; i++) {
      const h = homes[i] as Vec3;
      const o = this.homeNow[i] as Vec3;
      const g = this.girdle[i] as Vec3;
      const r = this.girdleRest[i] as Vec3;
      o.x = h.x + (this.girdleValid ? g.x - r.x : 0);
      o.y = h.y;
      // Along the body only what the bend moved (a pelvis turned out of a turn carries the outer hip forward); the gallop's
      // surge is left out, it is back to nothing at the middle of each stance, where the foot is aimed.
      o.z = h.z + (this.girdleValid ? Math.max(-0.02, Math.min(0.02, g.z - r.z - this.surgeLast)) : 0);
    }
    return this.homeNow;
  }

  /** Last frame's girdle joints, placed with the body as it stands now (world). */
  private girdlesWorld(): Vec3[] {
    const obj = this.model.object;
    for (let i = 0; i < 4; i++) {
      const g = this.girdle[i] as Vec3;
      this.tmpV.set(g.x, g.y, g.z);
      obj.localToWorld(this.tmpV);
      const o = this.girdleW[i] as Vec3;
      o.x = this.tmpV.x;
      o.y = this.tmpV.y;
      o.z = this.tmpV.z;
    }
    return this.girdleW;
  }

  /** How far ahead of its girdle leg i can set its contact down `drop` below the girdle, flat footed (world m). */
  private readonly reachFwd = (i: number, drop: number): number => {
    const d = this.legs[i] as LegDef;
    const s = this.model.params.scale;
    const L = (d.L1 + d.L2) * REACH * s * LAND_REACH;
    // The heel (wrist) sits behind and a little above the contact when the foot is flat.
    const back = Math.hypot(d.contact.x, d.contact.z) * s;
    const dy = drop - (-d.contact.y) * s;
    return Math.sqrt(Math.max(0, L * L - dy * dy)) + back;
  };

  /**
   * Plans the feet for this frame. `cycle` is the gait position in cycles, `speed` the ground speed the gait follows.
   * `want` is the IK weight the caller wants (state and clips decide); the planner only runs while the IK has weight.
   */
  plan(dt: number, state: RatState, cycle: number, speed: number, want: number): void {
    const m = this.model;
    const obj = m.object;
    obj.updateMatrixWorld(true);
    const pos = obj.getWorldPosition(this.tmpV.set(0, 0, 0)).clone();
    this.tmpQ.setFromRotationMatrix(obj.matrixWorld);
    const yaw = this.tmpE.setFromQuaternion(this.tmpQ, 'YXZ').y;
    const sc = m.params.scale;
    const h = Math.max(1e-4, dt);
    let jumped = false;
    if (this.haveLast) {
      const d = pos.distanceTo(this.lastPos);
      if (d > 0.25 * sc) jumped = true;
      else {
        const k = 1 - Math.exp(-25 * h);
        this.vel.x += ((pos.x - this.lastPos.x) / h - this.vel.x) * k;
        this.vel.y += ((pos.y - this.lastPos.y) / h - this.vel.y) * k;
        this.vel.z += ((pos.z - this.lastPos.z) / h - this.vel.z) * k;
        let dy = yaw - this.lastYaw;
        dy -= Math.PI * 2 * Math.round(dy / (Math.PI * 2));
        this.yawRate += (dy / h - this.yawRate) * k;
      }
    }
    if (jumped || !this.haveLast) {
      this.vel.set(0, 0, 0);
      this.yawRate = 0;
      this.planner.invalidate();
      // A teleport (respawn, a lab lane wrapping round): the world space tail must not be dragged across the gap.
      if (jumped) m.resetTail();
    }
    this.lastPos.copy(pos);
    this.lastYaw = yaw;
    this.haveLast = true;

    const target = IK_STATES.has(state) ? Math.max(0, Math.min(1, want)) : 0;
    const step = h / IK_FADE;
    const before = this.weight;
    this.weight += Math.max(-step, Math.min(step, target - this.weight));
    if (dt <= 0) this.weight = target;
    this.planned = false;
    if (this.weight <= 0) {
      this.planner.invalidate();
      return;
    }
    const g = FOOT_GAITS[state];
    const moving = !!g && state !== 'idle';
    const stride = (g?.stride ?? 0.13) * sc;
    const inp = {
      dt: h,
      state,
      moving,
      cycle,
      rate: moving ? Math.max(0, speed) / stride : 0,
      pos,
      yaw,
      vel: { x: this.vel.x, y: this.vel.y, z: this.vel.z },
      yawRate: this.yawRate,
      homes: this.homesNow(),
      scale: sc,
      ground: this.groundFn(),
      strain: this.strain,
      margin: this.margin,
      // The trot keeps its landings inside the leg's reach; the gallop's surge and see-saw already time its feet.
      ...(this.girdleValid && state !== 'run' ? { girdles: this.girdlesWorld(), reachFwd: this.reachFwd } : {}),
    };
    const fresh = !this.planner.initialised;
    if (!this.planner.initialised) {
      // Coming back to the ground (or the first frame): the feet start where the posed legs put them, on the ground.
      if (before <= 0 && dt > 0) {
        obj.updateMatrixWorld(true);
        const at = this.legs.map((d, i) => {
          const c = contactWorld(d, (this.bones[i] as LegBones).end, new THREE.Vector3());
          return { x: c.x, y: c.y, z: c.z };
        });
        this.planner.reset(inp, at);
      } else this.planner.reset(inp);
    }
    this.planner.update(inp);
    this.planned = true;
    // Girdle heights over the body's floor: between the two feet of the pair, so a leg on a step folds and the other reaches.
    const f = this.planner.feet;
    // Smoothed in world height, so a body that pops up a step (the controller's step up) does not jolt the hips.
    const girdle = (a: number, b: number): number => {
      const ya = (f[a] as { support: number }).support;
      const yb = (f[b] as { support: number }).support;
      const lo = Math.min(ya, yb);
      return lo + (Math.max(ya, yb) - lo) * 0.5;
    };
    const k = 1 - Math.exp(-ADAPT.rate * h);
    const clampL = (x: number): number => Math.max(-ADAPT.maxLift * sc, Math.min(ADAPT.maxLift * sc, x));
    if (fresh) {
      this.absH = girdle(2, 3);
      this.absF = girdle(0, 1);
    }
    this.absH += (girdle(2, 3) - this.absH) * k;
    this.absF += (girdle(0, 1) - this.absF) * k;
    // The belly clears what is under it (a step between the front and the hind feet): ground under the middle of the
    // body against the belly's height over the line of the feet; both girdles rise by what is missing.
    const gf = this.groundFn();
    const belly = (BELLY_CLEAR[state] ?? 0.01) * sc;
    const hm = this.homeSpots();
    const zH = (hm[2] as Vec3).z;
    const zF = (hm[0] as Vec3).z;
    let raise = 0;
    for (const z of BELLY_SAMPLES) {
      const zz = z * sc;
      const g = gf(pos.x + Math.sin(yaw) * zz, pos.z + Math.cos(yaw) * zz, pos.y + 0.06 * sc);
      if (!g) continue;
      // The line of the feet under this point of the belly, between the hind and the front girdle.
      const t = Math.min(1, Math.max(0, (zz - zH) / Math.max(1e-6, zF - zH)));
      const line = this.absH + (this.absF - this.absH) * t;
      raise = Math.max(raise, g.y + 0.003 * sc - (line + belly));
    }
    this.raise += (raise - this.raise) * (raise > this.raise ? 1 : k);
    this.liftH = clampL(this.absH - pos.y + this.raise);
    this.liftF = clampL(this.absF - pos.y + this.raise);
    // Girdle roll: a foot on a step lifts its side of the hips (or shoulders) by a share of the difference, so neither leg
    // has to fold or stretch the whole step.
    const hmR = this.homeSpots();
    const roll = (a: number, b: number): number => {
      const d = (f[a] as { support: number }).support - (f[b] as { support: number }).support;
      const wdt = Math.max(0.01 * sc, Math.abs((hmR[a] as Vec3).x - (hmR[b] as Vec3).x));
      return Math.max(-ROLL.max, Math.min(ROLL.max, Math.atan2(d, wdt) * ROLL.share));
    };
    this.rollH += (roll(2, 3) - this.rollH) * k;
    this.rollF += (roll(0, 1) - this.rollF) * k;
    // Gallop see-saw: a girdle is down while either of its feet is planted (easing in and out over the first and last
    // quarter of the swing) and up in the flight.
    this.gaitH = this.gaitF = this.surge = 0;
    if (state === 'run' && moving) {
      const down = (i: number): number => {
        const q = f[i] as { stance: boolean; s: number };
        if (q.stance) return 1;
        return Math.max(1 - q.s / 0.3, (q.s - 0.7) / 0.3, 0);
      };
      const ease = (x: number): number => x * x * (3 - 2 * x);
      this.gaitH = GALLOP_BODY.lift * sc * (1 - ease(Math.max(down(2), down(3))));
      this.gaitF = GALLOP_BODY.lift * sc * (1 - ease(Math.max(down(0), down(1))));
      this.surge = GALLOP_BODY.surge * sc * Math.sin(Math.PI * 4 * (cycle - GALLOP_BODY.at));
    }
  }

  /** Hips and shoulders follow the planted feet: the body rises, drops and pitches with the ground (base pose, rig units). */
  adaptBody(base: BonePose): void {
    if (!this.planned || this.weight <= 0) return;
    const homes = this.homeSpots();
    const sc = this.model.params.scale;
    const span = Math.max(0.02 * sc, (homes[0] as Vec3).z - (homes[2] as Vec3).z);
    const w = this.weight;
    const lh = this.liftH + this.gaitH;
    const lf = this.liftF + this.gaitF;
    const pitch = Math.max(-ADAPT.maxPitch, Math.min(ADAPT.maxPitch, Math.atan2(lf - lh, span)));
    // Nose up is a negative pitch (positive tips the nose down). The root turns about the hips joint, which sits a little
    // in front of the hind feet, so the hind girdle needs a small extra lift to stay on its feet.
    base.root[0] -= pitch * w;
    // Roll the hips and twist the back so the shoulders take their own roll.
    const ri0 = this.model.rigInfo;
    base.e[ri0.hips * 3 + 2] = (base.e[ri0.hips * 3 + 2] as number) + this.rollH * w;
    const nS = ri0.spine.length;
    for (const b of ri0.spine) base.e[b * 3 + 2] = (base.e[b * 3 + 2] as number) + ((this.rollF - this.rollH) * w) / nS;
    // The head keeps most of its own level when the body tips with the ground (a rat looks ahead, not at its feet).
    const ri = this.model.rigInfo;
    ri.head.forEach((b, k) => {
      base.e[b * 3] = (base.e[b * 3] as number) + pitch * w * HEAD_LEVEL * (HEAD_SHARES[k] ?? 0);
    });
    const hipsZ = this.model.rigInfo.hipsRest[2] * sc;
    const hindZ = (homes[2] as Vec3).z;
    // Nose up (an upslope, the gallop's front in the air, the pelvis tipped up by the arch) swings the haunches down onto
    // the hind feet: lift the body by what the haunch centre would sink, so the feet stay clear of the haunch.
    const tilt = -pitch * w + (base.e[this.model.rigInfo.hips * 3] as number);
    const sink = tilt < 0 ? -Math.sin(tilt) * (hipsZ - HAUNCH_Z * sc) : 0;
    base.offset[1] += ((lh + Math.sin(pitch) * (hipsZ - hindZ)) * w + sink * w) / sc;
    base.offset[2] += (this.surge / sc) * w;
  }

  private solveLegs(): void {
    const feet = this.planner.feet;
    for (let i = 0; i < 4; i++) {
      const f = feet[i] as (typeof feet)[number];
      this.strain[i] = this.solver.solve(this.legs[i] as LegDef, this.bones[i] as LegBones, { pos: f.pos, normal: f.normal, yaw: f.yaw, lift: f.lift, stance: f.stance, curl: f.stance ? 0 : 0.35 * Math.sin(Math.PI * Math.min(1, f.s)), toeFlat: f.stance ? 1 : Math.max(0, 1 - f.s / 0.3) }, this.weight);
      this.need[i] = f.stance ? this.solver.need : 0;
      this.margin[i] = this.solver.margin;
    }
  }

  /**
   * Solves the legs onto the planned feet (after `writeBones`). A planted foot the leg cannot reach pulls its girdle
   * down (the hips and shoulders sit into the planted feet) and the legs are solved again, so it never slides; the dip
   * eases back out over `SIT.ease` s.
   */
  solve(dt = 1 / 60): void {
    if (!this.planned || this.weight <= 0) {
      this.strain.fill(0);
      this.dropH = this.dropF = 0;
      return;
    }
    const m = this.model;
    m.rig.updateMatrixWorld(true);
    const hips = m.bone('hips');
    const q0 = this.tmpQ.copy(hips.quaternion);
    const y0 = hips.position.y;
    this.solveLegs();
    const decay = Math.exp(-Math.max(0, dt) / SIT.ease);
    const needH = Math.max(this.need[2] as number, this.need[3] as number);
    const needF = Math.max(this.need[0] as number, this.need[1] as number);
    // The legs were solved on the pose as written (no dip yet): the need is the whole dip this frame.
    this.dropH = Math.max(needH, this.dropH * decay);
    this.dropF = Math.max(needF, this.dropF * decay);
    this.dropH = Math.min(this.dropH, SIT.max * m.params.scale);
    this.dropF = Math.min(this.dropF, SIT.max * m.params.scale);
    if (this.dropH > 1e-6 || this.dropF > 1e-6) {
      const homes = this.homeSpots();
      const s = m.rig.getWorldScale(this.tmpV).x;
      const span = Math.max(0.02 * s, (homes[0] as Vec3).z - (homes[2] as Vec3).z);
      const tilt = Math.atan2(this.dropF - this.dropH, span) * this.weight;
      // Nose down by the difference, about the hips joint; the thigh joints sit behind it, so they rise a little with it.
      const hipsZ = m.rigInfo.hipsRest[2];
      const thighZ = (this.girdleRest[2] as Vec3).z / m.params.scale;
      hips.position.y = y0 - ((this.dropH * this.weight) / s + Math.sin(tilt) * (hipsZ - thighZ));
      hips.quaternion.copy(q0).premultiply(this.tiltQ.setFromAxisAngle(AXIS_X, tilt));
      m.rig.updateMatrixWorld(true);
      this.solveLegs();
    }
    m.rig.updateMatrixWorld(true);
    const feet = this.planner.feet;
    // Where the girdles stand in the body frame now, for next frame's home spots.
    const obj = m.object;
    for (let i = 0; i < 4; i++) {
      (this.bones[i] as LegBones).upper.getWorldPosition(this.tmpV);
      obj.worldToLocal(this.tmpV);
      const g = this.girdle[i] as Vec3;
      g.x = this.tmpV.x;
      g.y = this.tmpV.y;
      g.z = this.tmpV.z;
    }
    this.girdleValid = true;
    this.surgeLast = this.surge * this.weight;
    if (this.meter?.enabled) {
      const full = this.weight >= 0.999;
      for (let i = 0; i < 4; i++) {
        const f = feet[i] as (typeof feet)[number];
        contactWorld(this.legs[i] as LegDef, (this.bones[i] as LegBones).end, this.tmpV);
        this.meter.sample(i, f.stance, full, f.plant, this.tmpV);
      }
    }
  }

  /** Forget the feet (a teleport): they are planted again under the body on the next frame. */
  reset(): void {
    this.planner.invalidate();
    this.haveLast = false;
    this.weight = 0;
  }

  /** Is foot i planted this frame? */
  planted(i: number): boolean {
    return this.weight > 0 && (this.planner.feet[i]?.stance ?? false);
  }

  static isFront = isFront;
}
