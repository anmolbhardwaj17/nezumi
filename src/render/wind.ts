import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WEATHER_PRESETS, type Weather } from './look';

/**
 * Wind on cloth and paper (P2B-027, the Chapter 1 slice of P7-084): one wind value per region, with seeded gusts, drives a
 * cheap sway of the noren, the alley laundry, the arcade's paper lanterns, awning valances, the den stall's cloth and torn
 * flyers on the walls.
 *
 * Strength: the weather's `wind` (`WEATHER_PRESETS`: clear 0.1, rain 0.25, heavy rain 0.5, storm 0.9) times the region's
 * exposure (`WIND_REGION_SCALE`: the open roofs 1.2, the open alley 1, the arcade under its roof 0.8, the lane under the tracks 0.5, the shrine's hilltop in its cedars 0.6, the kitchen 0.12, the den 0.1). Gusts are a
 * bounded, seeded sum of slow sines (`windGust`), the same numbers the rain ambience loops are scaled by (`windRainGain`,
 * the mixer's `gust` dep), so a gust that swings the laundry also swells the rain.
 *
 * Render only: nothing here moves a collider, a balance line, a swing point or a climbable (the climbable towel and the
 * laundry rope are not in any wind mesh). Most sway is a vertex shader patch (`useWindSway`) on one merged mesh a region
 * whose vertices carry a hinge (`aWindPivot`, `aWindDown`) and a swing direction (`aWindAxis`); the lanterns turn their
 * instance matrices on the CPU (`WindSet.addSwayer`). No new draw call per object. Reduced motion halves the amplitude;
 * Low keeps the sway and steps it at 30 Hz. Stepped by the region's update on its visual clock (`region('visualClock')`
 * holds it). Probe: `region('wind')`.
 */

type V3 = [number, number, number];

/** How exposed each region is to the wind (open alley 1). Others (debug regions, connectors) use `WIND_DEFAULT_SCALE`. */
export const WIND_REGION_SCALE: Readonly<Record<string, number>> = { rooftops: 1.2, back_alley: 1, shotengai: 0.8, inari_shrine: 0.6, gadoshita: 0.5, ramen_kitchen: 0.12, den: 0.1 };
export const WIND_DEFAULT_SCALE = 0.3;
/** Radians of sway per unit of wind strength for a stiffness 1 cloth (before the gust envelope). */
export const WIND_SWAY_RAD = 0.5;
/** The rain loops' gain swings by at most this share either way with the gust. */
export const WIND_RAIN_SWING = 0.18;
/** Low steps the wind at this rate. */
export const WIND_LOW_HZ = 30;

/** Set each frame by RenderSystem (the live weather, reduced motion, the Low preset). `force*` are debug overrides. */
export const windEnv: { weather: string | null; reduced: boolean; low: boolean; forceReduced: boolean | null } = { weather: null, reduced: false, low: false, forceReduced: null };

/**
 * P4-005 wind gusts (`systems/gusts.ts`): the region runtime sets `at` while a region with gust zones is loaded; it returns
 * the gust near the rat now (`snap` through the 1.0 s warning, `gust` the push envelope, both 0..1 and faded with the
 * distance from the zone). A `WindSet` adds it on top of the region's own wind: the cloth cracks out at the warning and
 * leans hard in the push. Render only, like the rest of the wind.
 */
export const windGustSync: { at: (() => { snap: number; gust: number } | null) | null } = { at: null };
/** The gust's extra sway (rad for a stiffness 1 cloth) and lean at full boost, and how much faster the swing clock runs. */
export const WIND_GUST_BOOST = { amp: 0.32, lean: 0.55, rate: 2.4, flutter: 0.6, attack: 0.05, release: 0.4 } as const;

/** A region's exposure. */
export function windRegionScale(region: string): number {
  return WIND_REGION_SCALE[region] ?? WIND_DEFAULT_SCALE;
}

