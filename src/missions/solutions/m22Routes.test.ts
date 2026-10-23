import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { rooftops } from '../../world/regions/rooftops/index';
import { MACHINE, ROOFTOPS_ANCHORS, TANK } from '../../world/regions/rooftops/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { BALL_FRONT, BASKET_FRONT, basketToNest, cableEast, cableWest, CAP_FRONT, capToNest, ladderToLaundry, laundryToBasket, NEST, nestToCable, nestToCap, roofCToCoping, toBall } from './m22Routes';

vi.setConfig({ testTimeout: 400_000 }); // above the vite.config.ts default (P2B-108)
let roofs: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  roofs = await rooftops.build({ quality: QUALITY_PRESETS.medium }, { time: 'day', weather: 'clear', era: 'present' });
});

const flat = (p: Vec3Tuple, q: readonly number[]): number => Math.hypot(p[0] - (q[0] ?? 0), p[2] - (q[1] ?? 0));
const anchor = (n: string): { pos: Vec3Tuple; yaw: number } => {
  const a = ROOFTOPS_ANCHORS[n];
  if (!a) throw new Error(`no anchor ${n}`);
  return a;
};
const where = (c: Awaited<ReturnType<typeof driveRoute>>, seed: number, scale: number, frame: number): string =>
  `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.slice(-14).join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;

describe('M22 routes on the rooftops, headless (P4-027)', () => {
  it('route A with the ring: ladder_top round the hut to the laundry roof, the basket, the crate stair, the line and the pipe to the nest', async () => {
    let seed = 2200;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const s = anchor('ladder_top');
      const c = await driveRoute([...ladderToLaundry(), ...laundryToBasket()], { region: roofs, anchors: ROOFTOPS_ANCHORS, start: s.pos, yaw: s.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(flat(c.end, BASKET_FRONT), w).toBeLessThan(0.06);
      const ring = anchor('laundry_ring').pos;
      // The ring on the laundry is in the pickup reach (0.18 m across, 0.2 m up) of the feet at the basket's front.
      expect(Math.hypot(ring[0] - c.end[0], ring[2] - c.end[2]), w).toBeLessThan(0.18);
      expect(Math.abs(ring[1] - c.end[1]), w).toBeLessThan(0.2);
      const r = await driveRoute(basketToNest(), { region: roofs, anchors: ROOFTOPS_ANCHORS, start: c.end, yaw: 0, seed: ++seed, scale, maxFrameMs: frame });
      const w2 = where(r, seed, scale, frame);
      expect(r.r.ok, w2).toBe(true);
      expect(r.tr.modes, w2).toContain('balance');
      expect(flat(r.end, NEST), w2).toBeLessThan(0.1);
      expect(Math.abs(r.end[1] - MACHINE.top), w2).toBeLessThan(0.05);
      // No fall: the line and the pipe are walked, the only drops are off the pump box (0.35 m) and the crates.
      expect(Math.max(0, ...r.tr.landings.map((l) => l.height)), w2).toBeLessThan(0.6);
    }
  });

  it('the bottle cap: from the nest onto the tank lid to the cap and back', async () => {
    let seed = 2250;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const n = anchor('karasu_nest');
      const c = await driveRoute(nestToCap(), { region: roofs, anchors: ROOFTOPS_ANCHORS, start: n.pos, yaw: n.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(flat(c.end, CAP_FRONT), w).toBeLessThan(0.05);
      expect(Math.abs(c.end[1] - TANK.top), w).toBeLessThan(0.05);
      const cap = anchor('tank_cap').pos;
      expect(Math.hypot(cap[0] - c.end[0], cap[2] - c.end[2]), w).toBeLessThan(0.18);
      const b = await driveRoute(capToNest(), { region: roofs, anchors: ROOFTOPS_ANCHORS, start: c.end, yaw: Math.PI, seed: ++seed, scale, maxFrameMs: frame });
      expect(b.r.ok, where(b, seed, scale, frame)).toBe(true);
      expect(flat(b.end, NEST), where(b, seed, scale, frame)).toBeLessThan(0.1);
    }
  });

  it('the pachinko ball: over the cable bridge to roof C, the box gutter, up the junction box onto the coping and back over to the nest', async () => {
    let seed = 2300;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const n = anchor('karasu_nest');
      const c = await driveRoute([...nestToCable(), ...cableEast(), ...toBall()], { region: roofs, anchors: ROOFTOPS_ANCHORS, start: n.pos, yaw: n.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(c.tr.modes, w).toContain('balance');
      expect(flat(c.end, BALL_FRONT), w).toBeLessThan(0.05);
      const ball = anchor('gutter_ball').pos;
      expect(Math.hypot(ball[0] - c.end[0], ball[2] - c.end[2]), w).toBeLessThan(0.18);
      const b = await driveRoute([...roofCToCoping(), ...cableWest()], { region: roofs, anchors: ROOFTOPS_ANCHORS, start: c.end, yaw: -Math.PI / 2, seed: ++seed, scale, maxFrameMs: frame });
      const w2 = where(b, seed, scale, frame);
      expect(b.r.ok, w2).toBe(true);
      expect(b.tr.modes, w2).toContain('balance');
      expect(flat(b.end, NEST), w2).toBeLessThan(0.1);
      expect(Math.abs(b.end[1] - MACHINE.top), w2).toBeLessThan(0.05);
    }
  });
});
