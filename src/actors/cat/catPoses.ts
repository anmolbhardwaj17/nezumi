import { idleCadenceDebug, vnoise } from '../rat/idleMotion';
import { CAT_BONE_NAMES, CAT_CHAIN_SHARE, CAT_TAIL_BONES, catBoneIndex, type CatChainPart } from './catRig';

/**
 * Cat poses (P2-023), pure. A pose is euler offsets (radians, order YXZ: yaw, then pitch, then roll) on every bone of
 * `catRig.ts` plus a root offset, the eye opening and the breath swell. Conventions: positive yaw turns the bone's forward
 * toward the cat's left (+x); positive pitch tips a forward pointing bone's tip down (a backward pointing bone's tip up,
 * so the tail lifts); positive roll tips the top toward the cat's right (-x).
 *
 * The named poses are data; `catPose` adds the life on top: breathing, an ear twitch every few seconds, a tail flick, the
 * hunting wiggle, the head and ears turned to what it attends to. Everything is a function of the sim time, so a lockstep
 * run poses the same cat every time.
 */
export type CatPoseName = 'loaf' | 'asleep' | 'stirred' | 'awake' | 'crouch' | 'pounce' | 'land' | 'caught';

export interface CatPose {
  rootPos: [number, number, number];
  /** Root yaw, pitch, roll (same order as the bones). */
  rootRot: [number, number, number];
  /** Three eulers per bone in `CAT_BONE_NAMES` order. */
  rot: Float32Array;
  /** 0 shut, 1 wide open. */
  eyeOpen: number;
  /** Pupil slit width (1 the resting slit, smaller is narrower: the hunting stare). */
  pupil: number;
  /** Breathing swell along the normals (m). */
  breath: number;
}

type E = [number, number, number];
interface PoseDef {
  root?: { pos?: E; rot?: E };
  bones: Partial<Record<string, E>>;
  eyeOpen: number;
  /** Pupil slit width (default 1). */
  pupil?: number;
}

/** Left and right from the left's euler; the right keeps the pitch and flips yaw and roll only on poses that use `sym`. */
const both = (name: string, l: E): Record<string, E> => ({ [`${name}L`]: l, [`${name}R`]: [l[0], -l[1], -l[2]] });
/**
 * A true mirror for the right side: same pitch, yaw and roll flipped (`both` flips the pitch instead, which the curled and
 * awake poses were tuned with: a symmetric pitch there throws one leg forward and one back). The hunt poses use `sym`.
 */
const sym = (name: string, l: E): Record<string, E> => ({ [`${name}L`]: l, [`${name}R`]: [-l[0], l[1], -l[2]] });
const tail = (f: (i: number) => E): Record<string, E> => Object.fromEntries(Array.from({ length: CAT_TAIL_BONES }, (_, i) => [`tail${i}`, f(i)]));
/**
 * P6-063: a rotation authored on the P2-023 chain (`loin` the old spine1, `chest` the old spine2, `neck` the old neck) as
 * shares on the new chain's bones (`CAT_CHAIN_SHARE`): the summed angles match.
 */
export const spreadChain = (part: CatChainPart, e: E): Record<string, E> => Object.fromEntries(CAT_CHAIN_SHARE[part].map(([b, k]) => [b, [e[0] * k, e[1] * k, e[2] * k] as E]));

/**
 * Curled asleep: the body bent into a C toward its left (+x), the head turned back along the flank and resting low, the
 * tail laid on the floor round the front so its tip ends under the chin. Rolled a little onto its right side.
 */
