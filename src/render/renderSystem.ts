import * as THREE from 'three';
import { buildEnvironment, type EnvKind } from './environment';
import { markSharedTexture } from './sharedTextures';
import { LightingRig, type ShadowBounds } from './lightingRig';
import { applyPracticals, setWetness, type Practical } from './materials';
import { PostStack } from './post';
import { screenAlikeTarget } from './screenTarget';
import { beginReflectionFrame, setPuddleWet } from './puddle';
import { ditherVariant, ditherWarmed, occluderLine, takeDitherWarmups, withDitherVariant } from './occluderDither';
import { updateVolumes, VOLUME_FRAME, volumeFrameInfo, volumeStatus, volumeTune, type VolumeStatus } from './volumes';
import { GpuPacer, waitGpuIdle } from './gpuFence';
import { listenContext } from './contextGuard';
import { UPLOAD_BYTES_PER_SLICE, newGeometryBytes } from './uploadBudget';
import { materialPrograms } from './materialPrograms';
import { keepUnlitPrograms, type ProgramState } from './unlitPrograms';
import { captureShadowDepth, compileShadowDepth, type CaptureRenderer, type DepthUse } from './shadowPrograms';
import { setTextureQuality } from './textureQuality';
import { assets, isReleasedTexture } from '../assets/registry';
import { setActorLodQuality } from './lodIndex';
import { QUALITY_PRESETS, aoModeFor, effectivePixelRatio, readAoOverride, renderScaleFor, type AoMode, type QualityLevel, type QualityPreset } from './quality';
import { applyRegionLook, CUT_KEY_MAX, DEFAULT_VARIANT, indoorLook, resolveLook, scaleAmbient, type RegionLook, type RegionVariant, type ResolvedLook } from './look';
import { RainFx } from './weather';
import { atmosphereClock, atmosphereInfo, atmospherePin, atmosphereSetsIn, updateAtmosphere } from './atmosphere';
import { updateHazardViews } from '../world/hazards/hazardView';
import { LENS_MAX, lensDropsAt, lensWeatherOn, type LensDrop } from './lensDrops';
import { MOTES_PER_PRESET } from './volumes';
import { GLARE_SOURCES, glareFrameInfo, glareSources, glareTune, updateGlare, type GlareDrawn } from './glare';
import { lightMotionCalm } from './lightMotion';
import { windEnv } from './wind';
import { reflectWet } from './ssrMarker';
import { CARD_GAIN_UNDER_SSR, updateReflectionCards } from './reflectionCards';
import { GradeRuntime } from './gradePass';
import { GRADE_FADE, type Grade, type GradeLift } from './grade';

/** What a scene needs from the render system besides its objects. */
export interface SceneLookSetup {
  practicals: Practical[];
  shadow: ShadowBounds;
  groundY: number;
  /** Windowless interior: no rain, room light instead of sky light (see `indoorLook`). */
  indoor?: boolean;
  /** P6-024: a roofed footprint in an open region (x0, z0, x1, z1): no rain and no lens drops under it; `off`: no splash rings there. */
  rainRoof?: { box: readonly [number, number, number, number]; off?: readonly [number, number, number, number]; seaY?: number; on?: readonly [number, number, number, number] };
  /** P6-024: the region draws its own lightning (`DrainStorm` on its lamps and skylights): the rig's flash stays off. */
  ownLightning?: boolean;
  /** Reflection environment for wet and metal surfaces; default: neon at night, overcast by day (`interior` for kitchens). */
  env?: EnvKind;
  /**
   * Region multiplier on the night exposure of its look (render only: the stealth light sampler reads the hemisphere and the
   * key, never the exposure, so this cannot make the rat easier to see). The den uses it to clear the readability WARN line.
   */
  exposureBoost?: number;
  /**
   * P3-025: factor on the hemisphere (ambient) light at night, dusk and dawn. NOT render only: the light gem's ambient floor
   * is the hemisphere (`ambientFromLook`), so this is a light the gem reads, set with the region's lamps (TECH "New region
   * checklist" step 1), never in a later look pass. The pachinko hall is lit by its lamps and machines, so its corners and
   * service gaps fall darker than an indoor room's floor (0.195).
   */
  ambientScale?: number;
  /**
   * Region rim light at night (render only, like the exposure): a colour for the follow rim light and a factor on its
   * intensity. The den's candle rim (P2-114): Haru gets a warm edge from behind instead of the street's cool one.
   */
  rim?: { color: number; scale: number };
  /** False turns the screen space AO off in this scene (P2B-005: art bench stills unless their flag asks for it). */
  ao?: boolean;
  /** P2B-019: factor on the preset's AO intensity in this scene (its look pass; render only). */
  aoScale?: number;
  /** P2B-019: the region's own render only look numbers at night, dusk and dawn (`applyRegionLook`). */
  look?: RegionLook;
  /** P2B-009: the floor turns wet with the weather, so the SSR (High) and the reflection cards (Medium) mirror on it. */
  wetFloor?: boolean;
  /** P6-016: a fixed floor mirror share (`BuiltRegion.reflectFloor`), over the weather's. */
  reflectFloor?: number;
  /** P2B-010: the region id the colour grade is keyed by (grades.json `region/time/weather`); none is the neutral grade. */
  region?: string;
}

/**
 * Owns the WebGL renderer, the post stack, and (for regions) the lighting rig, rain and wet-material state.
 * Scenes without a look setup (the P0 test scene) are just rendered through the post stack.
 */
