/**
 * Beat pace (P2-129): every objective that has an instruction line (`MissionDef.instructions`) must get its first
 * instruction within PACE_MAX_SEC of the moment it starts. Pure bookkeeping, fed by the mission runtime: objective starts
 * and ends, and every instruction line that shows. The opening objective of a fresh run is listed but not judged: the
 * mission's opening story plays first and the HUD objective with its hint carries that beat's instruction.
 *
 * An instruction counts for an objective when it shows while that objective is current, or when it is already on screen
 * as the objective starts, or when it was shown earlier for a list that includes this objective (M02_210 "Last scrap. The
 * drain is right there." covers both the last scrap and the drop that follows it).
 *
 * A story line is never cut mid sentence, so a line already on screen as the objective starts is allowed to finish: an
 * instruction that is the very next line after it is on time even past PACE_MAX_SEC (the row notes the wait). A question
 * and its answer are one block: the answer to a question on screen as the objective started counts as that line. Any other
 * line shown before the instruction (leftover flavour, a bark) makes it late.
 */

/** Seconds from an objective's start to its first instruction line (bot pace and with a 4 s start pause). */
export const PACE_MAX_SEC = 3;

export interface PaceRow {
  objective: string;
  /** Mission clock second the objective started. */
  start: number;
  /** First instruction line for it (null: none yet). */
  line: string | null;
  /** Mission clock second that line started (it may be before `start`: shown earlier or on screen). */
  at: number | null;
  /** Seconds from the objective start to the line (0 when it was given before). */
  delay: number | null;
  /** Mission clock second the objective ended (null: still current). */
  end: number | null;
  /** Not judged: the opening objective, or one that ended before PACE_MAX_SEC with no instruction yet. */
  judged: boolean;
  note: string;
  /** The line on screen as the objective started (it finishes first), and its read time. */
  behind: { line: string | null; seconds: number } | null;
  /** Lines shown after the objective started and before its first instruction. */
  between: number;
}

/** Seconds after a line's read time that it still counts as on screen (the gap after a line, plus a step). */
const ON_SCREEN_SLACK = 0.4;

export class BeatPace {
  readonly rows: PaceRow[] = [];
  readonly violations: string[] = [];
  /** The instruction line on screen: id, start and read seconds. */
  private onScreen: { line: string; at: number; until: number } | null = null;
  /** The last line shown (any line). */
  private last: { line: string | null; at: number; seconds: number } | null = null;
  /** Instruction lines shown so far (line id to the second it showed). */
  private readonly given = new Map<string, number>();

  constructor(
    private readonly instructions: Readonly<Record<string, readonly string[]>>,
    private readonly maxSec = PACE_MAX_SEC,
  ) {}

  /** The objectives some instruction line is for. */
  private hasInstruction(objective: string): boolean {
    return Object.values(this.instructions).some((objs) => objs.includes(objective));
  }

  private open(): PaceRow | undefined {
    const r = this.rows.at(-1);
    return r && r.end === null ? r : undefined;
  }

  /** An objective started at mission clock `t`; `opening` is the first objective of a fresh run. */
  objectiveStart(objective: string, t: number, opening = false): void {
    this.objectiveEnd(t);
    if (!this.hasInstruction(objective)) return;
    const last = this.last;
    const behind = last && t < last.at + last.seconds + ON_SCREEN_SLACK ? { line: last.line, seconds: last.seconds } : null;
    const row: PaceRow = { objective, start: t, line: null, at: null, delay: null, end: null, judged: !opening, note: opening ? 'opening story; the HUD hint carries the instruction' : '', behind, between: 0 };
    this.rows.push(row);
    const s = this.onScreen;
    if (s && t < s.until && this.instructions[s.line]?.includes(objective)) {
      this.give(row, s.line, s.at, 'on screen as it started');
      return;
    }
    for (const [line, at] of this.given) {
      if (this.instructions[line]?.includes(objective)) {
        this.give(row, line, at, 'given during the objective before');
        return;
      }
    }
  }

  /**
   * A line showed at `t` (`seconds` on screen) while `current` was the objective. Only instruction lines matter, and
   * `answers` (the line answers the question just before it): a question and its answer are one block, so the answer to
   * the question that was on screen as the objective started is part of what was on screen (it is never left hanging).
   */
  line(line: string | null, t: number, seconds: number, current: string | null, answers = false): void {
    const prev = this.last;
    this.last = { line, at: t, seconds };
    const objs = line ? this.instructions[line] : undefined;
    const row = this.open();
    const answersBehind = answers && row !== undefined && row.line === null && row.between === 0 && row.behind !== null && prev !== null && row.behind.line === prev.line;
    if (answersBehind && row.behind) row.behind = { line: `${row.behind.line ?? 'a question'} and its answer ${line ?? ''}`.trim(), seconds: row.behind.seconds + seconds };
    if (!line || !objs) {
      this.onScreen = null;
      if (row && row.line === null && !answersBehind) row.between++;
      return;
    }
    this.onScreen = { line, at: t, until: t + seconds };
    this.given.set(line, t);
    if (row && row.line === null && row.objective === current && objs.includes(current)) this.give(row, line, t, '');
    else if (row && row.line === null) row.between++;
  }

  private give(row: PaceRow, line: string, at: number, note: string): void {
    row.line = line;
    row.at = at;
    row.delay = Math.max(0, at - row.start);
    if (note) row.note = row.note ? `${row.note}; ${note}` : note;
    if (!row.judged || row.delay <= this.maxSec) return;
    const b = row.behind;
    if (b && row.between === 0) {
      // Only the sentence that was already on screen came first (it is never cut).
      row.note = `${row.note ? `${row.note}; ` : ''}waited only for ${b.line ?? 'a line'} on screen as it started (read ${b.seconds.toFixed(2)} s)`;
      return;
    }
    this.violations.push(`${row.objective}: first instruction ${line} started ${row.delay.toFixed(2)} s after the objective (limit ${this.maxSec} s; ${row.between} other line(s) first)`);
  }

  /** The current objective ended at `t` (the next started, or the mission ended). */
  objectiveEnd(t: number): void {
    const row = this.open();
    if (!row) return;
    row.end = t;
    if (row.line !== null) return;
    const lasted = t - row.start;
    if (!row.judged) return;
    if (lasted > this.maxSec) this.violations.push(`${row.objective}: no instruction line in its ${lasted.toFixed(2)} s (limit ${this.maxSec} s)`);
    else {
      row.judged = false;
      row.note = `done in ${lasted.toFixed(2)} s, before any instruction was due`;
    }
  }

  /** A table for logs: objective, start, first instruction, delay, end, note. */
  table(): string[] {
    return this.rows.map(
      (r) =>
        `${r.objective.padEnd(12)} start ${r.start.toFixed(2).padStart(6)}  ${(r.line ?? '-').padEnd(8)} at ${r.at === null ? '     -' : r.at.toFixed(2).padStart(6)}  delay ${r.delay === null ? '   -' : r.delay.toFixed(2).padStart(4)} s  end ${r.end === null ? '     -' : r.end.toFixed(2).padStart(6)}  on screen at start ${r.behind ? (r.behind.line ?? 'a line') : '-'}${r.judged ? '' : '  (not judged)'}${r.note ? `  ${r.note}` : ''}`,
    );
  }
}
