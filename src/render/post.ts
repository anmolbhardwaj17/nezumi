import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectAttribute,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  type Pass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { type AoMode, aoModeFor, type QualityPreset } from './quality';
import { LeanAo } from './ao';
import { SsrSystem } from './ssr';
import { skipInReflections } from './puddle';
import { GradeEffect, type GradeRuntime } from './gradePass';
import { VolumeEffect } from './volumes';
import { LensDropEffect } from './lensDrops';
import { GlareEffect } from './glare';

/** Flashback grade: maps luminance onto the sepia_dark to sepia_light ramp from STYLE_BIBLE. */
class SepiaGradeEffect extends Effect {
  constructor() {
    super(
      'SepiaGradeEffect',
      /* glsl */ `
      uniform float amount;
      uniform float saturation;
      uniform vec3 darkColor;
      uniform vec3 lightColor;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        float l = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float t = smoothstep(0.0, 0.6, l);
        vec3 graded = mix(darkColor, lightColor, t);
        vec3 col = mix(vec3(l), inputColor.rgb, saturation);
        outputColor = vec4(mix(col, graded, amount), inputColor.a);
      }`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ['amount', new THREE.Uniform(0)],
          ['saturation', new THREE.Uniform(1)],
          ['darkColor', new THREE.Uniform(new THREE.Color(0x3b2a1e))],
          ['lightColor', new THREE.Uniform(new THREE.Color(0xd9b98a))],
        ]),
      },
    );
  }
  set amount(v: number) {
    const u = this.uniforms.get('amount');
    if (u) u.value = v;
  }
  set saturation(v: number) {
    const u = this.uniforms.get('saturation');
    if (u) u.value = v;
  }
}

/**
 * Bloom shape (P2-047, VERIFY rubric 11): only small emissives may bloom (bulbs, signs, pilot lights, screens). The old
 * 7 level chain with radius 0.72 spread a lit wall or a hot floor spot into a glow a third of the frame wide; 5 levels and
 * a smaller radius keep the halo to a few centimetres round a bulb, and a narrow knee keeps lit surfaces out of it.
 */
export const BLOOM_LEVELS = 5;
export const BLOOM_RADIUS = 0.55;
export const BLOOM_SMOOTHING = 0.15;

/** Bloom with mipmap blur never uses the target it allocates for the deprecated blur path; keep it at 1 x 1. */
class LeanBloomEffect extends BloomEffect {
  override setSize(width: number, height: number): void {
    super.setSize(width, height);
    (this as unknown as { renderTarget: THREE.WebGLRenderTarget }).renderTarget.setSize(1, 1);
  }
}

export interface PostLook {
  bloomIntensity: number;
  bloomThreshold: number;
  vignette: number;
  /** 0..1 flashback sepia grade. */
  sepia: number;
  /** Film grain opacity, 0 = off. */
  grain: number;
  /** Colour saturation 0..1.2 (day is desaturated). */
  saturation: number;
}

/**
 * Post stack: HDR scene, then one pass of selective bloom (luminance threshold so only emissives and hot highlights
 * bloom), ACES tone mapping, the colour grade LUT (P2B-010, `gradePass.ts`), flashback grade, vignette, grain; then SMAA.
 * Every preset builds one (P7-182); Low's is lean (`QualityPreset.postLean`): the tone map, grade, sepia, vignette and grain
 * pass only, straight to the screen.
 */
