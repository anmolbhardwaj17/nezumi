import { climb, face, goto, jump, retry, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { ROOF_LADDER } from '../../world/regions/back_alley/layout';
import { C_AC, C_BLOCK, C_PIPE, EAST_ANCHORS, MAZE_TANKS, N_COPING, OUT_AC, OUT_AC_Z, PLANK, SILL_X0, WIN_AC } from '../../world/regions/rooftops/eastLayout';
import { CABLE, JUNCTION_CRATE, LINE, PARAPET, ROOF_C, ROOF_D, STAIR_TOP } from '../../world/regions/rooftops/layout';
import { CABLE_WEST, onMachineRoof, onRoofC, STAIR_X } from './m22Routes';

/**
 * P4-031: M27's walks as autopilot steps (input only), shared by the solution and the headless tests (`m27Routes.test.ts`,
 * `cheeseReach.test.ts`). The alley: the walk back to the roof ladder and its climb (the link fires on the wall's top). The
 * rooftops: route A from ladder_top to roof C is M22's (`m22Routes.ts`); east route C from the antenna over the crossing board,
 * up the breeze block and the outdoor unit onto roof D's north coping, down onto the first outdoor unit over the street canyon,
 * the lagged lines along the canyon (Mori 7.6 m below), up the second line's bend onto the corner, south onto the window unit
 * and the double jump across the slot onto Mori's sill. The way back (P6-080): a sneak along the plank the script lays from the
 * sill's edge to the window unit (`plankBack`; the old double jump back, `sillToUnit`, still works), off the unit's south end
 * onto roof D, to the vent behind it. Each list starts where its first goto can walk from and ends standing
 * on its last point. The waits on Mori (the tail meter) are the solution's.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const x = (w: World): number => w.pos()?.[0] ?? 0;
const mode = (w: World): string | undefined => w.state().player?.mode;
const grounded = (w: World): boolean => mode(w) === 'ground';
/** Standing on a top `h` m high (on the floor mode, within `tol`). */
export const onTop = (h: number, tol = 0.04) => (w: World): boolean => grounded(w) && Math.abs(y(w) - h) < tol;

const at = (name: string): P => {
  const a = EAST_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};

// ---- The back alley ------------------------------------------------------------------------------------------------------

/** Up on the alley's floor (over the street's 12 cm curb). */
export const onAlleyFloor = (w: World): boolean => grounded(w) && y(w) > -0.03 && x(w) < 24.05;
/** From street_end over the curb onto the alley's floor (a 12 cm step: a hop). */
export const curbUp = (): Step[] => [
  // A short run at it and a full jump pressed on position (a standing hop can come down on the curb's face).
  retry(
    [goto([24.45, 0.15], { tol: 0.05, timeout: 4, mode: 'sneak' }), face({ yaw: -PI / 2 }), jump({ toward: [23.5, 0.15], takeoff: [24.25, 0.15], hold: 0.3, steerAir: true }), waitUntil('up on the alley floor', onAlleyFloor, { timeout: 2 })],
    onAlleyFloor,
    { tries: 4 },
  ),
];

/** The floor in front of the roof ladder (alley frame), facing the wall. */
export const LADDER_FOOT: P = [ROOF_LADDER.x, -1.12];

/** From anywhere on the alley's floor east to the roof ladder's foot (along the alley's middle, then in to the wall). */
export const toLadder = (): Step[] => [goto([ROOF_LADDER.x, -0.2], { tol: 0.12, timeout: 25 }), goto(LADDER_FOOT, { tol: 0.06, timeout: 8 }), face({ yaw: PI })];

/** Up the roof ladder (a climb up the wall behind its rungs): the link to the rooftops fires on the wall's top. */
export const ladderUp = (): Step[] => [climb([ROOF_LADDER.x, -1.6], { timeout: 40 })];

// ---- Rooftops: route A's laundry line ------------------------------------------------------------------------------------

const balancing = (w: World): boolean => mode(w) === 'balance';
/**
 * On the crate stair's top crate onto the laundry line (it runs over the crate 5 mm up): a short sneak north onto its line
 * until the feet snap onto it (a hop that landed short of the line, then a walk east, steps off the crate's side instead).
 */
export const ontoLaundryLine = (): Step[] => [
  retry(
    [
      when((w) => !onTop(STAIR_TOP, 0.05)(w), [waitUntil('on the top crate', onTop(STAIR_TOP, 0.05), { timeout: 1 })]),
      goto([STAIR_X - 0.05, LINE.z - 0.1], { tol: 0.03, timeout: 4, mode: 'sneak' }),
      goto([STAIR_X - 0.05, LINE.z], { tol: 0.015, timeout: 4, mode: 'sneak' }),
      face({ yaw: PI / 2 }),
      goto([STAIR_X + 0.18, LINE.z], { tol: 0.02, timeout: 4, mode: 'sneak', until: balancing }),
      waitUntil('on the laundry line', balancing, { timeout: 1 }),
    ],
    balancing,
    { tries: 3 },
  ),
];

// ---- Rooftops: the cable bridge (P4-053) ----------------------------------------------------------------------------------

const gustZone = (w: World) => w.gusts()?.zones.find((z) => z.id === 'gust_cable_gap') ?? null;
/** Seconds to the cable gap's next gust warning (0 in a warning or a gust; Infinity with no gusts). */
const toNextGust = (w: World): number => {
  const g = gustZone(w);
  if (!g) return Infinity;
  return g.phase === 'quiet' ? g.nextWarning - (w.gusts()?.clock ?? 0) : 0;
};
/**
 * The cable gap's gust is on or about to be (a warning, a push, or 0.35 s before the warning) while the rat is on the line,
 * or on the floor at its west end (stepping on). Never on the coping at its east end: the rat walks on off the line and out
 * of the gust's box (a stop there, then a step back, was the P4-053 fall).
 */
export const cableGust = (w: World): boolean => {
  const p = w.pos();
  if (!p || !gustZone(w)) return false;
  const m = mode(w);
  if (m !== 'balance' && !(m === 'ground' && p[0] > CABLE.x0 - 0.35 && p[0] < CABLE.x0 + 0.2)) return false;
  return toNextGust(w) < 0.35;
};
/** A gust just blew past: the quiet ahead is at least `s` seconds (a gust comes every 6 to 9 s: 3 to 6 s of quiet). */
export const quietFor = (s: number) => (w: World): boolean => toNextGust(w) > s;

/** At the cable's west end on the machine room roof, on the line's line (z) and still: ready to step on. */
const atCableWest = (w: World): boolean => onMachineRoof(w) && Math.abs(x(w) - CABLE_WEST[0]) < 0.06 && Math.abs((w.pos()?.[2] ?? 0) - CABLE.z) < 0.025;

/**
 * Over the cable bridge east onto roof C (P4-053: M27's own crossing; M22's `cableEast` keeps its crow waits). From
 * CABLE_WEST: a quiet window, the rat lined up on the line, a sneak onto it (a sneaking rat on a line holds through a gust,
 * moving or not; it also stands still through each one), then one sneak east off the line's end over the coping, down the
 * junction cabinet and its crate onto roof C. That goto never stops on the coping: a stop past its middle on a slow frame,
 * then a Weighty turn back west, walked the rat off the coping's west edge into the street canyon.
 */
export const cableToRoofC = (): Step[] => [
  retry(
    [
      when((w) => !atCableWest(w), [goto(CABLE_WEST, { tol: 0.03, timeout: 6, mode: 'sneak' })]),
      face({ yaw: PI / 2 }),
      waitUntil('lined up at the cable', atCableWest, { timeout: 2 }),
      waitUntil('a gust to blow past', quietFor(3), { timeout: 40 }),
      goto([CABLE.x0 + 0.25, CABLE.z], { tol: 0.06, timeout: 10, mode: 'sneak', holdWhile: cableGust, until: balancing }),
      waitUntil('on the cable', balancing, { timeout: 2 }),
    ],
    balancing,
    { tries: 3 },
  ),
  goto([JUNCTION_CRATE.x1 + 0.3, CABLE.z], { tol: 0.1, timeout: 40, mode: 'sneak', holdWhile: cableGust }),
  waitUntil('down on roof C', onRoofC, { timeout: 3 }),
];

// ---- Rooftops: east route C -----------------------------------------------------------------------------------------------

/** The east coping's middle line (x). */
const EC_X = ROOF_D.x1 - PARAPET.t / 2;
/** The crossing board's line (z) and the north coping's middle line, the canyon lines' line. */
const PZ = PLANK.z;
const CZ = (N_COPING.z0 + N_COPING.z1) / 2;
const LZ = C_PIPE.z;
/** The breeze block's lane (x): the three hops north from roof D's floor onto the coping. */
const HOP_X = (C_BLOCK.x0 + C_BLOCK.x1) / 2;
/** Mori's sill (the middle of the window) and the window unit's run up line (z). */
export const SILL: P = at('mori_window');
export const SILL_Z = SILL[1];

export const onRoofD = (w: World): boolean => onTop(0, 0.05)(w) && x(w) > 26.4 && x(w) < 37.1;
export const onBlock = onTop(C_BLOCK.top);
export const onCAc = onTop(C_AC.top);
export const onCoping = (w: World): boolean => onTop(N_COPING.top, 0.04)(w) && (w.pos()?.[2] ?? 0) > N_COPING.z0 - 0.05;
/** On the first outdoor unit's sun board over the canyon. */
export const onOutAc1 = (w: World): boolean => onTop(OUT_AC_Z.top, 0.04)(w) && x(w) > OUT_AC[0].x0 - 0.05 && x(w) < OUT_AC[0].x1 + 0.05;
/** Out over the canyon (a unit, a line): the street below in view. */
export const overCanyon = (w: World): boolean => (w.pos()?.[2] ?? 0) > N_COPING.z1 + 0.01 && y(w) > OUT_AC_Z.top - 0.08;
export const onWinAc = onTop(WIN_AC.top);
export const onSill = (w: World): boolean => onTop(1.12, 0.04)(w) && x(w) > SILL_X0 - 0.02;

/** From the antenna north east across roof C to the board's west end, facing east (the street gap 7.6 m down). */
export const antennaToPlank = (): Step[] => [goto([ROOF_C.x1 - 0.9, PZ], { tol: 0.06, timeout: 20 }), goto([ROOF_C.x1 - 0.5, PZ], { tol: 0.03, timeout: 6, mode: 'sneak' }), face({ yaw: PI / 2 })];

/** Over the crossing board (a straight line: a step off is a 7.6 m fall) onto roof D, to the breeze block's front. */
export const overPlank = (): Step[] => [
  goto([PLANK.x1 + 0.45, PZ], { tol: 0.06, timeout: 20, mode: 'sneak' }),
  waitUntil('on roof D', onRoofD, { timeout: 3 }),
  goto([HOP_X, C_BLOCK.z0 - 0.25], { tol: 0.03, timeout: 8, mode: 'sneak' }),
  face({ yaw: 0 }),
];

/**
 * One hop north from the level the rat stands on (`on`) up onto the next top (`h` m high): back off to `back` (z, 0.2 m south
 * of the face: the rat walks north again, so it faces the hop whatever a miss left it facing), sneak in to `stand` (z, at the
 * face), turn the camera north, and a standing hop at a point just past the edge (`land`, z) with the stick held through the
 * hang and let go as the pull up starts (`pullUp`: the rat stops where the mantle puts it). Played only while the rat is on
 * `on`, so a try that missed starts again from wherever the miss left it. Every point is on HOP_X, south of the north
 * parapet's inner face: no step ever walks toward the canyon.
 */
const hopNorth = (on: (w: World) => boolean, back: number, stand: number, land: number, h: number, what: string): Step =>
  when(on, [
    goto([HOP_X, back], { tol: 0.04, timeout: 5, mode: 'sneak' }),
    goto([HOP_X, stand], { tol: 0.03, timeout: 4, mode: 'sneak' }),
    face({ yaw: 0 }),
    waitUntil(`still at the face of ${what}`, (w) => grounded(w) && Math.abs(x(w) - HOP_X) < 0.05, { timeout: 2 }),
    jump({ toward: [HOP_X, land], hold: 0.26, pullUp: true }),
    waitUntil(`up on ${what}`, onTop(h), { timeout: 2 }),
  ]);

/** Roof D's floor in front of the breeze block (the lane south of it). */
const atBlockFoot = (w: World): boolean => onRoofD(w) && Math.abs(x(w) - HOP_X) < 0.6 && Math.abs((w.pos()?.[2] ?? 0) - C_BLOCK.z0) < 0.8;

/**
 * The breeze block, the outdoor unit's lid and the north coping: three standing hops north, each from the face of the next
 * top (a hop from 0.25 m out comes down short of the block: a standing jump carries about 6 cm), each caught by the forepaws
 * and pulled up. One retry around the three: a miss replays from the level the rat is on.
 */
export const upToCoping = (): Step[] => [
  retry(
    [
      hopNorth(atBlockFoot, C_BLOCK.z0 - 0.25, C_BLOCK.z0 - 0.05, C_BLOCK.z0 + 0.1, C_BLOCK.top, 'the breeze block'),
      hopNorth(onBlock, C_BLOCK.z0 + 0.12, C_BLOCK.z1 - 0.03, C_AC.z0 + 0.1, C_AC.top, "the outdoor unit's lid"),
      hopNorth(onCAc, C_AC.z0 + 0.08, N_COPING.z0 - 0.07, N_COPING.z0 + 0.08, N_COPING.top, 'the north coping'),
    ],
    onCoping,
    { tries: 4 },
  ),
];

/** East along the coping (sneaking), then down north onto the first outdoor unit hung over the canyon. */
export const copingToUnit = (): Step[] => [
  // A short sneak first: the turn east on the 0.22 m coping is made at a creep (a Weighty turn while walking swings wide).
  goto([HOP_X + 0.25, CZ], { tol: 0.04, timeout: 6, mode: 'sneak' }),
  goto([OUT_AC[0].x0 + 0.07, CZ], { tol: 0.04, timeout: 15, mode: 'sneak' }),
  goto([OUT_AC[0].x0 + 0.35, LZ], { tol: 0.05, timeout: 5, mode: 'sneak' }),
  waitUntil('down on the first outdoor unit', onOutAc1, { timeout: 3 }),
];

/** East along the lagged lines over the canyon to `toX` (on a line or a unit), sneaking. */
export const alongLines = (toX: number, holdWhile?: (w: World) => boolean): Step[] => [goto([toX, LZ], { tol: 0.06, timeout: 40, mode: 'sneak', ...(holdWhile ? { holdWhile } : {}) })];

/** Off the second line's end up its bend onto the corner of the copings (the stick straight on), then onto the window unit. */
export const bendToWindowUnit = (): Step[] => [
  goto([EC_X + 0.05, LZ], { tol: 0.05, timeout: 8, until: (w) => grounded(w) && y(w) > N_COPING.top - 0.04 }),
  waitUntil('on the corner of the copings', onTop(N_COPING.top), { timeout: 3 }),
  goto([EC_X, 13.88], { tol: 0.03, timeout: 4, mode: 'sneak' }),
  goto([EC_X, 13.53], { tol: 0.03, timeout: 4, mode: 'sneak' }),
  retry(
    [
      when((w) => !onTop(N_COPING.top)(w), [goto([EC_X, 13.53], { tol: 0.04, timeout: 4, mode: 'sneak' })]),
      jump({ toward: [WIN_AC.x1 - 0.2, 13.2], hold: 0.26, steerAir: true }),
      waitUntil('up on the window unit', onWinAc, { timeout: 2 }),
    ],
    onWinAc,
    { tries: 3 },
  ),
];

/** On the window unit's west side, facing the lit window across the slot (the run up). */
export const WIN_RUNUP: P = [WIN_AC.x0 + 0.1, SILL_Z];
export const toRunUp = (): Step[] => [goto(WIN_RUNUP, { tol: 0.03, timeout: 5, mode: 'sneak' }), face({ yaw: PI / 2 })];

/** A sprint across the sun board and a double jump over the 1.2 m slot onto the sill. */
export const jumpToSill = (): Step[] => [
  retry(
    [
      when((w) => !onWinAc(w), [waitUntil('back on the window unit', onWinAc, { timeout: 1 })]),
      goto(WIN_RUNUP, { tol: 0.03, timeout: 5, mode: 'sneak' }),
      face({ yaw: PI / 2 }),
      jump({ toward: SILL, takeoff: [WIN_AC.x1 - 0.06, SILL_Z], sprint: true, hold: 0.25, double: 0.33, doubleHold: 0.1, steerAir: true, paced: true }),
      waitUntil("on Mori's sill", onSill, { timeout: 2 }),
    ],
    onSill,
    { tries: 2 },
  ),
];

/** The whole of route C from the antenna to the sill (no waits): for the headless test. */
export const routeC = (): Step[] => [...antennaToPlank(), ...overPlank(), ...upToCoping(), ...copingToUnit(), ...alongLines(C_PIPES_END - 0.12), ...bendToWindowUnit(), ...toRunUp(), ...jumpToSill()];

/** Where the second canyon line ends (x) before its bend over the corner. */
export const C_PIPES_END = 36.32;

/** The back of the sill (against the panes), facing west over the slot: the run up for the way back. */
export const SILL_BACK: P = [SILL_X0 + 0.28, SILL_Z];
/** The window unit's top where the jump back lands (its east half), and the vent behind it on roof D (out of the window's view). */
export const UNIT_LAND: P = [WIN_AC.x0 + 0.35, 13.05];
export const VENT: P = at('m27_vent');

/**
 * Back from the sill: a sprint from the panes and a double jump west over the slot; the forepaws catch the window unit's edge
 * and the held stick pulls up onto it (the sill's 0.3 m is too short a run up to land on top).
 */
export const sillToUnit = (): Step[] => [
  retry(
    [
      goto(SILL_BACK, { tol: 0.03, timeout: 4, mode: 'sneak' }),
      face({ yaw: -PI / 2 }),
      jump({ toward: UNIT_LAND, takeoff: [SILL_X0 + 0.06, SILL_Z], sprint: true, hold: 0.25, double: 0.35, doubleHold: 0.1, steerAir: true, paced: true }),
      waitUntil('over the slot', (w) => onWinAc(w) || onEastCoping(w), { timeout: 2 }),
    ],
    (w) => onWinAc(w) || onEastCoping(w),
    { tries: 2 },
  ),
  // A shorter flight lands on the east coping's strip by the unit (its spikes' base): a hop west up onto the unit's top.
  retry([when(onEastCoping, [jump({ toward: UNIT_LAND, hold: 0.2, steerAir: true })]), waitUntil('up on the window unit', onWinAc, { timeout: 2 })], onWinAc, { tries: 3 }),
];

/** From the sill's middle onto the plank's east end. The first step of `plankBack`. */
export const toPlankEnd = (): Step[] => [goto([SILL_X0 + 0.02, SILL_Z], { tol: 0.04, timeout: 4, mode: 'sneak' })];
/**
 * P7-179: a short step west on the sill after the reveal: the rat turns from the window to the way out (the sill's camera
 * hint goes live and Denki pushes the plank over). `plankFromEnd` walks on from there (a precise stop 5 cm off the plank's
 * end at its 2.5 cm lip stalled; the long walk does not).
 */
export const turnFromWindow = (until?: (w: World) => boolean): Step[] => [goto([SILL_X0 + 0.09, SILL_Z], { tol: 0.03, timeout: 3, mode: 'sneak', ...(until ? { until } : {}) })];
/** P7-179: the rest of `plankBack`, from the plank's east end. */
export const plankFromEnd = (): Step[] => [
  goto(UNIT_LAND, { tol: 0.05, timeout: 10, mode: 'sneak' }),
  waitUntil('up on the window unit', onWinAc, { timeout: 2 }),
];
/**
 * P6-080: back from the sill over the plank (no jump): a sneak west along its middle line from the sill's middle onto the window
 * unit's top past the plank's foot, where the jump back used to land.
 */
export const plankBack = (): Step[] => [...toPlankEnd(), ...plankFromEnd()];

/** On the east coping by the window unit (the spike strip's base, 1.0 to 1.06 m), between the slot and the unit. */
export const onEastCoping = (w: World): boolean => grounded(w) && y(w) > 0.92 && y(w) < 1.1 && x(w) > WIN_AC.x1 - 0.02 && x(w) < ROOF_D.x1 + 0.05;

/** Off the window unit's south end onto roof D, to the vent behind it. */
export const unitToVent = (): Step[] => [goto([UNIT_LAND[0], WIN_AC.z0 + 0.12], { tol: 0.05, timeout: 5, mode: 'sneak' }), goto([VENT[0], VENT[1]], { tol: 0.08, timeout: 8, mode: 'sneak', until: (w) => onRoofD(w) && (w.pos()?.[2] ?? 99) < WIN_AC.z0 - 0.1 }), goto(VENT, { tol: 0.08, timeout: 8, mode: 'sneak' })];

// ---- Hidden cheese detours (cheeseReach.test.ts) --------------------------------------------------------------------------

/** From roof D's floor by the breeze block south into the laundry maze, under the sheets, to the north west tank's stand. */
export const toMazeTank = (): Step[] => {
  const nw = MAZE_TANKS[2] ?? { x: 28.75, z: 10.6 };
  return [goto([29.6, 12.2], { tol: 0.1, timeout: 12 }), goto([nw.x + 0.9, nw.z], { tol: 0.08, timeout: 12 })];
};

