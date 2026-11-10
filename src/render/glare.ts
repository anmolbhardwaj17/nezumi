import * as THREE from 'three';
import { BlendFunction, Effect, Pass } from 'postprocessing';
import type { Vec3Tuple } from '../core/events';
import type { RegionBuildHook } from '../world/region';
import type { GlareMode, QualityPreset } from './quality';
import { frameRise } from './volumes';

/**
 * Glare on bright lamps and the low sun (P2B-032, the Chapter 1 slice of P2-083). Render only: no light, no gem, no probe,
 * no bake sees it.
 *
 * A region authors its glare sources as data (`BuiltRegion.glare`): a lamp (`point`, a world point, or local to an object
 * it rides on: the bike's headlight) or the sun (`sun`, a direction). Each has a colour, a strength and, for a lamp, the
 * axis it shines along (a pendant: down; a headlight: ahead), so a lamp seen from outside its beam glares less.
 *
 * Drawing (Medium and High; Low's lean post stack has no scene depth for it and gets none). Two steps a frame, both only while a source is on screen:
 * 1. Occlusion (`GlareVisPass`, run from the effect's `update`): one fragment per source in a tiny target (GLARE_MAX x 1).
 *    It reads 16 taps of the scene depth (the AO's depth texture, as the light shafts do) in a disc round the source's
 *    screen point and counts the taps where nothing stands closer than the source minus `clear` (the sun: the sky, cleared
 *    depth). The result eases into the target with blending (`tau`, 0.4 s with the no flashing setting), so a pole sliding
 *    across a lamp fades the glare instead of switching it, and nothing ever flickers.
 * 2. The glare (`GlareEffect`, main post pass after the shafts and lens drops, before the bloom reads anything and before
 *    the tone map): per source a tight core and a soft compact halo; High adds a thin horizontal streak and three faint
 *    lens ghosts mirrored through the screen centre (`full`); Medium (`soft`) draws the core and halo only, fainter, at most
 *    two sources. The sum per pixel is capped and a CPU frame budget (the light shafts' gamma aware estimate over a grid)
 *    keeps the frame's mean rise small (rubric 11: never a wash).
 */

export type GlareKind = 'point' | 'sun';

export interface GlareSource {
  id: string;
  kind: GlareKind;
  /** `point`: the lamp's bulb (world m, or local to the object it rides on). */
  at?: Vec3Tuple;
  /** `sun`: the direction from the scene toward the sun (normalised here). */
  toward?: Vec3Tuple;
  /** Linear sRGB hex. */
  color: number;
  /** Added display light at the core (before the tone map, divided by the exposure), 0..`GLARE_STRENGTH_MAX`. */
  strength: number;
  /** `point`: the axis the lamp shines along (world, or local to the object). Omitted: the same all round. */
  axis?: Vec3Tuple;
  /** `point` with an axis: cos of the angle off the axis where the glare is full, and where it has fallen to `side`. */
  spread?: readonly [number, number];
  /** `point` with an axis: the share seen from outside the beam (a pendant's bulb seen from the side). Default 0.3. */
  side?: number;
  /** `point`: nothing closer to the source than this (m) hides it (its own shade, bracket, moths). Default 0.5. */
  clear?: number;
  /** Apparent radius of the source (m) for the occlusion taps. Default 0.06. */
  size?: number;
  /** `point`: the distance (m) inside which it glares fully (further: `near / d`). Default `GLARE_SHAPE.near`. */
  near?: number;
  /** Halo radius over the preset's (sun: wider). Default 1. */
  spreadScale?: number;
  /** The glare follows this light's intensity over `lightBase` (time of day, a fading lamp). */
  light?: THREE.Light;
  lightBase?: number;
}

/** Sources drawn at once per mode. */
/** Slots in the occlusion texel (one RGBA channel each): the shader assumes exactly 4. */
export const GLARE_MAX = 4;
export const GLARE_SOURCES: Readonly<Record<GlareMode, number>> = Object.freeze({ off: 0, soft: 2, full: 3 });
export const GLARE_STRENGTH_MAX = 1.5;
/** The most a pixel gains (display units before the tone map, times 1 / exposure). */
export const GLARE_PIXEL_CAP = 0.45;
/**
 * The look: core, halo, streak and ghost shares of a source's gain; `R` the halo radius and `L` the streak half length as
 * fractions of the screen height; `near` the distance (m) inside which a lamp glares fully (further: `near / d`).
 * `soft` scales the gain on Medium.
 */
