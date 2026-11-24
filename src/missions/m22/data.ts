import type { CrowSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { CABLE, GAP_BC, JUNCTION_BOX, MACHINE, PIPE, ROOF_A, ROOF_B, ROOF_C, ROOF_D, ROOFTOPS_ANCHORS, SPOON, TANK } from '../../world/regions/rooftops/layout';

/** Objective ids of M22 (the def in `defs/M22.ts` builds the graph from these). */
export const M22 = {
  shade: 'm22_shade',
  ring: 'm22_ring',
  cap: 'm22_cap',
  bridge: 'm22_bridge',
  ball: 'm22_ball',
  end: 'm22_end',
} as const;

export const ROOFTOPS_ID = 'rooftops';

/**
 * The beat of missions.json M22 each objective carries (1 the crows, 2 the gusts, 3 the shiny things, 4 Karasu's reveal).
 * M22.json's `beat:<n>` triggers fire when the first objective of that beat starts.
 */
export const BEAT_OF: Record<string, number> = {
  [M22.shade]: 1,
  [M22.ring]: 3,
  [M22.cap]: 3,
  [M22.bridge]: 2,
  [M22.ball]: 3,
  [M22.end]: 4,
};

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M22.shade, M22.ring, M22.cap, M22.bridge, M22.ball, M22.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

export type ShinyId = 'ring' | 'cap' | 'ball';
export const SHINY_IDS: readonly ShinyId[] = ['ring', 'cap', 'ball'];

/**
 * The three shiny things (missions.json M22 beat 3), each a carry prop lying at its region anchor (`rooftops/layout.ts`):
 * the ring on the laundry heaped in the basket under the canopy, the bottle cap on the tank lid by the hatch, the pachinko
 * ball in roof C's box gutter over the cable bridge. Each is carried on its own to Karasu's nest (the deliver objective that
 * names it). `event` is raised the first time it is picked up (M22.json `event:shiny_*`). The prop ids are `item_<name>`: the
 * HUD's carry chip shows the name.
 */
export const SHINIES: Record<ShinyId, { prop: string; anchor: string; event: string; objective: string; label: string }> = {
  ring: { prop: 'item_ring', anchor: 'laundry_ring', event: 'shiny_ring', objective: M22.ring, label: 'ring' },
  cap: { prop: 'item_bottle_cap', anchor: 'tank_cap', event: 'shiny_cap', objective: M22.cap, label: 'bottle cap' },
  ball: { prop: 'item_pachinko_ball', anchor: 'gutter_ball', event: 'shiny_ball', objective: M22.ball, label: 'pachinko ball' },
};
export const shinyOfProp = (prop: string | null | undefined): ShinyId | null => SHINY_IDS.find((k) => SHINIES[k].prop === prop) ?? null;
export const shinyHome = (k: ShinyId): Vec3Tuple => [...((ROOFTOPS_ANCHORS[SHINIES[k].anchor]?.pos ?? [0, 0, 0]) as Vec3Tuple)];

/** The deliver spot at Karasu's nest (an interactable at the `karasu_nest` anchor, in reach from any side). */
export const NEST_DROP = 'karasu_nest_drop';
export const NEST_AT: Vec3Tuple = [...((ROOFTOPS_ANCHORS['karasu_nest']?.pos ?? [0, 0, 0]) as Vec3Tuple)];
export const NEST_RADIUS = 0.42;
/** Karasu's "Come closer" (M22.json bark `event:nest_arrive`): the first time the rat stands this close (m) to the nest. */
export const NEST_ARRIVE = 1.0;

/**
 * Mission events the script raises (raw `mission:event`s; M22.json triggers are `event:<type>`). The crows raise their own:
 * crow_shadow (a dive starts), crow_dodged, crow_cover, crow_hit (`actors/crow/crows.ts`).
 */
export const EV = {
  retry: 'retry',
  /** The opening is heard out: Ginko's bonus ("do not let a single crow touch you"). */
  optionalGoal: 'optional_goal',
  /** At the end, no crow hit all run (Ginko's "Not a feather on you" opens the end talk). */
  optionalDone: 'optional_done',
  /** The first crow lock of the run: the rat stood in open sun (Ginko's "Hug the shade"). */
  exposed: 'daylight_exposed',
  /** A gust's warning (1 s before it blows) while the rat is at the street gap (Ginko's "Wait for it to pass"). */
  gust: 'wind_gust',
  /** On roof C with the ball, at the foot of the parapet the cable leaves from: the wall to get back up (Ginko's hint). */
  tallWall: 'tall_wall',
  /** Onto the lagged parapet pipe (a balance line). */
  balancePipe: 'balance_pipe',
  /** Onto the laundry line (a balance line). */
  laundryLine: 'laundry_line',
  /** At Denki's spoon launcher on roof B (route B's way onto the tank stand). */
  spoon: 'spoon_launcher',
  /** The third shiny thing is in the mouth (Ginko's "Three. Take them to the nest"). */
  threeShinies: 'three_shinies',
  /** The first time the rat stands at Karasu's nest (his "Come closer. I do not bite. Much."). */
  nestArrive: 'nest_arrive',
  /** A shiny thing given to Karasu (each time, `shiny` in its data). */
  given: 'shiny_given',
  /** A dropped shiny thing fell off the roofs: it is put back where it was found. */
  shinyBack: 'shiny_back',
} as const;

/** The optional ("Never hit by a crow."): no crow strike landed all run (kept over restarts). */
export const NO_CROW_HIT = { id: 'no_crow_hit' } as const;

/** Kept facts (over checkpoint restarts): the run started once, a crow hit landed, the taught dive (P7-178) was shown. */
export const KEEP = { ran: 'm22_ran', hit: 'm22_hit', taught: 'm22_taught' } as const;

/**
 * P7-178 (Anmol 2026-11-10: "crows coming, I don't understand that"): the first crow to lock on in the opening step is a taught
 * dive. Its lock holds `hold` s longer while the camera looks up at it circling overhead (`weight` of the way), the
 * line goes up on the hint line (`line`, `lineSecs`) and the cover spots get their tags (`coverSecs`); the other crows wait
 * `calm` s, so the lesson has one crow and one shadow. The dive itself is the usual one (same time, same hit).
 */
export const TEACH = {
  hold: 1.5,
  weight: 0.8,
  calm: 6,
  lineSecs: 9,
  coverSecs: 7,
  hintId: 'm22_crow_dive',
  /** P7-207: the opening holds the crows until no story line is on screen or waiting for this long (s), at most `briefMax` s. */
  briefQuiet: 0.6,
  briefMax: 30,
  line: 'A crow is diving: run under cover or press {dodge} just before it lands',
} as const;

/**
 * P7-178: roof A's cover from the crows the taught dive tags once: under the two AC units on the south parapet (their rails
 * leave a pocket under the body, near the ladder) and in under the laundry canopy (the step's goal).
 */
export const COVER_SPOTS: readonly Vec3Tuple[] = [
  [4.8, 0, 0.4],
  [5.9, 0, 0.4],
  [5.6, 0, 10.4],
];
/**
 * P4-064: the checkpoint on roof C once the ball is picked up (a zone checkpoint the script raises on the pickup: the ball step
 * runs from roof C to the nest, so no objective ends there). A restart at it puts the ball straight into the mouth.
 */
export const CP_BALL = { id: 'cp_ball', zone: 'm22_ball', anchor: 'm22_ball_east' } as const;

/**
 * The third crow (missions.json M22: three crows; the region's own two circle roofs A and B): over roof A's open north east,
 * between the hut and the laundry canopy, so the opening crosses two crows' reach and the tank lid has two crows over it.
 * Roof C, over the gust gap, is crow_b's edge only: the ball's trip is the gusts' test.
 */
export const CROW_C: CrowSpawn = { kind: 'crow', id: 'crow_c', circle: { at: 'crow_circle_c', radius: 1.6, height: 7.2, dir: -1, phaseDeg: 120 }, roost: 'roost_c' };

/** A point (x, z) over a roof's footprint (the roofs, the machine room and the tank stand on roof B): else over a street. */
export function overRoof(x: number, z: number): boolean {
  return [ROOF_A, ROOF_B, ROOF_C, ROOF_D].some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
}

/** The street gap under the cable bridge, with a margin on both roofs (where a gust's warning is said). */
export const GAP_NEAR = { x0: GAP_BC.x0 - 1.2, x1: GAP_BC.x1 + 1.2, z0: CABLE.z - 2.5, z1: CABLE.z + 2.5 } as const;
export const nearGap = (p: Vec3Tuple): boolean => p[0] > GAP_NEAR.x0 && p[0] < GAP_NEAR.x1 && p[2] > GAP_NEAR.z0 && p[2] < GAP_NEAR.z1 && p[1] > MACHINE.top - 1.2;

/** Roof C's floor at the parapet's foot by the junction box (the way back up with the ball). */
export const WALL_FOOT = { x0: ROOF_C.x0, x1: JUNCTION_BOX.x1 + 0.6, z0: JUNCTION_BOX.z0 - 0.6, z1: JUNCTION_BOX.z1 + 1.2 } as const;
export const atWallFoot = (p: Vec3Tuple): boolean => p[0] > WALL_FOOT.x0 && p[0] < WALL_FOOT.x1 && p[2] > WALL_FOOT.z0 && p[2] < WALL_FOOT.z1 && Math.abs(p[1] - ROOF_C.y) < 0.05;

/** Within this flat distance (m) of the spoon's hinge on roof B: Haru spots Denki's spoon. */
export const SPOON_NEAR = { at: [SPOON.x, ROOF_B.y, SPOON.hingeZ] as Vec3Tuple, r: 0.9 } as const;

/** The lagged pipe's line (for the "walking a pipe" line: a balance on `parapet_pipe`). */
export const PIPE_LINE = { id: 'parapet_pipe', x0: PIPE.x0 } as const;
export const LAUNDRY_LINE = 'laundry_line';

/** Seconds of the run without progress before Karasu's nudges (M22.json `idle:30`, bark `idle:35`). */
export const IDLE_NUDGE = 30;
export const IDLE_BARK = 35;

/** The tank lid's box (the bottle cap's roof) for the scenarios and routes. */
export const TANK_LID = { x0: TANK.x0, x1: TANK.x1, z0: TANK.z0, z1: TANK.z1, y: TANK.top } as const;
