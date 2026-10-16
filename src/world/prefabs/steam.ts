import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { TimeOfDay, Weather } from '../../render/look';

/**
 * Steam (P2-181 the Hotaru Ramen doorway; P2B-025 one pool a region): soft camera facing puffs that rise, drift, grow, curl
 * a little and fade, all motion on the GPU from the clock. A region authors its emitters as data (`BuiltRegion.steam`: a
 * stock pot, the shop's vent, an alley exhaust hood); `SteamPool` draws every emitter of the region in ONE instanced draw.
 *
 * Lit, never flat white: each emitter's colour is its albedo lit by the region's own lights at the emitter (point and spot
 * lights with three's distance falloff, the hemisphere and the key; the follow fill and rim are left out), worked out on
 * the CPU each frame (`steamLightAt`) and eased (slowly with the no flashing setting, so a flickering tube never strobes
 * the steam). The shapes are cheap value noise: no texture. Normal alpha blending, no depth write, no fog.
 *
 * Instances are ordered so that any prefix is a fair share of every emitter (`steamOrder`): a preset's cap (`steamPuffs`)
 * is a draw count, and each puff's phase is a low discrepancy sequence, so a capped emitter still breathes evenly.
 */
export interface SteamEmitter {
  id: string;
  /** Where the puffs are born (world m). */
  pos: Vec3Tuple;
  /** Puffs on High (the pool shares the preset's cap between emitters by this). */
  count: number;
  /** Seconds a puff lives. */
  period?: number;
  /** How high a puff rises (m) and how far it drifts (m, world direction) over its life. */
  rise?: number;
  drift?: Vec3Tuple;
  /** Spread of the birth points (m). */
  spread?: number;
  /** Puff size at birth and at the end (m). */
  size?: [number, number];
  /** Peak opacity. */
  opacity?: number;
  /** The steam's albedo (linear hex) the lights fall on. Default a warm grey. */
  albedo?: number;
  /** Light it gives off itself (linear hex, display units before the exposure): a lit doorway behind the steam. */
  glow?: number;
  /** Only in these times and weathers (default always). */
  when?: { time?: readonly TimeOfDay[]; weather?: readonly Weather[] };
}

/** The nearest a light counts as being to a plume (m), and the most display light the steam takes (before the exposure). */
export const STEAM_NEAR = 0.5;
export const STEAM_DISPLAY_MAX = 0.75;

/** Emitters a pool takes (the uniform arrays). */
export const STEAM_MAX_EMITTERS = 8;

const VERT = /* glsl */ `
#define N ${STEAM_MAX_EMITTERS}
attribute vec4 aEmit;
attribute vec4 aSeed;
uniform float uTime;
uniform vec4 uA[N];
uniform vec4 uB[N];
uniform vec4 uC[N];
varying vec2 vUv;
varying float vAlpha;
varying float vRand;
varying vec3 vColor;
void main() {
  int e = int(aEmit.w + 0.5);
  vec4 A = uA[e];
  vec4 B = uB[e];
  vec4 C = uC[e];
  float life = fract(uTime / A.x + aSeed.x);
  vec3 c = aEmit.xyz + vec3(aSeed.y, 0.0, aSeed.z) * A.z * (0.5 + life) + B.xyz * life + vec3(0.0, A.y * life * (0.7 + 0.3 * life), 0.0);
  c.x += sin(life * 5.0 + aSeed.w * 6.2832) * 0.05 * life;
  c.z += cos(life * 4.0 + aSeed.w * 4.0) * 0.03 * life;
  float size = mix(B.w, C.w, sqrt(life));
  vec4 mv = viewMatrix * vec4(c, 1.0);
  float a = aSeed.w * 6.2832 + life * 0.9;
  mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * size;
  gl_Position = projectionMatrix * mv;
  vUv = uv;
  vRand = aSeed.w;
  vColor = C.rgb;
  vAlpha = A.w * smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.45, 1.0, life));
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying float vAlpha;
varying float vRand;
varying vec3 vColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 q = vUv - 0.5;
  float r = length(q) * 2.0;
  vec2 w = vUv * 2.6 + vec2(vRand * 17.0, uTime * 0.05);
  float n = noise(w) * 0.6 + noise(w * 2.3 + 3.1) * 0.4;
  float m = 1.0 - smoothstep(0.15, 1.0, r + (n - 0.5) * 0.7);
  float a = m * m * vAlpha;
  // Thicker parts read a little brighter (more steam scatters the light), thin edges a little darker.
  gl_FragColor = vec4(vColor * (0.8 + 0.4 * n), a);
}
`;

