import type RAPIERNS from '@dimforge/rapier3d-compat';
import { rapier, type Rapier } from './rapier';
import type { ColliderDesc } from './colliders';
import { bulkyBlockGroups, cameraQueryGroups, GROUP_BITS, interactionGroups, lensGroups } from './groups';

/** P4-012: a query made as the player (membership) that hits only the squeeze mouth blockers (filter). */
const GROUP_BULKY_QUERY = GROUP_BITS.player;
const GROUP_BULKY_BIT = GROUP_BITS.bulkyBlock;
import { RatController } from './ratController';
import { noPredicateClosures, RawQueries, skipStepRemap } from './rawQuery';
import type { Surface } from '../systems/noise';

/** `surfaceBelow`'s side rays when the centre ray finds nothing: within the rat capsule's 3 cm radius. */
const SURFACE_PROBE: ReadonlyArray<readonly [number, number]> = [[0.025, 0], [-0.025, 0], [0, 0.025], [0, -0.025]];

export const FIXED_DT = 1 / 60;

/**
 * P2B-014: a collider's size for sound occlusion, its second largest extent (m): a wall, a shutter, a counter or a door
 * is large in two directions; a pole, a cable or a small prop is not.
 */
export function soundSize(d: ColliderDesc): number {
  let ext: number[];
  if (d.shape === 'box') ext = d.half.map((h) => 2 * h);
  else if (d.shape === 'cylinder') ext = [2 * d.radius, 2 * d.halfHeight, 2 * d.radius];
  else {
    const pts = d.shape === 'convex' ? d.points : d.vertices;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 2 < pts.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = pts[i + k] as number;
        if (v < (lo[k] as number)) lo[k] = v;
        if (v > (hi[k] as number)) hi[k] = v;
      }
    }
    ext = hi.map((h, k) => (Number.isFinite(h) ? h - (lo[k] as number) : 0));
  }
  ext.sort((a, b) => b - a);
  return ext[1] ?? 0;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RayHit {
  toi: number;
  point: Vec3;
  normal: Vec3;
  surface: Surface;
  tag?: string;
  /** P4-004: the collider is a wet floor (`ColliderDesc.wet`). */
  wet?: boolean;
}

/**
 * Thin wrapper over a Rapier world: static colliders from region descriptions, rat controllers, a fixed step and
 * debug line data. The core loop steps it through `game.addSystem((dt) => physics.step(dt))`.
 */
/** A moving collider driven by code (guards): see `PhysicsWorld.createKinematicCylinder`. */
export interface KinematicBody {
  body: RAPIERNS.RigidBody;
  collider: RAPIERNS.Collider;
  /** Queues the next position (feet); it commits on the next `PhysicsWorld.step`. */
  setFeet(x: number, y: number, z: number): void;
  dispose(): void;
}

export class PhysicsWorld {
  /** Rapier worlds alive right now (not yet disposed); the region leak check asserts it returns to its baseline. */
  static live = 0;
  readonly R: Rapier;
  private freed = false;
  readonly world: RAPIERNS.World;
  private readonly statics: RAPIERNS.Collider[] = [];
  private readonly staticTags = new Map<string, RAPIERNS.Collider[]>();
  private readonly staticInfo = new Map<number, { surface: Surface; tag?: string; size: number; wet?: boolean }>();
  private readonly controllers: RatController[] = [];
  /** P7-442: the hot rays and sphere casts without per call garbage. */
  private readonly q: RawQueries;

  constructor(R: Rapier = rapier()) {
    this.R = R;
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
    noPredicateClosures(this.world);
    skipStepRemap(this.world);
    this.q = new RawQueries(R, this.world);
    PhysicsWorld.live++;
  }

  addStatics(descs: readonly ColliderDesc[]): RAPIERNS.Collider[] {
    const out: RAPIERNS.Collider[] = [];
    for (const d of descs) {
      const cd = this.colliderDesc(d);
      if (!cd) continue;
      cd.setCollisionGroups(d.group === 'lens' ? lensGroups() : interactionGroups(d.group ?? 'world'));
      cd.setFriction(d.friction ?? 0.8);
      if (d.sensor) cd.setSensor(true);
      const col = this.world.createCollider(cd);
      out.push(col);
      const size = soundSize(d);
      const info: { surface: Surface; tag?: string; size: number; wet?: boolean } = { surface: d.surface ?? 'concrete', size };
      if (d.tag !== undefined) info.tag = d.tag;
      if (d.wet === true) info.wet = true;
      this.staticInfo.set(col.handle, info);
      if (d.tag) {
        const list = this.staticTags.get(d.tag) ?? [];
        list.push(col);
        this.staticTags.set(d.tag, list);
      }
    }
    this.statics.push(...out);
    this.primeQueries();
    return out;
  }

