import * as THREE from 'three';
import { dirAngles, facingOf, registerIdleProbe, type IdleProbeEntry } from '../../debug/idleProbe';
import { actorCulling, actorShadowCell, shadowLodIndexFor, useShadowLod } from '../../render/lodIndex';
import { makeWettable } from '../../render/materials';
import { CAT_BONE_NAMES, rigBone } from './catRig';
import { catLook, type CatLook, type CatLookDef } from './catLook';
import { CAT_COLORS, catShape, TABBY_STRIDE, type CatShape } from './catShape';
import type { CatPose } from './catPoses';

/**
 * The alley cat's look (P2-023): one skinned mesh from the SDF body (`catShape.ts`) with two groups (fur, eyes) and the
 * whiskers as one line mesh on the head bone: 3 draw calls. The fur shader draws the grey tabby (mackerel stripes down the
 * flanks, a dark line on the spine, tail rings with a dark tip, leg bars, the M on the forehead and cheek lines) from the
 * rest position, so the stripes ride the body when it bends. Breathing swells the ribs in the vertex shader. Eyes: the
 * iris (cool yellow green, never red) and the slit pupil are drawn from the eye's own sphere coordinates; open eyes glow
 * faintly (an emissive under the bloom threshold), shut eyes squash to a dark line.
 */
const TABBY_GLSL = `
  float catHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float catNoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(catHash(i), catHash(i + vec3(1,0,0)), f.x), mix(catHash(i + vec3(0,1,0)), catHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(catHash(i + vec3(0,0,1)), catHash(i + vec3(1,0,1)), f.x), mix(catHash(i + vec3(0,1,1)), catHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  // A soft line of half width w around 0, anti aliased by the derivative of its coordinate.
  float catLine(float d, float w) { float aa = max(fwidth(d), 1e-4) * 0.8; return 1.0 - smoothstep(w - aa, w + aa, abs(d)); }
  // Dark band share of a repeating coordinate u (one band per unit), band width as a share of the period.
  float catBands(float u, float width) { float d = abs(fract(u) - 0.5) - (0.5 - width * 0.5); float aa = max(fwidth(u), 1e-4); return smoothstep(-aa, aa, d); }
  // Mackerel stripes run from the spine down the flanks and sweep back low on the body; a dark line along the spine.
  float catTorso(vec3 p, float n, float n2) {
    float u = (p.z + 0.55 * max(0.0, 0.13 - p.y) + n * 0.012 + n2 * 0.004) / 0.038;
    float s = catBands(u, 0.34) * smoothstep(0.035, 0.09, p.y);
    return max(s, catLine(p.x + n * 0.004, 0.009) * smoothstep(0.14, 0.16, p.y) * step(-0.2, p.z));
  }
  // Tail rings, wider toward the tip, and a dark tip.
  float catTail(vec3 p, float n) {
    float u = (-p.z - 0.19) / 0.037 + n * 0.25;
    return max(catBands(u, 0.4 + 0.15 * smoothstep(-0.3, -0.5, p.z)), smoothstep(-0.475, -0.5, p.z));
  }
  // Leg bars: across the upright parts by height, across the forearms and feet on the floor by length.
  float catLeg(vec3 p, float n) {
    float u = p.y > 0.04 ? p.y / 0.026 : (abs(p.z) + p.y) / 0.026;
    return catBands(u + n * 0.3, 0.3) * 0.75 * smoothstep(0.012, 0.03, p.y);
  }
  // Head: the forehead M (three short lines from the brow up the crown), crown lines running back, two cheek lines.
  float catHead(vec3 p, float n) {
    float brow = smoothstep(0.176, 0.19, p.y) * smoothstep(0.17, 0.19, p.z);
    float m = max(catLine(p.x + n * 0.002, 0.0028), max(catLine(abs(p.x) - 0.0115 + n * 0.002, 0.0026), catLine(abs(p.x) - 0.022 + n * 0.002, 0.0022) * smoothstep(0.2, 0.21, p.y)));
    float s = m * brow;
    float crown = smoothstep(0.205, 0.215, p.y) * smoothstep(0.215, 0.16, p.z);
    s = max(s, catBands((p.x + n * 0.006) / 0.016 + 0.5, 0.35) * crown);
    float cheek = smoothstep(0.03, 0.04, abs(p.x)) * smoothstep(0.235, 0.205, p.z) * smoothstep(0.13, 0.145, p.y);
    return max(s, (catLine(p.y - 0.165 + (p.z - 0.2) * 0.35 + n * 0.002, 0.0024) + catLine(p.y - 0.152 + (p.z - 0.2) * 0.2 + n * 0.002, 0.0022)) * cheek);
  }
  // P4-054: the mouth (the philtrum under the nose and the line along the bottom of the whisker pads), drawn in the
  // loaf head's space with the muzzle's scale (m) undone: 1 on the line.
  float catMouth(vec3 q, float m) {
    vec3 mq = vec3(q.x, 0.153 + (q.y - 0.153) / m, 0.236 + (q.z - 0.236) / (0.5 + 0.5 * m));
    float ax = abs(mq.x);
    float front = smoothstep(0.232, 0.24, mq.z);
    float mouth = catLine(mq.y - (0.1446 - 0.16 * ax + 13.0 * ax * ax), 0.0007) * (1.0 - smoothstep(0.01, 0.0145, ax));
    float phil = catLine(mq.x, 0.0006) * smoothstep(0.1438, 0.1452, mq.y) * (1.0 - smoothstep(0.1538, 0.1556, mq.y));
    return max(mouth, phil) * front;
  }
  // Pattern shares w (torso, tail, leg, head; all 0 on an ear: a darker back and tip).
  float catTabby(vec3 p, vec4 w) {
    float n = catNoise(p * 55.0) - 0.5;
    float n2 = catNoise(p * 140.0 + 7.0) - 0.5;
    float sum = w.x + w.y + w.z + w.w;
    if (sum < 0.5) return 0.45 * smoothstep(0.228, 0.245, p.y);
    float s = w.x * catTorso(p, n, n2) + w.y * catTail(p, n) + w.z * catLeg(p, n) + w.w * catHead(p, n);
    return clamp(s / sum, 0.0, 1.0);
  }
`;

