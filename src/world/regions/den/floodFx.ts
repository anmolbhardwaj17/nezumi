import * as THREE from 'three';
import { TRENCH, BRIDGE, DEN, DRAIN_LAMP } from './layout';

/** Teal water light, on style (STYLE_BIBLE: teal and cyan practical light on water). */
const TEAL = 0x4fe8d8;

const FLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/**
 * Additive overlay on the trench water. Bright streaks run along the trench, a foam rim laps at both banks, and all of
 * it fades in with the flood level, so the rising water reads from behind the rat: the rim is a neon outline of the
 * trench that closes in on the floor edge as the water comes up. Output is above 1 so the bloom picks it up.
 */
const FLOW_FRAG = /* glsl */ `
uniform float uTime;
uniform float uLevel;
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vec2 p = vUv * uSize;
  float across = vUv.x;
  float flow = p.y * 22.0 - uTime * 2.6 + sin(p.x * 38.0 + uTime * 1.3) * 1.4 + sin(p.y * 9.0 - uTime * 1.1) * 1.1;
  float streak = pow(max(0.0, sin(flow)), 6.0);
  float flow2 = p.y * 47.0 - uTime * 4.1 + sin(p.x * 61.0 - uTime * 2.0) * 1.9;
  float streak2 = pow(max(0.0, sin(flow2)), 10.0);
  float edge = min(across, 1.0 - across) * uSize.x;
  float foam = smoothstep(0.075, 0.0, edge) * (0.65 + 0.35 * sin(uTime * 5.0 + p.y * 34.0 + across * 20.0));
  // P2-066: the drain is 2.2 m wide now: the sheet's base and streaks are toned down (at the 40 cm trench's values the whole
  // basin became one bright cyan blow-out); the foam rims at the banks keep their strength.
  float a = uLevel * (0.025 + 0.11 * streak + 0.07 * streak2 + 0.9 * foam);
  vec3 col = mix(vec3(0.1, 0.78, 0.82), vec3(0.7, 1.0, 0.95), clamp(foam * 0.85 + streak * 0.4, 0.0, 1.0));
  // Only the foam rims go over 1 (the bloom outlines the banks); the open water stays under it.
  gl_FragColor = vec4(col * (0.85 + 0.45 * foam), clamp(a, 0.0, 1.0));
}`;

export interface FloodFx {
  /** `shown` is the eased flood level 0..1, `waterY` the water surface height this frame. */
  update(t: number, dt: number, shown: number, blocked: boolean, waterY: number): void;
  /** Particles alive (tests and debug). */
  alive(): number;
}

/** The splash particle pool: droplets thrown up off the water, in a ballistic arc (rat scale: a few cm). */
export class SplashPool {
  readonly capacity: number;
  readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private carry = 0;
  private seed = 12345;

  constructor(capacity = 56) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3).fill(-10);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
  }

  private rnd(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  alive(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if ((this.life[i] ?? 0) > 0) n++;
    return n;
  }

  /** Spawns `rate` droplets per second around `centre` (x, z), launched from height `y`, and moves the live ones. */
  step(dt: number, rate: number, y: number, centre: [number, number], gravity = 2.2): void {
    this.carry += rate * dt;
    for (let i = 0; i < this.capacity; i++) {
      const o = i * 3;
      let l = this.life[i] ?? 0;
      if (l > 0) {
        l -= dt;
        this.vel[o + 1] = (this.vel[o + 1] ?? 0) - gravity * dt;
        this.pos[o] = (this.pos[o] ?? 0) + (this.vel[o] ?? 0) * dt;
        this.pos[o + 1] = (this.pos[o + 1] ?? 0) + (this.vel[o + 1] ?? 0) * dt;
        this.pos[o + 2] = (this.pos[o + 2] ?? 0) + (this.vel[o + 2] ?? 0) * dt;
        if (l <= 0 || (this.pos[o + 1] ?? 0) < y - 0.02) {
          l = 0;
          this.pos[o + 1] = -10;
        }
        this.life[i] = l;
      } else if (this.carry >= 1) {
        this.carry -= 1;
        this.life[i] = 0.5 + this.rnd() * 0.4;
        this.pos[o] = centre[0] + (this.rnd() - 0.5) * (TRENCH.x1 - TRENCH.x0 - 0.04);
        this.pos[o + 1] = y;
        this.pos[o + 2] = centre[1] + (this.rnd() - 0.5) * 0.7;
        this.vel[o] = (this.rnd() - 0.5) * 0.16;
        this.vel[o + 1] = 0.45 + this.rnd() * 0.35;
        this.vel[o + 2] = (this.rnd() - 0.5) * 0.16;
      }
    }
    if (this.carry > 3) this.carry = 3;
  }
}

