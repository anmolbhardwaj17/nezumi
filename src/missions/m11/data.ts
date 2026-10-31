import { cableLayout } from '../../actors/ai/cctv';
import type { CameraSpawn, HumanSpawn } from '../../actors/ai/spawn';
import type { GuardInfo } from '../../actors/ai/guard';
import type { Vec3Tuple } from '../../core/events';
import { DESK, M11_CCTV, M11_CHAIR, M11_CIG_BOX } from '../../world/regions/pachinko/layout';

/** Objective ids of M11 (the def in `defs/M11.ts` builds the graph from these). */
export const M11 = {
  doors: 'm11_doors',
  rows: 'm11_rows',
  duct: 'm11_duct',
  /** P5-075: along the duct to its open end over the staff room (the drop onto the cabinet). */
  crawl: 'm11_crawl',
  box: 'm11_box',
  exit: 'm11_exit',
  end: 'm11_end',
} as const;

/** Beat number (1 to 5) of an objective id: the five beats of missions.json M11 (the moved in camera beat is beat 5's way out). */
export const BEAT_OF: Record<string, number> = {
  [M11.doors]: 1,
  [M11.rows]: 2,
  [M11.duct]: 3,
  [M11.crawl]: 3,
  [M11.box]: 4,
  [M11.exit]: 5,
  [M11.end]: 5,
};

export const ARCADE_ID = 'shotengai';
export const PACHINKO_ID = 'pachinko';
export const BAGMAN_ID = 'bagman';
export const CUSTOMER_ID = 'm11_customer';
export const STAFF_IDS = ['staff_front', 'staff_mid', 'staff_back'] as const;
export const CAMERA_ID = 'm11_cctv';

/**
 * Mission events the script raises (dialogue triggers of M11.json are `event:<type>`). The camera's own (camera_seen_first,
 * camera_spotted, camera_gnaw_start, camera_off, camera_passed) come from `cctvCamera.ts`.
 */
export const EV = {
  doorOpen: 'door_open',
  ballRolling: 'ball_rolling',
  boxKnocked: 'ball_box_knocked',
  cigNear: 'cigarette_box_near',
  delivered: 'capsule_delivered',
  cigarette: 'cigarette_unlocked',
  fast: 'fast_finish',
  retry: 'retry',
  bagmanSaw: 'bagman_saw_drop',
} as const;

/** The optional ("Finish under 6:00."), judged by the runtime on the results screen. */
export const UNDER_SIX = { id: 'under_six', seconds: 360 } as const;

/** Kept facts (P2-173, over checkpoint restarts): the run has started once (a later script is a retry), the camera's cable is cut. */
export const KEEP = { ran: 'm11_ran', camCut: 'm11_cam_cut' } as const;

/**
 * The customer Haru slips in behind (beat 1): an ambient walker (no eyes, no ears) from the arcade's west along the shop
 * fronts to the doors and through them into the vestibule's inner end, where the script takes him off (he went on into the
 * hall). The doors open for him and hold while he walks through. A new one comes every `CUSTOMER.gap` seconds.
 */
export const CUSTOMER_SPAWN: HumanSpawn = {
  id: CUSTOMER_ID,
  archetype: 'customer',
  at: 'pachinko_walk_w',
  route: [
    { anchor: 'm11_cust_door', wait: 0, look: false },
    { anchor: 'm11_cust_in', wait: 9999, look: false },
  ],
  ambient: true,
};
/**
 * Seconds into the run the first customer sets off (Ginko's opening lines are over as the doors open for him, so her "Now"
 * follows), between one going in and the next setting off, and his arrival reach (m).
 */
export const CUSTOMER = { first: 13, gap: 14, arrive: 0.3 } as const;

/**
 * The parlour's people: three staff walking their aisles (the roar dulls their ears, the aisles are lit; bare handed so they
 * sweep a spill with the broom, P3-009), and the bagman counting money at his desk in the staff room (P3-011: eyes on the cash,
 * a seeded glance up now and then).
 */
export const STAFF_SPAWNS: HumanSpawn[] = [
  { id: 'staff_front', archetype: 'staff', at: 'm11_staff_f1', bareHands: true, route: [{ anchor: 'm11_staff_f1', wait: 3, look: true }, { anchor: 'm11_staff_f0', wait: 3, look: true }] },
  { id: 'staff_mid', archetype: 'staff', at: 'm11_staff_m1', bareHands: true, route: [{ anchor: 'm11_staff_m1', wait: 2.5, look: true }, { anchor: 'm11_staff_m0', wait: 2.5, look: true }] },
  { id: 'staff_back', archetype: 'staff', at: 'm11_staff_b1', bareHands: true, route: [{ anchor: 'm11_staff_b1', wait: 3, look: true }, { anchor: 'm11_staff_b0', wait: 3, look: true }] },
];
export const BAGMAN_SPAWN: HumanSpawn = {
  id: BAGMAN_ID,
  archetype: 'bagman',
  at: 'm11_bagman_chair',
  seat: { at: 'm11_bagman_chair', seat: M11_CHAIR.seat, counter: DESK.top, footZ: 0.36, handZ: 0.42, count: true },
};

/**
 * The camera over the staff corridor (the moved in M13 beat): it sweeps the stretch in front of the staff room door, the
 * way to the back exit (from the door, north east, to the corridor south, south east). Its cable runs north along the wall's
 * foot under the lens; `passed` is the corridor floor past it.
 */
export const CAMERA_SPAWN: CameraSpawn = {
  kind: 'camera',
  id: CAMERA_ID,
  at: { pos: [...M11_CCTV.pos], yaw: M11_CCTV.yaw },
  cable: { side: M11_CCTV.cable.side, run: M11_CCTV.cable.run },
  passed: { at: 'm11_cam_pass', radius: 0.45 },
  // A low light camera: the corridor by the staff room door lies out of its tube's reach (light 0.13 at the rat), where the
  // archetype's 0.05 floor saw a walking rat at 0.13/s. Seen as through moderate light: walking 0.7/s, sneaking 0.2/s.
  overrides: { lightFloor: 0.35 },
};

/** Where the camera's cable is bitten through (on the corridor floor at the wall's foot, under the lens's blind ring). */
export const CAMERA_BITE: Vec3Tuple = cableLayout(M11_CCTV.pos, M11_CCTV.yaw, 0, { side: M11_CCTV.cable.side, run: M11_CCTV.cable.run }).bite;

/** The cigarette box's Drop in prompt (P2-171: in reach 0.24 m, a visible prompt), and how near counts as "by the box". */
export const DROP = { id: 'm11_cig_box', pos: [M11_CIG_BOX.x, DESK.top, M11_CIG_BOX.z] as Vec3Tuple, radius: 0.24, prompt: 'Drop it in', near: 0.75 } as const;

/** Seconds between two "Seen" lines, and the bagman's idle mutters while Haru is in his room. */
export const COOLDOWN = { seen: 15 } as const;
export const BAGMAN_MUTTERS = [
  { at: 8, id: 'M11_b03' },
  { at: 22, id: 'M11_b04' },
] as const;
/** Seconds at least between two of his mutters. */
export const MUTTER_GAP = 12;

/**
 * Whether the bagman sees the drop: he looks up (a glance, or his eyes are off the cash), or he is not calm on his seat. Pure;
 * the script turns a true into the capsule rule's catch.
 */
export function bagmanWatching(g: Pick<GuardInfo, 'seated' | 'state' | 'counting'> | null): boolean {
  if (!g) return false;
  if (!g.seated || (g.state !== 'idle' && g.state !== 'patrol')) return true;
  return !(g.counting?.eyesDown ?? false);
}