/**
 * P6-065: the almond opening (a pure function of the lens's unit coordinates, the same maths as `eyeOpeningAt` in
 * catAnatomy.ts): `p` with x outward, `a` (half width, top, bottom, the shear that lifts the outer corner), `pw` the lid
 * curves' power. Returns x: positive inside, y: how high under the top lid (0 at the lid line's middle height), z: the
 * top lid's height at the middle of the eye.
 */
export const CAT_EYE_OPENING_GLSL = `
  vec3 catEyeOpening(vec2 p, vec4 a, float pw, float lift) {
    float ax = p.x;
    float ay = p.y - a.w * p.x;
    float u = clamp(1.0 - (ax / a.x) * (ax / a.x), 0.0, 1.0);
    float top = min(0.97, a.y * lift) * pow(u, mix(pw, 0.7, 0.5));
    float bot = min(0.97, a.z * lift) * pow(u, pw);
    float o = min(min(top - ay, ay + bot), a.x - abs(ax));
    return vec3(o, clamp(ay / max(top, 1e-3), 0.0, 1.0), min(0.97, a.y * lift));
  }
`;

export interface CatModelOptions {
  /** Cast shadows (default true). */
  shadow?: boolean;
  /** P4-008: which cat (default the tabby alley cat). Shiro and the kitten stand on the standing rig. */
  look?: CatLook;
  /**
   * P6-028: the wet coat of a plain cat (art call 4, Shiro in the typhoon only): a program of its own (`WET_*` below), the same mesh and no
   * texture. No other cat compiles it.
   */
  wet?: boolean;
}

/**
 * P6-028 the wet coat, chunks of the plain fur's program: the fur lies flat on the body and gathers in points (a ridged noise along the coat,
 * in rest space so it rides the body), so the outline thins and breaks into clumps, the creases between clumps go dark, the clump tops shine.
 * A cool tint only: wet white stays white, the darkness is in the creases. `catBellGone` folds the bell, its ring and the paper away.
 */
const WET_CLUMP_GLSL = `
  float wetHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float wetNoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(wetHash(i), wetHash(i + vec3(1,0,0)), f.x), mix(wetHash(i + vec3(0,1,0)), wetHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(wetHash(i + vec3(0,0,1)), wetHash(i + vec3(1,0,1)), f.x), mix(wetHash(i + vec3(0,1,1)), wetHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  // 1 on a lock of wet fur, 0 in the crease between locks. The locks lie along the hair: down the body (z), down the legs (y). leg: 0..1.
  float wetLocks(vec3 p, float seed) {
    float a = 1.0 - abs(2.0 * wetNoise(vec3(p.x * 150.0 + seed, p.y * 150.0, p.z * 30.0)) - 1.0);
    float b = 1.0 - abs(2.0 * wetNoise(vec3(p.x * 300.0, p.y * 300.0 + seed, p.z * 62.0)) - 1.0);
    return a * 0.7 + b * 0.3;
  }
  float wetClump(vec3 p, float leg) {
    return mix(wetLocks(p, 0.0), wetLocks(p.xzy, 5.0), leg);
  }
`;

const WET_VERTEX = `
          float wetFur = 1.0 - step(0.5, catSurf);
          // Slicked down over the body, the locks' tips a little proud of it. Never on the head and the ears: the eyes sit in that surface.
          float wetBody = clamp(catPart.x + catPart.y + catPart.z, 0.0, 1.0) * (1.0 - catPart.w);
          transformed += normal * (wetClump(position, catPart.z) * 0.0052 - 0.0036) * wetFur * wetBody;
          // P6-077: the coat's locks fold back toward the body and come to thin wet points.
          transformed -= catEye * 0.42 * wetFur;
          if (catBellGone > 0.5 && catSurf > 1.5) transformed = vec3(0.0, 0.2, 0.1);`;

const WET_FRAG_COLOR = `
          float wetH = wetClump(vCatP, vCatPart.z);
          float wetNearK = 1.0 - smoothstep(0.7, 3.2, length(vViewPosition));
          float wetCrease = 1.0 - smoothstep(0.32, 0.72, wetH);
          diffuseColor.rgb *= mix(vec3(1.0), catWetTint, catPlainFur);
          diffuseColor.rgb *= 1.0 - catWetCrease * wetCrease * catPlainFur * (1.0 - 0.5 * vCatPart.w);`;