/** The weather's base wind (calm < rain < heavy rain < storm). */
export function windBase(weather: string): number {
  return WEATHER_PRESETS[weather as Weather]?.wind ?? WEATHER_PRESETS.clear.wind;
}

/** The steady wind strength of a region in a weather (before gusts). */
export function windStrength(weather: string, region: string): number {
  return windBase(weather) * windRegionScale(region);
}

/** A 32 bit string hash (FNV-1a), the seed of a region's gusts. */
export function windSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A seeded 0..1 number from an integer seed and a slot (no Math.random). */
export function windHash01(seed: number, slot: number): number {
  let x = (seed ^ Math.imul(slot + 1, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

const GUST_TERMS: ReadonlyArray<readonly [number, number]> = [
  // [frequency Hz, weight]: a slow swell, a gust every few seconds, a little chop. Weights sum to 1.
  [0.047, 0.45],
  [0.13, 0.35],
  [0.37, 0.2],
];

/** The gust envelope 0..1 at time `t` (s): deterministic from the seed, bounded, smooth. */
export function windGust(t: number, seed: number): number {
  let g = 0;
  GUST_TERMS.forEach(([f, w], i) => {
    g += w * (0.5 + 0.5 * Math.sin(2 * Math.PI * f * t + 2 * Math.PI * windHash01(seed, i)));
  });
  g = Math.min(1, Math.max(0, g));
  // Sharpen toward lulls and gusts (still 0..1).
  return g * g * (3 - 2 * g);
}

/** The rain ambience loops' gain factor for a gust (1 at the mean, up to 1 +- `WIND_RAIN_SWING`). */
export function windRainGain(gust: number): number {
  return 1 + WIND_RAIN_SWING * (2 * Math.min(1, Math.max(0, gust)) - 1);
}

/** The rain loops' gain factor in a region at sim time `t` (the audio mixer's `gust` dep). */
export function windRainGainAt(region: string, t: number): number {
  return windRainGain(windGust(t, windSeed(region)));
}

/** What the sway shader and the CPU swayers read each step. */
export interface WindState {
  /** The swing clock (s of sway phase; runs faster in stronger wind). */
  time: number;
  /** The swing amplitude (rad for a stiffness 1 cloth). */
  amp: number;
  /** The steady lean in the gust (rad for a stiffness 1 cloth). */
  lean: number;
  /** The share of the fast flutter in the swing (0..1). */
  flutter: number;
  strength: number;
  gust: number;
}

/** The wind state at `t` for a strength and a seed; `reduced` halves the amplitude. Pure (tests, the probe). */
export function windStateAt(t: number, strength: number, seed: number, reduced: boolean): WindState {
  const gust = windGust(t, seed);
  const k = reduced ? 0.5 : 1;
  const amp = WIND_SWAY_RAD * strength * (0.45 + 0.55 * gust) * k;
  return { time: t * (0.9 + 1.6 * strength), amp, lean: 0.35 * amp * gust, flutter: Math.min(0.6, 0.25 + 0.4 * strength), strength, gust };
}

/** A hinge for one swaying piece: it turns about the line through `pivot`, its far part (along `down`) swings along `axis`. */
export interface WindTag {
  pivot: V3;
  /** Unit direction from the hinge into the cloth (hanging cloth: [0, -1, 0]). */
  down?: V3;
  /** Swing direction (unit) times the piece's stiffness (light cloth 1, a heavy noren 0.7, wet paper 0.4). */
  axis: V3;
  /** Phase (rad): each piece is out of step with the next. */
  phase: number;
  /** True: it only swings out along `axis` (a flyer off a wall, a valance off its frame), never back past rest. */
  oneSided?: boolean;
  /** True: a wave runs down it (finely divided cloth only); otherwise it turns rigidly about its hinge. */
  ripple?: boolean;
}

/**
 * The swing angle of a piece at a hinge distance `d` (the shader's `windAngle`, mirrored for tests and the probe). A
 * `ripple` piece bends (a wave runs down it: only for finely divided cloth like the noren panels); any other piece turns
 * rigidly about its hinge, so coarse boxes (a shirt with its print and collar on it) keep their layers in place.
 */
export function windAngle(s: WindState, phase: number, d: number, stiffness: number, oneSided: boolean, ripple = false): number {
  const sw = (1 - s.flutter) * Math.sin(s.time * 1.3 + phase) + s.flutter * Math.sin(s.time * 3.1 + phase * 1.7 - (ripple ? d * 7 : 0));
  const v = oneSided ? 0.5 + 0.5 * sw : sw;
  return stiffness * (s.lean + s.amp * v);
}

/** Where a vertex at `p` goes in the wind (the shader's `windSway`, mirrored): unchanged at the hinge, more toward the hem. */
export function windOffset(p: V3, tag: WindTag, s: WindState): V3 {
  const dn = tag.down ?? [0, -1, 0];
  const rel: V3 = [p[0] - tag.pivot[0], p[1] - tag.pivot[1], p[2] - tag.pivot[2]];
  const d = Math.max(0, rel[0] * dn[0] + rel[1] * dn[1] + rel[2] * dn[2]);
  const k = Math.hypot(tag.axis[0], tag.axis[1], tag.axis[2]);
  if (k < 1e-5 || d <= 0) return [0, 0, 0];
  const th = windAngle(s, tag.phase, d, k, tag.oneSided === true, tag.ripple === true);
  const a = Math.sin(th) * d;
  const b = (1 - Math.cos(th)) * d;
  return [(tag.axis[0] / k) * a - dn[0] * b, (tag.axis[1] / k) * a - dn[1] * b, (tag.axis[2] / k) * a - dn[2] * b];
}

// ---- The shader patch -------------------------------------------------------------------------------------------------

export const WIND_PROGRAM_KEY = 'wind1';

const SWAY_GLSL = /* glsl */ `
uniform vec4 uWind;
float windAngle( float phase, float d, float k, float mode ) {
	// mode: 0 two sided, 1 one sided, +2 a ripple runs down the piece (finely divided cloth only).
	float ripple = step( 1.5, mode );
	float sw = ( 1.0 - uWind.w ) * sin( uWind.x * 1.3 + phase ) + uWind.w * sin( uWind.x * 3.1 + phase * 1.7 - d * 7.0 * ripple );
	float v = mod( mode, 2.0 ) > 0.5 ? 0.5 + 0.5 * sw : sw;
	return k * ( uWindLean + uWind.y * v );
}
`;

const MESH_DECL = /* glsl */ `
attribute vec4 aWindPivot;
attribute vec4 aWindAxis;
attribute vec3 aWindDown;
uniform float uWindLean;
${SWAY_GLSL}`;

const MESH_BODY = /* glsl */ `
	{
		float wd = max( 0.0, dot( transformed - aWindPivot.xyz, aWindDown ) );
		float wk = length( aWindAxis.xyz );
		if ( wk > 1e-5 && wd > 0.0 ) {
			float th = windAngle( aWindPivot.w, wd, wk, aWindAxis.w );
			transformed += ( aWindAxis.xyz / wk ) * ( sin( th ) * wd ) - aWindDown * ( ( 1.0 - cos( th ) ) * wd );
		}
	}
`;

// A torn flyer decal (an instanced 1 x 1 quad scaled (s, s, 1) on a wall, +z out of the wall): the top edge is taped, the
// bottom lifts off the wall (one sided), each instance out of step by its position.
const FLYER_DECL = /* glsl */ `
uniform float uWindLean;
uniform float uWindFlyer;
${SWAY_GLSL}`;

const FLYER_BODY = /* glsl */ `
	#ifdef USE_INSTANCING
	{
		float wsc = length( instanceMatrix[ 1 ].xyz );
		float wdl = max( 0.0, 0.5 - transformed.y );
		float wph = instanceMatrix[ 3 ].x * 2.1 + instanceMatrix[ 3 ].z * 1.3;
		float th = windAngle( wph, wdl * wsc, uWindFlyer, 1.0 );
		transformed.z += sin( th ) * wdl * wsc;
		transformed.y -= ( 1.0 - cos( th ) ) * wdl;
	}
	#endif
`;

export interface WindUniforms {
  uWind: { value: THREE.Vector4 };
  uWindLean: { value: number };
  uWindFlyer: { value: number };
}

const patched = new WeakSet<THREE.Material>();

/**
 * Patches a material so its vertices sway in a wind set's uniforms (idempotent). `mesh` mode reads the `aWind*`
 * attributes of `WindGeometry`; `flyer` mode bends an instanced wall decal (no attributes). Chains any earlier patch.
 */
export function useWindSway(mat: THREE.Material, u: WindUniforms, mode: 'mesh' | 'flyer' = 'mesh'): boolean {
  if (patched.has(mat)) return false;
  patched.add(mat);
  mat.userData['windUniforms'] = u;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    const uu = this.userData['windUniforms'] as WindUniforms;
    Object.assign(shader.uniforms, uu);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${mode === 'mesh' ? MESH_DECL : FLYER_DECL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${mode === 'mesh' ? MESH_BODY : FLYER_BODY}`);
  };
  mat.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${WIND_PROGRAM_KEY}${mode === 'flyer' ? 'f' : ''}`;
  };
  mat.needsUpdate = true;
  return true;
}

// ---- Geometry with wind attributes ------------------------------------------------------------------------------------

/** One swaying piece in a wind mesh: where its vertices are, and its hinge (for the probe). */
interface WindPiece {
  id: string;
  kind: string;
  tag: WindTag;
  /** The farthest vertex from the hinge (the hem): the probe's sample. */
  hem: V3;
  /** Bounds of the piece's vertices (rest). */
  min: V3;
  max: V3;
}

/**
 * Merges swaying pieces (each a geometry in the target mesh's space, with `position`, `normal` and `color`) into one
 * geometry whose vertices carry their piece's hinge (`aWindPivot` xyz + phase, `aWindAxis` swing x stiffness + one sided,
 * `aWindDown`).
 */
export class WindGeometry {
  private readonly geos: THREE.BufferGeometry[] = [];
  readonly pieces: WindPiece[] = [];

  /** Adds `geo` (consumed) as a piece. */
  add(id: string, kind: string, geo: THREE.BufferGeometry, tag: WindTag): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    const pos = g.getAttribute('position');
    const n = pos.count;
    const dn = tag.down ?? [0, -1, 0];
    const pv = new Float32Array(n * 4);
    const ax = new Float32Array(n * 4);
    const dw = new Float32Array(n * 3);
    let far = -1;
    const hem: V3 = [tag.pivot[0], tag.pivot[1], tag.pivot[2]];
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      const p: V3 = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k] as number, p[k] as number);
        max[k] = Math.max(max[k] as number, p[k] as number);
      }
      const d = (p[0] - tag.pivot[0]) * dn[0] + (p[1] - tag.pivot[1]) * dn[1] + (p[2] - tag.pivot[2]) * dn[2];
      if (d > far) {
        far = d;
        hem[0] = p[0];
        hem[1] = p[1];
        hem[2] = p[2];
      }
      pv.set([tag.pivot[0], tag.pivot[1], tag.pivot[2], tag.phase], i * 4);
      ax.set([tag.axis[0], tag.axis[1], tag.axis[2], (tag.oneSided ? 1 : 0) + (tag.ripple ? 2 : 0)], i * 4);
      dw.set(dn, i * 3);
    }
    g.setAttribute('aWindPivot', new THREE.BufferAttribute(pv, 4));
    g.setAttribute('aWindAxis', new THREE.BufferAttribute(ax, 4));
    g.setAttribute('aWindDown', new THREE.BufferAttribute(dw, 3));
    // Every piece has the same attributes (mergeGeometries needs them alike).
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'uv', 'aWindPivot', 'aWindAxis', 'aWindDown'].includes(k)) g.deleteAttribute(k);
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.getAttribute('color')) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    this.geos.push(g);
    this.pieces.push({ id, kind, tag, hem, min, max });
  }

  get count(): number {
    return this.geos.length;
  }

  /** The merged geometry (null when empty). The pieces' geometries are disposed. */
  build(): THREE.BufferGeometry | null {
    if (this.geos.length === 0) return null;
    const g = this.geos.length === 1 ? (this.geos[0] as THREE.BufferGeometry) : mergeGeometries(this.geos, false);
    if (!g) throw new Error('wind geometry merge failed');
    if (this.geos.length > 1) for (const x of this.geos) x.dispose();
    this.geos.length = 0;
    g.computeBoundingSphere();
    // The sway reaches at most a few cm past rest: keep the culling sphere generous.
    if (g.boundingSphere) g.boundingSphere.radius += 0.3;
    return g;
  }
}

