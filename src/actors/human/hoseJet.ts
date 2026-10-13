import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { holdFrame } from './items';
import { BODY, WRIST_Y, type ArmHold } from './params';

/**
 * The street sweeper's hose (P2-025, M05 "Grates and Gutters"). Two halves:
 *  - the stream on the floor (sim, pure): where the jet lands in front of him and how far the water runs on, swaying side to
 *    side as he works. A mission turns it into a `stream` water flow zone (src/systems/water.ts) every step, so a rat standing
 *    in it is carried along the floor, ahead of him, where he looks;
 *  - the drawn jet (render): an arc of water from the brass nozzle in his right hand down to the landing point and a sheet of
 *    foamy water running on along the floor. One additive mesh, one draw call, rewritten each render frame.
 */
export const HOSE = {
  /** The jet lands this far ahead of his feet (m) and the water runs on to `reach`. */
  land: 1.05,
  reach: 3.3,
  /** Half width of the running water (m). */
  radius: 0.4,
  /** Water over the floor (m): a thin sheet, barely slowing a rat. */
  depth: 0.008,
  /** Flow speed at the landing (m/s), falling to `falloff` of it at the far end. */
  strength: 2.1,
  falloff: 0.45,
  /** Side to side sweep of the nozzle (rad) and its rate (rad/s). */
  sway: 0.26,
  swayRate: 1.25,
} as const;

/** The hose's stream this step (world meters, x and z on the floor at `floorY`). */
export interface HoseStream {
  on: boolean;
  /** Where the jet lands and where the running water ends. */
  from: [number, number];
  to: [number, number];
  radius: number;
  strength: number;
  falloff: number;
  depth: number;
  floorY: number;
  /** The nozzle's yaw (his facing plus the sway). */
  yaw: number;
}

/** Pure: the stream of a sweeper standing at `pos` facing `yaw`, `t` seconds into his life (the sway's clock). */
export function hoseStream(pos: Vec3Tuple, yaw: number, t: number, on: boolean): HoseStream {
  const a = yaw + HOSE.sway * Math.sin(t * HOSE.swayRate);
  const dx = Math.sin(a);
  const dz = Math.cos(a);
  return {
    on,
    from: [pos[0] + dx * HOSE.land, pos[2] + dz * HOSE.land],
    to: [pos[0] + dx * HOSE.reach, pos[2] + dz * HOSE.reach],
    radius: HOSE.radius,
    strength: HOSE.strength,
    falloff: HOSE.falloff,
    depth: HOSE.depth,
    floorY: pos[1],
    yaw: a,
  };
}

/**
 * Pure: the brass nozzle's tip and its pointing direction in the right hand socket's frame (`HumanModel.sockets.handR`).
 * items.ts authors the nozzle in the arm's hold pose (grip plus 0.17 m along (0, -0.35, 0.94)) and moves it into the hand
 * bone's bind pose; the socket sits 4 cm under the wrist in the bind pose (humanModel.ts `buildSockets`).
 */
export function hoseNozzleLocal(hold: ArmHold): { pos: Vec3Tuple; dir: Vec3Tuple } {
  const f = holdFrame('R', hold);
  const d = new THREE.Vector3(0, -0.35, 0.94).normalize();
  const tip = new THREE.Vector3(f.grip[0], f.grip[1], f.grip[2]).addScaledVector(d, 0.17);
  const m = new THREE.Matrix4()
    .makeTranslation(-BODY.shoulderX, WRIST_Y, 0)
    .multiply(new THREE.Matrix4().makeRotationX(f.beta))
    .multiply(new THREE.Matrix4().makeTranslation(-f.wrist[0], -f.wrist[1], -f.wrist[2]));
  tip.applyMatrix4(m);
  const dir = d.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(f.beta)).normalize();
  return { pos: [tip.x + BODY.shoulderX, tip.y - (WRIST_Y - 0.04), tip.z], dir: [dir.x, dir.y, dir.z] };
}

const JET_SEGS = 14;
const JET_SIDES = 6;
const SHEET_ROWS = 16;
const SHEET_COLS = 3;

const VERT = /* glsl */ `
attribute float aKind;
varying vec2 vUv;
varying float vKind;
void main() {
  vUv = uv;
  vKind = aKind;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying float vKind;
float h1(float n) { return fract(sin(n) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = h1(i.x + i.y * 57.0);
  float b = h1(i.x + 1.0 + i.y * 57.0);
  float c = h1(i.x + (i.y + 1.0) * 57.0);
  float d = h1(i.x + 1.0 + (i.y + 1.0) * 57.0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
  vec3 water = vec3(0.6, 0.74, 0.82);
  if (vKind < 0.5) {
    // The jet: streaks rushing from the nozzle to the floor, brightest at the core of the tube.
    float s = vnoise(vec2(vUv.x * 26.0 - uTime * 22.0, vUv.y * 5.0));
    float core = 0.55 + 0.45 * sin(vUv.y * 6.2831);
    float a = (0.28 + 0.32 * s) * (0.55 + 0.45 * core) * smoothstep(0.0, 0.06, vUv.x);
    gl_FragColor = vec4(water * a * 1.25, a);
  } else {
    // The running sheet: foam streaks carried away from the landing, fading at the sides and toward the far end; a white
    // splash where the jet lands.
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float foam = vnoise(vec2(vUv.x * 18.0 - uTime * 7.0, vUv.y * 9.0)) * vnoise(vec2(vUv.x * 7.0 - uTime * 4.0, vUv.y * 3.0 + 3.1));
    float splash = (1.0 - smoothstep(0.0, 0.12, vUv.x)) * 0.6;
    float a = pow(across, 0.9) * pow(1.0 - vUv.x, 0.8) * (0.12 + 0.75 * foam + splash);
    gl_FragColor = vec4(mix(water, vec3(0.86, 0.9, 0.92), clamp(foam + splash, 0.0, 1.0)) * a * 0.9, a);
  }
}
`;

