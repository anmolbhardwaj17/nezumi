import * as THREE from 'three';
import { markSharedTexture } from './sharedTextures';

/**
 * P7-253 near detail for grainy surfaces (concrete, asphalt, gravel, silt). A 1024 px texture over 1 to 1.5 m gives 700
 * to 1000 texels a metre: crisp from the follow camera's far side but one texel spans two to five screen pixels on the
 * floor right round the rat and at the rat's eye, where it reads as a soft smear. Instead of a bigger file (11 MB each)
 * the surface samples its OWN map a second time at `k` times the frequency (offset, so the two grids never line up) and
 * multiplies the base colour by that sample's brightness over the map's mean (its smallest mip): fine grain of the same
 * material, mean 1, so the frame's mean colour does not move (preset_grade). It fades out by `far` metres from the camera,
 * where the base map is sharp anyway and a second grid could show.
 *
 * Cost: two more texture reads on the patched materials only, no new texture, no memory, one program variant per material
 * kind. Medium and High only (`detailOn`); Low keeps its old programs. A texture with a pattern (tiles, brick, slabs) would
 * print the pattern small, so those take the shared grain instead (`source: 'grain'`, materials.json `detail`).
 */
export interface DetailSpec {
  /**
   * `self`: the surface's own map again (stochastic textures: concrete, asphalt, gravel). `grain`: the shared grain
   * texture (`grainTexture`, 64 KB, one for the whole game) for textures with a pattern (tiles, brick, slabs, carpet),
   * where the own map would print the pattern small. `wood` (P7-264): the shared wood grain (`woodGrainTexture`, 64 KB):
   * fine fibres stretched along the map's U axis (the boards of `tex_wood_old` run along U), sampled like the grain.
   */
  source: 'self' | 'grain' | 'wood';
  /** `self`: detail frequency over the base map (4 to 6). `grain`: repeats of the grain per map repeat (set from tiles). */
  k: number;
  /** Mix strength at the camera (0..1). */
  strength: number;
  /** Fade out between `near` and `far` metres from the camera. */
  near: number;
  far: number;
}

export const DETAIL_DEFAULT: DetailSpec = { source: 'self', k: 4.7, strength: 0.6, near: 1.2, far: 3.4 };
/** `grain` defaults. */
export const GRAIN_DEFAULT = { strength: 0.6, near: 1.2, far: 3.4 } as const;
/** The grain is 256 px; it repeats at most this often (metres), so a noise tile never reads as a pattern. */
export const GRAIN_MIN_TILE = 0.05;

/**
 * Grain repeats per map repeat for a map `mapPx` wide tiled every `tile` metres: 4.7 x the map's own texel density, but
 * the grain tile no smaller than `GRAIN_MIN_TILE`.
 */
export function grainRepeats(tile: number, mapPx = 1024): number {
  return Math.max(1, Math.min((DETAIL_DEFAULT.k * mapPx) / 256, tile / GRAIN_MIN_TILE));
}
export const DETAIL_PROGRAM_KEY = 'p7253detail1';

const hash = (x: number, y: number, o: number): number => {
  let h = (x * 374761393 + y * 668265263 + o * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Smooth value noise over a `cx` by `cy` cell lattice that wraps (pure): `gx` in [0, cx), `gy` in [0, cy) wrap too. */
function lattice(gx: number, gy: number, cx: number, cy: number, seed: number): number {
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const tx = gx - x0;
  const ty = gy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const v = (i: number, j: number): number => hash((((x0 + i) % cx) + cx) % cx, (((y0 + j) % cy) + cy) % cy, seed);
  const a = v(0, 0) + (v(1, 0) - v(0, 0)) * sx;
  const b = v(0, 1) + (v(1, 1) - v(0, 1)) * sx;
  return a + (b - a) * sy;
}

/** Rescales a field to mean 0.5, standard deviation 0.17 (the 1% tails near 0.1 and 0.9), as bytes. */
function toBytes(f: Float32Array): Uint8Array {
  let mean = 0;
  for (const v of f) mean += v;
  mean /= f.length;
  let varc = 0;
  for (const v of f) varc += (v - mean) * (v - mean);
  const sd = Math.sqrt(varc / f.length) || 1;
  const out = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) out[i] = Math.round(Math.min(1, Math.max(0, 0.5 + ((f[i]! - mean) / sd) * 0.17)) * 255);
  return out;
}

/** Tileable value noise, `size` px square, a few octaves, mean 0.5 (pure; the grain texture's pixels). */
export function grainPixels(size = 256): Uint8Array {
  const octaves: Array<[number, number]> = [
    [8, 0.34],
    [16, 0.3],
    [32, 0.22],
    [64, 0.14],
  ];
  const f = new Float32Array(size * size);
  for (const [cells, w] of octaves)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) f[y * size + x] = f[y * size + x]! + lattice((x * cells) / size, (y * cells) / size, cells, cells, cells) * w;
  return toBytes(f);
}

/**
 * P7-264: tileable wood fibre, `size` px square, mean 0.5 (pure; the wood grain texture's pixels). Value noise stretched
 * about 12 to 25 times along x (U, the board's length) over y: long thin fibres of light and dark, gently wandering (a
 * slow warp across y), with a few short dark pores. Multiplied over `tex_wood_old` near the camera it gives the boards
 * fine grain where one map texel spans several pixels.
 */
