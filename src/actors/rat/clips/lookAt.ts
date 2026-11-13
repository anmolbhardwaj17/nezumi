import * as THREE from 'three';
import { HEAD_SHARES } from './rig';

/**
 * Head and neck look at (P2-053 layer order, TECH.md "Rat rig"): runs after the gait and the clips, so a clip that masks
 * the head out (or keeps it with `look` 1) still lets the head turn toward a sound while the body keeps its pose. The
 * target is a world point; the turn is measured in the frame of the spine bone the neck hangs off, clamped (GAME.md "Rat
 * anatomy": 75 degrees yaw, 40 degrees pitch), eased (90% within 0.3 s), spread over neck0, neck1 and the skull.
 * P2-055 decides what the rat looks at; this is the layer it drives.
 */
export const LOOK = {
  maxYaw: (75 * Math.PI) / 180,
  maxPitch: (40 * Math.PI) / 180,
  /** 90% of the way in 0.27 s (inside the 0.3 s target with a frame to spare): tau = 0.27 / ln 10. */
  tau: 0.27 / Math.LN10,
  /** Targets farther than this (m, world, at scale 1) are ignored. */
  range: 2.5,
  /** Yaw shares over the last two spine bones, neck0, neck1 and the skull (sum 1). */
  yawShares: [0.12, 0.18, 0.2, 0.22, 0.28] as readonly number[],
} as const;

export interface LookRig {
  readonly rig: THREE.Object3D;
  readonly params: { scale: number };
  bone(name: string): THREE.Bone;
  readonly skeletonDef: { spine: readonly string[]; neck: readonly string[] };
}

export class HeadLook {
  /** World point to look at, or null to look where the pose says. */
  target: THREE.Vector3 | null = null;
  /** The eased extra turn (rad) on top of the pose's own head: yaw and pitch in the frame of the neck's spine bone. */
  yaw = 0;
  pitch = 0;
  strength = 0;
  /**
   * Eyes first (P2-073 glances): the head takes only the part of the turn beyond `lead` rad (the eyes cover the rest); a
   * target within `lead` of straight ahead does not turn the head at all. 0 (the default) turns the head all the way.
   */
  lead = 0;
  /**
   * P7-226 glance controls, set by the owner each frame (`reset` restores them): `weight` scales how far the strength
   * eases in (a glance's envelope, 0..1), `gain` the share of the angle the head takes (the eyes cover the rest) and
   * `limit` the most the head yaws (rad, under `LOOK.maxYaw`).
   */
  weight = 1;
  gain = 1;
  limit: number = LOOK.maxYaw;
  private readonly v = new THREE.Vector3();
  private readonly f = new THREE.Vector3();
  private readonly inv = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');

  /**
   * Eases toward the target and turns the head bones. Call after the body and head bones are written (gait or clip);
   * the look is a DELTA on top of that head pose (P2-053 verifier: replacing it threw away a clip's head pitch and
   * stretched the neck), spread over neck0, neck1 and the skull. `allow` is the pose's `look`.
   */
  apply(model: LookRig, dt: number, allow: number): void {
    const spine = model.skeletonDef.spine;
    const parent = model.bone(spine[spine.length - 1] as string);
    const neck0 = model.bone(model.skeletonDef.neck[0] as string);
    const skull = model.bone('skull');
    let want = 0;
    let wy = 0;
    let wp = 0;
    if (this.target) {
      model.rig.updateMatrixWorld(true);
      const dist = this.target.distanceTo(neck0.getWorldPosition(this.v));
      if (dist < LOOK.range * model.params.scale && dist > 1e-4) {
        this.inv.copy(parent.matrixWorld).invert();
        const local = this.v.copy(this.target).applyMatrix4(this.inv).sub(neck0.position);
        let ry = Math.atan2(local.x, local.z);
        let rp = Math.atan2(-local.y, Math.hypot(local.x, local.z));
        let inLead = false;
        if (this.lead > 0) {
          const ang = Math.hypot(ry, rp);
          inLead = ang <= this.lead;
          const k = inLead ? 0 : (ang - this.lead) / ang;
          ry *= k;
          rp *= k;
        }
        const ty = clamp(ry * this.gain, Math.min(this.limit, LOOK.maxYaw));
        const tp = clamp(rp * this.gain, LOOK.maxPitch);
        // Where the head points now (the pose's own turn), in the same frame.
        skull.getWorldDirection(this.f);
        const pr = this.q.setFromRotationMatrix(this.inv);
        this.f.applyQuaternion(pr);
        const cy = Math.atan2(this.f.x, this.f.z);
        const cp = Math.atan2(-this.f.y, Math.hypot(this.f.x, this.f.z));
        wy = ty - cy;
        wp = tp - cp;
        want = inLead ? 0 : Math.max(0, Math.min(1, allow)) * Math.max(0, Math.min(1, this.weight));
      }
    }
    const k = 1 - Math.exp(-Math.max(0, dt) / LOOK.tau);
    // A fresh look (the head not turned yet) aims straight at the target and only the strength eases in, so the head is
    // 90% there in 0.3 s; while already looking, a moved target is followed with the same ease.
    if (want > 0 && this.strength < 0.05) {
      this.yaw = wy;
      this.pitch = wp;
    }
    this.strength += (want - this.strength) * k;
    if (want > 0) {
      this.yaw += (wy - this.yaw) * k;
      this.pitch += (wp - this.pitch) * k;
    }
    if (this.strength < 1e-3) return;
    // Yaw spreads down into the front of the spine so a big turn does not wring the neck into a tube; pitch stays in the
    // neck and skull. Each bone turns by its share in its own frame, after the pose's rotation.
    const chain = [spine[spine.length - 2], spine[spine.length - 1], ...model.skeletonDef.neck, 'skull'] as string[];
    chain.forEach((n, i) => {
      const sy = (LOOK.yawShares[i] ?? 0) * this.strength;
      const sp = (i >= 2 ? (HEAD_SHARES[i - 2] ?? 0) : 0) * this.strength;
      this.q.setFromEuler(this.e.set(this.pitch * sp, this.yaw * sy, 0, 'YXZ'));
      model.bone(n).quaternion.multiply(this.q);
    });
  }

  reset(): void {
    this.target = null;
    this.weight = 1;
    this.gain = 1;
    this.limit = LOOK.maxYaw;
    this.yaw = 0;
    this.pitch = 0;
    this.strength = 0;
  }
}

const clamp = (x: number, m: number): number => Math.max(-m, Math.min(m, x));
