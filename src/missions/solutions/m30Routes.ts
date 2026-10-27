import { climb, dodge, face, goto, retry, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { CATWALK, CW_LEG, EAST_ANCHORS, FEED, NEON_TOP, PLANK } from '../../world/regions/rooftops/eastLayout';
import { ROOF_D } from '../../world/regions/rooftops/layout';
import { CHEESE } from '../m30/data';

/**
 * P4-034: M30's walks on roof D as autopilot steps (input only), shared by the solution and the headless tests
 * (`m30Routes.test.ts`, `cheeseReach.test.ts`). The way to roof D (the cable bridge, roof C, the board) is M27's
 * (`m27Routes.ts`). Phase 1: down roof D's west side to the laundry maze's west gap, a dodge roll away from the white cat on
 * his wiggle. Phase 2: through the gap and under the sheets into the north east cell, out of his sight. Phase 3: out of the
 * maze to the catwalk's west leg, up it, along the grating to the feed cable's gland, up the cable onto the sign's top and to
 * the stay's clamp (east route D). Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const mode = (w: World): string | undefined => w.state().player?.mode;
const grounded = (w: World): boolean => mode(w) === 'ground';
/** Standing on a top `h` m high (on the floor mode, within `tol`). */
export const onTop = (h: number, tol = 0.05) => (w: World): boolean => grounded(w) && Math.abs(y(w) - h) < tol;
const at = (name: string): P => {
  const a = EAST_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};

export const onRoofD = (w: World): boolean => onTop(0, 0.05)(w) && (w.pos()?.[0] ?? 0) > ROOF_D.x0 && (w.pos()?.[0] ?? 0) < ROOF_D.x1;
export const onCatwalk = onTop(CATWALK.top, 0.05);
export const onSignTop = (w: World): boolean => grounded(w) && y(w) > NEON_TOP - 0.06;

/** The white cat in his pounce's tell (or its leap) close by: roll now. */
export const pouncing = (w: World): boolean => {
  const s = w.shiro?.();
  return !!s && s.state === 'pounce' && (s.ratDist ?? 99) < 3;
};
/** The pounce is over (landed, missed, or no cat): the stick may steer again. */
const pounceOver = (w: World): boolean => {
  const s = w.shiro?.();
  return !s || s.state !== 'pounce';
};
/** Roof D's floor a roll may end on: inside its parapets, clear of the board's break in the west parapet. */
const safeRoll = (q: P): boolean => q[0] > ROOF_D.x0 + 0.5 && q[0] < ROOF_D.x1 - 0.5 && q[1] > 0.5 && q[1] < ROOF_D.z1 - 0.5 && !(q[0] < ROOF_D.x0 + 1.2 && q[1] > 11.9);
/**
 * Where to roll: square to the line from him to the rat (his leap is aimed where the rat goes), on the side that stays on
 * open roof; straight away from him when neither side does.
 */
export const rollTarget = (w: World): P | null => {
  const s = w.shiro?.();
  const p = w.pos();
  if (!s || !p) return null;
  const dx = p[0] - s.pos[0];
  const dz = p[2] - s.pos[2];
  const l = Math.hypot(dx, dz) || 1;
  const ux = dx / l;
  const uz = dz / l;
  const sides: P[] = [[p[0] - uz, p[2] + ux], [p[0] + uz, p[2] - ux]];
  // The side toward the maze's middle first (more room), then the other.
  sides.sort((a, b) => Math.hypot(a[0] - 31.4, a[1] - 8.2) - Math.hypot(b[0] - 31.4, b[1] - 8.2));
  const ok = sides.find((q) => safeRoll([p[0] + (q[0] - p[0]) * 0.8, p[1] + (q[1] - p[1]) * 0.8]));
  return ok ?? [p[0] + ux, p[2] + uz];
};
/** A roll square to him when he is in the tell, then still until his leap lands. */
export const dodgeShiro = (): Step => when(pouncing, [dodge({ toward: rollTarget, until: pounceOver, timeout: 2 })]);

/** The maze's west line (x): west of it the rat is outside the maze. */
const MAZE_X = 28.75;
/** The maze's west gap, a point just inside it, and the north east cell's corner behind the cross line's sheets. */
export const GATE: P = at('m30_maze_gate');
export const IN_GATE: P = [29.25, 8.6];
export const DEEP: P = at('m30_maze_deep');
/** Off the board (the cross objective's spot) and down roof D's west side to the north west tank. */
export const ENTRY: P = at('m30_d_entry');
export const WEST_SIDE: P = [27.35, 9.6];

/** From the board's east end onto roof D at the cross objective's spot. */
export const plankToEntry = (): Step[] => [goto([PLANK.x1 + 0.45, PLANK.z], { tol: 0.08, timeout: 20, mode: 'sneak' }), goto(ENTRY, { tol: 0.1, timeout: 8 })];

/**
 * Phase 1: down the west side and into the maze's west gap, a dodge on each pounce's tell (each leg ends early on one and
 * is walked again). Done once the rat is inside the maze or phase 1 is over.
 */
export const tanksToMaze = (doneTest: (w: World) => boolean): Step[] => [
  retry(
    [
      dodgeShiro(),
      goto(WEST_SIDE, { tol: 0.15, timeout: 12, until: (w) => pouncing(w) || doneTest(w) }),
      dodgeShiro(),
      when((w) => !doneTest(w), [goto(GATE, { tol: 0.12, timeout: 10, until: (w) => pouncing(w) || doneTest(w) })]),
      dodgeShiro(),
      when((w) => !doneTest(w), [goto(IN_GATE, { tol: 0.12, timeout: 8, until: (w) => pouncing(w) || doneTest(w) })]),
    ],
    doneTest,
    { tries: 6 },
  ),
];

/**
 * Phase 2: (from the west side north of the gap, round the north west tank first) through the gap into the north west cell,
 * east through the cross line's gap, into the north east cell's corner.
 */
export const mazeToDeep = (): Step[] => [
  when((w) => (w.pos()?.[0] ?? 99) < MAZE_X && (w.pos()?.[2] ?? 0) > 9.4, [goto([27.4, 9.3], { tol: 0.2, timeout: 8, mode: 'sprint' })]),
  when((w) => (w.pos()?.[0] ?? 99) < MAZE_X, [goto(GATE, { tol: 0.15, timeout: 8, mode: 'sprint' })]),
  goto(IN_GATE, { tol: 0.15, timeout: 8, mode: 'sprint' }),
  goto([31.9, 8.7], { tol: 0.15, timeout: 10, mode: 'sprint' }),
  goto(DEEP, { tol: 0.1, timeout: 10, mode: 'sprint' }),
];

/** The catwalk leg's foot (route D) on its west side, and its mantle's landing on the deck. */
export const LEG_FOOT: P = [CW_LEG.x - 0.12, CW_LEG.z];
/** Phase 3: out of the maze by its west gap, down the west side to the catwalk's west leg. */
export const mazeToLeg = (): Step[] => [
  goto([32.0, 8.7], { tol: 0.15, timeout: 10 }),
  goto(IN_GATE, { tol: 0.15, timeout: 10 }),
  goto(GATE, { tol: 0.12, timeout: 8 }),
  goto([27.38, 5.0], { tol: 0.15, timeout: 12 }),
  goto([27.38, 2.4], { tol: 0.06, timeout: 10 }),
  goto(LEG_FOOT, { tol: 0.03, timeout: 6, mode: 'sneak' }),
];

/** Up the catwalk's west leg (steering east past it every tick) and the mantle onto the grating. */
export const legUp = (): Step[] => [face({ yaw: PI / 2 }), retry([goto(LEG_FOOT, { tol: 0.04, timeout: 4, mode: 'sneak' }), climb([CW_LEG.x + 0.3, CW_LEG.z], { timeout: 14 })], onCatwalk, { tries: 3 })];

/** Along the grating to the feed cable's gland, up the cable onto the sign's top, to the stay's clamp (neon_sign). */
export const SIGN: P = at('neon_sign');
export const catwalkToSign = (): Step[] => [
  goto(at('billboard_catwalk'), { tol: 0.06, timeout: 6, mode: 'sneak' }),
  goto([FEED.from[0] - 0.2, FEED.from[2]], { tol: 0.04, timeout: 12 }),
  face({ yaw: PI / 2 }),
  goto([FEED.to[0] + 0.1, FEED.to[2] + 0.03], { via: [[FEED.bend[0], FEED.bend[2]], [(FEED.bend[0] + FEED.to[0]) / 2, (FEED.bend[2] + FEED.to[2]) / 2]], tol: 0.06, timeout: 30, mode: 'sneak', until: onSignTop }),
  waitUntil('up on the sign', onSignTop, { timeout: 4 }),
  goto(SIGN, { tol: 0.04, timeout: 6, mode: 'sneak' }),
  face({ yaw: 0 }),
];

// ---- Hidden cheese detours (cheeseReach.test.ts) --------------------------------------------------------------------------

/** From the north east cell down through the cross line's gap (under its sheet) to the south east tank's stand. */
export const toMazeCheese = (): Step[] => [goto([32.0, 8.7], { tol: 0.12, timeout: 10 }), goto([CHEESE.maze[0], CHEESE.maze[2]], { tol: 0.06, timeout: 10 })];
/** From the sign's feed cable's gland east along the grating to the catwalk's east end (hq_view). */
export const toCatwalkCheese = (): Step[] => [goto([CHEESE.catwalk[0], CHEESE.catwalk[2]], { tol: 0.06, timeout: 12, mode: 'sneak' })];
/** On roof C from the junction crate behind the antenna mast. */
export const toMastCheese = (): Step[] => [goto([CHEESE.mast[0], CHEESE.mast[2]], { tol: 0.06, timeout: 12 })];
