import type RAPIERNS from '@dimforge/rapier3d-compat';
import type { Rapier } from './rapier';

type RawBroadPhase = RAPIERNS.BroadPhase['raw'];
type RawVector = ReturnType<Rapier['VectorOps']['intoRaw']>;
type RawRotation = ReturnType<Rapier['RotationOps']['intoRaw']>;
type RawShape = ReturnType<RAPIERNS.Ball['intoRaw']>;
/** No filter predicate: the raw query then never calls back into JS per candidate collider (see `noPredicateClosures`). */
const NO_PREDICATE = undefined as unknown as Parameters<RawBroadPhase['castRayAndGetNormal']>[11];

/**
 * P7-442: Rapier's hot queries without their per call garbage. `World.castRayAndGetNormal` and `castShape` wrap every call:
 * two or four new raw vectors (each registered with a FinalizationRegistry), a filter closure the wasm calls back for
 * every candidate collider (an `arguments` object each time), and a hit record with a new normal vector. The rat's
 * tail and feet ray the ground about a hundred times a step and the camera sweeps spheres several times a frame: that was
 * about 45 percent of the game's garbage on a phone (hitchtrace --alloc). These keep the raw origin, direction, rotation
 * and ball shapes, pass no predicate, and read the hit straight off the raw result (one wrapper, freed at once).
 */
export class RawQueries {
  /** The surface normal of the last `ray` hit. */
  readonly normal = new Float32Array(3);
  /** The collider handle of the last hit (`ray` or `sphere`). */
  handle = 0;
  private o: RawVector | null = null;
  private d: RawVector | null = null;
  private rot: RawRotation | null = null;
  private readonly balls = new Map<number, RawShape>();
  private readonly cast = new Float32Array(16);

  constructor(
    private readonly R: Rapier,
    private readonly world: RAPIERNS.World,
  ) {}

  private vecs(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): [RawVector, RawVector] {
    const o = (this.o ??= this.R.VectorOps.intoRaw({ x: 0, y: 0, z: 0 }));
    const d = (this.d ??= this.R.VectorOps.intoRaw({ x: 0, y: 0, z: 0 }));
    o.x = ox;
    o.y = oy;
    o.z = oz;
    d.x = dx;
    d.y = dy;
    d.z = dz;
    return [o, d];
  }

  /** `World.castRayAndGetNormal` (sensors excluded): the time of impact, or -1 for no hit; the normal goes to `normal`. */
  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number, solid: boolean, groups: number): number {
    const [o, d] = this.vecs(ox, oy, oz, dx, dy, dz);
    const w = this.world;
    const hit = w.broadPhase.raw.castRayAndGetNormal(w.narrowPhase.raw, w.bodies.raw, w.colliders.raw, o, d, maxDist, solid, this.R.QueryFilterFlags.EXCLUDE_SENSORS, groups, undefined, undefined, NO_PREDICATE);
    if (!hit) return -1;
    hit.normal(this.normal);
    this.handle = hit.colliderHandle();
    const toi = hit.time_of_impact();
    hit.free();
    return toi;
  }

  /** `World.castShape` of a ball of `radius` along the unit vector (dx, dy, dz), not stopping at penetration: time of impact or -1. */
  sphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number, radius: number, groups: number): number {
    const [o, d] = this.vecs(ox, oy, oz, dx, dy, dz);
    const rot = (this.rot ??= this.R.RotationOps.intoRaw({ x: 0, y: 0, z: 0, w: 1 }));
    let shape = this.balls.get(radius);
    if (!shape) {
      shape = new this.R.Ball(radius).intoRaw();
      this.balls.set(radius, shape);
    }
    const w = this.world;
    const hit = w.broadPhase.raw.castShape(w.narrowPhase.raw, w.bodies.raw, w.colliders.raw, o, rot, d, shape, 0, maxDist, false, this.R.QueryFilterFlags.EXCLUDE_SENSORS, groups, undefined, undefined, NO_PREDICATE);
    if (!hit) return -1;
    this.handle = hit.colliderHandle();
    hit.getComponents(this.cast);
    hit.free();
    return this.cast[0] ?? -1;
  }

  free(): void {
    this.o?.free();
    this.d?.free();
    this.rot?.free();
    for (const s of this.balls.values()) s.free();
    this.balls.clear();
    this.o = this.d = null;
    this.rot = null;
  }
}

/**
 * P7-442: every query on this world that has no filter predicate passes none to the wasm (Rapier's `castClosure` wraps
 * even a missing predicate in a closure, which the wasm then calls for every candidate collider of every ray, shape cast
 * and character controller move). A query given a predicate keeps it.
 */
export function noPredicateClosures(world: RAPIERNS.World): void {
  const set = world.colliders as unknown as { castClosure: (f?: (c: RAPIERNS.Collider) => unknown) => unknown };
  const base = set.castClosure.bind(set);
  set.castClosure = (f) => (f ? base(f) : undefined);
}

/**
 * P7-442: Rapier 0.21's `World.step` ends with `mapNewSoftBodies`, which walks every rigid body and every collider of the
 * world through a JS callback (one wasm to JS call each, an `arguments` object each) to pick up ones the step itself made.
 * Only soft bodies and topology changes make those; this game makes every body and collider through the API (which maps
 * it at once) and removes them through the API (which unmaps them), so the walk finds nothing: with a region's thousands
 * of static colliders it was a large share of the garbage made each physics step.
 */
export function skipStepRemap(world: RAPIERNS.World): void {
  (world as unknown as { mapNewSoftBodies: () => void }).mapNewSoftBodies = () => undefined;
}
