import { BIKE } from './bikeSpec';
import { BODY, type ArmHold, type IdleStyle } from './params';
import { COAT_KNEE_Y } from './skeleton';

/**
 * Procedural human poses. Pure functions: a state, a gait cycle, a clock and a style go in, a flat numeric pose comes
 * out. The animator blends poses and the model applies them to bones.
 *
 * Conventions (model faces +z, +y up, +x is the human's left, meters and radians):
 *  - thigh, arm: swing forward is positive. knee, elbow: flexion is positive (shin back, forearm forward).
 *  - foot: world pitch of the foot, toes up positive. ab: arm abduction outward positive.
 *  - pelvis, spine, chest pitch: leaning forward is positive. head pitch: looking down is positive.
 *  - hipsY is the hip joint height minus its standing height (negative is lower).
 * Legs are solved with two bone IK in the sagittal plane, so a planted foot stays planted exactly.
 */
export type HumanState = 'idle' | 'walk' | 'run' | 'turn' | 'look' | 'peer' | 'stomp' | 'reach' | 'sit' | 'ride' | 'spray' | 'kneel' | 'lamp' | 'sweep' | 'doze' | 'cradle';

/** P3-012: `spray` (a sprayer's wand at the floor), `kneel` (down on one knee to lay something on the floor), `lamp` (looking up at a lamp overhead). */
export const HUMAN_STATES: readonly HumanState[] = ['idle', 'walk', 'run', 'turn', 'look', 'peer', 'stomp', 'reach', 'sit', 'ride', 'spray', 'kneel', 'lamp', 'sweep', 'doze'];

export const POSE_KEYS = [
  'hipsX', 'hipsY', 'hipsZ',
  'pelvisPitch', 'pelvisYaw', 'pelvisRoll',
  'spinePitch', 'spineYaw', 'spineRoll',
  'chestPitch', 'chestYaw', 'chestRoll',
  'headPitch', 'headYaw', 'headRoll',
  'thighL', 'kneeL', 'footL', 'rollL',
  'thighR', 'kneeR', 'footR', 'rollR',
  'armL', 'abL', 'elbowL',
  'armR', 'abR', 'elbowR',
  'coatFL', 'coatFR', 'coatBL', 'coatBR', 'coatYaw', 'coatRoll',
  'coatFL2', 'coatFR2', 'coatBL2', 'coatBR2',
  // P2B-031: the upper arm's turn about its own length (humeral twist, + turns the elbow of the left arm forward and up). Only the
  // idle layer sets it (a hand behind the head); every solver leaves it 0.
  'twistL', 'twistR',
] as const;

export type PoseKey = (typeof POSE_KEYS)[number];
export type HumanPose = Record<PoseKey, number>;

export const neutralPose = (): HumanPose => {
  const p = {} as HumanPose;
  for (const k of POSE_KEYS) p[k] = 0;
  return p;
};

