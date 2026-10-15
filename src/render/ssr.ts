import * as THREE from 'three';
import { BlendFunction, Effect, Pass } from 'postprocessing';
import { SSR_MARK, ssrWetUniform } from './ssrMarker';

export { SSR_MARK, SSR_ROUGH, mirrorShare, reflectWet, ssrMarkerAlpha, ssrWetUniform, useSsrMarker, hasSsrMarker } from './ssrMarker';

/**
 * Wet surface reflections on High (P2B-009, TECH "Lighting standard (P2B)"): half resolution screen space reflections on
 * wet materials only, roughness masked, with the planar hero puddles kept (`puddle.ts`). Medium draws reflection cards
 * instead (`reflectionCards.ts`); Low has neither.
 *
 * How it is wired (all of it lean, no second geometry pass and no normal or roughness target):
 *  - the mask: every wettable opaque material writes how much of a mirror it is into the alpha of the scene colour
 *    (`useSsrMarker`): 1 - 0.75 x wet x mirror(roughness), where the roughness is the packed per pixel roughness of
 *    P2B-008 with its wet patches. Opaque non wet things (the rat, props) keep alpha 1, so the composite never puts a floor
 *    reflection over the rat. A transparent film over the floor (a planar puddle, a rain streak) pushes the alpha back
 *    toward 1 by its own cover, exactly as it hides the floor's colour (no double reflection under a planar puddle);
 *  - the colour it reflects: a half resolution copy of the scene taken between the opaque and the transparent draws (a
 *    blit from a sentinel object that draws first among the transparents), so rain streaks, splashes, puddle films and
 *    steam are never reflected;
 *  - the depth: the AO's half resolution nearest depth (P2B-005), so SSR exists only where the AO is built (High has it);
 *  - the trace: view space, at most `SSR_PARAMS.steps` steps spaced quadratically up to `maxDist`, a per pixel jitter,
 *    then a binary refinement (`refine` halvings). Binary, not hierarchical: a Hi-Z chain is a mip pyramid of the depth
 *    (more passes and memory) that pays off for long rays; ours are short and the scene is small, so a fixed 24 + 4 fetch
 *    trace is the cheaper of the two. A hit must lie within a thickness behind the depth buffer, so a ray passing behind
 *    an object never takes its colour (nothing behind opaque geometry is reflected);
 *  - the composite: `SsrEffect` adds the reflection to the HDR colour in the main EffectPass after the AO (bloom reads the
 *    scene before any effect, so a reflected sign never blooms), smeared vertically by the floor's roughness, gated by the
 *    full resolution mask, faded at the screen edges, with the ray length and with the distance from the camera.
 * Weather drives it: the strength is `reflectWet(wetness)` (none on a dry or clear day look, `RenderSystem`).
 */

export interface SsrParams {
  /** Ray steps (the brief's cap is 24). */
  steps: number;
  /** Binary refinement halvings after a hit. */
  refine: number;
  /** Longest ray (m). */
  maxDist: number;
  /**
   * Thickness a confirmed hit may lie behind the depth buffer: base + perZ x view depth + perT x the depth the ray covers in
   * the last refined step (m). The search takes the whole step's depth span on top, the confirmation does not.
   */
  thickBase: number;
  thickPerT: number;
  thickPerZ: number;
  /** Surfaces this far from the camera (m) start to fade, and are gone at `fadeTo`. */
  fadeFrom: number;
  fadeTo: number;
  /** Share of the screen at each edge where a hit fades out. */
  edge: number;
  /**
   * Reflectance at normal incidence. Water is 0.02 to 0.04, but at rat height the mirror of a sign lands on the floor
   * 0.3 to 1 m ahead, seen at 25 to 60 degrees, where water reflects under 10 percent: 0.1 lets the neon read (style).
   */
  f0: number;
  /** Overall gain on the reflection. */
  gain: number;
  /** Vertical smear (half resolution px) for a dull patch and per metre of ray. */
  smearRough: number;
  smearPerM: number;
  /** Brightest channel a reflection adds (linear HDR): a neon tube reflected stays a reflection, not a second light. */
  cap: number;
  /**
   * P2B-009 fallback for the GPU cap: when > 0, only surfaces within this many metres of the camera focus get SSR (TECH).
   * 0 means the whole screen.
   */
  focusRadius: number;
}