/** Radical inverse in base 2 (a low discrepancy phase for puff `i`). */
export function vanDerCorput(i: number): number {
  let n = i >>> 0;
  let r = 0;
  let f = 0.5;
  while (n > 0) {
    if (n & 1) r += f;
    n >>>= 1;
    f *= 0.5;
  }
  return r;
}

/**
 * The draw order of every puff (emitter index, its puff index): sorted by the puff's rank in its emitter, so the first `n`
 * of the pool give each emitter about its share of `n`.
 */
export function steamOrder(counts: readonly number[]): Array<{ e: number; i: number }> {
  const all: Array<{ e: number; i: number; k: number }> = [];
  counts.forEach((c, e) => {
    for (let i = 0; i < c; i++) all.push({ e, i, k: (i + 0.5) / c });
  });
  all.sort((a, b) => a.k - b.k || a.e - b.e);
  return all.map(({ e, i }) => ({ e, i }));
}

/** Whether an emitter shows in this time and weather. */
export function steamOn(e: SteamEmitter, time: TimeOfDay, weather: Weather): boolean {
  if (e.when?.time && !e.when.time.includes(time)) return false;
  if (e.when?.weather && !e.when.weather.includes(weather)) return false;
  return true;
}

/** A light the steam picks up, in the terms three shades a Lambert surface with (candela, linear colour). */
export interface SteamLight {
  kind: 'point' | 'spot' | 'hemi' | 'dir';
  pos: Vec3Tuple;
  color: [number, number, number];
  intensity: number;
  distance: number;
  decay: number;
  /** Spot: the cone's axis (unit, from the light), cos of the angle and of the inner angle. Hemi: the ground colour. */
  axis?: Vec3Tuple;
  cosOuter?: number;
  cosInner?: number;
  ground?: [number, number, number];
}

/**
 * The light on a puff at `p` (pure): three's distance attenuation for point and spot lights (1 / max(d^decay, 0.01) times the
 * cutoff window), a spot's cone, a soft 0.6 share for the puff's facing; the hemisphere at its middle and 0.4 of the key.
 * Times the albedo over pi (a Lambert surface), so it is what a white card at the puff would show before the exposure.
 */
export function steamLightAt(p: Vec3Tuple, lights: readonly SteamLight[], albedo: [number, number, number], out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const l of lights) {
    if (!(l.intensity > 0)) continue;
    let k: number;
    if (l.kind === 'hemi') {
      const gr = l.ground ?? [0, 0, 0];
      r += (l.color[0] * 0.6 + gr[0] * 0.4) * l.intensity;
      g += (l.color[1] * 0.6 + gr[1] * 0.4) * l.intensity;
      b += (l.color[2] * 0.6 + gr[2] * 0.4) * l.intensity;
      continue;
    }
    if (l.kind === 'dir') {
      k = l.intensity * 0.4;
    } else {
      const dx = p[0] - l.pos[0];
      const dy = p[1] - l.pos[1];
      const dz = p[2] - l.pos[2];
      // A plume spreads over half a metre or so: no part of it sits closer to a lamp than that (a lamp right by a vent
      // would light it as a white blob).
      const d = Math.max(STEAM_NEAR, Math.sqrt(dx * dx + dy * dy + dz * dz));
      let att = 1 / Math.max(Math.pow(d, l.decay), 0.01);
      if (l.distance > 0) {
        const q = Math.min(1, Math.max(0, 1 - Math.pow(d / l.distance, 4)));
        att *= q * q;
      }
      if (l.kind === 'spot' && l.axis) {
        const c = (dx * l.axis[0] + dy * l.axis[1] + dz * l.axis[2]) / d;
        const lo = l.cosOuter ?? 0;
        const hi = Math.max(lo + 1e-4, l.cosInner ?? 1);
        const s = Math.min(1, Math.max(0, (c - lo) / (hi - lo)));
        att *= s * s * (3 - 2 * s);
      }
      k = l.intensity * att * 0.6;
    }
    r += l.color[0] * k;
    g += l.color[1] * k;
    b += l.color[2] * k;
  }
  out[0] = (r * albedo[0]) / Math.PI;
  out[1] = (g * albedo[1]) / Math.PI;
  out[2] = (b * albedo[2]) / Math.PI;
  return out;
}

