import { estimateSpeechSeconds } from '../audio/blip';

/** One spoken line. `voice` is a voice id from harness/requests/voice.json (may have no file yet). */
export interface DialogueLine {
  speaker: string;
  text: string;
  voice?: string;
  /** Seconds the subtitle stays up. Default: estimated from the text, or the voice file length when there is one. */
  duration?: number;
  /** Optional one-line direction (not shown). */
  note?: string;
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
  /** One line barks (ambient mumbles); each has its own `id` and `trigger`. They play as one line dialogues under that id. */
  barks?: Array<DialogueLine & { id: string; trigger?: string }>;
}

/** Gap after a line before the next one starts. */
export const LINE_GAP_SEC = 0.35;

export const lineSeconds = (line: DialogueLine): number => line.duration ?? estimateSpeechSeconds(line.text);

export interface DialogueCallbacks {
  /** A line starts. */
  onLine(line: DialogueLine, index: number, total: number): void;
  /** The dialogue is over (finished or skipped to the end). */
  onEnd(id: string): void;
}

/**
 * Plays a dialogue as a timeline of lines (pure, driven by `tick(dt)` in game time). The line length is the voice file
 * length when `setVoiceDuration` is called, else the line's `duration`, else an estimate from the text length.
 */
export class DialogueRunner {
  private def: DialogueDef | null = null;
  private index = -1;
  private left = 0;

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

  /** Starts a dialogue, replacing any running one. An empty dialogue ends at once. */
  start(def: DialogueDef): void {
    this.def = def;
    this.index = -1;
    this.next();
  }

  /** The voice file for the current line is `seconds` long: the line stays up that long (plus a short tail). */
  setVoiceDuration(seconds: number): void {
    if (this.current) this.left = seconds + 0.25;
  }

  tick(dt: number): void {
    if (!this.def) return;
    this.left -= dt;
    if (this.left <= 0) this.next();
  }

  /** Jumps to the next line (the player skipped, or a debug call). */
  skip(): void {
    if (this.def) this.next();
  }

  stop(): void {
    this.def = null;
    this.index = -1;
  }

  private next(): void {
    const def = this.def;
    if (!def) return;
    this.index++;
    const line = def.lines[this.index];
    if (!line) {
      this.def = null;
      this.index = -1;
      this.cb.onEnd(def.id);
      return;
    }
    this.left = lineSeconds(line) + LINE_GAP_SEC;
    this.cb.onLine(line, this.index, def.lines.length);
  }
}
