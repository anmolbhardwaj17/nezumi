import * as THREE from 'three';

/**
 * PBR roughness variation (P2B-008). Every textured surface reads its roughness from the alpha of its normal map, where
 * ingest.mjs packs a field made from the albedo (`src/assets/roughnessField.ts`; placeholders get the same field from their
 * pattern in the registry). No extra texture: the normal map was already RGBA, so texture memory does not change, and the
 * shader samples the normal map once for both.
 *
 * Wet surfaces (`setWetness`): instead of one roughness for the whole surface, a low frequency world space noise mask
 * splits it into patches of mirror (down to `mirrorRoughness`) and dull patches that stay near the dry field (a share
 * `DULL_SHARE` of the way to wet), so wet floors show
 * broken highlights, not a uniform sheen. The mirror value is picked so the mean roughness at full wetness stays the old
 * uniform wet roughness (the brightness of a wet floor on average is unchanged). Walls get the same mask sheared up the
 * wall (streaks).
 *
 * P7-333 specular anti-alias: a bumpy normal map seen from afar (a floor at rat eye) packs many bumps into one pixel, and a
 * smooth (wet) roughness then sparkles: each pixel catches a lamp or not, and the floor reads as glittering plastic. The
 * patch widens the roughness by the normal map's variance under the pixel (Toksvig: the mip filtered normal's shortening,
 * plus the screen derivative of the normal across the pixel), capped (`AA_MAX`). A near puddle (magnified texels) keeps its
 * crisp mirror; a far one goes to a soft sheen. A rough dry floor barely moves.
 */

export interface RoughUniforms {
  /** The roughness the packed field was made around (materials.json `roughness`): the material's `roughness` scales it. */
  roughRef: THREE.IUniform<number>;
  /** Wetness 0..1 (set by `applyWetness`). */
  roughWet: THREE.IUniform<number>;
  /** Roughness of the mirror patches at full wetness. */
  roughMirror: THREE.IUniform<number>;
  /** Cap of the dull patches at full wetness (a wet surface between patches is still a little smoother than dry). */
  roughDull: THREE.IUniform<number>;
  /** Mask threshold: noise above it is a wet patch (from the cover share). */
  roughCut: THREE.IUniform<number>;
}

/** Program cache key part: the same patched code everywhere, so materials share programs (the uniforms are per material). */
export const ROUGH_PROGRAM_KEY = 'rough2';
const KEY = 'packedRough';

/** Patch edge half width in noise units: narrow, so a patch reads as a wet puddle edge, not a gradient. */
export const PATCH_SOFT = 0.05;
/** Share of a wet surface that is a mirror patch when the material does not say (`WetSpec.cover`). */
export const DEFAULT_WET_COVER = 0.5;

// ---- The mask: 2 octaves of 2D value noise on the world position. A floor uses x and z; height shears the lookup
// (`PATCH_SHEAR`), so a wall gets the pattern stretched up it (streaks) at the cost of a floor's (2D noise is half the
// hashes of 3D: the mask is the patch's only real GPU cost). The TS copy below is the same function (doubles instead of
// floats), used for the cover calibration and the unit test.
export const PATCH_FREQ: readonly [number, number] = [1.6, 3.7];
export const PATCH_WEIGHT: readonly [number, number] = [0.65, 0.35];
export const PATCH_SHEAR: readonly [number, number] = [0.29, 0.21];

const GLSL_NOISE = `
float roughHash( vec2 p ) {
	p = 50.0 * fract( p * 0.3183099 + vec2( 0.71, 0.113 ) );
	return fract( p.x * p.y * ( p.x + p.y ) );
}
float roughNoise( vec2 x ) {
	vec2 i = floor( x );
	vec2 f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( roughHash( i ), roughHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( roughHash( i + vec2( 0.0, 1.0 ) ), roughHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float roughPatch( vec3 w ) {
	vec2 p = w.xz + w.y * vec2( ${PATCH_SHEAR[0].toFixed(3)}, ${PATCH_SHEAR[1].toFixed(3)} );
	return ${PATCH_WEIGHT[0].toFixed(3)} * roughNoise( p * ${PATCH_FREQ[0].toFixed(3)} ) + ${PATCH_WEIGHT[1].toFixed(3)} * roughNoise( p * ${PATCH_FREQ[1].toFixed(3)} + 17.0 );
}
`;

