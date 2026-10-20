import * as THREE from 'three';
import { CHAMBER, LANDING, LEDGE, OUTFLOW, WATER } from './layout';

/**
 * The chamber's black water (P3-028): an opaque, glossy near black sheet (it hides whatever is under it, so Gonzo can rise
 * half out of it) and an additive overlay on it: a slow drift toward the outflow, lapping at the ledge and the landing's
 * lip, rings round the floating trash, the thief's dive rings and Gonzo's bubbles and wake. Kept under the bloom
 * threshold: the water reads by its moving highlights and the lamps it mirrors (reflection cards), never by glowing.
 */
const VERT = /* glsl */ `
varying vec2 vXZ;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vXZ = w.xz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const FLOAT_MAX = 8;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uR;
uniform vec4 uLip;
uniform vec3 uFloats[${FLOAT_MAX}];
uniform vec3 uDive;
uniform vec4 uRise;
uniform float uGain;
uniform vec4 uLights[3];
uniform vec3 uLightCol[3];
uniform vec3 uAmbient;
varying vec2 vXZ;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// A ring of radius r and width w at distance d (soft both sides).
float ring(float d, float r, float w) { return smoothstep(w, 0.0, abs(d - r)); }
void main() {
  vec2 p = vXZ;
  float t = uTime;
  // Slow drift north toward the outflow, bent a little round the chamber: long faint streaks and a few glints.
  float rad = length(p);
  vec2 q = vec2(p.x * 3.0 + sin(p.y * 0.8 + t * 0.05) * 0.6, (p.y + t * 0.06) * 1.1);
  float n = vnoise(q) * 0.6 + vnoise(q * 2.3 + 5.1) * 0.4;
  float streak = smoothstep(0.62, 0.86, n);
  // Glints: soft, small and short lived (two octaves, so no blocky noise cells show from above).
  float gn = vnoise(vec2(p.x * 7.0 + t * 0.05, (p.y + t * 0.09) * 5.0)) * 0.5 + vnoise(vec2(p.x * 13.0, (p.y - t * 0.05) * 11.0)) * 0.5;
  float glint = smoothstep(0.74, 0.86, gn);
  // Lapping where the water meets the ledge's face and the landing's lip: a thin bright line that breathes.
  float lap = smoothstep(0.05, 0.0, abs(rad - uR)) * (0.45 + 0.55 * vnoise(vec2(atan(p.x, p.y) * 9.0, t * 0.7)));
  vec2 lp = p - uLip.xy;
  float onLip = step(abs(lp.x), uLip.z);
  lap += onLip * smoothstep(0.05, 0.0, abs(p.y - uLip.y)) * (0.45 + 0.55 * vnoise(vec2(p.x * 11.0, t * 0.8)));
  // Floating trash: two slow rings round each piece.
  float fl = 0.0;
  for (int i = 0; i < ${FLOAT_MAX}; i++) {
    vec3 f = uFloats[i];
    if (f.z < 0.0) continue;
    float d = length(p - f.xy);
    float ph = fract(t * 0.18 + f.z);
    // Broken by noise round the ring, so it reads as a ripple and not a drawn circle.
    float br = 0.35 + 0.65 * vnoise(vec2(atan(p.x - f.x, p.y - f.y) * 3.0 + f.z * 9.0, t * 0.3));
    fl += ring(d, 0.06 + ph * 0.2, 0.012) * (1.0 - ph) * (1.0 - ph) * br;
  }
  // The thief's dive: rings spreading for 6 s after uDive.z, then settling.
  float dv = 0.0;
  float age = t - uDive.z;
  if (uDive.z > -1.0 && age >= 0.0 && age < 6.0) {
    float d = length(p - uDive.xy);
    for (int k = 0; k < 3; k++) {
      float a = age - float(k) * 0.35;
      if (a < 0.0) continue;
      dv += ring(d, 0.03 + a * 0.28, 0.012 + a * 0.004) * exp(-a * 0.55);
    }
    dv += smoothstep(0.08, 0.0, d) * exp(-age * 1.6) * 1.5;
  }
  // Gonzo: x, z, how far up (0 under, 1 half out), and bubbles before he breaks the surface.
  float rs = 0.0;
  if (uRise.w > 0.0) {
    float d = length(p - uRise.xy);
    // Bubbles: small rings popping at random spots within 0.3 m (stronger while he is still under).
    vec2 cell = floor((p - uRise.xy) * 18.0);
    float h = hash(cell);
    float pop = fract(t * (0.6 + h * 0.8) + h * 7.0);
    vec2 c = (cell + 0.5) / 18.0 + uRise.xy;
    float bd = length(p - c);
    rs += step(0.86, h) * smoothstep(0.3, 0.05, d) * ring(bd, pop * 0.025, 0.006) * (1.0 - pop) * 2.0 * uRise.w;
    // His wake: a bright collar where the water meets his body, rings walking out from it.
    float body = 0.07 + 0.05 * uRise.z;
    rs += uRise.z * smoothstep(0.03, 0.0, abs(d - body)) * 0.9;
    float ph = fract(t * 0.35);
    rs += uRise.z * ring(d, body + ph * 0.5, 0.012) * (1.0 - ph) * 0.9;
  }
  float a = 0.016 * streak + 0.05 * glint + 0.12 * lap + 0.1 * fl + 0.24 * dv + 0.1 * rs;
  // The ripples show the light they catch: the grates' cold pools and the lamp's warm one, a dim ambient elsewhere.
  vec3 col = uAmbient;
  for (int i = 0; i < 3; i++) {
    vec4 l = uLights[i];
    float d = length(p - l.xy) / l.z;
    col += uLightCol[i] * l.w / (1.0 + d * d * d);
  }
  gl_FragColor = vec4(col * uGain, clamp(a, 0.0, 0.7));
}`;