// ---- A region's wind ----------------------------------------------------------------------------------------------------

/** A CPU swayer (lanterns): writes its pose from the wind state each step; `offsets` reports its hems' moves (probe). */
export interface WindSwayer {
  id: string;
  kind: string;
  update(s: WindState): void;
  /** Each piece's hem offset now (m) and the hem's rest position. */
  hems(s: WindState): Array<{ id: string; rest: V3; move: V3 }>;
}

export interface WindProbe {
  region: string;
  weather: string;
  t: number | null;
  strength: number;
  gust: number;
  amp: number;
  lean: number;
  reduced: boolean;
  low: boolean;
  hz: number | null;
  /** Each region's steady strength in the current weather (the brief: strength per region). */
  regions: Record<string, number>;
  /** P4-005: a nearby gust zone's boost on top of the region's wind now (0..1). */
  boost: number;
  /** Each swaying piece: its hem's move now (m), and its screen box in the camera (0..1, y down) when given one. */
  items: Array<{ id: string; kind: string; move: number; rest: V3; box?: [number, number, number, number] | null }>;
}

/** Every swaying piece of a region, its uniforms and its CPU swayers. */
export class WindSet {
  readonly uniforms: WindUniforms = { uWind: { value: new THREE.Vector4(0, 0, 0, 0.3) }, uWindLean: { value: 0 }, uWindFlyer: { value: 0.4 } };
  readonly seed: number;
  private readonly meshes: Array<{ mesh: THREE.Mesh; pieces: WindPiece[] }> = [];
  private readonly flyers: THREE.InstancedMesh[] = [];
  private readonly swayers: WindSwayer[] = [];
  private readonly owned: THREE.Material[] = [];
  private state: WindState;
  private lastT: number | null = null;
  private lastStep: string | null = null;
  private strengthNow: number | null = null;
  /** P4-005: the gust boost now (eased: a fast attack, a slower release) and the swing clock it has added (s). */
  private boost = 0;
  private boostPhase = 0;

