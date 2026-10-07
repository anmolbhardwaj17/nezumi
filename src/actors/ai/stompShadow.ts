import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { COMBAT, type Attack } from './combat';

/**
 * The warning on the floor while a human winds up a stomp (STYLE_BIBLE detection red). A dark disc the size of the hit
 * circle (0.18 m) with a red rim and a ring that closes in from 0.36 m to the rim over the 0.6 s wind-up, so the rat can
 * read both where and when. Basic materials: the warning must read on a black night floor, so it ignores the lights.
 * Lives as a child of the guard's root (local +z is the landing direction); `start` gives the world spot.
 */
const RED = 0xe2382b;
const FLOOR_LIFT = 0.006;

export class StompShadow {
  readonly object = new THREE.Group();
  private readonly disc: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly closing: THREE.Mesh;
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  /** Visible fraction after the contact (the mark fades out). */
  private fade = 0;

  constructor() {
    const mk = (geo: THREE.BufferGeometry, color: number, opacity: number, order: number): THREE.Mesh => {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      this.geos.push(geo);
      this.mats.push(mat);
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = order;
      m.frustumCulled = false;
      this.object.add(m);
      return m;
    };
    const R = COMBAT.hitRadius;
    // A dark red disc (reads on a pale and on a black floor), a bright rim at the hit radius and a ring that closes in on it.
    this.disc = mk(new THREE.CircleGeometry(R, 40), 0x3a0905, 0.6, 5);
    this.rim = mk(new THREE.RingGeometry(R - 0.03, R, 48), RED, 1, 6);
    this.closing = mk(new THREE.RingGeometry(0.9, 1, 48), RED, 0.9, 6);
    this.object.name = 'stomp_shadow';
    this.object.visible = false;
  }

  /** Puts the mark on a world spot (the guard root is at the feet, so the spot is converted to its frame by the caller's yaw: here the root is not rotated, the mark is placed in world space and re-parented-free). */
  start(spot: Vec3Tuple, feetY: number): void {
    this.spot = [spot[0], feetY, spot[2]];
    this.fade = 1;
  }

  private spot: Vec3Tuple = [0, 0, 0];

  /** Per step: shows the mark during the wind-up, fades it after the contact, hides it otherwise. */
  update(attack: Attack, feetY: number): void {
    const winding = attack.phase === 'windup';
    const after = attack.phase === 'recover';
    if (!winding && !after) {
      this.fade = 0;
      this.object.visible = false;
      return;
    }
    const parent = this.object.parent;
    if (parent) {
      // The guard root carries the yaw: convert the world spot into its frame.
      const local = parent.worldToLocal(new THREE.Vector3(this.spot[0], feetY + FLOOR_LIFT, this.spot[2]));
      this.object.position.copy(local);
      // Undo the root's yaw so the mark sits flat and round whatever way he faces (it is a circle anyway).
    }
    const t = Math.min(1, attack.t / COMBAT.stompWindup);
    this.object.visible = true;
    if (winding) {
      const k = t * t;
      (this.disc.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.45 * k;
      const pulse = 0.78 + 0.22 * Math.sin(attack.t * 28);
      (this.rim.material as THREE.MeshBasicMaterial).opacity = pulse;
      const s = COMBAT.hitRadius * (1 + 1 * (1 - t));
      this.closing.scale.set(s, s, 1);
      (this.closing.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.6 * t;
      this.closing.visible = true;
    } else {
      this.fade = Math.max(0, 1 - (attack.t - COMBAT.stompWindup) / 0.35);
      (this.disc.material as THREE.MeshBasicMaterial).opacity = 0.9 * this.fade;
      (this.rim.material as THREE.MeshBasicMaterial).opacity = this.fade;
      this.closing.visible = false;
      this.object.visible = this.fade > 0.01;
    }
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
