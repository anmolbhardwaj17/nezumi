import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { boxFromBounds } from '../../physics/colliders';
import { goto, wait } from '../../debug/autopilot/steps';
import { den } from '../../world/regions/den/index';
import { DEN_ANCHORS, HUB_PLANK } from '../../world/regions/den/layout';
import { ramenKitchen } from '../../world/regions/ramen_kitchen/index';
import { BACK_SHELF, COUNTER_H, KITCHEN, KITCHEN_ANCHORS, SHELF } from '../../world/regions/ramen_kitchen/layout';
import type { BuiltRegion } from '../../world/region';
import { candleCollider, m10Colliders, STOOL_TOP } from '../m10/props';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { backShelfCheese, CUP_SIDE, matToPipe, saltDown, saltUp, stoolDown, stoolUp, stoveToMat, STOOL_WAIT } from './m10Routes';

vi.setConfig({ testTimeout: 240_000 }); // above the vite.config.ts default (P2B-108)

/**
 * P2-034: M10's routes on a loaded page's frame timing, headless (the real player and Pilot in the regions' colliders plus
 * the mission's: the stools, the sake set, the radio, the candle, the salt dish; in the den the hub's crate lid).
 */
let kitchen: BuiltRegion;
let denB: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  const q = { quality: QUALITY_PRESETS.medium };
  const k = await ramenKitchen.build(q, { time: 'night', weather: 'clear', era: 'present' });
  kitchen = { ...k, colliders: [...k.colliders, ...m10Colliders('m10_set'), ...candleCollider('m10_candle')] };
  const d = await den.build(q, { time: 'night', weather: 'clear', era: 'present' });
  denB = { ...d, colliders: [...d.colliders, boxFromBounds([HUB_PLANK.x0, 0, HUB_PLANK.z0], [HUB_PLANK.x1, HUB_PLANK.top, HUB_PLANK.z1], { tag: 'hub_plank', surface: 'wood' })] };
});

const where = (seed: number, scale: number, frame: number, c: Awaited<ReturnType<typeof driveRoute>>): string =>
  `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
/** The spice shelf's low board's front face (z): the board is SHELF.depth deep off the north wall. */
const SHELF_FACE_Z = KITCHEN.z0 + SHELF.depth;
const anchor = (a: Record<string, { pos: Vec3Tuple }>, n: string): Vec3Tuple => a[n]?.pos ?? [0, 0, 0];

describe('M10 routes on a loaded page, headless (P2-034)', () => {
  it('kitchen route 1 for the salt: up the cord, the low board, the back shelf cheese, back down to the tile', async () => {
    let seed = 1000;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await driveRoute([...saltUp(), ...backShelfCheese(), ...saltDown()], { region: kitchen, anchors: KITCHEN_ANCHORS, start: [-1.3, 0, -0.75], yaw: Math.PI, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(seed, scale, frame, c);
      expect(c.r.ok, w).toBe(true);
      expect(c.tr.modes, w).toContain('climb');
      expect(c.tr.maxY, w).toBeGreaterThan(BACK_SHELF.top - 0.01);
      expect(c.tr.maxY, w).toBeGreaterThan(SHELF.lowTop);
      expect(c.end[1], w).toBeLessThan(0.05);
    }
  });

  it('P2-176: the jump onto the low board lands well onto it (never perched on its front corner) on any frame timing', async () => {
    // Before P2-176 about 1 run in 8 landed with the centre over the corner (z -1.84, the board's face at -1.86) and, with
    // the stick let go, slid back down onto counter A: the lip catch had held it at the high board's rim, or at the low
    // board's face without giving the run back. Here the rat must stand on the board, 4 cm or more in from its face.
    const front = SHELF_FACE_Z;
    for (let seed = 1300; seed < 1324; seed++) {
      const [scale, frame] = [...LOADED_TIMINGS, [4, 160] as const][seed % 4]!;
      const c = await driveRoute([...saltUp(), wait(1.5)], { region: kitchen, anchors: KITCHEN_ANCHORS, start: [-1.3, 0, -0.75], yaw: Math.PI, seed, scale, maxFrameMs: frame });
      const w = where(seed, scale, frame, c);
      expect(c.r.ok, w).toBe(true);
      expect(c.end[1], w).toBeCloseTo(SHELF.lowTop, 1);
      expect(c.end[2], w).toBeLessThan(front - 0.04);
      const landing = c.tr.landings.find((l) => Math.abs(l.at[1] - SHELF.lowTop) < 0.03);
      if (landing) expect(landing.at[2], w).toBeLessThan(front - 0.04);
    }
  });

  it('the empty stool: a jump and a grab onto its cushion, a jump onto the counter, the cup, back onto the cushion and off it', async () => {
    let seed = 1100;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const steps = [goto(STOOL_WAIT, { tol: 0.08, timeout: 20 }), ...stoolUp(), goto(CUP_SIDE, { tol: 0.04, timeout: 6 }), ...stoolDown(), goto(STOOL_WAIT, { tol: 0.1, timeout: 10 })];
      const c = await driveRoute(steps, { region: kitchen, anchors: KITCHEN_ANCHORS, start: [0.1, 0, -0.5], yaw: Math.PI / 2, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(seed, scale, frame, c);
      expect(c.r.ok, w).toBe(true);
      expect(c.tr.maxY, w).toBeGreaterThan(COUNTER_H - 0.01);
      // Down onto the cushion and off it: never the 0.9 m fall to the tile beside the counter.
      expect(c.tr.landings.filter((l) => l.at[1] < 0.05).every((l) => l.height < 0.6), w).toBe(true);
      expect(c.tr.landings.some((l) => Math.abs(l.at[1] - STOOL_TOP) < 0.03), w).toBe(true);
      expect(c.end[1], w).toBeLessThan(0.05);
    }
  });

  it('den: from Tetsu\'s mat across the crate lid to the kitchen pipe, and from Miso\'s stove back to the mat', async () => {
    let seed = 1200;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const a = await driveRoute(matToPipe(), { region: denB, anchors: DEN_ANCHORS, start: anchor(DEN_ANCHORS, 'tetsu_mat'), yaw: Math.PI / 2, seed: ++seed, scale, maxFrameMs: frame });
      const wa = where(seed, scale, frame, a);
      expect(a.r.ok, wa).toBe(true);
      expect(Math.hypot(a.end[0] - anchor(DEN_ANCHORS, 'a_pipe_foot')[0], a.end[2] - anchor(DEN_ANCHORS, 'a_pipe_foot')[2]), wa).toBeLessThan(0.15);
      const b = await driveRoute(stoveToMat(), { region: denB, anchors: DEN_ANCHORS, start: [-0.23, 0, -1.36], yaw: 0, seed: ++seed, scale, maxFrameMs: frame });
      const wb = where(seed, scale, frame, b);
      expect(b.r.ok, wb).toBe(true);
      // In the mat objective's reach (0.6 m round the anchor), on the spot in front of Tetsu.
      expect(Math.hypot(b.end[0] - anchor(DEN_ANCHORS, 'tetsu_mat')[0], b.end[2] - anchor(DEN_ANCHORS, 'tetsu_mat')[2]), wb).toBeLessThan(0.6);
    }
  });
});
