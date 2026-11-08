import { catBoneIndex, CAT_TAIL_BONES, rigBone } from '../cat/catRig';
import { catLook } from '../cat/catLook';
import { addChain, BOB_TAIL_SHARE, EAR_PIN, setChain, spineFk, type CatBodyPlan, type CatGaitRig, type LegId } from '../cat/catGait';
import { pulse, type CatPose } from '../cat/catPoses';

/**
 * P6-028 Shiro's boss clips, pure: poses the walker's gaits do not have, written as keys on the cat's body plan (`catGait.ts`): the root, the
 * spine, the head and each leg's goal, eased key to key, so the legs are solved by the same IK as every other cat pose (a planted paw stays
 * planted through a blend). A pose here is the whole plan: it replaces what the gait built.
 *
 * Conventions as `catGait.ts`: cat space, the floor under the feet at y 0, +z his nose, positive pitch tips the nose down, roll positive falls
 * onto his right side. A leg key is [y, z, paw] for a point in cat space; with a fourth element 1 it is [dy, dz, paw] from the leg's top joint
 * (a free leg on a body hung off the roof). `arm`, `out`: the right shoulder's swing across the chest and its hold out from the body, after the
 * solve (the swipe). The stalk, the crouch, the tell's wiggle, the leap and the sit are the walker's own (`CatWalker`); the pin's paw is `pinPlan`.
 */
export type ShiroClip = 'swipe_tell' | 'swipe' | 'slam' | 'pin' | 'shake' | 'slip' | 'hang_claws' | 'hang_tail' | 'pull_up';
export const SHIRO_CLIPS: readonly ShiroClip[] = ['swipe_tell', 'swipe', 'slam', 'pin', 'shake', 'slip', 'hang_claws', 'hang_tail', 'pull_up'];

type LegKey = readonly [number, number, number] | readonly [number, number, number, 1];

interface Key {
  at: number;
  x: number;
  y: number;
  z: number;
  pitch: number;
  roll: number;
  flex: number;
  neck: number;
  head: number;
  headYaw: number;
  headRoll: number;
  /** 0 ears up, 1 pinned flat. */
  ears: number;
  tail: number;
  eye: number;
  pupil: number;
  arm: number;
  /** The right shoulder held out from the body after the solve (rad, - out to his right): a raised paw clears his head from any side. */
  out: number;
  LF: LegKey;
  RF: LegKey;
  LH: LegKey;
  RH: LegKey;
}
type KeyIn = Partial<Key> & { at: number };

// P6-064: the standing toe spots and paw angles come from Shiro's rig (the cat rework moved his legs), so the clips stand where the walker
// stands.
const RIG = catLook('shiro').rig;
const toeOf = (leg: 'LF' | 'LH', joint: string): { y: number; z: number; paw: number } => {
  const t = RIG.toes[leg];
  const j = rigBone(RIG, joint).head;
  return { y: t[1], z: t[2], paw: Math.atan2(t[1] - j[1], t[2] - j[2]) };
};
// The keys' paw angles were written against the P6-028 paws' bind slopes (fore -0.405, hind -1.038 rad); `clipPlan` adds how far this
// rig's bind slopes differ (`PAW_SHIFT`), so a key keeps its meaning on the new paw (a paw flat on the roof stays flat, not heel down).
const TF = toeOf('LF', 'wristL');
const TH = toeOf('LH', 'hockL');
const FOOT = TF.y;
const PAW_F = -0.405;
const PAW_H = -1.038;
const PAW_SHIFT = { front: TF.paw - PAW_F, hind: TH.paw - PAW_H };
// P6-064: the claws hooked on the lip ride this much over the roof (the compact paw's heel dips further when the paw is tipped).
const CLAW_LIFT = 0.008;
const F0: LegKey = [FOOT, TF.z, PAW_F];
const H0: LegKey = [FOOT, TH.z, PAW_H];

