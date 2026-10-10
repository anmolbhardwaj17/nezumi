import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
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
  uniforms: { color: { value: null as THREE.Color | null }, tDiffuse: { value: null as THREE.Texture | null }, textureMatrix: { value: null as THREE.Matrix4 | null } },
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
    varying vec4 vUv;
    varying float vEdge;
    void main() {
      vec2 uv = vUv.xy / vUv.w;
      vec3 refl = texture2D(tDiffuse, uv).rgb;
      gl_FragColor = vec4(refl * color, 0.88 * smoothstep(0.0, 1.0, vEdge));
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
 * Wraps a Reflector's render: under a cap it may skip a frame (keeping its last texture and matrix), and the
 * `notReflected` objects are hidden while it draws (as the Reflector hides itself).
 */
function wrapReflector(refl: Reflector): void {
  const draw = refl.onBeforeRender;
  const hidden: THREE.Object3D[] = [];
  refl.onBeforeRender = function (this: Reflector, ...args: Parameters<THREE.Object3D['onBeforeRender']>) {
    if (!mayReflect(this)) return;
    if (notReflected.size === 0) return draw.apply(this, args);
    hidden.length = 0;
    for (const o of notReflected) {
      if (!o.visible) continue;
      o.visible = false;
      hidden.push(o);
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
export function createPuddle(quality: QualityPreset, opts: { rx: number; rz: number; seed: number; y?: number; yaw?: number; /** Water colour of the env puddle (default near black; a pale tile floor wants a lighter grey blue). */ tint?: number }): THREE.Mesh {
  const geo = puddleGeometry(opts.rx, opts.rz, opts.seed, opts.yaw ?? 0);
  const y = opts.y ?? 0.004;
  if (quality.planarPuddles) {
    const refl = new Reflector(geo, {
      textureWidth: 1024,
      textureHeight: 1024,
      clipBias: 0.0005,
      color: new THREE.Color(0x9aa6b4),
      multisample: 0,
      shader: REFLECT_SHADER,
    });
    const rm = refl.material as THREE.ShaderMaterial;
    rm.transparent = true;
    rm.depthWrite = false;
    rm.polygonOffset = true;
    rm.polygonOffsetFactor = -2;
    refl.rotation.x = -Math.PI / 2; // the Reflector plane is local XY with normal +Z
    refl.position.y = y;
    refl.name = 'puddle:planar';
    wrapReflector(refl);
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
