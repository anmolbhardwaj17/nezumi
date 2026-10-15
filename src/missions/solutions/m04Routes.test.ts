import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { den } from '../../world/regions/den/index';
import { BRIDGE, DEN_ANCHORS } from '../../world/regions/den/layout';
import { shotengai } from '../../world/regions/shotengai/index';
import { AWNING_TOP, SHOTENGAI_ANCHORS, TOBACCO_FRONT } from '../../world/regions/shotengai/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { CARD_LAND, denToPipe, routeADrop, routeALine, routeAUp } from './m04Routes';

vi.setConfig({ testTimeout: 240_000 }); // above the vite.config.ts default (P2B-108)
let denBuilt: BuiltRegion;
let arcade: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  denBuilt = await den.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
  arcade = await shotengai.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
});

describe('M04 walks on a loaded page, headless (P2-021)', () => {
  it('the den: from the hatch west between the pups, onto the wet pipe and along it to the middle room', async () => {
    let seed = 500;
    const hatch = DEN_ANCHORS['hatch'];
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute(denToPipe(), { region: denBuilt, anchors: DEN_ANCHORS, start: hatch?.pos ?? [4.6, 0, -0.3], yaw: Math.PI / 2, seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('balance');
      expect(c.end[0], where).toBeLessThan(BRIDGE.x0);
    }
  });

  it("the arcade's route A: the drainpipe, the ramen awning, the lantern line, the tobacconist's awning and the drop onto the cardboard", async () => {
    let seed = 600;
    const noren = SHOTENGAI_ANCHORS['ramen_noren'];
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute([...routeAUp(), ...routeALine(), ...routeADrop()], { region: arcade, anchors: SHOTENGAI_ANCHORS, start: noren?.pos ?? [6, 0, -3.72], yaw: 0, seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('climb');
      expect(c.tr.modes, where).toContain('balance');
      expect(c.tr.maxY, where).toBeGreaterThan(AWNING_TOP - 0.02);
      expect(c.end[1], where).toBeLessThan(0.05);
      expect(Math.hypot(c.end[0] - CARD_LAND[0], c.end[2] - CARD_LAND[1]), where).toBeLessThan(0.2);
      expect(c.end[2], where).toBeLessThan(TOBACCO_FRONT);
    }
  });
});
