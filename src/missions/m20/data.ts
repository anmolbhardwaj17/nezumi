import type { RivalSpec } from '../../actors/dobu/rival';
import type { RoutePoint } from '../../actors/dobu/chase';
import type { Vec3Tuple } from '../../core/events';
import { BACK_ALLEY_ANCHORS, CULVERT, WEST_LANDING } from '../../world/regions/back_alley/layout';
import { CORRIDOR, DUCT, PACHINKO_ANCHORS, RACK, STACK, STAFF_DOOR, STAFF_ROOM } from '../../world/regions/pachinko/layout';

/** Objective ids of M20 (the def in `defs/M20.ts` builds the graph from these). */
export const M20 = {
  staff: 'm20_staff',
  ambush: 'm20_ambush',
  chase: 'm20_chase',
  alley: 'm20_alley',
  drain: 'm20_drain',
  grate: 'm20_grate',
  end: 'm20_end',
} as const;

/**
 * Beat number (1 to 4) of an objective id: the four beats of missions.json M20. 1 the staff room as usual, 2 the ambush (fight
 * or flee; the grab ends it), 3 the chase (the machine rows and out the back, then down the alley), 4 the dive and the drain
 * (the finale's placeholder talk). M20.json's `beat:<n>` triggers use these numbers.
 */
export const BEAT_OF: Record<string, number> = {
  [M20.staff]: 1,
  [M20.ambush]: 2,
  [M20.chase]: 3,
  [M20.alley]: 3,
  [M20.drain]: 4,
  [M20.grate]: 4,
  [M20.end]: 4,
};

export const PACHINKO_ID = 'pachinko';
export const ALLEY_ID = 'back_alley';
export const DRAINS_ID = 'storm_drains';

/** Mission events the script raises (raw `mission:event`s; M20.json's dialogue triggers are `event:<type>`). */
export const EV = {
  quiet: 'parlor_quiet',
  ambush: 'ambush',
  fightOpen: 'fight_open',
  hint: 'group_combat_hint',
  hint2: 'group_combat_hint_2',
  healthLow: 'health_low',
  gruntDown: 'grunt_down',
  grab: 'thief_grab',
  taunt: 'thief_taunt',
  taunt2: 'thief_taunt_2',
  rows: 'chase_rows',
  alley: 'chase_alley',
  rain: 'rain_heavy',
  lost: 'thief_lost',
  regained: 'thief_regained',
  dive: 'thief_dive',
  fiveHits: 'five_hits',
  retry: 'retry',
} as const;

/** The optional ("Land 5 hits."): five bites or lunges that land on Dobu-kai rats in the run (kept over restarts). */
export const FIVE_HITS = { id: 'five_hits', n: 5 } as const;

/** Kept facts (P2-173, over checkpoint restarts): the run started once, the hits landed so far (one key per hit). */
export const KEEP = {
  ran: 'm20_ran',
  hit: (n: number): string => `m20_hit_${n}`,
} as const;

export const GRUNT_IDS = ['dobu_grunt_1', 'dobu_grunt_2', 'dobu_grunt_3'] as const;
export const THIEF_ID = 'dobu_thief';

/** The staff corridor and the staff room behind it (on the floor: where the ambush comes). */
export const BACK = { x0: CORRIDOR.x0, z0: CORRIDOR.z0, floor: 0.3 } as const;
/** Is the rat in the back (the staff corridor or the staff room), down on the floor? */
export function inBack(feet: Vec3Tuple): boolean {
  return feet[0] >= BACK.x0 + 0.05 && feet[2] >= BACK.z0 && feet[1] < BACK.floor;
}

/**
 * P5-075 (Anmol, M11's duct: "it shows you have to go down, but there is nothing like that"): the staff step's marker is the
 * staff door, which a rat who took the duct ("or climb the duct") saw under the duct's floor. While he is in the duct it
 * points along it to its lit open end; once out on the cabinet or the desk, down to the staff room's floor (where the ambush
 * comes). Null elsewhere (the door's own marker).
 */
