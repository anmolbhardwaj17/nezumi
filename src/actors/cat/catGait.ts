import { CAT_CHAIN, CAT_CHAIN_SHARE, CAT_TAIL_BONES, catBoneIndex, rigBone, type CatChainPart, type CatRigDef, type CatV3 } from './catRig';
import { idleCadenceDebug, vnoise } from '../rat/idleMotion';
import { catBreathPhase, copyCatPose, earTwitch, emptyCatPose, idleGlance, lerpCatPose, LOOK_NECK, LOOK_UPPER, tailFlick, type CatPose } from './catPoses';

/**
 * P4-008: the moving cat's body (Shiro, the kitten), pure. A pose here is built, not looked up: the body (root height and
 * pitch, the spine flex) is set first, then each leg is solved by planar IK in the cat's side plane so its paw lands on
 * a target: planted on the floor in stance (it stays where it was put while the body moves over it: no slip), lifted and
 * carried forward in swing. Gaits are cycles over the distance travelled (`CatGaitClock`), so the paws never skate at any
 * speed: walk (a four beat lateral walk, about 1 m/s), stalk (low and slow, longer contact), run (a rotary gallop with
 * the spine flexing, 3.2 m/s). Jumps are phases the mover drives: prep (the crouch), air (front legs reach, hind legs
 * push then tuck), land (front paws take it, the body sinks and comes back up).
 *
 * Conventions as `catPoses.ts` (YXZ eulers stored [yaw, pitch, roll] per bone; positive pitch tips a forward pointing
 * bone's tip down). In the side plane a direction is the angle `atan2(y, z)`; a pitch `a` turns it by `-a`. Cat space is
 * rig space (the model scales it by its look's `scale`); the floor under the cat is y 0.
 */
export type LegId = 'LF' | 'RF' | 'LH' | 'RH';
export const LEGS: readonly LegId[] = ['LF', 'RF', 'LH', 'RH'];

export type CatGaitName = 'walk' | 'stalk' | 'run';

export interface CatGaitDef {
  /** Share of the cycle a paw is on the ground. */
  duty: number;
  /** Phase offset of each leg in the cycle. */
  offset: Record<LegId, number>;
  /** Stride length (rig m) at a world speed v (m/s) for a cat of scale 1. */
  stride: (v: number) => number;
  /** Paw lift in swing (rig m), front and hind. */
  lift: [number, number];
  /** Body lowered while moving (rig m). */
  sink: number;
  /** Body bob per half cycle (rig m) and the spine flex (rad) of a gallop. */
  bob: number;
  flex: number;
  /** Head lowered and pushed forward (rad on the neck, nose down positive) and the tail carriage (rad on tail0, up positive). */
  neck: number;
  /**
   * P6-064: how much of `neck` the head turns back up past keeping its own angle (0.7 the P4 carriage: the stalk's face
   * turned up off the floor). The walk keeps its face level (about 0.2) so its eyes come down with the neck.
   */
  headUp: number;
  tail: number;
}

export const CAT_GAITS: Record<CatGaitName, CatGaitDef> = {
  // A cat walks a lateral sequence: left hind, left fore, right hind, right fore, three paws down most of the time.
  walk: { duty: 0.64, offset: { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 }, stride: (v) => clamp(0.18 + 0.2 * v, 0.2, 0.46), lift: [0.034, 0.03], sink: 0.016, bob: 0.003, flex: 0, neck: 0.14, headUp: 0.2, tail: 0.25 },
  // The stalk: body low (legs folded), head low and level, slow placed steps, the tail low.
  stalk: { duty: 0.74, offset: { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 }, stride: (v) => clamp(0.16 + 0.18 * v, 0.16, 0.34), lift: [0.024, 0.02], sink: 0.052, bob: 0.0015, flex: 0, neck: 0.5, headUp: 0.7, tail: -0.35 },
  // A rotary gallop: hind pair, then the fore pair, with a flight; the back flexes and extends each stride.
  run: { duty: 0.27, offset: { LH: 0, RH: 0.1, RF: 0.52, LF: 0.62 }, stride: (v) => clamp(0.45 + 0.14 * v, 0.5, 0.9), lift: [0.06, 0.045], sink: 0.026, bob: 0.012, flex: 0.22, neck: 0.12, headUp: 0.7, tail: 0.1 },
};

/** Distance clocks per gait: each gait's phase advances by the distance over its own stride, so paws do not slip. */
export class CatGaitClock {
  readonly phase: Record<CatGaitName, number> = { walk: 0, stalk: 0, run: 0 };
  /** Advance by `dist` world metres at world speed `v`, for a cat drawn at `scale` (P4-011: strides times `strideMul`). */
  advance(dist: number, v: number, scale: number, strideMul = 1): void {
    for (const g of ['walk', 'stalk', 'run'] as const) {
      const L = CAT_GAITS[g].stride(v / Math.max(0.2, scale)) * scale * strideMul;
      this.phase[g] = frac(this.phase[g] + dist / L);
    }
  }
}

export interface CatJumpState {
  kind: 'jump' | 'leap' | 'drop';
  /** Height to the landing (m, world, + up). */
  rise: number;
  /** Horizontal distance of the flight (m, world). */
  dist: number;
}

export interface CatBodyInput {
  /**
   * P4-011: `sit` (on the haunches) and `curl` (curled up asleep) are held poses; `t` is how far it has settled into one.
   * P4-009: `crouch` is Shiro's hunting crouch (the ambush wait, and with `tell` the pounce tell).
   */
  mode: 'stand' | 'move' | 'prep' | 'air' | 'land' | 'sit' | 'curl' | 'crouch';
  /** Progress through prep, air or land (0..1), or into a held pose. */
  t: number;
  /** World speed (m/s). */
  speed: number;
  /** Weights of the three gaits (sum 1 while moving). */
  weights: Record<CatGaitName, number>;
  phases: Record<CatGaitName, number>;
  /** Vertical speed in the air over the take off speed (-1 falling .. +1 rising), for the body's pitch along the arc. */
  vy: number;
  jump: CatJumpState | null;
  /** 0..1: walking a narrow ledge (paws set in one line under the body). */
  narrow: number;
  /** Turn rate (rad/s, + left): the body leans and the head looks into it. */
  turn: number;
  /** Life clock (s) and seed. */
  life: number;
  seed: number;
  /** World scale of the model (stride lengths are per scale). */
  scale: number;
  /** P4-011: stride lengths times this (`CatLookDef.stride`; the clock must advance with the same). Default 1. */
  strideMul?: number;
  /** Pupil slit (1 resting). */
  pupil: number;
  /** Eye opening (1 wide). */
  eyeOpen?: number;
  /** The head's look at, relative to the body (rad), or null. */
  /** P6-064: `neck` is the share of the pitch on the neck (0.75 when absent; the head takes the rest). */
  look: { yaw: number; pitch: number; neck?: number } | null;
  /**
   * P4-009: the pounce tell in the crouch, 0..1 (eased in by the owner): the rump up, the hind feet treading, the hips
   * wiggling, the tail lashing, ears up and forward. 0: the still ambush crouch.
   */
  tell?: number;
  /** P4-009: a forced tail flick (Shiro's tell near the rat), 0..1; the idle flick pulse otherwise. */
  flick?: number;
}

