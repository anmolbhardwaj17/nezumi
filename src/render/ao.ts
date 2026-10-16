import * as THREE from 'three';
import { BlendFunction, Effect, Pass } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import type { AoMode } from './quality';

/**
 * Lean screen space AO (P2B-005, TECH "Lighting standard (P2B)"). N8AO's AO and denoise shaders (`n8ao` 2.0.1), wired so
 * the post stack pays only for what it needs:
 *  - depth: the render pass's own depth texture (`PostStack` attaches one to the composer's input buffer in place of its
 *    depth renderbuffer), never the composer's three depth textures and per frame depth blit;
 *  - targets: one R32F half depth and two RGBA8 AO targets (AO plus the normal the denoise and upsample weigh by). The
 *    AO shader runs without N8AO's HALFRES path, so it rebuilds normals from the half depth and needs no RGBA16F normal
 *    target; no accumulation history, no own full resolution HDR target and no copy;
 *  - composite: `AoEffect`, the first effect of the main EffectPass (so bloom still reads the scene without AO), with a
 *    depth aware upsample that leaves a pixel alone when no half resolution texel matches its depth, a full resolution
 *    thin test (whiskers, the tail tip, wires and balance lines get no AO and leave no halo), the scene fog, and a luminance guard that
 *    spares emissives (candle flame, signs, lit screens) and their bright surroundings.
 * Radius and falloff are meters at rat scale. The AO is post only: it never feeds the light gem (`systems/light.ts`).
 */

export interface AoParams {
  /** World radius of the AO hemisphere, m. */
  radius: number;
  /** N8AO distance falloff (the depth range a sample may occlude over is radius x falloff x 0.2). */
  falloff: number;
  aoSamples: number;
  denoiseSamples: number;
  /** Denoise radius in full resolution pixels (halved at half resolution, as N8AO does). */
  denoiseRadius: number;
  denoiseIterations: number;
  /** Displayed luminance (scene colour x exposure) where the guard starts to lift the AO, and where it is gone. */
  spareFrom: number;
  spareTo: number;
}

/**
 * Rat scale values (decisions.md 2026-10-15 P2B-005): radius 0.15 m, falloff 0.5 (a sample occludes only within
 * 0.15 x 0.5 x 0.2 = 15 mm of depth, so nothing rings the rat). The P2B-004 spike measured 0.15 m darkening the rat by
 * 10 percent, but that was N8AO's checkerboard half depth darkening every flat surface; with the nearest depth half
 * depth the drawn rat stays within 5 percent.
 */
export const AO_PARAMS: Readonly<AoParams> = Object.freeze({
  radius: 0.15,
  falloff: 0.5,
  aoSamples: 16,
  denoiseSamples: 8,
  denoiseRadius: 12,
  denoiseIterations: 2,
  spareFrom: 0.3,
  spareTo: 0.8,
});

/** Size of the AO targets for a drawing buffer of `w` x `h` (pure). */
export function aoTargetSize(w: number, h: number, mode: AoMode): { w: number; h: number } {
  if (mode === 'off') return { w: 0, h: 0 };
  const k = mode === 'half' ? 2 : 1;
  return { w: Math.max(1, Math.floor(w / k)), h: Math.max(1, Math.floor(h / k)) };
}

/** GPU bytes the AO adds for a drawing buffer of `w` x `h`: R32F depth plus two RGBA8 AO targets (pure). */
export function aoTargetBytes(w: number, h: number, mode: AoMode): number {
  const s = aoTargetSize(w, h, mode);
  return s.w * s.h * (4 + 4 + 4);
}

