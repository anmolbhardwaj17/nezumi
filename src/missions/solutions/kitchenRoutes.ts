import { climb, face, goto, jump, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { BACK_SHELF, COUNTER_A, COUNTER_H, CONDUIT, CORD, FRIDGE, RACK, ROUTE_RACK, ROUTE_STOVE, SHELF } from '../../world/regions/ramen_kitchen/layout';

/**
 * P2-067: the ramen kitchen's two traversal routes as autopilot steps (input only; regions.json ramen_kitchen notes,
 * layout.ts `ROUTE_STOVE`, `ROUTE_RACK`). The M02 solution plays route 1 for the chashu end on the stove's back shelf (up,
 * and back down the way it came); the headless tests (`kitchenRoutes.test.ts`) drive both on a loaded page's frame timing.
 * Each list starts where its first goto can walk from (the floor near its foot) and ends standing on its last point.
 *
 * `hold(to)` (optional) makes every walk stand still while it holds, as a player freezes when a guard turns (M02 passes its
 * cook checks); a jump or a climb is preceded by a held walk to its start and then played in one go.
 */
type P = [number, number];
export type HoldFor = (to: P) => (w: World) => boolean;

const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
/** Standing on the spice shelf's low board (1.2 m). */
const onBoard = (w: World): boolean => grounded(w) && Math.abs(y(w) - SHELF.lowTop) < 0.03;
export const onBackShelf = (w: World): boolean => grounded(w) && Math.abs(y(w) - BACK_SHELF.top) < 0.03;
const onCounter = (w: World): boolean => grounded(w) && Math.abs(y(w) - COUNTER_H) < 0.03;
const onFloor = (w: World): boolean => grounded(w) && y(w) < 0.05;

const walkTo = (to: P, tol: number, hold: HoldFor | undefined, timeout = 15): Step => goto(to, { tol, timeout, ...(hold ? { holdWhile: hold(to) } : {}) });

/** Route 1, part 1: floor at the sink counter, up the cord, along counter A, onto the low board's east end, a hop onto the back shelf. */
export const stoveUp = (hold?: HoldFor): Step[] => {
  const cordFoot: P = [CORD.x, CORD.z + 0.3];
  const underBoard: P = [ROUTE_STOVE.counterJump[0], ROUTE_STOVE.counterJump[1] + 0.1];
  return [
    walkTo(cordFoot, 0.04, hold, 30),
    // The climb is camera relative: face the counter (north) and push into the cord; the pole tops out on counter A.
    face({ yaw: PI }),
    retry([walkTo(cordFoot, 0.03, hold, 30), climb([CORD.x, COUNTER_A.z1 - 0.25], { timeout: 12 })], onCounter, { tries: 3 }),
    // Sneak along the counter (steel) to under the east end of the low board, east of its jars.
    sneak(true),
    walkTo(underBoard, 0.05, hold, 30),
    // A jump at the board (1.2 m, 0.3 m up): onto it (or a ledge grab and the pull up with the stick held).
    retry([walkTo(underBoard, 0.05, hold, 30), jump({ takeoff: ROUTE_STOVE.counterJump, toward: [ROUTE_STOVE.counterJump[0], -2.1], hold: 0.12 })], onBoard, { tries: 3 }),
    // East along the board and a short hop up onto the steel back shelf (a careful one: a full jump rings the steel).
    retry(
      [walkTo([ROUTE_STOVE.boardHop[0] - 0.06, ROUTE_STOVE.shelfZ], 0.03, hold, 30), jump({ takeoff: ROUTE_STOVE.boardHop, toward: [BACK_SHELF.x0 + 0.2, ROUTE_STOVE.shelfZ], hold: 0.06 })],
      onBackShelf,
      { tries: 3 },
    ),
  ];
};

/**
 * Route 1 back the way it came: from the back shelf west onto the low board (a 7 cm step down), off its front onto counter A,
 * west along it and off its front edge at the sink (a 0.9 m drop, sneaking: a soft landing) to the tile at `shade_a`.
 * `holdDrop(to)` guards the drop (its landing is heard on the tile).
 */
export const stoveBack = (hold?: HoldFor, holdDrop?: HoldFor): Step[] => [
  sneak(true),
  walkTo([BACK_SHELF.x0 + 0.06, ROUTE_STOVE.shelfZ], 0.04, hold, 30),
  walkTo([ROUTE_STOVE.counterJump[0], ROUTE_STOVE.shelfZ], 0.05, hold, 30),
  waitUntil('on the low board', onBoard, { timeout: 3 }),
  // Off the board's front edge onto counter A (0.3 m down).
  walkTo([ROUTE_STOVE.counterJump[0], ROUTE_STOVE.counterJump[1] + 0.12], 0.06, hold, 30),
  waitUntil('on counter A', onCounter, { timeout: 3 }),
  walkTo([CORD.x - 0.05, COUNTER_A.z1 - 0.12], 0.05, hold, 30),
  walkTo([CORD.x - 0.05, COUNTER_A.z1 - 0.06], 0.04, holdDrop ?? hold, 30),
  walkTo([CORD.x - 0.05, COUNTER_A.z1 + 0.2], 0.08, holdDrop ?? hold, 10),
  waitUntil('down on the tile', onFloor, { timeout: 3 }),
  sneak(false),
];

/** Route 1, part 2: from the back shelf east, off its end onto counter B, behind the bowls, round the rice cooker, down to the floor at the fridge slot. */
export const stoveEast = (hold?: HoldFor): Step[] => [
  sneak(true),
  walkTo([BACK_SHELF.x1 - 0.08, ROUTE_STOVE.shelfZ], 0.05, hold),
  // Walk off the end (a 0.37 m drop onto counter B inside the coyote time: no landing).
  walkTo([BACK_SHELF.x1 + 0.2, ROUTE_STOVE.counterBZ], 0.06, hold),
  walkTo([1.28, ROUTE_STOVE.counterBZ], 0.06, hold),
  walkTo([1.36, ROUTE_STOVE.dropOff[1]], 0.05, hold),
  walkTo(ROUTE_STOVE.dropOff, 0.05, hold),
  // Off the counter's front edge: a 0.9 m drop to the tile in front of the fridge slot.
  walkTo([ROUTE_STOVE.dropOff[0], ROUTE_STOVE.dropOff[1] + 0.3], 0.06, hold, 8),
  sneak(false),
];

/** Route 2: the east lane floor at the rack's south west post, up it, north along the top board, the conduit onto the fridge top, down onto counter B. */
export const rackUp = (hold?: HoldFor): Step[] => [
  walkTo([RACK.postX, RACK.postZ + 0.17], 0.04, hold, 20),
  face({ yaw: PI }),
  retry([walkTo([RACK.postX, RACK.postZ + 0.17], 0.03, hold), climb([RACK.postX, RACK.postZ - 0.2], { timeout: 12 })], (w) => grounded(w) && y(w) > RACK.top - 0.03, { tries: 3 }),
  // North along the top board to the conduit's foot, then along the conduit (sneaking: a balance line's steps are half a step).
  sneak(true),
  walkTo([CONDUIT.x, RACK.z1 - 0.25], 0.05, hold),
  walkTo(ROUTE_RACK.topNorth, 0.04, hold),
  walkTo([CONDUIT.x, FRIDGE.z1 - 0.2], 0.06, hold),
  walkTo(ROUTE_RACK.fridgeTop, 0.06, hold),
  // Off the fridge top's north edge onto counter B (0.95 m down, steel: the loud part of this route).
  walkTo(ROUTE_RACK.dropOff, 0.06, hold),
  walkTo([1.5, -1.6], 0.08, hold),
  sneak(false),
];
