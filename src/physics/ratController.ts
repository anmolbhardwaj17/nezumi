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

/**
 * Thin obstacle slide (P2-089). A walk that meets a post, a leg or a bracket nearly head on is turned along its side
 * instead of stopping (Rapier slides only when the contact normal has a sideways part, a box face met square on has none).
 * Probes sweep a capsule lifted by the auto-step height (floor bumps the rat steps over do not count).
 */
export const SNAG = {
  /** A step counts as snagged when the horizontal move is under this share of the wanted move. */
  blocked: 0.5,
  /** Widest obstacle the rat slides round (m): a 5 cm table leg yes, a 10 cm box no. */
  maxWidth: 0.065,
  /**
   * A side shift up to this is taken even when the other side is closed (m): the body's middle line already clears the
   * edge (a wall end, a bracket on the wall the rat runs along). Rapier alone creeps round such an edge for 0.2 s.
   */
  oneSided: RAT_BODY.radius,
  /** Sideways probe spacing (m). */
  probeStep: 0.01,
  /** Forward look of a probe (m): this much free run past the obstacle's side, or it is not a way round. */
  look: 0.06,
  /** The deflected move turns this far (rad) from the wanted direction toward the free side, at the wanted speed. */
  turn: (60 * Math.PI) / 180,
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
  /** Thin obstacle slide (P2-089) probe shape and the last decision (reused while the rat stays put on the same heading). */
  private readonly snagShape: RAPIERNS.Capsule;
  private snagLast: { x: number; z: number; dx: number; dz: number; side: number } | null = null;
  /** Side (+1 left of the move, -1 right, 0 none) the last step slid round a thin obstacle; for probes and tests. */
  snagSide = 0;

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
    this.snagShape = new R.Capsule(RAT_BODY.halfCylinder - RAT_BODY.stepHeight / 2, RAT_BODY.radius);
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
   * P4-012 swimming: one fixed step afloat. `vx`, `vz` as in `step`; the feet move toward `feetY` (the float height under
   * the water's surface) at no more than `rise` m/s. No gravity and no snap to the ground; walls, edges and a rising floor
   * still stop the body (the move is collided like a walk). Never grounded.
   */
  swimStep(dt: number, vx: number, vz: number, feetY: number, rise: number): RatStepResult {
    this.vy = 0;
    this.kcc.disableSnapToGround();
    const now = this.feetPosition()[1];
    const dy = Math.max(-rise * dt, Math.min(rise * dt, feetY - now));
    const desired = { x: vx * dt, y: dy, z: vz * dt };
    this.kcc.computeColliderMovement(this.collider, desired, this.R.QueryFilterFlags.EXCLUDE_SENSORS, this.moveFilter);
    const m = this.kcc.computedMovement();
    this.groundedNow = false;
    this.snagSide = 0;
    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + m.x, y: t.y + m.y, z: t.z + m.z });
    return { grounded: false, moved: [m.x, m.y, m.z] };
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
    // Thin obstacle slide (P2-089): snagged head on, on something narrow with a way round, turn the move along its side.
    this.snagSide = 0;
    if (!this.lowNow && want > 1e-5 && Math.hypot(m.x, m.z) < want * SNAG.blocked) {
      const dx = desired.x / want;
      const dz = desired.z / want;
      const side = this.thinSide(dx, dz);
      if (side !== 0) {
        const c = Math.cos(SNAG.turn);
        const s = Math.sin(SNAG.turn) * side;
        // Left of (dx, dz) is (dz, -dx) in this frame (y up): the same sign convention as `thinSide`.
        const turned = { x: (dx * c + dz * s) * want, y: desired.y, z: (dz * c - dx * s) * want };
        this.kcc.computeColliderMovement(this.collider, turned, this.R.QueryFilterFlags.EXCLUDE_SENSORS, this.moveFilter);
        const h = this.kcc.computedMovement();
        if (Math.hypot(h.x, h.z) > Math.hypot(m.x, m.z)) {
          m = { x: h.x, y: h.y, z: h.z };
          this.snagSide = side;
        }
      }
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

  /**
   * Which way round the obstacle in front (unit heading `dx`, `dz`): +1 toward (dz, -dx), -1 the other way, 0 when there
   * is nothing to slide round. Thin means a free run exists on both sides within `SNAG.maxWidth` plus the body width, or
   * on one side within `SNAG.oneSided`. Walls, inside corners and dynamic props (pushed, never dodged) give 0.
   */
  private thinSide(dx: number, dz: number): number {
    const t = this.body.translation();
    const last = this.snagLast;
    if (last && Math.hypot(t.x - last.x, t.z - last.z) < 1e-3 && dx * last.dx + dz * last.dz > 0.9986) return last.side;
    const side = this.probeThin(t, dx, dz);
    this.snagLast = { x: t.x, z: t.z, dx, dz, side };
    return side;
  }

  private probeThin(t: { x: number; y: number; z: number }, dx: number, dz: number): number {
    const { R } = this;
    const rot = { x: 0, y: 0, z: 0, w: 1 };
    const y = t.y + RAT_BODY.stepHeight / 2;
    const cast = (x: number, z: number, vx: number, vz: number, dist: number): RAPIERNS.ColliderShapeCastHit | null =>
      this.world.castShape({ x, y, z }, rot, { x: vx, y: 0, z: vz }, this.snagShape, 0, dist, false, R.QueryFilterFlags.EXCLUDE_SENSORS, this.moveFilter, this.collider, this.body);
    const ahead = cast(t.x, t.z, dx, dz, SNAG.look);
    if (!ahead) return 0; // blocked by a slope or a step, not by something in front
    const parent = ahead.collider.parent();
    if (parent && parent.isDynamic()) return 0;
    const span = SNAG.maxWidth + 2 * RAT_BODY.radius;
    const px = dz;
    const pz = -dx;
    // How far the body can shift to each side before something stops it, then the first shift with a free run ahead.
    const room = [1, -1].map((s) => {
      const hit = cast(t.x, t.z, px * s, pz * s, span);
      return hit ? hit.time_of_impact - 1e-3 : span;
    });
    // free[k]: the smallest shift to side k (0: +1, 1: -1) with a free run ahead; Infinity when none within reach.
    const free = [Infinity, Infinity];
    for (let o = SNAG.probeStep; o <= span + 1e-9; o += SNAG.probeStep) {
      for (const k of [0, 1]) {
        if (free[k] !== Infinity || o > (room[k] as number)) continue;
        const s = k === 0 ? 1 : -1;
        if (!cast(t.x + px * s * o, t.z + pz * s * o, dx, dz, SNAG.look)) free[k] = o;
      }
      const near = Math.min(free[0] as number, free[1] as number);
      // A small shift is always taken; otherwise the far side must open within the span (thin) or it is a wall end.
      if (near <= SNAG.oneSided || (free[0] !== Infinity && free[1] !== Infinity) || (near !== Infinity && o >= span - near)) break;
    }
    const [a, b] = free as [number, number];
    const near = Math.min(a, b);
    if (near <= SNAG.oneSided || a + b <= span + 1e-9) return a <= b ? 1 : -1;
    return 0;
  }

  dispose(): void {
    this.world.removeCharacterController(this.kcc);
    this.world.removeCollider(this.collider, false);
    this.world.removeRigidBody(this.body);
  }
}
