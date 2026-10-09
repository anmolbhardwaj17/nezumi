import * as THREE from 'three';
import type { Vec3 } from './feet';
import type { RatSkeletonDef } from './skeleton';

/**
 * Leg IK for the rat (P2-054). Runs after the gait, the clips and `writeBones`, before the head look at: each leg's chain
 * (front: upper arm, forearm, paw; hind: thigh, shin, foot, toes) is solved so the foot's contact point lands exactly on
 * the point the foot planner gives, with the hand or hind foot flat on the local ground (its normal) and turned to the
 * foot's heading. When the leg would have to stretch past its length the heel (or palm) peels up about the contact point
 * first (a digitigrade toe off), so the contact stays put. Knees and elbows bend backward like the standing pose (the
 * lower bone folds forward of the upper one), in the plane of the leg's own splay.
 *
 * Rest bones carry no rotation and the rig frame is +x left, +y up, +z forward, so a bone's rest frame is the rig frame
 * and "flat" is the rig's own orientation turned onto the ground. Everything is solved in world space and written as
 * local quaternions, blended with whatever the layers below wrote by `weight`.
 */

export interface LegDef {
  upper: string;
  lower: string;
  end: string;
  toes: string | null;
  front: boolean;
  /** Contact point relative to the end bone's head (rig units, rest frame) and its rest height over the floor. */
  contact: THREE.Vector3;
  contactY: number;
  /** Rest contact point in rig space (the home spot is this in the standing pose). */
  contactRest: THREE.Vector3;
  L1: number;
  L2: number;
  /** Rest directions of the upper and lower bone (rig frame, unit). */
  dirU: THREE.Vector3;
  dirL: THREE.Vector3;
  /** Largest heel or palm lift (rad). */
  maxLift: number;
}

/** Contact points (rig space, rest pose): the front pad under the knuckles, the hind ball of the foot. */
export const CONTACT = { frontZ: 0.011, frontY: 0.0005, hindAtToes: true } as const;
/** Legs never stretch past this share of their length (a fully straight knee looks locked and pops). */
export const REACH = 0.985;

export function legDefs(skel: RatSkeletonDef): LegDef[] {
  const bone = (n: string): RatSkeletonDef['bones'][number] => {
    const b = skel.bones.find((q) => q.name === n);
    if (!b) throw new Error(`rat rig has no bone ${n}`);
    return b;
  };
  const v = (a: readonly number[]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);
  const out: LegDef[] = [];
  for (const [s, front] of [
    ['L', true],
    ['R', true],
    ['L', false],
    ['R', false],
  ] as const) {
    const names = front ? [`upperArm${s}`, `forearm${s}`, `paw${s}`] : [`thigh${s}`, `shin${s}`, `foot${s}`];
    const [u, l, e] = names.map(bone) as [RatSkeletonDef['bones'][number], RatSkeletonDef['bones'][number], RatSkeletonDef['bones'][number]];
    const head = v(e.head);
    let contactRest: THREE.Vector3;
    if (front) contactRest = new THREE.Vector3(e.head[0], CONTACT.frontY, e.head[2] + CONTACT.frontZ);
    else contactRest = v(bone(`toes${s}`).head);
    out.push({
      upper: u.name,
      lower: l.name,
      end: e.name,
      toes: front ? null : `toes${s}`,
      front,
      contact: contactRest.clone().sub(head),
      contactY: contactRest.y,
      contactRest,
      L1: v(l.head).distanceTo(v(u.head)),
      L2: head.distanceTo(v(l.head)),
      dirU: v(l.head).sub(v(u.head)).normalize(),
      dirL: head.clone().sub(v(l.head)).normalize(),
      maxLift: front ? 1.0 : 1.25,
    });
  }
  return out;
}

export interface LegTarget {
  /** Contact point (world) where the foot's contact sits (the planner's point; the contact height is added here). */
  pos: Vec3;
  /** Ground normal (world, unit). */
  normal: Vec3;
  /** Foot heading (world yaw). */
  yaw: number;
  /** Foot forward (world), in place of `yaw` (P2-081: feet on a wall, where a heading has no meaning). */
  fwd?: Vec3;
  /** Least heel or palm lift (rad). */
  lift: number;
  /** Planted (toes lie flat) or swinging (toes curl with the foot). */
  stance: boolean;
  /** Toe curl in the swing (rad). */
  curl?: number;
  /** 0..1: how much the toes still lie flat on the ground (1 planted, easing to 0 just after lift off, so they peel up). */
  toeFlat?: number;
}

