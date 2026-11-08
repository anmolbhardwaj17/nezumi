import * as THREE from 'three';
import { ellipsoid, polygonize, roundCone, smax, smin, type Sdf, type V3 } from '../rat/sdf';
import { CAT_BONE_NAMES, CAT_NECK, CAT_SPINE, CAT_TAIL_BONES, catBoneIndex, LOAF_RIG, rigBone, standDrop, type CatRigDef, type CatV3 } from './catRig';
import { BoneTree, relaxStretch, smoothSkin, uniqueEdges, type Bend } from '../rat/skinning';
import { catLook, type CatLook, type CatLookDef } from './catLook';

/**
 * The alley cat's body (P2-023): the same signed distance field approach as the rat (`rat/sdf.ts`). A smooth union of
 * ellipsoids and round cones in the bind pose (the loaf crouch), meshed once with surface nets (normals from the field
 * gradient, so nothing is faceted), skinned by the primitive each vertex lies on (chains split by where the vertex sits
 * along them, neighbours blended by distance). Ears are thin cupped plates meshed on their own finer grid; the eyes are
 * almond ellipsoids with the iris and slit pupil drawn in the eye shader (`eyeLocal`). Pure: no GPU, cached per page.
 *
 * Draw calls: one skinned mesh with two groups (fur, eyes) plus the whiskers (one line mesh) = 3. Under 30k triangles.
 *
 * P4-008: `catShape(look)`. The tabby keeps exactly its P2-023 body (same primitives, same arrays). Shiro and the kitten
 * are built on the standing rig (`standRig`): the same head (moved to the standing skull pivot and scaled), a standing
 * torso, four straight legs, a bobbed tail, plain white fur (no tabby mask), one notched ear, and a collar band with a
 * bell (Shiro: red leather, a brass bell stuffed with paper; the kitten: a red string and a bell) meshed into the fur
 * group with a per vertex `surf` code (0 fur, 1 leather or string, 2 brass, 3 paper) the fur shader reads for its
 * roughness and metalness. Still one skinned mesh, 3 draw calls; under `CAT_TRIANGLE_BUDGET_STAND`.
 */

/** Cell size of the body grid (m). 5 mm keeps a 45 cm cat near 20k triangles with smooth gradient normals. */
export const CAT_CELL = 0.006;
/** Ears are 4 mm plates: their own grid. */
export const EAR_CELL = 0.0028;
export const CAT_TRIANGLE_BUDGET = 30000;
/** P4-008: the standing cats (Shiro, the kitten): at most 40k triangles (the brief's budget). */
export const CAT_TRIANGLE_BUDGET_STAND = 40000;
/** Surface codes of the fur group (`CatShape.surf`). */
export const CAT_SURF = { fur: 0, leather: 1, brass: 2, paper: 3 } as const;

type Group = 'torso' | 'head' | 'tail' | 'legF' | 'legH' | 'ear';

interface Prim {
  /** P6-065: a smooth subtraction from what came before (the eye sockets), never a surface of its own. */
  carve?: boolean;
  f: Sdf;
  /** Smooth union radius with what came before. */
  k: number;
  group: Group;
  /** Single bone, or a chain the vertex is split along, or (P4-008) fixed shares of a few bones. */
  bone?: string;
  shares?: Array<[string, number]>;
  chain?: Chain;
  /** Colour region for this primitive. */
  tone?: 'muzzle' | 'nose' | 'chin' | 'paw';
}

const mirror = (v: CatV3): V3 => [-v[0], v[1], v[2]];

/** P6-064: the neck's base at leg 1 (y over the floor, z at body 1): ahead of the shoulder blades, over the keel. */
const NECK_BASE = [0.256, 0.104] as const;

/** P6-064: an ellipsoid whose local z axis is tipped up by `tilt` (rad) in the side plane (a neck, a sloped muscle). */
function ellipsoidTilt(c: V3, r: V3, tilt: number): Sdf {
  const e = ellipsoid([0, 0, 0], r);
  const cs = Math.cos(tilt);
  const sn = Math.sin(tilt);
  return (x, y, z) => {
    const py = y - c[1];
    const pz = z - c[2];
    return e(x - c[0], cs * py - sn * pz, sn * py + cs * pz);
  };
}

/** P6-063: `wide` blends each bone over one and a half segments either side (the torso: a smooth bend along the back). */
type Chain = { joints: CatV3[]; bones: string[]; wide?: boolean };

/**
 * Torso chain: rump end, hips, spine1 to spine4, neck1, neck2, skull pivot (the segment between two joints belongs to the
 * first's bone). P6-063: the chain grew from hips, spine1, spine2, neck.
 */
function torsoChain(rig: CatRigDef): Chain {
  const b = (n: string): CatV3 => rigBone(rig, n).head;
  const hips = b('hips');
  const rump: CatV3 = rig.kind === 'loaf' ? [0, 0.1, -0.215] : [0, hips[1], hips[2] - 0.095];
  const chain = ['spine1', 'spine2', 'spine3', 'spine4', 'neck1', 'neck2'];
  return { joints: [rump, hips, ...chain.map(b), b('head')], bones: ['hips', 'hips', ...chain], wide: true };
}
const TORSO_CHAIN = torsoChain(LOAF_RIG);

