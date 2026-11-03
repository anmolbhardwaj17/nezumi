import type { Vec3Tuple } from '../../core/events';
import type { RivalSpec } from '../../actors/dobu/rival';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { NORTH_QUAY, REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import { CHANNEL, DECK, FORT_ANCHORS, JAMB, LEDGER, LEDGER_ROOM, POCKET, YARD } from '../../world/regions/storm_drains/fortLayout';
import { fortCampSpawns } from '../../world/regions/storm_drains/fort';
import { junkGateMarker } from '../junkGate';

/** Objective ids of M33 (the def in `defs/M33.ts` builds the graph from these). */
export const M33 = {
  brief: 'm33_brief',
  tunnel: 'm33_tunnel',
  canal: 'm33_canal',
  culvert: 'm33_culvert',
  gate: 'm33_gate',
  yard: 'm33_yard',
  room: 'm33_room',
  ledger: 'm33_ledger',
  home: 'm33_home',
  end: 'm33_end',
} as const;

export const DRAINS_ID = 'storm_drains';

/**
 * The beat of missions.json M33 each objective carries (1 Denki's shield, 2 the junk gate and the patrol pairs, 3 the sneak
 * takedown (taught in the yard, never required), 4 the ledger, 5 the current channel home). M33.json's `beat:<n>` triggers fire
 * when the first objective of that beat starts.
 */
export const BEAT_OF: Record<string, number> = {
  [M33.brief]: 1,
  [M33.tunnel]: 2,
  [M33.canal]: 2,
  [M33.culvert]: 2,
  [M33.gate]: 2,
  [M33.yard]: 3,
  [M33.room]: 4,
  [M33.ledger]: 4,
  [M33.home]: 5,
  [M33.end]: 5,
};

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M33.brief, M33.tunnel, M33.canal, M33.culvert, M33.gate, M33.yard, M33.room, M33.ledger, M33.home, M33.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/**
 * Mission events the script raises (raw `mission:event`s; M33.json triggers are `event:<type>`). The P5-001 file named
 * placeholders; P5-014 renamed each to what the script judges (the old name in brackets).
 */
export const EV = {
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** Denki's shield is in the gadget slot: his brief at the grate starts (the lent gadget) [block_hint]. */
  shieldGiven: 'shield_given',
  /** Haru stands behind the yard's cover at the middle strip's south end (the rear up line) [rear_up_hint]. */
  behindCover: 'behind_cover',
  /** A patrol pair walks within `PAIR_NEAR` m of Haru in the yard the first time [patrol_pair]. */
  pairNear: 'pair_near',
  /** A lone grunt walks away from Haru within `BACK_NEAR` m: the takedown hint (once) [takedown_hint]. */
  backTurned: 'back_turned',
  /** Haru's takedown landed (`takedown:done` by haru): the optional is lost. */
  takedownDone: 'takedown_done',
  /** A downed grunt stirs (the takedown system's own `mission:event`, 3 s before he wakes). */
  gruntWaking: 'grunt_waking',
  /** Haru is in the ledger pipe (under the shelf, north of the yard's north wall) [pipe_connector]. */
  pipeIn: 'pipe_in',
  /** The ledger picked up (`item:pickup` gonzo_ledger). */
  gotLedger: 'got_ledger',
  /** A squeeze refused the bulky ledger (`player:blocked` squeeze bulky). */
  squeezeBlocked: 'squeeze_blocked',
  /** Haru rides the chute's slide with the ledger [channel_slide]. */
  chuteSlide: 'chute_slide',
  /** The end talk on the north quay: Denki reads the ledger on the radio. */
  ledgerOpen: 'ledger_open',
  /** A camp rat went alert (or the watch post whistled): `detected` for the runtime's count. */
  detected: 'detected',
  /** A camp rat found the downed grunt (`rival:body`) [grunt_found_asleep]. */
  bodyFound: 'body_found',
  /** The downed grunt has been missed 10 s with a grunt near Haru [grunt_missing]. */
  gruntMissing: 'grunt_missing',
  /** The ledger taken while a camp grunt sees Haru (its bark plays with it near). */
  ledgerStolen: 'ledger_stolen',
} as const;

/** The optional ("No takedowns."): a `custom` goal, lost on the first takedown (`KEEP.takedown`), marked done at the end. */
export const NO_TAKEDOWN = { id: 'no_takedowns' } as const;

/** Kept facts (over checkpoint restarts): the run started once, a takedown happened, a detection happened. */
export const KEEP = { ran: 'm33_ran', takedown: 'm33_takedown', seen: 'm33_seen' } as const;

const anc = (id: string): Vec3Tuple => [...((FORT_ANCHORS[id] ?? REACH_ANCHORS[id] ?? STORM_DRAINS_ANCHORS[id])?.pos ?? [0, 0, 0])] as Vec3Tuple;

/** The ledger's spot on the room's floor (the collect step's marker) and the room's channel bank (cp_channel). */
export const LEDGER_AT: Vec3Tuple = [LEDGER.x, DECK + 0.01, LEDGER.z];
export const LEDGER_ITEM = LEDGER.itemId;
/** The ledger is a region prop with this id (`fort.ts`): the carry restored on a cp_channel load. */
export const LEDGER_PROP = 'gonzo_ledger';

/** Denki at the grate: on the landing west of entrance_grate, facing Haru (beat 1). */
export const DENKI_AT: Vec3Tuple = [-0.32, STORM_DRAINS_ANCHORS['entrance_grate']?.pos[1] ?? 0.14, 1.12];

/**
 * P5-102: the tunnel step goes through the chamber's junk gate (hidden from the chamber, CH2_end held), so from the chamber
 * the marker points at the squeeze's chamber mouth (`gate_mouth`, shared with M31); in the squeeze and past it, null (the
 * step's own reach_quay). Every other step: null.
 */
export function tunnelMarker(cur: string | null, feet: Vec3Tuple): Vec3Tuple | null {
  return cur === M33.tunnel ? junkGateMarker('out', feet) : null;
}

/** The north quay (or the culvert north of it): feet there end the canal step (off the ferry, or a swim up). */
export const onNorthQuay = (p: Vec3Tuple): boolean => p[2] < NORTH_QUAY.z1 - 0.02 && p[1] > 0.1 && p[1] < 0.6;
/** Through the junk gate: feet on the deck north of the scrap door's jamb (out of the squeeze). */
export const pastGate = (p: Vec3Tuple): boolean => p[2] < JAMB.z0 - 0.04 && p[1] > DECK - 0.05 && p[0] < CHANNEL.x0;
/** In the yard (the deck between its south and north walls, west of the channel). */
export const inYard = (p: Vec3Tuple): boolean => p[2] < YARD.z1 && p[2] > YARD.z0 && p[0] < CHANNEL.x0 && p[1] > DECK - 0.1;
/** In the ledger pipe (north of the yard's north wall, west of the room). */
export const inPipe = (p: Vec3Tuple): boolean => p[2] < YARD.z0 - 0.05 && p[0] < LEDGER_ROOM.x0 && p[0] > -2.2;

/** The home step's spot: current_channel on the north quay, with the ledger in the mouth. */
export const HOME_AT: Vec3Tuple = anc('current_channel');
export const HOME_RADIUS = 0.35;

/** Takedown lesson: a lone grunt walking away from Haru within this (m, flat) while he sneaks. */
export const BACK_NEAR = 2.2;
/** A patrol pair this close (m, flat) to Haru in the yard: Ginko's pair line. */
export const PAIR_NEAR = 2.5;
/** A grunt's bark plays only with a camp grunt this close (m): the speaker stands near. */
export const BARK_NEAR = 6;
/** Behind the cover at the middle strip's south end: within this of `fort_mid_s`. */
export const COVER_NEAR = 0.45;

/**
 * The fortress's camp (P5-013's five: the watch post sentry and two patrol pairs) and Gori, the sixth of the six Dobu-kai
 * rats missions.json lists: a lone pacer on the yard's west strip by the camp lamp (between lane W and the wall, the lamp's pool, the drum and
 * the bucket), walking north and south with a long look at each end. He is the takedown lesson: alone, his back turned for
 * a few seconds each way, off route A's middle strip (lane W's pair walks between them).
 */
export const GORI_ID = 'fort_gori';
export const GORI_X = -3.12;
export const GORI_ROUTE: Vec3Tuple[] = [
  [GORI_X, DECK, -17.55],
  [GORI_X, DECK, -19.25],
];
export const GORI: RivalSpec = { id: GORI_ID, kind: 'grunt', group: 'camp', at: [...(GORI_ROUTE[0] as Vec3Tuple)], yaw: Math.PI, route: { points: GORI_ROUTE, start: 0.6, pause: 3.5 } };
export const CAMP_SPAWNS: readonly RivalSpec[] = [...fortCampSpawns(), GORI];
export const CAMP_IDS = CAMP_SPAWNS.map((s) => s.id);
export const GRUNT_IDS = CAMP_SPAWNS.filter((s) => s.kind === 'grunt').map((s) => s.id);
/** The pairs' ids (lead and follower): their in-person barks need one near. */
export const PAIR_IDS = ['fort_w_a', 'fort_w_b', 'fort_e_a', 'fort_e_b'] as const;

// ---- Hidden cheese -----------------------------------------------------------------------------------------------------

/**
 * Three wedges off the way: in the pocket under the planks (route C's two squeezes, from the culvert's walkway foot), on the
 * yard's west strip between the camp lamp's bucket and the styro crate (Gori's beat: a takedown or his back), and in the
 * ledger room's north west corner beside the trunk pipe's valve (a few steps west of the ledger).
 */
export const CHEESE = {
  pocket: [-0.55, POCKET.floor, (POCKET.z0 + POCKET.z1) / 2 - 0.25] as Vec3Tuple,
  lamp: [-3.3, DECK, -18.6] as Vec3Tuple,
  room: [LEDGER_ROOM.x0 + 0.36, DECK, LEDGER_ROOM.z0 + 0.12] as Vec3Tuple,
} as const;