export class PostStack {
  readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  /** Null on Low's lean stack (P7-182, `QualityPreset.postLean`). */
  private readonly bloom: BloomEffect | null;
  private readonly vignette: VignetteEffect;
  private readonly grade: SepiaGradeEffect;
  /** P2B-010 colour grade (3D LUT after the tone map), null with `?grade=off` (the stack before P2B-010). */
  readonly lut: GradeEffect | null;
  private readonly noise: NoiseEffect;
  private readonly mainPass: EffectPass;
  private readonly smaaPass: EffectPass | null;
  private readonly compact: boolean;
  /** Screen space AO (P2B-005), null when the preset (or `?ao=off`) builds none: then no AO target exists at all. */
  readonly ao: LeanAo | null;
  /** Wet surface SSR (P2B-009, High only, needs the AO's half depth), null when the preset or `?ao=off` builds none. */
  readonly ssr: SsrSystem | null;
  /** P2B-024 light shafts (needs the scene depth the AO reads), null without the AO. */
  readonly volumes: VolumeEffect | null;
  /** P2B-025 raindrops on the camera lens (presets with a `lensDrops` cap), null otherwise. */
  readonly lens: LensDropEffect | null;
  /** P2B-032 glare on bright lamps and the low sun (needs the scene depth the AO reads; `quality.glare`), null otherwise. */
  readonly glare: GlareEffect | null;
  private ssrSkip: (() => void) | null = null;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, quality: QualityPreset, aoOverride: AoMode | null = null, gradeLuts: GradeRuntime | null = null) {
    // HDR frame buffers stay RGBA16F: R11G11B10F halves them but its conversion rounds down, which darkened the whole
    // picture by about 1.5/255 (measured). The bloom targets are blurred glow, so those use the compact format.
    this.compact = renderer.extensions.has('EXT_color_buffer_float');
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    // Only the render pass draws geometry (into inputBuffer, every frame); the effect passes draw full screen quads into the
    // output buffer, which therefore needs no depth renderbuffer (8 MB at 1080p).
    this.composer.outputBuffer.depthBuffer = false;
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = quality.postLean ? null : new LeanBloomEffect({ mipmapBlur: true, intensity: 0.8, luminanceThreshold: 1.0, luminanceSmoothing: BLOOM_SMOOTHING, radius: BLOOM_RADIUS, levels: BLOOM_LEVELS });
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.5 });
    this.grade = new SepiaGradeEffect();
    this.noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    this.noise.blendMode.opacity.value = 0;
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const aoMode = aoModeFor(quality, aoOverride); // always 'off' on the lean stack
    this.ao = aoMode !== 'off' && (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? new LeanAo(camera as THREE.PerspectiveCamera, aoMode, quality.aoIntensity) : null;
    this.ssr = this.ao && quality.reflections === 'ssr' ? new SsrSystem(camera as THREE.PerspectiveCamera, this.compact, renderer) : null;
    // The AO composite goes first, then the SSR's (it adds light the AO must not darken), so bloom (which reads the scene
    // before any effect) and everything after them are untouched: a reflected sign never blooms (rubric 11).
    const first: Effect[] = [];
    if (this.ao) first.push(this.ao.effect);
    if (this.ssr) first.push(this.ssr.effect);
    // P2B-024: the light shafts add after both (the AO must not darken them, the bloom never sees them: rubric 11). They
    // read the scene depth the AO reads, so they exist where it is built, and on Low's lean stack (P7-182: a window's shaft
    // is part of a room's light; Low draws the shafts without motes). The depth texture is set below.
    this.volumes = this.ao || quality.postLean ? new VolumeEffect(null) : null;
    if (this.volumes) first.push(this.volumes);
    // P2B-025: the lens drops last of these: they refract the scene as drawn (the render pass's colour), before the bloom
    // and the tone map, so they never bloom; with no drop (`dropCount` 0) a pixel pays one branch.
    this.lens = quality.lensDrops > 0 && !quality.postLean ? new LensDropEffect() : null;
    if (this.lens) first.push(this.lens);
    // P2B-032: the glare is a lens effect too: after the drops (on top of what the lens sees), before the bloom reads
    // anything and before the tone map (ACES rolls it off: it never clips to white). Its occlusion reads the scene depth.
    this.glare = this.ao && quality.glare !== 'off' ? new GlareEffect(quality.glare, null) : null;
    if (this.glare) first.push(this.glare);
    // P2B-010: the grade LUT right after the tone map (it works on display values, the sepia and vignette after it as before).
    this.lut = gradeLuts ? new GradeEffect(gradeLuts.identityTexture) : null;
    const graded: Effect[] = this.lut ? [tone, this.lut] : [tone];
    // P7-182: Low's lean stack is this one pass without the bloom (and nothing in `first`): the same tone map, grade,
    // sepia and vignette as Medium and High, so the presets differ in detail only, never in colour.
    this.mainPass = new EffectPass(camera, ...first, ...(this.bloom ? [this.bloom] : []), ...graded, this.grade, this.vignette, this.noise);
    this.composer.addPass(this.renderPass);
    if (!this.ao && this.volumes) {
      // P7-182, Low's lean stack: the shafts read the render pass's own depth, a depth texture in place of the input buffer's
      // depth renderbuffer (same bytes), as with the AO below. The main pass draws to the screen (no SMAA), so the output
      // buffer is never drawn: 8 bit like the AO path's.
      this.composer.outputBuffer.texture.type = THREE.UnsignedByteType;
      this.composer.outputBuffer.texture.colorSpace = THREE.SRGBColorSpace;
      this.composer.outputBuffer.dispose();
      const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
      depth.format = THREE.DepthFormat;
      depth.name = 'Post.SceneDepth';
      this.composer.inputBuffer.depthTexture = depth;
      this.composer.inputBuffer.dispose();
      this.volumes.set('tDepth', depth);
    }
    if (this.ao) {
      // P2B-005: the output buffer only ever holds the main pass's tone mapped colour (SMAA reads it and draws to the
      // screen), so with the AO built it is 8 bit sRGB (4 bytes a pixel, hardware encode and decode) instead of RGBA16F.
      // That frees 8.3 MB on Medium and 14.7 MB on High at DPR 2, the room the AO targets take (shotengai_west Medium was
      // at 255.6 of 256 MB). Without AO (`?ao=off`) the stack is exactly the one before P2B-005.
      this.composer.outputBuffer.texture.type = THREE.UnsignedByteType;
      this.composer.outputBuffer.texture.colorSpace = THREE.SRGBColorSpace;
      this.composer.outputBuffer.dispose();
      // The AO reads the render pass's own depth: a depth texture in place of the input buffer's depth renderbuffer (same
      // bytes). The AO pass never asks the composer for depth, so it makes no depth textures of its own and no depth blit.
      const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
      depth.format = THREE.DepthFormat;
      depth.name = 'Post.SceneDepth';
      this.composer.inputBuffer.depthTexture = depth;
      this.composer.inputBuffer.dispose();
      this.ao.pass.setSceneDepth(depth);
      this.volumes?.set('tDepth', depth);
      this.glare?.setDepth(depth);
      this.ao.pass.setScene(scene);
      this.composer.addPass(this.ao.pass);
      if (this.ssr) {
        this.ssr.pass.setInputs(this.composer.inputBuffer, this.ao.pass.halfDepthTexture);
        this.composer.addPass(this.ssr.pass);
        this.ssr.setScene(scene);
        this.ssrSkip = skipInReflections(this.ssr.sentinel);
      }
    }
    this.composer.addPass(this.mainPass);
    if (quality.smaa) {
      const smaa = new SMAAEffect({ preset: SMAAPreset.MEDIUM });
      // SMAA declares a depth attribute (for predicated edge detection, which is off). Left in, the composer allocates
      // three full-res depth textures plus a full-res colour target (about 4 x 8 MB at 1080p). We do not read depth.
      (smaa as unknown as { setAttributes(a: number): void }).setAttributes(smaa.getAttributes() & ~EffectAttribute.DEPTH);
      // The edge buffer only holds two channels (horizontal and vertical edges).
      (smaa as unknown as { renderTargetEdges: THREE.WebGLRenderTarget }).renderTargetEdges.texture.format = THREE.RGFormat;
      this.smaaPass = new EffectPass(camera, smaa);
      this.composer.addPass(this.smaaPass);
    } else {
      this.smaaPass = null;
    }
    if (this.compact) this.compactTargets();
  }

  /**
   * Bloom targets (the threshold pass at full resolution and the blur chain) hold blurred glow: no alpha and no fine
   * gradients, so RGB with R11G11B10F (4 bytes a pixel, floating point so values above 1 survive) instead of RGBA16F.
   */
  private compactTargets(): void {
    if (!this.bloom) return;
    const targets: THREE.WebGLRenderTarget[] = [(this.bloom.luminancePass as unknown as { renderTarget: THREE.WebGLRenderTarget }).renderTarget];
    const blur = this.bloom.mipmapBlurPass as unknown as { downsamplingMipmaps: THREE.WebGLRenderTarget[]; upsamplingMipmaps: THREE.WebGLRenderTarget[] };
    targets.push(...blur.downsamplingMipmaps, ...blur.upsamplingMipmaps);
    for (const t of targets) {
      t.texture.format = THREE.RGBFormat;
      t.texture.type = THREE.UnsignedInt101111Type;
    }
  }

  setScene(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderPass.mainScene = scene;
    this.renderPass.mainCamera = camera;
    this.mainPass.mainCamera = camera;
    if (this.ao) {
      this.ao.pass.mainCamera = camera;
      this.ao.pass.setScene(scene);
    }
    if (this.ssr) {
      this.ssr.pass.mainCamera = camera;
      this.ssr.setScene(scene);
    }
    if (this.smaaPass) this.smaaPass.mainCamera = camera;
  }

  setLook(look: PostLook): void {
    if (this.bloom) {
      this.bloom.intensity = look.bloomIntensity;
      this.bloom.luminanceMaterial.threshold = look.bloomThreshold;
    }
    this.vignette.darkness = look.vignette;
    this.grade.amount = look.sepia;
    this.grade.saturation = look.saturation;
    this.noise.blendMode.opacity.value = look.grain;
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
  }

  /**
   * P4-049: the depth the dust motes fade against (the AO's half resolution depth, written by last frame's AO pass), or null
   * while the AO is not built or is off (its target would be stale).
   */
  moteDepth(): THREE.Texture | null {
    return this.ao?.enabled ? this.ao.pass.halfDepthTexture : null;
  }

  /** AO on or off for the current look (off in the flashback, in art bench stills, or pinned by debug). */
  setAoEnabled(on: boolean): void {
    this.ao?.setEnabled(on);
    this.ssr?.setAllowed(on && this.ssrPin !== false);
  }

  /** Debug pin of the SSR (`region('reflections', {ssr})`): false holds it off, null lets the look decide. */
  private ssrPin: boolean | null = null;
  pinSsr(on: boolean | null): void {
    this.ssrPin = on;
    this.ssr?.setAllowed((this.ao?.enabled ?? false) && on !== false);
  }

  /** Debug only (P2B-003 cost ablation): turns the SMAA pass or the bloom off and on. */
  debugToggle(opts: { smaa?: boolean; bloom?: boolean }): void {
    if (this.smaaPass && typeof opts.smaa === 'boolean') {
      this.smaaPass.enabled = opts.smaa;
      this.mainPass.renderToScreen = !opts.smaa;
      this.smaaPass.renderToScreen = opts.smaa;
    }
    if (this.bloom && typeof opts.bloom === 'boolean') this.bloom.blendMode.opacity.value = opts.bloom ? 1 : 0;
  }

  /** P2B-004 lighting spike (debug only, `region('lightSpike')`): extra passes after the render pass, or none. */
  private spikePasses: Pass[] = [];
  debugSpikePasses(passes: Pass[]): void {
    for (const p of this.spikePasses) {
      this.composer.removePass(p);
      p.dispose();
    }
    // A spike pass may have rewired the composer's depth textures: drop them all so the next state starts from the plain stack.
    // (Not with the P2B-005 AO built: it owns the input buffer's depth texture; run the spike with `?ao=off`.)
    const c = this.composer as unknown as { inputBuffer: THREE.WebGLRenderTarget; deleteDepthTexture(): void };
    if (c.inputBuffer.depthTexture && !this.ao) {
      c.deleteDepthTexture();
      c.inputBuffer.dispose();
    }
    this.spikePasses = passes;
    passes.forEach((p, i) => this.composer.addPass(p, 1 + i));
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.ssrSkip?.();
    this.ssr?.dispose();
    this.composer.dispose();
  }
}
