import { goto, retry, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { LINE, ROOFTOPS_ANCHORS, STAIR } from '../../world/regions/rooftops/layout';
import { SHOTENGAI_ANCHORS, UMBRELLA_STAND } from '../../world/regions/shotengai/layout';
import { CHEESE } from '../m50/data';
import { futonUp, STAIR_X, basketToStairTop, lineToNest, onTop } from './m22Routes';
import { routeE } from './shotengaiEastRoutes';

/**
 * M50's walks as autopilot steps (input only), shared by the solution and the headless cheese routes. The arcade floor east on the
 * middle lane (between the sweeper's north lane and the shopkeeper's south row), the named arcade route E "roof walkway" (the ladder
 * rail, the landing, the steel grating east to the link at roof_walkway), the named rooftops route A "laundry lines and parapet
 * pipes" (M22's crate stair, laundry line and pipe) to Karasu's dish. Each list starts where its first goto can walk from.
 */
type P = [number, number];
const xz = (a: { pos: readonly number[] } | undefined): P => [a?.pos[0] ?? 0, a?.pos[2] ?? 0];
const arcade = (n: string): P => xz(SHOTENGAI_ANCHORS[n]);
const roofs = (n: string): P => xz(ROOFTOPS_ANCHORS[n]);

/** Kobu's spot (the morning anchors are laid at the load, so the talk is by point) and Denki's. */
export const KOBU_AT: P = [2.5, -3.15];
export const DENKI_AT: P = [5.6, 6.5];
export const NEST: P = roofs('karasu_nest');

/** From the noren across the arcade behind the umbrella stand on the south row: the wedge (optional). */
export const norenToUmbrella = (): Step[] => [
  goto([4.2, 1.4], { tol: 0.15, timeout: 15 }),
  goto([UMBRELLA_STAND.x - 0.35, 3.2], { tol: 0.1, timeout: 15 }),
  goto([CHEESE.umbrella[0], CHEESE.umbrella[2]], { tol: 0.08, timeout: 8 }),
];

/** From the noren (or the umbrella stand) to Kobu by the shutters, ready for his talk. */
export const toKobu = (): Step[] => [goto([3.1, 0.2], { tol: 0.15, timeout: 15 }), goto([2.75, -2.72], { tol: 0.06, timeout: 12 })];

/** East along the arcade's middle lane toward the pachinko parlour (the sweeper's lane north of it, the crates south). */
export const arcadeEast = (): Step[] => [
  goto([7.0, 0.5], { tol: 0.2, timeout: 25 }),
  goto([15.0, 0.6], { tol: 0.2, timeout: 25 }),
  goto([22.5, 0.4], { tol: 0.2, timeout: 25 }),
];

/** The pachinko window's wedge (optional): under the display window, on the way to the ladder. */
export const windowCheese = (): Step[] => [goto([25.1, -3.3], { tol: 0.08, timeout: 12 }), goto([CHEESE.window[0], CHEESE.window[2]], { tol: 0.08, timeout: 6 })];

/**
 * Route E "roof walkway": the walkway ladder's rail, the landing, the walkway east to the link. From the window sill it goes round the
 * parlour's east end on the open floor (not route E's own start out of the vestibule along the shop front: at x 27.6 the camera trailing
 * the rat there closed to under 0.25 m on the stand ashtray by the canopy's end; P7-167 fixed its collider, the bot keeps this way).
 */
export const walkwayRoute = (): Step[] => [goto([26.0, -2.45], { tol: 0.15, timeout: 15 }), goto([27.9, -2.45], { tol: 0.15, timeout: 15 }), ...routeE().slice(1)];

/** From roof A's ladder top round the open east side to Denki's spot. */
export const ladderToDenki = (): Step[] => [goto([3.6, 2.2], { tol: 0.15, timeout: 15 }), goto([5.3, 6.15], { tol: 0.06, timeout: 15 })];

/** Denki to the futon: up on it, the wedge (optional). The futon's top is a hop; off its west edge back to the stair. */
export const denkiToFuton = (): Step[] => [...futonUp(), goto([CHEESE.futon[0], CHEESE.futon[2]], { tol: 0.1, timeout: 8 })];

/** Back off the futon (a step off its south edge) to the crate stair's foot. */
export const futonToStairFoot = (): Step[] => [
  goto([6.6, 12.2], { tol: 0.2, timeout: 8 }),
  waitUntil('down on roof A', onTop(0, 0.06), { timeout: 4 }),
  goto([STAIR_X + 0.6, STAIR.z0 - 0.4], { tol: 0.12, timeout: 18 }),
];

/**
 * Route A "laundry lines and parapet pipes": the crate stair, the laundry line and the pipe to Karasu's dish. M22 walks this with
 * the ring in its mouth (a slow gait); a free rat at a run tips off the rope, so the balance legs are sneaked.
 */
export const stairToNest = (): Step[] => [
  ...basketToStairTop(),
  // The free rat overshoots the rope's line on the last crate (the ring's slow gait in M22 does not): back onto it, standing still.
  retry([goto([STAIR_X, LINE.z], { tol: 0.03, timeout: 6, mode: 'sneak' }), wait(0.5)], (w: World) => Math.abs((w.pos()?.[2] ?? 0) - LINE.z) < 0.05, { tries: 4 }),
  wait(0.3),
  ...lineToNest().map((s) => (s.kind === 'goto' && s.mode === undefined ? { ...s, mode: 'sneak' as const } : s)),
];

/** On the machine room roof by the dish: ready for his talk. */
export const nestApproach = (): Step[] => [retry([goto(NEST, { tol: 0.1, timeout: 8 })], (w: World) => !!w.pos() && Math.hypot((w.pos()?.[0] ?? 0) - NEST[0], (w.pos()?.[2] ?? 0) - NEST[1]) < 0.5, { tries: 2 })];

export const arcadeAnchor = arcade;
