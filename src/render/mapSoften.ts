import type * as THREE from 'three';
import { grainTexture, useDetail } from './detailTex';
import { detailOn, texAnisotropy } from './textureQuality';

/**
 * P7-262: softens a dark texture's colour map round its own mean, so a pale tint wins over it. The map's texel is divided
 * by the map's mean (linear), then mixed toward 1 by `1 - strength` and clamped: a dark sooty concrete keeps its panel
 * joints, pits and streaks as faint marks on a clean pale wall, and the region pays no new texture (the same map, its own
 * material). Chains any earlier onBeforeCompile (the near detail, the wet patch). Idempotent.
 */
export interface MapSoftenSpec {
  /** The map's mean colour, linear (measure the image once). */
  mean: number;
  /** How much of the map's variation is kept, 0 (flat tint) to 1 (the map as is, relative to its mean). */
  strength: number;
  /** Clamp of the softened factor (keeps the brightest texels from pushing the albedo over the tint by much). */
  min: number;
  max: number;
  /**
   * P7-265: the map is a one channel (red) texture, read as grey (the shared grain, `grainMap`). Without it a red format
   * map would tint the surface red.
   */
  mono?: boolean;
  /**
   * P7-265: the softened factor's brightness also scales the alpha (a transparent stain film: the den's flood band), so a
   * dark film over a wall reads as a patchy tide mark rather than a flat dark sheet.
   */
  alpha?: boolean;
}

export const MAP_SOFTEN_KEY = 'mapSoften';

const DEFAULT: MapSoftenSpec = { mean: 0.06, strength: 0.3, min: 0.55, max: 1.15 };

const FRAG = /* glsl */ `
#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
#ifdef MAP_SOFT_MONO
	sampledDiffuseColor.rgb = vec3( sampledDiffuseColor.r );
#endif
	sampledDiffuseColor.rgb = clamp( mix( vec3( 1.0 ), sampledDiffuseColor.rgb / mapSoftMean, mapSoftStrength ), vec3( mapSoftMin ), vec3( mapSoftMax ) );
#ifdef MAP_SOFT_ALPHA
	sampledDiffuseColor.a = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
#endif
	diffuseColor *= sampledDiffuseColor;
#endif
`;

/** The fragment patch on its own (tests): the map chunk replaced, the uniforms declared. */
export function patchMapSoften(src: string, mono = false, alpha = false): string {
  if (!src.includes('#include <map_fragment>')) return src;
  return src
    .replace('#include <common>', `#include <common>\n${mono ? '#define MAP_SOFT_MONO\n' : ''}${alpha ? '#define MAP_SOFT_ALPHA\n' : ''}uniform float mapSoftMean;\nuniform float mapSoftStrength;\nuniform float mapSoftMin;\nuniform float mapSoftMax;`)
    .replace('#include <map_fragment>', FRAG);
}

export function softenMap<M extends THREE.MeshStandardMaterial>(m: M, spec: Partial<MapSoftenSpec> = {}): M {
  if (m.userData[MAP_SOFTEN_KEY]) return m;
  const s = { ...DEFAULT, ...spec };
  const u = { mapSoftMean: { value: s.mean }, mapSoftStrength: { value: s.strength }, mapSoftMin: { value: s.min }, mapSoftMax: { value: s.max } };
  m.userData[MAP_SOFTEN_KEY] = u;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = patchMapSoften(shader.fragmentShader, s.mono === true, s.alpha === true);
  };
  m.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${MAP_SOFTEN_KEY}${s.mono ? 'R' : ''}${s.alpha ? 'A' : ''}`;
  };
  m.needsUpdate = true;
  return m;
}

export interface GrainMapSpec {
  /** Metres of surface per grain repeat (the region's UVs must tile at this: `tiledBox(..., tileForMaterial(m))`). */
  tile: number;
  /** How much of the grain's variation shows (0 flat, 1 the grain's full +-34%). */
  strength: number;
  /**
   * Near detail strength (Medium and High, `useDetail` grain at 4.7 x the map's frequency, faded by 3.4 m): the fine fleck
   * close up, where the 256 px map alone spreads one texel over several pixels. Default 0.4.
   */
  detail?: number;
}

/**
 * P7-265: a plain colour surface (carpet, painted steel) gets a texture with no new texture memory: the shared grain
 * (`grainTexture`, 256 px, R8, mean 0.5) as its colour map, read as grey round its mean (`softenMap` mono), so the
 * material's colour stays its mean colour and the surface shows a fine fleck. Patch order matters: any `useDetail` goes on
 * before `softenMap` (softenMap replaces `map_fragment`; the detail inserts after it). A clone shares the grain's image and GPU
 * upload; the region's sweep disposes the clone only. Sets `userData.tileMeters` for `tileForMaterial`.
 */
export function grainMap<M extends THREE.MeshStandardMaterial>(m: M, spec: GrainMapSpec): M {
  if (m.userData[MAP_SOFTEN_KEY]) return m;
  m.map = grainTexture().clone();
  m.map.name = 'p7265_grain_map';
  m.map.anisotropy = texAnisotropy();
  m.userData['tileMeters'] = spec.tile;
  // The detail first: softenMap replaces `map_fragment` and the detail inserts after it.
  if (detailOn()) useDetail(m, { source: 'grain', k: 4.7, strength: spec.detail ?? 0.4 });
  return softenMap(m, { mean: 0.5, strength: spec.strength, min: 0.5, max: 1.5, mono: true });
}
