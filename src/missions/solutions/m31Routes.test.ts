import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { stormDrains } from '../../world/regions/storm_drains/index';
import { LEDGE, STORM_DRAINS_ANCHORS, WALL_OPENINGS } from '../../world/regions/storm_drains/layout';
import { GATE, REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import type { BuiltRegion } from '../../world/region';
import type { Vec3Tuple } from '../../core/events';
import type { Step } from '../../debug/autopilot/types';
import { goto } from '../../debug/autopilot/steps';
import { driveRoute } from './headless';
import { intoJunkGate, outOfJunkGate, RING } from './m31Routes';

/**
 * P5-064 probe: the junk gate's chamber mouth (the ring ledge's east end, M31 step 20). The mouth stands 2.5 cm from the
 * ring ledge's open west end and 6 cm from its water edge; the verifier's knock out was a bot goto that stopped on the mouth,
 * slid off the ledge's end and fell into the chamber's water (feet at the bed, y -0.40). Headless with the real Pilot and the
 * region's colliders, on loaded page frame timings (each control tick up to 12 fixed steps, src/core/loop.ts), both ways:
 * every run must squeeze through and never come down into the water.
 */
vi.setConfig({ testTimeout: 400_000 });
let drains: BuiltRegion;
const ANCHORS = { ...STORM_DRAINS_ANCHORS, ...REACH_ANCHORS };
/** Time scale x frames up to N ms: 4 x 250 ms is a 12 step tick every control tick (the cap), the heaviest load. */
const TIMINGS = [[4, 40], [4, 100], [4, 150], [4, 250], [2, 60]] as const;
const RUNS_PER_TIMING = 5;
/** Feet under this y anywhere on the chamber side of the junk wall: in the water (the ledge and landing tops are 0.14). */
const WATER_WATCH = { x0: -2.5, x1: 2.5, z0: -2.12, z1: 2.5, y: 0.08 };
/** The ring ledge's west end (the outflow mouth's east side), as an angle round the chamber (x = r sin a, z = r cos a). */
const LEDGE_END_A = WALL_OPENINGS[1].a - WALL_OPENINGS[1].half - 0.02;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  drains = await stormDrains.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});

type Run = { line: string; ok: boolean; dipped: boolean; squeezed: boolean; endMargin: number; edgeMargin: number };

/** Drives `steps` from `start`; records the closest the standing rat came to the ledge's open end (along the ring) and its water edge. */
async function drive(steps: Step[], start: Vec3Tuple, yaw: number, seed: number, scale: number, frame: number): Promise<Run> {
  let endMargin = Infinity;
  let edgeMargin = Infinity;
  let squeezed = false;
  const c = await driveRoute(steps, {
    region: drains, anchors: ANCHORS, start, yaw, seed, scale, maxFrameMs: frame, watch: WATER_WATCH,
    probe: (pl) => {
      const s = pl.snapshot();
      if (s.mode === 'squeeze') squeezed = true;
      const [x, , z] = s.pos;
      if (s.mode !== 'ground' || z < -2.13 || Math.abs(s.pos[1] - LEDGE.top) > 0.02) return;
      const r = Math.hypot(x, z);
      const a = Math.atan2(x, z);
      if (r > 2.0 && r < 2.5 && a > 2.3) {
        endMargin = Math.min(endMargin, (LEDGE_END_A - a) * r);
        edgeMargin = Math.min(edgeMargin, r - (2.4 - LEDGE.w));
      }
    },
  });
  const f = (n: number): string => (Number.isFinite(n) ? n.toFixed(3) : '-');
  const line = `x${scale}/${frame}ms seed ${seed}: ok ${c.r.ok} ${c.r.reason ?? ''} squeezed ${squeezed} dipped ${c.tr.dipped?.map((n) => n.toFixed(2)) ?? 'no'} end ${c.end.map((n) => n.toFixed(2))} ledge end margin ${f(endMargin)} water edge margin ${f(edgeMargin)} path ${c.tr.path.slice(-4).join(' ')}`;
  return { line, ok: c.r.ok, dipped: c.tr.dipped !== null, squeezed, endMargin, edgeMargin };
}

/** The mouth's own distance along the ring to the ledge's open end (the crawl stands the rat up exactly there). */
const MOUTH_END = (LEDGE_END_A - Math.atan2(GATE.xa, GATE.a)) * Math.hypot(GATE.xa, GATE.a);
/**
 * Standing, the feet never go past the mouth toward the ledge's open end (5 mm slack), and stay 3 cm (the capsule's radius)
 * inside its water edge.
 */
function expectMargins(runs: Run[], log: string): void {
  expect(Math.min(...runs.map((r) => r.endMargin)), log).toBeGreaterThan(MOUTH_END - 0.005);
  expect(Math.min(...runs.map((r) => r.edgeMargin)), log).toBeGreaterThan(0.03);
}

describe('P5-064 the junk gate east end (M31) under load, headless', () => {
  it('round the ring ledge into the gate: 25 runs, every one squeezes through, none in the water', async () => {
    const runs: Run[] = [];
    let seed = 6400;
    for (const [scale, frame] of TIMINGS) {
      for (let k = 0; k < RUNS_PER_TIMING; k++) {
        // Start 3 to 5 ring points back, walking along the ring (yaw faces the next point).
        const i = RING.length - 3 - (k % 3);
        const a = 0.62 + 0.16 * i;
        const p = RING[i] as [number, number];
        const steps = [...RING.slice(i + 1).map((q) => goto(q, { tol: 0.12, timeout: 10 })), ...intoJunkGate()];
        runs.push(await drive(steps, [p[0], LEDGE.top, p[1]], Math.PI / 2 - a, ++seed, scale, frame));
      }
    }
    const log = runs.map((r) => r.line).join('\n');
    expect(runs.length).toBeGreaterThanOrEqual(20);
    expect(runs.filter((r) => r.dipped).length, log).toBe(0);
    expect(runs.filter((r) => !r.ok || !r.squeezed).length, log).toBe(0);
    expectMargins(runs, log);
  });

  it('back through the gate onto the ring ledge: 25 runs, every one stands on the ledge, none in the water', async () => {
    const runs: Run[] = [];
    let seed = 6500;
    for (const [scale, frame] of TIMINGS) {
      for (let k = 0; k < RUNS_PER_TIMING; k++) {
        // From the tunnel floor (quayToGrate's last point before the gate), facing south at the junk wall's back.
        const steps = [...outOfJunkGate(), goto(RING[RING.length - 2] as [number, number], { tol: 0.12, timeout: 10 })];
        runs.push(await drive(steps, [0.58 + 0.02 * (k % 3), LEDGE.top, -3.2], 0.1 * (k % 3) - 0.1, ++seed, scale, frame));
      }
    }
    const log = runs.map((r) => r.line).join('\n');
    expect(runs.filter((r) => r.dipped).length, log).toBe(0);
    expect(runs.filter((r) => !r.ok || !r.squeezed).length, log).toBe(0);
    expectMargins(runs, log);
  });

  it('the gate mouth sits within 5 cm of the ring ledge open end (why no route may stop on it)', () => {
    expect(MOUTH_END).toBeGreaterThan(0);
    expect(MOUTH_END).toBeLessThan(0.05);
  });
});
