import * as THREE from 'three';
import { skipInReflections } from '../../../render/puddle';
import { h01 } from './dressing';

/**
 * P7-176 fireflies at the shrine by night (render only): a few dozen soft warm green points drifting slowly in the side
 * grounds, over the hill beyond the fences and low along the fences inside, each glowing on and off on its own slow beat.
 * One Points draw; every motion is in the vertex shader from the region's visual clock (`update(t)`), so a held clock holds
 * them and two builds draw the same frame. No fog (a glow), no depth write, additive and small (the rubric's small bloom).
 */

/** Where they drift: boxes (x0, y0, z0, x1, y1, z1) and how many in each. */
export const FIREFLY_ZONES: ReadonlyArray<{ box: readonly [number, number, number, number, number, number]; n: number }> = [
  // Beyond the south bamboo fence among the side shrines and the bushes.
  { box: [4.5, 0.15, -2.4, 29.0, 1.4, -0.2], n: 22 },
  // Low along the south fence inside (seen at rat height).
  { box: [4.5, 0.12, 0.45, 20.5, 0.9, 1.6], n: 10 },
  // Over the north fence among the camellias and the bamboo.
  { box: [4.0, 1.0, 10.0, 15.2, 2.6, 11.6], n: 9 },
  { box: [21.0, 1.0, 10.0, 29.0, 2.6, 11.4], n: 4 },
  // P7-312: a few drawn to the forecourt's stone lanterns (off the sando, at and over the lanterns' height).
  { box: [5.7, 0.6, 2.2, 7.3, 1.9, 2.9], n: 3 },
  { box: [5.7, 0.6, 7.1, 7.3, 1.9, 7.8], n: 3 },
];

const VERT = /* glsl */ `
attribute vec4 aSeed;
attribute vec3 aSpan;
uniform float uTime;
uniform float uScale;
varying float vGlow;
void main() {
  float t = uTime;
  vec3 p = position;
  // A slow wander round its home (three incommensurate sines per axis), clamped to its zone's half span.
  p.x += aSpan.x * (0.55 * sin(t * 0.21 + aSeed.x * 6.2832) + 0.3 * sin(t * 0.37 + aSeed.y * 9.0));
  p.y += aSpan.y * (0.6 * sin(t * 0.29 + aSeed.z * 6.2832) + 0.25 * sin(t * 0.53 + aSeed.x * 4.0));
  p.z += aSpan.z * (0.55 * sin(t * 0.17 + aSeed.y * 6.2832) + 0.3 * sin(t * 0.41 + aSeed.z * 7.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // On for a couple of seconds, off for a few (each its own period and phase). P7-206: on longer (more lit at once) and
  // never quite out (a faint ember between flashes), a 4 px floor so a far one is still a dot at 1x.
  float period = 3.5 + aSeed.w * 4.0;
  float ph = fract(t / period + aSeed.x);
  vGlow = 0.12 + 0.88 * smoothstep(0.0, 0.15, ph) * (1.0 - smoothstep(0.45, 0.7, ph));
  float px = 0.06 * uScale / max(0.2, -mv.z);
  gl_PointSize = clamp(px, 4.0, 14.0) * (0.7 + 0.3 * vGlow);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vGlow;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d) * 4.0;
  // P7-206: a hot pale core (readable at 1x) inside the green halo; the halo stays small (no blobs).
  float core = exp(-r * 22.0);
  float a = (1.3 * core + 0.6 * exp(-r * 8.0) + 0.18 * exp(-r * 2.5)) * vGlow;
  if (a < 0.01) discard;
  vec3 col = mix(uColor, vec3(1.0, 1.0, 0.82) * 2.2, core);
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Fireflies {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly count: number;
  private readonly bufSize = new THREE.Vector2();
  private readonly unskip: () => void;

  constructor(root: THREE.Object3D) {
    const pos: number[] = [];
    const seed: number[] = [];
    const span: number[] = [];
    let i = 0;
    for (const z of FIREFLY_ZONES) {
      const [x0, y0, z0, x1, y1, z1] = z.box;
      for (let k = 0; k < z.n; k++, i++) {
        pos.push(x0 + (x1 - x0) * h01(i, 91), y0 + (y1 - y0) * h01(i, 93), z0 + (z1 - z0) * h01(i, 95));
        seed.push(h01(i, 97), h01(i, 99), h01(i, 101), h01(i, 103));
        span.push(Math.min(0.9, (x1 - x0) / 2), Math.min(0.35, (y1 - y0) / 2), Math.min(0.5, (z1 - z0) / 2));
      }
    }
    this.count = i;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
    g.setAttribute('aSpan', new THREE.Float32BufferAttribute(span, 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(16, 1, 5), 40);
    const mat = new THREE.ShaderMaterial({
      name: 'ish_fireflies',
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uScale: { value: 500 }, uColor: { value: new THREE.Color(0xcfe880).multiplyScalar(1.6) } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    mat.userData['noOccluderDither'] = true;
    const pts = new THREE.Points(g, mat);
    pts.name = 'ish_fireflies';
    pts.renderOrder = 2;
    pts.userData['reflectCard'] = false;
    pts.onBeforeRender = (renderer, _scene, camera) => {
      const cam = camera as THREE.PerspectiveCamera;
      if (!cam.isPerspectiveCamera) return;
      renderer.getDrawingBufferSize(this.bufSize);
      mat.uniforms['uScale']!.value = this.bufSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    };
    root.add(pts);
    this.unskip = skipInReflections(pts);
    this.points = pts;
  }

  update(t: number): void {
    this.points.material.uniforms['uTime']!.value = t;
  }

  dispose(): void {
    this.unskip();
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