/** The materials an object draws with (none for a group). */
function materialsOf(o: THREE.Object3D): THREE.Material[] {
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  return m ? (Array.isArray(m) ? m : [m]) : [];
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

export class RenderSystem {
  readonly renderer: THREE.WebGLRenderer;
  quality: QualityPreset;
  variant: RegionVariant = { ...DEFAULT_VARIANT };
  look: ResolvedLook = resolveLook(DEFAULT_VARIANT);
  /** Accessibility switch for the storm flash. */
  lightningEnabled = true;
  /** P2B-025 Camera raindrops setting (Accessibility); the reduced motion preference and Low turn them off too. */
  cameraRaindrops = true;
  /** P2B-025: the browser's reduced motion preference (followed live). */
  private osReduced = false;
  /** P7-196: the Reduce motion setting (applySettings). */
  reduceMotionSetting = false;
  /** P2B-025, P7-196: reduced motion: the browser's preference or the Reduce motion setting. */
  get reducedMotion(): boolean {
    return this.osReduced || this.reduceMotionSetting;
  }

  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private post: PostStack | null = null;
  private rig: LightingRig | null = null;
  private rain: RainFx | null = null;
  private setup: SceneLookSetup | null = null;
  private envs = new Map<EnvKind, THREE.Texture>();
  /** P7-227: performance.now() of a WebGL context loss not yet restored (null: the context is fine). */
  private lostAt: number | null = null;
  /** P7-227: the context came back: the next render rebakes what three cannot (`contextRestored`). */
  private restorePending = false;
  /** P7-227 (negative control `gfxguard=0`): the loss is not cancelled, so the context never comes back. */
  readonly contextGuardOff: boolean;
  private readonly contextListeners: Array<(e: 'lost' | 'restored') => void> = [];
  /** P7-227: how many restores were rebaked, and the last one's wall ms (debug `ui('gfx')`). */
  restores = 0;
  lastRestoreMs = 0;
  /** P7-227: a non finite tone mapping exposure was caught and reset (a NaN exposure draws a black frame). */
  badExposure = 0;
  private simTime = 0;
  private flash = 0;
  private nextFlash = 6;
  private size = new THREE.Vector2(1, 1);
  /** Debug only (P2B-003 cost ablation): the post stack's SMAA or bloom off and on. */
  debugPost(opts: { smaa?: boolean; bloom?: boolean }): void {
    this.post?.debugToggle(opts);
  }

  /**
   * P2B-010 colour grade: the LUTs and the cross-fade (outlive a post stack rebuild). `?grade=off` builds the post stack
   * without the LUT (exactly the stack before P2B-010: the old per time saturation in the sepia effect).
   */
  readonly grade = new GradeRuntime();
  private readonly gradeOff: boolean = typeof location !== 'undefined' && new URLSearchParams(location.search).get('grade') === 'off';
  /** The fade the next `applyVariant` uses for a new grade (set by `setScene`: a region swap), null: a weather change. */
  private gradeFadeNext: number | null = null;
  private gradeSim: number | null = null;

  /** P2B-010 build hook: builds and uploads the LUT `region` will use (every preset since P7-182; null with `?grade=off`). */
  gradePrepare(region: string, variant: RegionVariant): string | null {
    if (!this.quality.post || this.gradeOff) return null;
    return this.grade.prepare(region, variant, this.renderer);
  }

  /**
   * P7-097 hook: a cutscene shot or end card grade over the region's (a grades.json key such as `time:dawn` or a partial
   * grade over neutral, e.g. `{gain: [1.15, 1.15, 1.15], toe: 0.1}` to lift a dim shot); null goes back to the region's.
   * Render only, like `setExposureScale`: the light gem never sees it.
   */
  setGradeOverride(g: string | Partial<Grade> | null, fadeSec: number = GRADE_FADE.region): void {
    this.grade.setOverride(g, fadeSec);
  }

  /**
   * P7-097: a lift layered on the grade that is up (`GradeLift`: toe, gain, lift, gamma), for a dim night cutscene shot
   * (`ShotDef.grade`) or the scene behind the end card; null takes it off. Render only: the light gem never sees it.
   */
  setGradeLift(lift: GradeLift | null, fadeSec = 0): void {
    this.grade.setLift(lift, fadeSec);
  }

  /** Debug (`region('grade')`): the active key and blend; `{on}` takes the LUT out of the pass and back (A/B). */
  debugGrade(opts: { on?: boolean; override?: string | Partial<Grade> | null; lift?: GradeLift | null; fade?: number } = {}): Record<string, unknown> {
    const lut = this.post?.lut ?? null;
    if (typeof opts.on === 'boolean' && lut && lut.on !== opts.on) {
      lut.setOn(opts.on);
      this.applyPostLook(this.scene && this.setup ? this.look : null);
    }
    if (opts.override !== undefined) this.grade.setOverride(opts.override, opts.fade ?? GRADE_FADE.region);
    if (opts.lift !== undefined) this.grade.setLift(opts.lift, opts.fade ?? 0);
    return { ...this.grade.info(), quality: this.quality.level, built: lut !== null, on: lut?.on ?? false, off: this.gradeOff, lutKB: lut ? Math.round(this.grade.bytes() / 1024) : 0 };
  }

  /** `?ao=` (P2B-005): the AO the page builds whatever the preset says (`off` is the no AO look proof), else null. */
  private readonly aoOverride: AoMode | null = typeof location === 'undefined' ? null : readAoOverride(location.search);
  /** Debug pin of the AO (`region('ao', {on})`), null: the look decides. */
  private aoPin: boolean | null = null;

  /** Debug (P2B-005): pins the AO on or off (null: the look decides again) and reports what is built. */
  debugAo(pin?: boolean | null): { mode: AoMode; built: boolean; enabled: boolean; pinned: boolean | null; targetMB: number } {
    if (pin !== undefined) {
      this.aoPin = pin;
      this.applyPostLook(this.scene && this.setup ? this.look : null);
    }
    const ao = this.post?.ao ?? null;
    return { mode: ao ? ao.mode : aoModeFor(this.quality, this.aoOverride), built: ao !== null, enabled: ao?.enabled ?? false, pinned: this.aoPin, targetMB: ao ? Math.round(ao.pass.targetBytes() / 1e4) / 100 : 0 };
  }

  /** Debug only (P2B-004 lighting spike): the post stack (Low's is the lean one since P7-182). */
  debugPostStack(): PostStack | null {
    return this.post;
  }

  /** Debug (P2B-003): draw each frame this many times (1 normally); see `renderInner`. */
  gpuStress = 1;

  /**
   * Debug (P2B-102, `region('gpuBench', {n})`): the wall ms to draw the current frame `n` times back to back, timed between
   * two 1 pixel reads (each waits until the GPU has finished everything before it). The GPU is saturated for the whole run,
   * so it is at full clock, and the time is real throughput: the GPU timer query overlaps passes on Apple GPUs and reads 2 to
   * 3 times the cost under load. Null without a scene.
   */
  benchFrames(n: number): number | null {
    const scene = this.scene;
    const camera = this.camera;
    if (!scene || !camera) return null;
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    const sync = (): void => {
      this.renderer.setRenderTarget(null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    };
    sync();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      beginReflectionFrame();
      if (this.post) this.post.render(0);
      else this.renderer.render(scene, camera);
    }
    sync();
    return performance.now() - t0;
  }
  /** The render scale the drawing buffer was sized with (P2B-003, `scaleRender`). */
  private scaleNow = 1;

  constructor(parent: HTMLElement, level: QualityLevel) {
    this.quality = QUALITY_PRESETS[level];
    setActorLodQuality(level);
    this.grade.setActive(this.quality.post && !this.gradeOff);
    // P7-227: the canvas is ours, so the context loss listener runs before three's (`listenContext`).
    const canvas = document.createElement('canvas');
    canvas.style.display = 'block';
    const guardOff = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfxguard') === '0';
    this.contextGuardOff = guardOff;
    listenContext(
      canvas,
      {
        onLost: () => {
          this.lostAt = performance.now();
          for (const cb of this.contextListeners) cb('lost');
        },
        onRestored: () => {
          // three's own restore listener runs after this one: the rebake waits for the next render (`renderInner`).
          this.restorePending = true;
          this.lostAt = null;
          for (const cb of this.contextListeners) cb('restored');
        },
      },
      guardOff,
    );
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(effectivePixelRatio(window.devicePixelRatio, this.quality, window.innerWidth, window.innerHeight, renderScaleFor(this.quality.level)));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false; // multi-pass frames: count the whole frame, reset manually in render()
    // P7-253: the preset's anisotropic filtering for every surface texture made from here on.
    setTextureQuality(level, this.renderer.capabilities.getMaxAnisotropy());
    parent.appendChild(this.renderer.domElement);
    // P2B-025: reduced motion turns the lens drops off (followed live: an OS change or a test's emulateMedia).
    try {
      const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
      if (mq) {
        this.osReduced = mq.matches;
        mq.addEventListener?.('change', (e) => {
          this.osReduced = e.matches;
        });
      }
    } catch {
      /* no media queries here */
    }
  }

  /** P2B-025: whether lens drops may show at all (the setting, reduced motion, a preset with a post stack and a cap). */
  get lensDropsAllowed(): boolean {
    return this.cameraRaindrops && !this.reducedMotion && this.quality.lensDrops > 0 && (this.post?.lens ?? null) !== null;
  }

  private lensAmount = 0;
  private lensDrawn = 0;
  private readonly lensList: LensDrop[] = [];
  /** P6-024: where the camera is, for the lens drops under a roof. */
  private lensCamera: THREE.Vector3 | null = null;

  /** P2B-025: the lens drops for this frame: fade in and out with the weather (outdoors, heavy rain and storm). */
  private updateLens(dt: number, time: number): void {
    const fx = this.post?.lens ?? null;
    if (!fx) {
      this.lensAmount = 0;
      this.lensDrawn = 0;
      return;
    }
    const roofed = this.rain !== null && this.lensCamera !== null && this.rain.underRoof(this.lensCamera.x, this.lensCamera.z);
    const want = atmospherePin.on && this.lensDropsAllowed && this.setup !== null && !this.look.flashback && !roofed && lensWeatherOn(this.variant.weather, this.look.rain) ? 1 : 0;
    // The look's own rain only: a cutscene's staged rain under the arcade roof (`setRainOverride`) puts none on the lens.
    // About 2 s to fade in or out; the drops' own cycles do the rest.
    this.lensAmount += (want - this.lensAmount) * (1 - Math.exp(-Math.max(0, dt) / 0.7));
    if (want === 0 && this.lensAmount < 0.01) this.lensAmount = 0;
    if (!this.lensDropsAllowed || !atmospherePin.on) this.lensAmount = 0;
    const slots = Math.min(LENS_MAX, this.quality.lensDrops);
    lensDropsAt(time, this.lensAmount > 0 ? slots : 0, this.lensList);
    const glint = 0.35 / Math.max(0.05, this.renderer.toneMappingExposure);
    this.lensDrawn = fx.setDrops(this.lensList, this.lensAmount, glint);
  }

  /**
   * Debug (P2B-025, `region('particles')`): live particle counts of the last frame against the preset's caps (the rain's
   * streaks and splashes, the region's drips and steam, the lens drops, the motes), the lens drops' switches and the steam's
   * light per emitter.
   */
  particleInfo(): Record<string, unknown> {
    const q = this.quality;
    const rain = this.rain?.live() ?? { streaks: 0, splashes: 0, capStreaks: q.rainStreaks, capSplashes: q.rainSplashes };
    return {
      quality: q.level,
      on: atmospherePin.on,
      caps: { rainStreaks: q.rainStreaks, rainSplashes: q.rainSplashes, dripDrops: q.dripDrops, steamPuffs: q.steamPuffs, lensDrops: q.lensDrops, motes: MOTES_PER_PRESET[q.level] },
      live: { rainStreaks: rain.streaks, rainSplashes: rain.splashes, dripDrops: atmosphereInfo.drips, steamPuffs: atmosphereInfo.steamDrawn, lensDrops: this.lensDrawn, motes: volumeFrameInfo.motesDrawn },
      steamLive: atmosphereInfo.steam,
      sets: atmosphereInfo.sets,
      updateMs: atmosphereInfo.ms,
      maxUpdateMs: atmosphereInfo.maxMs,
      lens: { setting: this.cameraRaindrops, reducedMotion: this.reducedMotion, built: (this.post?.lens ?? null) !== null, allowed: this.lensDropsAllowed, weather: this.variant.weather, rain: this.look.rain, amount: Math.round(this.lensAmount * 1000) / 1000, drops: this.lensList.slice(0, this.lensDrawn).map((d) => ({ x: r3(d.x), y: r3(d.y), r: r3(d.r), a: r3(d.a) })) },
      steam: this.scene ? atmosphereSetsIn(this.scene).flatMap((s) => s.steam?.probe() ?? []) : [],
      drips: this.scene ? atmosphereSetsIn(this.scene).map((s) => ({ emitters: s.drips?.emitters.map((e) => e.id) ?? [], live: s.drips?.live ?? 0, max: s.drips?.max ?? 0, instances: s.drips?.probe() ?? [] })) : [],
    };
  }

  /** Switches the scene being rendered. `setup` is given for regions (lighting rig, rain, wetness); null for plain scenes. */
  setScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera, setup: SceneLookSetup | null, opts: { gradeFade?: number } = {}): void {
    // P2B-010: a region swap fades the grade over `gradeFade` (a connector hand over), any other load cuts to it.
    this.gradeFadeNext = opts.gradeFade ?? 0;
    // The old rain goes after the new one exists (P2-076): three numbers a shader's code by the materials alive that use it,
    // so disposing the only rain material first gave the new one fresh numbers and a program compile in the swap frame.
    const oldRain = this.rain;
    this.rain = null;
    this.teardownRig();
    this.scene = scene;
    this.camera = camera;
    this.setup = setup;
    this.ensurePost();
    this.post?.setScene(scene, camera);
    if (setup) {
      // A rig `precompile` already lit this scene with (P2-076) is kept: same lights, so no program changes at the swap.
      const adopted = this.adoptRig?.scene === scene ? this.adoptRig : null;
      if (this.adoptRig && !adopted) this.adoptRig.dispose();
      this.adoptRig = null;
      this.rig = adopted ?? new LightingRig(scene, this.quality.shadowMapSize);
      this.rig.clearance = this.clearance;
      this.rig.setShadowBounds(setup.shadow);
      this.rain = new RainFx(this.quality.rainStreaks, this.quality.rainSplashes, setup.groundY);
      if (setup.rainRoof) this.rain.setRoof(setup.rainRoof.box, setup.rainRoof.off ?? null, setup.rainRoof.seaY ?? null, setup.rainRoof.on ?? null);
      scene.add(this.rain.group);
    } else {
      this.applyPostLook(null);
      this.renderer.toneMappingExposure = 1;
    }
    if (oldRain) {
      oldRain.group.parent?.remove(oldRain.group);
      oldRain.dispose();
    }
    this.applyVariant(this.variant);
  }

  /** Follows the shadow box to a world point (the player); no-op without a lighting rig. */
  setShadowCenter(c: THREE.Vector3): void {
    this.rig?.setShadowCenter(c);
  }

  /** Moves the readability lights to the rat. `toCamera` is the world direction from the rat toward the camera. */
  setFocus(feet: THREE.Vector3, toCamera: THREE.Vector3, low = 0): void {
    this.rig?.setFocus(feet, toCamera, low);
    this.post?.ssr?.pass.setFocus(feet);
  }

  private readonly camScratch = new THREE.Vector3();

  /**
   * Debug (P2B-009, `region('reflections', {ssr, cards})`): pins the SSR or the cards off (false) or back to the look
   * (null), and reports what is built and on.
   */
  debugReflections(opts: { ssr?: boolean | null; cards?: boolean | null; focusRadius?: number } = {}): { mode: string; strength: number; ssr: { built: boolean; active: boolean; copies: number; targetMB: number; focusRadius: number } | null; cardsOn: boolean } {
    if (opts.ssr !== undefined) this.post?.pinSsr(opts.ssr);
    if (opts.cards !== undefined) this.cardsPin = opts.cards;
    if (typeof opts.focusRadius === 'number') this.post?.ssr?.pass.setFocusRadius(opts.focusRadius);
    const ssr = this.post?.ssr ?? null;
    return {
      mode: this.quality.reflections,
      strength: Math.round(this.reflectK * 1000) / 1000,
      ssr: ssr ? { built: true, active: ssr.active, copies: ssr.pass.copies, targetMB: Math.round(ssr.pass.targetBytes() / 1e4) / 100, focusRadius: ssr.pass.focusRadius } : null,
      cardsOn: this.quality.reflections !== 'none' && this.cardsPin !== false,
    };
  }

  /** P2B-024 debug pin of the light shafts and motes: false holds them off (the same page A/B), null lets the preset decide. */
  private volumesPin: boolean | null = null;
  private readonly bufScratch = new THREE.Vector2();

  /**
   * Debug (P2B-024, `region('volumes', {on})`): pins the shafts and motes off (false) or back to the preset (null or true),
   * and reports what the last frame drew.
   */
  debugVolumes(opts: { on?: boolean | null; tune?: { strength?: number; moteGain?: number; budget?: number } } = {}): { preset: string; built: boolean; pin: boolean | null; on: boolean; active: number; candidates: number; drawn: string[]; estimate: number; scale: number; motes: { drawn: number; cap: number; perPreset: number }; drawCalls: number; volumes: VolumeStatus[] } {
    if (opts.on !== undefined) this.volumesPin = opts.on === true ? null : opts.on;
    if (opts.tune) {
      const { budget, ...rest } = opts.tune;
      Object.assign(volumeTune, rest);
      if (typeof budget === 'number') VOLUME_FRAME.budget = budget;
    }
    const i = volumeFrameInfo;
    return {
      preset: this.quality.level,
      built: (this.post?.volumes ?? null) !== null,
      pin: this.volumesPin,
      on: i.on,
      active: i.active,
      candidates: i.candidates,
      drawn: [...i.names],
      estimate: i.estimate,
      scale: i.scale,
      motes: { drawn: i.motesDrawn, cap: i.motesCap, perPreset: i.on ? Math.min(i.motesDrawn, i.motesCap) : 0 },
      drawCalls: i.drawCalls,
      volumes: this.scene ? volumeStatus(this.scene) : [],
    };
  }

  /** P2B-032 debug pin of the glare: false holds it off (the same page A/B), null lets the preset decide. */
  private glarePin: boolean | null = null;

  /**
   * Debug (P2B-032, `region('glare', {on, tune})`): pins the glare off (false) or back to the preset (null or true), and
   * reports what the last frame drew with each slot's eased occlusion read back from the GPU (`vis`, 0 hidden .. 1 clear).
   */
  debugGlare(opts: { on?: boolean | null; tune?: { strength?: number } } = {}): { preset: string; mode: string; built: boolean; ghosts: boolean; streak: boolean; maxSources: number; pin: boolean | null; on: boolean; calm: boolean; candidates: number; active: number; drawn: Array<GlareDrawn & { vis: number | null }>; estimate: number; scale: number; sources: ReturnType<typeof glareSources> } {
    if (opts.on !== undefined) this.glarePin = opts.on === true ? null : opts.on;
    if (opts.tune && typeof opts.tune.strength === 'number') glareTune.strength = opts.tune.strength;
    const fx = this.post?.glare ?? null;
    const vis = fx && fx.count > 0 ? fx.readVisibility() : [];
    const i = glareFrameInfo;
    const mode = fx ? fx.mode : 'off';
    return {
      preset: this.quality.level,
      mode,
      built: fx !== null,
      ghosts: mode === 'full',
      streak: mode === 'full',
      maxSources: GLARE_SOURCES[mode],
      pin: this.glarePin,
      on: i.on,
      calm: i.calm,
      candidates: i.candidates,
      active: i.active,
      drawn: i.drawn.map((d) => ({ ...d, vis: vis[d.slot] ?? null })),
      estimate: i.estimate,
      scale: i.scale,
      sources: this.scene ? glareSources(this.scene) : [],
    };
  }

  /** P2B-007: the follow fill's probe factor and colour (null: the preset's). */
  setFillProbe(f: { scale: number; color: THREE.Color; rimColor: THREE.Color } | null): void {
    this.rig?.setProbeFill(f);
  }

  /** The preset's follow fill colour (linear; white without a lighting rig). */
  get fillPresetColor(): THREE.Color {
    return this.rig?.fillPresetColor ?? WHITE;
  }

  /** The look's follow rim colour (linear; white without a lighting rig). */
  get rimPresetColor(): THREE.Color {
    return this.rig?.rimPresetColor ?? WHITE;
  }

  /**
   * Ray query the rig uses to keep the rim light off walls (P2-047): free distance from `origin` along unit `dir` up to
   * `max`, or null. The region runtime passes its physics world; null turns the clamp off.
   */
  setFocusClearance(fn: ((origin: THREE.Vector3, dir: THREE.Vector3, max: number) => number | null) | null): void {
    this.clearance = fn;
    if (this.rig) this.rig.clearance = fn;
  }

  private clearance: ((origin: THREE.Vector3, dir: THREE.Vector3, max: number) => number | null) | null = null;

  setVariant(partial: Partial<RegionVariant>): void {
    this.applyVariant({ ...this.variant, ...partial });
  }

  /** The look a region setup gets for a variant (indoor, its exposure boost, its rim). */
  private lookFor(variant: RegionVariant, setup: SceneLookSetup | null): ResolvedLook {
    let look = resolveLook(variant);
    if (setup?.indoor) look = indoorLook(look);
    if (setup?.ownLightning) look = { ...look, lightning: false };
    look = scaleAmbient(look, setup?.ambientScale);
    const boost = setup?.exposureBoost;
    if (boost && boost !== 1 && variant.time !== 'day') look = { ...look, lighting: { ...look.lighting, exposure: look.lighting.exposure * boost } };
    const rim = setup?.rim;
    if (rim && variant.time !== 'day' && !look.flashback) look = { ...look, lighting: { ...look.lighting, rimColor: rim.color, rimIntensity: look.lighting.rimIntensity * rim.scale } };
    return applyRegionLook(look, setup?.look);
  }

  private envFor(setup: SceneLookSetup, look: ResolvedLook, variant: RegionVariant): THREE.Texture {
    const envKind: EnvKind = setup.env ?? (look.flashback || variant.time === 'day' ? 'overcast' : 'neon');
    let env = this.envs.get(envKind);
    if (!env) {
      // P3-044: kept for the page (a region's wet materials hold it as envMap): `deepDispose` must never free it.
      env = markSharedTexture(buildEnvironment(this.renderer, envKind));
      this.envs.set(envKind, env);
    }
    return env;
  }

  applyVariant(variant: RegionVariant): void {
    const eraChange = variant.era !== this.variant.era;
    this.variant = variant;
    this.look = this.lookFor(variant, this.setup);
    // P2B-010: the grade of this region and look. A region swap fades as `setScene` said; a weather or time change in a
    // region fades over 3 s; the era (flashback) cuts with its sepia.
    const fade = this.gradeFadeNext ?? (eraChange ? 0 : GRADE_FADE.weather);
    this.gradeFadeNext = null;
    this.grade.target(this.setup ? (this.setup.region ?? null) : null, variant, fade);
    if (!this.scene || !this.setup || !this.rig) return;
    const l = this.look;
    this.rig.apply(l.lighting, true);
    this.applyReadability();
    const env = this.envFor(this.setup, l, variant);
    setWetness(this.scene, l.wetness, { map: env, scale: l.lighting.envIntensity });
    applyPracticals(this.setup.practicals, l.lighting.practicals);
    // P2B-009: in a region whose floor gets wet, its puddles come and go with the weather (none on a dry look).
    setPuddleWet(this.scene, this.setup.wetFloor && !l.flashback ? reflectWet(l.wetness) : 1);
    this.renderer.toneMappingExposure = l.lighting.exposure * this.exposureScale;
    const rainTint = variant.time === 'day' || l.flashback ? 0x8e99a4 : 0xaecbe0;
    this.rain?.setAmount(this.rainOverride ?? l.rain);
    this.rain?.setWind(l.wind, rainTint, variant.time === 'day' || l.flashback ? 0.3 : 0.4);
    this.applyPostLook(l);
  }

  private readability = 1;
  private exposureScale = 1;
  /** P6-023: the typhoon rain's slant along the wind (null: the weather's), kept across a rain rebuild. */
  setRainSlant(dir: readonly [number, number] | null, slant: number): void {
    this.rain?.setSlant(dir, slant);
  }

  rainSlantNow(): [number, number] | null {
    return this.rain?.slantNow() ?? null;
  }

  /** P2B-023: a cutscene shot's rain streaks where the look has none (`ShotDef.rain`), null: the look's rain. */
  private rainOverride: number | null = null;
  /** P2B-023: a cutscene shot's key light: a factor on the follow fill while it is aimed at the shot's subject. */
  private keyScale = 1;

  /**
   * P2B-023: rain streaks from the weather system for a cutscene shot whose region draws none (the covered arcade's
   * finale close-up is staged in the rain); null gives the look's rain back. Render only.
   */
  setRainOverride(amount: number | null): void {
    const v = amount === null || !Number.isFinite(amount) ? null : Math.min(1, Math.max(0, amount));
    if (v === this.rainOverride) return;
    this.rainOverride = v;
    this.rain?.setAmount(v ?? this.look.rain);
  }

  /**
   * P2B-023: the cutscene key light's strength, a factor on the follow fill (1: the look's own). The fill is a readability
   * light, so the light gem never sees it. Clamped to `CUT_KEY_MAX`.
   */
  setKeyScale(k: number): void {
    const v = Math.min(CUT_KEY_MAX, Math.max(0, Number.isFinite(k) ? k : 1));
    if (v === this.keyScale) return;
    this.keyScale = v;
    this.applyReadability();
  }

  /** P2B-023 debug: the render lifts a cutscene shot has on (exposure, grade lift, rain, key factor). */
  cutsceneLook(): { exposure: number; lift: GradeLift | null; rain: number | null; key: number } {
    return { exposure: this.exposureScale, lift: this.grade.currentLift, rain: this.rainOverride, key: this.keyScale };
  }

  /**
   * P2-181: a render only lift on the look's exposure (a cutscene shot's `exposure`; 1 is the look's own). Lights stay as
   * they are, so the stealth light level never changes; a region load keeps the lift until it is set back to 1.
   */
  setExposureScale(k: number): void {
    const v = Math.min(2, Math.max(0.5, Number.isFinite(k) ? k : 1));
    if (v === this.exposureScale) return;
    this.exposureScale = v;
    if (this.scene && this.setup && this.rig) this.renderer.toneMappingExposure = this.look.lighting.exposure * v;
  }

  /**
   * Debug (P2B-019 look passes): lays `look` over the scene's region look numbers and sets its AO scale, then applies the
   * variant again (render only: no light, gem or program change). Returns what is in force.
   */
  debugRegionLook(t: { look?: RegionLook; aoScale?: number; exposureBoost?: number } = {}): { look: RegionLook; aoScale: number; exposureBoost: number; envIntensity: number; exposure: number } | null {
    if (!this.setup) return null;
    if (t.look || t.aoScale !== undefined || t.exposureBoost !== undefined) {
      this.setup = { ...this.setup, look: { ...(this.setup.look ?? {}), ...(t.look ?? {}) }, ...(t.aoScale !== undefined ? { aoScale: t.aoScale } : {}), ...(t.exposureBoost !== undefined ? { exposureBoost: t.exposureBoost } : {}) };
      this.gradeFadeNext = 0;
      this.applyVariant(this.variant);
    }
    return { look: this.setup.look ?? {}, aoScale: this.setup.aoScale ?? 1, exposureBoost: this.setup.exposureBoost ?? 1, envIntensity: this.look.lighting.envIntensity, exposure: this.renderer.toneMappingExposure };
  }

  /**
   * Debug: scales the readability fill and rim lights (0 switches them off without hiding them, so no shader recompiles).
   * The stealth light sampling never counts them, and scenarios use this to prove it.
   */
  setReadabilityScale(k: number): number {
    this.readability = Math.max(0, k);
    this.applyReadability();
    return this.readability;
  }

  /** Debug: where the follow lights are and how bright (null without a lighting rig). */
  rigInfo(): { fill: number[]; fillIntensity: number; fillColor: string; rim: number[]; rimIntensity: number; rimColor: string } | null {
    const r = this.rig;
    if (!r) return null;
    const p = (v: THREE.Vector3): number[] => [v.x, v.y, v.z].map((n) => Number(n.toFixed(3)));
    return { fill: p(r.fill.position), fillIntensity: Number(r.fill.intensity.toFixed(3)), fillColor: `#${r.fill.color.getHexString()}`, rim: p(r.rim.position), rimIntensity: Number(r.rim.intensity.toFixed(3)), rimColor: `#${r.rim.color.getHexString()}` };
  }

  private applyReadability(): void {
    if (!this.rig) return;
    this.rig.setReadability(this.look.lighting.fillIntensity * this.readability * this.keyScale, this.look.lighting.rimIntensity * this.readability);
  }

  /**
   * P2B-009: how strongly wet floors mirror now (0..1): the weather's wetness (`reflectWet`: none on a dry or clear look),
   * only in a region whose floor gets wet, never in the flashback. Drives the High SSR and the Medium cards' floor share.
   */
  private reflectK = 0;
  /** Debug pin of the reflection cards (`region('reflections', {cards})`), null: the quality decides. */
  private cardsPin: boolean | null = null;

  private applyPostLook(l: ResolvedLook | null): void {
    this.reflectK = l && !l.flashback ? (this.setup?.reflectFloor ?? (this.setup?.wetFloor ? reflectWet(l.wetness) : 0)) : 0;
    if (!this.post) return;
    this.post.ssr?.setStrength(this.reflectK);
    // AO (P2B-005): off in the flashback's sepia look and in scenes that ask for none (art bench stills).
    this.post.setAoEnabled(this.aoPin ?? (l !== null && !l.flashback && this.setup?.ao !== false));
    this.post.ao?.setIntensity(this.quality.aoIntensity * (this.setup?.aoScale ?? 1));
    if (!l) {
      this.post.setLook({ bloomIntensity: 0.6, bloomThreshold: 0.9, vignette: 0.4, sepia: 0, grain: 0, saturation: 1 });
      return;
    }
    this.post.setLook({
      bloomIntensity: l.lighting.bloomIntensity,
      bloomThreshold: l.lighting.bloomThreshold,
      vignette: l.lighting.vignette,
      sepia: l.flashback ? 1 : 0,
      grain: l.grain,
      // P2B-010: with the grade LUT on, the time's saturation is in the LUT (grades.json `times`), so not applied twice.
      saturation: this.post.lut?.on ? 1 : l.lighting.saturation,
    });
  }

  setQuality(level: QualityLevel): void {
    if (this.quality.level === level) return;
    this.quality = QUALITY_PRESETS[level];
    setTextureQuality(level, this.renderer.capabilities.getMaxAnisotropy());
    assets.refreshAnisotropy();
    this.renderer.setPixelRatio(effectivePixelRatio(window.devicePixelRatio, this.quality, this.size.x, this.size.y, renderScaleFor(this.quality.level)));
    this.renderer.setSize(this.size.x, this.size.y);
    this.post?.dispose();
    this.post = null;
    this.grade.setActive(false); // ensurePost turns it back on with the new stack's LUT (every preset has one, P7-182)
    this.ensurePost(); // builds with the scene and camera already set
    // Rig and rain buffers are sized per preset; the active region is rebuilt by its owner (see RegionRuntime).
    this.applyVariant(this.variant);
  }

  private ensurePost(): void {
    if (this.post || !this.quality.post || !this.scene || !this.camera) return;
    this.post = new PostStack(this.renderer, this.scene, this.camera, this.quality, this.aoOverride, this.gradeOff ? null : this.grade);
    this.grade.setActive(this.post.lut !== null);
    this.post.setSize(this.size.x, this.size.y);
  }

  setSize(w: number, h: number): void {
    this.size.set(w, h);
    this.scaleNow = renderScaleFor(this.quality.level);
    const ratio = effectivePixelRatio(window.devicePixelRatio, this.quality, w, h, this.scaleNow);
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.post?.setSize(w, h);
  }

  /**
   * P2-076: gets a scene not yet shown ready to draw without a long frame. `root` goes into the scene it will be drawn in
   * (`takePrepared` hands that scene to the region load), lit by the lighting rig `setScene` will adopt, so the lights,
   * fog, wetness and environment are the real ones and no material has to switch programs at the swap. Then, a few at a
   * time per frame (a 4 ms budget): three compiles the materials (and `extras`, the player's rat, whose programs depend on
   * the lights; `variants` switch extras to another look, the see-through fade, and return an undo) into a render target
   * (the post pipeline's variant: no tone mapping, linear output); the driver links them in parallel
   * (KHR_parallel_shader_compile); textures upload; every drawable is drawn once into a 1 px target so its buffers upload;
   * the shadow map is allocated. `prepare(scene)` runs first (the occluder dither patch). P2-164: then the whole scene with
   * the extras is drawn twice the way the swap frame draws it (the shadow pass picks a skinned body's depth program with
   * the scene's lights), and it resolves only once a GPU fence says the GPU has worked through all of it.
   */
  /** P7-399: slices run by `precompile` so far (a progress beat: `RegionRuntime.workBeat`). */
  precompileBeats = 0;

  async precompile(root: THREE.Object3D, setup: SceneLookSetup, variant: RegionVariant, extras: ReadonlyArray<THREE.Object3D> = [], variants: ReadonlyArray<() => () => void> = [], prepare?: (scene: THREE.Scene) => void, opts: { programsOnly?: boolean; budgetMs?: number | (() => number); onPhase?: (phase: string) => Promise<void> | void } = {}): Promise<{ programs: number; waited: number; textures: number; meshes: number; frames: number; gpuMs: number; gpuFrames: number; longest: { ms: number; phase: string; draws: number; bytes: number; made: number; slow: number; slowName: string }; bigBuffer: { bytes: number; name: string }; overSlices: string[]; slowDraws: string[]; slowUpload: { ms: number; name: string; size: string; mips: boolean } | null; slowDraw: { ms: number; name: string; phase: string }; slowFirstUse: { ms: number; n: number }; paced: { frames: number; most: number } }> {
    const r = this.renderer;
    this.precompileState = { phase: 'setup' };
    // P7-098: the longest stretch of work between two frames (it is a frame the player feels), and the phase it was in.
    let sliceAt = performance.now();
    // P2B-111: what the slice in progress did (draws, new buffer bytes, programs three made, its slowest draw); the longest
    // slice keeps a copy, so a long one says whether a draw, an upload or a link was in it.
    const progCount = (): number => (r.info as { programs?: unknown[] | null }).programs?.length ?? 0;
    const slice = { draws: 0, bytes: 0, programs: progCount(), slow: 0, slowName: '' };
    const longest = { ms: 0, phase: 'setup', draws: 0, bytes: 0, made: 0, slow: 0, slowName: '' };
    const overSlices: string[] = [];
    let frames = 0;
    // P2B-103: each slice's GPU work is fenced, and the next slice waits (up to 3 frames) until the GPU is through it, so
    // the background work never queues up ahead of the GPU: a sync call (a program's first use) or the game's own frame
    // would wait behind that backlog (166 to 250 ms frames on the trip to the den with other pages on the same GPU).
    const pacer = new GpuPacer(r.getContext(), 3);
    // P7-114: under the loading screen (`budgetMs`) a slice runs on until that much work is done, then gives one frame
    // back (the screen repaints, no long task); `force` yields anyway (a wait on the driver or the GPU needs real frames).
    // P7-108: a function is read at every slice (a retry's build ahead is light while the caught flow's fade is light).
    const budgetOf = (): number => (typeof opts.budgetMs === 'function' ? opts.budgetMs() : (opts.budgetMs ?? 0));
    const frame = async (force = false): Promise<void> => {
      const budget = budgetOf();
      if (budget > 0 && !force && performance.now() - sliceAt < budget) return;
      this.precompileBeats++;
      const ms = performance.now() - sliceAt;
      if (ms > longest.ms) {
        const made = progCount() - slice.programs;
        Object.assign(longest, { ms: Math.round(ms * 10) / 10, phase: String(this.precompileState?.['phase'] ?? '?'), draws: slice.draws, bytes: slice.bytes, made, slow: Math.round(slice.slow * 10) / 10, slowName: slice.slowName });
      }
      if (ms > Math.max(50, budget * 1.5) && overSlices.length < 8) overSlices.push(`${String(this.precompileState?.['phase'] ?? '?')} ${Math.round(ms)} ms (${slice.draws} draws, ${Math.round(slice.bytes / 1024)} KB, slowest ${Math.round(slice.slow)} ms ${slice.slowName})`);
      Object.assign(slice, { draws: 0, bytes: 0, programs: progCount(), slow: 0, slowName: '' });
      frames++;
      pacer.mark();
      await nextFrame();
      await pacer.settle(nextFrame);
      sliceAt = performance.now();
    };
    this.dropPrepared();
    // The extension must be enabled before the compile for `isReady()` to ask the driver (else it is never true).
    const parallel = r.extensions.get('KHR_parallel_shader_compile') !== null;
    const staging = new THREE.Scene();
    staging.add(root);
    const rig = new LightingRig(staging, this.quality.shadowMapSize);
    rig.clearance = this.clearance;
    this.prepared = { root, scene: staging, rig };
    const look = this.lookFor(variant, setup);
    rig.setShadowBounds(setup.shadow);
    rig.apply(look.lighting, true);
    // P7-098: the scene's reflection environment (a PMREM render the first time a kind is used, 10 to 30 ms) in a frame
    // of its own, and the setup after it in the next.
    await frame();
    // P7-258: programs only: an environment already built stands in for the look's own (every kind is the same PMREM size,
    // so the programs are the same); the look's own is made at the swap, as before, not held on the GPU ahead of it.
    const anyEnv = opts.programsOnly ? (this.envs.values().next().value ?? null) : null;
    const envMap = anyEnv ?? this.envFor(setup, look, variant);
    await frame();
    setWetness(staging, look.wetness, { map: envMap, scale: look.lighting.envIntensity });
    prepare?.(staging);
    const camera = this.camera ?? new THREE.PerspectiveCamera();
    await frame();
    // The post pipeline's own input buffer when there is one: the driver keys its pipeline states on the target's
    // formats, and a look alike target left every program's first real draw to the swap frame (about 25 ms). The next
    // frame's render pass clears and redraws it, so drawing into it between frames is harmless. A preset without a post stack
    // (none since P7-182) would draw to the screen: its target is a screen alike (P2B-110, `programTarget`).
    const target = this.programTarget();
    const programs = new Set<{ isReady(): boolean }>();
    const textures = new Set<THREE.Texture>();
    const collect = (mats: Set<THREE.Material>): void => {
      for (const m of mats) {
        // P2B-111: all of the material's programs (a transparent double sided one has a back and a front program).
        for (const p of materialPrograms(r.properties.get(m) as Parameters<typeof materialPrograms<{ isReady(): boolean }>>[0])) programs.add(p);
        for (const v of Object.values(m as unknown as Record<string, unknown>)) if (v && (v as THREE.Texture).isTexture) textures.add(v as THREE.Texture);
      }
    };
    /** Runs `fn` drawing into the 1 px target, the shadow pass off unless `shadow` (the live frames keep theirs). */
    const offscreen = <T>(fn: () => T, shadow = false, into: THREE.WebGLRenderTarget = target): T => {
      const prev = r.getRenderTarget();
      const auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = shadow;
      r.setRenderTarget(into);
      try {
        return fn();
      } finally {
        r.setRenderTarget(prev);
        r.shadowMap.autoUpdate = auto;
      }
    };
    const stillOurs = (): boolean => this.prepared?.scene === staging;
    // One object per material and draw kind (instanced, batched, skinned, points, lines): compiling it compiles that program.
    const reps: THREE.Object3D[] = [];
    const seen = new Set<string>();
    const addReps = (from: THREE.Object3D): void => {
      from.traverse((o) => {
        const d = o as THREE.Mesh;
        if (!(d.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) || !d.material) return;
        const mats = Array.isArray(d.material) ? d.material : [d.material];
        const kind = `${(o as THREE.InstancedMesh).isInstancedMesh ? 'i' : ''}${(o as THREE.SkinnedMesh).isSkinnedMesh ? 's' : ''}${(o as THREE.Points).isPoints ? 'p' : ''}${(o as THREE.Line).isLine ? 'l' : ''}${(o as THREE.BatchedMesh).isBatchedMesh ? 'b' : ''}`;
        const key = `${mats.map((m) => m.uuid).join(',')}|${kind}`;
        if (seen.has(key)) return;
        seen.add(key);
        reps.push(o);
      });
    };
    staging.children.forEach((c) => addReps(c));
    let meshes = 0;
    let waited = 0;
    let uploaded = 0;
    // Lights must not be compiled again from a representative (three would count them twice): reps are drawables only.
    const compileSome = async (list: readonly THREE.Object3D[]): Promise<void> => {
      let i = 0;
      while (i < list.length) {
        if (!stillOurs()) return;
        const t0 = performance.now();
        offscreen(() => {
          while (i < list.length && performance.now() - t0 < 4) {
            const o = list[i++] as THREE.Object3D;
            // P2B-003: the programs without and with the see-through dither's discard (one for unpatched materials),
            // whatever the dither does on the trip now (it is on in a pipe).
            const mats = materialsOf(o);
            collect(withDitherVariant(() => r.compile(o, camera, staging), false, mats));
            collect(withDitherVariant(() => r.compile(o, camera, staging), true, mats));
            ditherWarmed(mats);
          }
        });
        this.precompileState = { phase: 'compile', done: i, of: list.length };
        await frame();
      }
    };
    await compileSome(reps);
    // P7-114: a load under the loading screen moves its bar on between the phases (`onPhase`, after a slice ends).
    const phaseDone = async (phase: string): Promise<void> => {
      if (!opts.onPhase || !stillOurs()) return;
      await opts.onPhase(phase);
      sliceAt = performance.now();
    };
    await phaseDone('compiled');
    const extraReps: THREE.Object3D[] = [];
    seen.clear();
    for (const o of extras) {
      const before = reps.length;
      addReps(o);
      extraReps.push(...reps.splice(before));
    }
    // The extras take this scene's reflection environment and wetness while they are compiled and drawn for it (their
    // programs depend on it), and get the current scene's back in the same turn, before any frame draws them there.
    const env = envMap;
    // P3-038: the extras' unlit materials (the dust puffs, the noise ring) go back to their live program after each turn
    // in the staging scene (`keepUnlitPrograms`): three would leave them on this scene's, not linked yet, for the live frame.
    const extraMats = new Set<THREE.Material>();
    for (const o of extras) o.traverse((c) => materialsOf(c).forEach((m) => extraMats.add(m)));
    const stateOf = (m: THREE.Material): ProgramState => r.properties.get(m) as ProgramState;
    const asTarget = (fn: () => void): void => {
      for (const o of extras) setWetness(o, look.wetness, { map: env, scale: look.lighting.envIntensity });
      try {
        keepUnlitPrograms(extraMats, stateOf, fn);
      } finally {
        if (this.setup) {
          const here = this.envFor(this.setup, this.look, this.variant);
          for (const o of extras) setWetness(o, this.look.wetness, { map: here, scale: this.look.lighting.envIntensity });
        }
      }
    };
    for (const v of [null, ...variants]) {
      if (!stillOurs()) break;
      const undo = v ? v() : null;
      try {
        asTarget(() =>
          offscreen(() => {
            for (const o of extraReps) collect(r.compile(o, camera, staging));
          }),
        );
      } finally {
        undo?.();
      }
      await frame();
    }
    // Every drawable of the region, for the depth capture and the geometry pass below (an object that draws something itself
    // first, a planar reflection, is left to its first frame). All hidden from here on; each pass shows one at a time.
    const list: THREE.Object3D[] = [];
    root.traverse((o) => {
      const d = o as THREE.Mesh;
      if ((d.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) && o.onBeforeRender === THREE.Object3D.prototype.onBeforeRender) list.push(o);
    });
    const shown = list.map((o) => o.visible);
    const culled = list.map((o) => o.frustumCulled);
    // P2B-103: the buffers counted against a slice's upload budget (each once, in the depth capture or the geometry pass).
    const uploadSeen = new Set<unknown>();
    const bigBuffer = { bytes: 0, name: '' };
    const slowDraws: string[] = [];
    const slowDraw = { ms: 0, name: '', phase: '' };
    const timeDraw = (o: THREE.Object3D, phase: string, fn: () => void): void => {
      const d0 = performance.now();
      fn();
      const ms = performance.now() - d0;
      slice.draws++;
      if (ms > slice.slow) Object.assign(slice, { slow: ms, slowName: o.name || (o.parent?.name ?? o.type) });
      // P2B-111: a draw over 3 ms says what it was (a program first used in the draw is the usual cause).
      if (ms > 3 && slowDraws.length < 12) {
        const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        const m = materialsOf(o)[0] as THREE.Material | undefined;
        slowDraws.push(`${phase} #${list.indexOf(o)}/${slice.draws - 1} ${Math.round(ms * 10) / 10} ${o.name || '?'}<${o.parent?.name ?? ''} ${o.type} v${g?.attributes['position']?.count ?? 0} i${g?.index?.count ?? 0} ${m?.type ?? ''}:${m?.name ?? ''} cs${o.castShadow ? 1 : 0} tr${m?.transparent ? 1 : 0} side${m?.side ?? '-'}${(o as THREE.InstancedMesh).isInstancedMesh ? ` n${(o as THREE.InstancedMesh).count}` : ''}`);
      }
      if (ms > slowDraw.ms) Object.assign(slowDraw, { ms: Math.round(ms * 10) / 10, name: o.name || (o.parent?.name ?? o.type), phase });
    };
    for (const o of list) o.visible = false;
    const restore = (): void =>
      list.forEach((o, k) => {
        o.visible = shown[k] as boolean;
        o.frustumCulled = culled[k] as boolean;
      });
    // P7-258: `programsOnly` (a cutscene's look ahead with no memory for a second region's textures): the programs are
    // compiled, linked and used once, but no texture, buffer or shadow map is uploaded; the swap's warm up does that.
    const uploads = opts.programsOnly !== true;
    try {
      // P2-169 attempt 2: the shadow pass's depth programs (the region's casters and the extras, with this scene's lights)
      // made now and linked in parallel with the rest, not in the shadow pass of the geometry draws below, where their first
      // use waited on the driver (67 ms in one frame of the trip to the den under load). The capture draws nothing; three
      // uploads each caster's buffers on the way (a few per frame, as the geometry pass did).
      const depthUses = new Map<string, DepthUse>();
      const capture = (render: () => void): void => captureShadowDepth(r as unknown as CaptureRenderer, render, depthUses);
      let i = uploads ? 0 : list.length;
      while (i < list.length && stillOurs()) {
        const t0 = performance.now();
        let bytes = 0;
        offscreen(() => {
          // P2B-103: also at most UPLOAD_BYTES_PER_SLICE of new buffers a slice (the first object always goes).
          while (i < list.length && performance.now() - t0 < 4 && bytes < UPLOAD_BYTES_PER_SLICE) {
            const o = list[i] as THREE.Object3D;
            if (shown[i]) {
              const nb = newGeometryBytes(o, uploadSeen, bigBuffer);
              bytes += nb;
              slice.bytes += nb;
              o.visible = true;
              o.frustumCulled = false;
              try {
                timeDraw(o, 'depth', () => capture(() => r.render(staging, camera)));
              } finally {
                o.visible = false;
              }
            }
            i++;
          }
        }, true);
        this.precompileState = { phase: 'depth', captured: depthUses.size, done: i, of: list.length };
        await frame();
      }
      for (const v of [null, ...variants]) {
        if (!stillOurs() || extras.length === 0 || !uploads) break;
        const undo = v ? v() : null;
        const back = extras.map((o) => ({ o, parent: o.parent }));
        try {
          for (const { o } of back) staging.add(o);
          asTarget(() => offscreen(() => capture(() => r.render(staging, camera)), true));
        } finally {
          for (const { o, parent } of back) {
            if (parent) parent.add(o);
            else o.removeFromParent();
          }
          undo?.();
        }
      }
      const uses = [...depthUses.values()];
      let u = 0;
      while (u < uses.length && stillOurs()) {
        const t0 = performance.now();
        // Into a plain target (no tone mapping, linear), as the shadow pass draws: Low's screen alike target is not one.
        offscreen(() => {
          while (u < uses.length && performance.now() - t0 < 4) collect(new Set([compileShadowDepth(r, uses[u++] as DepthUse, camera, staging)]));
        }, false, this.quality.post ? target : this.plainTarget());
        this.precompileState = { phase: 'depth', captured: uses.length, compiled: u };
        await frame();
      }
    } catch (e) {
      restore();
      throw e;
    }
    await phaseDone('depth');
    this.precompileState = { phase: 'programs', programs: programs.size, textures: textures.size, parallel };
    for (let i = 0; i < (parallel ? 600 : 0) && stillOurs(); i++) {
      let left = 0;
      // A program released meanwhile never reports ready: skip it.
      for (const p of programs) if ((p as { program?: unknown }).program !== undefined && !p.isReady()) left++;
      this.precompileState = { phase: 'programs', programs: programs.size, notReady: left, waited, textures: textures.size, parallel };
      if (left === 0) break;
      waited++;
      await frame(true);
    }
    // P2B-103: each program's first use (three reads its link status, info logs, uniforms and attributes: sync calls that
    // wait for the GPU process) here, a few a frame, each slice after the GPU is through the last one. In the geometry pass
    // below, the first draws did it, behind that pass's uploads and draws (the 141 to 233 ms slices).
    const firstUse = [...programs].filter((p) => (p as { program?: unknown }).program !== undefined) as unknown as Array<{ getUniforms(): unknown; getAttributes(): unknown }>;
    const slowFirstUse = { ms: 0, n: 0 };
    for (let k = 0; k < firstUse.length && stillOurs(); ) {
      const t0 = performance.now();
      while (k < firstUse.length && performance.now() - t0 < 4) {
        const p = firstUse[k++] as { getUniforms(): unknown; getAttributes(): unknown };
        const u0 = performance.now();
        p.getUniforms();
        p.getAttributes();
        slowFirstUse.ms = Math.max(slowFirstUse.ms, Math.round((performance.now() - u0) * 10) / 10);
        slowFirstUse.n++;
      }
      this.precompileState = { phase: 'first use', done: k, of: firstUse.length };
      await frame();
    }
    await phaseDone('programs');
    this.precompileState = { phase: 'textures', programs: programs.size, waited, textures: textures.size };
    let slowUpload: { ms: number; name: string; size: string; mips: boolean } | null = null;
    for (const t of uploads ? textures : []) {
      if (!stillOurs()) break;
      if ((t as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture || !t.image) continue;
      // P3-044: this list was made frames ago: a texture the registry released since (a region swept meanwhile) is skipped.
      if (isReleasedTexture(t)) continue;
      if ((r.properties.get(t) as { __version?: number }).__version === t.version) continue;
      // An image not decoded yet is decoded off the main thread first: a big one decoded inside the upload took 140 ms.
      const img = t.image as { decode?: () => Promise<void> } | null;
      if (img && typeof img.decode === 'function') {
        await img.decode().catch(() => undefined);
        sliceAt = performance.now();
      }
      if (!stillOurs()) break;
      const u0 = performance.now();
      r.initTexture(t);
      const ums = performance.now() - u0;
      const im = t.image as { width?: number; height?: number } | null;
      if (ums > (slowUpload?.ms ?? 0)) slowUpload = { ms: Math.round(ums * 10) / 10, name: t.name || (t as { userData: { id?: string } }).userData.id || t.uuid.slice(0, 8), size: `${im?.width ?? '?'}x${im?.height ?? '?'}`, mips: t.generateMipmaps };
      uploaded++;
      await frame();
    }
    await phaseDone('textures');
    // Geometry: every drawable drawn once, a few per frame, with the shadow pass on (the rig's shadow map is allocated and
    // each caster gets its depth draw state), so buffers upload and draw states exist before the swap frame.
    try {
      let i = uploads ? 0 : list.length;
      while (i < list.length && stillOurs()) {
        const t0 = performance.now();
        let bytes = 0;
        offscreen(() => {
          while (i < list.length && performance.now() - t0 < 4 && bytes < UPLOAD_BYTES_PER_SLICE) {
            const o = list[i] as THREE.Object3D;
            if (shown[i]) {
              const nb = newGeometryBytes(o, uploadSeen, bigBuffer);
              bytes += nb;
              slice.bytes += nb;
              o.visible = true;
              o.frustumCulled = false;
              const mats = materialsOf(o);
              timeDraw(o, 'geometry', () => {
                withDitherVariant(() => r.render(staging, camera), false, mats);
                withDitherVariant(() => r.render(staging, camera), true, mats);
              });
              o.visible = false;
              meshes++;
            }
            i++;
          }
        }, true);
        this.precompileState = { phase: 'geometry', drawn: meshes, of: list.length };
        await frame();
      }
      // The extras (the player's rat) drawn once in this scene too, plain and in each variant, so their programs' first use
      // (three reads the link log then) is not in the swap frame. Borrowed from their scene and given back in the same turn.
      if (stillOurs() && extras.length > 0 && uploads) {
        for (const v of [null, ...variants]) {
          const undo = v ? v() : null;
          const back = extras.map((o) => ({ o, parent: o.parent }));
          try {
            // The region's drawables are all hidden at this point (the geometry pass above), so only the extras draw.
            for (const { o } of back) staging.add(o);
            asTarget(() => offscreen(() => r.render(staging, camera)));
          } finally {
            for (const { o, parent } of back) {
              if (parent) parent.add(o);
              else o.removeFromParent();
            }
            undo?.();
          }
          await frame();
          if (!stillOurs()) break;
        }
      }
      // P2-164: the whole scene drawn as the swap frame will draw it (every drawable, the extras, the shadow pass), twice. The
      // shadow pass keeps a depth program until a caster with other flags comes (three does not re-pick it when the lights
      // change), and picks the next one with the lights of the scene's previous draw: drawn alone above, a skinned body (the
      // rat, a guard) got the depth program of the scene the game was showing, and the right one compiled in the swap frame.
      if (stillOurs() && uploads) {
        const back = extras.map((o) => ({ o, parent: o.parent }));
        list.forEach((o, k) => {
          o.visible = shown[k] as boolean;
          o.frustumCulled = false;
        });
        try {
          for (const { o } of back) staging.add(o);
          for (let n = 0; n < 2; n++) asTarget(() => offscreen(() => r.render(staging, camera), true));
        } finally {
          for (const { o, parent } of back) {
            if (parent) parent.add(o);
            else o.removeFromParent();
          }
        }
        await frame();
      }
    } finally {
      restore();
    }
    // P2-164: ready only once the GPU has worked through all of the above (uploads, links, the draws). Under a busy GPU the
    // backlog was still running at the swap, and the first frame of the new region waited behind it on the black.
    this.precompileState = { phase: 'gpu', programs: programs.size, waited, textures: uploaded, meshes, frames };
    const gpu = stillOurs() ? await waitGpuIdle(r.getContext(), () => frame(true), 120, stillOurs) : { frames: 0, ms: 0, signalled: false };
    pacer.drop();
    const paced = { frames: pacer.waited, most: pacer.most };
    this.precompileState = { phase: 'done', programs: programs.size, waited, textures: uploaded, meshes, frames, gpuMs: gpu.ms, gpuFrames: gpu.frames, gpuIdle: gpu.signalled, longest, bigBuffer, overSlices, slowDraws, slowUpload, slowDraw, slowFirstUse, paced };
    return { programs: programs.size, waited, textures: uploaded, meshes, frames, gpuMs: gpu.ms, gpuFrames: gpu.frames, longest, bigBuffer, overSlices, slowDraws, slowUpload, slowDraw, slowFirstUse, paced };
  }

  /**
   * P2-076: gets the programs of `objects` (a new player's rat, plain and in each `variants` look) for the current scene
   * now, in the variant the live frames draw (`programTarget`). Called before the old rat's materials are
   * disposed: three frees a program with its last material, and the new rat would have compiled the same programs again.
   */
  holdPrograms(objects: readonly THREE.Object3D[], variants: ReadonlyArray<() => () => void> = []): void {
    const scene = this.scene;
    const camera = this.camera;
    if (!scene || !camera) return;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.programTarget());
    try {
      for (const v of [null, ...variants]) {
        const undo = v ? v() : null;
        try {
          for (const o of objects) r.compile(o, camera, scene);
        } finally {
          undo?.();
        }
      }
    } finally {
      r.setRenderTarget(prev);
    }
  }

  /** The scene `precompile` lit for a root not shown yet, its root and rig (adopted by `setScene` through `takePrepared`). */
  private prepared: { root: THREE.Object3D; scene: THREE.Scene; rig: LightingRig } | null = null;
  private adoptRig: LightingRig | null = null;

  /** P2-076: the scene `precompile` made ready for `root` (the region load draws that one), or null. */
  takePrepared(root: THREE.Object3D): THREE.Scene | null {
    const p = this.prepared;
    if (!p || p.root !== root || root.parent !== p.scene) {
      this.dropPrepared();
      return null;
    }
    this.prepared = null;
    this.adoptRig = p.rig;
    return p.scene;
  }

  /** Frees a prepared scene nobody drew (a trip cut short): its rig; the root goes back to its owner. */
  dropPrepared(): void {
    const p = this.prepared;
    if (!p) return;
    this.prepared = null;
    if (p.root.parent === p.scene) p.scene.remove(p.root);
    p.rig.dispose();
  }

  private compileTarget: THREE.WebGLRenderTarget | null = null;
  private screenTarget: THREE.WebGLRenderTarget | null = null;

  /**
   * Where programs are compiled and drawn ahead (`precompile`, `holdPrograms`, the dither warm ups): the target the live
   * frames draw into, so the programs (three keys them on tone mapping and output colour space) and the driver's pipeline
   * states (keyed on the target's formats) are the ones the next frame uses. With a post stack that is its input buffer
   * (no tone mapping, linear output, half float). P2B-110: a preset without a post stack (Low until P7-182) draws straight to the screen (ACES
   * tone mapping, sRGB output, an 8 bit canvas), so it gets `screenAlikeTarget`; the half float target compiled every
   * program in the post variant, and the first Low frame after a hand over compiled the region's real ones (170 to 200 ms).
   */
  private programTarget(): THREE.WebGLRenderTarget {
    if (this.post) return this.post.composer.inputBuffer;
    if (!this.quality.post) return (this.screenTarget ??= screenAlikeTarget());
    return this.plainTarget();
  }

  /** A 1 px half float target: programs compiled into it have no tone mapping and linear output (the shadow pass's). */
  private plainTarget(): THREE.WebGLRenderTarget {
    return (this.compileTarget ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  }
  /** Debug: where the last `precompile` is. */
  precompileState: Record<string, unknown> | null = null;

  /**
   * Pays the first-draw cost now instead of in the first frames the player sees: draws the scene once through the real
   * pipeline (post passes included), so shaders compile and textures and buffers upload here. Without it the first frame
   * after a region load took 130 to 750 ms, longer than the fixed-step loop's 250 ms clamp, so held input in that window
   * simulated less time than the wall clock said (the test_room_walk and talk focus flakes).
   * Not `renderer.compileAsync`: it compiles the plain screen variants (tone mapped), which the post pipeline never uses,
   * and those extra programs made the `programs` leak count flip by one between runs.
   */
  /** P7-270: the scene and its visible lights at the last full `warm` (a later light change recompiles every program). */
  private warmedFor = '';

  /** The scene's identity and its visible lights by kind and shadow, the part of a program's key a staged actor can change. */
  private lightKey(): string {
    const scene = this.scene;
    if (!scene) return '';
    let k = scene.uuid;
    scene.traverseVisible((o) => {
      const l = o as THREE.Light;
      if (l.isLight) k += `|${l.type}${l.castShadow ? 's' : ''}`;
    });
    return k;
  }

  /**
   * P7-270: makes the programs of objects just added to the live scene (a cutscene's staged human on the cut that brought
   * him in) without the full warm up again: both dither variants of their own materials, then one ordinary frame for their
   * shadow depth programs. A light shown or hidden since the last full warm (a carrier light) changed every program's key:
   * then the full `warm` runs, as before.
   */
  warmObjects(objects: readonly THREE.Object3D[]): 'objects' | 'full' | 'none' {
    if (!this.scene || !this.camera) return 'none';
    if (this.lightKey() !== this.warmedFor) {
      this.warm();
      return 'full';
    }
    if (objects.length === 0) return 'none';
    const mats = new Set<THREE.Material>();
    for (const o of objects) {
      o.traverse((c) => {
        const m = (c as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (m) for (const x of Array.isArray(m) ? m : [m]) mats.add(x);
      });
    }
    // P7-305 attempt 3: the variant not in use first and the one in use last (see `warm`).
    const liveOn = ditherVariant();
    withDitherVariant(() => this.holdPrograms(objects), !liveOn, mats);
    withDitherVariant(() => this.holdPrograms(objects), liveOn, mats);
    this.render(0, this.simTime);
    return 'objects';
  }

  /**
   * P7-305 attempt 3: draws one whole frame from another camera pose (a cutscene's next shot), then puts the camera back;
   * the frame on screen is drawn after it in the same task, so this one is never shown. Whatever that view needs first
   * (programs, uploads, first draws of a pipeline) is made now instead of on the frame of the cut. Returns its ms.
   */
  prewarmView(pose: { pos: readonly [number, number, number]; target: readonly [number, number, number]; fov: number }): number {
    const cam = this.camera;
    if (!cam || !this.scene || this.lostAt !== null || this.renderer.getContext().isContextLost()) return 0;
    const t0 = performance.now();
    const pos = cam.position.clone();
    const quat = cam.quaternion.clone();
    const fov = cam.fov;
    const up = cam.up.clone();
    try {
      cam.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
      cam.up.set(0, 1, 0);
      cam.lookAt(pose.target[0], pose.target[1], pose.target[2]);
      cam.fov = pose.fov;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      // The inner draw only: the after render callbacks (a freeze frame's copy) wait for the frame that is shown.
      this.renderInner(0, this.simTime);
    } finally {
      cam.position.copy(pos);
      cam.quaternion.copy(quat);
      cam.up.copy(up);
      cam.fov = fov;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
    }
    return performance.now() - t0;
  }

  warm(): void {
    this.warmedFor = this.lightKey();
    // Frustum culling off for this one frame: three only compiles the programs of what is in view, so a lamp or prop behind the
    // camera used to compile on first sight (the region_leak_nav flake: `programs` 35 or 36 depending on where the camera looked).
    const culled: THREE.Object3D[] = [];
    this.scene?.traverse((o) => {
      if (o.frustumCulled && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) {
        o.frustumCulled = false;
        culled.push(o);
      }
    });
    // P2B-009: the SSR's passes drawn in the warm up whatever the weather, so a wet look later compiles nothing.
    this.post?.ssr?.setForced(true);
    try {
      // P2B-003: once without and once with the see-through dither's discard, whatever the dither does now, so neither
      // its first use nor its end compiles anything. P7-305 attempt 3: the variant not in use first, the one in use last.
      // The first flip marks every patched material for an update, so the second pass compiles the variant in use with the
      // lights now; in the old order (off, then on) an unlit material (no light check in three) kept a program made under
      // other lights and made the one in use only on its first draw in view (sg_street_end_brick at 5.4 s of the opening).
      const liveOn = ditherVariant();
      withDitherVariant(() => this.render(0, this.simTime), !liveOn);
      withDitherVariant(() => this.render(0, this.simTime), liveOn);
      ditherWarmed();
      // P4-092: the glare's occlusion targets and program, which otherwise come with the first lamp on screen.
      this.post?.glare?.vis.warm(this.renderer);
    } finally {
      for (const o of culled) o.frustumCulled = true;
      this.post?.ssr?.setForced(false);
    }
  }

  /** P7-227: listens for the context loss and restore (the game's note, pause and reload fallback). */
  onContext(cb: (e: 'lost' | 'restored') => void): void {
    this.contextListeners.push(cb);
  }

  /** P7-227: the WebGL context is lost now (the canvas is blank until the browser restores it). */
  get contextLost(): boolean {
    return this.lostAt !== null;
  }

  /**
   * P7-227: after three rebuilt its state on a restored context. Textures, buffers and programs upload again on their own;
   * what was drawn once into a render target is empty now: the PMREM reflection environments are baked again and handed to
   * the scene's materials (as a look change does), and the shadow maps are marked for a redraw.
   */
  private contextRestored(): void {
    const t0 = performance.now();
    this.restorePending = false;
    this.envs.clear();
    // Debug (negative control): `gfxrebake=0` leaves the environments empty, so the restored frame must differ.
    const skip = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfxrebake') === '0';
    if (this.scene && this.setup && !skip) {
      const env = this.envFor(this.setup, this.look, this.variant);
      setWetness(this.scene, this.look.wetness, { map: env, scale: this.look.lighting.envIntensity });
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.restores++;
    this.lastRestoreMs = Math.round(performance.now() - t0);
  }

  /** Per render frame. `dt` in seconds of real time, `simTime` the interpolated sim clock. */
  /** P7-249: the scene the render loop draws now (null before any `setScene`). */
  get currentScene(): THREE.Scene | null {
    return this.scene;
  }

  /** Draws one frame; returns whether anything was drawn (P7-249: the frame truth log counts drawn frames). */
  render(dt: number, simTime: number): boolean {
    // P7-227: nothing can be drawn on a lost context (and a frame copied from it is blank): wait for the restore.
    if (this.lostAt !== null || this.renderer.getContext().isContextLost()) return false;
    if (this.restorePending) this.contextRestored();
    // P7-227: a NaN or infinite exposure draws a black frame: never let one through.
    if (!Number.isFinite(this.renderer.toneMappingExposure)) {
      this.badExposure++;
      if (this.badExposure === 1) console.warn('[gfx] non finite exposure reset');
      const e = this.look.lighting.exposure * this.exposureScale;
      this.renderer.toneMappingExposure = Number.isFinite(e) ? e : 1;
    }
    const t0 = performance.now();
    const drawn = this.renderInner(dt, simTime);
    // P2-182: callbacks that need the frame just drawn (the freeze frame copies the canvas in this same task).
    if (drawn && this.afterRender.length > 0) {
      const list = this.afterRender;
      this.afterRender = [];
      for (const cb of list) cb(this.renderer.domElement);
    }
    // Debug (P2-076): the wall ms of the last 120 renders, newest last (`region('renderTimes')`).
    this.renderTimes.push(Math.round((performance.now() - t0) * 10) / 10);
    if (this.renderTimes.length > 120) this.renderTimes.shift();
    return drawn;
  }

  readonly renderTimes: number[] = [];

  private afterRender: Array<(canvas: HTMLCanvasElement) => void> = [];

  /**
   * P2-182: calls `cb` right after the next frame is drawn, in the same task (the drawing buffer still holds the frame, so
   * the canvas can be copied). Returns a cancel function.
   */
  afterNextRender(cb: (canvas: HTMLCanvasElement) => void): () => void {
    this.afterRender.push(cb);
    return () => {
      this.afterRender = this.afterRender.filter((x) => x !== cb);
    };
  }

  private renderInner(dt: number, simTime: number): boolean {
    const scene = this.scene;
    const camera = this.camera;
    if (!scene || !camera) return false;
    this.simTime = simTime;
    // P2B-026: flickers hold steady and sweeps only fade with the no flashing setting or reduced motion (the regions read it).
    lightMotionCalm.on = !this.lightningEnabled || this.reducedMotion;
    // P2B-027: the wind follows the live weather (a weather change eases it), halves with reduced motion, steps at 30 Hz on Low.
    windEnv.weather = this.variant.weather;
    windEnv.reduced = this.reducedMotion;
    windEnv.low = this.quality.level === 'low';
    this.updateLightning(dt);
    this.rig?.follow(camera);
    this.rain?.update(simTime, camera);
    this.lensCamera = camera.position;
    const gateWeave = this.look.flashback && this.setup !== null;
    if (gateWeave) {
      const s = this.size;
      const ox = Math.sin(simTime * 9.1) * 1.4 + Math.sin(simTime * 23.7) * 0.6;
      const oy = Math.sin(simTime * 7.3 + 1) * 1.1;
      camera.setViewOffset(s.x, s.y, ox, oy, s.x, s.y);
    }
    // P2B-003: a place that asked for another render scale (the den hub on High) gets it on its next frame.
    if (renderScaleFor(this.quality.level) !== this.scaleNow) this.setSize(this.size.x, this.size.y);
    this.warmDitherVariants(scene, camera);
    // P2B-009 reflection cards (Medium; High under its SSR): levels, visibility from the camera and the floor's wetness.
    camera.getWorldPosition(this.camScratch);
    const cardGain = this.cardsPin === false || this.quality.reflections === 'none' ? 0 : this.quality.reflections === 'ssr' ? CARD_GAIN_UNDER_SSR : 1;
    updateReflectionCards(scene, this.camScratch, dt, this.reflectK, this.setup?.wetFloor ? this.reflectK : 1, cardGain, this.clearance);
    // P2B-024: light shafts and dust motes (the post effect and each region's mote draw), on the sim clock.
    const fog = scene.fog as THREE.FogExp2 | null;
    updateVolumes(scene, camera, this.post?.volumes ?? null, {
      dt,
      time: simTime,
      quality: this.quality,
      exposure: this.renderer.toneMappingExposure,
      fogDensity: fog && fog.isFogExp2 ? fog.density : 0,
      calm: !this.lightningEnabled,
      pin: this.volumesPin,
      occ: occluderLine(),
      bufferHeight: this.renderer.getDrawingBufferSize(this.bufScratch).y,
      moteDepth: this.post?.moteDepth() ?? null,
    });
    // P2B-032: glare on the brightest lamps (and the low sun) on screen, occlusion tested on the scene depth.
    updateGlare(scene, camera, this.post?.glare ?? null, {
      dt,
      quality: this.quality,
      exposure: this.renderer.toneMappingExposure,
      fogDensity: fog && fog.isFogExp2 ? fog.density : 0,
      calm: !this.lightningEnabled || this.reducedMotion,
      pin: this.glarePin,
    });
    // P2B-025: the region's drips and steam (one draw each, capped by the preset) and the drops on the lens.
    updateAtmosphere(scene, camera, {
      time: simTime,
      dt,
      quality: this.quality,
      variant: this.variant,
      calm: !this.lightningEnabled,
      exposure: this.renderer.toneMappingExposure,
      rigLights: this.rig ? [this.rig.hemi, this.rig.key] : [],
      bufferHeight: this.renderer.getDrawingBufferSize(this.bufScratch).y,
    });
    // P3-007: gas, smoke and heat cues (the region runtime's hazard views), lit by the same lights as the steam.
    updateHazardViews(scene, camera, { time: atmosphereClock.hold ?? simTime, dt, exposure: this.renderer.toneMappingExposure, calm: !this.lightningEnabled, rigLights: this.rig ? [this.rig.hemi, this.rig.key] : [] });
    this.updateLens(dt, atmosphereClock.hold ?? simTime);
    // P2B-010: the grade fade runs on the sim clock (a held sim holds it, so shots repeat); a clock reset counts as no time.
    this.grade.update(this.gradeSim === null ? 0 : simTime - this.gradeSim, this.post?.lut ?? null);
    this.gradeSim = simTime;
    this.renderer.info.reset();
    // Debug (P2B-003, `region('gpuStress', {n})`): the frame drawn n times, so the GPU runs flat out at its top clock and
    // `debug.perf` GPU ms over n is what one frame costs (at 60 fps a light frame lets the GPU clock down and its ms say little).
    for (let i = 1; i < this.gpuStress; i++) {
      beginReflectionFrame();
      if (this.post) this.post.render(0);
      else this.renderer.render(scene, camera);
    }
    beginReflectionFrame();
    if (this.post) this.post.render(dt);
    else this.renderer.render(scene, camera);
    if (gateWeave) camera.clearViewOffset();
    return true;
  }

  /**
   * P2B-003: materials patched after the load (guards, cats, mission props) get the see-through dither's discard program
   * compiled a couple per frame, in the post pipeline's variant, so the dither's first use does not compile them.
   */
  private warmDitherVariants(scene: THREE.Scene, camera: THREE.Camera): void {
    const list = takeDitherWarmups(2, scene);
    if (list.length === 0) return;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.programTarget());
    try {
      for (const { material, object } of list) {
        withDitherVariant(() => r.compile(object, camera, scene), false, [material]);
        withDitherVariant(() => r.compile(object, camera, scene), true, [material]);
        ditherWarmed([material]);
      }
    } finally {
      r.setRenderTarget(prev);
    }
  }

  private updateLightning(dt: number): void {
    if (!this.rig || !this.look.lightning || !this.lightningEnabled) {
      this.flash = 0;
      return;
    }
    this.nextFlash -= dt;
    if (this.nextFlash <= 0) {
      this.flash = 1;
      this.nextFlash = 4 + ((Math.sin(this.simTime * 12.9898) * 43758.5453) % 1 + 1) % 1 * 9;
    }
    this.flash = Math.max(0, this.flash - dt * 4.5);
    const f = this.flash * this.flash;
    const l = this.look.lighting;
    this.rig.hemi.intensity = l.hemiIntensity + f * 5;
    this.rig.key.intensity = l.keyIntensity * (this.look.variant.weather === 'storm' ? 0.65 : 1) + f * 4;
  }

  /** Lamp flicker etc: call from a region's update with a 0..1 multiplier. */
  refreshPracticals(flicker: number): void {
    if (this.setup) applyPracticals(this.setup.practicals, this.look.lighting.practicals, flicker);
  }

  private teardownRig(): void {
    this.rig?.dispose();
    this.rig = null;
    if (this.rain) {
      this.rain.group.parent?.remove(this.rain.group);
      this.rain.dispose();
      this.rain = null;
    }
  }

  dispose(): void {
    this.teardownRig();
    this.dropPrepared();
    this.compileTarget?.dispose();
    this.screenTarget?.dispose();
    this.post?.dispose();
    for (const t of this.envs.values()) t.dispose();
    this.renderer.dispose();
  }
}

/** Resolves on the next animation frame (or a short timeout where there is none). */
const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });

const WHITE = new THREE.Color(1, 1, 1);
