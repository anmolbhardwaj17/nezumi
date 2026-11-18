import type { AudioBus } from '../audio/audioBus';
import type { EventBus, GameEvents } from '../core/events';
import { DialogueRunner, lineSeconds, type DialogueDef, type DialogueLine, type LineFilter } from './dialogue';
import { loadDialogue, loadedDialogue } from './dialogueData';
import { frameTraceEvent, frameTraceOn } from '../debug/frameProbe';

/** Where subtitles are drawn. The DOM implementation lives in src/ui/dialogue. */
export interface SubtitleSink {
  show(line: DialogueLine, index: number, total: number): void;
  hide(): void;
  /** Fades the line on screen out over `ms` (it is then hidden or replaced by the next `show`). */
  fadeOut?(ms: number): void;
}

/** Options of `DialogueSystem.play`. */
export interface PlayOptions {
  /** P2-116 talk objectives: when a dialogue is on screen, wait for the end of its current line and replace the rest. */
  atLineEnd?: boolean;
  /**
   * Asked once the dialogue data has loaded, just before its first line shows (P2-116): false drops it. Loading is async,
   * so the objective that asked for the dialogue may have ended in the same step.
   */
  stillOk?: () => boolean;
}

/** P7-357: how long (wall ms) a line waits for a voice file that is still arriving before it goes on without it. */
export const VOICE_HOLD_MS = 1000;
/** P7-357: how many lines after the one on screen have their voice clips asked for ahead. */
export const VOICE_AHEAD = 4;

/** The voice ids of these lines. */
const voicesOf = (lines: readonly DialogueLine[]): string[] => lines.map((l) => l.voice).filter((v): v is string => !!v);

/** Seconds an ending instruction line takes to fade (P2-116). */
export const LINE_END_FADE_SEC = 0.15;

/**
 * Glue between the pure DialogueRunner, the AudioBus (voice by id) and the subtitle box. `play(id)` resolves when the
 * dialogue ends. A line with no voice file shows its subtitle for the estimated time, with the speaker's chatter under it
 * (P6-001); nothing is logged or requested.
 */
export class DialogueSystem {
  private readonly runner: DialogueRunner;
  private resolveEnd: (() => void) | null = null;
  private lineToken = 0;
  /** P7-357: a line whose voice file has not arrived: its caption and clock wait (up to VOICE_HOLD_MS) for it. */
  private waitVoice: { token: number; since: number; show: () => void } | null = null;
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

  /** P7-357: the line on screen is waiting for its voice (the cutscene holds its shot meanwhile). */
  get holding(): boolean {
    return this.waitVoice !== null;
  }

  get currentId(): string | null {
    return this.runner.id;
  }

  /** Id of the line on screen (null: none, or a line without an id). */
  get currentLineId(): string | null {
    return this.runner.current?.id ?? null;
  }

  /**
   * Ends the line on screen with a short fade (P2-116: its objective is over). The dialogue goes on with its next line
   * (the line filter skips the next stale ones). False when no line is up.
   */
  endLine(fadeSec = LINE_END_FADE_SEC): boolean {
    if (!this.runner.endCurrentSoon(fadeSec)) return false;
    this.waitVoice = null;
    this.audio.hushChatter();
    this.audio.stopVoice?.();
    if (this.subtitles) this.sink.fadeOut?.(fadeSec * 1000);
    return true;
  }

