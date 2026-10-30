import * as THREE from 'three';
import { clampFlowSpeed, CURRENT, type FlowSpec } from '../systems/currents';
import { hash01 } from '../systems/rafts';
import { skipInReflections } from '../render/puddle';

/**
 * P5-005 current cues (GAME.md "Chapter 4 systems": Currents): foam streaks and bubbles along the flow, ripple lines across
 * it, foam lapping along the channel's sides, all moving downstream at the current's speed, denser and brighter for a faster
 * current; and a splash (a spreading foam ring and a boil) where a raft goes under (`splash`).
 *
 * One mesh for every current of a region (one draw): a flat sheet over each current's box just over its surface, with the
 * pattern written by a small shader (the alley flood's approach, `back_alley/flood.ts`): alpha blended, no depth write,
 * kept under the bloom threshold. The pattern runs on the sim clock, so a held sim holds it and shots repeat.
 */
export const FLOW_FX = {
  /** Height of the sheet over the water's surface (m). */
  lift: 0.003,
  /** Splashes drawn at once, how long one lasts (s), and its default radius (m). */
  splashes: 4,
  splashLife: 1.6,
  splashRadius: 0.45,
} as const;

const VERT = /* glsl */ `
attribute vec2 aLocal;
attribute vec4 aInfo;
varying vec2 vLocal;
varying vec4 vInfo;
varying vec2 vWorld;
varying vec3 vView;
void main() {
  vLocal = aLocal;
  vInfo = aInfo;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xz;
  vView = cameraPosition - w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec2 uLook;
uniform vec4 uSplash[${FLOW_FX.splashes}];
varying vec2 vLocal;
varying vec4 vInfo;
varying vec2 vWorld;
varying vec3 vView;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  // p: meters along the flow (downstream +) and across it, from the box's centre. vInfo: speed, half along, half across, seed.
  vec2 p = vLocal;
  float spd = vInfo.x;
  float k = clamp((spd - ${CURRENT.minSpeed.toFixed(2)}) / ${(CURRENT.maxSpeed - CURRENT.minSpeed).toFixed(2)}, 0.0, 1.0);
  float t = uTime * spd;
  float seed = vInfo.w;
  // Seen at a grazing angle (rat height) the thin foam squeezes into lines: wider streaks and more of them read there.
  float graze = 1.0 - abs(normalize(vView).y);
  graze *= graze;
  float across = mix(24.0, 13.0, graze);
  // Foam streaks: thin noise ribbons stretched along the flow and carried with it, broken into dashes; a faster current
  // has more of them.
  vec2 q = vec2((p.x - t) * 1.3, p.y * across + seed);
  float n = vnoise(q) * 0.7 + vnoise(q * vec2(2.3, 1.9) + 5.3) * 0.3;
  float thr = mix(0.7, 0.62, k);
  float streak = smoothstep(thr, thr + 0.18, n) * smoothstep(0.2, 0.55, vnoise(vec2((p.x - t) * 4.0, p.y * across + seed)));
  // Ripple lines across the flow, bent and broken up, travelling downstream.
  float rp = (p.x - t) * 9.0 + sin(p.y * 5.0 + seed) * 0.4 + vnoise(vec2(p.x * 2.5, p.y * 6.0) + seed) * 1.2;
  float ripple = smoothstep(0.9, 1.0, sin(rp) * 0.5 + 0.5) * smoothstep(0.55, 0.85, vnoise(vec2((p.x - t) * 3.0, p.y * 9.0 + seed)));
  // Bubbles: a small ring in a few 6 cm cells, riding the flow, swelling then popping.
  vec2 bc = vec2((p.x - t * 1.08) * 16.0, p.y * 16.0 + seed);
  vec2 ci = floor(bc);
  vec2 cf = fract(bc);
  float h = hash(ci + 0.37);
  vec2 cen = vec2(0.3 + 0.4 * hash(ci + 1.3), 0.3 + 0.4 * hash(ci + 2.7));
  float life = fract(uTime * 0.6 + h * 7.0);
  float rad = (0.08 + 0.1 * hash(ci + 4.1)) * (0.5 + 0.5 * smoothstep(0.0, 0.6, life));
  float d = length(cf - cen);
  float ring = smoothstep(rad + 0.03, rad, d) * smoothstep(rad - 0.07, rad - 0.02, d);
  float bubble = step(h, mix(0.05, 0.14, k)) * ring * smoothstep(0.0, 0.1, life) * smoothstep(1.0, 0.85, life);
  // The ends of a box fade (no hard cut where two currents meet); foam laps along its sides (the channel walls).
  float ends = smoothstep(vInfo.y, vInfo.y - 0.15, abs(p.x));
  float wall = smoothstep(vInfo.z - 0.06, vInfo.z, abs(p.y)) * smoothstep(0.3, 0.75, vnoise(vec2((p.x - t) * 5.0, p.y * 20.0 + seed)));
  // Splashes: a foam ring spreading from where a raft went under and a boil inside it.
  float sp = 0.0;
  for (int i = 0; i < ${FLOW_FX.splashes}; i++) {
    vec4 s = uSplash[i];
    float age = uTime - s.z;
    if (age < 0.0 || age > ${FLOW_FX.splashLife.toFixed(2)}) continue;
    float fade = 1.0 - age / ${FLOW_FX.splashLife.toFixed(2)};
    float r = s.w * (0.55 + age * 0.8);
    float dd = length(vWorld - s.xy);
    float band = smoothstep(0.05, 0.0, abs(dd - r)) * (0.5 + 0.5 * vnoise(vWorld * 24.0 + age));
    float boil = smoothstep(r, r * 0.4, dd) * smoothstep(0.5, 0.75, vnoise(vWorld * 28.0 + vec2(age * 4.0, -age * 3.0)));
    sp += (band * 0.9 + boil * 0.7) * fade;
  }
  float a = ((0.17 + 0.13 * k) * streak + (0.07 + 0.06 * k) * ripple + 0.4 * bubble + (0.22 + 0.12 * k) * wall) * ends + 0.6 * sp;
  a *= 1.0 + 1.5 * graze;
  vec3 col = mix(vec3(0.5, 0.58, 0.62), vec3(0.8, 0.84, 0.84), clamp(bubble + wall + sp + 0.4 * streak, 0.0, 1.0));
  gl_FragColor = vec4(col * uLook.y, clamp(a * uLook.x, 0.0, 0.7));
}`;

