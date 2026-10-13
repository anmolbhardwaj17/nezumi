import type * as THREE from 'three';

/**
 * P2-169 attempt 2: the shadow pass's depth programs, made ahead without using them.
 *
 * three makes a shadow caster's depth program (plain, skinned, instanced, each keyed by the scene's lights) inside the
 * shadow pass of the first frame that draws it, and uses it at once: that first use waits on the driver's link on the main
 * thread (67 ms at the background compile of the den under load, inside the trip to the den). `captureShadowDepth` runs a
 * render with no draw at all and records which depth material the shadow pass would use for each caster (its state as the
 * pass set it); `compileShadowDepth` then makes that program for the scene's lights the way `renderer.compile` makes a
 * scene material's, so the caller can wait for the driver's parallel link (`isReady`) before the first draw.
 */

/** The depth material state the shadow pass sets per caster (`WebGLShadowMap.getDepthMaterial`): it shares one material. */
const STATE_KEYS = [
  'side',
  'visible',
  'wireframe',
  'wireframeLinewidth',
  'alphaMap',
  'alphaTest',
  'map',
  'clipShadows',
  'clippingPlanes',
  'clipIntersection',
  'displacementMap',
  'displacementScale',
  'displacementBias',
] as const;

export type DepthState = Partial<Record<(typeof STATE_KEYS)[number], unknown>>;

/** One depth material as the shadow pass would draw a caster with it. */
export interface DepthUse {
  material: THREE.Material;
  object: THREE.Object3D;
  state: DepthState;
}

/** The renderer calls the capture swaps out (a fake in tests). */
export interface CaptureRenderer {
  renderBufferDirect: (camera: unknown, scene: unknown, geometry: unknown, material: THREE.Material, object: THREE.Object3D, group: unknown) => void;
}

const idOf = (v: unknown): string => {
  if (v === null || v === undefined) return '-';
  const u = (v as { uuid?: string }).uuid;
  if (typeof u === 'string') return u;
  if (Array.isArray(v)) return `[${v.length}]`;
  return String(v);
};

/**
 * What decides a depth program besides the lights: the material and its state, and the kind of caster (skinned,
 * instanced, batched, morphed). Two uses with the same key make the same program, so one compile is enough.
 */
export function depthUseKey(use: DepthUse): string {
  const o = use.object as THREE.Object3D & {
    isSkinnedMesh?: boolean;
    isInstancedMesh?: boolean;
    isBatchedMesh?: boolean;
    instanceColor?: unknown;
    morphTexture?: unknown;
    geometry?: { morphAttributes?: Record<string, unknown[] | undefined> };
  };
  const morph = o.geometry?.morphAttributes ?? {};
  const kind = [
    o.isSkinnedMesh ? 's' : '',
    o.isInstancedMesh ? `i${o.instanceColor ? 'c' : ''}${o.morphTexture ? 'm' : ''}` : '',
    o.isBatchedMesh ? 'b' : '',
    Object.keys(morph)
      .filter((k) => (morph[k]?.length ?? 0) > 0)
      .map((k) => `${k}${morph[k]?.length}`)
      .join('+'),
  ].join('');
  const state = STATE_KEYS.map((k) => idOf(use.state[k])).join(',');
  return `${use.material.uuid}|${kind}|${state}`;
}

/**
 * Runs `render` with every draw dropped. A shadow pass draw (three passes no scene for it) is recorded in `into` by
 * `depthUseKey`: the depth material, the caster and the material's state at that moment. Nothing is drawn, so no program
 * is made or used; three still uploads the casters' buffers and sizes the shadow maps.
 */
export function captureShadowDepth(r: CaptureRenderer, render: () => void, into: Map<string, DepthUse>): void {
  const own = Object.prototype.hasOwnProperty.call(r, 'renderBufferDirect');
  const orig = r.renderBufferDirect;
  r.renderBufferDirect = (_camera, scene, _geometry, material, object) => {
    if (scene !== null) return;
    const state: DepthState = {};
    const m = material as unknown as Record<string, unknown>;
    for (const k of STATE_KEYS) if (k in m) state[k] = m[k];
    const use = { material, object, state };
    const key = depthUseKey(use);
    if (!into.has(key)) into.set(key, use);
  };
  try {
    render();
  } finally {
    if (own) r.renderBufferDirect = orig;
    else delete (r as Partial<CaptureRenderer>).renderBufferDirect;
  }
}

/** The renderer call `compileShadowDepth` needs (a fake in tests). */
export interface CompileRenderer {
  compile(scene: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene | null): unknown;
}

/**
 * Makes `use`'s depth program for `scene`'s lights without drawing or using it: the material gets back the state the
 * shadow pass gave it, and a stand-in of the caster (its own kind, skeleton and geometry, no children) is compiled with it
 * into `scene` with the fog off (the shadow pass draws with no scene, so no fog). Call it while the target the shadow pass
 * draws into has the same tone mapping and colour space (any render target: none, linear). Returns the material, whose
 * `currentProgram` is the program.
 */
export function compileShadowDepth(r: CompileRenderer, use: DepthUse, camera: THREE.Camera, scene: THREE.Scene): THREE.Material {
  const m = use.material as unknown as Record<string, unknown>;
  for (const k of STATE_KEYS) if (k in use.state) m[k] = use.state[k];
  const stand = Object.create(use.object) as THREE.Object3D & { material: THREE.Material };
  stand.material = use.material;
  stand.children = [];
  const fog = scene.fog;
  scene.fog = null;
  try {
    r.compile(stand, camera, scene);
  } finally {
    scene.fog = fog;
  }
  return use.material;
}
