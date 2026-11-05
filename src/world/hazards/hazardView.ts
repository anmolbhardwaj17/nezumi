import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { gasRadius, gasStrength, HAZARDS, volumeRadii, type HeatZone } from '../../systems/hazards';
import { steamLightAt, steamLightOf, STEAM_DISPLAY_MAX, type SteamLight } from '../prefabs/steam';
import { skipInReflections } from '../../render/puddle';
import type { HazardSystem } from './hazardSystem';
import { GasChamberView } from './gasChamberView';
import { gasCycleAt, gasDensity, type GasChamberSpec } from '../../systems/gasCycle';

/**
 * P3-007: how the hazard volumes look. Gas clouds and smoke volumes are soft ellipsoids of haze, each drawn analytically:
 * the shader takes the camera ray through the ellipsoid, clips it at the floor plane and integrates a density that falls off
 * to 0 at the rim (closed form, no ray march), breaks it up with a little value noise that drifts, and blends a lit colour
 * over the scene (normal alpha, no depth write, no fog, no texture). Every volume is one instance of ONE draw:
 *
 *   front: the hull's front faces, depth tested, for the volumes the camera is outside of (a wall in front hides them);
 *   back:  the hull's back faces, no depth test, for the ones the camera is in or close to (the haze all round the lens).
 *
 * The colour is the volume's albedo lit by the region's lights at its centre (`steamLightAt`, as the steam, eased so a
 * flicker never strobes it) plus a faint glow of its own so a cloud in a dark corner still reads (gas a sick green grey,
 * smoke a warm grey). Heat zones get a third draw of cards: a heat shimmer rising over the hot surface (a cylindrical
 * billboard of faint warm streaks that wobble upward) and a warm glow on the floor of the zone (alpha blended, pulsing slowly), so a
 * player reads a grill front before touching it. No light is added anywhere: nothing here reaches the light gem.
 *
 * `HazardView` lives under the region root (the load's warm up compiles all three programs: every mesh is drawn once, with
 * a degenerate instance when the region has none yet); `updateHazardViews` (RenderSystem, each frame) feeds it the camera,
 * the clock and the lights. `hazardPin.on = false` hides it all (a same page GPU A/B).
 */
export const HAZE_MAX = 12;
export const HEAT_MAX = 6;

/** The look of a kind of haze (linear albedo; `glow` is display light before the exposure, like the steam's). */
export const HAZE_LOOK = {
  gas: { albedo: 0xaac492, glow: 0x5a7444, alpha: 0.7, density: 3.4 },
  smoke: { albedo: 0xb0aba3, glow: 0x4a4846, alpha: 0.7, density: 3.2 },
  // P4-004: bath steam: near white and soft, billowing like the gas (not a rising smoke column), thick only at its swell.
  steam: { albedo: 0xd9dee0, glow: 0x50575a, alpha: 0.9, density: 4.6 },
} as const;
/** P4-004: the share of a steam volume's opacity left at its thinnest (a faint wisp; it hides nothing then). */
export const STEAM_FAINT = 0.12;
/** Heat cue colour (display, before the exposure) and the shimmer's height over the hot surface (m). */
export const HEAT_LOOK = { color: [1.0, 0.3, 0.06] as Vec3Tuple, shimmer: 0.3, shimmerGain: 0.22, glowGain: 0.7 } as const;
/** The camera counts as inside a volume within this many of its radii (the back draw takes it over). */
export const HAZE_INSIDE = 1.25;
/** Opacity factor of a volume drawn from inside (its chord overshoots the rat in front of the lens). */
export const HAZE_INSIDE_ALPHA = 0.75;