/** Where a paw is after a solve (cat space) and whether it is planted. */
export interface PawState {
  toe: [number, number, number];
  stance: boolean;
  /** Distance the IK fell short of its target (m): 0 when the paw is where it was asked to be. */
  miss: number;
}

export type CatPawStates = Record<LegId, PawState>;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const frac = (x: number): number => x - Math.floor(x);
const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Side plane angle of a direction (y, z). */
const ang = (dy: number, dz: number): number => Math.atan2(dy, dz);
/** Turns a side plane vector (y, z) by pitch `a` (the tip of +z goes down for a > 0). */
const rot = (y: number, z: number, a: number): [number, number] => [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];

interface LegDef {
  id: LegId;
  front: boolean;
  side: 1 | -1;
  bones: [number, number, number];
  /** The bone the leg hangs from: the withers (spine4) for a fore leg, the hips for a hind leg. */
  parent: 'spine4' | 'hips';
  /** Joint positions at bind (cat space), the toe last. */
  joints: [CatV3, CatV3, CatV3, CatV3];
  lens: [number, number, number];
  bind: [number, number, number];
  /** The knee (hind) bends forward, the elbow (front) back. */
  bend: 1 | -1;
}

/** Per rig: the legs, the body chain and the bind angles, worked out once. */
export interface CatGaitRig {
  rig: CatRigDef;
  legs: Record<LegId, LegDef>;
  /** Bone indices of the root, the spine chain (hips, spine1 to spine4, neck1, neck2, head), the ears and the eyes. */
  idx: Record<string, number>;
}

const RIGS = new WeakMap<CatRigDef, CatGaitRig>();

export function gaitRig(rig: CatRigDef): CatGaitRig {
  const hit = RIGS.get(rig);
  if (hit) return hit;
  const legs = {} as Record<LegId, LegDef>;
  for (const id of LEGS) {
    const front = id[1] === 'F';
    const side = id[0] === 'L' ? 1 : -1;
    const S = side > 0 ? 'L' : 'R';
    const names = front ? [`shoulder${S}`, `elbow${S}`, `wrist${S}`] : [`thigh${S}`, `knee${S}`, `hock${S}`];
    const j = names.map((n) => rigBone(rig, n).head) as [CatV3, CatV3, CatV3];
    const toe = rig.toes[id];
    const joints: [CatV3, CatV3, CatV3, CatV3] = [j[0], j[1], j[2], toe];
    const seg = (a: CatV3, b: CatV3): [number, number] => [Math.hypot(b[1] - a[1], b[2] - a[2]), ang(b[1] - a[1], b[2] - a[2])];
    const s0 = seg(joints[0], joints[1]);
    const s1 = seg(joints[1], joints[2]);
    const s2 = seg(joints[2], joints[3]);
    legs[id] = {
      id,
      front,
      side,
      bones: names.map((n) => catBoneIndex(n)) as [number, number, number],
      parent: front ? 'spine4' : 'hips',
      joints,
      lens: [s0[0], s1[0], s2[0]],
      bind: [s0[1], s1[1], s2[1]],
      bend: front ? -1 : 1,
    };
  }
  const idx: Record<string, number> = {};
  for (const n of ['root', ...CAT_CHAIN, 'earL', 'earR', 'eyeL', 'eyeR']) idx[n] = catBoneIndex(n);
  const out = { rig, legs, idx };
  RIGS.set(rig, out);
  return out;
}

const setRot = (p: CatPose, bone: number, yaw: number, pitch: number, roll = 0): void => {
  p.rot[bone * 3] = yaw;
  p.rot[bone * 3 + 1] = pitch;
  p.rot[bone * 3 + 2] = roll;
};
const addRot = (p: CatPose, bone: number, yaw: number, pitch: number, roll = 0): void => {
  p.rot[bone * 3] = (p.rot[bone * 3] as number) + yaw;
  p.rot[bone * 3 + 1] = (p.rot[bone * 3 + 1] as number) + pitch;
  p.rot[bone * 3 + 2] = (p.rot[bone * 3 + 2] as number) + roll;
};

/** A spine chain joint after the side plane forward kinematics: its (y, z) and the accumulated pitch of its bone. */
export interface SpineJoint {
  /** Sideways position (rig m) after the spine's yaw, without the root's own yaw (P6-066). */
  x: number;
  y: number;
  z: number;
  cum: number;
  /** Accumulated yaw of the bone (rad, bones only). */
  yaw: number;
}
export type CatSpineFk = Record<(typeof CAT_CHAIN)[number], SpineJoint>;

/** Side plane forward kinematics of the spine: each joint's (y, z) and the accumulated pitch of its bone. */
export function spineFk(G: CatGaitRig, p: CatPose): CatSpineFk {
  const b = (n: string): CatV3 => rigBone(G.rig, n).head;
  const out = {} as CatSpineFk;
  let px = p.rootPos[0];
  let py = p.rootPos[1];
  let pz = p.rootPos[2];
  let cum = p.rootRot[1];
  let yaw = 0;
  let prev: CatV3 = [0, 0, 0];
  for (const n of CAT_CHAIN) {
    const h = b(n);
    const [dy, dz] = rot(h[1] - prev[1], h[2] - prev[2], cum);
    py += dy;
    px += dz * Math.sin(yaw);
    pz += dz * Math.cos(yaw);
    const i = G.idx[n] as number;
    cum += p.rot[i * 3 + 1] as number;
    yaw += p.rot[i * 3] as number;
    out[n] = { x: px, y: py, z: pz, cum, yaw };
    prev = h;
  }
  return out;
}

/**
 * P6-063: sets (or adds) a rotation authored on the P2-023 chain (`loin` the old spine1, `chest` the old spine2, `neck` the
 * old neck) as its shares on the new chain's bones (`CAT_CHAIN_SHARE`): the summed angles are the old bone's.
 */
export function setChain(p: CatPose, part: CatChainPart, yaw: number, pitch: number, roll = 0): void {
  for (const [b, k] of CAT_CHAIN_SHARE[part]) setRot(p, catBoneIndex(b), yaw * k, pitch * k, roll * k);
}
export function addChain(p: CatPose, part: CatChainPart, yaw: number, pitch: number, roll = 0): void {
  for (const [b, k] of CAT_CHAIN_SHARE[part]) addRot(p, catBoneIndex(b), yaw * k, pitch * k, roll * k);
}

/**
 * Solves one leg so its toe lands on (ty, tz) with the paw (wrist to toe, or hock to toe) at side plane angle `paw`.
 * `top` is the leg's top joint in cat space after the body pose, `parentCum` its parent bone's accumulated pitch. When
 * the target is out of reach with the paw at that angle, a planted paw lifts its heel (rolls about the toe) to reach;
 * what is still missing comes back in `miss`. Writes the three bone pitches (and the top bone's roll for `roll`).
 */
