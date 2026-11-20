import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import type { FacilityRoom } from '../systems/facility';
import { makeDecalMaterial } from './prefabs/decals';
import { getTexture, releaseTexture } from '../assets/registry';

/**
 * P6-018: the sprinklers' rain indoors: streaks falling in a widening cone from each head, rings where they land, wet pools that
 * spread over the floor. Render only: no light, no collider, nothing the gem or the bake reads. The motion is in the vertex shader
 * (a uniform a frame). Every mesh stays in the scene from the load with nothing to draw (`instanceCount` 0, opacity 0), so the
 * shaders compile with the region's and the burst never stalls a frame.
 */
const STREAK_VERT = /* glsl */ `
  attribute vec4 aHead;   // head x, y (ceiling), z, floor y
  attribute vec4 aSeed;   // angle, spread, phase, speed jitter
  uniform float uTime;
  uniform float uLen;
  uniform float uWidth;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float fall = aHead.y - aHead.w;
    float speed = 5.2 + aSeed.w * 2.2;
    float u = fract(aSeed.z + uTime * speed / fall);
    float y = aHead.y - fall * u;
    vec2 way = vec2(cos(aSeed.x * 6.2832), sin(aSeed.x * 6.2832)) * (0.15 + aSeed.y * 0.95);
    vec3 base = vec3(aHead.x + way.x * u, y, aHead.z + way.y * u);
    vec3 dir = normalize(vec3(way.x / fall, -1.0, way.y / fall));
    vec3 toCam = normalize(cameraPosition - base);
    vec3 right = normalize(cross(dir, toCam));
    vec3 pos = base + dir * (position.y * uLen) + right * (position.x * uWidth);
    vUv = uv;
    float d = distance(base, cameraPosition);
    vFade = smoothstep(0.3, 1.1, d) * smoothstep(0.0, 0.08, u);
    gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  }
`;

const STREAK_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAlpha;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
    float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
    float a = along * across * vFade * uAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

const SPLASH_VERT = /* glsl */ `
  attribute vec4 aHead;   // head x, y, z, floor y
  attribute vec4 aSeed;
  uniform float uTime;
  varying vec2 vUv;
  varying float vLife;
  void main() {
    float t = uTime * (1.7 + aSeed.w) + aSeed.z * 9.0;
    float life = fract(t);
    float cycle = floor(t);
    float ang = 6.2832 * fract(aSeed.x + cycle * 0.37);
    float reach = 1.1 * sqrt(fract(aSeed.y + cycle * 0.61));
    float r = mix(0.012, 0.07, life);
    vec3 pos = vec3(aHead.x + cos(ang) * reach + position.x * r * 2.0, aHead.w + 0.004, aHead.z + sin(ang) * reach + position.y * r * 2.0);
    vUv = uv;
    vLife = life;
    gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  }
`;

const SPLASH_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAlpha;
  varying vec2 vUv;
  varying float vLife;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float ring = smoothstep(0.55, 0.8, d) * smoothstep(1.0, 0.82, d);
    float a = ring * (1.0 - vLife) * uAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

/** One sprinkler head of a room (world): the ceiling point; `floor` where its water lands. */
export interface SprinklerHead {
  pos: Vec3Tuple;
  floor: number;
}

/** Heads on a grid through a room, about `step` m apart, a little in from the walls. */
export function headsFor(room: FacilityRoom, step = 1.6): SprinklerHead[] {
  const sx = room.max[0] - room.min[0];
  const sz = room.max[2] - room.min[2];
  const nx = Math.max(1, Math.round(sx / step));
  const nz = Math.max(1, Math.round(sz / step));
  const out: SprinklerHead[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) out.push({ pos: [room.min[0] + (sx * (i + 0.5)) / nx, room.max[1] - 0.04, room.min[2] + (sz * (j + 0.5)) / nz], floor: room.min[1] });
  return out;
}

