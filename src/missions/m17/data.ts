import type { RivalSpec } from '../../actors/dobu/rival';
import type { Vec3Tuple } from '../../core/events';
import { CHARCOAL_BOX, GADOSHITA_ANCHORS, GRILL } from '../../world/regions/gadoshita/layout';
import { BIKES, SHOTENGAI_ANCHORS, SHUTTER_GAP, SG, VENDING, VENDING_FRONT } from '../../world/regions/shotengai/layout';

/** Objective ids of M17 (the def in `defs/M17.ts` builds the graph from these). */
export const M17 = {
  notice: 'm17_notice',
  lose: 'm17_lose',
  exit: 'm17_exit',
  lane: 'm17_lane',
  fight: 'm17_fight',
  deliver: 'm17_deliver',
  end: 'm17_end',
} as const;

/**
 * Beat number of an objective id, in play order: 1 notice the tail, 2 lose it (missions.json beats 1 to 3: the taunts play
 * in it), 3 out the east exit, 4 the lane under the tracks (the moved in M12/M19 beat: trains, smoke, the grills), 5 the
 * fight (the moved in M14 beat), 6 the delivery (missions.json beat 4) and the end talk. M17.json's `beat:<n>` triggers use
 * these numbers.
 */
export const BEAT_OF: Record<string, number> = {
  [M17.notice]: 1,
  [M17.lose]: 2,
  [M17.exit]: 3,
  [M17.lane]: 4,
  [M17.fight]: 5,
  [M17.deliver]: 6,
  [M17.end]: 6,
};

export const ARCADE_ID = 'shotengai';
export const TRACKS_ID = 'gadoshita';

/**
 * Mission events the script raises (raw `mission:event`s; dialogue triggers of M17.json are `event:<type>`). The rival
 * system raises the fight's own: combat_start, combat_telegraph, dodge_ok, bite_hit, lunge_hit, dobu_beaten (P3-014).
 */
export const EV = {
  tailConfirmed: 'tail_confirmed',
  taunt1: 'taunt_1',
  taunt2: 'taunt_2',
  taunt3: 'taunt_3',
  squeezed: 'squeezed_through',
  bike: 'bicycle_pass',
  shutter: 'shutter_gap',
  tailClose: 'tail_close',
  blockedGap: 'dobu_blocked_gap',
  tailLost: 'tail_lost',
  tailLostOne: 'tail_lost_one',
  fastLose: 'fast_lose',
  retry: 'retry',
  trainWarning: 'train_warning',
  trainFirst: 'train_window_first',
  smoke: 'smoke_enter',
  heatNear: 'heat_near',
  heatHurt: 'heat_hurt',
  stall: 'yakitori_stall_near',
  cornered: 'dobu_cornered',
  hurtFirst: 'hurt_first',
  healthLow: 'health_low',
  chicken: 'chicken_scrap_taken',
  tare: 'tare_taken',
  charcoal: 'charcoal_taken',
  tsukune: 'recipe_tsukune',
  bandana: 'bandana_unlocked',
  cookCall: 'izakaya_cook_call',
  drunkCall: 'drunk_call',
} as const;

/** The optional ("Lose them in under 60 seconds."): from the tail confirmed (the lose beat's start) to both rats lost. */
export const FAST_LOSE = { id: 'fast_lose', seconds: 60 } as const;

/** Kept facts (P2-173, over checkpoint restarts): the run started once (a later script is a retry), each stall scrap taken. */
export const KEEP = { ran: 'm17_ran', took: (id: string): string => `m17_took_${id}` } as const;

const arcade = (name: string): Vec3Tuple => {
  const a = SHOTENGAI_ANCHORS[name];
  if (!a) throw new Error(`shotengai anchor ${name}`);
  return [...a.pos];
};
const tracks = (name: string): Vec3Tuple => {
  const a = GADOSHITA_ANCHORS[name];
  if (!a) throw new Error(`gadoshita anchor ${name}`);
  return [...a.pos];
};
export { arcade as arcadeAt, tracks as tracksAt };

/**
 * The tail: two Dobu-kai grunts on the arcade floor east of the ramen front when the run starts, in tail mode from the
 * spawn (P3-015: they walk Haru's own trail 3.8 to 4.5 m behind him, stop when he stops, never attack). Their keeps differ
 * so they stand apart. They cannot squeeze, climb, balance or swing: the vending pockets, the drainpipe and the lantern line,
 * the bike rail lose them (5 s unseen with no way to where he went).
 */
