/**
 * The alley cat's bone rig (P2-023), pure data. Cat space: meters, y up, the cat faces +z and +x is its left (the rat's
 * convention), the origin is on the floor under the middle of the body. The bind pose is the loaf crouch: lying on the belly,
 * legs folded under, head up, tail straight back. Every other pose (curled asleep, stirred, the hunting crouch, the pounce)
 * is euler offsets on these bones (`catPoses.ts`). Body length nose to rump 0.45 m (STYLE_BIBLE "Alley cat").
 */
export type CatV3 = readonly [number, number, number];

export interface CatBoneDef {
  name: string;
  parent: string | null;
  /** Joint position in cat space at bind. */
  head: CatV3;
}

export const CAT_TAIL_BONES = 8;
/** Tail joints run from the rump to the tip in a straight line at bind. */
export const CAT_TAIL = { base: [0, 0.088, -0.19] as CatV3, tip: [0, 0.035, -0.53] as CatV3, rBase: 0.019, rTip: 0.0125 } as const;

export const tailJoint = (i: number): CatV3 => {
  const t = i / CAT_TAIL_BONES;
  const a = CAT_TAIL.base;
  const b = CAT_TAIL.tip;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
};

const side = (name: string, parent: string, head: CatV3): CatBoneDef[] => [
  { name: `${name}L`, parent: parent.endsWith('*') ? `${parent.slice(0, -1)}L` : parent, head },
  { name: `${name}R`, parent: parent.endsWith('*') ? `${parent.slice(0, -1)}R` : parent, head: [-head[0], head[1], head[2]] },
];

export const CAT_BONES: readonly CatBoneDef[] = [
  { name: 'root', parent: null, head: [0, 0, 0] },
  { name: 'hips', parent: 'root', head: [0, 0.1, -0.12] },
  { name: 'spine1', parent: 'hips', head: [0, 0.108, -0.03] },
  { name: 'spine2', parent: 'spine1', head: [0, 0.11, 0.055] },
  { name: 'neck', parent: 'spine2', head: [0, 0.13, 0.115] },
  { name: 'head', parent: 'neck', head: [0, 0.165, 0.17] },
  ...side('ear', 'head', [0.031, 0.205, 0.188]),
  ...side('eye', 'head', [0.0215, 0.172, 0.236]),
  ...Array.from({ length: CAT_TAIL_BONES }, (_, i): CatBoneDef => ({ name: `tail${i}`, parent: i === 0 ? 'hips' : `tail${i - 1}`, head: tailJoint(i) })),
  ...side('shoulder', 'spine2', [0.04, 0.095, 0.07]),
  ...side('elbow', 'shoulder*', [0.045, 0.034, 0.045]),
  ...side('wrist', 'elbow*', [0.042, 0.018, 0.112]),
  ...side('thigh', 'hips', [0.048, 0.09, -0.115]),
  ...side('knee', 'thigh*', [0.058, 0.045, -0.07]),
  ...side('hock', 'knee*', [0.052, 0.022, -0.185]),
];

export const CAT_BONE_NAMES: readonly string[] = CAT_BONES.map((b) => b.name);
export const catBoneIndex = (name: string): number => {
  const i = CAT_BONE_NAMES.indexOf(name);
  if (i < 0) throw new Error(`no cat bone ${name}`);
  return i;
};
export const catBone = (name: string): CatBoneDef => CAT_BONES[catBoneIndex(name)] as CatBoneDef;

/**
 * P4-008: the standing bind (Shiro and the kitten). The same bones in the same order as the loaf rig (`CAT_BONES`), so a
 * `CatPose` and `catBoneIndex` work on both, but bound standing on four straight legs: a hunter that walks, runs and leaps
 * is posed by leg IK from a standing rest (`catGait.ts`), where the loaf bind folds the legs under the belly and only
 * small hind rotations stay clean (knowledge: the haunch stretches into a slab). Proportions by `StandRigParams`: `leg`
 * scales the leg joints' heights over the floor (the body comes down with them), `body` the torso length, `head` the
 * skull about its pivot (a kitten's big head), `tail` the tail's length (Shiro's bob is short). Cat space as the loaf.
 */
export interface StandRigParams {
  leg: number;
  body: number;
  head: number;
  /** Tail length nose to tip of the tail chain (m). A bobtail is about 0.08. */
  tailLength: number;
  /** Tail angle above the horizontal at bind (rad): the bob is carried up. */
  tailLift: number;
}

export interface CatRigDef {
  kind: 'loaf' | 'stand';
  bones: readonly CatBoneDef[];
  tail: { base: CatV3; tip: CatV3; rBase: number; rTip: number };
  /** The end of each leg chain (the toe tip on the floor at bind), not a bone. */
  toes: { LF: CatV3; RF: CatV3; LH: CatV3; RH: CatV3 };
  /** Skull pivot and the head scale the shape uses for the head primitives. */
  head: { pivot: CatV3; scale: number };
  params: StandRigParams | null;
}

/** Leg joint heights at leg 1 (m over the floor) and the body heights the legs carry. */
const STAND = {
  shoulder: [0.042, 0.205, 0.068] as CatV3,
  elbow: [0.047, 0.12, 0.034] as CatV3,
  wrist: [0.044, 0.032, 0.066] as CatV3,
  toeF: [0.044, 0.012, 0.108] as CatV3,
  thigh: [0.048, 0.205, -0.135] as CatV3,
  knee: [0.054, 0.126, -0.078] as CatV3,
  hock: [0.05, 0.078, -0.195] as CatV3,
  toeH: [0.048, 0.012, -0.16] as CatV3,
} as const;

