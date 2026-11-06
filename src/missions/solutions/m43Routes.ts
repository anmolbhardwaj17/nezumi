import type { Vec3Tuple } from '../../core/events';
import { climbDown, face, goto, jump, retry, shot, sneak, waitUntil, when } from '../../debug/autopilot/steps';
import type { GasChamberSnapshot, Step, Target, World } from '../../debug/autopilot/types';
import { CCTV, sweepOffset } from '../../actors/ai/cctv';
import { BRANCH_X, HOSE, KUJO_ANCHORS, KUJO_CAMERAS, R2_Z, TETSU_TABLE, TRUNK_Z } from '../../world/regions/kujo_facility/layout';
import { STEP_CRATE } from '../m43/data';

/**
 * P6-017: M43's walks in the Kujo facility as autopilot steps (input only), shared by the solution and the headless tests
 * (`m43Routes.test.ts`, `cheeseReach.test.ts`). The way is the region's route B "the cage rack run" (layout.ts `ROUTES`): along
 * the trunk to the branch, off its open end onto the reagent shelf, the bench, the lab floor, the south chamber in its safe
 * phase, cage_room, the crates, R2a's tops, the jump across the cross aisle to R2b, the wash hose down, tetsu_cage. The waits
 * read what a player watches: the staff on their lanes, the camera's sweep, the chamber's lamp.
 * Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const at = (name: string): P => {
  const a = KUJO_ANCHORS[name]?.pos as Vec3Tuple | undefined;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const y = (w: World): number => w.pos()?.[1] ?? 0;
const near = (x: number, h: number, tol = 0.06) => (w: World): boolean => Math.abs(y(w) - h) < tol && w.state().player?.mode === 'ground' && Math.abs((w.pos()?.[0] ?? 0) - x) < 3;
const S = { mode: 'sneak' as const };
const SPRINT = { mode: 'sprint' as const };

export const BRANCH: P = [BRANCH_X, TRUNK_Z];
export const SOUTH_MOUTH: P = at('south_mouth');
export const SOUTH_OUT: P = at('south_out');

// ---- What the bot watches --------------------------------------------------------------------------------------------------

/** Chamber `id` is in its safe phase with at least `left` s to go (the lamp just went dark). */
export const gasSafe = (id: string, left: number) => (w: World): boolean => {
  const c: GasChamberSnapshot | undefined = (w.gasCycle?.() ?? []).find((g) => g.id === id);
  return !!c && c.phase === 'safe' && c.left >= left;
};
/** Dialogue line `line` has started this run (a player hears it). */
export const saidLine = (line: string) => (w: World): boolean => w.events().some((e) => e.type === 'dialogue:line' && (e.data as { line?: string } | undefined)?.line === line);
/** The man `id` walks with his back to the east (facing west of north or south) and is west of `x`. */
export const walkingWest = (id: string, x: number) => (w: World): boolean => {
  const g = w.guard(id);
  return !!g && g.pos[0] < x && Math.sin(g.bodyYaw) < -0.5;
};
/** The man `id` walks east and is east of `x`. */
export const walkingEast = (id: string, x: number) => (w: World): boolean => {
  const g = w.guard(id);
  return !!g && g.pos[0] > x && Math.sin(g.bodyYaw) > 0.5;
};
/** The camera `id` looks more than `deg` degrees off the bearing from its pan joint to (x, z) (it reads the sweep). */
export const cameraOff = (id: string, x: number, z: number, deg: number) => (w: World): boolean => {
  const c = w.camera(id);
  if (!c) return true;
  const want = Math.atan2(x - c.pos[0], z - c.pos[2]);
  return Math.abs(Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw))) > (deg * Math.PI) / 180;
};

/**
 * P6-055: camera `id`'s sweep (a fixed clock a player can watch) keeps the lens more than `deg` degrees off the bearing to (x, z) all
 * the time from `from` to `to` s from now. A camera in a chase or not there reads as clear (the wait never holds the run up).
 */
export const sweepClear = (id: string, x: number, z: number, deg: number, from: number, to: number) => (w: World): boolean => {
  const c = w.camera(id);
  const spec = KUJO_CAMERAS.find((k) => k.id === id);
  if (!c || !spec || c.mode !== 'sweep') return true;
  const shape = { amp: (spec.sweepDeg * Math.PI) / 180, period: CCTV.period, dwell: CCTV.dwell };
  const want = Math.atan2(x - c.pos[0], z - c.pos[2]);
  for (let t = from; t <= to + 1e-6; t += 0.1) {
    const off = want - (c.baseYaw + sweepOffset(c.sweepT + t, shape));
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= (deg * Math.PI) / 180) return false;
  }
  return true;
};

