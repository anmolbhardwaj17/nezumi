import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { QUALITY_PRESETS } from '../../render/quality';
import { DOBU } from '../../actors/dobu/tuning';
import { DOBU_RULES } from '../../actors/dobu/rival';
import { gridApproach } from '../../actors/dobu/rivals';
import type { RoutePoint } from '../../actors/dobu/chase';
import { RatGrid } from '../../world/nav/ratGrid';
import { judgeBudget } from '../../testing/cpuBudget';
import type { BuiltRegion } from '../../world/region';
import { pachinko } from '../../world/regions/pachinko/index';
import { backAlley } from '../../world/regions/back_alley/index';
import { ALLEY_ROUTE, ambushSpawns, HALL_ROUTE, inBack, JOIN, joinIndex, RESTART_AT, THIEF_ENTRIES, thiefAfterGrab, thiefRestart, thiefToCapsule } from './data';

/**
 * P3-035: M20's rival rats on the real colliders: the thief's authored runs (the parlour's hall loop, the alley to the drain)
 * walk only cells a Dobu-kai body has room on, the three grunts of the ambush step out on such cells wherever Haru comes into
 * the back, and the grab's way from Haru's side to the route is a grid path.
 */
const grids: Record<string, { built: BuiltRegion; physics: PhysicsWorld; grid: RatGrid }> = {};

const gridFor = (built: BuiltRegion, physics: PhysicsWorld): RatGrid => {
  const b = built.ratNav as NonNullable<BuiltRegion['ratNav']>;
  return RatGrid.fromPhysics(physics, { min: b.min, max: b.max, cell: DOBU.nav.cell }, { floorY: 0, top: DOBU.nav.top, radius: DOBU.body.radius * 0.9, lift: 0.04, gaps: built.squeezeGaps ?? [], lines: built.balanceLines ?? [], stepRoom: DOBU.move.hopUp, bodyHeight: DOBU.body.height * 1.2 });
};

/**
 * CPU budgets of one rival grid build, in calibration units (cu, src/testing/cpuBudget.ts), not wall ms (P5-063: the old
 * `ms < 4000` wall check failed once in a full npm test under load). Measured 2026-10-31 at a load of 14 to 20: pachinko
 * 11.7 to 16.2 cu (about 200 ms CPU), 10 builds 160; back alley 4.6 to 6.5 cu, 10 builds 47. Each budget is about 3x the
 * most a normal build read and about 3x under a 10x slower build, so a 10x slowdown fails and load does not.
 */
const GRID_BUDGET_CU = { pachinko: 48, back_alley: 18 } as const;

beforeAll(async () => {
  await initRapier();
  const q = { quality: QUALITY_PRESETS.medium };
  for (const [id, build] of [
    ['pachinko', () => pachinko.build(q, { time: 'night', weather: 'clear', era: 'present' })],
    ['back_alley', () => backAlley.build(q, { time: 'night', weather: 'heavy_rain', era: 'present' })],
  ] as const) {
    const built = await build();
    const physics = new PhysicsWorld();
    physics.addStatics(built.colliders);
    physics.step();
    grids[id] = { built, physics, grid: gridFor(built, physics) };
  }
});

afterAll(() => {
  for (const g of Object.values(grids)) g.physics.dispose();
});

const g = (id: string): RatGrid => (grids[id] as { grid: RatGrid }).grid;
const clearRun = (grid: RatGrid, pts: readonly RoutePoint[]): string[] => {
  const bad: string[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = (pts[i - 1] as RoutePoint).at;
    const b = (pts[i] as RoutePoint).at;
    if (!grid.lineClear(a, b, DOBU.move.step)) bad.push(`${a.join(',')} > ${b.join(',')}`);
  }
  return bad;
};

