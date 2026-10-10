import * as THREE from 'three';
import { buildEnvironment, type EnvKind } from './environment';
import { LightingRig, type ShadowBounds } from './lightingRig';
import { applyPracticals, setWetness, type Practical } from './materials';
import { PostStack } from './post';
import { beginReflectionFrame } from './puddle';
import { QUALITY_PRESETS, effectivePixelRatio, type QualityLevel, type QualityPreset } from './quality';
import { DEFAULT_VARIANT, indoorLook, resolveLook, type RegionVariant, type ResolvedLook } from './look';
import { RainFx } from './weather';

/** What a scene needs from the render system besides its objects. */
export interface SceneLookSetup {
  practicals: Practical[];
  shadow: ShadowBounds;
  groundY: number;
  /** Windowless interior: no rain, room light instead of sky light (see `indoorLook`). */
  indoor?: boolean;
  /** Reflection environment for wet and metal surfaces; default: neon at night, overcast by day (`interior` for kitchens). */
  env?: EnvKind;
  /**
   * Region multiplier on the night exposure of its look (render only: the stealth light sampler reads the hemisphere and the
   * key, never the exposure, so this cannot make the rat easier to see). The den uses it to clear the readability WARN line.
   */
  exposureBoost?: number;
  /**
   * Region rim light at night (render only, like the exposure): a colour for the follow rim light and a factor on its
   * intensity. The den's candle rim (P2-114): Haru gets a warm edge from behind instead of the street's cool one.
   */
  rim?: { color: number; scale: number };
}

/**
 * Owns the WebGL renderer, the post stack, and (for regions) the lighting rig, rain and wet-material state.
 * Scenes without a look setup (the P0 test scene) are just rendered through the post stack.
 */
export class RenderSystem {
  readonly renderer: THREE.WebGLRenderer;
  quality: QualityPreset;
  variant: RegionVariant = { ...DEFAULT_VARIANT };
  look: ResolvedLook = resolveLook(DEFAULT_VARIANT);
  /** Accessibility switch for the storm flash. */
  lightningEnabled = true;

  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private post: PostStack | null = null;
  private rig: LightingRig | null = null;
  private rain: RainFx | null = null;
  private setup: SceneLookSetup | null = null;
  private envs = new Map<EnvKind, THREE.Texture>();
  private simTime = 0;
  private flash = 0;
  private nextFlash = 6;
  private size = new THREE.Vector2(1, 1);

  constructor(parent: HTMLElement, level: QualityLevel) {
    this.quality = QUALITY_PRESETS[level];
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(effectivePixelRatio(window.devicePixelRatio, this.quality, window.innerWidth, window.innerHeight));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false; // multi-pass frames: count the whole frame, reset manually in render()
    parent.appendChild(this.renderer.domElement);
  }

