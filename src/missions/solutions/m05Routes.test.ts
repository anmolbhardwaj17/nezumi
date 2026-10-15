import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { backAlley } from '../../world/regions/back_alley/index';
import { AC4, ALLEY_CAT, BA, BACK_ALLEY_ANCHORS, VENT_SILL, WEST_LANDING } from '../../world/regions/back_alley/layout';
import { shotengai } from '../../world/regions/shotengai/index';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { routeADrop, routeALine, routeAUp } from './m04Routes';
import { ALLEY_MOUTH, cratesPastCat, MEET, routeBToAlley, routeOverFlood } from './m05Routes';

vi.setConfig({ testTimeout: 300_000 }); // above the vite.config.ts default (P2B-108)
let arcade: BuiltRegion;
let alley: BuiltRegion;

/** The M05 cat's body (`cat.ts` COLLIDER: a 0.15 m cylinder, 0.2 m tall) as a static collider on the crates. */
const CAT_BODY = { shape: 'cylinder' as const, pos: [ALLEY_CAT.at[0], ALLEY_CAT.at[1] + 0.1, ALLEY_CAT.at[2]] as [number, number, number], halfHeight: 0.1, radius: 0.15, group: 'ai' as const };

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  arcade = await shotengai.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'heavy_rain', era: 'present' });
  const built = await backAlley.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'heavy_rain', era: 'present' });
  alley = { ...built, colliders: [...built.colliders, CAT_BODY] };
});

describe('M05 walks on a loaded page, headless (P2-025)', () => {
  it("the arcade: route A over the sweeper's lane (the lantern line), then route B along the south fronts (the cans bin, the bike rail) to the alley mouth", async () => {
    let seed = 700;
    const noren = SHOTENGAI_ANCHORS['ramen_noren'];
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute([...routeAUp(), ...routeALine(), ...routeADrop(), ...routeBToAlley()], { region: arcade, anchors: SHOTENGAI_ANCHORS, start: noren?.pos ?? [6, 0, -3.72], yaw: 0, seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('climb');
      expect(c.tr.modes, where).toContain('balance');
      expect(c.tr.modes.some((m) => m === 'hang' || m === 'mantle'), where).toBe(true);
      expect(Math.hypot(c.end[0] - ALLEY_MOUTH[0], c.end[2] - ALLEY_MOUTH[1]), where).toBeLessThan(0.15);
    }
  });

  it('the back alley: AC1, AC2, the laundry line over the flood to AC4, never down on the floor; then the crates past the cat to the vent', async () => {
    let seed = 800;
    const start = BACK_ALLEY_ANCHORS['arcade_back'];
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute([...routeOverFlood(), ...cratesPastCat()], {
        region: alley,
        anchors: BACK_ALLEY_ANCHORS,
        start: start?.pos ?? [0.62, 0.2, 0.05],
        yaw: Math.PI / 2,
        seed: ++seed,
        scale,
        maxFrameMs: frame,
        // The flooded floor: the route never comes down into the water.
        watch: { x0: WEST_LANDING.x1 + 0.05, x1: BA.curbX, z0: BA.zN, z1: BA.zS, y: 0.1 },
      });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.dipped, where).toBeNull();
      expect(c.tr.modes, where).toContain('climb');
      expect(c.tr.modes, where).toContain('balance');
      expect(c.tr.maxY, where).toBeGreaterThan(AC4.y1 - 0.02);
      expect(Math.abs(c.end[1] - VENT_SILL.top), where).toBeLessThan(0.03);
      expect(Math.hypot(c.end[0] - MEET[0], c.end[2] - MEET[1]), where).toBeLessThan(0.1);
    }
  });
});
