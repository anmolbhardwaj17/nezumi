import type { GuardInfo } from '../../actors/ai/guard';
import { climb, face, goto, jump, retry, sneak, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { TRENCH } from '../../world/regions/den/layout';
import { COUNTER_A, COUNTER_H, CORD } from '../../world/regions/ramen_kitchen/layout';
import { LADDER, SHOTENGAI_ANCHORS, WALKWAY } from '../../world/regions/shotengai/layout';
import { M41 } from '../m41/data';

/**
 * P6-012: M41's walks as autopilot steps (input only), shared by the solution and the headless tests (`m41Routes.test.ts`).
 * What the bot reads is what a player sees: where each raid man stands and which way his torch points (his gaze and the
 * floor cone), Kobu behind (`World.escort`).
 *
 * - The den: off Tetsu's mat west into the dry drain bed (Kobu hides there), west along the bed south of the wet pipe, a tap
 *   hop up its west bank (the scroll allows only taps) and north to the kitchen pipe while exterminator B stands at the arch.
 * - The kitchen, route 1 "stove run" (regions.json ramen_kitchen notes, layout.ts `ROUTE_STOVE`), its first leg and its way
 *   back down (`stoveUp`, `stoveBack` in kitchenRoutes.ts): from the floor drain to the foot of the power cord, up the cord onto
 *   counter A to Obaa Miso by the sink, off its front edge at the sink (0.9 m) and along the west wall to the noren.
 * - The arcade, route E "roof walkway" (regions.json shotengai notes, layout.ts ROUTES.E): east along the north row past
 *   officer 2 while he faces the south row, up the walkway ladder's east rail while officer 1 does, along the walkway's steel
 *   grating to its east end, and off its south edge (4.9 m, a soft hard landing with sneak held) behind Mori and the van.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const xz = (name: string): P => {
  const a = SHOTENGAI_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};

/** The man's gaze cone (central or peripheral, his own numbers plus `pad` m and `deg` degrees) holds the point. */
export const inSight = (g: GuardInfo, p: readonly number[], pad = 0.6, deg = 10): boolean => {
  const dx = (p[0] ?? 0) - g.pos[0];
  const dz = (p[2] ?? 0) - g.pos[2];
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return true;
  const a = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - g.yaw), Math.cos(Math.atan2(dx, dz) - g.yaw))) * (180 / PI);
  const c = g.cone;
  return (d <= c.range + pad && a <= c.half + deg) || (d <= c.periphRange + pad && a <= c.periphHalf + deg);
};
const calm = (g: GuardInfo): boolean => g.state === 'idle' || g.state === 'patrol';
const menOf = (w: World, ids: readonly string[]): GuardInfo[] => ids.map((id) => w.guard(id)).filter((g): g is GuardInfo => g !== null);

/** Stand still: one of these men looks at the rat (or at Kobu behind it), or one is not calm within 6 m. */
export const exposed =
  (ids: readonly string[], o: { pad?: number; deg?: number } = {}) =>
  (w: World): boolean => {
    const p = w.pos();
    if (!p) return true;
    const k = w.escort()?.pos ?? null;
    return menOf(w, ids).some((g) => (!calm(g) && flat(g.pos, p) < 6) || inSight(g, p, o.pad, o.deg) || (!!k && inSight(g, k, o.pad, o.deg)));
  };

/** The man faces the south row (+z): his gaze within `deg` degrees of yaw 0. */
export const facingSouth =
  (id: string, deg = 50) =>
  (w: World): boolean => {
    const g = w.guard(id);
    return !!g && calm(g) && Math.abs(Math.atan2(Math.sin(g.yaw), Math.cos(g.yaw))) < (deg * PI) / 180;
  };

const walk = (to: P, ids: readonly string[], tol = 0.08, timeout = 40): Step => goto(to, { tol, timeout, holdWhile: exposed(ids) });

/** P6-047: the longest the bot stands still in one go only because a calm man's cone holds it (mission clock s; M02's `HOLD_CAP`). */
export const LOOK_HOLD_CAP = 14;

/**
 * P6-047: `exposed`, with a cap on caution. A man not calm within 6 m always holds the bot (a raid man gives a rat out of his
 * reach up after `RAID.reachGiveUp` s and walks back to his beat, so that hold ends); a calm man whose cone only holds the rat
 * holds it at most `LOOK_HOLD_CAP` s in one go, then it walks on (it never waits for ever on a cone's geometry).
 */
