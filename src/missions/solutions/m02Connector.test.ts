import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { QUALITY_PRESETS } from '../../render/quality';
import { connDenKitchen } from '../../world/regions/connectors/denKitchen';
import { CONNECTOR_ANCHORS, FOOTING, LINE } from '../../world/regions/connectors/denKitchenLayout';
import { goto, waitUntil } from '../../debug/autopilot/steps';
import type { Step } from '../../debug/autopilot/types';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { footingUp } from './M02.solution';

/**
 * P5-039: the hop onto the den connector's brick footing (M02's first trip up, and down from a kitchen checkpoint) holds on
 * any frame timing. Before P5-039 the bot pressed jump 0.2 m short of the face with the stick set once: at time scale 4 with
 * 100 to 160 ms frames about 1 hop in 4 came down short of the face or not facing it (no grab), and the 3 tries ran out.
 */
let conn: BuiltRegion;
beforeAll(async () => {
  await initRapier();
  conn = await connDenKitchen.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
});

const TIMINGS: ReadonlyArray<readonly [number, number]> = [...LOADED_TIMINGS, [4, 160], [4, 250]];
const slab = CONNECTOR_ANCHORS.a_slab_east!.pos;

async function hops(name: string, steps: Step[], start: Vec3Tuple, yaw: number, seed0: number): Promise<void> {
  for (let seed = seed0; seed < seed0 + 20; seed++) {
    const [scale, frame] = TIMINGS[seed % TIMINGS.length]!;
    const c = await driveRoute([...steps, waitUntil('up', (w) => (w.pos()?.[1] ?? 0) > 0.5, { timeout: 0.1 })], { region: conn, anchors: CONNECTOR_ANCHORS, start, yaw, seed, scale, maxFrameMs: frame });
    const w = `${name} seed ${seed} scale ${scale} frames to ${frame} ms: ${c.r.reason ?? ''} ${c.tr.path.join(' ')}`;
    expect(c.r.ok, w).toBe(true);
    // First try every time: a retry is a fallback, not the plan.
    expect(c.r.steps?.filter((s) => s.includes('failed')) ?? [], w).toEqual([]);
    expect(c.tr.modes, w).toContain('hang');
    expect(c.end[0], w).toBeGreaterThan(FOOTING.x0);
    expect(c.end[0], w).toBeLessThan(FOOTING.x1);
    expect(c.end[1], w).toBeCloseTo(FOOTING.top, 2);
  }
}

describe('M02 connector: the footing hop (P5-039)', () => {
  it('up: from the squeeze into the cavity, onto the footing from its west face, first try on any frame timing', async () => {
    await hops('up', [goto('a_slab_east', { tol: 0.06, timeout: 20 }), ...footingUp(-1, LINE.z)], [slab[0] - 0.05, 0, slab[2]], Math.PI / 2, 500);
  });
  it('down: from the trough under the shelf, onto the footing from its east face, first try on any frame timing', async () => {
    await hops('down', footingUp(1, LINE.z - 0.3), [3.1, 0, 2.7], -Math.PI / 2, 600);
  });
});
