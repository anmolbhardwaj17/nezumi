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

/**
 * P6-063 (GAME.md "Cat anatomy", Bones): the spine is four bones from the hips to the withers and the neck two before the
 * skull, as the rat's chain. The P2-023 joints stay where they were (spine1 the loin, spine3 the old spine2 at the
 * chest, neck1 the old neck) and a joint is added half way along each old segment (spine2, spine4 the withers, neck2), so
 * the bind shape is unchanged. The fore legs hang from the withers bone (spine4).
 */
export const CAT_SPINE = ['spine1', 'spine2', 'spine3', 'spine4'] as const;
export const CAT_NECK = ['neck1', 'neck2'] as const;
/** The spine and neck from the hips to the skull, in rig order. */
export const CAT_CHAIN = ['hips', ...CAT_SPINE, ...CAT_NECK, 'head'] as const;
/**
 * P6-063: how a rotation authored on the P2-023 chain (the loin bone, the chest bone, the one neck bone) spreads on the
 * new chain: an even share on each of its two bones, so the summed angles match (`spreadChain` in catPoses.ts).
 */
export const CAT_CHAIN_SHARE = {
  loin: [
    ['spine1', 0.5],
    ['spine2', 0.5],
  ],
  chest: [
    ['spine3', 0.5],
    ['spine4', 0.5],
  ],
  neck: [
    ['neck1', 0.85],
    ['neck2', 0.15],
  ],
} as const satisfies Record<string, ReadonlyArray<readonly [string, number]>>;
export type CatChainPart = keyof typeof CAT_CHAIN_SHARE;

const mid3 = (a: CatV3, b: CatV3): CatV3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** The spine and neck bones from the four P2-023 joints (the loin, the chest, the neck, the skull pivot). */
function chainBones(loin: CatV3, chest: CatV3, neck: CatV3, skull: CatV3): CatBoneDef[] {
  return [
    { name: 'spine1', parent: 'hips', head: loin },
    { name: 'spine2', parent: 'spine1', head: mid3(loin, chest) },
    { name: 'spine3', parent: 'spine2', head: chest },
    { name: 'spine4', parent: 'spine3', head: mid3(chest, neck) },
    { name: 'neck1', parent: 'spine4', head: neck },
    { name: 'neck2', parent: 'neck1', head: mid3(neck, skull) },
    { name: 'head', parent: 'neck2', head: skull },
  ];
}

export const CAT_BONES: readonly CatBoneDef[] = [
  { name: 'root', parent: null, head: [0, 0, 0] },
  { name: 'hips', parent: 'root', head: [0, 0.1, -0.12] },
  ...chainBones([0, 0.108, -0.03], [0, 0.11, 0.055], [0, 0.13, 0.115], [0, 0.165, 0.17]),
  ...side('ear', 'head', [0.031, 0.205, 0.188]),
  ...side('eye', 'head', [0.0215, 0.172, 0.236]),
  ...Array.from({ length: CAT_TAIL_BONES }, (_, i): CatBoneDef => ({ name: `tail${i}`, parent: i === 0 ? 'hips' : `tail${i - 1}`, head: tailJoint(i) })),
  ...side('shoulder', 'spine4', [0.04, 0.095, 0.07]),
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
  /** P4-054: body bulk (torso width and depth factor); default 1.1 for a kitten (leg under 0.9), else 1. */
  bulk?: number;
  /** P4-054: tail radius factor (Shiro's pom bob is fat, a long tail thinner). Default 1. */
  tailThick?: number;
  /** P4-054: tail tip radius over its base radius (default 0.86, the bob; a long tail tapers more). */
  tailTaper?: number;
  /**
   * P6-073: a bobtail's path, control points from the tail's base as (x left, up, back) in m (each cat's own kinks). The
   * tail's joints are spread along it by arc length (`CatRigDef.tail.joints`), so the short tail bends at real kinks.
   */
  tailPath?: readonly CatV3[];
  /** P4-054: leg thickness factor (a heavy tom's legs). Default 1. */
  legThick?: number;
  /** P4-054: the face: ear and eye placement and their shapes (`CatFaceRig`); the P4-008 face when absent. */
  face?: CatFaceRig;
  /**
   * P6-064: the trunk's depth (chest and belly, from the back line down) as a factor; default 1. The kitten's short legs
   * carry a shallower body so its chest still clears the elbows.
   */
  depth?: number;
  /**
   * P6-064: the neck: the skull pivot moved by `skull` (y, z at leg 1, m) from `STAND_BODY.skull`, and the neck's
   * thickness factor `thick` (default 1). The kitten's big head sits higher and further forward on a short neck.
   */
  neck?: { skull: readonly [number, number]; thick: number };
}