  /**
   * Plays a dialogue by id. Resolves true when it played (or `stillOk` dropped it), false when the id is unknown (it still
   * resolves, never rejects). `atLineEnd` (P2-116, talk objectives): when a dialogue is on screen, this one waits for the
   * end of the current line and then replaces the rest, so no sentence is cut.
   */
  async play(id: string, filter?: LineFilter, opts: PlayOptions = {}): Promise<boolean> {
    // Loaded already: go on in this step (a dialogue waiting at the line end must be registered before that line ends).
    const def = loadedDialogue(id) ?? (await loadDialogue(id));
    if (!def) return false;
    if (opts.stillOk && !opts.stillOk()) return true;
    if (opts.atLineEnd && this.runner.active) {
      this.pending?.resolve(true);
      // The line on screen still shows its full read time; only the pause after it is skipped (P2-129).
      this.runner.dropGap();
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
    const w = this.waitVoice;
    // The voice is late: after the hold the line goes on without it, and the clip is dropped if it arrives now.
    if (w && performance.now() - w.since >= VOICE_HOLD_MS) {
      this.audio.stopVoice?.();
      this.releaseHold(w.token);
    }
    this.runner.tick(dt);
  }

  /** The held line goes on: its caption shows and its clock runs. */
  private releaseHold(token: number): void {
    const w = this.waitVoice;
    if (!w || w.token !== token) return;
    this.waitVoice = null;
    this.runner.hold(false);
    w.show();
  }

  skip(): void {
    this.runner.skip();
  }

  stop(): void {
    this.pending?.resolve(true);
    this.pending = null;
    this.runner.stop();
    this.waitVoice = null;
    this.audio.hushChatter();
    this.audio.stopVoice?.();
    this.lineToken++;
    this.sink.hide();
    this.bus.emit('subtitle:visible', { visible: false });
    this.resolveEnd?.();
    this.resolveEnd = null;
  }

  private onLine(line: DialogueLine, index: number, total: number): void {
    const token = ++this.lineToken;
    this.waitVoice = null;
    // A dialogue is waiting for this line end (the answer to a question on screen played first, P2-129): no pause after it.
    if (this.pending) this.runner.dropGap();
    // P7-357: the next lines' voice clips load while this one is said (the first of a dialogue is waited for below).
    const pos = this.runner.position;
    if (pos) void this.audio.preloadVoices?.(voicesOf(pos.lines.slice(pos.index, pos.index + 1 + VOICE_AHEAD)), { urgent: true });
    const show = (): void => {
      const t0 = frameTraceOn() ? performance.now() : 0;
      if (this.subtitles) this.sink.show(line, index, total);
      if (t0) frameTraceEvent('dlg:show', performance.now() - t0);
      this.bus.emit('subtitle:visible', { visible: this.subtitles });
      const answers = this.runner.answering;
      this.bus.emit('dialogue:line', { speaker: line.speaker, text: line.text, index, total, dialogue: this.runner.id, line: line.id ?? null, seconds: lineSeconds(line), ...(answers ? { answers } : {}), ...(line.offscreen ? { offscreen: line.offscreen } : {}), ...(line.away ? { away: line.away } : {}) });
    };
    // P7-357: a voice file that is still on its way (a slow network) holds the caption and the line's clock for up to a second.
    const late = !!line.voice && !(this.audio.voiceReady?.(line.voice) ?? true);
    const dialogue = this.runner.id;
    const lineId = line.id ?? null;
    if (!late) show();
    const t1 = frameTraceOn() ? performance.now() : 0;
    const v = this.audio.speak({ voice: line.voice, speaker: line.speaker, text: line.text, emotion: line.emotion, seconds: lineSeconds(line), key: line.id });
    if (t1) frameTraceEvent('dlg:speak', performance.now() - t1);
    if (late && !v.real) {
      show();
    } else if (late) {
      this.waitVoice = { token, since: performance.now(), show };
      this.runner.hold(true);
    }
    if (v.real) {
      void v.duration.then((d) => {
        if (token !== this.lineToken) return;
        this.releaseHold(token);
        if (d === null) return;
        this.runner.setVoiceDuration(d);
        // The voice length, not the text estimate, is what the player must hear whole: mission checks follow it. The
        // tail after it is only a pause (a dialogue waiting for the line end drops it), so it is not counted.
        this.bus.emit('dialogue:voice', { dialogue, line: lineId, seconds: d });
      });
    }
  }

  private onEnd(id: string): void {
    this.waitVoice = null;
    this.audio.hushChatter();
    this.audio.stopVoice?.();
    this.lineToken++;
    this.sink.hide();
    this.bus.emit('subtitle:visible', { visible: false });
    this.bus.emit('dialogue:end', { id });
    const r = this.resolveEnd;
    this.resolveEnd = null;
    r?.();
  }
}
