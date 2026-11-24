import * as THREE from 'three';

/**
 * Low ground mist (P2B-021, the arcade at dawn): wide soft banks lying on the floor, one instanced draw call, unlit, no
 * texture. Each bank is an upright quad turned about Y to face the camera (it never tilts, so its bottom edge stays on the
 * floor), densest a little over the floor and fading to nothing at its bottom edge (no hard line where it meets the tile),
 * its top and its ends, broken by slow value noise. Banks closer than `near` to the camera fade out, so walking through
 * one never fogs the whole screen. Normal alpha blending, no depth write, no fog; transparent, so the SSR never mirrors
 * it (P2B-009) and it is not a bake target or occluder.
 */
export interface MistBank {
  /** Centre of the bank on the floor (m). */
  x: number;
  z: number;
  /** Width and height of the bank (m). */
  w: number;
  h: number;
  /** P7-206: this bank's strength (0..1 times the mist's opacity, default 1) and its shade (x the colour, default 1). */
  a?: number;
  shade?: number;
}

export interface GroundMistOpts {
  color?: number;
  opacity?: number;
  /** Distance from the camera (m) under which a bank fades out. */
  near?: number;
  /** Drift of the noise (m per second, along x). */
  drift?: number;
  /** Floor height (m). */
  y?: number;
}

export interface GroundMist {
  mesh: THREE.Mesh;
  update(t: number): void;
  dispose(): void;
}

/**
 * Banks spread along a strip from `x0` to `x1` (pure and seeded, so shots are stable): one every `step` metres, alternating
 * sides of the centre line within `halfWidth`, widths and heights varied.
 */
export function mistBanks(x0: number, x1: number, halfWidth: number, step: number, seed = 1): MistBank[] {
  let s = seed * 9301 + 49297;
  const rnd = (): number => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const out: MistBank[] = [];
  let k = 0;
  for (let x = x0 + step / 2; x < x1; x += step, k++) {
    const side = k % 2 === 0 ? -1 : 1;
    out.push({ x: x + (rnd() - 0.5) * step * 0.6, z: side * halfWidth * (0.15 + 0.75 * rnd()), w: 2.2 + rnd() * 2.2, h: 0.45 + rnd() * 0.35 });
  }
  return out;
}

const VERT = /* glsl */ `
attribute vec4 aBank;
attribute vec2 aLook;
uniform float uFloor;
uniform float uNear;
varying vec2 vUv;
varying float vFade;
varying float vSeed;
varying vec2 vLook;
void main() {
  vLook = aLook;
  vec3 c = vec3(aBank.x, uFloor, aBank.y);
  vec2 to = cameraPosition.xz - c.xz;
  float d = length(to);
  vec2 f = d > 1e-4 ? to / d : vec2(0.0, 1.0);
  // Right vector of an upright quad facing the camera (turned about Y only).
  vec3 right = vec3(f.y, 0.0, -f.x);
  vec3 p = c + right * position.x * aBank.z + vec3(0.0, (position.y + 0.5) * aBank.w, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  vUv = uv;
  vSeed = aBank.x * 0.37 + aBank.y * 1.7;
  vFade = smoothstep(uNear, uNear * 2.5, d);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uDrift;
varying vec2 vUv;
varying float vFade;
varying float vSeed;
varying vec2 vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  // Densest a little over the floor: zero at the bottom edge (no line on the tile), gone by the top.
  float v = vUv.y;
  float prof = smoothstep(0.0, 0.18, v) * (1.0 - smoothstep(0.3, 1.0, v));
  float ends = smoothstep(0.0, 0.35, vUv.x) * smoothstep(0.0, 0.35, 1.0 - vUv.x);
  vec2 w = vec2(vUv.x * 3.0 + uTime * uDrift + vSeed, vUv.y * 1.6 + vSeed * 0.3);
  float n = noise(w) * 0.65 + noise(w * 2.7 + 5.3) * 0.35;
  float a = prof * ends * (0.45 + 0.75 * n) * vFade * uOpacity * vLook.x;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor * vLook.y, a);
}
`;

export function createGroundMist(banks: readonly MistBank[], o: GroundMistOpts = {}): GroundMist {
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  const data = new Float32Array(banks.length * 4);
  banks.forEach((b, i) => data.set([b.x, b.z, b.w, b.h], i * 4));
  geo.setAttribute('aBank', new THREE.InstancedBufferAttribute(data, 4));
  const look = new Float32Array(banks.length * 2);
  banks.forEach((b, i) => look.set([b.a ?? 1, b.shade ?? 1], i * 2));
  geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 2));
  geo.instanceCount = banks.length;
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uFloor: { value: o.y ?? 0 },
      uNear: { value: o.near ?? 0.8 },
      uDrift: { value: o.drift ?? 0.04 },
      uColor: { value: new THREE.Color(o.color ?? 0xb8c4d4) },
      uOpacity: { value: o.opacity ?? 0.2 },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ground_mist';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  return {
    mesh,
    update: (t) => {
      (mat.uniforms['uTime'] as { value: number }).value = t;
    },
    dispose: () => {
      base.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