/**
 * A running hop onto a top `h` high: from `start`, along the line through `takeoff`, pressing there; tried again from `start`
 * (a press the frame timing missed, a hop short of the edge). `arrive`: how the walk to `start` ends on each try.
 */
export const hop = (what: string, start: [number, number], takeoff: [number, number], toward: [number, number], h: number, arrive: { mode?: 'sneak'; tol: number } = { tol: 0.12 }): Step[] => [
  retry([goto(start, { ...arrive, timeout: 6 }), jump({ takeoff, toward, hold: 0.3 }), waitUntil('standing', (w) => w.state().player?.mode === 'ground', { timeout: 3 })], (w) => Math.abs(y(w) - h) < 0.05 && w.state().player?.mode === 'ground', { tries: 4 }),
  waitUntil(`on ${what}`, (w) => Math.abs(y(w) - h) < 0.05 && w.state().player?.mode === 'ground', { timeout: 2 }),
];

// ---- The duct and the lab ----------------------------------------------------------------------------------------------

/** From vent_route east along the trunk's top to the branch. */
export const ductToBranch = (): Step[] => [goto([2.9, TRUNK_Z], { tol: 0.12, timeout: 12 }), goto(BRANCH, { tol: 0.05, timeout: 12 })];

/** North along the branch, off its open end (sneaked: a crouch landing) onto the reagent shelf's top, off it onto the bench. */
export const branchToBench = (): Step[] => [
  goto([BRANCH_X, 5.3], { tol: 0.05, timeout: 8 }),
  goto([BRANCH_X, 5.56], { ...S, tol: 0.06, timeout: 10 }),
  waitUntil('down off the branch', (w) => y(w) < 2.0 && w.state().player?.mode === 'ground', { timeout: 4 }),
  // A hard landing may roll him on over the shelf's edge: the goto ends on the bench either way.
  goto([BRANCH_X, 6.05], { ...S, tol: 0.08, timeout: 10 }),
  waitUntil('on the bench', near(BRANCH_X, 0.92), { timeout: 4 }),
];

/** Off the branch onto the shelf's top, west along it (the cheese at its end). */
export const branchToShelfEnd = (): Step[] => [goto([BRANCH_X, 5.3], { tol: 0.05, timeout: 8 }), goto([BRANCH_X, 5.56], { ...S, tol: 0.06, timeout: 10 }), waitUntil('on the shelf', near(BRANCH_X, 1.95), { timeout: 4 }), goto([3.7, 5.55], { ...S, tol: 0.08, timeout: 10 })];

/** Off the bench's north edge to the floor (lab_floor). */
export const benchToFloor = (): Step[] => [goto(at('lab_floor'), { tol: 0.08, timeout: 8 }), waitUntil('on the lab floor', near(BRANCH_X, 0), { timeout: 4 })];

/** Across the lab into the corridor, to the south chamber's mouth. */
export const floorToMouth = (): Step[] => [
  goto([6.5, 6.4], { ...SPRINT, tol: 0.2, timeout: 8 }),
  goto([8.3, 4.5], { ...SPRINT, tol: 0.2, timeout: 8 }),
  goto(at('gas_chamber'), { ...SPRINT, tol: 0.2, timeout: 6 }),
  goto(SOUTH_MOUTH, { tol: 0.06, timeout: 6 }),
];

/** A sprint through the south chamber to its east mouth (started in the safe phase). */
export const throughChamber = (): Step[] => [goto(SOUTH_OUT, { ...SPRINT, tol: 0.1, timeout: 6 })];

// ---- The cage room ---------------------------------------------------------------------------------------------------------

/** From the chamber's east mouth to the foot of the crates, hops up the crates (the high crate is out of the main aisle's sight). */
export const upTheCrates = (): Step[] => [
  goto([15.6, 3.6], { tol: 0.12, timeout: 6 }),
  goto([15.39, 3.15], { tol: 0.05, timeout: 6 }),
  ...hop('the low crate', [15.39, 3.15], [15.39, 2.88], [15.39, 2.5], 0.4),
  ...hop('the high crate', [15.39, 2.56], [15.52, 2.46], [15.8, 2.38], 0.8),
];

