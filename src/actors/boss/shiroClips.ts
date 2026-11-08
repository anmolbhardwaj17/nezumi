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
 * (a free leg on a body hung off the roof). The paw angle is the wrist (hock) to the toe, the bind pose's angle stands flat. `arm`, `out`: the right shoulder's swing across the chest and its hold out from the body, after the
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
  /** Extra pitch on the chest bones, on top of `flex`'s share (positive the chest round, negative it opens). */
  chest: number;
  neck: number;
  /** The neck as an S: added to its low bone, taken from its high bone. */
  nape: number;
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
  /** The hind paws off the body's line (m each, outward): the hang's splay. */
  splay: number;
  /** Rolled onto his right side, the right paws move this far along his left (m): it lifts the under paws off the floor. */
  down: number;
  LF: LegKey;
  RF: LegKey;
  LH: LegKey;
  RH: LegKey;
}
type KeyIn = Partial<Key> & { at: number };

// P6-067: every key is written on the new chain and the new paws: a planted paw uses the rig's own bind angle (`PF`, `PH`), so its pad is flat on the floor
// and no key dips it through the roof. The spine keys spread on the four spine bones (`flex`, `chest`) and the neck reads as an S (`neck`, `nape`).
const RIG = catLook('shiro').rig;
const toeOf = (leg: 'LF' | 'LH', joint: string): { y: number; z: number; paw: number } => {
  const t = RIG.toes[leg];
  const j = rigBone(RIG, joint).head;
  return { y: t[1], z: t[2], paw: Math.atan2(t[1] - j[1], t[2] - j[2]) };
};
const TF = toeOf('LF', 'wristL');
const TH = toeOf('LH', 'hockL');
const FOOT = TF.y;
/** A planted paw's own angle (wrist or hock to toe), the bind pose of this rig. */
const PF = TF.paw;
const PH = TH.paw;
/** The claws hooked on the lip ride this much over the roof (the paw's heel dips further when the paw is tipped). */
const CLAW_LIFT = 0.018;
const F0: LegKey = [FOOT, TF.z, PF];
const H0: LegKey = [FOOT, TH.z, PH];

const STAND: Key = { at: 0, x: 0, y: 0, z: 0, pitch: 0, roll: 0, flex: 0, chest: 0, neck: 0, nape: 0, head: 0, headYaw: 0, headRoll: 0, ears: 0, tail: 0.15, eye: 0.7, pupil: 1, arm: 0, out: 0, splay: 0, down: 0, LF: F0, RF: F0, LH: H0, RH: H0 };

/**
 * Hanging by the claws (keyart_m49_save_shiro): the body long and straight under the lip, its belly a hand off the wall, the arms up at full reach past his head, the head out from
 * them looking up, the hind legs hanging and splayed. The lip at z 0, the void at z < 0; the feet's origin is `z` inside the lip.
 */
const CLAWS: Omit<KeyIn, 'at'> = {
  pitch: -1.38,
  y: -0.242,
  z: 0.078,
  flex: 0,
  chest: -0.06,
  neck: -0.42,
  nape: 0.1,
  head: 0.72,
  ears: 1,
  eye: 1,
  pupil: 1.55,
  tail: 0.35,
  splay: 0.05,
  LF: [FOOT + CLAW_LIFT, 0.024, -0.34],
  RF: [FOOT + CLAW_LIFT, 0.044, -0.34],
  LH: [-0.22, 0.02, -1.72, 1],
  RH: [-0.2, -0.04, -1.68, 1],
};
/** Halfway up over the lip, on the slip and on the haul back. */
const CATCH: Omit<KeyIn, 'at'> = { pitch: -0.7, z: -0.02, y: -0.06, flex: 0.02, chest: -0.05, neck: -0.2, nape: 0, head: 0.5, splay: 0.03, LF: [FOOT + CLAW_LIFT, 0.08, -0.23], RF: [FOOT + CLAW_LIFT, 0.1, -0.23], LH: [-0.2, -0.05, -1.64, 1], RH: [-0.18, -0.09, -1.64, 1] };
/** Hanging by the tail: nose down, the tail's end at the cat's origin; the arms reach down past the head, the hind legs hang splayed toward the wall (z < 0). */
const TAIL_HANG: Omit<KeyIn, 'at'> = { pitch: 1.5, y: -0.325, z: -0.195, flex: 0.1, chest: 0, neck: -0.25, nape: 0, head: -0.3, ears: 1, eye: 1, pupil: 1.5, tail: -0.32, splay: 0.05, LF: [-0.2, -0.03, -2.58, 1], RF: [-0.17, 0.02, -2.58, 1], LH: [-0.14, -0.08, -2.84, 1], RH: [-0.17, -0.05, -2.84, 1] };

const keysOf = (list: KeyIn[]): Key[] => {
  let prev = STAND;
  return list.map((k) => (prev = { ...prev, ...k }));
};

