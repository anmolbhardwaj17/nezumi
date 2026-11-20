import missionsJson from '../../harness/data/missions.json';
import { CHAPTERS, chapterProgress } from '../data/chapters';
import { chapterCheeseTally } from '../meta/cheeseSet';
import { nextMission, STORY_ORDER } from '../meta/progress';
import { rankTitle } from '../meta/rewards';
import { DEN_HUB } from '../world/regions/den/layout';
import type { Grade, SaveData } from '../meta/save';

/**
 * The den hub between missions (P2-026), pure rules: the clan rank, what Continue opens, the briefing card's words, the
 * mission select list, Tetsu's line by rank and the den lines by chapter (P3-021). No DOM, no three: unit tested in
 * denHubLogic.test.ts and chapter2Flow.test.ts.
 */

/** The look of the den between missions: night, clear (GAME.md core loop). */
export const HUB_VARIANT = { time: 'night', weather: 'clear', era: 'present' } as const;

/** Story rank titles (GAME.md "Progression and economy"), lowest first. */
export const RANKS = [
  { id: 'pup', title: 'Pup' },
  { id: 'runner', title: 'Runner' },
  { id: 'courier', title: 'Courier' },
  { id: 'made_rat', title: 'Made Rat' },
  { id: 'wakagashira', title: 'Wakagashira' },
] as const;
export type RankId = (typeof RANKS)[number]['id'];

interface RawMission {
  id: string;
  chapter?: number;
  title: string;
  summary?: string;
  reward?: { rank?: string };
}
const RAW = missionsJson.missions as RawMission[];
const rawOf = (id: string): RawMission | undefined => RAW.find((m) => m.id === id);

const rankIndex = (id: string): number => RANKS.findIndex((r) => r.id === id);

/**
 * The highest rank any completed mission gave (missions.json `reward.rank`) or the save's own rank (P2-017, raised once by
 * `progress.applyRun`); Pup on a fresh save.
 */
export function rankOf(save: Pick<SaveData, 'missions'> & { rank?: string }): { id: RankId; title: string } {
  let best = Math.max(0, save.rank ? rankIndex(save.rank) : 0);
  for (const m of RAW) {
    const r = m.reward?.rank;
    if (!r || save.missions[m.id]?.completed !== true) continue;
    best = Math.max(best, rankIndex(r));
  }
  const rank = RANKS[best] ?? RANKS[0];
  // P6-005: the title carries the step inside the rank (Courier II), from the missions done.
  return { id: rank.id, title: rankTitle(rank.id, (id) => save.missions[id]?.completed === true) };
}

/**
 * Tetsu's rank lines written in a later chapter file (P4-037): Chapter 1 writes Pup, Runner and Courier
 * (`CH1_den_tetsu_<rank>`), Chapter 3 the Made Rat line (CH3.json, M30 gives the rank).
 */
const TETSU_RANK_LINES: Partial<Record<RankId, string>> = { made_rat: 'CH3_den_tetsu_made_rat' };

/**
 * Tetsu's line in the den by rank, then the ranks below it: a rank's own line (`TETSU_RANK_LINES`, else
 * `CH1_den_tetsu_<rank>`) first, so a Wakagashira hears the Made Rat line until a later chapter adds his own.
 */
export function tetsuLineCandidates(rank: RankId): string[] {
  const i = Math.max(0, rankIndex(rank));
  return RANKS.slice(0, i + 1)
    .reverse()
    .map((r) => TETSU_RANK_LINES[r.id] ?? `CH1_den_tetsu_${r.id}`);
}

/**
 * Who speaks a den line: the clan in the hub, or Denki (not in the den yet: his line plays as a voice from his corner).
 * P4-017: the Chapter 3 den scenes also give lines to Haru himself and to Kobu (a pup, heard from the nests).
 */
export type DenSpeaker = 'ginko' | 'miso' | 'tetsu' | 'denki' | 'kobu' | 'haru';

/** A one time den line (P2-160): it plays on the first hub visit after `after` is done, unless `until` is done too. */
export interface DenStoryEvent {
  /** The save key (`eventsSeen`) and the `den:event` type. */
  event: string;
  after: string;
  /**
   * P3-021: the line is about the job that comes next, so it goes stale once this core mission is done (a player who
   * went on with results Next and skipped the den never hears it late). Omitted: it never goes stale.
   */
  until?: string;
  /** The dialogue id it plays (CH<n>.json). */
  dialogue: string;
  /** Who speaks first (the talk log's speaker). */
  who: DenSpeaker;
  /**
   * P4-017: every speaker of a scene with more than one, in order of their first line (the Chapter 3 den scenes mix
   * Ginko, Obaa Miso, Tetsu, Denki, Kobu and Haru). Omitted: `who` alone. Checked against CH<n>.json in chapter3Flow.test.ts.
   */
  cast?: readonly DenSpeaker[];
}

/**
 * Den story events (P2-160): a line the den hub plays once per save, on the first hub visit after a core mission is done.
 * The hub marks the event seen, emits `den:event` with the event name and plays its dialogue.
 * - den_miso_runner (P2-162, CH1_260): after M04 Obaa Miso invites the new runner to her stall (the sunglasses and the
 *   toothpick moved from M06 to M04, Core 30).
 * - Chapter 2 (P3-021, CH2.json): Ginko warns that brown rats watch the arcade before M11 (Golden Dragon, then the Dobu-kai
 *   in M17), and that pest control is out before M16 (White Vans); Tetsu praises Haru after he brought the pups home in
 *   M16; Denki teases his parts (spring, bead, coil) before M18 (Denki's Toy).
 * - Chapter 3 (P4-017, CH3.json): the intro after M20 (Ginko: the capsule is gone, go see Karasu), one scene after each
 *   core job (den_after_<mission>), the outro after M30 (after the M30 scene). Nothing names Shiro before M27.
 * - Chapter 4 (P5-009, CH4.json): the intro after M30 (after the Chapter 3 outro), Ginko on the drains and Kobu's question
 *   after M31, Denki's shield and magnet boast after M35, Ginko on Gonzo and the cat after M38, the outro after M40.
 *   Kobu and Denki stand in the den for their scenes (`denGuests`).
 * - Chapter 5 (P6-010, CH5.json): the intro after M40 (after the Chapter 4 outro), then one or two scenes after M41, M43,
 *   M44 and M46 (rows below). Tetsu speaks in none: he is gone from the raided den until the ending.
 */
