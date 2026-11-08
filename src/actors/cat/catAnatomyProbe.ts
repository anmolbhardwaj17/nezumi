import * as THREE from 'three';
import { CAT_PART, bladesOf, bobRatio, eyeOpening, eyeProud, eyeShows, bodyLengthOf, headHeight, headWidthIn, jointAngle, lookSpread, maxEdgeStretch, neckAngle, neckNarrowest, pawAspect, pitchShare, rangeOf, trunkOf, withersOf, type AnatomyMesh, type AV3, type EyeRules } from './catAnatomy';
import { CAT_SPEED } from './catMover';
import { catBodyPlan, emptyPlan, gaitRig, solvePlan, spineFk, type CatBodyInput, type CatGaitName, type LegId } from './catGait';
import { CatModel } from './catModel';
import { emptyCatPose, namedPose, type CatPose } from './catPoses';
import { CAT_BONE_NAMES, CAT_TAIL_BONES, catBoneIndex } from './catRig';
import { CAT_CELL } from './catShape';
import type { CatLook } from './catLook';

/**
 * P6-062 the cat anatomy probe (`debug.region('catAnatomy', {look, ...})`, GAME.md "Cat anatomy"): read only. It builds
 * its own model of the look (never added to the scene, cached per page), poses it with the same gait code the moving cats
 * use (`catBodyPlan`, `solvePlan`) or a named pose (the loaf tabby), skins the mesh on the CPU and measures it with the
 * pure functions of `catAnatomy.ts`. The cat stands at the origin facing +z, the floor at y 0, in world metres.
 *
 *   {look}                                  every row's value (`values`, keyed by the measure ids of
 *                                           harness/verify/cat_anatomy_targets.json) and the numbers behind them (`detail`)
 *   {look, pose: 'stand' | 'crouch' | 'sit' | 'loaf' | 'awake'}       one held pose's static measures
 *   {look, gait: 'walk' | 'stalk' | 'run', phase}                     one gait frame's static measures
 *
 * Rows that need the 4 spine and 2 neck bones of the reworked rig (P6-063) are measured on the bones there are: the
 * spine bones are every `spine<n>` bone, the neck bones every `neck` or `neck<n>` bone, the upper spine the front half.
 */
export type CatAnatomyLook = Extract<CatLook, 'shiro' | 'kit_shiro' | 'market' | 'tabby'>;
export const CAT_ANATOMY_LOOKS: readonly CatAnatomyLook[] = ['shiro', 'kit_shiro', 'market', 'tabby'];

const DEG = 180 / Math.PI;
const r4 = (n: number): number | null => (Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null);
const SPINE = CAT_BONE_NAMES.filter((n) => /^spine\d+$/.test(n));
const NECK = CAT_BONE_NAMES.filter((n) => /^neck\d*$/.test(n));
/** The upper (front) half of the spine, the bones nearest the withers. */
const UPPER = SPINE.slice(Math.floor(SPINE.length / 2));

interface Rig {
  model: CatModel;
  part: Uint8Array;
  cell: number;
  rest: Float32Array;
  boneInv: THREE.Matrix4[];
}

const rigs = new Map<CatAnatomyLook, Rig>();