const WET_FRAG_NORMAL = `#include <normal_fragment_maps>
          // The clumps as a bump (in view space from the rest space height), faded off with distance so it never shimmers.
          {
            vec3 wetSx = dFdx(-vViewPosition);
            vec3 wetSy = dFdy(-vViewPosition);
            vec3 wetR1 = cross(wetSy, normal);
            vec3 wetR2 = cross(normal, wetSx);
            float wetDet = dot(wetSx, wetR1) * faceDirection;
            float wetAmp = 0.0016 * wetNearK * catPlainFur * (1.0 - 0.6 * vCatPart.w);
            vec3 wetGrad = sign(wetDet) * (dFdx(wetH) * wetAmp * wetR1 + dFdy(wetH) * wetAmp * wetR2);
            normal = normalize(abs(wetDet) * normal - wetGrad);
          }`;

const WET_FRAG_ROUGH = `
          roughnessFactor = mix(roughnessFactor, mix(0.5, catWetGloss, smoothstep(0.3, 0.8, wetH)), catPlainFur);`;

const WET_FRAG_LIGHT = `
          // The water on the locks takes the lights.
          reflectedLight.directSpecular *= 1.0 + (catWetSpec - 1.0) * catPlainFur;`;

/** White stays white on the dark roof: a little of the coat's own colour lifted, so unlit fur reads pale, not grey. */
const WET_FRAG_LIFT = `
          totalEmissiveRadiance += diffuseColor.rgb * catWetLift * catPlainFur;
          // The bell keeps a glint in the storm: it has to read from the boss camera.
          totalEmissiveRadiance += vec3(0.5, 0.36, 0.12) * 0.3 * catBrass;`;

/**
 * P4-008: the fur of a plain coat (Shiro, the kitten): no tabby, finer streaks and soft clumps so white fur keeps its
 * detail (never a flat white), a lower rim sheen (white clipped on the rim at the tabby's 0.9), and the collar parts by
 * their surface code: red leather or string (rough), brass (metal, smooth), paper (very rough). No fur streak on them.
 */
const PLAIN_FRAG_COLOR = `#include <color_fragment>
          float catPlainFur = 1.0 - step(0.5, vCatSurf);
          // P4-054: the face in the loaf head's space: the mouth line and Shiro's faint grey ghost tabby marks (the portrait).
          vec3 catQ = vec3(0.0, 0.165, 0.17) + (vCatP - catHeadP) / catHeadS;
          float catHW = vCatPart.w * catPlainFur;
          diffuseColor.rgb *= 1.0 - 0.5 * catMouth(catQ, catMuz) * catHW;
          diffuseColor.rgb *= 1.0 - catGhost * catHead(catQ, catNoise(catQ * 55.0) - 0.5) * catHW;
          float catNear = 1.0 - smoothstep(0.5, 1.8, length(vViewPosition));
          float catFur = catNoise(vec3(vCatP.x * 700.0, vCatP.y * 700.0, vCatP.z * 180.0)) - 0.5;
          float catClump = catNoise(vec3(vCatP.x * 95.0, vCatP.y * 95.0, vCatP.z * 40.0)) - 0.5;
          diffuseColor.rgb *= 1.0 + (catFur * 0.2 * catNear + catClump * 0.1) * catPlainFur;`;

const PLAIN_FRAG_SURF = `
          float catLeather = 1.0 - step(0.5, abs(vCatSurf - 1.0));
          float catBrass = 1.0 - step(0.5, abs(vCatSurf - 2.0));
          float catPaper = 1.0 - step(0.5, abs(vCatSurf - 3.0));`;

const stripe = new THREE.Color(CAT_COLORS.stripe);

/**
 * P6-028 the wet coat's numbers: the tint on the coat (linear, cool, near white), how dark the creases go, the clump tops' roughness, the
 * specular gain on them, the lift that keeps unlit white pale. `WET_MATERIAL` is its `makeWettable` spec: the region's wetness darkens far less than the dry coat's 0.75, or the
 * white reads grey in the storm.
 */
export const WET_LOOK = { tint: [0.93, 0.95, 0.98] as const, crease: 0.42, gloss: 0.3, spec: 2.4, lift: 0.1 } as const;
const WET_MATERIAL = { wetRoughness: 0.46, darken: 0.97, envBoost: 1.4 } as const;

/**
 * P7-445: the cat's shadow pass draws its coat through a clustered index (`render/lodIndex.ts`, m in the world: `cell` on
 * High, `cellLow` on Low and Medium), as the rat's (P7-417). The key light's shadow texel is 5 mm on High and 1 to 2 cm on
 * Medium and Low, its normal bias 12 mm, so the clustered caster casts the same shadow.
 */
export const CAT_SHADOW_LOD = { cell: 0.004, cellLow: 0.006 } as const;
const ZERO3 = new THREE.Vector3();

