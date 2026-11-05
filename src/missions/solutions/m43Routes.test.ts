import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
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
vi.setConfig({ testTimeout: 300_000 });
let region: BuiltRegion;
const TIMINGS = [[4, 40], [4, 150], [4, 250], [2, 60]] as const;
const RUNS = 6;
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
});
