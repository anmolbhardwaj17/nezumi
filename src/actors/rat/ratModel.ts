import * as THREE from 'three';
import { makeWettable } from '../../render/materials';
import type { RatPose } from './gait';
import { type RatParams, resolveRatParams, type RatVariantId } from './params';
import { cloneArrays, ratShapeFor, type ShapeArrays } from './ratShape';
import { boneKind, boneLength, buildRatSkeleton, RAT_BODY_LENGTH, RAT_LIFT, TAIL_BONES, tailRadius, type BoneKind, type RatSkeletonDef } from './skeleton';
import { VerletChain, type TailStepOpts } from './tail';

/**
 * Procedural smooth rat, in meters, facing +z, +y up, +x on the rat's left. Base size is 0.2 m nose to tail base.
 * One skinned mesh (fur, ears, paws, tail in vertex colors; shape in `ratShape.ts`) plus a glossy-eye group: two draw
 * calls, whiskers one more. The rig is the anatomy skeleton generated from the params (`skeleton.ts`, 41 bones: skull,
 * jaw, neck, six spine bones, legs with shoulders and long hind feet, twelve tail bones). Bones are driven by `applyPose`
 * (gait, through the pose adapter) and `updateTail` (verlet, one point per tail bone). Cosmetics attach to socket nodes.
 */

export type SocketName = 'eyes' | 'neck' | 'mouth' | 'head' | 'body' | 'tail' | 'earL' | 'earR';
export const SOCKET_NAMES: readonly SocketName[] = ['eyes', 'neck', 'mouth', 'head', 'body', 'tail', 'earL', 'earR'];

export interface Cosmetic {
  object: THREE.Object3D;
  dispose(): void;
}

/** Bone names come from the generated skeleton (`skeleton.ts`); see its header for the list. */
export type BoneName = string;

type V = [number, number, number];

const L = RAT_LIFT;
const TAIL_SEGS = TAIL_BONES;

/**
 * Pose adapter (P2-051): the gait still writes the flat `RatPose` of the 21 bone rig (hips, chest, head, legs); these
 * shares spread the old single joints over the anatomy bones. Chest pitch and yaw bend the front three spine bones (their
 * weighted pivot sits where the old chest pivot was), the head turn is spread over the two neck bones and the skull.
 */
export const CHEST_SHARES: readonly number[] = [0, 0, 0, 0.15, 0.35, 0.5];
/** The chest shares for a spine of `n` bones: the same split over its last three bones. */
export function chestShares(n: number): number[] {
  const tail = CHEST_SHARES.slice(-3);
  return [...new Array<number>(Math.max(0, n - tail.length)).fill(0), ...tail.slice(Math.max(0, tail.length - n))];
}
export const HEAD_SHARES: readonly number[] = [0.2, 0.35, 0.45];
/** Distance of the tail socket from the tail base at tailLength 1 (m, model space): where the bandage sits. */
const TAIL_SOCKET_AT = 0.083;

export interface RatAnatomy {
  variant: string;
  scale: number;
  bones: Array<{ name: string; parent: string | null; kind: BoneKind; length: number }>;
  counts: Partial<Record<BoneKind, number>>;
  triangles: number;
  vertices: number;
  drawCalls: number;
  maxInfluences: number;
  tail: { bones: number; verletPoints: number; length: number; lengthBL: number; baseRadius: number; tipRadius: number; tipRatio: number };
}