function rigOf(look: CatAnatomyLook): Rig {
  const hit = rigs.get(look);
  if (hit) return hit;
  const model = new CatModel({ look, shadow: false });
  const S = model.shape;
  const n = S.positions.length / 3;
  const part = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    // P6-077: the coat's locks are not anatomy: skeleton and muscle rows measure the body under them (head_wedge counts the head's hair).
    if (i >= S.lockStart) {
      const u = S.tabby;
      const head = (u[i * 5 + 3] as number) > Math.max(u[i * 5] as number, u[i * 5 + 1] as number, u[i * 5 + 2] as number);
      part[i] = head ? CAT_PART.headFur : CAT_PART.fur;
      continue;
    }
    const eye = (S.eyeLocal[i * 3] as number) !== 0 || (S.eyeLocal[i * 3 + 1] as number) !== 0 || (S.eyeLocal[i * 3 + 2] as number) !== 0;
    if (eye) {
      part[i] = CAT_PART.eye;
      continue;
    }
    if ((S.surf[i] as number) > 0.5) {
      part[i] = CAT_PART.collar;
      continue;
    }
    const t = S.tabby;
    const w = [t[i * 5] as number, t[i * 5 + 1] as number, t[i * 5 + 2] as number, t[i * 5 + 3] as number];
    const sum = w[0]! + w[1]! + w[2]! + w[3]!;
    if (sum < 0.5) {
      part[i] = CAT_PART.ear;
      continue;
    }
    let best = 0;
    for (let k = 1; k < 4; k++) if (w[k]! > w[best]!) best = k;
    part[i] = [CAT_PART.torso, CAT_PART.tail, CAT_PART.leg, CAT_PART.head][best] as number;
  }
  const r: Rig = { model, part, cell: CAT_CELL * model.look.cell * model.look.scale, rest: new Float32Array(0), boneInv: model.mesh.skeleton.boneInverses };
  rigs.set(look, r);
  r.rest = skin(r, emptyCatPose()).pos.slice();
  return r;
}

const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();

/** Poses the model and skins every vertex on the CPU (world metres). */
function skin(r: Rig, pose: CatPose): AnatomyMesh {
  const m = r.model;
  m.apply(pose);
  m.object.position.set(0, 0, 0);
  m.object.rotation.set(0, 0, 0);
  m.object.updateMatrixWorld(true);
  m.mesh.skeleton.update();
  const B = m.mesh.skeleton.boneMatrices as Float32Array;
  const g = m.mesh.geometry;
  const P = g.getAttribute('position').array as Float32Array;
  const SI = g.getAttribute('skinIndex').array as ArrayLike<number>;
  const SW = g.getAttribute('skinWeight').array as ArrayLike<number>;
  const bind = m.mesh.bindMatrix.elements;
  const n = P.length / 3;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x0 = P[i * 3] as number;
    const y0 = P[i * 3 + 1] as number;
    const z0 = P[i * 3 + 2] as number;
    const x = bind[0]! * x0 + bind[4]! * y0 + bind[8]! * z0 + bind[12]!;
    const y = bind[1]! * x0 + bind[5]! * y0 + bind[9]! * z0 + bind[13]!;
    const z = bind[2]! * x0 + bind[6]! * y0 + bind[10]! * z0 + bind[14]!;
    let ox = 0;
    let oy = 0;
    let oz = 0;
    for (let k = 0; k < 4; k++) {
      const w = SW[i * 4 + k] as number;
      if (w === 0) continue;
      const o = (SI[i * 4 + k] as number) * 16;
      ox += w * (B[o]! * x + B[o + 4]! * y + B[o + 8]! * z + B[o + 12]!);
      oy += w * (B[o + 1]! * x + B[o + 5]! * y + B[o + 9]! * z + B[o + 13]!);
      oz += w * (B[o + 2]! * x + B[o + 6]! * y + B[o + 10]! * z + B[o + 14]!);
    }
    out[i * 3] = ox;
    out[i * 3 + 1] = oy;
    out[i * 3 + 2] = oz;
  }
  return { pos: out, part: r.part, cell: r.cell };
}

const jointW = (r: Rig, name: string): AV3 => {
  const p = r.model.bone(name).getWorldPosition(tmpV);
  return [p.x, p.y, p.z];
};

/** A leg's toe in the world (the rig's toe point carried by the wrist or hock bone). */
function toeW(r: Rig, leg: LegId): AV3 {
  const name = leg[1] === 'F' ? `wrist${leg[0]}` : `hock${leg[0]}`;
  const bh = r.model.look.rig.bones[catBoneIndex(name)]?.head ?? [0, 0, 0];
  const t = r.model.look.rig.toes[leg];
  const p = tmpV.set(t[0] - bh[0], t[1] - bh[1], t[2] - bh[2]).applyMatrix4(r.model.bone(name).matrixWorld);
  return [p.x, p.y, p.z];
}