/** From the high crate up onto R2a's west end. */
export const upOntoR2a = (): Step[] => [
  ...hop("R2a's tops", [15.72, 2.4], [15.88, 2.38], [16.3, 2.35], 1.2),
];

/** A sprint east along R2a's tops, the sprint jump across the cross aisle onto R2b, along it to the hose. */
export const racksToHose = (mid: Step[] = []): Step[] => [
  jump({ takeoff: [19.47, R2_Z], toward: [21.0, R2_Z], sprint: true, hold: 0.35, steerAir: true }),
  waitUntil('on R2b', (w) => (w.pos()?.[0] ?? 0) > 20.6 && Math.abs(y(w) - 1.2) < 0.05 && w.state().player?.mode === 'ground', { timeout: 5 }),
  ...mid,
  goto([23.4, R2_Z], { ...SPRINT, tol: 0.2, timeout: 6, until: (w) => (w.pos()?.[0] ?? 0) > 23.2 }),
  goto([23.95, R2_Z], { ...S, tol: 0.04, timeout: 6 }),
];

/** North of the hose's axis (the foot's way out is north), or well past it. */
const pastHose = (w: World): boolean => (w.pos()?.[2] ?? 0) >= HOSE.z;

/**
 * Onto the wash hose (sneaked) and down it; off its foot north, past the rack's end, into the main aisle, to the sample crate's south
 * side by tetsu_cage. P6-055: the crate's top stands out of the east camera's blind ring (its bearing is inside the sweep, 1.1 m from
 * the wall, 0.38 m up): `beforeCrate` runs at the rack's end, off the sweep, before the walk there.
 */
export const hoseToAisle = (beforeCrate: Step[] = []): Step[] => [
  sneak(true),
  climbDown([24.075, R2_Z] as Target, { timeout: 20 }),
  sneak(false),
  // Off the foot the way he is already past the hose (he stops a few cm north or south of it, in the 3 cm by the rack's end: the
  // other way runs him into it): north straight on, south round the rack's end by the wall.
  when(pastHose, [goto(at('b_hose_foot'), { tol: 0.1, timeout: 6 })]),
  when((w) => !pastHose(w) && (w.pos()?.[2] ?? 0) < HOSE.z + 0.2, [goto([24.03, 1.95], { tol: 0.1, timeout: 6 }), goto([24.36, 2.1], { tol: 0.1, timeout: 6 }), goto([24.36, 3.1], { tol: 0.12, timeout: 6 })]),
  goto([24.2, 3.6], { tol: 0.1, timeout: 6 }),
  ...beforeCrate,
  goto([23.75, 4.28], { tol: 0.06, timeout: 6 }),
];

/**
 * From the sample crate's south side (by tetsu_cage), a hop onto it, a hop onto the table's top, round to the bars. P6-057: the hop onto
 * the crate carries him 5 to 20 cm past the table hop's line. With the default tolerance he stood "at" its start and pressed off the
 * line. He sneaks onto the line on every try: a try on the crate's top stands in the east camera's bearing, and a miss costs 2 s the
 * gap in the sweep does not have (no wait helps him up there, so the first press has to land). The start is close to where he lands:
 * from further west the walk back slides him off the crate.
 */
export const upToBars = (): Step[] => [
  ...hop('the sample crate', [23.75, 4.28], [23.75, 4.42], [23.75, 4.76], STEP_CRATE.top),
  ...hop('the table', [23.78, 4.8], [23.83, 4.8], [24.1, 4.8], TETSU_TABLE.top, { ...S, tol: 0.03 }),
  goto([24.26, 4.81], { ...S, tol: 0.05, timeout: 6 }),
];

/**
 * P6-055: at the rack's end, the wait for the east camera's sweep to go the far way: the crate's top is in its bearing for about 3 s of
 * every 8, and a rat on it fills the meter in under 2 s. From the walk's end to the table it stays 22 degrees off (15 of cone, 7 spare).
 */
export const CRATE_CLEAR = sweepClear('cam_cages_e', 23.75, 4.76, 22, 0.8, 3.4);

/** Stills on the way (rat height): a player's look at a surface. */
export const look = (name: string, toward: Target | { yaw: number }): Step[] => [face(toward), shot(name)];