export class FlowView {
  readonly mesh: THREE.Mesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly splashes: THREE.Vector4[];
  private nextSplash = 0;
  /** Debug: the last update's clock and splashes live. */
  drawn = { t: 0, splashes: 0 };

  constructor(
    root: THREE.Object3D,
    readonly flows: readonly FlowSpec[],
    /** P5-007 the region's look of the cues (`BuiltRegion.flowCues`): their opacity and colour factors (default 1, 1). */
    look: { alpha?: number; color?: number } = {},
  ) {
    const pos: number[] = [];
    const local: number[] = [];
    const info: number[] = [];
    const idx: number[] = [];
    for (const f of flows) {
      const n = Math.hypot(f.dir[0], f.dir[1]) || 1;
      const dir: [number, number] = [f.dir[0] / n, f.dir[1] / n];
      const lat: [number, number] = [-dir[1], dir[0]];
      const c: [number, number] = [(f.min[0] + f.max[0]) / 2, (f.min[1] + f.max[1]) / 2];
      const hx = (f.max[0] - f.min[0]) / 2;
      const hz = (f.max[1] - f.min[1]) / 2;
      const halfAlong = Math.abs(dir[0]) * hx + Math.abs(dir[1]) * hz;
      const halfAcross = Math.abs(lat[0]) * hx + Math.abs(lat[1]) * hz;
      const y = f.surface + FLOW_FX.lift;
      const base = pos.length / 3;
      for (const [x, z] of [
        [f.min[0], f.min[1]],
        [f.max[0], f.min[1]],
        [f.max[0], f.max[1]],
        [f.min[0], f.max[1]],
      ] as Array<[number, number]>) {
        pos.push(x, y, z);
        local.push((x - c[0]) * dir[0] + (z - c[1]) * dir[1], (x - c[0]) * lat[0] + (z - c[1]) * lat[1]);
        info.push(clampFlowSpeed(f.speed), halfAlong, halfAcross, Math.round(hash01(f.id, 3) * 97));
      }
      // Counter clockwise seen from above (+y): the sheet faces up.
      idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 2));
    this.geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
    this.geo.setIndex(idx);
    this.geo.computeBoundingSphere();
    this.splashes = Array.from({ length: FLOW_FX.splashes }, () => new THREE.Vector4(0, 0, -100, FLOW_FX.splashRadius));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uLook: { value: new THREE.Vector2(look.alpha ?? 1, look.color ?? 1) }, uSplash: { value: this.splashes } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mat.name = 'flow_cues';
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'flow_cues';
    this.mesh.renderOrder = 3;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    skipInReflections(this.mesh);
    root.add(this.mesh);
  }

  /** A splash at (x, z) starting at sim time `t` (a raft going under). */
  splash(x: number, z: number, t: number, radius: number = FLOW_FX.splashRadius): void {
    const s = this.splashes[this.nextSplash % this.splashes.length];
    this.nextSplash++;
    s?.set(x, z, t, radius);
  }

  /** The pattern at sim time `t`. */
  update(t: number): void {
    (this.mat.uniforms['uTime'] as { value: number }).value = t;
    this.drawn = { t: Math.round(t * 1000) / 1000, splashes: this.splashes.filter((s) => t - s.z >= 0 && t - s.z <= FLOW_FX.splashLife).length };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
