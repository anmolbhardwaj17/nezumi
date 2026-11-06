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
  /**
   * P6-011 (Bulky scroll carry): a long, heavy carry the rat can only hop with: every ground jump is a tap (the held jump is
   * cut as at a release), no double jump. Only the oath scroll; older bulky carries (the capsule, the ledger, a pup) keep
   * their jumps (their missions' solutions jump with them).
   */
  tapJump?: boolean;
  /**
   * P6-011: lying on the floor (not carried) it is a curious sight to the guards (`GuardEnv.curios`): one who sees it walks over
   * to look (`ai:curious`).
   */
  curio?: boolean;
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
  /**
   * P4-032: rides the water once the water covers where it lies (M28's pups in the den flood): its body is held with its
   * bottom `draft` m under the surface (gravity off, rising at most `PROPS.floatRise`), carried by the water's flow, and falls
   * back to plain physics when the water is gone. The surface comes from `PropWorld.water`.
   */
  floats?: { draft: number };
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
  /** P4-032: a `floats` prop held on the water now. */
  afloat?: boolean;
  /** P5-016: out of the simulation after a `restore` until the next `step`. */
  reenable?: boolean;
}

/** P4-032: the water a floating prop rides (`PropWorld.water`): its surface over (x, z) and the flow there (m/s), or null. */
export type PropWater = (x: number, z: number, bottom: number) => { surface: number; flow: [number, number] } | null;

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
  /** P4-032: a floating prop rises with the water at most this fast (m/s), so it lifts off its spot instead of popping up. */
  floatRise: 0.5,
  /** P4-032: how fast a floating prop takes up the water's flow (1/s). */
  floatDrag: 2,
} as const;

export class PropWorld {
  private readonly props = new Map<string, Prop>();
  /** P4-032: the water that `floats` props ride (the region runtime's flow zones); null: none float. */
  water: PropWater | null = null;
  /** P6-018: the conveyor belts: the belt's velocity under a loose thing (middle, half height), or null. */
  belt: ((x: number, y: number, z: number, half: number) => [number, number] | null) | null = null;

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
      if (p.reenable) {
        p.reenable = false;
        p.body.setEnabled(true);
        p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
      if (p.spec.floats) this.float(p, dt);
      if (this.belt) this.ride(p, dt);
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

  /** P6-018: a loose thing on a belt moves with it, whatever it slid at: moved, not pushed, so the belt's friction costs it nothing. */
  private ride(p: Prop, dt: number): void {
    const t = p.body.translation();
    const v = this.belt?.(t.x, t.y, t.z, p.halfHeight) ?? null;
    if (!v) return;
    p.body.setTranslation({ x: t.x + v[0] * dt, y: t.y, z: t.z + v[1] * dt }, true);
    p.body.setLinvel({ x: 0, y: Math.min(p.body.linvel().y, 0), z: 0 }, true);
  }

  /** P4-032: holds a `floats` prop on the water's surface (or lets it go back to plain physics when there is none over it). */
  private float(p: Prop, dt: number): void {
    const f = p.spec.floats;
    if (!f) return;
    const t = p.body.translation();
    const bottom = t.y - p.halfHeight;
    const w = this.water?.(t.x, t.z, bottom) ?? null;
    const goal = w ? w.surface - f.draft : null;
    if (goal === null || (!p.afloat && goal < bottom + 0.002)) {
      if (p.afloat) {
        p.afloat = false;
        p.body.setGravityScale(1, true);
      }
      return;
    }
    if (!p.afloat) {
      p.afloat = true;
      p.body.setGravityScale(0, true);
    }
    const y = Math.min(goal, bottom + PROPS.floatRise * dt) + p.halfHeight;
    const v = p.body.linvel();
    const k = 1 - Math.exp(-PROPS.floatDrag * dt);
    const vx = v.x + ((w?.flow[0] ?? 0) - v.x) * k;
    const vz = v.z + ((w?.flow[1] ?? 0) - v.z) * k;
    p.body.setTranslation({ x: t.x, y, z: t.z }, true);
    p.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    p.impact.reset();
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

  /**
   * P5-016 debug: puts a prop back where its spec placed it (lying in the world, at rest), whether it lay, was carried or was
   * handed over. The caller empties a mouth that held it first.
   */
  restore(id: string): Prop | null {
    const p = this.props.get(id);
    if (!p) return null;
    const yaw = p.spec.yaw ?? 0;
    p.carried = false;
    p.delivered = false;
    // Out of the simulation for one physics step (back in at the next `step`): a body moved while in contact keeps that
    // contact's warm started push for a step (keys just dropped on the floor were thrown off the shelf they went back to).
    p.body.setEnabled(false);
    p.body.setTranslation({ x: p.spec.pos[0], y: p.spec.pos[1], z: p.spec.pos[2] }, true);
    p.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    p.reenable = true;
    p.spec.mesh.position.set(...p.spec.pos);
    p.spec.mesh.quaternion.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    this.root.add(p.spec.mesh);
    p.impact.reset();
    p.cooldown = PROPS.impactCooldown;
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

