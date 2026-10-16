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
 *
 * P2B-003: the dither's `discard` is compiled only into the programs drawn while the dither is in use (`ditherVariant`).
 * A shader that may discard turns off the Apple GPU's hidden surface removal for every draw that uses it, so with the
 * discard in every world program each covered pixel was shaded once per surface over it (measured 1.5 to 2.4 ms of GPU
 * on the den, the den hub and the arcade at DPR 2). Every patched material has two programs: the plain one and the
 * discard one; `updateOccluder` switches all of them to the discard one the frame the fade starts and back after the
 * fade has been off for `VARIANT_HOLD` s. Both are compiled and drawn ahead (`RenderSystem.warm` and `precompile` draw
 * the discard variant too, `takeDitherWarmups` compiles it for materials patched later), so a switch never compiles.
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
/** Patched materials still alive (a material's dispose drops it). */
const live = new Set<THREE.Material>();
/** Patched materials whose two programs are not both compiled yet, with an object that draws each (for the warm up). */
const unwarmed = new Map<THREE.Material, THREE.Object3D>();
/** Every patched program has the discard compiled in (the dither is in use). */
let variantOn = false;
/** Debug pin (`region('ditherVariant', {on})`): true or false holds the variant, null lets the fade drive it. */
let variantPin: boolean | null = null;
/** Warm ups: every patched material (`all`) or some (`some`) compiled with (true) or without the discard for a moment. */
let forcedAll: boolean | null = null;
const forced = new Map<THREE.Material, boolean>();
/** Seconds the fade has been off (the variant switches back after `VARIANT_HOLD`). */
let offFor = 0;
/** The discard variant stays this long after the fade ends, so a camera brushing past a post does not flip every frame. */
export const VARIANT_HOLD = 1.5;

const withDiscard = (m: THREE.Material): boolean => forced.get(m) ?? forcedAll ?? variantOn;

function setVariant(on: boolean): void {
  if (variantOn === on) return;
  variantOn = on;
  if (forcedAll === null) for (const m of live) m.needsUpdate = true;
}

/** Whether the patched programs draw with the discard now (debug reads, tests). */
export function ditherVariant(): boolean {
  return variantOn;
}

/** Debug only: pins the variant on or off (null: the fade drives it again). Returns the variant now. */
export function pinDitherVariant(on: boolean | null): boolean {
  variantPin = on;
  if (on !== null) setVariant(on);
  return variantOn;
}

/**
 * Runs `fn` with every patched material (or only `mats`) compiled with the discard (`on`) or without it, then selects
 * back what was there before. For warm ups: `fn` compiles or draws, once each way, so both programs exist whatever the
 * dither is doing at the time (a trip through a pipe runs with the discard on; the region it prepares needs both).
 */
export function withDitherVariant<T>(fn: () => T, on = true, mats?: Iterable<THREE.Material>): T {
  if (!mats) {
    const was = forcedAll;
    const before = was ?? variantOn;
    forcedAll = on;
    if (before !== on) for (const m of live) m.needsUpdate = true;
    try {
      return fn();
    } finally {
      forcedAll = was;
      if ((was ?? variantOn) !== on) for (const m of live) m.needsUpdate = true;
    }
  }
  const now: THREE.Material[] = [];
  for (const m of mats) {
    if (!patched.has(m) || forced.has(m)) continue;
    const before = withDiscard(m);
    forced.set(m, on);
    if (before !== on) m.needsUpdate = true;
    now.push(m);
  }
  try {
    return fn();
  } finally {
    for (const m of now) {
      forced.delete(m);
      if (withDiscard(m) !== on) m.needsUpdate = true;
    }
  }
}

/** Marks materials as having both programs (a warm up drew or compiled them each way). */
export function ditherWarmed(mats?: Iterable<THREE.Material>): void {
  if (!mats) {
    unwarmed.clear();
    return;
  }
  for (const m of mats) unwarmed.delete(m);
}

/**
 * Up to `n` patched materials whose two programs are not both compiled yet, each with an object that draws it (guards,
 * cats and mission props patched after the load). The caller compiles them both ways with `withDitherVariant`.
 */
export function takeDitherWarmups(n: number, scene: THREE.Object3D): Array<{ material: THREE.Material; object: THREE.Object3D }> {
  const out: Array<{ material: THREE.Material; object: THREE.Object3D }> = [];
  if (unwarmed.size === 0) return out;
  for (const [material, object] of unwarmed) {
    if (out.length >= n) break;
    let top = object;
    while (top.parent) top = top.parent;
    // Not in the drawn scene: a region being prepared in the background (its `precompile` draws both programs) or gone.
    if (top !== scene) {
      if (!object.parent) unwarmed.delete(material);
      continue;
    }
    unwarmed.delete(material);
    if (live.has(material)) out.push({ material, object });
  }
  return out;
}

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
export function patchOccluderMaterial(m: THREE.Material, drawnBy?: THREE.Object3D): boolean {
  if (patched.has(m) || !patchable(m)) return false;
  patched.add(m);
  live.add(m);
  if (drawnBy) unwarmed.set(m, drawnBy);
  m.addEventListener('dispose', () => {
    live.delete(m);
    unwarmed.delete(m);
    forced.delete(m);
  });
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERT_DECL + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_BODY}`);
    // P2B-003: the discard only in the variant drawn while the dither is in use (the cache key below says which).
    shader.fragmentShader = FRAG_DECL + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${withDiscard(this) ? FRAG_BODY : ''}`);
  };
  m.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${KEY}${withDiscard(this) ? 'd' : ''}`;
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
    if (mat) for (const m of Array.isArray(mat) ? mat : [mat]) if (patchOccluderMaterial(m, o)) n++;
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
  // P2B-003: the discard programs from the first frame of a fade until it has been off for VARIANT_HOLD s.
  if (occluderState.on > 0 || occluderState.target > 0) offFor = 0;
  else offFor += Math.max(0, dt);
  if (variantPin === null) setVariant(offFor < VARIANT_HOLD && (occluderState.on > 0 || occluderState.target > 0 || variantOn));
}

/** P2B-024: the dither's line (camera to the rat), its radius at the rat and how far it is faded in (the light shafts thin there too). */
export function occluderLine(): { a: THREE.Vector3; b: THREE.Vector3; radius: number; on: number } {
  return { a: uniforms.uOccA.value, b: uniforms.uOccB.value, radius: uniforms.uOccR.value, on: uniforms.uOccOn.value };
}

/** Turns the dither off at once (manual camera, region change). */
export function clearOccluder(): void {
  occluderState.on = 0;
  occluderState.target = 0;
  uniforms.uOccOn.value = 0;
  offFor = VARIANT_HOLD;
  if (variantPin === null) setVariant(false);
}