const ASLEEP: PoseDef = {
  root: { pos: [0.0, -0.012, 0.0], rot: [0.9, 0, 0.1] },
  bones: {
    hips: [-1.0, 0.0, 0],
    ...spreadChain('loin', [0.66, 0.02, 0]),
    ...spreadChain('chest', [0.7, 0.04, 0]),
    ...spreadChain('neck', [0.75, 0.4, -0.1]),
    head: [0.62, 0.34, -0.36],
    ...both('ear', [0.12, 0.25, 0.18]),
    ...tail((i) => (i === 0 ? [-0.35, -0.6, 0] : i === 1 ? [-0.4, 0.42, 0] : [-0.42, 0.0, 0])),
    ...both('shoulder', [0.25, 0.05, 0]),
    ...both('elbow', [-0.2, 0.15, 0]),
    ...both('thigh', [-0.15, 0.1, 0]),
    ...both('hock', [0.05, 0, 0]),
  },
  eyeOpen: 0,
};

/** Stirred: still curled, the head lifted off the flank and the ears up. The look at turns head and ears to the noise. */
const STIRRED: PoseDef = {
  root: ASLEEP.root,
  bones: {
    ...ASLEEP.bones,
    ...spreadChain('neck', [0.45, -0.1, -0.05]),
    head: [0.35, -0.12, -0.1],
    ...both('ear', [-0.05, 0.05, 0.02]),
  },
  eyeOpen: 0.35,
  pupil: 1.5,
};

/** Awake: the loaf, head up and watching, the tail wrapped round its left side with the tip free. */
const AWAKE: PoseDef = {
  root: { pos: [0, 0, 0], rot: [0, 0, 0] },
  bones: {
    ...spreadChain('neck', [0, -0.18, 0]),
    head: [0, 0.12, 0],
    ...both('ear', [0, -0.05, 0]),
    ...tail((i) => (i === 0 ? [0.4, -0.6, 0] : i < 5 ? [0.42, 0.05, 0] : [0.22, 0.02, 0])),
  },
  eyeOpen: 1,
  // Round dark pupils at rest in the dim alley; they narrow to slits on the hunt (crouch, pounce).
  pupil: 1.9,
};

/**
 * The hunting crouch, readable from in front: chest and chin down, the head low and pushed forward with the face level on
 * the target, ears flat out to the sides, the shoulder blades up, the rump raised high over the hind feet (seen over the
 * head from the front), pupils narrowed to slits, tail low and straight. The wiggle (`catPose`) shifts the raised rump.
 */
const CROUCH: PoseDef = {
  root: { pos: [0, 0.02, -0.01], rot: [0, 0.35, 0] },
  bones: {
    ...spreadChain('loin', [0, 0.04, 0]),
    ...spreadChain('chest', [0, 0.05, 0]),
    ...spreadChain('neck', [0, 0.02, 0]),
    head: [0, -0.3, 0],
    ...sym('ear', [0.35, -0.6, -1.3]),
    ...tail((i) => (i === 0 ? [0, -0.45, 0] : [0, 0.03, 0])),
    // Solved for the paws (a vertex search, the root pitch 0.35 and 2 cm up): forepaws flat on the surface under the chin,
    // elbows tucked; the hind feet planted under the raised rump, the hocks lifted. A pitch of 0.4 put the rump 2 cm higher
    // but no small hind bend reached the surface (the feet floated 3 cm), and big bends stretch the haunch into a slab.
    ...sym('shoulder', [0, -0.3, 0]),
    ...sym('elbow', [0, -0.3, 0]),
    ...sym('wrist', [0, 0.22, 0]),
    ...sym('thigh', [0, -0.2, 0]),
    ...sym('knee', [0, -0.3, 0]),
    ...sym('hock', [0, 0.45, 0]),
  },
  eyeOpen: 1,
  pupil: 0.4,
};

/**
 * In the air: long and low, the front legs reaching ahead with the paws spread to grab, the hind legs tucked under the
 * haunches (never hanging under the belly), ears flat back, the tail out behind. `leapPitch` dives the body along the arc.
 */
