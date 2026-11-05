import type * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import { RatAnimator, RatModel, type RatParams } from '../../../actors/rat';
import { cageSlots, PRISONER_LOOKS, PRISONERS, RACKS } from './layout';

/** One rat sitting in a cage: the shared rat model and animator in its idle (blinks, sniffs, the odd look round). */
class CagedRat {
  readonly model: RatModel;
  readonly anim: RatAnimator;

  constructor(
    readonly id: string,
    look: 'tetsu' | Partial<RatParams>,
    pos: Vec3Tuple,
    yaw: number,
    parent: THREE.Object3D,
  ) {
    this.model = new RatModel(look === 'tetsu' ? 'tetsu' : { ...look });
    this.anim = new RatAnimator(this.model, pos[0] * 3.1 + pos[2]);
    const o = this.model.object;
    o.name = `caged_${id}`;
    o.position.set(...pos);
    o.rotation.y = yaw;
    // Small actors behind wire: no shadow casting (as the clan in the den).
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    parent.add(o);
    o.updateMatrixWorld(true);
    for (let i = 0; i < 60; i++) this.anim.update(1 / 60, { speed: 0, forced: 'idle' });
  }

  step(dt: number): void {
    if (this.model.object.visible) this.anim.update(dt, { speed: 0, forced: 'idle' });
  }

  dispose(): void {
    this.model.object.removeFromParent();
    this.model.dispose();
  }
}

/**
 * P6-015: the prisoners in the cage room's cages (`PRISONERS`: two clan rats, two Dobu-kai) and Tetsu in his field cage on the
 * table, idling. Missions stage them (`cutsceneStage({kujo: {prisoners, tetsu}})`, `region('kujoPrisoners', {...})`): M44's
 * escort spawns its own prisoners and finds Tetsu's cage empty.
 */
export class CagedRats {
  private readonly rats: CagedRat[] = [];
  private readonly tetsu: CagedRat;
  private shown = { prisoners: true, tetsu: true };
  private culled = false;

  constructor(parent: THREE.Object3D, tetsuCage: Vec3Tuple) {
    for (const p of PRISONERS) {
      const rack = RACKS.find((r) => r.id === p.rack);
      if (!rack) continue;
      const slot = cageSlots(rack).filter((s) => s.face === p.row && s.tier === p.tier)[p.slot];
      if (!slot) continue;
      const z = (slot.zFront + slot.zBack) / 2 + slot.face * 0.04;
      // Turned a little off square (a rat in a cage faces the wire at an angle).
      const yaw = (slot.face > 0 ? 0 : Math.PI) + (p.slot % 2 === 0 ? 0.35 : -0.4);
      this.rats.push(new CagedRat(p.id, PRISONER_LOOKS[p.look], [slot.x, slot.y + 0.004, z], yaw, parent));
    }
    // Tetsu lies along his cage (its long axis along x on the table), his head toward the aisle (west).
    this.tetsu = new CagedRat('tetsu', 'tetsu', [tetsuCage[0] + 0.06, tetsuCage[1] + 0.006, tetsuCage[2]], -Math.PI / 2, parent);
  }

  step(dt: number): void {
    for (const r of this.rats) r.step(dt);
    this.tetsu.step(dt);
  }

  /** Shows or hides the prisoners and Tetsu (a mission's staging). */
  stage(o: { prisoners?: boolean; tetsu?: boolean }): void {
    if (o.prisoners !== undefined) this.shown.prisoners = o.prisoners;
    if (o.tetsu !== undefined) this.shown.tetsu = o.tetsu;
    this.apply();
  }

  /** Hides them all while the camera is out of the cage room (they cost a full rat's triangles each). */
  cull(out: boolean): void {
    if (out === this.culled) return;
    this.culled = out;
    this.apply();
  }

  private apply(): void {
    for (const r of this.rats) r.model.object.visible = this.shown.prisoners && !this.culled;
    this.tetsu.model.object.visible = this.shown.tetsu && !this.culled;
  }

  info(): { prisoners: Array<{ id: string; pos: Vec3Tuple; shown: boolean }>; tetsu: { pos: Vec3Tuple; shown: boolean }; culled: boolean } {
    const at = (r: CagedRat): Vec3Tuple => r.model.object.position.toArray() as Vec3Tuple;
    return { prisoners: this.rats.map((r) => ({ id: r.id, pos: at(r), shown: this.shown.prisoners })), tetsu: { pos: at(this.tetsu), shown: this.shown.tetsu }, culled: this.culled };
  }

  dispose(): void {
    for (const r of this.rats) r.dispose();
    this.tetsu.dispose();
    this.rats.length = 0;
  }
}
