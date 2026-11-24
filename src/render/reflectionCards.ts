import * as THREE from 'three';
import type { Practical } from './materials';
import { patchCut, roughPatchGlsl } from './roughness';
import type { RegionBuildHook } from '../world/region';
import type { QualityPreset } from './quality';
import { skipInReflections } from './puddle';

/**
 * Reflection cards (P2B-009, Medium): wet floors mirror the region's emissive signs, vending displays, lanterns, lamp
 * fittings and the noren glow at almost no cost. Each emitter registers a card: its world box, its colour (emissive x
 * strength x the average of its emissive texture) and, for a flat face, which way it faces. One instanced mesh draws them
 * all (1 draw call a region): per card a floor quad that covers exactly the floor the emitter can be seen mirrored in from
 * the camera (between where its top and its foot mirror, narrowing toward the eye), and a fragment shader that mirrors the
 * view ray off the floor and measures how close it passes to the emitter's box. The falloff is soft and stretched up and
 * down (the vertical smear of a wet street), both growing with the distance from the floor to the emitter; then Fresnel,
 * the floor's wet patches (the same world noise as the P2B-008 wet roughness) and the region's puddles.
 *
 * Rules: nothing behind opaque geometry is mirrored (a card fades out while a ray from the camera to its emitter is
 * blocked, `update`); the cards lie on the floor and are depth tested, so the rat and anything standing on them cover them
 * (no smear over the rat, no floating copy); rain streaks and splashes are never mirrored (cards only know emitters); a
 * card adds at most `CARD_LOOK.cap` (under the night bloom threshold, so a reflection never blooms); the wet floor share
 * follows the weather (`reflectWet`), puddles are wet in any weather. Low builds none; High draws them under its SSR at
 * `CARD_GAIN_UNDER_SSR` (the glossy streak the SSR's sharp mirror lacks).
 */

export interface CardLook {
  /** Lateral and vertical blur (m) per metre between the floor point and the emitter, and their floors. */
  blurX: number;
  blurY: number;
  blurX0: number;
  blurY0: number;
  /** Overall gain. */
  gain: number;
  /** Brightest channel a card adds (linear, before exposure): under the night bloom threshold. */
  cap: number;
  /** Share a dull (non mirror patch) floor point keeps. */
  dull: number;
  /** Gain on puddles (always wet). */
  puddle: number;
  /** Reflectance at normal incidence. */
  f0: number;
}

export const CARD_LOOK: Readonly<CardLook> = Object.freeze({
  blurX: 0.03,
  blurY: 0.13,
  blurX0: 0.01,
  blurY0: 0.03,
  gain: 0.55,
  cap: 0.4,
  dull: 0.45,
  puddle: 0.8,
  f0: 0.03,
});

/**
 * On High the cards draw under the SSR at this share of their gain: the SSR mirrors what is on screen sharply but, at rat
 * height, a lamp's mirror lands right under the camera as a small dot; the card adds the glossy streak a wet floor
 * stretches it into. Medium draws them at 1.
 */
export const CARD_GAIN_UNDER_SSR = 0.6;

/** At most this many cards a region (the shader's uniform array). */
export const MAX_CARDS = 48;
/** At most this many puddles a region feeds the cards. */
export const MAX_PUDDLES = 12;
/** Emitters smaller than this (m, largest extent) are left out: LED beads and pilot lights do not read in a wet floor. */
export const MIN_EXTENT = 0.035;
/** Emitters larger than this (a lit wall, a whole shop front) are left out: a card is for a sign or a lamp. */
export const MAX_EXTENT = 5;
/** Emitters dimmer than this (linear luminance at full strength) are left out. */
export const MIN_LUMA = 0.12;

