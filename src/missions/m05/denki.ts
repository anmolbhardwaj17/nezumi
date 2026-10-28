import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { COSMETIC_MAKERS, RatAnimator, RatModel, VARIANT_OUTFITS } from '../../actors/rat';

/** Haru within this distance (m) gets looked at. */
const LOOK_RANGE = 1.2;
/** How fast he turns on the spot (rad/s): quick, he is a fidgety mouse. */
const TURN_RATE = 4.5;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Denki (P2-025), the clan's mouse tinkerer, standing on the vent's ledge in the back alley: the `denki` rat variant (0.6 of
 * a rat, white and tan, singed whiskers) with his LED bead (`VARIANT_OUTFITS`), the shared idle animator (blinks, sniffs),
 * a head that turns to Haru when he comes close and a body that turns to face him when told (`faceTo`). No collider: he is
 * smaller than the rat's capsule and stands where Haru is never steered.
 */
export class DenkiActor {
  readonly model: RatModel;
  readonly anim: RatAnimator;
  readonly object: THREE.Object3D;
  private yaw: number;
  private goalYaw: number;
  private readonly look = new THREE.Vector3();
  private looking = false;

  constructor(readonly pos: Vec3Tuple, yaw: number) {
    this.model = new RatModel('denki');
    this.anim = new RatAnimator(this.model, 17);
    for (const [slot, id] of VARIANT_OUTFITS.denki ?? []) this.model.setCosmetic(slot, COSMETIC_MAKERS[id]());
    this.object = this.model.object;
    this.object.name = 'denki';
    this.object.userData['speaker'] = 'denki';
    this.yaw = yaw;
    this.goalYaw = yaw;
    this.object.position.set(...pos);
    this.object.rotation.y = yaw;
    // A small actor beside the player: no shadow casting (as the clan in the den hub and the pups).
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    this.object.updateMatrixWorld(true);
    // Settle into the idle pose (feet planted, tail down) before the first frame is drawn.
    for (let i = 0; i < 60; i++) this.anim.update(1 / 60, { speed: 0, forced: 'idle' });
  }

  /** Turns him (on the spot, over a few steps) to face the point. */
  faceTo(p: Vec3Tuple): void {
    this.goalYaw = Math.atan2(p[0] - this.pos[0], p[2] - this.pos[2]);
  }

  /** The yaw he faces now. */
  get facing(): number {
    return this.yaw;
  }

  /** One sim step: idle life, the turn toward `faceTo`, and the head turns to Haru while he is close. */
  step(dt: number, haru: Vec3Tuple | null): void {
    const d = wrap(this.goalYaw - this.yaw);
    const turn = Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, d));
    this.yaw = wrap(this.yaw + turn);
    this.object.rotation.y = this.yaw;
    const near = haru !== null && Math.hypot(haru[0] - this.pos[0], haru[2] - this.pos[2]) < LOOK_RANGE;
    if (near && haru) {
      this.look.set(haru[0], haru[1] + 0.05, haru[2]);
      this.anim.look.target = this.look;
    } else if (this.looking) this.anim.look.target = null;
    this.looking = near;
    this.anim.update(dt, { speed: 0, forced: 'idle' });
  }

  dispose(): void {
    this.object.removeFromParent();
    this.model.dispose();
  }
}
