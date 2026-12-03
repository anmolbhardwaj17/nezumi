import * as THREE from 'three';
import { BlendFunction, Effect } from 'postprocessing';
import type { Vec3Tuple } from '../core/events';
import type { RegionBuildHook } from '../world/region';
import type { QualityLevel, QualityPreset } from './quality';
import { skipInReflections } from './puddle';

/**
 * Light shafts and dust motes (P2B-024, TECH "Lighting standard (P2B)": the shafts row). Render only: no light, no gem,
 * no probe, no bake sees them, so they never change stealth.
 *
 * A region authors its volumes as data (`BuiltRegion.volumes`): a cone (a lamp, a headlight) or a box (a window, a grate,
 * a roof pane: a parallelepiped swept from its aperture along the light), a colour, a strength and a noise scroll. Every
 * volume is an affine image of a canonical shape: local y runs 0 (the source) to 1 (the far end) along the light, x and z
 * span -1..1 across it (a cone's radius grows from `k0` to 1). One matrix per volume maps world to local, so a slanted
 * shaft or an elliptical fan costs the same as a straight one.
 *
 * Drawing (every preset since P7-182; Low draws the shafts without motes): one effect in the main post pass (no draw call, no
 * target), after the AO and SSR composites and before the bloom reads anything. Per pixel it rebuilds the view ray from the
 * scene depth, cuts the ray analytically through each volume on screen (`count` at most `VOLUME_MAX_ACTIVE`, each with a
 * screen rectangle to skip pixels it cannot touch), clips the chord at the scene depth (a shaft stops at the floor or a
 * wall, the soft depth fade), and adds colour x chord x the mean density of three points on it. No ray march. The density
 * falls off softly toward the shape's sides and ends (no hard cone edge), fades near the camera and inside the see-through
 * dither's cone (the rat stays clear), drifts with a slow value noise, and the sum per pixel is capped (rubric 11).
 *
 * Dust motes: one `Points` draw per region (`motesFor`: Low 0, Medium 48, High 120), each mote belonging to one volume
 * and shown only where that volume's haze is (the haze's own cross profile and a fall with the distance from the source, in
 * the vertex shader), drifting slowly. P4-049: soft round sprites of varied size and low brightness, fewer of them, and a
 * soft depth fade on the AO's half depth (last frame's): a mote close in front of a wall or a floor fades out, so no speck
 * ever sits on an unlit surface like a white pixel painted on it. Additive, never mirrored, under the bloom threshold.
 */

export type VolumeShape = 'cone' | 'box';

export interface LightVolume {
  id: string;
  shape: VolumeShape;
  /** The source: a cone's apex (lens) or the centre of a box's aperture (world m, or local to the object it rides on). */
  from: Vec3Tuple;
  /** Direction the light travels (normalised here). */
  dir: Vec3Tuple;
  /** Length along `dir` (m). */
  length: number;
  /** Cone: radius at the source and at the far end (m). */
  radius?: readonly [number, number];
  /** Cone: the second cross axis's radius over the first (a flat fan under a door or a fridge: 0.3). Default 1. */
  aspect?: number;
  /** Box: half sizes of the aperture along `side` and `up` (m). */
  half?: readonly [number, number];
  /** Box: the aperture's first axis (a window: along the wall). Cone: the first cross axis. Default horizontal. */
  side?: Vec3Tuple;
  /** Box: the aperture's second axis (a window: vertical; a roof pane: up the slope). Default `dir` x `side`. */
  up?: Vec3Tuple;
  /** Linear sRGB hex of the light. */
  color: number;
  /**
   * Added display light per metre of full density (divided by the exposure, so it reads the same in every region). Capped
   * at `VOLUME_STRENGTH_MAX`. A narrow shaft (0.5 m) takes about 0.25, a 4 m lamp cone about 0.05.
   */
  strength: number;
  /** Value noise in world space: `scale` (1/m), the scroll (m/s, slow), and how much it varies the density (0..1). */
  noise?: { scale: number; scroll: Vec3Tuple; amount: number };
  /** Fade in from the source and out at the far end, as fractions of the length. Default 0.12 and 0.3. */
  fade?: readonly [number, number];
  /** Share of the region's motes (0: none). Default 1. */
  motes?: number;
  /** The part of the length (fractions) where motes float, default the whole. A tall lamp cone keeps them near the floor. */
  moteBand?: readonly [number, number];
  /** Mote brightness over the haze's colour (default 1). */
  moteGain?: number;
  /** The volume follows this light's intensity over `lightBase` (time of day, a fading lamp). */
  light?: THREE.Light;
  lightBase?: number;
}

/** Motes drawn per region on each preset (TECH: none on Low, 48 Medium, 120 High; P4-049 cut them from 120 and 300). */
export const MOTES_PER_PRESET: Readonly<Record<QualityLevel, number>> = Object.freeze({ low: 0, medium: 48, high: 120 });
/** Volumes the effect draws at once (the nearest on screen). */
export const VOLUME_MAX_ACTIVE = 8;
/** Volumes a region may author (the motes' uniform arrays). */
export const VOLUME_MAX_REGION = 12;
/** The strongest a volume may be (display light per metre of full density). */
export const VOLUME_STRENGTH_MAX = 1.0;
/** The most a pixel can gain from all volumes together (display units before the tone map; rubric 11). */
export const VOLUME_PIXEL_CAP = 0.14;
/** Mote size in the world (m): a speck of dust drawn at a size that reads from rat height (each mote 0.6 to 1.5 of it). */
export const MOTE_SIZE = 0.0075;
/** Motes fade out between these camera distances (m): dust is seen close. */
export const MOTE_FAR: readonly [number, number] = [2.6, 4.2];
/** P4-049: a mote fades out between these gaps (m) to the surface behind it (the soft depth fade). */
export const MOTE_DEPTH_FADE: readonly [number, number] = [0.03, 0.22];

export function motesFor(q: QualityPreset | QualityLevel): number {
  const level = typeof q === 'string' ? q : q.level;
  return MOTES_PER_PRESET[level];
}

