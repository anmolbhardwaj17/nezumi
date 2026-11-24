import { climb, face, goto, hold, hookSwing, jump, retry, shot as shotStep, sneak, wait, waitUntil, zipRide } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { AC5, AC_DEPTH, BA, BACK_ALLEY_ANCHORS, CRATE_TOP, CRATES, VENT_SILL, WEST_LANDING } from '../../world/regions/back_alley/layout';
import { LADDER, ROOF_HOOK_SPOTS, ROOF_VENT, SHOTENGAI_ANCHORS, WALKWAY, type RoofPartId } from '../../world/regions/shotengai/layout';
import { onAc4, onCrates, onSill } from './m05Routes';

/**
 * P3-034: M18's walks as autopilot steps (input only), shared by the solution and the headless tests (`m18Routes.test.ts`).
 * The back alley's route C (P3-029, layout.ts ROUTES.C: the Thread-Line test course from the vent and back), the vent to the
 * arcade's back door, the arcade floor to the walkway ladder and back (route E's ladder: up its east rail, and down it from
 * the landing, grabbed from the air), and the three roof parts' hook swings. Each list starts where its first goto can walk
 * from and ends standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const baXZ = (name: string): P => {
  const a = BACK_ALLEY_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const sgXZ = (name: string): P => {
  const a = SHOTENGAI_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};

// ---- The back alley: route C, the Thread-Line test course ----------------------------------------------------------------

const VENT = baXZ('denki_vent');
const CRATE_LANE_Z = 1.33;
/** The towel over AC4's east side: the foot of the climb on the crates, AC4's top past it. */
const TOWEL_FOOT: P = [6.39, CRATE_LANE_Z];
const AC4_HOOK = baXZ('c_ac4_hook');
const ZIP_START = baXZ('c_zip_start');
/** AC5's top (where the swing lands), the crates (where the zip ends). */
export const AC5_BOX = { x0: AC5.x0, x1: AC5.x1, z0: BA.zN, z1: BA.zN + AC_DEPTH, y: AC5.y1 } as const;
export const onAc5 = (w: World): boolean => grounded(w) && Math.abs(y(w) - AC5.y1) < 0.05 && (w.pos()?.[2] ?? 0) < BA.zN + AC_DEPTH;

/**
 * Up to the course's hook (beat 1), from denki_vent: a hop west off the vent's ledge onto the beer crates (9 cm up), the towel
 * over AC4's east side climbed onto its top, to the hook spot on AC4's front arriving northward (facing the hook across the alley).
 */
export const courseUp = (): Step[] => [
  goto([VENT[0] - 0.05, CRATE_LANE_Z], { tol: 0.05, timeout: 10 }),
  retry([jump({ takeoff: [7.3, CRATE_LANE_Z], toward: [6.85, CRATE_LANE_Z], hold: 0.1 }), waitUntil('up on the crates', onCrates, { timeout: 2 })], onCrates, { tries: 3 }),
  sneak(true),
  goto(TOWEL_FOOT, { tol: 0.03, timeout: 10 }),
  sneak(false),
  retry([face({ yaw: -PI / 2 }), climb([5.9, CRATE_LANE_Z], { timeout: 12 })], onAc4, { tries: 3 }),
  sneak(true),
  goto([AC4_HOOK[0], AC4_HOOK[1] + 0.08], { tol: 0.03, timeout: 10 }),
  goto(AC4_HOOK, { tol: 0.02, timeout: 6 }),
  sneak(false),
];

/** The course's hook (beat 1): the line at hook_ac_s, pumped 2 s, a jump off the far turn onto AC5's top. */
export const courseHook = (shot?: string): Step[] => [hookSwing('hook_ac_s', { out: 'pump', pumpFor: 2, release: 'jump', land: AC5_BOX, timeout: 20, ...(shot ? { shot } : {}) }), waitUntil('on AC5', onAc5, { timeout: 3 })];

/** On the arcade's back landing (dry, 0.2 m up), where the zip line drops Haru (P4-056). */
export const onLanding = (w: World): boolean => grounded(w) && (w.pos()?.[0] ?? 9) < WEST_LANDING.x1 && Math.abs(y(w) - WEST_LANDING.top) < 0.04;

/**
 * The laundry zip line (beat 1), from AC5's top: under its high end, `gadget`, the slide west down the alley over the flood
 * and the drop onto the arcade's back landing (P4-056: forward, by the back door).
 */
export const courseZip = (): Step[] => [sneak(true), goto(ZIP_START, { tol: 0.03, timeout: 10 }), sneak(false), zipRide('laundry_zip', { timeout: 10 }), waitUntil('down on the landing', onLanding, { timeout: 3 })];

