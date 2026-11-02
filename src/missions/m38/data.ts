import type { Vec3Tuple } from '../../core/events';
import type { RivalSpec } from '../../actors/dobu/rival';
import { BOILER_DOOR, PIT, SENTO_ANCHORS, SENTO_STEAM, W_EAST } from '../../world/regions/sento/layout';
import { EAST_LEDGE, FLOOR } from '../../world/regions/storm_drains/reachLayout';

/** Objective ids of M38 (the def in `defs/M38.ts` builds the graph from these). */
export const M38 = {
  brief: 'm38_brief',
  changing: 'm38_changing',
  hall: 'm38_hall',
  boiler: 'm38_boiler',
  trap: 'm38_trap',
  cat: 'm38_cat',
  fight: 'm38_fight',
  escape: 'm38_escape',
  outflow: 'm38_outflow',
  home: 'm38_home',
  end: 'm38_end',
} as const;

export const SENTO_ID = 'sento';
export const DRAINS_ID = 'storm_drains';
/** The in-engine cutscene of the meeting and the trap (`src/data/cutscenes/M38_trap.json`). */
export const TRAP_CUTSCENE = 'M38_trap';

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M38.brief, M38.changing, M38.hall, M38.boiler, M38.trap, M38.cat, M38.fight, M38.escape, M38.outflow, M38.home, M38.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/**
 * Mission events the script raises (raw `mission:event`s; M38.json triggers are `event:<type>`). The P5-002 file named
 * placeholders; P5-024 kept the names it could make real and renamed the rest (the old name in brackets).
 */
export const EV = {
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** Ginko's commands are on (the changing room step starts): her two buttons taught by her lines and the HUD chip. */
  commandHint: 'command_hint',
  /** `ally_hold` set Wait here, or Follow (`ally:command` hold ok). */
  allyWaiting: 'ally_waiting',
  allyFollowing: 'ally_following',
  /** A distract command sent (`ally:command` distract ok). */
  ginkoDistract: 'ginko_distract',
  /** Her rattle sent the attendant to look (`ally:rattle` start with a guard): her "Now." */
  ginkoReady: 'ginko_ready',
  /** The attendant sent to look by her rattle: his "Nani no oto?" (with him near). */
  ginkoDistractAttendant: 'ginko_distract_attendant',
  /** Back on the trail after a trip (`ally:state` back to follow or wait). */
  ginkoBack: 'ginko_back',
  /** She cannot follow a move (a climb): she calls once (`ally:call`) [new]. */
  ginkoCall: 'ginko_call',
  /** Haru climbs the bath towel on the lockers' end (the tops line) [tile_wall_kick]. */
  towelClimb: 'towel_climb',
  /** Haru on the locker tops (the tops line's lookout) [steam_pipe]. */
  onTops: 'on_tops',
  /** The meeting starts (the cutscene's first shot): its lines (M38_110 to 130) are the cutscene's own. */
  meetingStart: 'meeting_start',
  /** The trap springs (the cutscene's third shot, or its skip): its lines (M38_140, 150, 360) are the cutscene's own. */
  trapSprung: 'trap_sprung',
  /** Play resumes in the trap (the cutscene ended or was skipped): the grunts' "Nobody leaves the boiler room!" [trap_sprung]. */
  trapClosed: 'trap_closed',
  /** The cat step starts with the fish scraps in the pouch: "The cat wants fish." */
  scrapHint: 'scrap_hint',
  /** A fish scrap thrown (`throw:event` scrap). */
  scrapThrown: 'scrap_thrown',
  /** The market cat eats a scrap (`ai:marketcat` eat): turned for good. */
  catTurned: 'cat_turned',
  /** The two door grunts stop holding and come for Haru (the cat turned): "Get the grey one!" (a grunt's bark). */
  gruntChase: 'grunt_chase',
  /** The shield fight starts (the grunts' hold ends). */
  shieldFightStart: 'shield_fight_start',
  /** The first raise of the shield, or the first strike blocked, in the fight. */
  blockHint: 'block_hint',
  perfectBlock: 'perfect_block',
  /** Both door grunts beaten. */
  shieldFightWon: 'shield_fight_won',
  /** A grunt within `CHASE_NEAR` of Ginko in the fight: "Grab the silver one!" (a grunt's bark). */
  ginkoChased: 'ginko_chased',
  /** Haru back through the door gap into the hall on the escape [chain_swing]. */
  outDoor: 'out_door',
  /** Haru inside a thick steam volume on the escape (once). */
  steamCover: 'steam_cover',
  /** Haru in the steam with a grunt within `BARK_NEAR` m: "I cannot see!" (a grunt's bark). */
  steamCoverGrunt: 'steam_cover_grunt',
  /** Ginko lost a pip (`ally:hurt`) [ginko_hit]. */
  ginkoHit: 'ginko_hit',
  /** Ginko out (the mission fails, "Ginko is hurt"). */
  ginkoOut: 'ginko_out',
  /** On the storm drains' landing at the grate. */
  grateReached: 'grate_reached',
  /** A detection (a guard's alert by the runtime, Ginko spotted). */
  detected: 'detected',
} as const;