/** Problems with a volume's data (empty when it is fine); the region contract test runs it on every Chapter 1 region. */
export function validateVolume(v: LightVolume): string[] {
  const out: string[] = [];
  const finite = (a: readonly number[]): boolean => a.every((n) => Number.isFinite(n));
  if (!v.id) out.push('no id');
  if (!finite(v.from) || !finite(v.dir)) out.push('from or dir not finite');
  if (Math.hypot(...v.dir) < 1e-6) out.push('zero dir');
  if (!(v.length > 0.05 && v.length < 30)) out.push(`length ${v.length}`);
  if (!(v.strength > 0 && v.strength <= VOLUME_STRENGTH_MAX)) out.push(`strength ${v.strength} (0..${VOLUME_STRENGTH_MAX})`);
  if (v.shape === 'cone') {
    const r = v.radius;
    if (!r || !(r[0] >= 0 && r[1] > 0.01 && r[1] >= r[0])) out.push('cone radius');
    if (v.aspect !== undefined && !(v.aspect > 0.05 && v.aspect <= 4)) out.push('aspect');
  } else if (v.shape === 'box') {
    const h = v.half;
    if (!h || !(h[0] > 0.005 && h[1] > 0.005)) out.push('box half');
  } else out.push(`shape ${String(v.shape)}`);
  const f = v.fade ?? [0.12, 0.3];
  if (!(f[0] > 0 && f[1] > 0 && f[0] + f[1] <= 1)) out.push('fade');
  const b = v.moteBand ?? [0, 1];
  if (!(b[0] >= 0 && b[1] <= 1 && b[1] > b[0])) out.push('moteBand');
  if (v.noise && !(v.noise.scale > 0 && v.noise.amount >= 0 && v.noise.amount <= 1)) out.push('noise');
  return out;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _m3 = new THREE.Matrix3();

/** The volume's local to world matrix (canonical shape to the authored one). */
export function volumeBasis(v: LightVolume, out = new THREE.Matrix4()): THREE.Matrix4 {
  const dir = _d.set(...v.dir).normalize();
  // The first cross axis: `side` made square to dir (default horizontal), the second: dir x side (or `up` for a box).
  const side = _a.set(...(v.side ?? [0, 0, 0]));
  if (side.lengthSq() < 1e-8) {
    side.set(0, 1, 0).cross(dir);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  }
  if (v.shape === 'cone') side.addScaledVector(dir, -side.dot(dir));
  side.normalize();
  const up = _b.set(...(v.up ?? [0, 0, 0]));
  if (v.shape === 'cone' || up.lengthSq() < 1e-8) up.crossVectors(dir, side).normalize();
  else up.normalize();
  let sx: number;
  let sz: number;
  if (v.shape === 'cone') {
    const r1 = v.radius?.[1] ?? 0.5;
    sx = r1;
    sz = r1 * (v.aspect ?? 1);
  } else {
    sx = v.half?.[0] ?? 0.25;
    sz = v.half?.[1] ?? 0.25;
  }
  const len = v.length;
  out.set(
    side.x * sx, dir.x * len, up.x * sz, v.from[0],
    side.y * sx, dir.y * len, up.y * sz, v.from[1],
    side.z * sx, dir.z * len, up.z * sz, v.from[2],
    0, 0, 0, 1,
  );
  return out;
}

/** A cone's radius at its source as a fraction of the far radius (the canonical `k0`); 1 for a box. */
export function coneK0(v: LightVolume): number {
  if (v.shape !== 'cone') return 1;
  const r = v.radius ?? [0, 0.5];
  return Math.min(1, Math.max(0, r[0] / Math.max(1e-4, r[1])));
}

/**
 * Where a ray (world origin, unit direction) crosses a volume: [t0, t1] in metres along it, or null. The same cut the
 * effect makes per pixel (kept in TS for the tests). `inv` is the inverse of `volumeBasis`.
 */
export function chordThrough(v: LightVolume, inv: THREE.Matrix4, origin: THREE.Vector3, dir: THREE.Vector3, out: [number, number] = [0, 0]): [number, number] | null {
  // P7-346: no closures or tuples per call (rayAddsFor runs this for every grid ray and volume each frame); `out` is filled.
  const o = _a.copy(origin).applyMatrix4(inv);
  // The linear part only, not normalised: t stays in world metres along `dir`.
  const d = _b.copy(dir).applyMatrix3(_m3.setFromMatrix4(inv));
  slab(o.y, d.y, 0, 1);
  let lo = _slab[0]!;
  let hi = _slab[1]!;
  if (v.shape === 'box') {
    slab(o.x, d.x, -1, 1);
    lo = Math.max(lo, _slab[0]!);
    hi = Math.min(hi, _slab[1]!);
    slab(o.z, d.z, -1, 1);
    lo = Math.max(lo, _slab[0]!);
    hi = Math.min(hi, _slab[1]!);
    if (!(hi > lo)) return null;
    out[0] = lo;
    out[1] = hi;
    return out;
  }
  const k0 = coneK0(v);
  const b = 1 - k0;
  const ry0 = k0 + b * o.y;
  const A = d.x * d.x + d.z * d.z - b * b * d.y * d.y;
  const B = 2 * (o.x * d.x + o.z * d.z - b * ry0 * d.y);
  const C = o.x * o.x + o.z * o.z - ry0 * ry0;
  if (Math.abs(A) < 1e-9) {
    if (Math.abs(B) < 1e-12) {
      if (C > 0) return null;
    } else {
      const r = -C / B;
      if (B > 0) hi = Math.min(hi, r);
      else lo = Math.max(lo, r);
    }
  } else {
    const disc = B * B - 4 * A * C;
    if (disc < 0) {
      if (A > 0) return null;
    } else {
      const s = Math.sqrt(disc);
      const r1 = (-B - s) / (2 * A);
      const r2 = (-B + s) / (2 * A);
      const ra = Math.min(r1, r2);
      const rb = Math.max(r1, r2);
      if (A > 0) {
        lo = Math.max(lo, ra);
        hi = Math.min(hi, rb);
      } else if (Math.min(hi, ra) - lo >= hi - Math.max(lo, rb)) hi = Math.min(hi, ra);
      else lo = Math.max(lo, rb);
    }
  }
  if (!(hi > lo)) return null;
  out[0] = lo;
  out[1] = hi;
  return out;
}

/** The slab's [lo, hi] span of t (a typed array: a module `let` holding a double allocates on every write). */
const _slab = new Float64Array(2);
/** The [lo, hi] span of t where oc + t * dc lies in [lo, hi], into _slab. */
function slab(oc: number, dc: number, lo: number, hi: number): void {
  if (Math.abs(dc) < 1e-9) {
    const inside = oc >= lo && oc <= hi;
    _slab[0] = inside ? -Infinity : Infinity;
    _slab[1] = inside ? Infinity : -Infinity;
    return;
  }
  const a = (lo - oc) / dc;
  const b = (hi - oc) / dc;
  _slab[0] = a < b ? a : b;
  _slab[1] = a < b ? b : a;
}

/** The soft density of a volume at a local point (0..1): sides, ends and the fall along the length. */
export function densityAt(v: LightVolume, local: THREE.Vector3): number {
  const [fi, fo] = v.fade ?? [0.12, 0.3];
  const y = local.y;
  if (y <= 0 || y >= 1) return 0;
  const ss = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const axial = ss(0, fi, y) * (1 - ss(1 - fo, 1, y)) * (1 - 0.45 * y);
  let q: number;
  if (v.shape === 'cone') {
    const k0 = coneK0(v);
    const r = k0 + (1 - k0) * y;
    const rho = Math.hypot(local.x, local.z) / Math.max(1e-3, r);
    q = Math.max(0, 1 - rho * rho) ** 2;
  } else q = Math.max(0, 1 - local.x * local.x) * Math.max(0, 1 - local.z * local.z);
  return Math.max(0, axial * q * q);
}

/** Small integer hash to 0..1 (no Math.random in game code: random.test.ts). */
export function hash01(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Mote slots: the motes are shared by the (at most) three volumes nearest the camera, half, a third and a sixth of them. */
export const MOTE_SLOTS = 3;
const SLOT_OF = [0, 0, 0, 1, 1, 2] as const;

export interface MoteSeed {
  /** Which of the nearest volumes it floats in (0 nearest, `MOTE_SLOTS` of them). */
  slot: number;
  /** Canonical position: x and z across the shape (a fraction of a cone's radius there), u along the volume's mote band. */
  local: Vec3Tuple;
  seed: number;
}

/**
 * `cap` motes, interleaved over the slots (`SLOT_OF`), so any first n of them (the Medium count of a High set) share the
 * slots the same way. The positions are canonical (each frame maps a slot to a volume and its band), from a hash.
 */
export function allocateMotes(cap: number): MoteSeed[] {
  const out: MoteSeed[] = [];
  for (let i = 0; i < cap; i++) {
    const h = (j: number): number => hash01(i * 131 + j * 17 + 1);
    const ang = h(1) * Math.PI * 2;
    // P4-049: gathered toward the beam's core (where the haze is), none in its faint fringe.
    const rr = h(2) ** 0.7 * 0.62;
    out.push({ slot: SLOT_OF[i % SLOT_OF.length] as number, local: [Math.cos(ang) * rr, h(0), Math.sin(ang) * rr], seed: h(3) });
  }
  return out;
}

/** How many of `count` motes each slot holds. */
export function motesPerSlot(count: number): number[] {
  const per = new Array<number>(MOTE_SLOTS).fill(0);
  for (let i = 0; i < count; i++) per[SLOT_OF[i % SLOT_OF.length] as number]! += 1;
  return per;
}

// ---- The effect -------------------------------------------------------------------------------------------------------

const DENSITY_GLSL = /* glsl */ `
  float lvSs(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  // shape: x 0 box, 1 cone; y the cone's k0; z fade in; w fade out.
  float lvDensity(vec4 shape, vec3 p) {
    if (p.y <= 0.0 || p.y >= 1.0) return 0.0;
    float axial = lvSs(0.0, shape.z, p.y) * (1.0 - lvSs(1.0 - shape.w, 1.0, p.y)) * (1.0 - 0.45 * p.y);
    // Across the light: (1 - rho^2)^4, zero at the surface and falling fast enough that the gamma of the display does not
    // lift its tail into a visible outline (a linear or smoothstep edge read as a hard cone against a dark street).
    float q;
    if (shape.x > 0.5) {
      float r = shape.y + (1.0 - shape.y) * p.y;
      float rho = length(p.xz) / max(r, 1e-3);
      q = max(0.0, 1.0 - rho * rho);
      q = q * q;
    } else {
      float qx = max(0.0, 1.0 - p.x * p.x);
      float qz = max(0.0, 1.0 - p.z * p.z);
      q = qx * qz;
    }
    return max(axial * q * q, 0.0);
  }
`;

const EFFECT_GLSL = /* glsl */ `
  #define LV_MAX ${VOLUME_MAX_ACTIVE}
  uniform highp sampler2D tDepth;
  uniform mat4 projInv;
  uniform mat4 viewInv;
  uniform int count;
  uniform mat4 vInv[LV_MAX];
  uniform vec4 vShape[LV_MAX];
  uniform vec4 vColor[LV_MAX];
  uniform vec4 vNoise[LV_MAX];
  uniform vec4 vScroll[LV_MAX];
  uniform vec4 vRect[LV_MAX];
  uniform float time;
  uniform float fogDensity;
  uniform vec4 occA;
  uniform vec4 occB;
  uniform float cap;
  ${DENSITY_GLSL}
  float lvHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float lvNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(lvHash(i), lvHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(lvHash(i + vec3(0.0, 1.0, 0.0)), lvHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
      mix(mix(lvHash(i + vec3(0.0, 0.0, 1.0)), lvHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(lvHash(i + vec3(0.0, 1.0, 1.0)), lvHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
      f.z);
  }
  // The ray's span through volume i (local origin o, local direction d with t in world metres).
  bool lvSpan(vec4 shape, vec3 o, vec3 d, out float lo, out float hi) {
    vec3 dd = d + vec3(lessThan(abs(d), vec3(1e-7))) * 1e-7;
    vec3 inv = 1.0 / dd;
    vec3 ta = (vec3(-1.0, 0.0, -1.0) - o) * inv;
    vec3 tb = (vec3(1.0, 1.0, 1.0) - o) * inv;
    vec3 tmin = min(ta, tb);
    vec3 tmax = max(ta, tb);
    lo = tmin.y;
    hi = tmax.y;
    if (shape.x < 0.5) {
      lo = max(lo, max(tmin.x, tmin.z));
      hi = min(hi, min(tmax.x, tmax.z));
      return hi > lo;
    }
    float k0 = shape.y;
    float b = 1.0 - k0;
    float ry0 = k0 + b * o.y;
    float A = d.x * d.x + d.z * d.z - b * b * d.y * d.y;
    float B = 2.0 * (o.x * d.x + o.z * d.z - b * ry0 * d.y);
    float C = o.x * o.x + o.z * o.z - ry0 * ry0;
    if (abs(A) < 1e-7) {
      if (abs(B) < 1e-9) { if (C > 0.0) return false; }
      else if (B > 0.0) hi = min(hi, -C / B);
      else lo = max(lo, -C / B);
    } else {
      float disc = B * B - 4.0 * A * C;
      if (disc < 0.0) {
        if (A > 0.0) return false;
      } else {
        float s = sqrt(disc);
        float r1 = (-B - s) / (2.0 * A);
        float r2 = (-B + s) / (2.0 * A);
        float ra = min(r1, r2);
        float rb = max(r1, r2);
        if (A > 0.0) { lo = max(lo, ra); hi = min(hi, rb); }
        else if (min(hi, ra) - lo >= hi - max(lo, rb)) hi = min(hi, ra);
        else lo = max(lo, rb);
      }
    }
    return hi > lo;
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    outputColor = inputColor;
    if (count <= 0) return;
    float dz = texture2D(tDepth, uv).r;
    vec4 vp = projInv * vec4(uv * 2.0 - 1.0, dz * 2.0 - 1.0, 1.0);
    vp /= vp.w;
    vec3 cam = viewInv[3].xyz;
    vec3 wp = (viewInv * vec4(vp.xyz, 1.0)).xyz;
    vec3 rd = wp - cam;
    float sceneT = length(rd);
    rd /= max(sceneT, 1e-5);
    if (dz >= 1.0) sceneT = 1e4;
    vec3 seg = occB.xyz - occA.xyz;
    float segL2 = max(dot(seg, seg), 1e-6);
    vec3 acc = vec3(0.0);
    for (int i = 0; i < LV_MAX; i++) {
      if (i >= count) break;
      vec4 r = vRect[i];
      if (uv.x < r.x || uv.y < r.y || uv.x > r.z || uv.y > r.w) continue;
      mat4 m = vInv[i];
      vec3 o = (m * vec4(cam, 1.0)).xyz;
      vec3 d = mat3(m) * rd;
      vec4 shape = vShape[i];
      float t0;
      float t1;
      if (!lvSpan(shape, o, d, t0, t1)) continue;
      t0 = max(t0, 0.0);
      t1 = min(t1, sceneT);
      float chord = t1 - t0;
      if (chord <= 0.0) continue;
      vec4 nz = vNoise[i];
      // The drifting noise once per volume and pixel, at the chord's middle (a third of the cost of one per point).
      float n = lvNoise((cam + rd * (t0 + 0.5 * chord)) * nz.x + vScroll[i].xyz * time);
      float sum = 0.0;
      for (int k = 0; k < 3; k++) {
        float t = t0 + chord * (float(k) + 0.5) / 3.0;
        vec3 p = o + d * t;
        float dens = lvDensity(shape, p);
        if (dens <= 0.0) continue;
        vec3 w = cam + rd * t;
        // Near the lens the shaft thins out (a camera inside a shaft is not fogged over), fog takes far ones.
        dens *= lvSs(0.06, 0.5, t) * exp(-fogDensity * fogDensity * t * t);
        // The see-through dither's cone from the camera to the rat: thinned like the occluders it cuts.
        float s = clamp(dot(w - occA.xyz, seg) / segL2, 0.0, 1.0);
        float rad = occA.w * mix(0.55, 1.0, s);
        float dist = length(w - occA.xyz - seg * s);
        dens *= 1.0 - occB.w * (1.0 - lvSs(0.6 * rad, rad, dist));
        sum += dens;
      }
      acc += vColor[i].rgb * (sum / 3.0) * chord * max(0.0, 1.0 - nz.y + nz.y * 2.0 * n);
    }
    outputColor = vec4(inputColor.rgb + min(acc, vec3(cap)), inputColor.a);
  }
`;

/** The volumes' composite in the main post effect. With `count` 0 it reads no texture and leaves the image unchanged. */
export class VolumeEffect extends Effect {
  readonly vInv: THREE.Matrix4[];
  readonly vShape: THREE.Vector4[];
  readonly vColor: THREE.Vector4[];
  readonly vNoise: THREE.Vector4[];
  readonly vScroll: THREE.Vector4[];
  readonly vRect: THREE.Vector4[];

  constructor(depth: THREE.Texture | null) {
    const n = VOLUME_MAX_ACTIVE;
    const mats = Array.from({ length: n }, () => new THREE.Matrix4());
    const v4 = (): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());
    const shape = v4();
    const color = v4();
    const noise = v4();
    const scroll = v4();
    const rect = v4();
    super('VolumeEffect', EFFECT_GLSL, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['tDepth', new THREE.Uniform(depth)],
        ['projInv', new THREE.Uniform(new THREE.Matrix4())],
        ['viewInv', new THREE.Uniform(new THREE.Matrix4())],
        ['count', new THREE.Uniform(0)],
        ['vInv', new THREE.Uniform(mats)],
        ['vShape', new THREE.Uniform(shape)],
        ['vColor', new THREE.Uniform(color)],
        ['vNoise', new THREE.Uniform(noise)],
        ['vScroll', new THREE.Uniform(scroll)],
        ['vRect', new THREE.Uniform(rect)],
        ['time', new THREE.Uniform(0)],
        ['fogDensity', new THREE.Uniform(0)],
        ['occA', new THREE.Uniform(new THREE.Vector4())],
        ['occB', new THREE.Uniform(new THREE.Vector4())],
        ['cap', new THREE.Uniform(VOLUME_PIXEL_CAP)],
      ]),
    });
    this.vInv = mats;
    this.vShape = shape;
    this.vColor = color;
    this.vNoise = noise;
    this.vScroll = scroll;
    this.vRect = rect;
  }

  set(name: string, value: unknown): void {
    const u = this.uniforms.get(name);
    if (u) u.value = value;
  }

  get count(): number {
    return this.uniforms.get('count')?.value as number;
  }

  /** pmndrs `Effect.dispose` disposes every texture held in its uniforms: the depth belongs to the composer. */
  override dispose(): void {
    this.set('tDepth', null);
    super.dispose();
  }
}

