import type { Vec3Tuple } from '../../core/events';
import { BUCKET_STACK, CHANNEL, DUCKBOARD, HALL, L12_IN, L12_X, LOCKERS, MASSAGE, PAGE, PARTITION, PIPE, SENTO_ANCHORS, W_EAST } from '../../world/regions/sento/layout';

/** Objective ids of M26 (the def in `defs/M26.ts` builds the graph from these). */
export const M26 = {
  lockers: 'm26_lockers',
  slit: 'm26_slit',
  page: 'm26_page',
  out: 'm26_out',
  drain: 'm26_drain',
  end: 'm26_end',
} as const;

export const SENTO_ID = 'sento';

/**
 * The beat of missions.json M26 each objective carries (1 the steam, the wet tiles and the bathers' feet; 2 the slit; 3 the
 * slow gnaw; 4 the drain channel). Beat 1's sleepers and feet are on the way to the lockers; its steam and wet tiles are in the
 * bath hall the escape crosses (their lines play on the events there, not on the beat). M26.json's `beat:<n>` triggers fire
 * when the first objective of that beat starts.
 */
export const BEAT_OF: Record<string, number> = {
  [M26.lockers]: 1,
  [M26.slit]: 2,
  [M26.page]: 3,
  [M26.out]: 4,
  [M26.drain]: 4,
  [M26.end]: 4,
};

/** The order of the objectives: the dialogue queue's beat numbers (a stale line of an earlier objective is dropped). */
export const ORDER = [M26.lockers, M26.slit, M26.page, M26.out, M26.drain, M26.end] as const;
export const queueBeat = (id: string | null): number => (id ? (ORDER as readonly string[]).indexOf(id) + 1 : 0);

/** The region's humans (sento/index.ts actors). */
export const MORI_ID = 'mori';
export const ATTENDANT_ID = 'attendant';
export const BENCH_SLEEPER = 'bather_bench';
export const BATH_SLEEPER = 'bather_bath';
export const SLEEPERS = [BENCH_SLEEPER, BATH_SLEEPER] as const;

/** The reach of the first objective (the `lockers` anchor in front of locker 12's door). */
export const LOCKERS_RADIUS = 0.4;

/** Inside locker 12's box: on its floor, between its sides, south of the door (the slit's inner mouth is 4 cm in). */
export const inLocker12 = (p: readonly number[]): boolean =>
  (p[0] ?? 0) > L12_IN.x0 - 0.01 && (p[0] ?? 0) < L12_IN.x1 + 0.01 && (p[2] ?? 0) < L12_IN.z1 - 0.005 && (p[1] ?? 0) < L12_IN.y1 - 0.2;
/** Out of locker 12 again: on the changing room boards in front of the lockers (past the slit's outer mouth). */
export const outOfLocker12 = (p: readonly number[]): boolean => (p[2] ?? 0) > LOCKERS.z1 + 0.05 && (p[1] ?? 0) < 0.3;

/**
 * Mori's notebook page (the region's delicate gnawable `mori_page`, slow gnaw): once it comes free it lies loose on the box's
 * floor by the door, the Take prompt on it (the mouth must be free). Taken it is a carry prop (`item_page`: the HUD's carry
 * chip reads "page") held all the way to the drain (`MissionDef.holdCarry`: no Drop).
 */
export const PAGE_GNAW = 'mori_page';
export const PAGE_ITEM = 'item_page';
export const PAGE_TAKE = 'm26_take_page';
/** Where the freed page lies (the region's `free` look) and the Take prompt's reach. */
export const PAGE_FREE_AT: Vec3Tuple = [PAGE.pos[0] - 0.02, PAGE.pos[1], PAGE.pos[2] + 0.06];
export const PAGE_TAKE_RADIUS = 0.16;
/** The page in the mouth: folded once, its back edge between the incisors, flat out in front of the snout (x across, z out). */
export const PAGE_PROP = { w: 0.045, h: 0.002, d: 0.032 } as const;

/** The tear meter at a gnaw pulse from which Ginko warns (M26.json `event:gnaw_too_fast`: "Easy! You are about to tear it."). */
export const TEAR_WARN = 0.55;

/**
 * Mori leaves the bath for his locker (M26.json `event:mori_leaving`, a fair warning): when the page is half out (a gnaw pulse
 * at `LEAVE_PROGRESS`), when it is out, or `LEAVE_AFTER` s after the rat got into the box, whichever comes first. He gets up
 * off his stool `STAND_AFTER` s after the warning (his "Sate, agaru ka.") and walks to his locker (about 12 m at 0.75 m/s:
 * some 16 s, the clear window to get out first).
 */
export const LEAVE_PROGRESS = 0.5;
export const LEAVE_AFTER = 30;
export const STAND_AFTER = 4;
/** Mori's stand in front of locker 12 (he faces it: south) and how close counts as there. */
export const MORI_LOCKER_AT: Vec3Tuple = [L12_X, 0, LOCKERS.z1 + 0.62];
export const MORI_LOCKER_YAW = Math.PI;
export const MORI_AT_RADIUS = 0.35;
/** Seconds he stands at it before he opens it: a rat still in the box then is found (caught). Then the opening reach (s). */
export const OPEN_AFTER = 1.5;
export const OPEN_SECONDS = 2.5;