/** Tail joint i of a rig (straight from the base to the tip at bind). */
function rigTailJoint(rig: CatRigDef, i: number): CatV3 {
  if (rig.tail.joints) return rig.tail.joints[i] as CatV3;
  const t = i / CAT_TAIL_BONES;
  const a = rig.tail.base;
  const c = rig.tail.tip;
  return [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
}

function tailChain(rig: CatRigDef = LOAF_RIG): Chain {
  const joints: CatV3[] = [];
  const bones: string[] = [];
  for (let i = 0; i <= CAT_TAIL_BONES; i++) joints.push(rigTailJoint(rig, i));
  for (let i = 0; i < CAT_TAIL_BONES; i++) bones.push(`tail${i}`);
  return { joints, bones };
}

function legChains(s: 1 | -1, rig: CatRigDef = LOAF_RIG): { front: Chain; hind: Chain } {
  const L = s > 0 ? 'L' : 'R';
  const b = (n: string): CatV3 => rigBone(rig, `${n}${L}`).head;
  return {
    front: { joints: [b('shoulder'), b('elbow'), b('wrist'), s > 0 ? rig.toes.LF : rig.toes.RF], bones: [`shoulder${L}`, `elbow${L}`, `wrist${L}`] },
    hind: { joints: [b('thigh'), b('knee'), b('hock'), s > 0 ? rig.toes.LH : rig.toes.RH], bones: [`thigh${L}`, `knee${L}`, `hock${L}`] },
  };
}

/** The body primitives at bind (the loaf crouch), in the order they are smooth-unioned. */
export function catPrims(): Prim[] {
  const P: Prim[] = [];
  const torso = (c: V3, r: V3, k: number): void => void P.push({ f: ellipsoid(c, r), k, group: 'torso', chain: TORSO_CHAIN });
  // A heavy, rounded body: rump, belly, chest, and the neck ruff that carries the head.
  torso([0, 0.094, -0.128], [0.074, 0.07, 0.085], 0.04);
  torso([0, 0.092, -0.035], [0.071, 0.068, 0.1], 0.05);
  torso([0, 0.1, 0.055], [0.062, 0.072, 0.075], 0.05);
  torso([0, 0.128, 0.118], [0.045, 0.054, 0.05], 0.04);
  // Head: a round skull, full cheeks (the cat's wide face), a short muzzle with two whisker pads, a small chin and the nose.
  const head = (c: V3, r: V3, k: number, tone?: Prim['tone']): void => void P.push({ f: ellipsoid(c, r), k, group: 'head', bone: 'head', ...(tone ? { tone } : {}) });
  head([0, 0.177, 0.197], [0.054, 0.049, 0.05], 0.03);
  for (const s of [1, -1]) head([0.029 * s, 0.158, 0.212], [0.036, 0.031, 0.035], 0.025);
  head([0, 0.153, 0.241], [0.022, 0.017, 0.017], 0.012, 'muzzle');
  for (const s of [1, -1]) head([0.0115 * s, 0.1505, 0.2475], [0.0135, 0.0115, 0.0115], 0.008, 'muzzle');
  head([0, 0.1375, 0.234], [0.0145, 0.0095, 0.0135], 0.01, 'chin');
  head([0, 0.1615, 0.2585], [0.0075, 0.0055, 0.0055], 0.006, 'nose');
  // Legs: front upper arm, forearm and a round paw; hind haunch (the big thigh), shin and the long foot along the floor.
  for (const s of [1, -1] as const) {
    const ch = legChains(s);
    const m = (v: V3): V3 => (s > 0 ? v : mirror(v));
    P.push({ f: roundCone(m([0.04, 0.088, 0.07]), m([0.045, 0.034, 0.046]), 0.026, 0.019), k: 0.025, group: 'legF', chain: ch.front });
    P.push({ f: roundCone(m([0.045, 0.03, 0.046]), m([0.042, 0.018, 0.112]), 0.018, 0.016), k: 0.012, group: 'legF', chain: ch.front });
    P.push({ f: ellipsoid(m([0.042, 0.017, 0.136]), [0.019, 0.0145, 0.026]), k: 0.01, group: 'legF', chain: ch.front, tone: 'paw' });
    P.push({ f: ellipsoid(m([0.05, 0.067, -0.122]), [0.043, 0.056, 0.07]), k: 0.035, group: 'legH', chain: ch.hind });
    P.push({ f: roundCone(m([0.058, 0.045, -0.07]), m([0.052, 0.022, -0.18]), 0.017, 0.016), k: 0.015, group: 'legH', chain: ch.hind });
    P.push({ f: roundCone(m([0.052, 0.02, -0.182]), m([0.05, 0.016, -0.1]), 0.017, 0.016), k: 0.012, group: 'legH', chain: ch.hind });
    P.push({ f: ellipsoid(m([0.05, 0.016, -0.093]), [0.019, 0.0145, 0.024]), k: 0.01, group: 'legH', chain: ch.hind, tone: 'paw' });
  }
  // Tail: one tapered tube along its chain, fluffy at the root.
  const tc = tailChain();
  const T = LOAF_RIG.tail;
  for (let i = 0; i < CAT_TAIL_BONES; i++) {
    const a = rigTailJoint(LOAF_RIG, i);
    const b = rigTailJoint(LOAF_RIG, i + 1);
    const ra = T.rBase + (T.rTip - T.rBase) * (i / CAT_TAIL_BONES);
    const rb = T.rBase + (T.rTip - T.rBase) * ((i + 1) / CAT_TAIL_BONES);
    P.push({ f: roundCone(a, b, ra, rb), k: i === 0 ? 0.03 : 0.004, group: 'tail', chain: tc });
  }
  return P;
}

/** The loaf rig's head pivot: the head primitives above are authored round it. */
const LOAF_HEAD = LOAF_RIG.head.pivot;

/**
 * P4-008: the standing cat's primitives (Shiro, the kitten), in the order they are smooth-unioned. The head is the
 * tabby's head, moved to the standing skull pivot and scaled by the rig's head scale; the torso stands on four straight
 * legs; the tail is a short fluffy bob. `fluff` grows every primitive a little (the kitten's fluffball outline).
 */
export function standPrims(rig: CatRigDef, fluff = 0, look?: CatLookDef): Prim[] {
  const P: Prim[] = [];
  const p = rig.params;
  if (!p) throw new Error('standPrims needs a standing rig');
  const b = (n: string): CatV3 => rigBone(rig, n).head;
  const tch = torsoChain(rig);
  // P6-064: authored at leg 1 (heights over the floor) and body 1 (z), carried down by the legs (`standDrop`).
  const dy = standDrop(p);
  const bz = p.body;
  // Bulk widens the body; it deepens it a little (a heavy tom is broad, not a barrel on short legs). The kitten is round.
  const fat = p.bulk ?? (p.leg < 0.9 ? 1.1 : 1);
  const fy = 1 + (fat - 1) * 0.2;
  const deep = p.depth ?? 1;
  // The back line (top of the trunk) at leg 1; a part's depth hangs from it, scaled by `depth`.
  const BACK = 0.305;
  const trunk = (top: number, bottom: number, z: number, rx: number, rz: number, k: number): void => {
    const ry = ((top - bottom) / 2) * deep * fy;
    const cy = BACK - (BACK - top) * deep - ((top - bottom) / 2) * deep + dy;
    P.push({ f: ellipsoid([0, cy, z * bz], [rx * fat + fluff, ry + fluff, rz * bz + fluff]), k, group: 'torso', chain: tch });
  };
  // P6-064 (GAME.md "Cat anatomy", Trunk): the rump and croup over the hip joints, a tucked loin (its belly well over the
  // chest's lowest point), a deep rib cage down to the elbows with a keel at the front, slung between the shoulders and
  // the hips.
  trunk(0.306, 0.168, -0.162, 0.064, 0.08, 0.04);
  trunk(0.296, 0.194, -0.074, 0.056, 0.088, 0.045);
  trunk(0.298, 0.155, 0.02, 0.06, 0.074, 0.045);
  trunk(0.236, 0.157, 0.066, 0.04, 0.042, 0.03);
  // The shoulder blades: a ridge each side of the withers, standing a few mm over the back line between them (the
  // M49 walk away), from the shoulder joint up and back. Mostly on the withers, a quarter on the shoulder bone, so the
  // gait can lift them with the fore legs.
  for (const s of [1, -1] as const) {
    const L = s > 0 ? 'L' : 'R';
    const lo: V3 = [0.031 * s * fat, 0.232 + dy, 0.09 * bz];
    const hi: V3 = [0.024 * s * fat, (fluff > 0 ? 0.306 : 0.313) + dy, 0.046 * bz];
    const c: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    const len = Math.hypot(hi[1] - lo[1], hi[2] - lo[2]);
    // A plate: thin across, long down the slope; its top edge a ridge along the back, not a knob. Blended wide on a sleek coat
    // (a sharp hump behind the collar otherwise); the kitten's fluff already rounds it.
    P.push({ f: ellipsoidTilt(c, [0.013 * fat + fluff, 0.024 + fluff, len / 2 + 0.008], Math.atan2(hi[1] - lo[1], hi[2] - lo[2])), k: fluff > 0 ? 0.018 : 0.026, group: 'torso', shares: [['spine4', 0.75], [`shoulder${L}`, 0.25]] });
  }
  // P6-064 (Neck): a real neck from its base at the front of the shoulders (ahead of the blades, so the withers stay the
  // top of the back) up into the back of the skull: thick at the base, narrower behind the jaw than the head is high in
  // the side view (ellipsoids along the neck, wider across than deep). Shiro and the market cat wear a ruff on its front.
  const hp = rig.head.pivot;
  const hs = rig.head.scale;
  {
    const NK = p.neck ?? { skull: [0, 0] as const, thick: 1 };
    const base: V3 = [0, NECK_BASE[0] + dy, NECK_BASE[1] * bz];
    const top: V3 = [0, hp[1] - 0.016 * hs, hp[2] - 0.002 * hs];
    const ay = top[1] - base[1];
    const az = top[2] - base[2];
    const len = Math.hypot(ay, az);
    const tilt = Math.atan2(ay, az);
    const at = (t: number, o = 0): V3 => [0, base[1] + ay * t + Math.cos(tilt) * o, base[2] + az * t - Math.sin(tilt) * o];
    const th = NK.thick;
    P.push({ f: ellipsoidTilt(at(0.3), [0.045 * th * fat + fluff, 0.041 * th + fluff, len * 0.42], tilt), k: 0.03, group: 'torso', chain: tch });
    P.push({ f: ellipsoidTilt(at(0.74), [0.037 * th * fat + fluff, 0.032 * th + fluff, len * 0.3], tilt), k: 0.024, group: 'torso', chain: tch });
    const bib = look?.bib ?? 0;
    if (bib > 0) P.push({ f: ellipsoidTilt(at(0.28, -0.03 * th), [0.046 * bib * fat + fluff, 0.026 * bib + fluff, len * 0.34], tilt), k: 0.022, group: 'torso', chain: tch });
    // P6-065: soft fur volume over the chest and shoulders (the art's full white chest), so the trunk reads soft, not dog-like.
    if (bib > 0) {
      for (const s of [1, -1]) P.push({ f: ellipsoid([0.032 * s * fat, 0.214 + dy, 0.082 * bz], [0.036 * fat, 0.052, 0.05]), k: 0.03, group: 'torso', chain: tch });
    }
  }
  // Head: the tabby's head primitives about the loaf pivot, carried to this rig's pivot and scale.
  const H = (v: V3): V3 => [hp[0] + (v[0] - LOAF_HEAD[0]) * hs, hp[1] + (v[1] - LOAF_HEAD[1]) * hs, hp[2] + (v[2] - LOAF_HEAD[2]) * hs];
  const head = (c: V3, r: V3, k: number, tone?: Prim['tone']): void =>
    void P.push({ f: ellipsoid(H(c), [r[0] * hs + fluff * 0.6, r[1] * hs + fluff * 0.6, r[2] * hs + fluff * 0.6]), k: k * hs, group: 'head', bone: 'head', ...(tone ? { tone } : {}) });
  // P4-054: each cat's head from its art (`CatLookDef.head`): the cranium, cheeks set out and full, low jowls beside the
  // muzzle, a brow ridge over the eyes, a broader muzzle with round whisker pads, a small nose leather. Factor 1 and no
  // jowl or brow is the P4-008 head.
  const F = look?.head ?? { skull: [1, 1, 1] as [number, number, number], cheek: 1, jowl: 0, brow: 0, muzzle: 1, nose: 1 };
  const mz = F.muzzle;
  // Muzzle parts scale about the muzzle's centre (it stays on the face).
  const MC: V3 = [0, 0.153, 0.236];
  const M = (v: V3): V3 => [MC[0] + (v[0] - MC[0]) * mz, MC[1] + (v[1] - MC[1]) * mz, MC[2] + (v[2] - MC[2]) * (0.5 + 0.5 * mz)];
  head([0, 0.177, 0.197], [0.054 * F.skull[0], 0.049 * F.skull[1], 0.05 * F.skull[2]], 0.03);
  for (const s of [1, -1]) head([0.029 * s * (0.6 + 0.4 * F.cheek), 0.158 - 0.004 * (F.cheek - 1), 0.212], [0.036 * F.cheek, 0.031, 0.035], 0.025);
  if (F.jowl > 0) for (const s of [1, -1]) head([0.03 * s * F.jowl, 0.152, 0.214], [0.026 * F.jowl, 0.02 * F.jowl, 0.024], 0.022);
  if (F.brow > 0 && !F.browPair) head([0, 0.186, 0.226], [0.034 * F.brow, 0.013 * F.brow, 0.016], 0.016);
  // P6-065: a heavy brow ridge over each eye (inner end low, outer end up: the portraits' stern calm look).
  const eyeAt = rig.head.face.eyeAt;
  const EY: V3 = [eyeAt[0], LOAF_HEAD[1] + eyeAt[1], LOAF_HEAD[2] + eyeAt[2]];
  if (F.browPair) {
    const rb = F.browPair;
    for (const s of [1, -1]) P.push({ f: roundCone(H([(EY[0] - 0.013) * s, EY[1] + 0.0105, EY[2] + 0.004]), H([(EY[0] + 0.018) * s, EY[1] + 0.0135, EY[2] - 0.012]), 0.0078 * rb * hs, 0.0062 * rb * hs), k: 0.013 * hs, group: 'head', bone: 'head' });
  }
  // P6-065: the bridge of the nose (a wedge from the brow down to the muzzle, so the head is no ball in profile).
  if (F.bridge) P.push({ f: roundCone(H([0, 0.192, 0.232]), H([0, 0.1672, 0.2562]), 0.0108 * F.bridge * hs, 0.0082 * F.bridge * hs), k: 0.016 * hs, group: 'head', bone: 'head' });
  // P4-054 (attempt 2): cheek and jaw tufts (the kitten's portrait): tapered fur points out and down from the cheeks, so
  // the face narrows to the chin with a fur edge instead of reading as a plain ball. Root inside the cheek, tip outside.
  // P6-065: the adults' full ruff is the same fan, longer and wider (`ruffFull`, `ruffReach`).
  const ruff = F.ruff ?? 0;
  if (ruff > 0) {
    // A fan of short points round the cheek's outer and lower edge (angle down from straight out), each rooted half way
    // into the cheek and reaching a little past its surface, swept back a little.
    const cc: V3 = [0.029 * (0.6 + 0.4 * F.cheek), 0.158 - 0.004 * (F.cheek - 1), 0.212];
    const cr: [number, number] = [0.036 * F.cheek, 0.031];
    const reachK = F.ruffReach ?? 1;
    const fan: ReadonlyArray<readonly [number, number, number]> = F.ruffFull
      ? [
          [-8, 0.0085, 0.014],
          [12, 0.0105, 0.015],
          [34, 0.0105, 0.015],
          [58, 0.0085, 0.014],
          [80, 0.006, 0.012],
        ]
      : [
          [-14, 0.006, 0.012],
          [16, 0.008, 0.013],
          [44, 0.007, 0.012],
          [70, 0.005, 0.011],
        ];
    for (const s of [1, -1]) {
      for (const [deg, reach, r0] of fan) {
        const a = (deg * Math.PI) / 180;
        const dx = Math.cos(a);
        const dy = -Math.sin(a);
        const surf: V3 = [cc[0] + cr[0] * dx, cc[1] + cr[1] * dy, cc[2] - 0.004];
        const root: V3 = [s * (cc[0] + cr[0] * dx * 0.55), cc[1] + cr[1] * dy * 0.55, cc[2] - 0.004];
        const tip: V3 = [s * (surf[0] + dx * reach * ruff * reachK), surf[1] + dy * reach * ruff * reachK, surf[2] - 0.008 * ruff - 0.006 * (reachK - 1)];
        P.push({ f: roundCone(H(root), H(tip), r0 * hs + fluff * 0.6, (F.ruffFull ? 0.0058 : 0.0042) * hs), k: (F.ruffFull ? 0.016 : 0.011) * hs, group: 'head', bone: 'head' });
      }
    }
  }
  head(M([0, 0.153, 0.241]), [0.022 * mz, 0.017 * mz, 0.017 * mz], 0.012, 'muzzle');
  for (const s of [1, -1]) head(M([0.0115 * s, 0.1505, 0.2475]), [0.0135 * mz, 0.0115 * mz, 0.0115 * mz], 0.008, 'muzzle');
  head(M([0, 0.1375, 0.234]), [0.0145 * mz, 0.0095 * mz, 0.0135 * mz], 0.01, 'chin');
  head(M([0, 0.1615, 0.2585]), [0.0075 * F.nose, 0.0055 * F.nose, 0.0055 * F.nose], 0.006 * F.nose, 'nose');
  // P6-065: the eye sockets: a shallow almond dent where each eye sits, so the lid stays in the face, not on it.
  if (F.socket) {
    for (const s of [1, -1]) P.push({ f: ellipsoid(H([EY[0] * s, EY[1], EY[2] + 0.0075]), [0.0235 * F.socket * hs, 0.0155 * F.socket * hs, 0.012 * hs]), k: 0.008 * hs, group: 'head', bone: 'head', carve: true });
  }
  // Legs: upper arm (mostly inside the chest), forearm and a round paw; the big haunch, the thigh, the shin, the long
  // hind foot (hock to toe, steep: the cat stands on its toes) and its paw.
  for (const s of [1, -1] as const) {
    const L = s > 0 ? 'L' : 'R';
    const ch = legChains(s, rig);
    const sh = b(`shoulder${L}`);
    const el = b(`elbow${L}`);
    const wr = b(`wrist${L}`);
    const tf = s > 0 ? rig.toes.LF : rig.toes.RF;
    const th = b(`thigh${L}`);
    const kn = b(`knee${L}`);
    const hk = b(`hock${L}`);
    const tt = s > 0 ? rig.toes.LH : rig.toes.RH;
    const g = (r: number): number => r * (p.legThick ?? 1) + fluff * 0.5;
    const lg = p.leg;
    const m = (a: CatV3, c: CatV3, t: number): V3 => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
    // A compact oval paw with four toe bumps along its front edge (P6-064, GAME.md Legs).
    const paw = (cx: number, cz: number, rx: number, rz: number, chain: Chain): void => {
      P.push({ f: ellipsoid([cx, 0.0152, cz], [g(rx), 0.0142, g(rz)]), k: 0.01, group: chain === ch.front ? 'legF' : 'legH', chain, tone: 'paw' });
      for (const o of [-1.5, -0.5, 0.5, 1.5]) P.push({ f: ellipsoid([cx + o * g(rx) * 0.4, 0.0108, cz + g(rz) * 0.62 - Math.abs(o) * 0.0022], [g(0.0056), 0.0074, g(0.0066)]), k: 0.005, group: chain === ch.front ? 'legF' : 'legH', chain, tone: 'paw' });
    };
    // The upper arm lies in the chest: skinned from a point inside the chest down the leg, its top rides the body (a
    // forearm swung back does not lever the shoulder out of the chest's side as a flap).
    const arm = { joints: [[sh[0] * 0.6, sh[1] + 0.03, sh[2] + 0.01] as CatV3, ...ch.front.joints], bones: ['spine4', ...ch.front.bones] };
    P.push({ f: roundCone(sh, el, g(0.03), g(0.021)), k: 0.025, group: 'legF', chain: arm });
    // P6-064: the forearm thick with muscle under the elbow, slim to the wrist.
    P.push({ f: roundCone(el, wr, g(0.019), g(0.0122)), k: 0.014, group: 'legF', chain: ch.front });
    const fm = m(el, wr, 0.3);
    P.push({ f: ellipsoid([fm[0], fm[1], fm[2] + 0.003], [g(0.0168), 0.03 * lg, g(0.0172)]), k: 0.014, group: 'legF', chain: ch.front });
    paw(wr[0], wr[2] + (tf[2] - wr[2]) * 0.45, 0.0175, 0.0195, ch.front);
    // The haunch: a big flat thigh muscle carried up in the body's outline (its bottom near the belly line, never a ball
    // hanging under it). It turns half as far as the thigh (fixed shares of the hips and the thigh): skinned to the thigh
    // it stretched into a fin behind the rump when the leg pushed back; rigid on the hips, the thigh and knee swung out
    // of its front as a knob when the leg reached forward.
    P.push({ f: ellipsoid([th[0] - 0.004 * s, th[1] - 0.016 * lg, th[2] + 0.012], [g(0.038), g(0.058) * lg, g(0.068)]), k: 0.035, group: 'legH', shares: [['hips', 0.5], [`thigh${L}`, 0.5]] });
    // Thigh to stifle, then the shin: the knee is no ball (the thigh ends as thin as the shin starts, blended wide).
    P.push({ f: roundCone(th, kn, g(0.034), g(0.021)), k: 0.026, group: 'legH', chain: ch.hind });
    // The flank fold: skin from the belly to the stifle, so the knee sits in the outline instead of hanging under the belly
    // as a ball. Half on the body, half on the thigh: it follows the knee part way when the leg swings.
    P.push({ f: ellipsoid([kn[0] * 0.75, kn[1] + 0.016 * lg, kn[2] - 0.01], [g(0.03), g(0.024) * lg, g(0.04)]), k: 0.026, group: 'legH', shares: [['hips', 0.25], ['spine1', 0.25], [`thigh${L}`, 0.5]] });
    // P6-064: the gaskin (the calf muscle behind the top of the tibia), a slim shin to a clear hock with its heel point
    // behind it, the near upright metatarsus and the paw.
    const gk = m(kn, hk, 0.32);
    P.push({ f: ellipsoid([gk[0], gk[1], gk[2] - 0.006], [g(0.0155), 0.026 * lg, g(0.019)]), k: 0.012, group: 'legH', chain: ch.hind });
    P.push({ f: roundCone(kn, hk, g(0.0175), g(0.0098)), k: 0.016, group: 'legH', chain: ch.hind });
    P.push({ f: ellipsoid([hk[0], hk[1] + 0.003, hk[2] - 0.0075], [g(0.0085), 0.0105 * lg, g(0.0085)]), k: 0.006, group: 'legH', chain: ch.hind });
    P.push({ f: roundCone(hk, [tt[0], 0.024, tt[2] - 0.012 * lg], g(0.0105), g(0.011)), k: 0.008, group: 'legH', chain: ch.hind });
    paw(tt[0], tt[2] - 0.003, 0.0165, 0.019, ch.hind);
  }
  // The tail: a long tube on the market cat; P6-073 a real bobtail on Shiro and the kitten: a root out of the croup that
  // narrows, a short kinked tail (`tailPath`) that swells a little and tapers, and a soft irregular tuft of fur locks along
  // its last two thirds. No ball: nothing rounder than the locks' tips.
  const tc = tailChain(rig);
  const T = rig.tail;
  const bob = !!T.joints;
  const RB = 0.0165 * Math.sqrt(rig.head.scale) * (p.tailThick ?? 1);
  const tailR = (t: number): number => (t < 0.5 ? 1 + 0.25 * (t / 0.5) : 1.25 - 0.55 * ((t - 0.5) / 0.5)) * RB;
  for (let i = 0; i < CAT_TAIL_BONES; i++) {
    const a = rigTailJoint(rig, i);
    const c = rigTailJoint(rig, i + 1);
    const ra = (bob ? tailR(i / CAT_TAIL_BONES) : T.rBase + (T.rTip - T.rBase) * (i / CAT_TAIL_BONES)) + fluff;
    const rb = (bob ? tailR((i + 1) / CAT_TAIL_BONES) : T.rBase + (T.rTip - T.rBase) * ((i + 1) / CAT_TAIL_BONES)) + fluff;
    P.push({ f: roundCone(a, c, ra, rb), k: i === 0 ? (bob ? 0.022 : 0.03) : 0.004, group: 'tail', chain: tc });
  }
  if (bob) {
    // Fur locks: station along the tail (0..1), angle round it (rad), length factor, flare factor (hand set, irregular).
    const axisAt = (t: number): { at: V3; dir: V3 } => {
      const f = Math.min(CAT_TAIL_BONES - 1e-6, t * CAT_TAIL_BONES);
      const i = Math.floor(f);
      const A = rigTailJoint(rig, i);
      const B = rigTailJoint(rig, i + 1);
      const k = f - i;
      return { at: [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k], dir: norm3([B[0] - A[0], B[1] - A[1], B[2] - A[2]]) };
    };
    const sq = Math.sqrt(rig.head.scale);
    const L = 0.018 * sq * (p.tailThick ?? 1);
    for (const [t, ang, lenK, flare] of [
      [0.36, 0.4, 0.8, 1],
      [0.44, 2.6, 0.95, 0.85],
      [0.52, 4.5, 1, 1.15],
      [0.6, 1.3, 1.15, 1.05],
      [0.68, 3.5, 1.05, 0.95],
      [0.76, 5.6, 1.2, 1],
      [0.84, 0.9, 1.05, 0.9],
      [0.91, 2.4, 0.95, 0.8],
      [1, 3.9, 0.8, 0.7],
    ] as const) {
      const { at, dir } = axisAt(t);
      const u = norm3(cross3(dir, [0, 1, 0]));
      const v = cross3(u, dir);
      const rad = norm3(add3([u[0] * Math.cos(ang), u[1] * Math.cos(ang), u[2] * Math.cos(ang)], v, Math.sin(ang)));
      const root = add3(at, rad, tailR(Math.min(1, t)) * 0.55);
      const tip = add3(add3(at, dir, L * lenK * 0.65), rad, tailR(Math.min(1, t)) + L * flare * 0.5);
      P.push({ f: roundCone(root, tip, 0.0125 * sq + fluff * 0.5, 0.0066 * sq), k: 0.014, group: 'tail', chain: tc });
    }
  }
  return P;
}

const bodyField = (prims: readonly Prim[]): Sdf => {
  return (x, y, z) => {
    let d = Infinity;
    for (const p of prims) {
      const e = p.f(x, y, z);
      if (p.carve) {
        if (d !== Infinity) d = smax(d, -e, p.k);
        continue;
      }
      d = d === Infinity ? e : smin(d, e, p.k);
    }
    return d;
  };
};

// ---- Ears: a rounded triangle plate, cupped forward, thinner toward the tip, tilted out from the skull.

export const EAR = { width: 0.044, height: 0.045, sink: 0.014, cup: 0.011, thickBase: 0.0042, thickTip: 0.0024, round: 0.0045, tilt: 0.36, yaw: 0.32, lean: -0.12 } as const;

/** Ear frame: u across (toward the outside), v up the ear, w out of its front (the opening). */
export function earFrame(s: 1 | -1, rig: CatRigDef = LOAF_RIG): { base: V3; u: V3; v: V3; w: V3 } {
  const base = rigBone(rig, s > 0 ? 'earL' : 'earR').head;
  const E = rig.head.face.ear;
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(E.lean, s * E.yaw, -s * E.tilt, 'YXZ'));
  const u = new THREE.Vector3(s, 0, 0).applyMatrix4(m);
  const v = new THREE.Vector3(0, 1, 0).applyMatrix4(m);
  const w = new THREE.Vector3(0, 0, 1).applyMatrix4(m);
  return { base: [base[0], base[1], base[2]], u: [u.x, u.y, u.z], v: [v.x, v.y, v.z], w: [w.x, w.y, w.z] };
}

