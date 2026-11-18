import * as THREE from 'three';
import { TorsoField } from './clips/probe';
import { HEAD_SHARES, type BonePose } from './clips/rig';
import { FOOT_GAITS, FootPlanner, isFront, type GroundFn, type GroundHit, type PlanInput, type Vec3 } from './feet';
import { contactWorld, LegSolver, legDefs, REACH, type LegBones, type LegDef } from './footIk';
import { gallopStride, solveGait, type RatState } from './gait';
import type { RatModel } from './ratModel';
import { skinnedVertex } from '../../render/skinnedVertex';

const isSkinned = (m: THREE.Mesh): m is THREE.SkinnedMesh => (m as THREE.SkinnedMesh).isSkinnedMesh === true;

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
/** A girdle sits down into planted feet it cannot reach by up to `max` (m at scale 1, `eager` through a pivot or skid-turn, P2-103); the dip eases out over `ease` s. */
const SIT = { max: 0.02, ease: 0.08, eager: 0.004 } as const;
const AXIS_X = new THREE.Vector3(1, 0, 0);
/** Share of the body's ground pitch the head takes back (it stays nearer level than the body). */
const HEAD_LEVEL = 0.6;
/** Up a slope the head lifts this share of the body's pitch on top of it (nose up, clear of the rising ground). */
const HEAD_UPHILL = 0.25;
/** Landings stay inside this share of the leg's reach (the girdle still moves a little before the foot is down). */
const LAND_REACH = 1.0;
/**
 * Slopes (P2-054 attempt 2): the short legs reach less of the ground behind and ahead when the body tips with a ramp, so
 * the stride shortens by `stride` x the slope (the cadence rises, the diagonal pairs keep together) and both girdles sit
 * `crouch` x the slope lower (m at scale 1 per unit of rise over run), which widens each leg's reach along the ground.
 */
export const SLOPE = { stride: 0.8, crouch: 0.008 } as const;
/**
 * Swing clearance (P2-054 attempt 2): points on the hand and foot (end bone frame at rest, m at scale 1, with a radius;
 * `toes` points ride the toes bone) and the forearm and shin rod radius; a swinging limb deeper than `LIMB_CLEAR` in the
 * torso moves out.
 */
const LIMB_POINTS: { front: ReadonlyArray<readonly [number, number, number, number, boolean]>; hind: ReadonlyArray<readonly [number, number, number, number, boolean]> } = {
  front: [
    [-0.003, -0.0015, 0.002, 0.0022, false],
    [0.003, -0.0015, 0.002, 0.0022, false],
    [-0.003, -0.0015, 0.007, 0.0022, false],
    [0.003, -0.0015, 0.007, 0.0022, false],
    [-0.002, -0.0015, 0.012, 0.0022, false],
    [0.002, -0.0015, 0.012, 0.0022, false],
  ],
  hind: [
    [0.0, -0.0015, -0.002, 0.0026, false],
    [0.002, -0.0015, 0.006, 0.0026, false],
    [0.002, -0.0015, 0.014, 0.0026, false],
    [0.003, -0.0015, 0.021, 0.0026, false],
    [0.003, -0.0012, 0.004, 0.0026, true],
  ],
};
const LIMB_ROD = { front: 0.0036, hind: 0.0042 } as const;
const LIMB_CLEAR = 0.0012;
/**
 * A swinging hind foot's ankle stays this far (m at scale 1) outside the torso at a walk or a sneak (P2-054 attempt 3):
 * walking down a slope the swing tucked the heel up under the haunch, the shin vanished into it and the foot hung from
 * a dark fold at the heel. The foot is lowered toward the ground (it swings 8 to 10 mm over it) until the ankle clears.
 */
const ANKLE_CLEAR = 0.0035;
/** Least height (m at scale 1) a swinging foot keeps over the ground when the ankle rule lowers it. */
const ANKLE_FLOOR = 0.003;
/**
 * Largest swing back of the upper arm and the thigh from straight down in their parent's frame (rad, P2-054 attempt 2):
 * past it the skin of the armpit or the hip folds over (a fin, a teal or black crease). A swinging foot moves forward to
 * stay inside it; a planted foot (its leg straighter, pushing off) lifts at `stance` more (`FootPlanner`, `PlanInput.back`).
 * Flat walking stays under 0.7 front, 1.05 hind.
 */
export const SWING_BACK = { front: 0.95, hind: 1.2, stance: 0.12 } as const;
/** Ground rays along a pushed swinging foot (m at scale 1, along the heading from its contact): heel side to toes. */
const SWING_RAYS = { front: [-0.012, 0, 0.012], hind: [-0.028, -0.014, 0, 0.014] } as const;
/**
 * Snout clearance (P2-054 attempt 2): bands of rest z (rig units) along the snout whose lowest points are checked, the
 * clearance kept (m at scale 1), the largest neck lift (rad) and how fast it eases back (1/s).
 */
/**
 * P4-072: a load in the mouth (a pup held by the scruff) keeps this much room (m at scale 1) over the ground under it: the
 * neck lifts the head like for the snout (`clearHead`). The carry trot already holds a pup 7 to 19 mm up (no lift there);
 * the gallop's front landing dipped it 12 mm into the floor.
 */