/** The wet patch mask's GLSL (`roughPatch(vec3 world)`), for other shaders that follow the same patches (P2B-009 cards). */
export function roughPatchGlsl(): string {
  return GLSL_NOISE;
}

const fract = (x: number): number => x - Math.floor(x);
function hash(x: number, y: number): number {
  const px = 50 * fract(x * 0.3183099 + 0.71);
  const py = 50 * fract(y * 0.3183099 + 0.113);
  return fract(px * py * (px + py));
}
function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * fx;
  const b = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * fx;
  return a + (b - a) * fy;
}

/** The wet patch noise at a world point (TS copy of the shader's `roughPatch`). */
export function patchNoise(x: number, y: number, z: number): number {
  const px = x + y * PATCH_SHEAR[0];
  const pz = z + y * PATCH_SHEAR[1];
  return PATCH_WEIGHT[0] * noise(px * PATCH_FREQ[0], pz * PATCH_FREQ[0]) + PATCH_WEIGHT[1] * noise(px * PATCH_FREQ[1] + 17, pz * PATCH_FREQ[1] + 17);
}

let quantiles: Float64Array | null = null;
/** Noise value with `share` of a floor above it (sampled once over 40 x 40 m of floor, 0.1 m apart). */
export function patchCut(cover: number): number {
  if (!quantiles) {
    const v: number[] = [];
    for (let i = 0; i < 400; i++) for (let j = 0; j < 400; j++) v.push(patchNoise(i * 0.1 - 20, 0, j * 0.1 - 20));
    v.sort((a, b) => a - b);
    quantiles = Float64Array.from(v);
  }
  const c = Math.min(0.98, Math.max(0.02, cover));
  return quantiles[Math.min(quantiles.length - 1, Math.floor((1 - c) * quantiles.length))] as number;
}

/** Share of the way from dry to wet roughness the dull patches go at full wetness. */
export const DULL_SHARE = 0.5;
/** Lowest mirror roughness: below it a practical's highlight shrinks to a dot and the patch reads as a dark stain. */
export const MIRROR_MIN = 0.15;

/** Roughness cap of the dull patches at full wetness. */
export function dullRoughness(dry: number, wet: number): number {
  return dry + (wet - dry) * DULL_SHARE;
}

/**
 * Roughness of the mirror patches: with `cover` of the surface at it and the rest at the dull roughness, the mean is the
 * uniform wet roughness the material had before (never below MIRROR_MIN, never above that wet roughness).
 */
export function mirrorRoughness(dry: number, wet: number, cover: number): number {
  const c = Math.min(1, Math.max(0.05, cover));
  return Math.min(wet, Math.max(MIRROR_MIN, (wet - (1 - c) * dullRoughness(dry, wet)) / c));
}

const VERT_DECL = 'varying vec3 vRoughWorld;\n';
const VERT_BODY = `
	vec4 roughWp = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		roughWp = batchingMatrix * roughWp;
	#endif
	#ifdef USE_INSTANCING
		roughWp = instanceMatrix * roughWp;
	#endif
	vRoughWorld = ( modelMatrix * roughWp ).xyz;`;
/** P7-333 specular AA: gain on the normal variance (in GGX alpha squared) and its cap. */
export const AA_GAIN = 1.0;
export const AA_MAX = 0.08;

/** Pure copy of the shader's widening: roughness after adding normal variance `variance` (alpha squared units). */
export function aaRoughness(roughness: number, variance: number): number {
  const a = roughness * roughness;
  return Math.min(1, Math.sqrt(Math.sqrt(a * a + Math.min(AA_MAX, Math.max(0, variance) * AA_GAIN))));
}

const FRAG_DECL = 'uniform float roughRef;\n';
const FRAG_WET_DECL = `varying vec3 vRoughWorld;\nuniform float roughWet;\nuniform float roughMirror;\nuniform float roughDull;\nuniform float roughCut;\n${GLSL_NOISE}`;
const FRAG_BODY = `
	vec4 roughPacked = texture2D( normalMap, vNormalMapUv );
	roughnessFactor = roughPacked.a * ( roughness / roughRef );
	vec3 roughN = roughPacked.xyz * 2.0 - 1.0;
	float roughLen = max( length( roughN ), 1e-3 );
	vec2 roughDx = dFdx( roughN.xy ) * normalScale;
	vec2 roughDy = dFdy( roughN.xy ) * normalScale;
	float roughVar = 0.5 * dot( normalScale, normalScale ) * max( 0.0, ( 1.0 - roughLen ) / roughLen ) + 0.5 * ( dot( roughDx, roughDx ) + dot( roughDy, roughDy ) );`;
