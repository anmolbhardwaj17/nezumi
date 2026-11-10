import * as THREE from 'three';
import type { HumanVariantId } from './params';

/**
 * Painted face (P2-037). The skull geometry only carries the big forms (brow, nose, cheekbones, lips, chin); eyes with
 * lids, brows, mouth line, age lines, bags, stubble and moustache are drawn in the fragment shader from the canonical
 * rest pose position, so they stay sharp at any distance and cost no triangles.
 */
export interface FaceSpec {
  brow: { color: number; thick: number; tilt: number; arch: number; gap: number };
  eye: { color: number; size: number; droop: number; space: number; tilt: number };
  /** halfW in m, corner > 0 smiles and < 0 frowns, thick in m, lip colour amount 0..1. */
  mouth: { halfW: number; corner: number; thick: number; lip: number; lipColor: number };
  age: number;
  bags: number;
  /** Stubble all over the lower face, goatee under the lip, moustache over it; all in `hair` colour. */
  beard: { stubble: number; goatee: number; mustache: number; hair: number };
}

export const FACES: Record<HumanVariantId, FaceSpec> = {
  night_cook: {
    brow: { color: 0x15110f, thick: 0.0042, tilt: -0.12, arch: 0.1, gap: 0.011 },
    eye: { color: 0x2a1a12, size: 1.0, droop: 0.12, space: 0.034, tilt: 0.05 },
    mouth: { halfW: 0.02, corner: -0.4, thick: 0.0016, lip: 0.3, lipColor: 0x9a5a48 },
    age: 0.2,
    bags: 0.25,
    beard: { stubble: 0.75, goatee: 0.0, mustache: 0.45, hair: 0x1a1613 },
  },
  officer: {
    brow: { color: 0x1a1410, thick: 0.0029, tilt: -0.3, arch: 0.15, gap: 0.012 },
    eye: { color: 0x201510, size: 1.05, droop: 0.0, space: 0.034, tilt: 0.08 },
    mouth: { halfW: 0.0175, corner: -0.15, thick: 0.0014, lip: 0.35, lipColor: 0xa65f4d },
    age: 0.0,
    bags: 0.0,
    beard: { stubble: 0.0, goatee: 0.0, mustache: 0.0, hair: 0x1a1410 },
  },
  mori: {
    brow: { color: 0x3a3836, thick: 0.0036, tilt: 0.25, arch: 0.1, gap: 0.011 },
    eye: { color: 0x2a1c14, size: 0.98, droop: 0.38, space: 0.034, tilt: -0.1 },
    mouth: { halfW: 0.0195, corner: -0.9, thick: 0.0016, lip: 0.15, lipColor: 0x8a5848 },
    age: 0.95,
    bags: 0.9,
    beard: { stubble: 0.55, goatee: 0.0, mustache: 0.2, hair: 0x6c6a66 },
  },
  sweeper: {
    brow: { color: 0x8c8a86, thick: 0.0046, tilt: 0.0, arch: 0.2, gap: 0.011 },
    eye: { color: 0x2a1c14, size: 0.95, droop: 0.28, space: 0.035, tilt: 0.0 },
    mouth: { halfW: 0.021, corner: 0.3, thick: 0.0017, lip: 0.25, lipColor: 0x94584a },
    age: 0.55,
    bags: 0.35,
    beard: { stubble: 0.8, goatee: 0.15, mustache: 0.4, hair: 0x9a9894 },
  },
  shopkeeper: {
    brow: { color: 0xd8d6d0, thick: 0.0042, tilt: 0.2, arch: 0.3, gap: 0.011 },
    eye: { color: 0x2a1c14, size: 0.82, droop: 0.55, space: 0.033, tilt: 0.1 },
    mouth: { halfW: 0.017, corner: 0.9, thick: 0.0015, lip: 0.1, lipColor: 0x90584a },
    age: 1.0,
    bags: 0.6,
    beard: { stubble: 0.0, goatee: 0.95, mustache: 0.95, hair: 0xe2e0da },
  },
  jogger: {
    brow: { color: 0x15110f, thick: 0.0031, tilt: -0.22, arch: 0.15, gap: 0.012 },
    eye: { color: 0x241710, size: 1.05, droop: 0.0, space: 0.034, tilt: 0.1 },
    mouth: { halfW: 0.0165, corner: -0.05, thick: 0.0014, lip: 0.35, lipColor: 0xa05a46 },
    age: 0.0,
    bags: 0.0,
    beard: { stubble: 0.0, goatee: 0.0, mustache: 0.0, hair: 0x15110f },
  },
  // P3-011: a young floor attendant, clean shaven, a polite blank face.
  staff: {
    brow: { color: 0x14100e, thick: 0.0032, tilt: -0.05, arch: 0.18, gap: 0.012 },
    eye: { color: 0x221610, size: 1.0, droop: 0.12, space: 0.034, tilt: 0.06 },
    mouth: { halfW: 0.017, corner: -0.1, thick: 0.0014, lip: 0.3, lipColor: 0xa05c4a },
    age: 0.05,
    bags: 0.15,
    beard: { stubble: 0.1, goatee: 0.0, mustache: 0.0, hair: 0x14100e },
  },
  // The bagman (portrait_human_bagman): small suspicious narrow eyes, heavy lids and bags, a thin moustache, a downturned mouth.
  bagman: {
    brow: { color: 0x14100d, thick: 0.0046, tilt: -0.32, arch: 0.08, gap: 0.01 },
    eye: { color: 0x1c120c, size: 0.84, droop: 0.42, space: 0.036, tilt: 0.12 },
    mouth: { halfW: 0.021, corner: -0.55, thick: 0.0017, lip: 0.35, lipColor: 0x965646 },
    age: 0.5,
    bags: 0.6,
    beard: { stubble: 0.3, goatee: 0.0, mustache: 0.85, hair: 0x14100d },
  },
  // A tired regular: stubble, heavy eyes, a slack mouth.
  customer: {
    brow: { color: 0x2a2420, thick: 0.0036, tilt: 0.12, arch: 0.12, gap: 0.011 },
    eye: { color: 0x2a1c14, size: 0.92, droop: 0.45, space: 0.034, tilt: -0.04 },
    mouth: { halfW: 0.019, corner: -0.3, thick: 0.0016, lip: 0.25, lipColor: 0x925848 },
    age: 0.45,
    bags: 0.55,
    beard: { stubble: 0.7, goatee: 0.0, mustache: 0.2, hair: 0x2a2420 },
  },
  // P3-012: the exterminator's face is behind goggles and a respirator; what shows (brows over the goggles) is heavy and level.
  exterminator: {
    brow: { color: 0x1a1512, thick: 0.0048, tilt: -0.2, arch: 0.06, gap: 0.01 },
    eye: { color: 0x1c130e, size: 0.9, droop: 0.2, space: 0.035, tilt: 0.0 },
    mouth: { halfW: 0.019, corner: -0.3, thick: 0.0016, lip: 0.25, lipColor: 0x925848 },
    age: 0.35,
    bags: 0.3,
    beard: { stubble: 0.6, goatee: 0.0, mustache: 0.0, hair: 0x1a1512 },
  },
  // The maintenance worker (portrait_human_maintenance): fifties, lined tanned face, bushy grey brows, a grey goatee and stubble.
  maintenance_worker: {
    brow: { color: 0x8e8a84, thick: 0.0052, tilt: 0.05, arch: 0.18, gap: 0.011 },
    eye: { color: 0x241810, size: 0.88, droop: 0.3, space: 0.034, tilt: -0.04 },
    mouth: { halfW: 0.019, corner: -0.2, thick: 0.0015, lip: 0.2, lipColor: 0x8c5444 },
    age: 0.8,
    bags: 0.5,
    beard: { stubble: 0.7, goatee: 0.55, mustache: 0.45, hair: 0x8a8680 },
  },
  // P4-014 the shrine priest (portrait_human_priest): a long calm face, thin arched brows, narrow eyes, a thin moustache and a small
  // pointed beard under the lip.
  priest: {
    brow: { color: 0x17120f, thick: 0.0032, tilt: 0.12, arch: 0.3, gap: 0.012 },
    eye: { color: 0x20150f, size: 0.86, droop: 0.32, space: 0.034, tilt: 0.12 },
    mouth: { halfW: 0.0175, corner: -0.1, thick: 0.0014, lip: 0.2, lipColor: 0x9a5c4a },
    age: 0.3,
    bags: 0.2,
    beard: { stubble: 0.15, goatee: 0.7, mustache: 0.6, hair: 0x17120f },
  },
  // The old cook (portrait_human_old_cook): a lined broad face, bushy grey brows in a frown, a thick grey moustache, heavy bags.
  old_cook: {
    brow: { color: 0x8a8580, thick: 0.0058, tilt: -0.28, arch: 0.12, gap: 0.01 },
    eye: { color: 0x241710, size: 0.84, droop: 0.42, space: 0.035, tilt: 0.02 },
    mouth: { halfW: 0.021, corner: -0.55, thick: 0.0017, lip: 0.2, lipColor: 0x8c5444 },
    age: 0.95,
    bags: 0.75,
    beard: { stubble: 0.45, goatee: 0.0, mustache: 1.0, hair: 0x9a958e },
  },
  // The dogcatcher (portrait_human_dogcatcher): gaunt, hollow cheeked, heavy level brows over hard eyes, a thin moustache, stubble.
  dogcatcher: {
    brow: { color: 0x1a1410, thick: 0.0052, tilt: -0.35, arch: 0.05, gap: 0.009 },
    eye: { color: 0x1c120c, size: 0.86, droop: 0.3, space: 0.035, tilt: 0.1 },
    mouth: { halfW: 0.019, corner: -0.6, thick: 0.0015, lip: 0.15, lipColor: 0x8a5040 },
    age: 0.6,
    bags: 0.5,
    beard: { stubble: 0.75, goatee: 0.0, mustache: 0.55, hair: 0x1a1410 },
  },
  // P4-015 the sento attendant (portrait_human_attendant): a calm woman, soft arched brows, clear eyes, a small mouth with colour.
  attendant: {
    brow: { color: 0x1c1512, thick: 0.0026, tilt: 0.05, arch: 0.32, gap: 0.013 },
    eye: { color: 0x241710, size: 1.04, droop: 0.15, space: 0.034, tilt: 0.12 },
    mouth: { halfW: 0.015, corner: 0.15, thick: 0.0016, lip: 0.6, lipColor: 0xb05a52 },
    age: 0.15,
    bags: 0.05,
    beard: { stubble: 0.0, goatee: 0.0, mustache: 0.0, hair: 0x1c1512 },
  },
  // The bather (portrait_human_bather): a round, pink, happy old face, eyes closed to slits in a smile, a fringe of grey.
  bather: {
    brow: { color: 0x5a524a, thick: 0.0036, tilt: 0.25, arch: 0.35, gap: 0.012 },
    eye: { color: 0x241710, size: 0.78, droop: 0.62, space: 0.036, tilt: -0.05 },
    mouth: { halfW: 0.021, corner: 0.75, thick: 0.0017, lip: 0.35, lipColor: 0xb06058 },
    age: 0.7,
    bags: 0.45,
    beard: { stubble: 0.2, goatee: 0.0, mustache: 0.0, hair: 0x6a625a },
  },
  // Mori at the bath: Mori's face (`mori`), glasses off (he never wore drawn ones in the model), the eyes a little heavier.
  mori_bath: {
    brow: { color: 0x3a3836, thick: 0.0036, tilt: 0.25, arch: 0.1, gap: 0.011 },
    eye: { color: 0x2a1c14, size: 0.95, droop: 0.45, space: 0.034, tilt: -0.1 },
    mouth: { halfW: 0.0195, corner: -0.9, thick: 0.0016, lip: 0.15, lipColor: 0x8a5848 },
    age: 0.95,
    bags: 0.9,
    beard: { stubble: 0.55, goatee: 0.0, mustache: 0.2, hair: 0x6c6a66 },
  },
  // P6-013 the Kujo hazmat staff: the face is behind the mask's visor; a calm, level face with neat brows (barely seen).
  kujo_staff: {
    brow: { color: 0x1a1512, thick: 0.004, tilt: -0.1, arch: 0.08, gap: 0.011 },
    eye: { color: 0x1c130e, size: 0.92, droop: 0.15, space: 0.034, tilt: 0.0 },
    mouth: { halfW: 0.018, corner: -0.2, thick: 0.0015, lip: 0.25, lipColor: 0x925848 },
    age: 0.25,
    bags: 0.25,
    beard: { stubble: 0.3, goatee: 0.0, mustache: 0.0, hair: 0x1a1512 },
  },
  // P6-013 the dock worker (portrait_human_dock_worker): a weathered outdoor face, heavy brows, squinting against the rain, a dark
  // goatee and a thin moustache over stubble (P6-050).
  dock_worker: {
    brow: { color: 0x221a14, thick: 0.0052, tilt: -0.15, arch: 0.08, gap: 0.01 },
    eye: { color: 0x22160f, size: 0.86, droop: 0.32, space: 0.035, tilt: -0.03 },
    mouth: { halfW: 0.02, corner: -0.25, thick: 0.0016, lip: 0.22, lipColor: 0x8c5444 },
    age: 0.55,
    bags: 0.45,
    beard: { stubble: 0.6, goatee: 0.85, mustache: 0.6, hair: 0x1e1814 },
  },
};

