import * as THREE from 'three';
import { Flicker, sweepEnvelope, SweepSchedule, type FlickerKind, type FlickerSample } from './flicker';
import { skipInReflections } from './puddle';

/**
 * Motivated light motion (P2B-026, STYLE_BIBLE region sheets): the living world's flickers (neon buzz, a failing vending
 * display, the alley TV, the kitchen's failing tube, the den candles) and slow light sweeps (car headlights across the
 * den vault and the alley mouth, the distant train through the arcade's roof glass).
 *
 * Render only. A flicker changes emissive materials (and, for the TV and the tube, the drawn light), never what stealth
 * reads: a light that already fed the gem keeps feeding it its old numbers (`setStealthIntensity`). A sweep is a card: an
 * additive mesh laid on the surfaces it lights (1 to 2 cm off them), whose shader draws a soft moving gradient from a
 * lamp (a spot, a spot seen through an aperture such as the den grate, or a band of train windows). No light is added,
 * nothing reaches the gem or perception, nothing is mirrored by the planar reflections or the SSR (additive and
 * transparent). A card is hidden between passes (0 draws); it stays visible until the first update so the load's warm up
 * compiles its program.
 *
 * Safety (photosensitive rule and accessibility): every generator in `flicker.ts` keeps swings over 0.15 under 3 Hz; with
 * the no flashing setting (Accessibility "Lightning flashes" off) or reduced motion (`lightMotionCalm`) flickers hold a
 * steady value and a sweep stops moving and only fades up and down where its middle would be.
 *
 * Driven from the region's per step update (`set.update(t)` with the region's visual clock, so `region('visualClock')`
 * holds it). Probe: `region('lightMotion')`.
 */

type V3 = [number, number, number];

/** Set each frame by RenderSystem: the no flashing setting or reduced motion. `force` (debug) overrides it. */
export const lightMotionCalm: { on: boolean; force: boolean | null } = { on: false, force: null };

const calmNow = (): boolean => lightMotionCalm.force ?? lightMotionCalm.on;

/**
 * Sync sources outside the render (main.ts sets them): the train's swell from the audio one-shots (start and length in
 * sim seconds, while it runs), so the arcade's train light peaks with the rumble.
 */
export const lightMotionSync: {
  train: (() => { start: number; sec: number; peak: number } | null) | null;
  /** P3-008: a noise window's pass for a zone (seconds into it and its length), set by the region runtime. */
  window: ((zone: string) => { elapsed: number; dur: number } | null) | null;
} = { train: null, window: null };

export interface FlickerEntry {
  id: string;
  kind: FlickerKind;
  /** Writes the drawn level (and colour) to the region's materials and lights. */
  apply: (s: FlickerSample) => void;
  /** A mesh the flicker lights (the probe's screen box), optional. */
  where?: THREE.Object3D;
  /** Seed (the candle: its phase). */
  seed: number;
}

/** Uniforms a sweep's pose writes each step (world space). */
export interface SweepPose {
  lamp: V3;
  dir: V3;
}

export interface SweepSpec {
  id: string;
  kind: 'headlight' | 'train';
  mode: 'spot' | 'aperture' | 'band';
  /** The card, world space positions with normals (the surfaces it lights, pushed 1 to 2 cm off them). */
  geometry: THREE.BufferGeometry;
  /** Linear colour at full strength (before the exposure). */
  color: number;
  gain: number;
  /** Headlights: passes `min` to `max` s apart (seeded), each `dur` long. */
  every?: { min: number; max: number; dur: number; seed: number };
  /** The train: a pass of `dur` s centred on the audio train swell's peak (`lightMotionSync.train`). */
  train?: { dur: number };
  /** P3-008: a pass over a noise window of the zone (its warning and window, `lightMotionSync.window`). */
  window?: { zone: string };
  /** Spot and aperture: the lamp along the pass (u 0..1); calm holds u at 0.5. */
  path?: (u: number) => SweepPose;
  /** Spot: cone (outer, inner) in degrees, the spill share outside it, the reach (m) where it is at half. */
  spot?: { cone: [number, number]; spill: number; reach: number };
  /** Aperture: the opening's centre, its axes (unit, in its plane), half sizes, edge softness, bars along its x axis. */
  aperture?: { center: V3; x: V3; z: V3; half: [number, number]; soft: number; bars?: { first: number; step: number; halfWidth: number; count: number }; reach: number };
  /** Band (the train's lit windows): the centre runs from `from` to `to` along x, a soft length `half`, windows every `period` m. */
  band?: { from: number; to: number; half: number; period: number; duty: number; y: [number, number] };
  /** The lit patch's centre at u (probe screen box), and its radius. */
  focus: (u: number) => V3;
  focusRadius: number;
}

