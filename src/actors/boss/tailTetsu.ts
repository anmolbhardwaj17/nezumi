import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { COSMETIC_MAKERS, RatAnimator, RatModel } from '../rat';

const RUN_SPEED = 1.6;

/**
 * P6-030 Tetsu on the tail hold's line: an old rat in his haori who runs in from out of view as the 8 s comes up and takes the line beside Haru. The body only
 * shows while the run wants it. Stepped on the sim clock, posed per frame.
 */
export class TailTetsu {
  private readonly model = new RatModel('tetsu');
  private readonly anim = new RatAnimator(this.model, 53);
  private from: Vec3Tuple = [0, 0, 0];
  private to: Vec3Tuple = [0, 0, 0];
  private yaw = 0;
  private k = 0;
  private speed = 0;
  private time = 0;
  private running = false;
  private hauling = false;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  constructor(parent: THREE.Object3D) {
    this.model.setCosmetic('body', COSMETIC_MAKERS.haori());
    this.model.object.name = 'tail_tetsu';
    this.model.object.userData['speaker'] = 'tetsu';
    this.model.object.visible = false;
    parent.add(this.model.object);
  }

  get object(): THREE.Object3D {
    return this.model.object;
  }

  /** Ready out of view: `from` to `to`, then he faces `yaw`. */
  ready(from: Vec3Tuple, to: Vec3Tuple, yaw: number): void {
    this.from = [...from];
    this.to = [...to];
    this.yaw = yaw;
    this.k = 0;
    this.running = false;
    this.hauling = false;
    this.place(this.from, Math.atan2(to[0] - from[0], to[2] - from[2]));
    this.anim.clips.stop('line_haul');
  }

  private place(p: Vec3Tuple, yaw: number): void {
    const o = this.model.object;
    o.position.set(...p);
    o.rotation.set(0, yaw, 0);
    o.updateMatrixWorld(true);
  }

  /** P6-033 staging: stands at `at`, shown, until `hide`. */
  stand(at: Vec3Tuple, yaw: number): void {
    this.running = false;
    this.hauling = false;
    this.k = 0;
    this.place(at, yaw);
    this.model.object.visible = true;
    this.anim.snap();
  }

  /** Starts the run, to take `sec` s. */
  go(sec: number): void {
    if (this.running || this.hauling || this.k >= 1) return;
    this.running = true;
    this.time = sec;
    this.model.object.visible = true;
    this.anim.snap();
  }

  /** On the line. */
  haul(): void {
    this.running = false;
    this.k = 1;
    this.hauling = true;
    this.model.object.visible = true;
    this.place(this.to, this.yaw);
    this.anim.snap();
    this.anim.clips.play('line_haul');
  }

  hide(): void {
    this.running = false;
    this.hauling = false;
    this.k = 0;
    this.model.object.visible = false;
    this.anim.clips.stop('line_haul');
  }

  step(dt: number): void {
    if (!this.running) return;
    this.k = Math.min(1, this.k + dt / this.time);
    const f = this.from;
    const t = this.to;
    const k = this.k;
    this.speed = Math.hypot(t[0] - f[0], t[2] - f[2]) / this.time;
    this.place([f[0] + (t[0] - f[0]) * k, f[1] + (t[1] - f[1]) * k, f[2] + (t[2] - f[2]) * k], Math.atan2(t[0] - f[0], t[2] - f[2]));
    if (k >= 1) {
      this.running = false;
      this.speed = 0;
    }
  }

  sync(animDt: number): void {
    if (!this.model.object.visible) return;
    this.anim.update(animDt, { speed: this.running ? Math.min(this.speed, RUN_SPEED) : 0, ...(this.hauling ? { forced: 'idle' as const } : {}) });
  }

  /** His paws as drawn, or null when he is not on the line. */
  paws(): Vec3Tuple | null {
    if (!this.hauling) return null;
    const a = this.model.bone('pawL').getWorldPosition(this.a);
    const b = this.model.bone('pawR').getWorldPosition(this.b);
    return [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2];
  }

  info(): Record<string, unknown> {
    const o = this.model.object;
    return { shown: o.visible, hauling: this.hauling, running: this.running, pos: [Number(o.position.x.toFixed(3)), Number(o.position.y.toFixed(3)), Number(o.position.z.toFixed(3))] };
  }

  dispose(): void {
    this.model.object.removeFromParent();
    this.model.dispose();
  }
}