/** From where the zip line drops Haru on the landing to the arcade's back door, arcade_back (the link). */
export const landingToArcadeBack = (): Step[] => [goto('arcade_back', { tol: 0.08, timeout: 10 })];

/** Off the crates east onto the vent's ledge, to denki_vent (the course's end, and the mission's). */
export const cratesToVent = (): Step[] => [
  sneak(true),
  goto([CRATES.x1 - 0.1, CRATE_LANE_Z + 0.04], { tol: 0.05, timeout: 10 }),
  goto([VENT_SILL.x0 + 0.12, CRATE_LANE_Z + 0.04], { tol: 0.05, timeout: 8 }),
  waitUntil('down on the vent ledge', onSill, { timeout: 3 }),
  goto(VENT, { tol: 0.05, timeout: 8 }),
  sneak(false),
];

/** From the vent's ledge down onto the alley floor and west along it, a hop up onto the arcade's back landing, arcade_back (the link). */
export const ventToArcadeBack = (): Step[] => [
  goto([VENT[0], 0.6], { tol: 0.1, timeout: 8 }),
  waitUntil('down on the floor', (w) => grounded(w) && y(w) < 0.05, { timeout: 3 }),
  goto([4.0, 0.3], { tol: 0.15, timeout: 20, mode: 'sprint' }),
  goto([WEST_LANDING.x1 + 0.55, 0.05], { tol: 0.06, timeout: 15 }),
  retry([jump({ takeoff: [WEST_LANDING.x1 + 0.25, 0.05], toward: [0.8, 0.05], hold: 0.15 }), waitUntil('up on the landing', (w) => grounded(w) && y(w) > WEST_LANDING.top - 0.03, { timeout: 2 })], (w) => grounded(w) && y(w) > WEST_LANDING.top - 0.03, { tries: 3 }),
  goto('arcade_back', { tol: 0.08, timeout: 10 }),
];

/** On the landing, at the vent's ledge. */
export const onVentLedge = onSill;
export { CRATE_TOP };

// ---- The arcade: the walkway ladder -------------------------------------------------------------------------------------

/** Route E's ladder: the rail approached from the east (facing west), the landing, its west edge over the rail's top. */
const E_FRONT: P = [LADDER.x1 + 0.35, -3.3];
const E_RAIL = sgXZ('e_ladder');
/** On the landing a step south of the ladder's top, west of the vent. */
const LANDING_OUT: P = [WALKWAY.landing.x0 + 0.22, -3.2];
export const onWalkway = (w: World): boolean => grounded(w) && Math.abs(y(w) - WALKWAY.top) < 0.05;
const onFloor = (w: World): boolean => grounded(w) && y(w) < 0.05;
/** The walkway's middle line (the worker's lane), and where the deck is (the box a let go must land in). */
export const LANE_Z = (WALKWAY.z0 + WALKWAY.z1) / 2;
export const DECK = { x0: WALKWAY.x0 + 0.1, x1: WALKWAY.x1 - 0.1, z0: WALKWAY.z0 + 0.06, z1: WALKWAY.z1 - 0.06, y: WALKWAY.top } as const;

/** From the alley mouth (shotengai, coming in from the back alley) across the arcade to the foot of the walkway ladder. */
export const mouthToLadder = (): Step[] => [goto([19.0, 2.6], { tol: 0.2, timeout: 20 }), goto([26.5, -0.6], { tol: 0.2, timeout: 30, mode: 'sprint' }), goto(E_FRONT, { tol: 0.06, timeout: 20 })];

/** At the foot of the walkway ladder's east rail, facing it (ready to climb). */
export const ladderFoot = (): Step[] => [goto([E_RAIL[0] + 0.15, E_RAIL[1]], { tol: 0.04, timeout: 10 }), face({ yaw: -PI / 2 })];

/** Up the walkway ladder's east rail (4.9 m) from its foot, onto the landing and out onto the walkway's middle line. */
export const ladderClimb = (): Step[] => [
  retry([goto([E_RAIL[0] + 0.15, E_RAIL[1]], { tol: 0.04, timeout: 10 }), face({ yaw: -PI / 2 }), goto(E_RAIL, { tol: 0.03, timeout: 8 }), climb([LADDER.x1 - 0.4, LADDER.z], { timeout: 25 })], onWalkway, { tries: 3 }),
  // Off the ladder's top south across the landing, clear of the vent in its east corner, onto the walkway's middle line.
  goto(LANDING_OUT, { tol: 0.1, timeout: 10 }),
  goto([LANDING_OUT[0], LANE_Z], { tol: 0.1, timeout: 10 }),
];