const _v = new THREE.Vector3();
const _t = new THREE.Vector3();

/** A three light as a `SteamLight` now (its world position, colour and intensity), or null for one the steam ignores. */
export function steamLightOf(l: THREE.Light, out?: SteamLight): SteamLight | null {
  if (!l.visible) return null;
  const c = l.color;
  const o = out ?? { kind: 'point', pos: [0, 0, 0], color: [0, 0, 0], intensity: 0, distance: 0, decay: 2 };
  o.color = [c.r, c.g, c.b];
  o.intensity = l.intensity;
  l.getWorldPosition(_v);
  o.pos = [_v.x, _v.y, _v.z];
  if ((l as THREE.HemisphereLight).isHemisphereLight) {
    const gc = (l as THREE.HemisphereLight).groundColor;
    o.kind = 'hemi';
    o.ground = [gc.r, gc.g, gc.b];
    return o;
  }
  if ((l as THREE.DirectionalLight).isDirectionalLight) {
    o.kind = 'dir';
    return o;
  }
  const pl = l as THREE.PointLight | THREE.SpotLight;
  o.distance = pl.distance;
  o.decay = pl.decay;
  if ((l as THREE.SpotLight).isSpotLight) {
    const s = l as THREE.SpotLight;
    s.target.getWorldPosition(_t);
    _t.sub(_v).normalize();
    o.kind = 'spot';
    o.axis = [_t.x, _t.y, _t.z];
    o.cosOuter = Math.cos(s.angle);
    o.cosInner = Math.cos(s.angle * (1 - s.penumbra));
    return o;
  }
  if ((l as THREE.PointLight).isPointLight) {
    o.kind = 'point';
    return o;
  }
  return null;
}

