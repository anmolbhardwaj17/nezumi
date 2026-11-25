import * as THREE from 'three';
import { assets } from '../../assets/registry';
import { makeWettable } from '../../render/materials';
import { actorCulling, actorLodFar, actorShadowCell, clusterLevel, partKeys, shadowLodIndexFor, useDistanceLod, useShadowLod, type LodLevel } from '../../render/lodIndex';
import { PROBE_FRAG_DECL, probeFragBody, probeProgramKey, probeUniforms, registerProbeActor, type ProbeUniforms } from '../../render/probes';
import type { HumanPose } from './gait';
import { GlbHuman } from './glbRig';
import { Flashlight, WORN_LAMP, humanBeamMaterial, trackBeamAxis } from './flashlight';
import { buildHumanArrays, lampMount } from './outfits';
import { FACE_GLSL, faceUniforms } from './face';
import { BODY, WRIST_Y, type CarryItem, type HumanVariant, type HumanVariantId, humanShapeVariant } from './params';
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

/** Manifest id of the rigged model for an archetype (P2-042): `model_human_<archetype>`. */
export const humanModelId = (id: HumanVariantId): string => `model_human_${id}`;

export interface HumanModelOptions {
  /** Ignore a rigged GLB model even when the manifest lists one (lab comparisons). */
  procedural?: boolean;
  /** P2-034: nothing in the hands (`bareHanded`: M10's cook at the counter without his mop). */
  bareHands?: boolean;
  /** P4-014: something carried in the left hand on top of the variant's own (the dogcatcher with the kittens' basket, M28). */
  carry?: CarryItem;
}

// P7-313: the carry helpers live in params.ts (the human shape worker builds the same variant); kept exported here.
export { CARRY_HOLD, withCarry, type CarryItem } from './params';

/**
 * P7-417: the body's shadow pass draws a clustered index (`render/lodIndex.ts`) on this grid (m in the world). `cell` on
 * High (a 5 mm shadow texel): about 70 percent of the triangles, the body is coarse already (priest 23.8k to 16.6k).
 * `cellLow` on Low and Medium (a 1 to 2 cm texel): priest 13.5k. The key light's normal bias is 12 mm.
 */
export const HUMAN_SHADOW_LOD = { cell: 0.012, cellLow: 0.02 } as const;
/**
 * P7-417: past `far` m (Low and Medium only, `actorLodFar`) the body draws a clustered index on a `cell` m grid, about half
 * the triangles: at 10 m a 2 cm step is a pixel or two, in the haze. A priest at 14 m behind the torii cost 24k a frame.
 */
export const HUMAN_FAR_LOD = { far: 10, cell: 0.02 } as const;
/**
 * P7-445: the cull sphere is the rest pose's at this many times its radius. At 2 (P7-417) the lamp pose with a held item
 * (arms up at a lamp overhead, the held item raised with them) reached 0.96 of it in actor_cull_audit: 2.5 keeps a fifth
 * of the radius spare.
 */
export const HUMAN_CULL_PAD = 2.5;
const farLevels = new WeakMap<object, LodLevel | null>();

const warned = new Set<string>();

const wetMatte = { wetRoughness: 0.45, darken: 0.75, envBoost: 1.1 } as const;
const wetGloss = { wetRoughness: 0.12, darken: 0.88, envBoost: 1.6 } as const;

/**
 * Cloth grain without UVs (P2-037): a per vertex `detail` strength and the rest pose position drive a fine woven grain, a
 * mid size mottling (cloth never has one flat colour), a soft wear noise and wrinkle bands at elbows, knees and hips in
 * the fragment shader. Skin gets a fifth of it and glossy things none. Detail 2 marks the face, which is painted from the
 * rest position (see face.ts). The high frequency part fades with the pixel footprint so it never shimmers at a distance.
 */
