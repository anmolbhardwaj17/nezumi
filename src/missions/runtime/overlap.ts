/**
 * Forced beat overlap (P2-138, debug and verify only): `debug.mission('overlap', {specs})` makes a beat change happen while
 * a chosen line of the beat before is on screen, so a check can see the next beat's instruction still shows on time (a fast
 * player reaches the shrine while Ginko's ladder line M01_070 is up).
 *
 * How: when the objective of a spec is done, the objective graph holds it (`ObjectiveGraph.hold`): it stays current while
 * the rat waits at the goal, and the goal gap reads null so the director does not take the waiting rat for one about to
 * finish (its story lines go on). Once the spec's line is on screen with at most `left` seconds of its read time to go,
 * the objective completes and the next one starts. The line timings stay real: nothing is frozen or cut.
 *
 * P2-145: the rat is going to wait at a held goal, so from the moment the objective's first instruction has shown the goal
 * gap reads null too (`waitsAt`), not only once the rat is there. Otherwise the director skips the beat's remaining story
 * lines as "about to be done" while the rat closes in, and no line is left to overlap: P2-106's Weighty rat reached the
 * drawer 0.7 s after "Squeeze through the drawer" ended, so "Omamori, please be kind tonight." was skipped and the squeeze
 * hold waited 25 s for nothing. Before the first instruction the gap stays real, so the P2-138 case (that instruction must
 * not be skipped while the rat runs for the goal) is still tested.
 */
export interface OverlapSpec {
  /** Objective whose completion waits for the line. */
  objective: string;
  /** Line id to overlap; none: the first line (not an instruction for `objective`) on screen or shown after the rat arrived. */
  line?: string;
  /** Read seconds of the line still to go when the objective completes (default: none, it completes as the line starts). */
  left?: number;
  /** Seconds the completion may wait for the line; then it completes anyway and the result says `forced: false`. */
  maxWait?: number;
}

export interface OverlapResult {
  objective: string;
  /** The line on screen as the objective completed (null: it never came). */
  line: string | null;
  /** Read seconds of that line still to go at the completion. */
  left: number | null;
  /** Seconds the completion waited. */
  waited: number;
  /** False when the line never came within `maxWait`. */
  forced: boolean;
}

interface ShownLine {
  id: string | null;
  at: number;
  seconds: number;
}

interface Pending {
  spec: OverlapSpec;
  since: number;
  seen: ShownLine | null;
}

/** Default seconds a completion waits for its line. */
export const OVERLAP_MAX_WAIT_SEC = 25;

export class BeatOverlap {
  private readonly specs = new Map<string, OverlapSpec>();
  private readonly pending = new Map<string, Pending>();
  private readonly released = new Set<string>();
  private last: ShownLine | null = null;
  /** Objectives whose instruction has shown (P2-145). */
  private readonly instructed = new Set<string>();
  readonly results: OverlapResult[] = [];

  constructor(
    specs: readonly OverlapSpec[],
    private readonly instructions: Readonly<Record<string, readonly string[]>> = {},
  ) {
    for (const s of specs) this.specs.set(s.objective, s);
  }

  /** The graph's hold rule: objective `id` waits for its line. */
  holds(id: string): boolean {
    return this.specs.has(id) && !this.released.has(id);
  }

  /**
   * The rat will wait at objective `id`'s goal (P2-145): it is held when done and its first instruction has shown, so the
   * director must not take it for one about to finish (the mission's goal gap reads null).
   */
  waitsAt(id: string): boolean {
    return this.holds(id) && this.instructed.has(id);
  }

  private matches(spec: OverlapSpec, line: ShownLine): boolean {
    if (spec.line !== undefined) return line.id === spec.line;
    return line.id !== null && !(this.instructions[line.id]?.includes(spec.objective) ?? false);
  }

  /** A line showed at clock `at` for `seconds` (the dialogue clock). */
  line(id: string | null, at: number, seconds: number): void {
    const l = { id, at, seconds };
    this.last = l;
    if (id !== null) for (const o of this.instructions[id] ?? []) this.instructed.add(o);
    for (const p of this.pending.values()) if (!p.seen && this.matches(p.spec, l)) p.seen = l;
  }

  /** The dialogue ended (nothing on screen). */
  ended(): void {
    this.last = null;
  }

  /** Call every step with the objectives the graph holds; returns the ones whose line is now far enough along. */
  step(now: number, held: readonly string[]): string[] {
    const out: string[] = [];
    for (const id of held) {
      const spec = this.specs.get(id);
      if (!spec || this.released.has(id)) continue;
      let p = this.pending.get(id);
      if (!p) {
        // The rat just arrived: a matching line already on screen counts.
        const l = this.last;
        p = { spec, since: now, seen: l && l.at + l.seconds > now && this.matches(spec, l) ? l : null };
        this.pending.set(id, p);
      }
      const left = p.seen ? p.seen.at + p.seen.seconds - now : null;
      const timedOut = now - p.since > (spec.maxWait ?? OVERLAP_MAX_WAIT_SEC);
      if (!(left !== null && left <= (spec.left ?? Infinity)) && !timedOut) continue;
      this.released.add(id);
      this.pending.delete(id);
      this.results.push({ objective: id, line: p.seen?.id ?? null, left, waited: now - p.since, forced: left !== null && left > 0 });
      out.push(id);
    }
    return out;
  }
}
