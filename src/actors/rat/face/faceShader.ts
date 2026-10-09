import * as THREE from 'three';

/**
 * Face rig shading (P2-073). Everything moves in the two existing rat materials, so the rat stays at 3 draw calls:
 *   - the eye material draws the eyeball (sclera, iris, a pupil that aims anywhere in the eye, a catch light) and both
 *     lids on the same ball: a lid edge is a plane through the eye's forward axis at an angle (`uLid*`), so the lids meet
 *     at the corners like real lids, and shut they overlap (no gap). Lid fragments are fur (the vertex colour) and rough.
 *     `ratEye` (per eye vertex): the rest direction from the eye centre in the eye's own frame (forward, up, out; the right
 *     eye mirrored onto the left one) and the side (+1 left, -1 right);
 *   - the fur material moves the brow tufts (`ratFace` 1 and 2: a raise along the head and a tilt about the brow's middle,
 *     in the rest pose before skinning) and the nose (`ratFace` 3), and paints the snout wrinkles.
 */

export interface EyeUniforms {
  uLidL: { value: THREE.Vector4 };
  uLidR: { value: THREE.Vector4 };
  uGazeL: { value: THREE.Vector3 };
  uGazeR: { value: THREE.Vector3 };
  uIrisL: { value: THREE.Color };
  uIrisR: { value: THREE.Color };
  /** x iris radius (rad), y and z pupil radius left and right, w catch light strength. */
  uEyeShape: { value: THREE.Vector4 };
  uCloudy: { value: THREE.Vector2 };
  uSclera: { value: THREE.Color };
  uPupilC: { value: THREE.Color };
}

export interface FurFaceUniforms {
  uBrowCL: { value: THREE.Vector3 };
  uBrowCR: { value: THREE.Vector3 };
  uBrowDL: { value: THREE.Vector3 };
  uBrowDR: { value: THREE.Vector3 };
  uBrowTL: { value: THREE.Vector3 };
  uBrowTR: { value: THREE.Vector3 };
  /** x raise (m), y tilt (rad, + inner end down). */
  uBrowL: { value: THREE.Vector2 };
  uBrowR: { value: THREE.Vector2 };
  uNose: { value: THREE.Vector3 };
  /** x smile (m the mouth corners lift, minus a pout), y the mouth front (rest z). */
  uMouth: { value: THREE.Vector2 };
  /** Nose tip (rest, model) and the wrinkle strength. */
  uWrinkle: { value: THREE.Vector4 };
}

export function eyeUniforms(): EyeUniforms {
  return {
    uLidL: { value: new THREE.Vector4(0.7, -0.78, 0, 0) },
    uLidR: { value: new THREE.Vector4(0.7, -0.78, 0, 0) },
    uGazeL: { value: new THREE.Vector3(0.32, 0, 0.95) },
    uGazeR: { value: new THREE.Vector3(0.32, 0, 0.95) },
    uIrisL: { value: new THREE.Color(0x24160e) },
    uIrisR: { value: new THREE.Color(0x24160e) },
    uEyeShape: { value: new THREE.Vector4(0.62, 0.4, 0.4, 1.1) },
    uCloudy: { value: new THREE.Vector2(0, 0) },
    uSclera: { value: new THREE.Color(0x1c130e) },
    uPupilC: { value: new THREE.Color(0x060506) },
  };
}