export const DEN_STORY_EVENTS: readonly DenStoryEvent[] = [
  { event: 'den_miso_runner', after: 'M04', dialogue: 'CH1_den_miso_runner', who: 'miso' },
  { event: 'den_ch2_arcade', after: 'M10', until: 'M11', dialogue: 'CH2_den_ginko_2', who: 'ginko' },
  { event: 'den_ch2_pest', after: 'M11', until: 'M16', dialogue: 'CH2_den_ginko_1', who: 'ginko' },
  { event: 'den_ch2_tetsu', after: 'M16', until: 'M17', dialogue: 'CH2_den_tetsu_1', who: 'tetsu' },
  { event: 'den_ch2_denki', after: 'M17', until: 'M18', dialogue: 'CH2_den_denki', who: 'denki' },
  // P4-017 Chapter 3 (CH3.json `_events`; event names match its `event:<name>` triggers). Each scene is about the next job,
  // so it goes stale once that job is done.
  { event: 'ch3_intro', after: 'M20', until: 'M22', dialogue: 'CH3_intro', who: 'ginko', cast: ['ginko', 'tetsu'] },
  { event: 'den_after_M22', after: 'M22', until: 'M23', dialogue: 'CH3_den_M22', who: 'ginko', cast: ['ginko', 'miso'] },
  { event: 'den_after_M23', after: 'M23', until: 'M24', dialogue: 'CH3_den_M23', who: 'ginko', cast: ['ginko', 'miso', 'kobu', 'haru'] },
  { event: 'den_after_M24', after: 'M24', until: 'M26', dialogue: 'CH3_den_M24', who: 'ginko', cast: ['ginko', 'denki', 'miso'] },
  { event: 'den_after_M26', after: 'M26', until: 'M27', dialogue: 'CH3_den_M26', who: 'denki', cast: ['denki', 'ginko'] },
  { event: 'den_after_M27', after: 'M27', until: 'M28', dialogue: 'CH3_den_M27', who: 'haru', cast: ['haru', 'tetsu', 'miso'] },
  { event: 'den_after_M28', after: 'M28', until: 'M30', dialogue: 'CH3_den_M28', who: 'haru', cast: ['haru', 'tetsu', 'ginko'] },
  { event: 'den_after_M30', after: 'M30', until: 'M31', dialogue: 'CH3_den_M30', who: 'miso', cast: ['miso', 'kobu', 'haru', 'denki'] },
  { event: 'ch3_outro', after: 'M30', until: 'M31', dialogue: 'CH3_outro', who: 'haru', cast: ['haru', 'tetsu', 'ginko'] },
  // P5-009 Chapter 4 (CH4.json). The intro follows the Chapter 3 outro on the first visit after M30. Event keys that CH1 and
  // CH2 also use as trigger names (den_ginko_1, den_denki_1) are saved as den_ch4_<who> so a save never mixes them up.
  { event: 'ch4_intro', after: 'M30', until: 'M31', dialogue: 'CH4_intro', who: 'ginko', cast: ['ginko', 'tetsu'] },
  { event: 'den_ch4_ginko_1', after: 'M31', until: 'M33', dialogue: 'CH4_den_ginko_1', who: 'ginko' },
  { event: 'den_ch4_kobu', after: 'M31', until: 'M33', dialogue: 'CH4_den_kobu', who: 'kobu' },
  { event: 'den_ch4_denki', after: 'M35', until: 'M38', dialogue: 'CH4_den_denki', who: 'denki' },
  { event: 'den_ch4_ginko_2', after: 'M38', until: 'M40', dialogue: 'CH4_den_ginko_2', who: 'ginko' },
  { event: 'ch4_outro', after: 'M40', until: 'M41', dialogue: 'CH4_outro', who: 'haru', cast: ['haru', 'tetsu', 'ginko'] },
  // P6-010 Chapter 5 (CH5.json `_events`; event names are its `event:<name>` triggers). The intro follows the Chapter 4
  // outro on the first visit after M40. From M41 on the den is raided and Tetsu is gone (no Tetsu scenes): Ginko on the
  // damage after M41; Haru at the empty mat and Ginko's "I want Tetsu back" after M43; the facility news and Kobu's question
  // after M44; Denki's typhoon news and his broken wind meter after M46. CH5_outro (Tetsu's CH5_080) is M50's den scene
  // (the CH5_end cutscene), never a hub event.
  { event: 'ch5_intro', after: 'M40', until: 'M41', dialogue: 'CH5_intro', who: 'ginko', cast: ['ginko', 'haru'] },
  { event: 'den_ginko_ch5_1', after: 'M41', until: 'M43', dialogue: 'CH5_den_ginko_1', who: 'ginko' },
  { event: 'den_haru_ch5', after: 'M43', until: 'M44', dialogue: 'CH5_den_haru', who: 'haru' },
  { event: 'den_ginko_ch5_2', after: 'M43', until: 'M44', dialogue: 'CH5_den_ginko_2', who: 'ginko' },
  { event: 'ch5_between_facility', after: 'M44', until: 'M46', dialogue: 'CH5_between1', who: 'ginko', cast: ['ginko', 'haru'] },
  { event: 'den_kobu_ch5', after: 'M44', until: 'M46', dialogue: 'CH5_den_kobu', who: 'kobu' },
  { event: 'ch5_between_typhoon', after: 'M46', until: 'M49', dialogue: 'CH5_between2', who: 'denki', cast: ['denki', 'ginko'] },
  { event: 'den_denki_ch5', after: 'M46', until: 'M49', dialogue: 'CH5_den_denki', who: 'denki' },
];

/** The den story events due on this save, in order: their mission is completed, they have not played and are not stale. */
export function denStoryEvents(save: Pick<SaveData, 'missions' | 'eventsSeen'>): DenStoryEvent[] {
  const isDone = (id: string): boolean => save.missions[id]?.completed === true;
  return DEN_STORY_EVENTS.filter((e) => isDone(e.after) && !(e.until && isDone(e.until)) && !save.eventsSeen.includes(e.event));
}

/** P5-009: a speaker of a den scene who is not one of the hub's three (Ginko, Obaa Miso, Tetsu), Haru aside. */
export type DenGuest = 'kobu' | 'denki';
const DEN_GUEST_IDS: readonly DenGuest[] = ['kobu', 'denki'];

/**
 * P5-009: where a den scene's guest stands (`denGuests`; den/layout.ts `DEN_HUB`): Kobu beside the pups' nests in
 * the east room, Denki beside his bench (east of the Workshop spot, so the bench stays free), both turned to the room.
 * Feet on the floor; yaw 0 faces +z.
 */
