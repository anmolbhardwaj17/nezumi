import type RAPIERNS from '@dimforge/rapier3d-compat';
import { rapier, type Rapier } from './rapier';
import type { ColliderDesc } from './colliders';
import { interactionGroups } from './groups';
import { RatController } from './ratController';

export const FIXED_DT = 1 / 60;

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