export function furFaceUniforms(): FurFaceUniforms {
  return {
    uBrowCL: { value: new THREE.Vector3() },
    uBrowCR: { value: new THREE.Vector3() },
    uBrowDL: { value: new THREE.Vector3(0, 0, 1) },
    uBrowDR: { value: new THREE.Vector3(0, 0, 1) },
    uBrowTL: { value: new THREE.Vector3(0, 1, 0) },
    uBrowTR: { value: new THREE.Vector3(0, 1, 0) },
    uBrowL: { value: new THREE.Vector2() },
    uBrowR: { value: new THREE.Vector2() },
    uNose: { value: new THREE.Vector3() },
    uMouth: { value: new THREE.Vector2() },
    uWrinkle: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
}

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Patches the glossy eye material (MeshStandardMaterial with vertex colours = the lid fur colour). */
export function patchEyeShader(shader: Shader, u: EyeUniforms): void {
  Object.assign(shader.uniforms, u);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 ratEye;\nvarying vec4 vRatEye;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRatEye = ratEye;');
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec4 vRatEye;
      uniform vec4 uLidL;
      uniform vec4 uLidR;
      uniform vec3 uGazeL;
      uniform vec3 uGazeR;
      uniform vec3 uIrisL;
      uniform vec3 uIrisR;
      uniform vec4 uEyeShape;
      uniform vec2 uCloudy;
      uniform vec3 uSclera;
      uniform vec3 uPupilC;
      float ratEyeHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 eP = normalize(vRatEye.xyz);
      bool eLeft = vRatEye.w > 0.0;
      vec4 eLid = eLeft ? uLidL : uLidR;
      vec3 eGaze = normalize(eLeft ? uGazeL : uGazeR);
      float ePupil = eLeft ? uEyeShape.y : uEyeShape.z;
      float eCloud = eLeft ? uCloudy.x : uCloudy.y;
      vec3 eIris = eLeft ? uIrisL : uIrisR;
      // Lid edges: angle about the forward axis, tilted so the inner (front) corner can sit lower or higher.
      float ePhiU = atan(eP.y + eLid.z * eP.x, eP.z);
      float ePhiL = atan(eP.y - eLid.w * eP.x, eP.z);
      float eAA = fwidth(ePhiU) * 0.8 + 0.004;
      float eCovU = smoothstep(eLid.x - eAA, eLid.x + eAA, ePhiU);
      float eCovL = 1.0 - smoothstep(eLid.y - eAA, eLid.y + eAA, ePhiL);
      float ratCover = max(eCovU, eCovL);
      // The ball (Anmol 2026-10-09: cute, no coloured irises): very dark glossy brown-black, a barely visible dark brown ring
      // round a black pupil that aims; a cloudy eye has a soft milky grey film over the whole ball.
      float eAng = acos(clamp(dot(eP, eGaze), -1.0, 1.0));
      float eAA2 = fwidth(eAng) * 0.8 + 0.003;
      float eIrisM = 1.0 - smoothstep(uEyeShape.x - eAA2, uEyeShape.x + eAA2, eAng);
      float ePupM = 1.0 - smoothstep(ePupil - eAA2, ePupil + eAA2, eAng);
      float eR = clamp(eAng / uEyeShape.x, 0.0, 1.0);
      vec3 eIrisC = eIris * (0.75 + 0.35 * smoothstep(0.55, 0.95, eR)) * (0.9 + 0.2 * ratEyeHash(floor(eP * 140.0)));
      vec3 eBall = mix(uSclera * (0.7 + 0.3 * clamp(eP.z, 0.0, 1.0)), eIrisC, eIrisM);
      eBall = mix(eBall, uPupilC, ePupM);
      vec3 eMilk = vec3(0.24, 0.26, 0.27) * (1.0 - 0.2 * ePupM);
      eBall = mix(eBall, eMilk, eCloud * 0.8);
      // The upper lid shades the top of the ball under it.
      eBall *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.3, eLid.x - ePhiU));
      // Lids: the fur colour with a fine grain, a dark lash line along each edge (where shut lids meet, a dark seam).
      vec3 eLidC = diffuseColor.rgb * (0.86 + 0.24 * ratEyeHash(floor(vRatEye.xyz * 420.0)));
      float eLashU = 1.0 - 0.62 * (1.0 - smoothstep(0.0, 0.15, ePhiU - eLid.x)) * eCovU;
      float eLashL = 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.11, eLid.y - ePhiL)) * eCovL;
      eLidC *= min(eLashU, eLashL);
      diffuseColor.rgb = mix(eBall, eLidC, ratCover);
      // Two catch lights (a big one high on the viewer's left of each eye, a small one low on the other side), so the dark eye
      // reads alive and friendly; mirrored per side, so both eyes show them on the same side as one light would.
      float eS1 = 1.0 - smoothstep(0.16, 0.2, acos(clamp(dot(eP, normalize(vec3(0.38 * vRatEye.w, 0.52, 0.76))), -1.0, 1.0)));
      float eS2 = 1.0 - smoothstep(0.055, 0.08, acos(clamp(dot(eP, normalize(vec3(-0.3 * vRatEye.w, -0.33, 0.89))), -1.0, 1.0)));
      float ratSpot = max(eS1, eS2 * 0.8) * (1.0 - ratCover) * (1.0 - 0.6 * eCloud);`,
    )
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.82, ratCover);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, ratCover);')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(ratSpot * uEyeShape.w);')
    // Glints on the glossy ball stay white: the coloured rim lights (magenta, cyan) made the eye look red (Anmol).
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular = vec3(dot(reflectedLight.directSpecular, vec3(0.299, 0.587, 0.114)));');
}

/** Vertex side of the fur material face patch: declarations (after `#include <common>`). */
export const FUR_FACE_VERTEX_DECL = `
attribute float ratFace;
uniform vec3 uBrowCL;
uniform vec3 uBrowCR;
uniform vec3 uBrowDL;
uniform vec3 uBrowDR;
uniform vec3 uBrowTL;
uniform vec3 uBrowTR;
uniform vec2 uBrowL;
uniform vec2 uBrowR;
uniform vec3 uNose;
uniform vec2 uMouth;`;

/** Vertex side: brows and nose move in the rest pose (after `#include <begin_vertex>`), skinning carries them. */
export const FUR_FACE_VERTEX = `
if (ratFace > 0.5) {
  if (ratFace < 2.5) {
    bool bLeft = ratFace < 1.5;
    vec3 bC = bLeft ? uBrowCL : uBrowCR;
    vec3 bD = bLeft ? uBrowDL : uBrowDR;
    vec3 bT = bLeft ? uBrowTL : uBrowTR;
    vec2 bB = bLeft ? uBrowL : uBrowR;
    float bS = dot(transformed - bC, bD);
    transformed += bT * (bB.x - bB.y * bS);
  } else if (ratFace < 3.5) {
    transformed += uNose;
  } else {
    // Mouth corners: the line rises toward its back ends (a small smile), the middle under the nose stays put.
    float mK = smoothstep(0.004, 0.02, uMouth.y - transformed.z);
    transformed.y += uMouth.x * mK * mK;
  }
}`;

export const FUR_FACE_FRAGMENT_DECL = `
uniform vec4 uWrinkle;`;

/** Fragment side (after the fur colour): wrinkles across the snout bridge behind the nose. */
export const FUR_FACE_FRAGMENT = `
if (uWrinkle.w > 0.01 && vRatTail < 0.0) {
  vec3 wQ = vRatP - uWrinkle.xyz;
  float wZ = -wQ.z;
  float wM = smoothstep(0.004, 0.0065, wZ) * (1.0 - smoothstep(0.0105, 0.0135, wZ)) * (1.0 - smoothstep(0.0018, 0.0045, abs(wQ.x))) * smoothstep(0.001, 0.0035, wQ.y);
  float wL = abs(fract(wZ / 0.0024 + 0.5 * abs(wQ.x) / 0.0024) - 0.5) * 2.0;
  diffuseColor.rgb *= 1.0 - 0.36 * uWrinkle.w * wM * (1.0 - smoothstep(0.15, 0.5, wL));
}`;
