import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { ramenKitchen } from '../../world/regions/ramen_kitchen/index';
import { BACK_SHELF, COUNTER_H, FRIDGE, KITCHEN_ANCHORS, RACK } from '../../world/regions/ramen_kitchen/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { rackUp, stoveBack, stoveEast, stoveUp } from './kitchenRoutes';
import { goto } from '../../debug/autopilot/steps';

vi.setConfig({ testTimeout: 180_000 }); // above the vite.config.ts default (P2B-108)
let built: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await ramenKitchen.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
});

const anchor = (n: string): Vec3Tuple => KITCHEN_ANCHORS[n]?.pos ?? [0, 0, 0];

describe('ramen kitchen routes on a loaded page, headless (P2-067)', () => {
  it('route 1: up the cord, the low board, a hop onto the steel back shelf, east, down to the fridge slot', async () => {
    let seed = 100;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute([...stoveUp(), ...stoveEast()], { region: built, anchors: KITCHEN_ANCHORS, start: [-1.15, 0, -1.0], yaw: Math.PI, seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.maxY, where).toBeGreaterThan(BACK_SHELF.top - 0.01);
      expect(c.tr.modes, where).toContain('climb');
      expect(c.end[1], where).toBeLessThan(0.05);
      expect(Math.hypot(c.end[0] - anchor('under_fridge')[0], c.end[2] - anchor('under_fridge')[2]), where).toBeLessThan(0.3);
    }
  });

  it('route 1 out and back (M02): up to the back shelf, then back down the way it came to the tile at the sink counter', async () => {
    let seed = 300;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute([...stoveUp(), ...stoveBack()], { region: built, anchors: KITCHEN_ANCHORS, start: [-1.15, 0, -1.0], yaw: Math.PI, seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.maxY, where).toBeGreaterThan(BACK_SHELF.top - 0.01);
      expect(c.end[1], where).toBeLessThan(0.05);
      expect(Math.hypot(c.end[0] - anchor('shade_a')[0], c.end[2] - anchor('shade_a')[2]), where).toBeLessThan(0.35);
    }
  });

  it('route 2: up the rack post, along the top board, the conduit onto the fridge top, down onto counter B', async () => {
    let seed = 200;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute(rackUp(), { region: built, anchors: KITCHEN_ANCHORS, start: [2.0, 0, 1.05], yaw: Math.PI, seed: ++seed, scale, maxFrameMs: frame });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('climb');
      expect(c.tr.modes, where).toContain('balance');
      expect(c.tr.maxY, where).toBeGreaterThan(FRIDGE.height - 0.01);
      expect(c.tr.maxY, where).toBeGreaterThan(RACK.top);
      expect(Math.abs(c.end[1] - COUNTER_H), where).toBeLessThan(0.03);
    }
  });

  it("M02's run to the fridge along the east lane never takes the rack post (route 2's pole), whatever the frame timing", async () => {
    // The M02 bot's beat 4 legs (M02.solution.ts): south corridor, the east lane at x 1.95, the fridge slot.
    const legs = [goto([1.0, 1.15], { tol: 0.12 }), goto([1.95, 1.0], { tol: 0.12 }), goto([1.95, -0.6], { tol: 0.12 }), goto('under_fridge', { tol: 0.12 })];
    let seed = 400;
    for (let k = 0; k < 2; k++) {
      for (const [scale, frame] of LOADED_TIMINGS) {
        const c = await driveRoute(legs, { region: built, anchors: KITCHEN_ANCHORS, start: [0, 0, 1.15], yaw: Math.PI / 2, seed: ++seed, scale, maxFrameMs: frame });
        const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))}`;
        expect(c.r.ok, where).toBe(true);
        expect(c.tr.modes, where).not.toContain('climb');
        expect(c.tr.maxY, where).toBeLessThan(0.05);
      }
    }
  });
});
