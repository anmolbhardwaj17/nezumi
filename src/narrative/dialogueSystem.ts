import type { AudioBus } from '../audio/audioBus';
import type { EventBus, GameEvents } from '../core/events';
import { DialogueRunner, lineSeconds, type DialogueDef, type DialogueLine, type LineFilter } from './dialogue';
import { loadDialogue } from './dialogueData';

/** Where subtitles are drawn. The DOM implementation lives in src/ui/dialogue. */
export interface SubtitleSink {
  show(line: DialogueLine, index: number, total: number): void;
  hide(): void;
}

/**
 * Glue between the pure DialogueRunner, the AudioBus (voice by id) and the subtitle box. `play(id)` resolves when the
 * dialogue ends. A line with no voice file shows its subtitle for the estimated time; nothing is logged or requested.
 */
export class DialogueSystem {
  private readonly runner: DialogueRunner;
  private resolveEnd: (() => void) | null = null;
  private lineToken = 0;
  /** Subtitles on or off (settings UI, P1-008). Voice still plays when off. */
  subtitles = true;

  constructor(
    private readonly bus: EventBus<GameEvents>,
    private readonly audio: AudioBus,
    private readonly sink: SubtitleSink,
  ) {
    this.runner = new DialogueRunner({
      onLine: (line, index, total) => this.onLine(line, index, total),
      onEnd: (id) => this.onEnd(id),
      boundary: () => this.takeOver(),
    });
  }

  get active(): boolean {
    return this.runner.active;
  }

  get currentId(): string | null {
    return this.runner.id;
  }

  /** Plays a dialogue by id. Resolves true when it played, false when the id is unknown (it still resolves, never rejects). */
  /**
   * `atLineEnd` (P2-116, talk objectives): when a dialogue is on screen, this one waits for the end of the current line and
   * then replaces the rest, so no sentence is cut.
   */
  async play(id: string, filter?: LineFilter, opts: { atLineEnd?: boolean } = {}): Promise<boolean> {
    const def = await loadDialogue(id);
    if (!def) return false;
    if (opts.atLineEnd && this.runner.active) {
      this.pending?.resolve(true);
      return new Promise<boolean>((resolve) => {
        this.pending = { def, filter: filter ?? null, resolve };
      });
    }
    return this.playDef(def, filter);
  }

  private pending: { def: DialogueDef; filter: LineFilter | null; resolve: (v: boolean) => void } | null = null;

  /** A line ended: a dialogue waiting for it takes over (the replaced one's promise resolves). */
  private takeOver(): boolean {
    const p = this.pending;
    if (!p) return false;
    this.pending = null;
    const old = this.runner.id;
    this.resolveEnd?.();
    if (old) this.bus.emit('dialogue:end', { id: old });
    this.resolveEnd = () => p.resolve(true);
    this.runner.start(p.def, p.filter);
    return true;
  }

  /** `filter` (P2-116) skips lines at their boundary (a stale instruction); the line on screen always finishes. */
  playDef(def: DialogueDef, filter?: LineFilter): Promise<boolean> {
    // A new dialogue replaces a running one; the old promise resolves so nothing hangs.
    this.resolveEnd?.();
    this.pending?.resolve(true);
    this.pending = null;
    return new Promise<boolean>((resolve) => {
      this.resolveEnd = () => resolve(true);
      this.runner.start(def, filter ?? null);
    });
  }

  tick(dt: number): void {
    this.runner.tick(dt);
  }

  skip(): void {
    this.runner.skip();
  }

  stop(): void {
    this.pending?.resolve(true);
    this.pending = null;
    this.runner.stop();
    this.lineToken++;
    this.sink.hide();
    this.bus.emit('subtitle:visible', { visible: false });
    this.resolveEnd?.();
    this.resolveEnd = null;
  }

  private onLine(line: DialogueLine, index: number, total: number): void {
    const token = ++this.lineToken;
    if (this.subtitles) this.sink.show(line, index, total);
    this.bus.emit('subtitle:visible', { visible: this.subtitles });
    this.bus.emit('dialogue:line', { speaker: line.speaker, text: line.text, index, total, dialogue: this.runner.id, line: line.id ?? null, seconds: lineSeconds(line) });
    if (!line.voice) return;
    const v = this.audio.voice(line.voice);
    if (v.real) void v.duration.then((d) => (d !== null && token === this.lineToken ? this.runner.setVoiceDuration(d) : undefined));
  }

  private onEnd(id: string): void {
    this.lineToken++;
    this.sink.hide();
    this.bus.emit('subtitle:visible', { visible: false });
    this.bus.emit('dialogue:end', { id });
    const r = this.resolveEnd;
    this.resolveEnd = null;
    r?.();
  }
}
