import { climb, face, goto, retry, sneak, wait, waitUntil, wallKick, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { CABINET, CONDUIT, DESK, DUCT, ISLAND_B, ROUTES } from '../../world/regions/pachinko/layout';

/**
 * M11 (P3-030) route pieces, input only, shared by the solution and the headless tests (`cheeseReach.test.ts`). The pachinko
 * parlour's route B, "chimney and duct" (layout.ts `ROUTES.B`, regions.json pachinko): the west aisle into island B's service
 * gap, wall kicks up its open west metre (the chimney) and the double jump over the top, east along the steel top, up the
 * conduit (a pole) and into the tin duct's mouth, along the duct over the staff corridor into the staff room, out of its end
 * onto the steel cabinet and down onto the bagman's desk.
 */
export const ROUTE_B = ROUTES.B;
type P = [number, number];
const y = (w: World): number => w.pos()?.[1] ?? 0;
const z = (w: World): number => w.pos()?.[2] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
export const onTopB = (w: World): boolean => grounded(w) && Math.abs(y(w) - ISLAND_B.top) < 0.04;
export const inDuct = (w: World): boolean => grounded(w) && Math.abs(y(w) - DUCT.floor) < 0.04;
export const onCabinet = (w: World): boolean => grounded(w) && Math.abs(y(w) - CABINET.top) < 0.04;
export const onDesk = (w: World): boolean => grounded(w) && Math.abs(y(w) - DESK.top) < 0.04;
export const onFloor = (w: World): boolean => grounded(w) && y(w) < 0.05;

/** The gap's middle line, the spot inside its west end the climb starts from (facing along it) and its north back. */
const GAP_Z = (ISLAND_B.gap0 + ISLAND_B.gap1) / 2;
export const GAP_START: P = [2.35, ISLAND_B.gap0 + 0.13];
const NORTH_BACK: P = [2.35, ISLAND_B.gap1];
/** On the steel top past the chimney (over the covered gap), the line the sprint runs east, the conduit's south side. */
const TOP_LINE = 8.1;
export const CONDUIT_FOOT: P = [CONDUIT.x, CONDUIT.z - 0.17];

type Hold = ((to: P) => (w: World) => boolean) | undefined;
const walk = (to: P, tol: number, hold: Hold, timeout = 40, mode?: 'sneak' | 'sprint'): Step => goto(to, { tol, timeout, ...(mode ? { mode } : {}), ...(hold ? { holdWhile: hold(to) } : {}) });

/** From the entrance up the west aisle to inside island B's gap (sneaking on the carpet, each leg waiting out `hold`). */
export const entranceToGap = (hold?: Hold): Step[] => [
  sneak(true),
  walk([1.0, 1.0], 0.12, hold),
  walk([1.0, 4.0], 0.12, hold),
  walk([1.0, 7.95], 0.1, hold),
  walk([1.95, GAP_Z], 0.08, hold),
  walk(GAP_START, 0.03, hold, 12),
  sneak(false),
  face({ yaw: Math.PI / 2 }),
];

/**
 * Up the chimney with wall kicks (a full jump at the north back, a press on every touch, the double jump over the top).
 * P3-039: every try walks back onto the start spot and faces along the gap; the kick step stands still there first and
 * fails without a jump when the rat is not on it.
 */
export const chimneyUp = (): Step[] => [
  retry(
    [
      // Back to the start spot when a try fell back down.
      goto(GAP_START, { tol: 0.03, timeout: 10 }),
      face({ yaw: Math.PI / 2 }),
      wallKick(NORTH_BACK, { from: GAP_START, press: 0.18, top: ISLAND_B.top, drift: [0.2, 0], timeout: 8 }),
    ],
    onTopB,
    { tries: 3 },
  ),
];

/** From wherever the chimney put the rat on the top (north or south row), onto the line over the covered gap. */
const ontoTopLine = (): Step[] => [
  // A branch on the row it landed on (P3-039: not an `optionally` whose wait fails on the other row).
  when((w) => z(w) > GAP_Z, [goto([3.25, ISLAND_B.zN - 0.25], { tol: 0.1, timeout: 8 })]),
  when((w) => z(w) <= GAP_Z, [goto([3.25, ISLAND_B.zS + 0.25], { tol: 0.1, timeout: 8 })]),
  goto([3.6, TOP_LINE], { tol: 0.1, timeout: 8 }),
];

/** East along the steel top to the conduit's south side (a sprint, a walk, a sneak onto the foot), `hold` before each leg. */
export const topToConduit = (hold?: Hold, onLine: () => Step[] = () => []): Step[] => [
  ...ontoTopLine(),
  ...onLine(),
  walk([9.4, TOP_LINE], 0.3, hold, 20, 'sprint'),
  wait(0.6),
  walk([10.55, CONDUIT_FOOT[1]], 0.05, undefined, 8),
  goto(CONDUIT_FOOT, { tol: 0.03, timeout: 6, mode: 'sneak' }),
  face({ yaw: 0 }),
];

/** Up the conduit and the mantle into the duct's mouth. */
export const conduitUp = (): Step[] => [
  retry([climb([CONDUIT.x, CONDUIT.z + 0.5], { timeout: 14 }), waitUntil('in the duct', inDuct, { timeout: 4 })], inDuct, { tries: 2 }),
  face({ yaw: Math.PI / 2 }),
];

/** Along the duct east into the staff room: a sprint over the hall and the corridor (the camera is deaf), a sneak over the bagman. */
export const ductToEnd = (midway: Step[] = []): Step[] => [
  walk([14.6, DUCT.z], 0.2, undefined, 20, 'sprint'),
  // P5-075: `midway` runs 1.5 m short of the end (M11's crawl step still up: a shot of the lit end and its marker).
  ...(midway.length ? [goto([DUCT.x1 - 1.5, DUCT.z], { tol: 0.08, timeout: 20, mode: 'sneak' }), ...midway] : []),
  goto([DUCT.x1 - 0.12, DUCT.z], { tol: 0.06, timeout: 20, mode: 'sneak' }),
];

/** Out of the duct's end onto the steel cabinet (sneaking: a soft landing), then to its north edge over the desk. */
export const ductToCabinet = (): Step[] => [
  sneak(true),
  retry([goto([19.5, DUCT.z], { tol: 0.08, timeout: 8 }), waitUntil('on the cabinet', onCabinet, { timeout: 4 })], onCabinet, { tries: 2 }),
  goto([19.32, 8.45], { tol: 0.05, timeout: 6 }),
  face({ yaw: 0 }),
];

/** Off the cabinet's north edge onto the desk (sneaking), to the cigarette box's east side. */
export const cabinetToBox = (box: P): Step[] => [
  sneak(true),
  retry([goto([19.3, 8.82], { tol: 0.08, timeout: 6 }), waitUntil('on the desk', onDesk, { timeout: 4 })], onDesk, { tries: 2 }),
  goto([box[0] + 0.14, box[1] - 0.06], { tol: 0.04, timeout: 8 }),
];

/** Off the desk's front (south) edge into its lee on the floor (sneaking: a soft landing). */
export const boxToLee = (): Step[] => [
  sneak(true),
  retry([goto([18.7, 8.4], { tol: 0.1, timeout: 6 }), waitUntil('on the floor', onFloor, { timeout: 4 })], onFloor, { tries: 2 }),
  goto([18.4, 8.3], { tol: 0.08, timeout: 6 }),
];
