import { face, goto, interact, jump, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { BACK_SHELF, COUNTER_H, ROUTE_STOVE } from '../../world/regions/ramen_kitchen/layout';
import { KITCHEN_DOOR } from '../../world/regions/back_alley/layout';
import { STAIRS_AT, BASKET_AT, BASKET_FEED, DOOR_AT, FISH_CAKE } from '../m24/data';
import { eyesReach } from './M02.solution';
import type { HoldFor } from './kitchenRoutes';

/**
 * P4-029: M24's legs as autopilot steps (input only). The kitchen part is M02's caution (the old cook walks M02's lane: wait
 * while his eyes could reach the next stretch) on the stove run (P2-067 route 1, `kitchenRoutes.ts`); the alley part leads
 * the kitten at its own pace (it keeps up only with a walk).
 */
type P = [number, number];
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
export const onFloor = (w: World): boolean => grounded(w) && y(w) < 0.05;
export const onStoop = (w: World): boolean => grounded(w) && Math.abs(y(w) - KITCHEN_DOOR.stoop.top) < 0.03;
export const carryingFishCake = (w: World): boolean => w.state().player?.carrying === FISH_CAKE.prop;

/** The longest the bot stands still in one go for caution alone (mission clock seconds), as M02's `HOLD_CAP`. */
const HOLD_CAP = 14;
let heldSince: number | null = null;
let lastCall = -Infinity;

/**
 * M02's caution for the old cook (`M02.solution.ts`): stand still while his eyes could reach the next 1.8 m toward `to` (or
 * his meter fills); on the floor also while he walks or stands near the rat or the spot it goes to. Up on the counters
 * (`high`) only his eyes and the metre round him count. Caution alone holds at most `HOLD_CAP` s in one go.
 */
export const caution =
  (high: boolean): HoldFor =>
  (to: P) =>
  (w: World): boolean => {
    const g = w.guard('cook');
    const p = w.pos();
    if (!g || !p || g.state === 'alert') return false;
    if (g.sees || g.meter > 0.08) return true;
    const near = high ? 1.0 : g.legs === 'idle' ? 1.8 : 2.4;
    let hold = Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]) < near || Math.hypot(g.pos[0] - to[0], g.pos[2] - to[1]) < near;
    if (!hold) {
      const dx = to[0] - p[0];
      const dz = to[1] - p[2];
      const len = Math.hypot(dx, dz) || 1;
      const reach = Math.min(len, 1.8);
      for (let s = 0; s <= reach + 1e-6 && !hold; s += 0.45) hold = eyesReach(g, [p[0] + (dx / len) * s, p[2] + (dz / len) * s]);
    }
    if (!hold) {
      heldSince = null;
      return false;
    }
    const now = w.mission().elapsed;
    if (now - lastCall > 1.5) heldSince = null;
    lastCall = now;
    heldSince ??= now;
    return now - heldSince < HOLD_CAP;
  };
export const waitFloor = caution(false);
export const waitHigh = caution(true);

/** The old cook's lane (M02's north lane, `cook_e` to `cook_wa` at z -0.65) and the floor band his legs sweep along it. */
const LANE_Z = -0.65;
const LANE_HALF = 0.33;
/** On the floor inside the band of his lane. */
export const inLane = (w: World): boolean => {
  const p = w.pos();
  return !!p && p[1] < 0.05 && Math.abs(p[2] - LANE_Z) < LANE_HALF;
};
/**
 * P4-087: south of his lane on the way from the drain to the cord (west of the steel island): the bot waits here until the
 * crossing is clear, then crosses in one go (as M02's bot: his legs shove a rat standing in the lane, and he sees it there).
 */
export const LANE_SOUTH: P = [-1.1, -0.15];
/** `hold`, but never while the rat stands in his lane on the floor: a crossing is never stopped half way. */
export const laneSafe =
  (hold: HoldFor): HoldFor =>
  (to: P) => {
    const h = hold(to);
    return (w: World): boolean => !inLane(w) && h(w);
  };

