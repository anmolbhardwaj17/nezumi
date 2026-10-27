import type { GraphSnapshot } from './graph';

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
  /** Objectives complete at this checkpoint (their prerequisites count too). */
  done: string[];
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