/** P6-064: how far a standing rig's body sits under its leg 1 heights (the legs shorten, the body comes down with them). */
export const standDrop = (p: StandRigParams): number => -(1 - p.leg) * 0.212;

/**
 * P4-054: where the ears and eyes sit on the skull (head space at head scale 1, offsets from the skull pivot) and how they
 * are shaped, so each cat's face matches its art: Shiro's big upright ears and calm forward eyes, the kitten's huge ears
 * and round eyes, the market tom's ears set out to the sides.
 */
export interface CatFaceRig {
  earAt: CatV3;
  /** Ear plate scale on top of the head scale, its roll out from upright, its turn outward and its lean back (rad). */
  ear: { scale: number; tilt: number; yaw: number; lean: number; /** P6-065: the plate's thickness factor (1 the old thin plate). */ thick?: number };
  eyeAt: CatV3;
  /** Eye turn outward, tilt up, almond slant (rad; P6-065: 0, the shader draws the almond's tilt), the eye lens's radii factors (x across, y up, z depth). */
  eye: { out: number; up: number; slant: number; r: CatV3 };
}

/** The P4-008 face (the tabby's ear and eye placement). */
export const CAT_FACE_BASE: CatFaceRig = {
  earAt: [0.031, 0.04, 0.018],
  ear: { scale: 1, tilt: 0.36, yaw: 0.32, lean: -0.12 },
  eyeAt: [0.0215, 0.007, 0.066],
  eye: { out: 0.36, up: 0.06, slant: 0, r: [1.1, 1.05, 0.3] },
};

export interface CatRigDef {
  kind: 'loaf' | 'stand';
  bones: readonly CatBoneDef[];
  /** P6-073: `joints` (0..CAT_TAIL_BONES, the base to the tip) when the tail is a kinked bob (`StandRigParams.tailPath`); a straight line otherwise. */
  tail: { base: CatV3; tip: CatV3; rBase: number; rTip: number; joints?: readonly CatV3[] };
  /** The end of each leg chain (the toe tip on the floor at bind), not a bone. */
  toes: { LF: CatV3; RF: CatV3; LH: CatV3; RH: CatV3 };
  /** Skull pivot and the head scale the shape uses for the head primitives; P4-054 the face (ears and eyes). */
  head: { pivot: CatV3; scale: number; face: CatFaceRig };
  params: StandRigParams | null;
}

/**
 * Leg joint positions at leg 1 (m over the floor). P6-064 (GAME.md "Cat anatomy", Legs): the elbow sits up at the bottom
 * of a deep chest (never hanging under it), the forearm long and near upright down to a raised wrist over a short compact
 * paw; the hind leg stands folded like a cat's: the femur down and forward to a high stifle, the tibia steeply down and
 * back to the hock, the hock clearly angled (about 118 degrees at bind) over a near upright metatarsus. Segment lengths
 * keep the reach the gallop needs (zero slip planted paws at 3.2 m/s).
 */
// P6-077 round 3: the fore leg stands under the shoulder (elbow near under it, forearm near upright): the side photos.
const STAND = {
  shoulder: [0.042, 0.24, 0.07] as CatV3,
  elbow: [0.047, 0.156, 0.026] as CatV3,
  wrist: [0.044, 0.04, 0.056] as CatV3,
  toeF: [0.044, 0.012, 0.097] as CatV3,
  thigh: [0.048, 0.212, -0.162] as CatV3,
  knee: [0.056, 0.166, -0.1] as CatV3,
  hock: [0.05, 0.075, -0.186] as CatV3,
  toeH: [0.048, 0.012, -0.168] as CatV3,
} as const;

/**
 * P6-064, rebuilt P6-077 round 3 from side photos of real cats (GAME.md "Cat anatomy", Neck and Head carriage): the standing
 * body's chain at leg 1 (y over the floor, z at body 1). The spine runs level from the hips to the withers; the neck is short
 * and thick and reaches forward at about 15 degrees, the head carried forward of the chest, not far over the back line.
 */
export const STAND_BODY = {
  hips: [0.228, -0.14] as const,
  loin: [0.236, -0.055] as const,
  chest: [0.238, 0.028] as const,
  neck: [0.268, 0.1] as const,
  skull: [0.328, 0.172] as const,
} as const;

