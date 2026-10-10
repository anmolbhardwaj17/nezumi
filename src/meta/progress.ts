import missionsJson from '../../harness/data/missions.json';
import type { Grade, SaveData } from './save';
import { emptyMissionRecord, GRADES } from './save';
import { isDishId, isShopCosmetic, missionRewards, rankIndex } from './rewards';

/** Mission ids in story order (M01..M50). The runtime TEST mission is not part of the story. */
export const MISSION_ORDER: readonly string[] = (missionsJson.missions as Array<{ id: string }>).map((m) => m.id);

/** Linear unlocks: the first mission is open, every other opens when the one before it is completed. TEST is always open. */
export function isUnlocked(id: string, saveData: Pick<SaveData, 'missions'>): boolean {
  const i = MISSION_ORDER.indexOf(id);
  if (i < 0) return true;
  if (i === 0) return true;
  const prev = MISSION_ORDER[i - 1];
  return prev !== undefined && saveData.missions[prev]?.completed === true;
}

/** Ids of every unlocked mission, story order. */
export function unlockedMissions(saveData: Pick<SaveData, 'missions'>): string[] {
  return MISSION_ORDER.filter((id) => isUnlocked(id, saveData));
}

/** The mission "Continue" should start: the first one not completed yet, or null when the story is done. */
export function nextMission(saveData: Pick<SaveData, 'missions'>): string | null {
  return MISSION_ORDER.find((id) => saveData.missions[id]?.completed !== true) ?? null;
}

/**
 * The mission the results screen's "Next" button starts after `justPlayed` (P2-110): the first mission AFTER it in story
 * order that is not completed yet, but only when that mission has a built def (`isBuilt`). The story never skips a mission,
 * so an unbuilt one there means there is no Next (null). Never the mission just played, never an earlier one, null for ids
 * that are not story missions (TEST, LAB). A replay of an old mission therefore offers the next unfinished one.
 */
export function pickNextMission(justPlayed: string, saveData: Pick<SaveData, 'missions'>, isBuilt: (id: string) => boolean): string | null {
  const i = MISSION_ORDER.indexOf(justPlayed);
  if (i < 0) return null;
  const id = MISSION_ORDER.slice(i + 1).find((m) => saveData.missions[m]?.completed !== true);
  return id !== undefined && isBuilt(id) ? id : null;
}

export const bestGrade =(a: Grade | null, b: Grade | null): Grade | null => {
  if (!a) return b;
  if (!b) return a;
  return GRADES.indexOf(a) <= GRADES.indexOf(b) ? a : b;
};

/** What a finished run hands the save. */
export interface RunSummary {
  missionId: string;
  timeSec: number;
  detections: number;
  grade: Grade;
  /** Cheese pickup ids found in this run. */
  cheeseFound: string[];
  optionalDone: string[];
  /** Mission reward (cheese) paid on every completion, scaled by `rewardFactor` on replays. */
  reward: number;
  /** Currency per newly found hidden cheese. */
  pickupValue: number;
  /** P2-017: the run started with a dish buff (save.buff): it is used up now. */
  buffUsed?: boolean;
  /** P2-017: ingredients the mission gives on completion (its def's `ingredients` with `on: 'complete'`). */
  ingredients?: string[];
}

/** What applyRun gave beyond the cheese (P2-017): unlocks and a new rank on a mission's first completion. */
export interface RunRewards {
  /** Dish ids taught and cosmetic ids added (missions.json `reward.unlocks`), only the first time. */
  unlocked: string[];
  /** The new rank when this completion raised it, else null. */
  rankUp: string | null;
}

/**
 * Pure (P2-017): a mission's missions.json rewards applied to a save once ever (`rewardsApplied`): dishes join the known
 * recipes, reward only cosmetics (and gadgets) are owned, a cosmetic the shop sells is only unlocked (P2-027: it is bought
 * in Obaa Miso's shop), a higher rank replaces the rank. A second call for the same mission is a no-op.
 */
export function applyMissionRewards(save: SaveData, missionId: string): RunRewards {
  const out: RunRewards = { unlocked: [], rankUp: null };
  if (save.rewardsApplied.includes(missionId)) return out;
  const r = missionRewards(missionId);
  save.rewardsApplied = [...save.rewardsApplied, missionId];
  for (const u of r.unlocks) {
    if (isDishId(u)) {
      if (!save.dishes.includes(u)) save.dishes = [...save.dishes, u];
    } else if (isShopCosmetic(u)) {
      // P2-027: a cosmetic Obaa Miso sells is only unlocked (its shop row opens because the mission is completed).
    } else if (!save.cosmetics.owned.includes(u)) save.cosmetics.owned = [...save.cosmetics.owned, u];
    out.unlocked.push(u);
  }
  if (r.rank && rankIndex(r.rank) > rankIndex(save.rank)) {
    save.rank = r.rank;
    out.rankUp = r.rank;
  }
  return out;
}

/** Pure: adds ingredients to the pantry (one each per id listed; repeats add more). */
export function addIngredients(save: SaveData, ids: readonly string[]): void {
  const next = { ...save.ingredients };
  for (const id of ids) next[id] = (next[id] ?? 0) + 1;
  save.ingredients = next;
}

/** Share of the mission reward paid when replaying an already completed mission. */
export const REPLAY_REWARD_FACTOR = 0.5;

/**
 * Pure: the save after a completed run. New hidden cheese pays `pickupValue` each, once ever. P2-017: the mission's
 * missions.json unlocks and rank apply on its first completion (once ever, `applyMissionRewards`), completion ingredients
 * go to the pantry, and a dish buff the run started with is used up.
 */
export function applyRun(prev: SaveData, run: RunSummary): { save: SaveData; gained: number; newCheese: number; rewards: RunRewards } {
  const save: SaveData = JSON.parse(JSON.stringify(prev)) as SaveData;
  const rec = save.missions[run.missionId] ?? emptyMissionRecord();
  const first = !rec.completed;
  const newIds = run.cheeseFound.filter((c) => !rec.cheeseFound.includes(c));
  const reward = first ? run.reward : Math.floor(run.reward * REPLAY_REWARD_FACTOR);
  rec.completed = true;
  rec.plays += 1;
  rec.bestTimeSec = rec.bestTimeSec === null ? run.timeSec : Math.min(rec.bestTimeSec, run.timeSec);
  rec.bestDetections = rec.bestDetections === null ? run.detections : Math.min(rec.bestDetections, run.detections);
  rec.bestGrade = bestGrade(rec.bestGrade, run.grade);
  rec.cheeseFound = [...rec.cheeseFound, ...newIds];
  rec.optionalDone = [...new Set([...rec.optionalDone, ...run.optionalDone])];
  save.missions[run.missionId] = rec;
  const gained = reward + newIds.length * run.pickupValue;
  save.cheese += gained;
  save.lastMission = run.missionId;
  const rewards = applyMissionRewards(save, run.missionId);
  if (run.ingredients?.length) addIngredients(save, run.ingredients);
  if (run.buffUsed) save.buff = null;
  return { save, gained, newCheese: newIds.length, rewards };
}