export function solveLeg(p: CatPose, L: LegDef, top: { y: number; z: number }, parentCum: number, ty: number, tz: number, paw: number, roll = 0, heel = true): number {
  const [l1, l2, l3] = L.lens;
  const reach = (l1 + l2) * 0.985;
  // Rolled in (paws under the body on a ledge) the leg's side plane tips: its height shrinks by cos(roll).
  const c = Math.cos(roll);
  const Ay = top.y;
  const Az = top.z;
  const Ty = Ay + (ty - Ay) / c;
  let wy = Ty - l3 * Math.sin(paw);
  let wz = tz - l3 * Math.cos(paw);
  let d = Math.hypot(wy - Ay, wz - Az);
  if (d > reach && heel) {
    // Heel lift: the wrist (hock) on the circle of radius l3 round the toe, as close to the top joint as it gets, the
    // higher of the two crossings with the reach circle.
    const dx = Ty - Ay;
    const dz2 = tz - Az;
    const D = Math.hypot(dx, dz2);
    if (D < reach + l3 && D > 1e-6) {
      const a = (reach * reach - l3 * l3 + D * D) / (2 * D);
      const h = Math.sqrt(Math.max(0, reach * reach - a * a));
      const my = Ay + (dx * a) / D;
      const mz = Az + (dz2 * a) / D;
      const c1: [number, number] = [my + (dz2 * h) / D, mz - (dx * h) / D];
      const c2: [number, number] = [my - (dz2 * h) / D, mz + (dx * h) / D];
      const w = c1[0] > c2[0] ? c1 : c2;
      wy = w[0];
      wz = w[1];
      paw = ang(Ty - wy, tz - wz);
      d = Math.hypot(wy - Ay, wz - Az);
    }
  }
  let miss = 0;
  if (d > reach) {
    miss = d - reach;
    const k = reach / d;
    wy = Ay + (wy - Ay) * k;
    wz = Az + (wz - Az) * k;
    d = reach;
  }
  // Folded tighter than the leg can (a deep crouch): the paw cannot reach its goal; count what is missing.
  const dMin = Math.abs(l1 - l2) + 1e-4;
  if (d < dMin) miss = Math.max(miss, dMin - d);
  d = Math.max(d, dMin);
  const uy = (wy - Ay) / d;
  const uz = (wz - Az) / d;
  const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sa = Math.sqrt(1 - ca * ca);
  // Perpendicular to the top to wrist line that points forward when the line points down.
  const ny = uz;
  const nz = -uy;
  const ey = Ay + l1 * (ca * uy + sa * L.bend * ny);
  const ez = Az + l1 * (ca * uz + sa * L.bend * nz);
  const a1 = ang(ey - Ay, ez - Az);
  const a2 = ang(wy - ey, wz - ez);
  const p1 = L.bind[0] - a1 - parentCum;
  const p2 = L.bind[1] - a2 - (parentCum + p1);
  const p3 = L.bind[2] - paw - (parentCum + p1 + p2);
  setRot(p, L.bones[0], 0, p1, roll);
  setRot(p, L.bones[1], 0, p2, 0);
  setRot(p, L.bones[2], 0, p3, 0);
  return miss;
}

/** A leg's toe target in a gait at its phase: (dz from rest, lift, the paw angle change, stance). */
function gaitPaw(G: CatGaitDef, L: LegDef, phase: number, strideRig: number): { dz: number; dy: number; dpaw: number; stance: boolean } {
  const ph = frac(phase - G.offset[L.id]);
  const S = strideRig * G.duty;
  if (ph < G.duty) {
    const s = ph / G.duty;
    return { dz: S * (0.5 - s), dy: 0, dpaw: 0, stance: true };
  }
  const u = (ph - G.duty) / (1 - G.duty);
  const lift = L.front ? G.lift[0] : G.lift[1];
  // Up early, forward through the middle, down onto the toe at the end (an eased carry, a sine lift).
  const carry = smooth(u);
  const up = Math.sin(Math.PI * Math.min(1, u * 1.08)) ** 0.85;
  // The fore paw curls back under the wrist in the carry; the hind foot folds at the hock.
  const curl = Math.sin(Math.PI * u);
  return { dz: S * (-0.5 + carry), dy: lift * up, dpaw: L.front ? -0.7 * curl : 0.3 * curl, stance: false };
}

/** While moving, the fore paws' stride is centred this far behind their standing spot (rig m). */
export const FRONT_BACK = -0.035;
/** At the gallop the hind paws' stride is centred this far back (rig m): gathered far forward, the thigh swung out of the haunch. */
export const HIND_BACK = -0.05;
/** Walking, the hind stride centred back a little too (the foot no further forward than under the flank). */
export const HIND_BACK_WALK = -0.025;

/** The neutral toe point of a leg (rest, cat space): z and y of the bind toe. */
const restToe = (L: LegDef): CatV3 => L.joints[3];

/**
 * The moving cat's pose for this step, into `out` (and the paws' state into `paws` when given). Pure: the same input
 * gives the same pose.
 */
/** A leg's goal before the solve: the toe point (cat space), the paw angle, planted or not. */
export interface LegGoal {
  tx: number;
  ty: number;
  tz: number;
  paw: number;
  stance: boolean;
}

/**
 * The body without its legs solved (`pose`: root, spine, head, ears, tail) and each leg's goal. Two plans blend (`lerpPlan`)
 * and are solved after (`solvePlan`), so a change of mode (a walk to the crouch, the air to the landing) eases the goals and
 * the planted paws stay on the floor through it (lerping two solved poses let them sink).
 */
export interface CatBodyPlan {
  pose: CatPose;
  legs: Record<LegId, LegGoal>;
  /** P6-066: 1 when the legs undo the spine's yaw and its sideways sway (paws stay planted); 0 in the crouch and the curl (their authored bends). */
  gaitYaw: number;
}

export const emptyPlan = (): CatBodyPlan => ({
  pose: emptyCatPose(),
  gaitYaw: 1,
  legs: { LF: { tx: 0, ty: 0, tz: 0, paw: 0, stance: true }, RF: { tx: 0, ty: 0, tz: 0, paw: 0, stance: true }, LH: { tx: 0, ty: 0, tz: 0, paw: 0, stance: true }, RH: { tx: 0, ty: 0, tz: 0, paw: 0, stance: true } },
});

export function copyPlan(out: CatBodyPlan, a: CatBodyPlan): CatBodyPlan {
  copyCatPose(out.pose, a.pose);
  out.gaitYaw = a.gaitYaw;
  for (const id of LEGS) Object.assign(out.legs[id], a.legs[id]);
  return out;
}

/** Blends two plans (the non leg bones, the root, the leg goals); a leg is planted when the goal `b` plants it. */
export function lerpPlan(out: CatBodyPlan, a: CatBodyPlan, b: CatBodyPlan, t: number): CatBodyPlan {
  lerpCatPose(out.pose, a.pose, b.pose, t);
  out.gaitYaw = lerp(a.gaitYaw, b.gaitYaw, t);
  for (const id of LEGS) {
    const x = a.legs[id];
    const y = b.legs[id];
    const o = out.legs[id];
    o.tx = lerp(x.tx, y.tx, t);
    o.ty = lerp(x.ty, y.ty, t);
    o.tz = lerp(x.tz, y.tz, t);
    o.paw = lerp(x.paw, y.paw, t);
    o.stance = y.stance;
  }
  return out;
}

