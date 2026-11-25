import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeWettable } from '../../render/materials';
import { actorCulling, actorShadowCell, clusterIndex, useShadowLod } from '../../render/lodIndex';
import { solveGait, type RatPose } from './gait';
import { BonePose, gaitToBones, rigInfo, type RigInfo } from './clips/rig';
import { bindClip, sampleClip } from './clips/pose';
import { quatFromEuler } from './clips/quat';
import { CLIPS } from './clips/library';
import { type RatParams, resolveRatParams, type RatVariantId } from './params';
import { cloneArrays, ratShapeFor, TORSO_SOCKETS, type RatLandmarks, type ShapeArrays } from './ratShape';
import { boneKind, boneLength, buildRatSkeleton, EAR, RAT_BODY_LENGTH, RAT_LIFT, TAIL_BONES, tailRadius, type BoneKind, type RatSkeletonDef } from './skeleton';
import { VerletChain, type TailStepOpts } from './tail';
import { groundYOf, type GroundYFn } from './feet';
import type { FaceFrame } from './face/faceRig';
import { PROBE_FRAG_DECL, probeFragBody, probeProgramKey, probeUniforms, registerProbeActor, type ProbeUniforms } from '../../render/probes';
import { eyeUniforms, furFaceUniforms, FUR_FACE_FRAGMENT, FUR_FACE_FRAGMENT_DECL, FUR_FACE_VERTEX, FUR_FACE_VERTEX_DECL, patchEyeShader, type EyeUniforms, type FurFaceUniforms } from './face/faceShader';

/**
 * P7-254: the breath in the flanks (vertex, rest pose, before skinning): body fur over the ribs (model z about -0.03 to 0.05,
 * not the limbs, not the tail) moves out along its normal by `ratBreath`, most on the sides, 0.3 of it on the top of the
 * back (P7-260: 0.1 before, the back's rise did not read).
 */
const FUR_BREATH_VERTEX = `
if (ratTail < 0.0 && ratBreath != 0.0) {
  float ratRib = smoothstep(-0.035, -0.005, position.z) * (1.0 - smoothstep(0.03, 0.052, position.z));
  float ratSide = 0.45 + 0.55 * abs(objectNormal.x) - 0.15 * max(objectNormal.y, 0.0);
  transformed += objectNormal * (ratBreath * ratRib * ratSide * (1.0 - ratLimb));
}`;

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
  /**
   * P4-016: cloth that bends with the body. Its meshes are built in the socket frame like any other piece; `setCosmetic`
   * moves them into the body frame and binds them to the rat's skeleton as SkinnedMeshes, each vertex with the skin
   * weights of the fur under it (or under its `skinAt` attribute point, socket frame, e.g. a sleeve hanging from its
   * seam). Rigid pieces (the default) ride their socket's bone and sink into the fur where the body bends.
   */
  skin?: boolean;
}

/** Bone names come from the generated skeleton (`skeleton.ts`); see its header for the list. */
export type BoneName = string;

type V = [number, number, number];

const L = RAT_LIFT;
const TAIL_SEGS = TAIL_BONES;
/**
 * P2-109: a tail over an edge drapes down it. A rest point whose floor is more than `below` m (scale 1) under the feet is
 * over a drop; from there each rest segment turns `turn` rad further down, up to `max` rad (about 70 degrees).
 */
const TAIL_DRAPE = { below: 0.06, turn: 0.32, max: 1.2 } as const;
const WHISKER_SEGS = 3;
// The gait adapter's tables live with the clip rig (P2-053) and are re-exported here for older imports.
export { STANCE_DROP, CHEST_SHARES, chestShares, HEAD_SHARES } from './clips/rig';
/** Share of the tail's swing (its rest yaw) taken at the root joint, the rest bends along the tail (P2-055). */
const TAIL_ROOT_BEND = 0.45;
/** P5-012: the arm gear's seat: off the forearm bone's axis out to the rat's left (m at scale 1, the leg's half thickness), and how far from the elbow toward the wrist (share). */
const ARM_GEAR = { out: 0.0042, at: 0.25, guardAt: 0.85, guardOut: 0.004 } as const;
/**
 * P7-216: the wrist bracelet (`RatParams.bracelet`): where along the forearm (0 elbow, 1 paw), the fur ring it is fitted to
 * (half its width along the bone and how far out it looks, m), how far over the fur it lies, the string's and the knot's radius.
 * P7-221: a thicker cord (2 mm) and a bigger knot, so the red reads at the ceremony's distance; `glow` is its emissive share.
 */
const BRACELET = { at: 0.72, band: 0.0012, reach: 0.009, lift: 0.0006, tube: 0.001, knot: 0.0018, glow: 0.3 } as const;
/** P7-216: a silver coat's lock tips: cool and pale instead of the warm agouti gold. */
const SILVER_TIPS = new THREE.Vector3(1.3, 1.34, 1.42);
/**
 * P7-147: a soaked coat (`RatParams.wet`, Gonzo): the lock tips stay the coat's own dark brown (wet hair does not catch the
 * light as dry agouti tips do), the dry roughness drops toward `rough` and the fur gets a little wet gloss.
 */
const WET_COAT = { tips: new THREE.Vector3(1.06, 1.0, 0.94), rough: 0.5, specTint: 1.2 } as const;
/**
 * P7-393: the lantern rim (`setRim`) is an outline for a far camera (the boss camera at 3 to 6 m). Seen close (a cutscene
 * face shot under 1 m) the same grazing band covered half the body and turned the dark coat tan. From `far` m in it keeps
 * its full strength and its 2.6 falloff; toward `near` m it drops to `nearK` and tightens to a thin edge (`nearPow`).
 */
export const RIM_VIEW = { near: 0.9, far: 3.5, nearK: 0.3, nearPow: 6.0, farPow: 2.6 } as const;
/** Distance of the tail socket from the tail base at tailLength 1 (m, model space): where the bandage sits. */
const TAIL_SOCKET_AT = 0.083;

/**
 * P7-417 / P7-391: the shadow pass draws the fur through a clustered index (`render/lodIndex.ts`, m in the world: `cell`
 * on High, about 10k triangles in place of 50k; `cellLow` on Low and Medium, about 5k) and skips the eyes (inside the
 * head's outline). The key light's shadow texel is 5 mm on High and 1 to 2 cm on Medium and Low, its normal bias 12 mm,
 * so the clustered caster casts the same shadow.
 */
export const RAT_SHADOW_LOD = { cell: 0.004, cellLow: 0.006, minTriangles: 1500 } as const;
const ratShadowCell = (): number => actorShadowCell(RAT_SHADOW_LOD.cell, RAT_SHADOW_LOD.cellLow);
const shadowIndices = new WeakMap<object, THREE.BufferAttribute>();
function shadowIndexFor(shape: object, geo: THREE.BufferGeometry, scale: number): THREE.BufferAttribute | null {
  let a = shadowIndices.get(shape);
  if (!a) {
    const fur = geo.groups[0];
    const idx = geo.getIndex();
    if (!fur || !idx) return null;
    const ci = clusterIndex(geo.getAttribute('position').array, idx.array, { cell: ratShadowCell() / Math.max(0.2, scale), start: fur.start, count: fur.count, normals: geo.getAttribute('normal').array });
    // One attribute per body shape: every rat of that shape shares its GPU buffer (kept with the shape cache).
    a = new THREE.BufferAttribute(ci, 1);
    shadowIndices.set(shape, a);
  }
  return a;
}

/**
 * P2-169: the rest geometry's bounding sphere per body shape, grown so a swung tail or a stretch stays inside. P7-417: twice
 * its radius (it is the frustum cull sphere now): the tail is about half the rest length and swings round the hips.
 */
const restSpheres = new WeakMap<object, THREE.Sphere>();
function restSphereFor(shape: object, geo: THREE.BufferGeometry): THREE.Sphere {
  let s = restSpheres.get(shape);
  if (!s) {
    geo.computeBoundingSphere();
    s = (geo.boundingSphere ?? new THREE.Sphere()).clone();
    s.radius = Math.max(0.05, s.radius * 2);
    restSpheres.set(shape, s);
  }
  return s.clone();
}

export interface RatAnatomy {
  variant: string;
  scale: number;
  bones: Array<{ name: string; parent: string | null; kind: BoneKind; length: number }>;
  counts: Partial<Record<BoneKind, number>>;
  triangles: number;
  vertices: number;
  drawCalls: number;
  maxInfluences: number;
  /** `length` is the whole tube from its base inside the rump; `visible` (and `lengthBL`) from the rump edge to the tip. */
  tail: { bones: number; verletPoints: number; length: number; visible: number; lengthBL: number; baseRadius: number; tipRadius: number; tipRatio: number };
  /** Body shape measurements (P2-052, GAME.md "Rat anatomy" shape rows), world meters at this rat's scale. */
  shape: RatShapeMetrics;
}

/** Shape measurements of a rat (meters, world scale, feet on the floor at y 0). */
export interface RatShapeMetrics {
  /** Highest point of the back between the tail root and the neck, standing (idle). */
  backHeight: number;
  /** Lowest point of the belly midline between the front and hind legs: standing, and the highest and lowest over a walk cycle. */
  belly: { idle: number; walkMax: number; walkMin: number };
  /** Widest point across the haunches and across the shoulders (front legs included), standing. */
  hipWidth: number;
  shoulderWidth: number;
  hipToShoulder: number;
  /** Ear height (rest), each ear; `whole` is the undamaged ear (the taller one). */
  ear: { L: number; R: number; whole: number; width: number };
  eyeRadius: number;
  whiskers: { perSide: number; minLength: number; maxLength: number };
  /** Front paw (palm to finger tips) and hind foot (heel to toe tips) lengths, rest; fingers, thumb, toes. */
  frontPawLength: number;
  hindFootLength: number;
  footToPaw: number;
  fingers: number;
  thumb: boolean;
  toes: number;
  /** Standing: how far the hind sole tilts from the floor (degrees, toes up positive) and the lowest point of each paw. */
  hindFootTilt: number;
  hindFootGap: number;
  frontPawGap: number;
  /** Highest point of the rat (ears included, tail not) standing and in the full squeeze crawl. */
  height: number;
  crawlHeight: number;
  /** Snout length from the front of the eye to the nose tip. */
  snoutLength: number;
}

interface WhiskerDef {
  root: V;
  /** Horizontal angle out from straight ahead, elevation, length. */
  spread: number;
  rise: number;
  length: number;
  side: 1 | -1;
  /** P2-025 singed whiskers: a zigzag added to the elevation of each segment (0 for a straight whisker). */
  kink: number;
}

