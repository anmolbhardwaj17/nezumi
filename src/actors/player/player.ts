import * as THREE from 'three';
import type { InputManager } from '../../core/input';
import type { PhysicsWorld } from '../../physics/world';
import type { RatController } from '../../physics/ratController';

/** Movement tunables in m/s. A running rat is fast for its size, so these feel big on a 0.2 m body. */
export const PLAYER_SPEED = { walk: 0.9, sneak: 0.4, sprint: 1.8 } as const;
export const PLAYER_JUMP_SPEED = 1.9; // about 18 cm peak
const TURN_RATE = 14; // rad/s the body turns toward its movement direction

export interface PlayerSnapshot {
  pos: [number, number, number];
  yaw: number;
  grounded: boolean;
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
 * Placeholder rat body driven by the kinematic controller, plus a simple follow camera. P1-002 replaces the mesh and a
 * later task replaces the camera rig. Reads actions from the InputManager inside fixed steps only.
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
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly input: InputManager,
    feet: [number, number, number],
    yaw: number,
  ) {
    this.controller = physics.createRat(feet, 'player');
    this.camYaw = yaw;
    this.facing = yaw;
    this.cur = new THREE.Vector3(...feet);
    this.prev = this.cur.clone();
    this.buildMesh();
    this.object.position.copy(this.cur);
    this.object.rotation.y = yaw;
  }

  private buildMesh(): void {
    const fur = new THREE.MeshStandardMaterial({ color: 0x6e6672, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xb98a8a, roughness: 0.8 });
    this.materials.push(fur, skin);
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      this.geometries.push(g);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      this.object.add(mesh);
      return mesh;
    };
    // Real size: about 20 cm nose to tail base. Forward is +z.
    part(new THREE.BoxGeometry(0.06, 0.055, 0.12), fur, 0, 0.04, -0.01); // body
    part(new THREE.BoxGeometry(0.04, 0.04, 0.05), fur, 0, 0.042, 0.075); // head
    part(new THREE.ConeGeometry(0.012, 0.03, 5), skin, 0, 0.04, 0.115).rotation.x = Math.PI / 2; // snout
    part(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 8), skin, -0.022, 0.066, 0.065).rotation.z = Math.PI / 2; // ear
    part(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 8), skin, 0.022, 0.066, 0.065).rotation.z = Math.PI / 2; // ear
    part(new THREE.BoxGeometry(0.008, 0.008, 0.13), skin, 0, 0.018, -0.12); // tail
  }

  /** Fixed step, before `physics.step`: reads input and queues the controller move. */
  preStep(dt: number): void {
    const look = this.input.axis('look');
    this.camYaw -= look.x;
    this.camPitch = Math.min(0.9, Math.max(-0.35, this.camPitch + look.y * 0.6));

    const mv = this.input.axis('move');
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
      this.facing += Math.sign(d) * Math.min(Math.abs(d), TURN_RATE * dt);
    }
    if (this.input.pressed('jump')) this.controller.jump(PLAYER_JUMP_SPEED);
    const k = len > 1e-4 ? (speed * mag) / len : 0;
    this.controller.step(dt, dx * k, dz * k);
  }

  /** Fixed step, after `physics.step`: latches the committed position for render interpolation. */
  postStep(): void {
    this.prev.copy(this.cur);
    const f = this.controller.feetPosition();
    this.cur.set(f[0], f[1], f[2]);
  }

  /** Per render frame. `alpha` is the fraction of the next step already elapsed. Returns the interpolated feet position. */
  sync(alpha: number): THREE.Vector3 {
    this.tmp.lerpVectors(this.prev, this.cur, Math.min(1, Math.max(0, alpha)));
    this.object.position.copy(this.tmp);
    this.object.rotation.y = this.facing;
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
  }

  snapshot(): PlayerSnapshot {
    const f = this.controller.feetPosition();
    return { pos: f, yaw: this.facing, grounded: this.controller.grounded };
  }

  dispose(): void {
    this.physics.removeRat(this.controller);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.object.removeFromParent();
  }
}
