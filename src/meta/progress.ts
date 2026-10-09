import missionsJson from '../../harness/data/missions.json';
import type { Grade, SaveData } from './save';
import { emptyMissionRecord, GRADES } from './save';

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
}

/** Share of the mission reward paid when replaying an already completed mission. */
export const REPLAY_REWARD_FACTOR = 0.5;

/** Pure: the save after a completed run. New hidden cheese pays `pickupValue` each, once ever. */
export function applyRun(prev: SaveData, run: RunSummary): { save: SaveData; gained: number; newCheese: number } {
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
  return { save, gained, newCheese: newIds.length };
}
