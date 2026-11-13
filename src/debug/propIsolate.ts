import * as THREE from 'three';
import { touchesBox, type PropBox } from './propCost';

/**
 * P7-234 prop audit (debug only, `region('propIsolate', ...)`): shows only what lies in a world box. Six global clipping
 * planes cut the merged region meshes at the box faces, every drawable that does not reach the box is hidden (sky, water
 * sheets and far blocks drawn with shader materials ignore clipping), and the background turns a flat neutral grey.
 * `neutral` adds a soft white sky light and a key from the camera side so a dark corner prop still reads. `off()` puts
 * every change back.
 */
export class PropIsolation {
  private hidden: THREE.Object3D[] = [];
  private lights: THREE.Light[] = [];
  private prevBackground: THREE.Scene['background'] = null;
  private prevPlanes: THREE.Plane[] = [];
  private active = false;

  constructor(private readonly scene: THREE.Scene, private readonly renderer: THREE.WebGLRenderer) {}

  get on(): boolean {
    return this.active;
  }

  isolate(box: PropBox, opts: { neutral?: boolean; background?: number; from?: [number, number, number] } = {}): void {
    this.off();
    this.active = true;
    const [x0, y0, z0] = box.min;
    const [x1, y1, z1] = box.max;
    this.prevPlanes = this.renderer.clippingPlanes;
    this.renderer.clippingPlanes = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), -x0),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), x1),
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -y0),
      new THREE.Plane(new THREE.Vector3(0, -1, 0), y1),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), -z0),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), z1),
    ];
    this.scene.updateMatrixWorld(true);
    this.scene.traverse((o) => {
      const d = o as THREE.Mesh;
      if (!(d.isMesh || (d as unknown as THREE.Points).isPoints || (d as unknown as THREE.Line).isLine || (d as unknown as THREE.Sprite).isSprite)) return;
      if (!o.visible) return;
      if ((d as THREE.SkinnedMesh).isSkinnedMesh) return; // actors: clipping alone keeps the rat beside the prop
      // Shader materials (sky, water, haze) ignore the clipping planes: hide them even when they reach the box.
      const mats = Array.isArray(d.material) ? d.material : [d.material];
      const clippable = mats.every((m) => m && !(m as THREE.ShaderMaterial).isShaderMaterial);
      if (d.isMesh && clippable && touchesBox(d, box)) return;
      o.visible = false;
      this.hidden.push(o);
    });
    this.prevBackground = this.scene.background;
    this.scene.background = new THREE.Color(opts.background ?? 0x55585c);
    if (opts.neutral) {
      const sky = new THREE.HemisphereLight(0xe8eef4, 0x4a4640, 1.3);
      sky.name = 'prop_audit_sky';
      const key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.name = 'prop_audit_key';
      const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2] as const;
      const from = opts.from ?? [c[0] + 1, c[1] + 2, c[2] + 2];
      key.position.set(from[0] - 0.6 * (from[0] - c[0]) + 1.2, Math.max(from[1], c[1]) + 2.5, from[2]);
      key.target.position.set(c[0], c[1], c[2]);
      this.scene.add(sky, key, key.target);
      this.lights.push(sky, key);
    }
  }

  off(): void {
    if (!this.active) return;
    this.active = false;
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
    for (const l of this.lights) {
      l.removeFromParent();
      if ((l as THREE.DirectionalLight).target) (l as THREE.DirectionalLight).target.removeFromParent();
      l.dispose();
    }
    this.lights = [];
    this.renderer.clippingPlanes = this.prevPlanes;
    this.scene.background = this.prevBackground;
  }
}