const STAND: Key = { at: 0, x: 0, y: 0, z: 0, pitch: 0, roll: 0, flex: 0, neck: 0, head: 0, headYaw: 0, headRoll: 0, ears: 0, tail: 0.15, eye: 0.7, pupil: 1, arm: 0, out: 0, LF: F0, RF: F0, LH: H0, RH: H0 };

/** Hanging by the claws: body up the wall under the lip, the fore paws flat on the roof (the lip at z 0, the void at z < 0). */
const CLAWS: Omit<KeyIn, 'at'> = { pitch: -1.42, y: -0.11, z: 0.02, flex: -0.08, neck: -0.55, head: 1.05, ears: 1, eye: 1, pupil: 1.55, tail: -0.5, LF: [FOOT + CLAW_LIFT, 0.03, 0.02], RF: [FOOT + CLAW_LIFT, 0.045, 0.02], LH: [-0.21, 0.02, -1.5, 1], RH: [-0.19, -0.05, -1.45, 1] };
/** Hanging by the tail: nose down, the tail's end at the cat's origin, the belly and paws toward the wall (z < 0). */
const TAIL_HANG: Omit<KeyIn, 'at'> = { pitch: 1.5, y: -0.325, z: -0.195, flex: 0.1, neck: -0.25, head: -0.35, ears: 1, eye: 1, pupil: 1.5, tail: -0.32, LF: [-0.12, -0.06, -2.4, 1], RF: [-0.14, -0.045, -2.4, 1], LH: [-0.08, -0.07, -2.6, 1], RH: [-0.11, -0.055, -2.6, 1] };

const keysOf = (list: KeyIn[]): Key[] => {
  let prev = STAND;
  return list.map((k) => (prev = { ...prev, ...k }));
};

const RAISED: Omit<KeyIn, 'at'> = { pitch: -0.72, z: -0.06, y: 0.062, flex: 0.05, neck: 1.35, head: -0.5, ears: 0.8, tail: 0.6, eye: 0.85, pupil: 0.45, arm: 0.3, out: -1.05, RF: [0.43, -0.09, 1.55], LF: [0.07, -0.02, -1.2], LH: [0.023, -0.14, -0.1], RH: [0.023, -0.14, -0.1] };

