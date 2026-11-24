import * as THREE from 'three';
import type { NavMesh, NavMeshQuery } from 'recast-navigation';
import type { Vec3Tuple } from '../../core/events';
import type { ColliderDesc } from '../../physics/colliders';
import { createRng } from '../../core/rng';
import { recast } from './recast';

/**
 * Human size navigation mesh (recast-navigation). Built once per region from its `navSources` meshes and its solid colliders;
 * the rat does not use it (the rat walks by physics). Guards, cooks and officers (P2 AI) will follow `findPath`.
 *
 * Input rules:
 * - A source mesh with `userData.nav === 'floor'` (the default) is walkable surface: its triangles go in as they are.
 * - A source mesh with `userData.nav === 'obstacle'` becomes a solid volume over its world bounding box.
 * - A box, cylinder or convex collider taller than the climb height above `groundY` becomes a solid volume too (walls, furniture).
 *   Lower ones (steps, ledges, bottle caps) are stepped over by a human and leave the floor as it is.
 * A solid volume is a closed box whose top (and an inner slab) face down, so it can never be walked on and nobody can stand
 * inside it, even a tall one like a fridge (a hollow 1.8 m box would leave a walkable island inside); the floor under a table
 * is lost too, since there is less than the agent height above it.
 */
export const HUMAN_AGENT = { radius: 0.25, height: 1.7, climb: 0.2, slopeDeg: 30 } as const;

/** Recast cell size and height in meters (voxels are cs x ch x cs). cs 1/16 m makes the agent radius exactly 4 cells. */
export const NAV_CELL = { cs: 0.0625, ch: 0.05 } as const;

/** Where the player (or a guard) may be away from the mesh and still be snapped onto it by `closestPoint`. */
const SNAP_EXTENTS = { x: 1.5, y: 2, z: 1.5 };
/** Pathfinding start and end snap: tight, so a point inside furniture does not path from across the room. */
const PATH_EXTENTS = { x: 0.6, y: 1.0, z: 0.6 };

export interface Tris {
  positions: number[];
  indices: number[];
}

export interface NavBox {
  min: Vec3Tuple;
  max: Vec3Tuple;
}

export interface NavInput {
  /** Walkable surface triangles (world space). */
  floors: Tris;
  /** Solid volumes. */
  obstacles: NavBox[];
}

export interface NavInfo {
  polygons: number;
  triangles: number;
  vertices: number;
  obstacles: number;
  floorTriangles: number;
  buildMs: number;
  /** P7-093: built in the nav worker: the main thread's import ms (the build's own ms are `buildMs`, in the worker). */
  importMs?: number;
  /** Bounds of the walkable surface: [min, max]. */
  bounds: [Vec3Tuple, Vec3Tuple];
}

// ---- Input -------------------------------------------------------------------------------------------------------

/** A closed solid volume over a box with no face pointing up: top and bottom both face down, so nothing on it is walkable (see the header comment). */
export function boxVolume(box: NavBox, out: Tris): void {
  const [x0, y0, z0] = box.min;
  const [x1, y1, z1] = box.max;
  const base = out.positions.length / 3;
  out.positions.push(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1);
  // Normal of (v1 - v0) x (v2 - v0) must point down for the faces that must not be walkable: with +x then +z edges from
  // a corner, the cross product is -y, so (0, 1, 2) and (0, 2, 3) face down.
  const tri = (a: number, b: number, c: number): void => void out.indices.push(base + a, base + b, base + c);
  tri(0, 1, 2); tri(0, 2, 3); // bottom, down
  tri(4, 5, 6); tri(4, 6, 7); // top: same corner order as the bottom, so it faces down too (a test checks every normal)
  // Four sides (vertical, never walkable whatever the winding).
  tri(0, 4, 5); tri(0, 5, 1);
  tri(1, 5, 6); tri(1, 6, 2);
  tri(2, 6, 7); tri(2, 7, 3);
  tri(3, 7, 4); tri(3, 4, 0);
}

