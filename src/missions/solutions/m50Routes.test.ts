import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { rooftops } from '../../world/regions/rooftops/index';
import { ROOFTOPS_ANCHORS } from '../../world/regions/rooftops/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute } from './headless';
import { denkiToFuton, futonToStairFoot, NEST, stairToNest } from './m50Routes';

let roofs: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  roofs = await rooftops.build({ quality: QUALITY_PRESETS.medium }, { time: 'day', weather: 'clear', era: 'present' });
});

const flat = (p: readonly number[], q: readonly number[]): number => Math.hypot((p[0] ?? 0) - (q[0] ?? 0), (p[2] ?? 0) - (q[1] ?? 0));

describe('M50 roof legs headless', () => {
  it('from the laundry roof over the futon, the crate stair, the line and the pipe to Karasu', async () => {
    const start = ROOFTOPS_ANCHORS['laundry_roof']?.pos;
    expect(start).toBeDefined();
    for (const [scale, frame] of [[4, 40], [4, 16]] as const) {
      const r = await driveRoute([...denkiToFuton(), ...futonToStairFoot(), ...stairToNest()], { region: roofs, anchors: ROOFTOPS_ANCHORS, start: start!, yaw: 0, seed: 7 + frame, scale, maxFrameMs: frame });
      const where = `${r.r.reason ?? ''} end ${r.end.map((n) => n.toFixed(2))} t ${r.tr.t.toFixed(1)} path ${r.tr.path.slice(-12).join(' ')}`;
      expect(r.r.ok, where).toBe(true);
      expect(flat(r.end, NEST), where).toBeLessThan(0.15);
    }
  });
});
