import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import type { QualityPreset } from './quality';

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
 * bloom), ACES tone mapping, flashback grade, vignette, grain; then SMAA. Only built for presets with `post`.
 */
export class PostStack {
  readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloom: BloomEffect;
  private readonly vignette: VignetteEffect;
  private readonly grade: SepiaGradeEffect;
  private readonly noise: NoiseEffect;
  private readonly mainPass: EffectPass;
  private readonly smaaPass: EffectPass | null;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, quality: QualityPreset) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new BloomEffect({ mipmapBlur: true, intensity: 0.8, luminanceThreshold: 0.85, luminanceSmoothing: 0.25, radius: 0.72, levels: 7 });
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.5 });
    this.grade = new SepiaGradeEffect();
    this.noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    this.noise.blendMode.opacity.value = 0;
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    this.mainPass = new EffectPass(camera, this.bloom, tone, this.grade, this.vignette, this.noise);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.mainPass);
    if (quality.smaa) {
      this.smaaPass = new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM }));
      this.composer.addPass(this.smaaPass);
    } else {
      this.smaaPass = null;
    }
  }

  setScene(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderPass.mainScene = scene;
    this.renderPass.mainCamera = camera;
    this.mainPass.mainCamera = camera;
    if (this.smaaPass) this.smaaPass.mainCamera = camera;
  }

  setLook(look: PostLook): void {
    this.bloom.intensity = look.bloomIntensity;
    this.bloom.luminanceMaterial.threshold = look.bloomThreshold;
    this.vignette.darkness = look.vignette;
    this.grade.amount = look.sepia;
    this.grade.saturation = look.saturation;
    this.noise.blendMode.opacity.value = look.grain;
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
