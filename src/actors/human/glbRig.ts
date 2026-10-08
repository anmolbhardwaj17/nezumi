import * as THREE from 'three';
import { makeWettable } from '../../render/materials';
import { matchHumanoid } from './boneMap.mjs';
import { BODY } from './params';
import { BONE_NAMES, type BoneName, PARENT } from './skeleton';

/**
 * Rigged GLB humans (P2-042). A model Anmol made from a portrait (image to 3D plus an auto rig, exported as .glb) is driven
 * by OUR procedural skeleton: `HumanModel` still builds the 22 driver bones and `HumanAnimator` still poses them (gait,
 * idle styles, stomp, foot plants), then `GlbHuman.retarget` copies the pose onto the model's own bones.
 *
 * The copy is done in world space, so it does not matter whether the model's rest pose is a T-pose, an A-pose or a relaxed
 * stand, or how its bones are rolled: for a driven bone
 *
 *     worldRotation = driverWorldRotation * C * restWorldRotation
 *
 * where `driverWorldRotation` is the pose delta of our bone (our rest pose has every bone axis aligned with the world,
 * arms and legs straight down, so the world rotation of a driver bone IS its delta) and `C` turns the model's rest limb
 * direction onto ours (straight down). The local rotation of the model bone is then the world rotation seen from its
 * parent. Bones that are not driven (clavicles, fingers, toes, hair, cloth bones) keep their local rest rotation and follow
 * their parent. Everything is computed in the frame of the HumanModel `object`, in meters.
 */

/**
 * Copies a rigged scene: new nodes, the same geometry and materials, a new skeleton per skinned mesh. (SkeletonUtils.clone
 * builds every mesh with a throwaway default geometry, which the debug geometry registry counts as a leak per instance.)
 */
export function cloneRig(source: THREE.Object3D): THREE.Object3D {
  const map = new Map<THREE.Object3D, THREE.Object3D>();
  const copy = (o: THREE.Object3D): THREE.Object3D => {
    const sm = o as THREE.SkinnedMesh;
    const m = o as THREE.Mesh;
    let n: THREE.Object3D;
    if (sm.isSkinnedMesh) n = new THREE.SkinnedMesh(sm.geometry, sm.material);
    else if (m.isMesh) n = new THREE.Mesh(m.geometry, m.material);
    else if ((o as THREE.Bone).isBone) n = new THREE.Bone();
    else if ((o as THREE.Group).isGroup) n = new THREE.Group();
    else n = new THREE.Object3D();
    n.name = o.name;
    n.position.copy(o.position);
    n.quaternion.copy(o.quaternion);
    n.scale.copy(o.scale);
    n.visible = o.visible;
    n.userData = { ...o.userData };
    map.set(o, n);
    for (const c of o.children) {
      if ((c as THREE.Light).isLight || (c as THREE.Camera).isCamera) continue;
      n.add(copy(c));
    }
    return n;
  };
  const root = copy(source);
  source.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh) return;
    const n = map.get(o) as THREE.SkinnedMesh;
    const bones = sm.skeleton.bones.map((b) => {
      const c = map.get(b);
      if (!c) throw new Error('a bone of the skin is outside the scene');
      return c as THREE.Bone;
    });
    n.bind(new THREE.Skeleton(bones, sm.skeleton.boneInverses), sm.bindMatrix);
    n.bindMode = sm.bindMode;
  });
  return root;
}

/** Parts of the driver skeleton the model's bones are matched to. */
const DOWN = new THREE.Vector3(0, -1, 0);

export type GlbSocketName = 'handL' | 'handR' | 'head' | 'footL' | 'footR' | 'back';

export interface GlbStats {
  drawCalls: number;
  triangles: number;
  bones: number;
  materials: number;
  /** Height after scaling (m), shoe length and width measured from the geometry near the floor. */
  height: number;
  shoeLength: number;
  shoeWidth: number;
}

/** Facts about the loaded model that do not change between clones, measured once on the first clone. */
interface Analysis {
  minY: number;
  maxY: number;
  /** Shoe extents in the model's own units. */
  shoeLength: number;
  shoeWidth: number;
  /** Which way the model faces: 0 for +z, PI for -z (left hand on the +x side means it faces +z). */
  yaw: number;
}
const analyses = new WeakMap<THREE.Object3D, Analysis>();