export const SHIRO_RIG: StandRigParams = { leg: 0.9, body: 1.04, head: 1.13, tailLength: 0.085, tailLift: 0.55 };
export const KITTEN_RIG: StandRigParams = { leg: 0.74, body: 0.8, head: 1.5, tailLength: 0.07, tailLift: 0.75 };

/** The standing rig for these proportions. */
export function standRig(p: StandRigParams): CatRigDef {
  const dy = -(1 - p.leg) * STAND.shoulder[1];
  const bz = p.body;
  // Leg joints: heights scale with the leg, the leg hangs under its shoulder (hip) as at leg 1, which moves with the body.
  const legJoint = (j: CatV3, top: CatV3, topZ: number): CatV3 => [j[0], j[1] * p.leg, topZ + (j[2] - top[2])];
  const sz = STAND.shoulder[2] * bz;
  const hz = STAND.thigh[2] * bz;
  const head: CatV3 = [0, 0.3 + dy, 0.175 * bz];
  const hs = p.head;
  const onHead = (o: CatV3): CatV3 => [head[0] + o[0] * hs, head[1] + o[1] * hs, head[2] + o[2] * hs];
  const tailBase: CatV3 = [0, 0.24 + dy, -0.222 * bz];
  const tailTip: CatV3 = [0, tailBase[1] + Math.sin(p.tailLift) * p.tailLength, tailBase[2] - Math.cos(p.tailLift) * p.tailLength];
  const tj = (i: number): CatV3 => {
    const t = i / CAT_TAIL_BONES;
    return [0, tailBase[1] + (tailTip[1] - tailBase[1]) * t, tailBase[2] + (tailTip[2] - tailBase[2]) * t];
  };
  const L = (name: string, v: CatV3): CatBoneDef[] => {
    const parentOf: Record<string, string> = { shoulder: 'spine2', elbow: 'shoulder*', wrist: 'elbow*', thigh: 'hips', knee: 'thigh*', hock: 'knee*', ear: 'head', eye: 'head' };
    return side(name, parentOf[name] as string, v);
  };
  const bones: CatBoneDef[] = [
    { name: 'root', parent: null, head: [0, 0, 0] },
    { name: 'hips', parent: 'root', head: [0, 0.225 + dy, -0.14 * bz] },
    { name: 'spine1', parent: 'hips', head: [0, 0.232 + dy, -0.045 * bz] },
    { name: 'spine2', parent: 'spine1', head: [0, 0.238 + dy, 0.05 * bz] },
    { name: 'neck', parent: 'spine2', head: [0, 0.262 + dy, 0.12 * bz] },
    { name: 'head', parent: 'neck', head },
    ...L('ear', onHead([0.031, 0.04, 0.018])),
    ...L('eye', onHead([0.0215, 0.007, 0.066])),
    ...Array.from({ length: CAT_TAIL_BONES }, (_, i): CatBoneDef => ({ name: `tail${i}`, parent: i === 0 ? 'hips' : `tail${i - 1}`, head: tj(i) })),
    ...L('shoulder', [STAND.shoulder[0], STAND.shoulder[1] * p.leg, sz]),
    ...L('elbow', legJoint(STAND.elbow, STAND.shoulder, sz)),
    ...L('wrist', legJoint(STAND.wrist, STAND.shoulder, sz)),
    ...L('thigh', [STAND.thigh[0], STAND.thigh[1] * p.leg, hz]),
    ...L('knee', legJoint(STAND.knee, STAND.thigh, hz)),
    ...L('hock', legJoint(STAND.hock, STAND.thigh, hz)),
  ];
  // Same names, same order as the loaf rig (poses index by `catBoneIndex`).
  for (let i = 0; i < bones.length; i++) if ((bones[i] as CatBoneDef).name !== CAT_BONE_NAMES[i]) throw new Error(`stand rig bone ${i} is ${(bones[i] as CatBoneDef).name}`);
  const toeF = legJoint(STAND.toeF, STAND.shoulder, sz);
  const toeH = legJoint(STAND.toeH, STAND.thigh, hz);
  const mx = (v: CatV3): CatV3 => [-v[0], v[1], v[2]];
  return {
    kind: 'stand',
    bones,
    tail: { base: tailBase, tip: tailTip, rBase: 0.028 * Math.sqrt(hs), rTip: 0.024 * Math.sqrt(hs) },
    toes: { LF: toeF, RF: mx(toeF), LH: toeH, RH: mx(toeH) },
    head: { pivot: head, scale: hs },
    params: p,
  };
}

/** The loaf rig (the alley cat, P2-023) as a `CatRigDef`. */
export const LOAF_RIG: CatRigDef = {
  kind: 'loaf',
  bones: CAT_BONES,
  tail: { base: CAT_TAIL.base, tip: CAT_TAIL.tip, rBase: CAT_TAIL.rBase, rTip: CAT_TAIL.rTip },
  toes: { LF: [0.042, 0.014, 0.165], RF: [-0.042, 0.014, 0.165], LH: [0.05, 0.014, -0.085], RH: [-0.05, 0.014, -0.085] },
  head: { pivot: [0, 0.165, 0.17], scale: 1 },
  params: null,
};

/** A bone of a rig by name. */
export const rigBone = (rig: CatRigDef, name: string): CatBoneDef => rig.bones[catBoneIndex(name)] as CatBoneDef;