/** Up the walkway ladder from the arcade floor in front of it (`ladderFoot`, then `ladderClimb`). */
export const ladderUp = (): Step[] => [...ladderFoot(), ...ladderClimb()];

/** Out from under the landing's vent (south, between its legs), onto the walkway's middle line (never west off the landing). */
export const ventOut = (): Step[] => [goto([(ROOF_VENT.x0 + ROOF_VENT.x1) / 2, -3.3], { tol: 0.08, timeout: 8, mode: 'sneak' }), goto([(ROOF_VENT.x0 + ROOF_VENT.x1) / 2, LANE_Z], { tol: 0.1, timeout: 8, mode: 'sneak' })];

/**
 * Down the walkway ladder: from the landing a sneak west off its edge at the rail (the paws take the rail in the air, P2-062),
 * sneak held (a slide down the rail, off at its foot), then east away from it.
 */
export const ladderDown = (): Step[] => [
  // Onto the landing from the walkway's middle (a diagonal would cross the north kick plate west of it).
  goto([LANDING_OUT[0], LANE_Z], { tol: 0.1, timeout: 20 }),
  goto(LANDING_OUT, { tol: 0.08, timeout: 8 }),
  goto([WALKWAY.landing.x0 + 0.2, LADDER.z], { tol: 0.04, timeout: 10 }),
  face({ yaw: -PI / 2 }),
  retry(
    [
      sneak(true),
      goto([LADDER.x1 - 0.3, LADDER.z], { tol: 0.03, timeout: 3, until: (w) => w.state().player?.mode === 'climb' }),
      sneak(false),
      waitUntil('on the rail', (w) => w.state().player?.mode === 'climb', { timeout: 1 }),
      // Sneak held slides down the rail and steps off at its foot.
      hold('sneak', { until: onFloor, timeout: 12 }),
    ],
    onFloor,
    { tries: 2 },
  ),
  goto(E_FRONT, { tol: 0.1, timeout: 10 }),
];

/** From the foot of the ladder back across the arcade to the alley mouth and into it (the link to the back alley). */
export const ladderToMouth = (): Step[] => [goto([26.5, -0.6], { tol: 0.2, timeout: 20 }), goto([19.0, 2.6], { tol: 0.2, timeout: 30, mode: 'sprint' }), goto('alley_mouth', { tol: 0.1, timeout: 15 })];

// ---- The roof walkway: the three parts ----------------------------------------------------------------------------------

/**
 * One roof part (beat 2): along the walkway's middle to the spot under its hook, a step south (facing out over the arcade),
 * the line at the hook; the wire coil and the spring by a pumped swing out to their boxes, the LED bead by a climb up the line
 * beside its box; back over the deck, the let go. `got` says when the part is taken (the mission's event, or a place in the
 * headless tests); `mode` is the walk there (sneak near the worker: steps on the steel grating carry).
 */
export const roofPart = (k: RoofPartId, got: (w: World) => boolean, mode: 'walk' | 'sneak' = 'walk', shot?: string, look = false, aimShot?: string): Step[] => {
  const at = ROOF_HOOK_SPOTS[k];
  // P7-172: `aimShot`, a still once the Hook prompt is up over the hook (the walkthrough of the step text).
  // P7-203: as a player aiming would, the camera turned out over the arcade (south) first and a beat for the hook aim
  // framing to ease in (CAMERA.hookAim), so the still shows the hook and its prompt, not the north wall.
  const aim: Step[] = aimShot ? [waitUntil('the hook prompt', (w) => w.state().player?.focus === `hook:hook_roof_${k}`, { timeout: 4 }), ...(look ? [] : [face({ yaw: 0 })]), wait(0.6), shotStep(aimShot)] : [];
  return [
    goto([at[0], LANE_Z], { tol: 0.08, timeout: 40, mode }),
    sneak(true),
    // From the deck's north side a step south onto the spot: the rat ends facing the hook out over the arcade (the line
    // aims only within 70 degrees of the facing).
    goto([at[0], DECK.z0 + 0.1], { tol: 0.05, timeout: 6 }),
    goto([at[0], at[2]], { tol: 0.03, timeout: 6 }),
    sneak(false),
    // `look`: the camera turned south over the arcade first (the swing then stays in front of it).
    ...(look ? [face({ yaw: 0 })] : []),
    ...aim,
    hookSwing(`hook_roof_${k}`, { out: k === 'led' ? 'climb' : 'pump', until: got, land: DECK, timeout: 40, ...(shot ? { shot } : {}) }),
    waitUntil('back on the walkway', onWalkway, { timeout: 3 }),
  ];
};
