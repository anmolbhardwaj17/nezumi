import type RAPIERNS from '@dimforge/rapier3d-compat';
import type { Rapier } from './rapier';
import { bulkyMoveFilter, interactionGroups } from './groups';

/** Rat-sized body (meters). The real rat is about 0.2 m long; physics uses an upright capsule 9 cm tall, 6 cm wide. */
export const RAT_BODY = {
  radius: 0.03,
  halfCylinder: 0.015,
  /** Distance from the capsule centre to the feet. */
  get halfHeight(): number {
    return this.radius + this.halfCylinder;
  },
  /** Skin gap kept from surfaces. */
  skin: 0.002,
  /** Highest ledge walked up without jumping. */
  stepHeight: 0.02,
  /** Narrowest free ledge the rat steps onto. */
  stepMinWidth: 0.01,
  maxSlopeClimb: (45 * Math.PI) / 180,
  minSlopeSlide: (50 * Math.PI) / 180,
  snapDistance: 0.02,
  gravity: 9.81,
  /** Mass the controller pushes props with (kg). A real rat is about 0.3 kg. */
  mass: 0.3,
  maxFallSpeed: 6,
  /**
   * Squeezing and hiding (P2-071): the capsule shrinks to this (5 cm tall) with the feet kept in place, instead of the
   * model being squashed. The rat shows it as a low crawl pose.
   */
  low: { radius: 0.025, halfCylinder: 0 },
} as const;

export interface RatStepResult {
  grounded: boolean;
  /** Actual displacement this step (m). */
  moved: [number, number, number];
}

/**
 * Kinematic character controller for the rat (and, with different sizes, other walkers). Horizontal motion is given
 * as a desired velocity; gravity, ground snapping, the 2 cm auto-step and slope limits are handled here.
 */
export class RatController {
  readonly body: RAPIERNS.RigidBody;
  readonly collider: RAPIERNS.Collider;
  private readonly kcc: RAPIERNS.KinematicCharacterController;
  private vy = 0;
  private groundedNow = false;
  private lowNow = false;
  /** Move query filter: the player's groups, plus the squeeze mouth blockers while a bulky carry is held (P2-091). */
  private moveFilter: number;

