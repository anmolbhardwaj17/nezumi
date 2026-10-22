import * as THREE from 'three';
import type { HumanModel } from './humanModel';
import { BODY } from './params';
import { BONE_NAMES, type BoneName } from './skeleton';

/**
 * P4-044: measures a seated or dozing human's skinned body (CPU skinning of the posed mesh, in the human's own frame: y up from
 * the floor under him, z the way he faces, meters after his scale). Used by the seated pose unit test (`seatedPose.test.ts`) and
 * by human_lab's `humanInfo` (scenario human_seated). Anmol's hump (2026-10-23): the torso skin did not follow the chest, so a
 * slumped man's upper back stood up behind his bowed head.
 *  - `crown`: the top of the head; `backTop`: the highest point of the body below the head (the shoulders, the upper back);
 *    `headClear` = crown - backTop.
 *  - `nape`: the height of the head's rearmost midline point near the neck; `napeDrop` = backTop - nape: how far the upper back
 *    rises over the back of the neck (a hump reads from behind as a ridge above the nape).
 *  - `seatY`: the lowest point of the hips and thighs from 15 cm behind the hip joints to 8 cm ahead (the buttocks on the seat; a
 *    thigh sloping down to tucked feet may dip past the seat's front edge); `footY`: the lowest point of
 *    the feet.
 */
export interface SeatedProfile {
  crown: number;
  backTop: number;
  headClear: number;
  nape: number;
  napeDrop: number;
  seatY: number;
  footY: number;
}

const idx = (n: BoneName): number => BONE_NAMES.indexOf(n);
const HEAD = idx('head');
const FEET = new Set([idx('footL'), idx('footR')]);
const HIPS = new Set([idx('pelvis'), idx('thighL'), idx('thighR'), idx('coatBL'), idx('coatBR'), idx('coatFL'), idx('coatFR')]);
const HELD = new Set([idx('handL'), idx('handR'), idx('foreL'), idx('foreR'), idx('towel')]);

/** The dominant bone of a vertex. */
function dominant(si: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, sw: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): number {
  let best = -1;
  let bw = -1;
  for (let k = 0; k < 4; k++) {
    const w = sw.getComponent(i, k);
    if (w > bw) {
      bw = w;
      best = si.getComponent(i, k);
    }
  }
  return best;
}

/** The seated profile of a posed model (see `SeatedProfile`). */
export function seatedProfile(model: HumanModel): SeatedProfile {
  const m = model.mesh;
  const g = m.geometry;
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  const n = g.getAttribute('position').count;
  const k = model.variant.height / BODY.height;
  model.object.updateMatrixWorld(true);
  m.skeleton.update();
  const inv = new THREE.Matrix4().copy(model.object.matrixWorld).invert();
  const toLocal = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
  const at = (b: BoneName): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(model.bones[b].matrixWorld).applyMatrix4(inv);
  const neck = at('head');
  const hips = at('hips');
  const v = new THREE.Vector3();
  let crown = -Infinity;
  let backTop = -Infinity;
  let seatY = Infinity;
  let footY = Infinity;
  let nape = neck.y;
  let napeZ = Infinity;
  for (let i = 0; i < n; i++) {
    m.getVertexPosition(i, v).applyMatrix4(toLocal);
    const b = dominant(si, sw, i);
    if (b === HEAD) {
      crown = Math.max(crown, v.y);
      if (Math.abs(v.x) < 0.03 * k && v.y < neck.y + 0.08 * k && v.z < napeZ) {
        napeZ = v.z;
        nape = v.y;
      }
      continue;
    }
    // Hands and what they hold (a mop, a pail) are not the body's outline.
    if (!HELD.has(b)) backTop = Math.max(backTop, v.y);
    if (FEET.has(b)) footY = Math.min(footY, v.y);
    if (HIPS.has(b) && v.z > hips.z - 0.15 * k && v.z < hips.z + 0.08 * k && v.y > 0.15) seatY = Math.min(seatY, v.y);
  }
  return { crown, backTop, headClear: crown - backTop, nape, napeDrop: backTop - nape, seatY, footY };
}

/** Limits of a natural seated or slumped back (the bather before P4-044: napeDrop 0.089 m, headClear 0.103 m). */
export const SEATED_LIMITS = {
  /** The upper back may rise at most this far over the back of the neck. */
  napeDrop: 0.045,
  /** The crown stays at least this far over the shoulders. */
  headClear: 0.12,
  /** The hips rest on the seat: at most this far into it, and no more than `seatAbove` over it. */
  seatSink: 0.05,
  seatAbove: 0.01,
  /** The feet rest on the floor (soles within these of y 0). */
  footBelow: 0.012,
  footAbove: 0.02,
} as const;

/** What is wrong with a seated profile on a seat `seat` m high (world), or nothing. */
export function seatedProblems(p: SeatedProfile, seat: number): string[] {
  const L = SEATED_LIMITS;
  const out: string[] = [];
  const f = (x: number): string => x.toFixed(3);
  if (p.napeDrop > L.napeDrop) out.push(`upper back ${f(p.napeDrop)} m over the nape (hump, max ${L.napeDrop})`);
  if (p.headClear < L.headClear) out.push(`crown only ${f(p.headClear)} m over the shoulders (min ${L.headClear})`);
  if (p.seatY < seat - L.seatSink) out.push(`hips ${f(seat - p.seatY)} m into the seat (max ${L.seatSink})`);
  if (p.seatY > seat + L.seatAbove) out.push(`hips ${f(p.seatY - seat)} m over the seat`);
  if (p.footY < -L.footBelow || p.footY > L.footAbove) out.push(`feet at ${f(p.footY)} m, not on the floor`);
  return out;
}