/** P4-054 faces from the art: Shiro's big upright ears and calm forward eyes (portrait_shiro, the M23 key art). */
export const SHIRO_FACE: CatFaceRig = {
  earAt: [0.031, 0.044, 0.02],
  ear: { scale: 1.16, tilt: 0.28, yaw: 0.62, lean: -0.04, thick: 1.5 },
  eyeAt: [0.0255, 0.009, 0.0645],
  eye: { out: 0.3, up: 0.04, slant: 0, r: [0.94, 0.64, 0.3] },
};
/** The kitten's huge ears and big round eyes (portrait_kit_shiro). */
export const KITTEN_FACE: CatFaceRig = {
  earAt: [0.029, 0.041, 0.02],
  ear: { scale: 1.3, tilt: 0.34, yaw: 0.55, lean: 0, thick: 1.4 },
  eyeAt: [0.0245, 0.003, 0.0645],
  // P4-054 (attempt 2): a flat lens turned out with the face (the iris drawn toward the nose, `irisIn`), so the eyes sit
  // in the head instead of bulging out at the sides.
  eye: { out: 0.26, up: 0.1, slant: 0, r: [1.02, 1.06, 0.32] },
};
/** The market tom: ears set out to the sides, heavy lidded eyes (portrait_market_cat). */
export const MARKET_FACE: CatFaceRig = {
  earAt: [0.033, 0.04, 0.018],
  ear: { scale: 1.1, tilt: 0.44, yaw: 0.62, lean: -0.06, thick: 1.6 },
  eyeAt: [0.0245, 0.009, 0.066],
  eye: { out: 0.28, up: 0.03, slant: 0, r: [1.1, 0.78, 0.3] },
};

/**
 * P6-073: Shiro's bobtail (keyart_m23_shiro_fox, keyart_m49_shiro_leaves): out of the croup, a short root carried a little
 * up, short and centred (P6-077: a soft bob just above the rump, under the shoulder line from behind). Control points from the tail's base as (x left, up, back) in m.
 */
export const SHIRO_TAIL_PATH: readonly CatV3[] = [
  [0, 0, 0],
  [0.004, 0.009, 0.024],
  [-0.002, 0.014, 0.04],
  [0.002, 0.021, 0.05],
];
/**
 * P6-077 round 3 (side photos): a full tail continues the spine line off the croup and curves softly: down a little and out,
 * then the tip lifting. Not a straight stick. Control points as above.
 */
export const MARKET_TAIL_PATH: readonly CatV3[] = [
  [0, 0, 0],
  [0.002, -0.014, 0.055],
  [-0.003, -0.05, 0.125],
  [0.003, -0.078, 0.195],
  [0.007, -0.07, 0.26],
];
/** P6-073: the kitten's small version of it. */
export const KITTEN_TAIL_PATH: readonly CatV3[] = [
  [0, 0, 0],
  [0.003, 0.008, 0.021],
  [-0.002, 0.012, 0.034],
  [0.002, 0.018, 0.043],
];

export const SHIRO_RIG: StandRigParams = { leg: 0.94, body: 1.06, head: 1.14, tailLength: 0.085, tailLift: 0.55, bulk: 1.05, tailThick: 1.15, legThick: 1.22, face: SHIRO_FACE, neck: { skull: [0.002, 0.012], thick: 1.15 }, tailPath: SHIRO_TAIL_PATH };
export const KITTEN_RIG: StandRigParams = { leg: 0.74, body: 0.8, head: 1.5, tailLength: 0.07, tailLift: 0.75, face: KITTEN_FACE, depth: 0.9, neck: { skull: [0.004, 0.024], thick: 0.86 }, tailPath: KITTEN_TAIL_PATH };
/** P4-054: the market cat, a heavy orange tom with a full tail carried low. */
export const MARKET_RIG: StandRigParams = { leg: 0.9, body: 1.06, head: 1.16, tailLength: 0.26, tailLift: -0.28, bulk: 1.24, tailThick: 0.68, tailTaper: 0.62, legThick: 1.18, face: MARKET_FACE, neck: { skull: [0, 0.014], thick: 1.08 }, tailPath: MARKET_TAIL_PATH };

/** P6-073: `CAT_TAIL_BONES + 1` joints spread by arc length along a control path (offsets from `base` as (x, up, back)). */
export function pathJoints(base: CatV3, path: readonly CatV3[]): CatV3[] {
  const pts = path.map((c): CatV3 => [base[0] + c[0], base[1] + c[1], base[2] - c[2]]);
  const seg: number[] = [];
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as CatV3;
    const b = pts[i + 1] as CatV3;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    seg.push(l);
    total += l;
  }
  const out: CatV3[] = [];
  for (let i = 0; i <= CAT_TAIL_BONES; i++) {
    let d = (i / CAT_TAIL_BONES) * total;
    let k = 0;
    while (k < seg.length - 1 && d > (seg[k] as number)) d -= seg[k++] as number;
    const a = pts[k] as CatV3;
    const b = pts[k + 1] as CatV3;
    const t = d / (seg[k] as number);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  }
  return out;
}

