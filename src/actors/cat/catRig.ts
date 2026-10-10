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