  /** Switches the scene being rendered. `setup` is given for regions (lighting rig, rain, wetness); null for plain scenes. */
  setScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera, setup: SceneLookSetup | null): void {
    this.teardownRig();
    this.scene = scene;
    this.camera = camera;
    this.setup = setup;
    this.ensurePost();
    this.post?.setScene(scene, camera);
    if (setup) {
      this.rig = new LightingRig(scene, this.quality.shadowMapSize);
      this.rig.clearance = this.clearance;
      this.rig.setShadowBounds(setup.shadow);
      this.rain = new RainFx(this.quality.rainStreaks, this.quality.rainSplashes, setup.groundY);
      scene.add(this.rain.group);
    } else {
      this.applyPostLook(null);
      this.renderer.toneMappingExposure = 1;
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

  applyVariant(variant: RegionVariant): void {
    this.variant = variant;
    this.look = resolveLook(variant);
    if (this.setup?.indoor) this.look = indoorLook(this.look);
    const boost = this.setup?.exposureBoost;
    if (boost && boost !== 1 && variant.time !== 'day') this.look = { ...this.look, lighting: { ...this.look.lighting, exposure: this.look.lighting.exposure * boost } };
    const rim = this.setup?.rim;
    if (rim && variant.time !== 'day' && !this.look.flashback) this.look = { ...this.look, lighting: { ...this.look.lighting, rimColor: rim.color, rimIntensity: this.look.lighting.rimIntensity * rim.scale } };
    if (!this.scene || !this.setup || !this.rig) return;
    const l = this.look;
    this.rig.apply(l.lighting, true);
    this.applyReadability();
    const envKind: EnvKind = this.setup.env ?? (l.flashback || variant.time === 'day' ? 'overcast' : 'neon');
    let env = this.envs.get(envKind);
    if (!env) {
      env = buildEnvironment(this.renderer, envKind);
      this.envs.set(envKind, env);
    }
    setWetness(this.scene, l.wetness, { map: env, scale: l.lighting.envIntensity });
    applyPracticals(this.setup.practicals, l.lighting.practicals);
    this.renderer.toneMappingExposure = l.lighting.exposure;
    const rainTint = variant.time === 'day' || l.flashback ? 0x8e99a4 : 0xaecbe0;
    this.rain?.setAmount(l.rain);
    this.rain?.setWind(l.wind, rainTint, variant.time === 'day' || l.flashback ? 0.3 : 0.4);
    this.applyPostLook(l);
  }

  private readability = 1;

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
  rigInfo(): { fill: number[]; fillIntensity: number; rim: number[]; rimIntensity: number } | null {
    const r = this.rig;
    if (!r) return null;
    const p = (v: THREE.Vector3): number[] => [v.x, v.y, v.z].map((n) => Number(n.toFixed(3)));
    return { fill: p(r.fill.position), fillIntensity: Number(r.fill.intensity.toFixed(3)), rim: p(r.rim.position), rimIntensity: Number(r.rim.intensity.toFixed(3)) };
  }

  private applyReadability(): void {
    if (!this.rig) return;
    this.rig.setReadability(this.look.lighting.fillIntensity * this.readability, this.look.lighting.rimIntensity * this.readability);
  }

  private applyPostLook(l: ResolvedLook | null): void {
    if (!this.post) return;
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
      saturation: l.lighting.saturation,
    });
  }

  setQuality(level: QualityLevel): void {
    if (this.quality.level === level) return;
    this.quality = QUALITY_PRESETS[level];
    this.renderer.setPixelRatio(effectivePixelRatio(window.devicePixelRatio, this.quality, this.size.x, this.size.y));
    this.renderer.setSize(this.size.x, this.size.y);
    this.post?.dispose();
    this.post = null;
    this.ensurePost(); // builds with the scene and camera already set
    // Rig and rain buffers are sized per preset; the active region is rebuilt by its owner (see RegionRuntime).
    this.applyVariant(this.variant);
  }

  private ensurePost(): void {
    if (this.post || !this.quality.post || !this.scene || !this.camera) return;
    this.post = new PostStack(this.renderer, this.scene, this.camera, this.quality);
    this.post.setSize(this.size.x, this.size.y);
  }

  setSize(w: number, h: number): void {
    this.size.set(w, h);
    const ratio = effectivePixelRatio(window.devicePixelRatio, this.quality, w, h);
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.post?.setSize(w, h);
  }

  /**
   * Pays the first-draw cost now instead of in the first frames the player sees: draws the scene once through the real
   * pipeline (post passes included), so shaders compile and textures and buffers upload here. Without it the first frame
   * after a region load took 130 to 750 ms, longer than the fixed-step loop's 250 ms clamp, so held input in that window
   * simulated less time than the wall clock said (the test_room_walk and talk focus flakes).
   * Not `renderer.compileAsync`: it compiles the plain screen variants (tone mapped), which the post pipeline never uses,
   * and those extra programs made the `programs` leak count flip by one between runs.
   */
  warm(): void {
    // Frustum culling off for this one frame: three only compiles the programs of what is in view, so a lamp or prop behind the
    // camera used to compile on first sight (the region_leak_nav flake: `programs` 35 or 36 depending on where the camera looked).
    const culled: THREE.Object3D[] = [];
    this.scene?.traverse((o) => {
      if (o.frustumCulled && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) {
        o.frustumCulled = false;
        culled.push(o);
      }
    });
    try {
      this.render(0, this.simTime);
    } finally {
      for (const o of culled) o.frustumCulled = true;
    }
  }

  /** Per render frame. `dt` in seconds of real time, `simTime` the interpolated sim clock. */
  render(dt: number, simTime: number): void {
    const scene = this.scene;
    const camera = this.camera;
    if (!scene || !camera) return;
    this.simTime = simTime;
    this.updateLightning(dt);
    this.rig?.follow(camera);
    this.rain?.update(simTime, camera);
    const gateWeave = this.look.flashback && this.setup !== null;
    if (gateWeave) {
      const s = this.size;
      const ox = Math.sin(simTime * 9.1) * 1.4 + Math.sin(simTime * 23.7) * 0.6;
      const oy = Math.sin(simTime * 7.3 + 1) * 1.1;
      camera.setViewOffset(s.x, s.y, ox, oy, s.x, s.y);
    }
    this.renderer.info.reset();
    beginReflectionFrame();
    if (this.post) this.post.render(dt);
    else this.renderer.render(scene, camera);
    if (gateWeave) camera.clearViewOffset();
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
    this.post?.dispose();
    for (const t of this.envs.values()) t.dispose();
    this.renderer.dispose();
  }
}