/** The standing rig for these proportions. */
export function standRig(p: StandRigParams): CatRigDef {
  const dy = standDrop(p);
  const bz = p.body;
  // Leg joints: heights scale with the leg, the leg hangs under its shoulder (hip) as at leg 1, which moves with the body.
  const legJoint = (j: CatV3, top: CatV3, topZ: number): CatV3 => [j[0], j[1] * p.leg, topZ + (j[2] - top[2])];
  const sz = STAND.shoulder[2] * bz;
  const hz = STAND.thigh[2] * bz;
  const B = STAND_BODY;
  const nk = p.neck ?? { skull: [0, 0] as const, thick: 1 };
  const head: CatV3 = [0, B.skull[0] + nk.skull[0] + dy, B.skull[1] * bz + nk.skull[1]];
  const hs = p.head;
  const face = p.face ?? CAT_FACE_BASE;
  const onHead = (o: CatV3): CatV3 => [head[0] + o[0] * hs, head[1] + o[1] * hs, head[2] + o[2] * hs];
  // P6-073: a bob grows from the croup on the spine line (higher than a long tail's root), along its kinked path.
  const tailBase: CatV3 = p.tailPath ? [0, 0.262 + dy, -0.234 * bz] : [0, 0.246 + dy, -0.222 * bz];
  const tailJoints = p.tailPath ? pathJoints(tailBase, p.tailPath) : null;
  const tailTip: CatV3 = tailJoints ? (tailJoints[CAT_TAIL_BONES] as CatV3) : [0, tailBase[1] + Math.sin(p.tailLift) * p.tailLength, tailBase[2] - Math.cos(p.tailLift) * p.tailLength];
  const tj = (i: number): CatV3 => {
    if (tailJoints) return tailJoints[i] as CatV3;
    const t = i / CAT_TAIL_BONES;
    return [0, tailBase[1] + (tailTip[1] - tailBase[1]) * t, tailBase[2] + (tailTip[2] - tailBase[2]) * t];
  };
  const L = (name: string, v: CatV3): CatBoneDef[] => {
    const parentOf: Record<string, string> = { shoulder: 'spine4', elbow: 'shoulder*', wrist: 'elbow*', thigh: 'hips', knee: 'thigh*', hock: 'knee*', ear: 'head', eye: 'head' };
    return side(name, parentOf[name] as string, v);
  };
  const bones: CatBoneDef[] = [
    { name: 'root', parent: null, head: [0, 0, 0] },
    { name: 'hips', parent: 'root', head: [0, B.hips[0] + dy, B.hips[1] * bz] },
    ...chainBones([0, B.loin[0] + dy, B.loin[1] * bz], [0, B.chest[0] + dy, B.chest[1] * bz], [0, B.neck[0] + dy, B.neck[1] * bz], head),
    ...L('ear', onHead(face.earAt)),
    ...L('eye', onHead(face.eyeAt)),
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
    tail: { base: tailBase, tip: tailTip, rBase: 0.028 * Math.sqrt(hs) * (p.tailThick ?? 1), rTip: 0.028 * (p.tailTaper ?? 0.024 / 0.028) * Math.sqrt(hs) * (p.tailThick ?? 1), ...(tailJoints ? { joints: tailJoints } : {}) },
    toes: { LF: toeF, RF: mx(toeF), LH: toeH, RH: mx(toeH) },
    head: { pivot: head, scale: hs, face },
    params: p,
  };
}

/** The loaf rig (the alley cat, P2-023) as a `CatRigDef`. */
export const LOAF_RIG: CatRigDef = {
  kind: 'loaf',
  bones: CAT_BONES,
  tail: { base: CAT_TAIL.base, tip: CAT_TAIL.tip, rBase: CAT_TAIL.rBase, rTip: CAT_TAIL.rTip },
  toes: { LF: [0.042, 0.014, 0.165], RF: [-0.042, 0.014, 0.165], LH: [0.05, 0.014, -0.085], RH: [-0.05, 0.014, -0.085] },
  head: { pivot: [0, 0.165, 0.17], scale: 1, face: CAT_FACE_BASE },
  params: null,
};

/** A bone of a rig by name. */
export const rigBone = (rig: CatRigDef, name: string): CatBoneDef => rig.bones[catBoneIndex(name)] as CatBoneDef;
