import missionsJson from '../../harness/data/missions.json';
import type { Grade, SaveData } from './save';
import { emptyMissionRecord, GRADES } from './save';
import { isDishId, isGadgetId, isShopCosmetic, isThrowableId, missionIngredients, missionParts, missionRewards, rankIndex, rankStepAt } from './rewards';
import { addParts } from './workshop';
import { grantCheesePrizes } from './cheeseSet';

/** Every mission id in missions.json order (M01..M50), core and held back. The runtime TEST mission is not part of the story. */
export const MISSION_ORDER: readonly string[] = (missionsJson.missions as Array<{ id: string }>).map((m) => m.id);

interface RawStory {
  id: string;
  core?: boolean;
  side_after?: string;
}
const RAW_STORY = missionsJson.missions as RawStory[];

/**
 * Core 30 (docs/CORE_30.md): the story missions in order (missions.json `core` not false). Held back missions (`core:
 * false`, `side_after`) are side jobs for Ginko's board (P7): never in the story order, never the Next button, never a
 * blocker of a chapter.
 */
export const STORY_ORDER: readonly string[] = RAW_STORY.filter((m) => m.core !== false).map((m) => m.id);

/** True for a core story mission (false for held back side jobs and for ids that are not story missions). */
export const isCoreMission = (id: string): boolean => STORY_ORDER.includes(id);

/** The core mission a held back side job follows (missions.json `side_after`), or null. */
export const sideAfter = (id: string): string | null => RAW_STORY.find((m) => m.id === id && m.core === false)?.side_after ?? null;

/**
 * Linear unlocks over the core story: the first core mission is open, every other core mission opens when the core
 * mission before it is completed. A held back side job opens when its `side_after` core mission is completed. TEST and
 * other ids that are not story missions are always open.
 */
export function isUnlocked(id: string, saveData: Pick<SaveData, 'missions'>): boolean {
  const after = sideAfter(id);
  if (after) return saveData.missions[after]?.completed === true;
  const i = STORY_ORDER.indexOf(id);
  if (i <= 0) return true;
  const prev = STORY_ORDER[i - 1];
  return prev !== undefined && saveData.missions[prev]?.completed === true;
}

/** Ids of every unlocked story mission (core and side jobs), missions.json order. */
export function unlockedMissions(saveData: Pick<SaveData, 'missions'>): string[] {
  return MISSION_ORDER.filter((id) => isUnlocked(id, saveData));
}

/**
 * The core mission the story goes on with (Ginko's briefing): the first core mission not completed after the furthest
 * completed one (so a save that finished M02 goes on with M04, like the results' Next, P2-160), else the first core
 * mission not completed at all, or null when the story is done.
 */
export function nextMission(saveData: Pick<SaveData, 'missions'>): string | null {
  const open = (id: string): boolean => saveData.missions[id]?.completed !== true;
  let furthest = -1;
  STORY_ORDER.forEach((id, i) => {
    if (!open(id)) furthest = i;
  });
  return STORY_ORDER.slice(furthest + 1).find(open) ?? STORY_ORDER.find(open) ?? null;
}

/**
 * The core mission the story goes on with after `justPlayed` (built or not): the first core mission AFTER it in
 * missions.json order that is not completed. Never a held back side job, never the mission just played or an earlier
 * one, null for ids that are not story missions (TEST, LAB) and at the end of the story.
 */
export function nextStoryAfter(justPlayed: string, saveData: Pick<SaveData, 'missions'>): string | null {
  const i = MISSION_ORDER.indexOf(justPlayed);
  if (i < 0) return null;
  return MISSION_ORDER.slice(i + 1).find((m) => isCoreMission(m) && saveData.missions[m]?.completed !== true) ?? null;
}

/**
 * The mission the results screen's "Next" button starts after `justPlayed` (P2-110, Core 30 in P2-160): `nextStoryAfter`,
 * but only when that mission has a built def (`isBuilt`). The core story never skips a core mission, so an unbuilt one
 * there means there is no Next to start (null). A replay of an old mission therefore offers the next unfinished one.
 */
