import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../physics/rapier';
import { buildHumanNav } from '../world/nav/navmesh';
import { initNav } from '../world/nav/recast';
import { backAlley } from '../world/regions/back_alley';
import { ramenKitchen } from '../world/regions/ramen_kitchen';
import { shotengai } from '../world/regions/shotengai';
import type { RegionModule, RegionVariant } from '../world/region';
import { medianSteady } from './cpuBudget';
import { BUDGETS, NAV_ROOM, measureRegionBuild, steadyRegionBuild } from './budgets';

/**
 * P2B-108: the load tolerant speed budgets must still bite. A deliberate 3x slowdown (the same work three times in one
 * measurement) has to fail every budget that the normal work passes, and the calibration units must scale with the work.
 * P2B-109: normal and 3x are separate tests (each stays well under the per test CPU cap) and read medians of steady
 * measurements, so a core change mid measurement cannot pass the 3x case or fail the normal one.
 */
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
    const normal = await medianSteady(navBuild, { repeat });
    expect(normal.units, `normal ${normal.detail} of ${units}`).toBeLessThanOrEqual(units);
  });

  it('the navmesh budget fails the same build three times slower', async () => {
    const { repeat, units } = BUDGETS.navRoom;
    navBuild();
    const slow = await medianSteady(navBuild, { repeat: repeat * 3 });
    expect(slow.units, `3x slower ${slow.detail} of ${units}`).toBeGreaterThan(units);
  });

  const v: RegionVariant = { time: 'night', weather: 'clear', era: 'present' };
  const regions: [keyof typeof BUDGETS.regionBuild, RegionModule][] = [
    ['back_alley', backAlley],
    ['ramen_kitchen', ramenKitchen],
    ['shotengai', shotengai],
  ];
  for (const [id, mod] of regions) {
    it(`the ${id} build budget passes a real build`, async () => {
      const units = BUDGETS.regionBuild[id];
      await measureRegionBuild(mod, v); // cold (JIT), as the region tests' median leaves it out
      const normal = await steadyRegionBuild(mod, v);
      expect(normal.units, `normal ${normal.detail} of ${units}`).toBeLessThanOrEqual(units);
    });

    it(`the ${id} build budget fails the same build three times slower`, async () => {
      const units = BUDGETS.regionBuild[id];
      await measureRegionBuild(mod, v);
      const slow = await steadyRegionBuild(mod, v, 3);
      expect(slow.units, `3x slower ${slow.detail} of ${units}`).toBeGreaterThan(units);
    });
  }
});
