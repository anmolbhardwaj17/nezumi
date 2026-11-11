import type { MissionResults } from '../../missions/runtime/results';
import { skippedText } from '../../missions/runtime/skipOffer';

/**
 * The results screen's reveal (P6-004, pure): which rows it has and in what order, the one "For S" line, and the timeline
 * the screen plays: rows tick in, the cheese counts up, the grade stamps, the For S line, then the cards.
 * `src/ui/menu/resultsScreen.ts` draws it and runs the clock.
 */

/** Rows tick in this far apart (feel audit item 8). */
export const ROW_STEP_MS = 120;
/** The card fades in first. */
export const SEQ_LEAD_MS = 240;
/** The cheese earned row counts up for this long at most. */
export const COUNT_MS = 560;
export const STAMP_GAP_MS = 180;
export const FOR_S_GAP_MS = 300;
export const CARD_GAP_MS = 360;

export type ResultRowId = 'time' | 'seen' | 'caught' | 'hidden' | 'objectives' | 'skipped' | 'optional' | 'earned';

export interface ResultRowSpec {
  id: ResultRowId;
  term: string;
  value: string;
  cls: string;
  icon: 'icon_cheese' | 'icon_objective' | null;
  best?: boolean;
  /** The row counts up to this number ("+<n>"). */
  countTo?: number;
}

/** The rows, top to bottom, which is also the order they tick in. */
export function resultRows(r: MissionResults): ResultRowSpec[] {
  const done = r.outcome === 'complete';
  const caught = r.timesCaught ?? 0;
  const best = r.newBest && done;
  const rows: ResultRowSpec[] = [
    { id: 'time', term: 'Time', value: r.timeText, cls: best ? 'best' : '', icon: null, ...(best ? { best: true } : {}) },
    { id: 'seen', term: 'Seen', value: r.detections === 0 ? 'Never' : `${r.detections} time${r.detections === 1 ? '' : 's'}`, cls: '', icon: null },
    // P2-113: every catch restarted at a checkpoint; each one is also a detection above.
    { id: 'caught', term: 'Times caught', value: String(caught), cls: caught > 0 ? 'miss' : '', icon: null },
    { id: 'hidden', term: 'Hidden cheese', value: `${r.cheese.found} of ${r.cheese.total}`, cls: '', icon: 'icon_cheese' },
    { id: 'objectives', term: 'Objectives', value: `${r.objectives.done} of ${r.objectives.total}`, cls: '', icon: 'icon_objective' },
  ];
  // P7-171: a run with a skipped part says so (its grade is at most B).
  if ((r.skipped ?? 0) > 0) rows.push({ id: 'skipped', term: skippedText(r.skipped ?? 0), value: 'Grade up to B', cls: 'miss', icon: null });
  if (r.optional) rows.push({ id: 'optional', term: r.optional.text, value: r.optional.done ? 'Done' : 'Missed', cls: r.optional.done ? 'ok' : 'miss', icon: null });
  if (done) rows.push({ id: 'earned', term: 'Cheese earned', value: `+${r.cheeseGained}`, cls: 'earn', icon: 'icon_cheese', countTo: r.cheeseGained });
  return rows;
}

/**
 * The one line that says why the grade is not S (`gradeRun`: S is no detections and the optional goal done). Null on an S,
 * on a failed run, and on a mission with no optional goal, where S cannot be had and the line would point at nothing.
 */
export function forSLine(r: Pick<MissionResults, 'outcome' | 'grade' | 'detections' | 'optional' | 'skipped'>): string | null {
  if (r.outcome !== 'complete' || r.grade === 'S' || !r.optional) return null;
  // P7-171: a skipped part caps the grade at B, so the first ask is to play every part.
  if ((r.skipped ?? 0) > 0) return 'For S: play every part';
  const seen = r.detections > 0;
  const extra = !r.optional.done;
  // A "never detected" goal is the same ask as not being seen: naming both would read as two jobs.
  if (seen && (!extra || r.optional.kind === 'never_detected')) return 'For S: never be seen';
  if (seen) return 'For S: never be seen and do the extra goal';
  return extra ? 'For S: do the extra goal' : null;
}

export type SeqEvent =
  | { kind: 'row'; at: number; index: number; id: ResultRowId }
  | { kind: 'stamp'; at: number }
  | { kind: 'forS'; at: number }
  | { kind: 'card'; at: number; index: number };

export type SeqStage = SeqEvent['kind'];

export interface ResultsTimeline {
  events: SeqEvent[];
  /** When the last event has run (the count included). */
  endMs: number;
}

/** The order and times of the reveal. Pure, so vitest pins it. */
export function resultsTimeline(rows: readonly ResultRowSpec[], o: { forS: boolean; cards: number }): ResultsTimeline {
  const events: SeqEvent[] = [];
  let t = SEQ_LEAD_MS;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    events.push({ kind: 'row', at: t, index: i, id: row.id });
    t += row.countTo ? Math.max(ROW_STEP_MS, countMs(row.countTo)) : ROW_STEP_MS;
  }
  t += STAMP_GAP_MS;
  events.push({ kind: 'stamp', at: t });
  if (o.forS) {
    t += FOR_S_GAP_MS;
    events.push({ kind: 'forS', at: t });
  }
  for (let i = 0; i < o.cards; i++) {
    t += CARD_GAP_MS;
    events.push({ kind: 'card', at: t, index: i });
  }
  return { events, endMs: t };
}

/** A small purse counts fast, a big one takes the whole count. */
export const countMs = (target: number): number => Math.min(COUNT_MS, 60 * Math.max(0, target));

/** The number the cheese row shows `t` ms into its count (ease out, ends exactly on the target). */
export function countValue(target: number, t: number): number {
  const d = countMs(target);
  if (d <= 0 || t >= d) return target;
  const p = Math.max(0, t) / d;
  return Math.floor(target * (1 - (1 - p) * (1 - p)));
}
