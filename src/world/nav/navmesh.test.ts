import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TEST_ROOM, TEST_ROOM_FURNITURE, testRoom } from '../regions/test_room';
import { boxFromBounds } from '../../physics/colliders';
import type { Vec3Tuple } from '../../core/events';
import { HumanNav, HUMAN_AGENT, addObstacle, buildHumanNav, colliderBounds, humanNavConfig, navBuildJob, navFromData, navInputFromRegion, navTris, type NavInput, type Tris } from './navmesh';
import { buildHumanNavAhead } from './navAhead';
import { initNav } from './recast';
import { judgeBudget } from '../../testing/cpuBudget';
import { BUDGETS, NAV_ROOM } from '../../testing/budgets';

beforeAll(async () => {
  await initNav();
});

describe('nav input', () => {
  it('a solid volume has no face that points up', () => {
    const t: Tris = { positions: [], indices: [] };
    addObstacle({ min: [0, 0, 0], max: [1, 1.8, 1] }, t);
    const p = t.positions;
    for (let i = 0; i < t.indices.length; i += 3) {
      const [a, b, c] = [t.indices[i], t.indices[i + 1], t.indices[i + 2]].map((k) => new THREE.Vector3(p[(k as number) * 3], p[(k as number) * 3 + 1], p[(k as number) * 3 + 2]));
      const n = new THREE.Vector3().subVectors(b as THREE.Vector3, a as THREE.Vector3).cross(new THREE.Vector3().subVectors(c as THREE.Vector3, a as THREE.Vector3)).normalize();
      expect(n.y).toBeLessThan(0.5);
    }
  });

  it('colliders above the climb height are obstacles, low steps are not', () => {
    const low = boxFromBounds([0, 0, 0], [1, 0.1, 1], { tag: 'step' });
    const high = boxFromBounds([0, 0, 0], [1, 0.5, 1], { tag: 'crate' });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2));
    const input = navInputFromRegion({ navSources: [floor], colliders: [low, high], groundY: 0 });
    expect(input?.obstacles).toHaveLength(1);
    expect(colliderBounds(high)?.max[1]).toBeCloseTo(0.5);
    expect(navInputFromRegion({ navSources: [], colliders: [high], groundY: 0 })).toBeNull();
  });

  it('config is in voxels for a 0.25 m radius, 1.7 m height, 0.2 m climb, 30 degree slope', () => {
    const c = humanNavConfig();
    expect(c['walkableRadius']! * c['cs']!).toBeCloseTo(HUMAN_AGENT.radius, 5);
    expect(c['walkableHeight']! * c['ch']!).toBeGreaterThanOrEqual(HUMAN_AGENT.height);
    expect(c['walkableClimb']! * c['ch']!).toBeCloseTo(HUMAN_AGENT.climb, 5);
    expect(c['walkableSlopeAngle']).toBe(30);
  });
});

describe('navmesh on a flat room with one table and a tall fridge', () => {
  const input: NavInput = NAV_ROOM;
  let nav: HumanNav;
  beforeAll(() => {
    const n = buildHumanNav(input);
    if (!n) throw new Error('no navmesh');
    nav = n;
  });

  it('builds polygons quickly (in CPU time against a calibration loop, so a busy machine does not fail it: P2B-108)', async () => {
    expect(nav.info.polygons).toBeGreaterThan(4);
    // P2B-109: the median of 3 steady measurements (a core change mid measurement can move one reading 1.5x); P4-048: on
    // the thread clock, and a reading over budget is measured again carefully before it fails.
    const { repeat, units } = BUDGETS.navRoom;
    const r = await judgeBudget(() => buildHumanNav(input)?.dispose(), units, { repeat, side: 'under' });
    expect(r.ok, `${repeat} navmesh builds: ${r.detail}`).toBe(true);
  });

  it('routes around the table without a segment through its footprint (grown by the agent radius)', () => {
    const path = nav.findPath([1, 0, 3], [7, 0, 3]);
    expect(path).not.toBeNull();
    const p = path as Vec3Tuple[];
    expect(p.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i + 1 < p.length; i++) expect(segmentHitsRect(p[i] as Vec3Tuple, p[i + 1] as Vec3Tuple, 3, 2, 5, 4)).toBe(false);
    // and it is not absurdly long: the detour is under 40 percent over the straight line
    expect(pathLength(p)).toBeLessThan(6 * 1.4);
    expect(pathLength(p)).toBeGreaterThan(6);
  });

  it('keeps a body radius from the table and never walks under it', () => {
    const p = nav.closestPoint([4, 0, 3]) as Vec3Tuple;
    expect(p).not.toBeNull();
    expect(distToRect(p, 3, 2, 5, 4)).toBeGreaterThanOrEqual(HUMAN_AGENT.radius - 0.07);
  });

  it('closestPoint never returns a point inside the fridge, even from its middle', () => {
    for (const q of [[7, 0, 0.7], [7, 1.0, 0.7], [6.6, 0, 0.3], [7.4, 0.5, 1.1], [7, 1.85, 0.7]] as Vec3Tuple[]) {
      const p = nav.closestPoint(q);
      expect(p).not.toBeNull();
      expect(insideRect(p as Vec3Tuple, 6.5, 0.2, 7.5, 1.2), JSON.stringify(q)).toBe(false);
    }
  });

  it('a path to a point inside the fridge or off the map fails or ends outside', () => {
    expect(nav.findPath([1, 0, 3], [30, 0, 30])).toBeNull();
    const p = nav.findPath([1, 0, 3], [7, 0, 0.7]);
    if (p) expect(insideRect(p[p.length - 1] as Vec3Tuple, 6.5, 0.2, 7.5, 1.2)).toBe(false);
  });

  it('randomPointNear is on the mesh, within the radius, and seeded', () => {
    const a = nav.randomPointNear([1, 0, 1], 1.5);
    expect(a).not.toBeNull();
    expect(Math.hypot((a as Vec3Tuple)[0] - 1, (a as Vec3Tuple)[2] - 1)).toBeLessThanOrEqual(1.5);
    expect(nav.randomPointNear([1, 0, 1], 1.5)).toEqual(a);
    expect(nav.randomPointNear([30, 0, 30], 0.5)).toBeNull();
  });

  it('disposing frees it and later queries answer null', () => {
    const n = buildHumanNav(input) as HumanNav;
    n.dispose();
    expect(n.disposed).toBe(true);
    expect(n.findPath([1, 0, 3], [2, 0, 3])).toBeNull();
    n.dispose();
  });
});