/** P7-333: applied last (after the wet mask), so the far mirror patches soften too. */
const FRAG_AA = `
	float roughA = roughnessFactor * roughnessFactor;
	roughnessFactor = min( 1.0, sqrt( sqrt( roughA * roughA + min( ${AA_MAX.toFixed(3)}, roughVar * ${AA_GAIN.toFixed(3)} ) ) ) );`;
const FRAG_WET = `
	if ( roughWet > 0.0 ) {
		float roughM = smoothstep( roughCut - ${PATCH_SOFT.toFixed(3)}, roughCut + ${PATCH_SOFT.toFixed(3)}, roughPatch( vRoughWorld ) ) * roughWet;
		roughnessFactor = mix( roughnessFactor, min( roughnessFactor, roughDull ), roughWet );
		roughnessFactor = mix( roughnessFactor, min( roughnessFactor, roughMirror ), roughM );
	}`;

/** The packed roughness uniforms of a patched material, or null. */
export function roughUniforms(m: THREE.Material): RoughUniforms | null {
  return (m.userData[KEY] as RoughUniforms | undefined) ?? null;
}

const wetPatched = (m: THREE.Material): boolean => m.userData['wet'] !== undefined;
/** Debug A/B only (`region('roughness', {on: false})`, the GPU cost check): patched materials compile without the patch. */
const off = (m: THREE.Material): boolean => m.userData['roughOff'] === true;

/**
 * Makes a standard material read its roughness from its normal map's alpha (idempotent). Call it after `makeWettable` when
 * the surface is wettable (the wet mask is compiled in only then). `ref` is the roughness the field was made around.
 */
export function usePackedRoughness(mat: THREE.MeshStandardMaterial, ref: number): boolean {
  if (!mat.normalMap || roughUniforms(mat)) return false;
  const u: RoughUniforms = { roughRef: { value: Math.max(0.02, ref) }, roughWet: { value: 0 }, roughMirror: { value: 0.3 }, roughDull: { value: 1 }, roughCut: { value: 0.5 } };
  mat.userData[KEY] = u;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    const uu = roughUniforms(this);
    if (!uu || off(this)) return;
    Object.assign(shader.uniforms, uu);
    const wet = wetPatched(this);
    let maps = THREE.ShaderChunk.normal_fragment_maps;
    maps = maps.replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz', 'vec3 mapN = roughPacked.xyz');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}${wet ? FRAG_WET_DECL : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>${FRAG_BODY}${wet ? FRAG_WET : ''}${FRAG_AA}`)
      .replace('#include <normal_fragment_maps>', maps);
    if (wet) shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERT_DECL}`).replace('#include <project_vertex>', `#include <project_vertex>${VERT_BODY}`);
  };
  mat.customProgramCacheKey = function () {
    return off(this) ? prevKey.call(this) : `${prevKey.call(this)}|${ROUGH_PROGRAM_KEY}${wetPatched(this) ? 'w' : ''}`;
  };
  mat.needsUpdate = true;
  return true;
}

/** Wet state of a patched material: the dry field stays, the mask lowers it in patches. */
export function setPackedWet(m: THREE.Material, wetness: number, dry: number, wet: number, cover = DEFAULT_WET_COVER): void {
  const u = roughUniforms(m);
  if (!u) return;
  u.roughWet.value = Math.min(1, Math.max(0, wetness));
  u.roughMirror.value = mirrorRoughness(dry, wet, cover);
  u.roughDull.value = dullRoughness(dry, wet);
  u.roughCut.value = patchCut(cover);
}

/**
 * Debug A/B (`region('roughness', {on})`): every patched material under `root` compiles with or without the packed roughness
 * patch (one recompile). Returns how many materials it switched or counted, and how many of them have the wet mask.
 */
export function setPackedRoughnessOn(root: THREE.Object3D, on: boolean | null): { materials: number; wet: number; on: boolean } {
  const seen = new Set<THREE.Material>();
  let wet = 0;
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      if (seen.has(m) || !roughUniforms(m)) continue;
      seen.add(m);
      if (wetPatched(m)) wet++;
      if (on !== null && off(m) === on) {
        m.userData['roughOff'] = !on;
        m.needsUpdate = true;
      }
    }
  });
  let first = true;
  for (const m of seen) {
    first = !off(m);
    break;
  }
  return { materials: seen.size, wet, on: first };
}
