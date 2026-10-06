import type RAPIERNS from '@dimforge/rapier3d-compat';
import { rapier, type Rapier } from './rapier';
import type { ColliderDesc } from './colliders';
import { cameraQueryGroups, interactionGroups } from './groups';
import { RatController } from './ratController';

export const FIXED_DT = 1 / 60;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Thin wrapper over a Rapier world: static colliders from region descriptions, rat controllers, a fixed step and
 * debug line data. The core loop steps it through `game.addSystem((dt) => physics.step(dt))`.
 */
export class PhysicsWorld {
  readonly R: Rapier;
  readonly world: RAPIERNS.World;
  private readonly statics: RAPIERNS.Collider[] = [];
  private readonly controllers: RatController[] = [];

  constructor(R: Rapier = rapier()) {
    this.R = R;
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
  }

  addStatics(descs: readonly ColliderDesc[]): RAPIERNS.Collider[] {
    const { R } = this;
    const out: RAPIERNS.Collider[] = [];
    for (const d of descs) {
      const cd = d.shape === 'box' ? R.ColliderDesc.cuboid(d.half[0], d.half[1], d.half[2]) : R.ColliderDesc.cylinder(d.halfHeight, d.radius);
      cd.setTranslation(d.pos[0], d.pos[1], d.pos[2]);
      if (d.shape === 'box' && d.yaw) cd.setRotation({ x: 0, y: Math.sin(d.yaw / 2), z: 0, w: Math.cos(d.yaw / 2) });
      cd.setCollisionGroups(interactionGroups(d.group ?? 'world'));
      cd.setFriction(d.friction ?? 0.8);
      if (d.sensor) cd.setSensor(true);
      out.push(this.world.createCollider(cd));
    }
    this.statics.push(...out);
    return out;
  }

  createRat(feet: [number, number, number], group: 'player' | 'ai' = 'player'): RatController {
    const c = new RatController(this.R, this.world, feet, group);
    this.controllers.push(c);
    return c;
  }

  removeRat(c: RatController): void {
    const i = this.controllers.indexOf(c);
    if (i >= 0) this.controllers.splice(i, 1);
    c.dispose();
  }

  /** Commits kinematic moves and updates the query pipeline. */
  step(dt: number = FIXED_DT): void {
    this.world.timestep = dt;
    this.world.step();
  }

  /** Vertical ray from above: ground height at (x, z), or null. Used for placing things on the floor. */
  groundHeight(x: number, z: number, fromY = 10): number | null {
    const ray = new this.R.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, fromY + 10, true, undefined, interactionGroups('player'));
    return hit ? fromY - hit.timeOfImpact : null;
  }

  /**
   * Camera spring arm query: sweeps a sphere from `origin` along the unit vector `dir` and returns the distance to the
   * first `world` collider, or null when the way is clear for `maxDist`. A sphere that starts inside geometry but is
   * moving out of it is not reported (the rat can stand a few mm from a wall, closer than the camera sphere is wide).
   */
  castSphere(origin: Vec3, dir: Vec3, maxDist: number, radius: number): number | null {
    const { R } = this;
    const shape = new R.Ball(radius);
    const hit = this.world.castShape(origin, { x: 0, y: 0, z: 0, w: 1 }, dir, shape, 0, maxDist, false, R.QueryFilterFlags.EXCLUDE_SENSORS, cameraQueryGroups());
    return hit ? hit.time_of_impact : null;
  }

  /** True when a sphere at `pos` overlaps any `world` collider (used to prove the camera never clips). */
  sphereTouchesWorld(pos: Vec3, radius: number): boolean {
    const { R } = this;
    const shape = new R.Ball(radius);
    return this.world.intersectionWithShape(pos, { x: 0, y: 0, z: 0, w: 1 }, shape, R.QueryFilterFlags.EXCLUDE_SENSORS, cameraQueryGroups()) !== null;
  }

  colliderCount(): number {
    return this.world.colliders.len();
  }

  /** Line segments for the debug draw: flat xyz pairs and rgba per vertex. */
  debugLines(): { vertices: Float32Array; colors: Float32Array } {
    return this.world.debugRender();
  }

  dispose(): void {
    for (const c of [...this.controllers]) this.removeRat(c);
    this.world.free();
  }
}