function input(look: CatAnatomyLook, o: Partial<CatBodyInput>): CatBodyInput {
  const L = rigOf(look).model.look;
  return {
    mode: 'stand',
    t: 1,
    speed: 0,
    weights: { walk: 0, stalk: 0, run: 0 },
    phases: { walk: 0, stalk: 0, run: 0 },
    vy: 0,
    jump: null,
    narrow: 0,
    turn: 0,
    life: 0,
    seed: 0,
    scale: L.scale,
    strideMul: L.stride ?? 1,
    pupil: 1,
    eyeOpen: L.eyeOpen,
    look: null,
    ...o,
  };
}

const plan = emptyPlan();
/** The moving cat's pose for an input (plan and leg solve, as `CatWalker`). */
function gaitPose(look: CatAnatomyLook, inp: CatBodyInput): CatPose {
  const G = gaitRig(rigOf(look).model.look.rig);
  catBodyPlan(G, inp, plan);
  return solvePlan(G, plan, emptyCatPose());
}

const moveInput = (look: CatAnatomyLook, gait: CatGaitName, phase: number, o: Partial<CatBodyInput> = {}): CatBodyInput =>
  input(look, { mode: 'move', speed: CAT_SPEED[gait], weights: { walk: gait === 'walk' ? 1 : 0, stalk: gait === 'stalk' ? 1 : 0, run: gait === 'run' ? 1 : 0 }, phases: { walk: phase, stalk: phase, run: phase }, ...o });

/** The pose of a named still: the standing rigs' held poses, the loaf tabby's named poses. */
function stillPose(look: CatAnatomyLook, pose: string): CatPose {
  if (look === 'tabby') return namedPose(pose === 'loaf' ? 'loaf' : 'awake');
  if (pose === 'crouch') return gaitPose(look, input(look, { mode: 'crouch', t: 1 }));
  if (pose === 'sit') return gaitPose(look, input(look, { mode: 'sit', t: 1 }));
  return gaitPose(look, input(look, { mode: 'stand', t: 1 }));
}

interface Frame {
  mesh: AnatomyMesh;
  shoulderZ: number;
  shoulderX: number;
  hipZ: number;
  head: AV3;
  eyeY: number;
}

function frameOf(r: Rig, pose: CatPose): Frame {
  const mesh = skin(r, pose);
  const sL = jointW(r, 'shoulderL');
  const sR = jointW(r, 'shoulderR');
  const tL = jointW(r, 'thighL');
  const tR = jointW(r, 'thighR');
  return {
    mesh,
    shoulderZ: (sL[2] + sR[2]) / 2,
    shoulderX: (Math.abs(sL[0]) + Math.abs(sR[0])) / 2,
    hipZ: (tL[2] + tR[2]) / 2,
    head: jointW(r, 'head'),
    eyeY: (jointW(r, 'eyeL')[1] + jointW(r, 'eyeR')[1]) / 2,
  };
}

const yz = (p: AV3): { y: number; z: number } => ({ y: p[1], z: p[2] });
const vtx = (m: AnatomyMesh, i: number): AV3 => [m.pos[i * 3] as number, m.pos[i * 3 + 1] as number, m.pos[i * 3 + 2] as number];

/** One frame's static measures (the `pose` and `gait` forms of the command). */
interface StaticMeasures {
  withers: number | null;
  neckThick: number | null;
  headHeight: number | null;
  neckAngle: number | null;
  eyeHeight: number | null;
  headVsWithers: number | null;
  chestLow: number | null;
  loinTuck: number | null;
  croup: number | null;
  bodyLength: number | null;
  bladeRise: number | null;
  elbow: number | null;
}

