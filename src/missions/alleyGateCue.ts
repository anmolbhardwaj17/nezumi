import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import { FLOOD } from '../world/regions/back_alley/layout';

/**
 * P4-080: the warning a rat sees the moment it steps into the back alley's gated flood (M05, M18), before the sweep sends it
 * back: pale foam rings spreading round its paws and carried off downstream, and foam streaks racing past on the current's
 * side (+x), while `GATE_PULL` drags the rat that way. One flat quad at the water's surface that follows the rat, drawn by one
 * small shader (one draw call, one program); hidden when the rat is dry.
 *
 * Rat scale: the rings run from 4 cm to about 26 cm across its 20 cm body, the streaks a few cm long.
 */

/** Half the quad's side (m): the rings' outer reach plus the streaks downstream. */
const HALF = 0.34;
/** Seconds to fade in when the rat steps in, and out once it is dry (or the run restarts). */
const FADE_IN = 0.08;
const FADE_OUT = 0.5;

/** Pure: the cue's strength (0..1) one step on, rising fast while `on`, falling slowly after. */
export function cueLevel(level: number, on: boolean, dt: number): number {
  return on ? Math.min(1, level + dt / FADE_IN) : Math.max(0, level - dt / FADE_OUT);
}

const VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// vP: metres from the rat on the water's surface (x, z); +x is downstream.
const FRAG = /* glsl */ `
uniform float uTime;
uniform float uShown;
uniform vec3 uColor;
varying vec2 vP;
float hash(float n) { return fract(sin(n * 91.345) * 47453.21); }
void main() {
  vec2 p = vP;
  float a = 0.0;
  // Three rings, each born at the paws and carried downstream as it spreads.
  for (int i = 0; i < 3; i++) {
    float ph = fract(uTime * 2.1 + float(i) / 3.0);
    vec2 c = vec2(ph * 0.12, 0.0);
    float r = 0.035 + ph * 0.19;
    float d = abs(length(p - c) - r);
    float w = 0.007 + ph * 0.008;
    a += (1.0 - smoothstep(w * 0.25, w, d)) * pow(1.0 - ph, 1.4) * 0.7;
  }
  // Foam streaks racing downstream past the rat (lanes across the flow, dashes along it).
  float lane = floor(p.y * 38.0);
  float inLane = 1.0 - smoothstep(0.1, 0.3, abs(fract(p.y * 38.0) - 0.5));
  float dash = fract(p.x * 7.0 - uTime * 6.5 + hash(lane) * 7.0);
  float on = step(0.55, hash(lane + 3.1));
  float streak = inLane * on * smoothstep(0.0, 0.15, dash) * (1.0 - smoothstep(0.35, 0.6, dash));
  float wake = smoothstep(-0.06, 0.08, p.x) * (1.0 - smoothstep(0.08, 0.2, abs(p.y)));
  a += streak * wake * 0.4;
  // Round off the quad.
  a *= 1.0 - smoothstep(${(HALF * 0.72).toFixed(3)}, ${HALF.toFixed(3)}, length(p));
  a = clamp(a, 0.0, 0.7) * uShown;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class AlleyGateCue {
  readonly object: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private level = 0;
  private time = 0;
  /** Steps left drawn at strength 0 after creation, so the program compiles with the region, not at the first sweep. */
  private warm = 3;

  constructor() {
    const geo = new THREE.PlaneGeometry(HALF * 2, HALF * 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uShown: { value: 0 }, uColor: { value: new THREE.Color('#c8d6da') } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.object = new THREE.Mesh(geo, mat);
    this.object.name = 'gate_cue';
    this.object.renderOrder = 8;
    this.object.frustumCulled = false;
  }

  /** Strength now (0 hidden, 1 full): debug and tests. */
  get shown(): number {
    return this.level;
  }

  /** One step: `on` while the rat stands in the gate's water; the cue follows its feet on the water's surface. */
  step(dt: number, feet: Vec3Tuple | null, on: boolean): void {
    this.level = cueLevel(this.level, on && !!feet, dt);
    this.time += dt;
    const m = this.object;
    if (feet) m.position.set(feet[0], FLOOD.depth + 0.004, feet[2]);
    m.material.uniforms['uTime']!.value = this.time;
    m.material.uniforms['uShown']!.value = this.level;
    m.visible = this.level > 0 || this.warm > 0;
    if (this.warm > 0) this.warm--;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
