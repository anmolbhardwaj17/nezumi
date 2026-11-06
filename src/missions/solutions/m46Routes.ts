import type { Vec3Tuple } from '../../core/events';
import { climb, face, gnaw, goto, hold, jump, retry, wait } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { HARBOR_ANCHORS } from '../../world/regions/harbor/layout';
import { EAST_CAGE, TETSU_CAGE, WEST_CAGE } from '../m46/data';
import { hop } from './m43Routes';

/**
 * P6-026: M46's walks as autopilot steps (input only), shared by the solution and the headless tests. Route A "pallets and strapping bands"
 * over the warehouse, route D "the crane base and its cable", mooring_rope_a, the deck, the stern jump. The waits read what a player
 * reads: the howl and the arrow (`World.gusts`). Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const S = { mode: 'sneak' as const };
const at = (name: string): P => {
  const a = HARBOR_ANCHORS[name]?.pos as Vec3Tuple | undefined;
  return a ? [a[0], a[2]] : [0, 0];
};
const stand = (p: Vec3Tuple): P => [p[0], p[2]];

/** The wind now, from the zone a rat at `feet` reads: quiet, warning or gust. */
export const windPhase = (w: World): string => w.gusts()?.zones[0]?.phase ?? 'quiet';
export const windQuiet = (w: World): boolean => windPhase(w) === 'quiet';
/** Seconds to the next warning on the region clock. */
const windFree = (w: World, s: number): boolean => {
  const g = w.gusts();
  const z = g?.zones[0];
  return !!g && !!z && z.phase === 'quiet' && z.nextWarning - (g.clock ?? 0) >= s;
};
export const clearFor = (s: number) => (w: World): boolean => windFree(w, s);

/** Holds a sneak where he stands until `until`: a gust on a top cannot move him. */
export const braced = (until: (w: World) => boolean, timeout = 30): Step[] => [hold('sneak', { until, timeout })];

/** Round the trolley to the stair's foot (a_foot), the five stacks, the tarped load. */
export const upTheStair = (): Step[] => [
  goto([12.4, 7.2], { ...S, tol: 0.15, timeout: 8 }),
  goto([14.0, 6.5], { ...S, tol: 0.15, timeout: 8 }),
  goto([14.62, 6.5], { ...S, tol: 0.06, timeout: 6 }),
  ...hop('stack one', [14.62, 6.5], [14.74, 6.5], [15.4, 6.5], 0.4),
  ...hop('stack two', [15.4, 6.5], [15.68, 6.5], [16.3, 6.5], 0.8),
  ...hop('stack three', [16.3, 6.5], [16.68, 6.5], [17.3, 6.5], 1.2),
  ...hop('stack four', [17.3, 6.5], [17.68, 6.5], [18.3, 6.5], 1.6),
  ...hop('stack five', [18.3, 6.5], [18.68, 6.5], [19.3, 6.5], 2.0),
  ...hop('the load', [19.3, 6.5], [19.68, 6.5], [20.3, 6.5], 2.0),
];

/** Along the two strapping bands to the last load, down the bales, to the door. */
export const overTheBands = (): Step[] => [
  goto([21.12, 6.5], { ...S, tol: 0.04, timeout: 6 }),
  goto([25.6, 6.5], { ...S, tol: 0.08, timeout: 16 }),
  goto([26.0, 6.5], { ...S, tol: 0.05, timeout: 6 }),
  goto([26.0, 7.02], { ...S, tol: 0.04, timeout: 6 }),
  goto([26.0, 11.3], { ...S, tol: 0.08, timeout: 16 }),
  goto([26.0, 12.0], { ...S, tol: 0.05, timeout: 6 }),
  // Onto the high bale, the view turned east, off its side: straight on off a bale, the 2 m load right behind leaves the lens high with the rat
  // under the frame; to the east the arm runs clear over the bale's top.
  goto([26.1, 12.8], { tol: 0.1, timeout: 5 }),
  wait(0.4),
  face([29.0, 12.8]),
  wait(0.3),
  goto([27.4, 12.8], { tol: 0.15, timeout: 5 }),
  wait(0.3),
  goto([26.9, 15.0], { tol: 0.15, timeout: 6 }),
  goto([25.4, 16.0], { ...S, tol: 0.15, timeout: 8 }),
];
export const toDoor = (): Step[] => [goto(at('warehouse_door'), { ...S, tol: 0.2, timeout: 8 })];