/** The drawn jet and running sheet: one additive mesh in world space, rewritten each render frame. */
export class HoseJet {
  readonly object: THREE.Mesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly pos: Float32Array;
  private readonly p0 = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly p2 = new THREE.Vector3();
  private readonly t = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();

  constructor() {
    const jetVerts = (JET_SEGS + 1) * JET_SIDES;
    const sheetVerts = SHEET_ROWS * SHEET_COLS;
    const count = jetVerts + sheetVerts;
    this.pos = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const kind = new Float32Array(count);
    const index: number[] = [];
    for (let i = 0; i <= JET_SEGS; i++) {
      for (let j = 0; j < JET_SIDES; j++) {
        const v = i * JET_SIDES + j;
        uv[v * 2] = i / JET_SEGS;
        uv[v * 2 + 1] = j / JET_SIDES;
        if (i < JET_SEGS) {
          const a = v;
          const b = i * JET_SIDES + ((j + 1) % JET_SIDES);
          const c = a + JET_SIDES;
          const d = b + JET_SIDES;
          index.push(a, c, b, b, c, d);
        }
      }
    }
    for (let r = 0; r < SHEET_ROWS; r++) {
      for (let k = 0; k < SHEET_COLS; k++) {
        const v = jetVerts + r * SHEET_COLS + k;
        uv[v * 2] = r / (SHEET_ROWS - 1);
        uv[v * 2 + 1] = k / (SHEET_COLS - 1);
        kind[v] = 1;
        if (r < SHEET_ROWS - 1 && k < SHEET_COLS - 1) {
          const a = v;
          const c = v + SHEET_COLS;
          index.push(a, c, a + 1, a + 1, c, c + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(this.pos, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', attr);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    g.setIndex(index);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const m = new THREE.Mesh(g, this.mat);
    m.name = 'hose:jet';
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.renderOrder = 2;
    m.visible = false;
    this.object = m;
  }

  /**
   * Rewrites the jet from the nozzle (`nozzle`, pointing `dir`, world) down to the stream's landing point and the sheet along
   * the stream. `time` drives the streaks. Hidden while the hose is off.
   */
  update(nozzle: THREE.Vector3, dir: THREE.Vector3, stream: HoseStream, time: number): void {
    this.object.visible = stream.on;
    if (!stream.on) return;
    this.mat.uniforms['uTime']!.value = time;
    const p = this.pos;
    // Jet: a quadratic arc leaving the nozzle along its direction and landing on the floor at the stream's start.
    const land = this.p2.set(stream.from[0], stream.floorY + 0.004, stream.from[1]);
    const span = land.distanceTo(nozzle);
    this.p0.copy(nozzle);
    this.p1.copy(nozzle).addScaledVector(dir, span * 0.45);
    let o = 0;
    for (let i = 0; i <= JET_SEGS; i++) {
      const u = i / JET_SEGS;
      const w0 = (1 - u) * (1 - u);
      const w1 = 2 * u * (1 - u);
      const w2 = u * u;
      this.c.set(0, 0, 0).addScaledVector(this.p0, w0).addScaledVector(this.p1, w1).addScaledVector(land, w2);
      // Tangent of the arc, and a frame round it.
      this.t
        .copy(this.p1)
        .sub(this.p0)
        .multiplyScalar(2 * (1 - u))
        .addScaledVector(this.b.copy(land).sub(this.p1), 2 * u)
        .normalize();
      this.n.set(0, 1, 0).cross(this.t);
      if (this.n.lengthSq() < 1e-6) this.n.set(1, 0, 0);
      this.n.normalize();
      this.b.copy(this.t).cross(this.n).normalize();
      // Thin at the nozzle, spreading as it falls.
      const r = 0.008 + 0.016 * u;
      for (let j = 0; j < JET_SIDES; j++) {
        const a = (j / JET_SIDES) * Math.PI * 2;
        const ca = Math.cos(a) * r;
        const sa = Math.sin(a) * r;
        p[o++] = this.c.x + this.n.x * ca + this.b.x * sa;
        p[o++] = this.c.y + this.n.y * ca + this.b.y * sa;
        p[o++] = this.c.z + this.n.z * ca + this.b.z * sa;
      }
    }
    // Sheet: rows from the landing to the far end, a centre column and two edges, spreading a little as it runs.
    const ax = stream.to[0] - stream.from[0];
    const az = stream.to[1] - stream.from[1];
    const len = Math.hypot(ax, az) || 1;
    const sx = -az / len;
    const sz = ax / len;
    const y = stream.floorY + 0.005;
    for (let r = 0; r < SHEET_ROWS; r++) {
      const u = r / (SHEET_ROWS - 1);
      const cx = stream.from[0] + ax * u;
      const cz = stream.from[1] + az * u;
      const half = stream.radius * (0.55 + 0.45 * u);
      for (let k = 0; k < SHEET_COLS; k++) {
        const s = (k / (SHEET_COLS - 1)) * 2 - 1;
        p[o++] = cx + sx * half * s;
        p[o++] = y;
        p[o++] = cz + sz * half * s;
      }
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
