import type { Vec3Tuple } from '../../core/events';
import type { RivalSpec } from '../../actors/dobu/rival';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { CANAL, EAST_LEDGE, FLOOR, GATE, NORTH_QUAY, REACH_ANCHORS, SHELF, TOWERS } from '../../world/regions/storm_drains/reachLayout';
import { reachCampSpawns } from '../../world/regions/storm_drains/reach';

/** Objective ids of M31 (the def in `defs/M31.ts` builds the graph from these). */
export const M31 = {
  gate: 'm31_gate',
  canal: 'm31_canal',
  camp: 'm31_camp',
  message: 'm31_message',
  eel: 'm31_eel',
  home: 'm31_home',
  end: 'm31_end',
} as const;

export const DRAINS_ID = 'storm_drains';

/**
 * The beat of missions.json M31 each objective carries (1 currents and rafts, 2 the sentry towers, 3 the message in the
 * stash, 4 the eel scrap, 5 back to the grate). M31.json's `beat:<n>` triggers fire when the first objective of that beat
 * starts.
 */
export const BEAT_OF: Record<string, number> = {
  [M31.gate]: 1,
  [M31.canal]: 1,
  [M31.camp]: 2,
  [M31.message]: 3,
  [M31.eel]: 4,
  [M31.home]: 5,
  [M31.end]: 5,
};

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M31.gate, M31.canal, M31.camp, M31.message, M31.eel, M31.home, M31.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/**
 * Mission events the script raises (raw `mission:event`s; M31.json triggers are `event:<type>`). The P5-001 file named
 * placeholders; P5-010 renamed each to what the script judges (the old name in brackets).
 */
export const EV = {
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** The first time a swimmer comes into a current (`flow:enter`) [current_first]. */
  currentEnter: 'current_enter',
  /** Swimming against a current: 1.5 s in one with the feet carried down it at under half its speed [current_against]. */
  currentAgainst: 'current_against',
  /** The rat steps onto a raft the first time (`raft:board`) [floating_platform]. */
  raftBoard: 'raft_board',
  /** A raft the rat stands on starts to sink (`raft:sink`) [platform_sink]. */
  raftSink: 'raft_sink',
  /** A sentry's lamp sputters out (`dobu:lamp` gap) while the rat is within 5 m of its tower [lamp_flicker]. */
  lampGap: 'lamp_gap',
  /** A sentry turns its lamp onto a spot (it went suspicious) [lamp_swing]. */
  lampTurn: 'lamp_turn',
  /** The rat walks a pipe of the reach (balance on the shelf pipe or the high pipe) [pipe_balance]. */
  pipeWalk: 'pipe_walk',
  /** The rat stands at the west shelf's foot (the climb onto it) [wall_kick_hint]. */
  shelfFoot: 'shelf_foot',
  /** A camp rat went alert (or a sentry whistled): `detected` for the runtime's count and the optional. */
  detected: 'detected',
  /** A sentry blew its whistle (`dobu:whistle`). */
  whistle: 'sentry_whistle',
  /** The message taken off the stash tin. */
  message: 'got_message',
  /** The stash opened (the message taken): the sentry's mutter. */
  stashOpen: 'stash_open',
  /** The eel scrap taken off the crate lid. */
  eel: 'got_eel',
  /** The eel taken while a sentry is looking (suspicious or more): "Hey! My eel!" */
  eelSeen: 'eel_taken',
  /** A hunting camp rat gave Haru up (`rival:lost`). */
  lostHim: 'lost_him',
} as const;

/** The optional ("Never detected."): the runtime's never_detected over the whole run. */
export const NEVER_SEEN = { id: 'never_detected' } as const;

/** Kept facts (over checkpoint restarts): the run started once, a detection happened. */
export const KEEP = { ran: 'm31_ran', seen: 'm31_seen' } as const;

const anc = (id: string): Vec3Tuple => [...((REACH_ANCHORS[id] ?? STORM_DRAINS_ANCHORS[id])?.pos ?? [0, 0, 0])] as Vec3Tuple;