const HAZE_VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec3 aRadii;
attribute vec4 aParams;
attribute vec3 aColor;
varying vec3 vWorld;
varying vec3 vCenter;
varying vec3 vRadii;
varying vec4 vParams;
varying vec3 vColor;
void main() {
  vec3 w = aCenter + position * aRadii;
  vWorld = w;
  vCenter = aCenter;
  vRadii = max(aRadii, vec3(1e-3));
  vParams = aParams;
  vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;

const HAZE_FRAG = /* glsl */ `
uniform vec3 uCam;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vCenter;
varying vec3 vRadii;
varying vec4 vParams;
varying vec3 vColor;
float h3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float n3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(h3(i + vec3(0.0, 1.0, 0.0)), h3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(h3(i + vec3(0.0, 0.0, 1.0)), h3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(h3(i + vec3(0.0, 1.0, 1.0)), h3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
void main() {
  // vParams: x density (per metre of chord at full thickness), y floor height, z seed, w peak opacity (0: off).
  vec3 rd = normalize(vWorld - uCam);
  vec3 o = (uCam - vCenter) / vRadii;
  vec3 d = rd / vRadii;
  float a = dot(d, d);
  float b = dot(o, d);
  float oo = dot(o, o);
  float disc = b * b - a * (oo - 1.0);
  float s = sqrt(max(disc, 0.0));
  float t0 = max((-b - s) / a, 0.0);
  float t1 = (-b + s) / a;
  // The floor stops the haze (no depth texture: the volumes sit on the floor, and the floor is a plane).
  float fy = vParams.y;
  float tExit = t1;
  if (rd.y < -1e-4) t1 = min(t1, (fy - uCam.y) / rd.y);
  else if (rd.y > 1e-4) t0 = max(t0, (fy - uCam.y) / rd.y);
  t1 = max(t1, t0);
  // A ray that ends on the floor inside the volume: the gas lies thickest on the floor there (a short chord would read
  // clear round the rat's feet while the cloud floats above).
  vec3 hit = (uCam + rd * t1 - vCenter) / vRadii;
  float pool = t1 < tExit - 1e-4 ? max(1.0 - dot(hit, hit), 0.0) : 0.0;
  // Integral of (1 - |o + t d|^2) dt from t0 to t1: 1 at the centre falling to 0 at the rim, in metres of thickness.
  float k1 = 1.0 - oo;
  float F1 = k1 * t1 - b * t1 * t1 - a * t1 * t1 * t1 / 3.0;
  float F0 = k1 * t0 - b * t0 * t0 - a * t0 * t0 * t0 / 3.0;
  float depth = disc > 0.0 ? max(F1 - F0, 0.0) + 0.45 * pool * min(vRadii.x, vRadii.z) : 0.0;
  // Wisps: value noise at the middle of the chord, drifting with the clock: gas billows slowly, smoke streaks upward. The
  // kind rides on the seed (smoke: seed + 2).
  vec3 mid = uCam + rd * (0.5 * (t0 + t1));
  vec3 u = (mid - vCenter) / vRadii;
  float h = clamp(u.y * 0.5 + 0.5, 0.0, 1.0);
  float isSmoke = step(1.5, vParams.z);
  float seed = fract(vParams.z);
  vec3 q = mid * mix(vec3(2.8, 3.0, 2.8), vec3(4.0, 1.7, 4.0), isSmoke) + vec3(seed * 13.1, -uTime * mix(0.12, 0.55, isSmoke), uTime * 0.08);
  float n = n3(q) * 0.6 + n3(q * 2.3 + 5.7) * 0.4;
  float wisp = mix(smoothstep(0.1, 0.8, n) * 1.25 + 0.4, smoothstep(0.18, 0.85, n) * 1.7 + 0.08, isSmoke);
  // Smoke is a plume: narrow over the coals, spreading as it rises.
  float w = mix(0.32, 1.0, smoothstep(0.0, 0.8, h));
  float plume = mix(1.0, 1.0 - smoothstep(0.55 * w, w, length(u.xz)), isSmoke);
  // The noise also eats into the rim, so the outline is ragged rather than a clean ellipse.
  float thick = max(depth * wisp * plume - 0.12 * (1.0 - n), 0.0);
  float alpha = vParams.w * (1.0 - exp(-vParams.x * thick));
  // Lit from above: the top of a cloud a little brighter than its belly.
  float shade = mix(0.72, 1.12, h) * (0.85 + 0.3 * n);
  gl_FragColor = vec4(vColor * shade, alpha);
  // Low draws straight to the screen (three tone maps and encodes there); into the post's linear target both are no-ops.
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const HEAT_VERT = /* glsl */ `
attribute vec4 aCard;
attribute vec4 aSize;
uniform vec3 uCam;
varying vec2 vUv;
varying float vKind;
varying float vSeed;
varying float vGain;
void main() {
  // aCard: xyz the card's anchor (the shimmer's bottom middle, the glow's middle), w kind (0 shimmer, 1 floor glow).
  // aSize: x width, y height (shimmer) or depth (glow), z seed, w gain (0: off).
  vec3 c = aCard.xyz;
  vec3 p;
  if (aCard.w < 0.5) {
    vec3 to = uCam - c;
    vec2 h = normalize(vec2(to.x, to.z) + vec2(1e-5, 0.0));
    vec3 right = vec3(h.y, 0.0, -h.x);
    p = c + right * position.x * aSize.x + vec3(0.0, (position.y + 0.5) * aSize.y, 0.0);
  } else {
    p = c + vec3(position.x * aSize.x, 0.0, -position.y * aSize.y);
  }
  vUv = uv;
  vKind = aCard.w;
  vSeed = aSize.z;
  vGain = aSize.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const HEAT_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uBright;
varying vec2 vUv;
varying float vKind;
varying float vSeed;
varying float vGain;
void main() {
  float a;
  if (vKind < 0.5) {
    float x = vUv.x;
    float y = vUv.y;
    float edge = smoothstep(0.0, 0.28, x) * smoothstep(1.0, 0.72, x);
    float fade = pow(1.0 - y, 1.6) * smoothstep(0.0, 0.1, y);
    float wob = sin(y * 17.0 - uTime * 5.3 + vSeed * 6.0) * 0.035 + sin(y * 6.0 - uTime * 2.1 + vSeed) * 0.025;
    float s = sin((x + wob) * 90.0 + uTime * 0.8 + vSeed * 3.0) * 0.6 + sin((x - wob * 1.7) * 53.0 - uTime * 0.5) * 0.4;
    float rise = 0.6 + 0.4 * sin(y * 29.0 - uTime * 6.0 + x * 11.0);
    float streak = pow(0.5 + 0.5 * s, 2.0) * rise;
    a = edge * fade * (0.45 + 0.55 * streak);
  } else {
    // A rounded box over the zone's floor: full under the grill, fading out to the zone's edge (the part a player sees).
    vec2 q = abs((vUv - 0.5) * 2.0);
    float r = pow(pow(q.x, 4.0) + pow(q.y, 4.0), 0.25);
    float pulse = 0.82 + 0.18 * sin(uTime * 2.1 + vSeed * 4.0);
    a = (1.0 - smoothstep(0.5, 1.0, r)) * pulse;
  }
  // Normal blending toward a warm display colour (an additive glow vanished on the lamp lit floor).
  gl_FragColor = vec4(uColor * uBright, a * vGain);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const toLinear = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

interface HazeSlot {
  kind: 'gas' | 'smoke' | 'steam';
  id: string;
  center: Vec3Tuple;
  radii: Vec3Tuple;
  strength: number;
  seed: number;
  /** P3-027: the volume's own albedo (linear), else its kind's. */
  albedo?: [number, number, number];
  /** P6-014: the floor the haze stops at (a chamber's floor), else the region's. */
  floor?: number;
}

/** P6-014: the most haze blobs one chamber's cloud takes (of `HAZE_MAX`). */
export const CHAMBER_BLOBS_MAX = 5;
/** P6-014: the cloud's blobs at density 0 are this share of their full size (they swell from the vents as it fills). */
export const CHAMBER_BLOB_MIN = 0.4;

/**
 * P6-014: a gas chamber's cloud as overlapping haze ellipsoids along its long axis (one per 0.8 m or so, at most
 * `CHAMBER_BLOBS_MAX`), each a little longer than its share so they merge, as wide and as high as the box, sitting low. They
 * swell from `CHAMBER_BLOB_MIN` of their size as the gas fills and shrink as it clears.
 */
export function chamberBlobs(c: GasChamberSpec, density: number): Array<{ center: Vec3Tuple; radii: Vec3Tuple }> {
  const lx = c.max[0] - c.min[0];
  const ly = c.max[1] - c.min[1];
  const lz = c.max[2] - c.min[2];
  const alongX = lx >= lz;
  const len = alongX ? lx : lz;
  const wid = alongX ? lz : lx;
  const n = Math.max(1, Math.min(CHAMBER_BLOBS_MAX, Math.round(len / Math.max(0.8, wid * 0.9))));
  const seg = len / n;
  const k = CHAMBER_BLOB_MIN + (1 - CHAMBER_BLOB_MIN) * Math.min(1, Math.max(0, density));
  // Wider than the box a little (the haze is thin at its rim) so the cloud reaches the glass; its top stays under the roof; the
  // end blobs spill at most 0.15 of a share out of the mouths (the gas hurts only inside the box).
  const rl = seg * 0.65 * k;
  const rw = (wid / 2) * 1.12 * k;
  const rh = ly * 0.62 * k;
  const y = c.min[1] + ly * 0.32;
  const out: Array<{ center: Vec3Tuple; radii: Vec3Tuple }> = [];
  for (let i = 0; i < n; i++) {
    const a = (alongX ? c.min[0] : c.min[2]) + seg * (i + 0.5);
    const mid = alongX ? (c.min[2] + c.max[2]) / 2 : (c.min[0] + c.max[0]) / 2;
    out.push({ center: alongX ? [a, y, mid] : [mid, y, a], radii: alongX ? [rl, rh, rw] : [rw, rh, rl] });
  }
  return out;
}

function hazeMesh(name: string, side: THREE.Side, depthTest: boolean, base: THREE.BufferGeometry, uniforms: Record<string, THREE.IUniform>): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(new Float32Array(HAZE_MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aRadii', new THREE.InstancedBufferAttribute(new Float32Array(HAZE_MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(new Float32Array(HAZE_MAX * 4), 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(HAZE_MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.instanceCount = 1;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const mat = new THREE.ShaderMaterial({
    name,
    vertexShader: HAZE_VERT,
    fragmentShader: HAZE_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest,
    side,
    fog: false,
  });
  mat.userData['noOccluderDither'] = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // After the opaque scene, with the steam (2); never a reflection card, never in a planar reflection.
  mesh.renderOrder = 2;
  mesh.userData['reflectCard'] = false;
  return mesh;
}

/** One region's hazard drawing: the haze (two draws) and the heat cards (one), under the region root. */
export class HazardView {
  readonly root = new THREE.Group();
  readonly front: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly back: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly cards: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** The region's own point and spot lights (the haze picks them up like the steam). */
  readonly lights: THREE.Light[] = [];
  private readonly system: HazardSystem;
  private readonly floorY: number;
  private readonly hazeBase: THREE.BufferGeometry;
  private readonly cardBase: THREE.PlaneGeometry;
  private readonly hazeUniforms: Record<string, THREE.IUniform>;
  private readonly cardUniforms: Record<string, THREE.IUniform>;
  private readonly unskip: Array<() => void> = [];
  /** Eased lit colour per volume id. */
  private readonly lit = new Map<string, [number, number, number]>();
  private readonly look = {
    gas: { albedo: toLinear(HAZE_LOOK.gas.albedo), glow: toLinear(HAZE_LOOK.gas.glow) },
    smoke: { albedo: toLinear(HAZE_LOOK.smoke.albedo), glow: toLinear(HAZE_LOOK.smoke.glow) },
    steam: { albedo: toLinear(HAZE_LOOK.steam.albedo), glow: toLinear(HAZE_LOOK.steam.glow) },
  };
  /** P6-014: the gas chambers' lamps and residue. */
  readonly chamberView: GasChamberView;
  /** What the last update drew (debug). */
  drawn = { front: 0, back: 0, cards: 0, ids: [] as string[] };

  constructor(parent: THREE.Object3D, system: HazardSystem, floorY: number) {
    this.system = system;
    this.floorY = floorY;
    this.root.name = 'hazards';
    // A hull a little outside the unit sphere (a detail 2 icosahedron's faces sit up to 3 percent inside it).
    this.hazeBase = new THREE.IcosahedronGeometry(1.05, 2);
    this.hazeBase.deleteAttribute('normal');
    this.hazeBase.deleteAttribute('uv');
    if (!this.hazeBase.index) {
      const n = this.hazeBase.getAttribute('position').count;
      this.hazeBase.setIndex(Array.from({ length: n }, (_, i) => i));
    }
    this.hazeUniforms = { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 } };
    this.front = hazeMesh('hazard_haze_front', THREE.FrontSide, true, this.hazeBase, this.hazeUniforms);
    this.back = hazeMesh('hazard_haze_back', THREE.BackSide, false, this.hazeBase, this.hazeUniforms);
    this.cardBase = new THREE.PlaneGeometry(1, 1);
    const cg = new THREE.InstancedBufferGeometry();
    cg.index = this.cardBase.index;
    cg.setAttribute('position', this.cardBase.getAttribute('position'));
    cg.setAttribute('uv', this.cardBase.getAttribute('uv'));
    cg.setAttribute('aCard', new THREE.InstancedBufferAttribute(new Float32Array(HEAT_MAX * 2 * 4), 4));
    cg.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(HEAT_MAX * 2 * 4), 4));
    cg.instanceCount = 1;
    cg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.cardUniforms = { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uColor: { value: new THREE.Vector3(...HEAT_LOOK.color) }, uBright: { value: 1 } };
    const cm = new THREE.ShaderMaterial({
      name: 'hazard_heat',
      vertexShader: HEAT_VERT,
      fragmentShader: HEAT_FRAG,
      uniforms: this.cardUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    cm.userData['noOccluderDither'] = true;
    this.cards = new THREE.Mesh(cg, cm);
    this.cards.name = 'hazard_heat_cards';
    this.cards.frustumCulled = false;
    this.cards.castShadow = false;
    this.cards.receiveShadow = false;
    this.cards.renderOrder = 2;
    this.cards.userData['reflectCard'] = false;
    this.root.add(this.front, this.back, this.cards);
    for (const m of [this.front, this.back, this.cards]) this.unskip.push(skipInReflections(m));
    // Until the first update every mesh draws one degenerate instance, so the load's warm up compiles all three programs.
    parent.add(this.root);
    // P6-014: the chambers' lamps (their render only lights are under the parent before the light list below is read).
    this.chamberView = new GasChamberView(parent, system.chambers);
    parent.traverse((o) => {
      const l = o as THREE.Light;
      if (((l as THREE.PointLight).isPointLight || (l as THREE.SpotLight).isSpotLight) && (l as THREE.PointLight).decay !== 1.625) this.lights.push(l);
    });
    liveViews.add(this);
  }

  private slots(): HazeSlot[] {
    const out: HazeSlot[] = [];
    for (const c of this.system.clouds) {
      const r = gasRadius(c);
      out.push({ kind: 'gas', id: c.id, center: c.pos, radii: [r, r * HAZARDS.gas.flat, r], strength: gasStrength(c), seed: hashSeed(c.id) });
    }
    // P6-014: the gas chambers' clouds (gas look), drawn while there is any gas in them.
    for (const c of this.system.chambers) {
      const d = gasDensity(gasCycleAt(c, this.system.clock));
      if (d <= 0.001) continue;
      const blobs = chamberBlobs(c, d);
      for (let i = 0; i < blobs.length; i++) {
        const b = blobs[i] as { center: Vec3Tuple; radii: Vec3Tuple };
        out.push({ kind: 'gas', id: `${c.id}#${i}`, center: b.center, radii: b.radii, strength: d, seed: hashSeed(`${c.id}#${i}`), floor: c.min[1] });
      }
    }
    if (this.system.smokeOn) {
      for (const v of this.system.smoke) {
        const albedo = v.view?.albedo !== undefined ? { albedo: toLinear(v.view.albedo) } : {};
        if (!v.steam) {
          out.push({ kind: 'smoke', id: v.id, center: v.pos, radii: v.radii, strength: v.view?.opacity ?? 1, seed: 2 + hashSeed(v.id), ...albedo });
          continue;
        }
        // P4-004: steam swells and thins: its radii and its opacity follow the cycle (a faint wisp stays at the thinnest).
        const k = this.system.thickness(v);
        out.push({ kind: 'steam', id: v.id, center: v.pos, radii: volumeRadii(v, this.system.clock), strength: (v.view?.opacity ?? 1) * (STEAM_FAINT + (1 - STEAM_FAINT) * k), seed: hashSeed(v.id), ...albedo });
      }
    }
    return out.slice(0, HAZE_MAX);
  }

  /** Per frame: which volumes draw from which side, their lit colours, the heat cards. `ease` 0..1 toward the new light. */
  update(t: number, cam: THREE.Vector3, lights: readonly SteamLight[], exposure: number, ease: number): void {
    this.chamberView.update(this.system.clock, hazardPin.on);
    (this.hazeUniforms['uCam'] as THREE.IUniform<THREE.Vector3>).value.copy(cam);
    (this.hazeUniforms['uTime'] as THREE.IUniform<number>).value = t;
    (this.cardUniforms['uCam'] as THREE.IUniform<THREE.Vector3>).value.copy(cam);
    (this.cardUniforms['uTime'] as THREE.IUniform<number>).value = t;
    const ex = Math.max(0.05, exposure);
    const slots = this.slots();
    let nf = 0;
    let nb = 0;
    const tmp: [number, number, number] = [0, 0, 0];
    const live = new Set<string>();
    for (const s of slots) {
      live.add(s.id);
      const L = this.look[s.kind];
      steamLightAt(s.center, lights, s.albedo ?? L.albedo, tmp);
      const want = [tmp[0] + L.glow[0] / ex, tmp[1] + L.glow[1] / ex, tmp[2] + L.glow[2] / ex];
      const top = Math.max(want[0] as number, want[1] as number, want[2] as number) * ex;
      const cut = top > STEAM_DISPLAY_MAX ? STEAM_DISPLAY_MAX / top : 1;
      let c = this.lit.get(s.id);
      const k = c ? ease : 1;
      if (!c) {
        c = [0, 0, 0];
        this.lit.set(s.id, c);
      }
      for (let i = 0; i < 3; i++) c[i] = (c[i] as number) + ((want[i] as number) * cut - (c[i] as number)) * k;
      const u = [(cam.x - s.center[0]) / s.radii[0], (cam.y - s.center[1]) / s.radii[1], (cam.z - s.center[2]) / s.radii[2]];
      const inside = Math.hypot(u[0] as number, u[1] as number, u[2] as number) < HAZE_INSIDE;
      const mesh = inside ? this.back : this.front;
      const i = inside ? nb++ : nf++;
      const look = HAZE_LOOK[s.kind];
      const g = mesh.geometry;
      (g.getAttribute('aCenter') as THREE.InstancedBufferAttribute).setXYZ(i, s.center[0], s.center[1], s.center[2]);
      (g.getAttribute('aRadii') as THREE.InstancedBufferAttribute).setXYZ(i, s.radii[0], s.radii[1], s.radii[2]);
      // From inside, the chord runs through the rat to the far rim (no depth to stop it at the rat): a little thinner there.
      (g.getAttribute('aParams') as THREE.InstancedBufferAttribute).setXYZW(i, look.density, s.floor ?? this.floorY, s.seed, look.alpha * s.strength * (inside ? HAZE_INSIDE_ALPHA : 1));
      (g.getAttribute('aColor') as THREE.InstancedBufferAttribute).setXYZ(i, c[0], c[1], c[2]);
    }
    for (const id of [...this.lit.keys()]) if (!live.has(id)) this.lit.delete(id);
    for (const [m, n] of [[this.front, nf], [this.back, nb]] as const) {
      const g = m.geometry;
      for (const a of ['aCenter', 'aRadii', 'aParams', 'aColor']) (g.getAttribute(a) as THREE.InstancedBufferAttribute).needsUpdate = n > 0;
      g.instanceCount = n;
      m.visible = n > 0 && hazardPin.on;
    }
    // Heat: a shimmer over the hot surface and a glow on the zone's floor, per zone.
    const cg = this.cards.geometry;
    const card = cg.getAttribute('aCard') as THREE.InstancedBufferAttribute;
    const size = cg.getAttribute('aSize') as THREE.InstancedBufferAttribute;
    let nc = 0;
    // Scene light units like the coals' emissive (not over the exposure: over it the orange tone mapped to a pale yellow).
    (this.cardUniforms['uBright'] as THREE.IUniform<number>).value = 1;
    const gain = 1;
    for (const z of this.system.heat.slice(0, HEAT_MAX)) {
      const cue = heatCue(z);
      const seed = hashSeed(z.id);
      const w = Math.max(cue.max[0] - cue.min[0], cue.max[2] - cue.min[2]);
      card.setXYZW(nc, (cue.min[0] + cue.max[0]) / 2, cue.max[1], (cue.min[2] + cue.max[2]) / 2, 0);
      size.setXYZW(nc, w * 1.15, HEAT_LOOK.shimmer, seed, HEAT_LOOK.shimmerGain * gain);
      nc++;
      if (z.floorGlow === false) continue;
      card.setXYZW(nc, (z.min[0] + z.max[0]) / 2, z.min[1] + 0.003, (z.min[2] + z.max[2]) / 2, 1);
      size.setXYZW(nc, (z.max[0] - z.min[0]) * 1.25, (z.max[2] - z.min[2]) * 1.25, seed, HEAT_LOOK.glowGain * gain);
      nc++;
    }
    card.needsUpdate = nc > 0;
    size.needsUpdate = nc > 0;
    cg.instanceCount = nc;
    this.cards.visible = nc > 0 && hazardPin.on;
    this.drawn = { front: this.front.visible ? nf : 0, back: this.back.visible ? nb : 0, cards: this.cards.visible ? nc : 0, ids: slots.map((s) => s.id) };
  }

  dispose(): void {
    liveViews.delete(this);
    this.chamberView.dispose();
    for (const u of this.unskip) u();
    this.root.removeFromParent();
    this.hazeBase.dispose();
    this.cardBase.dispose();
    for (const m of [this.front, this.back, this.cards]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

/** The hot surface of a heat zone the shimmer rises from (its `cue`, or the zone's own floor). */
export function heatCue(z: HeatZone): { min: Vec3Tuple; max: Vec3Tuple } {
  return z.cue ?? { min: z.min, max: [z.max[0], z.min[1], z.max[2]] };
}

function hashSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

const liveViews = new Set<HazardView>();

/** Debug (`region('hazards', {draw: false})`): hides every hazard drawing for a same page GPU A/B. */
export const hazardPin: { on: boolean } = { on: true };

function inScene(o: THREE.Object3D, scene: THREE.Scene): boolean {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (!p.visible) return false;
    if (p === scene) return true;
    p = p.parent;
  }
  return false;
}

const _cam = new THREE.Vector3();
const lightScratch: SteamLight[] = [];

/** Per frame (RenderSystem, beside the atmosphere): every hazard view in the scene draws its volumes and heat cues. */
export function updateHazardViews(scene: THREE.Scene, camera: THREE.Camera, f: { time: number; dt: number; exposure: number; calm: boolean; rigLights: readonly THREE.Light[] }): void {
  if (liveViews.size === 0) return;
  camera.getWorldPosition(_cam);
  const ease = 1 - Math.exp(-Math.max(0, f.dt) / (f.calm ? 1.5 : 0.08));
  for (const v of liveViews) {
    if (!inScene(v.root.parent ?? v.root, scene)) continue;
    lightScratch.length = 0;
    for (const l of v.lights) {
      const s = steamLightOf(l);
      if (s) lightScratch.push(s);
    }
    for (const l of f.rigLights) {
      const s = steamLightOf(l);
      if (s) lightScratch.push(s);
    }
    v.update(f.time, _cam, lightScratch, f.exposure, ease);
  }
}
