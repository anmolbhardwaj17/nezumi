import type { RatParams } from './params';

/**
 * The rat's anatomy rig (P2-051), generated from `RatParams`. Pure data (no three.js) so it is unit tested and shared by
 * the mesh builder (`ratShape.ts`, skin weights) and the model (`ratModel.ts`, THREE.Bone objects).
 *
 * Model space: meters before `params.scale`, +z forward (nose), +y up, +x the rat's left. Every bone has a head (its pivot,
 * where it joins its parent) and a tail (the far end of its segment, used for skin weights and lengths).
 *
 * Bones (Haru): hips (root, the pelvis), spine0..spine5 (lumbar to thoracic, forward from the hips), neck0, neck1, skull,
 * jaw, earL, earR, shoulderL/R (scapula), upperArmL/R, forearmL/R, pawL/R (the hand), thighL/R, shinL/R, footL/R (the long
 * hind foot, heel to ball), toesL/R, tail0..tail11 (the spine's continuation behind the hips). 41 bones.
 */

export type V3 = [number, number, number];

export interface BoneDef {
  name: string;
  parent: string | null;
  /** Rest pivot in model space. */
  head: V3;
  /** Rest end of the bone segment in model space. */
  tail: V3;
}

/** What part of the body a bone belongs to (tests and the anatomy probe count by kind). */
export type BoneKind = 'hips' | 'spine' | 'neck' | 'skull' | 'jaw' | 'ear' | 'shoulder' | 'frontLeg' | 'hindLeg' | 'tail';

export interface RatSkeletonDef {
  bones: BoneDef[];
  /** Chain names in order (root to tip), for skin weights and the pose adapter. */
  spine: string[];
  neck: string[];
  tail: string[];
  frontLeg: { L: string[]; R: string[] };
  hindLeg: { L: string[]; R: string[] };
  /** Tail base (head of tail0) and the length of one tail segment (m, model space). */
  tailBase: V3;
  tailSeg: number;
  /** Total tail length in model space (m, before scale). */
  tailLength: number;
  /** Everything stands this much above the first sketch coordinates (legs show under the belly). */
  lift: number;
}

/** Height every sketch coordinate is lifted by (kept from the 21 bone rig so the smooth body is unchanged). */
export const RAT_LIFT = 0.007;
/** Nominal body length at scale 1 (nose to tail base): one BL. */
export const RAT_BODY_LENGTH = 0.2;
export const SPINE_BONES = 6;
/**
 * Heavy builds get one spine bone fewer (GAME.md: 5 is the floor): their flank is far from the spine line, so each spine
 * hand over has to be longer for a bend to stretch the skin evenly, and five longer bones fit the same back.
 */
export const HEAVY_BUILD = { at: 1.1, spine: 5 };
export function spineBonesFor(build: number): number {
  return build >= HEAVY_BUILD.at ? HEAVY_BUILD.spine : SPINE_BONES;
}
/** Where the lumbar spine starts (m, model z). */
export const SPINE_START_Z = { z: -0.022 };
export const TAIL_BONES = 12;
/** Ear placement (sketch coordinates, unlifted: base height y, side x, z) and base radius at earSize 1 (P2-052). */
export const EAR = { x: 0.0184, y: 0.0582, z: 0.0702, r: 0.0118 } as const;
/** Side offset (m, model x) of the front and hind legs: narrow shoulders, wide hips (P2-052, GAME.md "Rat anatomy"). */
export const LEG_X = { front: 0.0165, hind: 0.0285 } as const;
/** Tail length at `tailLength` 1, in body lengths (bone length from the base inside the rump; the visible tail from the rump edge is about 1 BL). */
export const TAIL_BL = 1.12;
/** Rest tail base in model space. */
export const TAIL_BASE: V3 = [0, 0.041 + RAT_LIFT, -0.083];

const L = RAT_LIFT;

