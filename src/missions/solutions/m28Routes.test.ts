import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { den } from '../../world/regions/den/index';
import { DEN_ANCHORS, SHELVES } from '../../world/regions/den/layout';
import type { BuiltRegion } from '../../world/region';
import { createBoards } from '../m28/boards';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { daisDown, overChestEast, overChestWest, pantryDown, pantryUp, shelvesBack, shelvesEast, shelvesOn, shelvesWest, westToDais } from './m28Routes';

vi.setConfig({ testTimeout: 400_000 }); // above the vite.config.ts default (P2B-108)
let built: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  const b = await den.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'storm', era: 'past' });
  // M28's flood boards are the mission's colliders (laid by its script at the start).
  built = { ...b, colliders: [...b.colliders, ...createBoards().colliders()] };
});

const where = (c: Awaited<ReturnType<typeof driveRoute>>, seed: number, scale: number, frame: number): string =>
  `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.slice(-14).join(' ')} end ${c.end.map((n) => n.toFixed(3))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
const drive = (steps: Parameters<typeof driveRoute>[0], start: Vec3Tuple, yaw: number, seed: number, scale: number, frame: number): ReturnType<typeof driveRoute> =>
  driveRoute(steps, { region: built, anchors: DEN_ANCHORS, start, yaw, seed, scale, maxFrameMs: frame });

describe('M28 routes in the flood night den, headless and dry (P4-032)', () => {
  it('the loop: up the shrine board, down, over the chest, up the pantry board, the shelf run there and back, over the chest home', async () => {
    let seed = 2800;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const s = DEN_ANCHORS['spawn_nest']!;
      const a = await drive([...westToDais(), ...daisDown(), ...overChestEast()], s.pos, s.yaw, ++seed, scale, frame);
      const wa = where(a, seed, scale, frame);
      expect(a.r.ok, wa).toBe(true);
      expect(a.tr.maxY, wa).toBeGreaterThan(0.68);
      expect(a.end[0], wa).toBeGreaterThan(0.0);
      const b = await drive([...pantryUp(), ...shelvesEast(), ...shelvesOn()], a.end, 0, ++seed, scale, frame);
      const wb = where(b, seed, scale, frame);
      expect(b.r.ok, wb).toBe(true);
      expect(Math.abs(b.end[1] - (SHELVES[2]?.top ?? 0)), wb).toBeLessThan(0.03);
      const c = await drive([...shelvesBack(), ...shelvesWest(), ...pantryDown(), ...overChestWest(), ...westToDais()], b.end, -Math.PI / 2, ++seed, scale, frame);
      const wc = where(c, seed, scale, frame);
      expect(c.r.ok, wc).toBe(true);
      expect(Math.abs(c.end[1] - 0.7), wc).toBeLessThan(0.03);
    }
  });
});