export const GUEST_SPOTS: Record<DenGuest, { pos: [number, number, number]; yaw: number }> = {
  kobu: { pos: [DEN_HUB.kobu.x, DEN_HUB.kobu.y, DEN_HUB.kobu.z], yaw: DEN_HUB.kobu.yaw },
  denki: { pos: [DEN_HUB.denki.x, DEN_HUB.denki.y, DEN_HUB.denki.z], yaw: DEN_HUB.denki.yaw },
};

/**
 * P5-009: the guests who stand in the den on this visit (in person, CH4.json "all IN PERSON at den anchors"): every Kobu or
 * Denki who speaks in a story event due now, in `DEN_GUEST_IDS` order. They stay for the whole visit, so nobody pops out
 * mid scene.
 */
export function denGuests(events: readonly Pick<DenStoryEvent, 'who' | 'cast'>[]): DenGuest[] {
  const speaking = new Set<string>();
  for (const e of events) for (const w of e.cast ?? [e.who]) speaking.add(w);
  return DEN_GUEST_IDS.filter((g) => speaking.has(g));
}

/**
 * The chapter the den is in (P3-021): the chapter of the next core job (Ginko's briefing), so a save that finished M10
 * is in Chapter 2. When the story is done, the last chapter.
 */
export function denChapter(save: Pick<SaveData, 'missions'>): number {
  const id = nextMission(save);
  if (!id) return CHAPTERS[CHAPTERS.length - 1]?.n ?? 1;
  return rawOf(id)?.chapter ?? 1;
}

/** A clan member's line that belongs to a chapter (P3-021): said on Talk, or over the shop page. */
export interface DenChapterLine {
  who: 'miso' | 'tetsu';
  kind: 'talk' | 'shop';
  chapter: number;
  /** Only once this mission is done (the line is about something it gave). */
  after?: string;
  /** P4-037: no longer once this mission is done (a line about the last job of a chapter, said in the next chapter's den). */
  until?: string;
  dialogue: string;
}

/**
 * Chapter lines (P3-021, CH2.json). In Chapter 2 Obaa Miso scolds Haru for the smoke and rain on Talk, and once M16
 * taught the Onigiri Bite her shop opens with the rice, seaweed and plum line (the Chapter 2 goods).
 * P4-037 (CH3.json): Chapter 3 gives Tetsu a Talk line after each core job and Obaa Miso Talk lines after M22, M27 and M30,
 * and shop lines after M24 (the inari goods) and M27. Rows are in story order; the latest one that applies is tried first.
 * `chapter` is the den's chapter while the line is said (`denChapter`): once M30 (the last Chapter 3 job) is done the den
 * is in Chapter 4, so the M30 lines are chapter 4 rows that stop once M31 is done.
 */
export const DEN_CHAPTER_LINES: readonly DenChapterLine[] = [
  { who: 'miso', kind: 'talk', chapter: 2, dialogue: 'CH2_den_miso_2' },
  { who: 'miso', kind: 'shop', chapter: 2, after: 'M16', dialogue: 'CH2_den_miso_1' },
  { who: 'tetsu', kind: 'talk', chapter: 3, after: 'M22', dialogue: 'CH3_den_tetsu_M22' },
  { who: 'tetsu', kind: 'talk', chapter: 3, after: 'M23', dialogue: 'CH3_den_tetsu_M23' },
  { who: 'tetsu', kind: 'talk', chapter: 3, after: 'M24', dialogue: 'CH3_den_tetsu_M24' },
  { who: 'tetsu', kind: 'talk', chapter: 3, after: 'M26', dialogue: 'CH3_den_tetsu_M26' },
  { who: 'tetsu', kind: 'talk', chapter: 3, after: 'M27', dialogue: 'CH3_den_tetsu_M27' },
  { who: 'tetsu', kind: 'talk', chapter: 3, after: 'M28', dialogue: 'CH3_den_tetsu_M28' },
  { who: 'tetsu', kind: 'talk', chapter: 4, after: 'M30', until: 'M31', dialogue: 'CH3_den_tetsu_M30' },
  { who: 'miso', kind: 'talk', chapter: 3, after: 'M22', dialogue: 'CH3_den_miso_talk_M22' },
  { who: 'miso', kind: 'talk', chapter: 3, after: 'M27', dialogue: 'CH3_den_miso_talk_M27' },
  { who: 'miso', kind: 'talk', chapter: 4, after: 'M30', until: 'M31', dialogue: 'CH3_den_miso_talk_M30' },
  { who: 'miso', kind: 'shop', chapter: 3, after: 'M24', dialogue: 'CH3_den_miso_shop_M24' },
  { who: 'miso', kind: 'shop', chapter: 3, after: 'M27', dialogue: 'CH3_den_miso_shop_M27' },
  // P5-009 (CH4.json): Tetsu's water line after M31 and his line about the kitten after M38; Obaa Miso's eel skewer lines
  // over the shop after M31 (the eel and the Chapter 4 goods) and after M35.
  { who: 'tetsu', kind: 'talk', chapter: 4, after: 'M31', dialogue: 'CH4_den_tetsu_1' },
  { who: 'tetsu', kind: 'talk', chapter: 4, after: 'M38', dialogue: 'CH4_den_tetsu_2' },
  { who: 'miso', kind: 'shop', chapter: 4, after: 'M31', dialogue: 'CH4_den_miso_1' },
  { who: 'miso', kind: 'shop', chapter: 4, after: 'M35', dialogue: 'CH4_den_miso_2' },
  // P6-010 (CH5.json): Tetsu is gone from M41 on, so Chapter 5 has no Tetsu rows until the ending (P7-168). Obaa Miso's broken bowls line over the shop
  // and on Talk after M41, her cake line on Talk once Tetsu is on the boat (M44).
  { who: 'miso', kind: 'shop', chapter: 5, after: 'M41', dialogue: 'CH5_den_miso_1' },
  { who: 'miso', kind: 'talk', chapter: 5, after: 'M41', dialogue: 'CH5_den_miso_1' },
  { who: 'miso', kind: 'talk', chapter: 5, after: 'M44', dialogue: 'CH5_den_miso_2' },
  // P7-168: after the ending (M50 done) Tetsu is home as an elder at peace and has his own Talk line, not the Made Rat one.
  { who: 'tetsu', kind: 'talk', chapter: 5, after: 'M50', dialogue: 'CH5_den_tetsu_post' },
];

