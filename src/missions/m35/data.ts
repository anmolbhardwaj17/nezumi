import type { Vec3Tuple } from '../../core/events';
import { CAMROOM, CAPSULES, EV_CORR, EV_ROOM, GRILLE, HALL, INTERROG, KOBAN_ANCHORS, LOBBY, NOOK, OFFICE, STAIR, W_IH } from '../../world/regions/koban/layout';

/** Objective ids of M35 (the def in `defs/M35.ts` builds the graph from these). */
export const M35 = {
  entry: 'm35_entry',
  cameras: 'm35_cameras',
  drawer: 'm35_drawer',
  keypad: 'm35_keypad',
  pull: 'm35_pull',
  exit: 'm35_exit',
  end: 'm35_end',
} as const;

export const KOBAN_ID = 'koban';

/** The either-order pair (P5-015 `anyOf`): blind or pass the cameras, and Mori's drawer. */
export const PAIR = 'cameras_and_drawer';

/**
 * The beat of missions.json M35 each objective carries (1 the entry, 2 the cameras (and the drawer, moved in from M08: the
 * order choice), 3 the keypad, 4 the magnet pull, 5 the exit vent). M35.json's `beat:<n>` triggers fire when the first
 * objective of that beat starts. The dialogue queue uses the same numbers (the pair shares one, so a line of either member
 * is not dropped when the other one finishes first).
 */
export const BEAT_OF: Record<string, number> = {
  [M35.entry]: 1,
  [M35.cameras]: 2,
  [M35.drawer]: 2,
  [M35.keypad]: 3,
  [M35.pull]: 4,
  [M35.exit]: 5,
  [M35.end]: 6,
};
export const queueBeat = (id: string | null): number => (id ? (BEAT_OF[id] ?? 0) : 0);

/**
 * Mission events the script raises (raw `mission:event`s; M35.json triggers are `event:<type>`). The P5-002 file named
 * placeholders; P5-021 kept the names it could make real and renamed the rest (the old name in brackets).
 */
export const EV = {
  retry: 'retry',
  optionalGoal: 'optional_goal',
  optionalDone: 'optional_done',
  /** The vent the run took (the heist kit's commit zone, `heist:entry`). */
  ventA: 'vent_a_chosen',
  ventB: 'vent_b_chosen',
  /** The pair is open: "Cameras or the desk first." */
  orderHint: 'order_hint',
  /** Haru in the hall, the lobby or on the stairs with the cameras live (once): "Watch the sweep." */
  cameraSweep: 'camera_sweep',
  /** Haru by the transfer grille or in the camera room with the cameras live: "Follow the cable to the camera room." */
  feedCable: 'feed_cable',
  /** The feed cable gnawed through (`camera:blind`). */
  feedCut: 'feed_cut',
  /** The officer sent to look at the blind cameras reached the camera room [feed_cut_officer]. */
  cameraCheck: 'camera_check',
  /** Haru first on a balance line (route A's ceiling pipe, the wing's heating pipe). */
  pipeBalance: 'pipe_balance',
  /** Haru first on a swing (the evidence room fan's pull chain) [cord_swing]. */
  chainSwing: 'chain_swing',
  /** Mori got up for his coffee with Haru in the office [mori_patrol]. */
  moriCoffee: 'mori_coffee',
  /** Mori walks back to his chair with Haru in the office [mori_station]. */
  moriBack: 'mori_back',
  /** Haru in the office while the drawer step is open (once). */
  drawerHint: 'drawer_hint',
  /** Mori's drawer slid open (`drawer:open`), and the keypad cover tag seen in it a moment later. */
  drawerOpen: 'drawer_open',
  gotTag: 'got_tag',
  /** Mori sat down again in front of his open drawer. */
  drawerNoticed: 'drawer_noticed',
  /** The pad answers: a right plate (the first), a wrong one, three wrongs in a row (the alarm), the code. */
  keypadRight: 'keypad_right',
  keypadWrong: 'keypad_wrong',
  keypadAlarm: 'keypad_alarm',
  keypadOk: 'keypad_ok',
  /** Haru in the evidence room while the pull step is open (once): the magnet is ready near the locker. */
  magnetHint: 'magnet_hint',
  /** The first capsule tube pulled (`magnet:pull`), the first clink, all twelve out [capsules_taken]. */
  magnetPull: 'magnet_pull',
  magnetClink: 'magnet_clink',
  capsulesTaken: 'capsules_taken',
  /** A station man went alert after the capsules were taken. */
  capsulesMissed: 'capsules_missed',
  /** A station man or a camera saw Haru: a detection for the grade (a camera raises none itself). */
  detected: 'detected',
} as const;

