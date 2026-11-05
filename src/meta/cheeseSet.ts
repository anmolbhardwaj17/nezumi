import itemsJson from '../../harness/data/items.json';
import { CHAPTERS, chapterInfo } from '../data/chapters';
import type { SaveData } from './save';

/**
 * Hidden cheese sets (P6-006, feel audit item 10): finding every hidden cheese in every core mission of a chapter earns the
 * chapter's prize, a cosmetic marked `cheese_chapter` in items.json (reward only, never sold). The tally reads the save's
 * mission records, so no new save field: `grantCheesePrizes` runs on a finished run (`applyRun`, the results list it) and on
 * every save read (`normalizeSave`), so an older save that already holds a full set gets its prize.
 */

/** GAME.md: every mission hides 3 cheese (cheeseSet.test.ts checks every built core mission of a prize chapter). */
export const CHEESE_PER_MISSION = 3;

export interface CheesePrize {
  /** items.json cosmetic id. */
  id: string;
  name: string;
  chapter: number;
}

export const CHEESE_PRIZES: readonly CheesePrize[] = (itemsJson.cosmetics as Array<{ id: string; name: string; cheese_chapter?: number }>).flatMap((c) => (c.cheese_chapter ? [{ id: c.id, name: c.name, chapter: c.cheese_chapter }] : []));

/** Hidden cheese found over a chapter's core missions, of all there are (held back side jobs never count). */
export function chapterCheeseTally(n: number, save: Pick<SaveData, 'missions'>): { found: number; total: number } {
  const core = chapterInfo(n)?.core ?? [];
  const found = core.reduce((sum, id) => sum + Math.min(new Set(save.missions[id]?.cheeseFound ?? []).size, CHEESE_PER_MISSION), 0);
  return { found, total: core.length * CHEESE_PER_MISSION };
}

/** Every core mission of the chapter has all its hidden cheese found. */
export function chapterCheeseDone(n: number, save: Pick<SaveData, 'missions'>): boolean {
  const t = chapterCheeseTally(n, save);
  return t.total > 0 && t.found >= t.total;
}

/** Pure: the prizes this save has earned and does not own yet. */
export function earnedCheesePrizes(save: Pick<SaveData, 'missions' | 'cosmetics'>): string[] {
  return CHEESE_PRIZES.filter((p) => !save.cosmetics.owned.includes(p.id) && chapterCheeseDone(p.chapter, save)).map((p) => p.id);
}

/** Puts every earned prize in `cosmetics.owned` and returns the new ids (the results screen lists them). */
export function grantCheesePrizes(save: Pick<SaveData, 'missions' | 'cosmetics'>): string[] {
  const fresh = earnedCheesePrizes(save);
  if (fresh.length > 0) save.cosmetics.owned = [...save.cosmetics.owned, ...fresh];
  return fresh;
}

/** One row of the shop's prize page: the chapter's cheese tally and whether its prize is owned. */
export interface PrizeRow extends CheesePrize {
  found: number;
  total: number;
  owned: boolean;
}

/** The prize rows of the chapters the story has reached, in chapter order. */
export function shopPrizes(save: Pick<SaveData, 'missions' | 'cosmetics'>, chapter: number): PrizeRow[] {
  return CHEESE_PRIZES.filter((p) => p.chapter <= chapter && CHAPTERS.some((c) => c.n === p.chapter)).map((p) => ({ ...p, ...chapterCheeseTally(p.chapter, save), owned: save.cosmetics.owned.includes(p.id) }));
}