  constructor(
    readonly region: string,
    private readonly weather: string,
  ) {
    this.seed = windSeed(region);
    this.state = windStateAt(0, windStrength(weather, region), this.seed, false);
  }

  /** The weather the set follows now (the live render variant's, else the one it was built for). */
  weatherNow(): string {
    return windEnv.weather ?? this.weather;
  }

  reducedNow(): boolean {
    return windEnv.forceReduced ?? windEnv.reduced;
  }

  /**
   * A mesh built from a `WindGeometry` with a material to patch (it should be this mesh's own). `cast`: it casts the key
   * light's shadow through its own depth material with the same sway (the laundry and the stall cast as their props did).
   */
  addMesh(geo: WindGeometry, material: THREE.Material, name: string, cast = false): THREE.Mesh | null {
    const pieces = [...geo.pieces];
    const g = geo.build();
    if (!g) return null;
    useWindSway(material, this.uniforms, 'mesh');
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    // The cloth came out of the prop batches: the light bake still sees it (at rest) where the batch had it.
    mesh.userData['bake'] = 'occluder';
    if (cast) {
      // Only the rig's key (a directional light) casts shadows: a depth material is enough (no distance material).
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      depth.name = `${name}_depth`;
      useWindSway(depth, this.uniforms, 'mesh');
      mesh.customDepthMaterial = depth;
      this.owned.push(depth);
    }
    this.meshes.push({ mesh, pieces });
    return mesh;
  }

