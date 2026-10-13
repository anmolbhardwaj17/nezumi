import { climb, face, goto, jump, optionally, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { AC1, AC2, AC4, BACK_ALLEY_ANCHORS, CRATE_TOP, CRATES, laundryAt, VENT_SILL } from '../../world/regions/back_alley/layout';
import { ALLEY, BIKES, RECYCLE_BIN, SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import { DENKI_MEET } from '../m05/data';

/**
 * P2-025: M05's walks as autopilot steps (input only), shared by the solution and the headless tests (`m05Routes.test.ts`).
 * The arcade part starts with M04's route A (m04Routes.ts: the drainpipe, the ramen awning, the lantern line, the drop onto
 * the tobacconist's cardboard); here is the rest of the arcade, route B of regions.json shotengai (the cans bin by a ledge
 * grab, the bicycle rack's steel rail, the alley mouth), and the back alley's route A over the flood (AC1, AC2, the laundry
 * line, AC4) with the crates past the sleeping cat to the vent. Each list starts where its first goto can walk from and ends
 * standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const x = (w: World): number => w.pos()?.[0] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const sgXZ = (name: string): P => {
  const a = SHOTENGAI_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const baXZ = (name: string): P => {
  const a = BACK_ALLEY_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};

// ---- The arcade, route B ------------------------------------------------------------------------------------------------

/** A run up at the cans bin along the rail's line, the take off 0.4 m short of its face, its lid. */
const RAIL_Z = BIKES.rail.z;
const BIN_RUN: P = [RECYCLE_BIN.x0 - 0.8, RAIL_Z];
const BIN_TAKEOFF: P = [RECYCLE_BIN.x0 - 0.4, RAIL_Z];
const BIN_TOP = sgXZ('b_bin_top');
/** Up on the bin's lid (0.62 m). */
export const onBin = (w: World): boolean => grounded(w) && y(w) > RECYCLE_BIN.h - 0.05 && x(w) > RECYCLE_BIN.x0 - 0.02;
/** Past the rail's far end, down on the tile. */
const RAIL_PAST: P = [BIKES.rail.x1 + 0.6, RAIL_Z];
/** The alley mouth: on the tile in front of the gap, then into it (the link). */
const MOUTH_OUT: P = [(ALLEY.x0 + ALLEY.x1) / 2, 3.35];
export const ALLEY_MOUTH = sgXZ('alley_mouth');

/**
 * Route B (beat 1), from the tobacconist's cardboard: east along the shop fronts to the cans bin, a full jump onto its lid (the
 * paws catch its edge, the pull up), off its east side onto the rail behind the parked bikes (a balance line), a sprint along
 * it, the drop off its end, along the shop fronts to the alley mouth and into it. All of it on the arcade's south side, outside
 * the sweeper's cone and his hose's reach. `mid` runs on the rail (a shot).
 */
export const routeBToAlley = (mid: Step[] = []): Step[] => [
  goto([RECYCLE_BIN.x0 - 1.4, RAIL_Z - 0.25], { tol: 0.1, timeout: 20 }),
  goto(BIN_RUN, { tol: 0.05, timeout: 15 }),
  face({ yaw: PI / 2 }),
  retry(
    [
      optionally([waitUntil('down on the tile', (w) => y(w) < 0.05, { timeout: 0.2 }), goto(BIN_RUN, { tol: 0.05, timeout: 15 })]),
      jump({ takeoff: BIN_TAKEOFF, toward: BIN_TOP, hold: 0.28 }),
      // A grab pulls up by itself while the stick still pushes at the bin; a full landing on the lid is fine too.
      goto(BIN_TOP, { tol: 0.06, timeout: 6 }),
      waitUntil('up on the bin', onBin, { timeout: 4 }),
    ],
    onBin,
    { tries: 4 },
  ),
  // Off the lid's east edge onto the rail's start (the line catches the feet), then along it at a sprint and off its end.
  sneak(true),
  goto([RECYCLE_BIN.x1 - 0.06, RAIL_Z], { tol: 0.03, timeout: 8 }),
  sneak(false),
  retry(
    [
      goto([BIKES.rail.x0 + 0.5, RAIL_Z], { tol: 0.08, timeout: 10 }),
      waitUntil('on the rail', (w) => w.state().player?.mode === 'balance' || (w.pos()?.[0] ?? 0) > BIKES.rail.x0 + 0.3, { timeout: 2 }),
    ],
    (w) => (w.pos()?.[0] ?? 0) > BIKES.rail.x0 + 0.3,
    { tries: 2 },
  ),
  ...mid,
  goto(RAIL_PAST, { tol: 0.12, timeout: 20, mode: 'sprint' }),
  waitUntil('down on the tile past the rail', (w) => grounded(w) && y(w) < 0.05, { timeout: 4 }),
  goto(MOUTH_OUT, { tol: 0.1, timeout: 15 }),
  goto(ALLEY_MOUTH, { tol: 0.1, timeout: 15 }),
];

// ---- The back alley, route A and the crates ---------------------------------------------------------------------------------

/** On AC1's top (0.7), AC2's (1.4), AC4's (1.4), the crates (0.726), the vent's ledge (0.64). */
export const onAc1 = (w: World): boolean => grounded(w) && Math.abs(y(w) - AC1.y1) < 0.05;
export const onAc2 = (w: World): boolean => grounded(w) && Math.abs(y(w) - AC2.y1) < 0.05 && x(w) > AC2.x0 - 0.02;
export const onAc4 = (w: World): boolean => grounded(w) && Math.abs(y(w) - AC4.y1) < 0.05 && x(w) > AC4.x0 - 0.05;
export const onCrates = (w: World): boolean => grounded(w) && Math.abs(y(w) - CRATE_TOP) < 0.05 && x(w) > CRATES.x0 - 0.02;
export const onSill = (w: World): boolean => grounded(w) && Math.abs(y(w) - VENT_SILL.top) < 0.04 && x(w) > VENT_SILL.x0 - 0.02;
const balancing = (w: World): boolean => w.state().player?.mode === 'balance';

const A1 = baXZ('a_ac1');
const A1_TOP = baXZ('a_ac1_top');
const LINE_START = baXZ('a_line_start');
/** A point on the line where it already lies on AC4's top, and the unit's top a step off the line's end. */
const LINE_ON_AC4: P = [laundryAt(0.94)[0], laundryAt(0.94)[2]];
export const AC4_TOP = baXZ('a_ac4_top');
const LINE_MID: P = [laundryAt(0.5)[0], laundryAt(0.5)[2]];

/**
 * Route A over the flood (beat 2), from arcade_back: climb AC1's coil guard, mantle, sneak across its steel top, climb AC2's
 * side, mantle, onto the laundry line at its start (the walk on steers along it), balance across the alley over the water to
 * where it lies on AC4's top, step off onto AC4. Sneaks on the steel tops. `mid` runs on the line (a shot).
 */
export const routeOverFlood = (mid: Step[] = []): Step[] => [
  goto([A1[0] - 0.25, A1[1] + 0.15], { tol: 0.05, timeout: 20 }),
  retry([goto(A1, { tol: 0.03, timeout: 10 }), face({ yaw: PI / 2 }), climb([AC1.x0 + 0.45, A1[1]], { timeout: 12 })], onAc1, { tries: 3 }),
  sneak(true),
  goto(A1_TOP, { tol: 0.03, timeout: 10 }),
  sneak(false),
  retry([face({ yaw: PI / 2 }), goto(A1_TOP, { tol: 0.04, timeout: 6 }), climb([AC2.x0 + 0.45, A1_TOP[1]], { timeout: 12 })], onAc2, { tries: 3 }),
  sneak(true),
  goto(LINE_START, { tol: 0.04, timeout: 10 }),
  sneak(false),
  retry([goto(LINE_MID, { tol: 0.12, timeout: 30 })], (w) => balancing(w) || (w.pos()?.[2] ?? -9) > LINE_MID[1] - 0.2, { tries: 2 }),
  ...mid,
  sneak(true),
  goto(LINE_ON_AC4, { tol: 0.06, timeout: 30 }),
  goto(AC4_TOP, { tol: 0.05, timeout: 10 }),
  sneak(false),
  waitUntil('on AC4', onAc4, { timeout: 4 }),
];

/** AC4's north edge (the rat walks off it east onto the crates' front), the crates' front edge (the lane past the cat). */
const AC4_EDGE: P = [AC4.x1 - 0.12, CRATES.z0 + 0.2];
const LANE_Z = CRATES.z0 + 0.075;
const LANE_W: P = [CRATES.x0 + 0.14, LANE_Z];
const LANE_E: P = [CRATES.x1 - 0.05, LANE_Z];
const SILL_IN: P = [VENT_SILL.x0 + 0.12, LANE_Z + 0.02];
/** On the ledge a step north west of Haru's meeting spot: the last step goes south, so she ends up facing the vent. */
const MEET_IN: P = [DENKI_MEET[0] - 0.02, VENT_SILL.z0 + 0.06];
export const MEET: P = [DENKI_MEET[0], DENKI_MEET[2]];

/**
 * The cat (beat 3), from AC4's top, sneaking all the way: to its north edge, off it east (a 0.67 m drop onto the crates'
 * cardboard), to the front edge of the stack and along it past the cat curled against the wall (its body 15 cm away), down
 * onto the vent's ledge and to Denki's side of the vent. `mid` runs on the crates before the lane (a shot).
 */
export const cratesPastCat = (mid: Step[] = []): Step[] => [
  sneak(true),
  goto(AC4_EDGE, { tol: 0.04, timeout: 10 }),
  // No camera turn on the unit's edge (the ledge overlook turns the view there, P2-163): the walk steers east by itself.
  retry([goto([CRATES.x0 + 0.12, AC4_EDGE[1]], { tol: 0.06, timeout: 8 }), waitUntil('down on the crates', onCrates, { timeout: 3 })], onCrates, { tries: 2 }),
  ...mid,
  sneak(true),
  goto(LANE_W, { tol: 0.04, timeout: 10 }),
  goto(LANE_E, { tol: 0.04, timeout: 15 }),
  goto(SILL_IN, { tol: 0.05, timeout: 8 }),
  waitUntil('down on the vent ledge', onSill, { timeout: 3 }),
  goto(MEET_IN, { tol: 0.04, timeout: 8 }),
  goto(MEET, { tol: 0.03, timeout: 8 }),
  sneak(false),
];