const WEAVE_GLSL = `
varying vec2 vDetail;
varying vec3 vRest;
float hsh(vec3 p){ p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hsh(i), hsh(i + vec3(1,0,0)), f.x), mix(hsh(i + vec3(0,1,0)), hsh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hsh(i + vec3(0,0,1)), hsh(i + vec3(1,0,1)), f.x), mix(hsh(i + vec3(0,1,1)), hsh(i + vec3(1,1,1)), f.x), f.y), f.z); }
float clothGrain(vec3 p, float d){
  float foot = length(fwidth(p));
  float fine = (sin(p.x * 1500.0 + p.y * 700.0) * sin(p.z * 1500.0 - p.y * 900.0) + sin(p.y * 1300.0 + p.z * 600.0) * sin(p.x * 1400.0)) * 0.25;
  fine *= 1.0 - smoothstep(0.0006, 0.0022, foot);
  float mid = vnoise(p * 70.0) - 0.5;
  float wear = vnoise(p * 17.0 + 3.1) - 0.5;
  return 1.0 + d * (0.05 * fine + 0.12 * mid + 0.14 * wear);
}
float creaseBands(vec3 p, float cr){
  float foot = length(fwidth(p));
  float v = sin(p.y * 240.0 + 7.0 * vnoise(p * 34.0) + 9.0 * p.z + 5.0 * p.x);
  return 1.0 - cr * 0.24 * smoothstep(0.35, 1.0, v) * (1.0 - smoothstep(0.004, 0.012, foot));
}`;