const hash = (i: number, k: number): number => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function instanced(base: THREE.BufferGeometry, heads: readonly SprinklerHead[], count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', base.getAttribute('position') as THREE.BufferAttribute);
  g.setAttribute('uv', base.getAttribute('uv') as THREE.BufferAttribute);
  const idx = base.getIndex();
  if (idx) g.setIndex(idx);
  base.dispose();
  const head = new Float32Array(count * 4);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const h = heads[i % heads.length] as SprinklerHead;
    head.set([h.pos[0], h.pos[1], h.pos[2], h.floor], i * 4);
    seed.set([hash(i, 1), hash(i, 2), hash(i, 3), hash(i, 4)], i * 4);
  }
  g.setAttribute('aHead', new THREE.InstancedBufferAttribute(head, 4));
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = 0;
  return g;
}

/** How big a pool starts, of its full size, as the rain begins. */
const POOL_START = 0.2;
/** The pools' share of a wet decal's darkening: a thin film, not a stain. */
const WET_FILM = 0.62;

export interface WetPool {
  x: number;
  z: number;
  y: number;
  yaw: number;
  scale: number;
}

/** Pools under a room's heads: one a head, turned and sized by a hash so they do not read as a grid. */
export const poolsFor = (heads: readonly SprinklerHead[]): WetPool[] =>
  heads.map((h, i) => ({ x: h.pos[0] + (hash(i, 5) - 0.5) * 0.5, z: h.pos[2] + (hash(i, 6) - 0.5) * 0.5, y: h.floor + 0.0015, yaw: hash(i, 7) * Math.PI * 2, scale: 1.8 + hash(i, 8) * 1.2 }));

export class SprinklerRain {
  readonly object = new THREE.Group();
  private readonly streakG: THREE.InstancedBufferGeometry;
  private readonly splashG: THREE.InstancedBufferGeometry;
  private readonly streakMat: THREE.ShaderMaterial;
  private readonly splashMat: THREE.ShaderMaterial;
  private readonly wetMat: THREE.MeshStandardMaterial;
  private readonly wetG: THREE.PlaneGeometry;
  private readonly wetBase: number;
  private readonly pools: WetPool[];
  private readonly wetMesh: THREE.InstancedMesh;
  private streaks: number;
  private splashes: number;
  private wet = 0;
  on = false;
  private readonly headCount: number;