/** P6-010: the job whose completion leaves the den raided (GAME.md "Den after the raid"). */
export const RAID_MISSION = 'M41';
/** P6-010: the last job; its ending brings Tetsu home and hands his haori to Ginko. */
export const ENDING_MISSION = 'M50';
/**
 * P6-010: the save key (`eventsSeen`) the M50 ending sets once Tetsu hands his haori to Ginko (the ending task, P6-040,
 * marks it in the den ceremony). A save with M50 completed counts as past the ending too, so a skipped ceremony or an
 * older save never leaves Tetsu missing.
 */
export const ENDING_FLAG = 'ch5_ending';

/** P6-010: the ending has played on this save (the flag, or M50 completed). */
export function endingDone(save: Pick<SaveData, 'missions' | 'eventsSeen'>): boolean {
  return save.eventsSeen.includes(ENDING_FLAG) || save.missions[ENDING_MISSION]?.completed === true;
}

/** P6-010: how the den hub looks on a save (GAME.md "Den after the raid", "Ending and credits"). */
export interface DenLook {
  /** The raid's damage: gas residue on the floor and walls, overturned bowls (from M41 done until the ending). */
  raided: boolean;
  /** Tetsu on his mat: before M41, and again after the ending (absent in between, his mat empty). */
  tetsuHome: boolean;
  /** Ginko wears Tetsu's haori (from the ending on). */
  ginkoHaori: boolean;
}

/**
 * P6-010: the den hub's look by progress. From M41 done the den shows the raid (and Tetsu is gone) until the M50 ending;
 * after the ending the den is clean again (the storm washed the city, CH5.json M50 card), Tetsu is home and Ginko wears his
 * haori.
 */
export function denLook(save: Pick<SaveData, 'missions' | 'eventsSeen'>): DenLook {
  const raid = save.missions[RAID_MISSION]?.completed === true;
  const ending = endingDone(save);
  return { raided: raid && !ending, tetsuHome: !raid || ending, ginkoHaori: ending };
}

/** P6-010: the clan members standing in the den hub on this save, in hub order (Tetsu only while he is home). */
export function denClanIds(save: Pick<SaveData, 'missions' | 'eventsSeen'>): Array<'ginko' | 'miso' | 'tetsu'> {
  const look = denLook(save);
  return look.tetsuHome ? ['ginko', 'miso', 'tetsu'] : ['ginko', 'miso'];
}

/** The chapter lines of one speaker and kind that apply now (the den's chapter, `after` done, `until` not), latest first. */
export function chapterLines(save: Pick<SaveData, 'missions'>, who: DenChapterLine['who'], kind: DenChapterLine['kind']): string[] {
  const ch = denChapter(save);
  const done = (id: string | undefined): boolean => !!id && save.missions[id]?.completed === true;
  return DEN_CHAPTER_LINES.filter((l) => l.who === who && l.kind === kind && l.chapter === ch && (!l.after || done(l.after)) && !done(l.until))
    .map((l) => l.dialogue)
    .reverse();
}

/** Seconds of free roam in the hub before a due story event plays (the loading screen is gone, Haru is on his feet). */
export const DEN_EVENT_DELAY = 1.2;

/** Obaa Miso's line at her stove until cooking (P2-017) and her shop (P2-027) give her more to say. */
export const MISO_STOVE_LINE = 'CH1_den_miso_stove';
/** P2-017: Obaa Miso's line once she has taught a dish (Talk, and over the stove's dish picker). */
export const MISO_COOK_LINE = 'CH1_den_miso_cook';
/** Obaa Miso's lines over the shop (CH1.json): one of the first three per visit in turn; the fourth after a cosmetic is bought. */
export const MISO_SHOP_LINES = ['CH1_den_miso_shop_1', 'CH1_den_miso_shop_2', 'CH1_den_miso_shop_3'] as const;

/**
 * The lines a Talk tries in order (the first that loads plays): the chapter's own line first (P3-021), then Obaa Miso's
 * cook invite (once she taught a dish) or her stove line, or Tetsu's line by rank.
 */
export function denTalkLines(save: Pick<SaveData, 'missions' | 'dishes'> & { rank?: string }, who: 'miso' | 'tetsu'): string[] {
  const own = chapterLines(save, who, 'talk');
  if (who === 'tetsu') return [...own, ...tetsuLineCandidates(rankOf(save).id)];
  return [...own, ...(save.dishes.length > 0 ? [MISO_COOK_LINE, MISO_STOVE_LINE] : [MISO_STOVE_LINE])];
}

/** Obaa Miso's shop lines in turn, one per visit (P3-021: the chapter's shop line first). */
export function misoShopLines(save: Pick<SaveData, 'missions'>): string[] {
  return [...chapterLines(save, 'miso', 'shop'), ...MISO_SHOP_LINES];
}

/**
 * What the title's Continue opens: the mission the player left unfinished (it was started and not completed, and it is
 * built), else the den hub. A save between missions always goes to the den. P4-070: when the save holds a checkpoint of
 * that mission (`resume`), the mission picks up there (`checkpoint`, 1 based).
 */
export function continueTarget(save: Pick<SaveData, 'missions' | 'lastMission'> & { resume?: SaveData['resume'] }, isBuilt: (id: string) => boolean): { kind: 'mission'; id: string; checkpoint?: number } | { kind: 'den' } {
  const last = save.lastMission;
  if (last && isBuilt(last) && save.missions[last]?.completed !== true) {
    const r = save.resume;
    return r && r.mission === last ? { kind: 'mission', id: last, checkpoint: r.checkpoint } : { kind: 'mission', id: last };
  }
  return { kind: 'den' };
}

/** One row of the mission select: a finished story mission (story order), with its best grade. */
export interface FinishedMission {
  id: string;
  title: string;
  chapter: number | null;
  bestGrade: Grade | null;
  /** P5-053: the record shown on its mission select row: best time (s), hidden cheese found ever (of `cheeseTotal` when known) and the optional goal done once. */
  bestTimeSec: number | null;
  cheeseFound: number;
  cheeseTotal: number | null;
  optionalDone: boolean;
  /** Its def exists, so it can be replayed. */
  built: boolean;
}

/**
 * Core story missions the save has completed, in story order (never TEST or other debug missions, never a held back side
 * job: those get Ginko's board in P7, Core 30).
 */
