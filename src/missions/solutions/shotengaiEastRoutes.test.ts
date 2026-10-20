import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { shotengai } from '../../world/regions/shotengai/index';
import { CABINET, KOBAN, SHOTENGAI_ANCHORS, TRAY, WALKWAY } from '../../world/regions/shotengai/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { routeC, routeD, routeE } from './shotengaiEastRoutes';

vi.setConfig({ testTimeout: 300_000 }); // above the vite.config.ts default (P2B-108)
let arcade: BuiltRegion;
/** Headless runs have no door system: the pachinko's doors stand open (their collider is left out). */
let open: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  arcade = await shotengai.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
  open = { ...arcade, colliders: arcade.colliders.filter((c) => c.tag !== 'pachinko_doors') };
});

const pos = (name: string): Vec3Tuple => SHOTENGAI_ANCHORS[name]?.pos ?? [0, 0, 0];
const yaw = (name: string): number => SHOTENGAI_ANCHORS[name]?.yaw ?? 0;
const near = (a: Vec3Tuple, name: string): number => Math.hypot(a[0] - pos(name)[0], a[2] - pos(name)[2]);

describe('the arcade east routes, headless (P3-023)', () => {
  it('route C: lantern line, tobacconist awning, the cable tray (ledge grab, sprint on steel), the cabinet, east_exit', async () => {
    let seed = 900;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute(routeC(), { region: arcade, anchors: SHOTENGAI_ANCHORS, start: pos('lantern_line'), yaw: yaw('lantern_line'), seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('balance');
      expect(c.tr.modes.some((m) => m === 'hang' || m === 'mantle' || m === 'ledge'), where).toBe(true);
      expect(c.tr.maxY, where).toBeGreaterThan(TRAY.top - 0.02);
      expect(c.tr.landings.some((l) => Math.abs(l.height - (TRAY.top - CABINET.h)) < 0.15), where).toBe(true);
      expect(near(c.end, 'east_exit'), where).toBeLessThan(0.2);
    }
  });

  it('route D: out of the vestibule, the nobori pole, the canopy, the east lantern line, the koban roof, the drop to koban_corner', async () => {
    let seed = 950;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute(routeD(), { region: open, anchors: SHOTENGAI_ANCHORS, start: pos('pachinko_entrance'), yaw: yaw('pachinko_entrance'), seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('climb');
      expect(c.tr.modes, where).toContain('balance');
      expect(c.tr.maxY, where).toBeGreaterThan(KOBAN.roof - 0.02);
      expect(near(c.end, 'koban_corner'), where).toBeLessThan(0.15);
    }
  });

  it('route E: out of the vestibule, the walkway ladder (4.9 m), the landing, the steel walkway to roof_walkway', async () => {
    let seed = 980;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute(routeE(), { region: open, anchors: SHOTENGAI_ANCHORS, start: pos('pachinko_entrance'), yaw: yaw('pachinko_entrance'), seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('climb');
      expect(Math.abs(c.end[1] - WALKWAY.top), where).toBeLessThan(0.05);
      expect(near(c.end, 'roof_walkway'), where).toBeLessThan(0.15);
    }
  });
});
