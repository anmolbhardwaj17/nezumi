import { goto, jump, retry, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { SKYLIGHT, VENTS } from '../../world/regions/kurosawa_hq/layout';

/**
 * M49's walks on the Kurosawa roof as autopilot steps (input only), shared by the headless cheese routes
 * (`cheeseReach.test.ts`). The roof is open floor: x 0 to 20, z 0 to 16, the stair housing at the west, the skylight in the middle,
 * the condenser plant at the north, the vents in the south. Each list starts where its first goto can walk from.
 */
type P = [number, number];

/** The south wedge: from the door out of the lee, south past vent A to the parapet. */
export const ventCheese = (): Step[] => {
  const v = VENTS[0];
  return [goto([(v?.x ?? 6.3) + 0.6, (v?.z ?? 2.6) - 0.6], { tol: 0.1, timeout: 20 }), goto([6.9, 1.3], { tol: 0.08, timeout: 10 })];
};

/** The skylight's top (0.46 m): walk to its south face and hop up onto it, then to the wedge. */
export const skylightCheese = (): Step[] => {
  const mid: P = [(SKYLIGHT.x0 + SKYLIGHT.x1) / 2, SKYLIGHT.z0 - 0.12];
  const up = (w: World): boolean => w.state().player?.mode === 'ground' && (w.pos()?.[1] ?? 0) > SKYLIGHT.top - 0.08;
  return [
    goto([mid[0], mid[1] - 0.5], { tol: 0.1, timeout: 20 }),
    retry([goto(mid, { tol: 0.03, timeout: 6 }), jump({ toward: [mid[0], SKYLIGHT.z0 + 0.4], hold: 0.3, pullUp: true }), waitUntil('on the skylight', up, { timeout: 3 })], up, { tries: 3 }),
    goto([8.9, 7.3], { tol: 0.08, timeout: 10 }),
  ];
};

/** The north wedge behind the condenser plant: along the north side, round the plant's west end. */
export const plantCheese = (): Step[] => [goto([7.2, 12.0], { tol: 0.15, timeout: 20 }), goto([7.2, 14.6], { tol: 0.12, timeout: 15 }), goto([7.9, 14.8], { tol: 0.08, timeout: 10 })];
