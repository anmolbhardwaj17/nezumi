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

const REFLECT_SHADER = {
  name: 'PuddleReflector',
  uniforms: { color: { value: null as THREE.Color | null }, tDiffuse: { value: null as THREE.Texture | null }, textureMatrix: { value: null as THREE.Matrix4 | null } },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    void main() {
      vec2 uv = vUv.xy / vUv.w;
      vec3 refl = texture2D(tDiffuse, uv).rgb;
      gl_FragColor = vec4(refl * color, 0.9);
    }`,
};

/**
 * A hero puddle lying on the ground at y = `y`. High quality uses a planar reflection (a second scene render, so use
 * sparingly); other presets use a dark, near-mirror standard material that picks up the neon environment map.
 */
export function createPuddle(quality: QualityPreset, opts: { rx: number; rz: number; seed: number; y?: number; yaw?: number }): THREE.Mesh {
  const geo = new THREE.ShapeGeometry(puddleShape(opts.rx, opts.rz, opts.seed), 1);
  geo.rotateZ(opts.yaw ?? 0); // in-plane rotation (the shape is built in XY before it is laid flat)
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
    return refl;
  }
  geo.rotateX(-Math.PI / 2);
  const mat = makeWettable(
    new THREE.MeshStandardMaterial({ color: 0x0a0f18, roughness: 0.2, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 }),
    { dryRoughness: 0.22, wetRoughness: 0.2, darken: 1, envBoost: 1.5 },
  );
  const m = new THREE.Mesh(geo, mat);
  m.position.y = y;
  m.name = 'puddle:env';
  return m;
}