export function finishedMissions(save: Pick<SaveData, 'missions'>, isBuilt: (id: string) => boolean, cheeseTotal: (id: string) => number | null = () => null): FinishedMission[] {
  return STORY_ORDER.filter((id) => save.missions[id]?.completed === true).map((id) => {
    const raw = rawOf(id);
    const rec = save.missions[id];
    return {
      id,
      title: raw?.title ?? id,
      chapter: raw?.chapter ?? null,
      bestGrade: rec?.bestGrade ?? null,
      bestTimeSec: rec?.bestTimeSec ?? null,
      cheeseFound: rec?.cheeseFound.length ?? 0,
      cheeseTotal: cheeseTotal(id),
      optionalDone: (rec?.optionalDone.length ?? 0) > 0,
      built: isBuilt(id),
    };
  });
}

/**
 * P5-053: a mission select row's record as a short tag ("A · 4:12 · Cheese 2/3") and a help line spelled out ("Best grade A.
 * Best time 4:12. Hidden cheese 2 of 3. Extra goal done."). The tick for the optional goal is drawn beside the tag.
 */
export function selectRecord(m: FinishedMission): { tag: string; help: string } {
  const time = m.bestTimeSec !== null ? `${Math.floor(m.bestTimeSec / 60)}:${String(Math.floor(m.bestTimeSec % 60)).padStart(2, '0')}` : null;
  const cheese = m.cheeseTotal !== null && m.cheeseTotal > 0 ? `${Math.min(m.cheeseFound, m.cheeseTotal)}/${m.cheeseTotal}` : null;
  const tag = [m.bestGrade ? `Best ${m.bestGrade}` : m.id, time, cheese ? `Cheese ${cheese}` : null].filter(Boolean).join('  ·  ');
  const help = [
    m.bestGrade ? `Best grade ${m.bestGrade}.` : null,
    time ? `Best time ${time}.` : null,
    cheese ? `Hidden cheese ${cheese.replace('/', ' of ')}.` : null,
    m.optionalDone ? 'Extra goal done.' : 'Extra goal not done yet.',
  ]
    .filter(Boolean)
    .join(' ');
  return { tag, help };
}

/** One chapter of the mission select (P2-160): its finished core missions and its progress over its core missions. */
export interface SelectChapter {
  n: number;
  title: string;
  /** Core missions completed and the chapter's core count (Chapter 1: 7). */
  done: number;
  total: number;
  /** P6-006: hidden cheese found over the chapter's core missions, of all there are (the chapter's prize, cheeseSet.ts). */
  cheese: { found: number; total: number };
  missions: FinishedMission[];
}

/** The mission select grouped by chapter: only chapters with at least one finished core mission, in order. */
export function missionSelectChapters(save: Pick<SaveData, 'missions'>, isBuilt: (id: string) => boolean, cheeseTotal?: (id: string) => number | null): SelectChapter[] {
  const finished = finishedMissions(save, isBuilt, cheeseTotal);
  const out: SelectChapter[] = [];
  for (const c of CHAPTERS) {
    const missions = finished.filter((m) => c.core.includes(m.id));
    if (missions.length === 0) continue;
    out.push({ n: c.n, title: c.en, ...chapterProgress(c.n, save), cheese: chapterCheeseTally(c.n, save), missions });
  }
  return out;
}

/** P4-017: Ginko's own card text for a job, from its chapter file's `briefings` (CH3.json): title and summary. */
export interface ChapterBriefing {
  title: string;
  text: string;
}

/** P4-017: a job's card text from a loaded chapter file (`briefings[id]`, speaker Ginko), or null. */
export function chapterBriefing(file: unknown, id: string): ChapterBriefing | null {
  const b = (file as { briefings?: Record<string, { speaker?: string; title?: unknown; text?: unknown }> } | null)?.briefings?.[id];
  if (!b || typeof b.title !== 'string' || typeof b.text !== 'string') return null;
  if (b.speaker !== undefined && b.speaker !== 'ginko') return null;
  return { title: b.title, text: b.text };
}

/** The briefing card Ginko gives for the next job. */
export interface Briefing {
  /** The next unfinished story mission, or null when the story is done. */
  id: string | null;
  title: string;
  chapter: number | null;
  /** missions.json `summary`. */
  summary: string;
  /** The mission's first objective, word for word (the HUD shows the same text when it starts). */
  firstObjective: string | null;
  /** Ginko's first line of the mission's opening dialogue, word for word (P2-116 rule: card, objective and Ginko agree). */
  ginko: string | null;
  /** The mission has a def: Start works. False shows "Coming soon". */
  built: boolean;
  /** P5-053: the optional goal, as the HUD and the results word it (the card's "Extra" line), or null. */
  optional?: string | null;
}

/**
 * Ginko's first line in a dialogue file's opening (the dialogues its `triggers` map plays on `start`), or null. P3-021:
 * when someone else opens the job (Denki in M18), her first line of the earliest beat (`beat:1`, `beat:2`, ...) instead.
 */
export function firstGinkoLine(file: unknown): string | null {
  const f = file as { triggers?: Record<string, string>; dialogues?: Record<string, { lines?: Array<{ speaker?: string; text?: string }> }> } | null;
  if (!f?.dialogues) return null;
  const trig = Object.entries(f.triggers ?? {});
  const beat = (t: string): number => {
    const m = /^beat:(\d+)$/.exec(t);
    return m ? Number(m[1]) : Infinity;
  };
  const opening = trig.filter(([, t]) => t === 'start').map(([id]) => id);
  const beats = trig
    .filter(([, t]) => beat(t) < Infinity)
    .sort((a, b) => beat(a[1]) - beat(b[1]))
    .map(([id]) => id);
  for (const id of [...opening, ...beats]) {
    for (const line of f.dialogues[id]?.lines ?? []) if (line.speaker === 'ginko' && typeof line.text === 'string') return line.text;
  }
  return null;
}

/**
 * The briefing for the next unfinished mission (`nextMission`). `firstObjective` comes from the mission's def (null when
 * it is not built), `ginkoLine` from its dialogue file (`firstGinkoLine`). P4-017: `card` is Ginko's own card text from
 * the chapter file (`chapterBriefing`): its text is the summary (the missions.json summary stays the fallback), and its
 * title must agree with missions.json (chapter3Flow.test.ts), so the results, the loading screen and the card say the same.
 */