export class RatModel {
  /** Owner positions and turns this (feet on the ground, yaw about y). */
  readonly object = new THREE.Group();
  /** Scaled child holding the skeleton and meshes. */
  readonly rig = new THREE.Group();
  readonly params: RatParams;
  readonly mesh: THREE.SkinnedMesh;
  whiskers!: THREE.LineSegments;
  readonly bones: Record<BoneName, THREE.Bone> = {};
  readonly sockets = {} as Record<SocketName, THREE.Object3D>;
  /** Each socket's rest position in the body mesh's frame (P4-016: where skinned cloth is moved from its socket frame). */
  private readonly socketRest = {} as Record<SocketName, V>;
  /** P7-393: the neck socket's rest offset from the last spine bone (`followNeck`). */
  private neckSocketRest: THREE.Vector3 | null = null;
  /** P7-393: the share of neck0's turn the neck socket follows (`RatParams.neckFollow`; 0 keeps it on the last spine bone). */
  neckFollow = 0;
  readonly tail: VerletChain;
  /** The generated anatomy rig this rat was built from. */
  readonly skeletonDef: RatSkeletonDef;
  private readonly boneOrder: BoneName[];
  private readonly restLocal: Record<BoneName, THREE.Vector3> = {};
  /** Rest (bind pose) head of every bone in model space. */
  private readonly rest: Record<string, V> = {};
  private readonly tailBones: THREE.Bone[];
  /** The rig as the clip system sees it (P2-053) and the pose the gait adapter writes into. */
  readonly rigInfo: RigInfo;
  private readonly gaitBones: BonePose;
  /** Bones in rig order (same order as `rigInfo.names`). */
  private readonly ordered: THREE.Bone[];
  private readonly quat4 = new Float64Array(4);
  private readonly cosmetics = new Map<SocketName, Cosmetic>();
  /** P5-012: gear strapped to the left foreleg (the bottle-cap shield), riding the forearm bone, or null. */
  private armGear: Cosmetic | null = null;
  /** P5-016: gear strapped to the right foreleg (the magnet charm), or null. */
  private armGearR: Cosmetic | null = null;
  /** Rest landmarks measured on this rat's field (eyes, brow, mouth, whisker pad). */
  readonly landmarks: RatLandmarks;
  /**
   * P2-169: the cached body shape this model's geometry was made from (`ratShapeFor`): models of the same look share it, so
   * per geometry work that depends only on the shape (the HUD's hull points, `RatBodyBox`) is done once per look.
   */
  readonly shapeKey: object;
  /** Vertex ranges of the named mesh parts (body, pawFL, footHL ...), for shape measurements and the clip probe. */
  readonly ranges: Record<string, [number, number]>;
  /** Marked vertices (P2-082 `earBaseL` / `earBaseR`: the rim of each ear where it meets the head). */
  readonly marks: Record<string, number[]>;
  private readonly whiskerDefs: WhiskerDef[] = [];
  private whiskerWritten = Number.NaN;
  /** Whisker fan spread from the face (P2-073: -1 bunched back against the face, 1 fanned wide). */
  private whiskerSpread = 0;
  private whiskerSpreadWritten = 0;
  /** Face rig uniforms (P2-073): the eye material (lids, gaze, iris) and the fur material (brows, nose, wrinkles). */
  readonly eyeU: EyeUniforms = eyeUniforms();
  readonly furU: FurFaceUniforms = furFaceUniforms();
  /** P5-030: the lantern rim's colour times its strength (`setRim`; black is off). */
  readonly rimU = { ratRim: { value: new THREE.Color(0, 0, 0) } };
  /** P7-216: the fur locks' tip tint: the warm agouti gold, or cool for a `silver` coat (`RatParams.silver`). */
  readonly tipU = { ratTipTint: { value: new THREE.Vector3(1.4, 1.28, 1.1) }, ratWet: { value: 0 }, ratSpecTint: { value: 0 } };
  /** P2B-007: the light probe term of the fur shader (written each frame by `ProbeSystem`). */
  readonly probeU: ProbeUniforms = probeUniforms();
  /** P7-254: the flanks' breath (m at scale 1 along the skin's normal over the ribs; `setBreath`). */
  readonly breathU = { ratBreath: { value: 0 } };
  private whiskerFloored = false;
  private readonly tmpM = new THREE.Matrix4();
  private readonly disposables: Array<{ dispose(): void }> = [];
  /** World collision for the tail (walls, ceilings); the player sets it once it has a physics world. */
  tailCollide: TailStepOpts['collide'] | null = null;
  /**
   * Ground under the tail (P2-054: ramps and steps): world height at (x, z) for a ray from `yRef` down, or null. Without
   * it the tail lies on the plane of the feet.
   */
  tailGround: ((x: number, z: number, yRef: number) => { y: number } | null) | null = null;
  /**
   * Surface following tail (P2-081): world rest targets along the surface path behind the hips (13 points, the root
   * first), blended over the body's rest shape by `weight`, and a push out of the surface the body follows.
   */
  tailFollow: { targets: readonly THREE.Vector3[]; weight: number; push: (p: { x: number; y: number; z: number }, radius: number) => boolean } | null = null;
  private tailReady = false;
  private fade = 1;
  private tailLift = 0;
  private tailYaw = 0;
  /** Extra bend per tail bone (P2-053 tail rest poses: a sleeping curl) and the pull multiplier toward the rest shape. */
  private tailCurlPitch = 0;
  private tailCurlYaw = 0;
  private tailStiff = 1;
  /** 1 when the tail rests on the plane of the feet, 0 when it hangs free (a clip off the floor). */
  private tailFloor = 1;
  /**
   * In the air (P2-127, `setTailAir`): the rest curve blends by `tailAirW` to a soft line whose pitch (rad, + up and back,
   * hips frame) runs from `tailAirBase` at the rump to `tailAirTip` at the tip: up and back, the tip trailing flatter.
   */
  private tailAirW = 0;
  private tailAirBase = 0;
  private tailAirTip = 0;
  private tailAirCurl = 0;
  /**
   * P2-061: 0..1, how much of the soft line is held level in the body's frame instead of the hips' (a balance line: the
   * gallop pitches the hips, and a stiff tail on the hips' frame whipped 50 degrees up and down at a sprint).
   */
  private tailAirLevel = 0;
  /** Tail rest curve in hips space (m, unscaled), recomputed per step. */
  private readonly tailRest: THREE.Vector3[] = [];
  private readonly tailTargets: THREE.Vector3[] = [];
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();
  private readonly aimC = new THREE.Vector3();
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
    this.tailBones = this.skeletonDef.tail.map((n) => this.bone(n));
    this.rigInfo = rigInfo(this.skeletonDef, params.build);
    this.gaitBones = new BonePose(this.rigInfo);
    this.ordered = this.rigInfo.names.map((n) => this.bone(n));
    this.rig.add(this.bone('hips'));
    this.rig.updateMatrixWorld(true);

