import { estimateSpeechSeconds } from '../audio/blip';
import type { OffscreenWhy } from './speakers';

/** One spoken line. `voice` is a voice id from harness/requests/voice.json (may have no file yet). */
export interface DialogueLine {
  /** Line id (`M01_020`): the voice id is `vo_<id>`; mission gates tag instruction lines by it (P2-116). */
  id?: string;
  speaker: string;
  text: string;
  voice?: string;
  /** Seconds the subtitle stays up. Default: estimated from the text, or the voice file length when there is one. */
  duration?: number;
  /** Optional one-line direction (not shown). */
  note?: string;
  /** How the line is said (`dry`, `whisper`). P6-001: nudges the pitch and pace of the chatter. */
  emotion?: string;
  /**
   * P4-074: the speaker is off screen by design (`handler`: Ginko guiding on the job; `radio`: Denki's radio; `narrator`:
   * old Tetsu telling a flashback). A line without it is spoken in the world: its speaker must stand near (src/narrative/speakers.ts).
   */
  offscreen?: OffscreenWhy;
  /**
   * P4-086: a line said in person that may still be playing (or start) after the rat has left its speaker: a den brief Haru
   * walks out of up the pipe. When the speaker is not near, it counts as this off screen voice (`handler`: Ginko calls after
   * him through the pipes) instead of an absent speaker. Near, it is checked like any in-person line.
   */
  away?: OffscreenWhy;
}

export interface DialogueDef {
  id: string;
  lines: DialogueLine[];
}

/** File format of `src/data/dialogue/<Mxx>.json`: a set of dialogues for one mission. */
export interface DialogueFile {
  mission: string;
  /** Dialogue id to the trigger that plays it (`start`, `beat:2`, `event:fell`, `idle:25`, `end`). */
  triggers?: Record<string, string>;
  dialogues: Record<string, { lines: DialogueLine[] }>;
  /**
   * P4-074: who speaks in person in this mission and how they are there (speaker id to a short note: "escort, spawned by
   * the script"). Every speaker of a line without `offscreen` is the player or listed here (src/missions/audit/speakerAudit.test.ts).
   */
  cast?: Record<string, string>;
  /** One line barks (ambient mumbles); each has its own `id` and `trigger`. They play as one line dialogues under that id. */
  barks?: Array<DialogueLine & { id: string; trigger?: string }>;
}

/** Gap after a line before the next one starts. */
export const LINE_GAP_SEC = 0.35;

export const lineSeconds = (line: DialogueLine): number => line.duration ?? estimateSpeechSeconds(line.text);

/** The shape the question rules need (a filter line may lack fields). */
interface SpokenLine {
  text?: string;
  speaker?: string;
}

/**
 * P2-129: line `index` is a question whose answer is the next line (spoken by someone else). A question and its answer are
 * one block: once the question shows, its answer plays before any takeover, and a question that is skipped takes its answer
 * with it (an answer is never heard without its question, a question is never left hanging).
 */
export function hasAnswer(lines: readonly SpokenLine[], index: number): boolean {
  const q = lines[index];
  const a = lines[index + 1];
  return !!q && !!a && (q.text ?? '').trim().endsWith('?') && a.speaker !== q.speaker;
}

/** P2-129: line `index` answers the question just before it (see `hasAnswer`). */
export const isAnswer = (lines: readonly SpokenLine[], index: number): boolean => index > 0 && hasAnswer(lines, index - 1);

/**
 * Decides at each line boundary whether a line plays (false: it is skipped, e.g. an instruction that is stale now). `lines`
 * is the whole dialogue (P2-129: a question is judged with its answer).
 */
export type LineFilter = (line: DialogueLine, index: number, lines: readonly DialogueLine[]) => boolean;

export interface DialogueCallbacks {
  /** A line starts. */
  onLine(line: DialogueLine, index: number, total: number): void;
  /** The dialogue is over (finished or skipped to the end). */
  onEnd(id: string): void;
  /**
   * A line just ended (P2-116). Return true after starting another dialogue in its place (`start`), so a dialogue that was
   * waiting for the end of the line on screen takes over without cutting a sentence.
   */
  boundary?(): boolean;
}

/**
 * Plays a dialogue as a timeline of lines (pure, driven by `tick(dt)` in game time). The line length is the voice file
 * length when `setVoiceDuration` is called, else the line's `duration`, else an estimate from the text length.
 */
