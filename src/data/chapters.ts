import missionsJson from '../../harness/data/missions.json';
import type { SaveData } from '../meta/save';
import { isKnownWord } from '../world/signage/words';

/**
 * The five chapters (harness/data/missions.json `chapters`): number, English and Japanese title, the mission range and
 * the chapter key art. Used by the chapter card and the loading screen (P2-111, P2-112). The Japanese title is shown only
 * when the signage word list knows it (src/data/signage/words.json), the one source of Japanese text in the game.
 */
export interface Chapter {
  n: number;
  /** English title, e.g. "Gutter Born". */
  en: string;
  /** Japanese title from the word list, or null when the list does not have it (then only English is drawn). */
  ja: string | null;
  /** First and last mission id of the chapter (inclusive): the M range, held back side jobs included. */
  first: string;
  last: string;
  /**
   * Core 30 (P2-160): the chapter's core missions in story order (missions.json `core` not false). The start card shows on
   * the first, the complete card after the last, and chapter progress counts only these.
   */
  core: readonly string[];
  /** Key art id for the chapter card and the loading screen. */
  keyart: string;
}

interface RawChapter {
  n: number;
  title: string;
  jp: string;
  missions: [string, string];
}

const missionNumber = (id: string): number | null => {
  const m = /^M(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
};

const RAW_MISSIONS = missionsJson.missions as Array<{ id: string; core?: boolean; chapter?: number }>;

export const CHAPTERS: readonly Chapter[] = (missionsJson.chapters as RawChapter[]).map((c) => {
  const lo = missionNumber(c.missions[0]) ?? 0;
  const hi = missionNumber(c.missions[1]) ?? 0;
  const core = RAW_MISSIONS.filter((m) => m.core !== false && (missionNumber(m.id) ?? -1) >= lo && (missionNumber(m.id) ?? -1) <= hi).map((m) => m.id);
  return { n: c.n, en: c.title, ja: isKnownWord(c.jp) ? c.jp : null, first: c.missions[0], last: c.missions[1], core, keyart: `keyart_chapter${c.n}` };
});

export function chapterInfo(n: number): Chapter | undefined {
  return CHAPTERS.find((c) => c.n === n);
}

/** The chapter a story mission belongs to (null for TEST, LAB and other non story ids). */
export function chapterOf(missionId: string | null | undefined): Chapter | null {
  const k = missionId ? missionNumber(missionId) : null;
  if (k === null) return null;
  return CHAPTERS.find((c) => k >= (missionNumber(c.first) ?? 0) && k <= (missionNumber(c.last) ?? 0)) ?? null;
}

/**
 * P6-048: a mission's own key art for its loading card (the mission start card and its loads between regions), in place of
 * the chapter's. Framed by `KEYART_FRAMES` (src/ui/keyartFit.ts) like every card.
 */
export const MISSION_KEYART: Readonly<Record<string, string>> = {
  M41: 'keyart_m41_raid',
  // P7-215: the key art made for each of these missions' cards (Chapter 2 to 5 mission cards and their region loads).
  M20: 'keyart_m20_gonzo_rises',
  M23: 'keyart_m23_shiro_fox',
  M30: 'keyart_m30_tell_tetsu',
  M38: 'keyart_m38_bathhouse_trap',
  M40: 'keyart_m40_gonzo_defeated',
  M44: 'keyart_m44_jailbreak',
  M46: 'keyart_m46_typhoon_boat',
  M50: 'keyart_m50_morning_courier',
};

/**
 * P7-191: a chapter complete card's own key art (the Chapter 1 sakazuki), in place of the chapter's start art the start card
 * already showed. Used once the file is delivered (`completeKeyart`); until then the card keeps the chapter's art.
 */
export const COMPLETE_KEYART: Readonly<Record<number, string>> = {
  1: 'keyart_ch1_complete',
};

/** P7-191 (pure): the art a chapter card shows: a complete card's own art when it has a file (`has`), else the chapter's. */
export function cardKeyart(chapter: Pick<Chapter, 'n' | 'keyart'>, kind: 'start' | 'complete', has: (id: string) => boolean): string {
  const own = kind === 'complete' ? COMPLETE_KEYART[chapter.n] : undefined;
  return own && has(own) ? own : chapter.keyart;
}

/** The chapter as a mission's loading card shows it: its chapter, with the mission's own key art (`MISSION_KEYART`) if any. */
export function missionCardChapter(missionId: string | null | undefined): Chapter | null {
  const c = chapterOf(missionId);
  const art = missionId ? MISSION_KEYART[missionId] : undefined;
  return c && art ? { ...c, keyart: art } : c;
}

/**
 * P3-001: the chapter number of a mission: its own `chapter` in missions.json, else the chapter whose mission range
 * holds it, else null (TEST, LAB and other non story ids).
 */
export function missionChapterNumber(missionId: string | null | undefined): number | null {
  if (!missionId) return null;
  const own = RAW_MISSIONS.find((m) => m.id === missionId)?.chapter;
  if (typeof own === 'number' && own > 0) return own;
  return chapterOf(missionId)?.n ?? null;
}

/**
 * True when the mission is the first core mission of its chapter (M01, M11, M22, M31, M41): starting it for the first
 * time shows the card. Chapter 3 starts at M22 because M21 is a held back side job (Core 30).
 */
export function isChapterStart(missionId: string): boolean {
  const c = chapterOf(missionId);
  return c !== null && c.core[0] === missionId;
}

/** True when the mission is the last core mission of its chapter (M10, M20, M30, M40, M50). */
export function isChapterEnd(missionId: string): boolean {
  const c = chapterOf(missionId);
  return c !== null && c.core[c.core.length - 1] === missionId;
}

/** A chapter's progress on a save: core missions completed of the chapter's core missions (Chapter 1: of 7). */
export function chapterProgress(n: number, save: Pick<SaveData, 'missions'>): { done: number; total: number } {
  const c = chapterInfo(n);
  if (!c) return { done: 0, total: 0 };
  return { done: c.core.filter((id) => save.missions[id]?.completed === true).length, total: c.core.length };
}

/** Every core mission of the chapter is completed (held back side jobs never count). */
export function isChapterComplete(n: number, save: Pick<SaveData, 'missions'>): boolean {
  const p = chapterProgress(n, save);
  return p.total > 0 && p.done === p.total;
}

/**
 * The chapter a completed run of `missionId` finishes (its complete card shows), or null: the mission is the chapter's
 * last core mission and every core mission of the chapter is completed on `save`.
 */
export function chapterCompletedBy(missionId: string, save: Pick<SaveData, 'missions'>): Chapter | null {
  const c = chapterOf(missionId);
  if (!c || !isChapterEnd(missionId) || !isChapterComplete(c.n, save)) return null;
  return c;
}

/** The save key that marks a chapter card as seen ('ch1_start', 'ch1_complete'). */
export const chapterCardKey = (n: number, kind: 'start' | 'complete'): string => `ch${n}_${kind}`;

/**
 * P5-009: starting `missionId` shows its chapter's start card: it is the chapter's first core mission (M31 for Chapter 4,
 * never a held back side job) and the card was not seen on this save (the den path after M30 may have shown it already).
 */
export function startCardDue(missionId: string, save: Pick<SaveData, 'cardsSeen'>): boolean {
  const ch = chapterOf(missionId);
  return !!ch && isChapterStart(missionId) && !save.cardsSeen.includes(chapterCardKey(ch.n, 'start'));
}

/**
 * P4-035: the next chapter whose start card shows on the way to the den after `missionId`'s results, or null. Only when
 * those results finish a chapter whose complete card is not seen yet, the next chapter exists, its start card is not seen
 * and its first core mission is not built (`isBuilt`): the results offer no Next then, so no start would ever show it (a
 * built first job shows its card when it starts). M30 before M31 exists: Chapter 3 complete, then the Chapter 4 card.
 */
export function denNextChapterCard(missionId: string, save: Pick<SaveData, 'missions' | 'cardsSeen'>, isBuilt: (id: string) => boolean): Chapter | null {
  const done = chapterCompletedBy(missionId, save);
  if (!done || save.cardsSeen.includes(chapterCardKey(done.n, 'complete'))) return null;
  const next = chapterInfo(done.n + 1);
  const first = next?.core[0];
  if (!next || !first || isBuilt(first) || save.cardsSeen.includes(chapterCardKey(next.n, 'start'))) return null;
  return next;
}
