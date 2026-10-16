import * as THREE from 'three';
import type { HumanPose } from './gait';
import { BODY } from './params';
import { REST } from './skeleton';

/**
 * P2B-031: forward kinematics of a `HumanPose` in the rig frame (the canonical 1.70 m body, z forward, +x the human's left),
 * mirroring `HumanModel.applyPose` bone by bone, and a small numeric IK that points one arm's hand at a target. Pure math (three's
 * matrices, no scene): the idle layer uses it to put a hand on a counter, a cap or the neck, and tests use it to check that an
 * arm stays outside the body.
 */

export type ArmSide = 'L' | 'R';

const ONE = new THREE.Vector3(1, 1, 1);
const tq = new THREE.Quaternion();
const te = new THREE.Euler();
const tv = new THREE.Vector3();
const tm = new THREE.Matrix4();

/** out = parent * T(p) * R(euler). */
function child(parent: THREE.Matrix4, px: number, py: number, pz: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder, out: THREE.Matrix4): THREE.Matrix4 {
  tq.setFromEuler(te.set(rx, ry, rz, order));
  tm.compose(tv.set(px, py, pz), tq, ONE);
  return out.multiplyMatrices(parent, tm);
}

const d = (a: readonly number[], b: readonly number[]): [number, number, number] => [(a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number), (a[2] as number) - (b[2] as number)];
const SPINE = d(REST.spine, REST.pelvis);
const CHEST = d(REST.chest, REST.spine);
const HEAD = d(REST.head, REST.chest);
const ARM_L = d(REST.armL, REST.chest);
const ARM_R = d(REST.armR, REST.chest);
const TOWEL = d(REST.towel, REST.coatFL);

/** The frames of one pose (rig space). `update` recomputes them all; the arm frames come from the pose's arm keys. */
export class PoseFrames {
  readonly hips = new THREE.Matrix4();
  readonly pelvis = new THREE.Matrix4();
  readonly spine = new THREE.Matrix4();
  readonly chest = new THREE.Matrix4();
  readonly head = new THREE.Matrix4();
  readonly coatFL = new THREE.Matrix4();
  /** The towel bone at its rest offset under `coatFL` (where the cook's towel hangs). */
  readonly towelRest = new THREE.Matrix4();
  readonly armL = new THREE.Matrix4();
  readonly foreL = new THREE.Matrix4();
  readonly handL = new THREE.Matrix4();
  readonly armR = new THREE.Matrix4();
  readonly foreR = new THREE.Matrix4();
  readonly handR = new THREE.Matrix4();

  update(p: HumanPose): this {
    this.hips.makeTranslation((REST.hips[0] as number) + p.hipsX, (REST.hips[1] as number) + p.hipsY, (REST.hips[2] as number) + p.hipsZ);
    child(this.hips, 0, 0, 0, p.pelvisPitch, p.pelvisYaw, p.pelvisRoll, 'YXZ', this.pelvis);
    child(this.pelvis, SPINE[0], SPINE[1], SPINE[2], p.spinePitch, p.spineYaw, p.spineRoll, 'YXZ', this.spine);
    child(this.spine, CHEST[0], CHEST[1], CHEST[2], p.chestPitch, p.chestYaw, p.chestRoll, 'YXZ', this.chest);
    child(this.chest, HEAD[0], HEAD[1], HEAD[2], p.headPitch, p.headYaw, p.headRoll, 'YXZ', this.head);
    child(this.pelvis, 0, 0, 0, p.coatFL, p.coatYaw, p.coatRoll, 'XYZ', this.coatFL);
    child(this.coatFL, TOWEL[0], TOWEL[1], TOWEL[2], 0, 0, 0, 'XYZ', this.towelRest);
    this.arm(p, 'L');
    this.arm(p, 'R');
    return this;
  }

  /** Recomputes one arm only (after the IK changed its keys). */
  arm(p: HumanPose, side: ArmSide): void {
    const L = side === 'L';
    const o = L ? ARM_L : ARM_R;
    const upper = L ? this.armL : this.armR;
    const fore = L ? this.foreL : this.foreR;
    const hand = L ? this.handL : this.handR;
    child(this.chest, o[0], o[1], o[2], L ? -p.armL : -p.armR, L ? p.twistL : -p.twistR, L ? p.abL : -p.abR, 'XZY', upper);
    child(upper, 0, -BODY.upperArm, 0, L ? -p.elbowL : -p.elbowR, 0, 0, 'XYZ', fore);
    child(fore, 0, -BODY.foreArm, 0, 0, 0, 0, 'XYZ', hand);
  }

  /** A point in a frame's local space, to rig space. */
  static point(m: THREE.Matrix4, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(x, y, z).applyMatrix4(m);
  }
}

/** Where the palm closes, below the wrist along the hand (m). */
export const PALM = 0.065;

const PALM_TIP = new THREE.Vector3(0, -PALM, 0);