  /** Frees what the set made outside the region's materials (the shadow depth materials). */
  dispose(): void {
    for (const m of this.owned) m.dispose();
    this.owned.length = 0;
  }

  /** Patches a mesh that already carries wind attributes (the noren). */
  adoptMesh(mesh: THREE.Mesh, pieces: WindPiece[]): void {
    useWindSway(mesh.material as THREE.Material, this.uniforms, 'mesh');
    this.meshes.push({ mesh, pieces });
  }

  /** Every torn flyer decal under `root` lifts off its wall (`stiffness` of wet paper). Returns how many batches. */
  addFlyers(root: THREE.Object3D, stiffness = 0.4): number {
    this.uniforms.uWindFlyer.value = stiffness;
    let n = 0;
    root.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (!m.isInstancedMesh || !m.name.startsWith('decal:decal_torn_flyer')) return;
      useWindSway(m.material as THREE.Material, this.uniforms, 'flyer');
      this.flyers.push(m);
      n++;
    });
    return n;
  }

  addSwayer(s: WindSwayer): void {
    this.swayers.push(s);
  }

  /** Steps the wind on the region's visual clock (Low: at most 30 Hz). */
  update(t: number): void {
    if (windEnv.low) {
      // A held clock or a step inside the same 1/30 s is skipped, unless the weather or reduced motion changed.
      const step = Math.floor(t * WIND_LOW_HZ);
      const key = `${step}|${this.weatherNow()}|${this.reducedNow()}`;
      if (key === this.lastStep) return;
      this.lastStep = key;
      t = step / WIND_LOW_HZ;
    } else this.lastStep = null;
    const target = windStrength(this.weatherNow(), this.region);
    // A weather change eases the strength (0.25 a second); a new region starts at its weather's.
    const dt = this.lastT === null ? 0 : Math.min(0.5, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (this.strengthNow === null) this.strengthNow = target;
    else {
      const k = 0.25 * dt;
      this.strengthNow = this.strengthNow < target ? Math.min(target, this.strengthNow + k) : Math.max(target, this.strengthNow - k);
    }
    this.state = this.gusted(windStateAt(t, this.strengthNow, this.seed, this.reducedNow()), dt);
    const u = this.uniforms;
    u.uWind.value.set(this.state.time, this.state.amp, 0, this.state.flutter);
    u.uWindLean.value = this.state.lean;
    for (const s of this.swayers) s.update(this.state);
  }

  stateNow(): WindState {
    return this.state;
  }

  /** P4-005: the wind state with a nearby gust zone's snap and push on top (`windGustSync`). */
  private gusted(s: WindState, dt: number): WindState {
    const g = windGustSync.at?.() ?? null;
    const want = g ? Math.max(0, Math.min(1, Math.max(g.snap, g.gust))) : 0;
    const B = WIND_GUST_BOOST;
    this.boost += (want - this.boost) * (1 - Math.exp(-dt / (want > this.boost ? B.attack : B.release)));
    if (this.boost < 1e-4) this.boost = 0;
    // The swing clock runs faster in the gust; the added clock is kept (never taken back), so the sway never jumps.
    this.boostPhase += dt * B.rate * this.boost;
    if (this.boost === 0 && this.boostPhase === 0) return s;
    const k = this.reducedNow() ? 0.5 : 1;
    return {
      ...s,
      time: s.time + this.boostPhase,
      amp: s.amp + B.amp * this.boost * k,
      lean: s.lean + B.lean * this.boost * k,
      flutter: Math.max(s.flutter, Math.min(B.flutter, s.flutter + 0.4 * this.boost)),
      gust: Math.max(s.gust, this.boost),
    };
  }

  /** P4-005: the gust boost now (0..1, the probe). */
  boostNow(): number {
    return this.boost;
  }

  /** Each piece's hem move now. */
  hems(): Array<{ id: string; kind: string; rest: V3; move: V3 }> {
    const out: Array<{ id: string; kind: string; rest: V3; move: V3 }> = [];
    for (const m of this.meshes) {
      m.mesh.updateMatrixWorld();
      for (const p of m.pieces) {
        // Still parts in a wind mesh (a noren's rod) are not swaying pieces.
        if (Math.hypot(p.tag.axis[0], p.tag.axis[1], p.tag.axis[2]) < 1e-5) continue;
        const off = windOffset(p.hem, p.tag, this.state);
        const w = new THREE.Vector3(...p.hem).applyMatrix4(m.mesh.matrixWorld);
        out.push({ id: p.id, kind: p.kind, rest: [w.x, w.y, w.z], move: off });
      }
    }
    for (const s of this.swayers) for (const h of s.hems(this.state)) out.push({ ...h, kind: s.kind });
    return out;
  }

  /**
   * The largest move (m) of any swaying vertex within `r` of a point over `sec` seconds from `from` (the wind state is
   * recomputed at each sample): a fixed thing near the wind (a grab point, the climbable towel) must read about 0.
   */
  maxMoveNear(p: V3, r: number, from: number, sec: number): number {
    let worst = 0;
    const strength = windStrength(this.weatherNow(), this.region);
    for (const m of this.meshes) {
      m.mesh.updateMatrixWorld();
      const inv = new THREE.Matrix4().copy(m.mesh.matrixWorld).invert();
      const lp = new THREE.Vector3(...p).applyMatrix4(inv);
      const pos = m.mesh.geometry.getAttribute('position');
      const piv = m.mesh.geometry.getAttribute('aWindPivot');
      const ax = m.mesh.geometry.getAttribute('aWindAxis');
      const dw = m.mesh.geometry.getAttribute('aWindDown');
      if (!pos || !piv || !ax || !dw) continue;
      for (let i = 0; i < pos.count; i++) {
        const v: V3 = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        if (Math.hypot(v[0] - lp.x, v[1] - lp.y, v[2] - lp.z) > r) continue;
        const mode = ax.getW(i);
        const tag: WindTag = { pivot: [piv.getX(i), piv.getY(i), piv.getZ(i)], phase: piv.getW(i), axis: [ax.getX(i), ax.getY(i), ax.getZ(i)], oneSided: mode % 2 > 0.5, ripple: mode > 1.5, down: [dw.getX(i), dw.getY(i), dw.getZ(i)] };
        for (let s = 0; s <= 40; s++) {
          const st = windStateAt(from + (sec * s) / 40, strength, this.seed, false);
          const o = windOffset(v, tag, st);
          worst = Math.max(worst, Math.hypot(o[0], o[1], o[2]));
        }
      }
    }
    return worst;
  }

  probe(camera?: THREE.Camera): WindProbe {
    const s = this.state;
    const weather = this.weatherNow();
    const regions: Record<string, number> = {};
    for (const r of Object.keys(WIND_REGION_SCALE)) regions[r] = r3(windStrength(weather, r));
    const v = new THREE.Vector3();
    const boxOf = (rest: V3): [number, number, number, number] | null => {
      if (!camera) return null;
      v.set(...rest).project(camera);
      if (v.z > 1 || v.z < -1) return null;
      const x = 0.5 + 0.5 * v.x;
      const y = 0.5 - 0.5 * v.y;
      return [r3(x - 0.03), r3(y - 0.03), r3(x + 0.03), r3(y + 0.03)];
    };
    return {
      region: this.region,
      weather,
      t: this.lastT,
      strength: r3(s.strength),
      gust: r3(s.gust),
      amp: r4(s.amp),
      lean: r4(s.lean),
      reduced: this.reducedNow(),
      low: windEnv.low,
      hz: windEnv.low ? WIND_LOW_HZ : null,
      regions,
      boost: r3(this.boost),
      items: this.hems().map((h) => ({ id: h.id, kind: h.kind, move: r4(Math.hypot(h.move[0], h.move[1], h.move[2])), rest: h.rest.map(r3) as V3, ...(camera ? { box: boxOf(h.rest) } : {}) })),
    };
  }

  /** How many wind meshes, flyer batches and CPU swayers (draw call accounting: the meshes are the only new draws). */
  counts(): { meshes: number; flyers: number; swayers: number } {
    return { meshes: this.meshes.length, flyers: this.flyers.length, swayers: this.swayers.length };
  }
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const r4 = (x: number): number => Math.round(x * 10000) / 10000;

/**
 * Turns instances of instanced meshes about their piece's hinge (lanterns hung by their tops, the caps with their body):
 * `hinge` and `hem` in the meshes' space (they share it), `axis` and `side` the swing directions (unit x stiffness).
 */
export function instanceSwayer(
  id: string,
  kind: string,
  pieces: Array<{ instances: Array<[THREE.InstancedMesh, number]>; hinge: V3; hem: V3; axis: V3; side: V3; phase: number }>,
): WindSwayer {
  const meshes = new Set<THREE.InstancedMesh>();
  const rest = pieces.map((p) =>
    p.instances.map(([mesh, i]) => {
      meshes.add(mesh);
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(i, m);
      return m;
    }),
  );
  const m4 = new THREE.Matrix4();
  const toPivot = new THREE.Matrix4();
  const back = new THREE.Matrix4();
  const rot = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const e = new THREE.Vector3();
  /** The piece's turn about its hinge: along `axis` (a turn about up x axis, so the hem moves toward +axis) and `side`. */
  const turn = (p: (typeof pieces)[number], s: WindState): THREE.Quaternion => {
    const d = p.hinge[1] - p.hem[1];
    q.identity();
    for (const [dir, ph, share] of [[p.axis, p.phase, 1], [p.side, p.phase + 1.9, 0.6]] as const) {
      const k = Math.hypot(dir[0], dir[1], dir[2]);
      if (k < 1e-5) continue;
      const th = windAngle(s, ph, d, k, false) * share;
      q.multiply(q2.setFromAxisAngle(e.set(-dir[2] / k, 0, dir[0] / k).normalize(), th));
    }
    return q;
  };
  return {
    id,
    kind,
    update: (s) => {
      pieces.forEach((p, k) => {
        rot.makeRotationFromQuaternion(turn(p, s));
        toPivot.makeTranslation(-p.hinge[0], -p.hinge[1], -p.hinge[2]);
        back.makeTranslation(p.hinge[0], p.hinge[1], p.hinge[2]);
        p.instances.forEach(([mesh, i], j) => {
          m4.copy(back).multiply(rot).multiply(toPivot).multiply(rest[k]?.[j] as THREE.Matrix4);
          mesh.setMatrixAt(i, m4);
        });
      });
      for (const m of meshes) m.instanceMatrix.needsUpdate = true;
    },
    hems: (s) =>
      pieces.map((p, i) => {
        const v = new THREE.Vector3(p.hem[0] - p.hinge[0], p.hem[1] - p.hinge[1], p.hem[2] - p.hinge[2]);
        const w = v.clone().applyQuaternion(turn(p, s));
        return { id: `${id}_${i}`, rest: p.hem, move: [w.x - v.x, w.y - v.y, w.z - v.z] as V3 };
      }),
  };
}