export const LOAD_CLEAR = 0.006;
/** The load's underside: vertices this far (m at scale 1) over its lowest one, in its own frame. */
const LOAD_BAND = 0.015;
/** At most this many underside vertices are checked each frame. */
const LOAD_SAMPLES = 160;
const SNOUT = { bands: [[0.1, 0.112], [0.112, 0.124], [0.124, 0.136], [0.136, 0.146], [0.146, 0.2]] as ReadonlyArray<readonly [number, number]>, clear: 0.004, maxLift: 0.7, relax: 6, ahead: 0.06 } as const;
/** Whisker points follow the highest ground sample within this distance (m at scale 1). */
const WHISKER_REACH = 0.03;
/** Ground samples for the whiskers: skull frame (x, z) offsets, rig units (the whisker fan reaches about 5 cm out). */
const WHISKER_GRID: ReadonlyArray<readonly [number, number]> = [-0.03, 0, 0.03].flatMap((x) => [0.045, 0.07, 0.095].map((z) => [x, z] as const));
/** Where a girdle sits between the heights of its two feet (0 the lower, 1 the higher): front, hind. */
const GIRDLE_LOW = { front: 0.5, hind: 0.5 } as const;
/** Girdle roll on uneven ground: the share of a left/right step taken by tilting the girdle, and the largest tilt (rad). */
const ROLL = { share: 0.6, max: 0.35 } as const;
/** Body frame z (m at scale 1) of the points under the belly that the body keeps clear of, and the belly's height over the feet per gait. */
const BELLY_SAMPLES = [-0.04, -0.034, -0.028, -0.022, -0.016, -0.01, -0.004, 0.002, 0.008, 0.014, 0.02, 0.026] as const;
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

  /** A teleport (P2-151): the feet planted now start new records (a plant on the very same spot is still a new step). */
  restart(): void {
    this.open.fill(null);
  }

  /** The largest drift of the feet planted now (m, world): a probe reads it every sim step (P2-102 turn in place). */
  get openDrift(): number {
    return this.open.reduce((m, o) => (o ? Math.max(m, o.drift) : m), 0);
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
  /** This frame's body yaw rate, unsmoothed (rad/s): an in place turn shortens its steps from the first frame (P2-102). */
  private yawRateNow = 0;
  /** Smoothed girdle heights over the body's floor (m, world) from the feet: hind, front. */
  liftH = 0;
  liftF = 0;
  private absH = 0;
  private absF = 0;
  private raise = 0;
  /** Ground slope along the heading (rise over run, + uphill; smoothed) and the stride share it leaves (P2-054 att. 2). */
  slope = 0;
  strideScale = 1;
  /** Girdle rolls (rad, + lifts the left side): hips, shoulders. */
  rollH = 0;
  rollF = 0;
  /** The gallop's girdle lifts (hind, front) and surge this frame (m, world). */
  gaitH = 0;
  gaitF = 0;
  surge = 0;
  /** The gallop's girdle lift times this (P2-103 gait life sets it; 1 is the plain gait). */
  liftMul = 1;
  /**
   * P2-061 balance line: 0..1 how far the feet close in from their normal stance to `narrowHalf` m either side of the
   * body's middle line (the paws grip the line under the body).
   */
  narrow = 0;
  narrowHalf = 0.006;
  private homes: Vec3[] | null = null;
  /** Girdle joints (upper arm, thigh heads) in the body frame: standing, and as posed last frame (a bent spine moves them). */
  private girdleRest: Vec3[] = [];
  private readonly girdle: Vec3[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }));
  private girdleValid = false;
  private surgeLast = 0;
  /** The gait state of the last `plan` (the ankle rule of `clearSwing` is for the trot only). */
  private stateNow: RatState = 'idle';
  private readonly homeNow: Vec3[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }));
  private readonly girdleW: Vec3[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }));
  private readonly homeW: Vec3[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }));
  private readonly solver = new LegSolver();
  private readonly lastPos = new THREE.Vector3();
  private lastYaw = 0;
  private haveLast = false;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly pushV = new THREE.Vector3();
  private readonly swingQ = new THREE.Quaternion();
  private field: TorsoField | null = null;
  private snout: THREE.Vector3[] | null = null;
  private readonly whiskerGrid: Array<{ x: number; z: number; plane: THREE.Plane | null }> = WHISKER_GRID.map(() => ({ x: 0, z: 0, plane: null }));
  /** Neck lift keeping the snout off the ground this frame (rad, nose up). */
  headLift = 0;
  /** P4-072: the owner's sprint top speed (m/s, 0 when not sprinting), for the gallop's stride (`gallopStride`). */
  sprintTop = 0;
  /** P4-072: what the rat holds in its mouth (on the mouth socket), kept clear of the ground by `clearHead`; null: nothing. */
  load: THREE.Object3D | null = null;
  private loadOf: THREE.Object3D | null = null;
  /** Vertices of the load's underside (picked once per load in its own frame), checked against the ground each frame. */
  private loadVerts: Array<{ mesh: THREE.Mesh; i: number }> = [];
  private loadSkins: THREE.SkinnedMesh[] = [];
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tiltQ = new THREE.Quaternion();
  private readonly need = [0, 0, 0, 0];
  /** Reach left per leg after the last solve (share of the leg). */
  readonly margin = [1, 1, 1, 1];
  /** Upper arm and thigh swing back after the last solve (rad, `swingBack`). */
  readonly backNow = [0, 0, 0, 0];
  private dropH = 0;
  private dropF = 0;
  private readonly flat: GroundFn;
  private planned = false;
  /** The next plan is the first at a new place (a teleport): no fades, no smoothing (P2-087). */
  private snapNext = true;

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
    // Body frame: the model's object may sit under a parent that carries the world position (the player's group), so
    // world points go back through the object's matrix (P2-087: these were world points of wherever the rat first stood,
    // which threw the feet, the girdles and the hips dip off as soon as a foot ran out of reach).
    const out = this.legs.map((d, i) => {
      const c = m.object.worldToLocal(contactWorld(d, (this.bones[i] as LegBones).end, new THREE.Vector3()));
      // The contact's own rest height is added back by the solver: the home spot is on the floor under it.
      return { x: c.x, y: 0, z: c.z };
    });
    this.girdleRest = this.bones.map((b) => {
      const p = m.object.worldToLocal(b.upper.getWorldPosition(new THREE.Vector3()));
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
      if (this.narrow > 0) o.x += (Math.sign(h.x) * this.narrowHalf - o.x) * Math.min(1, this.narrow);
      o.y = h.y;
      // Along the body only what the bend moved (a pelvis turned out of a turn carries the outer hip forward); the gallop's
      // surge is left out, it is back to nothing at the middle of each stance, where the foot is aimed.
      o.z = h.z + (this.girdleValid ? Math.max(-0.02, Math.min(0.02, g.z - r.z - this.surgeLast)) : 0);
    }
    return this.homeNow;
  }

  /** Rest heights of the front and hind girdle joints over the floor (m, scaled). */
  private girdleHeights(): [number, number] {
    this.homeSpots();
    const f = this.girdleRest[0];
    const hd = this.girdleRest[2];
    return [f ? f.y : 0.04 * this.model.params.scale, hd ? hd.y : 0.04 * this.model.params.scale];
  }

  /** Ground slope (dy/dx, dy/dz) of a plane with unit normal n; a near vertical normal is capped at 60 degrees. */
  private gradient(n: Vec3): [number, number] {
    const ny = Math.max(0.5, n.y);
    return [-n.x / ny, -n.z / ny];
  }

  /** Each foot's home spot in the world as the body stands now (feet frame height). */
  private homesWorldNow(inp: PlanInput): Vec3[] {
    for (let i = 0; i < 4; i++) this.planner.homeWorld(inp, i, 0, this.homeW[i] as Vec3, false);
    return this.homeW;
  }

  /** Last frame's girdle joints, placed with the body as it stands now (world). */
  /**
   * P5-005: a moving platform carried the body (`FootPlanner.carry`): the planted feet and the last body position and yaw
   * (the body's own velocity is measured from them) move with it, so riding a raft reads as standing.
   */
  carry(pivot: { x: number; z: number }, dyaw: number, d: Vec3): void {
    this.planner.carry(pivot, dyaw, d);
    const c = Math.cos(dyaw);
    const s = Math.sin(dyaw);
    const mv = (p: { x: number; y: number; z: number }): void => {
      const x = p.x - pivot.x;
      const z = p.z - pivot.z;
      p.x = pivot.x + x * c + z * s + d.x;
      p.z = pivot.z - x * s + z * c + d.z;
      p.y += d.y;
    };
    if (this.haveLast) {
      mv(this.lastPos);
      this.lastYaw += dyaw;
    }
  }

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
    this.stateNow = state;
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
        this.yawRateNow = dy / h;
      }
    }
    if (jumped || !this.haveLast) {
      this.vel.set(0, 0, 0);
      this.yawRate = this.yawRateNow = 0;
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
    const snap = this.snapNext;
    this.snapNext = false;
    this.weight += Math.max(-step, Math.min(step, target - this.weight));
    if (dt <= 0 || snap) this.weight = target;
    this.planned = false;
    if (this.weight <= 0) {
      this.planner.invalidate();
      return;
    }
    const g = FOOT_GAITS[state];
    const moving = !!g && state !== 'idle';
    const stride = (g?.stride ?? 0.13) * sc * this.strideScale;
    const inp: PlanInput = {
      dt: h,
      state,
      moving,
      cycle,
      rate: moving ? Math.max(0, speed) / stride : 0,
      pos,
      yaw,
      vel: { x: this.vel.x, y: this.vel.y, z: this.vel.z },
      yawRate: this.yawRate,
      yawRateNow: this.yawRateNow,
      homes: this.homesNow(),
      scale: sc,
      ground: this.groundFn(),
      girdleH: this.girdleHeights(),
      strain: this.strain,
      margin: this.margin,
      back: this.backNow,
      backMax: [SWING_BACK.front + SWING_BACK.stance, SWING_BACK.hind + SWING_BACK.stance],
      // The trot keeps its landings inside the leg's reach; the gallop's surge and see-saw already time its feet.
      ...(this.girdleValid && state !== 'run' ? { girdles: this.girdlesWorld(), reachFwd: this.reachFwd } : {}),
    };
    const fresh = !this.planner.initialised;
    if (!this.planner.initialised) {
      // Coming back to the ground (or the first frame): the feet start where the posed legs put them, on the ground.
      if (before <= 0 && dt > 0 && !snap) {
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
    // Each foot's support carried along its own ground slope to under its home spot: on a ramp a trailing foot is lower
    // than the ground under its girdle, and the bare support would sink the body uphill and lift it downhill (P2-054
    // attempt 2). Flat tiles have no slope, so the step field still follows the feet.
    const homesW = this.homesWorldNow(inp);
    const atHome = (i: number): number => {
      const q = f[i] as (typeof f)[number];
      const hw = homesW[i] as Vec3;
      const [gx, gz] = this.gradient(q.normal);
      return q.support + gx * (hw.x - q.pos.x) + gz * (hw.z - q.pos.z);
    };
    // Between the pair's two feet, nearer the lower one (`GIRDLE_LOW`): the legs are nearly straight at a walk, so the leg
    // to the lower foot is the one that runs out of reach; the other folds a little more.
    const girdle = (a: number, b: number): number => {
      const ya = atHome(a);
      const yb = atHome(b);
      const lo = Math.min(ya, yb);
      return lo + (Math.max(ya, yb) - lo) * (a < 2 ? GIRDLE_LOW.front : GIRDLE_LOW.hind);
    };
    // The smoothing would lag a slope by rate^-1 x speed (4 cm at a walk, 1.5 cm of height on 20 degrees): the girdles move
    // with the ground's slope under their feet at once and only smooth the rest (steps, landings).
    const ff = (a: number, b: number): number => {
      const [ax, az] = this.gradient((f[a] as (typeof f)[number]).normal);
      const [bx, bz] = this.gradient((f[b] as (typeof f)[number]).normal);
      return (((ax + bx) / 2) * this.vel.x + ((az + bz) / 2) * this.vel.z) * h;
    };
    const k = 1 - Math.exp(-ADAPT.rate * h);
    const clampL = (x: number): number => Math.max(-ADAPT.maxLift * sc, Math.min(ADAPT.maxLift * sc, x));
    if (fresh) {
      this.absH = girdle(2, 3);
      this.absF = girdle(0, 1);
    }
    this.absH += ff(2, 3);
    this.absF += ff(0, 1);
    this.absH += (girdle(2, 3) - this.absH) * k;
    this.absF += (girdle(0, 1) - this.absF) * k;
    // The belly clears what is under it (a step between the front and the hind feet): ground under the middle of the
    // body against the belly's height over the line of the feet; both girdles rise by what is missing.
    const gf = this.groundFn();
    const belly = (BELLY_CLEAR[state] ?? 0.01) * sc;
    const hm = this.homeSpots();
    const zH = (hm[2] as Vec3).z;
    const zF = (hm[0] as Vec3).z;
    // Slope along the heading, from the ground under the four home spots (flat tiles of the step field count as level).
    let grad = 0;
    let n = 0;
    for (const hw of homesW) {
      const gh = gf(hw.x, hw.z, pos.y + 0.08 * sc);
      if (!gh) continue;
      const [gx, gz] = this.gradient({ x: gh.nx, y: gh.ny, z: gh.nz });
      grad += gx * Math.sin(yaw) + gz * Math.cos(yaw);
      n++;
    }
    grad = n ? grad / n : 0;
    this.slope += (grad - this.slope) * (snap ? 1 : k);
    const crouch = SLOPE.crouch * Math.abs(this.slope) * sc;
    // The gait cycle runs on the stride used this frame (the animator advanced the phase with it); the next frame's
    // stride follows the slope.
    // P4-072: a sprint capped at a low top speed is a short, slow bound (`gallopStride`), never the full stride's legs at
    // a crawl or a shuffle. The speeding up and slowing down of a full sprint keep the full stride.
    this.strideScale = moving ? (state === 'run' && this.sprintTop > 0 ? gallopStride(this.sprintTop) : 1) / (1 + SLOPE.stride * Math.abs(this.slope)) : 1;
    let raise = 0;
    for (const z of BELLY_SAMPLES) {
      const zz = z * sc;
      const g = gf(pos.x + Math.sin(yaw) * zz, pos.z + Math.cos(yaw) * zz, pos.y + 0.06 * sc);
      if (!g) continue;
      // The line of the feet under this point of the belly, between the hind and the front girdle.
      const t = Math.min(1, Math.max(0, (zz - zH) / Math.max(1e-6, zF - zH)));
      const line = this.absH + (this.absF - this.absH) * t - crouch;
      raise = Math.max(raise, g.y + 0.0045 * sc - (line + belly));
    }
    this.raise += (raise - this.raise) * (raise > this.raise || snap ? 1 : k);
    this.liftH = clampL(this.absH - pos.y + this.raise - crouch);
    this.liftF = clampL(this.absF - pos.y + this.raise - crouch);
    // Girdle roll: a foot on a step lifts its side of the hips (or shoulders) by a share of the difference, so neither leg
    // has to fold or stretch the whole step.
    const hmR = this.homeSpots();
    const roll = (a: number, b: number): number => {
      const d = (f[a] as { support: number }).support - (f[b] as { support: number }).support;
      const wdt = Math.max(0.01 * sc, Math.abs((hmR[a] as Vec3).x - (hmR[b] as Vec3).x));
      return Math.max(-ROLL.max, Math.min(ROLL.max, Math.atan2(d, wdt) * ROLL.share));
    };
    this.rollH += (roll(2, 3) - this.rollH) * (snap ? 1 : k);
    this.rollF += (roll(0, 1) - this.rollF) * (snap ? 1 : k);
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
      this.gaitH = GALLOP_BODY.lift * this.liftMul * sc * (1 - ease(Math.max(down(2), down(3))));
      this.gaitF = GALLOP_BODY.lift * this.liftMul * sc * (1 - ease(Math.max(down(0), down(1))));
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
    // Ground pitch: the girdle heights are the ground line under the home spots (hind and front), so the pitch is that
    // line's slope; the root turns about the hips joint, which takes the line's height under it.
    const hipsZ = this.model.rigInfo.hipsRest[2] * sc;
    const hindZ = (homes[2] as Vec3).z;
    const pg = Math.atan2(this.liftF - this.liftH, span);
    // The gallop's see-saw keeps its own span (P2-055, tuned on it).
    const pgait = Math.atan2(this.gaitF - this.gaitH, span);
    const pitch = Math.max(-ADAPT.maxPitch, Math.min(ADAPT.maxPitch, pg + pgait));
    const groundShare = Math.abs(pg + pgait) > 1e-9 ? pg / (pg + pgait) : 1;
    const pGround = pitch * groundShare;
    const pGait = pitch - pGround;
    // Nose up is a negative pitch (positive tips the nose down).
    base.root[0] -= pitch * w;
    // Roll the hips and twist the back so the shoulders take their own roll.
    const ri0 = this.model.rigInfo;
    base.e[ri0.hips * 3 + 2] = (base.e[ri0.hips * 3 + 2] as number) + this.rollH * w;
    const nS = ri0.spine.length;
    for (const b of ri0.spine) base.e[b * 3 + 2] = (base.e[b * 3 + 2] as number) + ((this.rollF - this.rollH) * w) / nS;
    // The head keeps most of its own level when the body tips nose down (down a slope, the gallop's see-saw: a rat looks
    // ahead, not at its feet). Up a slope it follows the body and lifts a little more, so the snout and whiskers stay off
    // the rising ground ahead (P2-054 attempt 2: the sneaking snout dragged up the ramp).
    const headPitch = (pGround > 0 ? -pGround * HEAD_UPHILL : pGround * HEAD_LEVEL) + pGait * HEAD_LEVEL;
    const ri = this.model.rigInfo;
    ri.head.forEach((b, k) => {
      base.e[b * 3] = (base.e[b * 3] as number) + headPitch * w * (HEAD_SHARES[k] ?? 0);
    });
    // Nose up from the pose (the gallop's front in the air, the pelvis tipped up by the arch) swings the haunches down onto
    // the hind feet: lift the body by what the haunch centre would sink, so the feet stay clear of the haunch. A slope
    // tips the ground with the body, so the ground pitch does not count.
    const tilt = -pGait * w + (base.e[this.model.rigInfo.hips * 3] as number);
    const sink = tilt < 0 ? -Math.sin(tilt) * (hipsZ - HAUNCH_Z * sc) : 0;
    const yGround = this.liftH + Math.tan(pGround) * (hipsZ - hindZ);
    const yGait = this.gaitH + Math.sin(pGait) * (hipsZ - hindZ);
    base.offset[1] += ((yGround + yGait) * w + sink * w) / sc;
    base.offset[2] += (this.surge / sc) * w;
  }

  private solveLeg(i: number, push?: THREE.Vector3): void {
    const f = this.planner.feet[i] as FootPlanner['feet'][number];
    const pos = push ? { x: f.pos.x + push.x, y: f.pos.y + push.y, z: f.pos.z + push.z } : f.pos;
    this.strain[i] = this.solver.solve(this.legs[i] as LegDef, this.bones[i] as LegBones, { pos, normal: f.normal, yaw: f.yaw, lift: f.lift, stance: f.stance, curl: f.stance ? 0 : 0.35 * Math.sin(Math.PI * Math.min(1, f.s)), toeFlat: f.stance ? 1 : Math.max(0, 1 - f.s / 0.3, (f.s - 0.75) / 0.25) }, this.weight);
    this.need[i] = f.stance ? this.solver.need : 0;
    this.margin[i] = this.solver.margin;
  }

  private solveLegs(): void {
    for (let i = 0; i < 4; i++) this.solveLeg(i);
  }

  /** How deep leg i's hand or foot and the lower half of its forearm or shin are inside the torso (m, world). */
  private limbDepth(i: number): number {
    const field = this.field as TorsoField;
    const b = this.bones[i] as LegBones;
    const d = this.legs[i] as LegDef;
    const sc = this.model.params.scale;
    let worst = -Infinity;
    const p = this.tmpV;
    const pts = d.front ? LIMB_POINTS.front : LIMB_POINTS.hind;
    for (const [x, y, z, r, toes] of pts) {
      const bone = toes && b.toes ? b.toes : b.end;
      p.set(d.contactRest.x >= 0 ? x : -x, y, z).applyMatrix4(bone.matrixWorld);
      worst = Math.max(worst, field.depth(p) + r * sc);
    }
    // The lower half of the forearm or shin (the rod the probe checks).
    const a = b.lower.getWorldPosition(this.tmpA);
    const e = b.end.getWorldPosition(this.tmpB);
    const rod = d.front ? LIMB_ROD.front : LIMB_ROD.hind;
    for (let k = 0; k <= 4; k++) {
      p.lerpVectors(a, e, 0.5 + k * 0.125);
      worst = Math.max(worst, field.depth(p) - rod * sc);
    }
    return worst;
  }

  /** How far leg i's upper bone (upper arm, thigh) points back from straight down in its parent's frame (rad, + back). */
  swingBack(i: number): number {
    const b = this.bones[i] as LegBones;
    const j = b.upper.getWorldPosition(this.tmpA);
    const k = b.lower.getWorldPosition(this.tmpB).sub(j);
    (b.upper.parent as THREE.Object3D).getWorldQuaternion(this.swingQ).invert();
    k.applyQuaternion(this.swingQ);
    return Math.atan2(-k.z, -k.y);
  }

  /**
   * Keeps swinging hands and feet out of the torso (GAME.md "No interpenetration", 3 mm; P2-054 attempt 2): a paw that
   * comes up under the chest (stepping up, the front of a ramp) or a foot that swings up into the haunch is moved out to
   * the side, and a little down while it is well above the ground, until it clears; the leg is solved again. Planted feet
   * never move.
   */
  private clearSwing(): void {
    const feet = this.planner.feet;
    if (!feet.some((f) => !f.stance)) return;
    if (!this.field) this.field = new TorsoField(this.model);
    const m = this.model;
    const sc = m.params.scale;
    const obj = m.object;
    obj.getWorldQuaternion(this.tmpQ);
    const yaw = this.tmpE.setFromQuaternion(this.tmpQ, 'YXZ').y;
    const gf = this.groundFn();
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    for (let i = 0; i < 4; i++) {
      const f = feet[i] as (typeof feet)[number];
      if (f.stance) continue;
      const push = this.pushV.set(0, 0, 0);
      // The upper arm or thigh never swings further back than `SWING_BACK` (the skin at the armpit and the hip folds
      // over past it): the foot moves forward until it does not.
      const maxBack = isFront(i) ? SWING_BACK.front : SWING_BACK.hind;
      const L1 = (this.legs[i] as LegDef).L1 * sc;
      let back = this.swingBack(i);
      for (let it = 0; it < 6 && back > maxBack + 0.01; it++) {
        const step = (back - maxBack) * L1 * 1.1 + 0.0005 * sc;
        push.x += fx * step;
        push.z += fz * step;
        // ... staying above the ground it moves over (a ramp rising ahead, the riser of a step).
        let floor = -Infinity;
        for (const d of isFront(i) ? SWING_RAYS.front : SWING_RAYS.hind) {
          const g = gf(f.pos.x + push.x + fx * d * sc, f.pos.z + push.z + fz * d * sc, f.pos.y + push.y + 0.06 * sc);
          if (g) floor = Math.max(floor, g.y + ((g.nx * fx + g.nz * fz) / Math.max(0.5, g.ny)) * d * sc);
        }
        if (Number.isFinite(floor)) push.y = Math.max(push.y, floor + 0.003 * sc - f.pos.y);
        this.solveLeg(i, push);
        m.rig.updateMatrixWorld(true);
        back = this.swingBack(i);
      }
      this.field.update();
      if (!isFront(i) && this.stateNow !== 'run') this.clearAnkle(i, push);
      let depth = this.limbDepth(i);
      if (depth <= LIMB_CLEAR * sc) continue;
      const side = ((this.homeSpots()[i] as Vec3).x >= 0 ? 1 : -1) as number;
      for (let it = 0; it < 6 && depth > LIMB_CLEAR * sc; it++) {
        const step = depth - LIMB_CLEAR * sc + 0.0006 * sc;
        push.x += Math.cos(yaw) * side * step;
        push.z += -Math.sin(yaw) * side * step;
        // Down too while the foot is well clear of the ground under it.
        const under = gf(f.pos.x + push.x, f.pos.z + push.z, f.pos.y + 0.05 * sc);
        const room = under ? f.pos.y + push.y - (under.y + 0.004 * sc) : 0;
        if (room > 0) push.y -= Math.min(room, step * 0.5);
        this.solveLeg(i, push);
        m.rig.updateMatrixWorld(true);
        this.field.update();
        depth = this.limbDepth(i);
      }
    }
  }

  /** Lowers swinging hind foot i (adding to `push`) until its ankle is `ANKLE_CLEAR` outside the torso (see there). */
  private clearAnkle(i: number, push: THREE.Vector3): void {
    const field = this.field as TorsoField;
    const f = this.planner.feet[i] as FootPlanner['feet'][number];
    const b = this.bones[i] as LegBones;
    const sc = this.model.params.scale;
    const gf = this.groundFn();
    let depth = field.depth(b.end.getWorldPosition(this.tmpA)) + ANKLE_CLEAR * sc;
    for (let it = 0; it < 4 && depth > 0; it++) {
      const under = gf(f.pos.x + push.x, f.pos.z + push.z, f.pos.y + push.y + 0.05 * sc);
      const room = under ? f.pos.y + push.y - (under.y + ANKLE_FLOOR * sc) : 0;
      if (room <= 1e-5) return;
      push.y -= Math.min(room, depth * 1.5 + 0.0003 * sc);
      this.solveLeg(i, push);
      this.model.rig.updateMatrixWorld(true);
      this.field?.update();
      depth = field.depth(b.end.getWorldPosition(this.tmpA)) + ANKLE_CLEAR * sc;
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
    // Through a pivot or skid-turn and its push off (`planner.eager`) the feet step out instead: only a small dip.
    const sitMax = (this.planner.eager > 0 ? SIT.eager : SIT.max) * m.params.scale;
    this.dropH = Math.min(this.dropH, sitMax);
    this.dropF = Math.min(this.dropF, sitMax);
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
    this.clearSwing();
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
    for (let i = 0; i < 4; i++) this.backNow[i] = this.swingBack(i);
    if (this.meter?.enabled) {
      const full = this.weight >= 0.999;
      for (let i = 0; i < 4; i++) {
        const f = feet[i] as (typeof feet)[number];
        contactWorld(this.legs[i] as LegDef, (this.bones[i] as LegBones).end, this.tmpV);
        this.meter.sample(i, f.stance, full, f.plant, this.tmpV);
      }
    }
  }

  /** Lowest snout points (rest, relative to the skull head, rig units): one per band along the snout, and the nose tip. */
  private snoutPoints(): THREE.Vector3[] {
    if (this.snout) return this.snout;
    const m = this.model;
    const pos = m.mesh.geometry.getAttribute('position');
    const skull = m.skeletonDef.bones.find((b) => b.name === 'skull');
    const h = skull ? skull.head : [0, 0, 0];
    const bands = SNOUT.bands;
    const best: Array<THREE.Vector3 | null> = bands.map(() => null);
    const scan = (r: [number, number] | undefined): void => {
      if (!r) return;
      for (let i = r[0]; i < r[1]; i++) {
        const z = pos.getZ(i);
        const k = bands.findIndex(([a, b]) => z >= a && z < b);
        if (k < 0) continue;
        const y = pos.getY(i);
        const cur = best[k];
        if (!cur || y < cur.y + (h[1] as number)) best[k] = new THREE.Vector3(pos.getX(i) - (h[0] as number), y - (h[1] as number), z - (h[2] as number));
      }
    };
    scan(m.ranges['body']);
    scan(m.ranges['nose']);
    this.snout = best.filter((b): b is THREE.Vector3 => b !== null);
    return this.snout;
  }

  /**
   * Keeps the snout and whiskers off the ground (P2-054 attempt 2: sneaking up the ramp the nose and whiskers dragged
   * into the slope, and on the step field the snout ran into the risers). After the look at: the lowest snout points are
   * checked against the ground under them and the neck lifts the head until the lowest is `SNOUT.clear` up (at once when
   * it must rise, easing back down); whiskers that still reach the ground lie along it.
   */
  clearHead(dt: number): void {
    const m = this.model;
    if (!this.planned || this.weight <= 0) {
      this.headLift = 0;
      m.floorWhiskers(null);
      return;
    }
    const sc = m.params.scale;
    // P3-014: a long snout (the Dobu-kai's 1.12) reaches further ahead and lower: keep a little more room under it and look
    // for the ground further out under its whiskers. A snout of 1 or shorter is unchanged.
    const long = Math.max(1, m.params.snout);
    const gf = this.groundFn();
    const pts = this.snoutPoints();
    m.rig.updateMatrixWorld(true);
    const skull = m.bone('skull');
    const neck0 = m.bone('neck0');
    const pivot = neck0.getWorldPosition(this.tmpA);
    const p = this.tmpV;
    let need = 0;
    // Where the snout will be a moment from now too: a riser ahead is cleared before the nose reaches it.
    const ahead = SNOUT.ahead;
    for (const q of pts) {
      p.copy(q).applyMatrix4(skull.matrixWorld);
      const lever = Math.max(0.02 * sc, Math.hypot(p.x - pivot.x, p.z - pivot.z));
      for (const tau of [0, ahead]) {
        const x = p.x + this.vel.x * tau;
        const z = p.z + this.vel.z * tau;
        const g = gf(x, z, p.y + 0.06 * sc);
        if (!g) continue;
        const clear = (p.y + this.vel.y * tau - g.y) * g.ny;
        const deficit = SNOUT.clear * sc * long * long - clear;
        if (deficit > 0) need = Math.max(need, Math.asin(Math.min(1, deficit / lever)));
      }
    }
    // The load's box corners (in its own frame, from its meshes' boxes) against the ground under them, now and a moment ahead.
    const load = this.load;
    if (load) {
      if (this.loadOf !== load) this.measureLoad(load);
      for (const sk of this.loadSkins) sk.skeleton.update();
      for (const { mesh, i } of this.loadVerts) {
        (isSkinned(mesh) ? skinnedVertex(mesh, i, p) : mesh.getVertexPosition(i, p)).applyMatrix4(mesh.matrixWorld);
        const lever = Math.max(0.02 * sc, Math.hypot(p.x - pivot.x, p.z - pivot.z));
        for (const tau of [0, ahead]) {
          const g = gf(p.x + this.vel.x * tau, p.z + this.vel.z * tau, p.y + 0.06 * sc);
          if (!g) continue;
          const deficit = LOAD_CLEAR * sc - (p.y + this.vel.y * tau - g.y) * g.ny;
          if (deficit > 0) need = Math.max(need, Math.asin(Math.min(1, deficit / lever)));
        }
      }
    }
    need = Math.min(SNOUT.maxLift, need * this.weight);
    this.headLift = need > this.headLift ? need : this.headLift + (need - this.headLift) * (1 - Math.exp(-SNOUT.relax * dt));
    if (this.headLift > 1e-4) {
      const share = 1 / m.skeletonDef.neck.length;
      for (const n of m.skeletonDef.neck) m.bone(n).quaternion.multiply(this.tiltQ.setFromAxisAngle(AXIS_X, -this.headLift * share));
      m.rig.updateMatrixWorld(true);
    }
    // Whiskers: the ground on a small grid around the snout (in the skull's frame), each whisker point onto the plane of
    // the nearest sample under it.
    const grid = this.whiskerGrid;
    let any = false;
    for (let k = 0; k < WHISKER_GRID.length; k++) {
      const [gx, gz] = WHISKER_GRID[k] as readonly [number, number];
      p.set(gx * long, 0, gz * long * long).applyMatrix4(skull.matrixWorld);
      const g = gf(p.x, p.z, p.y + 0.06 * sc);
      const cell = grid[k] as { x: number; z: number; plane: THREE.Plane | null };
      cell.x = p.x;
      cell.z = p.z;
      if (g) {
        cell.plane = cell.plane ?? new THREE.Plane();
        cell.plane.setFromNormalAndCoplanarPoint(this.tmpA.set(g.nx, g.ny, g.nz), this.tmpB.set(p.x, g.y, p.z));
        any = true;
      } else if (cell.plane) cell.plane = null;
    }
    if (!any) {
      m.floorWhiskers(null);
      return;
    }
    // The highest of the samples near the point (a whisker over a riser rides up onto the higher tile).
    const r2 = (WHISKER_REACH * sc) ** 2;
    m.floorWhiskers((v) => {
      let best: THREE.Plane | null = null;
      let bh = -Infinity;
      let nearest: THREE.Plane | null = null;
      let nd = Infinity;
      for (const c of grid) {
        if (!c.plane) continue;
        const d = (c.x - v.x) ** 2 + (c.z - v.z) ** 2;
        if (d < nd) {
          nd = d;
          nearest = c.plane;
        }
        if (d > r2) continue;
        const h = -c.plane.distanceToPoint(v);
        if (h > bh) {
          bh = h;
          best = c.plane;
        }
      }
      return best ?? nearest;
    }, 0.0005 * sc);
  }

  /** Debug read (P2-087): the body adapt state. */
  info(): Record<string, number | number[]> {
    const r = (x: number): number => Math.round(x * 10000) / 10000;
    return {
      weight: r(this.weight),
      liftH: r(this.liftH),
      liftF: r(this.liftF),
      absH: r(this.absH),
      absF: r(this.absF),
      raise: r(this.raise),
      slope: r(this.slope),
      rollH: r(this.rollH),
      rollF: r(this.rollF),
      dropH: r(this.dropH),
      dropF: r(this.dropF),
      headLift: r(this.headLift),
      support: this.planner.feet.map((f) => r(f.support)),
      footY: this.planner.feet.map((f) => r(f.pos.y)),
      homes: this.homeSpots().flatMap((h) => [r(h.x), r(h.z)]),
      girdleRest: this.girdleRest.flatMap((h) => [r(h.x), r(h.y), r(h.z)]),
    };
  }

  /** Forget the feet (a teleport): they are planted again under the body on the next frame. */
  /**
   * The load's underside: every vertex within `LOAD_BAND` of its lowest point in the load's own frame (the mouth socket's
   * up), thinned to at most `LOAD_SAMPLES`. Skinned meshes are skinned with their bones as posed now (the pup's are still).
   */
  private measureLoad(load: THREE.Object3D): void {
    this.loadOf = load;
    this.loadVerts = [];
    this.loadSkins = [];
    load.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(load.matrixWorld).invert();
    const v = new THREE.Vector3();
    const all: Array<{ mesh: THREE.Mesh; i: number; y: number }> = [];
    let low = Infinity;
    load.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const pos = mesh.isMesh ? mesh.geometry?.getAttribute('position') : undefined;
      if (!pos) return;
      const sk = mesh as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh) {
        sk.skeleton.update();
        this.loadSkins.push(sk);
      }
      for (let i = 0; i < pos.count; i++) {
        const y = mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(inv).y;
        all.push({ mesh, i, y });
        low = Math.min(low, y);
      }
    });
    const band = all.filter((x) => x.y < low + LOAD_BAND * this.model.params.scale);
    const step = Math.max(1, Math.ceil(band.length / LOAD_SAMPLES));
    for (let k = 0; k < band.length; k += step) {
      const x = band[k] as (typeof band)[number];
      this.loadVerts.push({ mesh: x.mesh, i: x.i });
    }
  }

  reset(): void {
    this.planner.forget();
    this.meter?.restart();
    this.haveLast = false;
    this.weight = 0;
    // P2-087: nothing smoothed carries over from the old place (a raise for a step there, a hips dip, a slope, a roll, a
    // lifted head); the next plan snaps the IK in at full weight with the feet on their home spots.
    this.snapNext = true;
    this.raise = this.slope = this.rollH = this.rollF = this.dropH = this.dropF = this.headLift = 0;
    this.gaitH = this.gaitF = this.surge = this.surgeLast = 0;
    this.strideScale = 1;
    this.girdleValid = false;
    this.vel.set(0, 0, 0);
    this.yawRate = this.yawRateNow = 0;
  }

  /** Is foot i planted this frame? */
  planted(i: number): boolean {
    return this.weight > 0 && (this.planner.feet[i]?.stance ?? false);
  }

  static isFront = isFront;
}
