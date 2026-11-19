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

/**
 * P6-071: a second cone for a subject the player must keep seeing (Shiro in his boss fight). While something solid sits
 * on the real camera's line to his body (`subjectCone`, `RegionRuntime.subjectOccluder`), every world fragment in a cone
 * from the camera to his body's centre dithers to near clear, and fades back after. His own materials are flagged
 * (`markOccluderSubject`) and are never cut by it; the camera path is untouched.
 */
export const SUBJECT_OCC = {
  /** Strongest fade at the centre (near clear: only a faint screen door of the slab stays). */
  maxFade: 0.96,
  /** P7-223: the full fade holds to this share of the radius, then eases out to the edge (the rat's cone uses 0.5: a wider ramp hides the grain). */
  inner: 0.3,
  /** Fade time constant (s). */
  tau: 0.12,
  /** The fade is held this long after the line clears, so a post brushing the line does not flicker. */
  hold: 0.35,
  /** Radius at his body: twice his farthest core point from the centre plus this (every core point is in the full fade). */
  margin: 0.05,
  minRadius: 0.16,
  maxRadius: 0.5,
  /** The cone stops this far before the centre. */
  clear: 0.02,
  /** A camera over his feet keeps the floor he stands on (feet plus this); from under his floor the deck itself is cut. */
  floorKeep: 0.012,
  /** A probe hit whose fade here is at least this counts as seen through (`occluderFadeAt`, the shiro_cam measure). */
  seenThrough: 0.6,
} as const;

/**
 * P7-344: the near cut. The rig keeps the camera clear of colliders only, so a thin drawn thing without one (a walkway's
 * handrail, a hanger rod, a cable) can pass a few cm in front of the lens: at 0.23 m a 2.5 cm rail filled a flat grey band
 * across the whole view (M18, the roof walkway's south mid rail while the rat swings). While the drawn index has a
 * triangle within `radius` of the camera and no collider is that close (so what is near is drawn only detail, never a wall
 * the camera hugs or a squeeze slot), every patched fragment closer than `radius` is dithered away: all of it inside
 * `inner` of the radius, easing out to none at the edge. The floor under the rat is kept (the cone's floor keep).
 */
export const NEAR_CUT = {
  radius: 0.45,
  inner: 0.7,
  /** Fade time constant (s): fast, the camera can swing onto a rail within a few frames. */
  tau: 0.03,
  /** Held this long after nothing is near any more, so a camera brushing past a rod does not flicker. */
  hold: 0.3,
} as const;

const uniforms = {
  uOccA: { value: new THREE.Vector3() },
  uOccB: { value: new THREE.Vector3() },
  uOccR: { value: OCCLUDER.radius as number },
  uOccClear: { value: OCCLUDER.ratClear as number },
  uOccFloor: { value: -1e6 },
  uOccOn: { value: 0 },
  uOcc2A: { value: new THREE.Vector3() },
  uOcc2B: { value: new THREE.Vector3() },
  uOcc2R: { value: SUBJECT_OCC.minRadius as number },
  uOcc2Clear: { value: SUBJECT_OCC.clear as number },
  uOcc2Floor: { value: -1e6 },
  uOcc2On: { value: 0 },
  uOccNearR: { value: NEAR_CUT.radius as number },
  uOccNearOn: { value: 0 },
};

const patched = new WeakSet<THREE.Material>();
const KEY = 'occ2';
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
uniform vec3 uOcc2A;
uniform vec3 uOcc2B;
uniform float uOcc2R;
uniform float uOcc2Clear;
uniform float uOcc2Floor;
uniform float uOcc2On;
uniform float uOccNearR;
uniform float uOccNearOn;
float occB2( vec2 a ) { a = floor( a ); return fract( a.x / 2.0 + a.y * a.y * 0.75 ); }
float occBayer( vec2 a ) { return occB2( 0.5 * a ) * 0.25 + occB2( a ); }
float occIGN( vec2 a ) { return fract( 52.9829189 * fract( dot( floor( a ), vec2( 0.06711056, 0.00583715 ) ) ) ); }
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
  if ( uOccNearOn > 0.003 && vOccW.y > uOccFloor ) {
    float occND = length( vOccW - uOccA );
    float occNK = ( 1.0 - smoothstep( uOccNearR * ${NEAR_CUT.inner.toFixed(2)}, uOccNearR, occND ) ) * uOccNearOn;
    if ( occNK > 0.995 || occNK > occIGN( gl_FragCoord.xy ) + 0.001 ) discard;
  }