export const TAIL_IDS = ['dobu_tail_1', 'dobu_tail_2'] as const;
export const TAIL_SPAWNS: RivalSpec[] = [
  { id: TAIL_IDS[0], kind: 'grunt', group: 'm17_tail', at: [9.4, 0, -2.6], yaw: -Math.PI / 2, tail: { keep: 3.9 } },
  { id: TAIL_IDS[1], kind: 'grunt', group: 'm17_tail', at: [10.2, 0, -1.6], yaw: -Math.PI / 2, tail: { keep: 4.6 } },
];

/**
 * The ambush: a third grunt who cuts Haru off by the izakaya's beer crate seats (`m17_ambush`) once he has come along the lane
 * past the yakitori stall (`LANE_LINE`). He knows where Haru is: a stare down while the fight's opening lines play (`hold`: his "Hand it
 * over", Haru's "He is alone") and Ginko's lesson (P4-067), then P3-014's fight (one rat, health 3). A bite from Haru ends the
 * stare down at once.
 */
export const AMBUSH_ID = 'dobu_ambush';
/**
 * His stare down (s) when he steps out (the opening lines, then Ginko's lesson), and after a restart at cp_fight (the lesson
 * again). P4-067: the lesson's end (or `LESSON_MAX` s into the fight beat) ends it sooner (`holdRival`); a bite ends it at once.
 */
export const AMBUSH_HOLD = 46;
export const AMBUSH_RESTART_HOLD = 36;
/**
 * P4-067: the lesson lets him go at the latest this long (s) into the fight beat; a lit strip row stays lit this long (ms).
 * P4-090: 30 (was 20): the guard's two lines make the lesson about 26 s (six lines).
 */
export const LESSON_MAX = 30;
export const LESSON_ROW_MS = 6000;
/**
 * The lane beat ends when the opening lines end (his own bark, his taunt and Haru's line take about 9 s), at the latest this
 * long (s) after they started; Ginko's hint then has about 3 s before he moves. P5-051: counted from the opening's first line,
 * not from his step out: a lane line on screen then (Ginko's 6 s tsukune line) finishes first, and a beat that ended on the
 * old clock mid opening put Haru's line between the fight's start and its first instruction (a pace fail).
 */
export const FIGHT_OPEN_MAX = 11;
/** The lane beat ends this long (s) after he steps out whatever plays (the opening never started); lesson (~26 s) + this <= `AMBUSH_HOLD`. */
export const FIGHT_OPEN_CAP = 20;
/** The fight beat ends when the beaten lines (M17.json `M17_beaten`) are over, or this long (s) after he was beaten. */
export const BEATEN_ID = 'M17_beaten';
export const BEATEN_MAX = 10;
/**
 * P5-051: Haru's "Lunge! Take that!" waits while the lunge's stun holds (the finisher window, 1 s), at most this long (s).
 * A finisher in the window beats him: the line is dropped and his beaten line plays at once, with nothing to cut.
 */
export const LUNGE_LINE_HOLD = 1.5;
/** P5-051: a story line on screen as he is beaten finishes first when at most this long (s) is left (he flees at 2.8 m/s). */
export const STORY_FINISH_MAX = 2.2;
export const AMBUSH_SPAWN: RivalSpec = { id: AMBUSH_ID, kind: 'grunt', group: 'm17_ambush', at: tracks('m17_ambush'), yaw: -Math.PI / 2, aware: true, hold: AMBUSH_HOLD };

/**
 * The lane beat ends when Haru's feet cross this x on the lane floor (the whole 6 m width): past the yakitori stall, at the
 * izakaya's beer crate seats (the crate stair).
 */
export const LANE_LINE = { x: 7.9, floor: 0.3 } as const;

/** How close (m) counts as "by" a place for a line: the stall, a heat zone's edge, the izakaya front, the drunk bench. */
export const NEAR = { stall: 2.0, heat: 0.45, izakaya: 2.6, bench: 2.4, tail: 1.6, shutter: 0.45, bikeRail: 0.25 } as const;

/** Seconds into the lose beat for the taunts while a rat still tails; after the loss for the shout from afar. */
export const TAUNTS = { first: 6, second: 18, afterLost: 2.5 } as const;
/** Seconds between two "They have you" lines (a tail rat closing right in). */
export const COOLDOWN = { close: 20 } as const;
/** Seconds of an objective without progress before Ginko's nudge (the lose beat). */
export const IDLE_NUDGE = 30;
/**
 * Notice: Haru has walked this far (m, flat) with the tail behind him and said so (`NOTICE_LINE`, "Two rats behind me. They
 * stop when I stop."), or `NOTICE_MAX` s went by.
 */
export const NOTICE_WALK = 3.0;
export const NOTICE_LINE = 'M17_030';
export const NOTICE_MAX = 14;

