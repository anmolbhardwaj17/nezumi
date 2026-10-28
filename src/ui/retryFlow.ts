import { RETRY_TIMING, type RetryInfo } from '../missions/runtime/retry';
import type { FadeRun } from './fade';

/**
 * The caught flow timeline (P2-113): hold the catch pose, fade to black, reload at the checkpoint under the black, give the
 * player control, fade back in and show the reason toast. Wall clock (it is UI, like the fade overlay). Every step is timed
 * with `now()` so verify can quote the numbers (`describe()`, `debug.ui('state').retry`).
 */
export type RetryPhase = 'idle' | 'hold' | 'fade' | 'load' | 'reveal';
/** Where a debug hold may stop the flow: the end of a phase, or `midfade` (the overlay half way to black, a still for a shot). */
export type RetryHoldPoint = Exclude<RetryPhase, 'idle'> | 'midfade';

export interface RetryRecord {
  reason: string;
  text: string;
  /** performance.now() marks: the flow started (the catch), the fade began and ended, the reload began and ended. */
  startAt: number;
  fadeStartAt: number | null;
  fadeEndAt: number | null;
  loadStartAt: number | null;
  loadEndAt: number | null;
  /** Input unmuted (the reload is done and the mission runs). */
  unmutedAt: number | null;
  /** Start of the first render frame after the unmute: the first frame whose input poll moves the rat. */
  controlFrameAt: number | null;
  /** The fade back in ended. */
  doneAt: number | null;
  /** Wall ms the debug hold froze the flow (shots only; 0 in a timed run). */
  heldMs: number;
  /** controlFrameAt - startAt. */
  toControlMs: number | null;
  /** Wall ms of the fade phase (fadeEndAt - fadeStartAt - heldMs): grows on a loaded page, so verify only logs it. */
  fadeMs: number | null;
  /**
   * P2-139: the fade to black on the overlay's own animation clock (the CSS transition's duration, summed over the half
   * fades of a midfade hold): the fade the player sees, which a loaded page does not stretch. Null without a fade record.
   */
  fadeClockMs: number | null;
  /** How the last fade to black ended (`FadeRun.state`: 'finished' is black on its own clock) and its timeline end time. */
  fadeState: FadeRun['state'] | null;
  fadeEndClock: number | null;
  loadMs: number | null;
  error?: string;
}

export interface RetryFlowDeps {
  /** The black overlay (src/ui/fade.ts); `lastRun` reads its own animation clock for the record. */
  fade: { to(opacity: number, ms: number): Promise<void>; lastRun?(): FadeRun | null };
  /** Mutes the player's gameplay input (InputManager.setGameplayMuted). */
  mute(on: boolean): void;
  /** P4-057: `sub` is where the run went back to ("Back to checkpoint 2 of 3"), the toast's second line. */
  toast(text: string, ms: number, sub?: string): void;
  /**
   * P4-057: the card on the black while it is up (the reason, where the run goes back to and the step it restarts at); null
   * takes it away as the black fades out. Optional (tests).
   */
  card?(c: { text: string; back: string; step: string | null } | null): void;
  now(): number;
  wait(ms: number): Promise<void>;
  /** Reduced motion: the fades are cut short (the flow keeps its order). */
  reducedMotion?: () => boolean;
}

export class RetryFlow {
  phase: RetryPhase = 'idle';
  last: RetryRecord | null = null;
  readonly log: RetryRecord[] = [];
  private awaitingFrame = false;
  /** Debug (shots): stop at the end of this phase until released. */
  private holdAt: RetryHoldPoint | null = null;
  private holdGate: { release: () => void; wait: Promise<void> } | null = null;
  /** Debug (negative control, P2-139): the fade to black lasts this many ms instead of RETRY_TIMING.fadeOutMs. */
  private debugFadeMs: number | null = null;

  constructor(private readonly deps: RetryFlowDeps) {}

  get active(): boolean {
    return this.phase !== 'idle';
  }

