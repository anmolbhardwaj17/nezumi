import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BROOM } from './idleLayer';

/**
 * P2B-031: the shopkeeper's broom for the sweep idle. One small mesh (one draw call, only drawn while the act shows it) in the
 * rig frame of the human: a bamboo handle from the bristle head up through his left palm, and a straw head splayed on the
 * floor. Placed every step from the palm and the bristle bottom the idle layer computes; it fades in and out with the act.
 */
export class BroomProp {
  readonly object: THREE.Mesh;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly up = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly nrm = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();

  constructor() {
    const parts: THREE.BufferGeometry[] = [];
    const tint = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
      const c = new THREE.Color(hex);
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g.index ? g.toNonIndexed() : g;
    };
    // Bristle head: a fan, wide and splayed at the floor, bound tight at the top (local y up the handle, x across, z its thickness).
    const head = new THREE.CylinderGeometry(1, 1, BROOM.head, 4, 3, false, Math.PI / 4);
    const pos = head.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) + BROOM.head / 2;
      const k = Math.min(1, Math.max(0, 1 - y / BROOM.head));
      const wx = 0.05 + (BROOM.width / 2 - 0.05) * k ** 1.4;
      const wz = 0.016 + 0.01 * k;
      pos.setXYZ(i, Math.sign(pos.getX(i)) * wx * Math.min(1, Math.abs(pos.getX(i)) * Math.SQRT2), y, Math.sign(pos.getZ(i)) * wz * Math.min(1, Math.abs(pos.getZ(i)) * Math.SQRT2));
    }
    head.computeVertexNormals();
    parts.push(tint(head, 0x8a6a3c));
    // Two binding bands round the top of the head.
    for (const y of [BROOM.head * 0.78, BROOM.head * 0.92]) {
      const band = new THREE.BoxGeometry(0.11, 0.012, 0.036);
      band.translate(0, y, 0);
      parts.push(tint(band, 0x3a2418));
    }
    // Bamboo handle from inside the head to a little above the palm, with two nodes.
    const top = BROOM.length + 0.06;
    const handle = new THREE.CylinderGeometry(0.0115, 0.012, top - BROOM.head * 0.7, 8, 1);
    handle.translate(0, (top + BROOM.head * 0.7) / 2, 0);
    parts.push(tint(handle, 0xb39a62));
    for (const y of [0.55, 0.85]) {
      const node = new THREE.CylinderGeometry(0.0135, 0.0135, 0.008, 8, 1);
      node.translate(0, y, 0);
      parts.push(tint(node, 0x8f7444));
    }
    const geo = mergeGeometries(parts) as THREE.BufferGeometry;
    for (const p of parts) p.dispose();
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    this.object = new THREE.Mesh(geo, this.mat);
    this.object.name = 'idle:broom';
    this.object.castShadow = true;
    this.object.visible = false;
    this.object.matrixAutoUpdate = false;
  }

  /** Puts the broom between the palm and the bristle bottom (rig space), at `opacity` (0 hides it). */
  update(palm: THREE.Vector3, tip: THREE.Vector3, opacity: number): void {
    if (opacity <= 0.001) {
      this.object.visible = false;
      return;
    }
    this.object.visible = true;
    this.mat.transparent = opacity < 0.999;
    this.mat.opacity = opacity;
    this.mat.depthWrite = opacity >= 0.999;
    const up = this.up.subVectors(palm, tip).normalize();
    const fwd = this.fwd.set(tip.x - palm.x, 0, tip.z - palm.z);
    if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1);
    fwd.normalize();
    const side = this.side.crossVectors(up, fwd).normalize();
    const nrm = this.nrm.crossVectors(side, up).normalize();
    this.basis.makeBasis(side, up, nrm);
    // Lift it so the lowest bristle corner touches the floor (the head is tilted toward its face).
    const lift = 0.026 * Math.abs(nrm.y);
    this.basis.setPosition(tip.x, tip.y + lift, tip.z);
    this.object.matrix.copy(this.basis);
    this.object.matrixWorldNeedsUpdate = true;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.mat.dispose();
  }
}