  /**
   * P2-155: Rapier fills its scene query tree only in `world.step()`, so a rat's first move after a region load did not see
   * the floor: it fell one step of gravity (11 mm) into it and the controller climbed back out 0.1 mm a step for 1.85 s,
   * and a script starting in that window started from a load time dependent height. While the world holds no bodies (a
   * region being built), one empty step makes the new statics visible at once; it moves nothing. Later additions (a mission
   * adding statics with props and rats about) keep the usual rule: queries see them after the next step.
   */
  private primeQueries(): void {
    if (this.world.bodies.len() === 0) this.world.step();
  }

  /** Rapier description for one of our shapes (null for a degenerate convex or trimesh, which is skipped). */
  private colliderDesc(d: ColliderDesc): RAPIERNS.ColliderDesc | null {
    const { R } = this;
    switch (d.shape) {
      case 'box': {
        const cd = R.ColliderDesc.cuboid(d.half[0], d.half[1], d.half[2]);
        cd.setTranslation(d.pos[0], d.pos[1], d.pos[2]);
        if (d.rot) cd.setRotation({ x: d.rot[0], y: d.rot[1], z: d.rot[2], w: d.rot[3] });
        else if (d.yaw) cd.setRotation({ x: 0, y: Math.sin(d.yaw / 2), z: 0, w: Math.cos(d.yaw / 2) });
        return cd;
      }
      case 'cylinder': {
        const cd = R.ColliderDesc.cylinder(d.halfHeight, d.radius);
        cd.setTranslation(d.pos[0], d.pos[1], d.pos[2]);
        if (d.rot) cd.setRotation({ x: d.rot[0], y: d.rot[1], z: d.rot[2], w: d.rot[3] });
        return cd;
      }
      case 'convex':
        return R.ColliderDesc.convexHull(new Float32Array(d.points));
      case 'trimesh':
        return R.ColliderDesc.trimesh(new Float32Array(d.vertices), new Uint32Array(d.indices));
    }
  }

  /**
   * Squeeze mouth blockers (P2-091): fixed boxes only a rat carrying something bulky collides with (`bulkyBlockGroups`),
   * never the camera, AI, props or a normal rat. Returns the colliders.
   */
  addSqueezeBlockers(boxes: readonly { pos: readonly [number, number, number]; half: readonly [number, number, number]; yaw: number }[]): RAPIERNS.Collider[] {
    const out: RAPIERNS.Collider[] = [];
    for (const b of boxes) {
      const cd = this.R.ColliderDesc.cuboid(b.half[0], b.half[1], b.half[2]);
      cd.setTranslation(b.pos[0], b.pos[1], b.pos[2]);
      cd.setRotation({ x: 0, y: Math.sin(b.yaw / 2), z: 0, w: Math.cos(b.yaw / 2) });
      cd.setCollisionGroups(bulkyBlockGroups());
      cd.setFriction(0);
      const col = this.world.createCollider(cd);
      this.staticInfo.set(col.handle, { surface: 'wood', tag: 'squeeze_blocker', size: 0 });
      this.statics.push(col);
      out.push(col);
    }
    this.primeQueries();
    return out;
  }

  /** Removes every static collider with this tag (a gate that drops, a door that opens). Returns how many were removed. */
  removeStatics(tag: string): number {
    const list = this.staticTags.get(tag) ?? [];
    for (const c of list) {
      this.staticInfo.delete(c.handle);
      this.world.removeCollider(c, true);
      const i = this.statics.indexOf(c);
      if (i >= 0) this.statics.splice(i, 1);
    }
    this.staticTags.delete(tag);
    return list.length;
  }

  /**
   * P5-005: moves the (single) static collider with this tag to a new place and turn (a floating raft): no remove and add,
   * so it keeps its handle and surface info. Scene queries see the move at once for the shape (the broad phase box catches
   * up in the next world step; a raft moves millimetres a step). Returns false when no collider has the tag.
   */
  moveStatic(tag: string, pos: readonly [number, number, number], rot: readonly [number, number, number, number]): boolean {
    const c = this.staticTags.get(tag)?.[0];
    if (!c) return false;
    c.setTranslation({ x: pos[0], y: pos[1], z: pos[2] });
    c.setRotation({ x: rot[0], y: rot[1], z: rot[2], w: rot[3] });
    return true;
  }

  hasStatics(tag: string): boolean {
    return (this.staticTags.get(tag)?.length ?? 0) > 0;
  }