  /**
   * Runs the flow around `reload` (MissionRuntime.restart). Always unmutes and clears the black at the end, even if the
   * reload throws (the mission was abandoned meanwhile).
   */
  async run(info: RetryInfo, reload: () => Promise<void>): Promise<void> {
    const { deps } = this;
    const reduced = deps.reducedMotion?.() ?? false;
    const rec: RetryRecord = {
      reason: info.reason,
      text: info.text,
      startAt: deps.now(),
      fadeStartAt: null,
      fadeEndAt: null,
      loadStartAt: null,
      loadEndAt: null,
      unmutedAt: null,
      controlFrameAt: null,
      doneAt: null,
      heldMs: 0,
      toControlMs: null,
      fadeMs: null,
      fadeClockMs: null,
      fadeState: null,
      fadeEndClock: null,
      loadMs: null,
    };
    this.last = rec;
    this.log.push(rec);
    if (this.log.length > 10) this.log.shift();
    deps.mute(true);
    try {
      this.phase = 'hold';
      if (info.holdMs > 0) await deps.wait(info.holdMs);
      await this.debugStop('hold', rec);
      this.phase = 'fade';
      rec.fadeStartAt = deps.now();
      if (info.back) deps.card?.({ text: info.text, back: info.back, step: info.step ?? null });
      const fadeMs = reduced ? 0 : (this.debugFadeMs ?? RETRY_TIMING.fadeOutMs);
      const fadeTo = async (opacity: number, ms: number): Promise<void> => {
        await deps.fade.to(opacity, ms);
        const run = deps.fade.lastRun?.();
        if (!run) return;
        rec.fadeClockMs = (rec.fadeClockMs ?? 0) + run.clockMs;
        rec.fadeState = run.state;
        rec.fadeEndClock = run.endTime;
      };
      if (this.holdAt === 'midfade') {
        // Debug still (shots only): half way to black, stop, then the rest.
        await fadeTo(0.5, fadeMs / 2);
        await this.debugStop('midfade', rec);
        await fadeTo(1, fadeMs / 2);
      } else await fadeTo(1, fadeMs);
      rec.fadeEndAt = deps.now();
      rec.fadeMs = rec.fadeEndAt - rec.fadeStartAt - rec.heldMs;
      await this.debugStop('fade', rec);
      this.phase = 'load';
      rec.loadStartAt = deps.now();
      try {
        await reload();
      } catch (e) {
        rec.error = String((e as Error)?.message ?? e);
      }
      rec.loadEndAt = deps.now();
      rec.loadMs = rec.loadEndAt - rec.loadStartAt;
    } finally {
      deps.mute(false);
      rec.unmutedAt = deps.now();
      this.awaitingFrame = true;
    }
    this.phase = 'reveal';
    deps.card?.(null);
    deps.toast(info.text, RETRY_TIMING.toastMs, info.back);
    await deps.fade.to(0, reduced ? 0 : RETRY_TIMING.fadeInMs);
    rec.doneAt = deps.now();
    await this.debugStop('reveal', rec);
    this.phase = 'idle';
  }

  /** Call at the start of every render frame (before the input poll): marks the first frame with control. */
  frame(now: number): void {
    if (!this.awaitingFrame || !this.last) return;
    this.awaitingFrame = false;
    this.last.controlFrameAt = now;
    this.last.toControlMs = now - this.last.startAt - this.last.heldMs;
  }

  /** Debug (negative control): fade to black over `ms` instead of the real timing; null restores it. */
  setDebugFadeMs(ms: number | null): void {
    this.debugFadeMs = ms !== null && Number.isFinite(ms) && ms >= 0 ? ms : null;
  }

  /** Debug: stop the next flow at the end of `phase` (a still for a shot) until called with null. */
  setDebugHold(phase: RetryHoldPoint | null): void {
    if (phase) {
      this.holdAt = phase;
      if (!this.holdGate) {
        let release = (): void => undefined;
        const wait = new Promise<void>((r) => (release = r));
        this.holdGate = { release, wait };
      }
    } else {
      this.holdAt = null;
      this.holdGate?.release();
      this.holdGate = null;
    }
  }

  private async debugStop(phase: RetryHoldPoint, rec: RetryRecord): Promise<void> {
    if (this.holdAt !== phase || !this.holdGate) return;
    const t0 = this.deps.now();
    await this.holdGate.wait;
    rec.heldMs += this.deps.now() - t0;
  }

  describe(): Record<string, unknown> {
    return { phase: this.phase, active: this.active, holdAt: this.holdAt, debugFadeMs: this.debugFadeMs, last: this.last ? roundRec(this.last) : null, count: this.log.length };
  }
}

function roundRec(r: RetryRecord): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) out[k] = typeof v === 'number' ? Math.round(v * 10) / 10 : v;
  return out;
}