export const DUCT_STEP = {
  inDuct: { at: PACHINKO_ANCHORS['duct_end']?.pos ?? [DUCT.x1 - 0.25, DUCT.floor, DUCT.z], hint: 'Crawl to the lit end of the duct and drop into the staff room' },
  onTop: { at: PACHINKO_ANCHORS['m11_room_out']?.pos ?? [18.4, 0, 8.3], hint: 'Drop down to the staff room floor' },
} as const satisfies Record<string, { at: Vec3Tuple; hint: string }>;
export function staffDuctGoal(feet: Vec3Tuple): (typeof DUCT_STEP)[keyof typeof DUCT_STEP] | null {
  const inDuct = feet[1] > DUCT.floor - 0.12 && feet[0] > DUCT.x0 - 0.15 && feet[0] < DUCT.x1 + 0.08 && Math.abs(feet[2] - DUCT.z) < DUCT.half + 0.08;
  if (inDuct) return DUCT_STEP.inDuct;
  const upInRoom = feet[0] > STAFF_ROOM.x0 && feet[2] > STAFF_ROOM.z0 && feet[1] >= BACK.floor && feet[1] < DUCT.floor - 0.12;
  return upInRoom ? DUCT_STEP.onTop : null;
}

/** The parlour is empty: "The floor is empty" plays once he is this far (m) into the hall (flat, from the entrance). */
export const QUIET_AFTER = 3.5;

/**
 * The ambush: three Dobu-kai grunts waiting in the staff corridor. They know where he is (aware) and stand and stare while the
 * lines play (`hold`: the grunt's "Surprise, runner" and Haru's "Dobu-kai!" as the staff beat ends, then Ginko's "Fight smart
 * or run" opening the fight beat), then fight as one group (one attack token: P3-014). Where they stand depends on where he
 * came in (`ambushSpawns`).
 */
export const AMBUSH = {
  /** Stare down (s) as they step out. */
  hold: 15,
  /** The staff beat ends with the ambush's lines, or this long (s) after they stepped out at the latest. */
  openMax: 12,
  /** The grab comes when this many grunts are beaten, ... */
  beaten: 2,
  /** ... or this long (s) after the stare down ended, ... */
  fightMax: 40,
  /**
   * ... or once he fled: every grunt still on its feet at least `flee` m off (flat) for `fleeFor` s (out of their reach: up on
   * the cartons, or simply away), or out through the staff door into the hall.
   */
  flee: 3.0,
  fleeFor: 1.0,
  hallX: 14.05,
  /** The fight beat ends with the grab's lines, or this long (s) after the grab at the latest (the thief runs at once). */
  grabMax: 7,
} as const;

/** The corridor's middle line and the stretch a grunt may stand on (clear of the mop bucket and the back exit). */
const CX = (CORRIDOR.x0 + CORRIDOR.x1) / 2;
const ZMIN = 4.6;
const ZMAX = 11.3;

/**
 * The staff room's open floor where grunts step in (they came through its door behind him): inside the door, along the west
 * wall, the open south west and south of the desk. Every one is a cell with room for a Dobu-kai body (routes.test.ts).
 */
export const ROOM_SPOTS: readonly Vec3Tuple[] = [
  [16.3, 0, 9.85],
  [16.35, 0, 8.85],
  [16.4, 0, 10.85],
  [16.5, 0, 7.6],
  [17.3, 0, 7.0],
  [17.3, 0, 10.6],
  [18.3, 0, 6.6],
  [16.9, 0, 11.0],
];

/**
 * Where the three grunts step out, for where he is: in the corridor two on the side with more room and one on the other (all
 * three on the far side when the near one is under 1.3 m), each 1.5 to 2.1 m from him; in the staff room the three
 * `ROOM_SPOTS` nearest 2 m from him, the door side first. Pure.
 */
export function ambushSpawns(feet: Vec3Tuple): RivalSpec[] {
  const make = (i: number, x0: number, z: number): RivalSpec => {
    // Off the carton rack and stack against the corridor's east wall (their footprint plus a body).
    const x = feet[0] <= CORRIDOR.x1 && z > RACK.z0 - 0.15 && z < STACK.z1 + 0.15 ? Math.min(x0, RACK.x0 - 0.2) : x0;
    return { id: GRUNT_IDS[i] as string, kind: 'grunt', group: 'm20_ambush', at: [x, 0, z], yaw: Math.atan2(feet[0] - x, feet[2] - z), aware: true, hold: AMBUSH.hold };
  };
  if (feet[0] > CORRIDOR.x1) {
    const door = ROOM_SPOTS[0] as Vec3Tuple;
    const score = (p: Vec3Tuple): number => Math.abs(Math.hypot(p[0] - feet[0], p[2] - feet[2]) - 2.0) + 0.25 * Math.hypot(p[0] - door[0], p[2] - door[2]);
    const pick = ROOM_SPOTS.filter((p) => Math.hypot(p[0] - feet[0], p[2] - feet[2]) >= 1.3)
      .sort((a, b) => score(a) - score(b))
      .slice(0, 3);
    return pick.map((p, i) => make(i, p[0], p[2]));
  }
  const z = Math.min(ZMAX - 1.6, Math.max(ZMIN + 1.6, feet[2]));
  const north = ZMAX - z;
  const south = z - ZMIN;
  if (Math.min(north, south) < 1.3) {
    const s = north > south ? 1 : -1;
    return [make(0, CX - 0.3, z + s * 1.5), make(1, CX + 0.3, z + s * 1.7), make(2, CX, z + s * 2.2)];
  }
  const s = north >= south ? 1 : -1;
  return [make(0, CX - 0.28, z + s * 1.6), make(1, CX + 0.3, z + s * 1.9), make(2, CX - 0.1, z - s * 1.6)];
}

