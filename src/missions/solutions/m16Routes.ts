import type { GuardInfo } from '../../actors/ai/guard';
import { face, goto, jump, retry, sneak, squeak, wait, waitUntil, when } from '../../debug/autopilot/steps';
import { routeOverFlood } from './m05Routes';
import type { Step, World } from '../../debug/autopilot/types';
import { CHEST, DEN_ANCHORS, TRENCH } from '../../world/regions/den/layout';
import { PEST_IDS } from '../m16/data';

/**
 * P3-031: M16's walks as autopilot steps (input only), shared by the solution and the headless tests. What the bot reads is
 * what a player sees: where the two exterminators stand and which way they face (their floor cones), the pups on screen and
 * the HUD's pup chip (`World.pups`).
 */
type P = [number, number];
const PI = Math.PI;
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/** The men (null while one is not in the region). */
export const men = (w: World): GuardInfo[] => PEST_IDS.map((id) => w.guard(id)).filter((g): g is GuardInfo => g !== null);

/** He faces east (toward the van) or west (into the alley), by his gaze. */
export const facingEast = (g: GuardInfo): boolean => Math.sin(g.yaw) > 0.5;
export const facingWest = (g: GuardInfo): boolean => Math.sin(g.yaw) < -0.5;

/** The point is in his forward cone (`deg` each side) within `range` m. */
export const inCone = (g: GuardInfo, p: readonly number[], range = 8, deg = 65): boolean => {
  const dx = (p[0] ?? 0) - g.pos[0];
  const dz = (p[2] ?? 0) - g.pos[2];
  const d = Math.hypot(dx, dz);
  if (d > range) return false;
  if (d < 0.05) return true;
  const a = Math.atan2(dx, dz) - g.yaw;
  return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < (deg * PI) / 180;
};

const calm = (g: GuardInfo): boolean => g.state === 'idle' || g.state === 'patrol';

/**
 * Stand still: a man looks this way within 8 m (his cone on the rat), one is within 1.8 m, or one is not calm within 10 m.
 * A still rat at the alley's walls in the dusk is about invisible; a walking one in a cone is not.
 */
export const exposed = (w: World): boolean => {
  const p = w.pos();
  if (!p) return true;
  return men(w).some((g) => {
    const d = flat(g.pos, p);
    return d < 1.8 || (!calm(g) && d < 10) || inCone(g, p);
  });
};

/** No man within `m` meters (a squeak is heard about 4 m off by an exterminator: he would come to look). */
export const menFar = (m = 5.6) => (w: World): boolean => {
  const p = w.pos();
  return !!p && men(w).every((g) => flat(g.pos, p) > m);
};

/** The pups' counts (the HUD chip). */
const counts = (w: World) => w.pups()?.counts ?? null;
/** A pup of the line sits and waits (he stopped): a squeak calls it on. */
export const lineSitting = (w: World): boolean => {
  const c = counts(w);
  return !!c && c.waiting > 0;
};
/** No pup of the line is held at a stretch it cannot do (a climb, a step too high): they all walk on Haru's trail. */
export const lineFree = (w: World): boolean => (w.pups()?.pups ?? []).every((p) => p.place < 0 || p.follower !== 'blocked');
/** At least `n` pups in the line. */
export const lineAtLeast = (n: number) => (w: World): boolean => (counts(w)?.line ?? 0) >= n;

/** Squeak when the line sits and no man is near enough to hear it. */
export const callOn = (): Step => when((w) => lineSitting(w) && menFar()(w) && !exposed(w), [squeak(), wait(0.4)]);

/**
 * A walk with the pups: leg by leg (short legs), standing still while a man looks this way, and calling the line on with a
 * squeak at each leg's start when it sat down in a stop.
 */
export const lead = (points: readonly P[], o: { tol?: number; timeout?: number } = {}): Step[] =>
  points.flatMap((pt) => [callOn(), goto(pt, { tol: o.tol ?? 0.12, timeout: o.timeout ?? 40, holdWhile: exposed })]);

// ---- The AC stack (back alley route A's first legs) ---------------------------------------------------------------------

/** The west landing's step (0.2 m, too high for a pup's hop): the run up and the take off on the alley floor. */
const LANDING_RUN: P = [1.95, -0.35];
const LANDING_TAKEOFF: P = [1.42, -0.35];
const onLanding = (w: World): boolean => w.state().player?.mode === 'ground' && (w.pos()?.[1] ?? 0) > 0.15;
/** On AC2's top at its east end (the laundry line runs off the top's west half), and the floor in front of its face below. */
const AC2_EAST: P = [2.4, -1.29];
const AC2_DROP: P = [2.42, -0.8];