function staticOf(r: Rig, f: Frame): StaticMeasures {
  const w = withersOf(f.mesh, f.shoulderZ);
  const nk = neckNarrowest(f.mesh, { y: w.y, z: w.z }, yz(f.head));
  const tr = trunkOf(f.mesh, f.shoulderZ, f.hipZ);
  const bl = bladesOf(f.mesh, f.shoulderZ, f.shoulderX);
  return {
    withers: r4(w.y),
    neckThick: r4(nk.thick),
    headHeight: r4(headHeight(f.mesh)),
    neckAngle: r4(neckAngle({ y: w.y, z: w.z }, yz(f.head))),
    eyeHeight: r4(f.eyeY / w.y),
    headVsWithers: r4((f.head[1] - w.y) / w.y),
    chestLow: r4(tr.chestLow / w.y),
    loinTuck: r4(tr.tuck / w.y),
    croup: r4(tr.croup / w.y),
    bodyLength: r4(bodyLengthOf(f.mesh, tr.chestLow, w.y) / w.y),
    bladeRise: r4(bl.rise),
    elbow: r4((Math.min(jointW(r, 'elbowL')[1], jointW(r, 'elbowR')[1]) - tr.chestLow) / w.y),
  };
}

/** The eye shader's numbers for a look (`catModel.ts` eye uniforms). */
function eyeRules(r: Rig): EyeRules {
  const L = r.model.look;
  const A = L.almond;
  const eL = r.model.shape.eyes.L;
  return { w: A.w, top: A.top, bot: A.bot, shear: Math.tan((A.tilt * Math.PI) / 180) * (eL.r[0] / eL.r[1]), pow: A.pow, lift: 1 };
}

const toSrgb = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The eye rows on the posed mesh: the opening (where the eye shows out of the fur), its width over height and the outer
 * corner's tilt, how far the eye stands out of the fur ring round it, and the share of the opening whose unlit colour
 * is near white (luma over 0.8, saturation under 0.12; the catch light left out): the look's shader colours, no light.
 */