export interface LegBones {
  upper: THREE.Bone;
  lower: THREE.Bone;
  end: THREE.Bone;
  toes: THREE.Bone | null;
}

const X = new THREE.Vector3(1, 0, 0);

/** Rotation taking the rest frame (direction d0, side x0) onto the world frame (d1, x1). */
function frameRotation(d0: THREE.Vector3, x0: THREE.Vector3, d1: THREE.Vector3, x1: THREE.Vector3, out: THREE.Quaternion, m0: THREE.Matrix4, m1: THREE.Matrix4, t: THREE.Vector3[]): THREE.Quaternion {
  const [a, b, c, d] = t as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  a.copy(x0).addScaledVector(d0, -x0.dot(d0)).normalize();
  b.crossVectors(d0, a);
  m0.makeBasis(a, d0, b);
  c.copy(x1).addScaledVector(d1, -x1.dot(d1)).normalize();
  d.crossVectors(d1, c);
  m1.makeBasis(c, d1, d);
  m1.multiply(m0.transpose());
  return out.setFromRotationMatrix(m1);
}

/**
 * Solves one leg toward `t` and blends the result over the current local rotations by `weight`. Returns the strain: the
 * distance the leg would need over its usable length (above 1 the contact cannot be reached and drifts).
 */
export class LegSolver {
  private readonly q = Array.from({ length: 9 }, () => new THREE.Quaternion());
  private readonly v = Array.from({ length: 12 }, () => new THREE.Vector3());
  private readonly scratch = Array.from({ length: 4 }, () => new THREE.Vector3());
  private readonly m0 = new THREE.Matrix4();
  private readonly m1 = new THREE.Matrix4();
  private readonly basis = new THREE.Matrix4();
  private readonly scaleV = new THREE.Vector3();
  /** After `solve`: how far the girdle would have to drop (world m) for the leg to reach its contact. */
  need = 0;
  /** After `solve`: reach left as a share of the leg (negative: out of reach even with the heel fully up). */
  margin = 1;