export const GLARE_SHAPE = { core: 0.55, halo: 0.3, streak: 0.07, ghost: 0.035, R: 0.15, L: 0.3, near: 3.2, soft: 0.7, coreK: 30 };
/** Lens ghosts (High): position along the line from the source through the screen centre (1 = the mirror point), radius (screen height), tint. */
export const GLARE_GHOSTS: ReadonlyArray<{ f: number; r: number; tint: Vec3Tuple }> = [
  { f: 0.55, r: 0.022, tint: [0.55, 0.75, 1.0] },
  { f: 1.15, r: 0.045, tint: [0.9, 0.7, 1.0] },
  { f: 1.6, r: 0.016, tint: [1.0, 0.85, 0.6] },
];
/** Frame budget: the estimated mean display rise of the glare alone (gamma aware, `frameRise`), over a `grid` of points. */
export const GLARE_FRAME = { grid: [16, 9] as const, budget: 0.014 };
/** Occlusion ease (s): normal, and with the no flashing setting; a camera jump over `jump` m snaps. */
export const GLARE_EASE = { tau: 0.07, calmTau: 0.4, levelTau: 0.25, calmLevelTau: 1.5, jump: 0.5 };

/** Problems with a glare source's data (empty when fine); the region contract test runs it on every region. */
export function validateGlare(s: GlareSource): string[] {
  const out: string[] = [];
  const finite = (a: readonly number[] | undefined): boolean => !!a && a.every((n) => Number.isFinite(n));
  if (!s.id) out.push('no id');
  if (s.kind === 'point') {
    if (!finite(s.at)) out.push('at');
  } else if (s.kind === 'sun') {
    if (!finite(s.toward) || Math.hypot(...(s.toward as Vec3Tuple)) < 1e-6) out.push('toward');
  } else out.push(`kind ${String(s.kind)}`);
  if (!(s.strength > 0 && s.strength <= GLARE_STRENGTH_MAX)) out.push(`strength ${s.strength} (0..${GLARE_STRENGTH_MAX})`);
  if (s.axis && (!finite(s.axis) || Math.hypot(...s.axis) < 1e-6)) out.push('axis');
  if (s.spread && !(s.spread[0] > s.spread[1] && s.spread[0] <= 1 && s.spread[1] >= -1)) out.push('spread (full cos over side cos)');
  if (s.side !== undefined && !(s.side >= 0 && s.side <= 1)) out.push('side');
  if (s.clear !== undefined && !(s.clear >= 0 && s.clear < 5)) out.push('clear');
  if (s.size !== undefined && !(s.size > 0 && s.size < 1)) out.push('size');
  return out;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much of a lamp's glare reaches a camera at `cosOff` (cos of the angle between its axis and the way to the camera). */
export function glareAngular(cosOff: number, spread: readonly [number, number] = [0.6, 0.0], side = 0.3): number {
  return side + (1 - side) * smooth(spread[1], spread[0], cosOff);
}

/** Distance factor of a lamp: full inside `near`, then `(near / d)^0.6` (a far lamp is a fainter glare, but still one). */
export function glareDistance(d: number, near = GLARE_SHAPE.near): number {
  return d <= near ? 1 : Math.pow(near / d, 0.6);
}

/** The glare's shape at an offset (dx aspect corrected, dy; both in screen heights) from a source, CPU mirror of the shader. */
export function glareShapeAt(dx: number, dy: number, R: number, L: number, full: boolean): number {
  const r = Math.hypot(dx, dy) / R;
  const halo = r < 1 ? Math.pow(1 - r, 3) : 0;
  const core = Math.exp(-r * r * GLARE_SHAPE.coreK);
  let v = GLARE_SHAPE.core * core + GLARE_SHAPE.halo * halo;
  if (full) v += GLARE_SHAPE.streak * (1 - smooth(0, L, Math.abs(dx))) * Math.exp(-Math.abs(dy) / 0.004);
  return v;
}

/** The display rise of tight cores (each `area` of the screen at a `peak` add, times `k`) on a dark frame. */
export function coreRise(cores: ReadonlyArray<{ area: number; peak: number }>, k = 1, base = 0.003): number {
  const b = Math.pow(base, 1 / 2.2);
  let sum = 0;
  for (const c of cores) sum += c.area * (Math.pow(base + Math.min(GLARE_PIXEL_CAP, c.peak * k), 1 / 2.2) - b);
  return sum;
}

/**
 * Stable slots: sources keep the slot they had last frame (their eased occlusion stays theirs); new ones take free slots
 * and snap. `prev` holds last frame's key per slot (null free); returns this frame's keys per slot and which slots snap.
 */
export function assignSlots<K>(prev: ReadonlyArray<K | null>, chosen: readonly K[], max: number): { slots: Array<K | null>; snap: boolean[] } {
  const slots: Array<K | null> = Array.from({ length: max }, (_, i) => (i < prev.length && chosen.includes(prev[i] as K) ? (prev[i] as K) : null));
  const snap = Array.from({ length: max }, () => false);
  for (const k of chosen) {
    if (slots.includes(k)) continue;
    const free = slots.indexOf(null);
    if (free < 0) break;
    slots[free] = k;
    snap[free] = true;
  }
  return { slots, snap };
}

// ---- GPU ---------------------------------------------------------------------------------------------------------------

const VIS_FRAG = /* glsl */ `
  #define GLR_MAX ${GLARE_MAX}
  uniform highp sampler2D tDepth;
  uniform sampler2D tPrev;
  uniform mat4 projInv;
  uniform vec4 vPos[GLR_MAX];
  uniform vec4 vRef[GLR_MAX];
  uniform float aspect;
  // 16 taps: the centre, a ring of 6 and a ring of 9 (unit disc).
  const vec2 TAPS[16] = vec2[16](
    vec2(0.0, 0.0),
    vec2(0.45, 0.0), vec2(0.225, 0.39), vec2(-0.225, 0.39), vec2(-0.45, 0.0), vec2(-0.225, -0.39), vec2(0.225, -0.39),
    vec2(0.9, 0.0), vec2(0.689, 0.578), vec2(0.156, 0.886), vec2(-0.45, 0.779), vec2(-0.846, 0.308), vec2(-0.846, -0.308),
    vec2(-0.45, -0.779), vec2(0.156, -0.886), vec2(0.689, -0.578)
  );
  float glSeen(vec4 p, vec4 r) {
    if (p.z <= 0.0) return 0.0;
    float seen = 0.0;
    for (int k = 0; k < 16; k++) {
      vec2 uv = p.xy + TAPS[k] * p.z * vec2(1.0 / aspect, 1.0);
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { seen += 1.0; continue; }
      float dz = texture2D(tDepth, uv).r;
      if (r.z > 0.5) { seen += dz >= 0.99999 ? 1.0 : 0.0; continue; }
      if (dz >= 0.99999) { seen += 1.0; continue; }
      vec4 vp = projInv * vec4(uv * 2.0 - 1.0, dz * 2.0 - 1.0, 1.0);
      vp /= vp.w;
      seen += length(vp.xyz) > r.x - r.y ? 1.0 : 0.0;
    }
    return seen / 16.0;
  }
  void main() {
    // One fragment: every slot in one texel (R, G, B, A), each eased from last frame's value by its own share (1 snaps).
    vec4 prev = texture2D(tPrev, vec2(0.5));
    vec4 now = vec4(glSeen(vPos[0], vRef[0]), glSeen(vPos[1], vRef[1]), glSeen(vPos[2], vRef[2]), glSeen(vPos[3], vRef[3]));
    vec4 k = vec4(vRef[0].w, vRef[1].w, vRef[2].w, vRef[3].w);
    gl_FragColor = mix(prev, now, k);
  }
`;

const VIS_VERT = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * The occlusion step: one fragment into a 1 x 1 RGBA target (a slot a channel), eased in the shader from the other of two
 * such targets (ping pong), so the composite reads every slot's occlusion with one texture fetch.
 */
export class GlareVisPass extends Pass {
  private readonly targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private flip = 0;
  readonly material: THREE.ShaderMaterial;
  readonly vPos: THREE.Vector4[];
  readonly vRef: THREE.Vector4[];

  constructor(depth: THREE.Texture | null) {
    super('GlareVisPass');
    const make = (name: string): THREE.WebGLRenderTarget => {
      const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
      t.texture.name = name;
      return t;
    };
    this.targets = [make('Glare.VisibilityA'), make('Glare.VisibilityB')];
    this.vPos = Array.from({ length: GLARE_MAX }, () => new THREE.Vector4());
    this.vRef = Array.from({ length: GLARE_MAX }, () => new THREE.Vector4());
    this.material = new THREE.ShaderMaterial({
      name: 'GlareVisibility',
      uniforms: {
        tDepth: { value: depth },
        tPrev: { value: this.targets[1].texture },
        projInv: { value: new THREE.Matrix4() },
        vPos: { value: this.vPos },
        vRef: { value: this.vRef },
        aspect: { value: 1 },
      },
      vertexShader: VIS_VERT,
      fragmentShader: VIS_FRAG,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    this.fullscreenMaterial = this.material;
    this.needsSwap = false;
  }

  /** P4-092: both targets are on the GPU and the program compiled (`warm`). */
  private warmed = false;

  /**
   * P4-092: draws the pass once into each target with every slot's ease weight at 0 (so it writes back what was there: the
   * eased state is untouched), as the first source on screen would. Called from `RenderSystem.warm` at every region load,
   * so the two 1 x 1 targets and the program exist from the first load on, not from whenever a lamp first comes into view
   * (the flashback_travel flake: the den's `textures` count was 75 or 77 by when a lamp first showed on screen).
   */
  warm(renderer: THREE.WebGLRenderer): void {
    if (this.warmed) return;
    this.warmed = true;
    const keep = this.vRef.map((v) => v.w);
    const target = renderer.getRenderTarget();
    try {
      for (const v of this.vRef) v.w = 0;
      this.render(renderer);
      this.render(renderer);
    } finally {
      this.vRef.forEach((v, i) => (v.w = keep[i] ?? 0));
      renderer.setRenderTarget(target);
    }
  }

  /** The target written last (what the composite reads). */
  get current(): THREE.WebGLRenderTarget {
    return this.flip === 0 ? this.targets[0] : this.targets[1];
  }

  override render(renderer: THREE.WebGLRenderer): void {
    const prev = this.current;
    this.flip ^= 1;
    this.material.uniforms['tPrev']!.value = prev.texture;
    renderer.setRenderTarget(this.current);
    renderer.render(this.scene, this.camera);
  }

  override dispose(): void {
    this.targets[0].dispose();
    this.targets[1].dispose();
    this.material.dispose();
  }
}

const EFFECT_GLSL = /* glsl */ `
  #define GLR_MAX ${GLARE_MAX}
  uniform sampler2D tVis;
  uniform int gCount;
  uniform vec4 gRect;
  uniform vec4 gPos[GLR_MAX];
  uniform vec4 gCol[GLR_MAX];
  #ifdef GLARE_FULL
    uniform vec4 gGhost[GLR_MAX];
  #endif
  uniform float gCap;
  bool glIn(vec2 uv, vec4 r) {
    return uv.x >= r.x && uv.y >= r.y && uv.x <= r.z && uv.y <= r.w;
  }
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    outputColor = inputColor;
    if (gCount <= 0) return;
    // Outside every source's box (and its ghosts'): one test a pixel, the frame's most pixels.
    if (!glIn(uv, gRect)) return;
    // Every slot's eased occlusion in one texel; the 8 bit ease stalls a couple of levels off 0 and 1: map 0.02..0.98 to 0..1.
    vec4 visAll = clamp((texture2D(tVis, vec2(0.5)) - 0.02) / 0.96, 0.0, 1.0);
    vec3 acc = vec3(0.0);
    for (int i = 0; i < GLR_MAX; i++) {
      if (i >= gCount) break;
      vec4 p = gPos[i];
      vec2 d = (uv - p.xy) * vec2(aspect, 1.0);
      vec2 ad = abs(d);
      bool near = ad.x < p.z && ad.y < p.z;
      #ifdef GLARE_FULL
        bool streak = ad.y < 0.03 && ad.x < p.w;
        bool ghost = glIn(uv, gGhost[i]);
        if (!near && !streak && !ghost) continue;
      #else
        if (!near) continue;
      #endif
      float vis = visAll[i];
      if (vis < 0.003) continue;
      vec3 c = gCol[i].rgb * vis;
      float g = 0.0;
      if (near) {
        float r = length(d) / p.z;
        if (r < 1.0) {
          float h = 1.0 - r;
          g = ${GLARE_SHAPE.core.toFixed(4)} * exp(-r * r * ${GLARE_SHAPE.coreK.toFixed(2)}) + ${GLARE_SHAPE.halo.toFixed(4)} * h * h * h;
        }
      }
      #ifdef GLARE_FULL
        if (streak) g += ${GLARE_SHAPE.streak.toFixed(4)} * (1.0 - smoothstep(0.0, p.w, ad.x)) * exp(-ad.y / 0.004);
      #endif
      acc += c * g;
      #ifdef GLARE_FULL
        if (ghost) {
          // Lens ghosts: faint soft discs along the line from the source through the screen centre.
          vec2 axisv = p.xy - 0.5;
          ${GLARE_GHOSTS.map(
            (g) => `{
            vec2 q = (uv - (0.5 - axisv * ${g.f.toFixed(3)})) * vec2(aspect, 1.0);
            float rr = length(q) / ${g.r.toFixed(4)};
            if (rr < 1.0) acc += c * vec3(${g.tint.map((t) => t.toFixed(3)).join(', ')}) * ${GLARE_SHAPE.ghost.toFixed(4)} * (1.0 - smoothstep(0.55, 1.0, rr)) * (0.55 + 0.45 * smoothstep(0.2, 0.9, rr));
          }`,
          ).join('\n          ')}
        }
      #endif
    }
    outputColor = vec4(inputColor.rgb + min(acc, vec3(gCap)), inputColor.a);
  }
`;

/** The glare's composite in the main post pass, plus its occlusion step (`update`). `gCount` 0 is a pass through. */
export class GlareEffect extends Effect {
  readonly mode: GlareMode;
  readonly vis: GlareVisPass;
  readonly gPos: THREE.Vector4[];
  readonly gCol: THREE.Vector4[];
  /** Per slot: the uv box of its three ghosts (High). */
  readonly gGhost: THREE.Vector4[];
  /** The renderer of the last frame (debug read back of the occlusion). */
  private lastRenderer: THREE.WebGLRenderer | null = null;

  constructor(mode: GlareMode, depth: THREE.Texture | null) {
    const gPos = Array.from({ length: GLARE_MAX }, () => new THREE.Vector4());
    const gCol = Array.from({ length: GLARE_MAX }, () => new THREE.Vector4());
    const gGhost = Array.from({ length: GLARE_MAX }, () => new THREE.Vector4());
    const vis = new GlareVisPass(depth);
    super('GlareEffect', EFFECT_GLSL, {
      blendFunction: BlendFunction.NORMAL,
      defines: new Map(mode === 'full' ? [['GLARE_FULL', '1']] : []),
      uniforms: new Map<string, THREE.Uniform>([
        ['tVis', new THREE.Uniform(vis.current.texture)],
        ['gCount', new THREE.Uniform(0)],
        ['gRect', new THREE.Uniform(new THREE.Vector4())],
        ['gPos', new THREE.Uniform(gPos)],
        ['gCol', new THREE.Uniform(gCol)],
        ...(mode === 'full' ? ([['gGhost', new THREE.Uniform(gGhost)]] as Array<[string, THREE.Uniform]>) : []),
        ['gCap', new THREE.Uniform(GLARE_PIXEL_CAP)],
      ]),
    });
    this.mode = mode;
    this.vis = vis;
    this.gPos = gPos;
    this.gCol = gCol;
    this.gGhost = gGhost;
  }

  setDepth(depth: THREE.Texture | null): void {
    this.vis.material.uniforms['tDepth']!.value = depth;
  }

  set(name: string, value: unknown): void {
    const u = this.uniforms.get(name);
    if (u) u.value = value;
  }

  get count(): number {
    return this.uniforms.get('gCount')?.value as number;
  }

  override update(renderer: THREE.WebGLRenderer): void {
    this.lastRenderer = renderer;
    if (this.count > 0) {
      this.vis.render(renderer);
      this.set('tVis', this.vis.current.texture);
    }
  }

  /** Debug: the eased occlusion per slot (0 hidden .. 1 clear), read back from the GPU (a sync: debug only). */
  readVisibility(): number[] {
    const r = this.lastRenderer;
    if (!r) return [];
    const buf = new Uint8Array(4);
    r.readRenderTargetPixels(this.vis.current, 0, 0, 1, 1, buf);
    return Array.from({ length: GLARE_MAX }, (_, i) => Math.round(Math.min(1, Math.max(0, ((buf[i] as number) / 255 - 0.02) / 0.96)) * 1000) / 1000);
  }

  /** pmndrs `Effect.dispose` disposes every texture held in its uniforms: the visibility target is the pass's to free. */
  override dispose(): void {
    this.set('tVis', null);
    this.vis.material.uniforms['tDepth']!.value = null;
    this.vis.dispose();
    super.dispose();
  }
}

// ---- Sources and the per frame update ----------------------------------------------------------------------------------

interface LiveSource {
  spec: GlareSource;
  attach: THREE.Object3D | null;
  levelFn: (() => number) | null;
  level: number;
  started: boolean;
  color: THREE.Color;
}

const liveSets = new Map<THREE.Object3D, LiveSource[]>();
const dynamic = new Set<LiveSource>();

function live(spec: GlareSource, attach: THREE.Object3D | null = null, levelFn: (() => number) | null = null): LiveSource {
  return { spec, attach, levelFn, level: 0, started: false, color: new THREE.Color(spec.color) };
}

/** A glare source riding on a moving object (the bike's headlight): `spec` local to it, `level` 0..1 each frame. */
export function attachGlare(object: THREE.Object3D, spec: GlareSource, level: () => number): () => void {
  const s = live(spec, object, level);
  dynamic.add(s);
  return () => {
    dynamic.delete(s);
  };
}

/** The build hook: a region's glare sources, live while its root is in the scene, gone with it. No GPU object. */
export function createGlareHook(): RegionBuildHook {
  return (job) => {
    const b = job.built;
    const specs = b.glare ?? [];
    if (specs.length === 0) return;
    liveSets.set(b.root, specs.map((s) => live(s)));
    const prevDispose = b.dispose.bind(b);
    b.dispose = () => {
      liveSets.delete(b.root);
      prevDispose();
    };
  };
}

function inScene(o: THREE.Object3D, scene: THREE.Scene): boolean {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (!p.visible) return false;
    if (p === scene) return true;
    p = p.parent;
  }
  return false;
}

export interface GlareFrame {
  dt: number;
  quality: QualityPreset;
  exposure: number;
  fogDensity: number;
  /** The no flashing setting or reduced motion: slower eases. */
  calm: boolean;
  /** Debug pin: false holds it off (the A/B), null lets the preset decide. */
  pin: boolean | null;
}

export interface GlareDrawn {
  id: string;
  slot: number;
  /** Gain before the occlusion (display units, after the frame budget). */
  gain: number;
  u: number;
  v: number;
  dist: number;
}

/** What the last frame drew (debug `region('glare')`). */
export const glareFrameInfo = { on: false, mode: 'off' as GlareMode, candidates: 0, active: 0, drawn: [] as GlareDrawn[], estimate: 0, scale: 1, calm: false };
/** Debug tuning (`region('glare', {tune})`): a factor on every source's strength. */
export const glareTune = { strength: 1 };

const state = { slots: [] as Array<LiveSource | null>, cam: new THREE.Vector3(1e9, 1e9, 1e9) };
const _vp = new THREE.Matrix4();
const _cam = new THREE.Vector3();
const _p = new THREE.Vector3();
const _ax = new THREE.Vector3();
const _to = new THREE.Vector3();
const _m3 = new THREE.Matrix3();
const gridAdds = new Float32Array(GLARE_FRAME.grid[0] * GLARE_FRAME.grid[1]);

function stepLevel(s: LiveSource, k: number): void {
  let target = 1;
  const sp = s.spec;
  if (sp.light && sp.lightBase && sp.lightBase > 0) target = Math.min(1, Math.max(0, sp.light.intensity / sp.lightBase));
  if (s.levelFn) target *= Math.min(1, Math.max(0, s.levelFn()));
  if (!s.started) {
    s.level = target;
    s.started = true;
  } else s.level += (target - s.level) * k;
}

/** Per frame (RenderSystem): levels, the brightest sources on screen into the effect and its occlusion step. */
export function updateGlare(scene: THREE.Scene, camera: THREE.PerspectiveCamera, effect: GlareEffect | null, f: GlareFrame): void {
  const mode: GlareMode = effect ? effect.mode : 'off';
  const on = effect !== null && f.pin !== false;
  const kLevel = 1 - Math.exp(-Math.max(0, f.dt) / (f.calm ? GLARE_EASE.calmLevelTau : GLARE_EASE.levelTau));
  const cand: LiveSource[] = [];
  for (const [root, list] of liveSets) {
    if (!inScene(root, scene)) continue;
    for (const s of list) {
      stepLevel(s, kLevel);
      cand.push(s);
    }
  }
  for (const s of dynamic) {
    if (!s.attach || !inScene(s.attach, scene)) {
      s.level = 0;
      continue;
    }
    stepLevel(s, kLevel);
    cand.push(s);
  }
  glareFrameInfo.on = on;
  glareFrameInfo.mode = mode;
  glareFrameInfo.calm = f.calm;
  glareFrameInfo.candidates = cand.length;
  glareFrameInfo.active = 0;
  glareFrameInfo.drawn = [];
  if (!effect) return;
  if (!on) {
    effect.set('gCount', 0);
    state.slots = [];
    return;
  }
  camera.updateMatrixWorld();
  camera.getWorldPosition(_cam);
  _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const full = mode === 'full';
  const ex = 1 / Math.max(0.05, f.exposure);
  const R0 = GLARE_SHAPE.R * (full ? 1 : 0.8);
  const shown: Array<{ s: LiveSource; gain: number; u: number; v: number; dist: number; R: number; tap: number }> = [];
  for (const s of cand) {
    if (s.level < 0.003) continue;
    const sp = s.spec;
    let dist: number;
    let cw: number;
    let gain = Math.min(GLARE_STRENGTH_MAX, sp.strength * glareTune.strength) * s.level * (full ? 1 : GLARE_SHAPE.soft);
    const e = _vp.elements;
    let cx: number;
    let cy: number;
    if (sp.kind === 'sun') {
      const t = sp.toward as Vec3Tuple;
      _to.set(t[0], t[1], t[2]).normalize();
      cx = e[0]! * _to.x + e[4]! * _to.y + e[8]! * _to.z;
      cy = e[1]! * _to.x + e[5]! * _to.y + e[9]! * _to.z;
      cw = e[3]! * _to.x + e[7]! * _to.y + e[11]! * _to.z;
      dist = 1e4;
    } else {
      const a = sp.at as Vec3Tuple;
      _p.set(a[0], a[1], a[2]);
      if (s.attach) {
        s.attach.updateWorldMatrix(true, false);
        _p.applyMatrix4(s.attach.matrixWorld);
      }
      dist = _p.distanceTo(_cam);
      if (dist < 0.05) continue;
      cx = e[0]! * _p.x + e[4]! * _p.y + e[8]! * _p.z + e[12]!;
      cy = e[1]! * _p.x + e[5]! * _p.y + e[9]! * _p.z + e[13]!;
      cw = e[3]! * _p.x + e[7]! * _p.y + e[11]! * _p.z + e[15]!;
      // Fog dims a far lamp's glare at half the rate it dims the lamp (a lamp in fog still glares, a wider haze).
      gain *= glareDistance(dist, sp.near ?? GLARE_SHAPE.near) * Math.exp(-0.5 * f.fogDensity * f.fogDensity * dist * dist);
      if (sp.axis) {
        _ax.set(sp.axis[0], sp.axis[1], sp.axis[2]);
        if (s.attach) _ax.applyMatrix3(_m3.setFromMatrix4(s.attach.matrixWorld));
        _ax.normalize();
        _to.copy(_cam).sub(_p).normalize();
        gain *= glareAngular(_ax.dot(_to), sp.spread, sp.side ?? 0.3);
      }
    }
    if (cw <= 0.02) continue;
    const u = (cx / cw) * 0.5 + 0.5;
    const v = (cy / cw) * 0.5 + 0.5;
    const R = R0 * (sp.spreadScale ?? 1);
    // Off screen by more than the halo: nothing to draw. Near the edge the glare fades (a lamp half out of frame).
    const aspect = camera.aspect;
    const outX = Math.max(0, -u, u - 1) * aspect;
    const outY = Math.max(0, -v, v - 1);
    const out = Math.hypot(outX, outY);
    if (out >= R) continue;
    gain *= 1 - smooth(0, R, out);
    if (gain < 0.002) continue;
    // Occlusion taps: the source's apparent radius on screen (screen heights), at least 3 px of a 720 px screen, at most 2.5 percent.
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const tap = sp.kind === 'sun' ? 0.02 : Math.min(0.025, Math.max(0.004, (sp.size ?? 0.06) / (Math.max(0.05, dist) * 2 * tanHalf)));
    shown.push({ s, gain, u, v, dist, R, tap });
  }
  shown.sort((a, b) => b.gain - a.gain);
  const n = Math.min(GLARE_SOURCES[mode], GLARE_MAX, shown.length);
  const chosen = shown.slice(0, n);
  // The frame budget: the glare's added light over a grid of screen points (occlusion unknown on the CPU: errs high).
  const [gx, gy] = GLARE_FRAME.grid;
  gridAdds.fill(0);
  for (const c of chosen) {
    const lum = 0.2126 * c.s.color.r + 0.7152 * c.s.color.g + 0.0722 * c.s.color.b;
    for (let j = 0; j < gy; j++) {
      for (let i = 0; i < gx; i++) {
        const dx = ((i + 0.5) / gx - c.u) * camera.aspect;
        const dy = (j + 0.5) / gy - c.v;
        gridAdds[j * gx + i] = Math.min(GLARE_PIXEL_CAP, (gridAdds[j * gx + i] as number) + c.gain * lum * glareShapeAt(dx, dy, c.R, GLARE_SHAPE.L, full));
      }
    }
  }
  // A grid of 144 points misses the tight core: add its rise as its area (the gaussian's integral over its peak) times the
  // display rise of its peak on a dark frame.
  const cores = chosen.map((c) => ({ area: (Math.PI * c.R * c.R) / GLARE_SHAPE.coreK / camera.aspect, peak: c.gain * (0.2126 * c.s.color.r + 0.7152 * c.s.color.g + 0.0722 * c.s.color.b) * GLARE_SHAPE.core }));
  const estimateAt = (k: number): number => frameRise(gridAdds, k) + coreRise(cores, k);
  let scale = 1;
  if (estimateAt(1) > GLARE_FRAME.budget) {
    let lo = 0;
    let hi = 1;
    for (let it = 0; it < 14; it++) {
      const mid = (lo + hi) / 2;
      if (estimateAt(mid) > GLARE_FRAME.budget) hi = mid;
      else lo = mid;
    }
    scale = lo;
  }
  glareFrameInfo.estimate = Math.round(estimateAt(scale) * 10000) / 10000;
  glareFrameInfo.scale = Math.round(scale * 1000) / 1000;
  // Slots: a source keeps its slot (its eased occlusion); new ones snap; a camera jump snaps all.
  const jumped = _cam.distanceTo(state.cam) > GLARE_EASE.jump;
  state.cam.copy(_cam);
  const { slots, snap } = assignSlots(state.slots, chosen.map((c) => c.s), GLARE_MAX);
  state.slots = slots;
  const kVis = 1 - Math.exp(-Math.max(0, f.dt) / (f.calm ? GLARE_EASE.calmTau : GLARE_EASE.tau));
  const vis = effect.vis;
  vis.material.uniforms['aspect']!.value = camera.aspect;
  (vis.material.uniforms['projInv']!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
  // The effect draws slots 0..count-1: pack the chosen sources' slots in order of slot index.
  let drawn = 0;
  for (let slot = 0; slot < GLARE_MAX; slot++) {
    const s = slots[slot];
    const c = s ? chosen.find((x) => x.s === s) : undefined;
    if (!c) {
      vis.vPos[slot]!.set(0, 0, 0, 0);
      vis.vRef[slot]!.set(0, 0, 0, 1);
      continue;
    }
    const sp = c.s.spec;
    vis.vPos[slot]!.set(c.u, c.v, c.tap, 0);
    vis.vRef[slot]!.set(c.dist, sp.clear ?? 0.5, sp.kind === 'sun' ? 1 : 0, snap[slot] || jumped ? 1 : kVis);
    drawn = slot + 1;
  }
  // Per slot: position, colour, and the uv boxes of its halo and ghosts; the union of all of them (the rest of the frame
  // skips the loop).
  const aspect = Math.max(0.1, camera.aspect);
  const rect = effect.uniforms.get('gRect')!.value as THREE.Vector4;
  rect.set(Infinity, Infinity, -Infinity, -Infinity);
  const grow = (r: THREE.Vector4, cu: number, cv: number, hu: number, hv: number): void => {
    r.set(Math.min(r.x, cu - hu), Math.min(r.y, cv - hv), Math.max(r.z, cu + hu), Math.max(r.w, cv + hv));
  };
  const box = new THREE.Vector4();
  const union = (r: THREE.Vector4): void => {
    if (r.x <= r.z) rect.set(Math.min(rect.x, r.x), Math.min(rect.y, r.y), Math.max(rect.z, r.z), Math.max(rect.w, r.w));
  };
  for (let slot = 0; slot < GLARE_MAX; slot++) {
    const s = slots[slot];
    const c = s ? chosen.find((x) => x.s === s) : undefined;
    const gb = effect.gGhost[slot]!;
    // An empty box (min over max) contains no pixel.
    gb.set(2, 2, -2, -2);
    if (!c) {
      effect.gPos[slot]!.set(-10, -10, 0, 0);
      effect.gCol[slot]!.set(0, 0, 0, 0);
      continue;
    }
    const g = c.gain * scale * ex;
    const L = GLARE_SHAPE.L * (c.s.spec.spreadScale ?? 1);
    effect.gPos[slot]!.set(c.u, c.v, c.R, L);
    effect.gCol[slot]!.set(c.s.color.r * g, c.s.color.g * g, c.s.color.b * g, 0);
    // The halo's box, and High's streak (a thin band 0.03 screen heights either side).
    box.set(Infinity, Infinity, -Infinity, -Infinity);
    grow(box, c.u, c.v, c.R / aspect, c.R);
    if (full) grow(box, c.u, c.v, L / aspect, 0.03);
    union(box);
    if (full) {
      gb.set(Infinity, Infinity, -Infinity, -Infinity);
      for (const gh of GLARE_GHOSTS) grow(gb, 0.5 - (c.u - 0.5) * gh.f, 0.5 - (c.v - 0.5) * gh.f, gh.r / aspect, gh.r);
      union(gb);
    }
    glareFrameInfo.drawn.push({ id: c.s.spec.id, slot, gain: Math.round(c.gain * scale * 1000) / 1000, u: Math.round(c.u * 1000) / 1000, v: Math.round(c.v * 1000) / 1000, dist: Math.round(Math.min(c.dist, 9999) * 100) / 100 });
  }
  if (!(rect.x <= rect.z)) rect.set(2, 2, -2, -2);
  glareFrameInfo.active = chosen.length;
  effect.set('gCap', GLARE_PIXEL_CAP * ex);
  effect.set('gCount', drawn);
}

/** Debug: every live source in the scene with its level. */
export function glareSources(scene: THREE.Scene): Array<{ id: string; kind: GlareKind; level: number; attached: boolean }> {
  const out: Array<{ id: string; kind: GlareKind; level: number; attached: boolean }> = [];
  for (const [root, list] of liveSets) {
    if (!inScene(root, scene)) continue;
    for (const s of list) out.push({ id: s.spec.id, kind: s.spec.kind, level: Math.round(s.level * 1000) / 1000, attached: false });
  }
  for (const s of dynamic) {
    if (!s.attach || !inScene(s.attach, scene)) continue;
    out.push({ id: s.spec.id, kind: s.spec.kind, level: Math.round(s.level * 1000) / 1000, attached: true });
  }
  return out;
}