export const exposedCapped = (ids: readonly string[]): ((w: World) => boolean) => {
  let since: number | null = null;
  let last = -Infinity;
  return (w) => {
    const p = w.pos();
    if (!p) return true;
    if (menOf(w, ids).some((g) => !calm(g) && flat(g.pos, p) < 6)) {
      since = null;
      return true;
    }
    if (!exposed(ids)(w)) {
      since = null;
      return false;
    }
    const now = w.mission().elapsed;
    if (now - last > 1.5) since = null;
    last = now;
    since ??= now;
    return now - since < LOOK_HOLD_CAP;
  };
};
const walkCapped = (to: P, ids: readonly string[], tol = 0.08, timeout = 40): Step => goto(to, { tol, timeout, holdWhile: exposedCapped(ids) });

// ---- The den --------------------------------------------------------------------------------------------------------------
export const DEN_MEN = ['raid_ext_a', 'raid_ext_b'] as const;
/** Off the mat's north west corner, and the drain bed's east part south of the wet pipe (by the Kujo trap: Haru sees it). */
const MAT_OFF: P = [2.95, 0.95];
const BED_EAST: P = [2.45, 0.68];
/** West along the bed south of the pipe to its west bank; the hop up off the bed (10 cm, a tap) onto the middle room floor. */
const BED_WAIT: P = [1.6, -0.2];
const BED_WEST: P = [TRENCH.x0 + 0.13, -0.2];
const BANK: P = [TRENCH.x0 - 0.22, -0.2];
/** P6-085: where the run up to the bank hop starts (0.25 m east of the take-off at `BED_WEST`). */
const RUN_FROM: P = [BED_WEST[0] + 0.25, -0.2];
/** On the middle room floor a step south of the pipe's mouth (the link at kitchen_pipe, z -1.68). */
const PIPE_APPROACH: P = [0.0, -1.2];
export const PIPE_MOUTH: P = [0.0, -1.66];
const inBed = (w: World): boolean => y(w) < -0.05;
const onBank = (w: World): boolean => grounded(w) && y(w) > -0.02 && (w.pos()?.[0] ?? 9) < TRENCH.x0;
/** Exterminator B has stopped at the arch: his back is to the pipe for his 10 s look into Haru's room. */
export const bAtArch = (w: World): boolean => {
  const g = w.guard('raid_ext_b');
  return !!g && calm(g) && g.pos[2] > 1.05 && g.legs === 'idle';
};

/** Exterminator A has just stopped at Denki's bench (5 s, then the hatch 4 s, both facing away): the window off the lit mat. */
export const aAtStop = (w: World): boolean => {
  const g = w.guard('raid_ext_a');
  return !!g && calm(g) && g.pos[0] < 3.3 && g.legs === 'idle';
};

/** From Tetsu's mat into the drain bed to Kobu (`kobu` is his spot), leaving the lit mat while A stands at a stop. */
export const denToKobu = (kobu: P): Step[] => [
  waitUntil('exterminator A at a stop, his back to the mat', aAtStop, { timeout: 40 }),
  walk(MAT_OFF, DEN_MEN, 0.1),
  walk(BED_EAST, DEN_MEN, 0.1),
  walk(kobu, DEN_MEN, 0.12),
];

/**
 * The hop up out of the bed onto the west bank: a tap (the scroll allows only taps) with a short run up along the bed, pressed
 * on position 13 cm off the bank's face (P6-085). A standing tap from a stop there (the stick and the press on one frame of a
 * loaded page) left with no speed and fell back into the bed 11 in 56 headless; a miss cost the 4 s that let B, back from the
 * arch, see the rat at the pipe (a flakecheck caught 2 of 10). The run up's start is on the way from `BED_WAIT`.
 */
export const bankHop = (): Step[] => [
  retry([goto(RUN_FROM, { tol: 0.1, timeout: 10 }), jump({ takeoff: BED_WEST, toward: BANK, hold: 0.06 }), waitUntil('up on the bank', onBank, { timeout: 3 })], onBank, { tries: 3 }),
];

