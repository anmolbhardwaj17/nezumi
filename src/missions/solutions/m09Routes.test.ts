import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { shotengai } from '../../world/regions/shotengai/index';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import type { BuiltRegion } from '../../world/region';
import type { Vec3Tuple } from '../../core/events';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { alongStrip, COVER, cupToGap, CUP_FRONT, GAP_OUT, gapToNoren, NOREN, stripToCup, toCover } from './m09Routes';

vi.setConfig({ testTimeout: 300_000 }); // above the vite.config.ts default (P2B-108)
let arcade: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  arcade = await shotengai.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'heavy_rain', era: 'present' });
});

const at = (name: string): { pos: Vec3Tuple; yaw: number } => {
  const a = SHOTENGAI_ANCHORS[name];
  if (!a) throw new Error(name);
  return a;
};
const gap = (p: Vec3Tuple, q: [number, number]): number => Math.hypot(p[0] - q[0], p[2] - q[1]);

/** P2-033: M09's walks on loaded page timings, headless (the real colliders of the arcade, no AI, no renderer). */
describe('M09 walks on a loaded page, headless (P2-033)', () => {
  it('the alley mouth to the cover behind the bike rack, along the strip behind the bikes, out by the cans bin to the coin return', async () => {
    let seed = 900;
    const start = at('alley_mouth');
    for (const [scale, frame] of LOADED_TIMINGS) {
      const toC = await driveRoute(toCover(), { region: arcade, anchors: SHOTENGAI_ANCHORS, start: start.pos, yaw: start.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w1 = `seed ${seed} scale ${scale}: ${toC.r.reason ?? ''} path ${toC.tr.path.join(' ')} end ${toC.end.map((n) => n.toFixed(2))}`;
      expect(toC.r.ok, w1).toBe(true);
      expect(gap(toC.end, COVER), w1).toBeLessThan(0.1);
      const cover = at('m09_cover');
      const c = await driveRoute([...alongStrip(), ...stripToCup()], { region: arcade, anchors: SHOTENGAI_ANCHORS, start: cover.pos, yaw: cover.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w2 = `seed ${seed} scale ${scale}: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, w2).toBe(true);
      expect(gap(c.end, CUP_FRONT), w2).toBeLessThan(0.08);
    }
  });

  it('the coin return across the arcade to the pawn shop shutter gap, and from there west along the north fronts to the noren', async () => {
    let seed = 950;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const cup = at('drop_tobacco_machine');
      const a = await driveRoute(cupToGap(), { region: arcade, anchors: SHOTENGAI_ANCHORS, start: cup.pos, yaw: Math.PI, seed: ++seed, scale, maxFrameMs: frame });
      const w1 = `seed ${seed} scale ${scale}: ${a.r.reason ?? ''} path ${a.tr.path.join(' ')} end ${a.end.map((n) => n.toFixed(2))}`;
      expect(a.r.ok, w1).toBe(true);
      expect(gap(a.end, GAP_OUT), w1).toBeLessThan(0.12);
      const out = at('m09_gap_out');
      const b = await driveRoute(gapToNoren(), { region: arcade, anchors: SHOTENGAI_ANCHORS, start: out.pos, yaw: out.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w2 = `seed ${seed} scale ${scale}: ${b.r.reason ?? ''} path ${b.tr.path.join(' ')} end ${b.end.map((n) => n.toFixed(2))}`;
      expect(b.r.ok, w2).toBe(true);
      expect(gap(b.end, NOREN), w2).toBeLessThan(0.15);
    }
  });
});