/** Signed distance to a 2D triangle (exact, Inigo Quilez). */
function sdTri(px: number, py: number, a: [number, number], b: [number, number], c: [number, number]): number {
  const e0 = [b[0] - a[0], b[1] - a[1]];
  const e1 = [c[0] - b[0], c[1] - b[1]];
  const e2 = [a[0] - c[0], a[1] - c[1]];
  const v0 = [px - a[0], py - a[1]];
  const v1 = [px - b[0], py - b[1]];
  const v2 = [px - c[0], py - c[1]];
  const proj = (v: number[], e: number[]): number[] => {
    const t = Math.min(1, Math.max(0, ((v[0] as number) * (e[0] as number) + (v[1] as number) * (e[1] as number)) / ((e[0] as number) ** 2 + (e[1] as number) ** 2)));
    return [(v[0] as number) - (e[0] as number) * t, (v[1] as number) - (e[1] as number) * t];
  };
  const pq0 = proj(v0, e0);
  const pq1 = proj(v1, e1);
  const pq2 = proj(v2, e2);
  const s = Math.sign((e0[0] as number) * (e2[1] as number) - (e0[1] as number) * (e2[0] as number));
  const d0 = [(pq0[0] as number) ** 2 + (pq0[1] as number) ** 2, s * ((v0[0] as number) * (e0[1] as number) - (v0[1] as number) * (e0[0] as number))];
  const d1 = [(pq1[0] as number) ** 2 + (pq1[1] as number) ** 2, s * ((v1[0] as number) * (e1[1] as number) - (v1[1] as number) * (e1[0] as number))];
  const d2 = [(pq2[0] as number) ** 2 + (pq2[1] as number) ** 2, s * ((v2[0] as number) * (e2[1] as number) - (v2[1] as number) * (e2[0] as number))];
  const dd = Math.min(d0[0] as number, d1[0] as number, d2[0] as number);
  const ss = Math.min(d0[1] as number, d1[1] as number, d2[1] as number);
  return -Math.sqrt(dd) * Math.sign(ss);
}