  /**
   * P2B-014, what the player hears: the solid thickness (m) of `world` colliders on the line from `from` to `to` (walls,
   * shutters, counters, fridges, doors). Not the rat, AI, items, triggers or squeeze blockers (the camera's query
   * groups), and not a collider whose second largest extent is under `minSize` (props under 0.3 m, poles and cables). A
   * collider holding either end (the fridge round its own hum) is skipped. Each collider counts its chord along the line
   * (one forward world query, then a ray back from `to` on that collider alone), at least `minLayer` (a thin shutter, a
   * trimesh surface). Returns the sum and how many colliders it crossed.
   */
  soundThickness(from: Vec3, to: Vec3, minSize = 0.3, minLayer = 0.04): { thickness: number; hits: number } {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return { thickness: 0, hits: 0 };
    const dir = { x: dx / len, y: dy / len, z: dz / len };
    const ray = new this.R.Ray(from, dir);
    const back = new this.R.Ray(to, { x: -dir.x, y: -dir.y, z: -dir.z });
    let thickness = 0;
    let hits = 0;
    this.world.intersectionsWithRay(
      ray,
      len,
      false,
      (hit) => {
        const col = hit.collider;
        const info = this.staticInfo.get(col.handle);
        if (!info || info.size < minSize) return true;
        if (col.containsPoint(to) || col.containsPoint(from)) return true;
        const tb = col.castRay(back, len, false);
        const chord = tb >= 0 ? len - hit.timeOfImpact - tb : 0;
        thickness += Math.max(minLayer, chord);
        hits++;
        return true;
      },
      this.R.QueryFilterFlags.EXCLUDE_SENSORS,
      cameraQueryGroups(),
    );
    return { thickness, hits };
  }

  /**
   * Ray against `world` colliders only (not the player, AI, items or triggers). `solid` true reports a ray that starts
   * inside a collider as a hit at distance 0. Returns the hit distance, point, surface normal and what it hit.
   */
  /**
   * P4-012: a ray against the squeeze mouth blockers only (`bulkyBlockGroups`): what a rat with something bulky in its mouth
   * meets at a squeeze mouth (its drawn snout and carry are held back there like at a wall). No surface info.
   */
  raycastBulky(origin: Vec3, dir: Vec3, maxDist: number, solid = true): RayHit | null {
    const ray = new this.R.Ray(origin, dir);
    const hit = this.world.castRayAndGetNormal(ray, maxDist, solid, this.R.QueryFilterFlags.EXCLUDE_SENSORS, ((GROUP_BULKY_QUERY << 16) | GROUP_BULKY_BIT) >>> 0);
    if (!hit) return null;
    return {
      toi: hit.timeOfImpact,
      point: { x: origin.x + dir.x * hit.timeOfImpact, y: origin.y + dir.y * hit.timeOfImpact, z: origin.z + dir.z * hit.timeOfImpact },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
      surface: 'concrete',
    };
  }

  /**
   * P7-346: `raycastWorld` straight down from (x, y, z) for the rat's feet and tail ground (`makeRatGround`), without
   * building a hit record: one reused ray, no origin, direction, point or normal objects per call. The tail asks this a
   * hundred times a step, which was a third of the game's garbage (the hitch trace). Returns the hit distance, or -1 for no
   * hit; the normal's y is in `downNormal`.
   */
  rayDown(x: number, y: number, z: number, maxDist: number, solid: boolean): number {
    // P7-442: on the raw query (no raw vectors, filter closure or hit record made per call).
    const toi = this.q.ray(x, y, z, 0, -1, 0, maxDist, solid, cameraQueryGroups());
    if (toi < 0) return -1;
    const n = this.q.normal;
    this.downNormal.x = n[0] ?? 0;
    this.downNormal.y = n[1] ?? 1;
    this.downNormal.z = n[2] ?? 0;
    return toi;
  }
  /** The surface normal of the last `rayDown` hit. */
  readonly downNormal = { x: 0, y: 1, z: 0 };

  raycastWorld(origin: Vec3, dir: Vec3, maxDist: number, solid = true): RayHit | null {
    // P7-442: the raw query (only the returned record is made).
    const toi = this.q.ray(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist, solid, cameraQueryGroups());
    if (toi < 0) return null;
    const info = this.staticInfo.get(this.q.handle);
    const n = this.q.normal;
    return {
      toi,
      point: { x: origin.x + dir.x * toi, y: origin.y + dir.y * toi, z: origin.z + dir.z * toi },
      normal: { x: n[0] ?? 0, y: n[1] ?? 0, z: n[2] ?? 0 },
      surface: info?.surface ?? 'concrete',
      ...(info?.tag ? { tag: info.tag } : {}),
      ...(info?.wet ? { wet: true } : {}),
    };
  }

  /** What the ground under (x, y, z) is made of (looks 0.15 m down), or 'concrete' when nothing is there. */
  surfaceBelow(x: number, y: number, z: number): Surface {
    return this.groundBelow(x, y, z).surface;
  }