/** From Kobu west along the bed, the tap hop up onto the west bank while B is at the arch, north to the pipe's mouth. */
export const bedToPipe = (shotAtBank: Step[] = []): Step[] => [
  walk(BED_WAIT, DEN_MEN, 0.1),
  // The view along the bed to the bank first (a camera turn runs on the wall clock): B's look into the room is short.
  face({ yaw: -PI / 2 }),
  waitUntil('exterminator B at the arch', bAtArch, { timeout: 40 }),
  ...bankHop(),
  ...shotAtBank,
  goto(PIPE_APPROACH, { tol: 0.1, timeout: 15 }),
  goto(PIPE_MOUTH, { tol: 0.06, timeout: 15 }),
];
export { inBed, onBank, BED_WEST, BANK };

// ---- The kitchen: route 1's counter leg ------------------------------------------------------------------------------------
export const KITCHEN_MEN = ['raid_kit_1', 'raid_kit_2', 'raid_kit_3'] as const;
const CORD_FOOT: P = [CORD.x, CORD.z + 0.3];
/** Route 1's way back down: on counter A west of the cord's top, off its front edge at the sink (0.9 m) to the tile at shade_a. */
const COUNTER_BACK: P = [CORD.x - 0.05, COUNTER_A.z1 - 0.12];
const COUNTER_OFF: P = [CORD.x - 0.05, COUNTER_A.z1 + 0.25];
/** West along the counters' front to the west wall, south along it behind the men to the noren. */
const WALL_NORTH: P = [COUNTER_A.x0 + 0.2, COUNTER_A.z1 + 0.28];
const WALL_SOUTH: P = [COUNTER_A.x0 + 0.18, 0.18];
export const NOREN_DOOR: P = [COUNTER_A.x0 + 0.06, 0.55];
const inKitchen = (w: World): boolean => w.region() === 'ramen_kitchen';
export const onCounter = (w: World): boolean => grounded(w) && Math.abs(y(w) - COUNTER_H) < 0.04;
const onFloor = (w: World): boolean => grounded(w) && y(w) < 0.05;

/** Route 1, its counter leg up: the floor drain to the cord's foot, up the cord onto counter A (camera relative: face north). */
export const cordUp = (): Step[] => [
  walk(CORD_FOOT, KITCHEN_MEN, 0.04, 30),
  face({ yaw: PI }),
  retry([goto(CORD_FOOT, { tol: 0.03, timeout: 10 }), face({ yaw: PI }), climb([CORD.x, COUNTER_A.z1 - 0.25], { timeout: 12 })], onCounter, { tries: 3 }),
];

/** Route 1's way back down (walking: Kobu freezes at a sneak): off counter A's front at the sink, along the west wall to the noren. */
export const counterToNoren = (onTop: Step[] = []): Step[] => [
  ...onTop,
  // P6-047: the bot's recovery: no kitchen man on to the rat (a man who saw it on the counter gives it up and walks back to his
  // beat), then the walk with the caution cap (`exposedCapped`).
  waitUntil('the counter leg down, no kitchen man on to the rat', (w) => !menOf(w, KITCHEN_MEN).some((g) => !calm(g)), { timeout: 60 }),
  // P6-085: the short goto to the front edge's line up can carry Weighty over the edge (12 cm off it): he is then down where
  // the route was going anyway, so the goto ends there instead of pushing at the counter's side for its whole timeout.
  goto(COUNTER_BACK, { tol: 0.05, timeout: 40, holdWhile: exposedCapped(KITCHEN_MEN), until: onFloor }),
  walkCapped(COUNTER_OFF, KITCHEN_MEN, 0.1, 10),
  waitUntil('down on the tile', onFloor, { timeout: 4 }),
  walkCapped(WALL_NORTH, KITCHEN_MEN, 0.08),
  // P6-047: the noren's link may take the pair through while the bot stands by the doorway (holding for a man's look, Kobu
  // catching up): a goto after the switch would walk at kitchen coordinates in the arcade, so each runs only in the kitchen.
  when(inKitchen, [walkCapped(WALL_SOUTH, KITCHEN_MEN, 0.08)]),
  when(inKitchen, [goto(NOREN_DOOR, { tol: 0.06, timeout: 15 })]),
];