// ---- Motes ------------------------------------------------------------------------------------------------------------

const MOTE_VERT = /* glsl */ `
  #define LV_SLOTS ${MOTE_SLOTS}
  attribute vec4 aInfo;
  uniform mat4 mMat[LV_SLOTS];
  uniform vec4 mShape[LV_SLOTS];
  uniform vec4 mColor[LV_SLOTS];
  uniform vec4 mBand[LV_SLOTS];
  uniform float time;
  uniform float pxScale;
  uniform float fogDensity;
  uniform float twinkle;
  uniform vec2 far;
  // P4-049 soft depth fade: the AO's half resolution depth of last frame (x: 1 when it is there, y near, z far).
  uniform highp sampler2D tDepth;
  uniform vec3 depthInfo;
  uniform vec2 depthFade;
  varying vec3 vCol;
  float lvSs(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  void main() {
    int si = int(aInfo.x + 0.5);
    vec4 band = mBand[si];
    vec4 col = mColor[si];
    vec4 shape = mShape[si];
    float seed = aInfo.y;
    float seed2 = fract(seed * 7.31 + 0.17);
    // Along the band: a slow settle down the shaft, wrapped (the band's ends fade, so the wrap never pops).
    float yb = fract(position.y + time * band.z + seed);
    float ly = band.x + yb * (band.y - band.x);
    float r = shape.x > 0.5 ? shape.y + (1.0 - shape.y) * ly : 1.0;
    // A slow wander across the beam too (each mote its own lazy circle), so the dust drifts instead of holding still.
    vec2 wander = vec2(sin(time * 0.13 + seed * 6.3), cos(time * 0.11 + seed * 9.7)) * 0.08;
    vec2 xz = position.xz + wander;
    vec3 lp = vec3(xz.x * r, ly, xz.y * r);
    vec4 w = mMat[si] * vec4(lp, 1.0);
    w.xyz += vec3(sin(time * 0.21 + seed * 6.3), sin(time * 0.17 + seed * 11.1), sin(time * 0.19 + seed * 3.7)) * 0.02;
    vec4 mv = modelViewMatrix * vec4(w.xyz, 1.0);
    float dist = -mv.z;
    // The mask follows the haze: its own cross profile (a box's ((1-x2)(1-z2))2, a cone's (1-rho2)4, as lvDensity), cut
    // where the glow is faint (a speck never shows in the beam's dark fringe), the beam's ends, and a fall with the distance
    // from the source (the light thins along the beam).
    float q = shape.x > 0.5 ? pow(max(0.0, 1.0 - dot(xz, xz)), 4.0) : pow(max(0.0, 1.0 - xz.x * xz.x) * max(0.0, 1.0 - xz.y * xz.y), 2.0);
    float mask = lvSs(0.04, 0.3, q) * lvSs(0.0, shape.z, ly) * (1.0 - lvSs(1.0 - shape.w, 1.0, ly)) * (1.0 - 0.6 * ly) * col.a;
    mask *= lvSs(0.0, 0.15, yb) * (1.0 - lvSs(0.85, 1.0, yb));
    mask *= lvSs(0.15, 0.4, dist) * (1.0 - lvSs(far.x, far.y, dist)) * exp(-fogDensity * fogDensity * dist * dist);
    mask *= 1.0 - twinkle + twinkle * (0.6 + 0.4 * sin(time * (0.7 + seed * 0.9) + seed * 40.0));
    // Varied brightness: most specks are faint, a few catch the light.
    mask *= 0.45 + 0.55 * seed2;
    vec4 clip = projectionMatrix * mv;
    // Soft depth fade: a speck right in front of a wall or the floor fades out (it would read as a pixel stuck on it).
    if (depthInfo.x > 0.5 && clip.w > 1e-3) {
      vec2 uv = clamp(clip.xy / clip.w * 0.5 + 0.5, 0.0, 1.0);
      float d = clamp(texture2D(tDepth, uv).r, 0.0, 1.0);
      float n = depthInfo.y;
      float f = depthInfo.z;
      float sceneDist = d >= 1.0 ? 1e4 : (n * f) / max(1e-6, f - d * (f - n));
      mask *= lvSs(depthFade.x, depthFade.y, sceneDist - dist);
    }
    float size = 0.6 + 0.9 * fract(seed * 3.17 + 0.41);
    float px = ${MOTE_SIZE} * size * pxScale / max(dist, 1e-3);
    // Drawn at 3 px or more as a soft round sprite; one smaller than that is dimmed by its true area instead (no hard pixel).
    float drawn = clamp(px, 3.0, 10.0);
    mask *= min(1.0, (px * px) / (drawn * drawn) * 1.6);
    vCol = col.rgb * mask;
    bool on = mask > 0.002 && band.w > 0.5;
    gl_PointSize = on ? drawn : 0.0;
    gl_Position = on ? clip : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const MOTE_FRAG = /* glsl */ `
  varying vec3 vCol;
  void main() {
    // A soft round speck: bright only at its very centre, no edge.
    vec2 c = gl_PointCoord - 0.5;
    float r2 = dot(c, c) * 4.0;
    float a = max(0.0, 1.0 - r2);
    a = a * a * a;
    gl_FragColor = vec4(vCol * a, 1.0);
  }