const VERT = /* glsl */ `
attribute vec4 cardFade;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying vec4 vFade;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  vFade = cardFade;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
uniform float uMode;
uniform vec3 uColor;
uniform vec3 uLamp;
uniform vec3 uDir;
uniform vec3 uCone;
uniform vec3 uApC;
uniform vec3 uApX;
uniform vec3 uApZ;
uniform vec3 uApH;
uniform vec4 uBars;
uniform vec4 uBand;
uniform vec3 uBandY;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying vec4 vFade;
void main() {
  // A card's open edges fade out (never a hard line where the card ends).
  float edge = 1.0;
  if (vFade.x > 0.0) edge *= smoothstep(0.0, vFade.x, vUv.x);
  if (vFade.y > 0.0) edge *= smoothstep(0.0, vFade.y, 1.0 - vUv.x);
  if (vFade.z > 0.0) edge *= smoothstep(0.0, vFade.z, vUv.y);
  if (vFade.w > 0.0) edge *= smoothstep(0.0, vFade.w, 1.0 - vUv.y);
  vec3 toL = uLamp - vW;
  float d = max(length(toL), 1e-3);
  vec3 l = toL / d;
  float lam = abs(dot(normalize(vN), l));
  float k = 0.0;
  if (uMode < 0.5) {
    // A spot: a soft cone and a little spill, falling off with distance.
    float c = dot(-l, uDir);
    float cone = smoothstep(uCone.x, uCone.y, c);
    k = (cone + uCone.z * (1.0 - cone)) * lam / (1.0 + d * d / (uBars.w * uBars.w));
  } else if (uMode < 1.5) {
    // A lamp seen through an opening (the den grate): the ray to the lamp must pass inside it and between its bars.
    vec3 n = normalize(cross(uApX, uApZ));
    float dn = dot(l, n);
    float s = dot(uApC - vW, n) / (abs(dn) > 1e-4 ? dn : 1e-4);
    if (s > 0.0 && s < d) {
      vec3 q = vW + l * s - uApC;
      float ax = dot(q, uApX);
      float az = dot(q, uApZ);
      float soft = uApH.z;
      float inside = (1.0 - smoothstep(uApH.x - soft, uApH.x + soft, abs(ax))) * (1.0 - smoothstep(uApH.y - soft, uApH.y + soft, abs(az)));
      float bi = clamp(floor((ax - uBars.x) / uBars.y + 0.5), 0.0, uBand.w);
      float bx = abs(ax - (uBars.x + bi * uBars.y));
      float bars = mix(1.0, smoothstep(uBars.z - soft * 0.5, uBars.z + soft * 0.5, bx), step(0.5, uBand.w));
      float c = dot(-l, uDir);
      float cone = smoothstep(uCone.x, uCone.y, c);
      k = inside * bars * cone * lam / (1.0 + d * d / (uBand.z * uBand.z));
    }
  } else {
    // The train's lit windows: a soft band along x with a window every period, brighter higher up.
    float a = (vW.x - uBand.x) / uBand.y;
    float env = exp(-a * a * 2.0);
    float f = fract((vW.x - uBand.x) / uBand.z);
    float win = smoothstep(0.0, 0.1, f) * (1.0 - smoothstep(uBand.w - 0.1, uBand.w, f));
    float h = smoothstep(uBandY.x, uBandY.y, vW.y);
    k = env * (0.35 + 0.65 * win) * h;
  }
  gl_FragColor = vec4(uColor * k * edge, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** One shared program for every sweep card (uniform branches, not defines). P6-011: the raid's siren cards use it too. */
export function sweepMaterial(): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    name: 'LightSweep',
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uMode: { value: 0 },
      uColor: { value: new THREE.Color(0, 0, 0) },
      uLamp: { value: new THREE.Vector3() },
      uDir: { value: new THREE.Vector3(0, 0, 1) },
      uCone: { value: new THREE.Vector3(0.8, 0.95, 0) },
      uApC: { value: new THREE.Vector3() },
      uApX: { value: new THREE.Vector3(1, 0, 0) },
      uApZ: { value: new THREE.Vector3(0, 0, 1) },
      uApH: { value: new THREE.Vector3(0.25, 0.17, 0.02) },
      uBars: { value: new THREE.Vector4(0, 1, 0, 1) },
      uBand: { value: new THREE.Vector4(0, 5, 1, 0) },
      uBandY: { value: new THREE.Vector3(0, 1, 0) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  m.userData['noOccluderDither'] = true;
  return m;
}

const cosDeg = (d: number): number => Math.cos(THREE.MathUtils.degToRad(d));

interface Sweep {
  spec: SweepSpec;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  schedule: SweepSchedule | null;
  /** Debug trigger: a pass forced to start here (sim s). */
  forced: number | null;
  /** Last update: progress, strength, pass start (null: none running). */
  u: number;
  level: number;
  start: number | null;
  peak: number | null;
  next: number | null;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

export class LightMotionSet {
  readonly root: THREE.Object3D;
  private readonly flickers: Array<FlickerEntry & { gen: Flicker; last: FlickerSample | null }> = [];
  private readonly sweeps: Sweep[] = [];
  private readonly unskip: Array<() => void> = [];
  private t = 0;
  private calm = false;
  /** The highest strength each sweep reached in its last pass and when (the train's light peak, for the probe). */
  private readonly peaks = new Map<string, { t: number; level: number; start: number }>();

  constructor(root: THREE.Object3D) {
    this.root = root;
  }

  addFlicker(e: FlickerEntry): void {
    this.flickers.push({ ...e, gen: new Flicker(e.kind, e.seed), last: null });
  }

  addSweep(spec: SweepSpec): THREE.Mesh {
    ensureCardAttributes(spec.geometry);
    const mat = sweepMaterial();
    const mesh = new THREE.Mesh(spec.geometry, mat);
    mesh.name = `sweep:${spec.id}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    mesh.userData['reflectCard'] = false;
    this.root.add(mesh);
    this.unskip.push(skipInReflections(mesh));
    const u = mat.uniforms;
    u['uMode']!.value = spec.mode === 'spot' ? 0 : spec.mode === 'aperture' ? 1 : 2;
    if (spec.spot) {
      (u['uCone']!.value as THREE.Vector3).set(cosDeg(spec.spot.cone[0]), cosDeg(spec.spot.cone[1]), spec.spot.spill);
      (u['uBars']!.value as THREE.Vector4).set(0, 1, 0, spec.spot.reach);
    }
    if (spec.aperture) {
      const a = spec.aperture;
      (u['uApC']!.value as THREE.Vector3).set(...a.center);
      (u['uApX']!.value as THREE.Vector3).set(...a.x);
      (u['uApZ']!.value as THREE.Vector3).set(...a.z);
      (u['uApH']!.value as THREE.Vector3).set(a.half[0], a.half[1], a.soft);
      const b = a.bars;
      (u['uBars']!.value as THREE.Vector4).set(b?.first ?? 0, b?.step ?? 1, b?.halfWidth ?? 0, 0);
      // uBand.z carries the reach, uBand.w the last bar index (0: no bars).
      (u['uBand']!.value as THREE.Vector4).set(0, 1, a.reach, b ? b.count - 1 : 0);
      (u['uCone']!.value as THREE.Vector3).set(cosDeg(spec.spot?.cone[0] ?? 80), cosDeg(spec.spot?.cone[1] ?? 60), 0);
    }
    if (spec.band) (u['uBandY']!.value as THREE.Vector3).set(spec.band.y[0], spec.band.y[1], 0);
    const schedule = spec.every ? new SweepSchedule(spec.every.seed, spec.every.min, spec.every.max, spec.every.dur) : null;
    this.sweeps.push({ spec, mesh, schedule, forced: null, u: 0, level: 0, start: null, peak: null, next: null });
    return mesh;
  }

  /** Per step (the region's update, on its visual clock). */
  update(t: number): void {
    this.t = t;
    const calm = calmNow();
    this.calm = calm;
    for (const f of this.flickers) {
      const s = f.gen.sample(t, calm);
      f.last = s;
      f.apply(s);
    }
    for (const w of this.sweeps) this.updateSweep(w, t, calm);
  }

  private pass(w: Sweep, t: number): { start: number; dur: number; peak: number } | null {
    const sp = w.spec;
    if (w.forced !== null) {
      const dur = sp.every?.dur ?? sp.train?.dur ?? 3;
      if (t >= w.forced && t < w.forced + dur) return { start: w.forced, dur, peak: w.forced + dur / 2 };
      if (t >= w.forced + dur || t < w.forced - 1) w.forced = null;
    }
    if (w.schedule) {
      const p = w.schedule.at(t);
      w.next = w.schedule.next(t);
      return p ? { start: p.start, dur: w.schedule.dur, peak: p.start + w.schedule.dur / 2 } : null;
    }
    if (sp.window) {
      const cue = lightMotionSync.window?.(sp.window.zone) ?? null;
      w.next = null;
      if (!cue || cue.dur <= 0) return null;
      const start = t - cue.elapsed;
      return { start, dur: cue.dur, peak: start + cue.dur / 2 };
    }
    if (sp.train) {
      const sw = lightMotionSync.train?.() ?? null;
      w.next = null;
      if (!sw) return null;
      const start = sw.peak - sp.train.dur / 2;
      if (t < start || t >= start + sp.train.dur) return null;
      return { start, dur: sp.train.dur, peak: sw.peak };
    }
    return null;
  }

  private updateSweep(w: Sweep, t: number, calm: boolean): void {
    const sp = w.spec;
    const p = this.pass(w, t);
    const u = p ? (t - p.start) / p.dur : 0;
    const level = p ? sweepEnvelope(u) : 0;
    w.u = u;
    w.level = level;
    w.start = p?.start ?? null;
    w.peak = p?.peak ?? null;
    if (p) {
      const pk = this.peaks.get(sp.id);
      if (!pk || pk.start !== p.start) this.peaks.set(sp.id, { t, level, start: p.start });
      else if (level > pk.level) {
        pk.level = level;
        pk.t = t;
      }
    }
    w.mesh.visible = level > 1e-4;
    if (!w.mesh.visible) return;
    const uu = calm ? 0.5 : u;
    const un = w.mesh.material.uniforms;
    (un['uColor']!.value as THREE.Color).setHex(sp.color).multiplyScalar(sp.gain * level);
    if (sp.path) {
      const pose = sp.path(uu);
      (un['uLamp']!.value as THREE.Vector3).set(...pose.lamp);
      (un['uDir']!.value as THREE.Vector3).set(...pose.dir).normalize();
    }
    if (sp.band) {
      const b = sp.band;
      (un['uBand']!.value as THREE.Vector4).set(b.from + (b.to - b.from) * uu, b.half, b.period, b.duty);
    }
  }

  /**
   * Debug (stills at the darkest phase): the time in [from, to] (1/120 s steps) where the region's flickers are darkest
   * together (least mean level; `id` picks one), and each one's own darkest time and level. Pure: reads the generators.
   */
  darkest(from: number, to: number, id?: string): { t: number; level: number; each: Array<{ id: string; t: number; level: number }> } {
    const list = id ? this.flickers.filter((f) => f.id === id) : this.flickers;
    const each = list.map((f) => ({ id: f.id, t: from, level: Infinity }));
    let best = { t: from, level: Infinity };
    const calm = calmNow();
    for (let t = from; t <= to; t += 1 / 120) {
      let sum = 0;
      list.forEach((f, i) => {
        const v = f.gen.sample(t, calm).lum;
        sum += v;
        const e = each[i] as { t: number; level: number };
        if (v < e.level) {
          e.level = v;
          e.t = t;
        }
      });
      const mean = list.length ? sum / list.length : 1;
      if (mean < best.level) best = { t, level: mean };
    }
    return { t: r3(best.t), level: r3(best.level), each: each.map((e) => ({ id: e.id, t: r3(e.t), level: r3(e.level) })) };
  }

  /**
   * P3-029: a sweep's pass now, as the last update left it: progress `u` and strength `level` (both the real pass, never held
   * by the calm look: stealth reads them), `drawnU` the progress its card is drawn at (0.5 while calm). Null for no such sweep.
   */
  sweepNow(id: string): { u: number; level: number; drawnU: number; start: number | null } | null {
    const w = this.sweeps.find((s) => s.spec.id === id);
    if (!w) return null;
    return { u: w.u, level: w.level, drawnU: this.calm ? 0.5 : w.u, start: w.start };
  }

  /** Debug (stills): starts a pass now (or at `at`); in play the train's pass only follows the audio train. */
  trigger(id: string, at?: number): boolean {
    const w = this.sweeps.find((s) => s.spec.id === id);
    if (!w) return false;
    w.forced = at ?? this.t;
    return true;
  }

  /** The probe (`region('lightMotion')`): flickers and sweeps now; with a camera, each one's screen box (0..1, y down). */
  probe(camera?: THREE.Camera): LightMotionProbe {
    const box = (center: V3, r: number): [number, number, number, number] | null => (camera ? screenBox(camera, center, r) : null);
    const objBox = (o?: THREE.Object3D): [number, number, number, number] | null => {
      if (!camera || !o) return null;
      const b = new THREE.Box3().setFromObject(o);
      if (b.isEmpty()) return null;
      return screenBoxOf(camera, b);
    };
    return {
      t: r3(this.t),
      calm: this.calm,
      flickers: this.flickers.map((f) => ({
        id: f.id,
        kind: f.kind,
        level: f.last ? r3(f.last.level) : null,
        color: f.last?.color ? (f.last.color.map(r3) as V3) : null,
        nextChange: f.gen.nextChange(this.t),
        screen: objBox(f.where),
      })),
      sweeps: this.sweeps.map((w) => {
        const pk = this.peaks.get(w.spec.id);
        return {
          id: w.spec.id,
          kind: w.spec.kind,
          mode: w.spec.mode,
          active: w.level > 1e-4,
          visible: w.mesh.visible,
          level: r3(w.level),
          u: r3(w.u),
          start: w.start === null ? null : r3(w.start),
          peak: w.peak === null ? null : r3(w.peak),
          next: w.next === null || !Number.isFinite(w.next) ? null : r3(w.next),
          lastPeak: pk ? { t: r3(pk.t), level: r3(pk.level), start: r3(pk.start) } : null,
          focus: w.spec.focus(this.calm ? 0.5 : w.u).map(r3) as V3,
          screen: box(w.spec.focus(this.calm ? 0.5 : w.u), w.spec.focusRadius),
        };
      }),
    };
  }

  /** Leaves the reflections' skip list; the cards are under the region root, so `disposeRegion` frees them. */
  dispose(): void {
    for (const u of this.unskip) u();
    this.unskip.length = 0;
  }
}