/** Colour of the stains and dirt on each variant's cloth (see `detail` above 1 in parts.ts). */
export const STAIN: Record<HumanVariantId, number> = {
  night_cook: 0xb9893a,
  officer: 0x14182c,
  mori: 0x4a3f33,
  sweeper: 0x6b5410,
  shopkeeper: 0x7a5026,
  jogger: 0x7a2f0e,
  staff: 0x3a3a42,
  bagman: 0x2a1438,
  customer: 0x5a4a34,
  exterminator: 0x6a6440,
  maintenance_worker: 0x3a3226,
  priest: 0x8a8670,
  old_cook: 0x7a5a2a,
  dogcatcher: 0x2c2a1c,
  attendant: 0x5a5a48,
  bather: 0x9a8a70,
  mori_bath: 0x9a8a70,
  kujo_staff: 0x8a8a78,
  dock_worker: 0x2c2618,
};

const col = (hex: number): THREE.Color => new THREE.Color(hex);

/** Shader uniforms for one variant's face (values are in linear colour). */
export function faceUniforms(id: HumanVariantId): Record<string, { value: THREE.Vector3 | THREE.Vector4 | number }> {
  const f = FACES[id];
  const v3 = (hex: number): THREE.Vector3 => {
    const c = col(hex);
    return new THREE.Vector3(c.r, c.g, c.b);
  };
  return {
    uBrowC: { value: v3(f.brow.color) },
    uBrow: { value: new THREE.Vector4(f.brow.thick, f.brow.tilt, f.brow.arch, f.brow.gap) },
    uEyeC: { value: v3(f.eye.color) },
    uEye: { value: new THREE.Vector4(f.eye.size, f.eye.droop, f.eye.space, f.eye.tilt) },
    uMouth: { value: new THREE.Vector4(f.mouth.halfW, f.mouth.corner, f.mouth.thick, f.mouth.lip) },
    uLipC: { value: v3(f.mouth.lipColor) },
    uAge: { value: f.age },
    uBags: { value: f.bags },
    uBeard: { value: new THREE.Vector4(f.beard.stubble, f.beard.goatee, f.beard.mustache, 0) },
    uHairC: { value: v3(f.beard.hair) },
    uStainC: { value: v3(STAIN[id]) },
  };
}

