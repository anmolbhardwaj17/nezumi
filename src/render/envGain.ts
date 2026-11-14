import * as THREE from 'three';

/**
 * P7-256: lifts what a metal material mirrors. The image based reflection (the environment map's radiance) is scaled by
 * `gain` and gets a floor `lift` (linear colour) added, for chrome in a room whose environment map is dimmer than what
 * the room really shows: the pachinko hall's `interior` map is a dark neutral room with two strips, so its machines'
 * chrome trim and trays mirrored mid grey, where a parlour's chrome mirrors a hall full of lit machines. Direct light and
 * the diffuse part are untouched. Render only. Chains any earlier onBeforeCompile; idempotent per material.
 */
export interface EnvGainSpec {
  gain: number;
  /** Added to the reflected radiance (linear RGB). */
  lift: [number, number, number];
}

export const ENV_GAIN_KEY = 'envGain';

/** The fragment patch on its own (tests): the uniforms declared, the IBL radiance scaled and lifted. */
export function patchEnvGain(src: string): string {
  if (!src.includes('#include <lights_fragment_maps>')) return src;
  return src
    .replace('#include <common>', '#include <common>\nuniform float envGainK;\nuniform vec3 envGainLift;')
    .replace(
      '#include <lights_fragment_maps>',
      '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )\n\tradiance = radiance * envGainK + envGainLift;\n#endif',
    );
}

export function useEnvGain<M extends THREE.MeshStandardMaterial>(m: M, spec: EnvGainSpec): M {
  if (m.userData[ENV_GAIN_KEY]) return m;
  const u = { envGainK: { value: spec.gain }, envGainLift: { value: new THREE.Vector3(...spec.lift) } };
  m.userData[ENV_GAIN_KEY] = u;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = patchEnvGain(shader.fragmentShader);
  };
  m.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${ENV_GAIN_KEY}`;
  };
  m.needsUpdate = true;
  return m;
}