/** The optional ("Ginko is never hurt."): a `custom` goal, lost on her first lost pip (`KEEP.hurt`), marked done at the end. */
export const UNHURT = { id: 'ginko_unhurt' } as const;

/** Kept facts (over checkpoint restarts): the run started once, Ginko was hurt, her pips. */
export const KEEP = { ran: 'm38_ran', hurt: 'm38_hurt', pip2: 'm38_pips_2', pip1: 'm38_pips_1' } as const;

/** Read a sento anchor's feet. */
export const sentoAt = (id: string): Vec3Tuple => [...((SENTO_ANCHORS[id]?.pos ?? [0, 0, 0]) as Vec3Tuple)] as Vec3Tuple;

// ---- The bathhouse ---------------------------------------------------------------------------------------------------

/** Inside the bath hall past the glass door's duckboard (the changing room step's line). */
export const inHall = (p: Vec3Tuple): boolean => p[2] > 5.25 && p[0] < W_EAST.x0 && p[1] > -0.2;
/** In the boiler room (east of the east wall; its floor, not the sump). */
export const inBoilerRoom = (p: Vec3Tuple): boolean => p[0] > W_EAST.x1 && p[1] > -0.2;
/** The staff door's gap: hall side (the hall step's spot) and boiler room side. */
export const DOOR_HALL = sentoAt('door_hall');
export const DOOR_BOILER = sentoAt('door_boiler');
export const DOOR_GAP_Z = BOILER_DOOR.z1 - BOILER_DOOR.gap / 2;
/** The hall step ends with Haru this close to the door's hall side (m, flat) and Ginko within `WITH_HER` m of him. */
export const DOOR_RADIUS = 0.4;
/** Ginko counts as with Haru within this (m, flat). */
export const WITH_HER = 1.9;
/** The boiler room step: Haru at boiler_room within this (m), Ginko in the boiler room. */
export const MEET = sentoAt('boiler_room');
export const MEET_RADIUS = 0.35;

/** The envoy (`dobu_envoy`, in person: MissionDef.cast) by the firewood facing Haru at the meeting. */
export const ENVOY_AT: Vec3Tuple = [12.9, 0, 3.38];

