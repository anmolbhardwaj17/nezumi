import * as THREE from 'three';

/**
 * See-through occluders (P2-071, VERIFY.md rubric 13). When something sits between the follow camera and the rat (the
 * camera rig keeps its 0.3 m minimum arm and reports `through`, or the line to the rat's body is blocked), every world
 * fragment inside a thin cone from the camera to just short of the rat is screen-door dithered away. It is per pixel, so it
 * works on merged prop batches and instanced meshes alike, the shadow pass is untouched (the occluder still casts its
 * shadow), and the rat itself is never patched.
 *
 * The parameters are one shared set of uniforms: `installOccluderDither(root)` patches the materials under a root once
 * (onBeforeCompile plus a program cache key), `OCCLUDER.update(...)` drives them every frame.
 */
export const OCCLUDER = {
  /** Cone radius near the rat (m), enough to show the whole 20 cm body side on; it narrows to 55% at the camera. */
  radius: 0.12,
  /** The cone stops this far before the rat's centre (about half its width), so the rat itself is never in it. */
  ratClear: 0.05,
  /**
   * In tunnel framing the cone is always on with this thin radius: props without colliders (a glow strip, a cardboard cheek)
   * right on the line to the rat are cut, while the walls and ceiling of a 9 cm slot (4 cm or more from the line) stay.
   */
  lineRadius: 0.032,
  /** Fragments below the rat's feet plus this are kept (the floor it stands on is never cut). */
  floorKeep: 0.012,
  /** Strongest fade at the centre of the cone (1 removes everything, below 1 leaves a faint screen door of the wall). */
  maxFade: 0.82,
  /** Fade in and out time constant (s). */
  tau: 0.1,
  /** P2-159: fade in time constant while an actor (a landing cat, a passing cook) is on the line: it moves in fast. */
  actorTau: 0.035,
} as const;

const uniforms = {
  uOccA: { value: new THREE.Vector3() },
  uOccB: { value: new THREE.Vector3() },
  uOccR: { value: OCCLUDER.radius as number },
  uOccClear: { value: OCCLUDER.ratClear as number },
  uOccFloor: { value: -1e6 },
  uOccOn: { value: 0 },
};

const patched = new WeakSet<THREE.Material>();
const KEY = 'occ1';

const VERT_DECL = 'varying vec3 vOccW;\n';
const VERT_BODY = `
  {
    vec4 occP = vec4( transformed, 1.0 );
    #ifdef USE_BATCHING
      occP = batchingMatrix * occP;
    #endif
    #ifdef USE_INSTANCING
      occP = instanceMatrix * occP;
    #endif
    vOccW = ( modelMatrix * occP ).xyz;
  }
`;
const FRAG_DECL = `varying vec3 vOccW;
uniform vec3 uOccA;
uniform vec3 uOccB;
uniform float uOccR;
uniform float uOccClear;
uniform float uOccFloor;
uniform float uOccOn;
float occB2( vec2 a ) { a = floor( a ); return fract( a.x / 2.0 + a.y * a.y * 0.75 ); }
float occBayer( vec2 a ) { return occB2( 0.5 * a ) * 0.25 + occB2( a ); }
`;
const FRAG_BODY = `
  if ( uOccOn > 0.003 && vOccW.y > uOccFloor ) {
    vec3 occAB = uOccB - uOccA;
    float occL = max( length( occAB ), 1e-4 );
    float occT = dot( vOccW - uOccA, occAB ) / ( occL * occL );
    float occTMax = 1.0 - uOccClear / occL;
    if ( occT > 0.0 && occT < occTMax ) {
      float occD = length( vOccW - ( uOccA + occAB * occT ) );
      float occRad = uOccR * ( 0.55 + 0.45 * occT / max( occTMax, 1e-3 ) );
      float occK = ( 1.0 - smoothstep( occRad * 0.5, occRad, occD ) ) * uOccOn;
      if ( occK > occBayer( gl_FragCoord.xy ) + 0.001 ) discard;
    }
  }
`;

/** True for the built-in lit and unlit mesh materials that can take the patch. */
function patchable(m: THREE.Material): boolean {
  if (m.transparent || m.userData['noOccluderDither'] === true) return false;
  const x = m as THREE.Material & Record<string, boolean | undefined>;
  return x['isMeshStandardMaterial'] === true || x['isMeshLambertMaterial'] === true || x['isMeshPhongMaterial'] === true || x['isMeshBasicMaterial'] === true || x['isMeshToonMaterial'] === true;
}

/** Adds the dither to one material (idempotent). Returns true when it was patched now. */
export function patchOccluderMaterial(m: THREE.Material): boolean {
  if (patched.has(m) || !patchable(m)) return false;
  patched.add(m);
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERT_DECL + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_BODY}`);
    shader.fragmentShader = FRAG_DECL + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FRAG_BODY}`);
  };
  m.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${KEY}`;
  };
  m.needsUpdate = true;
  return true;
}

/** Patches every eligible material under `root`, skipping the subtrees in `skip` (the rat). Returns how many were patched. */
export function installOccluderDither(root: THREE.Object3D, skip: Array<THREE.Object3D | null | undefined> = []): number {
  const skipSet = new Set(skip.filter((o): o is THREE.Object3D => !!o));
  let n = 0;
  const visit = (o: THREE.Object3D): void => {
    if (skipSet.has(o)) return;
    const mat = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).material : undefined;
    if (mat) for (const m of Array.isArray(mat) ? mat : [mat]) if (patchOccluderMaterial(m)) n++;
    for (const c of o.children) visit(c);
  };
  visit(root);
  return n;
}

/** Live state for debug reads (cameraInfo). */
export const occluderState = { on: 0, target: 0 };

/**
 * Per render frame: `camera` and `rat` (the rat's body centre) in world meters, `feetY` the rat's feet height, `blocked`
 * whether something is in the way. The fade eases in and out over `OCCLUDER.tau`.
 */
export function updateOccluder(camera: THREE.Vector3, rat: THREE.Vector3, feetY: number, blocked: boolean, dt: number, radius: number = OCCLUDER.radius, tau: number = OCCLUDER.tau): void {
  uniforms.uOccR.value = radius;
  uniforms.uOccA.value.copy(camera);
  uniforms.uOccB.value.copy(rat);
  uniforms.uOccFloor.value = feetY + OCCLUDER.floorKeep;
  occluderState.target = blocked ? OCCLUDER.maxFade : 0;
  // A faster fade (an actor moving in) only speeds the fade in; the fade out keeps the normal time.
  const k = 1 - Math.exp(-Math.max(0, dt) / (occluderState.target > occluderState.on ? tau : OCCLUDER.tau));
  occluderState.on += (occluderState.target - occluderState.on) * k;
  if (occluderState.on < 0.004 && !blocked) occluderState.on = 0;
  uniforms.uOccOn.value = occluderState.on;
}

/** Turns the dither off at once (manual camera, region change). */
export function clearOccluder(): void {
  occluderState.on = 0;
  occluderState.target = 0;
  uniforms.uOccOn.value = 0;
}
