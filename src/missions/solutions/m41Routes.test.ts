import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { den } from '../../world/regions/den/index';
import { DEN_ANCHORS, TRENCH } from '../../world/regions/den/layout';
import type { BuiltRegion } from '../../world/region';
import { oathScrollProp } from '../../world/raid/oathScroll';
import { face } from '../../debug/autopilot/steps';
import { driveRoute } from './headless';
import { bankHop } from './m41Routes';

/**
 * P6-085: M41's tap hop out of the dry drain bed onto its west bank, headless (the real Pilot and player in the den's colliders,
 * the oath scroll in the mouth: tap jumps only), on loaded page timings. The old standing tap from a stop at the bank's foot
 * fell back into the bed 11 of 56 runs here (2 of 10 in a flakecheck); the run up's take-off on position makes every one.
 */
let region: BuiltRegion;
const TIMINGS = [[4, 40], [4, 100], [4, 150], [4, 250], [2, 60]] as const;
const RUNS = 16;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  region = await den.build({ quality: QUALITY_PRESETS.medium } as never, { time: 'night', weather: 'rain', era: 'present' });
});

describe('M41 bank hop', () => {
  it('the tap hop with the scroll gets up on the west bank at every timing', async () => {
    const out: string[] = [];
    let seed = 900;
    // From the bed's wait spot (`BED_WAIT`), the view turned along the bed, as in the solution.
    const start: Vec3Tuple = [1.6, -0.1, -0.2];
    for (const [scale, frame] of TIMINGS) {
      for (let k = 0; k < RUNS; k++) {
        let carried = false;
        const c = await driveRoute([face({ yaw: -Math.PI / 2 }), ...bankHop()], {
          region,
          anchors: DEN_ANCHORS as never,
          start,
          yaw: -Math.PI / 2,
          seed: ++seed,
          scale,
          maxFrameMs: frame,
          probe: (p) => {
            if (carried) return;
            carried = true;
            p.debugCarry({ spec: oathScrollProp([0, 0, 0]), halfHeight: 0.01, carried: true, delivered: false, cooldown: 0 } as never);
          },
        });
        const up = (c.end[1] ?? -1) > -0.02 && (c.end[0] ?? 9) < TRENCH.x0;
        if (!c.r.ok || !up) out.push(`x${scale}/${frame} seed ${seed}: ${c.r.reason ?? ''} end ${c.end.map((n) => n.toFixed(2))} ${c.tr.path.slice(-5).join(' ')}`);
      }
    }
    expect(out).toEqual([]);
  });
});
