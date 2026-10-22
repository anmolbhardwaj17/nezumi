import * as THREE from 'three';

/**
 * P4-026: the read of the den's rising water (M28's flood night, `risingWater`): an additive overlay a hair over the dark
 * water sheet with slow drifting ripples, a few moving glints and a pale foam rim where the water meets the walls. The
 * sheet alone is dark and glossy (it mirrors the lamps), and under the flashback's sepia it read as more floor: the rat
 * looked pale and the level change was invisible (P4-012 verifier). Kept under the bloom threshold, like the alley flood
 * (`back_alley/flood.ts`): the water reads by its moving highlights and its rim, not by glowing. Render only.
 */
const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uShown;
uniform vec2 uSize;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  // p: meters across the room (x east, y north to south).
  vec2 p = vUv * uSize;
  float t = uTime;
  // Ripples: two layers of soft rings drifting against each other (still water stirred by the rain through the grate).
  float a1 = vnoise(p * 6.0 + vec2(t * 0.11, -t * 0.07));
  float a2 = vnoise(p * 9.0 - vec2(t * 0.08, t * 0.13) + 3.7);
  float ripple = smoothstep(0.62, 0.86, a1 * 0.55 + a2 * 0.45);
  float glint = smoothstep(0.86, 0.98, vnoise(p * 22.0 + vec2(t * 0.35, t * 0.2)));
  // The rim: foam along the four walls, broken and lapping.
  float edge = min(min(p.x, uSize.x - p.x), min(p.y, uSize.y - p.y));
  float fn = vnoise(vec2(p.x + p.y, t * 0.6) * 7.0);
  float foam = smoothstep(0.07, 0.0, edge + (fn - 0.5) * 0.04) * (0.45 + 0.55 * fn);
  float a = (0.07 * ripple + 0.1 * glint + 0.42 * foam) * uShown;
  vec3 col = mix(vec3(0.55, 0.6, 0.58), vec3(0.86, 0.84, 0.76), clamp(foam * 1.4, 0.0, 1.0));
  gl_FragColor = vec4(col * 0.8, clamp(a, 0.0, 0.6));
}`;

export interface RisingFx {
  mesh: THREE.Mesh;
  /** `shown`: 0 dry (the overlay off), 1 when the water is at least a few cm deep; `y` the sheet's height. */
  update(t: number, shown: number, y: number): void;
}

/**
 * The overlay over a room `size` (x by z, m) centred on `center` (x, z). It waits under the floor with the sheet while the
 * room is dry (drawn, so its program compiles with the region's).
 */
export function createRisingFx(geos: THREE.BufferGeometry[], track: <T extends THREE.Material>(m: T) => T, center: [number, number], size: [number, number]): RisingFx {
  const mat = track(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uShown: { value: 0 }, uSize: { value: new THREE.Vector2(size[0], size[1]) } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  const geo = new THREE.PlaneGeometry(size[0], size[1]);
  // After the rotation v runs from the south wall (0) to the north wall (1); the shader only needs distances to walls.
  geo.rotateX(-Math.PI / 2);
  geos.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'den_rising_fx';
  mesh.position.set(center[0], -0.6, center[1]);
  mesh.renderOrder = 3;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  // Never mirrored, never a reflection card (it is a film on the water, not a light).
  mesh.userData['reflectCard'] = false;
  return {
    mesh,
    update(t, shown, y) {
      (mat.uniforms['uTime'] as { value: number }).value = t;
      (mat.uniforms['uShown'] as { value: number }).value = shown;
      mesh.position.y = y + 0.0015;
    },
  };
}