const toLinear = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** One region's steam: every emitter in one instanced draw under the region root. */
export class SteamPool {
  readonly emitters: readonly SteamEmitter[];
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Puffs on High (every emitter's count). */
  readonly total: number;
  /** Emitter index of each instance in draw order. */
  private readonly emitterOf: Int16Array;
  private readonly base: THREE.PlaneGeometry;
  private readonly uA: THREE.Vector4[];
  private readonly uB: THREE.Vector4[];
  private readonly uC: THREE.Vector4[];
  /** Each emitter's eased lit colour and level (0: off in this weather or time). */
  private readonly lit: Array<[number, number, number]>;
  private readonly level: number[];
  private readonly albedo: Array<[number, number, number]>;
  private readonly glow: Array<[number, number, number]>;
  private fresh = true;
  /** Puffs drawn by the last update (instances) and how many of them belong to an emitter that is on. */
  drawn = 0;
  live = 0;

  constructor(root: THREE.Object3D, emitters: readonly SteamEmitter[], seed = 1) {
    this.emitters = emitters.slice(0, STEAM_MAX_EMITTERS);
    const counts = this.emitters.map((e) => Math.max(1, Math.round(e.count)));
    const order = steamOrder(counts);
    this.total = order.length;
    this.emitterOf = new Int16Array(order.map((o) => o.e));
    this.base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = this.base.index;
    geo.setAttribute('position', this.base.getAttribute('position'));
    geo.setAttribute('uv', this.base.getAttribute('uv'));
    const emit = new Float32Array(this.total * 4);
    const seeds = new Float32Array(this.total * 4);
    let s = (seed * 9301 + 49297) % 233280;
    const rnd = (): number => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    order.forEach(({ e, i }, k) => {
      const em = this.emitters[e] as SteamEmitter;
      emit.set([em.pos[0], em.pos[1], em.pos[2], e], k * 4);
      seeds.set([vanDerCorput(i + 1) + rnd() * 0.02, rnd() * 2 - 1, rnd() * 2 - 1, rnd()], k * 4);
    });
    geo.setAttribute('aEmit', new THREE.InstancedBufferAttribute(emit, 4));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = this.total;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const v4 = (): THREE.Vector4[] => Array.from({ length: STEAM_MAX_EMITTERS }, () => new THREE.Vector4());
    this.uA = v4();
    this.uB = v4();
    this.uC = v4();
    this.emitters.forEach((e, i) => {
      const size = e.size ?? [0.15, 0.5];
      const d = e.drift ?? [0, 0, 0.3];
      this.uA[i]!.set(e.period ?? 4.5, e.rise ?? 0.8, e.spread ?? 0.2, 0);
      this.uB[i]!.set(d[0], d[1], d[2], size[0]);
      this.uC[i]!.set(0, 0, 0, size[1]);
    });
    this.lit = this.emitters.map(() => [0, 0, 0]);
    this.level = this.emitters.map(() => 1);
    this.albedo = this.emitters.map((e) => toLinear(e.albedo ?? 0xd8d2c8));
    this.glow = this.emitters.map((e) => (e.glow === undefined ? [0, 0, 0] : toLinear(e.glow)));
    const mat = new THREE.ShaderMaterial({
      name: 'SteamPool',
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uA: { value: this.uA }, uB: { value: this.uB }, uC: { value: this.uC } },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    mat.userData['noOccluderDither'] = true;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'steam';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    // Drawn after the opaque scene and the rain's own sorting; it never blocks the camera or a probe (no collider).
    this.mesh.renderOrder = 2;
    this.mesh.userData['reflectCard'] = false;
    root.add(this.mesh);
  }

  /** Puffs of the first `n` instances whose emitter is on. */
  private liveOf(n: number): number {
    let c = 0;
    for (let k = 0; k < n; k++) if ((this.level[this.emitterOf[k] as number] as number) > 0) c++;
    return c;
  }

  /**
   * Per frame: the clock, how many puffs draw (`cap`), each emitter on or off for the look and its light now. `ease` is the
   * share of the way to the new light this frame (1: at once).
   */
  update(t: number, cap: number, time: TimeOfDay, weather: Weather, lights: readonly SteamLight[], exposure: number, ease: number): void {
    const n = Math.max(0, Math.min(this.total, Math.floor(cap)));
    this.mesh.geometry.instanceCount = n;
    this.drawn = n;
    (this.mesh.material.uniforms['uTime'] as { value: number }).value = t;
    const k = this.fresh ? 1 : Math.min(1, Math.max(0, ease));
    this.fresh = false;
    const tmp: [number, number, number] = [0, 0, 0];
    this.emitters.forEach((e, i) => {
      const on = steamOn(e, time, weather) ? 1 : 0;
      this.level[i] = on;
      steamLightAt(e.pos, lights, this.albedo[i] as [number, number, number], tmp);
      const g = this.glow[i] as [number, number, number];
      const ex = Math.max(0.05, exposure);
      const L = this.lit[i] as [number, number, number];
      // Never brighter than STEAM_DISPLAY_MAX on screen (its hue kept): steam is a soft grey, not a light.
      const want = [(tmp[0] as number) + (g[0] as number) / ex, (tmp[1] as number) + (g[1] as number) / ex, (tmp[2] as number) + (g[2] as number) / ex];
      const top = Math.max(want[0] as number, want[1] as number, want[2] as number) * ex;
      const cut = top > STEAM_DISPLAY_MAX ? STEAM_DISPLAY_MAX / top : 1;
      for (let c = 0; c < 3; c++) L[c] = (L[c] as number) + ((want[c] as number) * cut - (L[c] as number)) * k;
      this.uA[i]!.w = on * (e.opacity ?? 0.3);
      this.uC[i]!.x = L[0];
      this.uC[i]!.y = L[1];
      this.uC[i]!.z = L[2];
    });
    this.live = this.liveOf(n);
  }

  /** Each emitter's lit colour now (linear, before the exposure) and whether it is on (debug). */
  probe(): Array<{ id: string; on: boolean; color: [number, number, number] }> {
    return this.emitters.map((e, i) => ({ id: e.id, on: (this.level[i] as number) > 0, color: (this.lit[i] as [number, number, number]).map((v) => Math.round(v * 1e4) / 1e4) as [number, number, number] }));
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.base.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