// ---- The arcade: route E -----------------------------------------------------------------------------------------------------
export const ARCADE_MEN = ['raid_off_1', 'raid_off_2', 'raid_off_3', 'raid_mori'] as const;
const ROW_Z = -3.45;
/** Where the rat waits on the north row west of officer 2's beat (x 12), and where it is past it. */
export const ROW_WAIT_2: P = [8.0, ROW_Z];
const ROW_PAST_2: P = [16.6, ROW_Z];
/** West of officer 1's beat (x 31.2), in front of the pachinko's doors; the ladder's east rail from the east (route E). */
const ROW_PACHINKO: P = [23.2, ROW_Z + 0.1];
export const ROW_WAIT_1: P = [27.3, ROW_Z + 0.1];
const E_FRONT: P = [LADDER.x1 + 0.35, -3.3];
const E_RAIL = xz('e_ladder');
const E_LANDING = xz('e_landing');
const WALK_Z = (WALKWAY.z0 + WALKWAY.z1) / 2;
export const WALK_EAST = xz('roof_walkway');
/** The walkway's east end a step west of the hatch ladder, past its south edge (the drop), and the exit. */
const DROP_EDGE: P = [WALK_EAST[0] + 0.4, WALKWAY.z1 - 0.1];
export const DROP_LAND: P = [WALK_EAST[0] + 0.4, WALKWAY.z1 + 0.32];
export const onWalkway = (w: World): boolean => grounded(w) && Math.abs(y(w) - WALKWAY.top) < 0.06;

/** East along the north row past officer 2 (he faces the south row) to the pachinko front. */
export const rowEast = (mid: Step[] = []): Step[] => [
  walk(ROW_WAIT_2, ARCADE_MEN),
  waitUntil('officer 2 facing the south row', facingSouth('raid_off_2'), { timeout: 60 }),
  goto(ROW_PAST_2, { tol: 0.12, timeout: 40 }),
  ...mid,
  walk([20.0, ROW_Z], ARCADE_MEN, 0.12),
  walk(ROW_PACHINKO, ARCADE_MEN, 0.12),
  walk(ROW_WAIT_1, ARCADE_MEN, 0.08),
];

/** Route E: the ladder's east rail while officer 1 faces the south row, up onto the landing, along the walkway to its east end. */
export const routeEUp = (onLanding: Step[] = []): Step[] => [
  waitUntil('officer 1 facing the south row', facingSouth('raid_off_1'), { timeout: 60 }),
  goto(E_FRONT, { tol: 0.06, timeout: 15 }),
  goto([E_RAIL[0] + 0.15, E_RAIL[1]], { tol: 0.04, timeout: 10 }),
  face({ yaw: -PI / 2 }),
  retry([goto([E_RAIL[0] + 0.15, E_RAIL[1]], { tol: 0.04, timeout: 10 }), face({ yaw: -PI / 2 }), goto(E_RAIL, { tol: 0.03, timeout: 8 }), climb([LADDER.x1 - 0.4, LADDER.z], { timeout: 25 })], onWalkway, { tries: 3 }),
  goto(E_LANDING, { tol: 0.08, timeout: 10 }),
  ...onLanding,
  goto([E_LANDING[0], WALK_Z], { tol: 0.08, timeout: 10 }),
  goto([33.5, WALK_Z], { tol: 0.1, timeout: 30 }),
  goto(WALK_EAST, { tol: 0.08, timeout: 20 }),
];

/**
 * Off the walkway's south edge: a tap hop over its 9 cm kick plate (the scroll allows only taps), sneak held through the fall
 * (a soft landing: the hard landing's noise x0.6), then to the exit. Kobu, frozen on the walkway while Haru sneaks, follows the
 * hop when she lets go of sneak.
 */
export const dropToExit = (onFloor0: Step[] = []): Step[] => [
  goto([DROP_EDGE[0], WALK_Z], { tol: 0.06, timeout: 10 }),
  retry(
    [
      goto([DROP_EDGE[0], WALKWAY.z0 + 0.12], { tol: 0.04, timeout: 8 }),
      face({ yaw: 0 }),
      jump({ takeoff: DROP_EDGE, toward: DROP_LAND, hold: 0.06, steerAir: true }),
      waitUntil('down off the walkway', (w) => y(w) < WALKWAY.top - 0.5, { timeout: 2 }),
    ],
    (w) => y(w) < WALKWAY.top - 0.5,
    { tries: 3 },
  ),
  waitUntil('down on the tile', (w) => grounded(w) && y(w) < 0.05, { timeout: 6 }),
  wait(0.3),
  sneak(false),
  ...onFloor0,
  // P6-085: the exit's reach can complete before the feet are within the goto's tol, and the caught scene then holds the rat
  // (a stuck goto): the goto ends with the objective.
  goto(xz('east_exit'), { tol: 0.15, timeout: 20, until: (w) => w.mission().done.includes(M41.exit) }),
];