  /**
   * P4-004: the ground under (x, y, z): its surface and whether it is a wet floor (`ColliderDesc.wet`). Nothing under it is
   * dry concrete.
   */
  groundBelow(x: number, y: number, z: number): { surface: Surface; wet: boolean } {
    const down = { x: 0, y: -1, z: 0 };
    const hit = this.raycastWorld({ x, y: y + 0.03, z }, down, 0.2, false);
    if (hit) return { surface: hit.surface, wet: hit.wet === true };
    // P2-067: a rat standing on an edge (its capsule on the rim, its centre over the gap: a hop onto the stove's back shelf)
    // is held up by what is under the capsule's side: look there before calling it concrete.
    let best: RayHit | null = null;
    for (const [dx, dz] of SURFACE_PROBE) {
      const h = this.raycastWorld({ x: x + dx, y: y + 0.03, z: z + dz }, down, 0.2, false);
      if (h && (!best || h.toi < best.toi)) best = h;
    }
    return { surface: best?.surface ?? 'concrete', wet: best?.wet === true };
  }

  createRat(feet: [number, number, number], group: 'player' | 'ai' = 'player'): RatController {
    const c = new RatController(this.R, this.world, feet, group);
    this.controllers.push(c);
    return c;
  }

  /**
   * A kinematic upright cylinder in the `ai` group (a human guard: the rat cannot walk through his legs). `feet` is the
   * floor position; move it with `KinematicBody.setFeet` before `step`.
   */
  createKinematicCylinder(feet: [number, number, number], radius: number, height: number, group: 'ai' | 'player' = 'ai'): KinematicBody {
    const { R, world } = this;
    const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(feet[0], feet[1] + height / 2, feet[2]));
    const collider = world.createCollider(R.ColliderDesc.cylinder(height / 2, radius).setCollisionGroups(interactionGroups(group)), body);
    let freed = false;
    return {
      body,
      collider,
      setFeet: (x, y, z) => body.setNextKinematicTranslation({ x, y: y + height / 2, z }),
      dispose: () => {
        if (freed || this.freed) return;
        freed = true;
        world.removeRigidBody(body);
      },
    };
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
    // P7-442: the raw shape cast (the ball, origin, rotation and direction kept; no hit record).
    const toi = this.q.sphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist, radius, cameraQueryGroups());
    return toi < 0 ? null : toi;
  }

  /**
   * P7-167 (debug): `castSphere`, but it also says what it hit: the collider's handle, centre, shape (cuboid half extents,
   * ball or capsule radius) and tag. For naming the thing that pulls the camera's arm in.
   */
  castSphereInfo(origin: Vec3, dir: Vec3, maxDist: number, radius: number): { toi: number; handle: number; at: [number, number, number]; shape: string; half?: [number, number, number]; radius?: number; tag?: string; surface?: string } | null {
    const { R } = this;
    const shape = new R.Ball(radius);
    const hit = this.world.castShape(origin, { x: 0, y: 0, z: 0, w: 1 }, dir, shape, 0, maxDist, false, R.QueryFilterFlags.EXCLUDE_SENSORS, cameraQueryGroups());
    if (!hit) return null;
    const c = hit.collider;
    const t = c.translation();
    const info = this.staticInfo.get(c.handle);
    const out: { toi: number; handle: number; at: [number, number, number]; shape: string; half?: [number, number, number]; radius?: number; tag?: string; surface?: string } = {
      toi: hit.time_of_impact,
      handle: c.handle,
      at: [t.x, t.y, t.z],
      shape: String(c.shapeType()),
    };
    try {
      const he = (c as unknown as { halfExtents?: () => { x: number; y: number; z: number } | undefined }).halfExtents?.();
      if (he) out.half = [he.x, he.y, he.z];
      const r = (c as unknown as { radius?: () => number | undefined }).radius?.();
      if (typeof r === 'number') out.radius = r;
    } catch {
      // A trimesh or heightfield has neither.
    }
    if (info?.tag) out.tag = info.tag;
    if (info?.surface) out.surface = info.surface;
    return out;
  }

  /** How deep (m) `p` is inside a `world` collider, 0 when it is outside all of them (P2-150 snout probe). */
  pointDepth(p: Vec3): number {
    const proj = this.world.projectPoint(p, false, this.R.QueryFilterFlags.EXCLUDE_SENSORS, cameraQueryGroups());
    if (!proj || !proj.isInside) return 0;
    return Math.hypot(proj.point.x - p.x, proj.point.y - p.y, proj.point.z - p.z);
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
    if (this.freed) return;
    this.freed = true;
    PhysicsWorld.live--;
    for (const c of [...this.controllers]) this.removeRat(c);
    this.q.free();
    this.world.free();
  }
}
