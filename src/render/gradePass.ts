/**
 * P2B-010 colour grade at runtime: the post effect that reads two 3D LUTs (from and to of a cross-fade) after the ACES tone
 * map, the LUT textures (built from `grade.ts`, cached per key), the cross-fade clock and the region build hook that builds
 * and uploads a region's LUT in the background (never in a swap frame). Every preset has a LUT since P7-182 (Low's lean post stack too).
 */
import * as THREE from 'three';
import { BlendFunction, Effect } from 'postprocessing';
import type { RegionBuildHook } from '../world/region';
import type { RegionVariant } from './look';
import {
  buildLut,
  GradeFader,
  liftGrade,
  liftKey,
  LUT_SIZE,
  mergeGrade,
  mixLut,
  NEUTRAL_GRADE,
  NEUTRAL_KEY,
  resolveGrade,
  SNAPSHOT_KEY,
  type Grade,
  type GradeLift,
} from './grade';

const N = LUT_SIZE;
const f = (v: number): string => v.toFixed(8);

/**
 * The grade effect: encodes the tone mapped linear colour to sRGB, looks it up in LUT a (and b while a fade runs), and
 * decodes, so everything after it in the pass (sepia, vignette, grain) sees linear colour as before. Not pmndrs
 * `LUT3DEffect` itself: that holds one LUT, a cross-fade needs two; the fetch is the same (texel centred, trilinear).
 */
export class GradeEffect extends Effect {
  constructor(identity: THREE.Data3DTexture) {
    super(
      'GradeEffect',
      /* glsl */ `
      uniform highp sampler3D lutA;
      uniform highp sampler3D lutB;
      uniform float lutMix;
      vec3 gradeEncode(vec3 c) {
        return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
      }
      vec3 gradeDecode(vec3 c) {
        return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045))));
      }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 p = gradeEncode(clamp(inputColor.rgb, 0.0, 1.0)) * ${f((N - 1) / N)} + ${f(0.5 / N)};
        vec3 g = texture(lutA, p).rgb;
        if (lutMix > 0.0) g = mix(g, texture(lutB, p).rgb, lutMix);
        outputColor = vec4(gradeDecode(g), inputColor.a);
      }`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ['lutA', new THREE.Uniform(identity)],
          ['lutB', new THREE.Uniform(identity)],
          ['lutMix', new THREE.Uniform(0)],
        ]),
      },
    );
  }

  bind(a: THREE.Data3DTexture, b: THREE.Data3DTexture, mix: number): void {
    const ua = this.uniforms.get('lutA');
    const ub = this.uniforms.get('lutB');
    const um = this.uniforms.get('lutMix');
    if (ua) ua.value = a;
    if (ub) ub.value = b;
    if (um) um.value = mix;
  }

  /** Debug A/B (`region('grade', {on})`): SKIP takes the effect out of the pass (one recompile), as if it were not built. */
  setOn(on: boolean): void {
    this.blendMode.blendFunction = on ? BlendFunction.NORMAL : BlendFunction.SKIP;
  }

  get on(): boolean {
    return this.blendMode.blendFunction !== BlendFunction.SKIP;
  }
}

function makeTexture(data: Uint8Array<ArrayBuffer>, name: string): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.unpackAlignment = 1;
  t.colorSpace = THREE.NoColorSpace;
  t.name = `Grade.${name}`;
  t.needsUpdate = true;
  return t;
}

interface LutEntry {
  data: Uint8Array<ArrayBuffer>;
  tex: THREE.Data3DTexture;
  grade: Grade;
  used: number;
}

/** At most this many cached grade LUTs (128 KB each), plus identity and the snapshot: under the 1 MB cap. */
const CACHE_MAX = 4;

/**
 * Owns the LUTs and the cross-fade; outlives a post stack (a quality switch rebuilds the stack, the grade carries on).
 * `target(region, variant, fade)` picks the grade; `update(dt)` advances the fade on the sim clock (a held sim holds the
 * fade, so shots are repeatable) and binds the effect.
 */
