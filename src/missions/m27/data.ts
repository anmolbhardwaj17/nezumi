import type { ActorSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { STAIR_LANDING_Y } from '../../world/regions/back_alley/layout';
import { EAST_ANCHORS, MAZE_TANKS, MORI_WIN, OUT_AC, OUT_AC_Z, SILL_X0, WIN_AC } from '../../world/regions/rooftops/eastLayout';

/** Objective ids of M27 (the def in `defs/M27.ts` builds the graph from these). */
export const M27 = {
  alley: 'm27_alley',
  ladder: 'm27_ladder',
  roofs: 'm27_roofs',
  canyon: 'm27_canyon',
  tail: 'm27_tail',
  window: 'm27_window',
  reveal: 'm27_reveal',
  leave: 'm27_leave',
  vent: 'm27_vent',
  denki: 'm27_denki',
  end: 'm27_end',
} as const;

export const ALLEY_ID = 'back_alley';
export const ROOFTOPS_ID = 'rooftops';

/**
 * The beat of missions.json each objective carries (1 the tail meter, 2 the rooftops beside the street, 3 the reveal at the
 * window, 4 leaving before Shiro notices; Denki's firecracker, moved in from M29, closes beat 4).
 */
export const BEAT_OF: Record<string, number> = {
  [M27.alley]: 1,
  [M27.ladder]: 2,
  [M27.roofs]: 2,
  [M27.canyon]: 2,
  [M27.tail]: 2,
  [M27.window]: 3,
  [M27.reveal]: 3,
  [M27.leave]: 4,
  [M27.vent]: 4,
  [M27.denki]: 4,
  [M27.end]: 4,
};

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window, M27.reveal, M27.leave, M27.vent, M27.denki, M27.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/**
 * Mission events the script raises (`mission:event`, each also a dialogue trigger `event:<type>` in M27.json; `_events` there
 * says when each one fires). `detected` comes from the runtime.
 */
export const EV = {
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** The tail meter went amber from being closer than 4 m (once per stretch). */
  meterClose: 'meter_close',
  /** The tail meter went amber from being farther than 12 m or not seeing him for 3 s (once per stretch). */
  meterFar: 'meter_far',
  /** The tail meter went red. */
  meterRed: 'meter_red',
  /** Mori's tell: he slows and turns his head (a look back is a second off). */
  moriStops: 'mori_stops',
  /** Mori turned round and looks back along the street (his bark). */
  moriLooksBack: 'mori_looks_back',
  /** The fail "Lost him" (the tail meter red for 5 s). */
  tailLost: 'tail_lost',
  /** The first pedestrian within `PED_NEAR` of Haru (flat). */
  pedestrianNear: 'pedestrian_near',
  /** A walker kicked Haru aside (`crowd:kick`). */
  pedestrianKick: 'pedestrian_kick',
  /** Haru on the first outdoor unit over the canyon: the rooftops run beside Mori's street. */
  roofParallel: 'roof_parallel',
  /** Haru on the window unit, the slot to Mori's sill ahead (the double jump). */
  roofGap: 'roof_gap',
  /** Haru on roof D's north coping (the canyon's parapet). */
  rearUpHint: 'rear_up_hint',
  /** Mori at his door (his bark "Shiro, oide."). */
  moriAtDoor: 'mori_at_door',
  /** P7-179: the plank from the window unit lands on the sill's edge (Denki pushed it over: "Plank's across. Go."). */
  plankAcross: 'plank_across',
  /** P7-179: Denki starts pushing the plank over (Haru turned to the way out, or `PLANK_SLIDE.wait` s passed). */
  plankPush: 'plank_push',
  /** At the window the white cat jumps into Mori's arms; Mori says his name. */
  shiroJumps: 'shiro_jumps',
  /** The reveal played: Haru reports to Ginko over the radio. */
  reportGinko: 'report_ginko',
  /** Shiro's ears turn toward Haru while he leaves (his attention at `EARS_AT`). */
  shiroEars: 'shiro_ears',
  /** Shiro's attention full: he saw Haru at the window (the fail "Seen", back to the window). */
  shiroSees: 'shiro_sees',
  /** Haru at the vent behind the window unit: Denki hands over the firecracker. */
  denkiVent: 'denki_vent',
  /** The firecracker in the pouch (lent for the rest of the run; the reward owns it). */
  firecracker: 'firecracker_given',
} as const;

/** The optional ("The tail meter never turns red."): kept fact `KEEP.red` set on any red band all run. */
export const NEVER_RED = { id: 'never_red' } as const;

/** Kept facts (over checkpoint restarts): the run started once, the meter went red once. */
export const KEEP = { ran: 'm27_ran', red: 'm27_red' } as const;

// ---- Mori ---------------------------------------------------------------------------------------------------------------

export const MORI_ID = 'mori';
/** Mori at home in the room (a staged man: the reveal's arms, no senses). */
export const MORI_HOME_ID = 'mori_home';

/**
 * The alley stretch of the tail: Mori walks east down the alley from the arcade's back step to the street end (the hand over:
 * he stops at the curb, and walks on along his own street, the rooftops' canyon). One look back on the way (7 to 9 s of
 * walking). P4-066: he used to walk west to the arcade's back door, 21 m from the roof ladder; the tail now ends 2.5 m from it.
 */
export const MORI_ALLEY: ActorSpawn = {
  id: MORI_ID,
  archetype: 'mori',
  route: ['m27_mori_start', 'm27_mori_mid', 'm27_mori_east', 'm27_mori_curb'],
  tail: { handover: { region: ROOFTOPS_ID, anchor: 'm27_mori_wait' }, lookBack: { min: 7, max: 9 }, seed: 'm27_alley' },
};

/**
 * The canyon: Mori stopped on his street past the first outdoor unit (a staged man while Haru crosses the roofs: no senses),
 * then, when Haru is out over the canyon on that unit, the tailed man in his place (the same spot and stance: the meter runs
 * again) walks the rest of the canyon home to his door. Their bodies are built with the rooftops' load (`arrivalFor`).
 */
export const MORI_WAIT_ID = 'mori_wait';
export const MORI_WAIT: ActorSpawn = { id: MORI_WAIT_ID, archetype: 'mori', at: 'm27_mori_wait', route: [], ambient: true };
export const MORI_STREET: ActorSpawn = {
  id: MORI_ID,
  archetype: 'mori',
  route: ['m27_mori_wait', 'mori_lane_3', 'mori_door'],
  tail: { lookBack: { min: 5, max: 6 }, seed: 'm27_canyon' },
};

/** Mori home: side on to the window (an ambient man: the act poses him; he sees nothing, the cat does). */
export const MORI_HOME: ActorSpawn = { id: MORI_HOME_ID, archetype: 'mori', at: 'm27_mori_home', route: [], ambient: true, bareHands: true };

const east = (n: string): Vec3Tuple => [...((EAST_ANCHORS[n]?.pos ?? [0, 0, 0]) as Vec3Tuple)];
export const MORI_HOME_AT: Vec3Tuple = east('m27_mori_home');
export const MORI_HOME_YAW = EAST_ANCHORS['m27_mori_home']?.yaw ?? Math.PI;

/** His forearms across his chest (the cradle pose, `CRADLE_ARMS`): how far ahead of his feet and how high the cat sits on them. */
export const CRADLE = { z: 0.3, y: 0.9 } as const;

// ---- Shiro at the window -------------------------------------------------------------------------------------------------

/** The white cat by his bowl (held, no hunt), facing Mori; from the sill he is out of view behind the wall south of the window. */
export const SHIRO_BOWL = 'm27_shiro_bowl';
export const SHIRO_BOWL_AT: Vec3Tuple = east(SHIRO_BOWL);
export const SHIRO_BOWL_YAW = EAST_ANCHORS['m27_shiro_bowl']?.yaw ?? 0;
/** Where his feet sit in Mori's arms (in front of the chest, on the forearms), facing the window (west) and Haru. */
export const SHIRO_ARMS_AT: Vec3Tuple = [MORI_HOME_AT[0] + Math.sin(MORI_HOME_YAW) * CRADLE.z, MORI_HOME_AT[1] + CRADLE.y, MORI_HOME_AT[2] + Math.cos(MORI_HOME_YAW) * CRADLE.z];
export const SHIRO_ARMS_YAW = -Math.PI / 2;
/** The reveal's timing (s after Haru is on the sill): Mori turns to the sofa, the cat's jump (its flight lasts `catArc`). */
export const JUMP_AT = 1.6;

/**
 * Shiro's attention from the window while Haru leaves (0 to 1; GAME.md: "leave quietly before Shiro notices"): it rises with
 * Haru near the window (within `NEAR` m flat of the sill): a still rat `still`/s, a sneak `sneak`/s, a walk or run `move`/s,
 * and each noise Haru makes there adds its radius x `noise`. Out of `NEAR` it cools at `cool`/s. At `EARS_AT` his ears turn
 * (Haru's "His ears moved", Mori's "Doushita, Shiro?"); at 1 he sees Haru: the fail "Seen", back to the window checkpoint.
 */
export const ATTENTION = { near: 1.3, still: 0.03, sneak: 0.05, move: 0.16, noise: 0.06, cool: 0.25, ears: 0.3 } as const;
export const EARS_AT = ATTENTION.ears;

/** The sill's middle (the reveal's spot): Haru there is on the sill. */
export const SILL_AT: Vec3Tuple = east('mori_window');
export const onSill = (p: Vec3Tuple): boolean => p[0] > SILL_X0 - 0.03 && p[0] < MORI_WIN.paneX && p[2] > MORI_WIN.z0 - 0.1 && p[2] < MORI_WIN.z1 + 0.1 && Math.abs(p[1] - MORI_WIN.sill) < 0.08;
/** Off the sill and the window unit, down on roof D behind it (out of the window's view): left quietly. */
export const leftWindow = (p: Vec3Tuple): boolean => p[1] < 0.1 && p[1] > -0.1 && p[0] > 26.5 && p[0] < 37.0 && p[2] < WIN_AC.z0 - 0.05;

/**
 * P6-080 (Anmol 2026-11-10: the way back from the sill was "not possible like this": a 0.22 m sill, a 1.2 m slot, a double jump
 * with no run up and a camera along the wall): once the reveal is over a plank lies from the window unit's top over the slot
 * to the sill's outer edge (two slats, a rope band near each end), and Haru walks it back. The way in (the double jump over the
 * slot) is untouched: the script lays the plank only from the leave step on, so no other mission or step ever has it. From
 * `x0` on the unit (its underside on the sun board, `y0`) down to `x1` on the sill's outer 4 cm (`y1`); `half` its half width,
 * `t` its thickness. Its east end stops short of the sill's middle (the window checkpoint's spot) so a restart never stands in it.
 */
export const SILL_PLANK = { x0: WIN_AC.x1 - 0.3, x1: SILL_X0 + 0.04, z: SILL_AT[2], half: 0.11, t: 0.025, y0: WIN_AC.top, y1: MORI_WIN.sill } as const;
/** The plank's walking face (its top) at `x` (m): the underside's straight line plus the thickness. */
export const plankTop = (x: number): number => {
  const P = SILL_PLANK;
  const k = Math.min(1, Math.max(0, (x - P.x0) / (P.x1 - P.x0)));
  return P.y0 + (P.y1 - P.y0) * k + P.t / Math.cos(Math.atan2(P.y1 - P.y0, P.x1 - P.x0));
};
/** On the plank (its top, between its ends). */
export const onPlank = (p: Vec3Tuple): boolean => p[0] > SILL_PLANK.x0 - 0.02 && p[0] < SILL_PLANK.x1 + 0.02 && Math.abs(p[2] - SILL_PLANK.z) < SILL_PLANK.half + 0.03 && Math.abs(p[1] - plankTop(p[0])) < 0.06;

/**
 * The leave step's marker and hint while Haru is still east of the window unit (on the sill, the plank or the coping strip by
 * it): the plank's foot on the unit's top, "Walk the plank". Once on the unit, the step's own marker (the vent behind it) and
 * hint again (`leaveGoal` null).
 */
export const LEAVE_STEP = {
  plank: { at: [WIN_AC.x1 - 0.38, WIN_AC.top, SILL_PLANK.z] as Vec3Tuple, hint: 'Walk the plank back to the window unit' },
} as const;
export function leaveGoal(feet: Vec3Tuple): (typeof LEAVE_STEP)['plank'] | null {
  return feet[1] > 0.9 && feet[0] > WIN_AC.x1 - 0.05 ? LEAVE_STEP.plank : null;
}

/**
 * P7-179: the plank's arrival (it popped in behind Haru before). It waits back over the window unit (Denki behind it) until
 * Haru steps from the window toward the way out (into `sillCamZone`, the camera turning to it) or `wait` s into the leave step, then `delay` s
 * later slides `dist` m down its own line to its place in `time` s, easing out, `lift` m higher at the start (0: on its own
 * line it already rides 4 cm over the unit at the start; any lift raised its east end into the face of a rat at the sill's
 * edge as it came, and its battens pass under the plank inside the unit's top either way, out of sight). Its collider is in place from the start (a rat stepping off the sill early never falls through it).
 */
export const PLANK_SLIDE = { wait: 2.5, delay: 0.3, time: 0.5, dist: 0.9, lift: 0 } as const;
/** The slide's progress (0 to 1, eased out) `t` s after the push starts. */
export function plankSlide(t: number): number {
  const k = Math.min(1, Math.max(0, (t - PLANK_SLIDE.delay) / PLANK_SLIDE.time));
  return 1 - (1 - k) ** 3;
}
/**
 * P7-179: the leave step's camera hint east of the window unit (the sill and the plank over the slot): the view turns to look
 * back toward the unit and holds there (`MissionScriptHost.cameraHint`). On the sill the window pane is 0.2 m behind the rat,
 * so the camera must sit beside and over it: north west (-0.8 rad) frames the rat, the plank running up the frame and its
 * foot's ring on the unit (closer to west, -1.0 to -pi/2, the camera rises almost over the rat and the unit leaves the frame).
 * Only on the sill's outer part and the plank (`sillCamZone`): at the reveal's spot in the sill's middle, facing the window, the
 * follow camera stays behind the rat (there the hint's camera, on the pane side, sat right over its head). Not gated by the
 * rat's facing: a facing gate flipped the camera as the rat turned and the camera relative stick walked it in circles.
 */
export const SILL_CAM = { yaw: -0.8 } as const;
/** East of the window unit, up at the sill and plank's height, west of the reveal's spot (`SILL_AT`, x 38.12): the hint's zone. */
export const sillCamZone = (feet: Vec3Tuple): boolean => feet[1] > 0.9 && feet[0] > WIN_AC.x1 + 0.05 && feet[0] < SILL_X0 + 0.11;

/** Haru out over the canyon on the first outdoor unit (the canyon objective, Mori's spawn). */
export const onFirstUnit = (p: Vec3Tuple): boolean => p[0] > OUT_AC[0].x0 - 0.05 && p[0] < OUT_AC[0].x1 + 0.4 && p[2] > OUT_AC_Z.z0 - 0.02 && Math.abs(p[1] - OUT_AC_Z.top) < 0.08;
/** On roof D's north coping (the rear up hint) and on the window unit (the double jump hint). */
export const onNorthCoping = (p: Vec3Tuple): boolean => p[0] > 27.2 && p[0] < 30.2 && p[2] > 13.75 && p[2] < 14.05 && Math.abs(p[1] - 0.95) < 0.06;
export const onWindowUnit = (p: Vec3Tuple): boolean => p[0] > WIN_AC.x0 - 0.03 && p[0] < WIN_AC.x1 + 0.03 && p[2] > WIN_AC.z0 - 0.03 && p[2] < WIN_AC.z1 + 0.03 && Math.abs(p[1] - WIN_AC.top) < 0.06;

/** A pedestrian this close (m, flat) to Haru: "Feet everywhere." */
export const PED_NEAR = 3;
/** Pedestrians on the canyon's lanes (spawned one at a time from roof C on: each body is built in its own frame). */
export const CROWD_COUNT = 3;
export const CROWD_EVERY = 0.6;
/** Haru past this x on roof C (the antenna's side): the canyon's crowd comes. */
export const CROWD_FROM_X = 18.4;

/** Seconds of the run without progress before Ginko's nudge (`idle:30`). */
export const IDLE_NUDGE = 30;
/** The rat moved this far (m) from where it stood: progress. */
export const MOVED = 0.5;

// ---- Hidden cheese -------------------------------------------------------------------------------------------------------

/**
 * Three wedges off the way: on the alley's stair landing (over Mori's head as he walks by), on the futon airing on roof A's
 * laundry roof (route A's crate stair side), by the north west tank's stand in roof D's laundry maze (under the sheets).
 */
export const CHEESE = {
  landing: [12.65, STAIR_LANDING_Y, 1.15] as Vec3Tuple,
  futon: [7.0, 0.56, 13.15] as Vec3Tuple,
  maze: [(MAZE_TANKS[2]?.x ?? 28.75) + 0.8, 0, MAZE_TANKS[2]?.z ?? 10.6] as Vec3Tuple,
} as const;