export function pickNextMission(justPlayed: string, saveData: Pick<SaveData, 'missions'>, isBuilt: (id: string) => boolean): string | null {
  const id = nextStoryAfter(justPlayed, saveData);
  return id !== null && isBuilt(id) ? id : null;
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
  /**
   * Dish ids taught and cosmetic ids added or opened in the shop (missions.json `reward.unlocks` plus `moved_in.unlocks`),
   * only the first time and only the ones no earlier mission gave (a held back side job repeating a moved unlock adds none).
   */
  unlocked: string[];
  /** The new rank or rank step (P6-005, `courier_2`) when this completion raised it, else null. */
  rankUp: string | null;
}

/**
 * Pure (P2-017): a mission's missions.json rewards applied to a save once ever (`rewardsApplied`): dishes join the known
 * recipes, reward only cosmetics (and gadgets) are owned, a cosmetic the shop sells is only unlocked (P2-027: it is bought
 * in Obaa Miso's shop), a higher rank replaces the rank. A second call for the same mission is a no-op. Core 30 (P2-160):
 * the rewards include the mission's `moved_in.unlocks`, and an unlock some earlier applied mission already gave is a no-op.
 */
export function applyMissionRewards(save: SaveData, missionId: string): RunRewards {
  const out: RunRewards = { unlocked: [], rankUp: null };
  if (save.rewardsApplied.includes(missionId)) return out;
  const r = missionRewards(missionId);
  const before = save.rewardsApplied;
  save.rewardsApplied = [...save.rewardsApplied, missionId];
  for (const u of r.unlocks) {
    let fresh: boolean;
    if (isDishId(u)) {
      fresh = !save.dishes.includes(u);
      if (fresh) save.dishes = [...save.dishes, u];
    } else if (isGadgetId(u)) {
      // P3-017: a gadget (M18's Thread-Line) is owned in the gadget list and goes in the slot when the slot is empty.
      // P4-037: a throwable (M23's pepper pellet) never goes in the gadget slot: it goes in the pouch when that is empty.
      fresh = !save.gadgets.owned.includes(u);
      if (fresh) {
        const owned = [...save.gadgets.owned, u];
        save.gadgets = isThrowableId(u)
          ? { ...save.gadgets, owned, pouch: save.gadgets.pouch ?? u }
          : { ...save.gadgets, owned, equipped: save.gadgets.equipped ?? u };
      }
    } else if (isShopCosmetic(u)) {
      // P2-027: a cosmetic Obaa Miso sells is only unlocked (its shop row opens because its items.json mission is done).
      fresh = !ownsItem(save, u) && !before.some((m) => missionRewards(m).unlocks.includes(u));
    } else {
      fresh = !save.cosmetics.owned.includes(u);
      if (fresh) save.cosmetics.owned = [...save.cosmetics.owned, u];
    }
    if (fresh) out.unlocked.push(u);
  }
  // P3-018: the gadget parts the mission found (missions.json `reward.parts`) go to Denki's workshop, once ever.
  const parts = missionParts(missionId);
  if (parts.length > 0) save.parts = addParts(save.parts, parts);
  // P4-017: ingredients the mission's reward gives (M22: Karasu's katsuobushi) go to the pantry, once ever.
  const pantry = missionIngredients(missionId);
  if (pantry.length > 0) addIngredients(save, pantry);
  if (r.rank && rankIndex(r.rank) > rankIndex(save.rank)) {
    save.rank = r.rank;
    out.rankUp = r.rank;
  } else {
    // P6-005: a step inside the rank (Courier II): the rank id stays, the title comes from the missions done (`rankTitle`).
    const step = rankStepAt(save.rank, missionId);
    if (step) out.rankUp = step.id;
  }
  return out;
}

const ownsItem = (save: SaveData, id: string): boolean => save.cosmetics.owned.includes(id);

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
 * go to the pantry, and a dish buff the run started with is used up. P6-006: the run may complete a chapter's cheese set.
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
  // P6-006: a full chapter of hidden cheese pays its prize on this run, a replay too.
  rewards.unlocked.push(...grantCheesePrizes(save));
  if (run.ingredients?.length) addIngredients(save, run.ingredients);
  if (run.buffUsed) save.buff = null;
  return { save, gained, newCheese: newIds.length, rewards };
}