    const { fur, eyes, landmarks, shape } = this.buildGeometry(params);
    this.landmarks = landmarks;
    this.shapeKey = shape;
    this.ranges = fur.ranges;
    this.marks = fur.marks ?? {};
    this.initFace();
    const skeleton = new THREE.Skeleton(this.boneOrder.map((n) => this.bone(n)));
    const wet = Math.min(1, Math.max(0, params.wet ?? 0));
    const furMat = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 + (WET_COAT.rough - 0.88) * wet, metalness: 0 }), { wetRoughness: 0.45 - 0.1 * wet, darken: 0.72, envBoost: 1.4 + 0.8 * wet });
    // Fake floor bounce: faces that point down (chin, throat, belly) get a share of their own colour back, because the
    // real lights never reach them and a front view went black. Strength 0 on top, about 0.3 straight down.
    furMat.onBeforeCompile = (shader): void => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nattribute float ratTail;\nattribute float ratLimb;\nvarying vec3 vRatP;\nvarying float vRatTail;\nvarying float vRatLimb;\nuniform float ratBreath;${FUR_FACE_VERTEX_DECL}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvRatP = position;\nvRatTail = ratTail;\nvRatLimb = ratLimb;${FUR_FACE_VERTEX}${FUR_BREATH_VERTEX}`);
      Object.assign(shader.uniforms, this.furU, this.probeU, this.rimU, this.tipU, this.breathU);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
        varying vec3 vRatP;
        varying float vRatTail;
        varying float vRatLimb;
        uniform vec3 ratRim;
        uniform vec3 ratTipTint;
        uniform float ratWet;
        uniform float ratSpecTint;${FUR_FACE_FRAGMENT_DECL}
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
          // Fur clumps (P2-128): locks a few mm wide and about 1.5 cm long, laid back along the body, darker at the roots
          // and lighter at the tips, so the coat reads as fur at play distance (0.5 to 1 m). Faded where a lock gets under
          // about three pixels (fwidth), so it never shimmers.
          vec3 ratLockP = vec3(vRatP.x * 330.0, vRatP.y * 330.0, vRatP.z * 75.0);
          float ratLockAa = clamp(1.6 - length(fwidth(ratLockP)) * 1.1, 0.0, 1.0);
          float ratLock = ratNoise(ratLockP) * 0.65 + ratNoise(ratLockP * 2.3 + 11.0) * 0.35 - 0.5;
          // Lock tips go a warm gold (agouti, like the title rat's coat), the gaps between locks go dark.
          // P7-216: silver coats (Ginko as the oyabun) take cool tips instead (ratTipTint).
          vec3 ratTip = diffuseColor.rgb * ratTipTint;
          // P7-147: a wet coat (ratWet) clumps into matted locks: deeper gaps between them, duller tips.
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 + min(ratLock, 0.0) * (1.1 + 0.6 * ratWet) * ratLockAa), ratTip, smoothstep(0.05, 0.3, ratLock) * 0.5 * (1.0 - 0.4 * ratWet) * ratLockAa);
        } else {
          // P2-076 attempt 2: a tail swung right up to the lens (a pipe, a squeeze: the camera 0.36 m behind the feet, the
          // tail tip 0.1 to 0.17 m from it) is dithered out from 20 cm in, gone by 10 cm, so it never shows as a thick hose
          // at the frame edge (rubric 14). The body never comes that close (the arm is at least 0.3 m). Same ordered
          // pattern as the occluder dither (src/render/occluderDither.ts).
          float ratNearCut = smoothstep(0.1, 0.2, length(vViewPosition));
          vec2 ratFc = floor(gl_FragCoord.xy);
          float ratBay = fract(floor(0.5 * ratFc.x) / 2.0 + floor(0.5 * ratFc.y) * floor(0.5 * ratFc.y) * 0.75) * 0.25 + fract(ratFc.x / 2.0 + ratFc.y * ratFc.y * 0.75);
          if (ratNearCut < 1.0 && ratNearCut < ratBay + 0.001) discard;
          // Tail: fine scale rings (one every 3.2 mm of rest length), soft grooves, faded out where a ring gets under
          // about two pixels so it never shimmers; the root end fades in from the fur.
          float ratRing = vRatTail / 0.0032;
          float ratAa = clamp(1.0 - fwidth(ratRing) * 1.6, 0.0, 1.0);
          float ratGroove = 1.0 - smoothstep(0.08, 0.32, abs(fract(ratRing) - 0.5) * 2.0 - 0.45);
          diffuseColor.rgb *= 1.0 - 0.2 * ratGroove * ratAa * smoothstep(0.004, 0.016, vRatTail);
        }${FUR_FACE_FRAGMENT}`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
        // Skin folds (P2-054 attempt 2): where a leg swings far back the skin between it and the body folds over, and the
        // folded-over faces still face the camera while their skinned normals point away from it; lit from behind (the
        // rim lights) they showed as bright teal tears at the armpit and the hip. Such a normal is bent back toward the
        // viewer and the fold is shaded as the dark crease it is.
        vec3 ratView = normalize(vViewPosition);
        float ratFold = dot(normal, ratView);
        if (ratFold < 0.0) normal = normalize(normal - ratView * (ratFold * 1.1));
        diffuseColor.rgb *= 1.0 - 0.6 * smoothstep(0.05, 0.4, -ratFold);`,
        )
        .replace('#include <common>', `#include <common>${PROBE_FRAG_DECL}`)
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>${probeFragBody()}
        // Where a leg meets the body its edge is turned away from the camera inside the crease, and a light from behind (a
        // rim) drew a thin bright line there that read as a tear (P2-054 attempt 2): grazing direct light on the limbs is
        // dimmed, as the body would shade it.
        float ratGraze = 1.0 - smoothstep(0.05, 0.45, abs(dot(normal, normalize(vViewPosition))));
        float ratCrease = 1.0 - 0.8 * vRatLimb * ratGraze;
        reflectedLight.directDiffuse *= ratCrease;
        reflectedLight.directSpecular *= ratCrease;
        // Fur sheen (P2-128): toward the outline the camera looks through the fur tips, which catch and scatter the light
        // they get, so a lit coat gets a soft bright edge (the painted title rat's glow round the back and head). Body
        // only: the tail is bare skin, and the limbs keep the crease rule above.
        // P7-147: a wet coat (ratWet) scatters less at the outline (its hair is clumped and glossy, not a dry halo).
        float ratSheen = vRatTail < 0.0 ? pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.2) * (1.0 - 0.7 * vRatLimb) * (1.0 - 0.6 * ratWet) : 0.0;
        reflectedLight.directDiffuse *= 1.0 + 1.1 * ratSheen;
        reflectedLight.indirectDiffuse *= 1.0 + 0.45 * ratSheen;
        // P7-393: a wet coat's gloss takes the hair's own colour (light that goes into a hair and back out is tinted by it).
        // A dark brown coat's albedo is under its 4% specular, so an untinted gloss showed only the cold drain lights: the
        // coat read blue grey close up. The coat's hue at its own luminance, by ratSpecTint (wet times WET_COAT.specTint).
        vec3 ratGlossTint = mix(vec3(1.0), min(diffuseColor.rgb / max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-5), vec3(3.0)), ratSpecTint);
        reflectedLight.directSpecular *= ratGlossTint;
        reflectedLight.indirectSpecular *= ratGlossTint;`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
        vec3 ratWorldN = inverseTransformDirection(normal, viewMatrix);
        totalEmissiveRadiance += diffuseColor.rgb * 0.05 * clamp(0.4 - 0.9 * ratWorldN.y, 0.0, 1.0);
        // P5-030: a lantern rim (setRim): a warm light along the outline, strongest where the coat turns away from the
        // camera, faint on the belly and the tail. Black (0) for every rat but the boss.
        // P7-393: full from RIM_VIEW.far m, a thin dim edge close up (a far camera's outline, not a cutscene light).
        float ratRimFar = smoothstep(${RIM_VIEW.near.toFixed(2)}, ${RIM_VIEW.far.toFixed(2)}, length(vViewPosition));
        float ratRimK = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), mix(${RIM_VIEW.nearPow.toFixed(2)}, ${RIM_VIEW.farPow.toFixed(2)}, ratRimFar)) * mix(${RIM_VIEW.nearK.toFixed(2)}, 1.0, ratRimFar) * (vRatTail < 0.0 ? 1.0 : 0.35) * clamp(0.55 + 0.6 * ratWorldN.y, 0.2, 1.0);
        totalEmissiveRadiance += ratRim * ratRimK;`,
        );
    };
    furMat.customProgramCacheKey = (): string => `rat_fur_v14_${probeProgramKey()}`;
    // P2B-007: the light probe grid's ambient cube at the rat (`render/probes.ts`); 0 keeps the flat ambient (Low, no grid).
    this.disposables.push({ dispose: registerProbeActor(this.object, this.probeU, 0.05, [furMat]) });
    const eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.15 });
    eyeMat.onBeforeCompile = (shader): void => patchEyeShader(shader, this.eyeU);
    eyeMat.customProgramCacheKey = (): string => 'rat_eye_v1_face';
    this.disposables.push(furMat, eyeMat);
    const merged = this.assemble(fur, eyes);
    this.disposables.push(merged);
    this.mesh = new THREE.SkinnedMesh(merged, [furMat, eyeMat]);
    this.mesh.name = 'rat:body';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    // P7-417: culled by the rest sphere grown for the tail and any stretch (`restSphereFor`): a clan rat behind the camera
    // in the den hub cost 50k triangles a frame (frustumCulled was off since P2-169 set a sphere).
    this.mesh.frustumCulled = actorCulling();
    // P2-169: a bounding sphere given up front (the rest geometry's, grown for the swinging tail, cached per look). Without it
    // three skins all 26k vertices on the CPU (SkinnedMesh.computeBoundingSphere) the first time it sorts the mesh: 7 ms, and
    // 30 ms or more on a busy machine, in the swap frame of every region load (each load makes a new rat).
    this.mesh.boundingSphere = restSphereFor(shape, merged);
    const shadowIdx = shadowIndexFor(shape, merged, params.scale);
    // The fur group draws the clustered index in the shadow pass; the eye group draws nothing there.
    if (shadowIdx) useShadowLod(this.mesh, shadowIdx);
    this.rig.add(this.mesh);
    this.mesh.bind(skeleton);

    this.bone('skull').add(this.buildWhiskers());

    this.buildSockets();
    if ((params.silver ?? 0) > 0) this.tipU.ratTipTint.value.lerp(SILVER_TIPS, Math.min(1, params.silver ?? 0));
    if (wet > 0) {
      this.tipU.ratTipTint.value.lerp(WET_COAT.tips, wet);
      this.tipU.ratWet.value = wet;
      this.tipU.ratSpecTint.value = Math.min(1, wet * WET_COAT.specTint);
    }
    if (params.bracelet !== undefined) this.buildBracelet(params.bracelet, merged);

    const seg = this.skeletonDef.tailSeg * params.scale;
    this.tail = new VerletChain(new Array<number>(TAIL_SEGS).fill(seg), { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
    for (let i = 0; i <= TAIL_SEGS; i++) {
      this.tailRest.push(new THREE.Vector3());
      this.tailTargets.push(new THREE.Vector3());
    }
    for (let i = 0; i < TAIL_SEGS; i++) this.segQuats.push(new THREE.Quaternion());
  }

  /**
   * P7-216: a string bracelet round the left wrist (Ginko's red string): a thin ring fitted to the fur round the forearm a
   * little above the paw (the ring of fur vertices there, measured from its own centre), with a small knot on the outside,
   * riding the forearm bone. One mesh, a little emissive so the red never goes black.
   */
  private buildBracelet(color: number, geo: THREE.BufferGeometry): void {
    const a = this.rest['forearmL'] as V;
    const b = this.rest['pawL'] as V;
    const w = new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), BRACELET.at);
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const pos = geo.getAttribute('position');
    const limb = geo.getAttribute('ratLimb');
    const ring: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      if (limb && limb.getX(i) < 0.5) continue;
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(w);
      const along = v.dot(d);
      if (Math.abs(along) > BRACELET.band) continue;
      v.addScaledVector(d, -along);
      if (v.length() < BRACELET.reach) ring.push(v.clone());
    }
    if (ring.length < 6) return;
    const c = ring.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / ring.length);
    const radii = ring.map((p) => p.distanceTo(c)).sort((x, y) => x - y);
    const r = (radii[Math.floor(radii.length * 0.9)] as number) + BRACELET.lift;
    const band = new THREE.TorusGeometry(r, BRACELET.tube, 6, 24);
    const knot = new THREE.SphereGeometry(BRACELET.knot, 8, 6);
    knot.translate(r + BRACELET.tube * 0.5, 0, 0);
    const flat = [band.toNonIndexed(), knot.toNonIndexed()];
    const merged = mergeGeometries(flat) as THREE.BufferGeometry;
    // P7-339: the flat copies are new geometries too (two leaked per bracelet rat built: Ginko for every mission cast).
    for (const g of [band, knot, ...flat]) g.dispose();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.65, emissive: new THREE.Color(color).multiplyScalar(BRACELET.glow) });
    const m = new THREE.Mesh(merged, mat);
    m.name = 'rat:bracelet';
    m.castShadow = false;
    // In the forearm bone's rest frame (identity rest rotations): the ring's axis (torus +z) along the forearm.
    m.position.copy(w).add(c).sub(new THREE.Vector3(...a));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
    this.bone('forearmL').add(m);
    this.disposables.push(merged, mat);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Geometry

  private buildGeometry(p: RatParams): { fur: ShapeArrays; eyes: ShapeArrays; landmarks: RatLandmarks; shape: object } {
    const order = this.boneOrder;
    const shape = ratShapeFor(p, {
      skel: this.skeletonDef,
      index: (n) => {
        const i = order.indexOf(n);
        if (i < 0) throw new Error(`rat skeleton has no bone ${n}`);
        return i;
      },
    });
    return { fur: cloneArrays(shape.fur), eyes: cloneArrays(shape.eyes), landmarks: shape.landmarks, shape };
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
    // How much each vertex is limb (skin weight on the leg bones; the upper arm and thigh count half, they are mostly the
    // flank and the haunch): the fur shader keeps grazing light off the limbs where they meet the body (P2-054 attempt 2).
    const limbW = this.boneOrder.map((n) => {
      const k = boneKind(n);
      if (k !== 'frontLeg' && k !== 'hindLeg') return 0;
      return /^(upperArm|thigh)/.test(n) ? 0.5 : 1;
    });
    const limb = new Float32Array(nf + eyes.position.length / 3);
    for (let i = 0; i < nf; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) w += (fur.skinWeight[i * 4 + k] as number) * (limbW[fur.skinIndex[i * 4 + k] as number] ?? 0);
      limb[i] = Math.min(1, w);
    }
    g.setAttribute('ratLimb', new THREE.BufferAttribute(limb, 1));
    // Face rig (P2-073): which face part a fur vertex is (1 left brow, 2 right brow, 3 nose, 4 mouth), and per eye vertex its rest
    // direction from the eye centre in the eye's own frame (the right eye mirrored onto the left) plus the side.
    const ne = eyes.position.length / 3;
    const face = new Float32Array(nf + ne);
    for (const [tag, code] of [['browL', 1], ['browR', 2], ['nose', 3], ['mouth', 4]] as const) {
      const r = fur.ranges[tag];
      if (r) for (let i = r[0]; i < r[1]; i++) face[i] = code;
    }
    g.setAttribute('ratFace', new THREE.BufferAttribute(face, 1));
    const eyeDir = new Float32Array((nf + ne) * 4);
    const lm = this.landmarks;
    const fr = lm.eyeFrame;
    for (const [tag, side] of [['eyeL', 1], ['eyeR', -1]] as const) {
      const r = eyes.ranges[tag];
      if (!r) continue;
      for (let i = r[0]; i < r[1]; i++) {
        const x = ((eyes.position[i * 3] as number) - side * lm.eye[0]) * side;
        const y = (eyes.position[i * 3 + 1] as number) - lm.eye[1];
        const z = (eyes.position[i * 3 + 2] as number) - lm.eye[2];
        const o = (nf + i) * 4;
        eyeDir[o] = x * fr.f[0] + y * fr.f[1] + z * fr.f[2];
        eyeDir[o + 1] = x * fr.u[0] + y * fr.u[1] + z * fr.u[2];
        eyeDir[o + 2] = x * fr.a[0] + y * fr.a[1] + z * fr.a[2];
        eyeDir[o + 3] = side;
      }
    }
    g.setAttribute('ratEye', new THREE.BufferAttribute(eyeDir, 4));
    const index = new Uint32Array(fur.index.length + eyeIndex.length);
    index.set(fur.index, 0);
    index.set(eyeIndex, fur.index.length);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.addGroup(0, fur.index.length, 0);
    g.addGroup(fur.index.length, eyeIndex.length, 1);
    return g;
  }

  /**
   * Whiskers (P2-052): nine per side in three rows from the whisker pad on the side of the snout, 3.6 to 4.7 cm, each a
   * gentle three segment curve that sweeps back and droops. One line mesh (one draw call); the whisk is written into the
   * vertices (`writeWhiskers`), so the roots stay on the snout while the whiskers fan forward.
   */
  private buildWhiskers(): THREE.LineSegments {
    const pad = this.landmarks.whiskerPad;
    // P6-019: a low detail rat has none: no third draw call (the line stays, empty and hidden, for the code that writes it).
    for (const side of this.params.detail === 'low' ? [] : ([1, -1] as const)) {
      for (let row = -1; row <= 1; row++) {
        for (let col = 0; col < 3; col++) {
          const k = (row + 1) * 3 + col;
          // P2-025: singed whiskers (Denki) are burnt back by a quarter to a half and frizzled into a zigzag.
          const singe = this.params.whiskerSinge;
          const burnt = 1 - singe * (0.25 + 0.1 * ((k * 5 + (side > 0 ? 1 : 0)) % 3));
          this.whiskerDefs.push({
            root: [side * (pad[0] - col * 0.0004 + 0.0002), pad[1] + row * 0.0024 - col * 0.0003, pad[2] - col * 0.0023 + Math.abs(row) * 0.0006],
            spread: 0.42 + col * 0.24 + row * 0.06,
            rise: 0.1 * row - 0.04 - col * 0.03,
            length: (0.046 - Math.abs(row) * 0.0035 - col * 0.0022 - ((k * 7) % 3) * 0.0008) * burnt,
            side,
            kink: singe * 0.32 * (k % 2 === 0 ? 1 : -1),
          });
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(this.whiskerDefs.length * WHISKER_SEGS * 2 * 3), 3));
    // P2-128: unlit lines, so a bright white read as spikes glowing in a dark den; a dimmer warm grey sits in the scene.
    const m = new THREE.LineBasicMaterial({ color: 0x8c8274, transparent: true, opacity: 0.55 });
    if (this.params.whiskerSinge > 0) {
      // P2-025: singed whiskers go from the warm grey at the root to a burnt orange brown at the tip (portrait_denki).
      const root = new THREE.Color(0x8c8274);
      const tip = new THREE.Color(0x9a4a1c).lerp(root, 1 - this.params.whiskerSinge);
      const col = new Float32Array(this.whiskerDefs.length * WHISKER_SEGS * 2 * 3);
      const c = new THREE.Color();
      let o = 0;
      for (let d = 0; d < this.whiskerDefs.length; d++) {
        for (let i = 0; i < WHISKER_SEGS; i++) {
          for (const t of [i / WHISKER_SEGS, (i + 1) / WHISKER_SEGS]) {
            c.copy(root).lerp(tip, t * t);
            col[o++] = c.r;
            col[o++] = c.g;
            col[o++] = c.b;
          }
        }
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      m.vertexColors = true;
      m.color.set(0xffffff);
      m.opacity = 0.7;
    }
    this.disposables.push(g, m);
    const l = new THREE.LineSegments(g, m);
    l.name = 'rat:whiskers';
    l.frustumCulled = false;
    l.visible = this.params.detail !== 'low';
    this.whiskers = l;
    this.writeWhiskers(0);
    return l;
  }

  /**
   * Lays the whiskers along the ground where they would go through it (P2-054 attempt 2: up a ramp or into a step they
   * poked through the floor): every whisker point under `plane` (world, the ground under the snout) moves onto it, plus
   * `lift` (m); `plane` may be a function giving the ground plane under each point. Call after the bones are final for
   * the frame; null puts them back to their own curve.
   */
  floorWhiskers(plane: THREE.Plane | ((p: THREE.Vector3) => THREE.Plane | null) | null, lift = 0.0005): void {
    if (!plane && !this.whiskerFloored) return;
    const w = this.whiskers;
    this.writeWhiskers(Number.isNaN(this.whiskerWritten) ? 0 : this.whiskerWritten, true);
    this.whiskerFloored = false;
    if (!plane) return;
    w.updateMatrixWorld(true);
    const attr = w.geometry.getAttribute('position') as THREE.BufferAttribute;
    const inv = this.tmpM.copy(w.matrixWorld).invert();
    const v = this.tmpV;
    for (let i = 0; i < attr.count; i++) {
      v.fromBufferAttribute(attr, i).applyMatrix4(w.matrixWorld);
      const pl = typeof plane === 'function' ? plane(v) : plane;
      if (!pl) continue;
      const d = pl.distanceToPoint(v) - lift;
      if (d >= 0) continue;
      v.addScaledVector(pl.normal, -d).applyMatrix4(inv);
      attr.setXYZ(i, v.x, v.y, v.z);
      this.whiskerFloored = true;
    }
    attr.needsUpdate = true;
  }

  /**
   * Writes the whisker lines for a whisk amount (0 rest, 1 fanned forward, below 0 swept back against the face) and the
   * face's fan spread, local to the skull bone.
   */
  private writeWhiskers(w: number, force = false): void {
    const spread = this.whiskerSpread;
    if (!force && Math.abs(w - this.whiskerWritten) < 0.004 && Math.abs(spread - this.whiskerSpreadWritten) < 0.004) return;
    this.whiskerWritten = w;
    this.whiskerSpreadWritten = spread;
    const attr = this.whiskers.geometry.getAttribute('position') as THREE.BufferAttribute;
    const h = this.rest['skull'] as V;
    let o = 0;
    for (const d of this.whiskerDefs) {
      let x = d.root[0];
      let y = d.root[1];
      let z = d.root[2];
      const seg = d.length / WHISKER_SEGS;
      for (let i = 0; i < WHISKER_SEGS; i++) {
        // Each segment turns a little further back and down: a soft curve, not a straight stick.
        // Spread fans the rows and columns apart (or bunches them together) about the middle whisker.
        const a = 0.66 + (d.spread - 0.66) * (1 + 0.45 * spread) + i * 0.13 - w * 0.32;
        const e = d.rise * (1 + 0.5 * spread) - i * 0.09 + w * 0.04 - Math.max(0, -spread) * 0.04 + (i % 2 === 0 ? d.kink : -d.kink) * Math.min(1, i);
        const nx = x + d.side * Math.sin(a) * Math.cos(e) * seg;
        const ny = y + Math.sin(e) * seg;
        const nz = z + Math.cos(a) * Math.cos(e) * seg;
        attr.setXYZ(o++, x - h[0], y - h[1], z - h[2]);
        attr.setXYZ(o++, nx - h[0], ny - h[1], nz - h[2]);
        x = nx;
        y = ny;
        z = nz;
      }
    }
    attr.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Face rig (P2-073)

  /** Rest values of the face uniforms: brow frames, the nose tip, iris colours, the cloudy eye. */
  private initFace(): void {
    const lm = this.landmarks;
    const b = lm.brow;
    const fu = this.furU;
    fu.uBrowCL.value.set(b.c[0], b.c[1], b.c[2]);
    fu.uBrowCR.value.set(-b.c[0], b.c[1], b.c[2]);
    fu.uBrowDL.value.set(b.d[0], b.d[1], b.d[2]);
    fu.uBrowDR.value.set(-b.d[0], b.d[1], b.d[2]);
    fu.uBrowTL.value.set(b.t[0], b.t[1], b.t[2]);
    fu.uBrowTR.value.set(-b.t[0], b.t[1], b.t[2]);
    fu.uWrinkle.value.set(lm.nose[0], lm.nose[1], lm.nose[2], 0);
    fu.uMouth.value.set(0, lm.mouth[2]);
    const eu = this.eyeU;
    eu.uIrisL.value.set(this.params.iris);
    eu.uIrisR.value.set(this.params.iris);
    eu.uPupilC.value.set(this.params.eye);
    eu.uCloudy.value.set(this.params.cloudyEye === 'left' ? 1 : 0, this.params.cloudyEye === 'right' ? 1 : 0);
  }

  /** Draws a face frame (lids, gaze, pupils, brows, nose, whisker spread). Call after the bones are written. */
  applyFace(f: FaceFrame): void {
    const eu = this.eyeU;
    eu.uLidL.value.set(f.lidU[0], f.lidL[0], f.tiltU[0], f.tiltL[0]);
    eu.uLidR.value.set(f.lidU[1], f.lidL[1], f.tiltU[1], f.tiltL[1]);
    eu.uGazeL.value.set(f.gaze[0][0], f.gaze[0][1], f.gaze[0][2]);
    eu.uGazeR.value.set(f.gaze[1][0], f.gaze[1][1], f.gaze[1][2]);
    eu.uEyeShape.value.y = f.pupil[0];
    eu.uEyeShape.value.z = f.pupil[1];
    const fu = this.furU;
    fu.uBrowL.value.set(f.browRaise[0], f.browTilt[0]);
    fu.uBrowR.value.set(f.browRaise[1], f.browTilt[1]);
    fu.uNose.value.set(f.nose[0], f.nose[1], f.nose[2]);
    fu.uMouth.value.x = f.smile;
    fu.uWrinkle.value.w = f.wrinkle;
    if (f.whiskerSpread !== this.whiskerSpread) {
      this.whiskerSpread = f.whiskerSpread;
      this.writeWhiskers(Number.isFinite(this.whiskerWritten) ? this.whiskerWritten : 0, true);
    }
  }

  /** World centre of an eye (0 left, 1 right) as posed now. */
  eyeWorld(side: 0 | 1, out = new THREE.Vector3()): THREE.Vector3 {
    const e = this.landmarks.eye;
    const h = this.rest['skull'] as V;
    out.set((side === 0 ? e[0] : -e[0]) - h[0], e[1] - h[1], e[2] - h[2]);
    return this.bone('skull').localToWorld(out);
  }

  /**
   * Where a world point is for the eyes (P2-073): yaw (+ to the rat's left) and pitch (+ up) in radians from the skull's
   * forward direction, seen from between the eyes, into `out`. The skull's world rotation is the rest to world turn of
   * everything skinned to it (bones rest with identity rotations, the rig scales uniformly). Needs current world matrices
   * (the animator updates them before it aims the eyes).
   */
  eyeAim(target: THREE.Vector3, out: [number, number]): [number, number] {
    const e = this.landmarks.eye;
    const h = this.rest['skull'] as V;
    const c = this.aimC.set(-h[0], e[1] - h[1], e[2] - h[2]);
    this.bone('skull').localToWorld(c);
    const q = this.bone('skull').getWorldQuaternion(this.tmpQ).invert();
    const d = this.tmpV.copy(target).sub(c).applyQuaternion(q);
    out[0] = Math.atan2(d.x, d.z);
    out[1] = Math.atan2(d.y, Math.hypot(d.x, d.z));
    return out;
  }

  /** Whiskers per side and their lengths along the curve (model space, before scale). */
  private whiskerStats(): { perSide: number; min: number; max: number } {
    const lens = this.whiskerDefs.map((d) => d.length);
    return { perSide: this.whiskerDefs.filter((d) => d.side === 1).length, min: Math.min(...lens), max: Math.max(...lens) };
  }

  private buildSockets(): void {
    const at = (name: SocketName, bone: BoneName, world: V): void => {
      this.socketRest[name] = [...world];
      const n = new THREE.Object3D();
      n.name = `socket:${name}`;
      const b = this.rest[bone] as V;
      n.position.set(world[0] - b[0], world[1] - b[1], world[2] - b[2]);
      this.bone(bone).add(n);
      this.sockets[name] = n;
    };
    const lastSpine = this.skeletonDef.spine[this.skeletonDef.spine.length - 1] as string;
    // P2-052: eyes, brow and mouth come from this rat's own field (the head shape differs per variant); body and neck sit on
    // the torso axis, so a cosmetic scaled by build or neck grows about the same centre as the fur under it.
    const lm = this.landmarks;
    at('eyes', 'skull', [0, lm.eye[1], lm.eye[2]]);
    at('neck', lastSpine, [TORSO_SOCKETS.neck[0], TORSO_SOCKETS.neck[1] + L, TORSO_SOCKETS.neck[2]]);
    this.neckSocketRest = this.sockets.neck.position.clone();
    this.neckFollow = Math.min(1, Math.max(0, this.params.neckFollow ?? 0));
    at('mouth', 'skull', [...lm.mouth] as V);
    at('head', 'skull', [...lm.headTop] as V);
    at('body', 'hips', [TORSO_SOCKETS.body[0], TORSO_SOCKETS.body[1] + L, TORSO_SOCKETS.body[2]]);
    const tb = this.skeletonDef.tailBase;
    const ts = TAIL_SOCKET_AT * this.params.tailLength;
    const ti = Math.min(TAIL_SEGS - 1, Math.floor(ts / this.skeletonDef.tailSeg));
    at('tail', this.skeletonDef.tail[ti] as string, [tb[0], tb[1], tb[2] - ts]);
    // P2-082: the ears are seated into the head, so the earring hangs from the outer end of the seated ear's base rim.
    const pos = this.mesh.geometry.getAttribute('position');
    const rim = (tag: string, side: 1 | -1): V => {
      let best: V | null = null;
      for (const i of this.marks[tag] ?? []) {
        const q: V = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        if (!best || q[0] * side > best[0] * side) best = q;
      }
      return best ?? [side * EAR.x, EAR.y + L, EAR.z];
    };
    const rl = rim('earBaseL', 1);
    const rr = rim('earBaseR', -1);
    at('earL', 'earL', [rl[0] + 0.0007, rl[1] + 0.0035, rl[2]]);
    at('earR', 'earR', [rr[0] - 0.0007, rr[1] + 0.0035, rr[2]]);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Animation

  /** A bone by name (throws on a typo: every name comes from the skeleton). */
  bone(name: BoneName): THREE.Bone {
    const b = this.bones[name];
    if (!b) throw new Error(`rat has no bone ${name}`);
    return b;
  }

  /** Applies a gait pose (the 21 bone `RatPose` keys) to the anatomy bones through the adapter (`gaitToBones`). */
  applyPose(p: RatPose): void {
    this.writeBones(gaitToBones(p, this.gaitBones));
  }

  /** The gait adapter alone: the bone pose of a `RatPose` (into `out`, or a scratch pose owned by the model). */
  poseToBones(p: RatPose, out: BonePose = this.gaitBones): BonePose {
    return gaitToBones(p, out);
  }

  /**
   * Writes a full bone pose (gait, clips and their blend, P2-053) to the bones: every local rotation except the tail (the
   * verlet sim writes those in `updateTail`), the hips offset and the root rotation, the tail rest shape and the whiskers.
   * Never a scale (VERIFY.md rubric 15).
   */
  writeBones(bp: BonePose): void {
    const r = this.rigInfo;
    const q = this.quat4;
    for (let i = 0; i < this.ordered.length; i++) {
      if (r.group[i] === 'tail') continue;
      bp.quat(i, q, 0);
      (this.ordered[i] as THREE.Bone).quaternion.set(q[0] as number, q[1] as number, q[2] as number, q[3] as number);
    }
    const hips = this.bone('hips');
    const hr = this.restLocal['hips'] as THREE.Vector3;
    hips.position.set(hr.x + bp.offset[0], hr.y + bp.offset[1], hr.z + bp.offset[2]);
    quatFromEuler(bp.root[0], bp.root[1], bp.root[2], q, 0);
    hips.quaternion.premultiply(this.tmpQ.set(q[0] as number, q[1] as number, q[2] as number, q[3] as number));
    this.writeWhiskers(Math.min(1.3, Math.max(-0.7, bp.whisker)));
    this.followNeck();
    this.tailLift = bp.tail.lift;
    this.tailYaw = bp.tail.yaw;
    this.tailCurlPitch = bp.tail.curlPitch;
    this.tailCurlYaw = bp.tail.curlYaw;
    this.tailStiff = Math.max(0.2, bp.tail.stiffness);
    this.tailFloor = bp.tail.floor;
  }

  /**
   * P7-393: the neck socket (Gonzo's chain, a collar) sits on the last spine bone, just ahead of the neck0 joint, where the
   * skin is shared with neck0. A lowered head swung that skin down and left Gonzo's chain standing off the neck. The socket
   * turns `neckFollow` (`RatParams.neckFollow`) of neck0's rotation about the neck0 joint (a constraint, no new bone); 0 (every
   * rat but Gonzo) leaves it as it was.
   */
  private followNeck(): void {
    const s = this.sockets.neck as THREE.Object3D | undefined;
    const rest = this.neckSocketRest;
    const pivot = this.restLocal['neck0'];
    if (!s || !rest || !pivot || this.neckFollow <= 0) return;
    const q = this.tmpQ.identity().slerp(this.bone('neck0').quaternion, this.neckFollow);
    s.position.copy(rest).sub(pivot).applyQuaternion(q).add(pivot);
    s.quaternion.copy(q);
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
    const yawIn = Math.max(-1.2, Math.min(1.2, this.tailYaw));
    // The root bends too (P2-055): a swing out of a turn starts at the rump, not only further down the tail.
    let heading = yawIn * TAIL_ROOT_BEND;
    // A level line (P2-061): the hips' pitch against the body (+ the rump's back end up) comes off the soft line.
    let hipsUp = 0;
    if (this.tailAirLevel > 0 && this.tailAirW > 0) {
      const hq = this.bone('hips').getWorldQuaternion(this.tmpQ2);
      const oq = this.object.getWorldQuaternion(this.tmpQ).invert();
      const back = this.tmpV.set(0, 0, -1).applyQuaternion(hq).applyQuaternion(oq);
      hipsUp = Math.atan2(back.y, Math.hypot(back.x, back.z)) * this.tailAirLevel;
    }
    this.tailRest[0]?.set(x, y, z);
    for (let i = 0; i < TAIL_SEGS; i++) {
      // Position of this segment on the old 8 segment curve.
      const o = (i + 0.5) * k - 0.5;
      const droop = o < 3 ? -0.3 + Math.max(0, o) * 0.1 : 0.02;
      pitch += (droop + (o < 3.5 ? this.tailLift * 0.4 : this.tailLift * 0.15)) * k + this.tailCurlPitch;
      // Yaw accumulates along the tail, so a swing curls it instead of just shearing it sideways.
      heading += yawIn * 0.22 * (0.4 + (0.6 * i) / (TAIL_SEGS - 1)) * k + this.tailCurlYaw + this.tailAirCurl * this.tailAirW;
      // In the air the curve blends to the jump's soft line (P2-127), never curling past it.
      const pAir = this.tailAirBase + ((this.tailAirTip - this.tailAirBase) * i) / (TAIL_SEGS - 1) - hipsUp;
      const pUse = pitch + (pAir - pitch) * this.tailAirW;
      const cp = Math.cos(pUse);
      x += Math.sin(heading) * cp * seg;
      y += Math.sin(pUse) * seg;
      z -= Math.cos(heading) * cp * seg;
      this.tailRest[i + 1]?.set(x, y, z);
    }
  }

  /**
   * The tail's jump shape (P2-127): blend weight 0..1 and the pitch (rad, + up and back, hips frame) at the rump and at
   * the tip of the soft line the rest curve takes in the air, and its side curl (rad per segment, + toward the rat's
   * left). Weight 0 is the normal rest curve. `level` 0..1 holds that much of the line level in the body's frame, not the
   * hips' (P2-061, a balance line).
   */
  setTailAir(weight: number, base: number, tip: number, curl = 0, level = 0): void {
    this.tailAirW = Math.min(1, Math.max(0, weight));
    this.tailAirLevel = Math.min(1, Math.max(0, level));
    this.tailAirBase = base;
    this.tailAirTip = tip;
    this.tailAirCurl = curl;
  }

  /** Steps the verlet tail and writes the tail bone rotations. Call once per frame after `applyPose`. */
  updateTail(dt: number, opts: Partial<TailStepOpts> = {}): void {
    this.rig.updateMatrixWorld(true);
    this.computeTailRest();
    const hips = this.bone('hips');
    // Off the floor (a hang or a swing) the tail may hang below the feet; the world collision still keeps it out of walls.
    const feetY = this.object.getWorldPosition(this.tmpV).y;
    const groundY = feetY - (this.tailFloor < 0.5 ? 1 : 0);
    const lift = 0.004 * this.params.scale;
    // Uneven ground: the floor under the tail, a short ray down from above the tail (P2-054 attempt 3: from above the
    // feet missed it walking down a ramp, where the tail lies uphill of the feet, more than 6 cm above them at 20 degrees).
    const g = this.tailGround && this.tailFloor >= 0.5 ? this.tailGround : null;
    const above = 0.06 * this.params.scale;
    // P2-109: standing on something (a floor within 1 cm under the feet), no floor within the ray's reach under a tail point
    // is a drop (an edge) and the tail may hang over it; in the air the feet's plane stays the floor (TAIL_AIR's line).
    // P7-442: the height only ground (no hit record per ray; the tail asks about a hundred a step).
    const gy = g ? groundYOf(g) : null;
    const stood = gy ? gy(this.tmpV.x, this.tmpV.z, feetY + above) : Number.NaN;
    const edges = stood === stood && Math.abs(stood - feetY) < 0.01 * this.params.scale;
    const noFloor = edges ? feetY - 1 : groundY;
    const floorAt = gy
      ? (x: number, z: number, y: number): number => {
          const hy = gy(x, z, Math.max(feetY, y) + above);
          return hy === hy ? hy : noFloor;
        }
      : null;
    let over = -1;
    for (let i = 0; i <= TAIL_SEGS; i++) {
      const t = this.tailTargets[i] as THREE.Vector3;
      t.copy(this.tailRest[i] as THREE.Vector3);
      hips.localToWorld(t);
      let floorY = groundY;
      if (gy) {
        const p = this.tailReady ? this.tail.point(i) : t;
        const hy = gy(p.x, p.z, Math.max(feetY, p.y, t.y) + above);
        floorY = hy === hy ? hy : groundY;
        // P2-109: no floor within the ground ray's reach, or one well under the feet: this point is over a drop.
        if (edges && i > 0 && over < 0 && (hy !== hy || hy < feetY - TAIL_DRAPE.below * this.params.scale)) over = i;
      }
      // A tail cannot rest below the floor, so the rest shape lies on it.
      if (i > 0 && t.y < floorY + lift) t.y = floorY + lift;
    }
    // P2-109: past an edge (a rat standing at the top of a ledge it just pulled up onto) the rest shape drapes down over it
    // instead of standing out level over the drop.
    if (over > 0 && gy) this.drapeTail(over, gy, above, lift);
    // P2-081: on a surface transition the rest shape follows the way the body came (round the corner, over the edge).
    const tf = this.tailFollow;
    if (tf && tf.weight > 1e-4) for (let i = 1; i <= TAIL_SEGS; i++) (this.tailTargets[i] as THREE.Vector3).lerp(tf.targets[i] as THREE.Vector3, tf.weight);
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
      // The mesh tube's own radius (it tapers linearly), so the skin and not only the bones stays on the floor.
      radiusBase: tailRadius(0) * sc,
      radiusTip: tailRadius(1) * sc,
      // Loose and floppy: the tip lags several centimeters on a turn or a sprint, so the tail whips.
      stiffness: 6.5 * this.tailStiff,
      damping: 0.955,
      // Twelve points pick up S kinks on the floor that eight did not: a little bending stiffness keeps one smooth curve.
      smooth: 0.6,
      ...(floorAt ? { floorAt } : {}),
      ...(this.tailCollide || (tf && tf.weight > 1e-4) ? { collide: this.collideTail(tf && tf.weight > 1e-4 ? tf : null) } : {}),
      ...opts,
    });
    this.writeTailBones();
  }

  /**
   * P2-109: the tail's rest targets from point `over` on (the first one over a drop) bend down from the point before it,
   * each segment `TAIL_DRAPE.turn` rad steeper than the last up to `TAIL_DRAPE.max`, along the rest shape's heading
   * there; still never under the floor below them.
   */
  private drapeTail(over: number, gy: GroundYFn, above: number, lift: number): void {
    const T = this.tailTargets;
    const e = T[over - 1] as THREE.Vector3;
    const a = T[over] as THREE.Vector3;
    let hx = a.x - e.x;
    let hz = a.z - e.z;
    const hl = Math.hypot(hx, hz);
    if (hl < 1e-6) return;
    hx /= hl;
    hz /= hl;
    let x = e.x;
    let y = e.y;
    let z = e.z;
    for (let i = over, j = 1; i <= TAIL_SEGS; i++, j++) {
      const t = T[i] as THREE.Vector3;
      const prev = T[i - 1] as THREE.Vector3;
      const len = this.tail.segLen[i - 1] ?? 0;
      const pitch = Math.min(TAIL_DRAPE.max, TAIL_DRAPE.turn * j);
      x += hx * len * Math.cos(pitch);
      z += hz * len * Math.cos(pitch);
      y -= len * Math.sin(pitch);
      const hy = gy(x, z, Math.max(prev.y, y) + above);
      t.set(x, hy === hy ? Math.max(y, hy + lift) : y, z);
    }
  }

  /** The tail's world collision: the followed surface first (P2-081), then the world colliders. */
  private collideTail(tf: RatModel['tailFollow']): NonNullable<TailStepOpts['collide']> {
    const wc = this.tailCollide;
    if (!tf) return wc as NonNullable<TailStepOpts['collide']>;
    return (from, to, radius) => {
      const p = { x: to.x, y: to.y, z: to.z };
      const moved = tf.push(p, radius);
      const hit = wc ? wc(from, p, radius) : null;
      return hit ?? (moved ? p : null);
    };
  }

  /** Distance (m, world) between the tail tip and where the rest shape wants it: zero standing still, large when whipped. */
  tailLag(): number {
    const t = this.tailTargets[TAIL_SEGS] as THREE.Vector3;
    const p = this.tail.point(TAIL_SEGS);
    return Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
  }

  /**
   * The tail's line from root to tip in the body frame (P2-103 follow-through probe): yaw (deg, + toward the rat's left)
   * and pitch (deg, + up) of the tip as seen from the root, the tail pointing straight back being 0, 0.
   */
  tailTipAngles(): { yaw: number; pitch: number } {
    const a = this.tail.point(0);
    const b = this.tail.point(TAIL_SEGS);
    const q = this.object.getWorldQuaternion(this.tmpQ).invert();
    const v = this.tmpV.set(b.x - a.x, b.y - a.y, b.z - a.z).applyQuaternion(q);
    const d = 180 / Math.PI;
    return { yaw: Math.atan2(v.x, -v.z) * d, pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)) * d };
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
    if (cosmetic && cosmetic.object.userData['preparedOn'] === this && cosmetic.object.userData['preparedSlot'] === slot) {
      // P7-216: built and bound ahead (`prepareCosmetic`): only shown.
      delete cosmetic.object.userData['preparedOn'];
      this.prepared.delete(cosmetic);
      cosmetic.object.visible = true;
      this.cosmetics.set(slot, cosmetic);
      return;
    }
    if (cosmetic) {
      // Cosmetics are cut for the default build; chunkier or leaner rats scale them across the body.
      if (slot === 'body') cosmetic.object.scale.set(this.params.build, this.params.build, 1);
      if (slot === 'neck') cosmetic.object.scale.set(this.params.build * this.params.neck, this.params.build * this.params.neck, 1);
      // The bandage ring sits snug on the tapered tail tube (a hair wider than the tail where it is put).
      if (slot === 'tail') cosmetic.object.scale.set(1.06, 1.06, 1);
      if (cosmetic.skin) this.skinCosmetic(slot, cosmetic);
      else this.sockets[slot].add(cosmetic.object);
      this.shadowLodCosmetic(cosmetic);
      this.cosmetics.set(slot, cosmetic);
    }
  }

  /**
   * P7-391: a worn cosmetic's shadow pass draws a clustered index (`RAT_SHADOW_LOD`, like the body): the heaviest worn set
   * cast 55k shadow triangles for a shape the 5 to 10 mm shadow texel cannot show. The main pass is untouched.
   */
  private shadowLodCosmetic(cosmetic: Cosmetic): void {
    cosmetic.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.castShadow || mesh.userData['shadowLod']) return;
      const g = mesh.geometry;
      const pos = g.getAttribute('position');
      if (!pos || (g.index ? g.index.count : pos.count) / 3 < RAT_SHADOW_LOD.minTriangles) return;
      const idx = g.index ? g.index.array : Uint32Array.from({ length: pos.count }, (_, i) => i);
      // The mesh's scale in the world: its own and its parents' up to the rig, times the rat's scale.
      let s = this.params.scale;
      for (let q: THREE.Object3D | null = mesh; q && q !== this.rig; q = q.parent) s *= Math.abs(q.scale.x) || 1;
      const ci = clusterIndex(pos.array, idx, { cell: ratShadowCell() / s, normals: g.getAttribute('normal')?.array });
      mesh.userData['shadowLod'] = true;
      useShadowLod(mesh, new THREE.BufferAttribute(ci, 1));
    });
  }

  /**
   * P7-216: builds a cosmetic onto this rat ahead of time, hidden: scaled, skinned (a `skin` piece: the costly part) and on
   * its socket or the rig, but not worn. A later `setCosmetic(slot, it)` only shows it. Free it with `setCosmetic` or
   * `dropPrepared` (`dispose` frees what is still waiting).
   */
  prepareCosmetic(slot: SocketName, cosmetic: Cosmetic): void {
    if (slot === 'body') cosmetic.object.scale.set(this.params.build, this.params.build, 1);
    if (slot === 'neck') cosmetic.object.scale.set(this.params.build * this.params.neck, this.params.build * this.params.neck, 1);
    if (slot === 'tail') cosmetic.object.scale.set(1.06, 1.06, 1);
    if (cosmetic.skin) this.skinCosmetic(slot, cosmetic);
    else this.sockets[slot].add(cosmetic.object);
    this.shadowLodCosmetic(cosmetic);
    cosmetic.object.visible = false;
    cosmetic.object.userData['preparedOn'] = this;
    cosmetic.object.userData['preparedSlot'] = slot;
    this.prepared.add(cosmetic);
  }

  /** P7-216: frees a cosmetic made by `prepareCosmetic` and never worn. */
  dropPrepared(cosmetic: Cosmetic): void {
    if (!this.prepared.delete(cosmetic)) return;
    if (cosmetic.object.userData['preparedOn'] !== this) return;
    cosmetic.object.removeFromParent();
    cosmetic.dispose();
  }

  private readonly prepared = new Set<Cosmetic>();

  /**
   * P4-016: binds a `skin` cosmetic to the rat's skeleton. Each mesh's vertices go from the socket frame (scaled like a
   * rigid piece) into the body mesh's rest frame; each takes the inverse distance blend of the skin weights of the fur
   * vertices within 3 mm of its nearest one (top four bones), so cloth keeps its height over the fur in every pose. The
   * meshes become SkinnedMeshes in the cosmetic's group, which sits on the rig beside the body mesh with the same bind.
   */
  private skinCosmetic(slot: SocketName, cosmetic: Cosmetic): void {
    const at = this.socketRest[slot];
    const k = cosmetic.object.scale.clone();
    cosmetic.object.scale.set(1, 1, 1);
    const swaps: Array<[THREE.Mesh, THREE.SkinnedMesh]> = [];
    cosmetic.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (o as THREE.SkinnedMesh).isSkinnedMesh) return;
      const g = mesh.geometry;
      const pos = g.getAttribute('position');
      const anchor = g.getAttribute('skinAt') ?? pos;
      const toBody = (x: number, y: number, z: number): V => [at[0] + x * k.x, at[1] + y * k.y, at[2] + z * k.z];
      const si = new Uint16Array(pos.count * 4);
      const sw = new Float32Array(pos.count * 4);
      for (let i = 0; i < pos.count; i++) {
        const w = this.furWeightsAt(toBody(anchor.getX(i), anchor.getY(i), anchor.getZ(i)));
        for (let c = 0; c < 4; c++) {
          si[i * 4 + c] = w[c]?.[0] ?? 0;
          sw[i * 4 + c] = w[c]?.[1] ?? 0;
        }
        const q = toBody(pos.getX(i), pos.getY(i), pos.getZ(i));
        pos.setXYZ(i, q[0], q[1], q[2]);
      }
      pos.needsUpdate = true;
      if (g.getAttribute('skinAt')) g.deleteAttribute('skinAt');
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      g.computeVertexNormals();
      const sk = new THREE.SkinnedMesh(g, mesh.material);
      sk.name = mesh.name;
      sk.castShadow = mesh.castShadow;
      sk.receiveShadow = mesh.receiveShadow;
      // P2-169: a sphere given up front, or three skins every vertex on the CPU the first time it sorts the mesh. P7-417:
      // the body's cull sphere, so a worn haori is culled with its rat.
      sk.boundingSphere = (this.mesh.boundingSphere ?? new THREE.Sphere()).clone();
      // Only a mesh at the cosmetic's own origin is in the body's space (the cosmetic sits at the rig's origin below).
      sk.frustumCulled = actorCulling() && mesh.parent === cosmetic.object && mesh.position.lengthSq() === 0 && mesh.quaternion.w === 1 && mesh.scale.x === 1 && mesh.scale.y === 1 && mesh.scale.z === 1;
      sk.bind(this.mesh.skeleton, this.mesh.bindMatrix);
      swaps.push([mesh, sk]);
    });
    for (const [mesh, sk] of swaps) {
      sk.position.copy(mesh.position);
      sk.quaternion.copy(mesh.quaternion);
      sk.scale.copy(mesh.scale);
      mesh.parent?.add(sk);
      mesh.removeFromParent();
    }
    cosmetic.object.position.set(0, 0, 0);
    cosmetic.object.quaternion.identity();
    this.rig.add(cosmetic.object);
  }

  /** Fur vertices (rest, body frame) in 3 mm cells, built the first time cloth is skinned (P7-407: number keys, see `cellKey`). */
  private furGrid: Map<number, number[]> | null = null;

  /** Skin weights at a body frame point: the fur vertices within 3 mm of the nearest one, blended by inverse distance. */
  private furWeightsAt(p: V): Array<[number, number]> {
    const g = this.mesh.geometry;
    const pos = g.getAttribute('position');
    const C = 0.003;
    // P7-407: a cell's key is one number (string keys made the haori's skinning take 270 ms on the results card's tick).
    const cellKey = (x: number, y: number, z: number): number => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);
    const key = (x: number, y: number, z: number): number => cellKey(Math.floor(x / C), Math.floor(y / C), Math.floor(z / C));
    if (!this.furGrid) {
      this.furGrid = new Map();
      const eye = g.getAttribute('ratEye');
      const tail = g.getAttribute('ratTail');
      const si = g.getAttribute('skinIndex');
      const sw = g.getAttribute('skinWeight');
      const bones = this.mesh.skeleton.bones;
      const ears = new Set([bones.indexOf(this.bone('earL')), bones.indexOf(this.bone('earR'))]);
      for (let i = 0; i < pos.count; i++) {
        // Eye balls are not fur, the tail tube swings on its own (verlet), and cloth never hangs off an ear.
        if (eye.getW(i) !== 0 || tail.getX(i) >= 0) continue;
        let ear = 0;
        for (let c = 0; c < 4; c++) if (ears.has(si.getComponent(i, c))) ear += sw.getComponent(i, c);
        if (ear > 0.05) continue;
        const kk = key(pos.getX(i), pos.getY(i), pos.getZ(i));
        let cell = this.furGrid.get(kk);
        if (!cell) this.furGrid.set(kk, (cell = []));
        cell.push(i);
      }
    }
    const cx = Math.floor(p[0] / C);
    const cy = Math.floor(p[1] / C);
    const cz = Math.floor(p[2] / C);
    const near: Array<[number, number]> = [];
    let best = Infinity;
    // The 5 cell cube (r 2) is always searched (a found r 1 was thrown away for it), so the search starts there (P7-407).
    for (let r = 2; r <= 8 && near.length === 0; r++) {
      near.length = 0;
      best = Infinity;
      for (let x = cx - r; x <= cx + r; x++) {
        for (let y = cy - r; y <= cy + r; y++) {
          for (let z = cz - r; z <= cz + r; z++) {
            const cell = this.furGrid.get(cellKey(x, y, z));
            if (!cell) continue;
            for (const i of cell) {
              const d = Math.hypot(pos.getX(i) - p[0], pos.getY(i) - p[1], pos.getZ(i) - p[2]);
              near.push([i, d]);
              if (d < best) best = d;
            }
          }
        }
      }
    }
    const si = g.getAttribute('skinIndex');
    const sw = g.getAttribute('skinWeight');
    const acc = new Map<number, number>();
    for (const [i, d] of near) {
      if (d > best + 0.003) continue;
      const w = 1 / (d - best + 0.0005);
      for (let c = 0; c < 4; c++) {
        const wt = sw.getComponent(i, c);
        if (wt > 0) acc.set(si.getComponent(i, c), (acc.get(si.getComponent(i, c)) ?? 0) + wt * w);
      }
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s0, e) => s0 + e[1], 0) || 1;
    return top.map(([b, w]) => [b, w / sum]);
  }

  cosmeticIn(slot: SocketName): Cosmetic | undefined {
    return this.cosmetics.get(slot);
  }

  /**
   * P7-169: takes a rigid cosmetic off its socket without disposing it (the caller owns it now: a cutscene passes Tetsu's
   * haori to Ginko). Its object keeps the socket frame's local scale. Null when the slot is empty or the piece is skinned
   * (bound to this rat's skeleton, it cannot leave it).
   */
  takeCosmetic(slot: SocketName): Cosmetic | null {
    const c = this.cosmetics.get(slot);
    if (!c || c.skin) return null;
    c.object.removeFromParent();
    this.cosmetics.delete(slot);
    return c;
  }

  /**
   * P5-012: straps gear to the outside of the left forearm (the bottle-cap shield; not a cosmetic slot: it is the gadget),
   * replacing (and disposing) what was there; null takes it off. The gear's object sits at the forearm's middle, its +y out
   * to the rat's left (the side of the leg), +z along the forearm toward the paw.
   */
  setArmGear(gear: Cosmetic | null, side: 'L' | 'R' = 'L'): void {
    const held = side === 'L' ? this.armGear : this.armGearR;
    if (held) {
      held.object.removeFromParent();
      held.dispose();
      if (side === 'L') this.armGear = null;
      else this.armGearR = null;
    }
    if (!gear) return;
    const a = this.rest[`forearm${side}`] as V;
    const b = this.rest[`paw${side}`] as V;
    const k = ARM_GEAR.at;
    const mid: V = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const o = gear.object;
    // P5-016: the right foreleg's outside is -x (the left's +x).
    const sx = side === 'L' ? 1 : -1;
    // The bone's rest frame is the model's (identity rest rotations, the rig scaled as a whole): the middle of the forearm, outside.
    o.position.set(mid[0] - a[0] + ARM_GEAR.out * sx, mid[1] - a[1], mid[2] - a[2]);
    // +y out to the side of the leg (+x on the left), +z down the forearm toward the paw.
    const along = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const out = new THREE.Vector3(sx, 0, 0);
    const sideV = new THREE.Vector3().crossVectors(out, along).normalize();
    const zz = new THREE.Vector3().crossVectors(sideV, out).normalize();
    o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sideV, out, zz));
    o.userData['restQuat'] = o.quaternion.clone();
    o.userData['restPos'] = o.position.clone();
    // Where the raised guard holds it: out at the wrist (the paw holds the strap), along the forearm in the bone's frame.
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    o.userData['guardPos'] = o.position.clone().addScaledVector(along, len * (ARM_GEAR.guardAt - k)).add(new THREE.Vector3(ARM_GEAR.guardOut * sx, 0, 0));
    this.bone(`forearm${side}`).add(o);
    if (side === 'L') this.armGear = gear;
    else this.armGearR = gear;
  }

  /** P5-016: the gear on the right foreleg now (the magnet charm), or null. */
  get armGearRObject(): THREE.Object3D | null {
    return this.armGearR?.object ?? null;
  }

  /** P5-012: the gear on the left foreleg now (the shield cap), or null. */
  get armGearObject(): THREE.Object3D | null {
    return this.armGear?.object ?? null;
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
      drawCalls: g.groups.length + (this.params.detail === 'low' ? 0 : 1),
      maxInfluences: maxInf,
      tail: {
        bones: this.skeletonDef.tail.length,
        verletPoints: this.tail.n,
        length: +tailLen.toFixed(4),
        visible: +(tailLen - this.landmarks.tailExit * sc).toFixed(4),
        lengthBL: +((tailLen - this.landmarks.tailExit * sc) / (RAT_BODY_LENGTH * sc)).toFixed(3),
        baseRadius: +(tailRadius(0) * sc).toFixed(5),
        tipRadius: +(tailRadius(1) * sc).toFixed(5),
        tipRatio: +(tailRadius(1) / tailRadius(0)).toFixed(3),
      },
      shape: this.shapeMetrics(),
    };
  }

  /**
   * Measures the body (P2-052) on the skinned mesh: rest geometry for ears, paws and feet, the standing (idle) pose for the
   * back, widths and foot plant, eight phases of the walk for the belly, the full squeeze crawl for its height. The model
   * is posed for the measurement and every bone is put back afterwards.
   */
  shapeMetrics(): RatShapeMetrics {
    const sc = this.params.scale;
    const bones = this.mesh.skeleton.bones;
    const saved = bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const);
    const objSaved = [this.object.position.clone(), this.object.quaternion.clone(), this.object.scale.clone()] as const;
    const whiskerW = this.whiskerWritten;
    this.object.position.set(0, 0, 0);
    this.object.quaternion.identity();
    this.object.scale.set(1, 1, 1);
    for (const b of bones) b.scale.set(1, 1, 1);
    const pos = this.mesh.geometry.getAttribute('position');
    const v = new THREE.Vector3();
    const range = (tag: string): [number, number] => this.ranges[tag] ?? [0, 0];
    const restBox = (tag: string): THREE.Box3 => {
      const b = new THREE.Box3();
      const [a, e] = range(tag);
      for (let i = a; i < e; i++) b.expandByPoint(v.fromBufferAttribute(pos, i));
      return b;
    };
    const posed = (tag: string): Float32Array => {
      const [a, e] = range(tag);
      const out = new Float32Array((e - a) * 3);
      for (let i = a; i < e; i++) {
        this.mesh.getVertexPosition(i, v);
        out[(i - a) * 3] = v.x * sc;
        out[(i - a) * 3 + 1] = v.y * sc;
        out[(i - a) * 3 + 2] = v.z * sc;
      }
      return out;
    };
    const pose = (p: RatPose): void => {
      for (const b of bones) b.quaternion.identity();
      this.applyPose(p);
      for (const name of this.skeletonDef.tail) this.bone(name).quaternion.identity();
      this.object.updateMatrixWorld(true);
    };
    const restHead = (n: string): V => this.rest[n] as V;
    const zTail = this.skeletonDef.tailBase[2] * sc;
    const zNeck = restHead('neck0')[2] * sc;
    const zThigh = restHead('thighL')[2] * sc;
    const zArm = restHead('upperArmL')[2] * sc;
    const each = (a: Float32Array, fn: (x: number, y: number, z: number) => void): void => {
      for (let i = 0; i < a.length; i += 3) fn(a[i] as number, a[i + 1] as number, a[i + 2] as number);
    };
    const bellyOf = (a: Float32Array): number => {
      let lo = Infinity;
      each(a, (x, y, z) => {
        if (Math.abs(x) < 0.012 * sc && z > zThigh + 0.012 * sc && z < zArm - 0.012 * sc) lo = Math.min(lo, y);
      });
      return lo;
    };

    // Standing.
    pose(solveGait('idle', 0, 0));
    const body = posed('body');
    let back = 0;
    let hip = 0;
    let shoulder = 0;
    each(body, (x, y, z) => {
      if (z > zTail && z < zNeck) back = Math.max(back, y);
      if (y > 0.012 * sc && z > zThigh - 0.03 * sc && z < zThigh + 0.02 * sc) hip = Math.max(hip, Math.abs(x) * 2);
      if (y > 0.012 * sc && Math.abs(z - zArm) < 0.012 * sc) shoulder = Math.max(shoulder, Math.abs(x) * 2);
    });
    const bellyIdle = bellyOf(body);
    const foot = posed('footHL');
    const paw = posed('pawFL');
    let footLo = Infinity;
    let pawLo = Infinity;
    let fz0 = Infinity;
    let fz1 = -Infinity;
    each(foot, (_x, y, z) => {
      footLo = Math.min(footLo, y);
      fz0 = Math.min(fz0, z);
      fz1 = Math.max(fz1, z);
    });
    each(paw, (_x, y) => {
      pawLo = Math.min(pawLo, y);
    });
    // Sole tilt: the lowest point of the back third against the lowest point of the front third of the foot.
    let backLo = Infinity;
    let frontLo = Infinity;
    const third = (fz1 - fz0) / 3;
    each(foot, (_x, y, z) => {
      if (z < fz0 + third) backLo = Math.min(backLo, y);
      if (z > fz1 - third) frontLo = Math.min(frontLo, y);
    });
    const tilt = (Math.atan2(frontLo - backLo, 2 * third) * 180) / Math.PI;
    let height = 0;
    for (const t of ['body', 'earL', 'earR']) each(posed(t), (_x, y) => (height = Math.max(height, y)));

    // Walking: the belly over the cycle.
    let walkMax = -Infinity;
    let walkMin = Infinity;
    for (let k = 0; k < 8; k++) {
      pose(solveGait('walk', (k / 8) * Math.PI * 2, 0));
      const b = bellyOf(posed('body'));
      walkMax = Math.max(walkMax, b);
      walkMin = Math.min(walkMin, b);
    }
    // The full squeeze crawl (the `crawl` clip at full weight, P2-053).
    for (const b of bones) b.quaternion.identity();
    this.writeBones(sampleClip(bindClip(CLIPS.crawl, this.rigInfo), 0, new BonePose(this.rigInfo)));
    for (const name of this.skeletonDef.tail) this.bone(name).quaternion.identity();
    this.object.updateMatrixWorld(true);
    let crawl = 0;
    for (const t of ['body', 'earL', 'earR']) each(posed(t), (_x, y) => (crawl = Math.max(crawl, y)));

    // Rest measurements.
    const earL = restBox('earL');
    const earR = restBox('earR');
    const pawBox = restBox('pawFL');
    const footBox = restBox('footHL');
    const eyeBox = new THREE.Box3();
    {
      // Eyes are the second group of the merged geometry.
      const g = this.mesh.geometry.groups[1];
      const idx = this.mesh.geometry.getIndex();
      if (g && idx) for (let i = g.start; i < g.start + g.count; i++) eyeBox.expandByPoint(v.fromBufferAttribute(pos, idx.getX(i)));
    }
    const w = this.whiskerStats();
    const lm = this.landmarks;

    // Put everything back.
    bones.forEach((b, i) => {
      const s0 = saved[i];
      if (!s0) return;
      b.position.copy(s0[0]);
      b.quaternion.copy(s0[1]);
      b.scale.copy(s0[2]);
    });
    this.object.position.copy(objSaved[0]);
    this.object.quaternion.copy(objSaved[1]);
    this.object.scale.copy(objSaved[2]);
    this.object.updateMatrixWorld(true);
    this.whiskerWritten = Number.NaN;
    this.writeWhiskers(Number.isFinite(whiskerW) ? whiskerW : 0);

    const r5 = (x: number): number => +x.toFixed(5);
    const earH = (b: THREE.Box3): number => (b.max.y - b.min.y) * sc;
    const pawLen = (pawBox.max.z - pawBox.min.z) * sc;
    const footLen = (footBox.max.z - footBox.min.z) * sc;
    return {
      backHeight: r5(back),
      belly: { idle: r5(bellyIdle), walkMax: r5(walkMax), walkMin: r5(walkMin) },
      hipWidth: r5(hip),
      shoulderWidth: r5(shoulder),
      hipToShoulder: +(hip / Math.max(1e-6, shoulder)).toFixed(3),
      ear: { L: r5(earH(earL)), R: r5(earH(earR)), whole: r5(Math.max(earH(earL), earH(earR))), width: r5((Math.max(earL.max.z - earL.min.z, earL.max.x - earL.min.x)) * sc) },
      eyeRadius: r5(((eyeBox.max.y - eyeBox.min.y) / 2) * sc),
      whiskers: { perSide: w.perSide, minLength: r5(w.min * sc), maxLength: r5(w.max * sc) },
      frontPawLength: r5(pawLen),
      hindFootLength: r5(footLen),
      footToPaw: +(footLen / Math.max(1e-6, pawLen)).toFixed(3),
      fingers: lm.fingers,
      thumb: lm.thumb,
      toes: lm.toes,
      hindFootTilt: +tilt.toFixed(2),
      hindFootGap: r5(footLo),
      frontPawGap: r5(pawLo),
      height: r5(height),
      crawlHeight: r5(crawl),
      snoutLength: r5((lm.nose[2] - lm.eye[2]) * sc),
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
  /**
   * P7-254: the flanks swell by `m` (m at scale 1, along the skin's normal over the ribs, most on the sides; the animator's
   * idle breath). A worn body or neck piece takes a third of it, so the fur never pushes through the cloth.
   */
  setBreath(m: number): void {
    const k = this.cosmetics.has('body') || this.cosmetics.has('neck') ? 0.35 : 1;
    this.breathU.ratBreath.value = m * k;
  }

  get breath(): number {
    return this.breathU.ratBreath.value;
  }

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

  /**
   * Debug (P2-087): the posed skinned mesh in the world as it is drawn now: the highest and lowest fur vertex (every 4th),
   * the tail tip, how far the tail tip and the farthest fur vertex are from the feet, and the eye height. Read only.
   */
  poseBounds(): { feet: [number, number, number]; top: number; bottom: number; bodyTop: number; tailTip: [number, number, number]; tailReach: number; furReach: number; eyeY: number } {
    this.object.updateMatrixWorld(true);
    const feet = this.object.getWorldPosition(new THREE.Vector3());
    const v = new THREE.Vector3();
    const mw = this.mesh.matrixWorld;
    let top = -Infinity;
    let bottom = Infinity;
    let bodyTop = -Infinity;
    let furReach = 0;
    const [b0, b1] = this.ranges['body'] ?? [0, 0];
    const n = this.mesh.geometry.getAttribute('position').count;
    for (let i = 0; i < n; i += 4) {
      this.mesh.getVertexPosition(i, v);
      v.applyMatrix4(mw);
      top = Math.max(top, v.y);
      bottom = Math.min(bottom, v.y);
      if (i >= b0 && i < b1) bodyTop = Math.max(bodyTop, v.y);
      furReach = Math.max(furReach, Math.hypot(v.x - feet.x, v.z - feet.z));
    }
    const tip = this.tail.point(TAIL_SEGS);
    const eye = this.socketWorld('eyes', new THREE.Vector3());
    const r = (x: number): number => Math.round(x * 10000) / 10000;
    return {
      feet: [r(feet.x), r(feet.y), r(feet.z)],
      top: r(top - feet.y),
      bottom: r(bottom - feet.y),
      bodyTop: r(bodyTop - feet.y),
      tailTip: [r(tip.x), r(tip.y), r(tip.z)],
      tailReach: r(Math.hypot(tip.x - feet.x, tip.y - feet.y, tip.z - feet.z)),
      furReach: r(furReach),
      eyeY: r(eye.y - feet.y),
    };
  }

  /**
   * Debug (P2-114 attempt 2): the screen box of the drawn rat (head, ears, back, legs and feet; the tail and whiskers
   * excluded) as the given camera sees it, in pixels of a `w` x `h` view: every 3rd posed fur and eye vertex is projected.
   * `visible` is false when a vertex is behind the camera. Read only.
   */
  drawnScreen(camera: THREE.Camera, w: number, h: number): { x0: number; y0: number; x1: number; y1: number; w: number; h: number; visible: boolean } {
    this.object.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    const v = new THREE.Vector3();
    const mw = this.mesh.matrixWorld;
    const tail = this.mesh.geometry.getAttribute('ratTail');
    const n = this.mesh.geometry.getAttribute('position').count;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let visible = true;
    for (let i = 0; i < n; i += 3) {
      if (tail && tail.getX(i) >= 0) continue;
      this.mesh.getVertexPosition(i, v);
      v.applyMatrix4(mw).project(camera);
      if (v.z > 1 || v.z < -1) visible = false;
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy);
      y1 = Math.max(y1, sy);
    }
    return { x0, y0, x1, y1, w, h, visible };
  }

  /**
   * P2-076 attempt 3 (debug, read only): the distance from `point` (world) to the nearest drawn (posed) body vertex and to
   * the nearest drawn tail vertex, m. Near lens checks in tubes (VERIFY.md rubric 13 and 14).
   */
  nearestDrawn(point: THREE.Vector3): { body: number; tail: number } {
    this.object.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    const mw = this.mesh.matrixWorld;
    const tail = this.mesh.geometry.getAttribute('ratTail');
    const n = this.mesh.geometry.getAttribute('position').count;
    let body = Infinity;
    let tl = Infinity;
    for (let i = 0; i < n; i += 2) {
      this.mesh.getVertexPosition(i, v);
      const d = v.applyMatrix4(mw).distanceTo(point);
      if (tail && tail.getX(i) >= 0) tl = Math.min(tl, d);
      else body = Math.min(body, d);
    }
    return { body, tail: tl };
  }

  /**
   * P4-067: an emissive tint over the whole coat (a rival's hit flash and its telegraph's red pulse); 0, 0, 0 is off. The
   * standard material always has its emissive uniform, so this never builds a new program.
   */
  /**
   * P5-030: a warm lantern rim along the coat's outline (an emissive term at grazing angles), so a dark rat reads against
   * dark water from a far camera. A uniform: never builds a new program. 0, 0, 0 is off (every rat but the boss).
   */
  setRim(r: number, g: number, b: number): void {
    this.rimU.ratRim.value.setRGB(r, g, b);
  }

  setFlash(r: number, g: number, b: number): void {
    const mats = this.mesh.material as THREE.Material[];
    const fur = mats[0] as THREE.MeshStandardMaterial | undefined;
    fur?.emissive?.setRGB(r, g, b);
  }

  dispose(): void {
    for (const slot of [...this.cosmetics.keys()]) this.setCosmetic(slot, null);
    for (const c of [...this.prepared]) this.dropPrepared(c);
    this.setArmGear(null);
    this.setArmGear(null, 'R');
    for (const d of this.disposables) d.dispose();
    this.mesh.skeleton.dispose();
    this.object.removeFromParent();
  }
}
