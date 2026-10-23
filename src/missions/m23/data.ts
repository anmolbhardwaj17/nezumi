import type { ActorSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { BASIN, CHAIN, FOX, POLE, POLES, ROOF, SHRINE_ANCHORS, SILL, STEPS, STREET_Y, TABLE, TORII, TORII_N, TORII_S, TUNNEL } from '../../world/regions/inari_shrine/layout';
import type { AmbushSpotDef } from '../runtime/def';

/** Objective ids of M23 (the def in `defs/M23.ts` builds the graph from these). */
export const M23 = {
  gate: 'm23_gate',
  tunnel: 'm23_tunnel',
  capsule: 'm23_capsule',
  home: 'm23_home',
  escape: 'm23_escape',
  eaves: 'm23_eaves',
  cable: 'm23_cable',
  end: 'm23_end',
} as const;

export const SHRINE_ID = 'inari_shrine';
export const ROOFTOPS_ID = 'rooftops';

/**
 * The beat of missions.json M23 each objective carries (1 Denki's pellet, 2 the gravel, 3 the capsule, 4 the white cat, 5 the
 * eaves to the rooftops). M23.json's `beat:<n>` triggers fire when the first objective of that beat starts.
 */
export const BEAT_OF: Record<string, number> = {
  [M23.gate]: 1,
  [M23.tunnel]: 2,
  [M23.capsule]: 3,
  [M23.home]: 3,
  [M23.escape]: 4,
  [M23.eaves]: 5,
  [M23.cable]: 5,
  [M23.end]: 5,
};

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M23.gate, M23.tunnel, M23.capsule, M23.home, M23.escape, M23.eaves, M23.cable, M23.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/**
 * Mission events the script raises (raw `mission:event`s; M23.json triggers are `event:<type>`). The runtime and the hunter
 * raise `detected` (Shiro's chase or pounce reports it with `by: 'shiro'`).
 */
export const EV = {
  retry: 'retry',
  /** Denki's pellet is in the pouch (beat 1 heard): Ginko's bonus "escape without using the pellet". */
  optionalGoal: 'optional_goal',
  /** At the end, no pellet thrown all run (Denki's "Then I made a gift for nothing"). */
  optionalDone: 'optional_done',
  /** A loud step or landing on the gravel (Haru's "Gravel! Loud as a drum."). */
  gravelLoud: 'gravel_loud',
  /** The priest is within `PRIEST_NEAR` of Haru (Haru's "The priest. Freeze behind the stone fox."). */
  priestNear: 'priest_near',
  /** The priest heard something (his bark "Hm? Nan no oto da?"). */
  priestNotice: 'priest_notice',
  /** The capsule taken off the offering table: it is empty. */
  capsule: 'capsule_recovered',
  /** The white cat on the north fox statue, without a sound. */
  appears: 'shiro_appears',
  /** He picked an ambush spot ahead of Haru on the way to the eaves (he cuts him off). */
  predicts: 'shiro_predicts',
  /** Hunted, Haru squeezes into a gap between the torii posts (a cat cannot follow). */
  tunnel: 'torii_tunnel',
  /** Hunted, the cat close and a pellet in the pouch (Ginko's "Now. Throw the pellet at his face."). */
  pelletReady: 'pellet_ready',
  /** The pepper pellet's puff got him (he sneezes, blind). */
  pelletHit: 'pellet_hit',
  /** He gave Haru up (the hunter's `lose`): his bark "Mm. Not there." */
  lostYou: 'shiro_lost_you',
  /** His pounce tell: his bark "There." */
  pounce: 'shiro_pounce',
  /** Out of his reach (up a pole, on a rope, on the eave): the escape is done. */
  escaped: 'shiro_escaped',
} as const;

/** The optional ("Escape without using a pellet."): no pellet thrown all run (kept over restarts). */
export const NO_PELLET = { id: 'no_pellet' } as const;

/** Kept facts (over checkpoint restarts): the run started once, a pellet thrown. */
export const KEEP = { ran: 'm23_ran', pellet: 'm23_pellet_used' } as const;

const anc = (id: string): Vec3Tuple => [...((SHRINE_ANCHORS[id]?.pos ?? [0, 0, 0]) as Vec3Tuple)];

/**
 * The capsule (the M04 brass tube) beside the Dobu-kai drop's packet on the offering table, and its Take prompt. Taken, it is
 * stowed (out of the mouth: it is empty and light), so Haru can still throw a pellet and squeeze between torii posts.
 */
export const CAPSULE_AT: Vec3Tuple = anc('m23_capsule');
export const CAPSULE_YAW = 0.3;
export const CAPSULE_TAKE = 'm23_take_capsule';
export const CAPSULE_RADIUS = 0.16;

/** The east end of the torii tunnel (feet past it on the floor, the crossbeams or the ema rail: through the tunnel). */
export const TUNNEL_END_X = TUNNEL.x1;
export const pastTunnel = (p: Vec3Tuple): boolean => p[0] > TUNNEL_END_X && p[2] > TORII_S - 1.5 && p[2] < TORII_N + 1.5;

/** The tunnel's mouth at the forecourt (the gate objective's spot). */
export const MOUTH = 'torii_tunnel_start';
export const MOUTH_RADIUS = 0.5;
/**
 * Heading home west out of the tunnel's mouth: on the floor west of this x the white cat is on the north fox statue (3 m off,
 * his back half turned: he does not see Haru, so his first thought is the ambush ahead). The home objective's spot
 * (`m23_chase`, out of the mouth on the sando's south side) and the chase checkpoint.
 */
export const CHASE = 'm23_chase';
export const APPEAR_X = 7.4;
/** Where the white cat appears: on the north fox statue's plinth (beside the fox), facing the tunnel's mouth. */
export const PERCH = 'm23_perch';
export const PERCH_YAW = -2.3;
/**
 * The hunt starts when Haru's "Ginko! There is a cat!" starts (the cat's lines are said), else this long (s) after the
 * appearance; after a checkpoint restart (the cat already met) after `HUNT_RESTART`.
 */
export const HUNT_AFTER = 18;
export const HUNT_CUE_LINE = 'M23_160';
export const HUNT_RESTART = 1.5;

/**
 * Shiro's ambush spots at the shrine's two ways up (`MissionDef.ambushSpots`): on the gravel by the rain chain's basin
 * (watching `a_basin`, where a rat stands to climb the chain) and by the west festival lantern pole (watching `b_pole`).
 * The escape objective's marker is the eave, so a rat heading for it is predicted to the chain.
 */
export const AMBUSH: readonly AmbushSpotDef[] = [
  { id: 'amb_chain', region: SHRINE_ID, at: 'm23_amb_chain', face: 'a_basin', exits: ['a_basin'] },
  { id: 'amb_pole', region: SHRINE_ID, at: 'm23_amb_pole', face: 'b_pole', exits: ['b_pole'] },
];

/** A rat this high (m) over the floor on a pole, a rope or a line, or up on the eave, is out of the cat's reach. */
export const OUT_OF_REACH = 0.6;
const HIGH_MODES = new Set(['climb', 'balance', 'hang', 'mantle']);
export function outOfReach(mode: string | undefined, feet: Vec3Tuple): boolean {
  if (feet[1] > ROOF.edgeY - 0.2) return true;
  return mode !== undefined && HIGH_MODES.has(mode) && feet[1] > OUT_OF_REACH;
}

/** The priest close (m, flat) to Haru: "The priest. Freeze behind the stone fox." */
export const PRIEST_NEAR = 3.2;
/** Within this (m) of the hunting cat with a pellet left: "Now. Throw the pellet at his face." */
export const PELLET_RANGE = 3.0;
/** A step or landing on the gravel this loud (m) is Haru's "Gravel! Loud as a drum." (a sneak step on gravel is 0.63). */
export const GRAVEL_LOUD = 1.5;

/**
 * M23's priest: he sweeps the forecourt's south gravel between the south fox statue and the fence, his back to the sando (the
 * region's own priest, at the courtyard post facing the tunnel, is taken out: `MissionDef.removeActors`). The best ears in
 * the shrine: gravel under a running rat carries to him.
 */
export const PRIEST_ID = 'priest';
export const PRIEST: ActorSpawn = { id: PRIEST_ID, archetype: 'priest', at: 'm23_priest_post', route: [{ anchor: 'm23_priest_post', wait: 9999, look: false, yaw: Math.PI, work: 'sweep' }] };

/** The rooftops' anchor the shrine's cable arrives at (the end objective). */
export const ANTENNA = 'antenna';
/** The cable's link fires here on the shrine side (`linkAt` roof_eaves to eaves_cable_top): the marker while in the shrine. */
export const CABLE_TOP = 'eaves_cable_top';

/** Seconds of the run without progress before Ginko's nudge and the priest's bark (`idle:30`), the cat's bark (`idle:40`). */
export const IDLE_NUDGE = 30;
export const IDLE_CAT = 40;
/** The rat moved this far (m) from where it stood: progress. */
export const MOVED = 0.5;

// ---- Hidden cheese -----------------------------------------------------------------------------------------------------

/**
 * Three wedges off the way: on the gravel behind the north fox statue's plinth (its hide spot, a few steps off the sando), on
 * the north torii bases' sill in the tunnel's first section (a hop off the stepping slabs), under the offering table's cloth
 * (in from its open north side).
 */
export const CHEESE = {
  fox: [FOX.x, 0, FOX.zRight + FOX.plinth / 2 + 0.14] as Vec3Tuple,
  sill: [10.45, SILL.top, TORII_N - 0.17] as Vec3Tuple,
  cloth: [(TABLE.x0 + TABLE.x1) / 2 + 0.1, 0, (TABLE.z0 + TABLE.z1) / 2 + 0.05] as Vec3Tuple,
} as const;

/** The places the solution and the scenarios walk (world x, z). */
export const SPOTS = {
  /** On the sando at the top of the stone steps (the route's start). */
  stepsTop: [STEPS.x0 + STEPS.tread * STEPS.n + 0.2, 5.0] as [number, number],
  street: [1.7, 5.0] as [number, number],
  streetY: STREET_Y,
  /** At the foot of the west festival lantern pole (its south side, the climb's start). */
  poleFoot: [POLES.p1[0], POLES.p1[1] - 0.2] as [number, number],
  pole: [POLES.p1[0], POLES.p1[1]] as [number, number],
  capTop: POLE.top + 0.02,
  /** Round the tunnel's north west corner from its mouth to the pole (clear of the north stone lantern). */
  cornerNW: [7.3, 6.05] as [number, number],
  basin: [BASIN.x0 + 0.12, CHAIN.z] as [number, number],
  tunnelZ: TORII.z,
} as const;