const CLIPS: Record<ShiroClip, Key[]> = {
  // 0.8 s of the raised paw: reared up on his haunches, the head ducked under the arm, the paw held out to his side (P6-031: from the front a paw over the head read as an ear), shaking
  // at the top. It reads from any side.
  swipe_tell: keysOf([{ at: 0 }, { at: 0.24, ...RAISED }, { at: 0.8, y: 0.058, RF: [0.44, -0.09, 1.6] }]),
  // The paw comes across (the shoulder swings it) as he lunges; down on the floor; back up.
  swipe: keysOf([
    { at: 0, ...RAISED, y: 0.058, RF: [0.44, -0.09, 1.6], arm: 0.5 },
    { at: 0.1, pitch: 0.2, z: 0.05, y: -0.03, neck: 0.3, head: -0.1, arm: -0.35, out: -0.2, RF: [0.06, 0.25, -0.5], LF: [FOOT, 0.1, PAW_F], LH: [FOOT, -0.16, -0.7], RH: [FOOT, -0.16, -0.7] },
    { at: 0.22, arm: -0.75, out: 0, RF: [FOOT, 0.215, PAW_F], LF: [FOOT, 0.12, PAW_F] },
    { ...STAND, at: 0.65, eye: 0.8, pupil: 0.6, ears: 0.3 },
  ]),
  // The clang: squashed on the steel, forelegs up, head turned; he drops, rolls onto his right side and lies stunned; up in the last 0.5 s.
  slam: keysOf([
    { at: 0, pitch: 0.12, flex: 0.24, neck: -0.25, head: 0.1, headYaw: 0.5, ears: 1, eye: 0.08, pupil: 1.6, tail: 0.55, LF: [0.17, 0.195, 0.9], RF: [0.2, 0.185, 1.0], LH: [0.1, -0.1, -0.5], RH: [0.08, -0.12, -0.6] },
    { at: 0.14, pitch: -0.16, flex: -0.08, neck: -0.3, headYaw: 0.7, roll: 0.25, x: 0.04, tail: 0.75, LF: [0.12, 0.18, 0.2], RF: [0.16, 0.17, 0.4], LH: [0.03, -0.18, -0.9], RH: [0.05, -0.2, -0.9] },
    { at: 0.34, pitch: 0, flex: 0.16, neck: 0, roll: 0.85, x: 0.13, y: 0.02, headYaw: 0.1, LF: [0.05, 0.16, -0.5], RF: [0.09, 0.13, -0.5], LH: [0.06, -0.1, -0.7], RH: [0.1, -0.15, -0.7] },
    { at: 0.55, roll: 1.36, x: 0.205, y: 0.063, flex: 0.14, neck: 0.25, head: 0.22, headYaw: -0.2, headRoll: -0.25, ears: 0.55, eye: 0.1, tail: -0.1, LF: [0.065, 0.16, -0.8], RF: [0.1, 0.14, -0.9], LH: [0.05, -0.09, -0.8], RH: [0.09, -0.15, -0.8] },
    { at: 1.95, eye: 0.3, ears: 0.4 },
    { at: 2.25, roll: 0.5, x: 0.08, y: 0.056, pitch: 0.14, flex: 0.1, neck: 0.3, head: 0, headYaw: 0.2, headRoll: 0, eye: 0.45, LF: [0.05, 0.14, PAW_F], RF: [0.05, 0.12, PAW_F], LH: [0.05, -0.13, -0.8], RH: [0.05, -0.13, -0.8] },
    { at: 2.5, roll: 0, x: 0, y: -0.008, pitch: 0.04, flex: 0, neck: 0.1, headYaw: 0, ears: 0.2, eye: 0.6, tail: 0.15, LF: F0, RF: F0, LH: H0, RH: H0 },
  ]),
  // Low over the paw that holds Haru (`pinPlan` puts the right fore on him), head down at him, ears flat.
  pin: keysOf([{ at: 0 }, { at: 0.2, pitch: 0.1, y: -0.04, neck: 0.5, head: -0.12, ears: 1, tail: -0.05, eye: 0.85, pupil: 0.42, LF: [FOOT, 0.14, PAW_F], LH: [FOOT, -0.13, -0.75], RH: [FOOT, -0.13, -0.75] }]),
  // The wet dog shake: braced wide, the twist itself is added on top (`shakeOn`).
  shake: keysOf([{ at: 0 }, { at: 0.16, y: -0.018, flex: 0.05, neck: 0.1, eye: 0.15, ears: 0.5, LF: [FOOT, 0.125, PAW_F], RF: [FOOT, 0.125, PAW_F], LH: [FOOT, -0.18, PAW_H], RH: [FOOT, -0.18, PAW_H] }, { at: 0.95 }, { ...STAND, at: 1.1 }]),
  // Backward on the wet lead: the fore paws scrabble out, the hind end goes over the lip, the body tips up and the claws catch.
  slip: keysOf([
    { at: 0, ears: 0.4 },
    { at: 0.2, y: -0.03, pitch: 0.08, flex: 0.06, neck: 0.2, ears: 1, eye: 1, pupil: 1.4, tail: 0.7, LF: [FOOT, 0.17, -0.2], RF: [FOOT + 0.002, 0.15, -0.2], LH: [FOOT + 0.01, -0.25, -0.6], RH: [FOOT, -0.23, -0.6] },
    { at: 0.6, pitch: 0.02, y: -0.02, neck: 0.1, LF: [FOOT, 0.11, -0.1], RF: [FOOT + 0.002, 0.13, -0.1], LH: [FOOT, -0.2, -0.8], RH: [FOOT, -0.19, -0.8] },
    { at: 0.71, pitch: -0.7, z: -0.02, y: -0.06, neck: -0.2, head: 0.5, LF: [FOOT + CLAW_LIFT, 0.08, -0.05], RF: [FOOT + CLAW_LIFT, 0.1, -0.05], LH: [-0.2, -0.05, -1.4, 1], RH: [-0.18, -0.09, -1.4, 1] },
    { at: 0.8, ...CLAWS },
  ]),
  // Hanging by the claws: the hind feet kick for the wall (`kick` adds it).
  hang_claws: keysOf([{ at: 0, ...CLAWS }]),
  hang_tail: keysOf([{ at: 0, ...TAIL_HANG }]),
  // Up the wall by the tail; at the top he kicks off, twists and catches the lip (the claws' hold), then hauls himself over onto his belly.
  pull_up: keysOf([
    { at: 0, ...TAIL_HANG },
    { at: 1.0, ...TAIL_HANG },
    { at: 1.3, ...CLAWS },
    { at: 1.45, ...CLAWS },
    { at: 1.72, pitch: -0.7, z: -0.02, y: -0.03, neck: -0.2, head: 0.5, LF: [FOOT + CLAW_LIFT, 0.08, -0.05], RF: [FOOT + CLAW_LIFT, 0.1, -0.05], LH: [-0.2, -0.05, -1.4, 1], RH: [-0.18, -0.09, -1.4, 1] },
    { at: 1.86, pitch: -0.2, z: 0, y: -0.03, neck: 0.2, head: 0.1, LF: [FOOT, 0.12, -0.1], RF: [FOOT, 0.13, -0.1], LH: [0.03, -0.24, -0.6], RH: [0.03, -0.22, -0.6] },
    { at: 2.1, pitch: 0.08, y: -0.115, z: 0, flex: 0.05, neck: 0.65, head: -0.4, ears: 0.7, eye: 0.6, pupil: 1.1, tail: -0.1, LF: [0.014, 0.145, -0.22], RF: [0.014, 0.145, -0.22], LH: [0.023, -0.1, 0], RH: [0.023, -0.1, 0] },
  ]),
};

