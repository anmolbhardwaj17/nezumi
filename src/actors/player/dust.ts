import * as THREE from 'three';
import { gameRandom } from '../../core/random';

/**
 * Dust puffs kicked up behind the hind feet at a gallop (P2-057, TECH.md "Speed effect": a puff every gallop stride).
 * One instanced quad mesh of soft round billboards (a small pool, recycled oldest first), drawn in world space: the
 * owner adds `object` to the scene. Procedural (a radial falloff in the shader), so it needs no texture; one draw call,
 * no shadow. Per instance data is two attributes (centre and radius, opacity) on an InstancedBufferGeometry, like the
 * rain streaks; every instance always exists (opacity 0 when idle) so the shader compiles with the region's warm frame.
 */
export const DUST = {
  pool: 16,
  /** Life (s), start and end radius (m, rat scale), peak opacity, rise speed (m/s). */
  life: 0.5,
  r0: 0.018,
  r1: 0.07,
  alpha: 0.85,
  rise: 0.05,
  /**
   * Warm grey of floor dust, written to the linear output with a soft edge: a pale grey vanished on the light tile, this
   * one reads as a soft grey puff on tile and wood.
   */
  color: 0x6e6254,
} as const;

interface Puff {
  age: number;
  life: number;
  k: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

const VERT = /* glsl */ `
attribute vec4 aPuff;
attribute float aFade;
varying float vFade;
varying vec2 vUv;
void main() {
  vUv = uv;
  vFade = aFade;
  // Billboard: the puff's centre in view space, the quad laid out facing the camera at its radius.
  vec4 c = modelViewMatrix * vec4(aPuff.xyz, 1.0);
  c.xy += position.xy * aPuff.w;
  gl_Position = projectionMatrix * c;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vFade;
varying vec2 vUv;
void main() {
  vec2 d = vUv * 2.0 - 1.0;
  float r = dot(d, d);
  float a = vFade * (1.0 - smoothstep(0.1, 1.0, r));
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
}`;

export class DustPuffs {
  readonly object: THREE.Mesh;
  private readonly puffAttr: THREE.InstancedBufferAttribute;
  private readonly fadeAttr: THREE.InstancedBufferAttribute;
  private readonly puffs: Puff[] = [];
  private next = 0;
  /** Puffs spawned since this was made (tests: one pair a gallop stride, P6-075). */
  spawned = 0;

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(quad.getIndex());
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    quad.dispose();
    this.puffAttr = new THREE.InstancedBufferAttribute(new Float32Array(DUST.pool * 4), 4);
    this.fadeAttr = new THREE.InstancedBufferAttribute(new Float32Array(DUST.pool), 1);
    this.puffAttr.setUsage(THREE.DynamicDrawUsage);
    this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPuff', this.puffAttr);
    geo.setAttribute('aFade', this.fadeAttr);
    geo.instanceCount = DUST.pool;
    this.object = new THREE.Mesh(geo, dustMaterial());
    this.object.name = 'player_dust';
    this.object.frustumCulled = false;
    this.object.castShadow = false;
    this.object.receiveShadow = false;
    this.object.renderOrder = 2;
    for (let i = 0; i < DUST.pool; i++) this.puffs.push({ age: 1, life: 0, k: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
    this.clear();
  }

  /** A new puff at a world point; `k` (0 to 1) scales its size and opacity, `vel` drifts it (m/s). */
  spawn(x: number, y: number, z: number, k: number, vel: [number, number, number]): void {
    this.spawned++;
    const p = this.puffs[this.next] as Puff;
    this.next = (this.next + 1) % DUST.pool;
    p.age = 0;
    p.life = DUST.life * (0.85 + 0.3 * gameRandom());
    p.k = Math.max(0, Math.min(1, k));
    p.pos.set(x, y, z);
    p.vel.set(vel[0], vel[1] + DUST.rise, vel[2]);
  }

  /** Lifetime of every puff in the pool (tests: seeded randomness). */
  lifetimes(): number[] {
    return this.puffs.map((p) => p.life);
  }

  /** Number of puffs alive (debug and tests). */
  get alive(): number {
    return this.puffs.filter((p) => p.age < p.life).length;
  }

  /** Opacity of puff `i` as last written (debug and tests). */
  fadeOf(i: number): number {
    return this.fadeAttr.getX(i);
  }

  update(dt: number): void {
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i] as Puff;
      if (p.age >= p.life) {
        if (p.life > 0) {
          this.write(i, p.pos, 0, 0);
          p.life = 0;
        }
        continue;
      }
      p.age += dt;
      const t = Math.min(1, p.age / p.life);
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-4 * dt));
      const r = (DUST.r0 + (DUST.r1 - DUST.r0) * Math.sqrt(t)) * (0.6 + 0.4 * p.k);
      // Quick in, slow out.
      this.write(i, p.pos, r, DUST.alpha * p.k * Math.min(1, t * 14) * (1 - t));
    }
    this.puffAttr.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }

  clear(): void {
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i] as Puff;
      p.age = 1;
      p.life = 0;
      this.write(i, p.pos, 0, 0);
    }
    this.puffAttr.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }

  private write(i: number, pos: THREE.Vector3, r: number, a: number): void {
    this.puffAttr.setXYZW(i, pos.x, pos.y, pos.z, r);
    this.fadeAttr.setX(i, a);
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.geometry.dispose();
  }
}

/**
 * One dust material for every player (P2-076): three numbers a shader's code by the live materials that use it, so a
 * material disposed with the old player and made again for the new one compiled a fresh program in every region swap.
 */
let shared: THREE.ShaderMaterial | null = null;
function dustMaterial(): THREE.ShaderMaterial {
  shared ??= new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uColor: { value: new THREE.Color(DUST.color) } },
    transparent: true,
    depthWrite: false,
  });
  return shared;
}
