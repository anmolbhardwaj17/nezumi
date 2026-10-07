import * as THREE from 'three';
import { makeWettable } from '../../render/materials';
import type { RatPose } from './gait';
import { type RatParams, resolveRatParams, type RatVariantId } from './params';
import { cloneArrays, ratShapeFor, type ShapeArrays } from './ratShape';
import { VerletChain, type TailStepOpts } from './tail';

/**
 * Procedural smooth rat, in meters, facing +z, +y up, +x on the rat's left. Base size is 0.2 m nose to tail base.
 * One skinned mesh (fur, ears, paws, tail in vertex colors; shape in `ratShape.ts`) plus a glossy-eye group: two draw
 * calls, whiskers one more. Bones are driven by `applyPose` (gait) and `updateTail` (verlet). Cosmetics attach to socket nodes.
 */

export type SocketName = 'eyes' | 'neck' | 'mouth' | 'head' | 'body' | 'tail' | 'earL' | 'earR';
export const SOCKET_NAMES: readonly SocketName[] = ['eyes', 'neck', 'mouth', 'head', 'body', 'tail', 'earL', 'earR'];

export interface Cosmetic {
  object: THREE.Object3D;
  dispose(): void;
}

const BONE_NAMES = [
  'hips', 'chest', 'head', 'earL', 'earR',
  'flUp', 'flLow', 'frUp', 'frLow', 'hlUp', 'hlLow', 'hrUp', 'hrLow',
  'tail0', 'tail1', 'tail2', 'tail3', 'tail4', 'tail5', 'tail6', 'tail7',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

type V = [number, number, number];

/** Rest (bind pose) world position of every bone in model space. */
/** Everything stands this much higher than the first sketch so the legs show under the belly. */
const L = 0.007;
const REST: Record<string, V> = {
  hips: [0, 0.042 + L, -0.035],
  chest: [0, 0.045 + L, 0.03],
  head: [0, 0.05 + L, 0.06],
  earL: [0.02, 0.074 + L, 0.07],
  earR: [-0.02, 0.074 + L, 0.07],
  flUp: [0.0235, 0.042 + L, 0.032],
  frUp: [-0.0235, 0.042 + L, 0.032],
  hlUp: [0.03, 0.042 + L, -0.05],
  hrUp: [-0.03, 0.042 + L, -0.05],
};
const UPPER = 0.026;
for (const k of ['fl', 'fr', 'hl', 'hr']) {
  const u = REST[`${k}Up`] as V;
  REST[`${k}Low`] = [u[0], u[1] - UPPER, u[2]];
}
const TAIL_SEGS = 8;
const TAIL_BASE: V = [0, 0.041 + L, -0.083];
const TAIL_LEN = 0.19;
const TAIL_SEG_LEN = TAIL_LEN / TAIL_SEGS;

/** Rest positions for one rat: the shared table plus a tail chain scaled by the tail length. */
function restFor(tailLength: number): Record<string, V> {
  const r: Record<string, V> = { ...REST };
  for (let i = 0; i < TAIL_SEGS; i++) r[`tail${i}`] = [TAIL_BASE[0], TAIL_BASE[1], TAIL_BASE[2] - i * TAIL_SEG_LEN * tailLength];
  return r;
}

const PARENT: Record<BoneName, BoneName | null> = {
  hips: null, chest: 'hips', head: 'chest', earL: 'head', earR: 'head',
  flUp: 'chest', flLow: 'flUp', frUp: 'chest', frLow: 'frUp',
  hlUp: 'hips', hlLow: 'hlUp', hrUp: 'hips', hrLow: 'hrUp',
  tail0: 'hips', tail1: 'tail0', tail2: 'tail1', tail3: 'tail2', tail4: 'tail3', tail5: 'tail4', tail6: 'tail5', tail7: 'tail6',
};

const boneIndex = (n: BoneName): number => BONE_NAMES.indexOf(n);

export class RatModel {
  /** Owner positions and turns this (feet on the ground, yaw about y). */
  readonly object = new THREE.Group();
  /** Scaled child holding the skeleton and meshes. */
  readonly rig = new THREE.Group();
  readonly params: RatParams;
  readonly mesh: THREE.SkinnedMesh;
  readonly whiskers: THREE.LineSegments;
  readonly bones = {} as Record<BoneName, THREE.Bone>;
  readonly sockets = {} as Record<SocketName, THREE.Object3D>;
  readonly tail: VerletChain;
  private readonly restLocal = {} as Record<BoneName, THREE.Vector3>;
  private readonly rest: Record<string, V>;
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
    this.rest = restFor(params.tailLength);
    this.object.name = `rat:${params.id}`;
    this.rig.scale.setScalar(params.scale);
    this.object.add(this.rig);

    // Bones with rest local positions.
    for (const name of BONE_NAMES) {
      const b = new THREE.Bone();
      b.name = name;
      this.bones[name] = b;
    }
    for (const name of BONE_NAMES) {
      const parent = PARENT[name];
      const w = this.rest[name] as V;
      const pw = parent ? (this.rest[parent] as V) : ([0, 0, 0] as V);
      this.bones[name].position.set(w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]);
      this.restLocal[name] = this.bones[name].position.clone();
      if (parent) this.bones[parent].add(this.bones[name]);
    }
    this.rig.add(this.bones.hips);
    this.rig.updateMatrixWorld(true);

    const { fur, eyes } = this.buildGeometry(params);
    const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => this.bones[n]));
    const furMat = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }), { wetRoughness: 0.45, darken: 0.72, envBoost: 1.4 });
    // Fake floor bounce: faces that point down (chin, throat, belly) get a share of their own colour back, because the
    // real lights never reach them and a front view went black. Strength 0 on top, about 0.3 straight down.
    furMat.onBeforeCompile = (shader): void => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRatP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRatP = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
        varying vec3 vRatP;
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
        float ratStrand = ratNoise(vec3(vRatP.x * 1100.0, vRatP.y * 1100.0, vRatP.z * 300.0)) - 0.5;
        diffuseColor.rgb *= 1.0 + ratStrand * 0.3 * (1.0 - smoothstep(0.35, 0.9, length(vViewPosition)));`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
        vec3 ratWorldN = inverseTransformDirection(normal, viewMatrix);
        totalEmissiveRadiance += diffuseColor.rgb * 0.05 * clamp(0.4 - 0.9 * ratWorldN.y, 0.0, 1.0);`,
        );
    };
    furMat.customProgramCacheKey = (): string => 'rat_fur_bounce_v3';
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
    this.bones.head.add(this.whiskers);

    this.buildSockets();

    const seg = TAIL_SEG_LEN * params.scale * params.tailLength;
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
    const shape = ratShapeFor(p, {
      rest: this.rest,
      index: (n) => boneIndex(n as BoneName),
      tailSegs: TAIL_SEGS,
      tailBase: TAIL_BASE,
      tailLen: TAIL_LEN,
      lift: L,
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
    // Local to the head bone, so subtract the bone's rest position.
    const h = this.rest['head'] as V;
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
      this.bones[bone].add(n);
      this.sockets[name] = n;
    };
    at('eyes', 'head', [0, 0.0595 + L, 0.1005]);
    at('neck', 'chest', [0, 0.05 + L, 0.055]);
    at('mouth', 'head', [0, 0.0375 + L, 0.139]);
    at('head', 'head', [0, 0.0725 + L, 0.082]);
    at('body', 'hips', [0, 0.05 + L, -0.005]);
    at('tail', 'tail3', [0, TAIL_BASE[1], -0.083 - 3.5 * TAIL_SEG_LEN * this.params.tailLength]);
    at('earL', 'earL', [0.0215, 0.0605 + L, 0.0675]);
    at('earR', 'earR', [-0.0215, 0.0605 + L, 0.0675]);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Animation

  /** Applies a gait pose to the bones. */
  applyPose(p: RatPose): void {
    const b = this.bones;
    b.hips.position.set(this.restLocal.hips.x, this.restLocal.hips.y + p.bob, this.restLocal.hips.z);
    b.hips.quaternion.setFromEuler(this.tmpE.set(p.hipsPitch, p.hipsYaw, p.hipsRoll, 'YXZ'));
    b.chest.quaternion.setFromEuler(this.tmpE.set(p.chestPitch, p.chestYaw, 0, 'YXZ'));
    b.head.quaternion.setFromEuler(this.tmpE.set(p.headPitch, p.headYaw, p.headRoll, 'YXZ'));
    b.earL.rotation.set(-p.earBack * 0.7, 0, p.earBack * 0.5);
    b.earR.rotation.set(-p.earBack * 0.7, 0, -p.earBack * 0.5);
    this.whiskers.scale.set(1 + p.whisker * 0.35, 1, 1 - p.whisker * 0.12);
    b.flUp.rotation.set(p.flUp, 0, p.splay);
    b.flLow.rotation.set(p.flLow, 0, 0);
    b.frUp.rotation.set(p.frUp, 0, -p.splay);
    b.frLow.rotation.set(p.frLow, 0, 0);
    b.hlUp.rotation.set(p.hlUp, 0, p.splay);
    b.hlLow.rotation.set(p.hlLow, 0, 0);
    b.hrUp.rotation.set(p.hrUp, 0, -p.splay);
    b.hrLow.rotation.set(p.hrLow, 0, 0);
    this.tailLift = p.tailLift;
    this.tailYaw = p.tailYaw;
  }

  /** Rest curve of the tail in hips space, from the current lift and yaw. Droops toward the floor, then trails. */
  private computeTailRest(): void {
    const hipsRest = this.rest['hips'] as V;
    const seg = TAIL_SEG_LEN * this.params.tailLength;
    let x = TAIL_BASE[0] - hipsRest[0];
    let y = TAIL_BASE[1] - hipsRest[1];
    let z = TAIL_BASE[2] - hipsRest[2];
    let pitch = 0;
    let heading = 0;
    const yawIn = Math.max(-0.8, Math.min(0.8, this.tailYaw));
    this.tailRest[0]?.set(x, y, z);
    for (let i = 0; i < TAIL_SEGS; i++) {
      const droop = i < 3 ? -0.3 + i * 0.1 : 0.02;
      pitch += droop + (i < 4 ? this.tailLift * 0.4 : this.tailLift * 0.15);
      // Yaw accumulates along the tail, so a swing curls it instead of just shearing it sideways.
      heading += yawIn * 0.22 * (0.4 + (0.6 * i) / (TAIL_SEGS - 1));
      const yaw = heading;
      const cp = Math.cos(pitch);
      x += Math.sin(yaw) * cp * seg;
      y += Math.sin(pitch) * seg;
      z -= Math.cos(yaw) * cp * seg;
      this.tailRest[i + 1]?.set(x, y, z);
    }
  }

  /** Steps the verlet tail and writes the tail bone rotations. Call once per frame after `applyPose`. */
  updateTail(dt: number, opts: Partial<TailStepOpts> = {}): void {
    this.rig.updateMatrixWorld(true);
    this.computeTailRest();
    const hips = this.bones.hips;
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
      radiusTip: 0.0017 * sc,
      // Loose and floppy: the tip lags several centimeters on a turn or a sprint, so the tail whips.
      stiffness: 6.5,
      damping: 0.955,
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
    let parent = this.bones.hips.quaternion;
    for (let i = 0; i < TAIL_SEGS; i++) {
      const a = this.tail.point(i);
      const b = this.tail.point(i + 1);
      d.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize().applyQuaternion(rigInv);
      const m = this.segQuats[i] as THREE.Quaternion;
      m.setFromUnitVectors(axis, d);
      const bone = this.bones[`tail${i}` as BoneName];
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