/** Adds the volume of a box plus, for boxes taller than a human's low clearance, an inner slab so the floor under a tall box is never open. */
export function addObstacle(box: NavBox, out: Tris): void {
  boxVolume(box, out);
  const h = box.max[1] - box.min[1];
  // A slab 0.3 m over the base, facing down: the floor under it has 0.3 m clearance (less than a human).
  if (h > 0.6) boxVolume({ min: [box.min[0], box.min[1] + 0.3, box.min[2]], max: [box.max[0], box.min[1] + 0.3 + 0.001, box.max[2]] }, out);
}

/** World space triangles of a mesh (indexed or not). */
export function meshTriangles(mesh: THREE.Mesh, out: Tris): void {
  const g = mesh.geometry;
  const pos = g.getAttribute('position');
  if (!pos) return;
  mesh.updateWorldMatrix(true, false);
  const v = new THREE.Vector3();
  const base = out.positions.length / 3;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    out.positions.push(v.x, v.y, v.z);
  }
  const idx = g.getIndex();
  if (idx) for (let i = 0; i < idx.count; i++) out.indices.push(base + idx.getX(i));
  else for (let i = 0; i < pos.count; i++) out.indices.push(base + i);
}

/** World AABB of a collider description (rotation of boxes by yaw or quaternion is folded into the bounds). */
export function colliderBounds(d: ColliderDesc): NavBox | null {
  switch (d.shape) {
    case 'box': {
      const [hx, hy, hz] = d.half;
      const q = d.rot ? new THREE.Quaternion(d.rot[0], d.rot[1], d.rot[2], d.rot[3]) : new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw ?? 0);
      const box = new THREE.Box3();
      const p = new THREE.Vector3();
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) box.expandByPoint(p.set(sx * hx, sy * hy, sz * hz).applyQuaternion(q).add(new THREE.Vector3(...d.pos)));
      return { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
    }
    case 'cylinder': {
      if (d.rot) return null; // a lying cylinder (pipe): not a floor obstacle for the human mesh
      return { min: [d.pos[0] - d.radius, d.pos[1] - d.halfHeight, d.pos[2] - d.radius], max: [d.pos[0] + d.radius, d.pos[1] + d.halfHeight, d.pos[2] + d.radius] };
    }
    case 'convex': {
      const box = new THREE.Box3();
      for (let i = 0; i + 2 < d.points.length; i += 3) box.expandByPoint(new THREE.Vector3(d.points[i], d.points[i + 1], d.points[i + 2]));
      return box.isEmpty() ? null : { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
    }
    case 'trimesh':
      return null;
  }
}

export interface RegionNavSources {
  navSources?: readonly THREE.Mesh[];
  colliders: readonly ColliderDesc[];
  groundY: number;
}

/** Builds the nav input of a region, or null when it has no floor source (such regions have no human navmesh). */
export function navInputFromRegion(region: RegionNavSources): NavInput | null {
  const sources = region.navSources ?? [];
  if (sources.length === 0) return null;
  const floors: Tris = { positions: [], indices: [] };
  const obstacles: NavBox[] = [];
  const box = new THREE.Box3();
  for (const m of sources) {
    if (m.userData['nav'] === 'obstacle') {
      m.updateWorldMatrix(true, false);
      box.setFromObject(m);
      if (!box.isEmpty()) obstacles.push({ min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] });
    } else meshTriangles(m, floors);
  }
  if (floors.indices.length === 0) return null;
  for (const d of region.colliders) {
    if (d.sensor || (d.group !== undefined && d.group !== 'world')) continue;
    const b = colliderBounds(d);
    if (!b) continue;
    if (b.max[1] - region.groundY > HUMAN_AGENT.climb) obstacles.push(b);
  }
  return { floors, obstacles };
}