function addCloth(mat: THREE.MeshStandardMaterial, id: HumanVariantId, face: boolean, probe: ProbeUniforms): void {
  const uniforms = faceUniforms(id);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, probe);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 detail;\nattribute vec3 rest;\nvarying vec2 vDetail;\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDetail = detail; vRest = rest;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uStainC;\n${WEAVE_GLSL}${face ? FACE_GLSL : ''}${PROBE_FRAG_DECL}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${probeFragBody()}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float dt = vDetail.x;
        float hSheen = 0.0;
        if (dt < 0.0) { float sSteps = floor(-dt * 0.25 + 1e-4); dt = -dt - sSteps * 4.0; hSheen = sSteps * 0.1; }
        bool isFace = dt > 1.75;
        diffuseColor.rgb *= clothGrain(vRest, isFace ? 0.2 : min(dt, 1.0));
        if (vDetail.y > 0.01) diffuseColor.rgb *= creaseBands(vRest, vDetail.y);
        float stainK = isFace ? 0.0 : clamp((dt - 1.0) * 1.6, 0.0, 1.0);
        if (stainK > 0.0) {
          float sn = vnoise(vRest * 9.0) * 0.55 + vnoise(vRest * 28.0) * 0.3 + vnoise(vRest * 85.0) * 0.15;
          float sm2 = smoothstep(0.5, 0.64, sn + 0.22 * (1.0 - smoothstep(0.2, 1.3, vRest.y)));
          diffuseColor.rgb = mix(diffuseColor.rgb, uStainC * (0.75 + 0.5 * sn), sm2 * stainK * 0.65);
        }
        ${face ? 'if (isFace) diffuseColor.rgb = facePaint(diffuseColor.rgb, vRest);' : ''}
        float hWet = 0.0;
        if (hSheen > 0.0) {
          // P7-170: wet vinyl and rubber: run-off streaks (long down the body, narrow across) and drying patches vary the shine, so
          // it never reads as one even plastic. Vinyl does not soak up water, so the colour stays (a hint darker in the streaks).
          float run = vnoise(vec3(vRest.x * 55.0, vRest.y * 7.0, vRest.z * 55.0));
          float blot = vnoise(vRest * 16.0 + 7.3);
          hWet = clamp(0.35 + 0.9 * run * (0.45 + 0.75 * blot), 0.0, 1.0);
          diffuseColor.rgb *= 1.0 - hSheen * 0.05 * hWet;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if (hSheen > 0.0) roughnessFactor = mix(roughnessFactor, min(roughnessFactor, mix(0.62, 0.24, hWet)), hSheen);`,
      );
  };
  mat.customProgramCacheKey = () => `human-cloth-v4-${face ? id : 'x'}-${probeProgramKey()}`;
}

/** P7-170: the base opacity of a clear face shield (`HumanVariant.fx` 'glass'). */
const GLASS_OPACITY = 0.16;

/**
 * P7-170: clear plastic glass for a face shield: nearly see-through face on, denser at grazing angles (a cheap Fresnel), and its
 * highlights keep their strength (the specular light raises the alpha), so it reads as glass in a dark scene without hiding the face.
 */
function humanGlassMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.07, metalness: 0, transparent: true, opacity: GLASS_OPACITY, depthWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float hFr = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      vec3 hSpec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
      diffuseColor.a = clamp(max(diffuseColor.a * (1.0 + 2.6 * hFr * hFr * hFr), dot(hSpec, vec3(0.4))), 0.0, 0.9);
      #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => 'human-glass-v1';
  return m;
}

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
  g.setAttribute('detail', new THREE.BufferAttribute(a.detail.slice(v0 * 2, v1 * 2), 2));
  g.setAttribute('rest', new THREE.BufferAttribute(a.rest.slice(v0 * 3, v1 * 3), 3));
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
  readonly sockets: Record<HumanSocketName, THREE.Object3D>;
  /** Body mesh (matte, then gloss material groups). For a GLB model, its largest skinned mesh. */
  readonly mesh: THREE.SkinnedMesh;
  /** 'glb' when Anmol's rigged model is driving the look (P2-042), else the procedural human. */
  readonly source: 'glb' | 'procedural';
  private readonly glb: GlbHuman | null = null;
  private readonly modelId: string;
  private readonly hipsDelta = new THREE.Vector3();
  private readonly rigScale: number;
  /** Third draw group (beam or reflective strips), or null. */
  readonly fxMesh: THREE.SkinnedMesh | null;
  /**
   * P3-012: the drawn cone of a lamp worn on the body (`HumanVariant.lamp`: the exterminator's chest torch, the maintenance
   * worker's headlamp), a plain mesh on the lamp's bone at its lens (`lampMount`), one draw call. No light: a guard adds the
   * carried light at the same place. Null for everyone else.
   */
  readonly lamp: Flashlight | null = null;
  /** P3-012: where the worn lamp's lens sits under its bone (bone space) and its beam direction there. */
  readonly lampLocal: { bone: BoneName; pos: THREE.Vector3; quat: THREE.Quaternion } | null = null;
  readonly stats: HumanStats;
  private readonly restLocal = {} as Record<BoneName, THREE.Vector3>;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly tmpE = new THREE.Euler();
  private fade = 1;
  /** P2B-007: the light probe term of the cloth and skin shaders (written each frame by `ProbeSystem`). */
  readonly probeU: ProbeUniforms = probeUniforms();

  constructor(id: HumanVariantId, opts: HumanModelOptions = {}) {
    const { variant: v, key: arraysKey } = humanShapeVariant(id, opts);
    this.variant = v;
    const scale = v.height / BODY.height;
    this.rigScale = scale;
    this.modelId = humanModelId(id);
    // A rigged GLB model, when the manifest lists one and it loaded and has the bones we need. Otherwise the procedural human.
    let glb: GlbHuman | null = null;
    if (!opts.procedural && assets.modelReady(this.modelId)) {
      const src = assets.acquireModel(this.modelId);
      if (src) {
        const made = GlbHuman.create(src, v.height, scale);
        if ('human' in made) glb = made.human;
        else {
          assets.releaseModel(this.modelId);
          if (!warned.has(this.modelId)) {
            warned.add(this.modelId);
            console.warn(`${this.modelId} cannot be used (${made.error}), using the procedural human`);
          }
        }
      }
    }
    this.glb = glb;
    this.source = glb ? 'glb' : 'procedural';
    this.sockets = {} as Record<HumanSocketName, THREE.Object3D>;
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

    this.rig.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => this.bones[n]));
    if (glb) {
      this.mesh = (glb.meshes.find((m) => (m as THREE.SkinnedMesh).isSkinnedMesh) ?? glb.meshes[0]) as THREE.SkinnedMesh;
      this.object.add(glb.holder);
      // The procedural skeleton still drives everything. Only Mori's flashlight beam stays procedural (a skinned strip on it).
      let fxMesh: THREE.SkinnedMesh | null = null;
      let fxTris = 0;
      if (v.fx === 'beam') {
        const arrays = buildHumanArrays(v, arraysKey);
        const fx = arrays.groups.find((g) => g.group === 'fx');
        if (fx) {
          const geo = sliceGeometry(arrays, [fx]);
          const mat = humanBeamMaterial();
          this.disposables.push(geo, mat, skeleton);
          fxMesh = new THREE.SkinnedMesh(geo, mat);
          fxMesh.name = `human:${id}:fx`;
          fxMesh.castShadow = false;
          fxMesh.frustumCulled = false;
          this.rig.add(fxMesh);
          fxMesh.bind(skeleton);
          trackBeamAxis(fxMesh, mat);
          fxTris = fx.iCount / 3;
        }
      }
      this.fxMesh = fxMesh;
      for (const n of HUMAN_SOCKET_NAMES) this.sockets[n] = glb.sockets[n];
      this.stats = {
        variant: id,
        drawCalls: glb.stats.drawCalls + (fxMesh ? 1 : 0),
        triangles: Math.round(glb.stats.triangles + fxTris),
        bones: glb.stats.bones,
        height: glb.stats.height,
        shoeLength: glb.stats.shoeLength,
        shoeWidth: glb.stats.shoeWidth,
      };
      return;
    }

    const arrays = buildHumanArrays(v, arraysKey);

    const matte = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }), wetMatte);
    const gloss = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.13, metalness: 0.15, side: THREE.DoubleSide }), wetGloss);
    addCloth(matte, id, true, this.probeU);
    addCloth(gloss, id, true, this.probeU);
    // P2B-007: the light probe grid's ambient cube at the hips (`render/probes.ts`); 0 keeps the flat ambient.
    this.disposables.push({ dispose: registerProbeActor(this.object, this.probeU, 0.8 * scale, [matte, gloss]) });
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
    // P7-417: culled by the rest pose's sphere grown by HUMAN_CULL_PAD (a man lying flat, an arm thrown up stays inside): a
    // priest behind the camera drew 24k triangles a frame. Given up front, so three never skins every vertex on the CPU for it.
    bodyGeo.computeBoundingSphere();
    const restSphere = (bodyGeo.boundingSphere ?? new THREE.Sphere()).clone();
    restSphere.radius *= HUMAN_CULL_PAD;
    this.mesh.boundingSphere = restSphere;
    this.mesh.frustumCulled = actorCulling();
    // P7-417: the shadow pass draws a clustered index of the body (HUMAN_SHADOW_LOD.cell m in the world).
    const shadowIdx = shadowLodIndexFor(arrays, bodyGeo, actorShadowCell(HUMAN_SHADOW_LOD.cell, HUMAN_SHADOW_LOD.cellLow) / scale);
    if (shadowIdx) useShadowLod(this.mesh, shadowIdx);
    let far = farLevels.get(arrays);
    if (far === undefined) {
      // P7-445: one cluster set per colour part and face mark (`partKeys`), so a cap never mixes with the hair under it.
      const col = bodyGeo.getAttribute('color');
      const det = bodyGeo.getAttribute('detail');
      far = clusterLevel(bodyGeo, HUMAN_FAR_LOD.cell / scale, [], col ? partKeys(col.array, 8, det?.array, 2) : undefined);
      farLevels.set(arrays, far);
    }
    if (far) useDistanceLod(this.mesh, far, () => actorLodFar(HUMAN_FAR_LOD.far));
    this.rig.add(this.mesh);
    this.mesh.bind(skeleton);

    let fxMesh: THREE.SkinnedMesh | null = null;
    if (fx) {
      const geo = sliceGeometry(arrays, [fx]);
      const mat =
        v.fx === 'beam'
          ? humanBeamMaterial()
          : v.fx === 'glass'
            ? humanGlassMaterial()
            : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.6, emissive: 0xc2d0e2, emissiveIntensity: 0.55 });
      this.disposables.push(geo, mat);
      fxMesh = new THREE.SkinnedMesh(geo, mat);
      fxMesh.name = `human:${id}:fx`;
      // A see-through group in the shadow pass would draw solid: only the reflective strips cast.
      fxMesh.castShadow = v.fx === 'reflect';
      if (v.fx === 'glass') fxMesh.renderOrder = 1;
      fxMesh.frustumCulled = false;
      this.rig.add(fxMesh);
      fxMesh.bind(skeleton);
      if (mat instanceof THREE.ShaderMaterial) trackBeamAxis(fxMesh, mat);
    }
    this.fxMesh = fxMesh;
    this.buildSockets();
    const worn = this.buildLamp(v);
    this.lamp = worn?.lamp ?? null;
    this.lampLocal = worn?.local ?? null;
    this.stats = {
      variant: id,
      drawCalls: body.length + (fx ? 1 : 0) + (this.lamp ? this.lamp.drawCalls : 0),
      triangles: arrays.dims.triangles + (this.lamp ? this.lamp.triangles : 0),
      bones: BONE_NAMES.length,
      height: arrays.dims.height * scale,
      shoeLength: arrays.dims.shoeLength * scale,
      shoeWidth: arrays.dims.shoeWidth * scale,
    };
  }

  /** P3-012: the worn lamp's drawn cone on its bone (see `lamp`). */
  private buildLamp(v: HumanVariant): { lamp: Flashlight; local: { bone: BoneName; pos: THREE.Vector3; quat: THREE.Quaternion } } | null {
    const m = lampMount(v);
    if (!m) return null;
    const b = REST[m.bone];
    const pos = new THREE.Vector3(m.pos.x - b[0], m.pos.y - b[1], m.pos.z - b[2]);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), m.dir);
    const lamp = new Flashlight(WORN_LAMP[m.bone], null, `lamp:${v.id}`);
    lamp.object.position.copy(pos);
    lamp.object.quaternion.copy(quat);
    this.bones[m.bone].add(lamp.object);
    this.disposables.push(lamp);
    return { lamp, local: { bone: m.bone, pos, quat } };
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
    b.armL.rotation.set(-p.armL, p.twistL, p.abL, 'XZY');
    b.foreL.rotation.set(-p.elbowL, 0, 0);
    b.armR.rotation.set(-p.armR, -p.twistR, -p.abR, 'XZY');
    b.foreR.rotation.set(-p.elbowR, 0, 0);
    b.coatFL.rotation.set(p.coatFL, p.coatYaw, p.coatRoll);
    b.coatFR.rotation.set(p.coatFR, p.coatYaw, p.coatRoll);
    b.coatBL.rotation.set(p.coatBL, p.coatYaw, p.coatRoll);
    b.coatBR.rotation.set(p.coatBR, p.coatYaw, p.coatRoll);
    b.coatFL2.rotation.set(p.coatFL2, 0, 0);
    b.coatFR2.rotation.set(p.coatFR2, 0, 0);
    b.coatBL2.rotation.set(p.coatBL2, 0, 0);
    b.coatBR2.rotation.set(p.coatBR2, 0, 0);
    if (this.glb) {
      this.hipsDelta.set(p.hipsX, p.hipsY, p.hipsZ).multiplyScalar(this.rigScale);
      this.glb.retarget(this.bones, this.hipsDelta);
    }
  }

  private towelOff = false;
  /**
   * P2B-031: the cook's towel off its hip (the wipe idle): the towel bone's local matrix under the apron flap bone, or null to
   * put it back at rest. A rigged GLB model has no towel bone to move: nothing happens.
   */
  setTowel(local: THREE.Matrix4 | null): void {
    const b = this.bones.towel;
    if (!local) {
      if (!this.towelOff) return;
      this.towelOff = false;
      b.position.copy(this.restLocal.towel);
      b.quaternion.identity();
      b.scale.set(1, 1, 1);
      return;
    }
    this.towelOff = true;
    local.decompose(b.position, b.quaternion, b.scale);
  }

  /** Mori's flashlight beam on or off; P3-012: the drawn cone of a worn lamp too (no effect on other variants). */
  setBeam(on: boolean): void {
    if (this.fxMesh && this.variant.fx === 'beam') this.fxMesh.visible = on;
    this.lamp?.setLevel(on ? 1 : 0);
  }

  /** Material opacity for fades (the whole body). */
  setFade(f: number): void {
    this.fade = f;
    if (this.glb) {
      this.glb.setFade(f);
      return;
    }
    for (const m of Array.isArray(this.mesh.material) ? this.mesh.material : [this.mesh.material]) {
      m.transparent = f < 0.999;
      m.opacity = f;
    }
    if (this.fxMesh && this.variant.fx === 'glass') (this.fxMesh.material as THREE.Material).opacity = GLASS_OPACITY * f;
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
    if (this.glb) {
      this.glb.dispose();
      assets.releaseModel(this.modelId);
      return;
    }
    this.mesh.skeleton.dispose();
  }
}