const POUNCE: PoseDef = {
  root: { pos: [0, 0.02, 0], rot: [0, 0, 0] },
  bones: {
    hips: [0, 0.04, 0],
    ...spreadChain('loin', [0, -0.04, 0]),
    ...spreadChain('chest', [0, -0.03, 0]),
    ...spreadChain('neck', [0, 0.1, 0]),
    head: [0, -0.05, 0],
    ...sym('ear', [0.3, -0.9, -1.1]),
    ...tail((i) => (i === 0 ? [0, -0.05, 0] : [0, -0.02, 0])),
    // Solved: forepaws ahead of the chin at chin height, spread to grab. The hind legs stay tucked under the haunches as
    // in the loaf: streamed back, the big haunch skinned to the thigh stretched into a pale fin, and half extended they
    // dangled under the belly (the head on silhouette read as a cat standing up).
    ...sym('shoulder', [0, -1.5, 0.35]),
    ...sym('elbow', [0, 1.2, 0]),
    ...sym('wrist', [0, 0.33, 0]),
  },
  eyeOpen: 1,
  pupil: 0.45,
};

/** Just down: forepaws planted ahead, chest low, rump still up. */
const LAND: PoseDef = {
  root: { pos: [0, 0.02, 0], rot: [0, 0.3, 0] },
  bones: {
    ...CROUCH.bones,
    ...spreadChain('neck', [0, 0.05, 0]),
    head: [0, -0.15, 0],
    ...sym('ear', [0.1, -0.15, -0.35]),
  },
  eyeOpen: 1,
  pupil: 0.6,
};

/** Pinning the rat: crouched over the spot, head down at its paws. */
const CAUGHT: PoseDef = {
  root: { pos: [0, 0.02, -0.04], rot: [0, 0.25, 0] },
  bones: {
    ...CROUCH.bones,
    ...spreadChain('neck', [0, 0.3, 0]),
    head: [0, 0.1, 0],
  },
  eyeOpen: 1,
  pupil: 0.5,
};

const LOAF: PoseDef = { bones: {}, eyeOpen: 1 };

export const CAT_POSE_DEFS: Record<CatPoseName, PoseDef> = { loaf: LOAF, asleep: ASLEEP, stirred: STIRRED, awake: AWAKE, crouch: CROUCH, pounce: POUNCE, land: LAND, caught: CAUGHT };

export const emptyCatPose = (): CatPose => ({ rootPos: [0, 0, 0], rootRot: [0, 0, 0], rot: new Float32Array(CAT_BONE_NAMES.length * 3), eyeOpen: 1, pupil: 1, breath: 0 });

/** Writes a named pose (no life layers) into `out`. Euler arrays are stored [yaw, pitch, roll] per bone. */
export function namedPose(name: CatPoseName, out: CatPose = emptyCatPose()): CatPose {
  const d = CAT_POSE_DEFS[name];
  out.rot.fill(0);
  out.rootPos = [...(d.root?.pos ?? [0, 0, 0])];
  out.rootRot = [...(d.root?.rot ?? [0, 0, 0])];
  for (const [bone, e] of Object.entries(d.bones)) {
    if (!e) continue;
    const i = catBoneIndex(bone) * 3;
    out.rot[i] = e[0];
    out.rot[i + 1] = e[1];
    out.rot[i + 2] = e[2];
  }
  out.eyeOpen = d.eyeOpen;
  out.pupil = d.pupil ?? 1;
  out.breath = 0;
  return out;
}

/** Blends `a` toward `b` by `t` (0..1) per component into `out`. */
export function lerpCatPose(out: CatPose, a: CatPose, b: CatPose, t: number): CatPose {
  for (let i = 0; i < out.rot.length; i++) out.rot[i] = (a.rot[i] as number) + ((b.rot[i] as number) - (a.rot[i] as number)) * t;
  for (let k = 0; k < 3; k++) {
    out.rootPos[k] = (a.rootPos[k] as number) + ((b.rootPos[k] as number) - (a.rootPos[k] as number)) * t;
    out.rootRot[k] = (a.rootRot[k] as number) + ((b.rootRot[k] as number) - (a.rootRot[k] as number)) * t;
  }
  out.eyeOpen = a.eyeOpen + (b.eyeOpen - a.eyeOpen) * t;
  out.pupil = a.pupil + (b.pupil - a.pupil) * t;
  out.breath = a.breath + (b.breath - a.breath) * t;
  return out;
}