/** Out of the door into the shed's lee (d_lee). */
export const doorToLee = (): Step[] => [goto(at('dock_door'), { ...S, tol: 0.15, timeout: 6 }), goto(at('d_lee'), { ...S, tol: 0.12, timeout: 10 })];
/** Round row 1's west end, along its lee (d_row). */
export const leeToRow = (): Step[] => [goto([26.6, 22.6], { ...S, tol: 0.15, timeout: 6 }), goto(at('d_row'), { ...S, tol: 0.1, timeout: 10 })];
/** Out of the row's lee onto the open concrete by the crane base. */
export const rowToOpen = (): Step[] => [goto([30.75, 24.1], { ...S, tol: 0.08, timeout: 8 })];

/** The hop onto the crane base, up its ladder, over the house's roof to the cable's end. */
export const upTheCrane = (): Step[] => [
  ...hop('the crane base', [30.75, 24.1], [31.0, 24.1], [31.6, 24.1], 0.42),
  goto([31.96, 24.1], { ...S, tol: 0.03, timeout: 5 }),
  climb([32.125, 24.1], { timeout: 12 }),
  goto([35.2, 24.1], { ...S, tol: 0.1, timeout: 14 }),
];

/** To the cable's end, then down it to mooring_rope_a's bollard. A stop near the rim is a gust's drift off the line: walk straight on. */
export const toCable = (): Step[] => [goto([35.8, 24.6], { ...S, tol: 0.05, timeout: 6 })];

/** Down the cable to mooring_rope_a's bollard. */
export const downTheCable = (): Step[] => [goto(at('mooring_rope_a'), { ...S, tol: 0.08, timeout: 26 })];

/** Up mooring_rope_a to the corner block, off it onto the deck (a sneak all the way: a gust cannot throw him). */
export const upRopeA = (): Step[] => [
  // The rope's foot first: a line takes the feet within 7 cm of its axis, and the cable's end leaves him 12 cm off it. He walks off the head and on to the sea.
  goto(at('mooring_rope_a'), { ...S, tol: 0.03, timeout: 6 }),
  wait(0.5),
  goto([41.86, 28.36], { ...S, tol: 0.1, timeout: 30 }),
  goto([42.5, 28.9], { ...S, tol: 0.12, timeout: 6 }),
];

/** Over the deck to Tetsu's string. */
export const toTetsu = (): Step[] => [
  goto([43.4, 29.1], { tol: 0.15, timeout: 6 }),
  goto([44.3, 30.4], { tol: 0.15, timeout: 6 }),
  goto([44.1, 32.3], { tol: 0.12, timeout: 6 }),
  goto(stand(TETSU_CAGE.stand), { tol: 0.04, timeout: 5 }),
];
export const chew = (): Step[] => [wait(0.3), gnaw(undefined, { timeout: 16 })];
export const toWest = (): Step[] => [goto([44.0, 32.6], { tol: 0.12, timeout: 5 }), goto(stand(WEST_CAGE.stand), { tol: 0.04, timeout: 5 })];
export const toEast = (): Step[] => [
  goto([44.4, 31.4], { mode: 'sprint', tol: 0.15, timeout: 5 }),
  goto([44.75, 30.5], { mode: 'sprint', tol: 0.15, timeout: 5 }),
  goto(stand(EAST_CAGE.stand), { tol: 0.04, timeout: 5 }),
];

/** The stern gate's run up and the sprint jump. */
export const toGate = (): Step[] => [goto([45.2, 30.5], { tol: 0.06, timeout: 5 })];
export const sternJump = (): Step[] => [
  retry([jump({ takeoff: [45.2, 28.46], toward: [45.2, 26.5], sprint: true, hold: 0.25, steerAir: true })], (w) => (w.pos()?.[2] ?? 99) < 27, { tries: 1, soft: true }),
];
export const onQuayNow = (w: World): boolean => {
  const p = w.pos();
  return !!p && p[1] < 0.12 && p[2] < 27.02;
};
