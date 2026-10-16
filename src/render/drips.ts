import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import type { SfxId } from '../assets/ids.generated';
import type { Weather } from './look';

/**
 * Drips (P2B-025, the Chapter 1 slice of P2-083): authored leaks (`BuiltRegion.drips`: a broken roof pane, a gutter, an AC
 * unit's drip pan, a pipe joint) that let drops fall to a landing, where a small splash ring spreads; in heavy rain a leak
 * may run as a steady trickle. Render only (no collider, no light): the timing is pure (`dripLaneAt`, `dripLandingsIn`), so
 * the drawn drops (`DripSet`, one instanced draw a region) and the drip sounds (`sfx_drip_*`, played by the region runtime on
 * the sim step at each landing) agree.
 *
 * A leak has up to `DRIP_LANES_MAX` lanes (drops falling side by side, scattered within `spread`); each lane releases a drop
 * every 1 / (rate / lanes) seconds at its own phase (a hash of the id), the drop falls under gravity for sqrt(2 h / g) and
 * a ring spreads for `DRIP_RING_SEC` where it lands. Never Math.random: phases and lane offsets come from the id.
 */

export type DripWeather = 'any' | 'wet' | 'heavy';

export interface DripEmitter {
  id: string;
  /** Where the drops let go (world m). */
  pos: Vec3Tuple;
  /** Fall from `pos` to the landing (m). */
  height: number;
  /** Drops a second, all lanes together, in rain (or any weather for an `any` leak). */
  rate: number;
  /** When it drips: `any` weather (a leaking pipe, the default), `wet` in rain and heavier, `heavy` in heavy rain and storm. */
  weather?: DripWeather;
  /** Rate factor in rain, heavy rain and storm (default 1: a leak fed from above drips faster when it rains). */
  rain?: number;
  /** Rate factor in heavy rain and storm, on top of `rain` (default 1). */
  heavy?: number;
  /** Lanes falling side by side (1 to 3, default 1), scattered within `spread` m of `pos` (default 0). */
  lanes?: number;
  spread?: number;
  /** Lanes that drip in plain rain (default all); heavy rain and storm use every lane. */
  lanesRain?: number;
  /** Full splash ring radius (m, default 0.03). */
  ring?: number;
  /** A steady trickle from the leak to the landing in this weather (none by default). */
  stream?: DripWeather;
  /** Factors read every frame and step: on the rate (the den's flood) and on the ring size. Default 1. */
  scale?: () => number;
  ringScale?: () => number;
  /** A sound at each landing (`sfx_drip_*`), heard within `hear` m of the rat (default 4). */
  sfx?: SfxId;
  hear?: number;
}

export const DRIP_LANES_MAX = 3;
/** How long a splash ring spreads after a landing (s). */
export const DRIP_RING_SEC = 0.4;
/** Floats per instance in each of the two instance attributes. */
const STRIDE = 4;
const G = 9.81;

/** Instance kinds (attribute `iA.w`). */
export const DRIP_KIND = { drop: 0, ring: 1, stream: 2 } as const;