interface Node {
  node: THREE.Object3D;
  parent: number;
  restQ: THREE.Quaternion;
  restPos: THREE.Vector3;
  /** World rotation at rest in the object frame (after the holder's scale and yaw). */
  restWorldQ: THREE.Quaternion;
  restWorldPos: THREE.Vector3;
  /** How the driver pose reaches this node, or null when it just follows its parent. */
  drive: Drive | null;
  /** C * restWorldQ, the rotation the driver delta is applied to. */
  base: THREE.Quaternion;
  /** World scale at rest (uniform). */
  ws: number;
  /** Moves with the hips by the driver's hip travel (the hips and the upper leg joints). */
  pinned: boolean;
}

type Drive = { kind: 'bone'; a: BoneName } | { kind: 'mix'; a: BoneName; b: BoneName; t: number };

const q2 = new THREE.Quaternion();
const v1 = new THREE.Vector3();

function depthOf(o: THREE.Object3D): number {
  let d = 0;
  for (let p = o.parent; p; p = p.parent) d++;
  return d;
}

function bonesOf(root: THREE.Object3D): THREE.Object3D[] {
  const set = new Set<THREE.Object3D>();
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) set.add(o);
    const sm = o as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh) for (const b of sm.skeleton.bones) set.add(b);
  });
  return [...set];
}

/** True when the scene has a skinned mesh and the bones a humanoid needs. Names the problem when it does not. */
export function checkHumanoid(root: THREE.Object3D): { ok: true } | { ok: false; reason: string } {
  let skinned = false;
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned = true;
  });
  if (!skinned) return { ok: false, reason: 'no skinned mesh' };
  const m = matchHumanoid(bonesOf(root).map((b) => b.name));
  return m.missing.length ? { ok: false, reason: `missing bones: ${m.missing.join(', ')}` } : { ok: true };
}

function analyse(source: THREE.Object3D, inst: THREE.Object3D, found: Record<string, THREE.Object3D | THREE.Object3D[] | undefined>): Analysis {
  const hit = analyses.get(source);
  if (hit) return hit;
  inst.updateMatrixWorld(true);
  const box = new THREE.Box3().makeEmpty();
  const v = new THREE.Vector3();
  const skinned: THREE.SkinnedMesh[] = [];
  inst.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) {
      m.skeleton.update();
      skinned.push(m);
    }
  });
  const world = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());
  const footL = world(found.footL as THREE.Object3D);
  const footR = world(found.footR as THREE.Object3D);
  const armLeft = world(found.armL as THREE.Object3D);
  const armRight = world(found.armR as THREE.Object3D);
  // Pass 1: bounds. Pass 2: the left shoe (vertices near the floor closer to the left foot than the right).
  for (const m of skinned) {
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
      box.expandByPoint(v);
    }
  }
  const h = box.max.y - box.min.y;
  let zMin = Infinity;
  let zMax = -Infinity;
  let xMin = Infinity;
  let xMax = -Infinity;
  for (const m of skinned) {
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
      if (v.y > box.min.y + 0.055 * h) continue;
      if (Math.abs(v.x - footL.x) > Math.abs(v.x - footR.x)) continue;
      zMin = Math.min(zMin, v.z);
      zMax = Math.max(zMax, v.z);
      xMin = Math.min(xMin, v.x);
      xMax = Math.max(xMax, v.x);
    }
  }
  const a: Analysis = {
    minY: box.min.y,
    maxY: box.max.y,
    shoeLength: Number.isFinite(zMin) ? zMax - zMin : 0,
    shoeWidth: Number.isFinite(xMin) ? xMax - xMin : 0,
    yaw: armLeft.x >= armRight.x ? 0 : Math.PI,
  };
  analyses.set(source, a);
  return a;
}