/** An explicit card (`BuiltRegion.reflectionCards`): an emitter the practicals do not list (a bulb lit by a light only). */
export interface ReflectionCardSpec {
  center: [number, number, number];
  half: [number, number, number];
  /** sRGB hex. */
  color: number;
  /** Emissive strength (the card's colour is color x intensity). */
  intensity: number;
  /** A flat face's outward direction (horizontal); omit for a bulb or lantern. */
  facing?: [number, number, number];
  /** The floor under it (default the region's ground). */
  floorY?: number;
  /** Follows this practical's level (its light's or material's strength over its base). */
  practical?: Practical;
  /** P7-272: or its own level now (a face on a shared atlas: its channel over its base), checked before `practical`. */
  level?: () => number;
}

/** One emitter as the cards see it. */
export interface CardSource {
  center: THREE.Vector3;
  half: THREE.Vector3;
  /** Linear colour at full level (emissive x base x texture average). */
  color: THREE.Color;
  /** Outward horizontal face normal, or null (omni). */
  facing: THREE.Vector3 | null;
  floorY: number;
  /** Strength now over the strength the colour was taken at (time of day, flicker), 0 when hidden. */
  level: () => number;
  /** The emissive texture still to average (an image that was not decoded at build time), or null. */
  tex: THREE.Texture | null;
  /** Debug name. */
  name: string;
}

/** A puddle the cards treat as always wet: centre and radii on the floor (world x, z). */
export interface CardPuddle {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

const _box = new THREE.Box3();
const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();

/** Mean of a geometry's vertex normals (local), or null without normals. Cached per geometry. */
const meanNormals = new WeakMap<THREE.BufferGeometry, THREE.Vector3 | null>();
function meanNormal(g: THREE.BufferGeometry): THREE.Vector3 | null {
  if (meanNormals.has(g)) return meanNormals.get(g) ?? null;
  const n = g.getAttribute('normal');
  let out: THREE.Vector3 | null = null;
  if (n && n.count > 0) {
    const s = new THREE.Vector3();
    for (let i = 0; i < n.count; i++) s.add(_v.fromBufferAttribute(n, i));
    out = s.multiplyScalar(1 / n.count);
  }
  meanNormals.set(g, out);
  return out;
}

/**
 * The outward horizontal facing of a flat emitter from its mean normal in world space (pure): a sign plane's normals all
 * point one way, a lantern's or a box's cancel out (omni). Null when the horizontal mean is under 0.55.
 */
export function facingOf(meanWorldNormal: THREE.Vector3 | null): THREE.Vector3 | null {
  if (!meanWorldNormal) return null;
  const h = Math.hypot(meanWorldNormal.x, meanWorldNormal.z);
  if (h < 0.55) return null;
  return new THREE.Vector3(meanWorldNormal.x / h, 0, meanWorldNormal.z / h);
}

/** P7-150: texture averages already read, by texture and the image read (a texture whose file arrives later is read again). */
const averages = new WeakMap<THREE.Texture, { image: unknown; color: THREE.Color }>();

/** Linear average colour of a texture's pixels where it can be read now, or null (not decoded yet, or no DOM). */
export function textureAverage(tex: THREE.Texture | null): THREE.Color | null {
  if (!tex) return new THREE.Color(1, 1, 1);
  // P7-198: a KTX2 texture has no pixels on the CPU; the registry gives it an 8 x 8 thumbnail of the colour map.
  const img = (tex.userData['thumb'] as unknown) ?? (tex.image as unknown);
  if (!img) return null;
  let data: ArrayLike<number> | null = null;
  let stride = 4;
  const d = img as { data?: ArrayLike<number>; width?: number; height?: number };
  if (d.data && d.width && d.height) {
    data = d.data;
    stride = Math.max(1, Math.round(d.data.length / (d.width * d.height)));
  } else if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img as CanvasImageSource, 0, 0, 8, 8);
      data = ctx.getImageData(0, 0, 8, 8).data;
    } catch {
      return null;
    }
  }
  if (!data || data.length < stride) return null;
  const srgb = tex.colorSpace === THREE.SRGBColorSpace;
  const lin = (v: number): number => (srgb ? (v < 0.04045 ? v * 0.0773993808 : Math.pow(v * 0.9478672986 + 0.0521327014, 2.4)) : v);
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const step = Math.max(1, Math.floor(data.length / stride / 4096));
  for (let i = 0; i + 2 < data.length; i += stride * step) {
    const k = data instanceof Float32Array ? 1 : 255;
    r += lin((data[i] ?? 0) / k);
    g += lin((data[i + 1] ?? 0) / k);
    b += lin((data[i + 2] ?? 0) / k);
    n++;
  }
  return n > 0 ? new THREE.Color(r / n, g / n, b / n) : null;
}