/** A walking human's body this close (m, flat) to the rat on the floor: "Feet everywhere" (M26.json `event:bather_feet`). */
export const FEET_NEAR = 0.9;
/** A sleeper this close (m, flat): "Sleeping bathers. Noise fills their wake meter." (`event:bather_sleeping`). */
export const SLEEPER_NEAR = 2.6;
/** The snore bark near a snoring sleeper at most this often (s). */
export const SNORE_GAP = 25;

/** The bath hall's floor (wet tiles everywhere but the duckboard inside the glass door): the rat on it. */
export const inHall = (p: readonly number[]): boolean => (p[2] ?? 0) > PARTITION.z1 + 0.02 && (p[0] ?? 0) < W_EAST.x0 && (p[1] ?? 0) > -0.3;
export const onDuckboard = (p: readonly number[]): boolean => (p[0] ?? 0) > DUCKBOARD.x0 && (p[0] ?? 0) < DUCKBOARD.x1 && (p[2] ?? 0) < DUCKBOARD.z1 && (p[1] ?? 0) > 0.005;
/** Within this (m, flat) of the bath's water: "Atsui na!" from a bather (M26.json `event:bather_hot`). */
export const HOT_NEAR = 2.2;
export const BATH_FRONT_Z = 9.7;

/** The drain channel's head (route B's `b_slide`): the marker while the rat is above the sump. */
export const SLIDE_HEAD: Vec3Tuple = [...((SENTO_ANCHORS['b_slide']?.pos ?? [9.45, 0, CHANNEL.z]) as Vec3Tuple)];
export const DRAIN_RADIUS = 0.5;
export const HALL_X1 = HALL.x1;

/** Mission events the script raises (raw `mission:event`s; M26.json triggers are `event:<type>`). The runtime raises `detected`. */
export const EV = {
  retry: 'retry',
  /** The first wet step on the bath hall's tiles (Ginko's "Wet tiles. Slide if you must"). */
  wetTiles: 'wet_tiles',
  /** Into the bath hall's steam (Ginko's "Steam hides you. Step out of it and everyone sees."). */
  steam: 'steam_cover',
  /** A walking human's feet close by (Haru's "Feet everywhere. Walk between, never under."). */
  feet: 'bather_feet',
  /** The first dozing bather close by (Ginko's wake meter lesson). */
  sleeping: 'bather_sleeping',
  /** A sleeper's wake meter went over half (he stirs: Haru's "The snoring changed. He is waking. Freeze!"). */
  stirring: 'bather_stirring',
  /** A sleeper snores with the rat close (his bark "Guu... guu..."). */
  snore: 'bather_snore',
  /** A sleeper woke (his bark "Nn... nan da?"). */
  waking: 'bather_waking',
  /** Close to the hot bath (a bather's bark "Atsui na!"). */
  hot: 'bather_hot',
  /** Into locker 12's box through the slit (Haru's "Cedar and old coat"). */
  inside: 'inside_locker',
  /** The tear meter near full at a gnaw pulse (Ginko's "Easy! You are about to tear it."). */
  tooFast: 'gnaw_too_fast',
  /** The page tore (the optional is lost). */
  torn: 'page_torn',
  /** Mori gets out of the bath for his locker (Ginko's warning, his "Sate, agaru ka."). */
  moriLeaving: 'mori_leaving',
  /** Mori at his locker opens it and finds the page gone (his "Hm."). */
  moriAtLocker: 'mori_at_locker',
  /** The page in the teeth (Haru reads it; Ginko's "Keep the page. Now run."). */
  pageTaken: 'page_taken',
  /** Into the box: Ginko's bonus ("take the page whole"). */
  optionalGoal: 'optional_goal',
  /** At the end, the page whole ("Not one tear. Mori will never know."). */
  optionalDone: 'optional_done',
} as const;

/** The optional ("Take the page without tearing it."): the page came out whole (kept over restarts). */
export const PAGE_WHOLE = { id: 'page_whole' } as const;

/** Kept facts (over checkpoint restarts): the run started once, the page tore, the page was taken (whole or torn). */
export const KEEP = { ran: 'm26_ran', torn: 'm26_torn', taken: 'm26_taken' } as const;

/** The four digit evidence room code on the page (a per save secret, `SaveData.codes`; M35 opens the evidence room with it). */
export const CODE_KEY = 'evidence_room';

/** Seconds without progress before the nudges (M26.json `idle:20` the bather, `idle:25` the attendant, `idle:30` Ginko and Mori). */
export const IDLE = [20, 25, 30] as const;
/** The rat moved this far (m) from where it stood: progress. */
export const MOVED = 0.5;

/**
 * Three hidden wedges: on the hot water pipe over the changing room's east end (route A: the locker tops and the pipe), behind
 * the massage chair against the glass wall, and on the folded towel on the bath's bucket stack (route B: the stool's hops).
 */
export const CHEESE = {
  pipe: [9.6, PIPE.top, PIPE.z] as Vec3Tuple,
  massage: [(MASSAGE.x0 + MASSAGE.x1) / 2, 0, (MASSAGE.z1 + PARTITION.z0) / 2] as Vec3Tuple,
  buckets: [BUCKET_STACK.x, BUCKET_STACK.top, BUCKET_STACK.z] as Vec3Tuple,
} as const;
