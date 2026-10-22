import * as THREE from 'three';

/**
 * P4-013: the crowd's ground shadows. Pedestrians cast no shadow map shadow (eight walkers in the key light and the region's
 * spot cost about 4 draw calls and 40k triangles each, over test_street's budget); each gets a soft dark ellipse on the floor
 * under his feet instead, all of them one instanced draw. Render only.
 */
const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;
const FRAG = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  float a = (1.0 - smoothstep(0.25, 1.0, r)) * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

/** Size of a shadow (m, across x the shoulders, along z the stride) and its darkest opacity. */
export const CROWD_SHADOW = { width: 0.62, length: 0.9, opacity: 0.5, lift: 0.004 } as const;

export class CrowdShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly geo: THREE.PlaneGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(readonly capacity: number) {
    this.geo = new THREE.PlaneGeometry(CROWD_SHADOW.width, CROWD_SHADOW.length);
    this.geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: CROWD_SHADOW.opacity } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mat.name = 'crowd_shadow';
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, Math.max(1, capacity));
    this.mesh.name = 'crowd_shadows';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 2;
    // The walkers move each frame: the instances' bounds are not kept (a sphere round all of them would go stale).
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** Lays one shadow per walker (feet position and heading); the rest are not drawn. */
  set(list: ReadonlyArray<{ pos: readonly [number, number, number]; yaw: number }>): void {
    const n = Math.min(list.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const w = list[i];
      if (!w) continue;
      this.p.set(w.pos[0], w.pos[1] + CROWD_SHADOW.lift, w.pos[2]);
      this.q.setFromAxisAngle(this.up, w.yaw);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}
