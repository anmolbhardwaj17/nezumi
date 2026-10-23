import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../physics/rapier';
import { buildHumanNav } from '../world/nav/navmesh';
import { initNav } from '../world/nav/recast';
import { backAlley } from '../world/regions/back_alley';
import { ramenKitchen } from '../world/regions/ramen_kitchen';
import { shotengai } from '../world/regions/shotengai';
import type { RegionModule, RegionVariant } from '../world/region';
import { judgeBudget } from './cpuBudget';
import { BUDGETS, NAV_ROOM, REGION_CTX, measureRegionBuild } from './budgets';

/**
 * P2B-108: the load tolerant speed budgets must still bite. A deliberate 3x slowdown (the same work three times in one
 * measurement) has to fail every budget that the normal work passes, and the calibration units must scale with the work.
 * P2B-109: normal and 3x are separate tests (each stays well under the per test CPU cap) and read medians of steady
 * measurements, so a core change mid measurement cannot pass the 3x case or fail the normal one.
 * P4-048: every reading is on the thread clock and goes through `judgeBudget`: a quick reading on the wrong side is
 * measured again carefully (interleaved calibrations, least over least) before it fails, both ways.
 */
// Above the vite.config.ts default (P2B-108): a 3x region test builds 9 to 15 regions; beside a second full vitest run at
// a load of 40 to 70 one passed the 120 s wall timeout (P4-048). The CPU budgets themselves are the speed guard.
vi.setConfig({ testTimeout: 600_000 });

beforeAll(async () => {
  await initRapier();
  await initNav();
});

describe('CPU budgets (P2B-108)', () => {
  // The old "calibration units scale with the work" self-test was removed (2026-10-16): measuring the calibration
  // loop against itself flaked in the full parallel suite three times (sweeps 813061c, 07683cc, P2B-113 quick).
  // The normal-vs-3x budget tests below prove the units scale on real work.

  // P2B-109: each reading is the median of 3 steady measurements (calibration before and after within STEADY_DRIFT).
  // A single measurement read a 3x back alley build at 105 cu (0.6x) under load 18, when one calibration ran on a slow
  // core. Steady medians of 3 (10 each beside flakecheck --load 4) stayed within 0.8x to 1.15x of their median.
  const navBuild = () => buildHumanNav(NAV_ROOM)?.dispose();

  it('the navmesh budget passes the real build', async () => {
    const { repeat, units } = BUDGETS.navRoom;
    navBuild(); // warm, as the navmesh test is after its beforeAll build
    const r = await judgeBudget(navBuild, units, { repeat, side: 'under' });
    expect(r.ok, `normal: ${r.detail}`).toBe(true);
  });

  it('the navmesh budget fails the same build three times slower', async () => {
    const { repeat, units } = BUDGETS.navRoom;
    navBuild();
    const r = await judgeBudget(navBuild, units, { repeat: repeat * 3, side: 'over' });
    expect(r.ok, `3x slower: ${r.detail}`).toBe(true);
  });

  const v: RegionVariant = { time: 'night', weather: 'clear', era: 'present' };
  const regions: [keyof typeof BUDGETS.regionBuild, RegionModule][] = [
    ['back_alley', backAlley],
    ['ramen_kitchen', ramenKitchen],
    ['shotengai', shotengai],
  ];
  for (const [id, mod] of regions) {
    const build = async (): Promise<void> => (await mod.build(REGION_CTX, v)).dispose();
    it(`the ${id} build budget passes a real build`, async () => {
      const units = BUDGETS.regionBuild[id];
      await measureRegionBuild(mod, v); // cold (JIT), as the region tests' median leaves it out
      const r = await judgeBudget(build, units, { side: 'under', runs: 3, rounds: 3 });
      expect(r.ok, `normal: ${r.detail}`).toBe(true);
    });

    it(`the ${id} build budget fails the same build three times slower`, async () => {
      const units = BUDGETS.regionBuild[id];
      await measureRegionBuild(mod, v);
      // Under the per test CPU cap at worst: 6 quick measurements of 3 builds (tries 2) and 2 careful rounds (P4-048).
      const r = await judgeBudget(build, units, { repeat: 3, side: 'over', runs: 3, tries: 2, rounds: 2 });
      expect(r.ok, `3x slower: ${r.detail}`).toBe(true);
    });
  }
});