export function copyCatPose(out: CatPose, a: CatPose): CatPose {
  out.rot.set(a.rot);
  out.rootPos = [...a.rootPos];
  out.rootRot = [...a.rootRot];
  out.eyeOpen = a.eyeOpen;
  out.pupil = a.pupil;
  out.breath = a.breath;
  return out;
}

const add = (p: CatPose, bone: string, yaw: number, pitch: number, roll = 0): void => {
  const i = catBoneIndex(bone) * 3;
  p.rot[i] = (p.rot[i] as number) + yaw;
  p.rot[i + 1] = (p.rot[i + 1] as number) + pitch;
  p.rot[i + 2] = (p.rot[i + 2] as number) + roll;
};
/** P6-063: adds a rotation authored on the P2-023 chain as its shares on the new chain (`spreadChain`). */
/** P6-066: a head look's share on the neck bones and on the upper spine; the skull takes the rest. */
export const LOOK_NECK = 0.55;
export const LOOK_UPPER = 0.14;
export const addChain = (p: CatPose, part: CatChainPart, yaw: number, pitch: number, roll = 0): void => {
  for (const [b, k] of CAT_CHAIN_SHARE[part]) add(p, b, yaw * k, pitch * k, roll * k);
};

/** A cheap repeatable hash in 0..1. */
export const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * A short pulse (0 to 1 and back over `len` s) at a random moment in every `every` seconds window, the same for the same
 * `t` and `seed`. Ear twitches and tail flicks.
 */
export function pulse(t: number, every: number, len: number, seed: number): number {
  const k = Math.floor(t / every);
  const at = k * every + hash(k + seed * 17.3) * (every - len);
  const s = (t - at) / len;
  return s <= 0 || s >= 1 ? 0 : Math.sin(Math.PI * s);
}

/**
 * P7-293: a rare beat. Each window of `gap + spread` s holds one beat starting at a hashed moment in its first `spread` s, so
 * two starts are `gap` to `gap + 2 spread` s apart: the same beat never comes again within `gap` s (Anmol 2026-11-14: the
 * same motion every few seconds reads as a glitch). Its length is `len` times 0.8 to 1.3 (hashed per beat). Returns the
 * progress through the beat (0..1, -1 off a beat), the window (for the beat's own hashed size and side) and its size
 * (0.6..1). Pure: the same t and seed give the same beat.
 */
export function sparseBeat(t: number, gap: number, spread: number, len: number, seed: number): { u: number; k: number; amt: number } {
  const W = gap + spread;
  const k = Math.floor(t / W);
  const at = k * W + hash(k + seed * 13.7) * spread;
  const l = len * (0.8 + 0.5 * hash(k + seed * 2.3 + 9));
  const u = (t - at) / l;
  return { u: u <= 0 || u >= 1 ? -1 : u, k, amt: 0.6 + 0.4 * hash(k + seed * 5.1 + 3) };
}

/** P7-293: a short pulse (0 to its size and back, sin shaped) on a `sparseBeat`: ear twitches and tail flicks. */
export function sparsePulse(t: number, gap: number, spread: number, len: number, seed: number): number {
  const b = sparseBeat(t, gap, spread, len, seed);
  return b.u < 0 ? 0 : b.amt * Math.sin(Math.PI * b.u);
}

/**
 * P7-293: a cat's breath phase (cycles) at `rate` Hz with the rate wandering on slow noise (about 10 percent either way),
 * so the breath has no fixed period; before P7-293 (`idleCadenceDebug.old`) a plain `rate * t`.
 */