/** Linear luminance (pure). */
export const luma = (c: THREE.Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * The separate pieces of a geometry in world space: vertices joined by the triangles they share and by sitting on the same
 * spot (a merged mesh keeps each piece's own vertices; a sphere's seam repeats its vertices). Each piece's box and mean
 * normal. A geometry over 40k vertices is not split (returns []).
 */
export function meshIslands(g: THREE.BufferGeometry, world: THREE.Matrix4): Array<{ box: THREE.Box3; normal: THREE.Vector3 | null }> {
  const pos = g.getAttribute('position');
  if (!pos || pos.count === 0 || pos.count > 40000) return [];
  const n = pos.count;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    while (parent[i] !== r) {
      const next = parent[i] as number;
      parent[i] = r;
      i = next;
    }
    return r;
  };
  const join = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  const index = g.getIndex();
  const tri = index ? index.count : n;
  for (let t = 0; t + 2 < tri; t += 3) {
    const a = index ? index.getX(t) : t;
    join(a, index ? index.getX(t + 1) : t + 1);
    join(a, index ? index.getX(t + 2) : t + 2);
  }
  const spot = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const j = spot.get(k);
    if (j === undefined) spot.set(k, i);
    else join(i, j);
  }
  const nor = g.getAttribute('normal');
  const nm = new THREE.Matrix3().getNormalMatrix(world);
  const parts = new Map<number, { box: THREE.Box3; normal: THREE.Vector3; count: number }>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let p = parts.get(r);
    if (!p) {
      p = { box: new THREE.Box3(), normal: new THREE.Vector3(), count: 0 };
      parts.set(r, p);
    }
    p.box.expandByPoint(_v.fromBufferAttribute(pos, i).applyMatrix4(world));
    if (nor) p.normal.add(_v.fromBufferAttribute(nor, i).applyMatrix3(nm));
    p.count++;
  }
  return [...parts.values()].map((p) => ({ box: p.box, normal: nor ? p.normal.multiplyScalar(1 / p.count) : null }));
}

/**
 * The card sources of a built region: every mesh drawn with a practical's emissive material (each instance of an instanced
 * mesh is its own card), plus the region's explicit cards. A mesh with `userData.reflectCard === false` is left out.
 * Too small, too large or too dim emitters are dropped; over `MAX_CARDS` the brightest x largest stay.
 */
