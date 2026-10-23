import { face, goto, jump, retry, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { BASKET, CABLE, JUNCTION_BOX, JUNCTION_CRATE, LINE, MACHINE, PARAPET_H, PIPE, PUMP_BOX, ROOF_C, ROOFTOPS_ANCHORS, STAIR, stairCol, TANK } from '../../world/regions/rooftops/layout';

/**
 * P4-027: M22's walks on the rooftops as autopilot steps (input only), shared by the solution and the headless tests
 * (`m22Routes.test.ts`). Route A (layout.ts ROUTES.A, "laundry lines and parapet pipes"): roof A round the hut to the
 * laundry roof, the basket under the canopy, the crate stair, the laundry line and the lagged pipe to the pump box and down
 * onto the machine room roof at Karasu's nest; the tank lid beside it; the cable bridge over the gust gap to roof C, its box
 * gutter, and back up the junction box onto the coping and over the cable. Each list starts where its first goto can walk
 * from and ends standing on its last point. The pickups, the gifts and the waits for crows and gusts are the solution's.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const at = (name: string): P => {
  const a = ROOFTOPS_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
/** Standing on a top `h` m high (on the floor mode, within 5 cm). */
export const onTop = (h: number, tol = 0.05) => (w: World): boolean => grounded(w) && Math.abs(y(w) - h) < tol;

/** The crate stair's lane (x) and its columns. */
export const STAIR_X = 1.9;
const COLS = [0, 1, 2, 3].map((k) => stairCol(k));
export const NEST: P = at('karasu_nest');
/** On the roof in front of the basket's south side, facing it (the ring on the laundry within the pickup reach). */
export const BASKET_FRONT: P = [BASKET.x, BASKET.z - BASKET.r - 0.07];
/** On the tank lid north of the bottle cap, facing it (south). */
export const CAP_FRONT: P = (() => {
  const c = at('tank_cap');
  return [c[0], c[1] + 0.15];
})();
/** On roof C east of the box gutter by the ball, facing it (west). */
export const BALL_FRONT: P = (() => {
  const b = at('gutter_ball');
  return [b[0] + 0.13, b[1]];
})();
/** The cable bridge's west end on the machine room roof (the wait for a clear crossing), its east end on roof C's coping. */
export const CABLE_WEST: P = [CABLE.x0 - 0.3, CABLE.z];
export const CABLE_EAST: P = [CABLE.x1 + 0.12, CABLE.z];
export const onMachineRoof = onTop(MACHINE.top);
export const onRoofC = (w: World): boolean => onTop(ROOF_C.y)(w) && (w.pos()?.[0] ?? 0) > ROOF_C.x0;
export const onCoping = (w: World): boolean => onTop(PARAPET_H.cWest, 0.04)(w) && (w.pos()?.[0] ?? 0) < ROOF_C.x0 + 0.25 && (w.pos()?.[0] ?? 0) > ROOF_C.x0 - 0.03;
export const onJunctionBox = onTop(JUNCTION_BOX.top);
/** On the pump box's top (level with the crate stair's top crate on roof A: told apart by x). */
export const onPumpBox = (w: World): boolean => onTop(PUMP_BOX.top)(w) && (w.pos()?.[0] ?? 0) > PUMP_BOX.x0 - 0.05 && (w.pos()?.[0] ?? 0) < PUMP_BOX.x1 + 0.05;

/** Beat 1: from ladder_top north along roof A's open east side, round the hut, to laundry_roof under the canopy. */
export const ladderToLaundry = (): Step[] => [goto([3.6, 2.2], { tol: 0.15, timeout: 20 }), goto([3.6, 8.5], { tol: 0.15, timeout: 25 }), goto('laundry_roof', { tol: 0.12, timeout: 10 })];

/** Under the canopy to the basket's front, facing it (north). */
export const laundryToBasket = (): Step[] => [goto([BASKET.x, 11.6], { tol: 0.12, timeout: 12 }), goto(BASKET_FRONT, { tol: 0.04, timeout: 10 }), face({ yaw: 0 })];

/**
 * The basket to the crate stair's foot and up its four columns (each 0.31 m higher: a short run and a full jump from the
 * column below's back half), onto the top crate on the laundry line by its post.
 */
export const basketToStairTop = (): Step[] => {
  const steps: Step[] = [goto([STAIR_X + 0.6, STAIR.z0 - 0.4], { tol: 0.1, timeout: 12 }), goto([STAIR_X, STAIR.z0 - 0.32], { tol: 0.04, timeout: 8 }), face({ yaw: 0 })];
  COLS.forEach((c, k) => {
    const from = k === 0 ? STAIR.z0 - 0.32 : (COLS[k - 1]?.z0 ?? 0) + 0.06;
    const takeoff = k === 0 ? STAIR.z0 - 0.2 : from + 0.06;
    const up = onTop(c.top, 0.04);
    steps.push(
      retry(
        [goto([STAIR_X, from], { tol: 0.03, timeout: 6, mode: 'sneak' }), jump({ takeoff: [STAIR_X, takeoff], toward: [STAIR_X, c.z0 + 0.22], hold: 0.3 }), waitUntil(`up on crate ${k + 1}`, up, { timeout: 2 })],
        up,
        { tries: 3 },
      ),
    );
  });
  steps.push(goto([STAIR_X, LINE.z], { tol: 0.03, timeout: 6, mode: 'sneak' }));
  return steps;
};

/**
 * East along the laundry line (between the sheets, under the canopy) and the lagged parapet pipe (under the shed's eave),
 * off its end onto the pump box, down its south side onto the machine room roof, to Karasu's nest.
 */
export const lineToNest = (): Step[] => [
  face({ yaw: PI / 2 }),
  goto([LINE.x1 - 0.2, LINE.z], { tol: 0.1, timeout: 25 }),
  // A dodge on the pump box (or a slip off the pipe's end) puts the rat on the machine room roof: it goes on from there.
  goto([PIPE.x1 + 0.15, LINE.z], { tol: 0.06, timeout: 25, until: onMachineRoof }),
  when((w) => !onMachineRoof(w), [waitUntil('on the pump box', onPumpBox, { timeout: 3 }), goto([(PUMP_BOX.x0 + PUMP_BOX.x1) / 2, PUMP_BOX.z0 - 0.4], { tol: 0.08, timeout: 6, until: onMachineRoof })]),
  waitUntil('down on the machine room roof', onMachineRoof, { timeout: 3 }),
  // Down west of the box (under the pipe): round its south west corner first.
  when((w) => (w.pos()?.[0] ?? 99) < PUMP_BOX.x0 && (w.pos()?.[2] ?? 0) > PUMP_BOX.z0 - 0.15, [goto([PUMP_BOX.x0 - 0.2, PUMP_BOX.z0 - 0.3], { tol: 0.1, timeout: 6 })]),
  goto(NEST, { tol: 0.08, timeout: 10 }),
];

/** The whole of route A from the laundry roof with the ring: the stair, the line, the pipe, the nest. */
export const basketToNest = (): Step[] => [...basketToStairTop(), ...lineToNest()];

/** From the nest south over the machine room roof onto the tank lid, to the bottle cap's front, facing it. */
export const nestToCap = (): Step[] => [goto([CAP_FRONT[0], TANK.z1 + 0.3], { tol: 0.1, timeout: 10 }), goto(CAP_FRONT, { tol: 0.04, timeout: 8 }), face({ yaw: PI })];

/** Back from the tank lid to the nest. */
export const capToNest = (): Step[] => [goto([CAP_FRONT[0], TANK.z1 + 0.3], { tol: 0.1, timeout: 10 }), goto(NEST, { tol: 0.08, timeout: 10 })];

/** From the nest to the cable bridge's west end, facing along it (east). */
export const nestToCable = (): Step[] => [goto(CABLE_WEST, { tol: 0.04, timeout: 10 }), face({ yaw: PI / 2 })];

/**
 * Over the cable bridge east (a balance line over the 3 m street gap) onto roof C's west coping, then down off it onto roof
 * C. `hold` stands the rat still while it holds (a gust: a still rat on a line holds, a walking one is thrown).
 */
export const cableEast = (hold?: (w: World) => boolean, ready?: (w: World) => boolean): Step[] => [
  goto([CABLE.x0 + 0.25, CABLE.z], { tol: 0.06, timeout: 8, ...(hold ? { holdWhile: hold } : {}) }),
  // Out over the street gap (no crow stoops there), short of the coping: `ready` holds the rat there (a clear sky).
  ...(ready ? [goto([CABLE.x1 - 0.2, CABLE.z], { tol: 0.06, timeout: 25, ...(hold ? { holdWhile: hold } : {}) }), waitUntil('a clear sky over the coping', ready, { timeout: 40 })] : []),
  // Onto the coping, then down off it east over the junction cabinet and its crate (drops of 0.28, 0.31 and 0.31 m) onto
  // roof C. A dodge or a strike on the coping puts the rat down on the cabinet, the crate or the roof: it goes on from there.
  goto([CABLE_EAST[0] - 0.04, CABLE.z], { tol: 0.06, timeout: 25, until: belowCoping, ...(hold ? { holdWhile: hold } : {}) }),
  goto([JUNCTION_CRATE.x1 + 0.3, CABLE.z], { tol: 0.1, timeout: 8 }),
  waitUntil('down on roof C', onRoofC, { timeout: 3 }),
];

/** On roof C to the box gutter's ball, facing it (west). */
export const toBall = (): Step[] => [goto([BALL_FRONT[0] + 0.15, BALL_FRONT[1]], { tol: 0.06, timeout: 8 }), goto(BALL_FRONT, { tol: 0.03, timeout: 6 }), face({ yaw: -PI / 2 })];

/** Roof C's floor east of the crate by the junction cabinet: the run up for the hops (west). */
export const BOX_RUNUP: P = [JUNCTION_CRATE.x1 + 0.34, CABLE.z];
export const onJunctionCrate = onTop(JUNCTION_CRATE.top);
/** Down off the coping onto the cabinet, the crate or roof C (a dodge or a crow's strike up there). */
export const belowCoping = (w: World): boolean => onRoofC(w) || onJunctionBox(w) || onJunctionCrate(w);
const BOX_MID = (JUNCTION_BOX.x0 + JUNCTION_BOX.x1) / 2;
/** `ready` (a clear sky: no crow can strike through the jump) held before a jump, when given. */
const holdFor = (ready: ((w: World) => boolean) | undefined, what: string): Step[] => (ready ? [waitUntil(`a clear sky for ${what}`, ready, { timeout: 40 })] : []);

/**
 * From roof C's floor east of the crate: a hop onto it (0.31 m), from the run up (a hop that slides off starts again).
 * `ready` is held just short of the run up (a dodge there rolls the rat off it; the run up is walked again after).
 */
export const crateHop = (ready?: (w: World) => boolean): Step[] => [
  retry(
    [
      goto([BOX_RUNUP[0] + 0.2, BOX_RUNUP[1]], { tol: 0.08, timeout: 8 }),
      ...holdFor(ready, 'the hop onto the crate'),
      goto(BOX_RUNUP, { tol: 0.03, timeout: 6, mode: 'sneak' }),
      jump({ takeoff: [JUNCTION_CRATE.x1 + 0.2, CABLE.z], toward: [(JUNCTION_CRATE.x0 + JUNCTION_CRATE.x1) / 2, CABLE.z], hold: 0.3 }),
      waitUntil('up on the crate', onJunctionCrate, { timeout: 2 }),
    ],
    onJunctionCrate,
    { tries: 3 },
  ),
];

/**
 * From the crate onto the junction cabinet (0.62 m): from where the hop landed (the cabinet's face a step ahead), a jump at
 * it with the stick on its top every tick (onto it, or the forepaws on its edge and a pull up), to its back by the parapet.
 */
export const cabinetHop = (ready?: (w: World) => boolean): Step[] => [...holdFor(ready, 'the jump onto the cabinet'), jump({ toward: [BOX_MID, CABLE.z], hold: 0.3, steerAir: true }), waitUntil('up on the junction cabinet', onJunctionBox, { timeout: 2 })];

/**
 * Back up from roof C west along the cable's line: a hop onto the crate (0.31 m), one onto the junction cabinet (0.62 m).
 * One retry over both: a hop that slides off the crate's side starts again from the run up.
 */
export const roofCToCabinet = (ready?: (w: World) => boolean): Step[] => [
  retry([when((w) => !onJunctionCrate(w), crateHop(ready)), when((w) => !onJunctionBox(w), cabinetHop(ready))], onJunctionBox, { tries: 4 }),
  // To the cabinet's back against the parapet (a jump from there catches the coping's edge: a pull up onto it).
  goto([JUNCTION_BOX.x0 + 0.1, CABLE.z], { tol: 0.03, timeout: 4, mode: 'sneak' }),
];

/**
 * From the cabinet's back a standing jump at the parapet onto the coping (0.28 m more: the forepaws catch its edge, a pull
 * up). `ready` is held first; the jump starts 0.1 m off the wall (a dodge into the parapet leaves the rat against it).
 */
export const cabinetToCoping = (ready?: (w: World) => boolean): Step[] => [
  // A jump at the parapet, the stick on the coping every tick: the forepaws catch its edge, the hang and the pull up (a stale
  // stick in a hang shimmies the rat along the ledge instead).
  retry(
    [
      ...holdFor(ready, 'the jump onto the coping'),
      goto([JUNCTION_BOX.x0 + 0.1, CABLE.z], { tol: 0.03, timeout: 4, mode: 'sneak' }),
      jump({ toward: [ROOF_C.x0 + 0.1, CABLE.z], hold: 0.3, steerAir: true }),
      waitUntil('up on the coping', onCoping, { timeout: 2 }),
    ],
    onCoping,
    { tries: 3 },
  ),
];

/** The way back up from roof C onto the coping, facing the cable. */
export const roofCToCoping = (): Step[] => [...roofCToCabinet(), face({ yaw: -PI / 2 }), ...cabinetToCoping()];

/** West over the cable bridge from the coping onto the machine room roof, to the nest (`hold` as `cableEast`). */
export const cableWest = (hold?: (w: World) => boolean): Step[] => [
  goto([CABLE.x1 - 0.25, CABLE.z], { tol: 0.06, timeout: 8, ...(hold ? { holdWhile: hold } : {}) }),
  goto([CABLE.x0 - 0.2, CABLE.z], { tol: 0.06, timeout: 25, ...(hold ? { holdWhile: hold } : {}) }),
  waitUntil('back on the machine room roof', onMachineRoof, { timeout: 3 }),
  goto(NEST, { tol: 0.08, timeout: 10 }),
];

// ---- The hidden cheese (cheeseReach.test.ts): detours off the job's roads ----------------------------------------------

const onFuton = onTop(0.56, 0.04);
/** From the laundry roof to the futon airing at the back (its east end): a jump at its edge from the rack's end, a pull up. */
export const futonUp = (): Step[] => [
  goto([7.9, 12.4], { tol: 0.1, timeout: 15 }),
  goto([7.62, 13.2], { tol: 0.04, timeout: 8 }),
  retry([goto([7.62, 13.2], { tol: 0.03, timeout: 8, mode: 'sneak' }), jump({ toward: [7.0, 13.2], hold: 0.3, steerAir: true }), waitUntil('on the futon', onFuton, { timeout: 2 })], onFuton, { tries: 3 }),
];
/** From the nest west over the machine room roof (south of its cable tray) and off its edge, a 2.3 m drop onto roof B. */
export const nestToRoofB = (): Step[] => [goto([12.6, 8.3], { tol: 0.1, timeout: 10 }), goto([11.9, 8.3], { tol: 0.1, timeout: 6 }), waitUntil('down on roof B', onTop(-1.4), { timeout: 4 }), goto([12.5, 7.2], { tol: 0.1, timeout: 10 })];
/** On roof C round to the antenna mast's north side, between its legs. */
export const toMastNorth = (): Step[] => [goto([21.4, 11.4], { tol: 0.08, timeout: 15 })];
