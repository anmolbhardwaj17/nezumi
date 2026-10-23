/**
 * Speed budgets shared by the tests that guard them and by cpuBudget.test.ts, which proves each one still fails on a
 * 3x slowdown (P2B-108). All in calibration units (cu, src/testing/cpuBudget.ts): CPU time over a reference loop, so a
 * busy machine does not move them. Each budget sits between the most a normal run reads and the least a 3x run reads.
 */
import type { RegionModule, RegionVariant } from '../world/region';
import type { NavInput } from '../world/nav/navmesh';
import { judgeBudget, measureCpu, median, type CpuCost } from './cpuBudget';
import { QUALITY_PRESETS } from '../render/quality';

export const BUDGETS = {
  /**
   * `navRoom.repeat` warm navmesh builds (and disposes) of NAV_ROOM (8 x 6 m, a table and a tall fridge). Measured
   * (P2B-109, 2026-10-16, 10 steady runs each at a load of 5 to 11 and beside `flakecheck --load 4`): 40 builds 6.0 to
   * 9.7 cu, 120 builds 17.6 to 22.4. P4-048 (thread clock, load 18 to 40, beside a second full vitest run): 40 builds
   * 4.4 to 8.1 cu per measurement (quick medians 5.7 to 7.1), 120 builds 15.0 to 22.8 (quick medians 17.1 to 22.6). The old
   * 13 sat 1.15x under the least 3x reading; 11 sits about 1.35x from both sides.
   */
  navRoom: { repeat: 40, units: 11 },
  /**
   * The median cost of one region build (medium quality, build plus dispose) over the variants a region test builds.
   * Measured (P2B-109, 2026-10-16, night clear, warm, 10 runs each idle and beside `flakecheck --load 4`, steady
   * calibration only): back alley 51 to 62 cu (3 builds 149 to 174), kitchen 66 to 81 (197 to 220), shotengai 65 to 76
   * (159 to 208). A cold first build (JIT) is up to 100, which the median leaves out. Each budget is about 1.6x the most a
   * normal build read and about 1.35 to 1.5x under the least 3 builds read.
   */
  regionBuild: { back_alley: 100, ramen_kitchen: 130, shotengai: 120 },
} as const;

/** The navmesh test room: 8 x 6 m of floor, a 0.75 m table and a 1.8 m fridge. */
export const NAV_ROOM: NavInput = {
  floors: {
    positions: [0, 0, 0, 8, 0, 0, 8, 0, 6, 0, 0, 6],
    // (0,2,1) faces up: cross((x1-x0,0,0), (x1-x0,0,z1-z0)) points down, so reverse it.
    indices: [0, 2, 1, 0, 3, 2],
  },
  obstacles: [
    { min: [3, 0, 2], max: [5, 0.75, 4] }, // table
    { min: [6.5, 0, 0.2], max: [7.5, 1.8, 1.2] }, // fridge, 1.8 m: a hollow box would leave an island inside
  ],
};

export const REGION_CTX = { quality: QUALITY_PRESETS.medium };

/** Builds and disposes a region `repeat` times in one measurement (dispose is a small part of it). */
export async function measureRegionBuild(mod: RegionModule, v: RegionVariant, repeat = 1): Promise<CpuCost> {
  return measureCpu(async () => (await mod.build(REGION_CTX, v)).dispose(), { repeat });
}

/** Median calibration units of a list of costs, with a message listing each one. */
export function medianUnits(costs: readonly CpuCost[]): { units: number; detail: string } {
  return {
    units: median(costs.map((c) => c.units)),
    detail: costs.map((c) => `${c.units.toFixed(0)} cu (${c.cpuMs.toFixed(0)} ms cpu, ${c.wallMs.toFixed(0)} ms wall)`).join(', '),
  };
}

/**
 * The region build budget check of a region test (P4-048): the quick reading is the median over the variants the test
 * built (one measurement each); only when it is over budget is the build of the median variant measured again carefully
 * (`judgeBudget`), which then decides. A load spike or a core change during the quick builds no longer fails the test.
 */
export async function judgeRegionBuilds(
  mod: RegionModule,
  variants: readonly RegionVariant[],
  costs: readonly CpuCost[],
  budget: number,
): Promise<{ ok: boolean; units: number; detail: string }> {
  const quick = medianUnits(costs);
  const order = costs.map((c, i) => ({ u: c.units, i })).sort((a, b) => a.u - b.u);
  const v = variants[order[order.length >> 1]?.i ?? 0] ?? variants[0];
  if (!v) throw new Error('judgeRegionBuilds: no variants');
  const r = await judgeBudget(async () => (await mod.build(REGION_CTX, v)).dispose(), budget, { side: 'under', rounds: 3, quick });
  return { ...r, detail: `median build of ${costs.length} variants: ${r.detail}` };
}