export function woodGrainPixels(size = 256): Uint8Array {
  // [cells along x, cells along y, weight]: few cells along the fibre, many across it.
  const octaves: Array<[number, number, number]> = [
    [2, 24, 0.3],
    [3, 48, 0.3],
    [4, 96, 0.24],
    [6, 128, 0.16],
  ];
  const f = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // The fibres wander a little (up to about 2.5 % of the tile across them) and wrap.
      const v = y / size + 0.025 * (lattice(u * 2, (y / size) * 3, 2, 3, 7) - 0.5) * 2;
      let s = 0;
      for (const [cx, cy, w] of octaves) s += lattice(u * cx, v * cy, cx, cy, 100 + cy) * w;
      // Pores: short dark dashes along the fibre, from the top of a fine stretched field.
      const pore = Math.max(0, (lattice(u * 12, v * 160, 12, 160, 31) - 0.8) / 0.2);
      f[y * size + x] = s - 0.25 * pore;
    }
  return toBytes(f);
}

let grain: THREE.DataTexture | null = null;
let wood: THREE.DataTexture | null = null;

function r8Texture(px: Uint8Array, size: number, name: string): THREE.DataTexture {
  const t = new THREE.DataTexture(px, size, size, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  t.name = name;
  t.needsUpdate = true;
  return markSharedTexture(t);
}

/** P7-264: the shared wood grain (R8, 256 px, mipmapped, repeat): built once, kept for the session (85 KB with mips). */
export function woodGrainTexture(): THREE.DataTexture {
  return (wood ??= r8Texture(woodGrainPixels(256), 256, 'p7264_wood_grain'));
}

/** The shared grain (R8, 256 px, mipmapped, repeat): built once, kept for the session (85 KB with mips). */
export function grainTexture(): THREE.DataTexture {
  if (grain) return grain;
  const t = new THREE.DataTexture(grainPixels(256), 256, 256, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  t.name = 'p7253_grain';
  t.needsUpdate = true;
  grain = markSharedTexture(t);
  return t;
}

const FRAG = /* glsl */ `
#ifdef USE_MAP
{
  // P7-253 near detail: fine brightness variation over the map's own, mean 1, faded by distance.
#ifdef DETAIL_GRAIN
  float dRatio = texture2D( detailMap, vMapUv * detailK ).r * 2.0;
#else
  vec3 dSample = texture2D( map, vMapUv * detailK + vec2( 0.371, 0.613 ) ).rgb;
  vec3 dMean = textureLod( map, vMapUv, 14.0 ).rgb;
  const vec3 dW = vec3( 0.2126, 0.7152, 0.0722 );
  float dRatio = clamp( dot( dSample, dW ) / max( dot( dMean, dW ), 0.02 ), 0.45, 1.8 );
#endif
  float dFade = 1.0 - smoothstep( detailNear, detailFar, length( vViewPosition ) );
  diffuseColor.rgb *= mix( 1.0, dRatio, detailStrength * dFade );
}
#endif
`;

/** The fragment patch on its own (tests). */
export function patchDetailFragment(src: string, source: DetailSpec['source'] = 'self'): string {
  if (!src.includes('#include <map_fragment>')) return src;
  const decl = source !== 'self' ? '#define DETAIL_GRAIN\nuniform sampler2D detailMap;\n' : '';
  return src
    .replace('#include <common>', `#include <common>\n${decl}uniform float detailK;\nuniform float detailStrength;\nuniform float detailNear;\nuniform float detailFar;`)
    .replace('#include <map_fragment>', `#include <map_fragment>\n${FRAG}`);
}

/** True once `useDetail` patched the material. */
export const hasDetail = (m: THREE.Material): boolean => m.userData['detail'] !== undefined;

/** Patches a map'd standard material with the near detail (chains any earlier onBeforeCompile). Idempotent. */
export function useDetail(m: THREE.MeshStandardMaterial, spec: Partial<DetailSpec> = {}): void {
  if (hasDetail(m)) return;
  const s: DetailSpec = spec.source === 'grain' || spec.source === 'wood' ? { ...DETAIL_DEFAULT, ...GRAIN_DEFAULT, ...spec } : { ...DETAIL_DEFAULT, ...spec };
  const u: Record<string, { value: unknown }> = { detailK: { value: s.k }, detailStrength: { value: s.strength }, detailNear: { value: s.near }, detailFar: { value: s.far } };
  // The wood grain shares the grain's program (only its sampler's texture differs).
  if (s.source === 'grain') u['detailMap'] = { value: grainTexture() };
  else if (s.source === 'wood') u['detailMap'] = { value: woodGrainTexture() };
  const source = s.source;
  m.userData['detail'] = u;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    Object.assign(shader.uniforms, this.userData['detail'] as typeof u);
    shader.fragmentShader = patchDetailFragment(shader.fragmentShader, source);
  };
  m.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${DETAIL_PROGRAM_KEY}${source === 'self' ? 's' : 'g'}`;
  };
  m.needsUpdate = true;
}
