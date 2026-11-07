import * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';
import { DOCK } from './docksLayout';

/**
 * P6-025: the typhoon's sea and sky at the harbor. Render and sound only: nothing here reaches the light gem, the bake or a collider.
 *
 *   `slamAt`, `slamsIn`   the waves that break on the quay (pure, a slam per cell at a hashed moment and place on the lip): the spray and
 *                         `sfx_wave_slam_dock` read the same schedule, so what you see is what you hear.
 *   `SeaSpray`            one instanced draw of soft sprites: three bursts at once, each thrown up over the lip and blown back to sea.
 *   `StormSky`            a dome of low cloud lit from under by the port, over the rig's sky; a procedural placeholder for the sky until
 *                         `backdrop_harbor_night_storm` is delivered, then the art stands on a band in front of it. The flash lifts it.
 */
export const SLAM = {
  /** One slam a cell at a hashed moment in the cell's first `jitter` s. */
  cell: 5.5,
  jitter: 3.5,
  seed: 6025,
  /** Where on the lip it breaks (m, x), the quay's open stretch the routes see. */
  x: [18, 53] as const,
  /** Strength: a big one now and then. */
  strength: [0.6, 1] as const,
  /** How long a burst lives (s). */
  life: 1.9,
} as const;

export interface WaveSlam {
  n: number;
  t: number;
  x: number;
  strength: number;
}

/** Cell `n`'s slam. Pure. */
export function slamAt(n: number): WaveSlam {
  const [x0, x1] = SLAM.x;
  const [s0, s1] = SLAM.strength;
  return { n, t: n * SLAM.cell + SLAM.jitter * hashUnit(n, SLAM.seed), x: x0 + (x1 - x0) * hashUnit(n, SLAM.seed + 3), strength: s0 + (s1 - s0) * hashUnit(n, SLAM.seed + 7) };
}

/** The slams that fall in (t0, t1]. Pure. */
export function slamsIn(t0: number, t1: number): WaveSlam[] {
  const out: WaveSlam[] = [];
  if (!(t1 > t0)) return out;
  const first = Math.max(0, Math.floor((t0 - SLAM.jitter) / SLAM.cell));
  const last = Math.floor(t1 / SLAM.cell);
  for (let n = first; n <= last; n++) {
    const s = slamAt(n);
    if (s.t > t0 && s.t <= t1) out.push(s);
  }
  return out;
}

/** The sprites of one burst, and the bursts alive at once. */
const SPRAY = { sprites: 130, slots: 3, color: 0x9fb0ba } as const;