`;

/** A volume resolved for drawing: the data, its matrices and its eased level. */
export interface ResolvedVolume {
  spec: LightVolume;
  basis: THREE.Matrix4;
  inv: THREE.Matrix4;
  /** Optional object the volume rides on (a bike's headlight): its world matrix times `basis`. */
  attach: THREE.Object3D | null;
  /** Extra level source (a moving bike), 0..1. */
  levelFn: (() => number) | null;
  level: number;
  /** World matrices for this frame (attached ones change). */
  world: THREE.Matrix4;
  worldInv: THREE.Matrix4;
  color: THREE.Color;
  k0: number;
  /** Index in its set's mote arrays, or -1 (dynamic volumes have no motes). */
  slot: number;
  /** False until its first frame (a load or a cut starts at the level, never fades in). */
  started: boolean;
}

function resolve(spec: LightVolume, attach: THREE.Object3D | null = null, levelFn: (() => number) | null = null, slot = -1): ResolvedVolume {
  const basis = volumeBasis(spec);
  return {
    spec,
    basis,
    inv: basis.clone().invert(),
    attach,
    levelFn,
    level: 0,
    world: basis.clone(),
    worldInv: basis.clone().invert(),
    color: new THREE.Color(spec.color),
    k0: coneK0(spec),
    slot,
    started: false,
  };
}

/** Live volume sets (one per built region) and dynamic volumes riding on objects. */
const liveSets = new Set<VolumeSet>();
const dynamic = new Set<ResolvedVolume>();

/** The volumes of one region: their data and the motes' one `Points` draw under the region root. */
export class VolumeSet {
  readonly volumes: ResolvedVolume[];
  readonly points: THREE.Points | null;
  readonly moteCap: number;
  private readonly uniforms: Record<string, THREE.IUniform> | null;
  readonly root: THREE.Object3D;

  constructor(root: THREE.Object3D, specs: readonly LightVolume[], moteCap: number) {
    this.root = root;
    const list = specs.slice(0, VOLUME_MAX_REGION);
    this.volumes = list.map((s, i) => resolve(s, null, null, i));
    const withMotes = list.some((v) => (v.motes ?? 1) > 0);
    const seeds = withMotes ? allocateMotes(moteCap) : [];
    this.moteCap = seeds.length;
    if (seeds.length === 0) {
      this.points = null;
      this.uniforms = null;
      liveSets.add(this);
      return;
    }
    const pos = new Float32Array(seeds.length * 3);
    const info = new Float32Array(seeds.length * 4);
    seeds.forEach((m, i) => {
      pos.set(m.local, i * 3);
      info.set([m.slot, m.seed, 0, 0], i * 4);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const R = MOTE_SLOTS;
    this.uniforms = {
      mMat: { value: Array.from({ length: R }, () => new THREE.Matrix4()) },
      mShape: { value: Array.from({ length: R }, () => new THREE.Vector4()) },
      mColor: { value: Array.from({ length: R }, () => new THREE.Vector4()) },
      // x, y: the band (fractions of the length); z: the settle speed in band fractions a second; w: 1 when the slot is used.
      mBand: { value: Array.from({ length: R }, () => new THREE.Vector4()) },
      time: { value: 0 },
      pxScale: { value: 600 },
      fogDensity: { value: 0 },
      twinkle: { value: 0.35 },
      far: { value: new THREE.Vector2(MOTE_FAR[0], MOTE_FAR[1]) },
      tDepth: { value: null },
      depthInfo: { value: new THREE.Vector3(0, 0.01, 100) },
      depthFade: { value: new THREE.Vector2(MOTE_DEPTH_FADE[0], MOTE_DEPTH_FADE[1]) },
    };
    const mat = new THREE.ShaderMaterial({
      name: 'VolumeMotes',
      uniforms: this.uniforms,
      vertexShader: MOTE_VERT,
      fragmentShader: MOTE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      fog: false,
    });
    mat.userData['noOccluderDither'] = true;
    this.points = new THREE.Points(geo, mat);
    this.points.name = 'volume_motes';
    this.points.frustumCulled = false;
    this.points.renderOrder = 11;
    this.points.userData['reflectCard'] = false;
    root.add(this.points);
    liveSets.add(this);
  }

  /** The volumes the motes float in this frame (nearest the camera first), by index. */
  readonly moteVolumes: number[] = [];

  /**
   * Per frame: the motes' uniforms and how many draw. The motes float in the (at most `MOTE_SLOTS`) lit volumes nearest the
   * camera, so the region's whole count is where a player can see it (a lamp 20 m away gets none).
   */
  updateMotes(drawn: number, cam: THREE.Vector3, time: number, pxScale: number, fogDensity: number, exposure: number, calm: boolean, depth: MoteDepth | null = null): void {
    const p = this.points;
    const u = this.uniforms;
    this.moteVolumes.length = 0;
    if (!p || !u) return;
    const n = Math.min(drawn, this.moteCap);
    const near: Array<{ i: number; d: number }> = [];
    this.volumes.forEach((v, i) => {
      if ((v.spec.motes ?? 1) <= 0 || v.level < 0.003) return;
      const [b0, b1] = v.spec.moteBand ?? [0, 1];
      _ctr.set(0, (b0 + b1) / 2, 0).applyMatrix4(v.basis);
      near.push({ i, d: _ctr.distanceTo(cam) });
    });
    near.sort((a, b) => a.d - b.d);
    p.visible = n > 0 && near.length > 0;
    if (!p.visible) return;
    p.geometry.setDrawRange(0, n);
    u['time']!.value = time;
    u['pxScale']!.value = pxScale;
    u['fogDensity']!.value = fogDensity;
    u['twinkle']!.value = calm ? 0 : 0.3;
    // P4-049: the soft depth fade reads the AO's half depth (last frame's); without it (the AO off) the fade is skipped.
    u['tDepth']!.value = depth?.texture ?? null;
    (u['depthInfo']!.value as THREE.Vector3).set(depth?.texture ? 1 : 0, depth?.near ?? 0.01, depth?.far ?? 100);
    const mats = u['mMat']!.value as THREE.Matrix4[];
    const shapes = u['mShape']!.value as THREE.Vector4[];
    const cols = u['mColor']!.value as THREE.Vector4[];
    const bands = u['mBand']!.value as THREE.Vector4[];
    const ex = 1 / Math.max(0.05, exposure);
    const used = Math.min(MOTE_SLOTS, near.length);
    for (let k = 0; k < used; k++) this.moteVolumes.push((near[k] as { i: number }).i);
    for (let slot = 0; slot < MOTE_SLOTS; slot++) {
      // With fewer lit volumes than slots, the spare slots fill the nearest ones again (every mote is used).
      const v = this.volumes[this.moteVolumes[slot % used] as number] as ResolvedVolume;
      mats[slot]!.copy(v.basis);
      shapeVec(v, shapes[slot]!);
      const gain = (v.spec.moteGain ?? 1) * MOTE_GAIN * volumeTune.moteGain * ex;
      // A speck catches the light a touch paler than the haze it floats in (P4-049: never white).
      cols[slot]!.set((v.color.r * 0.9 + 0.1) * gain, (v.color.g * 0.9 + 0.1) * gain, (v.color.b * 0.9 + 0.1) * gain, v.level);
      const [b0, b1] = v.spec.moteBand ?? [0, 1];
      bands[slot]!.set(b0, b1, 0.02 / Math.max(0.1, v.spec.length * (b1 - b0)), 1);
    }
  }

  dispose(): void {
    liveSets.delete(this);
    if (this.points) {
      this.points.removeFromParent();
      this.points.geometry.dispose();
      (this.points.material as THREE.Material).dispose();
    }
  }
}

/** Mote brightness over the haze colour (display units, before the exposure). P4-049: 5 read as hard white pixels. */
export const MOTE_GAIN = 3.2;

/** P4-049: the depth the motes fade against (the AO's half resolution depth of last frame) and the camera's clip planes. */
export interface MoteDepth {
  texture: THREE.Texture | null;
  near: number;
  far: number;
}

/** Debug tuning (`region('volumes', {tune})`): factors on every volume's strength and the motes' gain, for look iteration. */
export const volumeTune = { strength: 1, moteGain: 1 };

function shapeVec(v: ResolvedVolume | undefined, out: THREE.Vector4): THREE.Vector4 {
  if (!v) return out.set(0, 1, 0.12, 0.3);
  const [fi, fo] = v.spec.fade ?? [0.12, 0.3];
  return out.set(v.spec.shape === 'cone' ? 1 : 0, v.k0, Math.max(0.01, fi), Math.max(0.01, fo));
}

const bySetRoot = new WeakMap<THREE.Object3D, VolumeSet>();

/** The volume set built for a region root, or null. */
export function volumesOf(root: THREE.Object3D): VolumeSet | null {
  return bySetRoot.get(root) ?? null;
}

/**
 * A volume riding on a moving object (a bicycle's headlight): `spec` in the object's local frame, `level` 0..1 each frame
 * (the bike moving and its light on). No motes. Returns the remover.
 */
export function attachVolume(object: THREE.Object3D, spec: LightVolume, level: () => number): () => void {
  const r = resolve(spec, object, level);
  dynamic.add(r);
  return () => {
    dynamic.delete(r);
  };
}

function inScene(o: THREE.Object3D, scene: THREE.Scene): boolean {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (!p.visible) return false;
    if (p === scene) return true;
    p = p.parent;
  }
  return false;
}

export interface VolumeFrame {
  dt: number;
  time: number;
  quality: QualityPreset;
  exposure: number;
  fogDensity: number;
  /** The no flashing setting (Accessibility "Lightning flashes" off): slow level changes, no twinkle. */
  calm: boolean;
  /** Debug pin: false holds everything off (the A/B), null lets the preset decide. */
  pin: boolean | null;
  /** The see-through dither's line (camera, rat) and how far it is faded in (0..1). */
  occ: { a: THREE.Vector3; b: THREE.Vector3; radius: number; on: number } | null;
  /** Drawing buffer height in px (mote size). */
  bufferHeight: number;
  /** P4-049: the depth texture for the motes' soft depth fade (null: no fade). */
  moteDepth?: THREE.Texture | null;
}

export interface VolumeStatus {
  name: string;
  shape: VolumeShape;
  level: number;
  active: boolean;
  motes: number;
  attached: boolean;
}

/** What the last frame drew (debug `region('volumes')`): `estimate` is the frame budget's guess, `scale` what it applied. */
export const volumeFrameInfo = { active: 0, candidates: 0, motesDrawn: 0, motesCap: 0, drawCalls: 0, names: [] as string[], on: false, estimate: 0, scale: 1 };

/**
 * The frame budget (rubric 11, the brief's 0.03 cap on a frame's mean): a camera standing inside a lamp's cone sees haze
 * across the whole frame, which no per pixel cap stops. Each frame a coarse grid of view rays (`grid`) is cut through the
 * active volumes on the CPU (the same chord and density as the effect, up to `maxT` m: no scene depth, so it errs high),
 * giving each ray's added light (display linear luminance). The frame's display rise is estimated as the mean of
 * (base + add)^(1/2.2) - base^(1/2.2) over the rays (a gamma curve on a dark `base`: a wash over the whole frame costs more
 * than a bright narrow shaft, as on screen); over `budget` every volume is scaled down until it fits, eased (`tau` s; a
 * camera jump snaps). Calibrated on the shot pairs (volumecheck.mjs --shots): the measured mean rise was 0.32 to 0.69 of
 * this estimate in every pose tried (narrow shafts, a camera inside a lamp cone, a window shaft, dawn), so 0.042 keeps a
 * frame under 0.03.
 */
export const VOLUME_FRAME = { grid: [12, 7] as const, maxT: 8, budget: 0.042, base: 0.003, tau: 0.3 };
const frameState = { scale: 1, cam: new THREE.Vector3(1e9, 1e9, 1e9) };
const _ro = new THREE.Vector3();
const _rd = new THREE.Vector3();
const _lp = new THREE.Vector3();
const rayAdds = new Float32Array(VOLUME_FRAME.grid[0] * VOLUME_FRAME.grid[1]);

/** The estimated display rise of a frame whose rays add `adds` (display linear) times `scale`. */
export function frameRise(adds: ArrayLike<number>, scale = 1, base = VOLUME_FRAME.base): number {
  const b = Math.pow(base, 1 / 2.2);
  let sum = 0;
  for (let i = 0; i < adds.length; i++) sum += Math.pow(base + scale * (adds[i] as number), 1 / 2.2) - b;
  return adds.length ? sum / adds.length : 0;
}

/** The largest scale (0..1) that keeps `frameRise` within `budget` (bisection: the rise grows with the scale). */
export function budgetScale(adds: ArrayLike<number>, budget = VOLUME_FRAME.budget): number {
  if (frameRise(adds, 1) <= budget) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (frameRise(adds, mid) > budget) hi = mid;
    else lo = mid;
  }
  return lo;
}

/** Each grid ray's added light from these volumes (display linear luminance, capped per pixel), into `out`. */
export function rayAddsFor(list: ReadonlyArray<{ spec: LightVolume; worldInv: THREE.Matrix4; gain: number }>, camera: THREE.PerspectiveCamera, fogDensity: number, cap: number, out: Float32Array = rayAdds): Float32Array {
  out.fill(0);
  if (list.length === 0) return out;
  const [gx, gy] = VOLUME_FRAME.grid;
  camera.getWorldPosition(_ro);
  const ss = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < gy; j++) {
    for (let i = 0; i < gx; i++) {
      _rd.set(((i + 0.5) / gx) * 2 - 1, ((j + 0.5) / gy) * 2 - 1, 0.5).unproject(camera).sub(_ro).normalize();
      let add = 0;
      for (const v of list) {
        const c = chordThrough(v.spec, v.worldInv, _ro, _rd, _chord);
        if (!c) continue;
        const t0 = Math.max(0, c[0]);
        const t1 = Math.min(VOLUME_FRAME.maxT, c[1]);
        if (t1 <= t0) continue;
        let sum = 0;
        for (let k = 0; k < 3; k++) {
          const t = t0 + ((t1 - t0) * (k + 0.5)) / 3;
          _lp.copy(_rd).multiplyScalar(t).add(_ro).applyMatrix4(v.worldInv);
          sum += densityAt(v.spec, _lp) * ss(0.06, 0.5, t) * Math.exp(-fogDensity * fogDensity * t * t);
        }
        add += (v.gain * sum * (t1 - t0)) / 3;
      }
      out[j * gx + i] = Math.min(add, cap);
    }
  }
  return out;
}

const _chord: [number, number] = [0, 0];
const corners: THREE.Vector3[] = Array.from({ length: 8 }, () => new THREE.Vector3());
const _vp = new THREE.Matrix4();
const _cam = new THREE.Vector3();
const _ctr = new THREE.Vector3();

/** Screen rect (uv min x, min y, max x, max y) of a volume, a full screen rect when a corner is behind the lens, null off screen. */
export function screenRect(world: THREE.Matrix4, viewProj: THREE.Matrix4, out: THREE.Vector4): THREE.Vector4 | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let i = 0;
  for (const x of [-1, 1]) {
    for (const y of [0, 1]) {
      for (const z of [-1, 1]) {
        const c = (corners[i++] as THREE.Vector3).set(x, y, z).applyMatrix4(world);
        const e = viewProj.elements;
        const cx = e[0]! * c.x + e[4]! * c.y + e[8]! * c.z + e[12]!;
        const cy = e[1]! * c.x + e[5]! * c.y + e[9]! * c.z + e[13]!;
        const cw = e[3]! * c.x + e[7]! * c.y + e[11]! * c.z + e[15]!;
        if (cw <= 0.02) return out.set(0, 0, 1, 1);
        const u = (cx / cw) * 0.5 + 0.5;
        const v = (cy / cw) * 0.5 + 0.5;
        minX = Math.min(minX, u);
        minY = Math.min(minY, v);
        maxX = Math.max(maxX, u);
        maxY = Math.max(maxY, v);
      }
    }
  }
  if (maxX < 0 || maxY < 0 || minX > 1 || minY > 1) return null;
  const pad = 0.004;
  return out.set(Math.max(0, minX - pad), Math.max(0, minY - pad), Math.min(1, maxX + pad), Math.min(1, maxY + pad));
}

const _rect = new THREE.Vector4();
const _moteDepth: MoteDepth = { texture: null, near: 0.01, far: 100 };

/**
 * Per frame (RenderSystem): levels, the volumes on screen into the effect (nearest first, at most `VOLUME_MAX_ACTIVE`) and
 * the motes of every set in the scene. `effect` null (`?ao=off` on Medium and High): nothing is drawn.
 */
export function updateVolumes(scene: THREE.Scene, camera: THREE.PerspectiveCamera, effect: VolumeEffect | null, f: VolumeFrame): void {
  const on = effect !== null && f.pin !== false;
  const motes = on ? motesFor(f.quality) : 0;
  // Level ease: 0.25 s, or 1.5 s with the no flashing setting (a flickering source never strobes a shaft).
  const k = 1 - Math.exp(-Math.max(0, f.dt) / (f.calm ? 1.5 : 0.25));
  camera.updateMatrixWorld();
  camera.getWorldPosition(_cam);
  const cand: ResolvedVolume[] = [];
  let motesDrawn = 0;
  let motesCap = 0;
  let calls = 0;
  for (const set of liveSets) {
    if (!inScene(set.root, scene)) continue;
    for (const v of set.volumes) {
      stepLevel(v, k);
      cand.push(v);
    }
    set.updateMotes(motes, _cam, f.time, f.bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)), f.fogDensity, f.exposure, f.calm, f.moteDepth ? Object.assign(_moteDepth, { texture: f.moteDepth, near: camera.near, far: camera.far }) : null);
    if (set.points?.visible) {
      motesDrawn += Math.min(motes, set.moteCap);
      calls++;
    }
    motesCap += set.moteCap;
  }
  for (const v of dynamic) {
    if (!v.attach || !inScene(v.attach, scene)) {
      v.level = 0;
      continue;
    }
    v.attach.updateWorldMatrix(true, false);
    v.world.multiplyMatrices(v.attach.matrixWorld, v.basis);
    v.worldInv.copy(v.world).invert();
    stepLevel(v, k);
    cand.push(v);
  }
  volumeFrameInfo.candidates = cand.length;
  volumeFrameInfo.motesDrawn = motesDrawn;
  volumeFrameInfo.motesCap = motesCap;
  volumeFrameInfo.on = on;
  volumeFrameInfo.names = [];
  volumeFrameInfo.active = 0;
  volumeFrameInfo.drawCalls = calls;
  if (!effect) return;
  if (!on) {
    effect.set('count', 0);
    return;
  }
  _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const shown: Array<{ v: ResolvedVolume; d: number; rect: THREE.Vector4 }> = [];
  for (const v of cand) {
    if (v.level < 0.003) continue;
    const rect = screenRect(v.world, _vp, _rect);
    if (!rect) continue;
    _ctr.set(0, 0.5, 0).applyMatrix4(v.world);
    shown.push({ v, d: _ctr.distanceTo(_cam), rect: rect.clone() });
  }
  shown.sort((a, b) => a.d - b.d);
  const n = Math.min(VOLUME_MAX_ACTIVE, shown.length);
  const ex = 1 / Math.max(0.05, f.exposure);
  const gainOf = (v: ResolvedVolume): number => Math.min(VOLUME_STRENGTH_MAX, v.spec.strength * volumeTune.strength) * v.level;
  // The frame budget: each grid ray's added light, the estimated display rise, the scale that keeps it in budget.
  const adds = rayAddsFor(
    shown.slice(0, n).map(({ v }) => ({ spec: v.spec, worldInv: v.worldInv, gain: gainOf(v) * (0.2126 * v.color.r + 0.7152 * v.color.g + 0.0722 * v.color.b) })),
    camera,
    f.fogDensity,
    VOLUME_PIXEL_CAP,
  );
  const want = budgetScale(adds);
  const jumped = _cam.distanceToSquared(frameState.cam) > 0.25;
  frameState.cam.copy(_cam);
  frameState.scale = jumped ? want : frameState.scale + (want - frameState.scale) * (1 - Math.exp(-Math.max(0, f.dt) / (f.calm ? 1.5 : VOLUME_FRAME.tau)));
  volumeFrameInfo.estimate = Math.round(frameRise(adds, frameState.scale) * 10000) / 10000;
  volumeFrameInfo.scale = Math.round(frameState.scale * 1000) / 1000;
  effect.set('cap', VOLUME_PIXEL_CAP * ex);
  for (let i = 0; i < n; i++) {
    const { v, rect } = shown[i] as (typeof shown)[number];
    const s = v.spec;
    effect.vInv[i]!.copy(v.worldInv);
    shapeVec(v, effect.vShape[i]!);
    const g = gainOf(v) * frameState.scale * ex;
    effect.vColor[i]!.set(v.color.r * g, v.color.g * g, v.color.b * g, 0);
    const nz = s.noise ?? { scale: 1.6, scroll: [0.02, -0.05, 0.01] as Vec3Tuple, amount: 0.45 };
    effect.vNoise[i]!.set(nz.scale, f.calm ? Math.min(nz.amount, 0.3) : nz.amount, 0, 0);
    effect.vScroll[i]!.set(nz.scroll[0] * nz.scale, nz.scroll[1] * nz.scale, nz.scroll[2] * nz.scale, 0);
    effect.vRect[i]!.copy(rect);
    volumeFrameInfo.names.push(s.id);
  }
  volumeFrameInfo.active = n;
  effect.set('count', n);
  effect.set('time', f.time);
  effect.set('fogDensity', f.fogDensity);
  (effect.uniforms.get('projInv')!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
  (effect.uniforms.get('viewInv')!.value as THREE.Matrix4).copy(camera.matrixWorld);
  const occA = effect.uniforms.get('occA')!.value as THREE.Vector4;
  const occB = effect.uniforms.get('occB')!.value as THREE.Vector4;
  if (f.occ) {
    occA.set(f.occ.a.x, f.occ.a.y, f.occ.a.z, f.occ.radius);
    occB.set(f.occ.b.x, f.occ.b.y, f.occ.b.z, Math.min(1, Math.max(0, f.occ.on)));
  } else {
    occA.set(0, 0, 0, 0.1);
    occB.set(0, 0, 0, 0);
  }
}

function stepLevel(v: ResolvedVolume, k: number): void {
  let target = 1;
  const s = v.spec;
  if (s.light && s.lightBase && s.lightBase > 0) target = Math.min(1, Math.max(0, s.light.intensity / s.lightBase));
  if (v.levelFn) target *= Math.min(1, Math.max(0, v.levelFn()));
  // A volume that has never been drawn starts at its level (a load or a cut is not a fade in).
  if (!v.started) {
    v.level = target;
    v.started = true;
  } else v.level += (target - v.level) * k;
}

/** Debug status of every volume in the scene (`region('volumes')`). */
export function volumeStatus(scene: THREE.Scene): VolumeStatus[] {
  const out: VolumeStatus[] = [];
  const active = new Set(volumeFrameInfo.names);
  for (const set of liveSets) {
    if (!inScene(set.root, scene)) continue;
    // The motes drawn last frame per volume (the slots of the nearest lit volumes).
    const per = new Map<number, number>();
    const slots = motesPerSlot(set.points?.visible ? set.points.geometry.drawRange.count : 0);
    const used = set.moteVolumes.length;
    slots.forEach((c, k) => {
      if (used === 0) return;
      const vi = set.moteVolumes[k % used] as number;
      per.set(vi, (per.get(vi) ?? 0) + c);
    });
    set.volumes.forEach((v, i) => out.push({ name: v.spec.id, shape: v.spec.shape, level: Math.round(v.level * 1000) / 1000, active: active.has(v.spec.id), motes: per.get(i) ?? 0, attached: false }));
  }
  for (const v of dynamic) {
    if (!v.attach || !inScene(v.attach, scene)) continue;
    out.push({ name: v.spec.id, shape: v.spec.shape, level: Math.round(v.level * 1000) / 1000, active: active.has(v.spec.id), motes: 0, attached: true });
  }
  return out;
}

/**
 * The build hook (P2B-024): a region's volume set under its root (the motes compiled and uploaded with the region,
 * disposed with it). Built on every preset (a few KB) so a quality switch shows or hides it at once; the motes draw only
 * where the preset has motes (Medium and High; Low's lean stack draws the shafts only).
 */
export function createVolumeHook(quality: () => QualityPreset): RegionBuildHook {
  return (job) => {
    const b = job.built;
    const specs = b.volumes ?? [];
    if (specs.length === 0) return;
    const set = new VolumeSet(b.root, specs, MOTES_PER_PRESET.high);
    // Shown from the start on a preset that draws them, so the load's warm up (or a trip's precompile) compiles the motes.
    if (set.points) {
      set.points.visible = motesFor(quality()) > 0;
      set.points.geometry.setDrawRange(0, motesFor(quality()));
    }
    bySetRoot.set(b.root, set);
    const unskip = set.points ? skipInReflections(set.points) : () => undefined;
    const prevDispose = b.dispose.bind(b);
    b.dispose = () => {
      unskip();
      set.dispose();
      bySetRoot.delete(b.root);
      prevDispose();
    };
  };
}