/** Solves every leg of a plan into `out` (a copy of the plan's body with the leg bones set). */
export function solvePlan(G: CatGaitRig, plan: CatBodyPlan, out: CatPose, paws?: CatPawStates): CatPose {
  copyCatPose(out, plan.pose);
  const fk = spineFk(G, out);
  for (const id of LEGS) {
    const L = G.legs[id];
    const g = plan.legs[id];
    const parent = fk[L.parent];
    const pb = rigBone(G.rig, L.parent).head;
    const top = L.joints[0];
    const [dy, dz] = rot(top[1] - pb[1], top[2] - pb[2], parent.cum);
    // P6-066: the spine's yaw carries the top joint sideways and turns the leg with it; with `gaitYaw` the leg undoes both
    // (the yaw on its top bone, the roll toward the planted paw), so a sway or a turn bend never slides a paw.
    const gy = plan.gaitYaw;
    const Y = parent.yaw * gy;
    const lz = dz * Math.cos(Y) - (top[0] - pb[0]) * Math.sin(Y);
    const A = { y: parent.y + dy, z: parent.z + lz };
    const ax = gy * parent.x + (top[0] - pb[0]) * Math.cos(Y) + dz * Math.sin(Y);
    const h = Math.max(0.05, A.y - g.ty);
    // Paws in one line (a narrow ledge): a positive roll swings the bottom of a hanging leg toward +x (Rz turns (0, -h)
    // to (h sin r, -h cos r)).
    const narrowRoll = Math.abs(g.tx - L.joints[3][0]) > 1e-4 ? Math.asin(clamp((g.tx - L.joints[0][0]) / h, -0.4, 0.4)) : 0;
    const shift = (ax - top[0]) * gy;
    let roll = narrowRoll - (Math.abs(shift) > 1e-6 ? Math.asin(clamp(shift / h, -0.4, 0.4)) : 0);
    let tyGoal = g.ty;
    let tzGoal = g.tz;
    if (Math.abs(shift) > 1e-6) {
      // The roll turns the leg about the top bone's own axis: what shifts the toe sideways is the toe's extent along that
      // bone's y, not the world height; one solve to know the bone's pitch, then the exact roll (a second solve below).
      solveLeg(out, L, A, parent.cum, g.ty, g.tz, g.paw, roll, g.stance);
      const q = parent.cum + (out.rot[L.bones[0] * 3 + 1] as number);
      const yl = (g.ty - A.y) * Math.cos(q) + (g.tz - A.z) * Math.sin(q);
      const hEff = Math.max(0.05, -yl);
      roll = narrowRoll - Math.asin(clamp(shift / hEff, -0.4, 0.4));
      // The roll shortens the local y part only: aim the planar solve so the rolled toe lands on the goal.
      const c = Math.cos(roll);
      tyGoal = A.y + c * (g.ty - A.y + yl * (1 - c) * Math.cos(q));
      tzGoal = g.tz + yl * (1 - c) * Math.sin(q);
    }
    const miss = solveLeg(out, L, A, parent.cum, tyGoal, tzGoal, g.paw, roll, g.stance);
    out.rot[L.bones[0] * 3] = -Y;
    if (paws) paws[id] = { toe: [g.tx, g.ty, g.tz], stance: g.stance, miss };
  }
  return out;
}

/** The moving cat's pose for this step (plan and solve in one), into `out`. */
export function catBodyPose(G: CatGaitRig, inp: CatBodyInput, out: CatPose = emptyCatPose(), paws?: CatPawStates): CatPose {
  const plan = catBodyPlan(G, inp, scratchPlan);
  return solvePlan(G, plan, out, paws);
}
const scratchPlan = emptyPlan();

/**
 * P6-066 (P2-055's method): the gallop's back flex, one number spread over the whole spine. flex = mid + amp cos(2 PI (rp - at)):
 * arched when the hind paws are about to land (the gather), extended half a cycle later (the fore paws reach). Summed spine
 * pitch range is 2 amp; the loin takes `loin` of it, the chest the rest, the pelvis tips against it by `hips`.
 */
export const GALLOP_FLEX = { mid: 0.18, amp: 0.4, at: 0.95, hips: 0.45, loin: 0.62 } as const;
/** P6-066 the walk's sway (rad, per stride): the pelvis and the chest swing with their legs, the spine's bones take the difference. */
export const WALK_SWAY = { hips: 0.07, chest: 0.1, stalk: 0.7 } as const;
/** P6-066: the spine's yaw into a turn (summed over its bones, rad per rad/s, capped); the pelvis turns out by `hips` of it, the neck and skull lead. */
export const TURN_BEND = { k: 0.2, max: 0.55, hips: 0.25, neck: 0.06, head: 0.05 } as const;
/** P6-076: the fore paws land this far ahead of their standing spot and stay there through the landing (rig m). */
export const LAND_FRONT_AHEAD = 0.03;
/** P6-076 (P2-057 and P2-058's method): the back's flex through a jump: coiled in the prep, stretched in the air, tucked for the landing, compressed on the landing. */
export const JUMP_FLEX = { coil: 0.42, stretch: -0.42, tuck: 0.14, land: 0.5, dropCoil: 0.18, dropStretch: -0.16 } as const;

/**
 * P4-011: the held poses of the kitten (rig m and rad, cat space; any standing rig). Sit: the body tipped nose up about the
 * hips onto the haunches (the thigh joint `seat` over the floor, `thighZ` along the body), the fore legs straight down a
 * little ahead of the shoulders, the hind feet flat on the floor beside them (the hock down behind the toes), the tail
 * laid along the floor round the side. Curl: lying on the belly with the legs folded under (fore paws tucked back under the
 * chest, hind feet forward along the flank), the spine bent into a C toward its left, the head turned back along the flank
 * and lowered to rest, eyes shut, the tail round the right side.
 */
export const CAT_HELD = {
  sit: { pitch: 0.72, seat: 0.076, thighZ: -0.092, frontZ: 0.036, frontLift: 0.008, hindAhead: 0.088, hindY: 0.018, tailYaw: -0.55, tailPitch: -0.25 },
  curl: { hips: 0.082, front: -0.04, frontY: 0.024, hindAhead: 0.075, hindY: 0.024, neck: 0.86, yaw: { root: 0.45, hips: -0.8, loin: 0.55, chest: 0.55, neck: 0.8, head: 0.75 }, headPitch: 0.5, headRoll: -0.32, tailYaw: -0.7, tailPitch: -1.2 },
  /**
   * P4-009 Shiro's hunting crouch, P4-040 belly-down: the body flat on the floor (`sink`, the belly a few mm over it, near
   * level `pitch`), the legs folded under it: the forearms flat on the floor with the paws just out in front of the chest
   * (the toe `frontAhead` of the shoulder, `frontY` high, the paw flat), the hind feet flat along the flank with the hock on
   * the floor (`hindAhead` of the thigh joint), the knees up at the flank; the head low and level, the ears forward, the
   * tail laid on the floor. The tell lifts the rump off the floor (`tellSink`, `tellPitch`), treads the hind feet (`tread`
   * m at `wiggleHz`), wiggles the hips (`wiggleYaw` rad), lashes the tail (`lash` rad at `lashHz`), and drops the head
   * to the floor (`tellNeck`) with the ears pinned flat back (`tellEars`): the read from up close, where only his head is
   * in view.
   */
  crouch: { sink: 0.113, pitch: 0.08, flex: 0.05, neck: 0.6, faceUp: 0.55, frontAhead: 0.074, frontY: 0.02, frontPaw: -0.22, hindAhead: 0.04, hindY: 0.0245, tellSink: -0.04, tellPitch: 0.24, tellTail: 0.25, tellNeck: 0.5, tellEars: 1, tread: 0.008, wiggleHz: 4.5, wiggleYaw: 0.09, lash: 0.7, lashHz: 3.2, tailPitch: -0.45, lowTail: 0.8 },
} as const;