/** The grill and the charcoal box as boxes (min x, min z, max x, max z, top y): their heat zones' footprint (P3-026). */
export const HEAT_BOXES: ReadonlyArray<{ id: string; x0: number; z0: number; x1: number; z1: number; y1: number }> = [
  { id: 'yakitori_grill_heat', x0: GRILL.x0 - 0.1, z0: GRILL.z0 - 0.12, x1: GRILL.x1 + 0.1, z1: GRILL.z1 + 0.12, y1: GRILL.top + 0.42 },
  { id: 'charcoal_box_heat', x0: CHARCOAL_BOX.x0 - 0.13, z0: CHARCOAL_BOX.z0 - 0.13, x1: CHARCOAL_BOX.x1 + 0.13, z1: CHARCOAL_BOX.z1 + 0.13, y1: CHARCOAL_BOX.h + 0.42 },
];

/** Flat distance (m) from a point to a box's footprint (0 inside). */
export function boxGap(p: Vec3Tuple, b: { x0: number; z0: number; x1: number; z1: number }): number {
  const dx = Math.max(b.x0 - p[0], 0, p[0] - b.x1);
  const dz = Math.max(b.z0 - p[2], 0, p[2] - b.z1);
  return Math.hypot(dx, dz);
}

/**
 * The yakitori stall's floor scraps (optional, the moved in M19 beat): a chicken scrap under the grill's front, a drop of tare
 * by its east leg, a bit of binchotan by P1's foot, west of the charcoal box. Each a Take prompt; taken, it goes to the den
 * pantry (the def's `ingredients`, credited on `item:deliver`). All three stay outside the heat zones' footprints.
 */
export const STALL_SCRAPS = [
  { id: 'chicken_scrap', event: EV.chicken, pos: [6.85, 0, 4.3] as Vec3Tuple },
  { id: 'tare_drop', event: EV.tare, pos: [7.55, 0, 4.28] as Vec3Tuple },
  { id: 'charcoal_bit', event: EV.charcoal, pos: [5.0, 0, 4.15] as Vec3Tuple },
] as const;
/** The Take prompt's reach (m) round a scrap (P2-172: a prompt, so it may be under 0.25 m). */
export const SCRAP_RADIUS = 0.2;
/** The `at` the scrap's `item:deliver` names (no deliver objective listens to it: it only fills the pantry). */
export const STALL_AT = 'yakitori_stall';

/** The pawn shop's shutter gap (the arcade's north row) and the bike rail, for their lines. */
export const SHUTTER_AT: Vec3Tuple = [(SHUTTER_GAP.x0 + SHUTTER_GAP.x1) / 2, 0, -SG.front - 0.07];
export const BIKE_RAIL = { x0: BIKES.rail.x0, x1: BIKES.rail.x1, z: BIKES.rail.z, y: BIKES.rail.top } as const;
export const YAKITORI_AT: Vec3Tuple = tracks('yakitori_grill');
export const IZAKAYA_FRONT: Vec3Tuple = [14.0, 0, 3.9];
export const BENCH_AT: Vec3Tuple = tracks('drunk_bench');

/**
 * P4-063: the ways to lose the tail, each where the HUD marker points: the slot under each vending machine (the default, the
 * row Haru just walked to), the drainpipe up to the lantern line, the recycling bin up to the bike rail, the pawn shop's
 * shutter gap. The lose step's marker follows the nearest; it changes only when another way is `LOSE_SWITCH` m nearer (no
 * flicker between two near ones).
 */
export const LOSE_WAYS: ReadonlyArray<{ id: string; at: Vec3Tuple }> = [
  ...VENDING.xs.map((x, i) => ({ id: `vending_slot_${i}`, at: [x, 0, VENDING_FRONT - 0.12] as Vec3Tuple })),
  { id: 'drainpipe', at: arcade('a_drainpipe') },
  { id: 'bike_rail', at: arcade('b_bin') },
  { id: 'pawn_gap', at: arcade('m09_gap_out') },
];
export const LOSE_DEFAULT = 'vending_slot_1';
export const LOSE_SWITCH = 1.0;

/** The way the lose step's marker shows for a rat at `feet`, given the one it shows now (`current`, null at the start). */
export function loseWayFor(feet: Vec3Tuple, current: string | null): { id: string; at: Vec3Tuple } {
  const d = (w: { at: Vec3Tuple }): number => Math.hypot(w.at[0] - feet[0], w.at[2] - feet[2]);
  let best = LOSE_WAYS[0]!;
  for (const w of LOSE_WAYS) if (d(w) < d(best)) best = w;
  const now = LOSE_WAYS.find((w) => w.id === (current ?? LOSE_DEFAULT)) ?? best;
  return best.id !== now.id && d(best) < d(now) - LOSE_SWITCH ? best : now;
}