export class GradeRuntime {
  readonly fader = new GradeFader();
  private readonly cache = new Map<string, LutEntry>();
  private readonly identity: LutEntry;
  /**
   * P3-040: the snapshot LUT exists from the start and is uploaded with the first region's LUT (`prepare`), not made the
   * first time a fade is cut short: that moment depends on frame timing (a connector hand over under load), so a lazy one
   * moved the GPU texture count in the middle of a leak check. 128 KB, written over in place by every cut.
   */
  private readonly snapshot: LutEntry;
  private snapshotUploaded = false;
  private use = 0;
  /** Region and variant last targeted (the probe's request). */
  private region: string | null = null;
  private variant: RegionVariant | null = null;
  /** P7-097 hook: a cutscene or end card grade over the region's (null: the region's own). */
  private override: { key: string; grade: Grade } | null = null;
  /** P7-097: a lift on whatever grade is up (a dim cutscene shot, the end card's scene), null: none. */
  private lift: GradeLift | null = null;
  /** Last LUT build in ms (debug). */
  lastBuildMs = 0;
  /** False on Low and with `?grade=off`: keys and the fade are tracked (the probe), no LUT is built. */
  private active = true;
  /** LUTs built when they were first targeted, not ahead by the build hook (debug: a region swap should make none). */
  lateBuilds = 0;

  constructor() {
    const data = buildLut(NEUTRAL_GRADE);
    this.identity = { data, tex: makeTexture(data, NEUTRAL_KEY), grade: NEUTRAL_GRADE, used: 0 };
    const snap = data.slice();
    this.snapshot = { data: snap, tex: makeTexture(snap, SNAPSHOT_KEY), grade: NEUTRAL_GRADE, used: 0 };
  }

  get identityTexture(): THREE.Data3DTexture {
    return this.identity.tex;
  }

  /** The LUT of a key, built now if not cached (2 ms; the build hook does it ahead for a region's own look). */
  private entry(key: string, grade: Grade, renderer: THREE.WebGLRenderer | null = null): LutEntry {
    if (key === NEUTRAL_KEY) return this.identity;
    if (key === SNAPSHOT_KEY) return this.snapshot;
    let e = this.cache.get(key);
    if (!e) {
      const t0 = performance.now();
      const data = buildLut(grade);
      this.lastBuildMs = Math.round((performance.now() - t0) * 100) / 100;
      // Marked as used before the eviction (P7-097): a new entry with `used` 0 was the oldest and was evicted at once when
      // the cache was full, so its key drew the identity LUT (no grade at all).
      e = { data, tex: makeTexture(data, key), grade, used: ++this.use };
      this.cache.set(key, e);
      if (renderer) renderer.initTexture(e.tex);
      this.evict(key);
    }
    e.used = ++this.use;
    return e;
  }

  private evict(fresh: string): void {
    if (this.cache.size <= CACHE_MAX) return;
    const keep = new Set([this.fader.from, this.fader.to, fresh]);
    const old = [...this.cache.entries()].filter(([k]) => !keep.has(k)).sort((a, b) => a[1].used - b[1].used);
    while (this.cache.size > CACHE_MAX && old.length) {
      const [k, e] = old.shift() as [string, LutEntry];
      e.tex.dispose();
      this.cache.delete(k);
    }
  }

  /** Builds (and uploads, with a renderer) the LUT a region and variant will use: the build hook, off the swap frame. */
  prepare(region: string, variant: RegionVariant, renderer: THREE.WebGLRenderer | null): string {
    const r = resolveGrade(region, variant);
    this.entry(r.key, r.grade, renderer);
    if (renderer && !this.snapshotUploaded) {
      renderer.initTexture(this.snapshot.tex);
      this.snapshotUploaded = true;
    }
    return r.key;
  }

  private resolved(): { key: string; grade: Grade } {
    const base = this.override ?? (this.variant ? resolveGrade(this.region, this.variant) : { key: NEUTRAL_KEY, grade: NEUTRAL_GRADE });
    if (!this.lift) return base;
    return { key: `${base.key} + lift ${liftKey(this.lift)}`, grade: liftGrade(base.grade, this.lift) };
  }

  /**
   * P7-097: lifts whatever grade is up (the region's own or an override) with a toe, gain, lift or gamma layered on it, so a
   * dim cutscene shot or the end card's scene reads without losing the region's tints; null takes the lift off. A lifted
   * LUT is built when first shown (a camera cut or the card: about 2 ms, not counted as a late build).
   */
  /** P2B-023: the lift on now (a cutscene shot's or the end card's), null for none. */
  get currentLift(): GradeLift | null {
    return this.lift;
  }

  setLift(lift: GradeLift | null, fadeSec: number): void {
    const same = lift === null ? this.lift === null : this.lift !== null && liftKey(lift) === liftKey(this.lift);
    if (same) return;
    this.lift = lift ? { ...lift } : null;
    this.apply(fadeSec);
  }