/** Ear field in its own frame: returns the distance, the 2D triangle distance (inner ear colouring) and the front side. */
/** P4-008: Shiro's torn ear: a round bite out of the outer rim, a little over half way up (ear plane u, v; m at scale 1). */
export const EAR_NOTCH = { u: 0.0135, v: 0.027, r: 0.0065 } as const;

function earLocal(u0: number, v0: number, w0in: number, scale = 1, notch = false, thick = 1): { d: number; d2: number; front: number } {
  // The ear is authored at scale 1; a scaled head scales the plate's outline (not its thickness).
  const u = u0 / scale;
  const v = v0 / scale;
  const w = w0in;
  const hw = EAR.width / 2;
  let d2 = sdTri(u, v, [-hw, -EAR.sink], [hw, -EAR.sink], [hw * 0.18, EAR.height]) - EAR.round;
  if (notch) d2 = Math.max(d2, EAR_NOTCH.r - Math.hypot(u - EAR_NOTCH.u, v - EAR_NOTCH.v));
  d2 *= scale;
  const t = Math.min(1, Math.max(0, v / EAR.height));
  // P6-065: `thick` thickens the plate toward its rim (the art's fur ears), never its tip.
  const half = (EAR.thickBase + (EAR.thickTip - EAR.thickBase) * t) * (1 + (thick - 1) * Math.min(1, 0.45 + Math.abs(u / hw)));
  // The plate bends forward at its sides (a cup facing out the front).
  const w0 = EAR.cup * scale * (u / hw) * (u / hw) * (0.4 + 0.6 * t);
  const dw = Math.abs(w - w0) - half;
  const outside = Math.hypot(Math.max(d2, 0), Math.max(dw, 0));
  return { d: outside + Math.min(Math.max(d2, dw), 0) - 0.0008, d2, front: w - w0 };
}

function earField(s: 1 | -1, rig: CatRigDef = LOAF_RIG, notch = false, tufted = false): { f: Sdf; local: (x: number, y: number, z: number) => { d2: number; front: number; tuft: number } } {
  const F = earFrame(s, rig);
  const sc = rig.head.scale * rig.head.face.ear.scale;
  const thick = rig.head.face.ear.thick ?? 1;
  // P6-065: tufts of fur from the inner lower edge of the opening, up and out across it (standing cats). Ear space: u outward, v up, w out of the front.
  const point = (u: number, v: number, w: number): V3 => [F.base[0] + (F.u[0] * s * u + F.v[0] * v + F.w[0] * w) * sc, F.base[1] + (F.u[1] * s * u + F.v[1] * v + F.w[1] * w) * sc, F.base[2] + (F.u[2] * s * u + F.v[2] * v + F.w[2] * w) * sc];
  const tufts: Sdf[] = tufted
    ? (
        [
          [-0.014, 0.0, 0.004, -0.009, 0.013, 0.0095, 0.0042],
          [-0.011, -0.002, 0.005, -0.004, 0.01, 0.0095, 0.0038],
          [-0.016, 0.005, 0.004, -0.012, 0.016, 0.0085, 0.0036],
        ] as const
      ).map(([u0, v0, w0, u1, v1, w1, r0]) => roundCone(point(u0, v0, w0), point(u1, v1, w1), r0 * sc, 0.0014 * sc))
    : [];
  const tuftD = (x: number, y: number, z: number): number => {
    let d = Infinity;
    for (const t of tufts) d = Math.min(d, t(x, y, z));
    return d;
  };
  const loc = (x: number, y: number, z: number): [number, number, number] => {
    const px = x - F.base[0];
    const py = y - F.base[1];
    const pz = z - F.base[2];
    return [px * F.u[0] + py * F.u[1] + pz * F.u[2], px * F.v[0] + py * F.v[1] + pz * F.v[2], px * F.w[0] + py * F.w[1] + pz * F.w[2]];
  };
  return {
    f: (x, y, z) => {
      const [u, v, w] = loc(x, y, z);
      const d = earLocal(u * s, v, w, sc, notch, thick).d;
      return tufts.length ? smin(d, tuftD(x, y, z), 0.0018 * sc) : d;
    },
    local: (x, y, z) => {
      const [u, v, w] = loc(x, y, z);
      const r = earLocal(u * s, v, w, sc, notch, thick);
      return { d2: r.d2, front: r.front, tuft: tufts.length ? tuftD(x, y, z) : Infinity };
    },
  };
}

// ---- Eyes: almond ellipsoids set into the face so a few mm stand out.

export const EYE = { r: [0.0128, 0.0102, 0.0085] as V3, rings: 16, segs: 28, proud: 0.0004, slant: 0.2, out: 0.36, up: 0.06 } as const;

export interface CatEyeFrame {
  center: V3;
  /** Radii of the almond (P4-008: scaled with the head and the look's eye size). */
  r: V3;
  /** Rows of the eye's rotation: right, up, forward (the way it looks). */
  axes: [V3, V3, V3];
}

function eyeFrame(s: 1 | -1, field: Sdf, rig: CatRigDef = LOAF_RIG, size = 1, proud: number = EYE.proud, ring?: readonly number[]): CatEyeFrame {
  const E = rig.head.face.eye;
  const R: V3 = [EYE.r[0] * size * E.r[0], EYE.r[1] * size * E.r[1], EYE.r[2] * size * E.r[2]];
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-E.up, s * E.out, -s * E.slant, 'YXZ'));
  const ax = new THREE.Vector3(1, 0, 0).applyMatrix4(m);
  const ay = new THREE.Vector3(0, 1, 0).applyMatrix4(m);
  const az = new THREE.Vector3(0, 0, 1).applyMatrix4(m);
  const g = rigBone(rig, s > 0 ? 'eyeL' : 'eyeR').head;
  // March along the look direction until the eye's front stands `proud` out of the face.
  const c = new THREE.Vector3(g[0], g[1], g[2]);
  for (let i = 0; i < 60; i++) {
    const front = c.clone().addScaledVector(az, R[2]);
    const d = field(front.x, front.y, front.z);
    const err = d - proud * size;
    if (Math.abs(err) < 2e-4) break;
    c.addScaledVector(az, -err * 0.8);
  }
  // P6-065: in a socket the point in front of the eye is the dent's floor, so level the front with the fur round the dent
  // instead: the median surface depth on a ring just outside the lens (GAME.md: at most 1 mm proud of the fur round it).
  // Measured on the meshed fur (`ring`, the body's vertices) with the probe's own ring: fur further back than the eye's
  // depth is the head curving away, not the rim.
  for (let pass = 0; pass < 4 && ring; pass++) {
    const depths: number[] = [];
    for (let i = 0; i < ring.length; i += 3) {
      const dx = (ring[i] as number) - c.x;
      const dy = (ring[i + 1] as number) - c.y;
      const dz = (ring[i + 2] as number) - c.z;
      const rho = Math.hypot((dx * ax.x + dy * ax.y + dz * ax.z) / R[0], (dx * ay.x + dy * ay.y + dz * ay.z) / R[1]);
      if (rho < 1.05 || rho > 1.6) continue;
      const depth = dx * az.x + dy * az.y + dz * az.z;
      if (depth >= -R[2]) depths.push(depth);
    }
    if (!depths.length) break;
    depths.sort((p, q) => p - q);
    c.addScaledVector(az, (depths[Math.floor(depths.length / 2)] as number) + proud * size - R[2]);
  }
  return { center: [c.x, c.y, c.z], axes: [[ax.x, ax.y, ax.z], [ay.x, ay.y, ay.z], [az.x, az.y, az.z]], r: R };
}

// ---- Skinning helpers.

/** Position along a chain, in segment units (0 at the first joint, n at the last), clamped to the chain: the nearest segment's projection. */
function chainParam(joints: readonly CatV3[], x: number, y: number, z: number): number {
  let best = Infinity;
  let bestS = 0;
  for (let i = 0; i < joints.length - 1; i++) {
    const a = joints[i] as CatV3;
    const b = joints[i + 1] as CatV3;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const ez = b[2] - a[2];
    const l2 = ex * ex + ey * ey + ez * ez;
    const t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey + (z - a[2]) * ez) / l2));
    const d = Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t, z - a[2] - ez * t);
    if (d < best) {
      best = d;
      bestS = i + t;
    }
  }
  return bestS;
}

/**
 * P6-063: position along the torso chain (a `wide` chain), in segment units, clamped to the chain, measured
 * between bisector planes (each inner joint's plane halves the angle between its two segments; the end planes are square
 * to the end segments), so it runs on smoothly round a bent joint. The nearest segment's own projection jumped there:
 * vertices a few mm apart over a bent joint took weights 0.3 apart and a 30 degree bend stretched their edge 3x to 6x.
 * Where planes cross (far out on the inside of a sharp bend) the slab of the nearest segment wins.
 */
function bisectorParam(joints: readonly CatV3[], x: number, y: number, z: number): number {
  const n = joints.length - 1;
  const dir: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = joints[i] as CatV3;
    const b = joints[i + 1] as CatV3;
    dir.push(norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]));
  }
  // Signed distance past each joint's plane.
  const sd: number[] = [];
  for (let j = 0; j <= n; j++) {
    const N = j === 0 ? (dir[0] as V3) : j === n ? (dir[n - 1] as V3) : norm3(add3(dir[j - 1] as V3, dir[j] as V3));
    const J = joints[j] as CatV3;
    sd.push((x - J[0]) * N[0] + (y - J[1]) * N[1] + (z - J[2]) * N[2]);
  }
  if ((sd[0] as number) <= 0) return 0;
  if ((sd[n] as number) >= 0) return n;
  let best = Infinity;
  let bestS = 0;
  for (let i = 0; i < n; i++) {
    const a = sd[i] as number;
    const b = sd[i + 1] as number;
    if (a < 0 || b >= 0) continue;
    const t = a / (a - b);
    // Distance to the segment, to choose between crossing slabs.
    const A = joints[i] as CatV3;
    const B = joints[i + 1] as CatV3;
    const ex = B[0] - A[0];
    const ey = B[1] - A[1];
    const ez = B[2] - A[2];
    const u = Math.min(1, Math.max(0, ((x - A[0]) * ex + (y - A[1]) * ey + (z - A[2]) * ez) / (ex * ex + ey * ey + ez * ez)));
    const d = Math.hypot(x - A[0] - ex * u, y - A[1] - ey * u, z - A[2] - ez * u);
    if (d < best) {
      best = d;
      bestS = i + t;
    }
  }
  return best === Infinity ? 0 : bestS;
}