export const SSR_PARAMS: Readonly<SsrParams> = Object.freeze({
  steps: 24,
  refine: 4,
  maxDist: 16,
  thickBase: 0.03,
  thickPerT: 2,
  thickPerZ: 0.006,
  fadeFrom: 9,
  fadeTo: 16,
  edge: 0.08,
  f0: 0.1,
  gain: 1.2,
  smearRough: 3,
  smearPerM: 0.9,
  cap: 2.2,
  focusRadius: 0,
});

/** Size of the SSR targets for a drawing buffer of `w` x `h` (half resolution, pure). */
export function ssrTargetSize(w: number, h: number): { w: number; h: number } {
  return { w: Math.max(1, Math.floor(w / 2)), h: Math.max(1, Math.floor(h / 2)) };
}

/**
 * GPU bytes the SSR adds (pure): the opaque copy (R11G11B10F, 4 bytes, or RGBA16F without the compact format) and the
 * reflection (RGBA16F, 8 bytes: colour plus the smear), both at half resolution.
 */
export function ssrTargetBytes(w: number, h: number, compact = true): number {
  const s = ssrTargetSize(w, h);
  return s.w * s.h * ((compact ? 4 : 8) + 8);
}

/** The trace, at half resolution (one fragment per half resolution pixel). */
function traceMaterial(p: SsrParams): THREE.ShaderMaterial {
  const f = (n: number): string => n.toFixed(5);
  return new THREE.ShaderMaterial({
    name: 'SsrTrace',
    uniforms: {
      tDepth: { value: null },
      tScene: { value: null },
      tColor: { value: null },
      proj: { value: new THREE.Matrix4() },
      projInv: { value: new THREE.Matrix4() },
      halfSize: { value: new THREE.Vector2(1, 1) },
      near: { value: 0.02 },
      far: { value: 120 },
      strength: { value: 0 },
      focus: { value: new THREE.Vector3() },
      focusRadius: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      #include <packing>
      uniform highp sampler2D tDepth;
      uniform sampler2D tScene;
      uniform sampler2D tColor;
      uniform mat4 proj;
      uniform mat4 projInv;
      uniform vec2 halfSize;
      uniform float near;
      uniform float far;
      uniform float strength;
      uniform vec3 focus;
      uniform float focusRadius;

      vec3 viewPos(vec2 uv, float d) {
        vec4 v = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
        return v.xyz / v.w;
      }
      float depthAt(vec2 uv) {
        ivec2 q = clamp(ivec2(uv * halfSize), ivec2(0), ivec2(halfSize) - 1);
        return texelFetch(tDepth, q, 0).r;
      }
      float sceneZ(vec2 uv) { return -perspectiveDepthToViewZ(depthAt(uv), near, far); }

      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy);
        ivec2 full = textureSize(tScene, 0) - 1;
        ivec2 q = min(p * 2, full - 1);
        // The 2 x 2 full resolution block's least wet pixel: a half pixel touching the rat (alpha 1) traces nothing, so the
        // upsampled reflection never reaches over its outline.
        float a = max(max(texelFetch(tScene, q, 0).a, texelFetch(tScene, q + ivec2(1, 0), 0).a), max(texelFetch(tScene, q + ivec2(0, 1), 0).a, texelFetch(tScene, q + ivec2(1, 1), 0).a));
        float m = clamp((1.0 - a) / ${f(SSR_MARK)}, 0.0, 1.0);
        gl_FragColor = vec4(0.0);
        if (m < 0.01 || strength <= 0.0) return;
        float d = texelFetch(tDepth, p, 0).r;
        if (d >= 1.0) return;
        vec2 px = 1.0 / halfSize;
        vec2 uv = (vec2(p) + 0.5) * px;
        vec3 P = viewPos(uv, d);
        float camFade = 1.0 - smoothstep(${f(p.fadeFrom)}, ${f(p.fadeTo)}, -P.z);
        if (focusRadius > 0.0) camFade *= 1.0 - smoothstep(focusRadius * 0.8, focusRadius, distance(P, focus));
        if (camFade <= 0.0) return;
        // Normal from the half depth: the nearer neighbour on each axis (so an edge does not bend a floor's normal).
        vec3 pr = viewPos(uv + vec2(px.x, 0.0), depthAt(uv + vec2(px.x, 0.0)));
        vec3 pl = viewPos(uv - vec2(px.x, 0.0), depthAt(uv - vec2(px.x, 0.0)));
        vec3 pu = viewPos(uv + vec2(0.0, px.y), depthAt(uv + vec2(0.0, px.y)));
        vec3 pd = viewPos(uv - vec2(0.0, px.y), depthAt(uv - vec2(0.0, px.y)));
        vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl;
        vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
        vec3 N = normalize(cross(dx, dy));
        if (dot(N, P) > 0.0) N = -N;
        vec3 V = normalize(P);
        vec3 R = reflect(V, N);
        float cosV = clamp(dot(-V, N), 0.0, 1.0);
        float fres = ${f(p.f0)} + ${f(1 - p.f0)} * pow(1.0 - cosV, 5.0);
        // Interleaved gradient noise: a fixed per pixel jitter of the steps (two held frames trace the same rays).
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 O = P + N * (0.004 + 0.003 * -P.z);
        // The ray's end: at most maxDist, clipped to just in front of the lens.
        float L = ${f(p.maxDist)};
        if (O.z + R.z * L > -near * 1.5) L = max(0.01, (-near * 1.5 - O.z) / max(R.z, 1e-4));
        vec3 E = O + R * L;
        vec4 h0 = proj * vec4(O, 1.0);
        vec4 h1 = proj * vec4(E, 1.0);
        float k0 = 1.0 / h0.w;
        float k1 = 1.0 / h1.w;
        vec2 s0 = h0.xy * k0;
        vec2 s1 = h1.xy * k1;
        // Steps are even across the screen (not along the ray), up to where the ray leaves the screen: a long ray to a far
        // lantern is covered as well as a short one to a wall's foot. 1/z is linear in screen space.
        vec2 ds = s1 - s0;
        float uEnd = 1.0;
        if (ds.x > 1e-5) uEnd = min(uEnd, (1.0 - s0.x) / ds.x);
        if (ds.x < -1e-5) uEnd = min(uEnd, (-1.0 - s0.x) / ds.x);
        if (ds.y > 1e-5) uEnd = min(uEnd, (1.0 - s0.y) / ds.y);
        if (ds.y < -1e-5) uEnd = min(uEnd, (-1.0 - s0.y) / ds.y);
        float zq0 = O.z * k0;
        float zq1 = E.z * k1;
        float uPrev = 0.0;
        float rzPrev = -O.z;
        float uHit = -1.0;
        for (int i = 1; i <= ${p.steps}; i++) {
          float u = uEnd * pow((float(i) - 1.0 + jitter) / ${f(p.steps)}, 1.25);
          float k = mix(k0, k1, u);
          float rz = -mix(zq0, zq1, u) / k;
          vec2 su = mix(s0, s1, u) * 0.5 + 0.5;
          float diff = rz - sceneZ(su);
          // Found loosely (the step's own depth span counts, so a thin thing between two steps is not jumped), confirmed
          // tightly after the refinement below.
          if (diff > 0.0 && diff < ${f(p.thickBase)} + ${f(p.thickPerZ)} * rz + abs(rz - rzPrev)) {
            float lo = uPrev;
            float hi = u;
            for (int r = 0; r < ${p.refine}; r++) {
              float mid = 0.5 * (lo + hi);
              float km = mix(k0, k1, mid);
              if (-mix(zq0, zq1, mid) / km > sceneZ(mix(s0, s1, mid) * 0.5 + 0.5)) hi = mid;
              else lo = mid;
            }
            float kh = mix(k0, k1, hi);
            float rh = -mix(zq0, zq1, hi) / kh;
            // A ray that passed behind something (more than the thickness at the crossing) is no hit: nothing hidden
            // behind opaque geometry is ever reflected, and a pole is not smeared down to the floor.
            float rl = -mix(zq0, zq1, lo) / mix(k0, k1, lo);
            if (rh - sceneZ(mix(s0, s1, hi) * 0.5 + 0.5) < ${f(p.thickBase)} + ${f(p.thickPerZ)} * rh + ${f(p.thickPerT)} * abs(rh - rl)) uHit = hi;
            break;
          }
          uPrev = u;
          rzPrev = rz;
        }
        if (uHit < 0.0) return;
        float kh = mix(k0, k1, uHit);
        vec3 Qh = mix(O * k0, E * k1, uHit) / kh;
        float tHit = distance(Qh, O);
        vec2 uh = mix(s0, s1, uHit) * 0.5 + 0.5;
        vec2 e = smoothstep(vec2(0.0), vec2(${f(p.edge)}), uh) * smoothstep(vec2(0.0), vec2(${f(p.edge)}), 1.0 - uh);
        float distFade = 1.0 - smoothstep(${f(p.maxDist * 0.55)}, ${f(p.maxDist)}, tHit);
        // A ray coming back toward the lens sees the hit surface from behind what the screen shows: fade it.
        float back = 1.0 - smoothstep(0.15, 0.6, R.z);
        float w = m * fres * camFade * e.x * e.y * distFade * back * strength * ${f(p.gain)};
        vec3 col = min(texture2D(tColor, uh).rgb, vec3(${f(p.cap)}));
        float smear = ${f(p.smearRough)} * (1.0 - m) + ${f(p.smearPerM)} * tHit * (1.0 - 0.5 * m);
        gl_FragColor = vec4(col * w, clamp(smear / 8.0, 0.0, 1.0));
      }`,
  });
}

/** The composite, after the AO in the main EffectPass. `strength` 0 is a pass through (no recompile). */
export class SsrEffect extends Effect {
  constructor() {
    super(
      'SsrEffect',
      /* glsl */ `
      uniform sampler2D tSsr;
      uniform float strength;

      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        outputColor = vec4(inputColor.rgb, 1.0);
        if (strength <= 0.0) return;
        // The full resolution mask: only wet pixels take a reflection (the rat's outline, alpha 1, never does).
        float m = clamp((1.0 - inputColor.a) / ${SSR_MARK.toFixed(4)}, 0.0, 1.0);
        if (m <= 0.002) return;
        vec2 px = 1.0 / vec2(textureSize(tSsr, 0));
        vec4 c = texture2D(tSsr, uv);
        // Vertical smear (a wet street stretches what it mirrors toward the viewer): taps up and down the screen, the
        // length from the centre tap's roughness and ray length.
        float r = c.a * 8.0;
        vec3 s = c.rgb * 0.32;
        s += texture2D(tSsr, uv + vec2(0.35 * r * px.x, r * px.y)).rgb * 0.2;
        s += texture2D(tSsr, uv - vec2(0.35 * r * px.x, r * px.y)).rgb * 0.2;
        s += texture2D(tSsr, uv + vec2(0.0, 2.2 * r * px.y)).rgb * 0.14;
        s += texture2D(tSsr, uv - vec2(0.0, 2.2 * r * px.y)).rgb * 0.14;
        outputColor = vec4(inputColor.rgb + s * smoothstep(0.0, 0.12, m), 1.0);
      }`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ['tSsr', new THREE.Uniform(null)],
          ['strength', new THREE.Uniform(0)],
        ]),
      },
    );
  }

  set(name: string, value: unknown): void {
    const u = this.uniforms.get(name);
    if (u) u.value = value;
  }
}

type FramebufferProps = { __webglFramebuffer?: WebGLFramebuffer };

/**
 * The trace pass: draws the half resolution reflection into its own target (`needsSwap` false: the scene colour the main
 * EffectPass reads is untouched until `SsrEffect` adds to it). The opaque colour copy is taken earlier in the frame, by
 * `sentinel` (see `SsrSystem`).
 */
export class SsrPass extends Pass {
  /** Held in a box: pmndrs `Pass.dispose` disposes every texture held directly, and these are borrowed. */
  private readonly src: { depth: THREE.Texture | null; input: THREE.WebGLRenderTarget | null; camera: THREE.PerspectiveCamera; effect: SsrEffect; focus: THREE.Vector3 | null };
  readonly copy: THREE.WebGLRenderTarget;
  readonly result: THREE.WebGLRenderTarget;
  private readonly trace: THREE.ShaderMaterial;
  private readonly size = new THREE.Vector2(1, 1);
  private copyReady = false;
  /** Frames the copy was taken in (debug: proves the sentinel fired before the transparents). */
  copies = 0;
  private readonly compact: boolean;

  constructor(camera: THREE.PerspectiveCamera, effect: SsrEffect, compact: boolean, params: SsrParams = SSR_PARAMS) {
    super('SsrPass');
    this.needsSwap = false;
    this.needsDepthTexture = false;
    this.compact = compact;
    this.src = { depth: null, input: null, camera, effect, focus: null };
    const rt = (format: THREE.PixelFormat, type: THREE.TextureDataType, name: string): THREE.WebGLRenderTarget => {
      const t = new THREE.WebGLRenderTarget(1, 1, { format, type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
      t.texture.colorSpace = THREE.NoColorSpace;
      t.texture.name = name;
      return t;
    };
    this.copy = compact ? rt(THREE.RGBFormat, THREE.UnsignedInt101111Type, 'SSR.copy') : rt(THREE.RGBAFormat, THREE.HalfFloatType, 'SSR.copy');
    this.result = rt(THREE.RGBAFormat, THREE.HalfFloatType, 'SSR.result');
    this.trace = traceMaterial(params);
    this.trace.uniforms['focusRadius']!.value = params.focusRadius;
    this.fullscreenMaterial = this.trace;
  }

  setInputs(input: THREE.WebGLRenderTarget, halfDepth: THREE.Texture | null): void {
    this.src.input = input;
    this.src.depth = halfDepth;
  }

  setFocus(focus: THREE.Vector3 | null): void {
    this.src.focus = focus;
  }

  override set mainCamera(camera: THREE.Camera) {
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) this.src.camera = camera as THREE.PerspectiveCamera;
  }

  override setSize(width: number, height: number): void {
    const s = ssrTargetSize(width, height);
    this.size.set(s.w, s.h);
    this.copy.setSize(s.w, s.h);
    this.result.setSize(s.w, s.h);
    this.copyReady = false;
  }

  /** Bytes of the SSR targets now (debug). */
  targetBytes(): number {
    return this.size.x * this.size.y * ((this.compact ? 4 : 8) + 8);
  }

  /**
   * Called from the sentinel, between the opaque and the transparent draws of the main render: blits the scene colour so
   * far into the half resolution copy (linear filter: a 2 x 2 box). Anything else being drawn (a planar reflection's own
   * scene render, a compile target) is left alone.
   */
  takeCopy(renderer: THREE.WebGLRenderer): void {
    const input = this.src.input;
    // The copy target is made outside the scene render (`render` below): making it here would rebind framebuffers mid pass.
    if (!input || !this.copyReady || renderer.getRenderTarget() !== input || input.scissorTest) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const from = (renderer.properties.get(input) as FramebufferProps).__webglFramebuffer;
    const to = (renderer.properties.get(this.copy) as FramebufferProps).__webglFramebuffer;
    if (!from || !to) return;
    const st = renderer.state;
    st.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, input.width, input.height, 0, 0, this.copy.width, this.copy.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    // Back to the render pass's target for both (three's cache then matches what is bound).
    st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, from);
    this.copies++;
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget | null): void {
    const depth = this.src.depth;
    if (!depth || !inputBuffer) return;
    if (!this.copyReady) {
      renderer.initRenderTarget(this.copy);
      this.copyReady = true;
    }
    const cam = this.src.camera;
    cam.updateMatrixWorld();
    const u = this.trace.uniforms as Record<string, THREE.IUniform>;
    u['tDepth']!.value = depth;
    u['tScene']!.value = inputBuffer.texture;
    u['tColor']!.value = this.copy.texture;
    (u['proj']!.value as THREE.Matrix4).copy(cam.projectionMatrix);
    (u['projInv']!.value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
    (u['halfSize']!.value as THREE.Vector2).copy(this.size);
    u['near']!.value = cam.near;
    u['far']!.value = cam.far;
    const f = this.src.focus;
    if (f) (u['focus']!.value as THREE.Vector3).copy(f).applyMatrix4(cam.matrixWorldInverse);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.result);
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
    this.src.effect.set('tSsr', this.result.texture);
  }

  setStrength(k: number): void {
    this.trace.uniforms['strength']!.value = k;
  }

  /** SSR only within this many metres of the focus (0: the whole screen; the TECH fallback for the GPU cap). */
  setFocusRadius(r: number): void {
    this.trace.uniforms['focusRadius']!.value = Math.max(0, r);
  }

  get focusRadius(): number {
    return this.trace.uniforms['focusRadius']!.value as number;
  }

  override dispose(): void {
    this.copy.dispose();
    this.result.dispose();
    this.trace.dispose();
  }
}

/**
 * The sentinel's degenerate triangle: one for the page, made at import and never freed (a quality switch rebuilds the
 * post stack, and a geometry made per stack moved `region('memory').liveGeometries` between presets).
 */
const SENTINEL_GEO = new THREE.BufferGeometry();
SENTINEL_GEO.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
const sentinelGeometry = (): THREE.BufferGeometry => SENTINEL_GEO;

/**
 * The SSR a High post stack builds: the trace pass (after the AO pass), its composite (after the AO's in the main pass)
 * and the sentinel that takes the opaque colour copy. `apply` turns it on or off with the look (no recompile either way).
 */
export class SsrSystem {
  readonly effect = new SsrEffect();
  readonly pass: SsrPass;
  /** A degenerate triangle drawn first among the transparents (it draws nothing); its `onBeforeRender` takes the copy. */
  readonly sentinel: THREE.Mesh;
  private strength = 0;
  private allowed = true;
  private forced = false;

  constructor(camera: THREE.PerspectiveCamera, compact: boolean, renderer: THREE.WebGLRenderer) {
    this.pass = new SsrPass(camera, this.effect, compact);
    const geo = sentinelGeometry();
    const mat = new THREE.ShaderMaterial({
      name: 'SsrSentinel',
      vertexShader: 'void main() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
      transparent: true,
      depthTest: false,
      depthWrite: false,
      colorWrite: false,
    });
    const s = new THREE.Mesh(geo, mat);
    s.name = 'ssr:sentinel';
    s.frustumCulled = false;
    s.castShadow = false;
    s.receiveShadow = false;
    s.renderOrder = -1e9;
    s.matrixAutoUpdate = false;
    s.onBeforeRender = (r) => this.pass.takeCopy(r);
    this.sentinel = s;
    void renderer;
    this.apply();
  }

  /** The look's strength (`reflectWet` x the region's wet floor), 0 = off. */
  setStrength(k: number): void {
    this.strength = Math.max(0, k);
    this.apply();
  }

  /** Off while the AO (whose half depth it traces) is off, or by a debug pin. */
  setAllowed(on: boolean): void {
    this.allowed = on;
    this.apply();
  }

  /** Warm ups draw it on whatever the look says, so its programs exist before the first wet frame. */
  setForced(on: boolean): void {
    this.forced = on;
    this.apply();
  }

  get active(): boolean {
    return this.allowed && (this.forced || this.strength > 0);
  }

  get currentStrength(): number {
    return this.strength;
  }

  private apply(): void {
    const on = this.active;
    const k = this.forced ? Math.max(this.strength, 1) : this.strength;
    this.pass.enabled = on;
    this.sentinel.visible = on;
    this.pass.setStrength(on ? k : 0);
    this.effect.set('strength', on ? 1 : 0);
    ssrWetUniform.value = on ? k : 0;
  }

  setScene(scene: THREE.Scene): void {
    if (this.sentinel.parent !== scene) scene.add(this.sentinel);
  }

  /** The sentinel and the marker's strength; the pass and the effect are the composer's (it disposes them). */
  dispose(): void {
    this.sentinel.removeFromParent();
    (this.sentinel.material as THREE.Material).dispose();
    ssrWetUniform.value = 0;
  }
}