export class CatModel {
  readonly object = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly whiskers: THREE.LineSegments;
  readonly shape: CatShape;
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly ordered: THREE.Bone[];
  private readonly restPos = new Map<string, THREE.Vector3>();
  /** P7-445: the rest pose's cull sphere centre (object space) and the root bone's rest place, so the sphere follows the root. */
  private cullRest = new THREE.Vector3();
  private get rootRest(): THREE.Vector3 {
    return this.restPos.get('root') ?? ZERO3;
  }
  private readonly furU = {
    catBreath: { value: 0 },
    catStripe: { value: new THREE.Vector3(stripe.r, stripe.g, stripe.b) },
    // P4-054: the head pivot and scale (the face painting's space), the muzzle scale, the ghost marks' strength.
    catHeadP: { value: new THREE.Vector3() },
    catHeadS: { value: 1 },
    catMuz: { value: 1 },
    catGhost: { value: 0 },
  };
  private readonly eyeU = {
    catOpen: { value: 1 },
    catGlow: { value: 0.5 },
    catPupil: { value: 1 },
    catIrisA: { value: new THREE.Vector3() },
    catIrisB: { value: new THREE.Vector3() },
    // P6-065 (cat_eye_v6): the almond opening (half width, top, bottom, shear of the outer corner), its curve power, how
    // much wider than calm the eye is held (0 calm), the lid fur colour, the lens's height over its width, round pupils, the catch light, the limbal ring
    // (start, end, darkness), the slit's width factor, the round pupil radius, the iris shift toward the nose, the second
    // catch light (the kitten) and the debug mask (`setEyeMask`).
    catAlmond: { value: new THREE.Vector4(0.95, 0.74, 0.6, 0.25) },
    catAlmondPow: { value: 0.8 },
    catLid: { value: 0 },
    catLidCol: { value: new THREE.Vector3(1, 1, 1) },
    catEyeRy: { value: 0.8 },
    catRound: { value: 0 },
    catGlint: { value: 0 },
    catRim: { value: new THREE.Vector3(0.62, 0.98, 0.55) },
    catSlit: { value: 1 },
    catPupilR: { value: 0.36 },
    catIrisIn: { value: 0 },
    catSoft: { value: 0 },
    catEyeMask: { value: 0 },
    catLiner: { value: 1 },
  };
  private readonly disposables: Array<{ dispose(): void }> = [];
  readonly look: CatLookDef;
  /** P7-293 probe entry (held here: the registry is weak). */
  readonly idleProbe: IdleProbeEntry;