`;
/** P6-071: the subject's cone (not compiled into the subject's own materials). Same shape as the rat's. P7-223: interleaved gradient noise instead of the 4x4 Bayer (a fine grain, not a visible screen door lattice). */
const FRAG_SUBJECT = `
  if ( uOcc2On > 0.003 && vOccW.y > uOcc2Floor ) {
    vec3 o2AB = uOcc2B - uOcc2A;
    float o2L = max( length( o2AB ), 1e-4 );
    float o2T = dot( vOccW - uOcc2A, o2AB ) / ( o2L * o2L );
    float o2TMax = 1.0 - uOcc2Clear / o2L;
    if ( o2T > 0.0 && o2T < o2TMax ) {
      float o2D = length( vOccW - ( uOcc2A + o2AB * o2T ) );
      float o2Rad = uOcc2R * ( 0.55 + 0.45 * o2T / max( o2TMax, 1e-3 ) );
      float o2K = ( 1.0 - smoothstep( o2Rad * ${SUBJECT_OCC.inner.toFixed(2)}, o2Rad, o2D ) ) * uOcc2On;
      if ( o2K > occIGN( gl_FragCoord.xy ) + 0.001 ) discard;
    }
  }
`;
/** The flag on a subject's own materials (Shiro's coat): the subject cone never cuts them. */
const SUBJECT_SELF = 'occSubjectSelf';
const isSubjectSelf = (m: THREE.Material): boolean => m.userData[SUBJECT_SELF] === true;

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
    shader.fragmentShader = FRAG_DECL + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${withDiscard(this) ? FRAG_BODY + (isSubjectSelf(this) ? '' : FRAG_SUBJECT) : ''}`);
  };
  m.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${KEY}${withDiscard(this) ? 'd' : ''}${isSubjectSelf(this) ? 's' : ''}`;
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

/**
 * P6-071: flags every material under `root` as the subject's own (call before `installOccluderDither`): the subject cone
 * never cuts them. Returns how many were flagged.
 */
export function markOccluderSubject(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).material : undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      if (isSubjectSelf(m)) continue;
      m.userData[SUBJECT_SELF] = true;
      if (patched.has(m)) m.needsUpdate = true;
      n++;
    }
  });
  return n;
}

/** Whether a material takes the dither (a probe ray's hit on one that does not is never seen through). */
export function occluderPatched(m: THREE.Material): boolean {
  return patched.has(m);
}

/** Live state for debug reads (cameraInfo). */
export const occluderState = { on: 0, target: 0 };
/** P7-344: the near cut's live state (`hold` s left after nothing drawn is near the camera). */
export const nearCutState = { on: 0, target: 0, hold: 0 };
/** P6-071: the subject cone's live state (`hold` s left of the fade after the line cleared). */
export const subjectOccState = { on: 0, target: 0, hold: 0 };

interface ConeIn {
  a: THREE.Vector3;
  b: THREE.Vector3;
  r: number;
  clear: number;
  floor: number;
  on: number;
  /** Where the full fade ends, as a share of the radius (default 0.5). */
  inner?: number;
}

/** The shader's cone, on the CPU: the fade (0 to 1, the share of the screen door cut) of a world fragment at `p`. */
export function coneFade(p: { x: number; y: number; z: number }, c: ConeIn): number {
  if (c.on <= 0.003 || p.y <= c.floor) return 0;
  const abx = c.b.x - c.a.x;
  const aby = c.b.y - c.a.y;
  const abz = c.b.z - c.a.z;
  const len = Math.max(Math.hypot(abx, aby, abz), 1e-4);
  const t = ((p.x - c.a.x) * abx + (p.y - c.a.y) * aby + (p.z - c.a.z) * abz) / (len * len);
  const tMax = 1 - c.clear / len;
  if (!(t > 0 && t < tMax)) return 0;
  const d = Math.hypot(p.x - (c.a.x + abx * t), p.y - (c.a.y + aby * t), p.z - (c.a.z + abz * t));
  const rad = c.r * (0.55 + (0.45 * t) / Math.max(tMax, 1e-3));
  const e0 = rad * (c.inner ?? 0.5);
  const x = Math.min(1, Math.max(0, (d - e0) / Math.max(rad - e0, 1e-6)));
  return (1 - x * x * (3 - 2 * x)) * c.on;
}

/**
 * P6-071: how far a world fragment at `p` (on a patched material) is dithered away now, by either cone (the rat's or the
 * subject's). The shiro_cam measure counts a blocker at `SUBJECT_OCC.seenThrough` or more as seen through.
 */
export function occluderFadeAt(p: { x: number; y: number; z: number }): number {
  const rat = coneFade(p, { a: uniforms.uOccA.value, b: uniforms.uOccB.value, r: uniforms.uOccR.value, clear: uniforms.uOccClear.value, floor: uniforms.uOccFloor.value, on: uniforms.uOccOn.value });
  const sub = coneFade(p, { a: uniforms.uOcc2A.value, b: uniforms.uOcc2B.value, r: uniforms.uOcc2R.value, clear: uniforms.uOcc2Clear.value, floor: uniforms.uOcc2Floor.value, on: uniforms.uOcc2On.value, inner: SUBJECT_OCC.inner });
  return Math.max(rat, sub, nearCutFade(p));
}

/** P7-344: the near cut's fade (0 to 1) of a world fragment at `p` now (the shader's, on the CPU). */
export function nearCutFade(p: { x: number; y: number; z: number }): number {
  const on = uniforms.uOccNearOn.value;
  if (on <= 0.003 || p.y <= uniforms.uOccFloor.value) return 0;
  const a = uniforms.uOccA.value;
  const d = Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
  const r = uniforms.uOccNearR.value;
  const e0 = r * NEAR_CUT.inner;
  const x = Math.min(1, Math.max(0, (d - e0) / Math.max(r - e0, 1e-6)));
  return (1 - x * x * (3 - 2 * x)) * on;
}

/**
 * P6-071: the subject cone for a body's core points seen from `camera`: its end (their centre), its radius (every point
 * well inside the full fade) and the floor kept (his feet, only for a camera over them).
 */
export function subjectCone(camera: { x: number; y: number; z: number }, core: ReadonlyArray<readonly [number, number, number]>, feetY: number): { center: THREE.Vector3; radius: number; floor: number } {
  const c = new THREE.Vector3();
  for (const q of core) c.add(new THREE.Vector3(q[0], q[1], q[2]));
  if (core.length) c.multiplyScalar(1 / core.length);
  let far = 0;
  for (const q of core) far = Math.max(far, Math.hypot(q[0] - c.x, q[1] - c.y, q[2] - c.z));
  const radius = Math.min(SUBJECT_OCC.maxRadius, Math.max(SUBJECT_OCC.minRadius, 2 * far + SUBJECT_OCC.margin));
  const floor = camera.y > feetY ? feetY + SUBJECT_OCC.floorKeep : -1e6;
  return { center: c, radius, floor };
}

/**
 * P6-071 per render frame: the subject cone from the real `camera` to `center` (radius `radius` at the body, fragments at or
 * under `floor` kept). `blocked`: something solid is on the line to his body now; the fade is held `SUBJECT_OCC.hold` s
 * after it clears. Call before the rat's `updateOccluder`, which owns the discard variant for both cones.
 */
export function updateSubjectOccluder(camera: THREE.Vector3, center: THREE.Vector3, radius: number, floor: number, blocked: boolean, dt: number): void {
  const st = subjectOccState;
  st.hold = blocked ? SUBJECT_OCC.hold : Math.max(0, st.hold - Math.max(0, dt));
  uniforms.uOcc2A.value.copy(camera);
  uniforms.uOcc2B.value.copy(center);
  uniforms.uOcc2R.value = radius;
  uniforms.uOcc2Floor.value = floor;
  st.target = st.hold > 0 ? SUBJECT_OCC.maxFade : 0;
  const k = 1 - Math.exp(-Math.max(0, dt) / SUBJECT_OCC.tau);
  st.on += (st.target - st.on) * k;
  if (st.on < 0.004 && st.target === 0) st.on = 0;
  uniforms.uOcc2On.value = st.on;
  if (st.on > 0 || st.target > 0) {
    offFor = 0;
    if (variantPin === null) setVariant(true);
  }
}

/** P6-071: the subject cone off at once (his fight ended, a manual camera). */
export function clearSubjectOccluder(): void {
  subjectOccState.on = 0;
  subjectOccState.target = 0;
  subjectOccState.hold = 0;
  uniforms.uOcc2On.value = 0;
}

/**
 * Per render frame: `camera` and `rat` (the rat's body centre) in world meters, `feetY` the rat's feet height, `blocked`
 * whether something is in the way. The fade eases in and out over `OCCLUDER.tau`.
 */
export function updateOccluder(camera: THREE.Vector3, rat: THREE.Vector3, feetY: number, blocked: boolean, dt: number, radius: number = OCCLUDER.radius, tau: number = OCCLUDER.tau, near = false): void {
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
  // P7-344: the near cut (drawn only detail within NEAR_CUT.radius of the camera), held a moment after it clears.
  const nc = nearCutState;
  nc.hold = near ? NEAR_CUT.hold : Math.max(0, nc.hold - Math.max(0, dt));
  nc.target = nc.hold > 0 ? 1 : 0;
  nc.on += (nc.target - nc.on) * (1 - Math.exp(-Math.max(0, dt) / NEAR_CUT.tau));
  if (nc.on < 0.004 && nc.target === 0) nc.on = 0;
  uniforms.uOccNearOn.value = nc.on;
  // P2B-003: the discard programs from the first frame of a fade until it has been off for VARIANT_HOLD s.
  // P6-071: the subject cone keeps the variant too.
  const inUse = occluderState.on > 0 || occluderState.target > 0 || subjectOccState.on > 0 || subjectOccState.target > 0 || nc.on > 0 || nc.target > 0;
  if (inUse) offFor = 0;
  else offFor += Math.max(0, dt);
  if (variantPin === null) setVariant(offFor < VARIANT_HOLD && (inUse || variantOn));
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
  nearCutState.on = 0;
  nearCutState.target = 0;
  nearCutState.hold = 0;
  uniforms.uOccNearOn.value = 0;
  clearSubjectOccluder();
  offFor = VARIANT_HOLD;
  if (variantPin === null) setVariant(false);
}