/** The message (folded paper) on the stash tin, and its Take prompt. */
export const MESSAGE_AT: Vec3Tuple = anc('m31_capsule');
export const MESSAGE_TAKE = 'm31_take_message';
export const MESSAGE_RADIUS = 0.24;
/** The eel scrap on the crate lid, and its Take prompt. */
export const EEL_AT: Vec3Tuple = anc('m31_eel');
export const EEL_TAKE = 'm31_take_eel';
export const EEL_RADIUS = 0.27;

/**
 * P5-048: the junk gate's two mouths. The squeeze is hidden from the chamber (CH2_end's look), so while M31 needs it the
 * marker points at the mouth on the player's side: on the gate step from the chamber (the ring ledge's east end,
 * `gate_mouth`), on the home step from the tunnel behind the junk (`junk_gate`). Raised a centimetre so the ring reads on the
 * floor. Inside the squeeze and past it the objective's own target (reach_quay, entrance_grate) is back.
 */
export const GATE_MOUTH: Vec3Tuple = anc('gate_mouth');
export const GATE_TUNNEL: Vec3Tuple = anc('junk_gate');
export function gateMarker(cur: string | null, feet: Vec3Tuple): Vec3Tuple | null {
  const lift = (p: Vec3Tuple): Vec3Tuple => [p[0], p[1] + 0.01, p[2]];
  // The chamber side: south of the squeeze's chamber end (the whole chamber lies south of the junk wall's face).
  if (cur === M31.gate && feet[2] > GATE.a) return lift(GATE_MOUTH);
  // The tunnel side: north of the squeeze's tunnel end (the reach and the tunnel behind the junk).
  if (cur === M31.home && feet[2] < GATE.b) return lift(GATE_TUNNEL);
  return null;
}

/** The north quay: feet on it (north of the canal's head, on the floor) end the canal step (the raft or the shelf). */
export const onNorthQuay = (p: Vec3Tuple): boolean => p[2] < NORTH_QUAY.z1 - 0.02 && p[1] > FLOOR - 0.04 && p[1] < FLOOR + 0.1;
/** The canal step's marker: the ferry's north end on the north quay. */
export const FERRY_NORTH = 'ferry_north';
/** The west shelf's foot (Ginko's climb hint): within this of `shelf_foot` on the floor. */
export const SHELF_FOOT_NEAR = 0.6;
/** A sentry's lamp going out within this (m, flat) of the rat is Ginko's "Move when it dips". */
export const LAMP_NEAR = 5;
/** Swimming against a current: this long (s) carried down it at under `AGAINST_SHARE` of its speed. */
export const AGAINST_FOR = 1.5;
export const AGAINST_SHARE = 0.5;

/** The camp: the two sentries on their towers and the patrol pair (the region's own spawns). */
export const CAMP_SPAWNS: readonly RivalSpec[] = reachCampSpawns();
export const SENTRY_IDS = TOWERS.map((t) => `sentry_${t.id.slice(-1)}`);
export const CAMP_IDS = CAMP_SPAWNS.map((s) => s.id);

// ---- Hidden cheese -----------------------------------------------------------------------------------------------------

/**
 * Three wedges off the way: in the tunnel's north west corner behind the junk gate (a look back past the squeeze), at the far
 * north end of the narrow east ledge over the canal (a walk along the wall from the south quay), and in the north quay's
 * east corner by the pier (a few steps east of the ferry's north end).
 */
export const CHEESE = {
  tunnel: [-0.58, FLOOR, -4.25] as Vec3Tuple,
  ledge: [(EAST_LEDGE.x0 + EAST_LEDGE.x1) / 2 + 0.03, FLOOR, EAST_LEDGE.z0 + 0.12] as Vec3Tuple,
  pier: [0.98, FLOOR, NORTH_QUAY.z0 + 0.32] as Vec3Tuple,
} as const;

/** The places the solution and the scenarios walk (world x, z). */
export const SPOTS = {
  /** Off the north quay into the canal's head, between the rafts' lanes. */
  canalHead: [-0.02, NORTH_QUAY.z1 - 0.25] as [number, number],
  /** Out on the south quay after the swim home. */
  southQuay: [0.3, -4.9] as [number, number],
  canalX: (CANAL.x0 + CANAL.x1) / 2,
  shelfX: (SHELF.x0 + SHELF.x1) / 2,
} as const;
