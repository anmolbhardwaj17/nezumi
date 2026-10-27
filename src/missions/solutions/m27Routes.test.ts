import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { rooftops } from '../../world/regions/rooftops/index';
import { N_COPING, ROOFTOPS_ALL_ANCHORS, WIN_AC } from '../../world/regions/rooftops/eastLayout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { overPlank, routeC, SILL, sillToUnit, unitToVent, upToCoping, VENT } from './m27Routes';

vi.setConfig({ testTimeout: 400_000 }); // above the vite.config.ts default (P2B-108)
let roofs: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  roofs = await rooftops.build({ quality: QUALITY_PRESETS.medium }, { time: 'dusk', weather: 'clear', era: 'present' });
});

const flat = (p: Vec3Tuple, q: readonly number[]): number => Math.hypot(p[0] - (q[0] ?? 0), p[2] - (q[1] ?? 0));
const anchor = (n: string): { pos: Vec3Tuple; yaw: number } => {
  const a = ROOFTOPS_ALL_ANCHORS[n];
  if (!a) throw new Error(`no anchor ${n}`);
  return a;
};
const where = (c: Awaited<ReturnType<typeof driveRoute>>, seed: number, scale: number, frame: number): string =>
  `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.slice(-14).join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;

describe('M27 routes on the rooftops, headless (P4-031)', () => {
  it("east route C: the antenna, the board, the coping, the canyon lines, the window unit and the double jump onto Mori's sill", async () => {
    let seed = 2700;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const s = anchor('antenna');
      const c = await driveRoute(routeC(), { region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: s.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(c.tr.modes, w).toContain('balance');
      expect(flat(c.end, SILL), w).toBeLessThan(0.25);
      expect(Math.abs(c.end[1] - 1.12), w).toBeLessThan(0.04);
    }
  });

  it('the way back: a double jump from the sill onto the window unit, down behind it to the vent', async () => {
    let seed = 2750;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const s = anchor('mori_window');
      const c = await driveRoute([...sillToUnit(), ...unitToVent()], { region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: s.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(flat(c.end, VENT), w).toBeLessThan(0.12);
      expect(Math.abs(c.end[1]), w).toBeLessThan(0.05);
      // Never down the slot: the lowest landing is the drop off the window unit's end.
      expect(Math.max(0, ...c.tr.landings.map((l) => l.height)), w).toBeLessThan(WIN_AC.top + 0.1);
    }
  });

  it('the three hops onto the north coping land first try on every seed and stop on the coping (P4-031 flake)', async () => {
    // The verifier's flake: a standing hop from 0.25 m out came down short of the breeze block, and a stick still held after
    // the coping's pull up walked the rat on toward the canyon. Each hop now starts at the face and lets go on the mantle.
    let seed = 2790;
    for (const [scale, frame] of [...LOADED_TIMINGS, [4, 150] as const]) {
      for (let k = 0; k < 3; k++) {
        const s = anchor('c_plank_w');
        const c = await driveRoute([...overPlank(), ...upToCoping()], {
          region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: s.yaw, seed: ++seed, scale, maxFrameMs: frame,
          watch: { x0: 26.5, x1: 30, z0: 13.95, z1: 15, y: 0.5 },
        });
        const w = where(c, seed, scale, frame);
        expect(c.r.ok, w).toBe(true);
        expect((c.r.steps ?? []).filter((l) => /failed|ran through/.test(l)), w).toEqual([]);
        expect(c.tr.dipped, w).toBeNull();
        expect(Math.abs(c.end[1] - N_COPING.top), w).toBeLessThan(0.04);
        // Standing on the coping's south half: well back from its canyon edge.
        expect(c.end[2], w).toBeLessThan(N_COPING.z1 - 0.08);
      }
    }
  });
});
