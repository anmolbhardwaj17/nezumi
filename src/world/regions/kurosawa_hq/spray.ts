import * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';
import { GAP, PARAPET, ROOF } from './layout';

/**
 * P6-032: the spray off the parapets. The gale tears the rain off the coping in low sheets, blown east over the roof and on off the lee side. Render only: one instanced draw,
 * nothing reaches the gem, the bake or a collider.
 *
 *   `sprayAt`, `spraysIn`   the bursts (pure, one a cell at a hashed moment and place along a hashed run of the parapet).
 *   `ParapetSpray`          the bursts drawn: soft sprites on the same clock as the schedule.
 */
export const SPRAY = {
  /** One burst a cell at a hashed moment in the cell. */
  cell: 0.62,
  seed: 6032,
  life: 1.5,
  /** Bursts alive at once and the sprites of each. */
  slots: 4,
  sprites: 46,
  /** Blown east (m/s), and how long a stretch of the coping one burst leaves. */
  wind: 3.6,
  spread: 1.5,
  color: 0xb0aab0,
} as const;

/** The coping's runs, each a burst's home: from, to (x, z). The west run faces the wind, so it counts double. */
export const SPRAY_RUNS: ReadonlyArray<readonly [number, number, number, number]> = [
  [ROOF.x0 + 0.1, ROOF.z0, ROOF.x0 + 0.1, ROOF.z1],
  [ROOF.x0 + 0.1, ROOF.z0, ROOF.x0 + 0.1, ROOF.z1],
  [ROOF.x0 + 0.5, ROOF.z0 + 0.1, ROOF.x1 - 0.5, ROOF.z0 + 0.1],
  [ROOF.x0 + 0.5, ROOF.z1 - 0.1, ROOF.x1 - 0.5, ROOF.z1 - 0.1],
  [ROOF.x1 - 0.1, ROOF.z0, ROOF.x1 - 0.1, GAP.z0],
  [ROOF.x1 - 0.1, GAP.z1, ROOF.x1 - 0.1, ROOF.z1],
];

export interface SprayBurst {
  n: number;
  t: number;
  x: number;
  z: number;
  strength: number;
}

/** Cell `n`'s burst. Pure. */
export function sprayAt(n: number): SprayBurst {
  const run = SPRAY_RUNS[Math.floor(hashUnit(n, SPRAY.seed + 1) * SPRAY_RUNS.length) % SPRAY_RUNS.length] as readonly [number, number, number, number];
  const k = hashUnit(n, SPRAY.seed + 2);
  return { n, t: (n + 0.8 * hashUnit(n, SPRAY.seed)) * SPRAY.cell, x: run[0] + (run[2] - run[0]) * k, z: run[1] + (run[3] - run[1]) * k, strength: 0.55 + 0.45 * hashUnit(n, SPRAY.seed + 3) };
}

/** The bursts that fall in (t0, t1]. Pure. */
export function spraysIn(t0: number, t1: number): SprayBurst[] {
  const out: SprayBurst[] = [];
  if (!(t1 > t0)) return out;
  const first = Math.max(0, Math.floor(t0 / SPRAY.cell) - 1);
  const last = Math.floor(t1 / SPRAY.cell);
  for (let n = first; n <= last; n++) {
    const s = sprayAt(n);
    if (s.t > t0 && s.t <= t1) out.push(s);
  }
  return out;
}