const pt = (x: number, z: number, move?: RoutePoint['move']): RoutePoint => ({
  at: [x, 0, z],
  ...(move ? { move } : {}),
});

/**
 * The thief's run through the parlour: out of the corridor through the staff door, west along the middle aisle between the
 * islands (the machine rows), round island B's west end, east along the back aisle past the ball boxes, back to the staff door
 * past the cable line's stands, up the corridor and out the propped back exit (his goal: he is out in the alley). All on the
 * floor (no hop: the parlour is flat). The grab joins it at `joinIndex`.
 */
export const HALL_ROUTE: readonly RoutePoint[] = [
  pt(CX, 8.4),
  pt(CX, 5.5),
  pt(13.55, 5.55),
  pt(12.6, 6.1),
  pt(1.35, 6.0),
  pt(1.35, 10.25),
  pt(12.5, 10.3),
  pt(13.3, 6.6),
  pt(13.55, 5.5),
  pt(CX, 5.45),
  pt(CX, 11.25),
  pt(CX, 11.7),
];
/** The route's points west of the staff door before the loop (the grab joins at one of these: 1 the door from the corridor, 3 the hall by it, 4 the aisle's west end). */
export const JOIN = { corridor: 1, door: 2, hall: 3, aisle: 4 } as const;

/** Where the thief joins his route from the grab, for where Haru stood (pure). */
export function joinIndex(feet: Vec3Tuple): number {
  if (feet[0] >= AMBUSH.hallX) return feet[2] <= STAFF_DOOR.z1 + 0.15 && feet[0] < CORRIDOR.x1 ? JOIN.door : JOIN.corridor;
  return feet[0] >= 12.6 ? JOIN.hall : JOIN.aisle;
}

/** The thief's grab spot: in front of Haru's snout (where the capsule is), a little toward where he will run. */
export function grabFrom(feet: Vec3Tuple, yaw: number, join: Vec3Tuple): Vec3Tuple {
  const dx = join[0] - feet[0];
  const dz = join[2] - feet[2];
  const d = Math.hypot(dx, dz) || 1;
  return [feet[0] + Math.sin(yaw) * 0.22 + (dx / d) * 0.12, feet[1], feet[2] + Math.cos(yaw) * 0.22 + (dz / d) * 0.12];
}

/** The grab's thief: tough (a bite only staggers him), the capsule in his mouth, a breath at the start, from the grab spot on. */
export function thiefAfterGrab(feet: Vec3Tuple, yaw: number): RivalSpec {
  const k = joinIndex(feet);
  const points = HALL_ROUTE.slice(k);
  const join = (points[0] as RoutePoint).at;
  const from = grabFrom(feet, yaw, join);
  return {
    id: THIEF_ID,
    kind: 'thief',
    group: 'm20_thief',
    at: from,
    yaw: Math.atan2(join[0] - from[0], join[2] - from[2]),
    run: { points, from, wait: GRAB.wait },
    carry: 'capsule',
    tough: true,
  };
}

/**
 * Where the thief darts in from to the capsule Haru dropped: the staff room's door, the corridor's two ends, the hall by the
 * staff door. The one about 2 m from the capsule and not right on Haru (`thiefEntry`).
 */
export const THIEF_ENTRIES: readonly Vec3Tuple[] = [
  [16.3, 0, 9.85],
  [CX, 0, 4.6],
  [CX, 0, 11.2],
  [13.5, 0, 5.45],
  [16.5, 0, 7.6],
];
export function thiefEntry(capsule: Vec3Tuple, feet: Vec3Tuple): Vec3Tuple {
  const d = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
  const ok = THIEF_ENTRIES.filter((e) => d(e, feet) >= 1.0 && d(e, capsule) >= 1.0);
  const pool = ok.length > 0 ? ok : THIEF_ENTRIES;
  return [...(pool.slice().sort((a, b) => Math.abs(d(a, capsule) - 2.0) - Math.abs(d(b, capsule) - 2.0))[0] as Vec3Tuple)];
}

