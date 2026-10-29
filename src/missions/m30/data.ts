import type { ActorSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { CABLE, ROOF_C, ROOFTOPS_ANCHORS } from '../../world/regions/rooftops/layout';
import { CATWALK, EAST_ANCHORS, FEED, MAZE_TANK, MAZE_TANKS, NEON, NEON_TOP, ROOFTOPS_ALL_ANCHORS } from '../../world/regions/rooftops/eastLayout';
import type { AmbushSpotDef } from '../runtime/def';

/** Objective ids of M30 (the def in `defs/M30.ts` builds the graph from these). */
export const M30 = {
  karasu: 'm30_karasu',
  cross: 'm30_cross',
  tanks: 'm30_tanks',
  maze: 'm30_maze',
  sign: 'm30_sign',
  lure: 'm30_lure',
  end: 'm30_end',
} as const;

export const ROOFTOPS_ID = 'rooftops';

/**
 * The beat of missions.json M30 each objective carries (1 Karasu's warning, 2 the water tanks, 3 the laundry maze, 4 the
 * neon sign, 5 the end). M30.json's `beat:<n>` triggers fire when the first objective of that beat starts.
 */
export const BEAT_OF: Record<string, number> = {
  [M30.karasu]: 1,
  [M30.cross]: 1,
  [M30.tanks]: 2,
  [M30.maze]: 3,
  [M30.sign]: 4,
  [M30.lure]: 4,
  [M30.end]: 5,
};

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M30.karasu, M30.cross, M30.tanks, M30.maze, M30.sign, M30.lure, M30.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/**
 * Mission events the script raises (raw `mission:event`s; M30.json triggers are `event:<type>`). The runtime and the hunter
 * raise `detected` (the white cat's chase or pounce reports it with `by: 'shiro'`); the region raises `sign_cut` and
 * `sign_tilt` (the stay parts, the sign comes down).
 */
export const EV = {
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** Haru steps onto the cable bridge (Ginko's "The cable. Sneak it."). */
  cable: 'cable_bridge',
  /** Karasu cheers from his dish as Haru goes (bark). */
  cheer: 'karasu_cheer',
  /** The white cat in the open on roof D, held still while he speaks (phase 1). */
  appears: 'shiro_appears',
  /** His tell first in range in a phase: the bell's tick and the tail flick. */
  tell: 'shiro_tell',
  /** He springs from his crouch at an ambush spot (the pounce's tell). */
  ambush: 'shiro_ambush',
  /** His first pounce tell of the mission (Ginko's "Move on the wiggle"). */
  pounceTell: 'shiro_pounce_tell',
  /** A pounce that missed (phase 1 survived). */
  survived: 'shiro_missed',
  /** He stalks again (his rotating barks). */
  stalking: 'shiro_stalking',
  /** Karasu stoops at him (phase 1 to 2). */
  crowHelp: 'crow_swoop_help',
  /** Any crow's dive (a bark). */
  crowSwoop: 'crow_swoop',
  /** He gave Haru up in the maze (phase 2 done). */
  lost: 'shiro_lost',
  /** Haru at the neon sign's feed cable on the catwalk (Ginko's "The wire. Up it to the top of the sign."). */
  signCable: 'sign_cable',
  /** He steps onto the billboard catwalk (the lure works). */
  onCatwalk: 'shiro_on_catwalk',
  /** He waits crouched in the sign bay under Haru. */
  inBay: 'shiro_in_bay',
  /** The sign came down on him: trapped (the script's own, after the region's `sign_tilt`). */
  trapped: 'shiro_trapped',
  /** The sign came down with nobody under it: the fail. */
  early: 'sign_early',
  /** The end: CH3_end's pin shot (s2) and Haru alone after it (s7), raised as those shots start (P4-035). */
  pin: 'cutscene_pin',
  after: 'cutscene_after',
} as const;

/** The optional ("Use no pellets."): no pepper pellet thrown all run (kept over restarts). */
export const NO_PELLET = { id: 'no_pellet' } as const;

/** Kept facts (over checkpoint restarts): the run started once, a pellet thrown, Shiro met. */
export const KEEP = { ran: 'm30_ran', pellet: 'm30_pellet_used', met: 'm30_met' } as const;

export const anc = (id: string): Vec3Tuple => [...((ROOFTOPS_ALL_ANCHORS[id]?.pos ?? [0, 0, 0]) as Vec3Tuple)];

/** Where the white cat appears for phase 1 (held while he speaks) and his facing. */
export const APPEAR = 'm30_shiro_appear';
export const APPEAR_YAW = EAST_ANCHORS[APPEAR]?.yaw ?? -2.2;
/** The hunt starts this long (s) after his line starts, else this long after the appearance; after a restart sooner. */
export const HUNT_AFTER_LINE = 2.5;
export const HUNT_CUE_LINE = 'M30_090';
export const HUNT_AFTER = 14;
export const HUNT_RESTART = 1.5;

/**
 * Phase 1's ambush spots by the west tanks' stands (`MissionDef.ambushSpots`): both watch the maze's west gap, where the
 * phase's marker is, so he waits on Haru's way along roof D's west side.
 */
export const AMBUSH: readonly AmbushSpotDef[] = [
  { id: 'amb_tank_nw', region: ROOFTOPS_ID, at: 'm30_amb_nw', face: 'm30_maze_gate', exits: ['m30_maze_gate'] },
  { id: 'amb_tank_sw', region: ROOFTOPS_ID, at: 'm30_amb_sw', face: 'm30_maze_gate', exits: ['m30_maze_gate'] },
];

/** The laundry maze: inside the square of the four tanks' lines (x, z), where phase 1 ends and phase 2 is played. */
const NW = MAZE_TANKS[2] ?? { x: 28.75, z: 10.6 };
const SE = MAZE_TANKS[1] ?? { x: 34.05, z: 5.8 };
export const MAZE_IN = { x0: NW.x + 0.05, x1: SE.x - 0.05, z0: SE.z + MAZE_TANK.half, z1: NW.z - MAZE_TANK.half } as const;
export const inMaze = (p: Vec3Tuple): boolean => p[1] < 0.3 && p[0] > MAZE_IN.x0 && p[0] < MAZE_IN.x1 && p[2] > MAZE_IN.z0 && p[2] < MAZE_IN.z1;
export const MAZE_GATE = 'm30_maze_gate';
/** Karasu's swoop: the crow that stoops at him (the mission's own, roosting on the billboard's top) and how long he is blind. */
export const KARASU_HELP = 'karasu_m30';
export const SWOOP_BLIND = 7;
export const KARASU_HELPER: ActorSpawn = { kind: 'crow', id: KARASU_HELP, look: 'karasu', circle: { at: 'maze_mid', radius: 3.0, height: 7.6, dir: 1, phaseDeg: 0 }, roost: 'm30_karasu_roost' };

/** Phase 3: the white cat comes back onto roof D under the board and runs to the sign bay (the lure). */
export const BOARD_APPEAR = 'm30_shiro_board';
export const BOARD_YAW = EAST_ANCHORS[BOARD_APPEAR]?.yaw ?? Math.PI / 2;
export const BAY = 'm30_bay';
export const BAY_YAW = 0;
/** On the catwalk's deck (feet within this of its top): the lure's "steps onto the catwalk". */
export const onCatwalk = (p: Vec3Tuple): boolean => Math.abs(p[1] - CATWALK.top) < 0.08 && p[0] > CATWALK.x0 && p[2] > CATWALK.z0 - 0.05 && p[2] < CATWALK.z1 + 0.05;
/** On the sign's top (Haru out of his reach there). */
export const onSignTop = (p: Vec3Tuple): boolean => p[1] > NEON_TOP - 0.1 && p[0] > NEON.x0 - 0.05 && p[0] < NEON.x1 + 0.05;
/** At the feed cable's gland on the deck, or on the cable: Ginko's hint. */
export const atFeedCable = (p: Vec3Tuple): boolean => Math.abs(p[1] - CATWALK.top) < 0.6 && Math.hypot(p[0] - FEED.from[0], p[2] - FEED.from[2]) < 0.6;
/** The neon sign's top by the stay's clamp (phase 3's reach) and the clamp (the marker). */
export const SIGN_TOP = 'neon_sign';
export const STAY_ID = 'neon_stay';

/** The cat's body as a box round his feet for the trap test (0.45 x 0.3 x 0.22 m, along his facing). */
export function catBox(pos: Vec3Tuple, yaw: number): { min: Vec3Tuple; max: Vec3Tuple } {
  const L = 0.225;
  const W = 0.11;
  const hx = Math.abs(Math.sin(yaw)) * L + Math.abs(Math.cos(yaw)) * W;
  const hz = Math.abs(Math.cos(yaw)) * L + Math.abs(Math.sin(yaw)) * W;
  return { min: [pos[0] - hx, pos[1], pos[2] - hz], max: [pos[0] + hx, pos[1] + 0.3, pos[2] + hz] };
}

/** On the cable bridge (the west gap): Ginko's cable line and Karasu's cheer. */
export const onCableBridge = (p: Vec3Tuple): boolean => p[0] > CABLE.x0 + 0.02 && p[0] < CABLE.x1 && Math.abs(p[2] - CABLE.z) < 0.2;

/** Seconds of the run without progress before Ginko's nudge (`idle:30`). */
export const IDLE_NUDGE = 30;
/** The rat moved this far (m) from where it stood: progress. */
export const MOVED = 0.5;

// ---- Hidden cheese -----------------------------------------------------------------------------------------------------

/**
 * Three wedges off the way: on roof C behind the antenna mast's plinth (east of the junction crate, off the walk to the
 * board), in the maze's south east cell by its tank's stand, on the catwalk's east end over the slot (hq_view).
 */
export const CHEESE = {
  mast: [21.8, 0, 11.35] as Vec3Tuple,
  maze: [33.2, 0, 6.75] as Vec3Tuple,
  catwalk: [36.85, CATWALK.top, 1.95] as Vec3Tuple,
} as const;

/** Points the solution and the tests walk (world x, z). */
export const SPOTS = {
  nest: [(ROOFTOPS_ANCHORS['karasu_nest']?.pos ?? [0, 0, 0])[0], (ROOFTOPS_ANCHORS['karasu_nest']?.pos ?? [0, 0, 0])[2]] as [number, number],
  roofCEast: [ROOF_C.x1 - 0.9, 12.8] as [number, number],
} as const;
