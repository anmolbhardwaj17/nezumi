import * as THREE from 'three';
import { FX_KIND, fxAlpha, fxSize, type FxPool } from './fxKit';

/**
 * P5-055: the gameplay VFX kit's one draw: an instanced quad per live particle (`FxPool`), shaped in the shader by kind
 * (soft puff, droplet, flat water ring, chip fleck, star, twinkle). Premultiplied blending (ONE, ONE_MINUS_SRC_ALPHA), so a
 * covering puff and an added light spark share one material and one draw call: a spark writes its light with alpha 0. Never
 * mirrored, never dithered, no shadow, no fog. The mesh is visible only while something is live (plus a couple of warm up
 * frames after it joins a scene, so its program compiles under the load and not on the first landing).
 */

const STRIDE = 4;

const VERT = /* glsl */ `
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iC;
uniform float uPx;
varying vec2 vUv;
varying float vKind;
varying float vAlpha;
varying vec4 vCol;
void main() {
  vec3 base = iA.xyz;
  float size = iA.w;
  float kind = iB.x;
  float alpha = iB.y;
  float rot = iB.z;
  vec3 pos;
  if (kind > 1.5 && kind < 2.5) {
    // A water ring, flat on the surface (the quad's +y runs to -z so it faces up).
    pos = base + vec3(position.x, 0.0, -position.y) * (2.0 * size);
    gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  } else {
    // A billboard, never under about 1.5 pixels across (its alpha thinned by as much), turned by its spin.
    vec4 c = viewMatrix * vec4(base, 1.0);
    // A spark sits on the surface it hit: pulled a little toward the camera so the body it struck never cuts it in half.
    if (kind > 3.5) c.xyz -= normalize(c.xyz) * min(0.05, size * 1.2);
    float dist = max(0.01, -c.z);
    float w = max(size, dist * 0.75 / uPx);
    alpha *= (size / w) * (size / w);
    float cr = cos(rot);
    float sr = sin(rot);
    vec2 q = vec2(position.x * cr - position.y * sr, position.x * sr + position.y * cr);
    // Chips are slivers (narrow one way).
    if (kind > 2.5 && kind < 3.5) q.y *= 0.55;
    c.xy += q * (2.0 * w);
    gl_Position = projectionMatrix * c;
  }
  vUv = uv;
  vKind = kind;
  vAlpha = alpha;
  vCol = iC;
}
`;

const FRAG = /* glsl */ `
varying vec2 vUv;
varying float vKind;
varying float vAlpha;
varying vec4 vCol;
void main() {
  vec2 d = vUv * 2.0 - 1.0;
  float r2 = dot(d, d);
  float a;
  if (vKind < 0.5) {
    a = 1.0 - smoothstep(0.08, 1.0, r2);
  } else if (vKind < 1.5) {
    a = 1.0 - smoothstep(0.35, 1.0, r2);
  } else if (vKind < 2.5) {
    float r = sqrt(r2);
    // A thin line (about a tenth of the radius), soft on both sides.
    a = smoothstep(0.86, 0.92, r) * (1.0 - smoothstep(0.95, 1.0, r));
  } else if (vKind < 3.5) {
    float m = max(abs(d.x), abs(d.y));
    a = 1.0 - smoothstep(0.62, 0.95, m);
  } else {
    // A star: a soft core and two thin cross arms (a twinkle has a smaller core).
    float core = exp(-r2 * (vKind < 4.5 ? 12.0 : 16.0));
    float ax = (1.0 - smoothstep(0.0, 0.12, abs(d.y))) * pow(1.0 - abs(d.x), 1.5);
    float ay = (1.0 - smoothstep(0.0, 0.12, abs(d.x))) * pow(1.0 - abs(d.y), 1.5);
    a = max(core, max(ax, ay) * 0.95);
  }
  a *= vAlpha;
  if (a < 0.003) discard;
  // Premultiplied: a spark (vCol.a = 1) adds its light and leaves the alpha alone; a puff covers what is behind it.
  gl_FragColor = vec4(vCol.rgb * a, a * (1.0 - vCol.a));
}
`;

let shared: THREE.ShaderMaterial | null = null;
function fxMaterial(): THREE.ShaderMaterial {
  shared ??= new THREE.ShaderMaterial({
    name: 'GameplayFx',
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uPx: { value: 600 } },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  shared.userData['noOccluderDither'] = true;
  return shared;
}

const _c = new THREE.Color();

export class FxMesh {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly c: THREE.InstancedBufferAttribute;
  /** Instances drawn by the last write. */
  drawn = 0;
  /** Frames left drawing one clear instance (the program's warm up after joining a scene). */
  warm = 0;

  constructor(max: number) {
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * STRIDE), STRIDE);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(max * STRIDE), STRIDE);
    this.c = new THREE.InstancedBufferAttribute(new Float32Array(max * STRIDE), STRIDE);
    for (const at of [this.a, this.b, this.c]) at.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', this.a);
    geo.setAttribute('iB', this.b);
    geo.setAttribute('iC', this.c);
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.mesh = new THREE.Mesh(geo, fxMaterial());
    this.mesh.name = 'gameplay_fx';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 9;
    this.mesh.userData['reflectCard'] = false;
    this.mesh.visible = false;
  }

  /**
   * Writes the live particles (alpha times each one's face factor; water lit as display light over `exposure`) and the
   * pixel scale. Returns the count drawn.
   */
  write(pool: FxPool, exposure: number, pxScale: number): number {
    const A = this.a.array as Float32Array;
    const B = this.b.array as Float32Array;
    const C = this.c.array as Float32Array;
    const ex = Math.max(0.05, exposure);
    let n = 0;
    for (let i = 0; i < pool.cap; i++) {
      const p = pool.particles[i];
      if (!p || p.age >= p.life) continue;
      const alpha = fxAlpha(p) * p.faceMul;
      if (alpha <= 0.002) continue;
      const o = n * STRIDE;
      A[o] = p.x;
      A[o + 1] = p.y;
      A[o + 2] = p.z;
      A[o + 3] = fxSize(p);
      B[o] = p.kind;
      B[o + 1] = alpha;
      B[o + 2] = p.rot;
      B[o + 3] = 0;
      _c.setHex(p.color);
      const k = p.bright * (p.water ? 0.85 / ex : 1);
      C[o] = _c.r * k;
      C[o + 1] = _c.g * k;
      C[o + 2] = _c.b * k;
      C[o + 3] = p.add;
      n++;
    }
    if (n === 0 && this.warm > 0) {
      // One clear instance (alpha 0 is discarded) so the program compiles and draws once.
      A.set([0, -1000, 0, 0.001], 0);
      B.set([FX_KIND.puff, 0, 0, 0], 0);
      C.set([0, 0, 0, 0], 0);
      n = 1;
      this.warm--;
    }
    this.drawn = n;
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      for (const at of [this.a, this.b, this.c]) {
        at.clearUpdateRanges();
        at.addUpdateRange(0, n * STRIDE);
        at.needsUpdate = true;
      }
    }
    this.mesh.material.uniforms['uPx']!.value = pxScale;
    return n;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}