describe('M20 rival rats on the real colliders (P3-035)', () => {
  it('both regions have a nav grid over the places M20 uses, built fast enough for a spawn', async () => {
    // (Built once per region on the first spawn.) Judged in CPU calibration units, so a busy machine does not fail it.
    for (const id of ['pachinko', 'back_alley'] as const) {
      const w = grids[id];
      expect(w?.built.ratNav, id).toBeDefined();
      if (!w) continue;
      const r = await judgeBudget(() => gridFor(w.built, w.physics), GRID_BUDGET_CU[id], { side: 'under' });
      expect(r.ok, `${id} rival grid build: ${r.detail}`).toBe(true);
    }
  });

  it("the thief's hall loop walks only cells with room, from the corridor round the rows and out the back exit", () => {
    expect(clearRun(g('pachinko'), HALL_ROUTE)).toEqual([]);
    expect(clearRun(g('pachinko'), thiefRestart().run?.points ?? [])).toEqual([]);
    expect(g('pachinko').walkable(RESTART_AT[0], RESTART_AT[2], 0)).toBe(true);
  });

  it("the thief's alley run walks only cells with room, down the flooded alley to the culvert", () => {
    // The last point is in the culvert's mouth (he dives): every leg before it is on the grid.
    expect(clearRun(g('back_alley'), ALLEY_ROUTE.slice(0, -1))).toEqual([]);
  });

  it("the thief's entries are cells with room", () => {
    for (const e of THIEF_ENTRIES) expect(g('pachinko').walkable(e[0], e[2], 0), e.join(',')).toBe(true);
  });

  it('the ambush steps out on cells with room wherever he comes into the back', () => {
    const spots: Vec3Tuple[] = [];
    for (let z = 4.5; z <= 11.4; z += 0.3) for (const x of [14.5, 14.9, 15.3]) spots.push([x, 0, z]);
    // The staff room floor (from the duct: the desk's lee, by the door, the safe's side).
    spots.push([18.4, 0, 8.3], [16.3, 0, 9.0], [17.0, 0, 11.0], [19.0, 0, 10.6]);
    const bad: string[] = [];
    for (const f of spots) {
      if (!g('pachinko').walkable(f[0], f[2], 0, 0.1) || !inBack(f)) continue;
      for (const s of ambushSpawns(f)) if (!g('pachinko').walkable(s.at[0], s.at[2], 0)) bad.push(`${s.id} at ${s.at.join(',')} for ${f.join(',')}`);
    }
    expect(bad).toEqual([]);
  });

  it("the grab's way: from beside Haru in the corridor, the staff room or the hall by the door, a grid path onto the route", () => {
    const spots: Array<[Vec3Tuple, number]> = [
      [[14.9, 0, 8.0], Math.PI],
      [[14.9, 0, 5.6], -Math.PI / 2],
      [[18.4, 0, 8.3], 0],
      [[16.5, 0, 9.85], -Math.PI / 2],
      [[13.0, 0, 5.8], -Math.PI / 2],
      [[9.0, 0, 6.0], -Math.PI / 2],
    ];
    for (const [f, yaw] of spots) {
      const spec = thiefAfterGrab(f, yaw);
      const run = spec.run;
      expect(run?.from).toBeDefined();
      const join = (run?.points[0] as RoutePoint).at;
      const way = gridApproach(g('pachinko'), run?.from as Vec3Tuple, join);
      expect(way.length, f.join(',')).toBeGreaterThan(0);
      expect(clearRun(g('pachinko'), [...way, ...(run?.points ?? [])]), f.join(',')).toEqual([]);
    }
    // The capsule dropped at the ambush: from an entry to it, then on to the route.
    for (const [f] of spots) {
      const spec = thiefToCapsule(f, [f[0] + 0.3, 0, f[2]]);
      const run = spec.run;
      const stops: Vec3Tuple[] = [run?.from as Vec3Tuple, ...(run?.via ?? []), (run?.points[0] as RoutePoint).at];
      const way: RoutePoint[] = [];
      for (let k = 0; k < stops.length - 1; k++) way.push(...gridApproach(g('pachinko'), stops[k] as Vec3Tuple, stops[k + 1] as Vec3Tuple));
      expect(way.length, f.join(',')).toBeGreaterThan(1);
      expect(clearRun(g('pachinko'), [...way, ...(run?.points ?? [])]), `to the capsule at ${f.join(',')}`).toEqual([]);
    }
    expect(joinIndex([14.9, 0, 8.0])).toBe(JOIN.corridor);
    expect(joinIndex([14.9, 0, 5.6])).toBe(JOIN.door);
    expect(joinIndex([13.0, 0, 5.8])).toBe(JOIN.hall);
    expect(joinIndex([9.0, 0, 6.0])).toBe(JOIN.aisle);
    // A path exists from the staff room to the corridor (the door) for the grunts and the thief.
    expect(g('pachinko').findPath([18.4, 0, 8.3], [14.9, 0, 5.5], DOBU_RULES).found).toBe(true);
  });
});
