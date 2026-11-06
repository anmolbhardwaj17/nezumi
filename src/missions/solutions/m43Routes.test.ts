import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { goto, waitUntil } from '../../debug/autopilot/steps';
import type { Step } from '../../debug/autopilot/types';
import type { BuiltRegion } from '../../world/region';
import { kujoFacility } from '../../world/regions/kujo_facility/index';
import { KUJO_ANCHORS } from '../../world/regions/kujo_facility/layout';
import { stepCrateColliders } from '../m43/props';
import { driveRoute } from './headless';
import { benchToFloor, branchToBench, ductToBranch, floorToMouth, hoseToAisle, racksToHose, throughChamber, upOntoR2a, upTheCrates, upToBars } from './m43Routes';

/**
 * P6-017: M43's route B legs headless (the real Pilot and player in the region's colliders, the mission's crate added), on
 * loaded page timings: no staff, no gas, no waits; what the bot's moves do with the frame rate.
 */
let region: BuiltRegion;
const TIMINGS = [[4, 40], [4, 150], [4, 250], [2, 60]] as const;
const RUNS = 6;
/** P6-057: the most mission seconds the bot may stand on the sample crate's top between its two hops. */
const CRATE_TOP_MAX = 3.2;
const P = (name: string): Vec3Tuple => KUJO_ANCHORS[name]?.pos as Vec3Tuple;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  const b = await kujoFacility.build({ quality: QUALITY_PRESETS.medium } as never, { time: 'night', weather: 'clear', era: 'present' });
  region = { ...b, colliders: [...b.colliders, ...stepCrateColliders()] };
});

const run = async (steps: () => Step[], start: Vec3Tuple, yaw: number, want: (e: readonly number[]) => boolean): Promise<void> => {
  const out: string[] = [];
  let seed = 40;
  for (const [scale, frame] of TIMINGS) {
    for (let k = 0; k < RUNS; k++) {
      const c = await driveRoute(steps(), { region, anchors: KUJO_ANCHORS, start, yaw, seed: ++seed, scale, maxFrameMs: frame });
      if (!c.r.ok || !want(c.end)) out.push(`x${scale}/${frame} seed ${seed}: ${c.r.reason ?? ''} end ${c.end.map((n) => n.toFixed(2))} ${c.tr.path.slice(-4).join(' ')}`);
    }
  }
  expect(out).toEqual([]);
};

describe('M43 route B, leg by leg', () => {
  it('the duct to the branch, the drops to the bench, the floor', async () => {
    await run(() => [...ductToBranch(), ...branchToBench(), ...benchToFloor()], P('vent_route'), Math.PI / 2, (e) => (e[1] ?? 1) < 0.05 && Math.abs((e[2] ?? 0) - 6.8) < 0.3);
  });
  it('the lab floor through the south chamber', async () => {
    await run(() => [...floorToMouth(), ...throughChamber()], P('lab_floor'), Math.PI / 2, (e) => (e[0] ?? 0) > 14.5);
  });
  it('the crates, R2a, the jump over the cross aisle, R2b, the hose, the crate, the bars', async () => {
    await run(() => [...upTheCrates(), ...upOntoR2a(), ...racksToHose(), ...hoseToAisle(), ...upToBars()], P('south_out'), Math.PI / 2, (e) => (e[1] ?? 0) > 0.55 && Math.hypot((e[0] ?? 0) - 24.26, (e[2] ?? 0) - 4.8) < 0.2);
  });
  // P6-057: a slow try at the table hop stands on the crate's top in cam_cages_e's sweep, past the gap the bot waited for.
  it('the hop off the sample crate leaves its top inside the gap in the sweep', async () => {
    const out: string[] = [];
    let seed = 400;
    for (const [scale, frame] of TIMINGS) {
      for (let k = 0; k < RUNS * 4; k++) {
        const marks: number[] = [];
        const mark = (): Step => waitUntil('the clock', (w) => marks.push(w.mission().elapsed) > 0, { timeout: 1 });
        const [up = [], on = [], table = [], onTable = [], ...rest] = upToBars().map((x) => [x]);
        const c = await driveRoute([goto([23.75, 4.28], { tol: 0.06, timeout: 6 }), ...up, ...on, mark(), ...table, ...onTable, mark(), ...rest.flat()], { region, anchors: KUJO_ANCHORS, start: [24.2, 0, 3.6], yaw: 0, seed: ++seed, scale, maxFrameMs: frame });
        const top = (marks[1] ?? Infinity) - (marks[0] ?? 0);
        if (!c.r.ok || top > CRATE_TOP_MAX) out.push(`x${scale}/${frame} seed ${seed}: ${top.toFixed(2)} s ${c.r.reason ?? ''}`);
      }
    }
    expect(out).toEqual([]);
  }, 120000);
});