/** The drain bulb while dry (sRGB hex) and its intensity (cd); the flood adds to it. */
const DRY_COLOR = 0xffb36a;
const DRY_INTENSITY = 1.5;

/** Builds the flood read: flowing foam overlay, a teal light over the trench, splash droplets. Adds to `root`, tracks geometry in `geos`. */
export function createFloodFx(root: THREE.Object3D, geos: THREE.BufferGeometry[], track: <T extends THREE.Material>(m: T) => T): FloodFx {
  const len = DEN.z1 - DEN.z0 - 0.02;
  const w = TRENCH.x1 - TRENCH.x0;
  const flowMat = track(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uLevel: { value: 0 }, uSize: { value: new THREE.Vector2(w, len) } },
      vertexShader: FLOW_VERT,
      fragmentShader: FLOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const geo = new THREE.PlaneGeometry(w, len);
  geos.push(geo);
  const flow = new THREE.Mesh(geo, flowMat);
  flow.rotation.x = -Math.PI / 2;
  flow.position.set((TRENCH.x0 + TRENCH.x1) / 2, 0, 0);
  flow.renderOrder = 2;
  flow.visible = false;
  root.add(flow);

  // Always present (a light that appears recompiles every shader). P2-066: the bare bulb over the 2.2 m drain (DRAIN_LAMP):
  // warm and dim while it is dry (the shelves and the pipe crossing were black), teal and bright as the water rises.
  const light = new THREE.PointLight(DRY_COLOR, DRY_INTENSITY, DRAIN_LAMP.distance, 1.6);
  light.position.set(DRAIN_LAMP.x, DRAIN_LAMP.y - 0.04, DRAIN_LAMP.z);
  root.add(light);
  const teal = new THREE.Color(TEAL);
  const dry = new THREE.Color(DRY_COLOR);

  const pool = new SplashPool();
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.BufferAttribute(pool.pos, 3).setUsage(THREE.DynamicDrawUsage));
  geos.push(pgeo);
  const pmat = track(new THREE.PointsMaterial({ color: 0xcffff4, size: 0.011, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
  const points = new THREE.Points(pgeo, pmat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.visible = false;
  root.add(points);

  return {
    update(t, dt, shown, blocked, waterY) {
      const level = Math.max(0, Math.min(1, shown));
      const on = level > 0.02;
      flow.visible = on;
      points.visible = on;
      flowMat.uniforms['uTime']!.value = t;
      flowMat.uniforms['uLevel']!.value = Math.min(1, level * 1.6);
      flow.position.y = waterY + 0.0015;
      light.intensity = DRY_INTENSITY + 2.4 * level * level + 0.25 * level + (blocked ? 0.5 : 0);
      light.color.copy(dry).lerp(teal, Math.min(1, level * 1.4));
      const rate = 34 * Math.min(1, Math.max(0, (level - 0.08) / 0.5)) * (blocked ? 1.5 : 1);
      pool.step(dt, rate, waterY, [(TRENCH.x0 + TRENCH.x1) / 2, BRIDGE.z]);
      (pgeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    },
    alive: () => pool.alive(),
  };
}