export interface LightMotionProbe {
  t: number;
  calm: boolean;
  flickers: Array<{ id: string; kind: FlickerKind; level: number | null; color: V3 | null; nextChange: number | null; screen: [number, number, number, number] | null }>;
  sweeps: Array<{
    id: string;
    kind: 'headlight' | 'train';
    mode: SweepSpec['mode'];
    active: boolean;
    visible: boolean;
    level: number;
    u: number;
    start: number | null;
    peak: number | null;
    next: number | null;
    lastPeak: { t: number; level: number; start: number } | null;
    focus: V3;
    screen: [number, number, number, number] | null;
  }>;
}

/** Screen box (x0, y0, x1, y1 in 0..1, y down) of a sphere's 8 box corners; null when it is all behind the camera. */
function screenBox(camera: THREE.Camera, c: V3, r: number): [number, number, number, number] | null {
  return screenBoxOf(camera, new THREE.Box3(new THREE.Vector3(c[0] - r, c[1] - r, c[2] - r), new THREE.Vector3(c[0] + r, c[1] + r, c[2] + r)));
}

/** Screen box of a world box's 8 corners (tight for a flat pane); null when it is all behind the camera. */
function screenBoxOf(camera: THREE.Camera, b: THREE.Box3): [number, number, number, number] | null {
  let x0 = 1;
  let y0 = 1;
  let x1 = 0;
  let y1 = 0;
  let any = false;
  const v = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
    if (v.z > 1) continue;
    any = true;
    const sx = (v.x + 1) / 2;
    const sy = (1 - v.y) / 2;
    x0 = Math.min(x0, sx);
    x1 = Math.max(x1, sx);
    y0 = Math.min(y0, sy);
    y1 = Math.max(y1, sy);
  }
  if (!any) return null;
  const cl = (n: number): number => r3(Math.max(0, Math.min(1, n)));
  return [cl(x0), cl(y0), cl(x1), cl(y1)];
}