describe('test_room', () => {
  it('routes from one side of the table to the other and keeps out of the fridge', async () => {
    const built = await testRoom.build({ quality: { level: 'low' } as never }, { time: 'night', weather: 'clear', era: 'present' });
    try {
      expect(built.navSources?.length).toBeGreaterThan(5);
      const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
      expect(input).not.toBeNull();
      const nav = buildHumanNav(input as NavInput) as HumanNav;
      expect(nav.info.polygons).toBeGreaterThan(0);
      const table = TEST_ROOM_FURNITURE.find((f) => f.tag === 'table_top');
      const fridge = TEST_ROOM_FURNITURE.find((f) => f.tag === 'fridge');
      if (!table || !fridge) throw new Error('furniture missing');
      // The table sits in the back left corner. From its front side to the pocket behind its east end the straight line
      // runs through the table, so the route has to bend around the corner of the footprint.
      const from: Vec3Tuple = [-1.5, 0, -0.1];
      const to: Vec3Tuple = [-0.8, 0, -1.2];
      expect(segmentHitsRect(from, to, table.min[0], table.min[2], table.max[0], table.max[2])).toBe(true);
      const path = nav.findPath(from, to) as Vec3Tuple[] | null;
      expect(path).not.toBeNull();
      const p = path as Vec3Tuple[];
      expect(p.length).toBeGreaterThanOrEqual(3);
      expect(Math.hypot((p[p.length - 1] as Vec3Tuple)[0] - to[0], (p[p.length - 1] as Vec3Tuple)[2] - to[2])).toBeLessThan(0.1);
      for (let i = 0; i + 1 < p.length; i++) expect(segmentHitsRect(p[i] as Vec3Tuple, p[i + 1] as Vec3Tuple, table.min[0], table.min[2], table.max[0], table.max[2])).toBe(false);
      for (const q of [[1.7, 0, -1.25], [1.7, 1, -1.25], [1.55, 0, -1.5], [1.9, 0.5, -1.0]] as Vec3Tuple[]) {
        const c = nav.closestPoint(q) as Vec3Tuple;
        expect(c).not.toBeNull();
        expect(insideRect(c, fridge.min[0], fridge.min[2], fridge.max[0], fridge.max[2])).toBe(false);
      }
      // The whole mesh keeps the radius from the walls: its bounds are inside the room.
      expect(nav.info.bounds[0][0]).toBeGreaterThan(-TEST_ROOM.halfX);
      nav.dispose();
    } finally {
      built.dispose();
    }
  });
});

// ---- geometry helpers (XZ plane) ----
const pathLength = (p: Vec3Tuple[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - (p[i] as Vec3Tuple)[0], q[2] - (p[i] as Vec3Tuple)[2]), 0);
const insideRect = (p: Vec3Tuple, x0: number, z0: number, x1: number, z1: number): boolean => p[0] > x0 && p[0] < x1 && p[2] > z0 && p[2] < z1;
const distToRect = (p: Vec3Tuple, x0: number, z0: number, x1: number, z1: number): number => Math.hypot(Math.max(x0 - p[0], 0, p[0] - x1), Math.max(z0 - p[2], 0, p[2] - z1));
function segmentHitsRect(a: Vec3Tuple, b: Vec3Tuple, x0: number, z0: number, x1: number, z1: number): boolean {
  // Sample the segment finely; a hit is any sample strictly inside the rectangle.
  const n = 200;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (insideRect([a[0] + (b[0] - a[0]) * t, 0, a[2] + (b[2] - a[2]) * t], x0, z0, x1, z1)) return true;
  }
  return false;
}

describe('navmesh built off the main thread (P7-093)', () => {
  it('the worker job on typed arrays, imported, is the same mesh with the same paths as the page build', () => {
    const tris = navTris(NAV_ROOM);
    const job = navBuildJob(new Float32Array(tris.positions), new Uint32Array(tris.indices), NAV_ROOM.obstacles.length, NAV_ROOM.floors.indices.length / 3);
    expect(job).not.toBeNull();
    const a = navFromData(job!.data, job!.info);
    const b = buildHumanNav(NAV_ROOM)!;
    try {
      const { buildMs: _a, ...ia } = a.info;
      const { buildMs: _b, ...ib } = b.info;
      expect(ia).toEqual(ib);
      for (const [p, q] of [[[1, 0, 3], [7, 0, 3]], [[0.5, 0, 0.5], [7.5, 0, 5.5]]] as Array<[Vec3Tuple, Vec3Tuple]>) expect(a.findPath(p, q)).toEqual(b.findPath(p, q));
    } finally {
      a.dispose();
      b.dispose();
    }
  });

  it('without workers (vitest) the ahead build says so (undefined): the caller builds on the page', async () => {
    expect(await buildHumanNavAhead(NAV_ROOM)).toBeUndefined();
  });
});