export function catBreathPhase(t: number, rate: number, seed: number): number {
  if (idleCadenceDebug.old) return rate * t;
  return rate * t + 0.6 * vnoise(t * 0.17, Math.round(seed * 1000) + 7);
}

/** P7-293 cadence of the ambient cat beats (s): the glance, an ear twitch, the tail's flick. */
export const CAT_BEATS = { glance: { gap: 20, spread: 9 }, ear: { gap: 20, spread: 10 }, flick: { gap: 21, spread: 9 } } as const;

/**
 * P6-066 a standing idle look round: the head glances somewhere for about `len` s and comes back, eased in and out (0
 * between glances, 0 at t 0). P7-293: on a `sparseBeat` (20 to 38 s apart, each its own side, size and length) with the
 * pitch kept small (the look is round, not up and down); before it (`idleCadenceDebug.old`) one in every 5.5 s window.
 * Pure: the same t and seed give the same glance.
 */
export function idleGlance(t: number, seed: number, every = 5.5, len = 2.2): { yaw: number; pitch: number } {
  if (!idleCadenceDebug.old) {
    const g = sparseBeat(t, CAT_BEATS.glance.gap, CAT_BEATS.glance.spread, len, seed * 11.7);
    if (g.u < 0) return { yaw: 0, pitch: 0 };
    const e = Math.min(smoothIn(g.u / 0.28), smoothIn((1 - g.u) / 0.28));
    const side = hash(g.k + seed * 3.1) < 0.5 ? -1 : 1;
    return { yaw: side * (0.35 + 0.4 * hash(g.k + seed * 5.3 + 2)) * e, pitch: (hash(g.k + seed * 7.9 + 4) - 0.5) * 0.05 * e };
  }
  const k = Math.floor(t / every);
  const at = k * every + hash(k + seed * 11.7) * (every - len);
  const s = (t - at) / len;
  if (s <= 0 || s >= 1) return { yaw: 0, pitch: 0 };
  const e = Math.min(smoothIn(s / 0.28), smoothIn((1 - s) / 0.28));
  const side = hash(k + seed * 3.1) < 0.5 ? -1 : 1;
  return { yaw: side * (0.35 + 0.4 * hash(k + seed * 5.3 + 2)) * e, pitch: (hash(k + seed * 7.9 + 4) - 0.5) * 0.24 * e };
}

/** P7-293: an ear twitch (0..1) on its rare beat, or before P7-293 (`idleCadenceDebug.old`) the old pulse every `every` s. */
export function earTwitch(t: number, every: number, seed: number): number {
  return idleCadenceDebug.old ? pulse(t, every, 0.22, seed) : sparsePulse(t, CAT_BEATS.ear.gap, CAT_BEATS.ear.spread, 0.22, seed);
}

/** P7-293: the tail tip's flick (0..1) on its rare beat; before P7-293 the old pulse every `every` s. */
export function tailFlick(t: number, every: number, len: number, seed: number): number {
  return idleCadenceDebug.old ? pulse(t, every, len, seed) : sparsePulse(t, CAT_BEATS.flick.gap, CAT_BEATS.flick.spread, len, seed);
}
const smoothIn = (u: number): number => {
  const v = Math.max(0, Math.min(1, u));
  return v * v * (3 - 2 * v);
};

export interface CatLife {
  /** Sim seconds (the clock every layer runs on) and a per cat offset. */
  t: number;
  seed: number;
  /** The head's look at, relative to the body (rad, clamped by the caller); null keeps the pose's own head. */
  look: { yaw: number; pitch: number } | null;
  /** Ear turn toward what it attends to, relative to the head (rad). */
  ears: number | null;
  /** Seconds into the hunting crouch (the wiggle builds up), or null. */
  windup: number | null;
}