/** How long a clip runs (its last key; a held clip stays on it). */
export const clipLength = (c: ShiroClip): number => (CLIPS[c][CLIPS[c].length - 1] as Key).at;

export interface ClipState {
  /** Weight of the struggle's jolt in the pin (0..1). */
  struggle?: number;
  /** Out: the right shoulder's swing and how far out it is held, for `armSwing` after the solve. */
  arm?: number;
  out?: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const rot = (y: number, z: number, a: number): [number, number] => [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];

// P6-063: the spine and neck keys (`flex`, `neck`, `headYaw`) spread on the new chain (`setChain`, `addChain`).
const BONES = { hips: catBoneIndex('hips'), head: catBoneIndex('head'), earL: catBoneIndex('earL'), earR: catBoneIndex('earR'), shoulderR: catBoneIndex('shoulderR') };

const set = (p: CatPose, b: number, yaw: number, pitch: number, roll = 0): void => {
  p.rot[b * 3] = yaw;
  p.rot[b * 3 + 1] = pitch;
  p.rot[b * 3 + 2] = roll;
};
const add = (p: CatPose, b: number, yaw: number, pitch: number, roll = 0): void => {
  p.rot[b * 3] = (p.rot[b * 3] as number) + yaw;
  p.rot[b * 3 + 1] = (p.rot[b * 3 + 1] as number) + pitch;
  p.rot[b * 3 + 2] = (p.rot[b * 3 + 2] as number) + roll;
};

const NUM = ['x', 'y', 'z', 'pitch', 'roll', 'flex', 'neck', 'head', 'headYaw', 'headRoll', 'ears', 'tail', 'eye', 'pupil', 'arm', 'out'] as const;
type NumKey = (typeof NUM)[number];

function bracket(keys: readonly Key[], t: number): { a: Key; b: Key; u: number } {
  const first = keys[0] as Key;
  if (t <= first.at) return { a: first, b: first, u: 0 };
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i] as Key;
    if (t < k.at) {
      const p = keys[i - 1] as Key;
      return { a: p, b: k, u: smooth((t - p.at) / (k.at - p.at)) };
    }
  }
  const last = keys[keys.length - 1] as Key;
  return { a: last, b: last, u: 0 };
}

