import * as THREE from 'three';

/**
 * The SSR mask (P2B-009, see `ssr.ts`): what a wettable opaque material writes into the scene alpha. Kept apart from the
 * post stack so `materials.ts` can patch materials without importing the post processing library.
 */

/** Alpha the mask may take away: a full mirror writes 0.25, a dry surface 1. */
export const SSR_MARK = 0.75;

/** Roughness where the mirror share starts to fall, and where it is gone (packed wet patches: mirror 0.15 to 0.44). */
export const SSR_ROUGH: Readonly<{ from: number; to: number }> = Object.freeze({ from: 0.2, to: 0.65 });

/**
 * Reflection strength for a look's wetness (pure): 0 up to 0.5 (dry, and the clear weather's damp 0.35), full at 0.95
 * (rain). Day rain (0.75) reflects about half. Shared with the Medium reflection cards.
 */
export function reflectWet(wetness: number): number {
  const t = Math.min(1, Math.max(0, (wetness - 0.5) / 0.45));
  return t * t * (3 - 2 * t);
}

/** The mirror share of a surface with this roughness (pure, the shader's mask). */
export function mirrorShare(roughness: number, p: { from: number; to: number } = SSR_ROUGH): number {
  const t = Math.min(1, Math.max(0, (roughness - p.from) / (p.to - p.from)));
  return 1 - t * t * (3 - 2 * t);
}

/** The scene alpha a surface writes (pure, the marker's formula). */
export function ssrMarkerAlpha(wet: number, roughness: number): number {
  return 1 - SSR_MARK * Math.min(1, Math.max(0, wet)) * mirrorShare(roughness);
}

/**
 * The marker's strength (`ssrWet`), one value shared by every patched material: 0 everywhere but on High with the SSR on
 * and a wet look (`SsrSystem.apply`). At 0 the marker writes alpha 1, exactly what three writes for an opaque surface.
 */
export const ssrWetUniform: THREE.IUniform<number> = { value: 0 };

const MARKER_KEY = 'ssrMarker';
export const SSR_PROGRAM_KEY = 'ssrm1';

/**
 * Makes an opaque wettable standard material write its mirror share into the scene alpha (idempotent). Compiled in on
 * every preset (a uniform, no program variant on a quality switch); only opaque programs (`OPAQUE`) write it.
 */
export function useSsrMarker(mat: THREE.MeshStandardMaterial): boolean {
  if (mat.userData[MARKER_KEY]) return false;
  mat.userData[MARKER_KEY] = true;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  const f = (n: number): string => n.toFixed(4);
  mat.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    shader.uniforms['ssrWet'] = ssrWetUniform;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float ssrWet;\n').replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
	#ifdef OPAQUE
		gl_FragColor.a = 1.0 - ${f(SSR_MARK)} * ssrWet * ( 1.0 - smoothstep( ${f(SSR_ROUGH.from)}, ${f(SSR_ROUGH.to)}, roughnessFactor ) );
	#endif`,
    );
  };
  mat.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${SSR_PROGRAM_KEY}`;
  };
  mat.needsUpdate = true;
  return true;
}

/** Whether a material carries the marker patch. */
export function hasSsrMarker(m: THREE.Material): boolean {
  return m.userData[MARKER_KEY] === true;
}

