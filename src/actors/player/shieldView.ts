import * as THREE from 'three';
import type { RatModel } from '../rat/ratModel';
import { makeShieldCap } from '../rat/shieldCap';
import { SHIELD } from '../../systems/shield';

/**
 * P5-012 the bottle-cap shield on the player (GAME.md "Chapter 4 systems"): the cap strapped to the left foreleg while the
 * shield is the gadget in the slot (`RatModel.setArmGear`), and, while the guard is up, the cap turned to face the way Haru
 * faces plus a thin arc on the floor in front of him showing the guarded 120 degrees. A block flashes the arc bright, a
 * perfect block gold. Render side only (the rules are `systems/shield.ts`).
 */
export const SHIELD_LOOK = {
  /** The floor arc: radius (m) of its rim, the rim's width, how high over the feet (m). */
  arc: { r: 0.17, rim: 0.008, lift: 0.004 },
  /** Colours of the rim and fill at rest, after a block, after a perfect block. */
  rest: new THREE.Color('#d9ceb2'),
  block: new THREE.Color('#f2ead6'),
  perfect: new THREE.Color('#ffc845'),
  /** Opacity of the rim and the fill at full guard. */
  rimAlpha: 0.5,
  fillAlpha: 0.07,
  /** How long a flash takes to fade (s, render clock). */
  flash: 0.35,
  /** The raised cap's face: tipped up this much (rad) from the facing. */
  tilt: 0.3,
} as const;

export class ShieldGear {
  readonly arc = new THREE.Group();
  /**
   * P5-069: the rim and fill meshes, for a program warm up (`RenderSystem.holdPrograms`): `renderer.compile` skips them
   * under the hidden `arc` group, so a new rat's arc is compiled from these directly.
   */
  readonly parts: readonly THREE.Mesh[];
  private readonly rimMat: THREE.MeshBasicMaterial;
  private readonly fillMat: THREE.MeshBasicMaterial;
  private readonly rimGeo: THREE.RingGeometry;
  private readonly fillGeo: THREE.RingGeometry;
  private worn = false;
  private flashKind: 'block' | 'perfect' | null = null;
  private flashT = 0;
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly qWant = new THREE.Quaternion();
  private readonly m4 = new THREE.Matrix4();
  private readonly col = new THREE.Color();

  constructor(
    root: THREE.Object3D,
    private readonly model: RatModel,
  ) {
    const A = SHIELD_LOOK.arc;
    // A ring sector in the XY plane centred on -90 degrees, laid flat so it is centred on +z (the rat's forward).
    const start = -Math.PI / 2 - SHIELD.arc / 2;
    this.rimGeo = new THREE.RingGeometry(A.r - A.rim, A.r, 40, 1, start, SHIELD.arc);
    this.fillGeo = new THREE.RingGeometry(0.06, A.r - A.rim, 40, 1, start, SHIELD.arc);
    this.rimMat = new THREE.MeshBasicMaterial({ color: SHIELD_LOOK.rest, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    this.fillMat = new THREE.MeshBasicMaterial({ color: SHIELD_LOOK.rest, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const rim = new THREE.Mesh(this.rimGeo, this.rimMat);
    const fill = new THREE.Mesh(this.fillGeo, this.fillMat);
    for (const m of [rim, fill]) {
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      m.frustumCulled = false;
      m.userData['noOcclude'] = true;
    }
    this.parts = [rim, fill];
    this.arc.name = 'shield_arc';
    this.arc.position.y = A.lift;
    this.arc.add(fill, rim);
    this.arc.visible = false;
    root.add(this.arc);
  }

  /** The cap on the foreleg while the shield is in the slot (off with any other gadget). */
  wear(on: boolean): void {
    if (on === this.worn) return;
    this.worn = on;
    this.model.setArmGear(on ? makeShieldCap() : null);
  }

  get wearing(): boolean {
    return this.worn;
  }

  /** A strike met the guard: the arc flashes (gold for a perfect block). */
  flash(kind: 'block' | 'perfect'): void {
    this.flashKind = kind;
    this.flashT = SHIELD_LOOK.flash;
  }

  /** Per render frame after the pose: the arc's look and the raised cap's facing, at guard weight `w` (0..1). */
  update(w: number, dt: number): void {
    this.flashT = Math.max(0, this.flashT - dt);
    const f = this.flashKind && this.flashT > 0 ? this.flashT / SHIELD_LOOK.flash : 0;
    const on = this.worn && w > 1e-3;
    this.arc.visible = on;
    if (on) {
      this.col.copy(SHIELD_LOOK.rest).lerp(this.flashKind === 'perfect' ? SHIELD_LOOK.perfect : SHIELD_LOOK.block, f);
      this.rimMat.color.copy(this.col);
      this.fillMat.color.copy(this.col);
      this.rimMat.opacity = w * (SHIELD_LOOK.rimAlpha + (1 - SHIELD_LOOK.rimAlpha) * f);
      this.fillMat.opacity = w * (SHIELD_LOOK.fillAlpha + 0.25 * f);
    }
    const cap = this.model.armGearObject;
    if (!cap) return;
    const restQ = cap.userData['restQuat'] as THREE.Quaternion | undefined;
    const restP = cap.userData['restPos'] as THREE.Vector3 | undefined;
    const guardP = cap.userData['guardPos'] as THREE.Vector3 | undefined;
    if (!restQ || !restP || !guardP) return;
    if (!on) {
      cap.quaternion.copy(restQ);
      cap.position.copy(restP);
      return;
    }
    cap.position.copy(restP).lerp(guardP, w);
    // The raised cap faces forward (model +z), tipped up a little; its +z (along the forearm) runs across the chest.
    const parent = cap.parent;
    if (!parent) return;
    this.model.object.updateMatrixWorld(true);
    const t = SHIELD_LOOK.tilt;
    const face = new THREE.Vector3(0, Math.sin(t), Math.cos(t));
    const across = new THREE.Vector3(-1, 0, 0);
    const side = new THREE.Vector3().crossVectors(face, across).normalize();
    const along = new THREE.Vector3().crossVectors(side, face).normalize();
    this.m4.makeBasis(side, face, along);
    this.qWant.setFromRotationMatrix(this.m4);
    // Model space to the bone's space: q_local = inverse(q_bone_in_model) * q_want_in_model.
    this.model.object.getWorldQuaternion(this.qa);
    parent.getWorldQuaternion(this.qb);
    this.qb.premultiply(this.qa.invert());
    this.qWant.premultiply(this.qb.invert());
    cap.quaternion.copy(restQ).slerp(this.qWant, w);
  }

  info(): { worn: boolean; arc: boolean; flash: string | null } {
    return { worn: this.worn, arc: this.arc.visible, flash: this.flashT > 0 ? this.flashKind : null };
  }

  dispose(): void {
    this.retire().dispose();
  }

  /**
   * Takes the cap off and the arc out of the scene now; the returned handle frees the arc's geometry and materials. P5-069:
   * a connector hand over keeps it with the old rat's model until the new rat's arc holds the same shader program (three
   * frees a program with its last material, and the new arc linked it again in the swap frame).
   */
  retire(): { dispose(): void } {
    this.wear(false);
    this.arc.removeFromParent();
    return {
      dispose: () => {
        this.rimGeo.dispose();
        this.fillGeo.dispose();
        this.rimMat.dispose();
        this.fillMat.dispose();
      },
    };
  }
}
