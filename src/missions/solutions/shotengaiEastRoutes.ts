import { climb, face, goto, jump, optionally, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { AWNING_TOP, CABINET, KOBAN, LADDER, NOBORI, SHOTENGAI_ANCHORS, TRAY, TRAY_PATH_Z, WALKWAY, eastLineAt } from '../../world/regions/shotengai/layout';

/**
 * P3-023: the arcade's east routes (regions.json shotengai notes, layout.ts ROUTES C, D and E) as autopilot steps (input
 * only), for the headless tests (`shotengaiEastRoutes.test.ts`) and the Chapter 2 solutions (M11, M17, M18) to reuse. Each
 * list starts at its route's first anchor and ends standing on its last one. Routes D and E start in the pachinko's
 * vestibule: the doors let a rat out from inside (the mat switch); a headless run has no doors, so its region leaves the
 * door collider out.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const at = (name: string): P => {
  const a = SHOTENGAI_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const near = (h: number, tol = 0.05) => (w: World): boolean => grounded(w) && Math.abs(y(w) - h) < tol;

/** On the tobacconist's awning, on the cable tray, on the cabinet, on the canopy, on the koban roof, on the walkway. */
export const onAwning = near(AWNING_TOP);
export const onTray = near(TRAY.top, 0.06);
export const onCabinet = near(CABINET.h);
export const onKobanRoof = near(KOBAN.roof);
export const onWalkway = near(WALKWAY.top);
const onFloor = (w: World): boolean => grounded(w) && y(w) < 0.05;

/** Route C's run up on the tobacconist's awning along the tray's line, the take off 0.4 m short of its west end, its top. */
const C_RUN: P = [TRAY.x0 - 0.8, TRAY_PATH_Z];
const C_TAKEOFF: P = [TRAY.x0 - 0.4, TRAY_PATH_Z];
const C_TOP: P = [TRAY.x0 + 0.25, TRAY_PATH_Z];
/** Walking on past the tray's east end: down onto the cabinet; off its front (north) edge onto the tile. */
const C_OFF_END: P = [TRAY.x1 + 0.3, TRAY_PATH_Z];
const C_OFF_CABINET: P = [(CABINET.x0 + CABINET.x1) / 2, CABINET.z0 - 0.35];

/**
 * Route C "cable tray" (fast, loud): from the lantern line (on the rope) south onto the tobacconist's awning, east along it
 * and a full jump at the tray's west end (the paws catch its edge, the pull up), a sprint east along the steel tray over the
 * south row, a sneak off its end onto the cabinet, off the cabinet onto the tile, the east exit. `mid` runs on the tray.
 */
export const routeC = (mid: Step[] = []): Step[] => [
  goto(at('a_line_end'), { tol: 0.06, timeout: 40 }),
  waitUntil("on the tobacconist's awning", onAwning, { timeout: 4 }),
  goto([TRAY.x0 - 1.4, TRAY_PATH_Z], { tol: 0.06, timeout: 15 }),
  goto(C_RUN, { tol: 0.04, timeout: 10 }),
  face({ yaw: PI / 2 }),
  retry(
    [
      optionally([waitUntil('back on the awning', onAwning, { timeout: 0.2 }), goto(C_RUN, { tol: 0.04, timeout: 10 })]),
      jump({ takeoff: C_TAKEOFF, toward: C_TOP, hold: 0.28 }),
      goto(C_TOP, { tol: 0.06, timeout: 6 }),
      waitUntil('up on the tray', onTray, { timeout: 4 }),
    ],
    onTray,
    { tries: 4 },
  ),
  ...mid,
  goto([TRAY.x1 - 1.2, TRAY_PATH_Z], { tol: 0.12, timeout: 30, mode: 'sprint' }),
  // Off the end at a sneak: a crouch landing on the cabinet (a run's roll would carry the rat over its far edge).
  sneak(true),
  goto(C_OFF_END, { tol: 0.08, timeout: 10 }),
  waitUntil('down on the cabinet', (w) => onCabinet(w) || onFloor(w), { timeout: 4 }),
  sneak(false),
  goto(C_OFF_CABINET, { tol: 0.1, timeout: 8 }),
  waitUntil('down on the tile', onFloor, { timeout: 4 }),
  goto(at('east_exit'), { tol: 0.1, timeout: 15 }),
];

/** Route D: out of the vestibule, the nobori pole's foot (from the arcade side), the canopy, the east line's two ends. */
const D_OUT: P = [26.0, -3.55];
const D_APPROACH: P = [NOBORI.x + 0.22, NOBORI.z + 0.3];
const D_POLE = at('d_nobori');
const D_LINE_START = at('d_line_start');
const D_LINE_MID: P = [eastLineAt(0.5)[0], eastLineAt(0.5)[2]];
const D_LINE_END = at('d_line_end');
const D_EDGE = at('d_roof_edge');

/**
 * Route D "east lantern line" (quiet, slow): out of the vestibule, west to the nobori pole, up it and onto the canvas canopy,
 * east along the canopy to the east line's start (sneaking the last bit), along the line across the arcade onto the koban
 * roof's tarp, off its front edge (2.4 m, a roll onto the door mat), koban_corner. `mid` runs on the line.
 */
export const routeD = (mid: Step[] = []): Step[] => [
  goto(D_OUT, { tol: 0.08, timeout: 15 }),
  goto(D_APPROACH, { tol: 0.06, timeout: 20 }),
  face({ yaw: PI }),
  retry([goto(D_APPROACH, { tol: 0.06, timeout: 10 }), face({ yaw: PI }), goto(D_POLE, { tol: 0.03, timeout: 8 }), climb([NOBORI.x, NOBORI.z - 0.4], { timeout: 15 })], onAwning, { tries: 3 }),
  goto([D_LINE_START[0] - 0.3, D_LINE_START[1]], { tol: 0.05, timeout: 20 }),
  sneak(true),
  goto(D_LINE_START, { tol: 0.03, timeout: 10 }),
  sneak(false),
  retry([goto(D_LINE_MID, { tol: 0.12, timeout: 40 })], (w) => w.state().player?.mode === 'balance' || (w.pos()?.[2] ?? -9) > D_LINE_MID[1] - 0.15, { tries: 2 }),
  ...mid,
  goto(D_LINE_END, { tol: 0.06, timeout: 40 }),
  waitUntil('on the koban roof', onKobanRoof, { timeout: 4 }),
  goto(D_EDGE, { tol: 0.05, timeout: 10 }),
  goto([D_EDGE[0], KOBAN.z0 - 0.45], { tol: 0.1, timeout: 8 }),
  waitUntil('down on the mat', onFloor, { timeout: 4 }),
  goto(at('koban_corner'), { tol: 0.08, timeout: 10 }),
];

/** Route E: the ladder's east rail approached from the east (facing west), the landing, the walkway's middle line. */
const E_FRONT: P = [LADDER.x1 + 0.35, -3.3];
const E_RAIL = at('e_ladder');
const E_LANDING = at('e_landing');

/**
 * Route E "roof walkway" (hidden, slow): out of the vestibule, east along the shop fronts past the parlour, up the walkway
 * ladder's east rail (4.9 m) and onto the landing, out onto the steel grating and east along it to roof_walkway. `mid` runs
 * on the walkway.
 */
export const routeE = (mid: Step[] = []): Step[] => [
  goto(D_OUT, { tol: 0.08, timeout: 15 }),
  goto(E_FRONT, { tol: 0.06, timeout: 20 }),
  goto([E_RAIL[0] + 0.15, E_RAIL[1]], { tol: 0.04, timeout: 10 }),
  face({ yaw: -PI / 2 }),
  retry([goto([E_RAIL[0] + 0.15, E_RAIL[1]], { tol: 0.04, timeout: 10 }), face({ yaw: -PI / 2 }), goto(E_RAIL, { tol: 0.03, timeout: 8 }), climb([LADDER.x1 - 0.4, LADDER.z], { timeout: 25 })], onWalkway, { tries: 3 }),
  goto(E_LANDING, { tol: 0.08, timeout: 10 }),
  goto([E_LANDING[0], (WALKWAY.z0 + WALKWAY.z1) / 2], { tol: 0.08, timeout: 10 }),
  ...mid,
  goto(at('roof_walkway'), { tol: 0.08, timeout: 30 }),
];