export class RatModel {
  /** Owner positions and turns this (feet on the ground, yaw about y). */
  readonly object = new THREE.Group();
  /** Scaled child holding the skeleton and meshes. */
  readonly rig = new THREE.Group();
  readonly params: RatParams;
  readonly mesh: THREE.SkinnedMesh;
  readonly whiskers: THREE.LineSegments;
  readonly bones: Record<BoneName, THREE.Bone> = {};
  readonly sockets = {} as Record<SocketName, THREE.Object3D>;
  readonly tail: VerletChain;
  /** The generated anatomy rig this rat was built from. */
  readonly skeletonDef: RatSkeletonDef;
  private readonly boneOrder: BoneName[];
  private readonly restLocal: Record<BoneName, THREE.Vector3> = {};
  /** Rest (bind pose) head of every bone in model space. */
  private readonly rest: Record<string, V> = {};
  private readonly spineBones: THREE.Bone[];
  private readonly headBones: THREE.Bone[];
  private readonly tailBones: THREE.Bone[];
  /** Share of the chest turn the arms add themselves (spine bones after the one the shoulders hang off). */
  private readonly armChestShare: number;
  /** Chest pitch and yaw share of each spine bone. */
  private readonly chest: number[];
  private readonly cosmetics = new Map<SocketName, Cosmetic>();
  private readonly disposables: Array<{ dispose(): void }> = [];
  /** World collision for the tail (walls, ceilings); the player sets it once it has a physics world. */
  tailCollide: TailStepOpts['collide'] | null = null;
  private tailReady = false;
  private fade = 1;
  private tailLift = 0;
  private tailYaw = 0;
  /** Tail rest curve in hips space (m, unscaled), recomputed per step. */
  private readonly tailRest: THREE.Vector3[] = [];
  private readonly tailTargets: THREE.Vector3[] = [];
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpE = new THREE.Euler();
  private readonly segQuats: THREE.Quaternion[] = [];

  constructor(variant?: RatVariantId | Partial<RatParams>) {
    const params = resolveRatParams(variant);
    this.params = params;
    this.skeletonDef = buildRatSkeleton(params);
    for (const b of this.skeletonDef.bones) this.rest[b.name] = [...b.head];
    this.boneOrder = this.skeletonDef.bones.map((b) => b.name);
    this.object.name = `rat:${params.id}`;
    this.rig.scale.setScalar(params.scale);
    this.object.add(this.rig);

    // Bones with rest local positions.
    for (const name of this.boneOrder) {
      const b = new THREE.Bone();
      b.name = name;
      this.bones[name] = b;
    }
    for (const def of this.skeletonDef.bones) {
      const name = def.name;
      const parent = def.parent;
      const w = this.rest[name] as V;
      const pw = parent ? (this.rest[parent] as V) : ([0, 0, 0] as V);
      this.bone(name).position.set(w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]);
      this.restLocal[name] = this.bone(name).position.clone();
      if (parent) this.bone(parent).add(this.bone(name));
    }
    this.spineBones = this.skeletonDef.spine.map((n) => this.bone(n));
    this.headBones = [...this.skeletonDef.neck, 'skull'].map((n) => this.bone(n));
    this.tailBones = this.skeletonDef.tail.map((n) => this.bone(n));
    this.chest = chestShares(this.spineBones.length);
    {
      const sh = this.skeletonDef.bones.find((b) => b.name === 'shoulderL')?.parent ?? '';
      const at = this.skeletonDef.spine.indexOf(sh);
      this.armChestShare = at < 0 ? 0 : this.chest.slice(at + 1).reduce((a, b) => a + b, 0);
    }
    this.rig.add(this.bone('hips'));
    this.rig.updateMatrixWorld(true);

