import missionsJson from '../../harness/data/missions.json';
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
  /** First and last mission id of the chapter (inclusive). */
  first: string;
  last: string;
  /** Key art id for the chapter card and the loading screen. */
  keyart: string;
}

interface RawChapter {
  n: number;
  title: string;
  jp: string;
  missions: [string, string];
}

export const CHAPTERS: readonly Chapter[] = (missionsJson.chapters as RawChapter[]).map((c) => ({
  n: c.n,
  en: c.title,
  ja: isKnownWord(c.jp) ? c.jp : null,
  first: c.missions[0],
  last: c.missions[1],
  keyart: `keyart_chapter${c.n}`,
}));

const missionNumber = (id: string): number | null => {
  const m = /^M(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
};

export function chapterInfo(n: number): Chapter | undefined {
  return CHAPTERS.find((c) => c.n === n);
}

/** The chapter a story mission belongs to (null for TEST, LAB and other non story ids). */
export function chapterOf(missionId: string | null | undefined): Chapter | null {
  const k = missionId ? missionNumber(missionId) : null;
  if (k === null) return null;
  return CHAPTERS.find((c) => k >= (missionNumber(c.first) ?? 0) && k <= (missionNumber(c.last) ?? 0)) ?? null;
}

/** True when the mission is the first one of its chapter (M01, M11, ...): starting it for the first time shows the card. */
export function isChapterStart(missionId: string): boolean {
  const c = chapterOf(missionId);
  return c !== null && c.first === missionId;
}

/** The save key that marks a chapter card as seen ('ch1_start', 'ch1_complete'). */
export const chapterCardKey = (n: number, kind: 'start' | 'complete'): string => `ch${n}_${kind}`;
