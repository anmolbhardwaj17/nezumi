import * as THREE from 'three';
import { makeWettable } from '../../render/materials';
import type { HumanPose } from './gait';
import { buildHumanArrays } from './outfits';
import { BODY, WRIST_Y, type HumanVariant, type HumanVariantId, humanVariant } from './params';
import type { FinishedGroup, FinishedHuman } from './parts';
import { BONE_NAMES, type BoneName, PARENT, REST } from './skeleton';

/**
 * One procedural human: ONE skinned mesh for the body (matte cloth and rubber, plus a glossy group for polished leather
 * and wet rubber, so two draw calls) and, for Mori's beam and the jogger's reflective strips, a second skinned mesh that
 * shares the skeleton (one more call, no shadow). At most 3 draw calls and under 25k triangles per human (smooth surfaces, P2-036).
 * The model faces +z, +x is its left, the origin is between the feet on the floor. Held items are part of the mesh.
 */

export type HumanSocketName = 'handL' | 'handR' | 'head' | 'footL' | 'footR' | 'back';
export const HUMAN_SOCKET_NAMES: readonly HumanSocketName[] = ['handL', 'handR', 'head', 'footL', 'footR', 'back'];

export interface HumanStats {
  variant: HumanVariantId;
  drawCalls: number;
  triangles: number;
  bones: number;
  /** Measured from the geometry, in meters after the variant's scale. */
  height: number;
  shoeLength: number;
  shoeWidth: number;
}

const wetMatte = { wetRoughness: 0.45, darken: 0.75, envBoost: 1.1 } as const;
const wetGloss = { wetRoughness: 0.12, darken: 0.88, envBoost: 1.6 } as const;