/**
 * The clip's pose at `t` s into the plan (the whole plan: root, spine, head, ears, tail, leg goals). `life` is the actor's clock for what never
 * stops (the shake, the kick, the sway). Leaves the right shoulder's swing in `o`, which the owner adds after the solve (`armSwing`). Pure.
 */
export function clipPlan(G: CatGaitRig, clip: ShiroClip, t: number, life: number, plan: CatBodyPlan, o: ClipState = {}): void {
  const { a, b, u } = bracket(CLIPS[clip], t);
  const v = {} as Record<NumKey, number>;
  for (const k of NUM) v[k] = lerp(a[k], b[k], u);
  const out = plan.pose;
  const breath = out.breath;
  out.rot.fill(0);
  let ry = v.y;
  let rz = v.z;
  let pitch = v.pitch;
  let flex = v.flex;
  let headYaw = v.headYaw;
  let headP = v.head;
  let neckP = v.neck;
  // ---- What never stops.
  const struggle = clamp(o.struggle ?? 0, 0, 1);
  let tailYaw = Math.sin(life * 1.7) * 0.12;
  let tailLash = 0;
  let kick = 0;
  if (clip === 'swipe_tell' || clip === 'pin') tailLash = 0.5 * Math.sin(2 * Math.PI * 3.2 * life);
  if (clip === 'pin') {
    ry += 0.012 * struggle * Math.sin(2 * Math.PI * 9 * life);
    rz -= 0.012 * struggle * Math.sin(2 * Math.PI * 7 * life);
    tailLash *= 1 + struggle;
  }
  if (clip === 'slam' && t > 0.55 && t < 2.0) {
    // Dazed: the head weaves where it lies.
    headYaw += 0.1 * Math.sin(2 * Math.PI * 0.8 * life);
    headP += 0.05 * Math.sin(2 * Math.PI * 1.3 * life);
  }
  if (clip === 'hang_claws' || clip === 'hang_tail') {
    const s = clip === 'hang_tail' ? 0.05 : 0.018;
    pitch += s * Math.sin(2 * Math.PI * 0.7 * life);
    kick = 1;
  }
  if (clip === 'hang_tail') flex += 0.03 * Math.sin(2 * Math.PI * 0.9 * life);
  if (clip === 'pull_up' && t < 1.0) kick = 1;
  out.rootPos = [v.x, ry, rz];
  out.rootRot = [0, pitch, v.roll];
  out.eyeOpen = v.eye;
  out.pupil = v.pupil;
  out.breath = breath;
  set(out, BONES.hips, 0, -flex);
  setChain(out, 'loin', 0, flex * 0.9);
  setChain(out, 'chest', 0, flex * 0.35);
  setChain(out, 'neck', headYaw * 0.4, neckP);
  set(out, BONES.head, headYaw * 0.6, headP, v.headRoll);
  const pin = v.ears;
  const tw = (1 - pin) * pulse(life, 3.3, 0.22, 3);
  set(out, BONES.earL, 0.35 * tw - EAR_PIN.yaw * pin, 0.25 * tw + EAR_PIN.pitch * pin, 0.2 * tw - EAR_PIN.roll * pin);
  set(out, BONES.earR, -0.35 * tw + EAR_PIN.yaw * pin, 0.25 * tw + EAR_PIN.pitch * pin, -0.2 * tw + EAR_PIN.roll * pin);
  // P6-073: his bob bends through its kinks; in the tail hang the tail stays stiff (the clip's keys hold it at the lip).
  const stiffTail = clip === 'hang_tail';
  for (let i = 0; i < CAT_TAIL_BONES; i++) set(out, catBoneIndex(`tail${i}`), (i === 0 ? tailYaw : tailYaw * 0.3) + tailLash * 0.25, stiffTail ? (i === 0 ? v.tail : 0.04) : v.tail * (BOB_TAIL_SHARE[i] ?? 0));
  if (clip === 'shake') shakeOn(out, t);
  // ---- Leg goals.
  const fk = spineFk(G, out);
  for (const id of ['LF', 'RF', 'LH', 'RH'] as const) {
    const L = G.legs[id];
    const parent = fk[L.parent];
    const pb = rigBone(G.rig, L.parent).head;
    const top = L.joints[0];
    const [dy, dz] = rot(top[1] - pb[1], top[2] - pb[2], parent.cum);
    const A = { y: parent.y + dy, z: parent.z + dz };
    const at = (k: LegKey): [number, number] => (k.length === 4 ? [A.y + k[0], A.z + k[1]] : [k[0], k[1]]);
    const pa = at(a[id]);
    const pb2 = at(b[id]);
    const g = plan.legs[id];
    g.tx = L.joints[3][0];
    g.ty = lerp(pa[0], pb2[0], u);
    g.tz = lerp(pa[1], pb2[1], u);
    g.paw = lerp(a[id][2], b[id][2], u) + (L.front ? PAW_SHIFT.front : PAW_SHIFT.hind);
    g.stance = !(a[id].length === 4 || b[id].length === 4);
    if (kick > 0 && !g.stance) {
      const ph = life * (L.front ? 2.6 : 3.6) + (L.side > 0 ? 0 : 0.5);
      g.ty += 0.022 * Math.sin(2 * Math.PI * ph);
      g.tz += 0.016 * Math.cos(2 * Math.PI * ph);
    }
  }
  if (clip === 'swipe_tell') plan.legs.RF.ty += 0.0035 * smooth((t - 0.25) / 0.1) * Math.sin(2 * Math.PI * 13 * life);
  if (clip === 'hang_claws') {
    // The claws slip and bite again.
    const c = pulse(life, 1.9, 0.3, 5);
    plan.legs.LF.tz += 0.012 * c;
  }
  if (clip === 'slip' && t < 0.55) {
    // The scrabble: the fore paws take quick short strokes on the wet lead.
    const s = Math.sin(2 * Math.PI * 7 * life);
    plan.legs.LF.tz += 0.016 * s;
    plan.legs.RF.tz -= 0.016 * s;
  }
  o.arm = v.arm;
  o.out = v.out;
}

