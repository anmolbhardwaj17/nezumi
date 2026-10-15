/**
 * Speed budgets shared by the tests that guard them and by cpuBudget.test.ts, which proves each one still fails on a
 * 3x slowdown (P2B-108). All in calibration units (cu, src/testing/cpuBudget.ts): CPU time over a reference loop, so a
 * busy machine does not move them. Each budget is about 2x the measured cost.
 */
import type { RegionModule, RegionVariant } from '../world/region';
import type { NavInput } from '../world/nav/navmesh';
import { measureCpu, median, type CpuCost } from './cpuBudget';
import { QUALITY_PRESETS } from '../render/quality';

export const BUDGETS = {
  /**
   * `navRoom.repeat` warm navmesh builds (and disposes) of NAV_ROOM (8 x 6 m, a table and a tall fridge). Measured
   * (2026-10-15, alone and beside a full test run): 20 builds 3.2 to 5.5 cu, so 40 builds about 6.5 to 11.
   */
  navRoom: { repeat: 40, units: 16 },
  /**
   * The median cost of one region build (medium quality, build plus dispose) over the variants a region test builds.
   * Measured (2026-10-15, warm, alone and beside a full test run; wall time was 2 to 4 times longer under load, these
   * moved under 10%): back alley 49 to 60 cu, kitchen 61 to 75, shotengai 59 to 77. A cold first build (JIT) is up to
   * 100, which the median leaves out. Budgets are 2x the typical cost.
   */
  regionBuild: { back_alley: 110, ramen_kitchen: 140, shotengai: 135 },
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
