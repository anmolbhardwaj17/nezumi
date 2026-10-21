import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { backAlley } from '../../world/regions/back_alley/index';
import { BACK_ALLEY_ANCHORS, CRATE_TOP, WEST_LANDING } from '../../world/regions/back_alley/layout';
import { shotengai } from '../../world/regions/shotengai/index';
import { ROOF_PARTS, SHOTENGAI_ANCHORS, WALKWAY, type RoofPartId } from '../../world/regions/shotengai/layout';
import type { BuiltRegion } from '../../world/region';
import type { World } from '../../debug/autopilot/types';
import { PART_REACH } from '../m18/data';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { courseHook, courseUp, courseZip, cratesToVent, ladderDown, ladderUp, roofPart, ventToArcadeBack } from './m18Routes';

vi.setConfig({ testTimeout: 400_000 }); // above the vite.config.ts default (P2B-108)
let alley: BuiltRegion;
let arcade: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  alley = await backAlley.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
  arcade = await shotengai.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});

const near = (p: Vec3Tuple, q: readonly number[]): number => Math.hypot(p[0] - (q[0] ?? 0), p[1] + 0.05 - (q[1] ?? 0), p[2] - (q[2] ?? 0));
/** The part is taken when the rat's body comes within the mission's reach of it (the headless stand-in for the script's event). */
const gotPart = (k: RoofPartId) => (w: World): boolean => {
  const p = w.pos();
  return !!p && near(p, ROOF_PARTS[k].item) < PART_REACH;
};

describe('M18 routes, headless (P3-034)', () => {
  it("the Thread-Line course: the crates, the towel, AC4, the hook swing onto AC5, the laundry zip line onto the crates, the vent, the arcade's back door", async () => {
    let seed = 1800;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const start = BACK_ALLEY_ANCHORS['denki_vent'];
      if (!start) throw new Error('no denki_vent');
      const c = await driveRoute([...courseUp(), ...courseHook(), ...courseZip(), ...cratesToVent(), ...ventToArcadeBack()], { region: alley, anchors: BACK_ALLEY_ANCHORS, start: start.pos, yaw: start.yaw, seed: ++seed, scale, maxFrameMs: frame, gadget: 'thread_line' });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.modes, where).toContain('swing');
      expect(c.tr.modes, where).toContain('zip');
      // The zip drops onto the crates. The jump off the pumped swing's far turn lands on AC5's top from about 1.1 m (route C as
      // built in P3-029: the bot gives up M18's "No falls" there); every other landing is a short one.
      expect(c.tr.landings.some((l) => Math.abs(l.at[1] - CRATE_TOP) < 0.03), where).toBe(true);
      expect(Math.max(...c.tr.landings.map((l) => l.height)), where).toBeLessThan(1.3);
      expect(c.tr.landings.filter((l) => l.at[1] < 1.3).every((l) => l.height < 1), where).toBe(true);
      expect(c.end[1], where).toBeGreaterThan(WEST_LANDING.top - 0.03);
    }
  });

  it('the roof: up the walkway ladder, the wire coil, the spring and the LED bead from their hooks, back down the ladder', async () => {
    let seed = 1850;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const start = SHOTENGAI_ANCHORS['e_ladder'];
      if (!start) throw new Error('no e_ladder');
      const got = new Set<string>();
      const c = await driveRoute([...ladderUp(), ...roofPart('coil', gotPart('coil')), ...roofPart('spring', gotPart('spring')), ...roofPart('led', gotPart('led')), ...ladderDown()], {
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
          for (const k of Object.keys(ROOF_PARTS) as RoofPartId[]) if (near(p, ROOF_PARTS[k].item) < PART_REACH) got.add(k);
        },
      });
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.slice(-12).join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
      expect(c.r.ok, where).toBe(true);
      expect([...got].sort(), where).toEqual(['coil', 'led', 'spring']);
      expect(c.tr.modes.filter((m) => m === 'swing').length, where).toBeGreaterThanOrEqual(3);
      expect(c.tr.maxY, where).toBeGreaterThan(WALKWAY.top + 1.2);
      // Every let go lands on the deck (a short drop), and the way down is the ladder: no fall of a metre or more.
      expect(Math.max(...c.tr.landings.map((l) => l.height)), where).toBeLessThan(1);
      expect(c.end[1], where).toBeLessThan(0.05);
    }
  });
});