/** Cheap content hash of a nav input (counts and a coordinate sum), to tell whether a cached navmesh still matches the geometry. */
export function navSignature(input: NavInput): string {
  let sum = 0;
  for (const v of input.floors.positions) sum += v;
  for (const o of input.obstacles) for (let k = 0; k < 3; k++) sum += (o.min[k] as number) * 3 + (o.max[k] as number) * 5;
  return `${input.floors.indices.length}:${input.obstacles.length}:${sum.toFixed(4)}`;
}

// ---- The navmesh ---------------------------------------------------------------------------------------------------

export class HumanNav {
  /** Navmeshes alive (not yet disposed); the region leak check asserts it returns to its baseline. */
  static live = 0;
  private freed = false;

  constructor(
    private readonly mesh: NavMesh,
    private readonly query: NavMeshQuery,
    readonly info: NavInfo,
  ) {
    HumanNav.live++;
  }

  /** Straight path from `a` to `b` along the mesh (corner points), or null when either end cannot be put on the mesh or they are not connected. */
  findPath(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple[] | null {
    if (this.freed) return null;
    const r = this.query.computePath({ x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] }, { halfExtents: PATH_EXTENTS });
    if (!r.success || r.path.length === 0) return null;
    return r.path.map((p) => [p.x, p.y, p.z] as Vec3Tuple);
  }

  /** The nearest walkable point to `p` (within 1.5 m sideways), or null. Never inside a solid volume. */
  closestPoint(p: Vec3Tuple, extents: { x: number; y: number; z: number } = SNAP_EXTENTS): Vec3Tuple | null {
    if (this.freed) return null;
    const r = this.query.findClosestPoint({ x: p[0], y: p[1], z: p[2] }, { halfExtents: extents });
    return r.success ? [r.point.x, r.point.y, r.point.z] : null;
  }

  /**
   * A walkable point within `radius` of `p` (patrol targets, search spots). Seeded with `rng` (default: a fixed seed per call
   * from the arguments) so a replay picks the same spots. Null when nothing walkable is that close.
   */
  randomPointNear(p: Vec3Tuple, radius: number, rng: () => number = createRng(Math.floor((p[0] * 7.3 + p[2] * 3.1 + radius) * 1000) >>> 0)): Vec3Tuple | null {
    if (this.freed || radius <= 0) return null;
    for (let i = 0; i < 16; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * radius;
      const x = p[0] + Math.cos(a) * d;
      const z = p[2] + Math.sin(a) * d;
      // Snap straight up and down only (a thin box), so the candidate is really where it was asked for.
      const r = this.query.findClosestPoint({ x, y: p[1], z }, { halfExtents: { x: 0.04, y: 2, z: 0.04 } });
      if (r.success && Math.hypot(r.point.x - p[0], r.point.z - p[2]) <= radius) return [r.point.x, r.point.y, r.point.z];
    }
    return null;
  }

