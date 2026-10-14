import * as THREE from 'three';

/**
 * A soft steam plume (P2-181: the Hotaru Ramen doorway, "behind the steam"): a few camera facing puffs in one instanced
 * draw call, all motion on the GPU from a time uniform (`update`). Each puff is born at the origin, rises and drifts,
 * grows, curls a little and fades; the shapes are cheap value noise, so no texture is needed. Normal alpha blending, no
 * depth write and no fog, unlit: `color` is the light the steam picks up from the shop.
 */
export interface SteamOpts {
  count?: number;
  /** Seconds a puff lives. */
  period?: number;
  /** How high a puff rises (m) and how far it drifts (m, world direction) over its life. */
  rise?: number;
  drift?: [number, number, number];
  /** Spread of the birth points (m). */
  spread?: number;
  /** Puff size at birth and at the end (m). */
  size?: [number, number];
  color?: number;
  opacity?: number;
  seed?: number;
}

export interface Steam {
  mesh: THREE.Mesh;
  update(t: number): void;
  dispose(): void;
}

const VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform float uPeriod;
uniform float uRise;
uniform float uSpread;
uniform vec2 uSize;
uniform vec3 uDrift;
varying vec2 vUv;
varying float vAlpha;
varying float vRand;
void main() {
  float life = fract(uTime / uPeriod + aSeed.x);
  vec3 c = vec3(aSeed.y, 0.0, aSeed.z) * uSpread * (0.5 + life) + uDrift * life + vec3(0.0, uRise * life * (0.7 + 0.3 * life), 0.0);
  c.x += sin(life * 5.0 + aSeed.w * 6.2832) * 0.05 * life;
  c.z += cos(life * 4.0 + aSeed.w * 4.0) * 0.03 * life;
  float size = mix(uSize.x, uSize.y, sqrt(life));
  vec4 mv = modelViewMatrix * vec4(c, 1.0);
  float a = aSeed.w * 6.2832 + life * 0.9;
  mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * size;
  gl_Position = projectionMatrix * mv;
  vUv = uv;
  vRand = aSeed.w;
  vAlpha = smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.45, 1.0, life));
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying float vAlpha;
varying float vRand;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 q = vUv - 0.5;
  float r = length(q) * 2.0;
  vec2 w = vUv * 2.6 + vec2(vRand * 17.0, uTime * 0.05);
  float n = noise(w) * 0.6 + noise(w * 2.3 + 3.1) * 0.4;
  float m = 1.0 - smoothstep(0.15, 1.0, r + (n - 0.5) * 0.7);
  float a = m * m * vAlpha * uOpacity;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor * (0.85 + 0.3 * n), a);
}
`;

export function createSteam(o: SteamOpts = {}): Steam {
  const count = o.count ?? 12;
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  const seeds = new Float32Array(count * 4);
  let s = (o.seed ?? 1) * 9301 + 49297;
  const rnd = (): number => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = i / count + rnd() * 0.5 / count;
    seeds[i * 4 + 1] = rnd() * 2 - 1;
    seeds[i * 4 + 2] = rnd() * 2 - 1;
    seeds[i * 4 + 3] = rnd();
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = count;
  const size = o.size ?? [0.15, 0.5];
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uPeriod: { value: o.period ?? 4.5 },
      uRise: { value: o.rise ?? 0.8 },
      uSpread: { value: o.spread ?? 0.2 },
      uSize: { value: new THREE.Vector2(size[0], size[1]) },
      uDrift: { value: new THREE.Vector3(...(o.drift ?? [0, 0, 0.3])) },
      uColor: { value: new THREE.Color(o.color ?? 0x8a7a68) },
      uOpacity: { value: o.opacity ?? 0.3 },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'steam';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // Drawn after the opaque scene and the rain's own sorting; it never blocks the camera or a probe (no collider).
  mesh.renderOrder = 2;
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
