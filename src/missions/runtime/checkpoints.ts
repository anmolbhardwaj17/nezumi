import { anyOfGroups, type GraphSnapshot, type ObjectiveNode } from './graph';

/**
 * A place the mission can restart from. Reached when its `zone` (a checkpoint zone id the region emits) is entered, or,
 * with no zone, as soon as every objective in `done` is complete. `done` also says what a "start from checkpoint N"
 * counts as finished.
 */
export interface CheckpointDef {
  id: string;
  region: string;
  /** Anchor the rat restarts on. */
  anchor: string;
  /**
   * P2-133: an anchor of the same region the rat and the camera face when the run restarts (or starts) here: the next goal or
   * into the room, so a respawn never looks at a wall. Unset: the anchor's own facing.
   */
  face?: string;
  /**
   * P4-060: a short name of the place for the retry card ("by the cook's counter"): the line reads "Back to checkpoint 3 of 4:
   * by the cook's counter". Unset: the number only.
   */
  label?: string;
  /** Objectives complete at this checkpoint (their prerequisites count too). */
  done: string[];
  /**
   * P4-082: a dialogue id: the HUD's save mark for this checkpoint waits until that dialogue ends (at most `SAVE_WAIT_MS`), so
   * it never comes up with the lines that start there (M17: Ginko's fight lesson). The save itself happens at once.
   */
  markAfter?: string;
  zone?: string;
  /**
   * P4-032: mission seconds a start at this checkpoint begins at (debug and verify `startMission(id, {checkpoint})`): its timers
   * have run this long (M28's flood stands at the level a run reaching it would have). A checkpoint reached in play keeps
   * its own clock and ignores this.
   */
  clock?: number;
}

/** Everything a restart needs besides the definition. */
export interface CheckpointState {
  graph: GraphSnapshot;
  /** Mission seconds when it was reached (the clock keeps its value across a restart). */
  elapsed: number;
  detections: number;
  /** Cheese pickup ids found in this run so far. */
  cheese: string[];
}

export interface SavedCheckpoint {
  def: CheckpointDef;
  index: number;
  state: CheckpointState;
}

/** Keeps the latest checkpoint reached (they are linear: an earlier one never replaces a later one). */
export class CheckpointTracker {
  private best: SavedCheckpoint | null = null;

  constructor(readonly defs: readonly CheckpointDef[]) {}

  index(id: string): number {
    return this.defs.findIndex((d) => d.id === id);
  }

  /** Checkpoint defs with no zone whose `done` objectives are all in `doneIds`, in order. */
  autoReached(doneIds: ReadonlySet<string>): CheckpointDef[] {
    return this.defs.filter((d) => !d.zone && d.done.length > 0 && d.done.every((o) => doneIds.has(o)));
  }

  forZone(zone: string): CheckpointDef | undefined {
    return this.defs.find((d) => d.zone === zone);
  }

  /** Records a checkpoint; returns true when it is newer than the current one. */
  save(def: CheckpointDef, state: CheckpointState): boolean {
    const index = this.index(def.id);
    if (index < 0) return false;
    if (this.best && this.best.index >= index) return false;
    this.best = { def, index, state: JSON.parse(JSON.stringify(state)) as CheckpointState };
    return true;
  }

  latest(): SavedCheckpoint | null {
    return this.best;
  }

  reset(): void {
    this.best = null;
  }
}

/**
 * P4-057 (Anmol 2026-10-27: "is a checkpoint saved, where do I restart?"): what the caught flow says about where the run goes
 * back to: the checkpoint's number of the mission's (`Checkpoint 2 of 3`, or the start) and the step it restarts at (the
 * first required objective active in the saved snapshot, numbered like the tracker: done + 1).
 */
export function restartLine(objectives: readonly ObjectiveNode[], defs: readonly CheckpointDef[], latest: SavedCheckpoint | null): { back: string; step: string | null } {
  const back = latest ? `Back to checkpoint ${latest.index + 1} of ${defs.length}${latest.def.label ? `: ${latest.def.label}` : ''}` : 'Back to the start';
  const req = objectives.filter((n) => !n.optional);
  if (!latest) {
    const first = req.find((n) => (n.after ?? []).length === 0) ?? req[0];
    return { back, step: first ? `Step 1: ${first.text}` : null };
  }
  const st = (id: string): string | undefined => latest.state.graph.nodes[id]?.status;
  const done = req.filter((n) => st(n.id) === 'done').length;
  const cur = req.find((n) => st(n.id) === 'active');
  return { back, step: cur ? `Step ${Math.min(req.length, done + 1)}: ${cur.text}` : null };
}

/**
 * P5-015: checkpoint rules for an either-order group (`ObjectiveNode.anyOf`): a checkpoint's `done` names every member of a
 * group or none of them (a checkpoint after one member would depend on the order the player chose). A checkpoint reached
 * between the two members is still fine in play: the snapshot keeps whichever member was done.
 */
export function checkpointAnyOfErrors(objectives: readonly ObjectiveNode[], defs: readonly CheckpointDef[]): string[] {
  const out: string[] = [];
  for (const [g, members] of anyOfGroups(objectives)) {
    for (const d of defs) {
      const named = members.filter((m) => d.done.includes(m));
      if (named.length > 0 && named.length < members.length) out.push(`checkpoint ${d.id} names ${named.join(', ')} of anyOf group ${g} but not ${members.filter((m) => !named.includes(m)).join(', ')}`);
    }
  }
  return out;
}
