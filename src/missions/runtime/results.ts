import type { Grade } from '../../meta/save';
import { capGrade } from './skipOffer';

/** An optional objective ("never detected", "under 6:00"). `custom` ones are decided by mission code through `markOptional`. */
export interface OptionalObjective {
  id: string;
  text: string;
  kind: 'never_detected' | 'under_time' | 'custom';
  /** Time limit for `under_time`. */
  seconds?: number;
  /**
   * P5-053: a `custom` goal the mission script can no longer win shows as lost on the HUD once the script keeps this key
   * (`MissionScriptHost.keep`, carried over restarts): M05's cat stirred, M22's crow hit. Results still use `evaluateOptional`.
   */
  lostKey?: string;
}

/** Run facts the results are built from. */
export interface RunStats {
  timeSec: number;
  detections: number;
  /** Ids of the optional objectives mission code marked done (custom kind). */
  customDone: readonly string[];
}

export function evaluateOptional(opt: OptionalObjective | undefined, stats: RunStats): boolean {
  if (!opt) return false;
  switch (opt.kind) {
    case 'never_detected':
      return stats.detections === 0;
    case 'under_time':
      return opt.seconds !== undefined && stats.timeSec <= opt.seconds;
    case 'custom':
      return stats.customDone.includes(opt.id);
  }
}

/** P5-053: the HUD's optional goal row: still open, done (ticked green), or lost (greyed out). */
export type OptionalRowState = 'open' | 'done' | 'lost';

/** What the HUD row is decided from while a run plays (the run's own facts, not the results). */
export interface OptionalLive {
  /** Mission seconds so far. */
  elapsed: number;
  /** Detections for the grade so far (catches included). */
  detections: number;
  customDone: Iterable<string>;
  /** Keys the script kept for the run (`MissionScriptHost.keep`). */
  kept: Iterable<string>;
}

/**
 * P5-053: the optional goal's state for the HUD row while the run plays. `never_detected` and `under_time` are lost as soon
 * as they can no longer be met (a detection, the clock past the limit) and stay open otherwise (they are only won at the
 * end); a `custom` one is done once the mission marked it (`markOptional`) and lost once the script kept its `lostKey`.
 */
export function optionalRowState(opt: OptionalObjective, live: OptionalLive): OptionalRowState {
  switch (opt.kind) {
    case 'never_detected':
      return live.detections > 0 ? 'lost' : 'open';
    case 'under_time':
      return opt.seconds !== undefined && live.elapsed > opt.seconds ? 'lost' : 'open';
    case 'custom': {
      for (const id of live.customDone) if (id === opt.id) return 'done';
      if (opt.lostKey) for (const k of live.kept) if (k === opt.lostKey) return 'lost';
      return 'open';
    }
  }
}

/**
 * Run grade. S: no detections and the optional objective done. A: no detections. B: up to two. C: more.
 * (Provisional rule from GAME.md "results screen"; cooking grades are separate.)
 */
export function gradeRun(detections: number, optionalDone: boolean): Grade {
  if (detections === 0) return optionalDone ? 'S' : 'A';
  return detections <= 2 ? 'B' : 'C';
}

export interface MissionResults {
  missionId: string;
  title: string;
  outcome: 'complete' | 'failed';
  timeSec: number;
  /** "m:ss" */
  timeText: string;
  /** Detections for the grade (catches included, P2-113). */
  detections: number;
  /** Times a human caught the rat (each one restarted at a checkpoint and counts in `detections`). */
  timesCaught: number;
  grade: Grade;
  cheese: { found: number; total: number; foundIds: string[]; pickupValue: number };
  optional: { id: string; text: string; done: boolean; kind?: OptionalObjective['kind'] } | null;
  objectives: { done: number; total: number };
  /** Cheese paid for this run (reward plus new hidden cheese); filled in when the save is updated. */
  cheeseGained: number;
  newBest: boolean;
  /** Why a failed run failed (`caught`, a timer, `debug`); undefined for a completed run. */
  failReason?: string;
  /**
   * P2-021: what this completion gave beyond the cheese (`applyRun` rewards, first completion only): display names of the
   * unlocks (dishes taught, cosmetics opened in Miso's shop) and the new rank's name.
   */
  unlocked?: string[];
  rankUp?: string | null;
  /** P6-004: the same unlocks by items.json id (the results cards), and Tetsu's line for the new rank. */
  unlockedIds?: string[];
  rankLine?: string | null;
  /** P7-171: parts the player skipped (the card's "Skip this part"): the grade is at most B and the results say so. */
  skipped?: number;
}

export const formatTime = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** A goal as a results row label: no trailing period or spaces ("Never fully detected." reads "Never fully detected", P2-116). */
export const goalLabel = (text: string): string => text.trim().replace(/[.\s]+$/u, '');

export interface ResultsInput {
  missionId: string;
  title: string;
  outcome: 'complete' | 'failed';
  stats: RunStats;
  cheeseFound: readonly string[];
  cheeseTotal: number;
  pickupValue: number;
  optional?: OptionalObjective;
  objectives: { done: number; total: number };
  /** Catches this run (P2-113); already counted in `stats.detections`. */
  timesCaught?: number;
  /** Why the run failed. */
  failReason?: string;
  /** P7-171: parts skipped (the grade is capped at B), and whether a skip took the optional goal away. */
  skipped?: number;
  optionalLocked?: boolean;
}

export function buildResults(i: ResultsInput): MissionResults {
  // A failed run never earns the optional objective ("under 2 minutes" would otherwise count a run that ended at 0:00).
  const optDone = i.outcome === 'complete' && i.optionalLocked !== true && evaluateOptional(i.optional, i.stats);
  const skipped = i.skipped ?? 0;
  return {
    missionId: i.missionId,
    title: i.title,
    outcome: i.outcome,
    timeSec: i.stats.timeSec,
    timeText: formatTime(i.stats.timeSec),
    detections: i.stats.detections,
    timesCaught: i.timesCaught ?? 0,
    grade: capGrade(gradeRun(i.stats.detections, optDone), skipped),
    cheese: { found: i.cheeseFound.length, total: i.cheeseTotal, foundIds: [...i.cheeseFound], pickupValue: i.pickupValue },
    optional: i.optional ? { id: i.optional.id, text: goalLabel(i.optional.text), done: optDone, kind: i.optional.kind } : null,
    objectives: i.objectives,
    cheeseGained: 0,
    newBest: false,
    ...(i.outcome === 'failed' && i.failReason !== undefined ? { failReason: i.failReason } : {}),
    ...(skipped > 0 ? { skipped } : {}),
  };
}