/** A geometry of contiguous groups (vertex arrays copied, indices rebased to the slice). */
function sliceGeometry(a: FinishedHuman, groups: readonly FinishedGroup[]): THREE.BufferGeometry {
  const first = groups[0] as FinishedGroup;
  const last = groups[groups.length - 1] as FinishedGroup;
  const v0 = first.vStart;
  const v1 = last.vStart + last.vCount;
  const i0 = first.iStart;
  const i1 = last.iStart + last.iCount;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position.slice(v0 * 3, v1 * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normal.slice(v0 * 3, v1 * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(a.color.slice(v0 * 3, v1 * 3), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(a.skinIndex.slice(v0 * 4, v1 * 4), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(a.skinWeight.slice(v0 * 4, v1 * 4), 4));
  const ix = new Uint32Array(i1 - i0);
  for (let i = 0; i < ix.length; i++) ix[i] = (a.index[i0 + i] as number) - v0;
  g.setIndex(new THREE.BufferAttribute(ix, 1));
  return g;
}

export class HumanModel {
  readonly object = new THREE.Group();
  readonly rig = new THREE.Group();
  readonly variant: HumanVariant;
  readonly bones = {} as Record<BoneName, THREE.Bone>;
  readonly sockets = {} as Record<HumanSocketName, THREE.Object3D>;
  /** Body mesh (matte, then gloss material groups). */
  readonly mesh: THREE.SkinnedMesh;
  /** Third draw group (beam or reflective strips), or null. */
  readonly fxMesh: THREE.SkinnedMesh | null;
  readonly stats: HumanStats;
  private readonly restLocal = {} as Record<BoneName, THREE.Vector3>;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly tmpE = new THREE.Euler();
  private fade = 1;

  constructor(id: HumanVariantId) {
    const v = humanVariant(id);
    this.variant = v;
    const scale = v.height / BODY.height;
    this.object.name = `human:${id}`;
    this.rig.scale.setScalar(scale);
    this.object.add(this.rig);

    for (const name of BONE_NAMES) {
      const b = new THREE.Bone();
      b.name = name;
      this.bones[name] = b;
    }
    for (const name of BONE_NAMES) {
      const parent = PARENT[name];
      const w = REST[name];
      const pw = parent ? REST[parent] : ([0, 0, 0] as const);
      this.bones[name].position.set(w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]);
      this.restLocal[name] = this.bones[name].position.clone();
      if (parent) this.bones[parent].add(this.bones[name]);
    }
    for (const n of ['footL', 'footR'] as const) this.bones[n].rotation.order = 'YXZ';
    this.rig.add(this.bones.root);

    const arrays = buildHumanArrays(v);
    this.rig.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => this.bones[n]));

    const matte = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }), wetMatte);
    const gloss = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.13, metalness: 0.15 }), wetGloss);
    this.disposables.push(matte, gloss);
    const body = arrays.groups.filter((g) => g.group !== 'fx');
    const fx = arrays.groups.find((g) => g.group === 'fx');
    const bodyGeo = sliceGeometry(arrays, body);
    const bodyI0 = (body[0] as FinishedGroup).iStart;
    const mats: THREE.Material[] = [];
    for (const g of body) {
      bodyGeo.addGroup(g.iStart - bodyI0, g.iCount, mats.length);
      mats.push(g.group === 'gloss' ? gloss : matte);
    }
    this.disposables.push(bodyGeo);
    this.mesh = new THREE.SkinnedMesh(bodyGeo, mats);
    this.mesh.name = `human:${id}:body`;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.rig.add(this.mesh);
    this.mesh.bind(skeleton);

    let fxMesh: THREE.SkinnedMesh | null = null;
    if (fx) {
      const geo = sliceGeometry(arrays, [fx]);
      const mat =
        v.fx === 'beam'
          ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xb5d4ff, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
          : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.6, emissive: 0xc2d0e2, emissiveIntensity: 0.55 });
      this.disposables.push(geo, mat);
      fxMesh = new THREE.SkinnedMesh(geo, mat);
      fxMesh.name = `human:${id}:fx`;
      fxMesh.castShadow = v.fx !== 'beam';
      fxMesh.frustumCulled = false;
      this.rig.add(fxMesh);
      fxMesh.bind(skeleton);
    }
    this.fxMesh = fxMesh;

    this.buildSockets();
    this.stats = {
      variant: id,
      drawCalls: body.length + (fx ? 1 : 0),
      triangles: arrays.dims.triangles,
      bones: BONE_NAMES.length,
      height: arrays.dims.height * scale,
      shoeLength: arrays.dims.shoeLength * scale,
      shoeWidth: arrays.dims.shoeWidth * scale,
    };
  }

  private buildSockets(): void {
    const at = (name: HumanSocketName, bone: BoneName, world: readonly [number, number, number]): void => {
      const n = new THREE.Object3D();
      n.name = `socket:${name}`;
      const b = REST[bone];
      n.position.set(world[0] - b[0], world[1] - b[1], world[2] - b[2]);
      this.bones[bone].add(n);
      this.sockets[name] = n;
    };
    at('handL', 'handL', [BODY.shoulderX, WRIST_Y - 0.04, 0.0]);
    at('handR', 'handR', [-BODY.shoulderX, WRIST_Y - 0.04, 0.0]);
    at('head', 'head', [0, 1.7, 0]);
    at('footL', 'footL', [BODY.hipHalf, 0, 0.0]);
    at('footR', 'footR', [-BODY.hipHalf, 0, 0.0]);
    at('back', 'chest', [0, 1.25, -0.12]);
  }

  /** Applies a pose to the bones. */
  applyPose(p: HumanPose): void {
    const b = this.bones;
    const r = this.restLocal;
    const toeOut = this.variant.toeOut;
    b.hips.position.set(r.hips.x + p.hipsX, r.hips.y + p.hipsY, r.hips.z + p.hipsZ);
    b.pelvis.quaternion.setFromEuler(this.tmpE.set(p.pelvisPitch, p.pelvisYaw, p.pelvisRoll, 'YXZ'));
    b.spine.quaternion.setFromEuler(this.tmpE.set(p.spinePitch, p.spineYaw, p.spineRoll, 'YXZ'));
    b.chest.quaternion.setFromEuler(this.tmpE.set(p.chestPitch, p.chestYaw, p.chestRoll, 'YXZ'));
    b.head.quaternion.setFromEuler(this.tmpE.set(p.headPitch, p.headYaw, p.headRoll, 'YXZ'));
    b.thighL.rotation.set(-p.thighL, 0, p.rollL);
    b.shinL.rotation.set(p.kneeL, 0, 0);
    b.footL.rotation.set(-p.footL + p.thighL - p.kneeL, toeOut, 0);
    b.thighR.rotation.set(-p.thighR, 0, p.rollR);
    b.shinR.rotation.set(p.kneeR, 0, 0);
    b.footR.rotation.set(-p.footR + p.thighR - p.kneeR, -toeOut, 0);
    b.armL.rotation.set(-p.armL, 0, p.abL);
    b.foreL.rotation.set(-p.elbowL, 0, 0);
    b.armR.rotation.set(-p.armR, 0, -p.abR);
    b.foreR.rotation.set(-p.elbowR, 0, 0);
    b.coatFL.rotation.set(p.coatFL, p.coatYaw, p.coatRoll);
    b.coatFR.rotation.set(p.coatFR, p.coatYaw, p.coatRoll);
    b.coatBL.rotation.set(p.coatBL, p.coatYaw, p.coatRoll);
    b.coatBR.rotation.set(p.coatBR, p.coatYaw, p.coatRoll);
  }

  /** Mori's flashlight beam on or off (no effect on other variants). */
  setBeam(on: boolean): void {
    if (this.fxMesh && this.variant.fx === 'beam') this.fxMesh.visible = on;
  }

  /** Material opacity for fades (the whole body). */
  setFade(f: number): void {
    this.fade = f;
    for (const m of Array.isArray(this.mesh.material) ? this.mesh.material : [this.mesh.material]) {
      m.transparent = f < 0.999;
      m.opacity = f;
    }
  }

  get fadeValue(): number {
    return this.fade;
  }

  /** World position of a socket (updates matrices). */
  socketWorld(name: HumanSocketName, out = new THREE.Vector3()): THREE.Vector3 {
    this.object.updateMatrixWorld(true);
    return this.sockets[name].getWorldPosition(out);
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.mesh.skeleton.dispose();
  }
}
