import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import type { Step } from '../../debug/autopilot/types';
import type { BuiltRegion } from '../../world/region';
import { harbor } from '../../world/regions/harbor/index';
import { HARBOR_ANCHORS } from '../../world/regions/harbor/layout';
import { cageColliders } from '../m46/props';
import { driveRoute } from './headless';
import { chew, doorToLee, downTheCable, leeToRow, overTheBands, rowToOpen, sternJump, toCable, toDoor, toEast, toGate, toTetsu, toWest, upRopeA, upTheCrane, upTheStair } from './m46Routes';

/** P6-026: M46's legs headless (the real Pilot and player in the region's colliders, the gusts blowing), on loaded page timings: no staff. */
let region: BuiltRegion;
const TIMINGS = [[4, 40], [4, 150], [4, 250], [2, 60]] as const;
const RUNS = 3;
const P = (name: string): Vec3Tuple => HARBOR_ANCHORS[name]?.pos as Vec3Tuple;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  const b = await harbor.build({ quality: QUALITY_PRESETS.medium } as never, { time: 'night', weather: 'storm', era: 'present' });
  region = { ...b, colliders: [...b.colliders.filter((c) => c.tag !== 'boat_gangway'), ...cageColliders()] };
});

const run = async (steps: () => Step[], start: Vec3Tuple, yaw: number, want: (e: Vec3Tuple) => boolean, runs = RUNS): Promise<void> => {
  const out: string[] = [];
  let seed = 60;
  for (const [scale, frame] of TIMINGS) {
    for (let k = 0; k < runs; k++) {
      const c = await driveRoute(steps(), { region, anchors: HARBOR_ANCHORS, start, yaw, seed: ++seed, scale, maxFrameMs: frame, gusts: { clock: seed * 3 } });
      if (!c.r.ok || !want(c.end as Vec3Tuple)) out.push(`x${scale}/${frame} seed ${seed}: ${c.r.reason ?? ''} end ${c.end.map((n) => n.toFixed(2))} ${c.tr.path.slice(-4).join(' ')}`);
    }
  }
  expect(out).toEqual([]);
};

describe('M46 legs headless (P6-026)', () => {
  it('route A: the stair', () => run(upTheStair, P('warehouse_floor'), Math.PI / 2, (e) => e[1] > 1.9), 180000);
  it('route A: the bands, the bales, the door', () => run(() => [...overTheBands(), ...toDoor()], [20.3, 2.0, 6.5], Math.PI / 2, (e) => e[1] < 0.1 && e[2] > 17), 180000);
  it('route D: the lee, the row, the open floor', () => run(() => [...doorToLee(), ...leeToRow(), ...rowToOpen()], P('warehouse_door'), 0, (e) => e[0] > 30.5 && e[2] > 23.9), 120000);
  it('route D: the crane', () => run(() => [...upTheCrane(), ...toCable()], [30.75, 0, 24.1], Math.PI / 2, (e) => e[1] > 1.85 && e[0] > 35.6), 180000);
  it('route D: the cable', () => run(downTheCable, P('d_cable'), 1.2, (e) => e[1] > 0.3 && e[1] < 0.6), 180000);
  it('the cable straight on to rope a: off one line onto the next', () => run(() => [...downTheCable(), ...upRopeA()], P('d_cable'), 1.2, (e) => e[1] > 1.4 && e[2] > 28.4, 8), 280000);
  it('mooring_rope_a to the deck', () => run(upRopeA, P('mooring_rope_a'), 0.66, (e) => e[1] > 1.4 && e[2] > 28.4), 180000);
  it('the deck: the three strings', () => run(() => [...toTetsu(), ...toWest(), ...toEast(), ...toGate()], P('rail_a'), 0.66, (e) => Math.abs(e[0] - 45.2) < 0.12), 120000);
  it('the stern jump lands on the quay', () => run(sternJump, [45.2, 1.48, 30.5], Math.PI, (e) => e[1] < 0.1 && e[2] < 26.96), 120000);
  void chew;
});
