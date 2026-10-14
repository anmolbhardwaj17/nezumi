import { face, goto, jump, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { BENCH_TOP, HUB_PLANK, ROUTE_BENCH } from '../../world/regions/den/layout';
import { BACK_SHELF, COUNTER_H, M10_CUP, M10_STOOL, ROUTE_STOVE, SHELF } from '../../world/regions/ramen_kitchen/layout';
import { stoveBack, stoveUp, type HoldFor } from './kitchenRoutes';
import { BENCH_HOP } from './M01.solution';
import { STOOL_TOP } from '../m10/props';

/**
 * M10 (P2-034) route pieces, input only, shared by the solution and the headless tests (`m10Routes.test.ts`,
 * `cheeseReach.test.ts`).
 *
 * Den: from Tetsu's mat across the hub's crate lid over the drain to the kitchen pipe, and back to the mat from Miso's stove;
 * the bench hop for the cheese on Denki's bench. Kitchen: route 1 (P2-067) up to the spice shelf's low board for the salt,
 * the hop onto the range's steel back shelf for its cheese, and back down to the tile; the empty stool by counter B (a jump
 * and a grab onto its cushion from the open floor west of it, a jump onto the counter, the cup, a hop back onto the cushion
 * and off it to the south west).
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
export const onBoard = (w: World): boolean => grounded(w) && Math.abs(y(w) - SHELF.lowTop) < 0.03;
export const onBackShelf = (w: World): boolean => grounded(w) && Math.abs(y(w) - BACK_SHELF.top) < 0.03;
export const onSeat = (w: World): boolean => grounded(w) && Math.abs(y(w) - STOOL_TOP) < 0.03;
export const onCounter = (w: World): boolean => grounded(w) && Math.abs(y(w) - COUNTER_H) < 0.03;
export const onFloor = (w: World): boolean => grounded(w) && y(w) < 0.05;

const walkTo = (to: P, tol: number, hold: HoldFor | undefined, timeout = 30): Step => goto(to, { tol, timeout, ...(hold ? { holdWhile: hold(to) } : {}) });

/** The middle of the hub's crate lid over the drain (z), its west and east ends a step past the trench. */
const PLANK_Z = (HUB_PLANK.z0 + HUB_PLANK.z1) / 2;
export const PLANK_WEST: P = [HUB_PLANK.x0 + 0.02, PLANK_Z];
export const PLANK_EAST: P = [HUB_PLANK.x1 - 0.02, PLANK_Z];

/** Den: off Tetsu's mat to the north, west across the crate lid, to the foot of the kitchen pipe. */
export const matToPipe = (): Step[] => [
  goto([3.2, 0.55], { tol: 0.12, timeout: 20 }),
  goto([PLANK_EAST[0] + 0.15, PLANK_Z], { tol: 0.08, timeout: 20 }),
  goto(PLANK_WEST, { tol: 0.08, timeout: 20 }),
  goto('a_pipe_foot', { tol: 0.08, timeout: 20 }),
];

/** Den: from Miso's stove east across the crate lid and round to the front of Tetsu's mat (`hub_at_tetsu`, facing him). */
export const stoveToMat = (): Step[] => [
  goto([PLANK_WEST[0] - 0.1, PLANK_Z], { tol: 0.1, timeout: 20 }),
  goto([PLANK_EAST[0] + 0.15, PLANK_Z], { tol: 0.1, timeout: 20 }),
  goto([3.4, 0.3], { tol: 0.1, timeout: 20 }),
  // The last steps south onto the spot in front of the mat, so Haru faces Tetsu (and the camera is behind her).
  goto([3.63, 0.45], { tol: 0.08, timeout: 20 }),
  goto('hub_at_tetsu', { tol: 0.1, timeout: 20 }),
];

/** Den: from the mat area to the bench's front and the hop onto Denki's bench (M01's bench hop), and back off its front. */
export const benchUp = (): Step[] => [
  goto([3.9, 0.2], { tol: 0.12, timeout: 20 }),
  goto([ROUTE_BENCH.start[0] - 0.3, -0.8], { tol: 0.1, timeout: 20 }),
  goto(ROUTE_BENCH.start, { tol: 0.06, timeout: 20 }),
  retry(
    [
      goto(ROUTE_BENCH.start, { tol: 0.06, timeout: 10 }),
      face({ yaw: PI }),
      jump({ toward: BENCH_HOP.toward, takeoff: BENCH_HOP.takeoff, hold: BENCH_HOP.hold }),
      waitUntil('on the bench', (w) => grounded(w) && y(w) > BENCH_TOP - 0.03, { timeout: 2 }),
    ],
    (w) => grounded(w) && y(w) > BENCH_TOP - 0.03,
    { tries: 3 },
  ),
];
export const benchDown = (): Step[] => [goto([ROUTE_BENCH.start[0], -1.2], { tol: 0.1, timeout: 8 }), waitUntil('down on the floor', onFloor, { timeout: 3 })];

/** Kitchen route 1 up to the spice shelf's low board (the salt), without the hop onto the back shelf. */
export const saltUp = (hold?: HoldFor): Step[] => stoveUp(hold).slice(0, -1);

/** From the low board: the short hop onto the steel back shelf (route 1), west along it to its cheese, back onto the board. */
export const backShelfCheese = (hold?: HoldFor, cheese: P = [-0.18, ROUTE_STOVE.shelfZ]): Step[] => [
  retry(
    [walkTo([ROUTE_STOVE.boardHop[0] - 0.06, ROUTE_STOVE.shelfZ], 0.03, hold), jump({ takeoff: ROUTE_STOVE.boardHop, toward: [BACK_SHELF.x0 + 0.2, ROUTE_STOVE.shelfZ], hold: 0.06 })],
    onBackShelf,
    { tries: 3 },
  ),
  walkTo(cheese, 0.05, hold),
  ...stoveBack(hold).slice(1, 4),
];

/** From the low board: off its front onto counter A, west along it and off its front edge at the sink to the tile. */
export const saltDown = (hold?: HoldFor, holdDrop?: HoldFor): Step[] => [sneak(true), ...stoveBack(hold, holdDrop).slice(4)];

/** The empty stool by counter B: the run up west of it (facing east), a spot in its lee south west, its cushion's middle. */
export const STOOL_RUN: P = [M10_STOOL.x - 0.62, M10_STOOL.z];
export const STOOL_WAIT: P = [0.52, -0.57];
const SEAT: P = [M10_STOOL.x, M10_STOOL.z];
/** On the counter: where the jump from the cushion lands (its front strip), and beside the cup's west rim. */
const COUNTER_LAND: P = [M10_STOOL.x, -1.62];
export const CUP_SIDE: P = [M10_CUP.x - 0.1, M10_CUP.z + 0.02];

/**
 * From the run up: a walking jump and a grab onto the cushion (a sneak's jump falls short of its edge), then from the
 * cushion's middle a jump north onto the counter (the 23 cm between them leave room to rise: with the stool pushed in to 8 cm
 * the head met the counter's edge and the rat fell into the crack). No camera turns: a jump steers itself.
 */
export const stoolUp = (): Step[] => [
  retry(
    [sneak(true), goto(STOOL_RUN, { via: [[STOOL_RUN[0] - 0.1, SEAT[1] + 0.2]], tol: 0.06, timeout: 10 }), sneak(false), jump({ takeoff: [SEAT[0] - 0.39, SEAT[1]], toward: [SEAT[0] + 0.1, SEAT[1]], hold: 0.3 }), waitUntil('up on the cushion', onSeat, { timeout: 3 })],
    onSeat,
    { tries: 4 },
  ),
  sneak(true),
  retry(
    [goto([SEAT[0], SEAT[1] - 0.02], { tol: 0.03, timeout: 5 }), jump({ takeoff: [SEAT[0], SEAT[1] - 0.06], toward: COUNTER_LAND, hold: 0.25 }), waitUntil('on the counter', onCounter, { timeout: 3 })],
    onCounter,
    { tries: 3 },
  ),
];

/** From the counter by the cup: a run up along the counter's west end and a hop south back onto the cushion, off its south west edge onto the tile. */
export const stoolDown = (): Step[] => [
  retry(
    [goto([SEAT[0] - 0.02, -1.64], { tol: 0.06, timeout: 6 }), jump({ takeoff: [SEAT[0] - 0.02, -1.45], toward: [SEAT[0], SEAT[1] + 0.03], hold: 0.1 }), waitUntil('on the cushion', (w) => onSeat(w) || onFloor(w), { timeout: 3 })],
    (w) => onSeat(w) || onFloor(w),
    { tries: 3 },
  ),
  goto([SEAT[0] - 0.25, SEAT[1] + 0.25], { tol: 0.08, timeout: 6 }),
  waitUntil('down on the tile', onFloor, { timeout: 3 }),
];