const SPRAY_VERT = /* glsl */ `
  attribute vec4 aSeed;   // x across the burst, how high, how far blown, size
  attribute float aSlot;
  uniform vec4 uBurst[${SPRAY.slots}];  // x, age, strength, unused
  uniform float uLip;
  uniform float uLife;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    vec4 b = uBurst[int(aSlot + 0.5)];
    float life = uLife * (0.62 + 0.38 * aSeed.y);
    float u = b.y / life;
    vUv = uv;
    if (b.y < 0.0 || u >= 1.0) {
      vFade = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    // Thrown up the quay's face, hanging, falling back; the gale carries it out to sea. A few blow back over the lip's first steps.
    float v0 = (2.4 + 3.4 * aSeed.y * aSeed.y) * (0.7 + 0.4 * b.z);
    float y = -1.0 + v0 * b.y - 3.6 * b.y * b.y;
    float x = b.x + (aSeed.x - 0.5) * (1.6 + 2.6 * u) * (0.7 + 0.5 * b.z);
    float z = uLip + 0.12 + (aSeed.z - 0.32) * (0.5 + 2.4 * u);
    vec3 c = vec3(x, max(y, -0.9), z);
    float size = (0.05 + 0.3 * aSeed.w * aSeed.w) * (0.6 + 1.5 * u);
    vec4 mv = viewMatrix * vec4(c, 1.0);
    mv.xy += position.xy * size;
    float d = length(mv.xyz);
    vFade = smoothstep(0.0, 0.08, u) * (1.0 - u * u) * smoothstep(0.5, 1.4, d) * (0.5 + 0.5 * b.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const SPRAY_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uFlash;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    vec2 p = vUv - 0.5;
    float r = dot(p, p) * 4.0;
    float a = (1.0 - r) * (1.0 - r) * vFade * 0.6;
    if (r > 1.0 || a < 0.004) discard;
    gl_FragColor = vec4(uColor * (1.0 + 2.0 * uFlash), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** The burst of spray over the lip at each wave slam. */
export class SeaSpray {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly bursts: THREE.Vector4[] = [];
  private next = 0;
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
      for (let k = 0; k < 4; k++) seed[i * 4 + k] = hashUnit(i * 5 + k, SLAM.seed + 11);
      slot[i] = i % SPRAY.slots;
    }
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    g.setAttribute('aSlot', new THREE.InstancedBufferAttribute(slot, 1));
    g.instanceCount = n;
    for (let i = 0; i < SPRAY.slots; i++) this.bursts.push(new THREE.Vector4(0, -1, 0, 0));
    const mat = new THREE.ShaderMaterial({
      vertexShader: SPRAY_VERT,
      fragmentShader: SPRAY_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uBurst: { value: this.bursts },
        uLip: { value: DOCK.lip },
        uLife: { value: SLAM.life },
        uColor: { value: new THREE.Color(SPRAY.color) },
        uFlash: { value: 0 },
      },
    });
    mat.name = 'harbor_spray';
    mat.userData['noOccluderDither'] = true;
    this.mesh = new THREE.Mesh(g, mat);
    // 'spray' stays out of the bake (transparent); never mirrored, never a card.
    this.mesh.name = 'harbor_spray';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.userData['reflectCard'] = false;
    root.add(this.mesh);
  }

  /** A wave broke now (`age` s ago). */
  slam(s: WaveSlam, age: number): void {
    const b = this.bursts[this.next] as THREE.Vector4;
    this.next = (this.next + 1) % SPRAY.slots;
    b.set(s.x, age, s.strength, s.t);
    this.shown++;
  }

  /** Each frame: the bursts' ages on the same clock as the schedule. */
  update(t: number, flash: number): void {
    for (const b of this.bursts) if (b.y >= 0) b.y = t - b.w < SLAM.life ? Math.max(0, t - b.w) : -1;
    this.mesh.material.uniforms['uFlash']!.value = flash;
  }

  /** Debug read: bursts thrown so far, alive now. */
  info(): { thrown: number; live: number } {
    return { thrown: this.shown, live: this.bursts.filter((b) => b.y >= 0).length };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Smooth value noise that wraps in x (`w` cells round), for the cloud map. */
function wrapNoise(x: number, y: number, w: number, seed: number): number {
  const cell = (i: number, j: number): number => hashUnit(((i % w) + w) % w + j * 4099, seed);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = cell(x0, y0) + (cell(x0 + 1, y0) - cell(x0, y0)) * sx;
  const b = cell(x0, y0 + 1) + (cell(x0 + 1, y0 + 1) - cell(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}

/** The sky's colours in the map (sRGB): the night high up, the cloud lit from under, the port's sodium on the cloud's belly to the south. */
export const SKY_MAP = { w: 640, h: 128, dark: [20, 24, 27], lit: [84, 92, 96], sodium: [150, 108, 66], horizon: [58, 64, 66] } as const;

/** Colour of the sky map at u (round the sky, 0..1) and v (0 at the horizon, 1 at the zenith). Pure. */
export function skyAt(u: number, v: number): [number, number, number] {
  const scale = (o: number, w: number, yk: number, s: number): number => wrapNoise(u * w * o, (v * yk + s * 0.17) * o, w * o, 1800 + s);
  // Torn low cloud: big banks stretched along the horizon, a smaller rack over them.
  const n = scale(1, 9, 5, 1) * 0.55 + scale(2, 9, 5, 2) * 0.28 + scale(4, 9, 5, 3) * 0.17;
  const cloud = Math.min(1, Math.max(0, (n - 0.36) / 0.3));
  // The port lights the cloud from under: bright low down, gone by a third of the way up; a little more to the south (u 0.5, away from the sea).
  const low = Math.max(0, 1 - v / 0.42);
  const south = 0.5 + 0.5 * Math.cos((u - 0.5) * Math.PI * 2);
  const lift = low * low * (0.4 + 0.6 * cloud);
  const mix = (a: readonly number[], b: readonly number[], k: number): number[] => a.map((x, i) => x + ((b[i] as number) - x) * k);
  let c = mix(SKY_MAP.dark, SKY_MAP.lit, lift);
  c = mix(c, SKY_MAP.sodium, low * low * south * 0.55 * (0.5 + 0.5 * cloud));
  // The horizon's haze meets the fog over the sea.
  c = mix(c, SKY_MAP.horizon, Math.max(0, 1 - v / 0.05));
  return [c[0] as number, c[1] as number, c[2] as number];
}

function buildSkyMap(): THREE.DataTexture {
  const { w, h } = SKY_MAP;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = skyAt(x / w, y / (h - 1));
      const i = (y * w + x) * 4;
      px[i] = r;
      px[i + 1] = g;
      px[i + 2] = b;
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The dome of storm cloud over the harbor (night storm only). It follows the camera, so it never parallaxes. */
export class StormSky {
  readonly mesh: THREE.Mesh;
  private readonly map: THREE.DataTexture;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly geo: THREE.SphereGeometry;

  /** `lift`: the sky's level (P6-032: a roof's rat height view is mostly sky). */
  constructor(root: THREE.Object3D, private readonly gain: number, private readonly lift = 1) {
    this.map = buildSkyMap();
    this.mat = new THREE.MeshBasicMaterial({ map: this.map, transparent: true, depthWrite: false, fog: false, side: THREE.BackSide });
    this.mat.name = 'harbor_storm_sky';
    this.mat.userData['noOccluderDither'] = true;
    // The upper half only; the sea and the fog close the bottom.
    this.geo = new THREE.SphereGeometry(95, 40, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'harbor_storm_sky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -9;
    this.mesh.userData['reflectCard'] = false;
    root.add(this.mesh);
  }

  update(camera: THREE.Vector3 | null, flash: number): void {
    if (camera) this.mesh.position.set(camera.x, 0, camera.z);
    this.mat.color.setScalar(this.lift * (1 + this.gain * flash));
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.map.dispose();
  }
}