function eyesOf(r: Rig, f: Frame): { aspect: number; tilt: number; proud: number; white: number } {
  const S = r.model.shape;
  const L = r.model.look;
  const R = eyeRules(r);
  const out = { aspect: [] as number[], tilt: [] as number[], proud: [] as number[], white: [] as number[] };
  const scale = L.scale;
  for (const s of [1, -1] as const) {
    const fr = s > 0 ? S.eyes.L : S.eyes.R;
    const bone = r.model.bone(s > 0 ? 'eyeL' : 'eyeR');
    const M = tmpM.multiplyMatrices(bone.matrixWorld, r.boneInv[catBoneIndex(s > 0 ? 'eyeL' : 'eyeR')] as THREE.Matrix4).clone();
    const Minv = M.clone().invert();
    const [ax, ay, az] = fr.axes;
    const c = fr.center;
    // The fur ring: fur vertices (any part but the eyes and ears) just outside the eye's outline, their depth along its look.
    const ring: number[] = [];
    const n = f.mesh.pos.length / 3;
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const p = f.mesh.part[i];
      // P6-077 round 3: the coat's locks are out too: their random roots moved this median by 2 mm with any body change anywhere.
      if (p === CAT_PART.eye || p === CAT_PART.ear || p === CAT_PART.fur || p === CAT_PART.headFur) continue;
      v.set(f.mesh.pos[i * 3] as number, f.mesh.pos[i * 3 + 1] as number, f.mesh.pos[i * 3 + 2] as number).applyMatrix4(Minv);
      const d: AV3 = [v.x - c[0], v.y - c[1], v.z - c[2]];
      const a = (d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]) / fr.r[0];
      const b = (d[0] * ay[0] + d[1] * ay[1] + d[2] * ay[2]) / fr.r[1];
      const depth = d[0] * az[0] + d[1] * az[1] + d[2] * az[2];
      const rho = Math.hypot(a, b);
      if (rho < 1.05 || rho > 1.6 || depth < -fr.r[2]) continue;
      ring.push(depth);
    }
    const proud = eyeProud(fr.r[2], ring);
    // The opening: points on the front of the lens that the shader draws as eye. P6-065: the socket's fur lies below the lens
    // there, so no flat level test; the pixel assert in cat_match sees any real fur over the opening.
    const pts: Array<{ p: AV3; ex: number }> = [];
    let white = 0;
    let shown = 0;
    const [ia, ib] = L.iris;
    const rim = L.irisRim ?? [0.62, 0.98, 0.55];
    const ry = fr.r[1] / fr.r[0];
    for (let gx = -1; gx <= 1; gx += 0.02) {
      for (let gy = -1; gy <= 1; gy += 0.02) {
        const h = gx * gx + gy * gy;
        if (h >= 1) continue;
        const lz = Math.sqrt(1 - h);
        const ex = gx * s;
        if (!eyeShows(ex, gy, lz, R)) continue;
        const local = new THREE.Vector3(c[0] + ax[0] * gx * fr.r[0] + ay[0] * gy * fr.r[1] + az[0] * lz * fr.r[2], c[1] + ax[1] * gx * fr.r[0] + ay[1] * gy * fr.r[1] + az[1] * lz * fr.r[2], c[2] + ax[2] * gx * fr.r[0] + ay[2] * gy * fr.r[1] + az[2] * lz * fr.r[2]).applyMatrix4(M);
        pts.push({ p: [local.x, local.y, local.z], ex });
        // Unlit colour (the shader's order): iris, pupil, glint (left out).
        const qx = ex + (L.irisIn ?? 0);
        const qy = gy * ry;
        const rr = Math.hypot(qx, qy);
        const k = smoothstep(0.05, 0.92 * rim[1], rr);
        const dark = 1 - rim[2] * smoothstep(rim[0], rim[1], rr);
        let col = [(ia[0] + (ib[0] - ia[0]) * k) * dark, (ia[1] + (ib[1] - ia[1]) * k) * dark, (ia[2] + (ib[2] - ia[2]) * k) * dark];
        const slit = 0.2 * (L.slit ?? 1) * Math.sqrt(Math.max(0, 1 - (qy / 0.82) ** 2));
        const pr = Math.min(L.pupilR ?? 0.36, 0.6 * rim[1]);
        const pupil = L.pupilRound > 0.5 ? rr < pr : Math.abs(qx) < slit;
        if (pupil) col = [0.006, 0.007, 0.006];
        // The catch lights are left out of the share.
        const gc = [0.26, Math.min(0.5, Math.min(0.97, L.almond.top) * 0.52) + R.shear * 0.26 * ry];
        if (L.glint > 0 && Math.hypot(qx - (gc[0] as number), qy - (gc[1] as number)) < L.glint) continue;
        const sr = col.map((x) => toSrgb(Math.max(0, x)));
        const luma = 0.2126 * sr[0]! + 0.7152 * sr[1]! + 0.0722 * sr[2]!;
        const mx = Math.max(...sr);
        const mn = Math.min(...sr);
        const sat = mx > 1e-6 ? (mx - mn) / mx : 0;
        shown++;
        if (luma > 0.8 && sat < 0.12) white++;
      }
    }
    // The opening's axes in the world: across (outward for this eye) and up, as the posed eye bone carries them.
    const acrossW = new THREE.Vector3(...ax).multiplyScalar(s).transformDirection(M);
    const upW = new THREE.Vector3(...ay).transformDirection(M);
    const op = eyeOpening(pts, [acrossW.x, acrossW.y, acrossW.z], [upW.x, upW.y, upW.z]);
    out.aspect.push(op.aspect);
    out.tilt.push(op.tilt);
    out.proud.push(proud * scale);
    out.white.push(shown ? white / shown : NaN);
  }
  const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
  return { aspect: mean(out.aspect), tilt: mean(out.tilt), proud: Math.max(...out.proud), white: Math.max(...out.white) };
}

const yawOf = (p: CatPose, n: string): number => p.rot[catBoneIndex(n) * 3] as number;
const pitchOf = (p: CatPose, n: string): number => p.rot[catBoneIndex(n) * 3 + 1] as number;

