import { face, goto, jump, retry, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { CHEST, DEN_ANCHORS, PANTRY_BOX, ROUTE_PANTRY } from '../../world/regions/den/layout';

/**
 * M07 (P2-030) route pieces, input only, shared by the solution and the headless tests (`m07Routes.test.ts`,
 * `cheeseReach.test.ts`).
 *
 * Den: the first leg of the pantry shelf run (P2-066, regions.json den notes): from the middle room floor a full jump and a
 * ledge grab onto Miso's pantry (0.53 m, the cheese on its top), and off its front onto the floor by the kitchen pipe. And the walk home from the pipe: across the middle
 * room, west through the matchbox drawer slot in the pier (a squeeze Kobu follows), to Haru's nest.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const onPantry = (w: World): boolean => grounded(w) && Math.abs(y(w) - PANTRY_BOX.top) < 0.03;
const onFloor = (w: World): boolean => grounded(w) && Math.abs(y(w)) < 0.03;

/** The run up for the jump and grab onto the pantry (on the pantry's middle line, well west of the trench). */
const PANTRY_RUN: P = [ROUTE_PANTRY.start[0] - 0.08, ROUTE_PANTRY.start[1]];
/** Where the cheese lies on the pantry top (defs/M07.ts cheese_pantry): where the pull up lands, so no walk on its narrow top. */
export const PANTRY_CHEESE: P = [PANTRY_RUN[0], PANTRY_BOX.z0 + 0.1];

/** The den pantry shelf run's first leg (P2-066): a full jump and a ledge grab onto Miso's pantry, from the middle room floor. */
export const pantryUp = (): Step[] => [
  // The run up starts 8 cm west of the scripted one (`ROUTE_PANTRY.start`) and is walked to from the south west: a Weighty
  // stop slides, and past x 0.45 is the drain trench (10 cm deep, no way out on this side).
  goto([PANTRY_RUN[0] - 0.15, PANTRY_RUN[1] + 0.3], { tol: 0.08, timeout: 20 }),
  // P2-180: tol under FINE_TOL, so the last 0.4 m is walked at time scale 1: on a loaded page (a 0.26 s frame at scale 4)
  // the rat ran 0.15 m past the spot and its Weighty turn back arced east into the trench.
  goto(PANTRY_RUN, { tol: 0.04, timeout: 20 }),
  face({ yaw: PI }),
  retry(
    [goto(PANTRY_RUN, { tol: 0.04, timeout: 10 }), face({ yaw: PI }), jump({ takeoff: [PANTRY_RUN[0], -1.42], toward: [PANTRY_RUN[0], -1.95], hold: 0.3 }), waitUntil('up on the pantry', onPantry, { timeout: 4 })],
    onPantry,
    { tries: 4 },
  ),
];

/** Off the pantry's front (a 0.53 m drop, a crouch landing) onto the middle room floor, back toward the kitchen pipe. */
export const pantryDown = (): Step[] => [goto([PANTRY_RUN[0], PANTRY_BOX.z1 + 0.35], { tol: 0.1, timeout: 8 }), waitUntil('down on the floor', onFloor, { timeout: 4 })];

/** The drawer slot, from the middle room side (east) to the west room. */
export const CHEST_EAST: P = [CHEST.cx + CHEST.thickness / 2 + 0.25, CHEST.gapZ];
export const CHEST_WEST: P = [(DEN_ANCHORS['a_chest_west']?.pos[0] ?? -1.1) - 0.05, CHEST.gapZ];

/** Home from the kitchen pipe's foot: across the middle room, west through the drawer slot (a squeeze), to the nest. */
export const pipeToNest = (): Step[] => [
  goto([-0.35, 0.4], { tol: 0.1, timeout: 20 }),
  goto(CHEST_EAST, { tol: 0.05, timeout: 20 }),
  face({ yaw: -PI / 2 }),
  retry([goto(CHEST_EAST, { tol: 0.06, timeout: 10 }), face({ yaw: -PI / 2 }), goto(CHEST_WEST, { tol: 0.1, timeout: 20 })], (w) => (w.pos()?.[0] ?? 0) < CHEST.cx - CHEST.thickness / 2 - 0.02, { tries: 2 }),
];