export const FACE_GLSL = `
uniform vec3 uBrowC; uniform vec4 uBrow; uniform vec3 uEyeC; uniform vec4 uEye; uniform vec4 uMouth; uniform vec3 uLipC;
uniform float uAge; uniform float uBags; uniform vec4 uBeard; uniform vec3 uHairC;
float sm(float a, float b, float x){ return smoothstep(a, b, x); }
vec3 facePaint(vec3 base, vec3 p){
  float front = sm(0.012, 0.045, p.z);
  if (front <= 0.0) return base;
  vec3 col = base;
  float ax = abs(p.x);
  float ey = 1.585;
  float ex = uEye.z;
  // eye socket shade and bags
  vec2 s = vec2((ax - ex) / 0.025, (p.y - ey + 0.002) / 0.018);
  col *= 1.0 - (0.12 + 0.1 * uAge + 0.1 * uBags) * exp(-dot(s, s));
  float bag = length(vec2((ax - ex) / 0.0155, (p.y - (ey - 0.0105)) / 0.0034));
  col *= 1.0 - uBags * 0.3 * (1.0 - sm(0.6, 1.0, bag));
  // eye: almond with sclera, iris, pupil, lid line, droop
  vec2 er = vec2(0.0138, 0.008) * uEye.x;
  float cy = ey + uEye.w * (ax - ex);
  vec2 q = vec2((ax - ex) / er.x, (p.y - cy) / er.y);
  float h = max(1.0 - min(q.x * q.x, 1.0), 0.04);
  float eyeD = abs(q.y) / h;
  float inside = (1.0 - sm(0.82, 1.0, eyeD)) * step(abs(q.x), 1.0);
  float lidCut = sm(1.0 - 2.0 * uEye.y - 0.1, 1.0 - 2.0 * uEye.y, q.y);
  vec3 sclera = vec3(0.66, 0.63, 0.58);
  col = mix(col, sclera, inside * (1.0 - lidCut));
  float idr = length(vec2(q.x * er.x, q.y * er.y * 0.9)) / (0.0074 * uEye.x);
  col = mix(col, uEyeC, (1.0 - sm(0.85, 1.0, idr)) * inside * (1.0 - lidCut));
  col = mix(col, vec3(0.01), (1.0 - sm(0.38, 0.5, idr)) * inside * (1.0 - lidCut));
  float catchL = 1.0 - sm(0.0, 0.0016, length(vec2(q.x * er.x + 0.0016, q.y * er.y - 0.0016)));
  col = mix(col, vec3(0.9), catchL * 0.8 * inside * (1.0 - lidCut));
  float lid = sm(0.62, 0.92, eyeD) * (1.0 - sm(1.0, 1.28, eyeD)) * step(abs(q.x), 1.12) * step(-0.25, q.y);
  col = mix(col, vec3(0.025, 0.012, 0.01), lid * 0.9);
  float lower = sm(0.8, 1.0, eyeD) * (1.0 - sm(1.0, 1.4, eyeD)) * step(q.y, -0.2) * step(abs(q.x), 0.9);
  col *= 1.0 - 0.25 * lower;
  col = mix(col, col * 0.85, lidCut * inside * 0.6);
  // brow
  float yb = 1.604 + uBrow.y * (ax - 0.032) - uBrow.z * 14.0 * pow(max(ax - 0.045, -0.2), 2.0) + 0.0016;
  float t = uBrow.x * 1.3 * (1.0 - 0.55 * sm(0.03, 0.068, ax));
  float bd = abs(p.y - yb) / t;
  float bm = (1.0 - sm(0.55, 1.0, bd)) * sm(uBrow.w - 0.002, uBrow.w + 0.005, ax) * (1.0 - sm(0.056, 0.07, ax));
  bm *= 0.8 + 0.2 * hsh(floor(p * 900.0));
  col = mix(col, uBrowC, bm * 0.92);
  // nose: shade under the tip and the nostrils
  vec2 nt = vec2(p.x / 0.0165, (p.y - 1.5405) / 0.0048);
  col *= 1.0 - 0.18 * (1.0 - sm(0.5, 1.0, length(nt))) * sm(0.03, 0.08, p.z);
  vec2 nn = vec2((ax - 0.0075) / 0.0034, (p.y - 1.5385) / 0.0026);
  col = mix(col, col * 0.62, (1.0 - sm(0.6, 1.0, length(nn))) * sm(0.05, 0.09, p.z));
  // mouth
  float u = ax / uMouth.x;
  float my = 1.5195 + uMouth.y * 0.0042 * u * u;
  float dm = abs(p.y - my);
  float lineM = (1.0 - sm(uMouth.z * 0.4, uMouth.z, dm)) * (1.0 - sm(0.8, 1.02, u));
  float upper = sm(my - 0.0005, my + 0.0006, p.y) * (1.0 - sm(my + 0.0048, my + 0.0058, p.y)) * (1.0 - sm(0.6, 0.95, u));
  float lowerL = (1.0 - sm(my - 0.0005, my - 0.0003, p.y)) * sm(my - 0.0085, my - 0.0072, p.y) * (1.0 - sm(0.55, 0.9, u));
  col = mix(col, uLipC, (upper * 0.75 + lowerL) * uMouth.w);
  col *= 1.0 - 0.25 * (1.0 - sm(0.0, 0.0034, abs(p.y - (my - 0.0112)))) * (1.0 - sm(0.3, 0.8, u));
  col = mix(col, vec3(0.05, 0.015, 0.012), lineM * 0.85);
  // age lines: forehead, nasolabial folds, crow's feet
  for (int k = 0; k < 3; k++) {
    float yk = 1.623 + 0.0085 * float(k);
    float ln = abs(p.y - yk - 0.0009 * sin(p.x * 230.0 + float(k) * 2.0));
    col *= 1.0 - uAge * 0.3 * (1.0 - sm(0.0003, 0.0011, ln)) * (1.0 - sm(0.032, 0.056, ax)) * step(0.012, ax + 0.012 * float(k));
  }
  float nx = 0.0185 + (1.5535 - p.y) * 0.85;
  float nl = abs(ax - nx);
  col *= 1.0 - uAge * 0.38 * (1.0 - sm(0.0005, 0.0018, nl)) * step(1.5115, p.y) * step(p.y, 1.5535);
  vec2 cf = vec2(ax - (ex + 0.0155), p.y - ey);
  for (int k = 0; k < 3; k++) {
    float a = -0.5 + 0.5 * float(k);
    float dl = abs(cf.x * sin(a) - cf.y * cos(a));
    col *= 1.0 - uAge * 0.28 * (1.0 - sm(0.0003, 0.001, dl)) * step(0.0, cf.x) * step(length(cf), 0.012);
  }
  // beard: stubble, moustache, goatee
  float jaw = (1.0 - sm(1.534, 1.552, p.y)) * (1.0 - sm(0.062, 0.082, ax));
  float lipsCut = 1.0 - (1.0 - sm(uMouth.x + 0.002, uMouth.x + 0.006, ax)) * (1.0 - sm(0.0058, 0.0075, abs(p.y - (my - 0.001)))) * 0.85;
  float grain = 0.5 + 0.5 * hsh(floor(p * 800.0));
  col = mix(col, uHairC, uBeard.x * 0.7 * jaw * lipsCut * grain);
  float must = 1.0 - sm(0.55, 1.0, length(vec2(p.x / 0.027, (p.y - 1.5315) / 0.0068)));
  col = mix(col, uHairC, uBeard.z * 0.95 * must * (0.7 + 0.3 * grain) * step(my + 0.004, p.y));
  float goat = 1.0 - sm(0.5, 1.0, length(vec2(p.x / 0.0175, (p.y - 1.5045) / 0.0165)));
  col = mix(col, uHairC, uBeard.y * 0.95 * goat * (0.7 + 0.3 * grain) * step(p.y, my - 0.0075));
  return mix(base, col, front);
}`;