export interface DrainWater {
  /** The opaque sheet (reflection cards treat it as wet: `userData.puddleSpots`). */
  sheet: THREE.Mesh;
  update(t: number): void;
  /** Starts the dive rings at a point (water level) at sim time t. */
  dive(x: number, z: number, t: number): void;
  /** Gonzo at a point: rise 0 (bubbles only, still under) to 1 (half out of the water); null hides him from the water. */
  rise(x: number, z: number, rise: number | null): void;
  info(): { dive: [number, number, number]; rise: [number, number, number, number]; floats: number };
  dispose(): void;
}

/**
 * Builds the water into `root`: a disc filling the chamber to the ledge's face plus the outflow mouth under the junk, and
 * the overlay. `floats` are floating trash points (x, z) the overlay rings.
 */
export interface WaterLight {
  x: number;
  z: number;
  /** Radius (m) where the pool falls to half. */
  r: number;
  strength: number;
  color: number;
}

export function createDrainWater(root: THREE.Object3D, floats: ReadonlyArray<readonly [number, number]>, lights: readonly WaterLight[]): DrainWater {
  const inner = CHAMBER.r - LEDGE.w;
  // The sheet: the disc to the wall (under the ledge, hidden) and a strip up the outflow stub.
  const disc = new THREE.CircleGeometry(CHAMBER.r, 72);
  disc.rotateX(-Math.PI / 2);
  const za = -(CHAMBER.r - 0.15);
  const strip = new THREE.PlaneGeometry(OUTFLOW.halfW * 2, za - OUTFLOW.z1);
  strip.rotateX(-Math.PI / 2);
  strip.translate(0, -0.0005, (za + OUTFLOW.z1) / 2);
  // Half the usual specular (`specularIntensity` 0.45) at roughness 0.22: at full strength the lamp and the grates' spots
  // mirrored in it as glowing orbs; the reflection cards carry the lamp's streak instead.
  const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x0a1216, roughness: 0.22, metalness: 0, specularIntensity: 0.45, envMapIntensity: 2.2 });
  const sheet = new THREE.Mesh(disc, waterMat);
  sheet.name = 'drain_water';
  sheet.position.y = WATER.y;
  sheet.receiveShadow = false;
  sheet.castShadow = false;
  // The Medium reflection cards treat the whole sheet as always wet (world x and z).
  sheet.userData['puddleSpots'] = [{ x: 0, z: 0, rx: inner, rz: inner }];
  root.add(sheet);
  const stub = new THREE.Mesh(strip, waterMat);
  stub.name = 'drain_water_stub';
  stub.position.y = WATER.y;
  root.add(stub);

  const floatsU = Array.from({ length: FLOAT_MAX }, (_, i) => {
    const f = floats[i];
    return f ? new THREE.Vector3(f[0], f[1], (i * 0.37) % 1) : new THREE.Vector3(0, 0, -1);
  });
  const uniforms = {
    uTime: { value: 0 },
    uR: { value: inner },
    uLip: { value: new THREE.Vector4((LANDING.x0 + LANDING.x1) / 2, LANDING.z0, (LANDING.x1 - LANDING.x0) / 2, 0) },
    uFloats: { value: floatsU },
    uDive: { value: new THREE.Vector3(0, 0, -10) },
    uRise: { value: new THREE.Vector4(0, 0, 0, 0) },
    uGain: { value: 0.75 },
    uLights: { value: Array.from({ length: 3 }, (_, i) => (lights[i] ? new THREE.Vector4(lights[i].x, lights[i].z, lights[i].r, lights[i].strength) : new THREE.Vector4(0, 0, 1, 0))) },
    uLightCol: { value: Array.from({ length: 3 }, (_, i) => new THREE.Color(lights[i]?.color ?? 0)) },
    uAmbient: { value: new THREE.Color(0x1c2a30) },
  };
  const overlayMat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const over = new THREE.CircleGeometry(inner + 0.01, 72);
  over.rotateX(-Math.PI / 2);
  const overlay = new THREE.Mesh(over, overlayMat);
  overlay.name = 'drain_water_overlay';
  overlay.position.y = WATER.y + 0.002;
  overlay.renderOrder = 2;
  overlay.castShadow = false;
  overlay.receiveShadow = false;
  root.add(overlay);

  return {
    sheet,
    update(t) {
      uniforms.uTime.value = t;
    },
    dive(x, z, t) {
      uniforms.uDive.value.set(x, z, t);
    },
    rise(x, z, rise) {
      if (rise === null) uniforms.uRise.value.set(0, 0, 0, 0);
      else uniforms.uRise.value.set(x, z, Math.max(0, Math.min(1, rise)), 1);
    },
    info() {
      const d = uniforms.uDive.value;
      const r = uniforms.uRise.value;
      return { dive: [d.x, d.y, d.z], rise: [r.x, r.y, r.z, r.w], floats: floats.length };
    },
    dispose() {
      disc.dispose();
      strip.dispose();
      over.dispose();
      waterMat.dispose();
      overlayMat.dispose();
    },
  };
}