/** How much of the AO a pixel keeps, 0..1, for its displayed luminance (the shader's guard, pure). */
export function aoKeep(lum: number, p: Pick<AoParams, 'spareFrom' | 'spareTo'> = AO_PARAMS): number {
  const t = Math.min(1, Math.max(0, (lum - p.spareFrom) / (p.spareTo - p.spareFrom)));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * The half (or full) resolution depth: the nearest depth of each 2 x 2 block. Always the nearest, never N8AO's checkerboard
 * of nearest and farthest: the AO shader rebuilds normals from this depth, and the checkerboard made them zigzag on every
 * wall and floor (false occlusion on flat surfaces, measured: the whole den wall darkened). On a plane the nearest is the
 * same corner of every block, so the normals stay smooth, and a point a fraction of a pixel in front of its surface only
 * errs toward less occlusion.
 */
function downsampleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { sceneDepth: { value: null }, blockStep: { value: 2 } },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform highp sampler2D sceneDepth;
      uniform int blockStep;
      void main() {
        ivec2 size = textureSize(sceneDepth, 0) - 1;
        ivec2 p = ivec2(gl_FragCoord.xy) * blockStep;
        if (blockStep == 1) { gl_FragColor = vec4(texelFetch(sceneDepth, p, 0).r, 0.0, 0.0, 1.0); return; }
        float d00 = texelFetch(sceneDepth, min(p, size), 0).r;
        float d10 = texelFetch(sceneDepth, min(p + ivec2(1, 0), size), 0).r;
        float d01 = texelFetch(sceneDepth, min(p + ivec2(0, 1), size), 0).r;
        float d11 = texelFetch(sceneDepth, min(p + ivec2(1, 1), size), 0).r;
        gl_FragColor = vec4(min(min(d00, d10), min(d01, d11)), 0.0, 0.0, 1.0);
      }`,
  });
}

type Uniforms = Record<string, THREE.IUniform>;

/** What this module reads of N8AOPostPass 2.0.1 (its shaders and sample sets; its own render is never called). */
interface N8aoInner {
  effectShaderQuad: { material: THREE.ShaderMaterial };
  standardDenoiseMaterial: THREE.ShaderMaterial;
  samples: THREE.Vector3[];
  samplesDenoise: THREE.Vector2[];
  bluenoise: THREE.DataTexture;
  writeTargetInternal: THREE.WebGLRenderTarget;
  readTargetInternal: THREE.WebGLRenderTarget;
  outputTargetInternal: THREE.WebGLRenderTarget;
  accumulationRenderTarget: THREE.WebGLRenderTarget;
  dispose(): void;
}

/** The AO composite, first in the main EffectPass. `strength` 0 is off (no recompile when the look turns AO off). */
export class AoEffect extends Effect {
  constructor() {
    super(
      'AoEffect',
      /* glsl */ `
      uniform sampler2D tAo;
      uniform highp sampler2D tHalfDepth;
      uniform highp sampler2D tDepth;
      uniform float strength;
      uniform float intensity;
      uniform float exposure;
      uniform float spareFrom;
      uniform float spareTo;
      uniform float fogDensity;
      uniform float near;
      uniform float far;

      float aoViewDepth(const in float d) { return -perspectiveDepthToViewZ(d, near, far); }

      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        outputColor = inputColor;
        if (strength <= 0.0) return;
        float d = texture2D(tDepth, uv).r;
        if (d >= 1.0) return;
        float z = aoViewDepth(d);
        // Thin things (whiskers, the tail's tip, wires, balance lines seen edge on) are spared: a pixel with farther depth
        // on both sides, across or up and down, 2 px or 4 px away (a whisker fan's lines lie closer than 3 px), is on
        // something too thin for the AO's rebuilt normals.
        vec2 px = 1.0 / vec2(textureSize(tDepth, 0));
        float zt = z + 0.02 + 0.02 * z;
        bool thin = false;
        for (int k = 1; k <= 2; k++) {
          vec2 o = px * 2.0 * float(k);
          thin = thin || (aoViewDepth(texture2D(tDepth, uv - vec2(o.x, 0.0)).r) > zt && aoViewDepth(texture2D(tDepth, uv + vec2(o.x, 0.0)).r) > zt);
          thin = thin || (aoViewDepth(texture2D(tDepth, uv - vec2(0.0, o.y)).r) > zt && aoViewDepth(texture2D(tDepth, uv + vec2(0.0, o.y)).r) > zt);
        }
        if (thin) return;
        // Depth aware upsample: the 2 x 2 nearest AO texels, bilinear weights times a depth match (a few cm at rat
        // distance). A pixel no texel matches (a whisker or wire thinner than a half resolution texel) keeps its colour.
        vec2 halfSize = vec2(textureSize(tHalfDepth, 0));
        vec2 hp = uv * halfSize - 0.5;
        vec2 base = floor(hp);
        float tol = 0.01 + 0.02 * z;
        float sum = 0.0;
        float wsum = 0.0;
        for (int j = 0; j < 2; j++) {
          for (int i = 0; i < 2; i++) {
            vec2 q = base + vec2(float(i), float(j));
            ivec2 p = ivec2(clamp(q, vec2(0.0), halfSize - 1.0));
            float zs = aoViewDepth(texelFetch(tHalfDepth, p, 0).r);
            vec2 f = max(1.0 - abs(hp - q), 0.0);
            float w = f.x * f.y * exp(-abs(zs - z) / tol);
            sum += texelFetch(tAo, p, 0).r * w;
            wsum += w;
          }
        }
        if (wsum < 1e-3) return;
        float ao = pow(clamp(sum / wsum, 0.0, 1.0), intensity);
        // Fog hides what is far away, so the AO fades with it (FogExp2, as the scene's fog).
        ao = mix(ao, 1.0, 1.0 - exp(-fogDensity * fogDensity * z * z));
        // Emissives and what they light brightly are spared (the candle flame, signs, the bloom's sources).
        float lum = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722)) * exposure;
        ao = mix(ao, 1.0, smoothstep(spareFrom, spareTo, lum));
        outputColor = vec4(inputColor.rgb * mix(1.0, ao, strength), inputColor.a);
      }`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ['tAo', new THREE.Uniform(null)],
          ['tHalfDepth', new THREE.Uniform(null)],
          ['tDepth', new THREE.Uniform(null)],
          ['strength', new THREE.Uniform(0)],
          ['intensity', new THREE.Uniform(1.5)],
          ['exposure', new THREE.Uniform(1)],
          ['spareFrom', new THREE.Uniform(AO_PARAMS.spareFrom)],
          ['spareTo', new THREE.Uniform(AO_PARAMS.spareTo)],
          ['fogDensity', new THREE.Uniform(0)],
          ['near', new THREE.Uniform(0.01)],
          ['far', new THREE.Uniform(100)],
        ]),
      },
    );
  }

  set(name: string, value: unknown): void {
    const u = this.uniforms.get(name);
    if (u) u.value = value;
  }
}

/**
 * The AO pass: half depth, AO and denoise into its own small targets; draws nothing into the composer's buffers
 * (`needsSwap` false), so the scene colour the main EffectPass reads is untouched until `AoEffect` multiplies it.
 */
export class AoPass extends Pass {
  /** Held in a box: pmndrs `Pass.dispose` disposes every texture held directly, and the depth is the composer's. */
  private readonly src: { depth: THREE.Texture | null; camera: THREE.PerspectiveCamera; scene: THREE.Scene | null; effect: AoEffect };
  private readonly inner: N8aoInner;
  private readonly halfDepth: THREE.WebGLRenderTarget;
  private aoA: THREE.WebGLRenderTarget;
  private aoB: THREE.WebGLRenderTarget;
  private readonly down = downsampleMaterial();
  private readonly size = new THREE.Vector2(1, 1);
  private readonly projView = new THREE.Matrix4();
  private readonly camPos = new THREE.Vector3();
  private readonly bias = new THREE.Vector2(0, 0);
  private readonly mode: AoMode;
  private readonly params: AoParams;

  constructor(camera: THREE.PerspectiveCamera, effect: AoEffect, mode: AoMode, params: AoParams = AO_PARAMS) {
    super('AoPass');
    this.mode = mode;
    this.params = params;
    this.needsSwap = false;
    this.needsDepthTexture = false;
    this.src = { depth: null, camera, scene: null, effect };
    // An empty scene: N8AO's constructor looks for transparent materials and would make two more full screen targets.
    const inner = new N8AOPostPass(new THREE.Scene(), camera, 2, 2);
    const c = inner.configuration;
    c.transparencyAware = false;
    c.gammaCorrection = false;
    c.aoSamples = params.aoSamples;
    c.denoiseSamples = params.denoiseSamples;
    c.denoiseRadius = params.denoiseRadius;
    c.denoiseIterations = params.denoiseIterations;
    c.aoRadius = params.radius;
    c.distanceFalloff = params.falloff;
    this.inner = inner as unknown as N8aoInner;
    // Its own targets are never drawn into (so never allocated on the GPU); dispose them for clarity.
    for (const t of [this.inner.writeTargetInternal, this.inner.readTargetInternal, this.inner.outputTargetInternal, this.inner.accumulationRenderTarget]) t.dispose();
    const rt = (format: THREE.PixelFormat, type: THREE.TextureDataType, filter: THREE.MagnificationTextureFilter): THREE.WebGLRenderTarget => {
      const t = new THREE.WebGLRenderTarget(1, 1, { format, type, minFilter: filter, magFilter: filter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
      t.texture.colorSpace = THREE.NoColorSpace;
      return t;
    };
    this.halfDepth = rt(THREE.RedFormat, THREE.FloatType, THREE.NearestFilter);
    this.halfDepth.texture.name = 'AO.depth';
    this.aoA = rt(THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    this.aoB = rt(THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    this.aoA.texture.name = 'AO.a';
    this.aoB.texture.name = 'AO.b';
    // pmndrs's shared fullscreen triangle (position and uv, as N8AO's shaders expect): no geometry of our own.
    this.fullscreenMaterial = this.down;
    this.down.uniforms['blockStep']!.value = mode === 'full' ? 1 : 2;
  }

  /** The render pass's depth texture (the composer's input buffer). */
  setSceneDepth(depth: THREE.Texture | null): void {
    this.src.depth = depth;
    this.src.effect.set('tDepth', depth);
  }

  setScene(scene: THREE.Scene): void {
    this.src.scene = scene;
  }

  override set mainCamera(camera: THREE.Camera) {
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) this.src.camera = camera as THREE.PerspectiveCamera;
  }

  override setSize(width: number, height: number): void {
    const s = aoTargetSize(width, height, this.mode);
    this.size.set(s.w, s.h);
    this.halfDepth.setSize(s.w, s.h);
    this.aoA.setSize(s.w, s.h);
    this.aoB.setSize(s.w, s.h);
  }

  /** The half (or full) resolution nearest depth the AO traces (P2B-009: the SSR traces it too). */
  get halfDepthTexture(): THREE.Texture {
    return this.halfDepth.texture;
  }

  /** Bytes of the AO targets now (debug `region('ao')`). */
  targetBytes(): number {
    return this.size.x * this.size.y * 12;
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget): void {
    this.fullscreenMaterial = material;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget | null): void {
    const depth = this.src.depth;
    if (!depth || !inputBuffer) return;
    const cam = this.src.camera;
    const p = this.params;
    const res = this.size;
    cam.updateMatrixWorld();
    this.projView.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    cam.getWorldPosition(this.camPos);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;

    // 1. Half (or full) resolution depth.
    this.down.uniforms['sceneDepth']!.value = depth;
    this.draw(renderer, this.down, this.halfDepth);

    // 2. AO (N8AO's shader without HALFRES: normals from the half depth).
    const aoMat = this.inner.effectShaderQuad.material;
    const u = aoMat.uniforms as Uniforms;
    u['sceneDiffuse']!.value = inputBuffer.texture;
    u['sceneDepth']!.value = this.halfDepth.texture;
    u['projMat']!.value = cam.projectionMatrix;
    u['viewMat']!.value = cam.matrixWorldInverse;
    u['projViewMat']!.value = this.projView;
    u['projectionMatrixInv']!.value = cam.projectionMatrixInverse;
    u['viewMatrixInv']!.value = cam.matrixWorld;
    u['cameraPos']!.value = this.camPos;
    u['biasAdjustment']!.value = this.bias;
    u['resolution']!.value = res;
    // A fixed noise frame: two held frames give the same AO (no flicker).
    u['time']!.value = 0;
    u['frame']!.value = 0;
    u['samples']!.value = this.inner.samples;
    u['bluenoise']!.value = this.inner.bluenoise;
    u['radius']!.value = p.radius;
    u['distanceFalloff']!.value = p.falloff;
    u['near']!.value = cam.near;
    u['far']!.value = cam.far;
    u['ortho']!.value = false;
    u['screenSpaceRadius']!.value = false;
    this.draw(renderer, aoMat, this.aoA);

    // 3. Denoise, ping-pong between the two AO targets.
    const dn = this.inner.standardDenoiseMaterial;
    const v = dn.uniforms as Uniforms;
    let read = this.aoA;
    let write = this.aoB;
    for (let i = 0; i < p.denoiseIterations; i++) {
      v['tDiffuse']!.value = read.texture;
      v['sceneDepth']!.value = this.halfDepth.texture;
      v['projMat']!.value = cam.projectionMatrix;
      v['viewMat']!.value = cam.matrixWorldInverse;
      v['projectionMatrixInv']!.value = cam.projectionMatrixInverse;
      v['viewMatrixInv']!.value = cam.matrixWorld;
      v['cameraPos']!.value = this.camPos;
      v['resolution']!.value = res;
      v['time']!.value = 0;
      v['blueNoise']!.value = this.inner.bluenoise;
      v['radius']!.value = p.denoiseRadius * (this.mode === 'half' ? 0.5 : 1);
      v['worldRadius']!.value = p.radius;
      v['distanceFalloff']!.value = p.falloff;
      v['index']!.value = i;
      v['poissonDisk']!.value = this.inner.samplesDenoise;
      v['near']!.value = cam.near;
      v['far']!.value = cam.far;
      v['screenSpaceRadius']!.value = false;
      this.draw(renderer, dn, write);
      const t = read;
      read = write;
      write = t;
    }
    renderer.autoClear = autoClear;

    // 4. The composite reads the result in the main EffectPass.
    const fx = this.src.effect;
    fx.set('tAo', read.texture);
    fx.set('tHalfDepth', this.halfDepth.texture);
    fx.set('near', cam.near);
    fx.set('far', cam.far);
    const fog = this.src.scene?.fog;
    fx.set('fogDensity', fog && (fog as THREE.FogExp2).isFogExp2 ? (fog as THREE.FogExp2).density : 0);
    fx.set('exposure', renderer.toneMappingExposure);
  }

  override dispose(): void {
    this.halfDepth.dispose();
    this.aoA.dispose();
    this.aoB.dispose();
    this.down.dispose();
    this.inner.effectShaderQuad.material.dispose();
    this.inner.standardDenoiseMaterial.dispose();
    this.inner.bluenoise.dispose();
  }
}

/** The AO a post stack builds: the pass (after the render pass) and its composite (first effect of the main pass). */
export class LeanAo {
  readonly effect = new AoEffect();
  readonly pass: AoPass;
  private on = false;

  constructor(camera: THREE.PerspectiveCamera, readonly mode: AoMode, intensity: number) {
    this.pass = new AoPass(camera, this.effect, mode);
    this.effect.set('intensity', intensity);
    this.setEnabled(true);
  }

  /** AO strength (the exponent on the AO term): the preset's `aoIntensity` times the scene's `aoScale` (P2B-019). */
  setIntensity(k: number): void {
    this.effect.set('intensity', k);
  }

  /** Off skips the AO passes and makes the composite a pass through (same programs, no recompile). */
  setEnabled(on: boolean): void {
    this.on = on;
    this.pass.enabled = on;
    this.effect.set('strength', on ? 1 : 0);
  }

  get enabled(): boolean {
    return this.on;
  }

  dispose(): void {
    this.pass.dispose();
    this.effect.dispose();
  }
}