export function collectCardSources(root: THREE.Object3D, practicals: readonly Practical[], extra: readonly ReflectionCardSpec[] = [], groundY = 0): CardSource[] {
  const byMat = new Map<THREE.Material, Practical>();
  for (const p of practicals) if (p.material && (p.emissiveBase ?? 0) > 0) byMat.set(p.material, p);
  root.updateMatrixWorld(true);
  const out: CardSource[] = [];
  const push = (mesh: THREE.Mesh, mat: THREE.MeshStandardMaterial, p: Practical, box: THREE.Box3, wn: THREE.Vector3 | null, name: string): void => {
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const ext = Math.max(half.x, half.y, half.z) * 2;
    if (ext < MIN_EXTENT || ext > MAX_EXTENT) return;
    const base = p.emissiveBase ?? 1;
    out.push({
      center: box.getCenter(new THREE.Vector3()),
      half,
      color: mat.emissive.clone().multiplyScalar(base),
      facing: facingOf(wn),
      floorY: groundY,
      level: () => (mesh.visible ? Math.min(2, Math.max(0, mat.emissiveIntensity / base)) : 0),
      tex: mat.emissiveMap,
      name,
    });
  };
  const add = (mesh: THREE.Mesh, mat: THREE.MeshStandardMaterial, p: Practical, world: THREE.Matrix4, name: string, split: boolean): void => {
    const g = mesh.geometry;
    // A merged mesh (a region's statics merged by material) holds several emitters: one card per island of it.
    const parts = split ? meshIslands(g, world) : null;
    if (parts && parts.length > 1) {
      parts.forEach((q, i) => push(mesh, mat, p, q.box, q.normal, `${name}~${i}`));
      return;
    }
    if (!g.boundingBox) g.computeBoundingBox();
    if (!g.boundingBox) return;
    const mn = meanNormal(g);
    push(mesh, mat, p, _box.copy(g.boundingBox).applyMatrix4(world), mn ? mn.clone().applyMatrix3(_n.getNormalMatrix(world)) : null, name);
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as unknown as THREE.BatchedMesh).isBatchedMesh || mesh.userData['reflectCard'] === false) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const p = byMat.get(m);
      if (!p || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
      const mat = m as THREE.MeshStandardMaterial;
      const inst = mesh as THREE.InstancedMesh;
      if (inst.isInstancedMesh) {
        for (let i = 0; i < Math.min(inst.count, 32); i++) {
          inst.getMatrixAt(i, _m);
          add(mesh, mat, p, _m.clone().premultiply(mesh.matrixWorld), `${mesh.name || 'instanced'}#${i}`, false);
        }
      } else add(mesh, mat, p, mesh.matrixWorld, mesh.name || mat.name || 'emissive', true);
      break;
    }
  });
  for (const s of extra) {
    const p = s.practical;
    const pBase = p ? (p.light ? (p.lightBase ?? 1) : (p.emissiveBase ?? 1)) : 1;
    out.push({
      center: new THREE.Vector3(...s.center),
      half: new THREE.Vector3(...s.half),
      color: new THREE.Color(s.color).multiplyScalar(s.intensity),
      facing: s.facing ? new THREE.Vector3(s.facing[0], 0, s.facing[2]).normalize() : null,
      floorY: s.floorY ?? groundY,
      level: () => {
        if (s.level) return Math.min(2, Math.max(0, s.level()));
        if (!p) return 1;
        const now = p.light ? p.light.intensity : (p.material?.emissiveIntensity ?? pBase);
        return Math.min(2, Math.max(0, now / pBase));
      },
      tex: null,
      name: 'card',
    });
  }
  const kept = out.filter((s) => luma(s.color) >= MIN_LUMA || s.tex !== null);
  if (kept.length <= MAX_CARDS) return kept;
  const score = (s: CardSource): number => luma(s.color) * (s.half.x + s.half.z + 0.05) * s.half.y;
  return kept.sort((a, b) => score(b) - score(a)).slice(0, MAX_CARDS);
}

/**
 * The floor distances (from the camera, horizontal) between which an emitter can be seen mirrored (pure, the vertex
 * shader's bound): a point `h` m over the floor at horizontal distance `D` mirrors at D x c / (c + h) for an eye `c` m up.
 */
export function mirrorSpan(D: number, depthHalf: number, c: number, y0: number, y1: number, blurY: number): { near: number; far: number } {
  const cc = Math.max(c, 0.02);
  const near = (Math.max(D - depthHalf, 0.05) * cc) / (cc + y1 + blurY);
  const lo = y0 - blurY;
  const far = Math.min(lo > 0 ? ((D + depthHalf) * cc) / (cc + lo) : D + depthHalf + 0.15, D + depthHalf + 0.15);
  return { near, far: Math.max(far, near + 0.01) };
}

