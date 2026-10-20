import * as THREE from 'three';
import type RAPIERNS from '@dimforge/rapier3d-compat';
import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import type { SfxId } from '../assets/ids.generated';
import { interactionGroups } from '../physics/groups';
import type { PhysicsWorld } from '../physics/world';
import type { Interactable } from './interact';
import { IMPACT, ImpactTracker } from './impact';
import { knockRadius, type Surface } from './noise';

/**
 * Small loose objects at rat scale: cans to knock over, a message capsule to carry, a matchbox that is too bulky to
 * squeeze with. Each is a dynamic Rapier body in the `item` group with a mesh that follows it. Heavy props push like
 * cardboard under a 0.3 kg rat, light ones roll. Hitting something hard enough emits a `knock` noise.
 */
export interface PropCarry {
  itemId?: string;
  /** Bulky items block squeezing while carried (ledgers, scrolls, boxes). */
  bulky?: boolean;
  /** Mouth pose: rotation and offset on the `mouth` socket (the item's long axis usually along x). */
  mouthRot?: [number, number, number];
  mouthPos?: Vec3Tuple;
  prompt?: string;
}

export interface PropSpec {
  id: string;
  /** Box: half extents. Cylinder: [radius, halfHeight, radius]. */
  shape: 'box' | 'cylinder';
  half: [number, number, number];
  /** Centre of the body (world meters). */
  pos: Vec3Tuple;
  yaw?: number;
  /** Kilograms. */
  mass: number;
  mesh: THREE.Object3D;
  carry?: PropCarry;
  /** Counts as a knock noise when it hits something at speed. Default true. */
  noisy?: boolean;
  /**
   * P2-033: how much farther its knocks carry than the plain rule (`knockRadius`), default 1. An empty drink can rings on
   * tile: a tipped can lands at under 1 m/s (it rolls off the edge), which the plain rule makes a 4 m tap.
   */
  ring?: number;
  /** P3-008: loose enough to fall in a train's shake when within reach of a pillar (`ShakeSpec`). */
  shakeable?: boolean;
  /** P3-009: the sound of its knocks (default `sfx_can_knock`): a ball box thuds. */
  knockSfx?: SfxId;
}

export interface Prop {
  spec: PropSpec;
  body: RAPIERNS.RigidBody;
  collider: RAPIERNS.Collider;
  carried: boolean;
  delivered: boolean;
  /** Recent velocity history for impact detection (see `impact.ts`). */
  impact: ImpactTracker;
  cooldown: number;
  /** World y of the bottom of the prop's body (for the interact reach). */
  halfHeight: number;
}

export const PROPS = {
  /** Speed lost within a few steps that counts as an impact (`IMPACT.delta`, `impact.ts`). */
  impactDelta: IMPACT.delta,
  impactCooldown: 0.3,
  linearDamping: 0.6,
  angularDamping: 2.5,
  friction: 0.7,
  restitution: 0.15,
  /**
   * Reach (m) from the feet for a carry prop's Pick up prompt. P2-172: 0.18 (was 0.13): the drawn snout is 0.156 m past the
   * feet, so a prop under the nose shows its prompt; at 0.13 a human who stopped with the nose on it saw nothing.
   */
  pickupRadius: 0.18,
} as const;