export function briefingFor(save: Pick<SaveData, 'missions'>, info: (id: string) => { firstObjective: string | null; built: boolean; ginkoLine: string | null; card?: ChapterBriefing | null; optional?: string | null }): Briefing {
  const id = nextMission(save);
  if (!id) {
    // P6-040: after the ending (M50 done) the post game: every core job waits in Mission select.
    const summary = save.missions[ENDING_MISSION]?.completed === true ? 'The oath is sworn. Every job is open in Mission select, hidden cheese and all.' : 'Ginko has nothing new tonight. Replay a finished job from Mission select.';
    return { id: null, title: 'No new job', chapter: null, summary, firstObjective: null, ginko: null, built: false };
  }
  const raw = rawOf(id);
  const i = info(id);
  return { id, title: raw?.title ?? i.card?.title ?? id, chapter: raw?.chapter ?? null, summary: i.card?.text ?? raw?.summary ?? '', firstObjective: i.firstObjective, ginko: i.ginkoLine, built: i.built, optional: i.optional ?? null };
}

/** A camera pose for the talk two-shot (world meters, vertical fov in degrees). */
export interface ShotPose {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export const TWO_SHOT = {
  fov: 50,
  /** Camera to the side of the line from Haru to the speaker (m), a little behind Haru, this high over the higher floor. */
  side: 0.6,
  back: 0.2,
  height: 0.2,
  /** The look point over the pair's middle (m). */
  lookUp: 0.05,
} as const;

export interface TwoShotOpts {
  aspect: number;
  /** P6-017: the pair stands on different floors (Tetsu's cage on its table): aim halfway between them, not at the higher floor. */
  midFloor?: boolean;
  /** Where the pair's middle sits across the screen (0.5 centre). */
  screenX?: number;
  /** Camera distance to the side of the pair (m). */
  side?: number;
  /** Camera behind Haru along the line (0: level with the middle). */
  back?: number;
  /** Swing round the pair's middle (radians, positive toward Haru's back). */
  turn?: number;
  /** Camera height over the higher floor (m). */
  height?: number;
}

/**
 * The talk two-shot (P2-026): the follow camera sits right behind Haru, so a clan member he talks to is hidden by his body.
 * While a hub line plays (or Ginko's card is open) the camera stands to one side of the pair, a little behind Haru, and
 * looks at their middle; `screenX` puts the pair left of centre (0.5 centre) so the briefing card on the right leaves them
 * in view. Both sides are returned (left first); the caller keeps the first one the world does not block.
 */
export function twoShotPoses(haru: readonly number[], npc: readonly number[], o: TwoShotOpts): ShotPose[] {
  const [hx = 0, hy = 0, hz = 0] = haru;
  const [nx = 0, ny = 0, nz = 0] = npc;
  let ux = nx - hx;
  let uz = nz - hz;
  const len = Math.hypot(ux, uz) || 1;
  ux /= len;
  uz /= len;
  const mx = (hx + nx) / 2;
  const mz = (hz + nz) / 2;
  const floor = o.midFloor ? (hy + ny) / 2 : Math.max(hy, ny);
  const tanHalf = Math.tan(((TWO_SHOT.fov / 2) * Math.PI) / 180);
  const sideM = o.side ?? TWO_SHOT.side;
  // How far back along the line toward Haru the camera stands (0: level with the pair's middle).
  const back = o.back === 0 ? 0 : (len / 2 + (o.back ?? TWO_SHOT.back)) * 0.5;
  const out: ShotPose[] = [];
  // `turn` swings the camera round the pair's middle toward Haru's back (negative: toward the speaker's back).
  const c = Math.cos(o.turn ?? 0);
  const t = Math.sin(o.turn ?? 0);
  for (const side of [1, -1]) {
    // Left of the line Haru -> speaker is (-uz, ux).
    const px = mx + sideM * (c * -uz * side - t * ux) - ux * back;
    const pz = mz + sideM * (c * ux * side - t * uz) - uz * back;
    const py = floor + (o.height ?? TWO_SHOT.height);
    let tx = mx;
    const ty = floor + TWO_SHOT.lookUp;
    let tz = mz;
    const sx = o.screenX ?? 0.5;
    if (sx !== 0.5) {
      // Look to the right of the pair by the angle that puts them at `screenX` (camera right = forward x up).
      const fx = tx - px;
      const fz = tz - pz;
      const d = Math.hypot(fx, ty - py, fz);
      const rl = Math.hypot(fx, fz) || 1;
      const rx = -fz / rl;
      const rz = fx / rl;
      const shift = (0.5 - sx) * 2 * tanHalf * o.aspect * d;
      tx += rx * shift;
      tz += rz * shift;
    }
    out.push({ pos: [px, py, pz], target: [tx, ty, tz], fov: TWO_SHOT.fov });
  }
  return out;
}

/** Low clutter a talk shot must not have between the camera and the speakers: a disc on the floor (nests, a pup on top). */
export interface ShotClutter {
  x: number;
  z: number;
  /** Radius (m) and top height over the floor (m). */
  r: number;
  h: number;
}

/**
 * How many sample points of the clutter (each disc's centre top and a ring of 12 on its rim, at its top height and on the
 * floor) are in the camera's view and nearer than the nearer speaker, less `margin` m: the foreground a shot must keep
 * clear so the speakers are the subjects (P2-026 attempt 2: a pup's nest filled the briefing two-shot). 0 is clear.
 */
export function foregroundHits(pose: ShotPose, aspect: number, subjects: ReadonlyArray<readonly number[]>, clutter: readonly ShotClutter[], margin = 0.04): number {
  const [px, py, pz] = pose.pos;
  let fx = pose.target[0] - px;
  let fy = pose.target[1] - py;
  let fz = pose.target[2] - pz;
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl;
  fy /= fl;
  fz /= fl;
  // Right = forward x up(0,1,0), normalised; up = right x forward.
  let rx = -fz;
  let rz = fx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const ux = -rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy;
  const tanV = Math.tan(((pose.fov / 2) * Math.PI) / 180);
  const tanH = tanV * aspect;
  const depth = (q: readonly number[]): number => ((q[0] ?? 0) - px) * fx + ((q[1] ?? 0) - py) * fy + ((q[2] ?? 0) - pz) * fz;
  const near = Math.min(...subjects.map(depth)) - margin;
  let hits = 0;
  const test = (x: number, y: number, z: number): void => {
    const dx = x - px;
    const dy = y - py;
    const dz = z - pz;
    const d = dx * fx + dy * fy + dz * fz;
    if (d <= 0.02 || d >= near) return;
    const sx = (dx * rx + dz * rz) / d;
    const sy = (dx * ux + dy * uy + dz * uz) / d;
    if (Math.abs(sx) <= tanH && Math.abs(sy) <= tanV) hits++;
  };
  for (const k of clutter) {
    test(k.x, k.h, k.z);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const x = k.x + Math.cos(a) * k.r;
      const z = k.z + Math.sin(a) * k.r;
      test(x, k.h * 0.6, z);
      test(x, 0, z);
    }
  }
  return hits;
}