/** A 30 degree bend of each spine and neck bone (pitch both ways and a yaw): the longest triangle edge over its rest. */
function bendStretch(r: Rig): { max: number; bones: Record<string, number> } {
  const bones: Record<string, number> = {};
  const a = (30 * Math.PI) / 180;
  const I = r.model.shape.indices;
  for (const n of [...SPINE, ...NECK]) {
    let worst = 1;
    for (const [yaw, pitch] of [
      [0, a],
      [0, -a],
      [a, 0],
    ] as const) {
      const p = emptyCatPose();
      const b = catBoneIndex(n);
      p.rot[b * 3] = yaw;
      p.rot[b * 3 + 1] = pitch;
      const posed = skin(r, p);
      worst = Math.max(worst, maxEdgeStretch(r.rest, posed.pos, I));
    }
    bones[n] = worst;
  }
  return { max: Math.max(1, ...Object.values(bones)), bones };
}

export interface CatAnatomyReport {
  look: CatAnatomyLook;
  /** Every row's value by measure id (null: the row does not apply to this look, or could not be measured). */
  values: Record<string, number | null>;
  detail: Record<string, unknown>;
}

/** Every row of GAME.md "Cat anatomy" for a look. */
export function catAnatomyReport(look: CatAnatomyLook): CatAnatomyReport {
  const r = rigOf(look);
  const values: Record<string, number | null> = {};
  const detail: Record<string, unknown> = {};
  const stats = r.model.stats();
  values.bones_spine = SPINE.length;
  values.bones_neck = NECK.length;
  const bend = bendStretch(r);
  values.skin_bend_stretch = bend.max;
  detail.bend = bend.bones;
  values.triangles = stats.triangles;
  values.draw_calls = stats.drawCalls;
  // The standing idle (the loaf tabby lies: its awake loaf for the head and eyes).
  const stand = frameOf(r, stillPose(look, 'stand'));
  const st = staticOf(r, stand);
  detail.stand = st;
  const eyes = eyesOf(r, stand);
  values.eye_aspect = r4(eyes.aspect);
  values.eye_tilt = r4(eyes.tilt);
  values.eye_proud = r4(eyes.proud);
  values.eye_white_share = r4(eyes.white);
  const W = withersOf(stand.mesh, stand.shoulderZ);
  // Head and face: the cheeks (from the eyes down to the mouth) against the cranium (over the eyes).
  {
    const hh = headHeight(stand.mesh);
    const cheek = headWidthIn(stand.mesh, stand.eyeY - hh * 0.35, stand.eyeY, true);
    const cran = headWidthIn(stand.mesh, stand.eyeY + hh * 0.08, stand.eyeY + hh * 0.4);
    values.head_wedge = r4(cheek / cran);
    detail.head = { height: r4(hh), cheek: r4(cheek), cranium: r4(cran) };
  }
  if (look === 'tabby') {
    // The loaf lies on its belly: only the rig, the skin, the eyes and the budget apply.
    values.withers_height = null;
    return { look, values, detail };
  }
  values.withers_height = st.withers;
  values.neck_narrow_ratio = st.neckThick !== null && st.headHeight ? r4(st.neckThick / st.headHeight) : null;
  values.neck_angle_idle = st.neckAngle;
  values.eye_height_idle = st.eyeHeight;
  values.chest_low = st.chestLow;
  values.loin_tuck = st.loinTuck;
  values.croup = st.croup;
  values.body_length = st.bodyLength;
  values.blade_ridge = st.bladeRise;
  values.elbow_vs_chest = st.elbow;
  {
    const hk = ['L', 'R'].map((s) => jointAngle(jointW(r, `knee${s}`), jointW(r, `hock${s}`), toeW(r, `${s}H` as LegId)));
    values.hock_angle = r4((hk[0]! + hk[1]!) / 2);
    const sh = jointW(r, 'shoulderL');
    values.paw_aspect = r4(pawAspect(stand.mesh, 1, W.y * 0.12, sh[2] - 0.02 * r.model.look.scale));
  }
  // The walk: one cycle in 16 frames. The withers point is the standing withers vertex carried by the skin.
  {
    const head: number[] = [];
    const wy: number[] = [];
    const yaw: number[] = [];
    const ang: number[] = [];
    const eye: number[] = [];
    const blade: number[] = [];
    for (let k = 0; k < 16; k++) {
      const p = gaitPose(look, moveInput(look, 'walk', k / 16));
      const f = frameOf(r, p);
      const wv = vtx(f.mesh, W.index);
      head.push(f.head[1]);
      wy.push(wv[1]);
      yaw.push(SPINE.reduce((s, n) => s + yawOf(p, n), 0));
      ang.push(neckAngle({ y: wv[1], z: wv[2] }, yz(f.head)));
      eye.push(f.eyeY / W.y);
      const b = bladesOf(f.mesh, f.shoulderZ, f.shoulderX);
      blade.push(b.left - b.right);
    }
    values.walk_head_bob = r4(bobRatio(head, wy));
    values.walk_spine_yaw = r4(rangeOf(yaw) * DEG);
    values.walk_blade_swing = r4(rangeOf(blade));
    values.neck_angle_walk = r4(ang.reduce((a, b) => a + b, 0) / ang.length);
    values.eye_height_walk = r4(eye.reduce((a, b) => a + b, 0) / eye.length);
    detail.walk = { headBob: r4(rangeOf(head)), withersBob: r4(rangeOf(wy)) };
  }
  // The run (rotary gallop): each spine bone's own pitch through a cycle.
  {
    const series = SPINE.map(() => [] as number[]);
    for (let k = 0; k < 24; k++) {
      const p = gaitPose(look, moveInput(look, 'run', k / 24));
      SPINE.forEach((n, i) => series[i]!.push(pitchOf(p, n)));
    }
    const ps = pitchShare(series);
    values.run_spine_pitch_range = r4(ps.range);
    values.run_spine_max_share = r4(ps.maxShare);
    detail.run = { shares: Object.fromEntries(SPINE.map((n, i) => [n, r4(ps.shares[i] ?? 0)])) };
  }
  // P6-076 the jump: the summed spine pitch through the coil (prep), the flight and the landing (a level leap); the skull's
  // world pitch stays steady and the head leads the chest in every frame.
  {
    const J = { kind: 'leap' as const, rise: 0, dist: 1.2 };
    const frames: CatBodyInput[] = [];
    for (let k = 0; k <= 8; k++) frames.push(input(look, { mode: 'prep', t: k / 8, jump: J }));
    for (let k = 0; k <= 12; k++) frames.push(input(look, { mode: 'air', t: k / 12, vy: 1 - (2 * k) / 12, jump: J }));
    for (let k = 0; k <= 10; k++) frames.push(input(look, { mode: 'land', t: k / 10, jump: J }));
    const series = SPINE.map(() => [] as number[]);
    const headCum: number[] = [];
    const lead: number[] = [];
    const G = gaitRig(r.model.look.rig);
    let coil = 0;
    let stretch = 0;
    let press = 0;
    for (let i = 0; i < frames.length; i++) {
      const inp = frames[i] as CatBodyInput;
      const p = gaitPose(look, inp);
      SPINE.forEach((n, j) => series[j]!.push(pitchOf(p, n)));
      const sum = SPINE.reduce((a, n) => a + pitchOf(p, n), 0) * DEG;
      if (inp.mode === 'prep') coil = Math.max(coil, sum);
      if (inp.mode === 'air') stretch = Math.min(stretch, sum);
      if (inp.mode === 'land') press = Math.max(press, sum);
      const fk = spineFk(G, p);
      headCum.push(fk.head.cum);
      lead.push(fk.head.z - fk.spine4.z);
    }
    const ps = pitchShare(series);
    values.jump_spine_pitch_range = r4(ps.range);
    values.jump_spine_max_share = r4(ps.maxShare);
    values.jump_coil = r4(coil);
    values.jump_stretch = r4(stretch);
    values.land_compress = r4(press);
    values.jump_head_pitch_range = r4(rangeOf(headCum) * DEG);
    values.jump_head_lead = r4(Math.min(...lead) / (W.y / r.model.look.scale));
    detail.jump = { shares: Object.fromEntries(SPINE.map((n, i) => [n, r4(ps.shares[i] ?? 0)])) };
  }
  // The stalk, a quarter into its cycle.
  {
    const f = frameOf(r, gaitPose(look, moveInput(look, 'stalk', 0.25)));
    const w = withersOf(f.mesh, f.shoulderZ);
    const wv = vtx(f.mesh, W.index);
    values.neck_angle_stalk = r4(neckAngle({ y: wv[1], z: wv[2] }, yz(f.head)));
    values.stalk_head_vs_withers = r4((f.head[1] - wv[1]) / W.y);
    values.stalk_blade_rise = r4(bladesOf(f.mesh, f.shoulderZ, f.shoulderX).rise);
    const tr = trunkOf(f.mesh, f.shoulderZ, f.hipZ);
    values.stalk_belly = r4(Math.min(tr.chestLow, tr.loinLow) / W.y);
    detail.stalk = { withers: r4(w.y), head: r4(f.head[1]) };
  }
  // The ambush crouch.
  {
    const f = frameOf(r, stillPose(look, 'crouch'));
    const wv = vtx(f.mesh, W.index);
    values.neck_angle_crouch = r4(neckAngle({ y: wv[1], z: wv[2] }, yz(f.head)));
  }
  // Walking at 2 rad/s to the left: the spine's summed yaw into the turn, the head's lead over the chest (neck and head yaw).
  {
    let sp = 0;
    let lead = 0;
    const N = 8;
    for (let k = 0; k < N; k++) {
      const p = gaitPose(look, moveInput(look, 'walk', k / N, { turn: 2 }));
      sp += SPINE.reduce((s, n) => s + yawOf(p, n), 0);
      lead += [...NECK, 'head'].reduce((s, n) => s + yawOf(p, n), 0);
    }
    values.turn_spine_yaw = r4((sp / N) * DEG);
    values.turn_head_lead = r4((lead / N) * DEG);
  }
  // A head look 0.8 rad to the left, standing: how each bone's yaw changes.
  {
    const a = gaitPose(look, input(look, { mode: 'stand' }));
    const b = gaitPose(look, input(look, { mode: 'stand', look: { yaw: 0.8, pitch: 0 } }));
    const delta: Record<string, number> = {};
    for (const n of ['hips', ...SPINE, ...NECK, 'head']) delta[n] = yawOf(b, n) - yawOf(a, n);
    const ls = lookSpread(delta, NECK, UPPER);
    values.look_neck_share = r4(ls.neck);
    values.look_spine_share = r4(ls.upper);
  }
  detail.bones = { spine: SPINE, neck: NECK, upper: UPPER, tail: CAT_TAIL_BONES };
  return { look, values, detail };
}

/** `debug.region('catAnatomy', args)`: the whole report, or one pose's or one gait frame's static measures. */
export function catAnatomyCommand(a: Record<string, unknown>): unknown {
  const look = a['look'];
  if (look !== 'shiro' && look !== 'kit_shiro' && look !== 'market' && look !== 'tabby') return { error: 'look must be shiro, kit_shiro, market or tabby' };
  const r = rigOf(look);
  if (typeof a['pose'] === 'string') return { look, pose: a['pose'], ...staticOf(r, frameOf(r, stillPose(look, a['pose']))) };
  const gait = a['gait'];
  if (gait === 'walk' || gait === 'stalk' || gait === 'run') {
    if (look === 'tabby') return { error: 'the loaf tabby has no gait' };
    const ph = typeof a['phase'] === 'number' ? a['phase'] : 0;
    return { look, gait, phase: ph, ...staticOf(r, frameOf(r, gaitPose(look, moveInput(look, gait, ph)))) };
  }
  return catAnatomyReport(look);
}