/** The state's pose plus the life layers, into `out`. */
export function catPose(name: CatPoseName, life: CatLife, out: CatPose = emptyCatPose()): CatPose {
  namedPose(name, out);
  const { t, seed } = life;
  const sleeping = name === 'asleep' || name === 'stirred';
  // Breathing: slow and deep asleep, quicker and shallow awake, held in the air.
  const rate = sleeping ? 0.42 : name === 'crouch' ? 1.3 : 0.75;
  const depth = sleeping ? 0.0032 : name === 'pounce' ? 0 : 0.0016;
  const bs = Math.sin(2 * Math.PI * catBreathPhase(t, rate, seed) + seed);
  // Asleep the ribs lift the spine a touch with each breath. P7-293: not by a tip of the loin any more (in the curl the head
  // lies at the end of that chain and nodded 1.1 deg with every breath, a fixed period; the neck cannot take it back, the
  // C turns its axes): the coat's swell carries the breath, a little deeper.
  out.breath = (sleeping && !idleCadenceDebug.old ? 0.004 : depth) * (0.5 + 0.5 * bs);
  if (sleeping && idleCadenceDebug.old) addChain(out, 'loin', 0, -0.02 * bs);
  // Ear twitch: one ear flicks back and out now and then (asleep it is the only sign of life besides the breath). P7-293:
  // rare and each its own size (`earTwitch`).
  const twL = earTwitch(t, sleeping ? 4.2 : 3.1, seed + 1);
  const twR = earTwitch(t + 1.7, sleeping ? 5.3 : 3.7, seed + 2);
  add(out, 'earL', 0.35 * twL, 0.25 * twL, 0.2 * twL);
  add(out, 'earR', -0.35 * twR, 0.25 * twR, -0.2 * twR);
  // Tail: asleep the tip flicks now and then; awake it sways lazily; crouched the tip twitches fast.
  const tip = CAT_TAIL_BONES - 1;
  if (sleeping) {
    const f = tailFlick(t, 6.5, 0.7, seed + 3);
    const flick = f * Math.sin((t * 2 * Math.PI) / 0.35);
    for (let i = tip - 2; i <= tip; i++) add(out, `tail${i}`, 0, 0.18 * flick * (i - tip + 3) * 0.5);
  } else if (name === 'awake' || name === 'land') {
    const sway = Math.sin(t * 1.3 + seed) * 0.5 + Math.sin(t * 0.47 + seed * 2) * 0.5;
    for (let i = tip - 3; i <= tip; i++) add(out, `tail${i}`, 0, 0.12 * sway, 0);
  } else if (name === 'crouch') {
    const tw = Math.sin(t * 2 * Math.PI * 3.2);
    for (let i = tip - 2; i <= tip; i++) add(out, `tail${i}`, 0, 0.16 * tw);
  }
  // The hunting wiggle: the rump shifts side to side faster and faster before the leap.
  if (name === 'crouch' && life.windup !== null) {
    const build = Math.min(1, life.windup / 0.3);
    const w = Math.sin(life.windup * 2 * Math.PI * 7) * build;
    add(out, 'hips', 0.2 * w, 0, 0.08 * w);
    addChain(out, 'loin', -0.09 * w, 0);
    out.rootPos[0] += 0.006 * w;
  }
  // Head and ears to what it attends to.
  if (life.look) {
    // P6-066: a look spreads over the upper spine, the two neck bones and the skull.
    addChain(out, 'chest', life.look.yaw * LOOK_UPPER, 0);
    addChain(out, 'neck', life.look.yaw * LOOK_NECK, life.look.pitch * 0.4);
    add(out, 'head', life.look.yaw * (1 - LOOK_NECK - LOOK_UPPER), life.look.pitch * 0.6);
  }
  if (life.ears !== null) {
    const e = Math.max(-0.8, Math.min(0.8, life.ears));
    add(out, 'earL', e * 0.7, 0);
    add(out, 'earR', e * 0.7, 0);
  }
  return out;
}
