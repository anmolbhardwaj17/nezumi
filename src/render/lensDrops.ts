import * as THREE from 'three';
import { BlendFunction, Effect } from 'postprocessing';
import type { Weather } from './look';

/**
 * Raindrops on the camera lens (P2B-025): in heavy rain and storm, outdoors, a few drops form at the screen edges, hold,
 * slide down leaving a thin wet trail, and fade. Each drop is a tiny lens: the scene seen through it is flipped and shrunk
 * (a screen space distortion of the frame it sits on), with a darker rim and one small highlight.
 *
 * Pure schedule (`lensDropsAt`): every slot runs cycles of its own length from a hash of the slot and the cycle (never
 * Math.random), so a held sim time always shows the same drops. Drawn by one effect in the main post pass (Medium and
 * High; Low has no post stack and gets none), no draw call, no target. The Camera raindrops setting (Accessibility),
 * the reduced motion preference and Low turn it off (`cameraRaindropsOn`).
 */

/** Most drops on the lens at once (the effect's uniform arrays; a preset's `lensDrops` caps it lower). */
export const LENS_MAX = 8;

export interface LensDrop {
  /** Centre in screen uv (0..1, y up). */
  x: number;
  y: number;
  /** Radius as a fraction of the screen height. */
  r: number;
  /** Opacity 0..1. */
  a: number;
  /** The wet trail above it while it slides (fraction of the screen height), 0 before. */
  trail: number;
}