  solve(def: LegDef, b: LegBones, t: LegTarget, weight: number): number {
    const [J, W, K, C, side, u, pole, tmp, fwd, up, left, r] = this.v as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const [parentQ, flat, endQ, upperQ, lowerQ, toesQ, local, liftQ] = this.q as [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
    const parent = b.upper.parent as THREE.Object3D;
    parent.getWorldQuaternion(parentQ);
    b.upper.getWorldPosition(J);
    b.upper.matrixWorld.decompose(tmp, local, this.scaleV);
    const s = this.scaleV.x;
    const L1 = def.L1 * s;
    const L2 = def.L2 * s;
    const Lmax = (L1 + L2) * REACH;
    // Flat foot frame: up is the ground normal, forward the foot's heading laid on the ground, left = up x forward.
    up.set(t.normal.x, t.normal.y, t.normal.z).normalize();
    if (t.fwd) fwd.set(t.fwd.x, t.fwd.y, t.fwd.z);
    else fwd.set(Math.sin(t.yaw), 0, Math.cos(t.yaw));
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    left.crossVectors(up, fwd);
    this.basis.makeBasis(left, up, fwd);
    flat.setFromRotationMatrix(this.basis);
    // The contact point sits its rest height over the ground, along the normal.
    C.set(t.pos.x, t.pos.y, t.pos.z).addScaledVector(up, def.contactY * s);
    // Heel (palm) lift about the contact: the least that keeps the leg inside its reach, at least t.lift.
    const wristAt = (a: number, out: THREE.Vector3): THREE.Vector3 => {
      liftQ.setFromAxisAngle(X, a);
      endQ.copy(flat).multiply(liftQ);
      r.copy(def.contact).multiplyScalar(-s).applyQuaternion(endQ);
      return out.copy(C).add(r);
    };
    let a = Math.max(0, Math.min(def.maxLift, t.lift));
    wristAt(a, W);
    let dist = W.distanceTo(J);
    // Reach left (share of the leg): how much closer the girdle could still get... or how far it may still move away
    // before even the highest heel lift cannot keep the contact. The planner lifts a trailing foot before it runs out.
    this.margin = (Lmax - dist) / Lmax;
    if (dist > Lmax) {
      let dMin = dist;
      for (let k = 1; k <= 8; k++) dMin = Math.min(dMin, wristAt(a + ((def.maxLift - a) * k) / 8, tmp).distanceTo(J));
      this.margin = (Lmax - dMin) / Lmax;
      // Lifting the heel brings the wrist (heel) toward the hip when the hip is above and ahead or behind; search up.
      let best = a;
      let bestD = dist;
      const steps = 12;
      for (let k = 1; k <= steps; k++) {
        const ak = a + ((def.maxLift - a) * k) / steps;
        const d = wristAt(ak, tmp).distanceTo(J);
        if (d < bestD) {
          bestD = d;
          best = ak;
        }
        if (d <= Lmax) {
          // Refine between the last two samples.
          let lo = a + ((def.maxLift - a) * (k - 1)) / steps;
          let hi = ak;
          for (let it = 0; it < 6; it++) {
            const mid = (lo + hi) / 2;
            if (wristAt(mid, tmp).distanceTo(J) <= Lmax) hi = mid;
            else lo = mid;
          }
          best = hi;
          bestD = wristAt(hi, tmp).distanceTo(J);
          break;
        }
      }
      a = best;
      wristAt(a, W);
      dist = bestD;
    }
    const strain = dist / Lmax;
    // How far the girdle would have to come down for the leg to reach (world m, 0 when it reaches).
    if (dist > Lmax) {
      const dy = J.y - W.y;
      const hz = Math.hypot(J.x - W.x, J.z - W.z);
      // Out of reach sideways or along: coming down does not help, the foot lifts early instead.
      this.need = hz < Lmax ? Math.max(0, dy - Math.sqrt(Lmax * Lmax - hz * hz)) : 0;
    } else this.need = 0;
    const endWorld = this.q[8] as THREE.Quaternion;
    endWorld.copy(endQ);
    // Two bone solve in the leg's plane: the side axis is the upper bone's own x (splay included), the knee goes back.
    u.copy(W).sub(J);
    const d0 = u.length();
    if (d0 < 1e-9) return strain;
    u.multiplyScalar(1 / d0);
    const d = Math.min(Lmax, Math.max(Math.abs(L1 - L2) + 1e-6, d0));
    side.copy(X).applyQuaternion(local);
    side.addScaledVector(u, -side.dot(u));
    if (side.lengthSq() < 1e-10) side.copy(left);
    side.normalize();
    pole.crossVectors(side, u).normalize();
    const a1 = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a1 * a1));
    K.copy(J).addScaledVector(u, a1).addScaledVector(pole, h);
    W.copy(J).addScaledVector(u, d);
    tmp.copy(K).sub(J).normalize();
    frameRotation(def.dirU, X, tmp, side, upperQ, this.m0, this.m1, this.scratch);
    tmp.copy(W).sub(K).normalize();
    frameRotation(def.dirL, X, tmp, side, lowerQ, this.m0, this.m1, this.scratch);
    // Toes lie flat on the ground while planted; in the swing they curl down a little off the foot.
    if (b.toes) {
      if (t.stance) toesQ.copy(flat);
      else {
        toesQ.copy(endWorld).multiply(liftQ.setFromAxisAngle(X, t.curl ?? 0));
        // A heel the leg had to lift further than asked (out of reach) would tip the toes into the ground: they lie flat.
        const forced = Math.max(0, a - Math.max(0, t.lift)) / 0.25;
        const tf = Math.max(t.toeFlat ?? 0, Math.min(1, forced));
        if (tf > 0) toesQ.slerp(flat, Math.min(1, tf));
      }
    }
    // World to local: each bone's rotation under its parent's.
    const w = Math.max(0, Math.min(1, weight));
    local.copy(parentQ).invert().multiply(upperQ);
    b.upper.quaternion.slerp(local, w);
    local.copy(upperQ).invert().multiply(lowerQ);
    b.lower.quaternion.slerp(local, w);
    local.copy(lowerQ).invert().multiply(endWorld);
    b.end.quaternion.slerp(local, w);
    if (b.toes) {
      local.copy(endWorld).invert().multiply(toesQ);
      b.toes.quaternion.slerp(local, w);
    }
    return strain;
  }
}

/** The contact point of leg `def` from the current (posed) bones, world space. */
export function contactWorld(def: LegDef, end: THREE.Bone, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(def.contact).applyMatrix4(end.matrixWorld);
}
