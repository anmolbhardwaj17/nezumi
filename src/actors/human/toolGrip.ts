import * as THREE from 'three';
import type { HumanPose } from './gait';
import { neutralPose } from './gait';
import type { HumanVariant } from './params';
import { toolShaft } from './items';
import { PoseFrames, reachArm, type ArmShape } from './poseFk';

/**
 * P4-014: the second hand on a long tool (the priest's bamboo broom, the attendant's deck brush). The tool is part of the body mesh
 * and rides on the right hand bone, so where its shaft is now follows from the right hand: the shaft point `twoHand` m up from the
 * fist in the hold pose, carried by the right hand's motion from the hold pose to the pose now. The left arm then reaches its palm
 * there (`reachArm`, damped least squares from a fixed rest shape, so the same pose always gives the same arm). Rig space, the
 * canonical 1.70 m body.
 */
const LEFT_REST: ArmShape = { arm: 0.75, ab: -0.15, elbow: 1.1, twist: 0 };

export class ToolGrip {
  private readonly point: THREE.Vector3;
  private readonly f = new PoseFrames();
  private readonly m = new THREE.Matrix4();
  private readonly inv = new THREE.Matrix4();
  readonly target = new THREE.Vector3();
  /** The palm's distance to the shaft point after the last solve (m). */
  err = 0;

  private constructor(holdHand: THREE.Matrix4, point: THREE.Vector3) {
    this.point = point;
    this.inv.copy(holdHand).invert();
  }

  /** A grip for the variant's right hand tool, or null when it holds none with two hands. */
  static for(v: HumanVariant): ToolGrip | null {
    const along = v.twoHand;
    const hold = v.holdR;
    if (!along || !hold?.item) return null;
    const shaft = toolShaft('R', hold.item, hold.pose);
    if (!shaft) return null;
    const p = neutralPose();
    p.armR = hold.pose.arm;
    p.abR = hold.pose.ab;
    p.elbowR = hold.pose.elbow;
    const f = new PoseFrames().update(p);
    // The left palm closes round the shaft from his body side: a little toward the body's middle.
    const point = shaft.grip.clone().addScaledVector(shaft.up, along).add(new THREE.Vector3(0.02, 0, 0));
    return new ToolGrip(f.handR.clone(), point);
  }

  /** Puts the left palm on the shaft for pose `p` (rig space keys), blended in by `w` (0 keeps the left arm as solved). */
  apply(p: HumanPose, w: number): void {
    if (w <= 1e-3) return;
    const f = this.f.update(p);
    this.m.multiplyMatrices(f.handR, this.inv);
    this.target.copy(this.point).applyMatrix4(this.m);
    const base = { arm: p.armL, ab: p.abL, elbow: p.elbowL, twist: p.twistL };
    p.armL = LEFT_REST.arm;
    p.abL = LEFT_REST.ab;
    p.elbowL = LEFT_REST.elbow;
    p.twistL = 0;
    this.err = reachArm(p, 'L', this.target, f, LEFT_REST, 20);
    p.armL = base.arm + (p.armL - base.arm) * w;
    p.abL = base.ab + (p.abL - base.ab) * w;
    p.elbowL = base.elbow + (p.elbowL - base.elbow) * w;
    p.twistL = base.twist + (p.twistL - base.twist) * w;
  }
}