export function hashLens(n: number): number {
  let h = Math.imul((n | 0) ^ 0x2c1b3c6d, 0x297a2d39);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (x: number): number => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

/** Cycle length of slot `j` (s). */
export const lensCycle = (j: number): number => 3.4 + 3.2 * hashLens(j * 7 + 1);

/**
 * The drops at sim time `t` for `slots` slots (pure). A cycle: forms over its first 15 percent (grows, fades in), holds,
 * slides down from 45 percent (accelerating, a trail behind it, shrinking a little), fades out over its last 20 percent.
 * About one cycle in six is dry (no drop). Drops form on the left and right edges (x under 0.18 or over 0.82) or along the
 * top (y over 0.82).
 */
export function lensDropsAt(t: number, slots: number, out: LensDrop[] = []): LensDrop[] {
  out.length = 0;
  const n = Math.max(0, Math.min(LENS_MAX, Math.floor(slots)));
  for (let j = 0; j < n; j++) {
    const P = lensCycle(j);
    const u = t / P + hashLens(j * 13 + 5);
    const k = Math.floor(u);
    const s = u - k;
    const h = (m: number): number => hashLens(j * 977 + k * 131 + m);
    if (h(6) < 0.16) continue;
    const side = h(1);
    let x: number;
    let y: number;
    if (side < 0.4) {
      x = 0.02 + 0.15 * h(2);
      y = 0.32 + 0.58 * h(3);
    } else if (side < 0.8) {
      x = 0.83 + 0.15 * h(2);
      y = 0.32 + 0.58 * h(3);
    } else {
      x = 0.12 + 0.76 * h(2);
      y = 0.83 + 0.13 * h(3);
    }
    const r0 = 0.016 + 0.02 * h(4);
    const form = smooth(s / 0.15);
    const slide = Math.max(0, (s - 0.45) / 0.55);
    const dy = (0.12 + 0.3 * h(5)) * slide * slide;
    const a = form * (1 - smooth((s - 0.8) / 0.2));
    if (a <= 0.002) continue;
    out.push({ x, y: y - dy, r: r0 * (0.55 + 0.45 * form) * (1 - 0.25 * slide), a, trail: dy });
  }
  return out;
}

/** Lens drops are for heavy rain and storm only (rain falling on the camera: `rain` the look's rain now, 0 indoors). */
export function lensWeatherOn(weather: Weather, rain: number): boolean {
  return (weather === 'heavy_rain' || weather === 'storm') && rain > 0;
}

const FRAG = /* glsl */ `
#define LENS_MAX ${LENS_MAX}
uniform vec4 drops[LENS_MAX];
uniform vec4 trails[LENS_MAX];
uniform int dropCount;
uniform float glint;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = inputColor;
  if (dropCount == 0) return;
  vec3 col = inputColor.rgb;
  for (int i = 0; i < LENS_MAX; i++) {
    if (i >= dropCount) break;
    vec4 d = drops[i];
    vec2 p = (uv - d.xy) * vec2(aspect, 1.0);
    vec2 q = p / d.z;
    // A bead sagging under its own weight: rounder and fuller at the bottom.
    q.y *= q.y > 0.0 ? 1.25 : 0.92;
    float l = length(q);
    float tr = trails[i].x;
    float trail = 0.0;
    if (tr > 0.0 && p.y > 0.0 && p.y < tr) {
      float w = d.z * 0.3 * (1.0 - 0.5 * p.y / tr);
      trail = (1.0 - smoothstep(0.4 * w, w, abs(p.x))) * (1.0 - smoothstep(0.6, 1.0, p.y / tr));
    }
    float body = 1.0 - smoothstep(0.8, 1.0, l);
    if (body <= 0.0 && trail <= 0.0) continue;
    // The bead is a small lens: the view through it is upside down and shrunk (sampled about its centre, flipped).
    vec2 refr = d.xy - (uv - d.xy) * 2.2 + vec2(0.0, d.z * 1.2);
    vec3 seen = texture2D(inputBuffer, clamp(refr, vec2(0.002), vec2(0.998))).rgb;
    // A thin dark edge where the bead's surface turns away, light gathered in its lower half (the lens focuses it), and
    // one small highlight up and to the left, scaled to the scene's exposure.
    float rim = smoothstep(0.78, 1.0, l);
    float caustic = smoothstep(0.1, 0.75, -q.y) * (1.0 - smoothstep(0.55, 0.9, l));
    vec3 bead = seen * (1.0 - 0.3 * rim) * (1.0 + 0.35 * caustic);
    float hl = 1.0 - smoothstep(0.0, 0.16, length(q - vec2(-0.32, 0.4)));
    bead += vec3(hl * glint);
    col = mix(col, bead, body * d.w);
    // The wet trail: the scene smeared a little sideways and a touch darker.
    if (trail > 0.0) {
      vec3 smear = texture2D(inputBuffer, uv + vec2(-p.x * 0.8 / aspect, 0.0)).rgb;
      col = mix(col, smear * 0.9, trail * d.w * 0.55);
    }
  }
  outputColor = vec4(col, inputColor.a);
}
`;

/** The lens drops' effect (main post pass): `dropCount` 0 costs one branch a pixel. */
export class LensDropEffect extends Effect {
  readonly drops: THREE.Vector4[];
  readonly trails: THREE.Vector4[];

  constructor() {
    const drops = Array.from({ length: LENS_MAX }, () => new THREE.Vector4());
    const trails = Array.from({ length: LENS_MAX }, () => new THREE.Vector4());
    super('LensDropEffect', FRAG, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['drops', new THREE.Uniform(drops)],
        ['trails', new THREE.Uniform(trails)],
        ['dropCount', new THREE.Uniform(0)],
        ['glint', new THREE.Uniform(0.3)],
      ]),
    });
    this.drops = drops;
    this.trails = trails;
  }

  /** The drops to draw now (at most `LENS_MAX`), each faded by `amount`, the highlight in scene light units. */
  setDrops(list: readonly LensDrop[], amount: number, glint: number): number {
    const n = amount > 0.002 ? Math.min(LENS_MAX, list.length) : 0;
    for (let i = 0; i < n; i++) {
      const d = list[i] as LensDrop;
      this.drops[i]!.set(d.x, d.y, d.r, d.a * amount);
      this.trails[i]!.set(d.trail, 0, 0, 0);
    }
    (this.uniforms.get('dropCount') as THREE.Uniform).value = n;
    (this.uniforms.get('glint') as THREE.Uniform).value = glint;
    return n;
  }

  get count(): number {
    return (this.uniforms.get('dropCount') as THREE.Uniform).value as number;
  }
}