/** Screen position of a world point in a pose (0..1 from the left and from the top), or null behind the camera. */
export function screenOf(pose: ShotPose, aspect: number, q: readonly number[]): { x: number; y: number } | null {
  const [px, py, pz] = pose.pos;
  let fx = pose.target[0] - px;
  let fy = pose.target[1] - py;
  let fz = pose.target[2] - pz;
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl;
  fy /= fl;
  fz /= fl;
  let rx = -fz;
  let rz = fx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const dx = (q[0] ?? 0) - px;
  const dy = (q[1] ?? 0) - py;
  const dz = (q[2] ?? 0) - pz;
  const d = dx * fx + dy * fy + dz * fz;
  if (d <= 0.01) return null;
  const tanV = Math.tan(((pose.fov / 2) * Math.PI) / 180);
  const sx = (dx * rx + dz * rz) / d / (tanV * aspect);
  const sy = (dx * -rz * fy + dy * (rz * fx - rx * fz) + dz * rx * fy) / d / tanV;
  return { x: 0.5 + sx / 2, y: 0.5 - sy / 2 };
}

/**
 * Whether both rats of a two-shot are whole inside the screen band [xMin, xMax] (and between `yMin` and `yMax` down, 8% and
 * 92% by default; P4-084: a mission talk keeps them under the objective card and over the subtitle box): each rat is
 * sampled at its nose and rump along the line between them (`halfLen` m either side) and at its back.
 */
export function pairInFrame(pose: ShotPose, aspect: number, haru: readonly number[], npc: readonly number[], xMin: number, xMax: number, halfLen = 0.11, yMin = 0.08, yMax = 0.92): boolean {
  let ux = (npc[0] ?? 0) - (haru[0] ?? 0);
  let uz = (npc[2] ?? 0) - (haru[2] ?? 0);
  const l = Math.hypot(ux, uz) || 1;
  ux /= l;
  uz /= l;
  for (const r of [haru, npc]) {
    const [x = 0, y = 0, z = 0] = r;
    for (const [k, h] of [[-halfLen, 0.03], [halfLen, 0.03], [0, 0.07]] as const) {
      const s = screenOf(pose, aspect, [x + ux * k, y + h, z + uz * k]);
      if (!s || s.x < xMin || s.x > xMax || s.y < yMin || s.y > yMax) return false;
    }
  }
  return true;
}

/** One two-shot candidate: the framing options and which side of the pair (0: left of the line Haru to speaker, 1: right). */
export interface TwoShotParam {
  opts: TwoShotOpts;
  side: 0 | 1;
}

/** Candidate swings round the pair (radians). Past 0.8 the camera looks over Haru's shoulder, which keeps nests flanking the speaker behind the pair (P2-148). */
const TURNS = [0, 0.3, -0.3, 0.55, -0.55, 0.8, -0.8, 1.05, -1.05, 1.3, -1.3] as const;

/**
 * The two-shot candidates in order of preference: the asked framing first, then swung round the pair, nearer, further and
 * higher (both sides each). The caller keeps the first one the world does not block and whose foreground is clear.
 */
export function twoShotParams(o: TwoShotOpts): TwoShotParam[] {
  const side = o.side ?? TWO_SHOT.side;
  const out: TwoShotParam[] = [];
  for (const height of [o.height ?? TWO_SHOT.height, 0.32]) {
    for (const k of [1, 0.75, 1.25, 0.6]) {
      for (const turn of TURNS) {
        const opts: TwoShotOpts = { ...o, side: side * k, turn: (o.turn ?? 0) + turn, height };
        out.push({ opts, side: 0 }, { opts, side: 1 });
      }
    }
  }
  return out;
}

/** The pose of one candidate for a given Haru stop point. */
export function twoShotPose(haru: readonly number[], npc: readonly number[], p: TwoShotParam): ShotPose {
  return twoShotPoses(haru, npc, p.opts)[p.side]!;
}

/** The candidate poses for one stop point, in `twoShotParams` order. */
export function twoShotCandidates(haru: readonly number[], npc: readonly number[], o: TwoShotOpts): ShotPose[] {
  return twoShotParams(o).map((p) => twoShotPose(haru, npc, p));
}

/** How far (m) Haru's stop point may be off for a chosen two-shot to stay clear (P2-148). */
export const TWO_SHOT_SLACK = 0.1;

/**
 * Stop points round Haru's feet a robust shot is checked from: the feet, then rings of 12 at half, full and 1.25 times the
 * slack (the outer ring covers the gaps between samples, so every point within the slack itself stays clear).
 */
export function slackPoints(haru: readonly number[], slack = TWO_SHOT_SLACK): number[][] {
  const out: number[][] = [[...haru]];
  for (const r of [slack / 2, slack, slack * 1.25]) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      out.push([(haru[0] ?? 0) + Math.cos(a) * r, haru[1] ?? 0, (haru[2] ?? 0) + Math.sin(a) * r]);
    }
  }
  return out;
}

export interface TwoShotChoice {
  pose: ShotPose;
  /** Clutter points in the chosen pose's foreground (0: clear). */
  clutter: number;
  /** The same camera stays clear and keeps both rats framed with Haru anywhere within `TWO_SHOT_SLACK` of his feet. */
  robust: boolean;
  /** Robust, and the same framing chosen from any of those stop points is clear too (the choice does not hang on the stop). */
  stable: boolean;
  /** Index into `twoShotParams` (debug). */
  index: number;
}

export interface TwoShotPick {
  aspect: number;
  /** Screen band both rats must stay inside (0..1 from the left). */
  band: readonly [number, number];
  /** P4-084: and from the top (default 0.08 to 0.92). */
  vband?: readonly [number, number];
  clutter: readonly ShotClutter[];
  /** Subject points are this high over the feet (m). */
  subjectLift?: number;
  /** True when the world blocks a pose (camera inside a wall or a wall on the line to the pair). */
  blocked?: (pose: ShotPose) => boolean;
}