const walkTo = (to: P, tol: number, hold: HoldFor, timeout = 30): Step => goto(to, { tol, timeout, holdWhile: hold(to) });
const onCounterB = (w: World): boolean => grounded(w) && Math.abs(y(w) - COUNTER_H) < 0.03;

/** Where the rat stands to take the fish cake (on counter B, west of the board, facing it), and the slice itself. */
export const FISH_FRONT: P = [FISH_CAKE.slice[0] - 0.15, FISH_CAKE.slice[2] + 0.02];
export const FISH_AT: P = [FISH_CAKE.slice[0], FISH_CAKE.slice[2]];

/**
 * From the stove's back shelf east (route 1's second part), onto counter B, the fish cake from the old cook's board, round to
 * the counter's front edge by the fridge and down to the tile (a 0.9 m drop, sneaking: the landing is the part he hears).
 */
export const shelfToFishCake = (): Step[] => [
  sneak(true),
  walkTo([BACK_SHELF.x1 - 0.08, ROUTE_STOVE.shelfZ], 0.05, waitHigh),
  // Walk off the shelf's east end (a 0.37 m drop onto counter B inside the coyote time: no landing).
  walkTo([BACK_SHELF.x1 + 0.2, ROUTE_STOVE.counterBZ], 0.06, waitHigh),
  waitUntil('on counter B', onCounterB, { timeout: 4 }),
  walkTo([1.28, ROUTE_STOVE.counterBZ], 0.06, waitHigh),
  retry([walkTo(FISH_FRONT, 0.04, waitHigh), face({ yaw: Math.PI / 2 }), interact({ at: FISH_AT, timeout: 6 }), waitUntil('the fish cake in the mouth', carryingFishCake, { timeout: 2 })], carryingFishCake, { tries: 4 }),
];

/** Counter B's front edge by the fridge, down to the tile, south along the east lane, west along the south wall to the gap. */
export const fishCakeToDoor = (): Step[] => [
  walkTo([1.36, ROUTE_STOVE.dropOff[1]], 0.05, waitHigh),
  walkTo(ROUTE_STOVE.dropOff, 0.05, waitHigh),
  // Off the counter's front edge (a 0.9 m drop onto the tile in front of the fridge slot): the floor caution (it is heard).
  walkTo([ROUTE_STOVE.dropOff[0], ROUTE_STOVE.dropOff[1] + 0.3], 0.06, waitFloor, 30),
  waitUntil('down on the tile', onFloor, { timeout: 4 }),
  sneak(false),
  // South along the east lane (clear of the steel rack's front posts, x 2.10), then west behind the island to the door.
  walkTo([1.95, -0.6], 0.12, waitFloor, 60),
  walkTo([1.95, 1.0], 0.12, waitFloor, 60),
  walkTo([0.6, 1.25], 0.12, waitFloor, 60),
  walkTo([0.15, 1.6], 0.08, waitFloor, 60),
  goto([0.1, 1.86], { tol: 0.05, timeout: 20 }),
];

/** The kitten as the bot reads it (`region('kitten')`, read only), or null. */
const kitten = (w: World): { state: string; pos: [number, number, number] } | null => w.kitten?.() ?? null;
/** The kitten is close behind (within `d` m, flat) on the trail. */
export const kittenClose =
  (d = 0.9) =>
  (w: World): boolean => {
    const k = kitten(w);
    const p = w.pos();
    return !!k && !!p && ['follow', 'sit', 'hide'].includes(k.state) && Math.hypot(k.pos[0] - p[0], k.pos[2] - p[2]) <= d;
  };
