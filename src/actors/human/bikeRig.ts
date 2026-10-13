import * as THREE from 'three';
import { BICYCLE_PIECES } from '../../world/prefabs/library/vehicles';
import type { PropKit } from '../../world/prefabs/propKit';
import { BIKE } from './bikeSpec';

/**
 * A ridden bicycle: the frame, two wheels and the crank from the same builders as the library `bicycle` prefab, so the
 * wheels and the cranks can turn. The rider (a `HumanAnimator` in the `ride` state) is a child of `object` with its origin
 * at the bike origin; `crank` is the animator's cycle. White frame, front basket, headlight.
 */
export class BicycleRig {
  readonly object = new THREE.Group();
  readonly frame: THREE.Group;
  readonly wheels: THREE.Group[] = [];
  readonly crank: THREE.Group;
  /**
   * Warm white headlight beam (a real light: the stealth light sampler can read it once the region collects it). Null with
   * `light: false`: the bicycle patrol (P2-020) drives a pooled carrier light through a `Flashlight` instead, since a light
   * added to a live scene recompiles every shader.
   */
  readonly light: THREE.SpotLight | null;
  private wheelAngle = 0;

  constructor(kit: PropKit, opts: { light?: boolean } = {}) {
    kit.register(BICYCLE_PIECES);
    this.object.name = 'bicycle_rig';
    this.frame = kit.object('bicycle_frame');
    this.object.add(this.frame);
    for (const z of [BIKE.rearZ, BIKE.frontZ]) {
      const pivot = new THREE.Group();
      pivot.position.set(0, BIKE.wheelR, z);
      const w = kit.object('bicycle_wheel');
      w.position.set(0, -BIKE.wheelR, 0);
      pivot.add(w);
      this.object.add(pivot);
      this.wheels.push(pivot);
    }
    this.crank = new THREE.Group();
    this.crank.position.set(0, BIKE.crank.y, BIKE.crank.z);
    const c = kit.object('bicycle_crank');
    c.position.set(0, -BIKE.crank.y, -BIKE.crank.z);
    this.crank.add(c);
    this.object.add(this.crank);
    if (opts.light === false) this.light = null;
    else {
      this.light = new THREE.SpotLight(0xffe2b0, 2.2, 9, 0.5, 0.7, 2);
      this.light.position.set(0, BIKE.headlight.y, BIKE.headlight.z + 0.03);
      this.light.target.position.set(0, 0.2, BIKE.headlight.z + 4);
      this.object.add(this.light, this.light.target);
    }
  }

  /** Spins the wheels with the ground speed and sets the crank to the rider's cycle (revolutions). */
  update(dt: number, speed: number, crankCycle: number): void {
    this.wheelAngle += (speed * dt) / BIKE.wheelR;
    for (const w of this.wheels) w.rotation.x = this.wheelAngle;
    this.crank.rotation.x = crankCycle * Math.PI * 2;
  }

  dispose(): void {
    this.light?.dispose();
    this.object.removeFromParent();
  }
}
