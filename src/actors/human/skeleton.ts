import { BODY } from './params';

export const BONE_NAMES = [
  'root', 'hips', 'pelvis', 'spine', 'chest', 'head',
  'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
  'coatFL', 'coatFR', 'coatBL', 'coatBR',
  'coatFL2', 'coatFR2', 'coatBL2', 'coatBR2',
  'towel',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

export const boneIndex = (n: BoneName): number => BONE_NAMES.indexOf(n);

type V = [number, number, number];

/**
 * P2-181: a long coat panel bends once, at this height (rest, model space): the upper flap follows the thigh or the seat,
 * the lower one (`coatFL2` ...) hangs from it under gravity, so a crouch drapes instead of opening a rigid tent.
 */
export const COAT_KNEE_Y = BODY.hipY - 0.34;

/**
 * P2B-031: the night cook's hand towel, tucked in at his left hip. It has a bone of its own (a child of the apron flap, so it
 * swings with it as before) that the idle layer can put in his left hand to wipe a counter (`HumanModel.setTowel`).
 */
export const TOWEL_REST: V = [0.17, 0.92, 0.12];

const sx = BODY.shoulderX;
const hx = BODY.hipHalf;

/** Rest (bind) pose position of each bone in model space (canonical 1.70 m body, legs and arms straight down). */
export const REST: Record<BoneName, V> = {
  root: [0, 0, 0],
  hips: [0, BODY.hipY, 0],
  pelvis: [0, BODY.hipY, 0],
  spine: [0, BODY.spineY, 0],
  chest: [0, BODY.chestY, 0],
  head: [0, BODY.neckY, 0],
  armL: [sx, BODY.shoulderY, 0],
  foreL: [sx, BODY.shoulderY - BODY.upperArm, 0],
  handL: [sx, BODY.shoulderY - BODY.upperArm - BODY.foreArm, 0],
  armR: [-sx, BODY.shoulderY, 0],
  foreR: [-sx, BODY.shoulderY - BODY.upperArm, 0],
  handR: [-sx, BODY.shoulderY - BODY.upperArm - BODY.foreArm, 0],
  thighL: [hx, BODY.hipY, 0],
  shinL: [hx, BODY.hipY - BODY.thigh, 0],
  footL: [hx, BODY.ankleY, 0],
  thighR: [-hx, BODY.hipY, 0],
  shinR: [-hx, BODY.hipY - BODY.thigh, 0],
  footR: [-hx, BODY.ankleY, 0],
  coatFL: [0, BODY.hipY, 0],
  coatFR: [0, BODY.hipY, 0],
  coatBL: [0, BODY.hipY, 0],
  coatBR: [0, BODY.hipY, 0],
  coatFL2: [0, COAT_KNEE_Y, 0],
  coatFR2: [0, COAT_KNEE_Y, 0],
  coatBL2: [0, COAT_KNEE_Y, 0],
  coatBR2: [0, COAT_KNEE_Y, 0],
  towel: TOWEL_REST,
};

export const PARENT: Record<BoneName, BoneName | null> = {
  root: null, hips: 'root', pelvis: 'hips', spine: 'pelvis', chest: 'spine', head: 'chest',
  armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR', handR: 'foreR',
  thighL: 'hips', shinL: 'thighL', footL: 'shinL', thighR: 'hips', shinR: 'thighR', footR: 'shinR',
  coatFL: 'pelvis', coatFR: 'pelvis', coatBL: 'pelvis', coatBR: 'pelvis',
  coatFL2: 'coatFL', coatFR2: 'coatFR', coatBL2: 'coatBL', coatBR2: 'coatBR',
  towel: 'coatFL',
};

/** How a part is attached to the skeleton. A chain blends neighbouring bones by height around each joint. */
export type Bind = { bone: BoneName } | { chain: readonly BoneName[]; ys: readonly number[]; blends: readonly number[] };

export const bone = (b: BoneName): Bind => ({ bone: b });

const smooth01 = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Bone indices and weights (up to 4) for a vertex height. */
export function weightsAt(y: number, bind: Bind, outI: number[], outW: number[]): void {
  outI.length = 0;
  outW.length = 0;
  if ('bone' in bind) {
    outI.push(boneIndex(bind.bone));
    outW.push(1);
    return;
  }
  let remain = 1;
  const n = bind.chain.length;
  for (let i = 0; i < n - 1; i++) {
    const b = bind.blends[i] ?? 0.03;
    const s = smooth01((y - ((bind.ys[i] ?? 0) - b)) / (2 * b));
    const w = remain * s;
    if (w > 1e-4) {
      outI.push(boneIndex(bind.chain[i] as BoneName));
      outW.push(w);
    }
    remain -= w;
  }
  if (remain > 1e-4 || outI.length === 0) {
    outI.push(boneIndex(bind.chain[n - 1] as BoneName));
    outW.push(Math.max(remain, 1e-4));
  }
}

export const legChain = (side: 'L' | 'R'): Bind => ({
  chain: ['pelvis', `thigh${side}`, `shin${side}`, `foot${side}`] as BoneName[],
  ys: [BODY.hipY, BODY.hipY - BODY.thigh, BODY.ankleY + 0.02],
  blends: [0.06, 0.055, 0.025],
});

export const armChain = (side: 'L' | 'R'): Bind => ({
  chain: ['chest', `arm${side}`, `fore${side}`, `hand${side}`] as BoneName[],
  ys: [BODY.shoulderY + 0.01, BODY.shoulderY - BODY.upperArm, BODY.shoulderY - BODY.upperArm - BODY.foreArm + 0.01],
  blends: [0.035, 0.05, 0.02],
});

/**
 * A chain lists its bones from the top down (`ys` descending), like the leg and arm chains: a vertex above `ys[0]` follows
 * `chain[0]`. P4-044: the torso and neck chains were listed bottom up from P2-010 on, so the upper torso followed the pelvis and
 * the lower torso the chest (the chest bone moved the arms and the head but not the skin of the chest): any forward lean left the
 * upper back standing behind the head as a hump.
 */
export const torsoChain: Bind = { chain: ['chest', 'spine', 'pelvis'], ys: [BODY.chestY, BODY.spineY], blends: [0.06, 0.06] };
export const neckChain: Bind = { chain: ['head', 'chest'], ys: [BODY.neckY], blends: [0.05] };

/** Coat or apron panel: follows the chest above the waist, the pelvis at the belt, and swings with its flap bone below. */
export const flapChain = (flap: BoneName, fromChest = false): Bind =>
  fromChest
    ? { chain: ['chest', 'pelvis', flap], ys: [BODY.chestY, BODY.hipY + 0.08], blends: [0.06, 0.08] }
    : { chain: ['pelvis', flap], ys: [BODY.hipY + 0.03], blends: [0.06] };

/** P2-181: a long coat panel in two pieces: chest, pelvis, the upper flap to `COAT_KNEE_Y`, then the hanging lower flap. */
export const longFlapChain = (flap: 'coatFL' | 'coatFR' | 'coatBL' | 'coatBR'): Bind => ({
  chain: ['chest', 'pelvis', flap, `${flap}2` as BoneName],
  ys: [BODY.chestY, BODY.hipY + 0.08, COAT_KNEE_Y],
  blends: [0.06, 0.08, 0.07],
});