/**
 * The grab when the capsule lies on the floor (Haru dropped it to fight): the thief darts in from an entry, empty mouthed, to
 * the capsule (the grid's way there, `run.via`), picks it up (the script swaps his mouth item) and runs on to his route.
 */
export function thiefToCapsule(capsule: Vec3Tuple, feet: Vec3Tuple): RivalSpec {
  const from = thiefEntry(capsule, feet);
  const points = HALL_ROUTE.slice(joinIndex(capsule));
  return { id: THIEF_ID, kind: 'thief', group: 'm20_thief', at: from, yaw: Math.atan2(capsule[0] - from[0], capsule[2] - from[2]), run: { points, from, via: [capsule] }, tough: true };
}

/** The thief picks the capsule up within this far (m, flat) of it; snatches it from Haru's mouth within `snatch`. */
export const PICKUP = { reach: 0.2, snatch: 0.45 } as const;

/** A restart at cp_chase: he stands in the corridor by the staff door ahead of Haru, then runs the whole hall loop. */
export const RESTART_AT: Vec3Tuple = [CX, 0, 6.35];
export function thiefRestart(): RivalSpec {
  const points: RoutePoint[] = [{ at: [...RESTART_AT] }, ...HALL_ROUTE.slice(JOIN.corridor)];
  return {
    id: THIEF_ID,
    kind: 'thief',
    group: 'm20_thief',
    at: [...RESTART_AT],
    yaw: Math.PI,
    run: { points, wait: GRAB.restartWait },
    carry: 'capsule',
    tough: true,
  };
}

/**
 * The alley: from just past the arcade's back landing east down the flooded alley (the middle of it, clear of the AC stack,
 * the kitchen stoop, the crates, the trash bags and the bicycle under the stairs) to the drain culvert in the north wall's
 * foot, where he dives in (his goal).
 */
export const ALLEY_ROUTE: readonly RoutePoint[] = [pt(WEST_LANDING.x1 + 0.95, 0.3), pt(8.0, 0.15), pt(11.55, -0.15), pt(CULVERT.x, -0.9), pt(CULVERT.x, -1.32)];
export function thiefAlley(wait: number): RivalSpec {
  const first = (ALLEY_ROUTE[0] as RoutePoint).at;
  return {
    id: THIEF_ID,
    kind: 'thief',
    group: 'm20_thief',
    at: [...first],
    yaw: Math.PI / 2,
    run: { points: ALLEY_ROUTE, wait },
    carry: 'capsule',
    tough: true,
  };
}

/** Seconds: the grab's breath (he stands with it for a beat), a restart's, the alley's after the load and after a restart there. */
export const GRAB = {
  wait: 0.45,
  restartWait: 1.4,
  alleyWait: 1.0,
  alleyRestartWait: 1.4,
} as const;

/**
 * The chase's slack: "Where did he go?" when he is `warn` m or more ahead for `warnFor` s; "Got you in sight" when back within
 * `regain` m. The thief's own `thief:lost` (P3-015: over 8 m for 6 s) is the fail ("Lost him"), once the lines are over or
 * `failMax` s later. Out of the back exit he is gone: Haru has `outGrace` s to follow him out.
 */
export const CHASE = {
  warn: 7.0,
  warnFor: 1.5,
  regain: 4.0,
  failMax: 5.5,
  outGrace: 8,
} as const;

/** The first stretch of the machine rows (the middle aisle west of this x): "Machines, machines, machines!" */
export const ROWS_X = 10.0;

/** The alley's flood starts past the landing: the rain line when he steps down into it. */
export const FLOOD_X = WEST_LANDING.x1 + 0.1;

export const STAFF_DOOR_AT: Vec3Tuple = [...(PACHINKO_ANCHORS['staff_door']?.pos ?? [13.55, 0, 5.45])];
export const DRAIN_AT: Vec3Tuple = [...(BACK_ALLEY_ANCHORS['drain_entrance']?.pos ?? [CULVERT.x, 0, -1.08])];

/** Seconds of the staff beat with no progress before Ginko's nudge, and the walk that counts as progress (m). */
export const IDLE = { after: 30, walk: 1.0 } as const;