export class DialogueRunner {
  private def: DialogueDef | null = null;
  private index = -1;
  private left = 0;
  /** The part of `left` that is the pause after the line (the gap, or a voice file's tail): `dropGap` skips it. */
  private gap = 0;
  /** P7-357: the line waits for its voice file (the clock stands still, up to a second); false when the clock runs. */
  private held = false;

  constructor(private readonly cb: DialogueCallbacks) {}

  get active(): boolean {
    return this.def !== null;
  }

  get id(): string | null {
    return this.def?.id ?? null;
  }

  get current(): DialogueLine | null {
    return this.def?.lines[this.index] ?? null;
  }

  /** P7-357: the lines of the running dialogue and the index of the one on screen (for loading the next voices ahead). */
  get position(): { lines: readonly DialogueLine[]; index: number } | null {
    return this.def ? { lines: this.def.lines, index: this.index } : null;
  }

  /** The line on screen answers the question just before it (P2-129: the pair is one block). */
  get answering(): boolean {
    return this.def !== null && isAnswer(this.def.lines, this.index);
  }

  private filter: LineFilter | null = null;

  /**
   * Starts a dialogue, replacing any running one. An empty dialogue ends at once. `filter` is asked before each line
   * starts (a line it refuses is skipped; a line on screen is never cut by it).
   */
  start(def: DialogueDef, filter: LineFilter | null = null): void {
    this.def = def;
    this.filter = filter;
    this.index = -1;
    this.next();
  }

  /** The voice file for the current line is `seconds` long: the line stays up that long (plus a short tail). */
  setVoiceDuration(seconds: number): void {
    if (!this.current) return;
    const tail = this.gap === 0 ? 0 : 0.25; // no tail when the gap was dropped already
    this.left = seconds + tail;
    this.gap = tail;
  }

  /**
   * The line on screen ends at its read time, without the pause after it (P2-129: a dialogue is waiting to take over at
   * this line end, so the next beat's instruction does not wait for a gap). The line is never cut short.
   */
  dropGap(): void {
    if (!this.current || this.gap === 0) return;
    this.left = Math.max(0, this.left - this.gap);
    this.gap = 0;
  }

  /** P7-357: holds the clock of the line on screen (its voice has not arrived), or lets it run again. */
  hold(on: boolean): void {
    this.held = on && this.current !== null;
  }

  get holding(): boolean {
    return this.held;
  }

  tick(dt: number): void {
    if (!this.def) return;
    if (this.held) return;
    this.left -= dt;
    if (this.left <= 0) this.next();
  }

  /**
   * Ends the line on screen within `sec` (P2-116: an instruction whose objective just ended goes with a short fade instead
   * of staying its full time). The next line, if any, follows at once without the usual gap. False when nothing is up.
   */
  endCurrentSoon(sec: number): boolean {
    if (!this.current) return false;
    this.held = false;
    this.left = Math.min(this.left, Math.max(0, sec));
    this.gap = 0;
    return true;
  }

  /** Jumps to the next line (the player skipped, or a debug call). */
  skip(): void {
    if (this.def) this.next();
  }

  stop(): void {
    this.def = null;
    this.index = -1;
    this.held = false;
  }

  /** The line on screen is a question and its answer (accepted by the filter) comes next: the pair is one block (P2-129). */
  private answerDue(): boolean {
    const def = this.def;
    if (!def || this.index < 0 || !hasAnswer(def.lines, this.index)) return false;
    const a = def.lines[this.index + 1] as DialogueLine;
    return !this.filter || this.filter(a, this.index + 1, def.lines);
  }

  private next(): void {
    const def = this.def;
    if (!def) return;
    this.held = false;
    // A dialogue waiting for this line end takes over, unless the line is a question: its answer plays first.
    if (this.index >= 0 && !this.answerDue() && this.cb.boundary?.()) return;
    this.index++;
    while (this.filter && def.lines[this.index] && !this.filter(def.lines[this.index] as DialogueLine, this.index, def.lines)) {
      // A skipped question takes its answer with it.
      this.index += hasAnswer(def.lines, this.index) ? 2 : 1;
    }
    const line = def.lines[this.index];
    if (!line) {
      this.def = null;
      this.index = -1;
      this.cb.onEnd(def.id);
      return;
    }
    this.left = lineSeconds(line) + LINE_GAP_SEC;
    this.gap = LINE_GAP_SEC;
    this.cb.onLine(line, this.index, def.lines.length);
  }
}
