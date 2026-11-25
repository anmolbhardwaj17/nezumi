import * as THREE from 'three';

/**
 * P7-425: form in the fog. With the night fog's FogExp2 (the shrine's 0.14 per m) anything past about 11 m is 95 percent
 * fog colour, so the far buildings (the hall's roof, the priest house, the temizuya, the side shrines) read as flat blue
 * grey slabs: their eaves, ridges, tiles and undersides all gone into one colour. The cedars and the town across the
 * street (P7-409) solved it by drawing unlit and veiling their own vertex colours; buildings the rat walks up to cannot.
 *
 * This patch changes only what the fog mixes in, so near (fog factor near 0) nothing changes: the colour the fog pulls
 * toward is the fog's colour shaded by the surface's facing (faces up toward the dark sky `top`, walls `side`, undersides
 * `under`, the fog's own light on them), by its albedo (`alb`: a pale plaster wall reads lighter in the haze than a dark
 * soffit; a tile map's rows and a normal map's ridges stay readable) and a slow world space variation (`vary`). The
 * surface keeps `1 - cap` of itself however far. The shading fades back to the plain fog between `far[0]` and `far[1]`
 * (view depth, m) so the farthest things still recede into one haze. Render only; chains any earlier onBeforeCompile;
 * idempotent per material.
 */
export interface HazeFormSpec {
  /** The fog colour's multiplier on faces pointing up, on walls, on faces pointing down. */
  top: number;
  side: number;
  under: number;
  /** Albedo: luminance the shading is relative to, the multiplier's clamp [lo, hi], and how much it counts (0 to 1). */
  alb: { mean: number; lo: number; hi: number; k: number };
  /** Slow world space variation (0 to 1: the shading's +- share). */
  vary: number;
  /** The most the fog takes (1: plain; 0.9: a tenth of the surface stays). */
  cap: number;
  /** View depth (m) over which the shading fades back to the plain fog. */
  far: [number, number];
}

export const HAZE_FORM_KEY = 'hazeForm';

export interface HazeFormUniforms {
  hazeShape: { value: THREE.Vector3 };
  hazeAlb: { value: THREE.Vector4 };
  hazeFar: { value: THREE.Vector3 };
  hazeVary: { value: number };
}

export function hazeFormUniforms(s: HazeFormSpec): HazeFormUniforms {
  return {
    hazeShape: { value: new THREE.Vector3(s.top, s.side, s.under) },
    hazeAlb: { value: new THREE.Vector4(s.alb.mean, s.alb.lo, s.alb.hi, s.alb.k) },
    hazeFar: { value: new THREE.Vector3(s.far[0], s.far[1], s.cap) },
    hazeVary: { value: s.vary },
  };
}

/** Sets a spec into existing uniforms (debug tuning: every material sharing them changes at once). */
export function setHazeForm(u: HazeFormUniforms, s: Partial<HazeFormSpec>): void {
  if (s.top !== undefined) u.hazeShape.value.x = s.top;
  if (s.side !== undefined) u.hazeShape.value.y = s.side;
  if (s.under !== undefined) u.hazeShape.value.z = s.under;
  if (s.alb) u.hazeAlb.value.set(s.alb.mean, s.alb.lo, s.alb.hi, s.alb.k);
  if (s.far) {
    u.hazeFar.value.x = s.far[0];
    u.hazeFar.value.y = s.far[1];
  }
  if (s.cap !== undefined) u.hazeFar.value.z = s.cap;
  if (s.vary !== undefined) u.hazeVary.value = s.vary;
}

const FOG_SHADED = `#ifdef USE_FOG
\t#ifdef FOG_EXP2
\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
\t#else
\t\tfloat fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
\t#endif
\tvec3 hzUpV = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
\tfloat hzN = clamp( dot( normalize( normal ), hzUpV ), -1.0, 1.0 );
\tfloat hzShape = hzN >= 0.0 ? mix( hazeShape.y, hazeShape.x, hzN ) : mix( hazeShape.y, hazeShape.z, - hzN );
\tfloat hzLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
\thzShape *= mix( 1.0, clamp( sqrt( max( hzLum, 0.0 ) / hazeAlb.x ), hazeAlb.y, hazeAlb.z ), hazeAlb.w );
\tvec3 hzW = cameraPosition + ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;
\tfloat hzV = sin( hzW.x * 0.53 + 1.3 * sin( hzW.z * 0.41 ) ) * sin( hzW.z * 0.37 + hzW.y * 0.6 );
\thzShape *= 1.0 + hazeVary * hzV;
\tfloat hzForm = 1.0 - smoothstep( hazeFar.x, hazeFar.y, vFogDepth );
\tvec3 hzCol = fogColor * mix( 1.0, hzShape, hzForm );
\tgl_FragColor.rgb = mix( gl_FragColor.rgb, hzCol, fogFactor * mix( 1.0, hazeFar.z, hzForm ) );
#endif`;

/** The fragment patch on its own (tests): the uniforms declared, the fog's mix shaded. Unchanged without the fog chunk. */
export function patchHazeForm(src: string): string {
  if (!src.includes('#include <fog_fragment>') || !src.includes('vViewPosition')) return src;
  return src
    .replace('#include <common>', '#include <common>\nuniform vec3 hazeShape;\nuniform vec4 hazeAlb;\nuniform vec3 hazeFar;\nuniform float hazeVary;')
    .replace('#include <fog_fragment>', FOG_SHADED);
}

/** Patches a lit material (standard or physical) to shade what its fog mixes in. Idempotent per material. */
export function useHazeForm<M extends THREE.Material>(m: M, u: HazeFormUniforms): M {
  if (m.userData[HAZE_FORM_KEY] || !(m as unknown as THREE.MeshStandardMaterial).isMeshStandardMaterial) return m;
  m.userData[HAZE_FORM_KEY] = u;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = patchHazeForm(shader.fragmentShader);
  };
  m.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${HAZE_FORM_KEY}`;
  };
  m.needsUpdate = true;
  return m;
}
