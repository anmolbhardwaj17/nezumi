import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { backAlley } from '../../world/regions/back_alley/index';
import { BACK_ALLEY_ANCHORS, CRATE_TOP, WEST_LANDING } from '../../world/regions/back_alley/layout';
import { inAlleyGate } from '../alleyGate';
import { shotengai } from '../../world/regions/shotengai/index';
import { ROOF_PARTS, SHOTENGAI_ANCHORS, WALKWAY, type RoofPartId } from '../../world/regions/shotengai/layout';
import type { BuiltRegion } from '../../world/region';
import type { World } from '../../debug/autopilot/types';
import { PART_REACH, partAt } from '../m18/data';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { courseHook, courseUp, courseZip, LANE_Z, ladderUp, landingToArcadeBack, roofPart } from './m18Routes';
import { goto } from '../../debug/autopilot/steps';

vi.setConfig({ testTimeout: 400_000 }); // above the vite.config.ts default (P2B-108)
let alley: BuiltRegion;
let arcade: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  // P4-056: M18 runs in heavy rain (the flooded alley floor is the course's gate).
  alley = await backAlley.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'heavy_rain', era: 'present' });
  arcade = await shotengai.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'heavy_rain', era: 'present' });
});

const near = (p: Vec3Tuple, q: readonly number[]): number => Math.hypot(p[0] - (q[0] ?? 0), p[1] + 0.05 - (q[1] ?? 0), p[2] - (q[2] ?? 0));
/** The part is taken when the rat's body comes within the mission's reach of it (the headless stand-in for the script's event). */
const gotPart = (k: RoofPartId) => (w: World): boolean => {
  const p = w.pos();
  return !!p && near(p, partAt(k)) < PART_REACH;
};

describe('M18 routes, headless (P3-034)', () => {
  it("the Thread-Line course: the crates, the towel, AC4, the hook swing onto AC5, the laundry zip line onto the arcade's back landing, the back door; never on the gated floor", async () => {
    let seed = 1800;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const start = BACK_ALLEY_ANCHORS['denki_vent'];
      if (!start) throw new Error('no denki_vent');
      let floor: Vec3Tuple | null = null;
      const c = await driveRoute([...courseUp(), ...courseHook(), ...courseZip(), ...landingToArcadeBack()], {
        region: alley,
        anchors: BACK_ALLEY_ANCHORS,
        start: start.pos,
        yaw: start.yaw,
        seed: ++seed,
        scale,
        maxFrameMs: frame,
        gadget: 'thread_line',
        probe: (pl) => {
          const p = pl.snapshot().pos;
          if (!floor && p[1] < 0.05 && inAlleyGate(p)) floor = [...p];
        },
      });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('swing');
      expect(c.tr.modes, where).toContain('zip');
      // The zip drops onto the crates. The jump off the pumped swing's far turn lands on AC5's top from about 1.1 m (route C as
      // built in P3-029: the bot gives up M18's "No falls" there); every other landing is a short one.
      expect(c.tr.landings.some((l) => Math.abs(l.at[1] - CRATE_TOP) < 0.03), where).toBe(true);
      expect(c.tr.landings.some((l) => Math.abs(l.at[1] - WEST_LANDING.top) < 0.03 && l.at[0] < WEST_LANDING.x1), where).toBe(true);
      expect(Math.max(...c.tr.landings.map((l) => l.height)), where).toBeLessThan(1.3);
      expect(c.tr.landings.filter((l) => l.at[1] < 1.3).every((l) => l.height < 1), where).toBe(true);
      expect(floor, `${where} on the gated floor at ${String(floor)}`).toBe(null);
      expect(c.end[1], where).toBeGreaterThan(WEST_LANDING.top - 0.03);
    }
  });

  it('the roof: up the walkway ladder, the spring and the LED bead from their hooks, the wire coil off the grating, to Denki at the roof hatch', async () => {
    let seed = 1850;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const start = SHOTENGAI_ANCHORS['e_ladder'];
      if (!start) throw new Error('no e_ladder');
      const got = new Set<string>();
      const c = await driveRoute([...ladderUp(), ...roofPart('spring', gotPart('spring')), goto([34.0, LANE_Z], { tol: 0.15, timeout: 20 }), goto([37.85, LANE_Z], { tol: 0.15, timeout: 20 }), ...roofPart('led', gotPart('led')), goto('roof_end', { tol: 0.08, timeout: 15 })], {
        region: arcade,
        anchors: SHOTENGAI_ANCHORS,
        start: [start.pos[0] + 0.3, 0, start.pos[2] + 0.3],
        yaw: start.yaw,
        seed: ++seed,
        scale,
        maxFrameMs: frame,
        gadget: 'thread_line',
        probe: (pl) => {
          const p = pl.snapshot().pos;
          for (const k of Object.keys(ROOF_PARTS) as RoofPartId[]) if (near(p, partAt(k)) < PART_REACH) got.add(k);
        },
      });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.slice(-12).join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect([...got].sort(), where).toEqual(['coil', 'led', 'spring']);
      expect(c.tr.modes.filter((m) => m === 'swing').length, where).toBeGreaterThanOrEqual(2);
      expect(c.tr.maxY, where).toBeGreaterThan(WALKWAY.top + 1.2);
      // Every let go lands on the deck (a short drop): no fall of a metre or more. The end is at Denki on the roof (P4-056).
      expect(Math.max(...c.tr.landings.map((l) => l.height)), where).toBeLessThan(1);
      const end = SHOTENGAI_ANCHORS['roof_end']?.pos ?? [0, 0, 0];
      expect(Math.hypot(c.end[0] - end[0], c.end[2] - end[2]), where).toBeLessThan(0.15);
      expect(c.end[1], where).toBeCloseTo(WALKWAY.top, 1);
    }
  });
});