export function lerpPose(a: HumanPose, b: HumanPose, t: number, out: HumanPose = a): HumanPose {
  for (const k of POSE_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

export const copyPose = (from: HumanPose, to: HumanPose): HumanPose => {
  for (const k of POSE_KEYS) to[k] = from[k];
  return to;
};

/** What the solver needs to know about the person (from `HumanVariant`). */
export interface HumanStyle {
  holdL: ArmHold;
  holdR: ArmHold;
  swingL: number;
  swingR: number;
  /** Cadence multiplier (more than 1 is slower and heavier). */
  heavy: number;
  /** Idle posture of this person, if any. */
  idle?: IdleStyle;
}

export const DEFAULT_STYLE: HumanStyle = {
  holdL: { arm: 0, ab: 0.1, elbow: 0.2 },
  holdR: { arm: 0, ab: 0.1, elbow: 0.2 },
  swingL: 1,
  swingR: 1,
  heavy: 1,
};

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const clamp01 = (x: number): number => clamp(x, 0, 1);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------------------------------------------------
// Two bone IK

const tmp = { a: 0, b: 0 };

/** Planar two bone IK from a joint to a target (z forward, y up, relative to the joint). Writes `[swing, flex]`. */
function ik2(tz: number, ty: number, a: number, b: number, forwardKnee: boolean, out: { a: number; b: number }): void {
  const dMax = (a + b) * 0.9995;
  const dMin = Math.abs(a - b) + 0.02;
  const d = clamp(Math.hypot(tz, ty), dMin, dMax);
  const phi = Math.atan2(tz, -ty);
  const delta = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
  const flex = Math.PI - Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
  out.a = forwardKnee ? phi + delta : phi - delta;
  out.b = flex;
}

type Side = 'L' | 'R';

/** Points a leg at an ankle position (world z forward, world ankle height) and sets the foot pitch. */
function setLeg(p: HumanPose, side: Side, ankleZ: number, ankleY: number, pitch: number): void {
  const hz = p.hipsZ;
  const hy = BODY.hipY + p.hipsY;
  ik2(ankleZ - hz, ankleY - hy, BODY.thigh, BODY.shin, true, tmp);
  if (side === 'L') {
    p.thighL = tmp.a;
    p.kneeL = tmp.b;
    p.footL = pitch;
  } else {
    p.thighR = tmp.a;
    p.kneeR = tmp.b;
    p.footR = pitch;
  }
}

/** Leans legs sideways so the feet stay under the hips when the hips shift sideways. */
function legRoll(p: HumanPose): void {
  const r = -p.hipsX / 0.8;
  p.rollL = r;
  p.rollR = r;
}

/** Torso lean (rad, forward positive) summed over pelvis, spine and chest. */
const lean = (p: HumanPose): number => p.pelvisPitch + p.spinePitch + p.chestPitch;

/** Shoulder position in the sagittal plane (z, y) for the current hips and torso lean. */
export function shoulderPos(p: HumanPose): { z: number; y: number } {
  const th = lean(p);
  const up = BODY.shoulderY - BODY.hipY;
  return { z: p.hipsZ + up * Math.sin(th), y: BODY.hipY + p.hipsY + up * Math.cos(th) };
}

/** Points an arm so the wrist reaches (z, y) in the sagittal plane. Wrist target, not fingertip. */
function setArm(p: HumanPose, side: Side, wristZ: number, wristY: number, ab: number): void {
  const s = shoulderPos(p);
  ik2(wristZ - s.z, wristY - s.y, BODY.upperArm, BODY.foreArm, false, tmp);
  const swing = tmp.a + lean(p);
  if (side === 'L') {
    p.armL = swing;
    p.elbowL = tmp.b;
    p.abL = ab;
  } else {
    p.armR = swing;
    p.elbowR = tmp.b;
    p.abR = ab;
  }
}

/** Sets an arm to a hold pose (shoulder swing, abduction, elbow), compensating for the torso lean. */
function holdArm(p: HumanPose, side: Side, h: ArmHold, add = 0, addElbow = 0): void {
  if (side === 'L') {
    p.armL = h.arm + add;
    p.abL = h.ab;
    p.elbowL = h.elbow + addElbow;
  } else {
    p.armR = h.arm + add;
    p.abR = h.ab;
    p.elbowR = h.elbow + addElbow;
  }
}

/** Ankle position (relative to the root, z forward and height) from a solved pose, by forward kinematics. */
export function ankleOf(p: HumanPose, side: Side): { z: number; y: number } {
  const thigh = side === 'L' ? p.thighL : p.thighR;
  const knee = side === 'L' ? p.kneeL : p.kneeR;
  const hz = p.hipsZ;
  const hy = BODY.hipY + p.hipsY;
  const kz = hz + BODY.thigh * Math.sin(thigh);
  const ky = hy - BODY.thigh * Math.cos(thigh);
  const sw = thigh - knee;
  return { z: kz + BODY.shin * Math.sin(sw), y: ky - BODY.shin * Math.cos(sw) };
}

/** Wrist position (relative to the root) by forward kinematics, for tests and lab checks. */
export function wristOf(p: HumanPose, side: Side): { z: number; y: number } {
  const s = shoulderPos(p);
  const arm = (side === 'L' ? p.armL : p.armR) - lean(p);
  const elbow = side === 'L' ? p.elbowL : p.elbowR;
  const ez = s.z + BODY.upperArm * Math.sin(arm);
  const ey = s.y - BODY.upperArm * Math.cos(arm);
  const fa = arm + elbow;
  return { z: ez + BODY.foreArm * Math.sin(fa), y: ey - BODY.foreArm * Math.cos(fa) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Walk and run

/** Cycle time (s) of one full gait cycle (two steps) at ground speed `v`. */
export function cycleTime(v: number, heavy = 1): number {
  return lerp(1.05 * heavy, 0.7, clamp01((v - 1.1) / 1.4));
}

/** Meters travelled per full cycle (two steps). */
export const cycleLength = (v: number, heavy = 1): number => Math.max(0.05, v) * cycleTime(v, heavy);

export interface GaitShape {
  /** Fraction of a foot's cycle spent on the ground. */
  stance: number;
  /** Stance fraction at which the foot is flat, and at which the heel lifts. */
  flat: number;
  heelOff: number;
  /** Ankle clearance of the swing foot (m). */
  lift: number;
  /** Hip travel during one stance (m). */
  travel: number;
  hipLow: number;
  bob: number;
  sway: number;
  armAmp: number;
  /** 0 walking, 1 running. */
  run: number;
}

export function gaitShape(v: number, heavy = 1): GaitShape {
  const r = clamp01((v - 1.4) / 0.8);
  const stance = lerp(0.62, 0.36, r);
  return {
    stance,
    flat: lerp(0.2, 0.12, r),
    heelOff: lerp(0.62, 0.5, r),
    lift: lerp(0.07, 0.2, r),
    travel: stance * cycleLength(v, heavy),
    hipLow: lerp(0.826, 0.8, r),
    bob: lerp(0.048, 0.07, r),
    sway: lerp(0.014, 0.008, r),
    armAmp: lerp(0.4, 0.95, r),
    run: r,
  };
}

const HEEL_PITCH = 0.3;
const TOE_PITCH = -0.55;

const rotZY = (zr: number, yr: number, g: number): [number, number] => [zr * Math.cos(g) - yr * Math.sin(g), zr * Math.sin(g) + yr * Math.cos(g)];

export interface FootSample {
  /** Ankle position relative to the hip centre (z forward) and above the ground. */
  z: number;
  y: number;
  /** Foot pitch, toes up positive. */
  pitch: number;
  /** True while the foot is on the ground. */
  stance: boolean;
}

/** Heel to ball distance of the shoe (m). */
const FOOT_ROLL = BODY.ballZ - BODY.heelZ;

function stanceSample(k: number, g: GaitShape, out: FootSample): void {
  // The heel (then the ball) is a fixed point on the ground; the hip moves forward by `travel * k`.
  const heel = g.travel / 2 + BODY.heelZ;
  const hip = g.travel * k;
  let pitch = 0;
  let az: number;
  let ay: number;
  if (k < g.heelOff) {
    pitch = k < g.flat ? HEEL_PITCH * (1 - smooth(k / g.flat)) : 0;
    const [dz, dy] = rotZY(-BODY.heelZ, BODY.ankleY, pitch);
    az = heel + dz;
    ay = dy;
  } else {
    pitch = TOE_PITCH * smooth((k - g.heelOff) / (1 - g.heelOff));
    const [dz, dy] = rotZY(-BODY.ballZ, BODY.ankleY, pitch);
    az = heel + FOOT_ROLL + dz;
    ay = dy;
  }
  out.z = az - hip;
  out.y = ay;
  out.pitch = pitch;
  out.stance = true;
}

const sA: FootSample = { z: 0, y: 0, pitch: 0, stance: true };
const sB: FootSample = { z: 0, y: 0, pitch: 0, stance: true };

/** One foot of the gait at cycle fraction `u` in [0, 1): 0 is heel strike. */
export function footSample(u: number, g: GaitShape, out: FootSample): FootSample {
  if (u < g.stance) {
    stanceSample(u / g.stance, g, out);
    return out;
  }
  const w = (u - g.stance) / (1 - g.stance);
  stanceSample(1, g, sA);
  stanceSample(0, g, sB);
  const e = smooth(w);
  out.z = sA.z + (sB.z - sA.z) * e;
  out.y = sA.y + (sB.y - sA.y) * e + g.lift * Math.sin(Math.PI * w);
  out.pitch = lerp(TOE_PITCH, HEEL_PITCH, smooth(w * 1.15));
  out.stance = false;
  return out;
}

const fL: FootSample = { z: 0, y: 0, pitch: 0, stance: true };
const fR: FootSample = { z: 0, y: 0, pitch: 0, stance: true };

/**
 * Walk and run. `cycle` is the gait cycle (an integer is the left heel strike, a half integer the right one), `v` the
 * ground speed. The stance foot is fixed on the ground and the hips travel over it.
 */
export function solveGait(p: HumanPose, cycle: number, v: number, st: HumanStyle = DEFAULT_STYLE, stepIn = 1): HumanPose {
  const g = gaitShape(v, st.heavy);
  const c = cycle - Math.floor(cycle);
  const uL = c;
  const uR = (c + 0.5) % 1;
  const k = stepIn;
  p.hipsY = g.hipLow + g.bob * ((1 - Math.cos(4 * Math.PI * c)) / 2) - BODY.hipY;
  p.hipsX = g.sway * k * Math.sin(2 * Math.PI * uL);
  p.hipsZ = 0;
  legRoll(p);
  footSample(uL, g, fL);
  footSample(uR, g, fR);
  setLeg(p, 'L', fL.z, fL.y, fL.pitch);
  setLeg(p, 'R', fR.z, fR.y, fR.pitch);
  const twist = Math.cos(2 * Math.PI * uL);
  p.pelvisYaw = -0.07 * twist * (1 + g.run);
  p.chestYaw = 0.1 * twist * (1 + g.run);
  p.spineYaw = 0.03 * twist;
  p.pelvisRoll = -0.02 * Math.sin(2 * Math.PI * uL);
  p.spineRoll = -p.pelvisRoll * 0.6;
  p.pelvisPitch = 0.02 + 0.1 * g.run;
  p.spinePitch = 0.02 + 0.07 * g.run;
  p.chestPitch = 0.02 + 0.03 * g.run;
  p.headYaw = -(p.pelvisYaw + p.spineYaw + p.chestYaw);
  p.headPitch = -0.6 * lean(p) + 0.06 + 0.02 * Math.cos(4 * Math.PI * c);
  p.headRoll = -(p.pelvisRoll + p.spineRoll) * 0.5;
  // Arms swing against the legs. A held item (a mop) damps the swing of that arm through the style.
  const aL = Math.cos(2 * Math.PI * uR);
  const aR = Math.cos(2 * Math.PI * uL);
  const kL = st.swingL;
  const kR = st.swingR;
  holdArm(p, 'L', st.holdL, kL * g.armAmp * aL, kL * (0.12 * Math.max(0, aL) + g.run * 1.0));
  holdArm(p, 'R', st.holdR, kR * g.armAmp * aR, kR * (0.12 * Math.max(0, aR) + g.run * 1.0));
  coat(p);
  return p;
}

/**
 * Coat and apron panels drape: front panels follow the thighs and fold over them in a deep crouch, back panels hang
 * under the pelvis (they cancel most of its forward pitch) and lift behind a deep crouch so the hem does not sink into
 * the floor. A bone rotation about x is negative toward the front.
 *
 * P2-181: a long coat bends once more at `COAT_KNEE_Y` (`coatFL2` ...). Walking it stays straight (a shin swinging
 * forward would cut a hanging lower flap); in a crouch the front flaps lie along the thighs and the lower flaps hang under
 * gravity from the knee, tipped out along the floor only as far as the hem needs to stay off it.
 */
const COAT_UPPER = BODY.hipY - COAT_KNEE_Y;
/** The lower flap of the longest coat (Mori's, hem at 0.3 m) and the hem's clearance over the floor. */
const COAT_LOWER = COAT_KNEE_Y - 0.3;
const COAT_HEM_CLEAR = 0.03;

function coat(p: HumanPose): void {
  const fold = (x: number): number => 0.45 * x + 0.5 * Math.max(0, x - 0.5);
  const hipH = BODY.hipY + p.hipsY;
  const crouch = clamp((0.8 - hipH) / 0.3, 0, 1);
  const P = p.pelvisPitch;
  const front = (th: number): number => clamp(lerp(-fold(th) - 0.3 * P, -0.92 * th - P, crouch), -1.6, 0.3);
  const back = (th: number): number => clamp(lerp(-0.22 * th - 0.7 * P + 0.45 * crouch, 0.5 - P, crouch), -0.8, 0.8);
  /** The lower flap's angle on its upper flap (`c`, on the pelvis); `dir` -1 for a front panel, +1 for a back one. */
  const lower = (c: number, dir: number): number => {
    const up = P + c;
    const kneeH = hipH - COAT_UPPER * Math.cos(up);
    let w = lerp(up, dir * 0.1, crouch);
    const need = Math.acos(clamp((kneeH - COAT_HEM_CLEAR) / COAT_LOWER, 0, 1));
    if (need > 1e-3 && dir * w < need) w = dir * need;
    return w - up;
  };
  p.coatFL = front(p.thighL);
  p.coatFR = front(p.thighR);
  p.coatBL = back(p.thighL);
  p.coatBR = back(p.thighR);
  p.coatFL2 = lower(p.coatFL, -1);
  p.coatFR2 = lower(p.coatFR, -1);
  p.coatBL2 = lower(p.coatBL, 1);
  p.coatBR2 = lower(p.coatBR, 1);
}

// ---------------------------------------------------------------------------------------------------------------------
// Standing poses

const STAND_Y = 0.886;

function stand(p: HumanPose, st: HumanStyle, t: number, shift = 1): void {
  const sx = 0.012 * shift * Math.sin(0.6 * t);
  // A pose object is reused between states: clear what this pose does not set so nothing stale (a walk's twist) stays.
  p.pelvisYaw = p.spineYaw = p.spineRoll = p.chestYaw = p.chestRoll = p.headRoll = 0;
  p.hipsX = sx;
  p.hipsY = STAND_Y - BODY.hipY - 0.004 * Math.sin(0.6 * t + 1);
  p.hipsZ = 0;
  legRoll(p);
  setLeg(p, 'L', 0.03, BODY.ankleY, 0);
  setLeg(p, 'R', -0.03, BODY.ankleY, 0);
  p.pelvisRoll = -sx * 0.8;
  p.pelvisPitch = 0.02;
  p.spinePitch = 0.01 + 0.012 * Math.sin(1.6 * t);
  p.chestPitch = 0.01 + 0.01 * Math.sin(1.6 * t + 0.4);
  p.headPitch = 0.05 - 0.02 * Math.sin(1.6 * t);
  p.headYaw = 0.05 * Math.sin(0.35 * t);
  holdArm(p, 'L', st.holdL, 0.015 * Math.sin(1.6 * t), 0);
  holdArm(p, 'R', st.holdR, 0.015 * Math.sin(1.6 * t + 1), 0);
  coat(p);
}

/** Standing still, breathing and shifting weight. */
export function solveIdle(p: HumanPose, t: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  stand(p, st, t);
  if (st.idle) idleStyle(p, st.idle, t);
  return p;
}

/** The person's own idle: a hip shift and lean, a mid stride, arms where the portrait has them. */
function idleStyle(p: HumanPose, i: IdleStyle, t: number): void {
  if (i.post) for (const k of POSE_KEYS) if (i.post[k] !== undefined) p[k] += i.post[k] as number;
  legRoll(p);
  setLeg(p, 'L', i.legL?.[0] ?? 0.03, i.legL?.[1] ?? BODY.ankleY, i.legL?.[2] ?? 0);
  setLeg(p, 'R', i.legR?.[0] ?? -0.03, i.legR?.[1] ?? BODY.ankleY, i.legR?.[2] ?? 0);
  if (i.handL) holdArm(p, 'L', i.handL, 0.012 * Math.sin(1.6 * t), 0);
  if (i.handR) holdArm(p, 'R', i.handR, 0.012 * Math.sin(1.6 * t + 1), 0);
  coat(p);
}

/** Standing and looking around: the head leads, the shoulders follow, with pauses at each side. */
export function solveLook(p: HumanPose, t: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  stand(p, st, t, 0.5);
  const s = Math.tanh(2.2 * Math.sin(0.7 * t));
  p.headYaw = 1.0 * s;
  p.chestYaw = 0.3 * s;
  p.spineYaw = 0.15 * s;
  p.pelvisYaw = 0.05 * s;
  p.headPitch = 0.1 + 0.08 * Math.sin(0.7 * t * 2);
  p.coatYaw = -0.05 * s;
  return p;
}

/** Stepping in place while turning (`turn` is the turn rate in rad/s): head and shoulders lead the feet. */
export function solveTurn(p: HumanPose, cycle: number, turn: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  solveGait(p, cycle, 0.35, st, 0.6);
  const lead = clamp(turn, -4, 4);
  p.headYaw += lead * 0.22;
  p.chestYaw += lead * 0.1;
  p.spineYaw += lead * 0.05;
  return p;
}

// ---------------------------------------------------------------------------------------------------------------------
// Crouch, reach, stomp

/** Crouch to peer at something on the floor: `amount` 0 standing, 1 deep crouch, hands on the knees. */
export function solvePeer(p: HumanPose, amount: number, t: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  const a = smooth(amount);
  stand(p, st, t, 1 - a);
  p.hipsY = lerp(p.hipsY, 0.52 - BODY.hipY, a);
  p.hipsZ = -0.12 * a;
  legRoll(p);
  setLeg(p, 'L', lerp(0.03, 0.06, a), BODY.ankleY, 0);
  setLeg(p, 'R', lerp(-0.03, 0.02, a), BODY.ankleY, 0);
  p.pelvisPitch = lerp(0.02, 0.4, a);
  p.spinePitch = lerp(0.01, 0.35, a);
  p.chestPitch = lerp(0.01, 0.2, a);
  p.headPitch = lerp(p.headPitch, 0.1 + 0.05 * Math.sin(1.1 * t), a);
  // Hands on the knees (knee is about 20 cm ahead of the hip and 20 cm over the floor).
  const kz = ankleOf(p, 'L').z + 0.02;
  setArm(p, 'L', lerp(0.0, kz, a), lerp(BODY.shoulderY - 0.56, 0.42, a), 0.12);
  setArm(p, 'R', lerp(0.0, kz - 0.02, a), lerp(BODY.shoulderY - 0.56, 0.4, a), 0.12);
  coat(p);
  return p;
}

/**
 * P4-031: a cradle: standing, both forearms across the front of the chest, the hands a little apart, the head bowed to what
 * he holds (Mori with his white cat). `CRADLE_ARMS` are the wrists (root frame: z forward, y height) and the arms' abduction
 * (negative brings them in over the chest).
 */
export const CRADLE_ARMS = { rz: 0.3, ry: 0.92, abR: -0.42, lz: 0.33, ly: 0.99, abL: -0.36, head: 0.36 } as const;
export function solveCradle(p: HumanPose, amount: number, t: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  const a = smooth(amount);
  stand(p, st, t, 1);
  const r0 = { arm: p.armR, ab: p.abR, elbow: p.elbowR };
  const l0 = { arm: p.armL, ab: p.abL, elbow: p.elbowL };
  p.chestPitch = lerp(p.chestPitch, 0.06, a);
  setArm(p, 'R', CRADLE_ARMS.rz, CRADLE_ARMS.ry, CRADLE_ARMS.abR);
  setArm(p, 'L', CRADLE_ARMS.lz, CRADLE_ARMS.ly, CRADLE_ARMS.abL);
  p.armR = lerp(r0.arm, p.armR, a);
  p.abR = lerp(r0.ab, p.abR, a);
  p.elbowR = lerp(r0.elbow, p.elbowR, a);
  p.armL = lerp(l0.arm, p.armL, a);
  p.abL = lerp(l0.ab, p.abL, a);
  p.elbowL = lerp(l0.elbow, p.elbowL, a);
  p.headPitch = lerp(p.headPitch, CRADLE_ARMS.head, a);
  coat(p);
  return p;
}

/** Grab reach toward a point on the floor (root frame: z forward, y height) with the right hand. */
export function solveReach(p: HumanPose, amount: number, t: number, target: { z: number; y: number } = { z: 0.5, y: 0.1 }, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  const a = smooth(amount);
  stand(p, st, t, 1 - a);
  p.hipsY = lerp(p.hipsY, 0.45 - BODY.hipY, a);
  p.hipsZ = lerp(0, 0.02, a);
  legRoll(p);
  setLeg(p, 'L', lerp(0.03, 0.17, a), BODY.ankleY, 0);
  setLeg(p, 'R', lerp(-0.03, -0.1, a), BODY.ankleY, 0);
  p.pelvisPitch = lerp(0.02, 0.42, a);
  p.spinePitch = lerp(0.01, 0.38, a);
  p.chestPitch = lerp(0.01, 0.3, a);
  p.headPitch = lerp(p.headPitch, 0.0, a);
  setArm(p, 'R', lerp(0.0, target.z, a), lerp(BODY.shoulderY - 0.56, target.y + 0.04, a), 0.06);
  p.armL = lerp(p.armL, -0.7, a);
  p.abL = lerp(p.abL, 0.55, a);
  p.elbowL = lerp(p.elbowL, 0.35, a);
  coat(p);
  return p;
}

/**
 * The stomp. The wind-up starts at t = 0 and the foot lands at `contact` (0.6 s later): knee up and the weight over the
 * left leg (0 to 0.4 s), a held, shaking pause (0.4 to 0.5 s), then the slam (0.5 to 0.6 s). The body sinks after the
 * landing and the stance returns by `recover`.
 */
export const STOMP = { windup: 0.6, raiseEnd: 0.4, holdEnd: 0.5, contact: 0.6, pressEnd: 0.78, recover: 1.2 } as const;

/** Where the stomping foot comes down (ankle, root frame) and how high the knee goes (ankle height at the top). */
export const STOMP_SHAPE = { landZ: 0.36, topZ: 0.36, topY: 0.58 } as const;

export function solveStomp(p: HumanPose, t: number, st: HumanStyle = DEFAULT_STYLE, landZ: number = STOMP_SHAPE.landZ): HumanPose {
  const tt = Math.max(0, t);
  const rise = smooth(tt / STOMP.raiseEnd);
  const slam = clamp01((tt - STOMP.holdEnd) / (STOMP.contact - STOMP.holdEnd));
  const after = smooth((tt - STOMP.contact) / (STOMP.pressEnd - STOMP.contact));
  const back = smooth((tt - STOMP.pressEnd) / (STOMP.recover - STOMP.pressEnd));
  // Weight over the left foot while the right knee is up, and a lean back for balance.
  const raised = rise * (1 - slam * slam);
  stand(p, st, tt, 0);
  const shake = tt > STOMP.raiseEnd && tt < STOMP.holdEnd ? 0.012 * Math.sin(tt * 90) : 0;
  // The slam throws the weight forward and down onto the landing leg: the hips go forward and drop so the foot reaches the floor.
  const lunge = slam * slam * (1 - back);
  p.hipsX = 0.055 * raised * (1 - back);
  p.hipsY = STAND_Y - BODY.hipY - 0.035 * after * (1 - back) - 0.01 * rise - 0.07 * lunge;
  p.hipsZ = -0.03 * raised + 0.15 * lunge;
  legRoll(p);
  setLeg(p, 'L', 0.0, BODY.ankleY, 0);
  // Right foot path: up and forward, hang, then fall onto the floor. After the landing it stays and returns.
  let z: number;
  let y: number;
  let pitch: number;
  if (tt < STOMP.holdEnd) {
    z = lerp(-0.03, STOMP_SHAPE.topZ, rise);
    y = lerp(BODY.ankleY, STOMP_SHAPE.topY + 0.015 * smooth((tt - 0.3) / 0.2), rise);
    pitch = 0.14 * rise;
  } else if (tt < STOMP.contact) {
    z = lerp(STOMP_SHAPE.topZ, landZ, slam);
    y = lerp(STOMP_SHAPE.topY + 0.015, BODY.ankleY, slam * slam);
    pitch = 0.14 * (1 - slam);
  } else {
    z = lerp(landZ, 0.02, back);
    y = BODY.ankleY + 0.06 * Math.sin(Math.PI * back);
    pitch = 0;
  }
  setLeg(p, 'R', z + shake, y, pitch);
  p.pelvisPitch = 0.02 - 0.1 * raised + 0.1 * after * (1 - back);
  p.spinePitch = 0.01 - 0.08 * raised + 0.28 * after * (1 - back);
  p.chestPitch = 0.01 + 0.15 * after * (1 - back);
  p.headPitch = 0.05 + 0.35 * rise * (1 - back);
  const armsOut = 0.75 * raised + 0.3 * after * (1 - back);
  p.abL = st.holdL.ab + armsOut;
  p.abR = st.holdR.ab + armsOut;
  p.elbowL = st.holdL.elbow + 0.35 * raised;
  p.elbowR = st.holdR.elbow + 0.35 * raised;
  p.armL = st.holdL.arm - 0.25 * raised + 0.4 * slam * (1 - after);
  p.armR = st.holdR.arm - 0.25 * raised + 0.4 * slam * (1 - after);
  coat(p);
  return p;
}

// ---------------------------------------------------------------------------------------------------------------------
// Work poses (P3-012)

/**
 * P3-012: spraying from a backpack sprayer (the exterminator): a wide stance with the left foot forward, a little crouched and
 * leaning in, the right forearm level so the wand (authored pointing down in the hold, `items.ts`) points at the floor about a
 * metre ahead, the shoulders sweeping it slowly side to side, the left hand pumping the tank's lever at the hip. `amount` 0 is
 * standing, 1 the full pose.
 */
export const SPRAY = { sweep: 0.2, rate: 0.5, pump: 1.4, armR: 0.78, elbowR: 0.52, abR: 0.12 } as const;

export function solveSpray(p: HumanPose, amount: number, t: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  const a = smooth(amount);
  stand(p, st, t, 1 - a);
  p.hipsY = lerp(p.hipsY, STAND_Y - 0.04 - BODY.hipY, a);
  p.hipsZ = 0.01 * a;
  legRoll(p);
  setLeg(p, 'L', lerp(0.03, 0.17, a), BODY.ankleY, 0);
  setLeg(p, 'R', lerp(-0.03, -0.13, a), BODY.ankleY, 0);
  p.pelvisPitch = lerp(p.pelvisPitch, 0.06, a);
  p.spinePitch = lerp(p.spinePitch, 0.08, a);
  p.chestPitch = lerp(p.chestPitch, 0.05, a);
  p.headPitch = lerp(p.headPitch, 0.32, a);
  const sw = Math.sin(2 * Math.PI * SPRAY.rate * t);
  p.spineYaw = -0.35 * SPRAY.sweep * sw * a;
  p.chestYaw = -0.65 * SPRAY.sweep * sw * a;
  p.headYaw = -0.4 * SPRAY.sweep * sw * a;
  p.armR = lerp(p.armR, SPRAY.armR + lean(p), a);
  p.elbowR = lerp(p.elbowR, SPRAY.elbowR, a);
  p.abR = lerp(p.abR, SPRAY.abR, a);
  // The pump: the left forearm works a lever at the left hip.
  const pump = 0.5 - 0.5 * Math.cos(2 * Math.PI * SPRAY.pump * t);
  p.armL = lerp(p.armL, -0.05 + 0.12 * pump, a);
  p.elbowL = lerp(p.elbowL, 0.55 + 0.35 * pump, a);
  p.abL = lerp(p.abL, 0.2, a);
  coat(p);
  return p;
}

/**
 * P3-012: down on the left knee to lay something on the floor (the exterminator's bait box): the right foot forward and flat,
 * the left knee on the floor with the shin back along it and the toes tucked, the body bent over the spot, the left hand down
 * at `target` (root frame: z forward, y height; default 0.42 m ahead), the right forearm resting on the right knee.
 */
export const KNEEL = { hipY: 0.47, hipZ: -0.04, footZ: 0.36, backZ: -0.24, backY: 0.15, toe: -0.3 } as const;

export function solveKneel(p: HumanPose, amount: number, t: number, target: { z: number; y: number } = { z: 0.44, y: 0.08 }, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  const a = smooth(amount);
  stand(p, st, t, 1 - a);
  p.hipsY = lerp(p.hipsY, KNEEL.hipY - BODY.hipY, a);
  p.hipsZ = KNEEL.hipZ * a;
  p.hipsX = lerp(p.hipsX, 0, a);
  legRoll(p);
  setLeg(p, 'R', lerp(-0.03, KNEEL.footZ, a), BODY.ankleY, 0);
  setLeg(p, 'L', lerp(0.03, KNEEL.backZ, a), lerp(BODY.ankleY, KNEEL.backY, a), lerp(0, KNEEL.toe, a));
  p.pelvisPitch = lerp(p.pelvisPitch, 0.38, a);
  p.spinePitch = lerp(p.spinePitch, 0.45, a);
  p.chestPitch = lerp(p.chestPitch, 0.32, a);
  p.headPitch = lerp(p.headPitch, 0.18 + 0.03 * Math.sin(1.1 * t), a);
  p.pelvisRoll = lerp(p.pelvisRoll, 0, a);
  const r = { ...p };
  setArm(r, 'L', target.z, target.y - 0.02, 0.06);
  setArm(r, 'R', 0.33, 0.58, 0.04);
  p.armL = lerp(p.armL, r.armL, a);
  p.elbowL = lerp(p.elbowL, r.elbowL, a);
  p.abL = lerp(p.abL, r.abL, a);
  p.armR = lerp(p.armR, r.armR, a);
  p.elbowR = lerp(p.elbowR, r.elbowR, a);
  p.abR = lerp(p.abR, r.abR, a);
  coat(p);
  return p;
}

/**
 * P3-012: looking up at a lamp overhead (the maintenance worker checking the roof lights): the chest leans back, the head
 * tips up `LAMP_LOOK.head` (his headlamp goes up with it), the right arm reaches up toward the lamp, a slow sway as he looks it
 * over. `amount` 0 is standing, 1 the full pose.
 */
export const LAMP_LOOK = { head: 0.62, chest: 0.12, reach: { z: 0.36, y: 1.74 } } as const;

export function solveLamp(p: HumanPose, amount: number, t: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  const a = smooth(amount);
  stand(p, st, t, 1 - a);
  p.pelvisPitch = lerp(p.pelvisPitch, -0.02, a);
  p.spinePitch = lerp(p.spinePitch, -0.05, a);
  p.chestPitch = lerp(p.chestPitch, -LAMP_LOOK.chest, a);
  p.headPitch = lerp(p.headPitch, -LAMP_LOOK.head + 0.04 * Math.sin(0.9 * t), a);
  p.headYaw = lerp(p.headYaw, 0.08 * Math.sin(0.45 * t), a);
  const r = { ...p };
  setArm(r, 'R', LAMP_LOOK.reach.z, LAMP_LOOK.reach.y, 0.18);
  p.armR = lerp(p.armR, r.armR, a);
  p.elbowR = lerp(p.elbowR, r.elbowR, a);
  p.abR = lerp(p.abR, r.abR, a);
  coat(p);
  return p;
}

/**
 * P4-014: sweeping with a long broom or scrubbing with a deck brush (the priest on the gravel, the sento attendant on the tiles):
 * feet apart, knees soft, the body bent over the work and the eyes on the floor ahead; the tool in the right hand swings across in
 * front of him (`SWEEP.rate` strokes a second) as the chest turns with it, the right arm hanging so the shaft stays near upright. The
 * left hand is put on the shaft by the animator (`toolGrip.ts`), so the stroke reads two handed. `amount` 0 standing, 1 sweeping.
 */
export const SWEEP = { rate: 0.8, yaw: 0.2, ab: 0.1, inward: 0.2, lean: 0.24, hipsDown: 0.035, head: 0.36 } as const;

export function solveSweep(p: HumanPose, amount: number, t: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  const a = smooth(amount);
  stand(p, st, t, 1 - a);
  p.hipsY = lerp(p.hipsY, STAND_Y - SWEEP.hipsDown - BODY.hipY, a);
  p.hipsZ = -0.02 * a;
  legRoll(p);
  setLeg(p, 'L', lerp(0.03, 0.14, a), BODY.ankleY, 0);
  setLeg(p, 'R', lerp(-0.03, -0.1, a), BODY.ankleY, 0);
  p.pelvisPitch = lerp(p.pelvisPitch, 0.06, a);
  p.spinePitch = lerp(p.spinePitch, SWEEP.lean * 0.5, a);
  p.chestPitch = lerp(p.chestPitch, SWEEP.lean * 0.3, a);
  p.headPitch = lerp(p.headPitch, SWEEP.head, a);
  const w = 2 * Math.PI * SWEEP.rate * t;
  const sw = Math.sin(w);
  p.pelvisYaw = 0.25 * SWEEP.yaw * sw * a;
  p.spineYaw = 0.45 * SWEEP.yaw * sw * a;
  p.chestYaw = 0.5 * SWEEP.yaw * sw * a;
  p.headYaw = -0.4 * SWEEP.yaw * sw * a;
  // The right arm keeps the shaft near upright under the leaning shoulder and swings it across with the stroke.
  // The arm keys are on the chest bone: under a leaning chest the hold's own angle needs the lean added back to hang the same.
  const lean0 = lean(p);
  p.armR = lerp(p.armR, st.holdR.arm + 0.9 * lean0 + 0.04, a);
  // Drawn in toward his middle, so the tool sweeps in front of him and the left hand reaches its shaft across the chest.
  p.abR = lerp(p.abR, st.holdR.ab - SWEEP.inward + SWEEP.ab * sw, a);
  p.elbowR = lerp(p.elbowR, st.holdR.elbow, a);
  coat(p);
  return p;
}

// ---------------------------------------------------------------------------------------------------------------------
// Seated and riding

/**
 * Sitting on a stool at a counter (seat top at `seat` m, counter top at `counter` m). The root is under the hips. P2-034:
 * `footZ` and `handZ` (m ahead of the hips) tuck the ankles in and reach the hands further, for a counter that is a closed
 * cabinet (no room for the knees under it: the kitchen's steel counters); the defaults are the open counter's.
 */
/**
 * P4-044: the hip joints over the seat top when sitting (canonical rig m). At 0.08 the buttocks and the backs of the thighs sank
 * 4 to 6 cm into the seat (a dozing bather's towel showed under the bench's slats); at 0.1 they rest on it, squashed 2 to 4 cm.
 */
export const SIT_HIP = 0.1;

export function solveSit(p: HumanPose, t: number, st: HumanStyle = DEFAULT_STYLE, seat = 0.46, counter = 0.92, footZ = 0.44, handZ = 0.42): HumanPose {
  stand(p, st, t, 0);
  p.hipsY = seat + SIT_HIP - BODY.hipY;
  p.hipsX = 0;
  p.hipsZ = 0;
  legRoll(p);
  setLeg(p, 'L', footZ, BODY.ankleY, 0.05);
  setLeg(p, 'R', footZ - 0.04, BODY.ankleY, 0.05);
  p.pelvisPitch = -0.02;
  p.spinePitch = 0.14 + 0.02 * Math.sin(1.6 * t);
  p.chestPitch = 0.06;
  p.headPitch = 0.12 + 0.03 * Math.sin(0.5 * t);
  p.headYaw = 0.06 * Math.sin(0.4 * t);
  setArm(p, 'L', handZ, counter + 0.02, 0.12);
  setArm(p, 'R', handZ - 0.02, counter + 0.02, 0.12);
  coat(p);
  seatedCoat(p);
  return p;
}

/**
 * P5-019: a long coat's back panels on a chair (Mori at his desk): he sits on his coat tails, so the back panels follow the
 * thighs like the front ones, `tuck` rad further forward so the tails stay inside the cushion (along the thighs they hung 19 cm
 * under it), instead of hanging down through the seat or sticking out behind it. Only Mori's coat has back panels.
 */
export const SEATED_COAT = { tuck: -0.4 } as const;
function seatedCoat(p: HumanPose): void {
  p.coatBL = p.coatFL + SEATED_COAT.tuck;
  p.coatBR = p.coatFR + SEATED_COAT.tuck;
  p.coatBL2 = p.coatFL2;
  p.coatBR2 = p.coatFR2;
}

/**
 * P3-011: counting money at a desk (the bagman). Seated like `solveSit`, but the hands work over the cash in front of his
 * belly: the left holds the bundle, the right thumbs notes off it (`COUNT.rate` strokes a second), the head and chest bowed
 * over it. `lift` (0..1, `glance.ts`) is a glance up: the head comes up level, the chest straightens, the hands stop.
 */
export const COUNT = {
  /** Thumbing strokes per second. */
  rate: 2.4,
  /**
   * Head bow over the cash (rad, forward positive), and the head pitch looking up. P5-074: a deeper bow and a chin lifted
   * above level, so from a rat on the cabinet or the desk "counting" (the crown of his head) and "looking up" (his face, chin
   * up) read apart at a glance.
   */
  headDown: 0.6,
  headUp: -0.18,
  /** Hands over the desk: height above the desk top, the left a little nearer, both drawn in toward the middle (abduction). */
  handsUp: 0.05,
  abL: -0.42,
  abR: -0.3,
} as const;

export function solveCount(p: HumanPose, t: number, st: HumanStyle = DEFAULT_STYLE, seat = 0.46, counter = 0.72, footZ = 0.44, handZ = 0.42, lift = 0, still = 0): HumanPose {
  solveSit(p, t, st, seat, counter, footZ, handZ);
  const up = clamp01(lift);
  // P7-294: `still` (0..1, the stir before a glance) stops the thumbing too, as a look up does.
  const down = (1 - up) * (1 - clamp01(still));
  p.spinePitch += 0.05 * (1 - up);
  p.chestPitch += 0.06 * (1 - up) - 0.07 * up;
  p.headPitch = lerp(COUNT.headDown, COUNT.headUp, up) + 0.015 * Math.sin(0.5 * t);
  p.headYaw = 0.04 * Math.sin(0.4 * t) * (0.3 + 0.7 * up);
  // A stroke: the right hand comes forward and up off the bundle, then back down onto it.
  const stroke = down * (0.5 - 0.5 * Math.cos(2 * Math.PI * COUNT.rate * t));
  const y = counter + COUNT.handsUp;
  setArm(p, 'L', handZ - 0.05, y, COUNT.abL);
  setArm(p, 'R', handZ - 0.03 + 0.035 * stroke, y + 0.03 * stroke, COUNT.abR + 0.06 * stroke);
  coat(p);
  return p;
}

/**
 * P4-015: a sleeping human sitting (a bather on the changing room bench or in the bath): `amount` 1 dozing (slumped back, the chin
 * toward the chest, the hands on the thighs, slow deep breaths), 0 sitting up; P4-044: a rounded back, not a fold (the upper body
 * leans 0.34 rad, the head 0.72 rad in all: `seatedPose.test.ts` bounds it); `look` (0..1) looks round from the seat like `solveLook`
 * (the woken sleeper's 6 s look, his gaze sweeps his seated cone). A stir is the animator easing `amount` down a little. The hands
 * rest on the thighs by the knees either way (a bather's belly leaves no lap).
 */
export const DOZE = { slump: 0.16, spine: 0.26, chest: 0.24, head: 0.38, roll: 0.12, breath: 0.25, handL: 0.28, handR: 0.26 } as const;

export function solveDoze(p: HumanPose, amount: number, t: number, st: HumanStyle = DEFAULT_STYLE, seat = 0.42, footZ = 0.4, look = 0): HumanPose {
  solveSit(p, t, st, seat, seat + 0.16, footZ, 0.26);
  const a = smooth(amount);
  const b = Math.sin(2 * Math.PI * DOZE.breath * t);
  p.hipsZ = -0.03 * a;
  legRoll(p);
  setLeg(p, 'L', footZ + 0.04 * a, BODY.ankleY, 0.05);
  setLeg(p, 'R', footZ - 0.04 + 0.08 * a, BODY.ankleY, 0.05);
  p.pelvisPitch = lerp(p.pelvisPitch, -DOZE.slump, a);
  p.spinePitch = lerp(p.spinePitch, DOZE.spine + 0.015 * b, a);
  p.chestPitch = lerp(p.chestPitch, DOZE.chest - 0.02 * b, a);
  p.headPitch = lerp(p.headPitch, DOZE.head + 0.03 * b, a);
  p.headRoll = lerp(p.headRoll, DOZE.roll, a);
  // Sitting up and looking round: the head leads, the shoulders follow (a woken man on his seat).
  const l = clamp01(look) * (1 - a);
  const s = Math.tanh(2.2 * Math.sin(0.9 * t));
  p.headYaw = lerp(p.headYaw, 1.0 * s, l);
  p.chestYaw = lerp(p.chestYaw, 0.3 * s, l);
  p.spineYaw = lerp(p.spineYaw, 0.12 * s, l);
  p.headPitch -= 0.08 * l;
  // Hands: in the lap asleep, on the knees sitting up.
  const r = { ...p };
  setArm(r, 'L', lerp(0.34, DOZE.handL, a), seat + lerp(0.12, 0.1, a), lerp(0.1, 0.16, a));
  setArm(r, 'R', lerp(0.32, DOZE.handR, a), seat + lerp(0.12, 0.1, a), lerp(0.1, 0.14, a));
  p.armL = r.armL;
  p.elbowL = r.elbowL;
  p.abL = r.abL;
  p.armR = r.armR;
  p.elbowR = r.elbowR;
  p.abR = r.abR;
  coat(p);
  return p;
}

/** Riding a bicycle: `crank` is crank revolutions (the pedals at the top at an integer for the left foot). */
export function solveRide(p: HumanPose, crank: number, t: number, st: HumanStyle = DEFAULT_STYLE): HumanPose {
  stand(p, st, t, 0);
  const th = 2 * Math.PI * crank;
  p.hipsX = 0;
  p.hipsY = BIKE.saddle.y + 0.06 - BODY.hipY + 0.004 * Math.sin(th * 2);
  p.hipsZ = BIKE.saddle.z - 0.02;
  legRoll(p);
  const pedal = (a: number): { z: number; y: number } => ({ z: BIKE.crank.z + BIKE.crankLen * Math.sin(a), y: BIKE.crank.y + BIKE.crankLen * Math.cos(a) });
  const pl = pedal(th);
  const pr = pedal(th + Math.PI);
  setLeg(p, 'L', pl.z - 0.12, pl.y + 0.1, -0.12 + 0.12 * Math.cos(th));
  setLeg(p, 'R', pr.z - 0.12, pr.y + 0.1, -0.12 - 0.12 * Math.cos(th));
  p.pelvisPitch = 0.3;
  p.spinePitch = 0.2;
  p.chestPitch = 0.1;
  p.pelvisRoll = 0.015 * Math.sin(th);
  p.headPitch = -0.25;
  p.headYaw = 0;
  const gx = BIKE.grips.z - 0.03;
  setArm(p, 'L', gx, BIKE.grips.y + 0.03, Math.atan2(BIKE.gripX - BODY.shoulderX, 0.55));
  setArm(p, 'R', gx, BIKE.grips.y + 0.03, Math.atan2(BIKE.gripX - BODY.shoulderX, 0.55));
  coat(p);
  return p;
}

// ---------------------------------------------------------------------------------------------------------------------
// Foot plants

export interface FootPlant {
  foot: Side;
  /** Gait cycle at which it happened (an integer for the left foot, a half integer for the right). */
  cycle: number;
}

/** Foot plants between two gait cycle values (the cycle only grows): left at integers, right at half integers. */
export function footPlants(from: number, to: number): FootPlant[] {
  const out: FootPlant[] = [];
  if (!(to > from)) return out;
  let n = Math.floor(from * 2 + 1e-9) + 1;
  while (n / 2 <= to + 1e-12 && out.length < 512) {
    out.push({ foot: n % 2 === 0 ? 'L' : 'R', cycle: n / 2 });
    n++;
  }
  return out;
}