const VERT = /* glsl */ `
  attribute vec2 corner;
  attribute vec4 iCenter;   // xyz centre, w floor y
  attribute vec4 iHalf;     // xyz half size, w index
  attribute vec4 iFacing;   // xyz outward normal, w 1 when flat
  attribute vec3 iColor;
  uniform float uLevel[${MAX_CARDS}];
  uniform vec2 uBlur;
  uniform vec2 uBlur0;
  varying vec3 vWorld;
  varying vec3 vColor;
  varying vec4 vCenter;
  varying vec4 vHalf;
  varying vec4 vFacing;
  void main() {
    float level = uLevel[int(iHalf.w + 0.5)];
    vColor = iColor * level;
    vCenter = iCenter;
    vFacing = iFacing;
    vec3 E = cameraPosition;
    vec3 P = iCenter.xyz;
    float fy = iCenter.w;
    float c = max(E.y - fy, 0.02);
    vec2 toP = P.xz - E.xz;
    float D = length(toP);
    vec2 dir = D > 1e-3 ? toP / D : vec2(0.0, 1.0);
    vec2 perp = vec2(-dir.y, dir.x);
    float hw = abs(perp.x) * iHalf.x + abs(perp.y) * iHalf.z;
    float hd = abs(dir.x) * iHalf.x + abs(dir.y) * iHalf.z;
    vHalf = vec4(iHalf.xyz, hw);
    float bx = uBlur0.x + uBlur.x * (D + hd);
    float by = uBlur0.y + uBlur.y * (D + hd);
    float y0 = P.y - iHalf.y - fy;
    float y1 = P.y + iHalf.y - fy;
    float near = max(D - hd, 0.05) * c / (c + y1 + 2.0 * by);
    float lo = y0 - 2.0 * by;
    float far = min(lo > 0.0 ? (D + hd) * c / (c + lo) : D + hd + 0.15, D + hd + 0.15);
    far = max(far, near + 0.01);
    float s = mix(near, far, corner.y);
    // Lines from the eye to the emitter's sides converge at the eye: the strip narrows toward the camera.
    float halfW = (hw + 2.0 * bx) * min(1.0, s / max(D, 0.05)) + 0.02;
    vec2 xz = E.xz + dir * s + perp * corner.x * halfW;
    vWorld = vec3(xz.x, fy + 0.002, xz.y);
    // An unlit card collapses (no fragments).
    if (level <= 0.0) vWorld = vec3(0.0, -1e4, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec2 uBlur;
  uniform vec2 uBlur0;
  uniform float uFloorWet;
  uniform float uDull;
  uniform float uCut;
  uniform float uGain;
  uniform float uCap;
  uniform float uPuddleGain;
  uniform float uF0;
  uniform vec4 uPuddles[${MAX_PUDDLES}];
  uniform int uPuddleCount;
  varying vec3 vWorld;
  varying vec3 vColor;
  varying vec4 vCenter;
  varying vec4 vHalf;
  varying vec4 vFacing;
  ${roughPatchGlsl()}
  void main() {
    vec3 X = vWorld;
    vec3 P = vCenter.xyz;
    vec3 V = normalize(X - cameraPosition);
    vec3 R = vec3(V.x, -V.y, V.z);
    vec2 toP = P.xz - cameraPosition.xz;
    vec2 dir = length(toP) > 1e-3 ? normalize(toP) : vec2(0.0, 1.0);
    bool isFlat = vFacing.w > 0.5;
    vec3 n = isFlat ? vFacing.xyz : vec3(dir.x, 0.0, dir.y);
    float den = dot(R, n);
    if (abs(den) < 1e-3) discard;
    float t = dot(P - X, n) / den;
    if (t <= 0.0) discard;
    vec3 H = X + R * t;
    vec3 side = normalize(vec3(-n.z, 0.0, n.x));
    float hw = isFlat ? abs(side.x) * vHalf.x + abs(side.z) * vHalf.z : vHalf.w;
    float bx = uBlur0.x + uBlur.x * t;
    float by = uBlur0.y + uBlur.y * t;
    float gx = max(abs(dot(H - P, side)) - hw, 0.0) / bx;
    float gy = max(abs(H.y - P.y) - vHalf.y, 0.0) / by;
    float g = exp(-(gx * gx + gy * gy));
    // A flat face is mirrored only from in front of it.
    float front = isFlat ? smoothstep(0.0, 0.35, -den) : 1.0;
    float cosV = clamp(-V.y, 0.0, 1.0);
    float fres = uF0 + (1.0 - uF0) * pow(1.0 - cosV, 5.0);
    // The floor's wet patches, softer than the material's (a card is a glossy lobe, not a mirror: no hard patch outline).
    float patchM = smoothstep(uCut - 0.15, uCut + 0.15, roughPatch(vec3(X.x, 0.0, X.z)));
    float wet = uFloorWet * mix(uDull, 1.0, patchM);
    for (int i = 0; i < ${MAX_PUDDLES}; i++) {
      if (i >= uPuddleCount) break;
      vec4 pd = uPuddles[i];
      float r = length((X.xz - pd.xy) / pd.zw);
      wet = max(wet, uPuddleGain * smoothstep(1.0, 0.75, r));
    }
    vec3 col = vColor * (g * front * fres * wet * uGain);
    gl_FragColor = vec4(min(col, vec3(uCap)), 1.0);
  }
`;

