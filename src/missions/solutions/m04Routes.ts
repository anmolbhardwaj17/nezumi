import { climb, face, goto, optionally, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { BRIDGE, TRENCH } from '../../world/regions/den/layout';
import { AWNING_TOP, DRAINPIPE, SHOTENGAI_ANCHORS, TOBACCO, TOBACCO_FRONT, lanternLineAt } from '../../world/regions/shotengai/layout';

/**
 * P2-021: M04's walks as autopilot steps (input only), shared by the solution and the headless tests (`m04Routes.test.ts`):
 * the den from the hatch west over the wet pipe to the kitchen pipe, and the arcade's route A (regions.json shotengai notes:
 * the ramen front's drainpipe, the cloth awning, the lantern line across the arcade above the officer's eye line, the
 * tobacconist's awning and a drop onto the flattened cardboard). Each list starts where its first goto can walk from and ends
 * standing on its last point. `hold(to)` (optional) makes a walk stand still while it holds.
 */
type P = [number, number];
export type HoldFor = (to: P) => (w: World) => boolean;

const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const xz = (name: string): P => {
  const a = SHOTENGAI_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const walkTo = (to: P, tol: number, hold: HoldFor | undefined, timeout = 20): Step => goto(to, { tol, timeout, ...(hold ? { holdWhile: hold(to) } : {}) });

/** On the ramen front's cloth awning (2.2 m). */
export const onAwning = (w: World): boolean => grounded(w) && Math.abs(y(w) - AWNING_TOP) < 0.05;
/** West of the drain over the wet pipe (the den's middle room side). */
export const pastPipe = (w: World): boolean => (w.pos()?.[0] ?? 9) < BRIDGE.x0 - 0.05 && y(w) > -0.02 && grounded(w);

/**
 * The den, beat 1: from the hatch sneaking west between the pups (a sneak never wakes them), then onto the wet pipe from its
 * east bank (a walk on along its line) and along it to the middle room. A rat that slips off into the dry drain bed walks out
 * by the ramp at its north end and tries the pipe again.
 */
export const PIPE_EAST = { runUp: [BRIDGE.x1 + 0.4, BRIDGE.z] as P, onLine: [BRIDGE.x1 - 0.45, BRIDGE.z] as P, off: [BRIDGE.x0 - 0.25, BRIDGE.z] as P } as const;
export const denToPipe = (onPipe: Step[] = []): Step[] => [
  sneak(true),
  goto([BRIDGE.x1 + 0.9, -0.4], { tol: 0.12, timeout: 30 }),
  sneak(false),
  retry(
    [
      // Out of the drain bed if the last try fell in: north up the ramp (it meets the floor at the north wall) onto the east bank.
      optionally([
        waitUntil('in the drain bed', (w) => y(w) < -0.03, { timeout: 0.2 }),
        goto([TRENCH.x1 - 0.25, TRENCH.rampZ0 + 0.06], { tol: 0.08, timeout: 20 }),
        goto([TRENCH.x1 + 0.3, TRENCH.rampZ0 + 0.1], { tol: 0.08, timeout: 10 }),
      ]),
      goto(PIPE_EAST.runUp, { tol: 0.08, timeout: 30 }),
      face({ yaw: -PI / 2 }),
      goto(PIPE_EAST.onLine, { tol: 0.12, timeout: 10 }),
      ...onPipe,
      goto(PIPE_EAST.off, { tol: 0.12, timeout: 15 }),
    ],
    pastPipe,
    { tries: 4 },
  ),
];

/** The drainpipe's foot (a step south east of it, then on it facing north) and the line's start on the ramen awning. */
const PIPE_FOOT: P = [DRAINPIPE.x, xz('a_drainpipe')[1]];
const PIPE_APPROACH: P = [DRAINPIPE.x + 0.25, PIPE_FOOT[1] + 0.2];
export const LINE_START = xz('a_line_start');
const LINE_END = xz('a_line_end');
const LINE_MID: P = [lanternLineAt(0.5)[0], lanternLineAt(0.5)[2]];
/** On the tobacconist's awning east of the line's end, and past its front edge over the cardboard (the drop). */
const TOB_AWNING: P = [9.05, 3.6];
const TOB_DROP: P = [9.05, 2.75];
/** Where route A ends on the floor: on the cardboard in front of the tobacco machine. */
export const CARD_LAND: P = [9.05, TOBACCO_FRONT - 0.5];

/**
 * Route A, part 1 (beat 3): from the noren west along the shop front to the drainpipe, up it and onto the ramen awning, east
 * along the awning to the lantern line's start (the last bit sneaking: a Weighty stop slides on, and the line catches the feet
 * only within 7 cm of it). Ends standing at the line's start (the walk on steers along the line; on the awning's edge the
 * ledge overlook turns the view, P2-163, so the camera is not turned there).
 */
export const routeAUp = (hold?: HoldFor): Step[] => [
  walkTo(PIPE_APPROACH, 0.06, hold, 30),
  // The climb is camera relative: face the pipe (north) and push into it; it tops out with a mantle onto the awning.
  face({ yaw: PI }),
  retry([walkTo(PIPE_APPROACH, 0.06, hold, 20), face({ yaw: PI }), goto(PIPE_FOOT, { tol: 0.03, timeout: 8 }), climb([DRAINPIPE.x, DRAINPIPE.z - 0.4], { timeout: 15 })], onAwning, { tries: 3 }),
  walkTo([LINE_START[0] - 0.3, LINE_START[1]], 0.05, hold, 20),
  sneak(true),
  goto(LINE_START, { tol: 0.03, timeout: 10 }),
  sneak(false),
];

/** Route A, part 2 (beat 3): along the lantern line to its middle (`mid`: a shot there), on to the tobacconist's awning. */
export const routeALine = (mid: Step[] = []): Step[] => [
  retry([goto(LINE_MID, { tol: 0.12, timeout: 40 })], (w) => w.state().player?.mode === 'balance' || (w.pos()?.[2] ?? -9) > LINE_MID[1] - 0.15, { tries: 2 }),
  ...mid,
  goto(LINE_END, { tol: 0.06, timeout: 40 }),
  waitUntil('on the tobacconist awning', onAwning, { timeout: 4 }),
];

/** Route A, part 3 (beat 3): east off the line's end, then north off the awning's front edge: a 2.2 m drop onto the cardboard. */
export const routeADrop = (): Step[] => [
  goto(TOB_AWNING, { tol: 0.06, timeout: 10 }),
  // No camera turn first: on the awning's edge the ledge overlook (P2-163) turns the view; the walk steers north by itself.
  goto(TOB_DROP, { tol: 0.1, timeout: 10 }),
  waitUntil('down on the cardboard', (w) => grounded(w) && y(w) < 0.05, { timeout: 4 }),
  goto(CARD_LAND, { tol: 0.1, timeout: 8 }),
];

/** The tobacco machine's front, a step west of its coin return (the walk back along the shop fronts starts here). */
export const TOBACCO_WEST: P = [TOBACCO.x - 0.6, TOBACCO_FRONT - 0.35];
