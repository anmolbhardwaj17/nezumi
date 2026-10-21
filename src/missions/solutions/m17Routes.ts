import { climb, face, goto, jump, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { CONDUIT, COUNTER, GADOSHITA_ANCHORS, ROD, SEAT_P1, STAIR, stairCol, WIRE } from '../../world/regions/gadoshita/layout';
import { VENDING, VENDING_FRONT } from '../../world/regions/shotengai/layout';

/**
 * P3-033: M17's walks as autopilot steps (input only), shared by the solution and the headless tests (`m17Routes.test.ts`,
 * `cheeseReach.test.ts`). Under the tracks: gadoshita route A (regions.json gadoshita notes, layout.ts `ROUTES.A`): five
 * single jumps up the beer crate stair, the lantern wire (a rope) east through the grill smoke to the noren rod, the rod
 * over the counter's front, off its end onto the counter, along it to izakaya_counter. Route B's first legs (the conduit up
 * track pillar P1 onto its seat) for the seat's wedge. In the arcade: into a vending machine's pocket through its 9 cm slot.
 * Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const onTop = (h: number) => (w: World): boolean => grounded(w) && Math.abs(y(w) - h) < 0.05;
const xz = (name: string): P => {
  const a = GADOSHITA_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};

const SX = (STAIR.x0 + STAIR.x1) / 2;
/** The lane in front of the crate stair (route A's start), and the top crate's north end on the lantern wire's tie. */
export const CRATES: P = xz('beer_crates');
/** Up on the counter (the delivery's height). */
export const onCounter = onTop(COUNTER.top);
export const onStairTop = onTop(stairCol(STAIR.cols - 1).top);

/**
 * The crate stair: each column 0.4 m deep and 0.31 m higher than the last (over a Dobu-kai rat's hop): from the near edge
 * of the one below, a short run north and a held jump onto the next. Ends on the top crate at the wire's tie.
 */
export const crateStair = (): Step[] => {
  const steps: Step[] = [goto([SX, 2.4], { tol: 0.1, timeout: 20 }), goto(CRATES, { tol: 0.04, timeout: 10 }), face({ yaw: 0 })];
  for (let k = 0; k < STAIR.cols; k++) {
    const c = stairCol(k);
    const startZ = k === 0 ? CRATES[1] : stairCol(k - 1).z0 + 0.08;
    const up = onTop(c.top);
    steps.push(
      retry(
        [
          sneak(true),
          goto([SX, startZ], { tol: 0.03, timeout: 8 }),
          sneak(false),
          jump({ takeoff: [SX, startZ + (k === 0 ? 0.12 : 0.06)], toward: [SX, c.z0 + 0.22], hold: 0.3 }),
          waitUntil(`on crate ${k + 1}`, up, { timeout: 2 }),
        ],
        up,
        { tries: 3 },
      ),
    );
  }
  // On the top crate's north end, on the wire's tie; the camera east along the wire (a Weighty rat turning while it walks
  // swings wide off a 0.6 m crate: it turns on the spot first).
  steps.push(sneak(true), goto([SX, WIRE.z], { tol: 0.03, timeout: 8 }), face({ yaw: PI / 2 }), sneak(false));
  return steps;
};

/**
 * The lantern wire east (through the grill smoke, up to the noren rod), the rod over the counter's front, off its east end
 * onto the counter (a 0.8 m drop: the counter runs on under the rod's end), along it to izakaya_counter. `mid` runs on the
 * wire (a shot there).
 */
export const wireToCounter = (mid: Step[] = []): Step[] => [
  // Onto the wire sneaking (a line catches the feet only within 7 cm), then along it.
  sneak(true),
  goto([WIRE.xFlat + 0.15, WIRE.z], { tol: 0.06, timeout: 10 }),
  sneak(false),
  waitUntil('on the lantern wire', (w) => w.state().player?.mode === 'balance', { timeout: 2 }),
  goto([10.4, WIRE.z], { tol: 0.15, timeout: 30 }),
  ...mid,
  goto([ROD.x1 - 0.1, ROD.z], { tol: 0.1, timeout: 40 }),
  goto([ROD.x1 + 0.3, ROD.z], { tol: 0.1, timeout: 10 }),
  waitUntil('down on the counter', onCounter, { timeout: 4 }),
  sneak(true),
  goto(xz('izakaya_counter'), { tol: 0.08, timeout: 10 }),
  sneak(false),
];

/** Route B's first legs: from the track pillar's foot up the conduit (a pole) and the mantle onto P1's seat (2.3 m). */
export const onSeat = onTop(SEAT_P1.top);
export const pillarUp = (): Step[] => [
  goto(xz('track_pillar'), { tol: 0.05, timeout: 20 }),
  face({ yaw: PI / 2 }),
  retry([goto(xz('track_pillar'), { tol: 0.05, timeout: 8 }), face({ yaw: PI / 2 }), climb([CONDUIT.x + 0.2, CONDUIT.z], { timeout: 15 })], onSeat, { tries: 3 }),
];

/** Into vending machine `i`'s pocket through the slot under its kickplate (a squeeze), then `side` m along the pocket. */
export const intoVendingPocket = (i: number, side: number): Step[] => {
  const x = VENDING.xs[i] ?? 0;
  return [
    goto([x, VENDING_FRONT - 0.35], { tol: 0.05, timeout: 20 }),
    face({ yaw: 0 }),
    goto([x, VENDING_FRONT + 0.3], { tol: 0.05, timeout: 10 }),
    waitUntil('in the pocket', (w) => (w.pos()?.[2] ?? 0) > VENDING_FRONT + 0.2 && grounded(w), { timeout: 6 }),
    goto([x + side, VENDING_FRONT + 0.32], { tol: 0.05, timeout: 8 }),
  ];
};
