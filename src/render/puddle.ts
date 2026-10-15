import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeWettable } from './materials';
import type { QualityPreset } from './quality';

/** Irregular puddle outline (radial noise), in the XZ plane, deterministic from `seed`. */
export function puddleShape(rx: number, rz: number, seed: number, points = 28): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const n = 1 + 0.16 * Math.sin(a * 3 + seed) + 0.09 * Math.sin(a * 5 + seed * 2.3) + 0.05 * Math.sin(a * 9 + seed * 0.7);
    const x = Math.cos(a) * rx * n;
    const y = Math.sin(a) * rz * n;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

/**
 * Soft-edged puddle surface in the XY plane (before it is laid flat): a centre vertex, an opaque inner ring and a
 * transparent outer ring, so the edge fades like a wet film instead of a hard polygon. Vertex colour carries alpha.
 */
export function puddleGeometry(rx: number, rz: number, seed: number, yaw = 0, points = 28): THREE.BufferGeometry {
  const outline = puddleShape(rx, rz, seed, points).getPoints(points).slice(0, points);
  const n = outline.length;
  const pos: number[] = [0, 0, 0];
  const col: number[] = [1, 1, 1, 1];
  const INNER = 0.8;
  const OUTER = 1.12;
  for (const k of [INNER, OUTER]) {
    for (const p of outline) {
      pos.push(p.x * k, p.y * k, 0);
      col.push(1, 1, 1, k === INNER ? 1 : 0);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(0, 1 + i, 1 + j); // fan
    idx.push(1 + i, 1 + n + i, 1 + n + j, 1 + i, 1 + n + j, 1 + j); // fade ring
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  geo.rotateZ(yaw);
  return geo;
}

const REFLECT_SHADER = {
  name: 'PuddleReflector',
  uniforms: {
    color: { value: null as THREE.Color | null },
    tDiffuse: { value: null as THREE.Texture | null },
    textureMatrix: { value: null as THREE.Matrix4 | null },
    // P2-135: how much the film covers the floor (the floor under it shows through the rest), the reflection's colour
    // saturation and its brightest channel (a bright red sign reads as blood in a dark film).
    opacity: { value: 0.88 },
    saturation: { value: 1 },
    cap: { value: 1e3 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    attribute vec4 color;
    varying vec4 vUv;
    varying float vEdge;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vEdge = color.a;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float opacity;
    uniform float saturation;
    uniform float cap;
    varying vec4 vUv;
    varying float vEdge;
    void main() {
      vec2 uv = vUv.xy / vUv.w;
      vec3 refl = texture2D(tDiffuse, uv).rgb;
      float luma = dot(refl, vec3(0.2126, 0.7152, 0.0722));
      refl = mix(vec3(luma), refl, saturation);
      refl = min(refl, vec3(cap));
      gl_FragColor = vec4(refl * color, opacity * smoothstep(0.0, 1.0, vEdge));
    }`,
};

/** Objects left out of every planar puddle reflection (see `skipInReflections`). */
const notReflected = new Set<THREE.Object3D>();

/**
 * Leaves `obj` out of the planar puddle reflections (High only): each Reflector renders the whole scene again, so a heavy
 * actor (the den hub clan, about 50k triangles a rat) counts once more per puddle in view. Returns the remover.
 */
export function skipInReflections(obj: THREE.Object3D): () => void {
  notReflected.add(obj);
  return () => {
    notReflected.delete(obj);
  };
}

/**
 * At most this many planar reflections render per frame (null: no limit, the default). Over the limit the puddles in view
 * take turns, stalest first; a puddle that waits keeps its last reflection (one frame old at 60 fps, still and dim).
 */
let reflectionCap: number | null = null;
let frame = 0;
/** Reflectors in view last frame and this one, and how many rendered this frame. */
let seenLast = new Set<Reflector>();
let seenNow = new Set<Reflector>();
let renderedNow = 0;
/** The reflectors chosen for this frame (the `reflectionCap` stalest of last frame's), built on the frame's first call. */
let chosen: Set<Reflector> | null = null;
const lastDrawn = new WeakMap<Reflector, number>();

/** Limits the planar reflections per frame (the den hub sets 1); null lifts the limit. Returns the remover. */
export function capReflections(n: number | null): () => void {
  reflectionCap = n;
  return () => {
    if (reflectionCap === n) reflectionCap = null;
  };
}

/**
 * P2B-003: planar reflection targets are drawn at this share of their built edge (1, the default: as built). The den hub
 * draws them at half: one puddle a frame, seen past the clan, did not need 512 px.
 */
let reflectionScale = 1;

/** Sets the planar reflection target scale (0.25..1); returns the remover (back to 1). */
export function scaleReflections(k: number): () => void {
  reflectionScale = Math.min(1, Math.max(0.25, k));
  const set = reflectionScale;
  return () => {
    if (reflectionScale === set) reflectionScale = 1;
  };
}

/** The target edge in px for a reflection built at `res` under the current scale. Exported for the unit test. */
export function reflectionEdge(res: number): number {
  return Math.max(64, Math.round(res * reflectionScale));
}

/** RenderSystem calls this once per frame before drawing (the reflection turn order counts frames). */
export function beginReflectionFrame(): void {
  frame++;
  seenLast = seenNow;
  seenNow = new Set();
  renderedNow = 0;
  chosen = null;
}

/** Whether `refl` may render its reflection now under the cap, and records the turn (exported for the unit test). */
export function mayReflect(refl: Reflector): boolean {
  seenNow.add(refl);
  if (reflectionCap === null) return true;
  chosen ??= reflectionTurn([...seenLast], (r) => lastDrawn.get(r) ?? -1, reflectionCap);
  // A puddle new in view goes ahead when the chosen ones left room (it is the stalest next frame otherwise).
  const go = renderedNow < reflectionCap && (chosen.has(refl) || !seenLast.has(refl));
  if (go) {
    renderedNow++;
    lastDrawn.set(refl, frame);
  }
  return go;
}

/** The `cap` items drawn longest ago (never drawn first), in a stable order for ties. Exported for the unit test. */
export function reflectionTurn<T>(items: readonly T[], drawnAt: (t: T) => number, cap: number): Set<T> {
  return new Set(
    items
      .map((t, i) => ({ t, i, at: drawnAt(t) }))
      .sort((a, b) => a.at - b.at || a.i - b.i)
      .slice(0, Math.max(0, cap))
      .map((e) => e.t),
  );
}

/**
 * P2B-003: a planar reflection draws only what comes within this many metres (across the floor) of its puddles and
 * reaches above their plane. Each reflection rendered the whole region again (about 85 draws on High); a wall or prop
 * further off shows in a puddle only as a few dim pixels at the far rim, under the film and its tint.
 */
export const REFLECT_REACH = 3;

/** Debug: how many drawables the last reflection kept and left out (`REFLECT_REACH`), and the share of its target it drew. */
export const reflectStats = { kept: 0, culled: 0, share: 1 };

/** The puddles' area on the floor (world x and z, grown by `reach`) and their plane's height. */
export interface ReflectArea {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

/**
 * Whether a drawable with the world bounding sphere (`c`, `r`) can show in a planar reflection of `area`: some of it
 * above the plane and within the grown area across the floor. Exported for the unit test.
 */
export function reflectsIn(area: ReflectArea, c: THREE.Vector3, r: number): boolean {
  if (c.y + r < area.y) return false;
  const dx = Math.max(area.minX - c.x, 0, c.x - area.maxX);
  const dz = Math.max(area.minZ - c.z, 0, c.z - area.maxZ);
  return dx * dx + dz * dz <= r * r;
}

const _box = new THREE.Box3();
const _sphere = new THREE.Sphere();
const _corner = new THREE.Vector3();
const _corners = Array.from({ length: 8 }, () => new THREE.Vector3());
const _clipped = Array.from({ length: 8 + 12 }, () => new THREE.Vector3());
/** The 12 edges of a box by corner index (bit 0 x, bit 1 y, bit 2 z). */
const BOX_EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

/**
 * P2B-003: a planar reflection draws only the part of its target the puddles can sample. The target is sampled at each
 * puddle fragment's position seen by the reflection camera, the main camera mirrored in the plane: for points on the
 * plane that is the main camera's screen position with x flipped (the mirror turns the camera's right axis round). So
 * the puddles' screen box, flipped and padded, is a scissor for the reflection render: no visible change, and the
 * texels outside it are never read. Debug switch for A/B: `scissorReflections(false)`.
 */
let reflectScissor = true;
export function scissorReflections(on: boolean): void {
  reflectScissor = on;
}
/** Share of the target edge added round the scissor box on each side (the one frame lag of a puddle that waits its turn). */
export const SCISSOR_PAD = 0.04;

/**
 * The reflection target's scissor box (target pixels, origin bottom left) for puddles inside the world box `box` seen by
 * `camera` (the part of the box in front of the lens), or null for the whole target. Exported for the unit test.
 */
export function reflectionScissor(box: THREE.Box3, camera: THREE.Camera, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  // The box in view space (looking down -z), clipped to the near side of the lens: corners in front, and where an edge
  // between a corner in front and one behind crosses a plane just in front of the lens.
  const near = Math.max(1e-3, (camera as THREE.PerspectiveCamera).near ?? 0.01);
  for (let i = 0; i < 8; i++) {
    const p = _corners[i] as THREE.Vector3;
    p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(camera.matrixWorldInverse);
  }
  let n = 0;
  const add = (v: THREE.Vector3): void => {
    (_clipped[n++] as THREE.Vector3).copy(v);
  };
  for (let i = 0; i < 8; i++) if ((_corners[i] as THREE.Vector3).z < -near) add(_corners[i] as THREE.Vector3);
  if (n === 0) return { x: 0, y: 0, w: 1, h: 1 }; // all behind the lens: nothing to sample
  for (const [i, j] of BOX_EDGES) {
    const a = _corners[i] as THREE.Vector3;
    const b = _corners[j] as THREE.Vector3;
    if (a.z < -near === b.z < -near) continue;
    const t = (-near - a.z) / (b.z - a.z);
    add(_corner.copy(a).lerp(b, t));
  }
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let k = 0; k < n; k++) {
    const p = (_clipped[k] as THREE.Vector3).applyMatrix4(camera.projectionMatrix);
    // applyMatrix4 divides by w: NDC. The reflection camera sees the plane mirrored left to right.
    const u = 0.5 - 0.5 * p.x;
    const v = 0.5 + 0.5 * p.y;
    x0 = Math.min(x0, u);
    x1 = Math.max(x1, u);
    y0 = Math.min(y0, v);
    y1 = Math.max(y1, v);
  }
  const pad = SCISSOR_PAD;
  const px0 = Math.max(0, Math.floor((x0 - pad) * w) - 2);
  const px1 = Math.min(w, Math.ceil((x1 + pad) * w) + 2);
  const py0 = Math.max(0, Math.floor((y0 - pad) * h) - 2);
  const py1 = Math.min(h, Math.ceil((y1 + pad) * h) + 2);
  if (px1 <= px0 || py1 <= py0) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: px0, y: py0, w: px1 - px0, h: py1 - py0 };
}

/** The world bounding sphere of a drawable, or null when it has none ready (never computed here: a skinned mesh would skin on the CPU). */
function worldSphere(o: THREE.Object3D, out: THREE.Sphere): THREE.Sphere | null {
  const m = o as THREE.Mesh & { boundingSphere?: THREE.Sphere | null };
  const local = (m as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.BatchedMesh).isBatchedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh ? (m.boundingSphere ?? null) : (m.geometry?.boundingSphere ?? null);
  if (!local) return null;
  return out.copy(local).applyMatrix4(o.matrixWorld);
}

/**
 * Wraps a Reflector's render: under a cap it may skip a frame (keeping its last texture and matrix), the
 * `notReflected` objects are hidden while it draws (as the Reflector hides itself), and so is every drawable that cannot
 * show in it (`REFLECT_REACH`, P2B-003).
 */
function wrapReflector(refl: Reflector, res: number): void {
  const draw = refl.onBeforeRender;
  const hidden: THREE.Object3D[] = [];
  refl.geometry.computeBoundingBox();
  const area: ReflectArea = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, y: 0 };
  refl.onBeforeRender = function (this: Reflector, ...args: Parameters<THREE.Object3D['onBeforeRender']>) {
    if (!mayReflect(this)) return;
    const edge = reflectionEdge(res);
    const target = this.getRenderTarget();
    if (target.width !== edge) target.setSize(edge, edge);
    hidden.length = 0;
    for (const o of notReflected) {
      if (!o.visible) continue;
      o.visible = false;
      hidden.push(o);
    }
    const scene = args[1];
    const geoBox = this.geometry.boundingBox;
    if (geoBox) {
      _box.copy(geoBox).applyMatrix4(this.matrixWorld);
      area.minX = _box.min.x - REFLECT_REACH;
      area.maxX = _box.max.x + REFLECT_REACH;
      area.minZ = _box.min.z - REFLECT_REACH;
      area.maxZ = _box.max.z + REFLECT_REACH;
      area.y = _box.min.y;
      let kept = 0;
      let culled = 0;
      scene.traverseVisible((o) => {
        const d = o as THREE.Mesh;
        if (!(d.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) || o === this) return;
        // Only leaves with a ready bounding sphere that frustum culling also trusts (rain and sky follow the camera).
        if (o.children.length > 0 || !o.frustumCulled) return;
        const sph = worldSphere(o, _sphere);
        if (!sph) return;
        if (reflectsIn(area, sph.center, sph.radius)) {
          kept++;
          return;
        }
        culled++;
        hidden.push(o);
      });
      // Hidden after the walk (traverseVisible would skip a hidden object's children, and the walk must see them all).
      for (let i = hidden.length - culled; i < hidden.length; i++) (hidden[i] as THREE.Object3D).visible = false;
      reflectStats.kept = kept;
      reflectStats.culled = culled;
    }
    // The part of the target the puddles can sample (P2B-003), from the box of this frame's camera.
    if (geoBox) {
      const r = reflectScissor ? reflectionScissor(_box.copy(geoBox).applyMatrix4(this.matrixWorld), args[2], target.width, target.height) : null;
      if (r && r.w * r.h < target.width * target.height) {
        target.scissor.set(r.x, r.y, r.w, r.h);
        target.scissorTest = true;
        reflectStats.share = +((r.w * r.h) / (target.width * target.height)).toFixed(3);
      } else {
        target.scissorTest = false;
        reflectStats.share = 1;
      }
    }
    try {
      draw.apply(this, args);
    } finally {
      for (const o of hidden) o.visible = true;
    }
  };
}

/**
 * A hero puddle lying on the ground at y = `y`. High quality uses a planar reflection (a second scene render, so use
 * sparingly); other presets use a dark physical material on the neon PMREM environment with its specular clamped,
 * so a point light (vending machine, signs) cannot blow out into a flat white or pink smear.
 */
export function createPuddle(quality: QualityPreset, opts: { rx: number; rz: number; seed: number; y?: number; yaw?: number; /** Water colour of the env puddle (default near black; a pale tile floor wants a lighter grey blue). */ tint?: number; /** Planar reflection target edge in px (default 1024). */ resolution?: number }): THREE.Mesh {
  return puddleMesh(quality, puddleGeometry(opts.rx, opts.rz, opts.seed, opts.yaw ?? 0), opts);
}

/**
 * How a puddle set looks (all optional; the defaults are the street's dark rain puddles). P2-135: a thin film on pale
 * concrete wants the floor to show through it (`opacity`), a warm reflection tint and a tamed reflection of bright
 * signs (`saturation`, `cap`), or it reads as tar or blood.
 */
export interface PuddleLook {
  y?: number;
  /** Water colour of the env puddle (Medium and Low; default near black). */
  tint?: number;
  /** Planar reflection target edge in px (default 1024). */
  resolution?: number;
  /** Cover of the film over the floor, 0..1 (planar default 0.88, env default 1). */
  opacity?: number;
  /** Planar reflection tint (default 0x9aa6b4, a cool grey). */
  reflectTint?: number;
  /** Planar reflection colour saturation 0..1 (default 1). */
  saturation?: number;
  /** Planar reflection's brightest channel, linear (default: no cap). */
  cap?: number;
}

/**
 * P2B-009: weather drives the puddles of a region whose floor gets wet (`wetFloor`): every puddle set under `root` shows
 * at `k` of its built cover (the look's `reflectWet`), and is hidden at 0 (a dry or clear look: no puddle, no planar
 * reflection pass). Indoor puddles (the den's drips) are always at 1. Returns how many puddle meshes it set.
 */
export function setPuddleWet(root: THREE.Object3D, k: number): number {
  const w = Math.min(1, Math.max(0, k));
  let n = 0;
  root.traverse((o) => {
    if (!o.userData['puddleSpots']) return;
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.Material & { uniforms?: Record<string, THREE.IUniform<number>> };
    const u = mat.uniforms?.['opacity'];
    const base = (o.userData['puddleBase'] as number | undefined) ?? (u ? u.value : mat.opacity);
    o.userData['puddleBase'] = base;
    if (u) u.value = base * w;
    else mat.opacity = base * w;
    mesh.visible = w > 0.01;
    n++;
  });
  return n;
}

/** One puddle of a `createPuddleSet`: centre (x, z) on the shared ground plane. */
export interface PuddleSpot {
  x: number;
  z: number;
  rx: number;
  rz: number;
  seed: number;
  yaw?: number;
}

/**
 * Several puddles on one ground plane as ONE mesh (P2-119): on High one planar reflection pass serves them all (a
 * Reflector renders the whole scene once per frame, so two separate hero puddles cost two extra scene renders), and one
 * draw call. The mesh sits at the world origin's x and z; each spot is baked into the geometry.
 */
export function createPuddleSet(quality: QualityPreset, spots: readonly PuddleSpot[], opts: PuddleLook = {}): THREE.Mesh {
  const parts = spots.map((p) => {
    const g = puddleGeometry(p.rx, p.rz, p.seed, p.yaw ?? 0);
    // Local XY before the mesh is laid flat (rotation.x = -PI/2): local +y is world -z.
    g.translate(p.x, -p.z, 0);
    return g;
  });
  const geo = parts.length === 1 ? (parts[0] as THREE.BufferGeometry) : mergeGeometries(parts, false);
  if (parts.length > 1) for (const g of parts) g.dispose();
  if (!geo) throw new Error('createPuddleSet: puddle geometries did not merge');
  const mesh = puddleMesh(quality, geo, opts);
  // P2B-009: the Medium reflection cards treat these spots as always wet (world x and z: the set sits at the origin).
  mesh.userData['puddleSpots'] = spots.map((p) => ({ x: p.x, z: p.z, rx: p.rx, rz: p.rz }));
  return mesh;
}

function puddleMesh(quality: QualityPreset, geo: THREE.BufferGeometry, opts: PuddleLook): THREE.Mesh {
  const y = opts.y ?? 0.004;
  if (quality.planarPuddles) {
    const res = opts.resolution ?? 1024;
    const refl = new Reflector(geo, {
      textureWidth: res,
      textureHeight: res,
      clipBias: 0.0005,
      color: new THREE.Color(opts.reflectTint ?? 0x9aa6b4),
      multisample: 0,
      shader: REFLECT_SHADER,
    });
    const rm = refl.material as THREE.ShaderMaterial;
    const u = rm.uniforms as Record<string, THREE.IUniform<number>>;
    if (u['opacity']) u['opacity'].value = opts.opacity ?? 0.88;
    if (u['saturation']) u['saturation'].value = opts.saturation ?? 1;
    if (u['cap']) u['cap'].value = opts.cap ?? 1e3;
    rm.transparent = true;
    rm.depthWrite = false;
    rm.polygonOffset = true;
    rm.polygonOffsetFactor = -2;
    refl.rotation.x = -Math.PI / 2; // the Reflector plane is local XY with normal +Z
    refl.position.y = y;
    refl.name = 'puddle:planar';
    wrapReflector(refl, res);
    return refl;
  }
  geo.rotateX(-Math.PI / 2);
  const mat = makeWettable(
    new THREE.MeshPhysicalMaterial({
      color: opts.tint ?? 0x0a0f18,
      roughness: 0.3,
      metalness: 0,
      specularIntensity: 0.3, // scales point-light and environment specular alike: dim tinted reflection, no clipping
      vertexColors: true,
      transparent: true,
      opacity: opts.opacity ?? 1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    { dryRoughness: 0.32, wetRoughness: 0.3, darken: 1, envBoost: 0.8 },
  );
  const m = new THREE.Mesh(geo, mat);
  m.position.y = y;
  m.name = 'puddle:env';
  return m;
}