/** Rig space position of a point in a hand's frame (default: the palm). */
export function palmOf(f: PoseFrames, side: ArmSide, out: THREE.Vector3, tip: THREE.Vector3 = PALM_TIP): THREE.Vector3 {
  return PoseFrames.point(side === 'L' ? f.handL : f.handR, tip.x, tip.y, tip.z, out);
}

/** Joint limits of the arm keys the IK may use. */
const LIMITS: ReadonlyArray<readonly [number, number]> = [
  [-1.2, 2.9],
  [-0.6, 1.95],
  [0.05, 2.55],
  [-1.3, 1.3],
];
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

type ArmKey = 'armL' | 'abL' | 'elbowL' | 'twistL' | 'armR' | 'abR' | 'elbowR' | 'twistR';
const keys = (side: ArmSide): readonly ArmKey[] => (side === 'L' ? ['armL', 'abL', 'elbowL', 'twistL'] : ['armR', 'abR', 'elbowR', 'twistR']);

/** An arm shape: shoulder swing, abduction, elbow and twist (radians). */
export interface ArmShape {
  arm: number;
  ab: number;
  elbow: number;
  twist?: number;
  /** Keep the twist at `twist` (a 3 joint arm: the elbow sits where the shoulder swing puts it). */
  lockTwist?: boolean;
}

const ikP = new THREE.Vector3();
const ikQ = new THREE.Vector3();
const J = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/**
 * Points `side`'s palm at `target` (rig space) by changing only that arm's swing, abduction, elbow and twist: damped least
 * squares on a numeric Jacobian, starting from the pose's own arm and pulled gently toward `rest` (a natural elbow), within
 * joint limits. `f` must be up to date for the pose's torso; its arm frames are updated. Returns the palm's distance to the
 * target (m).
 */
export function reachArm(p: HumanPose, side: ArmSide, target: THREE.Vector3, f: PoseFrames, rest: ArmShape | null = null, iterations = 10, tip: THREE.Vector3 = PALM_TIP): number {
  const ks = keys(side);
  const n = rest?.lockTwist ? 3 : 4;
  const restV = rest ? [rest.arm, rest.ab, rest.elbow, rest.twist ?? 0] : null;
  const h = 1e-4;
  const m = new Array<number>(n * n);
  const b = new Array<number>(n);
  for (let it = 0; it < iterations; it++) {
    f.arm(p, side);
    palmOf(f, side, ikP, tip);
    const ex = target.x - ikP.x;
    const ey = target.y - ikP.y;
    const ez = target.z - ikP.z;
    if (Math.hypot(ex, ey, ez) < 5e-4) break;
    for (let j = 0; j < n; j++) {
      const k = ks[j] as ArmKey;
      const v = p[k];
      p[k] = v + h;
      f.arm(p, side);
      palmOf(f, side, ikQ, tip);
      p[k] = v;
      (J[j] as THREE.Vector3).subVectors(ikQ, ikP).multiplyScalar(1 / h);
    }
    // (J^T J + l I) dq = J^T e + w (rest - q): damped least squares with a soft pull toward the rest arm.
    const l = 0.004;
    const w = 0.0008;
    for (let r = 0; r < n; r++) {
      const jr = J[r] as THREE.Vector3;
      for (let c = 0; c < n; c++) m[r * n + c] = jr.dot(J[c] as THREE.Vector3) + (r === c ? l + (restV ? w : 0) : 0);
      b[r] = jr.x * ex + jr.y * ey + jr.z * ez + (restV ? w * ((restV[r] as number) - p[ks[r] as ArmKey]) : 0);
    }
    const dq = solveN(m, b, n);
    for (let j = 0; j < n; j++) {
      const k = ks[j] as ArmKey;
      const lim = LIMITS[j] as readonly [number, number];
      p[k] = clamp(p[k] + clamp(dq[j] as number, -0.5, 0.5), lim[0], lim[1]);
    }
  }
  f.arm(p, side);
  palmOf(f, side, ikP, tip);
  return ikP.distanceTo(target);
}

/** Solves an n x n system (row major, Gaussian elimination with partial pivoting); a singular one gives zeros. */
function solveN(m: number[], b: number[], n: number): number[] {
  const a = m.slice();
  const x = b.slice();
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r * n + c] as number) > Math.abs(a[piv * n + c] as number)) piv = r;
    if (Math.abs(a[piv * n + c] as number) < 1e-12) return new Array<number>(n).fill(0);
    if (piv !== c) {
      for (let k = 0; k < n; k++) [a[c * n + k], a[piv * n + k]] = [a[piv * n + k] as number, a[c * n + k] as number];
      [x[c], x[piv]] = [x[piv] as number, x[c] as number];
    }
    for (let r = c + 1; r < n; r++) {
      const f = (a[r * n + c] as number) / (a[c * n + c] as number);
      for (let k = c; k < n; k++) a[r * n + k] = (a[r * n + k] as number) - f * (a[c * n + k] as number);
      x[r] = (x[r] as number) - f * (x[c] as number);
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r] as number;
    for (let k = r + 1; k < n; k++) s -= (a[r * n + k] as number) * (out[k] as number);
    out[r] = s / (a[r * n + r] as number);
  }
  return out;
}
