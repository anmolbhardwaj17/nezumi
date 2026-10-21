import * as THREE from 'three';
import { buildCrowShape, CROW_BIND, CROW_BONES, CROW_FOOT_Y, type CrowBone, type CrowLook } from './crowShape';
import type { CrowPose } from './crowPose';
import { CROW } from './tuning';

/**
 * The crow model (P4-006): one skinned mesh (14 bones: body, head, three per wing, a folded wing per side, tail, legs) of
 * smooth lofted parts. A plain crow is ONE draw call (feathers with a faint blue-violet sheen); Karasu adds a second
 * (his silver leg ring and the bottle cap of his necklace, metal). Spread and folded wings swap at `spread` 0.5: the
 * hidden set is scaled to a point inside the body.
 */
export class CrowModel {
  readonly object = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly bones = {} as Record<CrowBone, THREE.Bone>;
  readonly look: CrowLook;
  readonly scale: number;
  private readonly triangles: number;
  private readonly materials: THREE.Material[];

  constructor(look: CrowLook = 'crow', o: { castShadow?: boolean } = {}) {
    this.look = look;
    this.scale = look === 'karasu' ? CROW.scale.karasu : CROW.scale.crow;
    const shape = buildCrowShape(look);
    this.triangles = shape.triangles;
    const feathers = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      // Matte enough that the pale overcast sky does not turn the underside grey.
      roughness: 0.72,
      metalness: 0,
      envMapIntensity: 0.4,
      // A faint blue-violet sheen on the black feathers (strong sheen turned every grazing edge pale).
      sheen: 0.22,
      sheenColor: new THREE.Color(0x2c3656),
      sheenRoughness: 0.5,
    });
    feathers.name = 'crow_feathers';
    this.materials = [feathers];
    if (look === 'karasu') {
      const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.78, roughness: 0.3 });
      metal.name = 'crow_trinkets';
      this.materials.push(metal);
    }
    const list: THREE.Bone[] = [];
    for (const name of CROW_BONES) {
      const b = new THREE.Bone();
      b.name = `crow_${name}`;
      this.bones[name] = b;
      list.push(b);
    }
    const parent: Partial<Record<CrowBone, CrowBone>> = {
      body: 'root',
      head: 'body',
      wingL0: 'body',
      wingL1: 'wingL0',
      wingL2: 'wingL1',
      wingR0: 'body',
      wingR1: 'wingR0',
      wingR2: 'wingR1',
      foldL: 'body',
      foldR: 'body',
      tail: 'body',
      legL: 'body',
      legR: 'body',
    };
    for (const name of CROW_BONES) {
      const p = parent[name];
      const at = CROW_BIND[name];
      const b = this.bones[name];
      if (p) {
        const pa = CROW_BIND[p];
        b.position.set(at[0] - pa[0], at[1] - pa[1], at[2] - pa[2]);
        this.bones[p].add(b);
      } else b.position.set(at[0], at[1], at[2]);
    }
    this.mesh = new THREE.SkinnedMesh(shape.geometry, this.materials.length === 1 ? feathers : this.materials);
    this.mesh.name = look === 'karasu' ? 'karasu_body' : 'crow_body';
    this.mesh.add(this.bones.root);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(list));
    // Culling sphere at rest wide enough for spread wings and the hop (local, the object scales it).
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -0.02), 0.62);
    this.mesh.castShadow = o.castShadow === true;
    this.mesh.receiveShadow = false;
    this.object.add(this.mesh);
    this.object.scale.setScalar(this.scale);
    this.object.name = look === 'karasu' ? 'karasu' : 'crow';
  }

  /** The soles below the object's origin (m, world scale): a perched crow stands its origin this high over the perch. */
  get footLift(): number {
    return -CROW_FOOT_Y * this.scale;
  }

  apply(p: CrowPose): void {
    const b = this.bones;
    b.body.position.set(0, p.hop, 0);
    b.body.rotation.set(p.bodyPitch, 0, p.bodyRoll);
    b.head.rotation.set(p.head[1], p.head[0], p.head[2], 'YXZ');
    const spread = p.spread >= 0.5;
    const on = spread ? 1 : 1e-3;
    const off = spread ? 1e-3 : 1;
    for (const [side, s] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const w0 = b[`wing${side}0`];
      const w1 = b[`wing${side}1`];
      const w2 = b[`wing${side}2`];
      w0.rotation.set(0, s * p.sweep, s * p.flap, 'YXZ');
      w1.rotation.set(0, s * p.elbowSweep, s * p.elbow, 'YXZ');
      w2.rotation.set(0, s * p.wristSweep, s * p.wrist, 'YXZ');
      w0.scale.setScalar(on);
      const f = b[`fold${side}`];
      const lift = side === 'L' ? p.foldLift[0] : p.foldLift[1];
      f.rotation.set(0.4 * lift, 0, -s * lift);
      f.scale.setScalar(off);
    }
    b.tail.rotation.set(-p.tailPitch, 0, 0);
    b.tail.scale.set(p.tailFan, 1, 1);
    b.legL.rotation.set(p.legs, 0, 0);
    b.legR.rotation.set(p.legs, 0, 0);
    // Tucked for flight the feet draw up into the belly feathers (the toes would hang down off a swung back leg).
    const tuck = p.legs > 0.6 ? 1 - 0.5 * Math.min(1, (p.legs - 0.6) / 0.7) : 1;
    b.legL.scale.setScalar(tuck);
    b.legR.scale.setScalar(tuck);
  }

  /** World position of a bone (tests, the HUD eye and shots). */
  bonePos(name: CrowBone, out = new THREE.Vector3()): THREE.Vector3 {
    this.object.updateMatrixWorld(true);
    return this.bones[name].getWorldPosition(out);
  }

  /** Draw calls (one per material group) and triangles, for the budget check. */
  stats(): { drawCalls: number; triangles: number; bones: number } {
    return { drawCalls: this.mesh.geometry.groups.length, triangles: this.triangles, bones: CROW_BONES.length };
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    for (const m of this.materials) m.dispose();
    this.mesh.skeleton.dispose();
    this.object.removeFromParent();
  }
}