  /**
   * `perHead`: streaks a head drawn (the preset's rain budget shared out by the caller). P7-381: `capPerHead` (default
   * `perHead`) is what is built; a live preset switch changes the drawn share (`setPerHead`). The instances run head by head
   * round and round (`i % heads`), so any prefix is an even spread over the heads.
   */
  constructor(heads: readonly SprinklerHead[], perHead: number, capPerHead = perHead) {
    this.object.name = 'sprinkler_rain';
    this.headCount = Math.max(1, heads.length);
    this.streaks = Math.max(1, heads.length * perHead);
    this.splashes = Math.max(1, Math.round(this.streaks * 0.3));
    const capStreaks = Math.max(this.streaks, heads.length * capPerHead);
    const capSplashes = Math.max(this.splashes, Math.round(capStreaks * 0.3));
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.translate(0, -0.5, 0);
    this.streakG = instanced(quad, heads, capStreaks);
    this.streakMat = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uLen: { value: 0.24 }, uWidth: { value: 0.0048 }, uColor: { value: new THREE.Color(0xcfe2ee) }, uAlpha: { value: 0.5 } },
    });
    const streaks = new THREE.Mesh(this.streakG, this.streakMat);
    streaks.frustumCulled = false;
    streaks.renderOrder = 10;
    const flat = new THREE.PlaneGeometry(1, 1);
    flat.rotateX(-Math.PI / 2);
    this.splashG = instanced(flat, heads, capSplashes);
    this.splashMat = new THREE.ShaderMaterial({
      vertexShader: SPLASH_VERT,
      fragmentShader: SPLASH_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xd6e8f2) }, uAlpha: { value: 0.6 } },
    });
    const splashes = new THREE.Mesh(this.splashG, this.splashMat);
    splashes.frustumCulled = false;
    splashes.renderOrder = 9;
    this.object.add(streaks, splashes);
    // The wet pools: a wet film (darker, glossy), the art's alpha shaping it. One material, its opacity the wet amount.
    const pools = poolsFor(heads);
    this.wetG = new THREE.PlaneGeometry(1, 1);
    this.wetG.rotateX(-Math.PI / 2);
    this.wetMat = makeDecalMaterial('decal_sprinkler_wet_pool', getTexture('decal_sprinkler_wet_pool'));
    this.wetBase = this.wetMat.opacity * WET_FILM;
    this.wetMat.opacity = 0;
    const wet = new THREE.InstancedMesh(this.wetG, this.wetMat, pools.length);
    this.pools = pools;
    this.wetMesh = wet;
    // P6-020: a film keeps its reflected light at any opacity (`WET_FILM_OUTPUT`: opacity is only the floor's darkening), so a dry
    // floor draws no pool at all, and on the rain they spread from small: an opacity ramp alone made them pop in whole.
    this.writePools();
    wet.count = 0;
    wet.frustumCulled = false;
    wet.renderOrder = 2;
    wet.name = 'sprinkler_wet_pools';
    this.object.add(wet);
  }

  private writePools(): void {
    const k = POOL_START + (1 - POOL_START) * this.wet;
    const qt = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const m = new THREE.Matrix4();
    this.pools.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, p.y, p.z), qt.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale * k, 1, p.scale * k));
      this.wetMesh.setMatrixAt(i, m);
    });
    this.wetMesh.instanceMatrix.needsUpdate = true;
  }

  /** Starts the rain at once (a burst), `instant` with the pools already spread (a restart). */
  start(instant = false): void {
    this.on = true;
    this.streakG.instanceCount = this.streaks;
    this.splashG.instanceCount = this.splashes;
    this.wetMesh.count = this.pools.length;
    if (instant) this.wet = 1;
    this.writePools();
  }

  /** P7-381: a live preset switch: `perHead` streaks a head drawn from now (at most what was built), at once when raining. */
  setPerHead(perHead: number): void {
    const capS = (this.streakG.getAttribute('aHead') as THREE.BufferAttribute).count;
    const capP = (this.splashG.getAttribute('aHead') as THREE.BufferAttribute).count;
    this.streaks = Math.max(1, Math.min(capS, Math.round(this.headCount * perHead)));
    this.splashes = Math.max(1, Math.min(capP, Math.round(this.streaks * 0.3)));
    if (this.on) {
      this.streakG.instanceCount = this.streaks;
      this.splashG.instanceCount = this.splashes;
    }
  }

  stop(): void {
    this.on = false;
    this.streakG.instanceCount = 0;
    this.splashG.instanceCount = 0;
    this.wet = 0;
    this.wetMat.opacity = 0;
    this.wetMesh.count = 0;
  }

  /** Per frame. `wetSeconds`: the pools' spread. */
  update(simTime: number, dt: number, wetSeconds: number): void {
    if (!this.on) return;
    (this.streakMat.uniforms['uTime'] as THREE.IUniform<number>).value = simTime;
    (this.splashMat.uniforms['uTime'] as THREE.IUniform<number>).value = simTime;
    const was = this.wet;
    this.wet = Math.min(1, this.wet + dt / wetSeconds);
    this.wetMat.opacity = this.wet * this.wetBase;
    if (this.wet !== was) this.writePools();
  }

  info(): { on: boolean; streaks: number; splashes: number; wet: number; want: number; built: number } {
    return { on: this.on, want: this.streaks, built: (this.streakG.getAttribute('aHead') as THREE.BufferAttribute).count, streaks: this.streakG.instanceCount, splashes: this.splashG.instanceCount, wet: Number(this.wet.toFixed(3)) };
  }

  dispose(): void {
    this.streakG.dispose();
    this.splashG.dispose();
    this.streakMat.dispose();
    this.splashMat.dispose();
    this.wetG.dispose();
    this.wetMat.dispose();
    releaseTexture('decal_sprinkler_wet_pool');
  }
}