export function hashDrip(s: string, n = 0): number {
  let h = 2166136261 ^ Math.imul(n + 1, 0x9e3779b1);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const isHeavy = (w: Weather): boolean => w === 'heavy_rain' || w === 'storm';
const isWet = (w: Weather): boolean => w === 'rain' || isHeavy(w);

/** Whether a leak with this condition drips in `weather`. */
export function dripWeatherOk(cond: DripWeather | undefined, weather: Weather): boolean {
  const c = cond ?? 'any';
  return c === 'any' || (c === 'wet' ? isWet(weather) : isHeavy(weather));
}

export const dripFall = (e: Pick<DripEmitter, 'height'>): number => Math.sqrt((2 * Math.max(0.001, e.height)) / G);

/** Lanes dripping now (0 when the weather is off). */
export function dripLaneCount(e: DripEmitter, weather: Weather): number {
  if (!dripWeatherOk(e.weather, weather)) return 0;
  const all = Math.max(1, Math.min(DRIP_LANES_MAX, Math.round(e.lanes ?? 1)));
  return isHeavy(weather) ? all : Math.max(1, Math.min(all, Math.round(e.lanesRain ?? all)));
}

/** Drops a second of one lane now (0: off). */
export function dripLaneRate(e: DripEmitter, weather: Weather): number {
  const n = dripLaneCount(e, weather);
  if (n === 0) return 0;
  const k = (isWet(weather) ? (e.rain ?? 1) : 1) * (isHeavy(weather) ? (e.heavy ?? 1) : 1) * Math.max(0, e.scale ? e.scale() : 1);
  return (Math.max(0, e.rate) * k) / Math.max(1, e.lanes ?? 1);
}

/** Lane `j`'s offset from `pos` across the floor (m). */
export function dripLaneOffset(e: DripEmitter, j: number): [number, number] {
  if (j === 0 || !(e.spread && e.spread > 0)) return [0, 0];
  const a = hashDrip(e.id, 10 + j) * Math.PI * 2;
  const r = e.spread * (0.55 + 0.45 * hashDrip(e.id, 20 + j));
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** Drops a lane can show at once (falling or as a spreading ring): a fast lane has several drops in the air. */
export const DRIP_LANE_DEPTH = 4;

export interface DripLaneState {
  /** Falling drops: 0 at the leak to 1 at the landing (newest first). */
  falls: number[];
  /** Spreading splash rings: 0 just landed to 1 gone. */
  rings: number[];
}

/** What lane `j` shows at time `t` with `laneRate` drops a second (pure): every drop released in the last fall plus ring time. */
export function dripLaneAt(e: DripEmitter, j: number, t: number, laneRate: number): DripLaneState {
  const out: DripLaneState = { falls: [], rings: [] };
  if (!(laneRate > 0) || !Number.isFinite(t)) return out;
  const P = 1 / laneRate;
  const F = dripFall(e);
  const u = t / P + hashDrip(e.id, j);
  const k = Math.floor(u);
  const tau = (u - k) * P;
  // Release k - m happened `tau + m P` ago (releases from k = 0 on).
  for (let m = 0; m < DRIP_LANE_DEPTH && m <= k; m++) {
    const age = tau + m * P;
    if (age < F) out.falls.push(age / F);
    else if (age - F < DRIP_RING_SEC) out.rings.push((age - F) / DRIP_RING_SEC);
    else break;
  }
  return out;
}

export interface DripLanding {
  id: string;
  t: number;
  lane: number;
  pos: Vec3Tuple;
}

/** Every landing in (t0, t1] of a leak in `weather` (at most `max`), for the sound at each splash. */
export function dripLandingsIn(e: DripEmitter, weather: Weather, t0: number, t1: number, max = 8): DripLanding[] {
  const out: DripLanding[] = [];
  if (!(t1 > t0)) return out;
  const rate = dripLaneRate(e, weather);
  if (!(rate > 0)) return out;
  const P = 1 / rate;
  const F = dripFall(e);
  const n = dripLaneCount(e, weather);
  for (let j = 0; j < n && out.length < max; j++) {
    const ph = hashDrip(e.id, j);
    // Releases at (k - ph) P, landings F later; k counts from 1 (no landing before the first release).
    const k0 = Math.max(1, Math.floor((t0 - F) / P + ph) + 1);
    const k1 = Math.floor((t1 - F) / P + ph);
    for (let k = k0; k <= k1 && out.length < max; k++) {
      const [dx, dz] = dripLaneOffset(e, j);
      out.push({ id: e.id, t: (k - ph) * P + F, lane: j, pos: [e.pos[0] + dx, e.pos[1] - e.height, e.pos[2] + dz] });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Instances one leak can draw at most (a drop and a ring a lane, the trickle and its ring). */
export function dripInstanceMax(e: DripEmitter): number {
  return Math.max(1, Math.min(DRIP_LANES_MAX, Math.round(e.lanes ?? 1))) * DRIP_LANE_DEPTH + (e.stream ? 2 : 0);
}

/** The drop's drawn streak: motion blur over about a frame and a half, never above the leak. */
export function dropStreak(e: DripEmitter, fall: number): { y: number; len: number } {
  const F = dripFall(e);
  const tau = fall * F;
  const y = e.pos[1] - 0.5 * G * tau * tau;
  const len = Math.min(Math.max(0.012, G * tau * 0.025), 0.13, e.pos[1] - y + 0.006);
  return { y, len };
}

/**
 * Writes the instances live at `t` into `a` and `b` (two vec4 per instance: position and kind; width or radius, length,
 * alpha, seed) and returns how many. Over `cap`, the ones nearest `cam` are kept.
 */
export function dripInstances(emitters: readonly DripEmitter[], weather: Weather, t: number, cap: number, cam: Vec3Tuple, a: Float32Array, b: Float32Array): number {
  const live: Array<{ a: number[]; b: number[]; d: number }> = [];
  for (const e of emitters) {
    const lanes = dripLaneCount(e, weather);
    const rate = dripLaneRate(e, weather);
    const ringR = (e.ring ?? 0.03) * Math.max(0, e.ringScale ? e.ringScale() : 1);
    const floorY = e.pos[1] - e.height + 0.003;
    const d = Math.hypot(e.pos[0] - cam[0], floorY - cam[1], e.pos[2] - cam[2]);
    for (let j = 0; j < lanes; j++) {
      const s = dripLaneAt(e, j, t, rate);
      const [dx, dz] = dripLaneOffset(e, j);
      const x = e.pos[0] + dx;
      const z = e.pos[2] + dz;
      for (const f of s.falls) {
        const st = dropStreak(e, f);
        live.push({ a: [x, st.y, z, DRIP_KIND.drop], b: [0.0045, st.len, 0.85, hashDrip(e.id, 30 + j)], d });
      }
      for (const r of s.rings) live.push({ a: [x, floorY, z, DRIP_KIND.ring], b: [ringR * (0.15 + 0.85 * Math.sqrt(r)), 0, (1 - r) * 0.5, 0], d });
    }
    if (e.stream && dripWeatherOk(e.stream, weather)) {
      live.push({ a: [e.pos[0], floorY, e.pos[2], DRIP_KIND.stream], b: [0.0032, e.height, 0.34, hashDrip(e.id, 40)], d });
      const u = t * 2.6 + hashDrip(e.id, 41);
      const s = u - Math.floor(u);
      live.push({ a: [e.pos[0], floorY, e.pos[2], DRIP_KIND.ring], b: [ringR * 0.8 * (0.3 + 0.7 * Math.sqrt(s)), 0, (1 - s) * 0.45, 0], d });
    }
  }
  if (live.length > cap) live.sort((p, q) => p.d - q.d);
  const n = Math.min(cap, live.length, Math.floor(a.length / STRIDE), Math.floor(b.length / STRIDE));
  for (let i = 0; i < n; i++) {
    const l = live[i] as (typeof live)[number];
    a.set(l.a, i * STRIDE);
    b.set(l.b, i * STRIDE);
  }
  return n;
}

const VERT = /* glsl */ `
attribute vec4 iA;
attribute vec4 iB;
uniform float uPx;
varying vec2 vUv;
varying float vKind;
varying float vAlpha;
varying float vLen;
varying float vSeed;
void main() {
  vec3 base = iA.xyz;
  float kind = iA.w;
  vec3 pos;
  float alpha = iB.z;
  if (kind > 0.5 && kind < 1.5) {
    // A splash ring, flat on the floor (the quad's +y runs to -z so it faces up).
    pos = base + vec3(position.x, 0.0, -position.y) * (2.0 * iB.x);
  } else {
    // A drop or a trickle: a vertical streak from base.y up by its length, turned to the camera; never under about a
    // pixel and a half wide (a 3.5 mm drop 8 m away), its alpha thinned by as much.
    vec3 toCam = cameraPosition - base;
    float dist = length(toCam);
    toCam.y = 0.0;
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(toCam + vec3(1e-5, 0.0, 0.0))));
    float w = max(iB.x, dist * 1.5 / uPx);
    alpha *= iB.x / w;
    pos = base + right * position.x * w + vec3(0.0, (position.y + 0.5) * iB.y, 0.0);
  }
  vUv = uv;
  vKind = kind;
  vAlpha = alpha;
  vLen = iB.y;
  vSeed = iB.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
varying vec2 vUv;
varying float vKind;
varying float vAlpha;
varying float vLen;
varying float vSeed;
void main() {
  float a;
  if (vKind > 0.5 && vKind < 1.5) {
    float d = length(vUv - 0.5) * 2.0;
    a = smoothstep(0.7, 0.88, d) * (1.0 - smoothstep(0.9, 1.0, d));
  } else {
    float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
    if (vKind < 0.5) {
      // The drop: a bright head at the bottom, its blur trailing up.
      a = across * (smoothstep(0.0, 0.08, vUv.y) * mix(1.0, 0.3, vUv.y));
    } else {
      // A trickle: beads running down it.
      float s = fract(vUv.y * vLen * 9.0 + uTime * 3.1 + vSeed * 7.0);
      a = across * (0.55 + 0.45 * smoothstep(0.2, 0.5, s) * (1.0 - smoothstep(0.5, 0.9, s))) * smoothstep(0.0, 0.03, vUv.y);
    }
  }
  gl_FragColor = vec4(uColor, a * vAlpha);
}
`;

/** One region's drips: one instanced draw under the region root, instances written each frame (a few dozen at most). */
export class DripSet {
  readonly emitters: readonly DripEmitter[];
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Instances this region can draw at most (every lane's drop and ring, the trickles). */
  readonly max: number;
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly base: THREE.PlaneGeometry;
  /** Instances drawn by the last update. */
  live = 0;

  constructor(root: THREE.Object3D, emitters: readonly DripEmitter[], highCap: number) {
    this.emitters = emitters;
    this.max = Math.max(1, Math.min(highCap, emitters.reduce((n, e) => n + dripInstanceMax(e), 0)));
    this.base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = this.base.index;
    geo.setAttribute('position', this.base.getAttribute('position'));
    geo.setAttribute('uv', this.base.getAttribute('uv'));
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.max * STRIDE), STRIDE);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(this.max * STRIDE), STRIDE);
    this.a.setUsage(THREE.DynamicDrawUsage);
    this.b.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', this.a);
    geo.setAttribute('iB', this.b);
    // One instance from the start (a ring of zero alpha at the first leak), so the load's warm up compiles and draws it.
    const p = emitters[0]?.pos ?? [0, 0, 0];
    this.a.array.set([p[0], p[1], p[2], DRIP_KIND.ring], 0);
    geo.instanceCount = 1;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const mat = new THREE.ShaderMaterial({
      name: 'Drips',
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uColor: { value: new THREE.Color(0xcfe4ff) }, uTime: { value: 0 }, uPx: { value: 600 } },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    mat.userData['noOccluderDither'] = true;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'drips';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 9;
    this.mesh.userData['reflectCard'] = false;
    root.add(this.mesh);
  }

  /** Per frame: the live instances at `t` (capped), their colour (display light over the exposure) and pixel scale. */
  update(t: number, weather: Weather, cap: number, cam: Vec3Tuple, color: THREE.Color, pxScale: number): void {
    const n = dripInstances(this.emitters, weather, t, Math.min(cap, this.max), cam, this.a.array as Float32Array, this.b.array as Float32Array);
    this.live = n;
    const geo = this.mesh.geometry;
    geo.instanceCount = n;
    if (n > 0) {
      this.a.clearUpdateRanges();
      this.b.clearUpdateRanges();
      this.a.addUpdateRange(0, n * STRIDE);
      this.b.addUpdateRange(0, n * STRIDE);
      this.a.needsUpdate = true;
      this.b.needsUpdate = true;
    }
    const u = this.mesh.material.uniforms;
    (u['uColor']!.value as THREE.Color).copy(color);
    u['uTime']!.value = t;
    u['uPx']!.value = pxScale;
  }

  /** The live instances (debug): kind, position and size, alpha. */
  probe(): Array<{ kind: string; pos: [number, number, number]; size: number; len: number; alpha: number }> {
    const a = this.a.array as Float32Array;
    const b = this.b.array as Float32Array;
    const names = ['drop', 'ring', 'stream'];
    const r = (n: number): number => Math.round(n * 1000) / 1000;
    return Array.from({ length: this.live }, (_, i) => ({ kind: names[a[i * 4 + 3] as number] ?? '?', pos: [r(a[i * 4] as number), r(a[i * 4 + 1] as number), r(a[i * 4 + 2] as number)], size: r(b[i * 4] as number), len: r(b[i * 4 + 1] as number), alpha: r(b[i * 4 + 2] as number) }));
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.base.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