/**
 * Up the AC stack at the alley's west end (route A's first legs, `ROUTES.A`: AC1's coil guard and the mantle, AC2's side and
 * the mantle) from the floor in front of it: a hop onto the west landing, the climb onto AC1 (the wedge on its top on the
 * way), the climb onto AC2. The pups cannot climb: the line waits at the landing's step. `top` runs on AC2 (a squeak, a shot).
 */
export const acStackUp = (cheese: P, top: Step[] = []): Step[] => {
  const a = routeOverFlood();
  return [
    goto(LANDING_RUN, { tol: 0.08, timeout: 15 }),
    face({ yaw: -PI / 2 }),
    retry([goto(LANDING_RUN, { tol: 0.08, timeout: 6 }), jump({ takeoff: LANDING_TAKEOFF, toward: [0.9, -0.35], hold: 0.14 }), waitUntil('on the west landing', onLanding, { timeout: 3 })], onLanding, { tries: 3 }),
    // Onto AC1 (its coil guard), sneaking on the steel; the wedge a step west on its top; AC2's side.
    ...a.slice(0, 4),
    goto(cheese, { tol: 0.06, timeout: 6 }),
    ...a.slice(4, 6),
    sneak(true),
    // To AC2's east end, clear of the laundry line's start (it leaves the top's west half for AC4 across the alley).
    goto(AC2_EAST, { tol: 0.06, timeout: 6 }),
    ...top,
    sneak(false),
    // Off AC2's front onto the floor (a landing roll), and back to the front pup, which waits where the trail went up the
    // landing's step (within 0.4 m it walks on with Haru again).
    goto(AC2_DROP, { tol: 0.1, timeout: 8 }),
    waitUntil('down on the alley floor', (w) => w.state().player?.mode === 'ground' && (w.pos()?.[1] ?? 1) < 0.05, { timeout: 4 }),
    goto([LANDING_TAKEOFF[0] + 0.14, LANDING_TAKEOFF[1]], { tol: 0.08, timeout: 8 }),
    waitUntil('the line with Haru again', lineFree, { timeout: 4 }),
  ];
};

// ---- The den ----------------------------------------------------------------------------------------------------------

const DRAIN_X = (TRENCH.x0 + TRENCH.x1) / 2;
/** Out of the trench on its west bank: a walking hop up its 10 cm face from a short run (pups hop it too). */
const BANK_RUN: P = [TRENCH.x0 + 0.85, 1.3];
const BANK_TAKEOFF: P = [TRENCH.x0 + 0.2, 1.3];
const BANK_TOP: P = [TRENCH.x0 - 0.35, 1.3];
const onFloor = (w: World): boolean => (w.pos()?.[1] ?? -1) > -0.02 && (w.pos()?.[0] ?? 9) < TRENCH.x0 - 0.02;
/** The drawer slot, from the middle room side (east) to the west room (as M07's walk home). */
const CHEST_EAST: P = [CHEST.cx + CHEST.thickness / 2 + 0.25, CHEST.gapZ];
const CHEST_WEST: P = [(DEN_ANCHORS['a_chest_west']?.pos[0] ?? -1.1) - 0.05, CHEST.gapZ];
const NEST = DEN_ANCHORS['spawn_nest']?.pos ?? [-2.1, 0, 1.01];

/** From the culvert (den.drain_exit) out of the trench, across the middle room, through the drawer slot, to Haru's nest. */
export const drainToNest = (): Step[] => [
  goto([DRAIN_X - 0.1, 1.3], { tol: 0.1, timeout: 10 }),
  retry([goto(BANK_RUN, { tol: 0.06, timeout: 8 }), face({ yaw: -PI / 2 }), jump({ takeoff: BANK_TAKEOFF, toward: BANK_TOP, hold: 0.14 }), waitUntil('up on the den floor', onFloor, { timeout: 3 })], onFloor, { tries: 3 }),
  callOn(),
  goto([-0.2, 1.3], { tol: 0.1, timeout: 15 }),
  goto(CHEST_EAST, { tol: 0.05, timeout: 15 }),
  face({ yaw: -PI / 2 }),
  retry([goto(CHEST_EAST, { tol: 0.06, timeout: 10 }), face({ yaw: -PI / 2 }), goto(CHEST_WEST, { tol: 0.1, timeout: 20 })], (w) => (w.pos()?.[0] ?? 0) < CHEST.cx - CHEST.thickness / 2 - 0.02, { tries: 2 }),
  callOn(),
  // Past the nest toward the west wall first, so the line files in after him out of the slot, then back onto the nest.
  goto([NEST[0] - 0.45, NEST[2] + 0.25], { tol: 0.1, timeout: 15 }),
  callOn(),
  goto([NEST[0], NEST[2]], { tol: 0.08, timeout: 15 }),
];