/**
 * Bone shares along a chain: linear between the middles of the segments (each segment is its bone's), so joints bend
 * smoothly. P6-063: a `wide` chain (the torso, now four spine and two neck bones of half the old length) blends by
 * quadratic B-spline shares over the segment middles instead, so a bone's turn spreads over three segments of skin: a 30
 * degree bend of one short bone no longer stretches the outside of a thick body past 2x.
 */
function chainShares(chain: Chain, x: number, y: number, z: number, out: Map<number, number>, w: number): void {
  const s = chain.wide ? bisectorParam(chain.joints, x, y, z) : chainParam(chain.joints, x, y, z);
  const n = chain.bones.length;
  const add = (i: number, k: number): void => {
    if (k <= 0) return;
    const bi = catBoneIndex(chain.bones[Math.min(n - 1, Math.max(0, i))] as string);
    out.set(bi, (out.get(bi) ?? 0) + k * w);
  };
  if (chain.wide) {
    // Bone i's middle is at i + 0.5; shares sum to 1 (bones past either end fold onto the end bone).
    const u = Math.min(n - 0.5, Math.max(0.5, s)) - 0.5;
    const i0 = Math.round(u);
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      const d = Math.abs(u - i);
      add(i, d <= 0.5 ? 0.75 - d * d : d < 1.5 ? 0.5 * (1.5 - d) ** 2 : 0);
    }
    return;
  }
  const c = Math.min(n - 0.5, Math.max(0.5, s)) - 0.5;
  const i0 = Math.floor(c);
  const f = c - i0;
  add(i0, 1 - f);
  add(i0 + 1, f);
}

const PRIM_BLEND = 0.0055;

function skinVertex(prims: readonly Prim[], x: number, y: number, z: number, idx: Uint16Array, wt: Float32Array, v: number): void {
  const ds = prims.map((p) => p.f(x, y, z));
  const dmin = Math.min(...ds);
  const acc = new Map<number, number>();
  for (let i = 0; i < prims.length; i++) {
    const p = prims[i] as Prim;
    const w = Math.exp(-((ds[i] as number) - dmin) / PRIM_BLEND);
    if (w < 0.02) continue;
    if (p.chain) chainShares(p.chain, x, y, z, acc, w);
    else if (p.shares) {
      for (const [b, k] of p.shares) {
        const bi = catBoneIndex(b);
        acc.set(bi, (acc.get(bi) ?? 0) + w * k);
      }
    } else if (p.bone) {
      const bi = catBoneIndex(p.bone);
      acc.set(bi, (acc.get(bi) ?? 0) + w);
    }
  }
  writeTop4(acc, idx, wt, v);
}

function writeTop4(acc: Map<number, number>, idx: Uint16Array, wt: Float32Array, v: number): void {
  const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  for (let k = 0; k < 4; k++) {
    const e = top[k];
    idx[v * 4 + k] = e ? e[0] : 0;
    wt[v * 4 + k] = e ? e[1] / sum : 0;
  }
}

// ---- Colours (sRGB hex, converted to linear for vertex colours).

export const CAT_COLORS = {
  coat: 0x6c6e73,
  coatWarm: 0x75736f,
  belly: 0xa9a69e,
  muzzle: 0xcdc8be,
  nose: 0xb98382,
  innerEar: 0xa88482,
  paw: 0x8b8b8b,
  stripe: 0x27282c,
} as const;

/** P4-008: collar, string, bell and paper colours (sRGB; the portrait's red leather and brass). */
export const COLLAR_COLORS = { leather: 0x8e2620, leatherEdge: 0x6a1a16, string: 0xa32c26, brass: 0xb38a3c, brassDark: 0x4a3514, paper: 0xe4ddcc, paperShade: 0xc7bea9, ring: 0x9c7a3a, apron: 0x3d5c8c, apronEdge: 0x2a4166, apronFade: 0x6a84ab } as const;

/**
 * Tabby pattern weights for the fur shader: five floats a vertex, the share of the torso, tail, leg and head patterns (soft
 * by distance to each group's primitives, so a pattern hands over to the next across a joint instead of along one triangle
 * row) and the stripe mask (0 on the pale belly, muzzle, nose and inside the ears). All four shares 0 is an ear.
 */
export const TABBY_STRIDE = 5;
const TABBY_BLEND = 0.007;

export interface CatShape {
  look: CatLook;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  /** Per vertex (`TABBY_STRIDE`): torso, tail, leg and head pattern shares, then the stripe mask 0..1. */
  tabby: Float32Array;
  /** Per vertex 0..1: how much the breathing swells it (ribs and belly). */
  breath: Float32Array;
  /** Per vertex: the eye's own unit sphere coordinates (iris and pupil are drawn from them); zero on fur. */
  eyeLocal: Float32Array;
  /** P4-008 per vertex surface code (`CAT_SURF`): fur, leather or string, brass, paper. All 0 on the tabby. */
  surf: Float32Array;
  /**
   * P4-054: a striped standing cat's (the market cat) tabby pattern coordinates: each vertex carried back into the loaf
   * cat's space the stripe shader was drawn in (the head through the head pivot and scale, the torso down by the legs,
   * the tail along its length), blended by the pattern shares. Null on the loaf tabby (it uses its rest position) and on
   * plain coats.
   */
  pattern: Float32Array | null;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  indices: Uint32Array;
  /** Index count of the fur group (the eye group follows it). */
  furIndexCount: number;
  eyes: { L: CatEyeFrame; R: CatEyeFrame };
  /** Whisker roots on the whisker pads (cat space) with their outward direction. */
  whiskers: Array<{ root: V3; dir: V3; length: number }>;
  /** P4-008: the bell's centre and radius in cat space at bind (null without one), for close shots and tests. */
  bell: { center: V3; r: number } | null;
  triangles: number;
  bounds: { min: V3; max: V3 };
}

interface Piece {
  pos: number[];
  nor: number[];
  col: number[];
  tabby: number[];
  breath: number[];
  eye: number[];
  surf: number[];
  pat: number[];
  si: number[];
  sw: number[];
  idx: number[];
}

const emptyPiece = (): Piece => ({ pos: [], nor: [], col: [], tabby: [], breath: [], eye: [], surf: [], pat: [], si: [], sw: [], idx: [] });

/** P4-054: a standing rig's point carried back to the loaf head's space (the inverse of the stand head mapping). */
function toLoafHead(rig: CatRigDef, x: number, y: number, z: number): V3 {
  const hp = rig.head.pivot;
  const hs = rig.head.scale;
  return [LOAF_HEAD[0] + (x - hp[0]) / hs, LOAF_HEAD[1] + (y - hp[1]) / hs, LOAF_HEAD[2] + (z - hp[2]) / hs];
}

