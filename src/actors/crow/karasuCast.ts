import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { ColliderDesc } from '../../physics/colliders';
import { CrowModel } from './crowModel';
import { KarasuIdle } from './crowPose';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * P6-017: Karasu as a `MissionDef.cast` body (M43: on the duct at the vent mouth for the briefing). The region crow system's
 * perched NPC needs a roof and a spawn; this is the same model and idle as a stage body: named `cast_karasu` (the dialogue
 * speaker it draws), turning his head to Haru.
 */
export class KarasuCast {
  readonly object: THREE.Object3D;
  private readonly model = new CrowModel('karasu', { castShadow: true });
  private readonly idle = new KarasuIdle();
  private at: Vec3Tuple = [0, 0, 0];
  private yaw = 0;

  constructor() {
    this.object = this.model.object;
    this.object.name = 'cast_karasu';
  }

  place(pos: Vec3Tuple, yaw: number): void {
    this.at = [pos[0], pos[1], pos[2]];
    this.yaw = yaw;
    this.pose();
  }

  step(dt: number, haru: Vec3Tuple | null): void {
    this.idle.step(dt);
    if (haru) {
      const dx = haru[0] - this.at[0];
      const dz = haru[2] - this.at[2];
      const facing = this.yaw + this.idle.facing();
      this.idle.lookYaw = Math.max(-1.6, Math.min(1.6, wrap(Math.atan2(dx, dz) - facing)));
      this.idle.lookPitch = Math.max(-0.3, Math.min(0.9, Math.atan2(this.at[1] - haru[1], Math.hypot(dx, dz))));
    }
    this.pose();
  }

  private pose(): void {
    const o = this.object;
    o.position.set(this.at[0], this.at[1] + this.model.footLift, this.at[2]);
    o.rotation.set(0, this.yaw + this.idle.facing(), 0, 'YXZ');
    this.model.apply(this.idle.pose());
  }

  /** Never used (a cast body is solid only on request); a small box round his feet for the type. */
  collider(): ColliderDesc {
    const r = 0.1;
    return { shape: 'box', pos: [this.at[0], this.at[1] + 0.15, this.at[2]], half: [r, 0.15, r], tag: 'cast_karasu', surface: 'wood' };
  }

  dispose(): void {
    this.object.removeFromParent();
    this.model.dispose();
  }
}