/**
 * Picks the talk two-shot (P2-148). A candidate is clear when both rats are framed and no clutter is in its foreground. It
 * is robust when the same camera stays clear with Haru anywhere within `TWO_SHOT_SLACK` of his feet (he shuffles after the
 * cut), and stable when the framing re-aimed from each of those stop points is clear as well (a stop a few cm off picks
 * the same framing). The first stable candidate the world leaves open wins; else the first robust one; else the first
 * clear one; else the one with the least clutter.
 * Why: the choice used to take the first pose clear at the exact stop point, and on the walk from the hub spawn to Ginko
 * (nests either side of her) only one candidate was clear there, so a wall probe or a stop 2 cm off left a nest in the
 * shot: den_hub_flow failed about 1 run in 3. The over the shoulder swings (`TURNS` past 0.8) give that walk stable shots.
 */
export function chooseTwoShot(haru: readonly number[], npc: readonly number[], o: TwoShotOpts, pick: TwoShotPick): TwoShotChoice | null {
  const lift = pick.subjectLift ?? 0.04;
  const up = (q: readonly number[]): number[] => [q[0] ?? 0, (q[1] ?? 0) + lift, q[2] ?? 0];
  const [xMin, xMax] = pick.band;
  const [yMin, yMax] = pick.vband ?? [0.08, 0.92];
  const inFrame = (pose: ShotPose, h: readonly number[]): boolean => pairInFrame(pose, pick.aspect, h, npc, xMin, xMax, 0.11, yMin, yMax);
  const clearFor = (pose: ShotPose, h: readonly number[]): boolean => inFrame(pose, h) && foregroundHits(pose, pick.aspect, [up(h), up(npc)], pick.clutter) === 0;
  const slack = slackPoints(haru).slice(1);
  let robust: TwoShotChoice | null = null;
  let clear: TwoShotChoice | null = null;
  let least: TwoShotChoice | null = null;
  const params = twoShotParams(o);
  for (let i = 0; i < params.length; i++) {
    const param = params[i]!;
    const pose = twoShotPose(haru, npc, param);
    if (!inFrame(pose, haru)) continue;
    if (pick.blocked?.(pose)) continue;
    const hits = foregroundHits(pose, pick.aspect, [up(haru), up(npc)], pick.clutter);
    if (hits > 0) {
      if (!least || hits < least.clutter) least = { pose, clutter: hits, robust: false, stable: false, index: i };
      continue;
    }
    if (!slack.every((q) => clearFor(pose, q))) {
      clear ??= { pose, clutter: 0, robust: false, stable: false, index: i };
      continue;
    }
    if (slack.every((q) => clearFor(twoShotPose(q, npc, param), q))) return { pose, clutter: 0, robust: true, stable: true, index: i };
    robust ??= { pose, clutter: 0, robust: true, stable: false, index: i };
  }
  return robust ?? clear ?? least;
}

/** A framing around Haru for a hub menu (P2-027): the swings and distances tried in order, and the camera and look heights. */
export interface MenuShotSpec {
  fov: number;
  /** Camera distances from Haru's feet (m), tried in order. */
  dists: readonly number[];
  /** Swings off straight ahead of his nose (radians), tried in order at each distance. */
  swings: readonly number[];
  /** Camera height and look point over his feet (m). */
  height: number;
  lookUp: number;
}

/** The wardrobe preview: a close camera in front of Haru, low, a little to one side (both lenses of a pair of sunglasses show); negative swings first (his nose points right on screen). */
export const WARDROBE_SHOT: MenuShotSpec = { fov: 40, dists: [0.45, 0.38], swings: [-0.22, 0.22, -0.5, 0.5, -0.9, 0.9], height: 0.12, lookUp: 0.05 };

/** The shop: over Haru's shoulder at the stall he faces, so the stall and Haru both show beside the card. */
export const SHOP_SHOT: MenuShotSpec = { fov: 50, dists: [0.62, 0.48], swings: [Math.PI - 0.6, -(Math.PI - 0.6), Math.PI - 1, -(Math.PI - 1), Math.PI], height: 0.3, lookUp: 0.13 };

/** P3-018: Denki's workshop: over Haru's shoulder at the bench he faces (a little higher than the shop: the bench top is 0.23 m). */
export const WORKSHOP_SHOT: MenuShotSpec = { ...SHOP_SHOT };

export interface PreviewOpts {
  aspect: number;
  /** Where Haru sits on screen (0.5 centre; screenY from the top). */
  screenX?: number;
  screenY?: number;
}

/**
 * Camera poses round Haru (facing `yaw`) for a hub menu (P2-027), best first: each swing of `spec` at the first distance,
 * then at the next. `screenX` and `screenY` shift the look point so Haru sits left of the menu card (wide screens) or above
 * it (phones). The caller keeps the first one the walls leave open.
 */
export function menuShots(feet: readonly number[], yaw: number, o: PreviewOpts, spec: MenuShotSpec = WARDROBE_SHOT): ShotPose[] {
  const [fx = 0, fy = 0, fz = 0] = feet;
  const tanHalf = Math.tan(((spec.fov / 2) * Math.PI) / 180);
  const out: ShotPose[] = [];
  for (const dist of spec.dists) {
    for (const swing of spec.swings) {
      const a = yaw + swing;
      const px = fx + Math.sin(a) * dist;
      const pz = fz + Math.cos(a) * dist;
      const py = fy + spec.height;
      let tx = fx;
      let ty = fy + spec.lookUp;
      let tz = fz;
      const d = Math.hypot(tx - px, ty - py, tz - pz);
      const rl = Math.hypot(tx - px, tz - pz) || 1;
      // Camera right = forward x up: (-forward z, forward x) on the floor.
      const rx = -(tz - pz) / rl;
      const rz = (tx - px) / rl;
      const shift = (0.5 - (o.screenX ?? 0.5)) * 2 * tanHalf * o.aspect * d;
      tx += rx * shift;
      tz += rz * shift;
      ty -= (0.5 - (o.screenY ?? 0.5)) * 2 * tanHalf * d;
      out.push({ pos: [px, py, pz], target: [tx, ty, tz], fov: spec.fov });
    }
  }
  return out;
}

/** The yaw that turns Haru's back to a point (the wardrobe), so he faces into the room for the preview. */
export const faceAwayFrom = (feet: readonly number[], from: readonly [number, number]): number => Math.atan2((feet[0] ?? 0) - from[0], (feet[2] ?? 0) - from[1]);
