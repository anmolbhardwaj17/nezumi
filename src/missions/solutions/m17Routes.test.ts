import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { gadoshita } from '../../world/regions/gadoshita/index';
import { COUNTER, GADOSHITA_ANCHORS, SEAT_P1 } from '../../world/regions/gadoshita/layout';
import { shotengai } from '../../world/regions/shotengai/index';
import { SHOTENGAI_ANCHORS, VENDING, VENDING_FRONT } from '../../world/regions/shotengai/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { crateStair, intoVendingPocket, pillarUp, wireToCounter } from './m17Routes';

vi.setConfig({ testTimeout: 300_000 }); // above the vite.config.ts default (P2B-108)
let tracks: BuiltRegion;
let arcade: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  tracks = await gadoshita.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
  arcade = await shotengai.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
});

describe('M17 walks on a loaded page, headless (P3-033)', () => {
  it('gadoshita route A from the fight checkpoint: the crate stair, the lantern wire, the noren rod, onto the counter', async () => {
    let seed = 1700;
    const from = GADOSHITA_ANCHORS['m17_fight'];
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute([...crateStair(), ...wireToCounter()], { region: tracks, anchors: GADOSHITA_ANCHORS, start: from?.pos ?? [9.9, 0, 2.5], yaw: -Math.PI / 2, seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('balance');
      expect(Math.abs(c.end[1] - COUNTER.top), where).toBeLessThan(0.05);
      const ic = GADOSHITA_ANCHORS['izakaya_counter']?.pos ?? [0, 0, 0];
      expect(Math.hypot(c.end[0] - ic[0], c.end[2] - ic[2]), where).toBeLessThan(0.3);
    }
  });

  it("gadoshita route B's conduit: up track pillar P1 onto its seat", async () => {
    const c = await driveRoute(pillarUp(), { region: tracks, anchors: GADOSHITA_ANCHORS, start: GADOSHITA_ANCHORS['west_arch']?.pos ?? [0.45, 0, 3], yaw: Math.PI / 2, seed: 1750, scale: 4, maxFrameMs: 40 });
    const where = `${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))}`;
    expect(c.r.ok, where).toBe(true);
    expect(Math.abs(c.end[1] - SEAT_P1.top), where).toBeLessThan(0.05);
  });

  it('the arcade: through the east vending machine\'s slot into its pocket, along it out of the slot\'s line', async () => {
    const c = await driveRoute(intoVendingPocket(3, 0.28), { region: arcade, anchors: SHOTENGAI_ANCHORS, start: SHOTENGAI_ANCHORS['vending_row']?.pos ?? [6.13, 0, 2.55], yaw: 0, seed: 1760, scale: 4, maxFrameMs: 40 });
    const where = `${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))}`;
    expect(c.r.ok, where).toBe(true);
    expect(c.tr.modes, where).toContain('squeeze');
    expect(c.end[2], where).toBeGreaterThan(VENDING_FRONT + 0.2);
    expect(c.end[0], where).toBeGreaterThan((VENDING.xs[3] ?? 0) + 0.2);
  });
});