/** The raised paw: reared on his haunches, the back arched up into the shoulders, the head ducked under the arm, the paw out to his side (from the front a paw over the head read as an ear). */
const RAISED: Omit<KeyIn, 'at'> = { pitch: -0.72, z: -0.06, y: 0.062, flex: -0.06, chest: -0.1, neck: 1.25, nape: 0.12, head: -0.5, ears: 0.8, tail: 0.6, eye: 0.85, pupil: 0.45, arm: 0.3, out: -1.05, RF: [0.41, -0.05, 1.37], LF: [0.07, -0.02, -1.38], LH: [0.023, -0.14, -0.34], RH: [0.023, -0.14, -0.34] };

const CLIPS: Record<ShiroClip, Key[]> = {
  // 0.8 s of the raised paw, shaking at the top. It reads from any side.
  swipe_tell: keysOf([{ at: 0 }, { at: 0.24, ...RAISED }, { at: 0.8, y: 0.058, RF: [0.42, -0.05, 1.42] }]),
  // The paw comes across (the shoulder swings it) as he lunges; down on the floor; back up.
  swipe: keysOf([
    { at: 0, ...RAISED, y: 0.058, RF: [0.42, -0.05, 1.42], arm: 0.5 },
    { at: 0.1, pitch: 0.2, z: 0.05, y: -0.03, flex: 0.08, chest: 0.06, neck: 0.3, nape: 0, head: -0.1, arm: -0.35, out: -0.2, RF: [0.06, 0.25, -0.68], LF: [FOOT, 0.1, PF], LH: [FOOT, -0.16, -0.94], RH: [FOOT, -0.16, -0.94] },
    { at: 0.22, arm: -0.75, out: 0, RF: [FOOT, 0.215, PF], LF: [FOOT, 0.12, PF], LH: [FOOT, -0.16, PH + 0.12], RH: [FOOT, -0.16, PH + 0.12] },
    { ...STAND, at: 0.65, eye: 0.8, pupil: 0.6, ears: 0.3 },
  ]),
  // The clang: squashed on the steel, forelegs up, head turned; he drops, rolls onto his right side and lies stunned; up in the last 0.5 s.
  slam: keysOf([
    { at: 0, pitch: 0.12, flex: 0.24, chest: 0.08, neck: -0.25, head: 0.1, headYaw: 0.5, ears: 1, eye: 0.08, pupil: 1.6, tail: 0.55, LF: [0.17, 0.195, 0.72], RF: [0.2, 0.185, 0.82], LH: [0.1, -0.1, -0.74], RH: [0.08, -0.12, -0.84] },
    { at: 0.14, pitch: -0.16, flex: -0.08, chest: -0.06, neck: -0.3, headYaw: 0.7, roll: 0.25, x: 0.04, tail: 0.75, LF: [0.12, 0.18, 0.02], RF: [0.16, 0.17, 0.22], LH: [0.03, -0.18, -1.14], RH: [0.05, -0.2, -1.14] },
    { at: 0.34, pitch: 0, flex: 0.16, chest: 0, neck: 0, roll: 0.85, x: 0.13, y: 0.02, down: 0.05, headYaw: 0.1, LF: [0.05, 0.16, -0.68], RF: [0.09, 0.13, -0.68], LH: [0.06, -0.1, -0.94], RH: [0.1, -0.15, -0.94] },
    { at: 0.55, roll: 1.36, x: 0.205, y: 0.063, down: 0.095, flex: 0.14, neck: 0.25, head: 0.22, headYaw: -0.2, headRoll: -0.25, ears: 0.55, eye: 0.1, tail: -0.1, LF: [0.065, 0.16, -0.98], RF: [0.1, 0.14, -1.08], LH: [0.05, -0.09, -1.04], RH: [0.09, -0.15, -1.04] },
    { at: 1.95, eye: 0.3, ears: 0.4 },
    { at: 2.25, roll: 0.5, x: 0.08, y: 0.062, down: 0.05, pitch: 0.14, flex: 0.1, neck: 0.3, head: 0, headYaw: 0.2, headRoll: 0, eye: 0.45, LF: [0.05, 0.14, PF], RF: [0.05, 0.12, PF], LH: [0.05, -0.13, -1.04], RH: [0.05, -0.13, -1.04] },
    { at: 2.5, roll: 0, x: 0, y: -0.008, down: 0, pitch: 0.04, flex: 0, chest: 0, neck: 0.1, headYaw: 0, ears: 0.2, eye: 0.6, tail: 0.15, LF: F0, RF: F0, LH: H0, RH: H0 },
  ]),
  // Low over the paw that holds Haru (`pinPlan` puts the right fore on him), the back up and the neck long down at him, ears flat.
  pin: keysOf([{ at: 0 }, { at: 0.2, pitch: 0.1, y: -0.04, flex: 0.07, chest: 0.09, neck: 0.5, nape: 0.1, head: -0.12, ears: 1, tail: -0.05, eye: 0.85, pupil: 0.42, LF: [FOOT, 0.14, PF], LH: [FOOT, -0.13, PH + 0.1], RH: [FOOT, -0.13, PH + 0.1] }]),
  // The wet dog shake: braced wide, the paws a hair off the roof (the twist tips a planted paw's edge down), the twist itself is added on top (`shakeOn`).
  shake: keysOf([{ at: 0 }, { at: 0.16, y: -0.018, flex: 0.05, chest: 0.03, neck: 0.1, eye: 0.15, ears: 0.5, LF: [FOOT + 0.008, 0.125, PF], RF: [FOOT + 0.008, 0.125, PF], LH: [FOOT + 0.008, -0.18, PH], RH: [FOOT + 0.008, -0.18, PH] }, { at: 0.95 }, { ...STAND, at: 1.1 }]),
  // Backward on the wet lead: the fore paws scrabble out, the hind end goes over the lip, the body tips up and the claws catch.
  slip: keysOf([
    { at: 0, ears: 0.4 },
    { at: 0.2, y: -0.03, pitch: 0.08, flex: 0.06, chest: 0.04, neck: 0.2, ears: 1, eye: 1, pupil: 1.4, tail: 0.7, LF: [FOOT, 0.17, PF + 0.12], RF: [FOOT + 0.002, 0.15, PF + 0.12], LH: [FOOT + 0.006, -0.25, PH + 0.08], RH: [FOOT, -0.23, PH + 0.08] },
    { at: 0.6, pitch: 0.02, y: -0.02, neck: 0.1, LF: [FOOT, 0.11, PF + 0.1], RF: [FOOT + 0.002, 0.13, PF + 0.1], LH: [FOOT, -0.2, PH + 0.05], RH: [FOOT, -0.19, PH + 0.05] },
    { at: 0.71, ...CATCH },
    { at: 0.77, ...CATCH, pitch: -1.12, y: -0.17, z: -0.03, head: 0.65, LF: [FOOT + CLAW_LIFT, 0.045, -0.3], RF: [FOOT + CLAW_LIFT, 0.058, -0.3] },
    { at: 0.8, ...CLAWS },
  ]),
  // Hanging by the claws: the hind feet kick for the wall (`kick` adds it).
  hang_claws: keysOf([{ at: 0, ...CLAWS }]),
  hang_tail: keysOf([{ at: 0, ...TAIL_HANG }]),
  // Up the wall by the tail; at the top he kicks off, twists and catches the lip (the claws' hold), then hauls himself over onto his belly.
  pull_up: keysOf([
    { at: 0, ...TAIL_HANG },
    { at: 1.0, ...TAIL_HANG, splay: 0 },
    { at: 1.3, ...CLAWS },
    { at: 1.45, ...CLAWS },
    { at: 1.72, ...CATCH, y: -0.03 },
    { at: 1.86, pitch: -0.2, z: 0, y: -0.03, flex: 0.04, chest: 0, neck: 0.2, head: 0.1, splay: 0, LF: [FOOT, 0.12, PF + 0.1], RF: [FOOT, 0.13, PF + 0.1], LH: [0.03, -0.24, -0.84], RH: [0.03, -0.22, -0.84] },
    { at: 2.1, pitch: 0.08, y: -0.115, z: 0, flex: 0.05, chest: 0.03, neck: 0.65, nape: 0.08, head: -0.4, ears: 0.7, eye: 0.6, pupil: 1.1, tail: -0.1, LF: [0.014, 0.145, -0.42], RF: [0.014, 0.145, -0.42], LH: [0.023, -0.1, -0.24], RH: [0.023, -0.1, -0.24] },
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
const BONES = { hips: catBoneIndex('hips'), neck1: catBoneIndex('neck1'), neck2: catBoneIndex('neck2'), head: catBoneIndex('head'), earL: catBoneIndex('earL'), earR: catBoneIndex('earR'), shoulderR: catBoneIndex('shoulderR') };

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

const NUM = ['x', 'y', 'z', 'pitch', 'roll', 'flex', 'chest', 'neck', 'nape', 'head', 'headYaw', 'headRoll', 'ears', 'tail', 'eye', 'pupil', 'arm', 'out', 'splay', 'down'] as const;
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
  setChain(out, 'chest', 0, flex * 0.35 + v.chest);
  setChain(out, 'neck', headYaw * 0.4, neckP);
  add(out, BONES.neck1, 0, v.nape);
  add(out, BONES.neck2, 0, -v.nape);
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
    g.tx = L.joints[3][0] + (L.front ? 0 : L.side * v.splay) + (L.side < 0 ? v.down : 0);
    g.ty = lerp(pa[0], pb2[0], u);
    g.tz = lerp(pa[1], pb2[1], u);
    g.paw = lerp(a[id][2], b[id][2], u);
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
