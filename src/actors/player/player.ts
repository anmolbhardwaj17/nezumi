import * as THREE from 'three';
import type { InputManager } from '../../core/input';
import type { PhysicsWorld } from '../../physics/world';
import type { RatController } from '../../physics/ratController';
import { RatAnimator, RatModel, type RatState, type RatVariantId } from '../rat';

/** Movement tunables in m/s. A running rat is fast for its size, so these feel big on a 0.2 m body. */
export const PLAYER_SPEED = { walk: 0.9, sneak: 0.4, sprint: 1.8 } as const;
export const PLAYER_JUMP_SPEED = 1.9; // about 18 cm peak
const TURN_RATE = 14; // rad/s the body turns toward its movement direction

export interface PlayerSnapshot {
  pos: [number, number, number];
  yaw: number;
  grounded: boolean;
  /** Current gait state of the rat model. */
  ratState: RatState;
}

/** Facing helpers (yaw 0 faces +z, yaw PI faces -z, like three.js rotation.y). */
export const forwardOf = (yaw: number): [number, number] => [Math.sin(yaw), Math.cos(yaw)];
export const rightOf = (yaw: number): [number, number] => [-Math.cos(yaw), Math.sin(yaw)];

/** Smallest signed angle from a to b. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * The player rat: the procedural rat model driven by the kinematic controller (gait follows velocity and intent), plus
 * a simple follow camera that a later task replaces. Reads actions from the InputManager inside fixed steps only.
 */
export class PlayerSystem {
  readonly object = new THREE.Group();
  readonly controller: RatController;
  /** Camera yaw (radians); look.x turns it. Movement is relative to it. */
  camYaw: number;
  camPitch = 0.12;
  private facing: number;
  private prev: THREE.Vector3;
  private cur: THREE.Vector3;
  private readonly tmp = new THREE.Vector3();
  /** The visible rat (variant, cosmetics sockets, tail). */
  readonly model: RatModel;
  readonly animator: RatAnimator;
  /** Horizontal velocity from the last fixed step (m/s), what the gait follows. */
  private velocity = 0;
  private turnRate = 0;
  private sneaking = false;
  private sprinting = false;
  /** Debug and verbs: a state that overrides the one picked from velocity (climb, carry, gnaw ...). */
  forcedState: RatState | null = null;

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly input: InputManager,
    feet: [number, number, number],
    yaw: number,
    variant: RatVariantId = 'haru',
  ) {
    this.controller = physics.createRat(feet, 'player');
    this.camYaw = yaw;
    this.facing = yaw;
    this.cur = new THREE.Vector3(...feet);
    this.prev = this.cur.clone();
    this.model = new RatModel(variant);
    this.animator = new RatAnimator(this.model);
    this.object.add(this.model.object);
    this.object.position.copy(this.cur);
    this.object.rotation.y = yaw;
  }

  /** Fixed step, before `physics.step`: reads input and queues the controller move. */
  preStep(dt: number): void {
    const look = this.input.axis('look');
    this.camYaw -= look.x;
    this.camPitch = Math.min(0.9, Math.max(-0.35, this.camPitch + look.y * 0.6));

    const mv = this.input.axis('move');
    this.sneaking = this.input.down('sneak');
    this.sprinting = this.input.down('sprint');
    const speed = this.input.down('sprint') ? PLAYER_SPEED.sprint : this.input.down('sneak') ? PLAYER_SPEED.sneak : PLAYER_SPEED.walk;
    const [fx, fz] = forwardOf(this.camYaw);
    const [rx, rz] = rightOf(this.camYaw);
    const dx = fx * mv.y + rx * mv.x;
    const dz = fz * mv.y + rz * mv.x;
    const len = Math.hypot(dx, dz);
    const mag = Math.min(1, len);
    if (len > 1e-4) {
      const target = Math.atan2(dx, dz);
      const d = angleDelta(this.facing, target);
      const turn = Math.sign(d) * Math.min(Math.abs(d), TURN_RATE * dt);
      this.facing += turn;
      this.turnRate = turn / dt;
    } else {
      this.turnRate = 0;
    }
    if (this.input.pressed('jump')) this.controller.jump(PLAYER_JUMP_SPEED);
    const k = len > 1e-4 ? (speed * mag) / len : 0;
    this.controller.step(dt, dx * k, dz * k);
  }

  /** Fixed step, after `physics.step`: latches the committed position for render interpolation. */
  postStep(dt = 1 / 60): void {
    this.prev.copy(this.cur);
    const f = this.controller.feetPosition();
    this.cur.set(f[0], f[1], f[2]);
    this.velocity = Math.hypot(this.cur.x - this.prev.x, this.cur.z - this.prev.z) / dt;
  }

  /** Per render frame. `alpha` is the fraction of the next step already elapsed. Returns the interpolated feet position. */
  sync(alpha: number, animDt = 0): THREE.Vector3 {
    this.tmp.lerpVectors(this.prev, this.cur, Math.min(1, Math.max(0, alpha)));
    this.object.position.copy(this.tmp);
    this.object.rotation.y = this.facing;
    if (animDt > 0) {
      this.object.updateMatrixWorld(true);
      this.animator.update(animDt, {
        speed: this.velocity,
        sneak: this.sneaking,
        sprint: this.sprinting,
        airborne: !this.controller.grounded,
        turn: this.turnRate,
        forced: this.forcedState,
      });
    }
    return this.tmp;
  }

  /** Places the camera behind the rat. */
  updateCamera(camera: THREE.PerspectiveCamera, feet: THREE.Vector3): void {
    const dist = 0.55;
    const [fx, fz] = forwardOf(this.camYaw);
    const cp = Math.cos(this.camPitch);
    camera.position.set(feet.x - fx * dist * cp, feet.y + 0.08 + Math.sin(this.camPitch) * dist, feet.z - fz * dist * cp);
    camera.lookAt(feet.x + fx * 0.15, feet.y + 0.07, feet.z + fz * 0.15);
  }

  /** Respawn or checkpoint: moves the rat and its camera without interpolation. */
  place(feet: [number, number, number], yaw: number): void {
    this.controller.setFeet(...feet);
    this.cur.set(...feet);
    this.prev.copy(this.cur);
    this.camYaw = yaw;
    this.facing = yaw;
    this.velocity = 0;
    this.model.resetTail();
  }

  snapshot(): PlayerSnapshot {
    const f = this.controller.feetPosition();
    return { pos: f, yaw: this.facing, grounded: this.controller.grounded, ratState: this.animator.state };
  }

  dispose(): void {
    this.physics.removeRat(this.controller);
    this.model.dispose();
    this.object.removeFromParent();
  }
}