const VERT = /* glsl */ `
  attribute vec4 aSeed;   // along the run, how high, how fast, size
  attribute float aSlot;
  uniform vec4 uBurst[${SPRAY.slots}];  // x, z, age, strength
  uniform float uTop;
  uniform float uLife;
  uniform float uWind;
  uniform float uSpread;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    vec4 b = uBurst[int(aSlot + 0.5)];
    float life = uLife * (0.5 + 0.5 * aSeed.y);
    float u = b.z / life;
    vUv = uv;
    if (b.z < 0.0 || u >= 1.0) {
      vFade = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    // Off the coping's top, a short hop, then carried off level on the wind and sinking.
    float v0 = 0.9 + 1.5 * aSeed.y;
    float y = uTop + v0 * b.z * exp(-1.4 * b.z) - 0.25 * b.z * b.z;
    float x = b.x + uWind * (0.6 + 0.7 * aSeed.z) * b.z * (0.7 + 0.5 * b.w);
    float z = b.y + (aSeed.x - 0.5) * uSpread * (1.0 + 0.5 * u);
    // A smear along the wind as the camera sees it, never a dot.
    float size = (0.09 + 0.3 * aSeed.w * aSeed.w) * (0.7 + 1.3 * u);
    vec4 mv = viewMatrix * vec4(x, max(y, 0.04), z, 1.0);
    vec2 along = (viewMatrix * vec4(1.0, 0.04, 0.0, 0.0)).xy;
    float la = length(along);
    along = la > 0.2 ? along / la : vec2(1.0, 0.0);
    vec2 cross = vec2(-along.y, along.x);
    // Only when the wind crosses the view: head on, a stretch stands the puff up on end.
    float stretch = 1.0 + 2.6 * la * la * la;
    mv.xy += along * position.x * size * stretch + cross * position.y * size * 0.7;
    float d = length(mv.xyz);
    // Near the camera only: far off, over a dark block, a puff reads as a ghost.
    vFade = smoothstep(0.0, 0.1, u) * (1.0 - u * u) * smoothstep(0.35, 1.2, d) * smoothstep(11.0, 6.0, d) * (0.45 + 0.55 * b.w);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uFlash;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    vec2 p = vUv - 0.5;
    float r = dot(p, p) * 4.0;
    float a = (1.0 - r) * (1.0 - r) * vFade * 0.15;
    if (r > 1.0 || a < 0.004) discard;
    gl_FragColor = vec4(uColor * (1.0 + 0.8 * uFlash), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** The spray off the coping on the storm's clock. */
export class ParapetSpray {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly bursts: THREE.Vector4[] = [];
  private readonly born: number[] = [];
  private next = 0;
  private last = -1;
  private shown = 0;

  constructor(root: THREE.Object3D) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    quad.dispose();
    const n = SPRAY.sprites * SPRAY.slots;
    const seed = new Float32Array(n * 4);
    const slot = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) seed[i * 4 + k] = hashUnit(i * 5 + k, SPRAY.seed + 11);
      slot[i] = i % SPRAY.slots;
    }
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    g.setAttribute('aSlot', new THREE.InstancedBufferAttribute(slot, 1));
    g.instanceCount = n;
    for (let i = 0; i < SPRAY.slots; i++) {
      this.bursts.push(new THREE.Vector4(0, 0, -1, 0));
      this.born.push(0);
    }
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uBurst: { value: this.bursts },
        uTop: { value: PARAPET.h + 0.02 },
        uLife: { value: SPRAY.life },
        uWind: { value: SPRAY.wind },
        uSpread: { value: SPRAY.spread },
        uColor: { value: new THREE.Color(SPRAY.color) },
        uFlash: { value: 0 },
      },
    });
    mat.name = 'kurosawa_spray';
    mat.userData['noOccluderDither'] = true;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'kurosawa_spray';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.userData['reflectCard'] = false;
    root.add(this.mesh);
  }

  /** Each frame, on the region's clock: new bursts, the ages, the flash. */
  update(t: number, flash: number): void {
    if (this.last >= 0) {
      for (const s of spraysIn(this.last, t)) {
        const i = this.next;
        this.next = (i + 1) % SPRAY.slots;
        (this.bursts[i] as THREE.Vector4).set(s.x, s.z, Math.max(0, t - s.t), s.strength);
        this.born[i] = s.t;
        this.shown++;
      }
    }
    this.last = t;
    for (let i = 0; i < SPRAY.slots; i++) {
      const b = this.bursts[i] as THREE.Vector4;
      if (b.z >= 0) b.z = t - (this.born[i] as number) < SPRAY.life ? Math.max(0, t - (this.born[i] as number)) : -1;
    }
    this.mesh.material.uniforms['uFlash']!.value = flash;
  }

  /** Debug read: bursts thrown so far, alive now. */
  info(): { thrown: number; live: number } {
    return { thrown: this.shown, live: this.bursts.filter((b) => b.z >= 0).length };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