/** P6-068: a tail longer than this (m, base to tip) is no bob, even on a shaped path. */
const LONG_TAIL = 0.15;
/** P6-073: how a bobtail's carriage spreads down its bones (the kinks are in the first four). */
export const BOB_TAIL_SHARE: readonly number[] = [0.4, 0.3, 0.2, 0.1];

/**
 * P5-022: a tail carried down at rest (the market cat's, `tailLift` under 0) is raised in the crouch by `lowTail` times that
 * droop, so it lies along the floor instead of going under it. Shiro's bob and the kitten's tail (carried up) get 0.
 */
export function crouchTailLift(rig: CatRigDef): number {
  const t = rig.tail;
  const lift = Math.atan2(t.tip[1] - t.base[1], t.base[2] - t.tip[2]);
  return Math.max(0, -lift) * CAT_HELD.crouch.lowTail;
}

/**
 * P4-035 Shiro's pin (CH3_end): one fore paw held down on a point (Haru's back), the body lowered `sink` and tipped nose
 * down `pitch` over it, the pinning paw flat (`paw`). Rig m and rad, cat space.
 */
export const CAT_PIN = { sink: 0.03, pitch: 0.14, paw: -0.25 } as const;

/**
 * P4-035: lays the pin on a plan (after `catBodyPlan`): leg `leg`'s toe goes to `at` (cat space) and stays planted there,
 * the body sinks and tips over it, all by weight `k` (0..1, eased in and out by the owner). The other legs keep their goals
 * (the IK solves them from the lowered body, so planted paws stay on the floor). Pure.
 */
export function pinPlan(plan: CatBodyPlan, leg: LegId, at: CatV3, k: number): CatBodyPlan {
  const w = clamp(k, 0, 1);
  if (w <= 0) return plan;
  const g = plan.legs[leg];
  g.tx = lerp(g.tx, at[0], w);
  g.ty = lerp(g.ty, at[1], w);
  g.tz = lerp(g.tz, at[2], w);
  g.paw = lerp(g.paw, CAT_PIN.paw, w);
  g.stance = true;
  plan.pose.rootPos[1] -= CAT_PIN.sink * w;
  plan.pose.rootRot[1] += CAT_PIN.pitch * w;
  return plan;
}

/** P4-040: the ears pinned flat in the tell (rad on the left ear; the right mirrors it): flattened out to the sides (airplane ears). */
export const EAR_PIN = { yaw: 0, pitch: 1.1, roll: 0.9 } as const;

