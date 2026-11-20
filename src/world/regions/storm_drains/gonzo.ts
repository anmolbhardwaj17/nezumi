import * as THREE from 'three';
import { COSMETIC_MAKERS, RatAnimator, RatModel } from '../../../actors/rat';
import { WATER } from './layout';

/**
 * Gonzo staged in the chamber (P3-028): the Dobu-kai boss (the `gonzo` rat variant: scale 2.0 since P7-147, gold tooth, the pull-tab
 * chain) reared up in the black water, the opaque sheet hiding him below `rise`. Built only on demand (a debug stage or,
 * later, the CH2_end cutscene), never at region load: a rat model is about 60k triangles and a shape build of ~0.4 s.
 */
export interface GonzoPose {
  x: number;
  z: number;
  yaw: number;
  /** 0 under the water (only bubbles), 0.5 head out, 1 half out of the water (chest at the waterline). */
  rise: number;
  /** Face preset (`smug` is his grin with the gold tooth). */
  face?: string;
  /** Where he looks (world m), else straight ahead. */
  look?: [number, number, number];
  /** `sit` (default): half reared, forepaws low in front, head level (the `sit_up` clip); `rear`: up on the hind legs, nose up. */
  pose?: 'sit' | 'rear';
}

/**
 * How deep Gonzo's feet go for a rise: at 1 the waterline is at his belly (he shows from the waist up), at 0 he is fully
 * under. Measured on Gonzo over his feet at scale 1.55: sitting up, skull 0.18 m and neck 0.17 m; reared, neck 0.21 m and skull
 * 0.235 m (all x scale / 1.55).
 */
export function gonzoFeetY(rise: number, scale = 2.0, pose: 'sit' | 'rear' = 'sit'): number {
  const r = Math.max(0, Math.min(1, rise));
  const waist = (pose === 'rear' ? 0.065 : 0.04) * scale;
  const crown = (pose === 'rear' ? 0.17 : 0.13) * scale;
  return WATER.y - (crown + 0.02) + r * (crown + 0.02 - waist);
}

export class StagedGonzo {
  readonly model: RatModel;
  readonly anim: RatAnimator;
  private pose: GonzoPose | null = null;
  private readonly lookAt = new THREE.Vector3();
  private rear = false;

  constructor(parent: THREE.Object3D) {
    this.model = new RatModel('gonzo');
    this.model.setCosmetic('neck', COSMETIC_MAKERS.silverChain());
    this.anim = new RatAnimator(this.model, 41);
    this.model.object.name = 'staged_gonzo';
    this.model.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    parent.add(this.model.object);
  }

  place(p: GonzoPose): void {
    this.pose = p;
    const o = this.model.object;
    o.position.set(p.x, gonzoFeetY(p.rise, this.model.params.scale, p.pose ?? 'sit'), p.z);
    o.rotation.set(0, p.yaw, 0);
    o.visible = p.rise > 0.02;
    o.updateMatrixWorld(true);
    this.anim.snap();
    this.rear = p.pose === 'rear';
    if (this.rear) this.anim.clips.stop('sit_up');
    else this.anim.clips.play('sit_up');
    this.anim.face.setPreset(p.face === 'smug' || p.face === 'angry' || p.face === 'surprised' ? p.face : 'smug', true);
    if (p.look) {
      this.lookAt.set(...p.look);
      this.anim.look.target = this.lookAt;
    } else this.anim.look.target = null;
    // Settle the reared pose before the first frame is drawn.
    for (let i = 0; i < 60; i++) this.step(1 / 60);
  }

  /**
   * P3-036: moves him up or down in the water without a new pose (the CH2_end rise eases this every step): only his height
   * and whether he shows change.
   */
  setRise(rise: number): void {
    const p = this.pose;
    if (!p) return;
    p.rise = Math.max(0, Math.min(1, rise));
    const o = this.model.object;
    o.position.y = gonzoFeetY(p.rise, this.model.params.scale, p.pose ?? 'sit');
    o.visible = p.rise > 0.02;
    o.updateMatrixWorld(true);
  }

  step(dt: number): void {
    if (!this.pose) return;
    this.anim.update(dt, { speed: 0, forced: 'idle', rear: this.rear });
  }

  info(): { pos: [number, number, number]; yaw: number; rise: number; visible: boolean; scale: number; skullY: number; chestY: number } | null {
    if (!this.pose) return null;
    const o = this.model.object;
    o.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    const skullY = this.model.bone('skull').getWorldPosition(v).y;
    const chestY = this.model.bone('neck0').getWorldPosition(v).y;
    return { pos: [o.position.x, o.position.y, o.position.z], yaw: this.pose.yaw, rise: this.pose.rise, visible: o.visible, scale: this.model.params.scale, skullY, chestY };
  }

  dispose(): void {
    this.model.object.removeFromParent();
    this.model.dispose();
  }
}
