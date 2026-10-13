import * as THREE from 'three';
import { BA, FLOOD } from './layout';

/**
 * The alley flood read (P2-022, heavy rain and storm), the same approach as the den's flood overlay (`den/floodFx.ts`):
 * a dark, glossy water sheet over the floor that the rat wades in (it darkens the legs under it), and an additive overlay
 * on it of streaks running east with the flow and foam lapping along both walls and boiling where it pours off the curb.
 * Kept under the bloom threshold: the water reads by its moving highlights, not by glowing.
 */
const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uSpeed;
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
  // p: meters along the alley (x, downstream) and across it (y).
  vec2 p = vUv * uSize;
  float t = uTime * uSpeed;
  // Streaks: noise stretched along the flow and carried with it, a finer layer a little faster.
  vec2 q = vec2((p.x - t) * 0.9, p.y * 16.0);
  float n = vnoise(q) * 0.65 + vnoise(q * vec2(2.1, 1.7) + 7.1) * 0.35;
  float streak = smoothstep(0.66, 0.84, n);
  vec2 r = vec2((p.x - t * 1.3) * 5.0, p.y * 34.0);
  float glint = smoothstep(0.82, 0.97, vnoise(r));
  // Foam lapping along both walls, broken up by the same flow; boiling where the flood pours off the curb.
  float edge = min(p.y, uSize.y - p.y);
  float fn = vnoise(vec2((p.x - t) * 3.5, p.y * 10.0));
  float foam = smoothstep(0.09, 0.0, edge + (fn - 0.5) * 0.06) * (0.3 + 0.7 * fn);
  float curb = smoothstep(uSize.x - 0.35, uSize.x, p.x) * (0.3 + 0.7 * vnoise(vec2(p.y * 12.0, (p.x - t * 2.0) * 8.0)));
  float a = 0.09 * streak + 0.08 * glint + 0.32 * foam + 0.28 * curb;
  vec3 col = mix(vec3(0.36, 0.44, 0.52), vec3(0.72, 0.78, 0.8), clamp(foam + curb, 0.0, 1.0));
  gl_FragColor = vec4(col * 0.75, clamp(a, 0.0, 0.7));
}`;

export interface FloodFx {
  update(t: number): void;
}

/** Builds the flood (water sheet plus moving overlay) into `root`. Geometries go to `geos`, materials through `track`. */
export function createAlleyFlood(root: THREE.Object3D, geos: THREE.BufferGeometry[], track: <T extends THREE.Material>(m: T) => T): FloodFx {
  const len = BA.curbX - FLOOD.x0;
  const w = BA.zS - BA.zN;
  const y = FLOOD.depth;
  // The water itself: dark blue grey and glossy (it mirrors the lamps), thin enough that the floor's shape shows.
  const waterMat = track(new THREE.MeshStandardMaterial({ color: 0x1a222c, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.62, depthWrite: false }));
  const sheet = new THREE.PlaneGeometry(len, w);
  sheet.rotateX(-Math.PI / 2);
  geos.push(sheet);
  const water = new THREE.Mesh(sheet, waterMat);
  water.position.set((FLOOD.x0 + BA.curbX) / 2, y, (BA.zN + BA.zS) / 2);
  water.name = 'alley_flood_water';
  water.renderOrder = 1;
  water.receiveShadow = false;
  root.add(water);
  // Where it pours off the curb into the street: a short falling sheet.
  const fallGeo = new THREE.PlaneGeometry(w, -BA.street + y);
  geos.push(fallGeo);
  const fall = new THREE.Mesh(fallGeo, waterMat);
  fall.rotation.y = -Math.PI / 2;
  fall.position.set(BA.curbX + 0.01, (BA.street + y) / 2, (BA.zN + BA.zS) / 2);
  fall.renderOrder = 1;
  root.add(fall);

  const flowMat = track(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSpeed: { value: FLOOD.strength }, uSize: { value: new THREE.Vector2(len, w) } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const flowGeo = new THREE.PlaneGeometry(len, w);
  flowGeo.rotateX(-Math.PI / 2);
  geos.push(flowGeo);
  const flow = new THREE.Mesh(flowGeo, flowMat);
  // UV v runs from the south (0) to the north (1) after the rotation: the shader only needs the distance to either wall.
  flow.position.set((FLOOD.x0 + BA.curbX) / 2, y + 0.0015, (BA.zN + BA.zS) / 2);
  flow.name = 'alley_flood_flow';
  flow.renderOrder = 2;
  root.add(flow);

  return {
    update(t) {
      (flowMat.uniforms['uTime'] as { value: number }).value = t;
    },
  };
}
