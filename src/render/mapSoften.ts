import type * as THREE from 'three';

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
}

export const MAP_SOFTEN_KEY = 'mapSoften';

const DEFAULT: MapSoftenSpec = { mean: 0.06, strength: 0.3, min: 0.55, max: 1.15 };

const FRAG = /* glsl */ `
#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	sampledDiffuseColor.rgb = clamp( mix( vec3( 1.0 ), sampledDiffuseColor.rgb / mapSoftMean, mapSoftStrength ), vec3( mapSoftMin ), vec3( mapSoftMax ) );
	diffuseColor *= sampledDiffuseColor;
#endif
`;

/** The fragment patch on its own (tests): the map chunk replaced, the uniforms declared. */
export function patchMapSoften(src: string): string {
  if (!src.includes('#include <map_fragment>')) return src;
  return src
    .replace('#include <common>', '#include <common>\nuniform float mapSoftMean;\nuniform float mapSoftStrength;\nuniform float mapSoftMin;\nuniform float mapSoftMax;')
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
    shader.fragmentShader = patchMapSoften(shader.fragmentShader);
  };
  m.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${MAP_SOFTEN_KEY}`;
  };
  m.needsUpdate = true;
  return m;
}
