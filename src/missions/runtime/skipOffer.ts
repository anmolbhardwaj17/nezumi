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

/** Objective types a skip of the last part never forces done: cutscenes and timers always play as usual. */
const PLAYS_ITSELF: ReadonlySet<ObjectiveNode['type']> = new Set(['cutscene', 'timer']);

/** Story types: a talk is forced only when a play step still waits on it (never the mission's closing talk). */
const STORY_TYPES: ReadonlySet<ObjectiveNode['type']> = new Set(['talk', 'cutscene', 'timer']);

/** Where the end skip puts Haru when its steps end in another region than the checkpoint's: that region, on the reach's anchor. */
export interface SkipLanding {
  region: string;
  anchor: string;
}

/**
 * Where a skip goes. `checkpoint`: the next checkpoint after the one the run restarts at (its index, 0 based); the run
 * starts there as a checkpoint start does, with that checkpoint's objectives done. `end`: the run restarts at its last
 * checkpoint (or at `land`, when the forced steps cross into another region) with the listed steps forced done, so the
 * story that closes the mission still plays.
 */
export type SkipTarget = { kind: 'checkpoint'; index: number; def: CheckpointDef } | { kind: 'end'; steps: string[]; land?: SkipLanding };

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
 * The steps of the last part a skip forces done, in graph order, and where Haru lands. Starting from what `done` holds, each
 * required step whose prerequisites are done is forced while it is:
 *  - a play step (reach, deliver, collect, scripted, cook) in the current region;
 *  - a talk some later play step waits on (P7-429: M50's "Give Karasu the note"; the closing talk is never forced);
 *  - a reach in another region (P7-429: M02's drop to the den, M23's cable to the rooftops): the skip lands Haru on its
 *    anchor in that region, as the walk through the link would.
 * It stops at a cutscene, a timer, a closing talk, a step elsewhere that is not a lone reach (a scripted trip like M50's way
 * home moves Haru itself), or the end of the graph. Empty steps: nothing to skip (the part is all story).
 */
export function endSkip(objectives: readonly ObjectiveNode[], done: ReadonlySet<string>, region: string): { steps: string[]; land?: SkipLanding } {
  const have = new Set(done);
  const out: string[] = [];
  const left = objectives.filter((n) => !n.optional && !have.has(n.id));
  // Everything a play step still left needs (a talk outside this set closes the mission and plays).
  const needed = doneClosure(objectives, left.filter((n) => !STORY_TYPES.has(n.type)).map((n) => n.id));
  let here = region;
  let land: SkipLanding | undefined;
  for (let guard = 0; guard < objectives.length; guard++) {
    const ready = objectives.filter((n) => !n.optional && !have.has(n.id) && (n.after ?? []).every((a) => have.has(a)));
    if (ready.length === 0) break;
    if (ready.some((n) => PLAYS_ITSELF.has(n.type) || (n.type === 'talk' && !needed.has(n.id)))) break;
    const away = ready.filter((n) => n.region !== undefined && n.region !== here);
    if (away.length > 0) {
      const n = away[0];
      if (ready.length !== 1 || !n || n.type !== 'reach' || !n.region) break;
      here = n.region;
      land = { region: n.region, anchor: n.anchor };
    }
    for (const n of ready) {
      have.add(n.id);
      out.push(n.id);
    }
  }
  return { steps: out, ...(land ? { land } : {}) };
}

/** The forced steps of `endSkip` alone. */
export function endSkipSteps(objectives: readonly ObjectiveNode[], done: ReadonlySet<string>, region: string): string[] {
  return endSkip(objectives, done, region).steps;
}

/** Where a skip from the latest checkpoint goes, or null when there is nothing to skip to. */
export function skipTarget(objectives: readonly ObjectiveNode[], defs: readonly CheckpointDef[], latest: SavedCheckpoint | null, startRegion: string): SkipTarget | null {
  const index = latest ? latest.index + 1 : 0;
  const def = defs[index];
  if (def) return { kind: 'checkpoint', index, def };
  const done = latest ? doneClosure(objectives, latest.def.done) : new Set<string>();
  const end = endSkip(objectives, done, latest?.def.region ?? startRegion);
  return end.steps.length > 0 ? { kind: 'end', ...end } : null;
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