    const { fur, eyes } = this.buildGeometry(params);
    const skeleton = new THREE.Skeleton(this.boneOrder.map((n) => this.bone(n)));
    const furMat = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }), { wetRoughness: 0.45, darken: 0.72, envBoost: 1.4 });
    // Fake floor bounce: faces that point down (chin, throat, belly) get a share of their own colour back, because the
    // real lights never reach them and a front view went black. Strength 0 on top, about 0.3 straight down.
    furMat.onBeforeCompile = (shader): void => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float ratTail;\nvarying vec3 vRatP;\nvarying float vRatTail;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRatP = position;\nvRatTail = ratTail;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
        varying vec3 vRatP;
        varying float vRatTail;
        float ratHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float ratNoise(vec3 x) {
          vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(ratHash(i), ratHash(i + vec3(1,0,0)), f.x), mix(ratHash(i + vec3(0,1,0)), ratHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(ratHash(i + vec3(0,0,1)), ratHash(i + vec3(1,0,1)), f.x), mix(ratHash(i + vec3(0,1,1)), ratHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        // Fur strands: fine noise stretched along the body, faded out with distance so it never shimmers.
        float ratNear = 1.0 - smoothstep(0.35, 0.9, length(vViewPosition));
        if (vRatTail < 0.0) {
          float ratStrand = ratNoise(vec3(vRatP.x * 1100.0, vRatP.y * 1100.0, vRatP.z * 300.0)) - 0.5;
          diffuseColor.rgb *= 1.0 + ratStrand * 0.3 * ratNear;
        } else {
          // Tail: fine scale rings (one every 3.2 mm of rest length), soft grooves, faded out where a ring gets under
          // about two pixels so it never shimmers; the root end fades in from the fur.
          float ratRing = vRatTail / 0.0032;
          float ratAa = clamp(1.0 - fwidth(ratRing) * 1.6, 0.0, 1.0);
          float ratGroove = 1.0 - smoothstep(0.08, 0.32, abs(fract(ratRing) - 0.5) * 2.0 - 0.45);
          diffuseColor.rgb *= 1.0 - 0.2 * ratGroove * ratAa * smoothstep(0.004, 0.016, vRatTail);
        }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
        vec3 ratWorldN = inverseTransformDirection(normal, viewMatrix);
        totalEmissiveRadiance += diffuseColor.rgb * 0.05 * clamp(0.4 - 0.9 * ratWorldN.y, 0.0, 1.0);`,
        );
    };
    furMat.customProgramCacheKey = (): string => 'rat_fur_bounce_v4_tail';
    const eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.15 });
    this.disposables.push(furMat, eyeMat);
    const merged = this.assemble(fur, eyes);
    this.disposables.push(merged);
    this.mesh = new THREE.SkinnedMesh(merged, [furMat, eyeMat]);
    this.mesh.name = 'rat:body';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // bounding sphere of a skinned rest pose is fine, but the tail swings out of it
    this.rig.add(this.mesh);
    this.mesh.bind(skeleton);

    this.whiskers = this.buildWhiskers();
    this.bone('skull').add(this.whiskers);

    this.buildSockets();

    const seg = this.skeletonDef.tailSeg * params.scale;
    this.tail = new VerletChain(new Array<number>(TAIL_SEGS).fill(seg), { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
    for (let i = 0; i <= TAIL_SEGS; i++) {
      this.tailRest.push(new THREE.Vector3());
      this.tailTargets.push(new THREE.Vector3());
    }
    for (let i = 0; i < TAIL_SEGS; i++) this.segQuats.push(new THREE.Quaternion());
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Geometry

  private buildGeometry(p: RatParams): { fur: ShapeArrays; eyes: ShapeArrays } {
    const order = this.boneOrder;
    const shape = ratShapeFor(p, {
      skel: this.skeletonDef,
      index: (n) => {
        const i = order.indexOf(n);
        if (i < 0) throw new Error(`rat skeleton has no bone ${n}`);
        return i;
      },
    });
    return { fur: cloneArrays(shape.fur), eyes: cloneArrays(shape.eyes) };
  }

  /** One indexed geometry: fur triangles first (material 0), eye triangles after (material 1). */
  private assemble(fur: ShapeArrays, eyes: ShapeArrays): THREE.BufferGeometry {
    const nf = fur.position.length / 3;
    const cat = <T extends Float32Array | Uint16Array>(a: T, b: T): T => {
      const out = new (a.constructor as new (n: number) => T)(a.length + b.length);
      out.set(a, 0);
      out.set(b, a.length);
      return out;
    };
    const eyeIndex = eyes.index.map((i) => i + nf);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(cat(fur.position, eyes.position), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(cat(fur.normal, eyes.normal), 3));
    g.setAttribute('color', new THREE.BufferAttribute(cat(fur.color, eyes.color), 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(cat(fur.skinIndex, eyes.skinIndex), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(cat(fur.skinWeight, eyes.skinWeight), 4));
    g.setAttribute('ratTail', new THREE.BufferAttribute(cat(fur.tail, eyes.tail), 1));
    const index = new Uint32Array(fur.index.length + eyeIndex.length);
    index.set(fur.index, 0);
    index.set(eyeIndex, fur.index.length);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.addGroup(0, fur.index.length, 0);
    g.addGroup(fur.index.length, eyeIndex.length, 1);
    return g;
  }

  private buildWhiskers(): THREE.LineSegments {
    const verts: number[] = [];
    for (const side of [1, -1] as const) {
      for (let i = 0; i < 4; i++) {
        const row = i - 1.5;
        const x0 = side * 0.0085;
        const y0 = 0.0442 + L + row * 0.0028;
        const z0 = 0.1355;
        const spread = 0.35 + row * 0.16;
        const droop = row * 0.14;
        const len = 0.043 - Math.abs(row) * 0.004;
        const mx = x0 + side * Math.sin(spread) * len * 0.55;
        const my = y0 + Math.sin(droop) * len * 0.4 + 0.002;
        const mz = z0 + Math.cos(spread) * len * 0.55;
        const ex = x0 + side * Math.sin(spread + 0.1) * len;
        const ey = y0 + Math.sin(droop) * len * 0.9 - 0.004;
        const ez = z0 + Math.cos(spread + 0.1) * len;
        verts.push(x0, y0, z0, mx, my, mz, mx, my, mz, ex, ey, ez);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    // Local to the skull bone, so subtract the bone's rest position.
    const h = this.rest['skull'] as V;
    g.translate(-h[0], -h[1], -h[2]);
    const m = new THREE.LineBasicMaterial({ color: 0xe6dfd0, transparent: true, opacity: 0.85 });
    this.disposables.push(g, m);
    const l = new THREE.LineSegments(g, m);
    l.name = 'rat:whiskers';
    l.frustumCulled = false;
    return l;
  }

  private buildSockets(): void {
    const at = (name: SocketName, bone: BoneName, world: V): void => {
      const n = new THREE.Object3D();
      n.name = `socket:${name}`;
      const b = this.rest[bone] as V;
      n.position.set(world[0] - b[0], world[1] - b[1], world[2] - b[2]);
      this.bone(bone).add(n);
      this.sockets[name] = n;
    };
    const lastSpine = this.skeletonDef.spine[this.skeletonDef.spine.length - 1] as string;
    // Same rest positions as the 21 bone rig, so every cosmetic fits as before.
    at('eyes', 'skull', [0, 0.0595 + L, 0.1005]);
    at('neck', lastSpine, [0, 0.05 + L, 0.055]);
    at('mouth', 'skull', [0, 0.0375 + L, 0.139]);
    at('head', 'skull', [0, 0.0725 + L, 0.082]);
    at('body', 'hips', [0, 0.05 + L, -0.005]);
    const tb = this.skeletonDef.tailBase;
    const ts = TAIL_SOCKET_AT * this.params.tailLength;
    const ti = Math.min(TAIL_SEGS - 1, Math.floor(ts / this.skeletonDef.tailSeg));
    at('tail', this.skeletonDef.tail[ti] as string, [tb[0], tb[1], tb[2] - ts]);
    at('earL', 'earL', [0.0215, 0.0605 + L, 0.0675]);
    at('earR', 'earR', [-0.0215, 0.0605 + L, 0.0675]);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Animation

  /** A bone by name (throws on a typo: every name comes from the skeleton). */
  bone(name: BoneName): THREE.Bone {
    const b = this.bones[name];
    if (!b) throw new Error(`rat has no bone ${name}`);
    return b;
  }

  /** Applies a gait pose (the 21 bone `RatPose` keys) to the anatomy bones through the adapter. */
  applyPose(p: RatPose): void {
    const hips = this.bone('hips');
    const hr = this.restLocal['hips'] as THREE.Vector3;
    hips.position.set(hr.x, hr.y + p.bob, hr.z);
    hips.quaternion.setFromEuler(this.tmpE.set(p.hipsPitch, p.hipsYaw, p.hipsRoll, 'YXZ'));
    for (let i = 0; i < this.spineBones.length; i++) {
      const k = this.chest[i] ?? 0;
      (this.spineBones[i] as THREE.Bone).quaternion.setFromEuler(this.tmpE.set(p.chestPitch * k, p.chestYaw * k, 0, 'YXZ'));
    }
    for (let i = 0; i < this.headBones.length; i++) {
      const k = HEAD_SHARES[i] ?? 0;
      (this.headBones[i] as THREE.Bone).quaternion.setFromEuler(this.tmpE.set(p.headPitch * k, p.headYaw * k, p.headRoll * k, 'YXZ'));
    }
    this.bone('earL').rotation.set(-p.earBack * 0.7, 0, p.earBack * 0.5);
    this.bone('earR').rotation.set(-p.earBack * 0.7, 0, -p.earBack * 0.5);
    this.whiskers.scale.set(1 + p.whisker * 0.35, 1, 1 - p.whisker * 0.12);
    // The old front legs hung off the chest and turned with all of it; the shoulders now sit on an earlier spine bone, so
    // the arms get the chest share of the bones after it on top (same world angle as before).
    const ca = this.armChestShare;
    this.bone('upperArmL').rotation.set(p.flUp + p.chestPitch * ca, p.chestYaw * ca, p.splay);
    this.bone('forearmL').rotation.set(p.flLow, 0, 0);
    this.bone('upperArmR').rotation.set(p.frUp + p.chestPitch * ca, p.chestYaw * ca, -p.splay);
    this.bone('forearmR').rotation.set(p.frLow, 0, 0);
    this.bone('thighL').rotation.set(p.hlUp, 0, p.splay);
    this.bone('shinL').rotation.set(p.hlLow, 0, 0);
    this.bone('thighR').rotation.set(p.hrUp, 0, -p.splay);
    this.bone('shinR').rotation.set(p.hrLow, 0, 0);
    this.tailLift = p.tailLift;
    this.tailYaw = p.tailYaw;
  }

  /**
   * Rest curve of the tail in hips space, from the current lift and yaw. Droops toward the floor, then trails. The bends
   * are per unit length (the 8 segment curve of the old rig, resampled), so the shape does not depend on the bone count.
   */
  private computeTailRest(): void {
    const hipsRest = this.rest['hips'] as V;
    const tb = this.skeletonDef.tailBase;
    const seg = this.skeletonDef.tailSeg;
    const k = 8 / TAIL_SEGS;
    let x = tb[0] - hipsRest[0];
    let y = tb[1] - hipsRest[1];
    let z = tb[2] - hipsRest[2];
    let pitch = 0;
    let heading = 0;
    const yawIn = Math.max(-0.8, Math.min(0.8, this.tailYaw));
    this.tailRest[0]?.set(x, y, z);
    for (let i = 0; i < TAIL_SEGS; i++) {
      // Position of this segment on the old 8 segment curve.
      const o = (i + 0.5) * k - 0.5;
      const droop = o < 3 ? -0.3 + Math.max(0, o) * 0.1 : 0.02;
      pitch += (droop + (o < 3.5 ? this.tailLift * 0.4 : this.tailLift * 0.15)) * k;
      // Yaw accumulates along the tail, so a swing curls it instead of just shearing it sideways.
      heading += yawIn * 0.22 * (0.4 + (0.6 * i) / (TAIL_SEGS - 1)) * k;
      const cp = Math.cos(pitch);
      x += Math.sin(heading) * cp * seg;
      y += Math.sin(pitch) * seg;
      z -= Math.cos(heading) * cp * seg;
      this.tailRest[i + 1]?.set(x, y, z);
    }
  }

  /** Steps the verlet tail and writes the tail bone rotations. Call once per frame after `applyPose`. */
  updateTail(dt: number, opts: Partial<TailStepOpts> = {}): void {
    this.rig.updateMatrixWorld(true);
    this.computeTailRest();
    const hips = this.bone('hips');
    const groundY = this.object.getWorldPosition(this.tmpV).y;
    const floor = groundY + 0.004 * this.params.scale;
    for (let i = 0; i <= TAIL_SEGS; i++) {
      const t = this.tailTargets[i] as THREE.Vector3;
      t.copy(this.tailRest[i] as THREE.Vector3);
      hips.localToWorld(t);
      // A tail cannot rest below the floor, so the rest shape lies on it.
      if (i > 0 && t.y < floor) t.y = floor;
    }
    const root = this.tailTargets[0] as THREE.Vector3;
    const sc = this.params.scale;
    if (!this.tailReady) {
      this.tail.reset(root, { x: 0, y: 0, z: 0 });
      for (let i = 0; i <= TAIL_SEGS; i++) {
        const t = this.tailTargets[i] as THREE.Vector3;
        this.tail.pos[i * 3] = t.x;
        this.tail.pos[i * 3 + 1] = t.y;
        this.tail.pos[i * 3 + 2] = t.z;
      }
      this.tail.syncPrev();
      this.tailReady = true;
    }
    this.tail.step(dt, root, this.tailTargets, {
      groundY,
      radiusBase: 0.0065 * sc,
      radiusTip: Math.max(0.0012, tailRadius(1)) * sc,
      // Loose and floppy: the tip lags several centimeters on a turn or a sprint, so the tail whips.
      stiffness: 6.5,
      damping: 0.955,
      // Twelve points pick up S kinks on the floor that eight did not: a little bending stiffness keeps one smooth curve.
      smooth: 0.6,
      ...(this.tailCollide ? { collide: this.tailCollide } : {}),
      ...opts,
    });
    this.writeTailBones();
  }

  /** Distance (m, world) between the tail tip and where the rest shape wants it: zero standing still, large when whipped. */
  tailLag(): number {
    const t = this.tailTargets[TAIL_SEGS] as THREE.Vector3;
    const p = this.tail.point(TAIL_SEGS);
    return Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
  }

  private writeTailBones(): void {
    const rigQ = this.rig.getWorldQuaternion(this.tmpQ).clone();
    const rigInv = rigQ.clone().invert();
    const d = this.tmpV;
    const axis = new THREE.Vector3(0, 0, -1);
    let parent = this.bone('hips').quaternion;
    for (let i = 0; i < TAIL_SEGS; i++) {
      const a = this.tail.point(i);
      const b = this.tail.point(i + 1);
      d.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize().applyQuaternion(rigInv);
      const m = this.segQuats[i] as THREE.Quaternion;
      m.setFromUnitVectors(axis, d);
      const bone = this.tailBones[i] as THREE.Bone;
      bone.quaternion.copy(this.tmpQ2.copy(parent).invert()).multiply(m);
      parent = m;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Cosmetics

  /** Puts a cosmetic on a socket, replacing (and disposing) whatever was there. Pass null to clear. */
  setCosmetic(slot: SocketName, cosmetic: Cosmetic | null): void {
    const old = this.cosmetics.get(slot);
    if (old) {
      old.object.removeFromParent();
      old.dispose();
      this.cosmetics.delete(slot);
    }
    if (cosmetic) {
      // Cosmetics are cut for the default build; chunkier or leaner rats scale them across the body.
      if (slot === 'body' || slot === 'neck') cosmetic.object.scale.set(this.params.build, this.params.build, 1);
      // The bandage ring sits snug on the tapered tail tube (a hair wider than the tail where it is put).
      if (slot === 'tail') cosmetic.object.scale.set(1.06, 1.06, 1);
      this.sockets[slot].add(cosmetic.object);
      this.cosmetics.set(slot, cosmetic);
    }
  }

  cosmeticIn(slot: SocketName): Cosmetic | undefined {
    return this.cosmetics.get(slot);
  }

  /** World position of a socket (for tests and debug). */
  socketWorld(slot: SocketName, out = new THREE.Vector3()): THREE.Vector3 {
    this.rig.updateMatrixWorld(true);
    return this.sockets[slot].getWorldPosition(out);
  }

  /**
   * Anatomy report (P2-051, `debug.region('anatomy')` in rat_lab): every bone with its parent, kind and length in world
   * meters, the mesh budget (triangles, draw calls of the rat itself, cosmetics not counted) and the tail tube.
   */
  anatomy(): RatAnatomy {
    const sc = this.params.scale;
    const g = this.mesh.geometry;
    const sw = g.getAttribute('skinWeight');
    let maxInf = 0;
    for (let i = 0; i < sw.count; i++) {
      let n = 0;
      for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > 0) n++;
      maxInf = Math.max(maxInf, n);
    }
    const counts: Partial<Record<BoneKind, number>> = {};
    for (const b of this.skeletonDef.bones) counts[boneKind(b.name)] = (counts[boneKind(b.name)] ?? 0) + 1;
    const tailLen = this.skeletonDef.tailLength * sc;
    return {
      variant: this.params.id,
      scale: sc,
      bones: this.skeletonDef.bones.map((b) => ({ name: b.name, parent: b.parent, kind: boneKind(b.name), length: +(boneLength(b) * sc).toFixed(5) })),
      counts,
      triangles: (g.getIndex()?.count ?? 0) / 3,
      vertices: g.getAttribute('position').count,
      // Fur and eyes are two groups of one skinned mesh, the whiskers one line mesh.
      drawCalls: g.groups.length + 1,
      maxInfluences: maxInf,
      tail: {
        bones: this.skeletonDef.tail.length,
        verletPoints: this.tail.n,
        length: +tailLen.toFixed(4),
        lengthBL: +(tailLen / (RAT_BODY_LENGTH * sc)).toFixed(3),
        baseRadius: +(tailRadius(0) * sc).toFixed(5),
        tipRadius: +(tailRadius(1) * sc).toFixed(5),
        tipRatio: +(tailRadius(1) / tailRadius(0)).toFixed(3),
      },
    };
  }

  /** Current fade (1 = solid, 0 = hidden). */
  get fadeValue(): number {
    return this.fade;
  }

  /**
   * Fades the whole rat (fur, eyes, whiskers, cosmetics) to `alpha` 0..1, hidden at 0. Used when the camera is pressed
   * against a wall. Shadows are unaffected (the depth pass ignores opacity), so a hidden rat still shades the floor.
   */
  setFade(alpha: number): void {
    const a = Math.min(1, Math.max(0, alpha));
    if (a === this.fade) return;
    this.fade = a;
    this.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh && !(o as THREE.LineSegments).isLineSegments) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const data = m.userData as { baseOpacity?: number; baseTransparent?: boolean };
        data.baseOpacity ??= m.opacity;
        data.baseTransparent ??= m.transparent;
        m.opacity = data.baseOpacity * a;
        const transparent = data.baseTransparent || a < 0.999;
        if (m.transparent !== transparent) {
          // `transparent` is part of the shader program (an opaque material forces alpha 1), so three only notices the
          // change with needsUpdate. Only on a change: the program is cached after the first compile (see RegionRuntime.load).
          m.transparent = transparent;
          m.needsUpdate = true;
        }
      }
    });
  }

  /** Teleport: lays the tail out in its rest shape at the current pose (after a respawn). */
  resetTail(): void {
    this.tailReady = false;
  }

  dispose(): void {
    for (const slot of [...this.cosmetics.keys()]) this.setCosmetic(slot, null);
    for (const d of this.disposables) d.dispose();
    this.mesh.skeleton.dispose();
    this.object.removeFromParent();
  }
}
