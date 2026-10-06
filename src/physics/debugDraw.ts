import * as THREE from 'three';
import type { PhysicsWorld } from './world';

/** Draws Rapier's debug lines as one LineSegments object, rebuilt each frame it is visible. Off by default. */
export class ColliderDebugDraw {
  readonly object: THREE.LineSegments;
  private readonly material = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, toneMapped: false });
  private on = false;

  constructor(private readonly physics: PhysicsWorld) {
    this.object = new THREE.LineSegments(new THREE.BufferGeometry(), this.material);
    this.object.name = 'collider_debug';
    this.object.frustumCulled = false;
    this.object.renderOrder = 999;
    this.object.visible = false;
  }

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(v: boolean): void {
    this.on = v;
    this.object.visible = v;
    if (v) this.update();
  }

  update(): void {
    if (!this.on) return;
    const { vertices, colors } = this.physics.debugLines();
    const geo = this.object.geometry;
    geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    // Rapier colours are rgba (4 floats per vertex).
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    geo.computeBoundingSphere();
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}