/** The shake's amplitude at `t` s (0..1). */
export const shakeK = (t: number): number => smooth(t / 0.2) * (1 - smooth((t - 0.85) / 0.2));

/** The wet dog shake on the bones: the twist runs head to tail, the spine rolling under him at 7 Hz. */
function shakeOn(p: CatPose, t: number): void {
  const k = shakeK(t);
  if (k <= 0) return;
  const w = 2 * Math.PI * 7;
  add(p, BONES.head, 0.32 * k * Math.sin(w * t), 0, 0.5 * k * Math.sin(w * t));
  addChain(p, 'neck', 0.3 * k * Math.sin(w * t - 0.6), 0, 0.28 * k * Math.sin(w * t - 0.6));
  addChain(p, 'loin', 0.1 * k * Math.sin(w * t - 1.8), 0, 0.2 * k * Math.sin(w * t - 1.8));
  add(p, BONES.hips, 0.09 * k * Math.sin(w * t - 2.4), 0, 0);
  for (let i = 0; i < CAT_TAIL_BONES; i++) add(p, catBoneIndex(`tail${i}`), 0.45 * k * Math.sin(w * t - 3 - i * 0.4), 0);
}

/** Adds the shoulder's swing and its hold out from the body (the clip's `arm`, `out`) to a solved pose. */
export function armSwing(p: CatPose, arm: number, out: number): void {
  p.rot[BONES.shoulderR * 3] = (p.rot[BONES.shoulderR * 3] as number) + arm;
  p.rot[BONES.shoulderR * 3 + 2] = (p.rot[BONES.shoulderR * 3 + 2] as number) + out;
}

/** Which leg holds a pin. */
export const PIN_LEG: LegId = 'RF';