export class PropWorld {
  private readonly props = new Map<string, Prop>();

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly bus: EventBus<GameEvents>,
    private readonly root: THREE.Object3D,
  ) {}

  add(spec: PropSpec): Prop {
    const { R, world } = this.physics;
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(spec.pos[0], spec.pos[1], spec.pos[2])
      .setLinearDamping(PROPS.linearDamping)
      .setAngularDamping(PROPS.angularDamping)
      .setCcdEnabled(true);
    if (spec.yaw) desc.setRotation({ x: 0, y: Math.sin(spec.yaw / 2), z: 0, w: Math.cos(spec.yaw / 2) });
    const body = world.createRigidBody(desc);
    const cd = (spec.shape === 'box' ? R.ColliderDesc.cuboid(spec.half[0], spec.half[1], spec.half[2]) : R.ColliderDesc.cylinder(spec.half[1], spec.half[0]))
      .setCollisionGroups(interactionGroups('item'))
      .setFriction(PROPS.friction)
      .setRestitution(PROPS.restitution)
      .setMass(spec.mass);
    const collider = world.createCollider(cd, body);
    const prop: Prop = { spec, body, collider, carried: false, delivered: false, impact: new ImpactTracker(), cooldown: 0, halfHeight: spec.half[1] };
    this.props.set(spec.id, prop);
    spec.mesh.position.set(...spec.pos);
    this.root.add(spec.mesh);
    return prop;
  }

  get(id: string): Prop | undefined {
    return this.props.get(id);
  }

  all(): IterableIterator<Prop> {
    return this.props.values();
  }

  /** Per fixed step after `physics.step`: sync meshes and emit knock noises for hard impacts. */
  step(dt: number): void {
    for (const p of this.props.values()) {
      if (p.carried || p.delivered) continue;
      const t = p.body.translation();
      const r = p.body.rotation();
      p.spec.mesh.position.set(t.x, t.y, t.z);
      p.spec.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      const v = p.body.linvel();
      const lost = p.impact.push(v);
      p.cooldown = Math.max(0, p.cooldown - dt);
      if (p.spec.noisy !== false && p.cooldown <= 0 && lost > PROPS.impactDelta) {
        const surface: Surface = this.physics.surfaceBelow(t.x, t.y - p.halfHeight, t.z);
        this.bus.emit('noise:emit', { kind: 'knock', pos: [t.x, t.y - p.halfHeight, t.z], radius: knockRadius(lost, surface) * (p.spec.ring ?? 1), surface, source: p.spec.id });
        this.bus.emit('sfx:play', { id: p.spec.knockSfx ?? 'sfx_can_knock', pos: [t.x, t.y, t.z] });
        p.cooldown = PROPS.impactCooldown;
      }
    }
  }

  /** Interactables for the carryable props that are lying around (rebuilt per call: positions move). */
  interactables(): Interactable[] {
    const out: Interactable[] = [];
    for (const p of this.props.values()) {
      if (!p.spec.carry || p.carried || p.delivered) continue;
      const t = p.body.translation();
      out.push({ id: p.spec.id, kind: 'pickup', pos: [t.x, t.y - p.halfHeight, t.z], radius: PROPS.pickupRadius, prompt: p.spec.carry.prompt ?? 'Pick up', needsFreeMouth: true });
    }
    return out;
  }

  /** Takes a prop into the mouth: the body is disabled and the mesh leaves the world. */
  pickup(id: string): Prop | null {
    const p = this.props.get(id);
    if (!p || p.carried || p.delivered) return null;
    p.carried = true;
    p.body.setEnabled(false);
    p.spec.mesh.removeFromParent();
    return p;
  }

  /** Puts a carried prop back in the world at `pos` (centre), with a small forward nudge. */
  drop(id: string, pos: Vec3Tuple, yaw: number): Prop | null {
    const p = this.props.get(id);
    if (!p || !p.carried) return null;
    p.carried = false;
    p.body.setEnabled(true);
    p.body.setTranslation({ x: pos[0], y: pos[1], z: pos[2] }, true);
    p.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    p.spec.mesh.position.set(...pos);
    p.spec.mesh.quaternion.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    this.root.add(p.spec.mesh);
    p.impact.reset();
    p.cooldown = PROPS.impactCooldown; // the drop itself is reported as a `drop` noise, not a knock
    return p;
  }

  /** The item is handed over (consumed): it leaves the world for good. */
  deliver(id: string): void {
    const p = this.props.get(id);
    if (!p) return;
    p.delivered = true;
    p.carried = false;
    p.body.setEnabled(false);
    p.spec.mesh.removeFromParent();
  }

  /** Takes one prop out of the world for good (a mission that ends). Safe for an id that is not there. */
  remove(id: string): void {
    const p = this.props.get(id);
    if (!p) return;
    p.spec.mesh.removeFromParent();
    this.physics.world.removeRigidBody(p.body);
    this.props.delete(id);
  }

  dispose(): void {
    for (const p of this.props.values()) {
      p.spec.mesh.removeFromParent();
      this.physics.world.removeRigidBody(p.body);
    }
    this.props.clear();
  }
}