const sets = new WeakMap<THREE.Object3D, LightMotionSet>();

/** A region's set, made on first use (its build calls this and returns it as `BuiltRegion.lightMotion`). */
export function lightMotionFor(root: THREE.Object3D): LightMotionSet {
  let s = sets.get(root);
  if (!s) {
    s = new LightMotionSet(root);
    sets.set(root, s);
  }
  return s;
}

/**
 * A sweep card from flat quads (world space): each quad is a corner and its two edges; the normal is edge a x edge b. The
 * shader lights per pixel, so two triangles a quad are enough. `fade` (meters, 0 none) fades the light out toward the
 * quad's edges at a = 0, a = 1, b = 0 and b = 1, so a card that ends in open surface never shows its edge.
 */
export function quadCard(quads: ReadonlyArray<{ o: V3; a: V3; b: V3; fade?: [number, number, number, number] }>): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const fade: number[] = [];
  const idx: number[] = [];
  const n = new THREE.Vector3();
  for (const q of quads) {
    const base = pos.length / 3;
    n.set(q.a[1] * q.b[2] - q.a[2] * q.b[1], q.a[2] * q.b[0] - q.a[0] * q.b[2], q.a[0] * q.b[1] - q.a[1] * q.b[0]).normalize();
    const la = Math.hypot(...q.a) || 1;
    const lb = Math.hypot(...q.b) || 1;
    const f = q.fade ?? [0, 0, 0, 0];
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      pos.push(q.o[0] + q.a[0] * i + q.b[0] * j, q.o[1] + q.a[1] * i + q.b[1] * j, q.o[2] + q.a[2] * i + q.b[2] * j);
      nrm.push(n.x, n.y, n.z);
      uv.push(i, j);
      fade.push(f[0] / la, f[1] / la, f[2] / lb, f[3] / lb);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('cardFade', new THREE.Float32BufferAttribute(fade, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** A card made elsewhere gets neutral uv and fade attributes (no fade): an absent attribute reads WebGL's (0, 0, 0, 1). */
export function ensureCardAttributes(g: THREE.BufferGeometry): void {
  const n = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.getAttribute('cardFade')) g.setAttribute('cardFade', new THREE.Float32BufferAttribute(new Float32Array(n * 4), 4));
}
