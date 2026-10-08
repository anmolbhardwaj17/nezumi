import * as THREE from 'three';
import type { LightingPreset } from './look';

const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }';
const SKY_FRAG = 'varying vec3 vDir; uniform vec3 top; uniform vec3 horizon; void main(){ float t = smoothstep(-0.05, 0.6, vDir.y); gl_FragColor = vec4(mix(horizon, top, t), 1.0); }';

export interface ShadowBounds {
  center: THREE.Vector3;
  /** Half size of the key light shadow box in meters (keep it tight: the world is rat scale). */
  halfSize: number;
  /** The box follows the player (rat scale: a 5 m box keeps can sized shadows sharp). Without a player it stays at `center`. */
  follow?: boolean;
}

/**
 * Per-scene lighting: hemisphere fill, key directional (moon or sun, the only default shadow caster), sky dome and
 * exponential fog. `apply` re-targets all of it to a LightingPreset, so changing time of day is one call.
 */
export class LightingRig {
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
  readonly key = new THREE.DirectionalLight(0xffffff, 1);
  /** Readability lights that follow the rat: soft fill on the camera side, cool rim on the far side. No shadows, no visible source. */
  readonly fill = new THREE.PointLight(0xffffff, 0, 4, 1.6);
  readonly rim = new THREE.PointLight(0xffffff, 0, 4, 1.6);
  readonly fog = new THREE.FogExp2(0x000000, 0.05);
  private readonly sky: THREE.Mesh;
  private readonly skyUniforms = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } };
  private bounds: ShadowBounds = { center: new THREE.Vector3(), halfSize: 5 };

  constructor(readonly scene: THREE.Scene, shadowMapSize: number) {
    this.hemi.name = 'rig:hemi';
    this.key.name = 'rig:key';
    this.fill.name = 'rig:fill';
    this.rim.name = 'rig:rim';
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.012;
    this.key.shadow.radius = 3;
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 12),
      new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG }),
    );
    this.sky.name = 'rig:sky';
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.sky.scale.setScalar(40);
    scene.add(this.hemi, this.key, this.key.target, this.sky, this.fill, this.rim);
    scene.fog = this.fog;
    this.setShadowBounds(this.bounds);
  }

  setShadowBounds(b: ShadowBounds): void {
    this.bounds = b;
    const c = this.key.shadow.camera;
    c.left = -b.halfSize;
    c.right = b.halfSize;
    c.top = b.halfSize;
    c.bottom = -b.halfSize;
    c.near = 0.5;
    c.far = b.halfSize * 6;
    c.updateProjectionMatrix();
    this.key.target.position.copy(b.center);
    this.key.target.updateMatrixWorld();
  }

  /**
   * Moves the shadow box (and the key light with it, same direction) to `c`, snapped to whole shadow texels in light
   * space so the shadows do not shimmer while the box follows the player.
   */
  setShadowCenter(c: THREE.Vector3): void {
    const key = this.key;
    const offset = key.position.clone().sub(key.target.position);
    const dir = offset.clone().normalize().negate();
    if (dir.lengthSq() < 0.5) return;
    const texel = (2 * this.bounds.halfSize) / key.shadow.mapSize.x;
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
    const inv = m.clone().invert();
    const l = c.clone().applyMatrix4(inv);
    l.x = Math.round(l.x / texel) * texel;
    l.y = Math.round(l.y / texel) * texel;
    const snapped = l.applyMatrix4(m);
    this.bounds = { ...this.bounds, center: snapped };
    key.target.position.copy(snapped);
    key.position.copy(snapped).add(offset);
    key.target.updateMatrixWorld();
  }

  apply(p: LightingPreset, shadowsEnabled = true): void {
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    this.key.color.setHex(p.keyColor);
    this.key.intensity = p.keyIntensity;
    this.key.castShadow = shadowsEnabled;
    const el = THREE.MathUtils.degToRad(p.keyElevationDeg);
    const az = THREE.MathUtils.degToRad(p.keyAzimuthDeg);
    const d = this.bounds.halfSize * 3;
    this.key.position.set(
      this.bounds.center.x + Math.sin(az) * Math.cos(el) * d,
      this.bounds.center.y + Math.sin(el) * d,
      this.bounds.center.z + Math.cos(az) * Math.cos(el) * d,
    );
    this.fill.color.setHex(p.fillColor);
    this.fill.intensity = p.fillIntensity;
    this.fillBase = p.fillIntensity;
    this.fill.visible = p.fillIntensity > 0;
    this.rim.color.setHex(p.rimColor);
    this.rim.intensity = p.rimIntensity;
    this.rim.visible = p.rimIntensity > 0;
    this.fog.color.setHex(p.fogColor);
    this.fog.density = p.fogDensity;
    this.skyUniforms.top.value.setHex(p.skyTop);
    this.skyUniforms.horizon.value.setHex(p.skyHorizon);
  }

  /**
   * Places the readability lights around the rat's feet. `toCamera` is the horizontal direction from the rat to the camera
   * (any length; zero keeps the last one). Fill sits above and toward the camera so the rat's back and the floor ahead glow;
   * the rim sits above and beyond the rat so its silhouette gets an edge.
   */
  /**
   * `low` (0 to 1, the camera's tunnel framing): under a low ceiling the fill and rim drop to just above the rat's back, so
   * they light the rat and the underside over it (from above the board or drawer they only lit its top and left the ceiling
   * pure black).
   */
  setFocus(feet: THREE.Vector3, toCamera: THREE.Vector3, low = 0): void {
    const h = Math.hypot(toCamera.x, toCamera.z);
    if (h > 1e-4) this.focusDir.set(toCamera.x / h, 0, toCamera.z / h);
    const d = this.focusDir;
    const k = Math.min(1, Math.max(0, low));
    // In a tunnel the fill keeps its distance (closer it burns the rat and the pocket walls white) and is a little dimmer.
    this.fill.position.set(feet.x + d.x * 0.35, feet.y + 0.45 + (0.07 - 0.45) * k, feet.z + d.z * 0.35);
    if (this.fill.visible) this.fill.intensity = this.fillBase * (1 - 0.2 * k);
    this.rim.position.set(feet.x - d.x * 0.45 - d.z * 0.2, feet.y + 0.3 + (0.06 - 0.3) * k, feet.z - d.z * 0.45 + d.x * 0.2);
  }

  private readonly focusDir = new THREE.Vector3(0, 0, 1);
  /** Fill intensity from the preset (`setFocus` dims it in tunnels). */
  private fillBase = 0;

  /** Keeps the sky dome centred on the camera so it never parallaxes. */
  follow(camera: THREE.Camera): void {
    camera.getWorldPosition(this.sky.position);
  }

  dispose(): void {
    this.scene.remove(this.hemi, this.key, this.key.target, this.sky, this.fill, this.rim);
    this.key.shadow.map?.dispose();
    this.sky.geometry.dispose();
    (this.sky.material as THREE.Material).dispose();
    this.scene.fog = null;
  }
}