/** In the sump (feet on its floor, west of the outflow): the escape step's end. */
export const inSump = (p: Vec3Tuple): boolean => p[0] > W_EAST.x1 - 0.1 && p[0] < PIT.x1 && p[2] > PIT.z0 && p[2] < PIT.z1 && p[1] < PIT.floor + 0.15;
/** The drain channel's head on the hall floor (route B's b_slide). */
export const SLIDE_HEAD = sentoAt('b_slide');
export const SLIDE_NEAR = 0.7;
/** The outflow in the sump (the link to storm_drains.sento_outflow). */
export const DRAIN_AT = sentoAt('drain_channel');
/** The steam volumes the escape counts as cover (the hall's low ones). */
export const ESCAPE_STEAM = SENTO_STEAM.filter((v) => v.id === 'steam_east' || v.id === 'steam_aisle');
export const inSteam = (p: Vec3Tuple, v: { pos: readonly number[]; radii: readonly number[] }): boolean => {
  const dx = (p[0] - (v.pos[0] ?? 0)) / (v.radii[0] ?? 1);
  const dz = (p[2] - (v.pos[2] ?? 0)) / (v.radii[2] ?? 1);
  return dx * dx + dz * dz < 1.3;
};

// ---- The trap: the two door grunts, the hired market cat ----------------------------------------------------------------

export const ATTENDANT_ID = 'attendant';
/** The throwable the mission hands over at the cat step (two scraps a job, P5-022). */
export const SCRAP = 'fish_scrap';
export const CAT_ID = 'market_cat';
/**
 * The two Dobu-kai grunts in the way at the door (the shield fight): held in a stare down until the cat is turned, more than
 * the fight camera's 2.6 m from the meeting spot so the throw's view is free (`CAMERA.foe.near`).
 */
export const GRUNT_IDS = ['m38_grunt_a', 'm38_grunt_b'] as const;
export const GRUNT_AT: Readonly<Record<(typeof GRUNT_IDS)[number], Vec3Tuple>> = {
  m38_grunt_a: [11.8, 0, 7.05],
  m38_grunt_b: [12.45, 0, 7.6],
};
/** They face the meeting spot (Haru). */
export const GRUNT_YAW: Readonly<Record<(typeof GRUNT_IDS)[number], number>> = { m38_grunt_a: 2.79, m38_grunt_b: 3.02 };
/** A long stare down (s): the script ends it when the cat is turned (`holdRival(id, 0)`). */
export const GRUNT_HOLD = 600;
export const GRUNTS: readonly RivalSpec[] = GRUNT_IDS.map((id) => ({ id, kind: 'grunt', group: 'm38_door', at: [...GRUNT_AT[id]] as Vec3Tuple, yaw: GRUNT_YAW[id], aware: true, hold: GRUNT_HOLD }));

/** A grunt's bark plays only with a grunt this close to Haru (m): the speaker stands near. */
export const BARK_NEAR = 6;
/** A grunt this close to Ginko in the fight: "Grab the silver one!" */
export const CHASE_NEAR = 1.0;

// ---- The storm drains: the outflow to the grate --------------------------------------------------------------------------

/** On the storm drains' landing at entrance_grate (the home step), Ginko with him. */
export const GRATE_RADIUS = 0.3;
/**
 * P5-024 attempt 2: the storm drains' chamber lights (staging `light`, render only, the CH2_end cold fill and rim; in the
 * scene at 0 in play, so no new program) at this level from the grate to the mission's end: the end talk on the dark
 * landing read mean 0.09 (lightcheck WARN) from the far side of the landing. Back to 0 when the script lets go.
 */
export const TALK_LIGHT = 0.7;

// ---- Hidden cheese -----------------------------------------------------------------------------------------------------

/**
 * Three wedges off the way: on the locker tops over locker 20 (the tops line's lookout, up the bath towel), on the boiler
 * room floor behind the hot water tank (between it and the east wall), and on the storm drains' east ledge at its north end
 * past the outflow pipe (the way home turns south).
 */
export const CHEESE = {
  tops: [7.8, 1.8, 0.25] as Vec3Tuple,
  tank: [14.78, 0, 4.95] as Vec3Tuple,
  ledge: [(EAST_LEDGE.x0 + EAST_LEDGE.x1) / 2 + 0.05, FLOOR, EAST_LEDGE.z0 + 0.25] as Vec3Tuple,
} as const;