  constructor(
    private readonly R: Rapier,
    private readonly world: RAPIERNS.World,
    /** Position of the feet. */
    feet: [number, number, number],
    group: 'player' | 'ai' = 'player',
  ) {
    const y = feet[1] + RAT_BODY.halfHeight + RAT_BODY.skin;
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(feet[0], y, feet[2]));
    this.collider = world.createCollider(
      R.ColliderDesc.capsule(RAT_BODY.halfCylinder, RAT_BODY.radius).setCollisionGroups(interactionGroups(group)),
      this.body,
    );
    this.moveFilter = interactionGroups('player');
    this.kcc = world.createCharacterController(RAT_BODY.skin);
    this.kcc.setUp({ x: 0, y: 1, z: 0 });
    this.kcc.setMaxSlopeClimbAngle(RAT_BODY.maxSlopeClimb);
    this.kcc.setMinSlopeSlideAngle(RAT_BODY.minSlopeSlide);
    this.kcc.enableAutostep(RAT_BODY.stepHeight, RAT_BODY.stepMinWidth, false);
    this.kcc.enableSnapToGround(RAT_BODY.snapDistance);
    this.kcc.setApplyImpulsesToDynamicBodies(true);
    this.kcc.setCharacterMass(RAT_BODY.mass);
  }

  get grounded(): boolean {
    return this.groundedNow;
  }

  get verticalSpeed(): number {
    return this.vy;
  }

  /** True while the short squeeze and hide capsule is in use. */
  get low(): boolean {
    return this.lowNow;
  }

  /**
   * Swaps to the short capsule (squeeze, hide) or back. The capsule is moved down on the body so the feet stay where
   * they are; the body translation, `feetPosition` and `driveTo` are unchanged.
   */
  setLow(on: boolean): void {
    if (on === this.lowNow) return;
    this.lowNow = on;
    const r = on ? RAT_BODY.low.radius : RAT_BODY.radius;
    const h = on ? RAT_BODY.low.halfCylinder : RAT_BODY.halfCylinder;
    this.collider.setRadius(r);
    this.collider.setHalfHeight(h);
    this.collider.setTranslationWrtParent({ x: 0, y: r + h - RAT_BODY.halfHeight, z: 0 });
  }

  /**
   * A bulky carry is (true) or is not in the mouth (P2-091): with it the moves also collide with the squeeze mouth
   * blockers (`PhysicsWorld.addSqueezeBlockers`), so the rat physically stops at every squeeze mouth at any speed.
   */
  setBulky(on: boolean): void {
    this.moveFilter = on ? bulkyMoveFilter() : interactionGroups('player');
  }

  get bulky(): boolean {
    return this.moveFilter !== interactionGroups('player');
  }

  /** Foot position. */
  feetPosition(): [number, number, number] {
    const t = this.body.translation();
    return [t.x, t.y - RAT_BODY.halfHeight - RAT_BODY.skin, t.z];
  }

  /** Teleport (spawn, checkpoint respawn). */
  setFeet(x: number, y: number, z: number): void {
    this.body.setTranslation({ x, y: y + RAT_BODY.halfHeight + RAT_BODY.skin, z }, true);
    // The collider follows the body only in the next world step, so the first step after a teleport would compute its
    // move from where the rat was before (a few 1e-5 m of ground snap that then depend on how long it stood there):
    // move the collider now, so every respawn starts from the same physics state.
    this.world.propagateModifiedBodyPositionsToColliders();
    this.vy = 0;
  }

  /**
   * Moves the body to `feet` through the next kinematic translation (committed by `world.step()`), ignoring collisions.
   * Used by driven verbs (climb, hang, mantle, squeeze) so they keep the same step order as normal movement.
   */
  driveTo(x: number, y: number, z: number): void {
    this.body.setNextKinematicTranslation({ x, y: y + RAT_BODY.halfHeight + RAT_BODY.skin, z });
    this.vy = 0;
    this.groundedNow = false;
  }

  /** Sets the vertical speed (jump off a wall, drop from a hang). */
  setVerticalSpeed(vy: number): void {
    this.vy = vy;
    this.groundedNow = false;
  }

  /** Launches a jump if grounded (or `force`, for coyote time and wall kicks). Returns true when it started. */
  jump(speed: number, force = false): boolean {
    if (!this.groundedNow && !force) return false;
    this.vy = speed;
    this.groundedNow = false;
    return true;
  }

  /**
   * Advances one fixed step. `vx`, `vz` are the desired horizontal velocity in m/s. Call before `world.step()`
   * (the new position is applied as the next kinematic translation, which the step then commits). `gravity` (m/s2) and
   * `maxFall` (m/s) default to `RAT_BODY`; the player passes its jump's own (moveTuning.ts, P2-057).
   */
  step(dt: number, vx: number, vz: number, gravity: number = RAT_BODY.gravity, maxFall: number = RAT_BODY.maxFallSpeed): RatStepResult {
    // Gravity always applies, so standing on the floor still produces a blocked downward move to detect.
    this.vy = Math.max(-maxFall, this.vy - gravity * dt);

    // Snap to ground only while not rising, otherwise it would cancel the jump.
    if (this.vy > 0) this.kcc.disableSnapToGround();
    else this.kcc.enableSnapToGround(RAT_BODY.snapDistance);

    const desired = { x: vx * dt, y: this.vy * dt, z: vz * dt };
    this.kcc.computeColliderMovement(this.collider, desired, this.R.QueryFilterFlags.EXCLUDE_SENSORS, this.moveFilter);
    let m: { x: number; y: number; z: number } = this.kcc.computedMovement();
    // Crease wedge (P2-079): with the floor under it and an overhang edge (a 9 cm squeeze mouth lintel against the
    // 9.2 cm capsule) touching its top, Rapier can zero the whole move, so the rat could not even back out. When a
    // grounded walk is fully blocked, retry the horizontal part alone; the step still counts as grounded.
    const want = Math.hypot(desired.x, desired.z);
    if (this.groundedNow && this.vy <= 0 && want > 1e-5 && Math.hypot(m.x, m.z) < want * 0.05) {
      this.kcc.computeColliderMovement(this.collider, { x: desired.x, y: 0, z: desired.z }, this.R.QueryFilterFlags.EXCLUDE_SENSORS, this.moveFilter);
      const h = this.kcc.computedMovement();
      if (Math.hypot(h.x, h.z) > Math.hypot(m.x, m.z)) m = { x: h.x, y: h.y, z: h.z };
    }
    // Rapier's computedGrounded() reports true up to about 5 cm above a surface, far too generous for a 9 cm rat.
    // Grounded here means the vertical move was changed by the world: blocked by a floor or ceiling, snapped onto
    // the ground, or lifted by an auto-step.
    // The tolerance must be well above solver noise (sliding along a wall alters y by about 1e-5 and used to zero a
    // jump), and below a real block, which removes at least a quarter of the move.
    const changed = Math.abs(m.y - desired.y) > Math.max(2e-4, Math.abs(desired.y) * 0.25);
    const grounded = changed && this.vy <= 0;
    if (changed) this.vy = 0; // landed or hit a ceiling
    this.groundedNow = grounded;
    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + m.x, y: t.y + m.y, z: t.z + m.z });
    return { grounded, moved: [m.x, m.y, m.z] };
  }

  dispose(): void {
    this.world.removeCharacterController(this.kcc);
    this.world.removeCollider(this.collider, false);
    this.world.removeRigidBody(this.body);
  }
}