  /** Targets the grade of `region` (null: neutral) in `variant`, fading over `fadeSec` (0 cuts). */
  target(region: string | null, variant: RegionVariant, fadeSec: number): void {
    this.region = region;
    this.variant = variant;
    this.apply(fadeSec);
  }

  /**
   * P7-097 hook (cutscenes and end cards): a grade over the region's own, by key of grades.json's book (`time:dawn`,
   * `shotengai/dawn/*`) or as a partial grade over neutral; null goes back to the region's. Fades like a weather change
   * unless `fadeSec` says otherwise.
   */
  setOverride(g: string | Partial<Grade> | null, fadeSec: number): void {
    if (g === null) this.override = null;
    else if (typeof g === 'string') {
      // `time:<time>` is that time's default; `region/time/weather` resolves like a region would (a `*` weather as clear).
      const [region, time, weather] = g.startsWith('time:') ? ['~none', g.slice(5), 'clear'] : g.split('/');
      const v = { time: time ?? 'night', weather: !weather || weather === '*' ? 'clear' : weather, era: 'present' } as RegionVariant;
      this.override = { key: `override:${g}`, grade: resolveGrade(region ?? '~none', v).grade };
    } else this.override = { key: `override:${JSON.stringify(g)}`, grade: mergeGrade(NEUTRAL_GRADE, g) };
    this.apply(fadeSec);
  }

  /** On when a post stack with the LUT exists (a quality switch from Low builds the LUT on screen now). */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (on) {
      const r = this.resolved();
      this.fader.set(r.key, 0);
      this.entry(r.key, r.grade);
    }
  }

  private apply(fadeSec: number): void {
    const r = this.resolved();
    if (!this.active) {
      this.fader.set(r.key, 0);
      return;
    }
    const from = this.fader.draw;
    // A new key's LUT exists before the fade starts (normally built ahead by the build hook).
    if (r.key !== this.fader.to) {
      if (r.key !== NEUTRAL_KEY && !this.cache.has(r.key) && !this.lift) this.lateBuilds++;
      this.entry(r.key, r.grade);
    }
    if (this.fader.set(r.key, fadeSec)) {
      // Cut during a fade: freeze what is on screen as the snapshot and fade from it (mixLut may write over its input).
      const a = this.lookup(from.a);
      const b = this.lookup(from.b);
      mixLut(a.data, b.data, from.mix, this.snapshot.data);
      this.snapshot.tex.needsUpdate = true;
    }
  }

  private lookup(key: string): LutEntry {
    if (key === SNAPSHOT_KEY) return this.snapshot;
    if (key === NEUTRAL_KEY) return this.identity;
    return this.cache.get(key) ?? this.identity;
  }

  /** Advances the fade by `dt` (sim seconds) and binds the effect (null on Low: nothing to bind). */
  update(dt: number, effect: GradeEffect | null): void {
    this.fader.step(dt);
    if (!effect) return;
    const d = this.fader.draw;
    effect.bind(this.lookup(d.a).tex, this.lookup(d.b).tex, d.mix);
  }

  /** The probe (`region('grade')`): active key and blend. */
  info(): { key: string; from: string; to: string; blend: number; fading: boolean; fadeSec: number; region: string | null; override: string | null; lift: string | null; cached: string[]; lastBuildMs: number; lateBuilds: number } {
    const d = this.fader;
    return {
      key: d.to,
      from: d.from,
      to: d.to,
      blend: Math.round(d.t * 1000) / 1000,
      fading: d.fading,
      fadeSec: d.dur,
      region: this.region,
      override: this.override?.key ?? null,
      lift: this.lift ? liftKey(this.lift) : null,
      cached: [...this.cache.keys()],
      lastBuildMs: this.lastBuildMs,
      lateBuilds: this.lateBuilds,
    };
  }

  /** GPU bytes of the LUT textures alive (identity, cache, snapshot). */
  bytes(): number {
    return (2 + this.cache.size) * N * N * N * 4;
  }

  dispose(): void {
    for (const e of this.cache.values()) e.tex.dispose();
    this.cache.clear();
    this.snapshot.tex.dispose();
    this.snapshotUploaded = false;
    this.identity.tex.dispose();
  }
}

/**
 * P2B-010 build hook (P7-098 `RegionRuntime.addBuildHook`): builds the region's LUT for its variant and uploads it in the
 * background build (or behind the loading screen), so the swap frame only rebinds a texture. Nothing on Low (no post).
 */
export function createGradeHook(target: { gradePrepare(region: string, variant: RegionVariant): string | null }): RegionBuildHook {
  return ({ id, variant }) => {
    target.gradePrepare(id, variant);
  };
}