/** Pure: the bone list for a rat with these params (positions do not depend on `scale`, the model scales the rig). */
export function buildRatSkeleton(p: Pick<RatParams, 'build' | 'earSize' | 'tailLength'>): RatSkeletonDef {
  const bones: BoneDef[] = [];
  const add = (name: string, parent: string | null, head: V3, tail: V3): void => {
    bones.push({ name, parent, head: [...head], tail: [...tail] });
  };
  // Pelvis: the old `hips` pivot, its segment runs back to the tail base.
  const hips: V3 = [0, 0.042 + L, -0.035];
  add('hips', null, hips, [TAIL_BASE[0], TAIL_BASE[1], TAIL_BASE[2]]);

  // Spine: six bones from the pelvis forward to the base of the neck, along the middle of the torso (the skin weights use
  // this line, so a bend stays smooth over the belly and the back alike).
  const spineStart: V3 = [0, 0.0505 + L, SPINE_START_Z.z];
  const spineEnd: V3 = [0, 0.046 + L, 0.05];
  const spine: string[] = [];
  const nSpine = spineBonesFor(p.build);
  for (let i = 0; i < nSpine; i++) {
    const a = i / nSpine;
    const b = (i + 1) / nSpine;
    const name = `spine${i}`;
    add(name, i === 0 ? 'hips' : `spine${i - 1}`, lerp3(spineStart, spineEnd, a), lerp3(spineStart, spineEnd, b));
    spine.push(name);
  }
  const lastSpine = spine[spine.length - 1] as string;

  // Neck and skull: the head turns about the old head pivot (0.057, 0.06) spread over three joints.
  const neck0: V3 = [0, 0.047 + L, 0.05];
  const neck1: V3 = [0, 0.049 + L, 0.058];
  const skull: V3 = [0, 0.05 + L, 0.066];
  add('neck0', lastSpine, neck0, neck1);
  add('neck1', 'neck0', neck1, skull);
  add('skull', 'neck1', skull, [0, 0.0455 + L, 0.152]);
  // Lower jaw: hinged under the back of the cheek, runs forward to the chin.
  add('jaw', 'skull', [0, 0.041 + L, 0.093], [0, 0.0372 + L, 0.133]);
  // Ears: the pivot sits low on the ear (it folds back at the base, not about its middle).
  const earR = EAR.r * p.earSize;
  for (const side of [1, -1] as const) {
    const base: V3 = [side * EAR.x, EAR.y + L + earR * 0.45, EAR.z];
    add(side === 1 ? 'earL' : 'earR', 'skull', base, [side * EAR.x, EAR.y + L + earR * 2.05, EAR.z]);
  }

  // Legs. Front: scapula on the last spine bone, upper arm, forearm, hand-like paw. Hind: thigh, shin, the long foot
  // (heel to ball, flat on the floor in stance) and toes.
  // The scapula hangs off the spine bone the shoulder joint lies over (spine4 for Haru): the torso skin round the top of
  // the arm is mostly that bone's, so a bend of the spine moves the arm and the skin round it together.
  const shoulderZ = 0.032;
  const shoulderSpine =
    spine.find((n) => {
      const b = bones.find((q) => q.name === n) as BoneDef;
      return b.head[2] <= shoulderZ && shoulderZ < b.tail[2];
    }) ?? lastSpine;
  const UPPER = 0.026;
  const LOWER = 0.022;
  // P2-052: the pear shape, narrow shoulders (the front legs tuck in under the chest) and wide haunches.
  const FRONT_X = LEG_X.front;
  const HIND_X = LEG_X.hind;
  const frontLeg = { L: [] as string[], R: [] as string[] };
  const hindLeg = { L: [] as string[], R: [] as string[] };
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const fx = side * FRONT_X;
    const up: V3 = [fx, 0.042 + L, 0.032];
    const fore: V3 = [fx, up[1] - UPPER, 0.032];
    const wrist: V3 = [fx, fore[1] - LOWER + 0.003, 0.032];
    add(`shoulder${s}`, shoulderSpine, [side * FRONT_X * 0.5, 0.05 + L, 0.038], up);
    add(`upperArm${s}`, `shoulder${s}`, up, fore);
    add(`forearm${s}`, `upperArm${s}`, fore, wrist);
    add(`paw${s}`, `forearm${s}`, wrist, [fx, 0.0, 0.032 + 0.012]);
    frontLeg[s].push(`shoulder${s}`, `upperArm${s}`, `forearm${s}`, `paw${s}`);

    const hx = side * HIND_X;
    const thigh: V3 = [hx, 0.042 + L, -0.05];
    const shin: V3 = [hx, thigh[1] - UPPER, -0.05];
    const heel: V3 = [hx, 0.004, -0.053];
    const ball: V3 = [hx, 0.0012, -0.031];
    add(`thigh${s}`, 'hips', thigh, shin);
    add(`shin${s}`, `thigh${s}`, shin, heel);
    add(`foot${s}`, `shin${s}`, heel, ball);
    add(`toes${s}`, `foot${s}`, ball, [hx, 0.0008, -0.021]);
    hindLeg[s].push(`thigh${s}`, `shin${s}`, `foot${s}`, `toes${s}`);
  }

  // Tail: twelve bones straight back from the base, one body length long at tailLength 1.
  const tailLength = RAT_BODY_LENGTH * TAIL_BL * p.tailLength;
  const seg = tailLength / TAIL_BONES;
  const tail: string[] = [];
  for (let i = 0; i < TAIL_BONES; i++) {
    const name = `tail${i}`;
    add(name, i === 0 ? 'hips' : `tail${i - 1}`, [TAIL_BASE[0], TAIL_BASE[1], TAIL_BASE[2] - i * seg], [TAIL_BASE[0], TAIL_BASE[1], TAIL_BASE[2] - (i + 1) * seg]);
    tail.push(name);
  }
  return { bones, spine, neck: ['neck0', 'neck1'], tail, frontLeg, hindLeg, tailBase: [...TAIL_BASE], tailSeg: seg, tailLength, lift: L };
}

export function boneKind(name: string): BoneKind {
  if (name === 'hips') return 'hips';
  if (name.startsWith('spine')) return 'spine';
  if (name.startsWith('neck')) return 'neck';
  if (name === 'skull') return 'skull';
  if (name === 'jaw') return 'jaw';
  if (name.startsWith('ear')) return 'ear';
  if (name.startsWith('shoulder')) return 'shoulder';
  if (/^(upperArm|forearm|paw)/.test(name)) return 'frontLeg';
  if (/^(thigh|shin|foot|toes)/.test(name)) return 'hindLeg';
  return 'tail';
}

export function boneLength(b: BoneDef): number {
  return Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]);
}

export function lerp3(a: V3, b: V3, t: number): V3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Tail tube radius (m, model space) at `u` 0 (base) to 1 (tip): thick root, a long even taper to a very thin tip. */
export const TAIL_RADIUS = { base: 0.0094, tip: 0.0011, power: 1.0 } as const;
export function tailRadius(u: number): number {
  const t = Math.min(1, Math.max(0, u));
  return TAIL_RADIUS.tip + (TAIL_RADIUS.base - TAIL_RADIUS.tip) * Math.pow(1 - t, TAIL_RADIUS.power);
}
