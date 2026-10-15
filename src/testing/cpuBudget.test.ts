import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../physics/rapier';
import { buildHumanNav } from '../world/nav/navmesh';
import { initNav } from '../world/nav/recast';
import { backAlley } from '../world/regions/back_alley';
import type { RegionVariant } from '../world/region';
import { calibrate, measureCpu, median, withinBudget } from './cpuBudget';
import { BUDGETS, NAV_ROOM, measureRegionBuild } from './budgets';

/**
 * P2B-108: the load tolerant speed budgets must still bite. A deliberate 3x slowdown (the same work three times in one
 * measurement) has to fail every budget that the normal work passes, and the calibration units must scale with the work.
 */
beforeAll(async () => {
  await initRapier();
  await initNav();
});

describe('CPU budgets (P2B-108)', () => {
  it('calibration units scale with the work: three loops cost about three times one', async () => {
    calibrate(); // warm the JIT
    const one = await measureCpu(() => calibrate(), { repeat: 4 });
    const three = await measureCpu(() => calibrate(), { repeat: 12 });
    expect(one.units).toBeGreaterThan(2.5);
    expect(one.units).toBeLessThan(6.5);
    const ratio = three.units / one.units;
    expect(ratio, `${three.units.toFixed(2)} cu / ${one.units.toFixed(2)} cu`).toBeGreaterThan(2.2);
    // Upper bound is loose: when load falls during the run, the calibration loop gets faster and the
    // ratio overshoots (4.5 seen once at a falling load of 33 to 7). The guard that matters is the lower bound.
    expect(ratio).toBeLessThan(5.5);
  });

  it('the navmesh budget passes the real build and fails it three times slower', async () => {
    const { repeat, units } = BUDGETS.navRoom;
    buildHumanNav(NAV_ROOM)?.dispose(); // warm, as the navmesh test is after its beforeAll build
    const normal = await measureCpu(() => buildHumanNav(NAV_ROOM)?.dispose(), { repeat });
    const slow = await measureCpu(() => buildHumanNav(NAV_ROOM)?.dispose(), { repeat: repeat * 3 });
    expect(withinBudget(normal, units), `normal ${normal.units.toFixed(2)} cu of ${units}`).toBe(true);
    expect(withinBudget(slow, units), `3x slower ${slow.units.toFixed(2)} cu of ${units}`).toBe(false);
  });

  it('the region build budget passes a real back alley build and fails it three times slower', async () => {
    const v: RegionVariant = { time: 'night', weather: 'clear', era: 'present' };
    const units = BUDGETS.regionBuild.back_alley;
    await measureRegionBuild(backAlley, v); // cold (JIT), as the region tests' median leaves it out
    const normal = median([(await measureRegionBuild(backAlley, v)).units, (await measureRegionBuild(backAlley, v)).units]);
    const slow = (await measureRegionBuild(backAlley, v, 3)).units;
    expect(normal, `normal ${normal.toFixed(0)} cu`).toBeLessThanOrEqual(units);
    expect(slow, `3x slower ${slow.toFixed(0)} cu`).toBeGreaterThan(units);
  });
});