/** The body and the leg goals for this step. Pure: the same input gives the same plan. */
export function catBodyPlan(G: CatGaitRig, inp: CatBodyInput, plan: CatBodyPlan = emptyPlan()): CatBodyPlan {
  const out = plan.pose;
  out.rot.fill(0);
  out.rootPos = [0, 0, 0];
  out.rootRot = [0, 0, 0];
  out.eyeOpen = inp.eyeOpen ?? 1;
  out.pupil = inp.pupil;
  const I = G.idx;
  const moving = inp.mode === 'move';
  const w = moving ? inp.weights : { walk: 0, stalk: 0, run: 0 };
  const gw = (k: keyof CatGaitDef): number => (moving ? (['walk', 'stalk', 'run'] as const).reduce((s, g) => s + w[g] * (CAT_GAITS[g][k] as number), 0) : 0);
  const spd = Math.min(1, inp.speed / 0.4);
  // ---- Body: height, pitch and the spine.
  let sink = gw('sink') * spd;
  let pitch = 0;
  let flex = 0;
  let bob = 0;
  if (moving) {
    // Walk family: a small bob twice a cycle; the gallop: the body rises in the flight and the spine gathers and stretches.
    const wp = inp.phases.walk;
    const sp = inp.phases.stalk;
    bob -= (w.walk * CAT_GAITS.walk.bob * Math.cos(4 * Math.PI * wp) + w.stalk * CAT_GAITS.stalk.bob * Math.cos(4 * Math.PI * sp)) * spd;
    const rp = inp.phases.run;
    bob += w.run * CAT_GAITS.run.bob * Math.sin(2 * Math.PI * (rp - 0.32));
    flex = w.run * (GALLOP_FLEX.mid + GALLOP_FLEX.amp * Math.cos(2 * Math.PI * (rp - GALLOP_FLEX.at)));
    pitch += w.run * 0.05 * Math.sin(2 * Math.PI * (rp - 0.05));
  }
  const jt = inp.t;
  const J = inp.jump;
  if (inp.mode === 'prep') {
    // Gather: the body sinks onto the hind legs (rump down, nose up for a jump up; level and long for a leap).
    const k = smooth(jt / 0.8);
    const up = J ? clamp(J.rise / 1.0, -1, 1) : 0;
    sink = (0.028 + 0.03 * Math.max(0, up)) * k;
    pitch = -0.14 * Math.max(0, up) * k + 0.06 * Math.max(0, -up) * k;
    // P6-076: the back coils (the rat's bunch before the push).
    flex = (J?.kind === 'drop' ? JUMP_FLEX.dropCoil : JUMP_FLEX.coil) * k;
  } else if (inp.mode === 'air') {
    // Along the arc: nose up while rising, tipping down onto the landing (a drop keeps the body nearer level: the cat
    // reaches down with its forelegs rather than diving); stretched out over a leap.
    pitch = J?.kind === 'drop' ? clamp(-inp.vy * 0.3, -0.2, 0.3) : clamp(-inp.vy * 0.42, -0.45, 0.5);
    // P6-076: the body stretches long through the flight and tucks for the landing (a drop: only a little).
    const stretch = J?.kind === 'drop' ? JUMP_FLEX.dropStretch : JUMP_FLEX.stretch;
    flex = lerp(stretch, JUMP_FLEX.tuck, smooth((jt - 0.55) / 0.4));
  } else if (inp.mode === 'land') {
    const k = 1 - smooth(jt);
    const big = J ? clamp(-J.rise / 1.5, 0, 1) : 0;
    sink = (0.035 + 0.04 * big) * Math.sin(Math.PI * Math.min(1, jt * 1.6 + 0.15)) + 0.01 * k;
    pitch = 0.16 * k;
    // P6-076: the spine compresses on touch down, then the hind legs catch up and it opens again (the rat's land squash).
    flex = JUMP_FLEX.land * Math.sin(Math.PI * Math.min(1, jt * 1.3 + 0.1));
  } else if (inp.mode === 'sit') {
    pitch = -CAT_HELD.sit.pitch * smooth(jt);
  } else if (inp.mode === 'crouch') {
    // P4-009: sunk low, the chest lowest; the tell sinks a little more and tips the rump up.
    const C = CAT_HELD.crouch;
    const k = smooth(jt);
    const tl = clamp(inp.tell ?? 0, 0, 1);
    sink = (C.sink + C.tellSink * tl) * k;
    pitch = (C.pitch + C.tellPitch * tl) * k;
    flex = C.flex * k;
  } else if (inp.mode === 'curl') {
    // Lying down: the hips come down to `hips` over the floor, the shoulders a little lower still (the chest on the paws).
    const k = smooth(jt);
    sink = (rigBone(G.rig, 'hips').head[1] - CAT_HELD.curl.hips) * k;
    pitch = 0.04 * k;
    flex = 0.12 * k;
  }
  out.rootPos[1] = -sink + bob;
  out.rootRot[1] = pitch;
  // P4-011 sit: tipped about the floor origin, the thigh joint is then lifted to the seat and moved along the body.
  const held = inp.mode === 'sit' || inp.mode === 'curl' ? smooth(jt) : 0;
  let thighAt: { y: number; z: number } | null = null;
  if (inp.mode === 'sit') {
    const th = rigBone(G.rig, 'thighL').head;
    const [y0, z0] = rot(th[1], th[2], pitch);
    const wantY = lerp(th[1], CAT_HELD.sit.seat, held);
    const wantZ = lerp(th[2], CAT_HELD.sit.thighZ, held);
    out.rootPos[1] = wantY - y0;
    out.rootPos[2] = wantZ - z0;
    thighAt = { y: wantY, z: wantZ };
  }
  // No bank into a turn: a rolled body tips the legs' side planes and the planted paws would leave the floor.
  // Spine: arched (flex > 0) the hips curl the rump under and the shoulders drop.
  // P6-066: moving and jumping the flex is spread over the whole spine (the rat's method), the pelvis tipping against it by
  // less than the old hinge did; the crouch and the curl keep their tuned bend.
  const gaited = inp.mode === 'move' || inp.mode === 'prep' || inp.mode === 'air' || inp.mode === 'land';
  const hipShare = gaited ? GALLOP_FLEX.hips : 1;
  const loinShare = gaited ? GALLOP_FLEX.loin : 0.9;
  const chestShare = gaited ? 1 - GALLOP_FLEX.loin : 0.35;
  // The spine sways in yaw with the legs (the pelvis and the chest swing with their own legs; the bones between take the
  // difference) and bends into a turn with the pelvis turned out by a quarter of it.
  let hipYaw = 0;
  let spineYaw = 0;
  if (moving) {
    const wk = (w.walk + WALK_SWAY.stalk * w.stalk) * spd;
    const ph = w.walk * inp.phases.walk + w.stalk * inp.phases.stalk + w.run * inp.phases.run;
    hipYaw = -WALK_SWAY.hips * wk * Math.cos(2 * Math.PI * ph);
    const chestYaw = -WALK_SWAY.chest * wk * Math.cos(2 * Math.PI * (ph - 0.25));
    spineYaw = chestYaw - hipYaw;
    const bend = clamp(inp.turn * TURN_BEND.k, -TURN_BEND.max, TURN_BEND.max);
    spineYaw += bend;
    hipYaw -= bend * TURN_BEND.hips;
  }
  setRot(out, I['hips'] as number, hipYaw, -flex * hipShare, 0);
  setChain(out, 'loin', spineYaw * 0.5, flex * loinShare, 0);
  setChain(out, 'chest', spineYaw * 0.5, flex * chestShare, 0);
  plan.gaitYaw = inp.mode === 'crouch' || inp.mode === 'curl' ? 0 : 1;
  // ---- Head: held level on a moving body (cats keep their head still), lowered in the stalk, turned into a turn.
  const fk0 = spineFk(G, out);
  const tell = inp.mode === 'crouch' ? clamp(inp.tell ?? 0, 0, 1) * smooth(jt) : 0;
  // P4-040: in the tell the head goes down to the floor (on top of the crouch's low head).
  const neckGoal = gw('neck') * spd + (inp.mode === 'prep' ? 0.1 : inp.mode === 'air' ? -0.05 : inp.mode === 'land' ? 0.12 * (1 - smooth(jt)) : inp.mode === 'crouch' ? CAT_HELD.crouch.neck * smooth(jt) + CAT_HELD.crouch.tellNeck * tell : inp.mode === 'curl' ? CAT_HELD.curl.neck * smooth(jt) : 0);
  // P6-066: the neck counters what the bob and the flex do to the skull so the head stays steadier than the withers (a pitch
  // of the two even neck bones moves the skull 3/4 of the neck's reach).
  let neckSteady = 0;
  if (moving) {
    const reach = Math.max(0.02, rigBone(G.rig, 'head').head[2] - rigBone(G.rig, 'neck1').head[2]);
    const gain = 0.8 * (w.walk + w.stalk) + 0.6 * w.run;
    neckSteady = clamp((gain * (fk0.head.y - (rigBone(G.rig, 'head').head[1] - sink))) / (0.75 * reach), -0.3, 0.3);
  }
  const neckP = neckGoal - fk0.spine4.cum * 0.6 + neckSteady;
  const leadNeck = moving ? clamp(inp.turn * TURN_BEND.neck, -0.3, 0.3) : 0;
  setChain(out, 'neck', leadNeck, neckP, 0);
  const gaitNeck = gw('neck') * spd;
  // P6-064: how far the head turns its face back up on top of keeping its angle: per gait (`headUp`), the crouch a fixed lift
  // (its face held where the P4-040 crouch held it, however far the raised neck now drops), the tell 0.7 of its drop, the
  // curl none (the head lies down on the flank).
  const heldUp =
    inp.mode === 'crouch' ? CAT_HELD.crouch.faceUp * smooth(jt) + CAT_HELD.crouch.tellNeck * tell * 0.7 : inp.mode === 'curl' ? CAT_HELD.curl.neck * smooth(jt) * 0.3 : (neckGoal - gaitNeck) * 0.7;
  const headP = -(fk0.spine4.cum + neckP) * 0.85 - heldUp - gw('headUp') * gaitNeck;
  setRot(out, I['head'] as number, clamp(inp.turn * TURN_BEND.head, -0.3, 0.3), headP, 0);
  if (inp.look) {
    // P6-064: a nod is carried more by the raised neck (a head down over the floor drops the neck, not only the skull).
    const nk = inp.look.neck ?? 0.75;
    // P6-066: a look spreads down the neck bones and into the upper spine (none in the crouch and curl, which hold their authored bends).
    const upper = inp.mode === 'crouch' || inp.mode === 'curl' ? 0 : LOOK_UPPER;
    addChain(out, 'chest', inp.look.yaw * upper, 0);
    addChain(out, 'neck', inp.look.yaw * LOOK_NECK, inp.look.pitch * nk);
    addRot(out, I['head'] as number, inp.look.yaw * (1 - LOOK_NECK - upper), inp.look.pitch * (1 - nk));
  }
  if (inp.mode === 'stand') {
    // P6-066 the standing idle: the ribs breathe through the chest, the weight shifts from side to side and foot to foot, the
    // head looks round on the neck every few seconds (when nothing else is looking).
    // P7-293: the breath's rate wanders and the neck takes the chest's tip back, so the head keeps its angle (it nodded with
    // every breath at a fixed 0.6 Hz); the weight shift is slow noise, not two sines. `idleCadenceDebug.old`: as before.
    const L = inp.life;
    const old = idleCadenceDebug.old;
    const br = 0.014 * Math.sin(2 * Math.PI * catBreathPhase(L, 0.6, inp.seed) + inp.seed);
    addChain(out, 'chest', 0, br);
    if (!old) addChain(out, 'neck', 0, -br);
    const ns = Math.round(inp.seed * 1000);
    const sh = old ? 0.5 * Math.sin(L * 0.9 + inp.seed) + 0.5 * Math.sin(L * 0.37 + inp.seed * 2) : 0.75 * vnoise(L * 0.13, ns + 21) + 0.25 * vnoise(L * 0.41, ns + 22);
    out.rootPos[0] += 0.005 * sh;
    out.rootPos[2] += 0.004 * (old ? Math.sin(L * 0.7 + inp.seed * 1.7) : vnoise(L * 0.11, ns + 23));
    addRot(out, I['hips'] as number, 0.03 * sh, 0);
    addChain(out, 'loin', -0.03 * sh, 0);
    if (!inp.look) {
      const g = idleGlance(L, inp.seed);
      addChain(out, 'chest', g.yaw * LOOK_UPPER, 0);
      addChain(out, 'neck', g.yaw * LOOK_NECK, g.pitch * 0.6);
      addRot(out, I['head'] as number, g.yaw * (1 - LOOK_NECK - LOOK_UPPER), g.pitch * 0.4);
    }
  }
  if (tell > 0) {
    // P4-009 the tell: the hips wiggle side to side over the treading hind feet.
    addRot(out, I['hips'] as number, CAT_HELD.crouch.wiggleYaw * tell * Math.sin(2 * Math.PI * CAT_HELD.crouch.wiggleHz * inp.life), 0);
  }
  if (inp.mode === 'curl') {
    // The C: each spine bone turned toward the left, the head round along the flank and laid down, tipped to rest.
    const C = CAT_HELD.curl;
    out.rootRot[0] = C.yaw.root * held;
    addRot(out, I['hips'] as number, C.yaw.hips * held, 0);
    addChain(out, 'loin', C.yaw.loin * held, 0);
    addChain(out, 'chest', C.yaw.chest * held, 0);
    addChain(out, 'neck', C.yaw.neck * held, C.headPitch * 0.4 * held);
    addRot(out, I['head'] as number, C.yaw.head * held, C.headPitch * 0.6 * held, C.headRoll * held);
    out.eyeOpen = lerp(out.eyeOpen, 0, held);
  }
  // Ears: up and forward walking, laid back a little at the run and in the air.
  const back = moving ? w.run * 0.35 : inp.mode === 'air' ? 0.4 : 0;
  const twL = earTwitch(inp.life, 3.3, inp.seed + 1);
  const twR = earTwitch(inp.life + 1.4, 3.9, inp.seed + 2);
  const lay = inp.mode === 'curl' ? 0.3 * held : 0;
  // P4-040: the tell pins the ears flat back and out (the twitches stop): the read from up close.
  const pin = CAT_HELD.crouch.tellEars * tell;
  const twitch = 1 - pin;
  setRot(out, I['earL'] as number, -0.25 * (back + lay) + 0.35 * twL * twitch - EAR_PIN.yaw * pin, 0.35 * (back + lay) + 0.25 * twL * twitch + EAR_PIN.pitch * pin, 0.2 * twL * twitch - EAR_PIN.roll * pin);
  setRot(out, I['earR'] as number, 0.25 * (back + lay) - 0.35 * twR * twitch + EAR_PIN.yaw * pin, 0.35 * (back + lay) + 0.25 * twR * twitch + EAR_PIN.pitch * pin, -0.2 * twR * twitch + EAR_PIN.roll * pin);
  // Tail (the bob): carried up, a lazy sway and now and then the white flick (Shiro's tell, GAME.md).
  const crouchK = inp.mode === 'crouch' ? smooth(jt) : 0;
  const carriage = lerp(lerp(gw('tail') * spd + (inp.mode === 'air' ? 0.15 : 0) + (moving ? 0 : 0.15), CAT_HELD.crouch.tailPitch + crouchTailLift(G.rig), crouchK), CAT_HELD.crouch.tellTail, tell);
  // P4-009: a forced flick (the tell near the rat) or the tell's lash beat the idle pulse.
  const flickAmp = Math.max(tailFlick(inp.life, 5.5, 0.45, inp.seed + 3), clamp(inp.flick ?? 0, 0, 1));
  let flick = flickAmp * Math.sin((inp.life * 2 * Math.PI) / 0.3);
  if (tell > 0) flick = lerp(flick, (CAT_HELD.crouch.lash / 0.25) * Math.sin(2 * Math.PI * CAT_HELD.crouch.lashHz * inp.life), tell);
  const sway = Math.sin(inp.life * 1.7 + inp.seed) * 0.12;
  // P6-073: a bobtail bends through its first bones (the kinks), lifts with the mood (up in the air and the pounce) and
  // moves with the body: a sway against the hips and a small lift on each hind step, lagging down the tail.
  // P6-068: the market cat's long tail has a shaped path too, but in flight it trails: the bob's lift packed into the first bones hooked it up near vertical.
  const tailSpan = Math.hypot(G.rig.tail.tip[1] - G.rig.tail.base[1], G.rig.tail.tip[2] - G.rig.tail.base[2]);
  const bobbed = G.rig.tail.joints !== undefined && !(inp.mode === 'air' && tailSpan > LONG_TAIL);
  const strideK = moving ? w.walk + 0.45 * w.stalk + 0.6 * w.run : 0;
  const stridePhase = moving ? w.walk * inp.phases.walk + w.stalk * inp.phases.stalk + w.run * inp.phases.run : 0;
  const bobLift = bobbed ? (inp.mode === 'air' ? 0.45 : 0) + 0.3 * tell : 0;
  for (let i = 0; i < CAT_TAIL_BONES; i++) {
    const b = catBoneIndex(`tail${i}`);
    if (bobbed) {
      const share = BOB_TAIL_SHARE[i] ?? 0;
      const lag = stridePhase - 0.06 * i;
      const yaw = sway * share * 1.6 + flick * 0.3 + strideK * 0.2 * share * 2 * Math.sin(2 * Math.PI * lag);
      const pitch = (carriage + bobLift) * share + flick * 0.16 + strideK * 0.1 * share * 2 * Math.sin(4 * Math.PI * lag);
      setRot(out, b, yaw, pitch, 0);
      continue;
    }
    // P6-068 a long tail in flight trails behind the leap: it gives back the lift the stretched hips and the arc's pitch tip into it, or it whips up near vertical with a kink at its root.
    const airTail = inp.mode === 'air' ? clamp(carriage * 0.4 - 0.9 * Math.max(0, -flex * hipShare + pitch), -0.9, 0.3) : carriage;
    const trim = inp.mode === 'air' ? 0.6 : 1;
    setRot(out, b, (i === 0 ? sway : sway * 0.3) + flick * 0.25 * trim, i === 0 ? airTail : 0.04 + flick * 0.12 * trim, 0);
  }
  if (held > 0) {
    // Sat or curled: the tail laid on the floor round the right side (a slow sway left in it when sitting).
    const H = inp.mode === 'sit' ? CAT_HELD.sit : CAT_HELD.curl;
    const still = inp.mode === 'curl' ? 0 : 1;
    for (let i = 0; i < CAT_TAIL_BONES; i++) {
      const b = catBoneIndex(`tail${i}`);
      const y = (i === 0 ? H.tailYaw : H.tailYaw * 0.35) + sway * 0.3 * still;
      const p = i === 0 ? H.tailPitch : inp.mode === 'curl' ? 0.12 : -0.05;
      out.rot[b * 3] = lerp(out.rot[b * 3] as number, y, held);
      out.rot[b * 3 + 1] = lerp(out.rot[b * 3 + 1] as number, p, held);
    }
  }
  // ---- Leg goals.
  const strideW = (g: CatGaitName): number => CAT_GAITS[g].stride(inp.speed / Math.max(0.2, inp.scale)) * (inp.strideMul ?? 1);
  for (const id of LEGS) {
    const L = G.legs[id];
    const rest = restToe(L);
    let ty = rest[1];
    let tz = rest[2];
    let paw = L.bind[2];
    let stance = true;
    if (moving) {
      // Each gait's paw target, blended by the gait weights (one gait at a time except at a change of pace).
      let bz = 0;
      let by = 0;
      let bp = 0;
      let st = 0;
      for (const g of ['walk', 'stalk', 'run'] as const) {
        if (w[g] <= 0) continue;
        const r = gaitPaw(CAT_GAITS[g], L, inp.phases[g], strideW(g));
        bz += w[g] * r.dz;
        by += w[g] * r.dy;
        bp += w[g] * r.dpaw;
        st += w[g] * (r.stance ? 1 : 0);
      }
      // Standing still the paws stay put (the stride shrinks to nothing as the cat stops).
      // The stance sweep is never scaled (a planted paw must move back at the body's speed); the lift fades out at a
      // crawl so a stopping cat does not hold a paw up.
      // The fore paws' contact centres under the shoulder (the rest stance has them ahead of it, out of reach at a stride).
      tz += bz + (L.front ? FRONT_BACK * spd : (HIND_BACK * w.run + HIND_BACK_WALK * (w.walk + w.stalk)) * spd);
      ty += by * spd;
      paw += bp * spd;
      stance = st >= 0.5;
    } else if (inp.mode === 'prep') {
      // Gathered: the hind feet come forward under the body, the forepaws back a little; the hind foot lies flatter (the
      // hock comes down and back as the haunches sink).
      const k = smooth(jt / 0.8);
      tz += (L.front ? -0.02 : 0.035) * k;
      if (!L.front) paw += 0.22 * k;
    } else if (inp.mode === 'air') {
      // Take off: the hind legs push out behind, the fore legs tuck up; then the fore legs reach for the landing and the
      // hind legs fold under the haunches; at the end both pairs come down to meet the floor.
      const u = jt;
      const drop = J?.kind === 'drop';
      // A drop has no push: it steps off, the forelegs reach down for the floor almost at once and the hind legs stay
      // under the body.
      const push = drop ? 0 : 1 - smooth(u / 0.3);
      const reach = smooth((u - (drop ? 0 : 0.15)) / (drop ? 0.3 : 0.45));
      const down = smooth((u - (drop ? 0.45 : 0.7)) / (drop ? 0.55 : 0.3));
      stance = false;
      if (L.front) {
        tz += lerp(lerp(0.0, 0.11, reach), LAND_FRONT_AHEAD, down) - 0.03 * push;
        ty += lerp(lerp(0.07, 0.035, reach), 0.0, down);
        paw += lerp(-0.9 * push - 0.35 * (1 - push), -0.1, down);
      } else {
        tz += lerp(lerp(-0.13, 0.05, smooth((u - 0.1) / 0.4)), 0.02, down);
        ty += lerp(lerp(0.0, 0.075, smooth((u - 0.1) / 0.4)), 0.02, down);
        paw += lerp(-0.6 * push, 0.35, smooth((u - 0.1) / 0.4)) * (1 - down * 0.5);
      }
    } else if (inp.mode === 'land') {
      // P6-076: the fore paws touch down a little ahead and stay exactly there (no slip), the hind feet catch up a moment
      // later and plant.
      const u = jt;
      if (L.front) tz += LAND_FRONT_AHEAD;
      else {
        const k = 1 - smooth(u / 0.35);
        ty += 0.03 * k;
        tz += 0.03 * k;
        // The hind foot takes the sink flat (as in the crouch), then stands up again.
        paw += 0.2 * Math.sin(Math.PI * Math.min(1, u * 1.3));
        stance = u > 0.35;
      }
    } else if (inp.mode === 'sit') {
      // Fore legs straight down a little ahead of the shoulders; the hind feet flat, forward of the haunch.
      const S = CAT_HELD.sit;
      if (L.front) {
        tz = lerp(tz, S.frontZ, held);
        ty += S.frontLift * held;
      } else {
        tz = lerp(tz, (thighAt?.z ?? tz) + S.hindAhead, held);
        ty = lerp(ty, S.hindY, held);
        paw = lerp(paw, 0, held);
      }
    } else if (inp.mode === 'crouch') {
      // P4-009, P4-040: the legs fold under the body lying on the floor (the IK does it). In the tell the hind feet tread
      // in turn.
      const C = CAT_HELD.crouch;
      const k = smooth(jt);
      // P4-040 belly-down: each paw goes to a spot set from its leg's top joint, flat on the floor.
      tz = lerp(tz, L.joints[0][2] + (L.front ? C.frontAhead : C.hindAhead), k);
      ty = lerp(ty, L.front ? C.frontY : C.hindY, k);
      paw = lerp(paw, L.front ? C.frontPaw : 0, k);
      if (!L.front) {
        if (tell > 0) {
          const ph = Math.sin(2 * Math.PI * C.wiggleHz * inp.life + (L.side > 0 ? 0 : Math.PI));
          const up = Math.max(0, ph);
          ty += C.tread * tell * up;
          stance = up < 0.3;
        }
      }
    } else if (inp.mode === 'curl') {
      // Folded under: the fore paws tucked back under the chest (the paw pointing back), the hind feet along the flank.
      const C = CAT_HELD.curl;
      if (L.front) {
        tz = lerp(tz, L.joints[0][2] + C.front, held);
        ty = lerp(ty, C.frontY, held);
        paw = lerp(paw, Math.PI - 0.15, held);
      } else {
        tz = lerp(tz, L.joints[0][2] + C.hindAhead, held);
        ty = lerp(ty, C.hindY, held);
        paw = lerp(paw, 0, held);
      }
    }
    // Paws in one line on a narrow ledge: the leg rolls in under the body.
    const n = clamp(inp.narrow, 0, 1);
    const g = plan.legs[id];
    g.tx = lerp(L.joints[3][0], L.side * 0.006, n);
    g.ty = ty;
    g.tz = tz;
    g.paw = paw;
    g.stance = stance;
  }
  out.breath = (inp.mode === 'curl' ? 0.0018 : 0.0012) * (0.5 + 0.5 * Math.sin(2 * Math.PI * catBreathPhase(inp.life, moving ? 1.4 : inp.mode === 'curl' ? 0.35 : 0.6, inp.seed) + inp.seed));
  return plan;
}

/** A fresh paw state record. */
export const emptyPaws = (): CatPawStates => ({
  LF: { toe: [0, 0, 0], stance: true, miss: 0 },
  RF: { toe: [0, 0, 0], stance: true, miss: 0 },
  LH: { toe: [0, 0, 0], stance: true, miss: 0 },
  RH: { toe: [0, 0, 0], stance: true, miss: 0 },
});