const lin = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** The colours of a look, keyed like `CAT_COLORS` (the tabby's are exactly `CAT_COLORS`). */
function lookColors(L: CatLookDef): Record<'coat' | 'coatWarm' | 'belly' | 'muzzle' | 'nose' | 'innerEar' | 'paw', number> {
  return { coat: L.coat, coatWarm: L.coatWarm, belly: L.belly, muzzle: L.muzzle, nose: L.nose, innerEar: L.innerEar, paw: L.paw };
}

function addBody(piece: Piece, primsAll: Prim[], L: CatLookDef = catLook('tabby')): void {
  const field = bodyField(primsAll);
  // P6-065: the eye sockets carve the surface; skin, tones and pattern shares come from the solid primitives only.
  const prims = primsAll.filter((p) => !p.carve);
  const rig = L.rig;
  const bounds: { min: V3; max: V3 } =
    rig.kind === 'loaf'
      ? { min: [-0.115, -0.006, -0.555], max: [0.115, 0.235, 0.275] }
      : { min: [-0.13, -0.006, Math.min(rig.tail.tip[2], rig.tail.base[2]) - 0.05], max: [0.13, rig.head.pivot[1] + 0.07 * rig.head.scale, rig.head.pivot[2] + 0.115 * rig.head.scale] };
  const mesh = polygonize(field, { min: bounds.min, max: bounds.max, cell: L.cell === 1 ? CAT_CELL : CAT_CELL * L.cell });
  const n = mesh.positions.length / 3;
  const base = piece.pos.length / 3;
  const idx = new Uint16Array(4);
  const wt = new Float32Array(4);
  const K = lookColors(L);
  const C = { coat: lin(K.coat), warm: lin(K.coatWarm), belly: lin(K.belly), muzzle: lin(K.muzzle), nose: lin(K.nose), paw: lin(K.paw) };
  // Heights tuned on the loaf (the back over 0.12 m, the low belly under 0.07): a standing cat carries them up by its legs.
  const up = rig.kind === 'loaf' ? 0 : rigBone(rig, 'spine1').head[1] - 0.108;
  const patterned = L.stripes && rig.kind === 'stand';
  const bz = rig.params?.body ?? 1;
  const tb = rig.tail.base;
  const td = norm3([rig.tail.tip[0] - tb[0], rig.tail.tip[1] - tb[1], rig.tail.tip[2] - tb[2]]);
  const legF = prims.filter((p) => p.group === 'legF');
  const legH = prims.filter((p) => p.group === 'legH');
  for (let v = 0; v < n; v++) {
    const x = mesh.positions[v * 3] as number;
    const y = mesh.positions[v * 3 + 1] as number;
    const z = mesh.positions[v * 3 + 2] as number;
    const ny = mesh.normals[v * 3 + 1] as number;
    piece.pos.push(x, y, z);
    piece.nor.push(mesh.normals[v * 3] as number, ny, mesh.normals[v * 3 + 2] as number);
    skinVertex(prims, x, y, z, idx, wt, 0);
    leanToLegs(legF, legH, x, y, z, idx, wt);
    for (let k = 0; k < 4; k++) {
      piece.si.push(idx[k] as number);
      piece.sw.push(wt[k] as number);
    }
    // Which primitive is this vertex on: its group decides the tabby pattern, its tone the colour.
    let best = Infinity;
    let near: Prim = prims[0] as Prim;
    let nearTone: Prim['tone'] | undefined;
    let toneD = Infinity;
    for (const p of prims) {
      const d = p.f(x, y, z);
      if (d < best) {
        best = d;
        near = p;
      }
      if (p.tone && d < toneD) {
        toneD = d;
        nearTone = p.tone;
      }
    }
    const yb = y - up;
    // Pale belly, chest and throat (faces turned down or low on the body), warmer on the back.
    let col = mix3(C.coat, C.warm, smooth(0.12, 0.17, yb) * 0.6);
    const under = Math.max(smooth(0.1, -0.6, ny), smooth(0.07, 0.025, yb) * (near.group === 'torso' ? 1 : 0));
    col = mix3(col, C.belly, under * 0.85);
    let mask = 1 - under;
    const toneK = smooth(0.006, 0.0, toneD);
    if (nearTone === 'muzzle' || nearTone === 'chin') {
      col = mix3(col, C.muzzle, toneK);
      mask *= 1 - toneK;
    } else if (nearTone === 'nose') {
      col = mix3(col, C.nose, smooth(0.003 * rig.head.scale, 0.0, toneD));
      mask *= 1 - toneK;
    } else if (nearTone === 'paw') {
      col = mix3(col, C.paw, toneK * 0.7);
      mask *= 1 - toneK * 0.8;
    }
    // The throat and chest of a tabby are pale as well.
    if (near.group === 'torso' || near.group === 'head') {
      const throat = smooth(0.06, 0.13, z) * smooth(0.16, 0.12, yb) * smooth(0.03, -0.3, ny + 0.25);
      col = mix3(col, C.belly, throat * 0.7);
      mask *= 1 - throat * 0.8;
    }
    piece.col.push(...col);
    const gd = [Infinity, Infinity, Infinity, Infinity];
    for (const p of prims) {
      const k = p.group === 'torso' ? 0 : p.group === 'tail' ? 1 : p.group === 'legF' || p.group === 'legH' ? 2 : 3;
      gd[k] = Math.min(gd[k] as number, p.f(x, y, z));
    }
    const gw = gd.map((d) => Math.exp(-(d - best) / TABBY_BLEND));
    const gs = gw.reduce((a, b) => a + b, 0);
    // A plain coat has no stripes at all (the mask is 0 everywhere).
    piece.tabby.push(...gw.map((w) => w / gs), L.stripes ? Math.max(0, Math.min(1, mask)) : 0);
    if (patterned) {
      // P4-054: torso down by the legs and along the body, tail rings by the length from its base, legs as they are, the
      // head through its pivot and scale; blended by the same shares so a seam never jumps.
      const along = Math.max(0, (x - tb[0]) * td[0] + (y - tb[1]) * td[1] + (z - tb[2]) * td[2]);
      const maps: V3[] = [[x, yb, z / bz], [x, 0.07, -0.19 - along * 1.2], [x, y, z], toLoafHead(rig, x, y, z)];
      const q = [0, 0, 0];
      for (let g = 0; g < 4; g++) for (let k = 0; k < 3; k++) q[k] = (q[k] as number) + ((maps[g] as V3)[k] as number) * ((gw[g] as number) / gs);
      piece.pat.push(q[0] as number, q[1] as number, q[2] as number);
    }
    // Breathing swells the ribs and belly, not the spine line, the head or the legs.
    const breath = near.group === 'torso' ? smooth(-0.2, -0.1, z) * smooth(0.12, 0.04, z) * (0.35 + 0.65 * smooth(0.6, -0.2, ny)) : 0;
    piece.breath.push(breath);
    piece.eye.push(0, 0, 0);
    piece.surf.push(0);
  }
  relaxSkin(piece, base, mesh.positions, mesh.indices, rig);
  for (const i of mesh.indices) piece.idx.push(base + i);
}

/**
 * P6-063 (GAME.md "Cat anatomy", Bones: a 30 degree bend of any spine or neck bone stretches no triangle edge past 2x),
 * the rat's method (`rat/skinning.ts`, P2-051): the body's weights are relaxed over the mesh edges (`smoothSkin`, edges
 * counted by 1 / length so a sliver edge gets one weight at both ends), then every edge that a test bend (each spine and
 * neck bone turned 30 degrees: flex, extend, either side) stretches past `target` gets its two ends' weights pulled
 * together until none does (`relaxStretch`). It only touches the creases: where a fore leg (on the withers) meets belly
 * skin on the loin bones, where the kitten's fore and hind legs meet under its short body, and short sliver edges. The
 * rest shape is unchanged and the legs and paws keep their bones. Deterministic, so the worker builds the same arrays.
 */
/** P6-063: how far from a leg (m, rig space) the loin and chest skin leans to the leg's chain bone (`leanToLegs`). */
export const CAT_LEG_LEAN = 0.07;
const SPINE_IDX = CAT_SPINE.map((n) => catBoneIndex(n));
const WITHERS = catBoneIndex('spine4');
const HIPS = catBoneIndex('hips');

/**
 * P6-063: a spine bend moves a vertex by its weight past the bent bone. A fore leg is all past every spine bone (it hangs
 * from the withers), the belly beside it was on the loin bones: the share jumped there in a cm and a 30 degree bend
 * stretched the skin 4x. So the spine1 to spine4 share of a vertex leans toward the withers near a fore leg and toward
 * the hips near a hind leg, fading out `CAT_LEG_LEAN` from it (a smooth step of the field distance): the rest shape is
 * the same, the creases left for `relaxStretch` are few.
 */
function leanToLegs(legF: readonly Prim[], legH: readonly Prim[], x: number, y: number, z: number, idx: Uint16Array, wt: Float32Array): void {
  let spine = 0;
  for (let k = 0; k < 4; k++) if (SPINE_IDX.includes(idx[k] as number)) spine += wt[k] as number;
  if (spine < 1e-4) return;
  let dF = Infinity;
  for (const p of legF) dF = Math.min(dF, p.f(x, y, z));
  let dH = Infinity;
  for (const p of legH) dH = Math.min(dH, p.f(x, y, z));
  const gF = 1 - smooth(0, CAT_LEG_LEAN, Math.max(0, dF));
  const gH = 1 - smooth(0, CAT_LEG_LEAN, Math.max(0, dH));
  const g = Math.min(1, gF + gH);
  if (g < 1e-4) return;
  const acc = new Map<number, number>();
  for (let k = 0; k < 4; k++) {
    const b = idx[k] as number;
    const w = wt[k] as number;
    if (w <= 0) continue;
    acc.set(b, (acc.get(b) ?? 0) + (SPINE_IDX.includes(b) ? w * (1 - g) : w));
  }
  const toF = (spine * g * gF) / (gF + gH);
  acc.set(WITHERS, (acc.get(WITHERS) ?? 0) + toF);
  acc.set(HIPS, (acc.get(HIPS) ?? 0) + spine * g - toF);
  writeTop4(acc, idx, wt, 0);
}

export const CAT_SKIN_TUNING = { smoothPasses: 3, relaxTarget: 1.75, relaxPasses: 300 } as const;

function catSpineBends(rig: CatRigDef): Bend[] {
  const parent = rig.bones.map((b) => (b.parent ? catBoneIndex(b.parent) : -1));
  const out: Bend[] = [];
  for (const name of [...CAT_SPINE, ...CAT_NECK]) {
    const k = catBoneIndex(name);
    const moves = new Uint8Array(rig.bones.length);
    for (let b = 0; b < rig.bones.length; b++) {
      for (let q = b; q >= 0; q = parent[q] as number) {
        if (q === k) {
          moves[b] = 1;
          break;
        }
      }
    }
    const pivot = rigBone(rig, name).head;
    for (const [axis, angle] of [
      [[1, 0, 0], Math.PI / 6],
      [[1, 0, 0], -Math.PI / 6],
      [[0, 1, 0], Math.PI / 6],
      [[0, 1, 0], -Math.PI / 6],
    ] as const)
      out.push({ pivot, axis, angle, moves });
  }
  return out;
}

function relaxSkin(piece: Piece, base: number, positions: ArrayLike<number>, indices: ArrayLike<number>, rig: CatRigDef): void {
  const n = positions.length / 3;
  const si = Uint16Array.from(piece.si.slice(base * 4, (base + n) * 4));
  const sw = Float32Array.from(piece.sw.slice(base * 4, (base + n) * 4));
  const tree = new BoneTree(rig.bones.map((b) => (b.parent ? catBoneIndex(b.parent) : -1)));
  smoothSkin(indices, si, sw, CAT_SKIN_TUNING.smoothPasses, 0.5, undefined, positions, tree);
  relaxStretch(positions, uniqueEdges(indices, n), si, sw, catSpineBends(rig), CAT_SKIN_TUNING.relaxTarget, CAT_SKIN_TUNING.relaxPasses, tree);
  for (let i = 0; i < n * 4; i++) {
    piece.si[base * 4 + i] = si[i] as number;
    piece.sw[base * 4 + i] = sw[i] as number;
  }
}


function addEar(piece: Piece, s: 1 | -1, L: CatLookDef = catLook('tabby')): void {
  const rig = L.rig;
  const ear = earField(s, rig, L.notch === s, rig.kind === 'stand');
  const F = earFrame(s, rig);
  const sc = rig.head.scale * rig.head.face.ear.scale;
  const reach = (EAR.height + 0.006) * sc;
  const lo: V3 = [F.base[0] - reach, sc === 1 ? F.base[1] - EAR.sink - 0.006 : F.base[1] - (EAR.sink + 0.006) * sc, F.base[2] - reach];
  const hi: V3 = [F.base[0] + reach, F.base[1] + reach, F.base[2] + reach];
  const mesh = polygonize(ear.f, { min: lo, max: hi, cell: L.cell === 1 ? EAR_CELL : EAR_CELL * L.cell });
  const base = piece.pos.length / 3;
  const bone = catBoneIndex(s > 0 ? 'earL' : 'earR');
  const K = lookColors(L);
  const coat = lin(K.coat);
  const inner = lin(K.innerEar);
  const n = mesh.positions.length / 3;
  for (let v = 0; v < n; v++) {
    const x = mesh.positions[v * 3] as number;
    const y = mesh.positions[v * 3 + 1] as number;
    const z = mesh.positions[v * 3 + 2] as number;
    piece.pos.push(x, y, z);
    const nx = mesh.normals[v * 3] as number;
    const ny = mesh.normals[v * 3 + 1] as number;
    const nz = mesh.normals[v * 3 + 2] as number;
    piece.nor.push(nx, ny, nz);
    piece.si.push(bone, 0, 0, 0);
    piece.sw.push(1, 0, 0, 0);
    const l = ear.local(x, y, z);
    const facing = nx * F.w[0] + ny * F.w[1] + nz * F.w[2];
    // Inside the cup (front face, in from the rim) the ear is pink grey and unstriped.
    let inside = smooth(0.1, 0.5, facing) * smooth(-0.004 * sc, -0.009 * sc, l.d2);
    // P6-065: the inner tufts are pale coat fur over the pink.
    const tuftK = smooth(0.003 * sc, 0.0006 * sc, l.tuft);
    inside *= 1 - tuftK * 0.8;
    piece.col.push(...mix3(mix3(coat, lin(L.muzzle), tuftK * 0.6), inner, inside));
    piece.tabby.push(0, 0, 0, 0, L.stripes ? (1 - inside) * (1 - tuftK) : 0);
    if (L.stripes && rig.kind === 'stand') piece.pat.push(...toLoafHead(rig, x, y, z));
    piece.breath.push(0);
    piece.eye.push(0, 0, 0);
    piece.surf.push(0);
  }
  for (const i of mesh.indices) piece.idx.push(base + i);
}

function addEye(piece: Piece, frame: CatEyeFrame, s: 1 | -1): void {
  const base = piece.pos.length / 3;
  const bone = catBoneIndex(s > 0 ? 'eyeL' : 'eyeR');
  const [ax, ay, az] = frame.axes;
  const R = frame.r;
  for (let i = 0; i <= EYE.rings; i++) {
    const th = (i / EYE.rings) * Math.PI;
    for (let j = 0; j <= EYE.segs; j++) {
      const ph = (j / EYE.segs) * Math.PI * 2;
      // Unit sphere with its pole on the look axis (+z local), so the rings are finest round the pupil.
      const lx = Math.sin(th) * Math.cos(ph);
      const ly = Math.sin(th) * Math.sin(ph);
      const lz = Math.cos(th);
      const ex = lx * R[0];
      const ey = ly * R[1];
      const ez = lz * R[2];
      piece.pos.push(
        frame.center[0] + ax[0] * ex + ay[0] * ey + az[0] * ez,
        frame.center[1] + ax[1] * ex + ay[1] * ey + az[1] * ez,
        frame.center[2] + ax[2] * ex + ay[2] * ey + az[2] * ez,
      );
      const nx = lx / R[0];
      const ny = ly / R[1];
      const nz = lz / R[2];
      const nl = Math.hypot(nx, ny, nz) || 1;
      piece.nor.push((ax[0] * nx + ay[0] * ny + az[0] * nz) / nl, (ax[1] * nx + ay[1] * ny + az[1] * nz) / nl, (ax[2] * nx + ay[2] * ny + az[2] * nz) / nl);
      piece.si.push(bone, 0, 0, 0);
      piece.sw.push(1, 0, 0, 0);
      piece.col.push(1, 1, 1);
      piece.tabby.push(0, 0, 0, 0, 0);
      piece.breath.push(0);
      piece.eye.push(lx * s, ly, lz);
      piece.surf.push(0);
    }
  }
  const row = EYE.segs + 1;
  for (let i = 0; i < EYE.rings; i++) {
    for (let j = 0; j < EYE.segs; j++) {
      const a = base + i * row + j;
      const b = a + row;
      // Outward winding for a pole on +z (theta grows away from the pole).
      piece.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
}

// ---- P4-008 collar and bell: closed tubes and spheres meshed by hand into the fur group, skinned like the fur under them.

type V = [number, number, number];
const add3 = (a: V3, b: V3, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const norm3 = (a: V3): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross3 = (a: V3, b: V3): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Appends one vertex of a hand built part (collar, bell), skinned with the shares `sk` (a fur point's skin). */
function pushPart(piece: Piece, p: V3, n: V3, col: [number, number, number], surf: number, sk: { i: Uint16Array; w: Float32Array }): void {
  // A patterned piece (P4-054) keeps one pattern point a vertex: parts carry their own position (no stripes on them).
  if (piece.pat.length > 0 && piece.pat.length === piece.pos.length) piece.pat.push(p[0], p[1], p[2]);
  piece.pos.push(p[0], p[1], p[2]);
  piece.nor.push(n[0], n[1], n[2]);
  piece.col.push(...col);
  piece.tabby.push(0, 0, 0, 0, 0);
  piece.breath.push(0);
  piece.eye.push(0, 0, 0);
  piece.surf.push(surf);
  for (let k = 0; k < 4; k++) {
    piece.si.push(sk.i[k] as number);
    piece.sw.push(sk.w[k] as number);
  }
}

/** A sphere-ish blob (bell, knot, paper twist): `shape(u, v)` gives its radius scale per direction, `paint` its colour. */
function addBlob(piece: Piece, c: V3, axes: [V3, V3, V3], r: V3, rings: number, segs: number, paint: (d: V3) => { col: [number, number, number]; surf: number }, sk: { i: Uint16Array; w: Float32Array }, bump?: (d: V3) => number): void {
  const base = piece.pos.length / 3;
  const [ax, ay, az] = axes;
  for (let i = 0; i <= rings; i++) {
    const th = (i / rings) * Math.PI;
    for (let j = 0; j <= segs; j++) {
      const ph = (j / segs) * Math.PI * 2;
      // Pole on local +y (up), so the bell's slot sits round its bottom.
      const d: V3 = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      const k = 1 + (bump ? bump(d) : 0);
      const lp: V3 = [d[0] * r[0] * k, d[1] * r[1] * k, d[2] * r[2] * k];
      const p = add3(add3(add3(c, ax, lp[0]), ay, lp[1]), az, lp[2]);
      const ln: V3 = [d[0] / r[0], d[1] / r[1], d[2] / r[2]];
      const n = norm3([ax[0] * ln[0] + ay[0] * ln[1] + az[0] * ln[2], ax[1] * ln[0] + ay[1] * ln[1] + az[1] * ln[2], ax[2] * ln[0] + ay[2] * ln[1] + az[2] * ln[2]]);
      const pt = paint(d);
      pushPart(piece, p, n, pt.col, pt.surf, sk);
    }
  }
  const row = segs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = base + i * row + j;
      const b = a + row;
      piece.idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
}

/** A closed ring tube round `c` in the plane of `u` and `w`: per angle its radius `rad(t)`, a cross section of `rows` points. */
function addRing(piece: Piece, c: V3, u: V3, w: V3, axis: V3, rad: (t: number) => number, section: Array<{ a: number; o: number; n: [number, number] }>, segs: number, paint: (row: number, t: number) => [number, number, number], surf: number, skinAt: (p: V3) => { i: Uint16Array; w: Float32Array }): void {
  const base = piece.pos.length / 3;
  const rows = section.length;
  for (let j = 0; j < segs; j++) {
    const t = (j / segs) * Math.PI * 2;
    const dir: V3 = norm3(add3([u[0] * Math.cos(t), u[1] * Math.cos(t), u[2] * Math.cos(t)], w, Math.sin(t)));
    const r = rad(t);
    const sk = skinAt(add3(c, dir, r));
    for (let k = 0; k < rows; k++) {
      const s = section[k] as { a: number; o: number; n: [number, number] };
      const p = add3(add3(c, dir, r + s.o), axis, s.a);
      const n = norm3(add3([dir[0] * s.n[0], dir[1] * s.n[0], dir[2] * s.n[0]], axis, s.n[1]));
      pushPart(piece, p, n, paint(k, t), surf, sk);
    }
  }
  for (let j = 0; j < segs; j++) {
    const j1 = (j + 1) % segs;
    for (let k = 0; k < rows; k++) {
      const k1 = (k + 1) % rows;
      const a = base + j * rows + k;
      const b = base + j1 * rows + k;
      const c2 = base + j * rows + k1;
      const d = base + j1 * rows + k1;
      piece.idx.push(a, b, c2, b, d, c2);
    }
  }
}

/**
 * Shiro's collar (a red leather band with a brass ring and the brass bell, its slot stuffed with a twist of paper) or the
 * kitten's red string with its bell. The band hugs the neck: per angle round the neck axis the fur surface is found by
 * marching the body field out from the axis, and the band sits on it. Every vertex takes the skin of the fur under it.
 */
function addCollar(piece: Piece, primsAll: Prim[], L: CatLookDef): CatShape['bell'] {
  if (L.collar === 'none') return null;
  const rig = L.rig;
  const field = bodyField(primsAll);
  const prims = primsAll.filter((p) => !p.carve);
  const nk = rigBone(rig, 'neck1').head;
  const hd = rigBone(rig, 'head').head;
  const kitten = L.collar === 'string_bell';
  const apron = L.collar === 'apron_strap';
  // On the neck, a little toward the head; its axis runs along the neck. The apron strap sits lower, toward the shoulders.
  const c: V3 = add3(nk, [hd[0] - nk[0], hd[1] - nk[1], hd[2] - nk[2]], kitten ? 0.3 : apron ? 0.25 : 0.38);
  const axis = norm3([hd[0] - nk[0], hd[1] - nk[1], hd[2] - nk[2]]);
  const u: V3 = [1, 0, 0];
  const w: V3 = norm3(cross3(axis, u));
  const surfR = (t: number): number => {
    const dir = norm3(add3([Math.cos(t), 0, 0], w, Math.sin(t)));
    let r = 0.005;
    while (r < 0.12 && field(c[0] + dir[0] * r, c[1] + dir[1] * r, c[2] + dir[2] * r) < 0) r += 0.0008;
    return r;
  };
  const idx = new Uint16Array(4);
  const wt = new Float32Array(4);
  const skinAt = (p: V3): { i: Uint16Array; w: Float32Array } => {
    skinVertex(prims, p[0], p[1], p[2], idx, wt, 0);
    return { i: Uint16Array.from(idx), w: Float32Array.from(wt) };
  };
  if (apron) {
    // P6-065: the strap rides the neck as one piece (one skin for the whole band): vertex by vertex skin across the thicker neck
    // stretched its edges past 2x in a 30 degree bend.
    const neckSkin = skinAt(c);
    addApronStrap(piece, c, u, w, axis, surfR, () => neckSkin);
    return null;
  }
  const leather = lin(kitten ? COLLAR_COLORS.string : COLLAR_COLORS.leather);
  const edge = lin(kitten ? COLLAR_COLORS.string : COLLAR_COLORS.leatherEdge);
  if (kitten) {
    // A round red string, 2.6 mm thick at the rig's scale (1.1 mm drawn), sunk a little into the fluff.
    const rs = 0.0026;
    const sec = Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2;
      return { a: Math.sin(a) * rs, o: Math.cos(a) * rs - 0.0008, n: [Math.cos(a), Math.sin(a)] as [number, number] };
    });
    addRing(piece, c, u, w, axis, surfR, sec, 40, () => leather, CAT_SURF.leather, skinAt);
  } else {
    // A flat band 13 mm wide, 3.5 mm thick, its edges rounded and darker; the inside 1 mm into the fur (no gap).
    const hw = 0.0065;
    const th = 0.0035;
    const sec: Array<{ a: number; o: number; n: [number, number] }> = [
      { a: -hw, o: -0.001, n: [-0.2, -1] },
      { a: -hw - 0.0008, o: th * 0.5, n: [0, -1] },
      { a: -hw, o: th, n: [0.6, -0.8] },
      { a: -hw * 0.4, o: th + 0.0004, n: [1, -0.1] },
      { a: hw * 0.4, o: th + 0.0004, n: [1, 0.1] },
      { a: hw, o: th, n: [0.6, 0.8] },
      { a: hw + 0.0008, o: th * 0.5, n: [0, 1] },
      { a: hw, o: -0.001, n: [-0.2, 1] },
    ];
    addRing(piece, c, u, w, axis, surfR, sec, 56, (row) => (row === 3 || row === 4 ? leather : edge), CAT_SURF.leather, skinAt);
  }
  // The bell hangs under the throat: the angle round the neck whose direction points most down.
  let tb = 0;
  let low = Infinity;
  for (let j = 0; j < 64; j++) {
    const t = (j / 64) * Math.PI * 2;
    const y = Math.cos(t) * u[1] + Math.sin(t) * w[1];
    if (y < low) {
      low = y;
      tb = t;
    }
  }
  const down = norm3(add3([u[0] * Math.cos(tb), u[1] * Math.cos(tb), u[2] * Math.cos(tb)], w, Math.sin(tb)));
  const rCol = surfR(tb) + (kitten ? 0.002 : 0.0035);
  const at = add3(c, down, rCol);
  const sk = skinAt(add3(c, down, surfR(tb)));
  const br = kitten ? 0.0125 : 0.0085;
  // The ring that holds it (a brass loop through the collar), then the bell under it, hanging plumb (local +y is up).
  const ringR = kitten ? 0.0032 : 0.0034;
  const ringC = add3(at, [0, -1, 0], ringR + 0.0004);
  const brass = lin(COLLAR_COLORS.brass);
  const brassDark = lin(COLLAR_COLORS.brassDark);
  const ringCol = lin(COLLAR_COLORS.ring);
  const loop: V3 = [0, 0, 1];
  addRing(
    piece,
    ringC,
    [0, 1, 0],
    loop,
    [1, 0, 0],
    () => ringR,
    Array.from({ length: 5 }, (_, k) => {
      const a = (k / 5) * Math.PI * 2;
      const rr = kitten ? 0.0009 : 0.0011;
      return { a: Math.sin(a) * rr, o: Math.cos(a) * rr, n: [Math.cos(a), Math.sin(a)] as [number, number] };
    }),
    20,
    () => ringCol,
    CAT_SURF.brass,
    () => sk,
  );
  const bellC = add3(ringC, [0, -1, 0], ringR + br * 0.92);
  // Turned to face the way the throat faces (forward and out from under the chin).
  const fwd = norm3([down[0], 0, down[2] + 1e-6]);
  const fz: V3 = Math.hypot(fwd[0], fwd[2]) > 0.2 ? fwd : [0, 0, 1];
  const side3 = norm3(cross3([0, 1, 0], fz));
  const axes: [V3, V3, V3] = [side3, [0, 1, 0], fz];
  // Brass, a dark seam round the middle, a slot across the bottom half with its end holes: the slot is stuffed with
  // paper, so the paper shows in it instead of the dark hollow.
  addBlob(
    piece,
    bellC,
    axes,
    [br, br * 0.96, br],
    14,
    22,
    (d) => {
      const seam = Math.abs(d[1] + 0.05) < 0.07 ? 1 : 0;
      const slot = d[1] < -0.05 && Math.abs(d[0]) < 0.17 && d[2] > -0.95 ? 1 : 0;
      const top = d[1] > 0.9 ? 1 : 0;
      // Shiro's slot shows the paper stuffed in it; the kitten's is open (dark: it jingles).
      if (slot) return kitten ? { col: brassDark, surf: CAT_SURF.brass } : { col: lin(COLLAR_COLORS.paperShade), surf: CAT_SURF.paper };
      return { col: seam || top ? brassDark : brass, surf: CAT_SURF.brass };
    },
    sk,
    (d) => (d[1] < -0.05 && Math.abs(d[0]) < 0.17 ? -0.12 : 0),
  );
  // The twist of paper bulging out of the slot at the front bottom (Shiro's: he stuffed it silent). The kitten's bell is
  // open (it jingles).
  if (!kitten) {
    const paperC = add3(add3(bellC, [0, -1, 0], br * 0.62), fz, br * 0.5);
    const paper = lin(COLLAR_COLORS.paper);
    const shade = lin(COLLAR_COLORS.paperShade);
    addBlob(
      piece,
      paperC,
      [side3, norm3(add3([0, 1, 0], fz, -0.6)), norm3(add3(fz, [0, 1, 0], 0.6))],
      [br * 0.24, br * 0.32, br * 0.42],
      8,
      12,
      (d) => ({ col: d[1] > 0.2 ? shade : paper, surf: CAT_SURF.paper }),
      sk,
      // Crumpled: a few folds.
      (d) => 0.18 * Math.sin(d[0] * 9 + d[2] * 5) * Math.sin(d[1] * 7),
    );
  } else {
    // An open slot: dark.
    const slotC = add3(bellC, [0, -1, 0], br * 0.7);
    addBlob(piece, slotC, axes, [br * 0.16, br * 0.12, br * 0.6], 6, 10, () => ({ col: brassDark, surf: CAT_SURF.brass }), sk);
  }
  return { center: bellC, r: br };
}

/**
 * P5-022 the market cat's strap: a strip of a fishmonger's indigo cotton apron round his neck, a soft band 18 mm wide and
 * 2.7 mm thick lying on the fur (its inside 1 mm in: no gap), faded along its middle, with a knot on his left side and two
 * short tie ends hanging from it. No bell. Every vertex takes the skin of the fur under it.
 */
function addApronStrap(piece: Piece, c: V3, u: V3, w: V3, axis: V3, surfR: (t: number) => number, skinAt: (p: V3) => { i: Uint16Array; w: Float32Array }): void {
  const cloth = lin(COLLAR_COLORS.apron);
  const edge = lin(COLLAR_COLORS.apronEdge);
  const fade = lin(COLLAR_COLORS.apronFade);
  const hw = 0.009;
  const th = 0.0027;
  const sec: Array<{ a: number; o: number; n: [number, number] }> = [
    { a: -hw, o: -0.001, n: [-0.2, -1] },
    { a: -hw - 0.0006, o: th * 0.5, n: [0, -1] },
    { a: -hw * 0.7, o: th, n: [0.7, -0.7] },
    { a: -hw * 0.2, o: th + 0.0003, n: [1, -0.1] },
    { a: hw * 0.2, o: th + 0.0003, n: [1, 0.1] },
    { a: hw * 0.7, o: th, n: [0.7, 0.7] },
    { a: hw + 0.0006, o: th * 0.5, n: [0, 1] },
    { a: hw, o: -0.001, n: [-0.2, 1] },
  ];
  // A soft cloth: the band's middle rows faded by wear, a wave of creases along it.
  addRing(piece, c, u, w, axis, (t) => surfR(t) + 0.0004 * Math.sin(t * 9), sec, 56, (row, t) => (row === 3 || row === 4 ? (Math.sin(t * 5) > 0.2 ? fade : cloth) : row === 2 || row === 5 ? cloth : edge), CAT_SURF.leather, skinAt);
  // The knot on his left side, a little under the middle: the angle round the neck halfway from his side toward the throat.
  let tb = 0;
  let low = Infinity;
  for (let j = 0; j < 64; j++) {
    const t = (j / 64) * Math.PI * 2;
    const y = Math.cos(t) * u[1] + Math.sin(t) * w[1];
    if (y < low) {
      low = y;
      tb = t;
    }
  }
  const down = norm3(add3([u[0] * Math.cos(tb), u[1] * Math.cos(tb), u[2] * Math.cos(tb)], w, Math.sin(tb)));
  const side = norm3(add3(u, down, 0.75));
  // The angle of that direction round the neck (for the fur radius there).
  const ts = Math.atan2(side[0] * w[0] + side[1] * w[1] + side[2] * w[2], side[0] * u[0] + side[1] * u[1] + side[2] * u[2]);
  const rk = surfR(ts);
  const sk = skinAt(add3(c, side, rk));
  const knotC = add3(c, side, rk + 0.0042);
  const fwd = norm3(cross3(side, axis));
  addBlob(piece, knotC, [fwd, axis, side], [0.0062, 0.0075, 0.0045], 8, 12, (d) => ({ col: d[2] > 0.5 ? fade : cloth, surf: CAT_SURF.leather }), sk, (d) => 0.12 * Math.sin(d[0] * 7 + d[1] * 4));
  // Two tie ends hanging from the knot (down and a little apart), flat strips of cloth lying on the shoulder fur.
  for (const k of [-1, 1] as const) {
    const hang = norm3(add3(add3([0, -1, 0], fwd, 0.35 * k), side, 0.25));
    const endC = add3(add3(knotC, hang, 0.0135), side, -0.0012);
    const across = norm3(cross3(hang, side));
    addBlob(piece, endC, [across, hang, side], [0.0048, 0.0125, 0.0013], 6, 10, (d) => ({ col: d[1] > 0.85 ? edge : Math.abs(d[0]) > 0.8 ? edge : cloth, surf: CAT_SURF.leather }), sk);
  }
}

function whiskerRoots(rig: CatRigDef = LOAF_RIG): CatShape['whiskers'] {
  const out: CatShape['whiskers'] = [];
  const hp = rig.head.pivot;
  const hs = rig.head.scale;
  const H = (v: V3): V3 => (rig.kind === 'loaf' ? v : [hp[0] + (v[0] - LOAF_HEAD[0]) * hs, hp[1] + (v[1] - LOAF_HEAD[1]) * hs, hp[2] + (v[2] - LOAF_HEAD[2]) * hs]);
  for (const s of [1, -1] as const) {
    for (let i = 0; i < 4; i++) {
      const up = 0.004 - i * 0.0028;
      const root: V3 = H([s * 0.019, 0.1515 + up, 0.2505 - i * 0.0015]);
      const ang = 0.2 - i * 0.16;
      const dir: V3 = [s * Math.cos(0.42), Math.sin(ang) * 0.6, Math.sin(0.42) * 0.55];
      const l = Math.hypot(...dir);
      out.push({ root, dir: [dir[0] / l, dir[1] / l, dir[2] / l], length: (0.068 - Math.abs(i - 1.5) * 0.006) * (rig.kind === 'loaf' ? 1 : Math.sqrt(hs)) });
    }
  }
  return out;
}

const cached = new Map<CatLook, CatShape>();

/** P4-050: whether `look`'s mesh arrays are built on this page (`catShape` returns them at once). */
export function hasCatShape(look: CatLook): boolean {
  return cached.has(look);
}

/**
 * P4-050: takes mesh arrays built elsewhere (the cat shape worker, `catShapeAhead.ts`) as `look`'s, unless this page built
 * them meanwhile. The same code on the same engine: the arrays are the ones `catShape` would build here.
 */
export function adoptCatShape(shape: CatShape): void {
  if (!cached.has(shape.look)) cached.set(shape.look, shape);
}

/** Builds (once per page and look) the cat's mesh arrays. About 0.2 s (the tabby) to 0.4 s (Shiro). */
export function catShape(look: CatLook = 'tabby'): CatShape {
  const hit = cached.get(look);
  if (hit) return hit;
  const L = catLook(look);
  const prims = L.rig.kind === 'loaf' ? catPrims() : standPrims(L.rig, L.fluff, L);
  const fur = emptyPiece();
  addBody(fur, prims, L);
  const bodyVerts = fur.pos.slice();
  addEar(fur, 1, L);
  addEar(fur, -1, L);
  const bell = addCollar(fur, prims, L);
  const furIndexCount = fur.idx.length;
  const field = bodyField(prims);
  const eyeSize = L.rig.kind === 'loaf' ? 1 : L.rig.head.scale * L.eye;
  const proud = L.eyeProud ?? EYE.proud;
  const eyeL = eyeFrame(1, field, L.rig, eyeSize, proud, bodyVerts);
  // P6-065: the right eye mirrors the left (surface nets are not symmetric to the tenth of a mm).
  const eyes = { L: eyeL, R: { ...eyeFrame(-1, field, L.rig, eyeSize, proud, bodyVerts), center: [-eyeL.center[0], eyeL.center[1], eyeL.center[2]] as V3 } };
  addEye(fur, eyes.L, 1);
  addEye(fur, eyes.R, -1);
  // P4-054: eyes (and any part) carry no pattern: pad with their positions.
  const patterned = L.stripes && L.rig.kind === 'stand';
  if (patterned) for (let i = fur.pat.length; i < fur.pos.length; i++) fur.pat.push(fur.pos[i] as number);
  const positions = Float32Array.from(fur.pos);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k] as number, positions[i + k] as number);
      max[k] = Math.max(max[k] as number, positions[i + k] as number);
    }
  }
  const shape: CatShape = {
    look,
    positions,
    normals: Float32Array.from(fur.nor),
    colors: Float32Array.from(fur.col),
    tabby: Float32Array.from(fur.tabby),
    breath: Float32Array.from(fur.breath),
    eyeLocal: Float32Array.from(fur.eye),
    surf: Float32Array.from(fur.surf),
    pattern: patterned ? Float32Array.from(fur.pat) : null,
    skinIndex: Uint16Array.from(fur.si),
    skinWeight: Float32Array.from(fur.sw),
    indices: Uint32Array.from(fur.idx),
    furIndexCount,
    eyes,
    whiskers: whiskerRoots(L.rig),
    bell,
    triangles: fur.idx.length / 3,
    bounds: { min, max },
  };
  cached.set(look, shape);
  return shape;
}

/** Bone names in skin index order (the model builds its skeleton in this order). */
export const CAT_SKIN_BONES = CAT_BONE_NAMES;
