import * as THREE from 'three';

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
   * where the own map would print the pattern small.
   */
  source: 'self' | 'grain';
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

/** Tileable value noise, `size` px square, a few octaves, mean 0.5 (pure; the grain texture's pixels). */
export function grainPixels(size = 256): Uint8Array {
  const hash = (x: number, y: number, o: number): number => {
    let h = (x * 374761393 + y * 668265263 + o * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const octaves: Array<[number, number]> = [
    [8, 0.34],
    [16, 0.3],
    [32, 0.22],
    [64, 0.14],
  ];
  const f = new Float32Array(size * size);
  for (const [cells, w] of octaves) {
    const step = size / cells;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const gx = x / step;
        const gy = y / step;
        const x0 = Math.floor(gx);
        const y0 = Math.floor(gy);
        const tx = gx - x0;
        const ty = gy - y0;
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        const v = (i: number, j: number): number => hash(((x0 + i) % cells + cells) % cells, ((y0 + j) % cells + cells) % cells, cells);
        const a = v(0, 0) + (v(1, 0) - v(0, 0)) * sx;
        const b = v(0, 1) + (v(1, 1) - v(0, 1)) * sx;
        f[y * size + x] = f[y * size + x]! + (a + (b - a) * sy) * w;
      }
  }
  let mean = 0;
  for (const v of f) mean += v;
  mean /= f.length;
  let varc = 0;
  for (const v of f) varc += (v - mean) * (v - mean);
  const sd = Math.sqrt(varc / f.length) || 1;
  const out = new Uint8Array(size * size);
  // Mean 0.5, standard deviation 0.17 (so the 1% tails sit near 0.1 and 0.9).
  for (let i = 0; i < f.length; i++) out[i] = Math.round(Math.min(1, Math.max(0, 0.5 + ((f[i]! - mean) / sd) * 0.17)) * 255);
  return out;
}

let grain: THREE.DataTexture | null = null;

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
  grain = t;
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
  const decl = source === 'grain' ? '#define DETAIL_GRAIN\nuniform sampler2D detailMap;\n' : '';
  return src
    .replace('#include <common>', `#include <common>\n${decl}uniform float detailK;\nuniform float detailStrength;\nuniform float detailNear;\nuniform float detailFar;`)
    .replace('#include <map_fragment>', `#include <map_fragment>\n${FRAG}`);
}

/** True once `useDetail` patched the material. */
export const hasDetail = (m: THREE.Material): boolean => m.userData['detail'] !== undefined;

/** Patches a map'd standard material with the near detail (chains any earlier onBeforeCompile). Idempotent. */
export function useDetail(m: THREE.MeshStandardMaterial, spec: Partial<DetailSpec> = {}): void {
  if (hasDetail(m)) return;
  const s: DetailSpec = spec.source === 'grain' ? { ...DETAIL_DEFAULT, ...GRAIN_DEFAULT, ...spec } : { ...DETAIL_DEFAULT, ...spec };
  const u: Record<string, { value: unknown }> = { detailK: { value: s.k }, detailStrength: { value: s.strength }, detailNear: { value: s.near }, detailFar: { value: s.far } };
  if (s.source === 'grain') u['detailMap'] = { value: grainTexture() };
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
    return `${prevKey.call(this)}|${DETAIL_PROGRAM_KEY}${source === 'grain' ? 'g' : 's'}`;
  };
  m.needsUpdate = true;
}
