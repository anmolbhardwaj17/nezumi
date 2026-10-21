import * as THREE from 'three';

/**
 * The crow's shadow on the roof (P4-006): one flat quad with a soft crow silhouette drawn in its shader (body, head, tail
 * wedge, spread wings), so the telegraph reads as a bird. Under a circling crow it is faint and blurred at the crow's
 * place; in a dive it sits on the spot and grows, darkens and sharpens over the dive (the telegraph), and from the aim
 * (0.4 s before impact) the 0.35 m hit circle shows as a dark ring. One draw, never in the shadow pass, no depth write.
 */
const VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uSpan;
uniform float uOpacity;
uniform float uSoft;
uniform float uYaw;
uniform float uRing;
uniform float uRingR;
varying vec2 vP;

float ell(vec2 p, vec2 c, vec2 r) {
  vec2 q = (p - c) / r;
  return (length(q) - 1.0) * min(r.x, r.y);
}

void main() {
  float c = cos(uYaw);
  float s = sin(uYaw);
  // Into the bird's frame: +y forward (its heading), x across the wings.
  vec2 p = vec2(c * vP.x - s * vP.y, s * vP.x + c * vP.y);
  float S = uSpan;
  float d = ell(p, vec2(0.0, 0.0), vec2(0.065, 0.23) * S);
  d = min(d, ell(p, vec2(0.0, 0.24 * S), vec2(0.048, 0.06) * S));
  // Tail: a wedge widening behind the body.
  float tz = -p.y / S;
  float tw = mix(0.035, 0.1, clamp((tz - 0.18) / 0.22, 0.0, 1.0));
  float tail = max(max(abs(p.x) - tw * S, (0.18 - tz) * S), (tz - 0.42) * S);
  d = min(d, tail);
  // Wings: tapering chord, swept a little, round tips.
  float ax = abs(p.x) / S;
  float lead = (0.07 - 0.05 * ax) * S;
  float trail = (-0.11 + 0.06 * ax) * S;
  float wing = max(max(p.y - lead, trail - p.y), (ax - 0.5) * S);
  d = min(d, wing);
  float w = mix(0.012, 0.16, uSoft) * S;
  float a = 1.0 - smoothstep(-w, w, d);
  // The hit circle: a dark ring and a faint fill.
  float r = length(vP);
  float ring = (1.0 - smoothstep(0.012, 0.03, abs(r - uRingR))) * 0.8 + (1.0 - smoothstep(uRingR - 0.01, uRingR, r)) * 0.18;
  float alpha = max(a * uOpacity, ring * uRing);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class CrowShadow {
  readonly mesh: THREE.Mesh;
  private readonly geo: THREE.PlaneGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly u: { uSpan: { value: number }; uOpacity: { value: number }; uSoft: { value: number }; uYaw: { value: number }; uRing: { value: number }; uRingR: { value: number } };

  constructor(ringRadius: number) {
    this.geo = new THREE.PlaneGeometry(2.2, 2.2);
    this.geo.rotateX(-Math.PI / 2);
    this.u = { uSpan: { value: 0.5 }, uOpacity: { value: 0 }, uSoft: { value: 1 }, uYaw: { value: 0 }, uRing: { value: 0 }, uRingR: { value: ringRadius } };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mat.name = 'crow_shadow';
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'crow_shadow';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = true;
    this.mesh.visible = false;
  }

  /** Shows it at `pos` (the floor point, y just over the roof). */
  set(o: { pos: readonly [number, number, number]; span: number; opacity: number; soft: number; yaw: number; ring: number }): void {
    this.mesh.visible = o.opacity > 0.002 || o.ring > 0.002;
    this.mesh.position.set(o.pos[0], o.pos[1] + 0.004, o.pos[2]);
    this.u.uSpan.value = o.span;
    this.u.uOpacity.value = o.opacity;
    this.u.uSoft.value = o.soft;
    // The quad's x, z are world x, z; the shader's +y is the bird's heading (world yaw 0 = +z).
    this.u.uYaw.value = o.yaw;
    this.u.uRing.value = o.ring;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  /** What it shows now (the debug snapshot). */
  info(): { visible: boolean; span: number; opacity: number; ring: number; pos: [number, number, number] } {
    const r = (x: number): number => Math.round(x * 1000) / 1000;
    const p = this.mesh.position;
    return { visible: this.mesh.visible, span: r(this.u.uSpan.value), opacity: r(this.u.uOpacity.value), ring: r(this.u.uRing.value), pos: [r(p.x), r(p.y), r(p.z)] };
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}
