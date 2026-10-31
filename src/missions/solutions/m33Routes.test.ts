import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { stormDrains } from '../../world/regions/storm_drains/index';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import { DECK, FORT_ANCHORS } from '../../world/regions/storm_drains/fortLayout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute } from './headless';
import { gateToStrip, pipeToRoom, quayToDoor, stripToPipe, throughGate } from './m33Routes';

/**
 * P5-014: M33's fortress walk, headless with the real Pilot and the region's colliders (no camp: the waits on the pairs pass
 * at once), on loaded page frame timings: from the ferry's north end up the culvert to the scrap door, the squeeze beside it,
 * across to the middle strip, up it to the ledger pipe, round the pipe into the ledger room. Every run must get there and
 * never come off the deck (no drop under it once through the gate).
 */
vi.setConfig({ testTimeout: 400_000 });
let drains: BuiltRegion;
const ANCHORS = { ...STORM_DRAINS_ANCHORS, ...REACH_ANCHORS, ...FORT_ANCHORS };
const TIMINGS = [[4, 40], [4, 150], [4, 250]] as const;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  drains = await stormDrains.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});

describe('M33 route A through the fortress (P5-014)', () => {
  for (const [scale, frame] of TIMINGS) {
    it(`ferry_north to ledger_room at scale ${scale}, frames up to ${frame} ms`, async () => {
      const a = ANCHORS['ferry_north']!;
      const run = await driveRoute([...quayToDoor(), ...throughGate(), ...gateToStrip(), ...stripToPipe(), ...pipeToRoom()], {
        region: drains,
        anchors: ANCHORS,
        start: a.pos,
        yaw: a.yaw,
        seed: 3300 + frame,
        scale,
        maxFrameMs: frame,
        // Through the gate the deck is the floor: feet under it inside the yard would be a fall through.
        watch: { x0: -3.9, x1: 0.5, z0: -19.9, z1: -16.7, y: DECK - 0.06 },
      });
      const room = ANCHORS['ledger_room']!.pos;
      const where = `${run.r.reason ?? ''} modes ${run.tr.modes.join(' ')} path ${run.tr.path.join(' ')} end ${run.end.map((n) => n.toFixed(3))} t ${run.tr.t.toFixed(1)}`;
      expect(run.r.ok, where).toBe(true);
      expect(run.tr.dipped, where).toBeNull();
      expect(run.tr.modes, where).toContain('squeeze');
      expect(Math.hypot(run.end[0] - room[0], run.end[2] - room[2]), where).toBeLessThan(0.1);
    });
  }
});