/** The optional ("Ghost: never detected."). */
export const GHOST = { id: 'ghost' } as const;

/** Kept facts (over checkpoint restarts): the run started once, the vent taken, a detection happened. */
export const KEEP = { ran: 'm35_ran', ventA: 'm35_vent_a', ventB: 'm35_vent_b', seen: 'm35_seen' } as const;

export const anc = (id: string): Vec3Tuple => [...((KOBAN_ANCHORS[id]?.pos ?? [0, 0, 0]) as Vec3Tuple)];

/** The capsule tubes (region props, the magnet's pullables): twelve to pull. */
export const TUBE_IDS: readonly string[] = CAPSULES.map((c) => c.id);
export const TUBE_ITEM = 'capsule_tube';
export const isTube = (id: string | null | undefined): boolean => !!id && TUBE_IDS.includes(id);
/** The tube kept in the mouth on a load at the checkpoint after the pull (the other eleven are stowed). */
export const KEPT_TUBE = TUBE_IDS[TUBE_IDS.length - 1] ?? 'capsule_12';

/** The hall's east end (hall_end, under the east camera): the cameras passed by timing them. */
export const HALL_END: Vec3Tuple = anc('hall_end');
export const HALL_END_RADIUS = 0.45;

/** Mori's chair (his seat) and how far from it he counts as up and away (m, flat). */
export const MORI_SEAT: Vec3Tuple = anc('mori_seat');
export const MORI_AWAY = 1.0;
/** The barks: a station man this close (m) to Haru speaks (a human's voice range). */
export const BARK_NEAR = 12;
/** The idle nudges (s without progress). */
export const IDLE_NUDGE = 30;
export const IDLE_BARKS = [50, 70] as const;

const inBox = (p: Vec3Tuple, b: { x0: number; x1: number; z0: number; z1: number }, pad = 0): boolean => p[0] > b.x0 - pad && p[0] < b.x1 + pad && p[2] > b.z0 - pad && p[2] < b.z1 + pad;
/** On a floor (not up on the duct or a shelf). */
const low = (p: Vec3Tuple): boolean => p[1] < 1.2;

export const inOffice = (p: Vec3Tuple): boolean => inBox(p, OFFICE) && low(p);
export const inLobby = (p: Vec3Tuple): boolean => inBox(p, LOBBY) && p[1] < STAIR.well.top + 0.3;
export const inHall = (p: Vec3Tuple): boolean => inBox(p, HALL) && low(p);
export const onStairs = (p: Vec3Tuple): boolean => p[0] > STAIR.x0 && p[0] < STAIR.x1 && p[2] < STAIR.bottom && p[2] > 0 && p[1] > 0.1 && p[1] < 2.7;
export const inCameraRoom = (p: Vec3Tuple): boolean => inBox(p, CAMROOM) && low(p);
export const inEvidenceRoom = (p: Vec3Tuple): boolean => inBox(p, EV_ROOM);
export const inCorridor = (p: Vec3Tuple): boolean => inBox(p, EV_CORR);
export const inInterrogation = (p: Vec3Tuple): boolean => inBox(p, INTERROG) && low(p);
export const inNook = (p: Vec3Tuple): boolean => inBox(p, NOOK, 0.05);
/** By the transfer grille on the interrogation room's side (the cable runs through it to the camera room). */
export const byGrille = (p: Vec3Tuple): boolean => Math.hypot(p[0] - W_IH.x0, p[2] - GRILLE.z) < 1.2 && low(p);

/** The exit step's spot: exit_vent in the nook. */
export const EXIT_AT: Vec3Tuple = anc('exit_vent');
export const EXIT_RADIUS = 0.3;

// ---- Hidden cheese -----------------------------------------------------------------------------------------------------

/**
 * Three wedges off the way: under the interrogation table (a step north of route B's crossing), under the camera room's
 * monitor desk (the hide spot's corner: a player who blinds the cameras finds it), and in the evidence room's west nook under
 * the fan's pull chain, between the west lockers' end and the corner shelf (out in the evidence camera's sweep while it lives).
 */
export const CHEESE = {
  table: [2.05, 0, 8.95] as Vec3Tuple,
  monitor: [5.55, 0, 10.7] as Vec3Tuple,
  nook: [7.15, 0, 9.85] as Vec3Tuple,
} as const;