  /** The recast polygon mesh as a THREE object for the debug draw (teal, translucent, 2 cm over the floor). Dispose with `disposeHelper`. */
  createHelper(): THREE.Object3D {
    const { NavMeshHelper } = recast().three;
    const material = new THREE.MeshBasicMaterial({ color: 0x2ee6d6, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
    const helper = new NavMeshHelper(this.mesh, { navMeshMaterial: material });
    helper.name = 'navmesh_debug';
    helper.position.y = 0.02;
    helper.renderOrder = 10;
    return helper;
  }

  disposeHelper(helper: THREE.Object3D): void {
    const h = helper as THREE.Object3D & { navMeshGeometry?: THREE.BufferGeometry; navMeshMaterial?: THREE.Material };
    h.removeFromParent();
    h.navMeshGeometry?.dispose();
    h.navMeshMaterial?.dispose();
  }

  dispose(): void {
    if (this.freed) return;
    this.freed = true;
    HumanNav.live--;
    this.query.destroy();
    this.mesh.destroy();
  }

  get disposed(): boolean {
    return this.freed;
  }
}

/** Recast settings for the human agent (voxel units derived from meters). */
export function humanNavConfig(): Record<string, number> {
  const { cs, ch } = NAV_CELL;
  return {
    cs,
    ch,
    walkableSlopeAngle: HUMAN_AGENT.slopeDeg,
    walkableHeight: Math.ceil(HUMAN_AGENT.height / ch),
    walkableClimb: Math.floor(HUMAN_AGENT.climb / ch),
    walkableRadius: Math.ceil(HUMAN_AGENT.radius / cs),
    maxEdgeLen: Math.round(3 / cs),
    maxSimplificationError: 1.3,
    minRegionArea: 8,
    mergeRegionArea: 40,
    maxVertsPerPoly: 6,
    // Detail sampling is in voxels too (recast multiplies by cs and ch; a distance under 0.9 is switched off): 6 cells and 1 cell.
    detailSampleDist: 6,
    detailSampleMaxError: 1,
  };
}

/** The triangles recast is given for `input`: the floors plus every obstacle's closed volume. */
export function navTris(input: NavInput): Tris {
  const tris: Tris = { positions: [...input.floors.positions], indices: [...input.floors.indices] };
  for (const o of input.obstacles) addObstacle(o, tris);
  return tris;
}

/**
 * P7-093: the recast part of a navmesh build (the long part: 3 to 13 ms in the kitchen, 4x that on a loaded machine), on
 * plain arrays, for the page or the nav worker (`navWorker.ts`): the detour mesh as bytes (`exportNavMesh`) and its info,
 * or null when recast made nothing walkable. Needs `await initNav()`.
 */
export function navBuildJob(positions: ArrayLike<number>, indices: ArrayLike<number>, obstacles: number, floorTriangles: number): { data: Uint8Array; info: NavInfo } | null {
  const { core, generators } = recast();
  const t0 = performance.now();
  const r = generators.generateSoloNavMesh(positions, indices, humanNavConfig());
  if (!r.success) return null;
  const mesh = r.navMesh;
  try {
    let polygons = 0;
    for (let i = 0; i < mesh.getMaxTiles(); i++) polygons += mesh.getTile(i).header()?.polyCount() ?? 0;
    if (polygons === 0) return null;
    const [pos, idx] = core.getNavMeshPositionsAndIndices(mesh);
    const min: Vec3Tuple = [Infinity, Infinity, Infinity];
    const max: Vec3Tuple = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k] as number, pos[i + k] as number);
      max[k] = Math.max(max[k] as number, pos[i + k] as number);
    }
    const data = core.exportNavMesh(mesh);
    const info: NavInfo = { polygons, triangles: idx.length / 3, vertices: pos.length / 3, obstacles, floorTriangles, buildMs: Number((performance.now() - t0).toFixed(1)), bounds: [min, max] };
    return { data, info };
  } finally {
    mesh.destroy();
  }
}

/** P7-093: a navmesh from `navBuildJob`'s bytes (a fraction of a ms: no recast build on this thread). Needs `await initNav()`. */
export function navFromData(data: Uint8Array, info: NavInfo): HumanNav {
  const { core } = recast();
  const { navMesh } = core.importNavMesh(data);
  return new HumanNav(navMesh, new core.NavMeshQuery(navMesh), info);
}

/** Builds the human navmesh for `input`, or null if recast produced nothing (an empty or all blocked floor). Needs `await initNav()`. */
export function buildHumanNav(input: NavInput): HumanNav | null {
  const t0 = performance.now();
  const tris = navTris(input);
  const job = navBuildJob(tris.positions, tris.indices, input.obstacles.length, input.floors.indices.length / 3);
  if (!job) return null;
  return navFromData(job.data, { ...job.info, buildMs: Number((performance.now() - t0).toFixed(1)) });
}