/** Out of its basket and on young Tetsu's trail. */
export const kittenFollowing = (w: World): boolean => ['follow', 'sit', 'hide'].includes(kitten(w)?.state ?? '');
export const kittenAsleep = (w: World): boolean => kitten(w)?.state === 'sleep';
/** Back in (or running to) its basket: a human saw it. */
export const kittenInBasket = (w: World): boolean => ['bolt', 'basket'].includes(kitten(w)?.state ?? '');

/** A walk that waits for the kitten: never more than 0.9 m ahead of it (it keeps up only with a walk). */
const lead = (to: P, tol = 0.1, timeout = 40): Step => goto(to, { tol, timeout, holdWhile: (w) => kittenFollowing(w) && !kittenClose(0.9)(w) });

/** From the arrival on the stoop: the fish cake given at the kitten's basket (the deliver spot, any facing). */
export const feedKitten = (): Step[] => [
  goto([BASKET_AT[0] - 0.24, BASKET_AT[2] + 0.06], { tol: 0.05, timeout: 8 }),
  face([BASKET_AT[0], BASKET_AT[2]]),
  retry([interact({ focus: BASKET_FEED, at: [BASKET_AT[0], BASKET_AT[2]], timeout: 6 }), waitUntil('the fish cake given', (w) => !carryingFishCake(w), { timeout: 2 })], (w) => !carryingFishCake(w), { tries: 4 }),
];

/** Off the stoop's front and east up the middle of the alley to the stairs' landing, the kitten on the trail behind. */
export const leadToStairs = (): Step[] => [
  lead([BASKET_AT[0] - 0.24, KITCHEN_DOOR.stoop.z1 + 0.3], 0.1),
  lead([7.0, -0.55], 0.12),
  lead([9.2, 0.15], 0.12),
  // Into the objective's place in front of the landing (passing the lower flight's open side), still facing east.
  lead([STAIRS_AT[0] - 0.3, STAIRS_AT[2] - 0.04], 0.12),
];

/** The floor under the landing in front of the hide spot under the stairs (11.9, 1.3), where its prompt shows. */
export const STAIRS_FRONT: P = [11.95, 1.08];
/** Out from under the landing to the alley floor in front of it. */
const UNDER_OUT: P = [12.05, 0.45];

/** To the floor in front of the stoop under the basket (within its fetch reach, 0.45 m): it hops out and follows again. */
export const fetchKitten = (): Step[] => [
  waitUntil('the kitten in its basket', (w) => kitten(w)?.state === 'basket', { timeout: 20 }),
  goto(UNDER_OUT, { tol: 0.12, timeout: 8 }),
  goto([9.2, 0.15], { tol: 0.12, timeout: 20 }),
  goto([BASKET_AT[0], -0.62], { tol: 0.08, timeout: 30 }),
  goto([BASKET_AT[0], -0.88], { tol: 0.05, timeout: 8, until: kittenFollowing }),
  waitUntil('the kitten out and following', kittenFollowing, { timeout: 8 }),
];

/**
 * Back west from the stairs to the floor in front of the stoop, a hop up onto it (north), and a step on to the door's spot:
 * he stands facing the door, the camera behind him over the alley floor (no wall behind it to tip it down).
 */
export const stairsToStoop = (): Step[] => [
  lead(UNDER_OUT, 0.12),
  lead([9.2, 0.15], 0.12),
  lead([7.0, -0.55], 0.12),
  lead([DOOR_AT[0], -0.62], 0.08),
  face({ yaw: Math.PI }),
  retry(
    [goto([DOOR_AT[0], -0.62], { tol: 0.06, timeout: 6 }), jump({ takeoff: [DOOR_AT[0], -0.86], toward: [DOOR_AT[0], -1.25], hold: 0.14 }), waitUntil('on the stoop', onStoop, { timeout: 3 })],
    onStoop,
    { tries: 3 },
  ),
  goto([DOOR_AT[0], DOOR_AT[2] - 0.02], { tol: 0.05, timeout: 8 }),
  face({ yaw: Math.PI }),
];
