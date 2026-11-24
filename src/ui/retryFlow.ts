import { RETRY_TIMING, type RetryChoice, type RetryInfo, type RetryToast } from '../missions/runtime/retry';
import type { FadeRun } from './fade';

/**
 * The caught flow timeline (P2-113): hold the catch pose, fade to black, reload at the checkpoint under the black, give the
 * player control, fade back in and show the reason toast. Wall clock (it is UI, like the fade overlay). Every step is timed
 * with `now()` so verify can quote the numbers (`describe()`, `debug.ui('state').retry`).
 */
/** `choice` (P7-171): the card on the black waits for Retry or Skip this part (only when the run offers the skip). */
export type RetryPhase = 'idle' | 'hold' | 'fade' | 'choice' | 'load' | 'reveal';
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
  /**
   * P5-040: main thread CPU ms from the reload's start to the first frame with control (`RetryFlowDeps.cpu`, verify pages
   * only): the reload's own work, which other pages sharing the machine do not stretch the way they stretch its wall time.
   * Null without a CPU clock. The first reading is asked for as the fade starts, so the fade's frames are counted too;
   * `cpuWaitMs` is the wall ms the reload still waited for it.
   */
  loadCpuMs?: number | null;
  cpuWaitMs?: number | null;
  /** Debug (P5-040 negative control): ms of busy main thread work the reload was made to do (`reloadstall`). */
  stallMs?: number;
  /**
   * P5-054: the catch cam: its captor (id and kind) and the wall ms it held the frame before the fade (0: none, the plain
   * hold), or null when the fail had no captor.
   */
  catchCam?: { captor: string; kind: string; ms: number } | null;
  /** P7-171: the card offered the skip, what the player picked and the wall ms the pick took (in `heldMs`, out of the budget). */
  offer?: { choice: RetryChoice; ms: number } | null;
  /** P7-108: the retry's region was built ahead under the fade (`run`'s `ahead` was called as the fade began). */
  ahead?: boolean;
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
  card?(c: { text: string; back: string; step: string | null; offer?: boolean } | null): void;
  /**
   * P7-171: the card's choice when the run offers "Skip this part" (`RetryInfo.skip`): resolves with what the player picked.
   * Called once the screen is black. Optional: without it (tests) a card that offers the skip retries.
   */
  choose?(info: RetryInfo): Promise<RetryChoice>;
  now(): number;
  wait(ms: number): Promise<void>;
  /** Reduced motion: the fades are cut short (the flow keeps its order). */
  reducedMotion?: () => boolean;
  /**
   * P5-054: the catch cam for a catch with a captor: cuts the view to frame the captor and the rat (with the red tint and the
   * sting) and returns the wall ms to hold it before the fade (0: no catch cam, the plain hold; reduced motion: 0). The
   * flow ends it under the black before the reload (`catchCamEnd`).
   */
  catchCam?(info: RetryInfo): number;
  catchCamEnd?(): void;
  /**
   * P5-040, debug: the page's main thread CPU time in ms (the verify harness's `__pageCpu`), read around the reload for
   * `RetryRecord.loadCpuMs`. Absent in play.
   */
  cpu?: () => Promise<number | null>;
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
  /** Debug (negative control, P5-040): the reload busy waits this many ms of main thread work on top of its own. */
  private debugStallMs = 0;
  /** P5-040: the CPU clock at the reload's start, for the reading at the first frame with control. */
  private cpuAtLoad: number | null = null;

  constructor(private readonly deps: RetryFlowDeps) {}

  get active(): boolean {
    return this.phase !== 'idle';
  }

  /**
   * Runs the flow around `reload` (MissionRuntime.restart). Always unmutes and clears the black at the end, even if the
   * reload throws (the mission was abandoned meanwhile).
   */
  /**
   * P7-108: `ahead` (optional) is called as the fade to black begins, with the fade's length: the mission builds the
   * checkpoint's region there, under
   * the fade (never during the catch hold, which stays smooth), so the reload under the black only swaps it in.
   */
  async run(info: RetryInfo, reload: (choice?: RetryChoice) => Promise<RetryToast | void>, ahead?: (fadeMs: number) => void): Promise<void> {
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
    let cam = false;
    let toast: RetryToast = { text: info.text, back: info.back ?? '' };
    try {
      this.phase = 'hold';
      // P5-054: the catch cam takes the hold's place (RETRY_TIMING.catchCamMs, in the 2 s budget).
      const camMs = info.captor && deps.catchCam ? deps.catchCam(info) : 0;
      cam = camMs > 0;
      if (info.captor) rec.catchCam = { captor: info.captor.id, kind: info.captor.kind, ms: camMs };
      const holdMs = Math.max(info.holdMs, camMs);
      if (holdMs > 0) await deps.wait(holdMs);
      await this.debugStop('hold', rec);
      this.phase = 'fade';
      rec.fadeStartAt = deps.now();
      if (info.back) deps.card?.({ text: info.text, back: info.back, step: info.step ?? null, ...(info.skip ? { offer: true } : {}) });
      // P5-040: the CPU clock is asked for as the fade starts (a round trip to the harness, which a loaded machine makes
      // slow) and picked up at the reload: the fade's frames count as reload work (never less), and the reload waits only
      // for what is left of the round trip.
      this.cpuAtLoad = null;
      const cpuAsk = deps.cpu ? deps.cpu().catch(() => null) : null;
      const fadeMs = reduced ? 0 : (this.debugFadeMs ?? RETRY_TIMING.fadeOutMs);
      if (ahead) {
        rec.ahead = true;
        ahead(fadeMs);
      }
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
      // P7-171: the skip offer waits on the black for the player's pick (never automatic). The wait is the player's, so it
      // counts as held time (out of the catch to control budget), like a debug hold.
      let choice: RetryChoice = 'retry';
      if (info.skip && deps.choose) {
        this.phase = 'choice';
        const t0 = deps.now();
        choice = await deps.choose(info);
        const ms = deps.now() - t0;
        rec.heldMs += ms;
        rec.offer = { choice, ms };
        await this.debugStop('choice', rec);
      }
      // Under the black: the follow camera has the view again before the reload.
      if (cam) {
        cam = false;
        deps.catchCamEnd?.();
      }
      if (cpuAsk) {
        const t0 = deps.now();
        this.cpuAtLoad = await cpuAsk;
        rec.cpuWaitMs = deps.now() - t0;
      }
      this.phase = 'load';
      rec.loadStartAt = deps.now();
      try {
        const t = await reload(choice);
        if (t) toast = t;
        if (this.debugStallMs > 0) {
          // The negative control: a real stall, main thread work the player waits through like a slow rebuild.
          const until = deps.now() + this.debugStallMs;
          while (deps.now() < until) {
            /* busy */
          }
          rec.stallMs = this.debugStallMs;
        }
      } catch (e) {
        rec.error = String((e as Error)?.message ?? e);
      }
      rec.loadEndAt = deps.now();
      rec.loadMs = rec.loadEndAt - rec.loadStartAt;
    } finally {
      if (cam) deps.catchCamEnd?.();
      deps.mute(false);
      rec.unmutedAt = deps.now();
      this.awaitingFrame = true;
    }
    this.phase = 'reveal';
    deps.card?.(null);
    deps.toast(toast.text, RETRY_TIMING.toastMs, toast.back || info.back);
    await deps.fade.to(0, reduced ? 0 : RETRY_TIMING.fadeInMs);
    rec.doneAt = deps.now();
    await this.debugStop('reveal', rec);
    this.phase = 'idle';
  }

  /** Call at the start of every render frame (before the input poll): marks the first frame with control. */
  frame(now: number): void {
    if (!this.awaitingFrame || !this.last) return;
    this.awaitingFrame = false;
    const rec = this.last;
    rec.controlFrameAt = now;
    rec.toControlMs = now - rec.startAt - rec.heldMs;
    // P5-040: the CPU clock read again; the request is served after this frame, so its work is counted too (never less).
    const at = this.cpuAtLoad;
    this.cpuAtLoad = null;
    if (this.deps.cpu && at !== null) {
      rec.loadCpuMs = null;
      void this.deps.cpu().then(
        (v) => {
          if (v !== null) rec.loadCpuMs = v - at;
        },
        () => undefined,
      );
    }
  }

  /** Debug (negative control): fade to black over `ms` instead of the real timing; null restores it. */
  setDebugFadeMs(ms: number | null): void {
    this.debugFadeMs = ms !== null && Number.isFinite(ms) && ms >= 0 ? ms : null;
  }

  /** Debug (negative control, P5-040): the reload does `ms` of busy main thread work; 0 turns it off. */
  setDebugStallMs(ms: number): void {
    this.debugStallMs = Number.isFinite(ms) && ms > 0 ? Math.min(ms, 10000) : 0;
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
    return { phase: this.phase, active: this.active, holdAt: this.holdAt, debugFadeMs: this.debugFadeMs, debugStallMs: this.debugStallMs, last: this.last ? roundRec(this.last) : null, count: this.log.length };
  }
}

function roundRec(r: RetryRecord): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) out[k] = typeof v === 'number' ? Math.round(v * 10) / 10 : v;
  return out;
}
