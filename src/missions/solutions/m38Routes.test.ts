import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { stormDrains } from '../../world/regions/storm_drains/index';
import { LEDGE, STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { CANAL, REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import { FORT_ANCHORS } from '../../world/regions/storm_drains/fortLayout';
import type { BuiltRegion } from '../../world/region';
import type { Step } from '../../debug/autopilot/types';
import { goto } from '../../debug/autopilot/steps';
import { driveRoute } from './headless';
import { OUTFLOW, outflowToQuay } from './m38Routes';

/**
 * P5-109 probe: M38's way from the outflow pipe's mouth (on the storm drains' east ledge) to the south quay. The verifier's
 * flake (step 83 "at the grate with Ginko" timed out, mission clock 296 s) was Haru in the canal on this leg (`flow_enter
 * reach_lower` 2 s after it started, then `ginko_call`: Ginko blocked at the ledge, never with him again). The old second goto
 * ran straight from the ledge to (0.55, -5.15) on the quay, a line that cuts the canal's north east corner (x < 0.8 while
 * z < -5.4) by up to 15 cm. Headless with the real Pilot and the region's colliders, on loaded page frame timings (each control
 * tick up to 12 fixed steps): every run must reach the quay with the feet never down in the canal.
 */
vi.setConfig({ testTimeout: 400_000 });
let drains: BuiltRegion;
const ANCHORS = { ...STORM_DRAINS_ANCHORS, ...REACH_ANCHORS, ...FORT_ANCHORS };
const TIMINGS = [[4, 40], [4, 100], [4, 150], [4, 250], [2, 60]] as const;
const RUNS_PER_TIMING = 5;
/** Feet under this y over the canal's lower reach: in the water (the ledge and quay tops are 0.14). */
const CANAL_WATCH = { x0: CANAL.x0, x1: CANAL.x1, z0: -9.0, z1: CANAL.z1, y: LEDGE.top - 0.06 };

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  drains = await stormDrains.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});

/** The pre P5-109 route (the corner cut), kept as the probe's negative control. */
const OLD_ROUTE = (): Step[] => [goto([OUTFLOW[0] - 0.05, -6.2], { tol: 0.12, timeout: 10 }), goto([0.55, -5.15], { tol: 0.12, timeout: 10 })];

async function runAll(route: () => Step[], seed0: number): Promise<{ dips: number; fails: number; log: string }> {
  const lines: string[] = [];
  let dips = 0;
  let fails = 0;
  let seed = seed0;
  for (const [scale, frame] of TIMINGS) {
    for (let k = 0; k < RUNS_PER_TIMING; k++) {
      // Just out of the pipe's mouth (the verifier's run: 0.92, 0.14, -6.90), facing west to north west.
      const start: [number, number, number] = [0.92 + 0.02 * (k % 3), LEDGE.top, -6.9 + 0.03 * (k % 2)];
      const yaw = -Math.PI / 2 + 0.25 * (k % 3);
      const c = await driveRoute(route(), { region: drains, anchors: ANCHORS, start, yaw, seed: ++seed, scale, maxFrameMs: frame, watch: CANAL_WATCH });
      const onQuay = c.end[2] > CANAL.z1 && Math.abs(c.end[1] - LEDGE.top) < 0.03;
      if (c.tr.dipped) dips++;
      if (!c.r.ok || !onQuay) fails++;
      lines.push(`x${scale}/${frame}ms seed ${seed}: ok ${c.r.ok} ${c.r.reason ?? ''} dipped ${c.tr.dipped?.map((n) => n.toFixed(2)) ?? 'no'} end ${c.end.map((n) => n.toFixed(2))} path ${c.tr.path.slice(-3).join(' ')}`);
    }
  }
  return { dips, fails, log: lines.join('\n') };
}

describe('P5-109 M38 outflow mouth to the south quay under load, headless', () => {
  it('outflowToQuay: 25 runs, every one stands on the quay, none in the canal', async () => {
    const r = await runAll(outflowToQuay, 10900);
    expect(r.dips, r.log).toBe(0);
    expect(r.fails, r.log).toBe(0);
  });

  it('negative control: the old corner cut goes into the canal', async () => {
    const r = await runAll(OLD_ROUTE, 10900);
    expect(r.dips, r.log).toBeGreaterThan(20);
  });
});