  constructor(opts: CatModelOptions = {}) {
    this.object.name = 'cat';
    const L = catLook(opts.look ?? 'tabby');
    this.look = L;
    const plain = !L.stripes;
    this.eyeU.catIrisA.value.set(...L.iris[0]);
    this.eyeU.catIrisB.value.set(...L.iris[1]);
    this.furU.catHeadP.value.set(...L.rig.head.pivot);
    this.furU.catHeadS.value = L.rig.head.scale;
    this.furU.catMuz.value = L.head?.muzzle ?? 1;
    this.furU.catGhost.value = L.ghost ?? 0;
    const lidCol = new THREE.Color(L.coat);
    this.eyeU.catLidCol.value.set(lidCol.r, lidCol.g * 0.98, lidCol.b * 0.96);
    const AL = L.almond;
    this.eyeU.catAlmondPow.value = AL.pow;
    this.eyeU.catRound.value = L.pupilRound;
    this.eyeU.catGlint.value = L.glint;
    if (L.irisRim) this.eyeU.catRim.value.set(...L.irisRim);
    this.eyeU.catSlit.value = L.slit ?? 1;
    this.eyeU.catPupilR.value = L.pupilR ?? 0.36;
    this.eyeU.catIrisIn.value = L.irisIn ?? 0;
    this.eyeU.catSoft.value = L.irisSoft ?? 0;
    this.eyeU.catLiner.value = L.liner ?? 1;
    if (L.stripe !== undefined) {
      const st = new THREE.Color(L.stripe);
      this.furU.catStripe.value.set(st.r, st.g, st.b);
    }
    this.shape = catShape(L.id);
    const S = this.shape;
    // The opening's shear (`catEyeOpening`): the outer corner up by `tilt` in the lens's physical space.
    this.eyeU.catEyeRy.value = S.eyes.L.r[1] / S.eyes.L.r[0];
    this.eyeU.catAlmond.value.set(AL.w, AL.top, AL.bot, Math.tan((AL.tilt * Math.PI) / 180) * (S.eyes.L.r[0] / S.eyes.L.r[1]));
    const wet = plain && opts.wet === true;
    const rig = L.rig;
    // Bones at their bind places; the eyes sit where the shape set them into the face.
    const head = (name: string): readonly [number, number, number] => (name === 'eyeL' ? S.eyes.L.center : name === 'eyeR' ? S.eyes.R.center : rigBone(rig, name).head);
    for (const def of rig.bones) {
      const b = new THREE.Bone();
      b.name = `cat:${def.name}`;
      b.rotation.order = 'YXZ';
      const h = head(def.name);
      const ph = def.parent ? head(def.parent) : ([0, 0, 0] as const);
      b.position.set(h[0] - ph[0], h[1] - ph[1], h[2] - ph[2]);
      this.restPos.set(def.name, b.position.clone());
      this.bones.set(def.name, b);
      if (def.parent) this.bone(def.parent).add(b);
    }
    this.ordered = CAT_BONE_NAMES.map((n) => this.bone(n));
    const root = this.bone('root');
    this.object.add(root);
    this.object.updateMatrixWorld(true);
    // P7-293: the idle head probe (`region('idleActors')`); the bones sit at bind with no rotation, so the head bone's +z
    // is the face's forward.
    const probeDir = new THREE.Vector3();
    const headBone = this.bone('head');
    this.idleProbe = registerIdleProbe({
      kind: 'cat',
      object: this.object,
      look: L.id,
      sample: () => ({ ...dirAngles(headBone.getWorldDirection(probeDir), facingOf(this.object)), beat: null, clips: [], state: null, shotW: 0, lookW: 0 }),
    });

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(S.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(S.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(S.colors, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(S.skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(S.skinWeight, 4));
    // Pattern shares and the stripe mask, split into a vec4 and a float (interleaved views of one buffer).
    const tabby = new THREE.InterleavedBuffer(S.tabby, TABBY_STRIDE);
    g.setAttribute('catPart', new THREE.InterleavedBufferAttribute(tabby, 4, 0));
    g.setAttribute('catMask', new THREE.InterleavedBufferAttribute(tabby, 1, 4));
    g.setAttribute('catBreathW', new THREE.BufferAttribute(S.breath, 1));
    g.setAttribute('catEye', new THREE.BufferAttribute(S.eyeLocal, 3));
    if (plain) g.setAttribute('catSurf', new THREE.BufferAttribute(S.surf, 1));
    // P4-054: a striped standing cat draws its stripes from the loaf space pattern coordinates.
    const patterned = !plain && S.pattern !== null;
    if (patterned && S.pattern) g.setAttribute('catPatP', new THREE.BufferAttribute(S.pattern, 3));
    g.setIndex(new THREE.BufferAttribute(S.indices, 1));
    g.addGroup(0, S.furIndexCount, 0);
    g.addGroup(S.furIndexCount, S.indices.length - S.furIndexCount, 1);
    g.computeBoundingSphere();
    this.disposables.push(g);

    const fur = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: wet ? 0.6 : 0.9, metalness: 0 }), wet ? WET_MATERIAL : { wetRoughness: 0.5, darken: 0.75, envBoost: 1.3 });
    fur.onBeforeCompile = (shader): void => {
      Object.assign(shader.uniforms, this.furU);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 catPart;\nattribute float catMask;\nattribute float catBreathW;\nuniform float catBreath;\nvarying vec3 vCatP;\nvarying vec4 vCatPart;\nvarying float vCatMask;' + (plain ? '\nattribute float catSurf;\nvarying float vCatSurf;' : '') + (patterned ? '\nattribute vec3 catPatP;' : '') + (wet ? `\nattribute vec3 catEye;\nuniform float catBellGone;${WET_CLUMP_GLSL}` : ''))
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCatP = ${patterned ? 'catPatP' : 'position'};\nvCatPart = catPart;\nvCatMask = catMask;\ntransformed += normal * catBreath * catBreathW;` + (plain ? '\nvCatSurf = catSurf;' : '') + (wet ? WET_VERTEX : ''));
      if (plain) {
        Object.assign(shader.uniforms, this.plainU);
        if (wet) Object.assign(shader.uniforms, this.wetU);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vCatP;\nvarying vec4 vCatPart;\nvarying float vCatSurf;\nuniform float catSheenK;\nuniform vec3 catHeadP;\nuniform float catHeadS;\nuniform float catMuz;\nuniform float catGhost;\n${TABBY_GLSL}${wet ? `\nuniform vec3 catWetTint;\nuniform float catWetCrease;\nuniform float catWetGloss;\nuniform float catWetSpec;\nuniform float catWetLift;\n${WET_CLUMP_GLSL}` : ''}`)
          .replace('#include <color_fragment>', PLAIN_FRAG_COLOR + (wet ? WET_FRAG_COLOR : ''))
          .replace('#include <normal_fragment_maps>', wet ? WET_FRAG_NORMAL : '#include <normal_fragment_maps>')
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>${wet ? WET_FRAG_ROUGH : ''}${PLAIN_FRAG_SURF}
          roughnessFactor = roughnessFactor * catPlainFur + 0.52 * catLeather + 0.3 * catBrass + 0.95 * catPaper;`)
          .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, 0.85, catBrass);`)
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
          float catSheen = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.4) * catPlainFur;
          reflectedLight.directDiffuse *= 1.0 + catSheenK * catSheen;
          reflectedLight.indirectDiffuse *= 1.0 + 0.12 * catSheen;
          float catDown = smoothstep(0.15, -0.6, inverseTransformDirection(normal, viewMatrix).y);
          float catLum = dot(reflectedLight.indirectDiffuse, vec3(0.299, 0.587, 0.114));
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, catLum * vec3(1.06, 1.0, 0.9), catDown * 0.9);
          float catLumD = dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114));
          reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, catLumD * vec3(1.04, 1.0, 0.94), catDown * 0.6);${wet ? WET_FRAG_LIGHT : ''}`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
          vec3 catWorldN = inverseTransformDirection(normal, viewMatrix);
          // P4-054: more under the head (chin and jowls): unlit, the underside read as a dark open mouth.
          totalEmissiveRadiance += diffuseColor.rgb * (0.05 + 0.1 * vCatPart.w) * clamp(0.4 - 0.9 * catWorldN.y, 0.0, 1.0) * catPlainFur;${wet ? WET_FRAG_LIFT : ''}`,
          );
        return;
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCatP;\nvarying vec4 vCatPart;\nvarying float vCatMask;\nuniform vec3 catStripe;\nuniform float catMuz;\n${TABBY_GLSL}`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float catS = catTabby(vCatP, vCatPart) * vCatMask;
          diffuseColor.rgb = mix(diffuseColor.rgb, catStripe, catS * 0.88);${patterned ? '\n          diffuseColor.rgb *= 1.0 - 0.5 * catMouth(vCatP, catMuz) * vCatPart.w;' : ''}
          // Soft fur: a fine streak along the body, faded with distance so it never shimmers.
          float catNear = 1.0 - smoothstep(0.5, 1.6, length(vViewPosition));
          float catFur = catNoise(vec3(vCatP.x * 700.0, vCatP.y * 700.0, vCatP.z * 180.0)) - 0.5;
          diffuseColor.rgb *= 1.0 + catFur * 0.22 * catNear;`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          // Fur sheen toward the outline (as on the rats), so the round body reads against a dark room.
          float catSheen = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.4);
          reflectedLight.directDiffuse *= 1.0 + 0.9 * catSheen;
          reflectedLight.indirectDiffuse *= 1.0 + 0.15 * catSheen;
          // Indoors the hemisphere's ground colour is a cool blue bounce: on the pale belly and inner legs of a leaping cat it
          // read as a blue patch. Faces turned down take that bounce as a neutral warm grey of the same brightness.
          float catDown = smoothstep(0.15, -0.6, inverseTransformDirection(normal, viewMatrix).y);
          float catLum = dot(reflectedLight.indirectDiffuse, vec3(0.299, 0.587, 0.114));
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, catLum * vec3(1.06, 1.0, 0.9), catDown * 0.9);
          // The cool rim light, boosted by the sheen, left a blue edge along the belly: the same on direct light, softer.
          float catLumD = dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114));
          reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, catLumD * vec3(1.04, 1.0, 0.94), catDown * 0.6);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          // Floor bounce on faces turned down (chin, chest, belly), which the room lights never reach.
          vec3 catWorldN = inverseTransformDirection(normal, viewMatrix);
          totalEmissiveRadiance += diffuseColor.rgb * ${patterned ? '(0.06 + 0.1 * vCatPart.w)' : '0.06'} * clamp(0.4 - 0.9 * catWorldN.y, 0.0, 1.0);`,
        );
    };
    fur.customProgramCacheKey = (): string => (wet ? 'cat_fur_plain_wet_v4' : plain ? 'cat_fur_plain_v2' : patterned ? 'cat_fur_v3_pat' : 'cat_fur_v3');

    const eye = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: L.eyeRough ?? 0.3, metalness: 0, envMapIntensity: 0.35 });
    eye.onBeforeCompile = (shader): void => {
      Object.assign(shader.uniforms, this.eyeU);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 catEye;\nvarying vec3 vCatEye;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCatEye = catEye;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCatEye;\nuniform float catOpen;\nuniform float catGlow;\nuniform float catPupil;\nuniform vec3 catIrisA;\nuniform vec3 catIrisB;\nuniform vec4 catAlmond;\nuniform float catAlmondPow;\nuniform float catLid;\nuniform vec3 catLidCol;\nuniform float catEyeRy;\nuniform float catRound;\nuniform float catGlint;\nuniform vec3 catRim;\nuniform float catSlit;\nuniform float catPupilR;\nuniform float catIrisIn;\nuniform float catSoft;\nuniform float catEyeMask;\nuniform float catLiner;\n${CAT_EYE_OPENING_GLSL}`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 e = vCatEye;
          float front = step(0.0, e.z);
          // P6-065: the iris's physical coordinates (x as drawn, y corrected by the lens's aspect), the iris centre a little
          // toward the nose (x is outward).
          vec2 q = vec2(e.x + catIrisIn, e.y * catEyeRy);
          float r = length(q);
          // The almond opening (positive inside) with its soft edge.
          float lift = 1.0 + 0.7 * catLid;
          vec3 lidE = catEyeOpening(vec2(e.x, e.y), catAlmond, catAlmondPow, lift);
          float open = lidE.x;
          float aop = max(fwidth(open), 1e-4);
          float inside = smoothstep(-aop, aop, open) * front;
          // The iris fills the whole opening: its colour by radius, fibres, a lighter ring by the pupil, the limbal ring, and the
          // lid's shade over its top and round its edge.
          vec3 iris = mix(catIrisA, catIrisB, smoothstep(0.05, 0.92 * catRim.y, r));
          float ang = atan(q.y, q.x);
          float fib = sin(ang * 31.0) + 0.6 * sin(ang * 13.0 + 1.3) + 0.45 * sin(ang * 53.0 + 2.1);
          iris *= 1.0 + 0.085 * fib * smoothstep(0.12, 0.5, r);
          iris *= 1.0 + 0.07 * (1.0 - smoothstep(0.16, 0.42, r));
          iris *= 1.0 - catRim.z * smoothstep(catRim.x, catRim.y, r);
          iris *= 1.0 - 0.32 * smoothstep(0.1, 0.9, lidE.y);
          iris *= 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.2, open));
          // A tall slit (narrower on the hunt, thinner on Shiro's calm stare), or round in the dark and on the kitten.
          float slit = 0.2 * catSlit * catPupil * sqrt(max(0.0, 1.0 - (q.y / 0.82) * (q.y / 0.82)));
          float aa = max(fwidth(e.x), 1e-4);
          float pSlit = 1.0 - smoothstep(slit - aa, slit + aa, abs(q.x));
          float pr = min(catPupilR * catPupil, 0.6 * catRim.y);
          float aar = max(fwidth(r), 1e-4);
          float pRound = 1.0 - smoothstep(pr - aar, pr + aar, r);
          float pupil = mix(pSlit, pRound, catRound) * front;
          vec3 eyeCol = mix(iris, vec3(0.006, 0.007, 0.006), pupil);
          // The catch light under the top lid; the kitten's second, smaller one low on the other side.
          vec2 gc = vec2(0.26, min(0.5, lidE.z * 0.52) + catAlmond.w * 0.26 * catEyeRy);
          float ag = max(fwidth(e.y), 1e-4);
          float glint = (1.0 - smoothstep(catGlint - ag, catGlint + ag, length(q - gc))) * step(0.001, catGlint) * front;
          float g2r = catGlint * 0.42;
          glint = max(glint, catSoft * (1.0 - smoothstep(g2r - ag, g2r + ag, length(q - vec2(-0.2, -0.24)))) * front * 0.85);
          eyeCol = mix(eyeCol, vec3(0.92, 0.93, 0.95), glint);
          // Outside the opening: the lid. A dark liner hugs the edge (thicker over the top), then the fur colour with a little
          // socket shade.
          float linerW = (0.075 + 0.075 * smoothstep(0.0, 0.5, lidE.y)) * catLiner;
          float liner = (1.0 - smoothstep(0.0, linerW, -open)) * (1.0 - step(0.0, open));
          vec3 lidFur = catLidCol * (0.92 + 0.08 * smoothstep(0.0, 0.5, -open));
          vec3 col = mix(lidFur, vec3(0.022, 0.018, 0.016), liner);
          col = mix(col, eyeCol, inside);
          // Shut, the squashed eye is a dark lid line.
          col = mix(vec3(0.03, 0.03, 0.032), col, catOpen);
          diffuseColor.rgb = col;
          float catLidK = 1.0 - inside;
          float catGlintK = glint * inside;
          float catIris = (1.0 - pupil) * inside * (1.0 - glint);`,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n          roughnessFactor = mix(roughnessFactor, 0.85, catLidK);')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n          reflectedLight.directSpecular *= mix(1.0, 0.25, inside);\n          reflectedLight.indirectSpecular *= mix(1.0, 0.45, inside);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n          totalEmissiveRadiance += iris * catIris * catGlow * catOpen;\n          totalEmissiveRadiance += diffuseColor.rgb * catLidK * 0.06 * catOpen;\n          totalEmissiveRadiance += vec3(0.5) * catGlintK * catSoft * catOpen;')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n          if (catEyeMask > 0.5) { if (catGlintK > 0.5) gl_FragColor = vec4(0.0, 1.0, 0.0, 1.0); else if (inside > 0.5 && catOpen > 0.5) gl_FragColor = vec4(1.0, 0.0, 1.0, 1.0); }');
    };
    eye.customProgramCacheKey = (): string => 'cat_eye_v7';
    this.disposables.push(fur, eye);

    this.mesh = new THREE.SkinnedMesh(g, [fur, eye]);
    this.mesh.name = 'cat:body';
    this.mesh.castShadow = opts.shadow !== false;
    // Its own shadow map edge ran jagged along the haunch and the curled flank (self shadowing at rat scale texels): the
    // cat casts shadows but does not receive them; the fur shader's floor bounce keeps its underside from going flat.
    this.mesh.receiveShadow = false;
    // P7-445: culled by the rest pose's sphere at twice its radius (as rats and humans, P7-417): a leaping, stretched or curled
    // cat stays inside it (actor_cull_audit). Given up front, so three never skins every vertex on the CPU for it.
    const rest = (g.boundingSphere ?? new THREE.Sphere()).clone();
    rest.radius *= 2;
    this.cullRest = rest.center.clone();
    this.mesh.boundingSphere = rest;
    this.mesh.frustumCulled = actorCulling();
    // P7-445: the shadow pass draws a clustered index of the coat and skips the eyes (CAT_SHADOW_LOD, one per look).
    if (this.mesh.castShadow) {
      const idx = shadowLodIndexFor(S, g, actorShadowCell(CAT_SHADOW_LOD.cell, CAT_SHADOW_LOD.cellLow) / L.scale);
      if (idx) useShadowLod(this.mesh, idx);
    }
    this.object.add(this.mesh);
    this.mesh.bind(new THREE.Skeleton(this.ordered));

    this.whiskers = this.buildWhiskers();
    this.bone('head').add(this.whiskers);
    this.object.scale.setScalar(L.scale);
    this.plainU.catSheenK.value = L.sheen;
  }

  private readonly plainU = { catSheenK: { value: 0.35 } };
  /** P6-028: the wet coat's numbers (`WET_LOOK`) and the bell folded away. */
  private readonly wetU = {
    catWetTint: { value: new THREE.Vector3(...WET_LOOK.tint) },
    catWetCrease: { value: WET_LOOK.crease },
    catWetGloss: { value: WET_LOOK.gloss },
    catWetSpec: { value: WET_LOOK.spec },
    catWetLift: { value: WET_LOOK.lift },
    catBellGone: { value: 0 },
  };

  /** P6-028: the bell, its ring and the paper off the collar (he leaves the bell). Wet coat only. */
  setBellGone(gone: boolean): void {
    this.wetU.catBellGone.value = gone ? 1 : 0;
  }

  bone(name: string): THREE.Bone {
    const b = this.bones.get(name);
    if (!b) throw new Error(`no cat bone ${name}`);
    return b;
  }

  private buildWhiskers(): THREE.LineSegments {
    const h = rigBone(this.look.rig, 'head').head;
    const pts: number[] = [];
    for (const w of this.shape.whiskers) {
      const a: [number, number, number] = [w.root[0] - h[0], w.root[1] - h[1], w.root[2] - h[2]];
      // Two segments a whisker: straight out, then drooping at the end.
      const mid: [number, number, number] = [a[0] + w.dir[0] * w.length * 0.55, a[1] + w.dir[1] * w.length * 0.55, a[2] + w.dir[2] * w.length * 0.55];
      const tip: [number, number, number] = [a[0] + w.dir[0] * w.length, a[1] + w.dir[1] * w.length - 0.009, a[2] + w.dir[2] * w.length - 0.004];
      pts.push(...a, ...mid, ...mid, ...tip);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineBasicMaterial({ color: this.look.stripes ? 0xdedad2 : 0xece9e2, transparent: true, opacity: this.look.rig.kind === 'stand' ? 0.42 : 0.75 });
    this.disposables.push(g, m);
    const l = new THREE.LineSegments(g, m);
    l.name = 'cat:whiskers';
    l.frustumCulled = false;
    return l;
  }

  /** Poses every bone, the root offset, the eyes and the breath. */
  apply(p: CatPose): void {
    for (let i = 0; i < this.ordered.length; i++) {
      const b = this.ordered[i] as THREE.Bone;
      b.rotation.set(p.rot[i * 3 + 1] as number, p.rot[i * 3] as number, p.rot[i * 3 + 2] as number, 'YXZ');
    }
    const root = this.bone('root');
    root.position.set(p.rootPos[0], p.rootPos[1], p.rootPos[2]);
    root.rotation.set(p.rootRot[1], p.rootRot[0], p.rootRot[2], 'YXZ');
    // P7-445: the cull sphere rides the root: a boss clip moves the whole body on it (Shiro's slip hang dropped the body over
    // the edge to 1.29 of the rest sphere's radius, actor_cull_audit with ?cullaudit=1); the limbs stay inside the 2x radius.
    const sphere = this.mesh.boundingSphere;
    if (sphere) {
      root.updateMatrix();
      sphere.center.copy(this.cullRest).sub(this.rootRest).applyMatrix4(root.matrix);
    }
    // Shut eyes squash to a lid line; the glow fades with the opening.
    const open = Math.min(1, Math.max(0, p.eyeOpen));
    // P4-054: the look's calm opening is the whole eye under its drawn lid; wider lifts the lid, less squashes the eye
    // toward a shut lid line.
    const calm = Math.max(0.05, this.look.eyeOpen);
    const rel = Math.min(1, open / calm);
    const sy = 0.12 + 0.88 * rel;
    this.bone('eyeL').scale.set(1, sy, 1);
    this.bone('eyeR').scale.set(1, sy, 1);
    this.eyeU.catLid.value = Math.max(0, open / calm - 1);
    this.eyeU.catOpen.value = rel;
    this.eyeU.catPupil.value = Math.min(2.4, Math.max(0.15, p.pupil));
    this.furU.catBreath.value = p.breath;
  }

  /** P6-065 verification only: draws the eye opening solid magenta and the catch light green for the pixel assert (`region('catEyeMask')`). */
  setEyeMask(on: boolean): void {
    this.eyeU.catEyeMask.value = on ? 1 : 0;
  }

  /** P6-077 measurement only: draw the cat without its coat of locks (the frame cost of the fur, `region('catFurOff')`). */
  setFurVisible(on: boolean): void {
    const g = this.mesh.geometry.groups[0];
    if (g) g.count = this.shape.furIndexCount - (on ? 0 : this.shape.lockIndexCount);
  }

  /** Faint eye glow strength (emissive scale, 0.5 by default). */
  setGlow(v: number): void {
    this.eyeU.catGlow.value = v;
  }

  /** World position of a bone (the head for look targets, the paws for contact checks). */
  bonePos(name: string, out = new THREE.Vector3()): THREE.Vector3 {
    this.object.updateMatrixWorld(true);
    return this.bone(name).getWorldPosition(out);
  }

  /** Draw calls (mesh groups plus the whiskers) and triangles, for the budget check. */
  stats(): { drawCalls: number; triangles: number; lines: number } {
    return { drawCalls: this.mesh.geometry.groups.length + 1, triangles: this.shape.triangles, lines: this.shape.whiskers.length * 2 };
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.mesh.skeleton.dispose();
    this.object.removeFromParent();
  }
}

