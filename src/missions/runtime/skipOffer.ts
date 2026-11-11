import type { Grade } from '../../meta/save';
import type { CheckpointDef, SavedCheckpoint } from './checkpoints';
import type { ObjectiveNode } from './graph';

/**
 * P7-171 (Anmol 2026-11-10): a player who fails the same part three times in a row from the same checkpoint is offered
 * "Skip this part" next to Retry on the caught flow's card. Never automatic: the player picks. Pure rules here; the mission
 * runtime counts the fails (`MissionRuntime.retryRun`) and does the skip (`MissionRuntime.skipPart`), the flow shows the
 * choice (`src/ui/retryFlow.ts`, `src/ui/retryCard.ts`).
 *
 * Cost of a skip: the results say "Skipped 1 part", the grade is at most B, and the optional goal is not given unless it
 * was already done before the skip (a hidden cheese in the skipped part simply is not picked up).
 */

/** Fails in a row at the same checkpoint before the skip is offered. */
export const SKIP_AFTER_FAILS = 3;

/** The best grade a run with a skip can get. */
export const SKIP_GRADE_CAP: Grade = 'B';

/** The fail streak: which checkpoint the fails restart at (null: the mission start) and how many in a row. */
export interface FailStreak {
  checkpoint: string | null;
  count: number;
}

/** The streak after one more fail that restarts at `checkpoint`: a fail at another checkpoint starts a new streak. */
export function nextStreak(prev: FailStreak | null, checkpoint: string | null): FailStreak {
  return prev && prev.checkpoint === checkpoint ? { checkpoint, count: prev.count + 1 } : { checkpoint, count: 1 };
}

/** Objective types a skip of the last part never forces done: the story (talks, cutscenes) and timers play as usual. */
const STORY_TYPES: ReadonlySet<ObjectiveNode['type']> = new Set(['talk', 'cutscene', 'timer']);

/**
 * Where a skip goes. `checkpoint`: the next checkpoint after the one the run restarts at (its index, 0 based); the run
 * starts there as a checkpoint start does, with that checkpoint's objectives done. `end`: the run restarts at its last
 * checkpoint and the listed steps (the last part's play steps in the checkpoint's region, before any talk, cutscene, timer
 * or region change) are forced done, so the story that closes the mission still plays.
 */
export type SkipTarget = { kind: 'checkpoint'; index: number; def: CheckpointDef } | { kind: 'end'; steps: string[] };

/** The required objectives done once every id in `ids` and what it depends on is done (a checkpoint start's closure). */
export function doneClosure(objectives: readonly ObjectiveNode[], ids: readonly string[]): Set<string> {
  const byId = new Map(objectives.map((n) => [n.id, n] as const));
  const out = new Set<string>();
  const visit = (id: string): void => {
    if (out.has(id) || !byId.has(id)) return;
    out.add(id);
    for (const a of byId.get(id)?.after ?? []) visit(a);
  };
  ids.forEach(visit);
  return out;
}

/**
 * The play steps of the last part a skip forces done, in graph order: starting from what `done` holds, each required step
 * whose prerequisites are done, of a play type (not a talk, cutscene or timer) and in `region` (no region change), until a
 * story step or a step in another region is next. Empty: nothing to skip (the part is all story).
 */
export function endSkipSteps(objectives: readonly ObjectiveNode[], done: ReadonlySet<string>, region: string): string[] {
  const have = new Set(done);
  const out: string[] = [];
  for (let guard = 0; guard < objectives.length; guard++) {
    const ready = objectives.filter((n) => !n.optional && !have.has(n.id) && (n.after ?? []).every((a) => have.has(a)));
    if (ready.length === 0) break;
    // Any story step or step elsewhere that is ready stops the skip there: the player sees and plays it.
    if (ready.some((n) => STORY_TYPES.has(n.type) || (n.region !== undefined && n.region !== region))) break;
    for (const n of ready) {
      have.add(n.id);
      out.push(n.id);
    }
  }
  return out;
}

/** Where a skip from the latest checkpoint goes, or null when there is nothing to skip to. */
export function skipTarget(objectives: readonly ObjectiveNode[], defs: readonly CheckpointDef[], latest: SavedCheckpoint | null, startRegion: string): SkipTarget | null {
  const index = latest ? latest.index + 1 : 0;
  const def = defs[index];
  if (def) return { kind: 'checkpoint', index, def };
  const done = latest ? doneClosure(objectives, latest.def.done) : new Set<string>();
  const steps = endSkipSteps(objectives, done, latest?.def.region ?? startRegion);
  return steps.length > 0 ? { kind: 'end', steps } : null;
}

/** Whether the card offers the skip: the setting on, three fails or more in a row at this checkpoint, and somewhere to go. */
export function offerSkip(o: { enabled: boolean; streak: FailStreak | null; target: SkipTarget | null }): boolean {
  return o.enabled && o.target !== null && (o.streak?.count ?? 0) >= SKIP_AFTER_FAILS;
}

/** The grade of a run with `skipped` parts: at most B (a C stays a C). */
export function capGrade(grade: Grade, skipped: number): Grade {
  if (skipped <= 0) return grade;
  return grade === 'S' || grade === 'A' ? SKIP_GRADE_CAP : grade;
}

/** The results row text: "Skipped 1 part", "Skipped 2 parts". */
export const skippedText = (n: number): string => `Skipped ${n} part${n === 1 ? '' : 's'}`;