export interface CardStats {
  cards: number;
  puddles: number;
  visible: number;
  drawCalls: number;
  names: string[];
}

/** Live card sets (one per region build on Medium), updated by the render system every frame. */
const live = new Set<ReflectionCards>();

/** The cards of one region: one instanced mesh under the region root (disposed with it). */
export class ReflectionCards {
  readonly mesh: THREE.Mesh;
  readonly sources: CardSource[];
  private readonly level: Float32Array;
  private readonly vis: Float32Array;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private rayNext = 0;
  private readonly lastCam = new THREE.Vector3(1e9, 1e9, 1e9);
  private pending: number;
  /** Debug pin: false hides them, null lets the quality and the look decide. */
  pinned: boolean | null = null;

  private readonly look: CardLook;

  constructor(sources: CardSource[], puddles: readonly CardPuddle[], look: CardLook = CARD_LOOK) {
    this.sources = sources;
    this.look = look;
    const n = Math.max(1, sources.length);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    geo.setAttribute('corner', new THREE.Float32BufferAttribute([-1, 0, 1, 0, -1, 1, 1, 1], 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const center = new Float32Array(n * 4);
    const half = new Float32Array(n * 4);
    const facing = new Float32Array(n * 4);
    const color = new Float32Array(n * 3);
    sources.forEach((s, i) => {
      center.set([s.center.x, s.center.y, s.center.z, s.floorY], i * 4);
      half.set([s.half.x, s.half.y, s.half.z, i], i * 4);
      facing.set(s.facing ? [s.facing.x, 0, s.facing.z, 1] : [0, 0, 0, 0], i * 4);
      color.set([s.color.r, s.color.g, s.color.b], i * 3);
    });
    geo.setAttribute('iCenter', new THREE.InstancedBufferAttribute(center, 4));
    geo.setAttribute('iHalf', new THREE.InstancedBufferAttribute(half, 4));
    geo.setAttribute('iFacing', new THREE.InstancedBufferAttribute(facing, 4));
    this.colorAttr = new THREE.InstancedBufferAttribute(color, 3);
    geo.setAttribute('iColor', this.colorAttr);
    geo.instanceCount = sources.length;
    this.level = new Float32Array(MAX_CARDS);
    this.vis = new Float32Array(MAX_CARDS).fill(1);
    const pv = Array.from({ length: MAX_PUDDLES }, (_, i) => {
      const p = puddles[i];
      return p ? new THREE.Vector4(p.x, p.z, p.rx, p.rz) : new THREE.Vector4(0, 0, 1, 1);
    });
    this.uniforms = {
      uLevel: { value: this.level },
      uBlur: { value: new THREE.Vector2(look.blurX, look.blurY) },
      uBlur0: { value: new THREE.Vector2(look.blurX0, look.blurY0) },
      uFloorWet: { value: 0 },
      uDull: { value: look.dull },
      uCut: { value: patchCut(0.5) },
      uGain: { value: look.gain },
      uCap: { value: look.cap },
      uPuddleGain: { value: look.puddle },
      uF0: { value: look.f0 },
      uPuddles: { value: pv },
      uPuddleCount: { value: Math.min(MAX_PUDDLES, puddles.length) },
    };
    const mat = new THREE.ShaderMaterial({
      name: 'ReflectionCards',
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'reflection_cards';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    // After the puddle films (0) and the flood water (1, 2), before the rain splashes (9) and streaks (10).
    this.mesh.renderOrder = 8;
    this.mesh.userData['reflectCard'] = false;
    this.pending = sources.filter((s) => s.tex !== null).length;
    live.add(this);
  }

  /**
   * Averages emissive textures decoded since the last call into the card colours. `maxReads`: at most that many textures
   * read now (each is about 1 ms: a canvas draw and a read back); one read already (`averages`) is free.
   */
  private resolveTextures(maxReads = Infinity): void {
    if (this.pending === 0) return;
    let left = 0;
    let changed = false;
    let reads = 0;
    this.sources.forEach((s, i) => {
      if (!s.tex) return;
      const known = averages.get(s.tex);
      let avg: THREE.Color | null = known && known.image === s.tex.image ? known.color : null;
      if (!avg && s.tex.image && reads < maxReads) {
        reads++;
        avg = textureAverage(s.tex);
        if (avg) averages.set(s.tex, { image: s.tex.image, color: avg });
      }
      if (!avg) {
        left++;
        return;
      }
      s.color.multiply(avg);
      s.tex = null;
      this.colorAttr.setXYZ(i, s.color.r, s.color.g, s.color.b);
      changed = true;
    });
    if (changed) this.colorAttr.needsUpdate = true;
    this.pending = left;
  }

  /**
   * P7-150: reads the card colours in the background, one texture a frame, from the build on (a connector trip's: while
   * the rat walks), so the first frame that shows the cards reads none: they were 11 ms of the first ramen_kitchen frame
   * after the pipe hand over. Stops once all are read, at dispose, or after 30 s (a texture never decoded: `update` reads it).
   */
  resolveAhead(): void {
    if (typeof requestAnimationFrame !== 'function' || this.pending === 0) return;
    const t0 = performance.now();
    const step = (): void => {
      if (!live.has(this) || this.pending === 0 || performance.now() - t0 > 30000) return;
      this.resolveTextures(1);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /**
   * Per frame: each card's level (its practical now, eased visibility from the camera) and the floor's wetness. `clear`
   * is the free distance from a point along a unit direction (null: nothing in the way), from the region's colliders.
   */
  update(camera: THREE.Vector3, dt: number, floorWet: number, puddleWet: number, gainScale: number, clear: ((o: THREE.Vector3, d: THREE.Vector3, max: number) => number | null) | null): void {
    // Nothing wet to mirror in (a dry look in a street, no puddles): not drawn at all.
    const wet = floorWet > 0.001 || (puddleWet > 0.001 && (this.uniforms['uPuddleCount']!.value as number) > 0);
    const on = gainScale > 0 && this.pinned !== false && this.sources.length > 0 && wet;
    this.mesh.visible = on;
    if (!on) return;
    this.resolveTextures();
    this.uniforms['uFloorWet']!.value = floorWet;
    this.uniforms['uGain']!.value = this.look.gain * gainScale;
    this.uniforms['uPuddleGain']!.value = this.look.puddle * puddleWet;
    const n = this.sources.length;
    // A jump of the camera (a placement, a cut) re-tests every card at once and snaps; otherwise 12 rays a frame, eased.
    const snap = camera.distanceToSquared(this.lastCam) > 0.25;
    this.lastCam.copy(camera);
    const rays = snap ? n : Math.min(n, 12);
    const k = snap ? 1 : 1 - Math.exp(-Math.max(0, dt) / 0.12);
    for (let r = 0; r < rays; r++) {
      const i = (this.rayNext + r) % n;
      const s = this.sources[i] as CardSource;
      let seen = 1;
      if (clear) {
        _v.subVectors(s.center, camera);
        const dist = _v.length();
        if (dist > 1e-3) {
          _v.multiplyScalar(1 / dist);
          const free = clear(camera, _v, dist);
          const margin = Math.max(s.half.x, s.half.y, s.half.z) + 0.08;
          seen = free === null || free >= dist - margin ? 1 : 0;
        }
      }
      this.vis[i] = (this.vis[i] as number) + (seen - (this.vis[i] as number)) * k;
    }
    this.rayNext = (this.rayNext + rays) % Math.max(1, n);
    for (let i = 0; i < n; i++) this.level[i] = (this.sources[i] as CardSource).level() * (this.vis[i] as number);
  }

  stats(): CardStats {
    let visible = 0;
    for (let i = 0; i < this.sources.length; i++) if ((this.level[i] as number) > 0.01) visible++;
    return { cards: this.sources.length, puddles: this.uniforms['uPuddleCount']!.value as number, visible, drawCalls: this.mesh.visible ? 1 : 0, names: this.sources.map((s) => s.name) };
  }

  dispose(): void {
    live.delete(this);
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

const byRoot = new WeakMap<THREE.Object3D, ReflectionCards>();

/** The card set built for a region root, or null. */
export function cardsOf(root: THREE.Object3D): ReflectionCards | null {
  return byRoot.get(root) ?? null;
}

/** Updates every live card set whose mesh is in `scene` (RenderSystem, each frame); `gainScale` 0 hides them. */
export function updateReflectionCards(scene: THREE.Scene, camera: THREE.Vector3, dt: number, floorWet: number, puddleWet: number, gainScale: number, clear: ((o: THREE.Vector3, d: THREE.Vector3, max: number) => number | null) | null): void {
  for (const c of live) {
    let o: THREE.Object3D | null = c.mesh;
    while (o && o !== scene) o = o.parent;
    if (o === scene) c.update(camera, dt, floorWet, puddleWet, gainScale, clear);
  }
}

/** The puddles under a root (`createPuddleSet` records its spots in `userData.puddleSpots`, world x and z). */
export function puddlesUnder(root: THREE.Object3D): CardPuddle[] {
  const out: CardPuddle[] = [];
  root.traverse((o) => {
    const spots = o.userData['puddleSpots'] as CardPuddle[] | undefined;
    if (spots) for (const s of spots) out.push(s);
  });
  return out.sort((a, b) => b.rx * b.rz - a.rx * a.rz).slice(0, MAX_PUDDLES);
}

/**
 * The build hook (P2B-009): on Medium and High, a region's reflection cards under its root (compiled and uploaded with the
 * region, disposed with it). Nothing on Low, nor where the region has no emitter and no puddle.
 */
export function createReflectionCardHook(quality: () => QualityPreset): RegionBuildHook {
  return (job) => {
    if (quality().reflections === 'none') return;
    const b = job.built;
    const sources = collectCardSources(b.root, b.practicals, b.reflectionCards ?? [], b.groundY);
    if (sources.length === 0) return;
    const cards = new ReflectionCards(sources, puddlesUnder(b.root), b.cardLook ? { ...CARD_LOOK, ...b.cardLook } : CARD_LOOK);
    b.root.add(cards.mesh);
    byRoot.set(b.root, cards);
    cards.resolveAhead();
    // A card lies on the floor under the planar puddles' plane: never drawn again into their reflection pass (High).
    const unskip = skipInReflections(cards.mesh);
    const prevDispose = b.dispose.bind(b);
    b.dispose = () => {
      unskip();
      cards.dispose();
      byRoot.delete(b.root);
      prevDispose();
    };
  };
}