/** One model instance: the cloned scene, the retarget data and the sockets. */
export class GlbHuman {
  readonly holder = new THREE.Group();
  readonly sockets = {} as Record<GlbSocketName, THREE.Object3D>;
  readonly meshes: THREE.Mesh[] = [];
  readonly materials: THREE.Material[] = [];
  readonly stats: GlbStats;
  private readonly nodes: Node[] = [];
  private readonly hipsRestWorld = new THREE.Vector3();
  private readonly worldP: THREE.Vector3[] = [];
  private readonly hipScale: number;
  private readonly worldQ: THREE.Quaternion[] = [];
  private readonly driverQ = {} as Record<BoneName, THREE.Quaternion>;
  private readonly skeletons = new Set<THREE.Skeleton>();
  private fade = 1;

  private constructor(source: THREE.Object3D, targetHeight: number, rigScale: number) {
    const inst = cloneRig(source);
    this.holder.name = 'glb-human';
    this.holder.add(inst);

    // Which node is which bone.
    const byName = new Map<string, THREE.Object3D>();
    const bones = bonesOf(inst);
    for (const b of bones) if (!byName.has(b.name)) byName.set(b.name, b);
    const match = matchHumanoid(bones.map((b) => b.name));
    if (match.missing.length) throw new Error(`missing bones: ${match.missing.join(', ')}`);
    const get = (n: string | undefined): THREE.Object3D => {
      const o = n ? byName.get(n) : undefined;
      if (!o) throw new Error(`bone ${n} not found`);
      return o;
    };
    const m = match.map;
    const spine = (m.spine as string[]).map(get).sort((a, b) => depthOf(a) - depthOf(b));
    const found = {
      hips: get(m.hips),
      neck: m.neck ? get(m.neck) : undefined,
      head: get(m.head),
      armL: get(m.armL as string), foreL: get(m.foreL as string), handL: get(m.handL as string),
      armR: get(m.armR as string), foreR: get(m.foreR as string), handR: get(m.handR as string),
      thighL: get(m.thighL as string), shinL: get(m.shinL as string), footL: get(m.footL as string),
      thighR: get(m.thighR as string), shinR: get(m.shinR as string), footR: get(m.footR as string),
    };

    // Scale to the archetype height, stand on the floor, centred on the hips, facing +z.
    inst.updateMatrixWorld(true);
    const an = analyse(source, inst, found);
    const raw = an.maxY - an.minY;
    if (!(raw > 1e-4)) throw new Error('model has no height');
    const s = targetHeight / raw;
    this.holder.scale.setScalar(s);
    this.holder.rotation.y = an.yaw;
    this.holder.position.set(0, 0, 0);
    this.holder.updateMatrixWorld(true);
    const hipsW = found.hips.getWorldPosition(new THREE.Vector3());
    this.holder.position.set(-hipsW.x, -an.minY * s, -hipsW.z);
    this.holder.updateMatrixWorld(true);

    // Rest data for every node of the model's tree, parents first.
    const index = new Map<THREE.Object3D, number>();
    const walk = (o: THREE.Object3D, parent: number): void => {
      const wq = new THREE.Quaternion();
      const wp = new THREE.Vector3();
      const ws = new THREE.Vector3();
      o.matrixWorld.decompose(wp, wq, ws);
      const n: Node = { node: o, parent, restQ: o.quaternion.clone(), restPos: o.position.clone(), restWorldQ: wq, restWorldPos: wp, drive: null, base: wq.clone(), ws: ws.x, pinned: false };
      index.set(o, this.nodes.length);
      this.nodes.push(n);
      for (const c of o.children) walk(c, index.get(o) as number);
    };
    walk(inst, -1);
    const at = (o: THREE.Object3D): Node => this.nodes[index.get(o) as number] as Node;

    // Correction C for the limbs: the model's rest limb direction onto straight down.
    const dirTo = (a: THREE.Object3D, b: THREE.Object3D): THREE.Vector3 => v1.copy(at(b).restWorldPos).sub(at(a).restWorldPos).normalize().clone();
    const limbC = (a: THREE.Object3D, b: THREE.Object3D): THREE.Quaternion => new THREE.Quaternion().setFromUnitVectors(dirTo(a, b), DOWN);
    const set = (o: THREE.Object3D, drive: Drive, c?: THREE.Quaternion): void => {
      const n = at(o);
      n.drive = drive;
      n.base.copy(c ?? new THREE.Quaternion()).multiply(n.restWorldQ);
    };
    set(found.hips, { kind: 'bone', a: 'pelvis' });
    at(found.hips).pinned = true;
    spine.forEach((o, i) => set(o, spine.length === 1 ? { kind: 'mix', a: 'spine', b: 'chest', t: 0.5 } : { kind: 'mix', a: 'spine', b: 'chest', t: i / (spine.length - 1) }));
    if (found.neck) set(found.neck, { kind: 'mix', a: 'chest', b: 'head', t: 0.5 });
    set(found.head, { kind: 'bone', a: 'head' });
    for (const side of ['L', 'R'] as const) {
      const arm = found[`arm${side}`];
      const fore = found[`fore${side}`];
      const hand = found[`hand${side}`];
      const thigh = found[`thigh${side}`];
      const shin = found[`shin${side}`];
      const foot = found[`foot${side}`];
      const cFore = limbC(fore, hand);
      set(arm, { kind: 'bone', a: `arm${side}` }, limbC(arm, fore));
      set(fore, { kind: 'bone', a: `fore${side}` }, cFore);
      set(hand, { kind: 'bone', a: `hand${side}` }, cFore);
      set(thigh, { kind: 'bone', a: `thigh${side}` }, limbC(thigh, shin));
      // The hips tilt with the pelvis here, but the leg joints must stay where our gait puts them (foot plants).
      at(thigh).pinned = true;
      set(shin, { kind: 'bone', a: `shin${side}` }, limbC(shin, foot));
      set(foot, { kind: 'bone', a: `foot${side}` });
    }
    this.hipsRestWorld.copy(at(found.hips).restWorldPos);
    for (const n of BONE_NAMES) this.driverQ[n] = new THREE.Quaternion();
    for (let i = 0; i < this.nodes.length; i++) {
      this.worldQ.push(new THREE.Quaternion());
      this.worldP.push(new THREE.Vector3());
    }

    // Leg length ratio against our rig: scales the hip travel so the model's feet follow the gait.
    const ankleY = (at(found.footL).restWorldPos.y + at(found.footR).restWorldPos.y) / 2;
    const ourLeg = (BODY.hipY - BODY.ankleY) * rigScale;
    this.hipScale = Math.min(1.5, Math.max(0.6, (this.hipsRestWorld.y - ankleY) / ourLeg));

    // Sockets (same names as the procedural human). Orientation matches the driver bone, scale is 1 in meters.
    const k = targetHeight / BODY.height;
    const socket = (name: GlbSocketName, o: THREE.Object3D, world: THREE.Vector3): void => {
      const sNode = new THREE.Object3D();
      sNode.name = `socket:${name}`;
      sNode.position.copy(o.worldToLocal(world.clone()));
      const n = at(o);
      sNode.quaternion.copy(n.base).invert();
      const ws = new THREE.Vector3();
      o.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), ws);
      sNode.scale.setScalar(1 / Math.max(1e-6, ws.x));
      o.add(sNode);
      this.sockets[name] = sNode;
    };
    const wp = (o: THREE.Object3D): THREE.Vector3 => at(o).restWorldPos.clone();
    // The grip is a little past the wrist, along the forearm.
    socket('handL', found.handL, wp(found.handL).addScaledVector(dirTo(found.foreL, found.handL), 0.05 * k));
    socket('handR', found.handR, wp(found.handR).addScaledVector(dirTo(found.foreR, found.handR), 0.05 * k));
    socket('footL', found.footL, wp(found.footL).setY(0));
    socket('footR', found.footR, wp(found.footR).setY(0));
    socket('head', found.head, wp(found.head).setY(targetHeight));
    socket('back', spine[spine.length - 1] ?? found.head, new THREE.Vector3(this.hipsRestWorld.x, 1.25 * k, this.hipsRestWorld.z - 0.12 * k));

    // Meshes and materials: one private material set per instance (fade, wetness), geometry and textures stay shared.
    let triangles = 0;
    let calls = 0;
    inst.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const own = list.map((mat) => {
        const c = mat.clone();
        if ((c as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const st = c as THREE.MeshStandardMaterial;
          // Image to 3D tools often export a metal or mirror finish; clothes and skin are neither.
          st.metalness = Math.min(st.metalness, 0.2);
          st.roughness = Math.max(st.roughness, 0.55);
          makeWettable(st, { wetRoughness: 0.45, darken: 0.8, envBoost: 1.1 });
        }
        c.userData.baseTransparent = c.transparent;
        this.materials.push(c);
        return c;
      });
      mesh.material = Array.isArray(mesh.material) ? own : (own[0] as THREE.Material);
      this.meshes.push(mesh);
      const g = mesh.geometry;
      const total = g.index ? g.index.count : g.getAttribute('position').count;
      if (Array.isArray(mesh.material) && g.groups.length) {
        for (const grp of g.groups) {
          calls++;
          triangles += grp.count / 3;
        }
      } else {
        calls += Array.isArray(mesh.material) ? mesh.material.length : 1;
        triangles += total / 3;
      }
      if (mesh.isSkinnedMesh) this.skeletons.add(mesh.skeleton);
    });
    const boneCount = bones.length;
    this.stats = {
      drawCalls: calls,
      triangles,
      bones: boneCount,
      materials: this.materials.length,
      height: raw * s,
      shoeLength: an.shoeLength * s,
      shoeWidth: an.shoeWidth * s,
    };
  }

  /** Builds an instance, or null with the reason (the caller then keeps the procedural human). */
  static create(source: THREE.Object3D, targetHeight: number, rigScale: number): { human: GlbHuman } | { error: string } {
    try {
      return { human: new GlbHuman(source, targetHeight, rigScale) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }

  /**
   * Copies the pose of the driver skeleton onto the model. `hipsDelta` is how far the driver hips moved from rest, in
   * meters of the object frame.
   */
  retarget(driver: Readonly<Record<BoneName, THREE.Bone>>, hipsDelta: THREE.Vector3): void {
    for (const name of BONE_NAMES) {
      const parent = PARENT[name];
      const q = this.driverQ[name];
      q.copy(driver[name].quaternion);
      if (parent) q.premultiply(this.driverQ[parent]);
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i] as Node;
      const out = this.worldQ[i] as THREE.Quaternion;
      const pos = this.worldP[i] as THREE.Vector3;
      const parentQ = n.parent >= 0 ? (this.worldQ[n.parent] as THREE.Quaternion) : null;
      if (!n.drive) {
        // Follows its parent rigidly.
        if (parentQ) out.copy(parentQ).multiply(n.restQ);
        else out.copy(n.restWorldQ);
      } else {
        const d = n.drive;
        if (d.kind === 'bone') out.copy(this.driverQ[d.a]);
        else out.copy(this.driverQ[d.a]).slerp(this.driverQ[d.b], d.t);
        out.multiply(n.base);
        const local = n.node.quaternion;
        if (parentQ) local.copy(parentQ).invert().multiply(out);
        else local.copy(out);
      }
      // World position of the node, moving the pinned ones by the hip travel (legs of another length scale it).
      if (n.parent < 0) {
        pos.copy(n.restWorldPos);
        continue;
      }
      const pp = this.worldP[n.parent] as THREE.Vector3;
      const pq = parentQ as THREE.Quaternion;
      const pn = this.nodes[n.parent] as Node;
      if (n.pinned) {
        v1.copy(n.restWorldPos).addScaledVector(hipsDelta, this.hipScale);
        n.node.position.copy(v1.sub(pp).applyQuaternion(q2.copy(pq).invert()).divideScalar(pn.ws));
      }
      pos.copy(n.node.position).multiplyScalar(pn.ws).applyQuaternion(pq).add(pp);
    }
  }

  setFade(f: number): void {
    this.fade = f;
    for (const m of this.materials) {
      m.transparent = f < 0.999 || m.userData.baseTransparent === true;
      m.opacity = f;
    }
  }

  get fadeValue(): number {
    return this.fade;
  }

  dispose(): void {
    this.holder.removeFromParent();
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
    for (const s of this.skeletons) s.dispose();
    this.skeletons.clear();
  }
}
