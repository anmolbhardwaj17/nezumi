import type { Chapter } from '../../data/chapters';
import type { FadeApi, LoadProgress } from '../../world/regionRuntime';
import type { LoadingView } from './loadingScreen';
import { DIP_IN_MS, DIP_OUT_MS, FADE_IN_MS, FADE_OUT_MS, holdMs, LoadEstimator, QUIET_SHOW_AFTER_MS, SHOW_AFTER_MS, STORY_MIN_VISIBLE_MS, storyCover } from './policy';
import type { TipPicker } from './tips';
import { painted, wait } from './inkScreen';
import type { FreezeApi } from '../freezeFrame';
import { LoadWatchdog, type LoadTrouble } from './watchdog';

/** One region change the director covered (debug.ui('state').loadingLast and loadingLog; the verify report reads them). */
export interface LoadRecord {
  kind: 'mission' | 'travel';
  region: string;
  /** Predicted ms (null: never loaded, a cold load). */
  estimateMs: number | null;
  /** The screen went up before the load (predicted long, or a story screen put it up first). */
  upfront: boolean;
  /**
   * The policy's prediction (P2-125): the load was predicted under SHOW_AFTER_MS, so no screen was put up for it. Verify
   * asserts on this and `late` instead of on wall time, which a loaded machine stretches.
   */
  predictedQuick: boolean;
  /** Predicted quick but still running past SHOW_AFTER_MS at a progress step: the screen cut in mid-load. */
  late: boolean;
  /** A checkpoint reload under the caught flow's black (P2-113): the screen only when truly slow (QUIET_SHOW_AFTER_MS). */
  quiet: boolean;
  /**
   * P7-175: a story change to the region already loaded: covered by a short black dip, no loading screen (unless the reload
   * ran long and the screen cut in, `shown`).
   */
  dip: boolean;
  /** The screen was on at any time during the load. */
  shown: boolean;
  /** The load itself, without the time spent repainting the screen. */
  loadMs: number;
  /** Time the screen added: its fade in before the load, repaints between load stages, the reading hold after it. */
  fadeInMs: number;
  yieldMs: number;
  holdMs: number;
  addedMs: number;
  tipId: string | null;
  /** P4-070: wall ms spent in each stage of the load (`start`, then the loader's `region`, `build`, `world`), repaints included. */
  stages: Record<string, number>;
  /** P4-097: performance.now() when the load started (`run`), so a frame sequence can label the whole load as loading. */
  startedAt: number;
  /** performance.now() when the load finished and when the screen started to leave. */
  readyAt: number;
  leftAt: number | null;
}

export interface LoadRequest {
  kind: 'mission' | 'travel';
  region: string;
  title: string;
  chapter: Chapter | null;
  /** P2-113: a checkpoint reload under the caught flow's black fade; the screen shows only for a truly slow load. */
  quiet?: boolean;
}

export interface DirectorDeps {
  view: LoadingView;
  /** The plain black overlay (src/ui/fade.ts): the fallback for quick walks between regions. */
  fade: FadeApi;
  /** P2-182: holds the last frame over a quick walk between regions instead of the black (src/ui/freezeFrame.ts). */
  freeze?: FreezeApi;
  tips: TipPicker;
  estimator?: LoadEstimator;
  reducedMotion: () => boolean;
  /** Title and chapter of what is loading for a walk between regions (the running mission, else the region name). */
  travelInfo: (region: string) => { title: string; chapter: Chapter | null };
  /**
   * P4-070: a load stage ran over 20 s or a load threw (`watchdog.ts`). Called once per trouble; the game shows the stuck
   * panel with Retry (or reloads a stale page at once). Without it a trouble is only recorded.
   */
  onTrouble?: (t: LoadTrouble) => void;
  /** P4-070: the watchdog's clock stands still while this is true (a chapter card over the screen). */
  watchPaused?: () => boolean;
  /**
   * P7-175: the region in play now (null: none, or the title is up). A story change to it is covered by a black dip, not
   * the loading screen (`storyCover`).
   */
  residentRegion?: () => string | null;
}

/**
 * Covers every region and mission change (P2-112). A load predicted to take 250 ms or more runs behind the loading screen:
 * it fades in over the old picture (never through black), the load reports progress between its stages (the screen
 * repaints there), and it fades out over the new region as soon as it is ready, holding up to 0.6 s for the tip only when
 * the load already took over 1 s. A quick load shows nothing (missions) or the plain fade (walks between regions); if it
 * still runs past 250 ms the screen comes up at its next progress step. See policy.ts for the numbers.
 */
/** P4-070: a load with no progress step for this long puts the screen up (a stalled import never reaches the next step). */
export const STUCK_CUT_IN_MS = 2000;
/**
 * P4-071: a quick walk holds the last frame; if the load runs past this the loading screen fades in over the held frame on
 * the compositor (set up before the load, so a load that blocks the main thread cannot freeze the picture for long).
 */
export const HELD_CUT_IN_MS = 300;

export class LoadingDirector {
  readonly estimator: LoadEstimator;
  last: LoadRecord | null = null;
  readonly log: LoadRecord[] = [];
  /** Fade in time already spent by `cover` before the load that follows it. */
  private pendingFadeIn = 0;
  /** P4-071: the cover was put up by a story change of place: the next load keeps the screen up `STORY_MIN_VISIBLE_MS`. */
  private pendingStory = false;
  /** P7-175: `cover` put the black dip up (the destination is already loaded): the next load runs under it and lifts it. */
  private pendingDip = false;
  /** P7-175: a load runs under the dip now (until its black starts to lift). */
  private dipRun = false;
  /** P7-208: the dip holds the last drawn frame (no black); the run lets it dissolve over the new picture. */
  private dipHeld = false;
  private busy = false;
  /** Debug (verify shots): keeps a finished load's screen up until released; never counted as added time. */
  private debugHold: { release: () => void; wait: Promise<void> } | null = null;
  /** P4-070: watches every cover and load for a stage that never ends. */
  readonly watchdog = new LoadWatchdog();
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  /** P4-070: troubles reported so far (debug `ui('loadTrouble')`), newest last, at most 10. */
  readonly troubles: LoadTrouble[] = [];
  /** P4-070: errors already reported here, so the story flow that sees the same error again does not report it twice. */
  private readonly reported = new WeakSet<object>();
  /** P4-070 (debug): the next load stops at this stage until released (`ui('loadStall')`), or throws there (`fail`). */
  private debugStall: { stage: string; fail: string | null; release: () => void; wait: Promise<void>; hit: boolean } | null = null;
  /** P4-070: puts the running load's screen up now (a stage with no progress for `STUCK_CUT_IN_MS` shows the screen). */
  private cutIn: (() => void) | null = null;

  constructor(private readonly deps: DirectorDeps) {
    this.estimator = deps.estimator ?? new LoadEstimator();
  }

  private watch(req: { region: string; title: string }, stage: string): void {
    this.watchdog.begin(req, stage, performance.now());
    if (this.watchTimer === null) this.watchTimer = setInterval(() => this.tickWatch(), 500);
  }

  private unwatch(): void {
    this.watchdog.end();
    if (this.watchTimer !== null) clearInterval(this.watchTimer);
    this.watchTimer = null;
  }

  private tickWatch(): void {
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const t = this.watchdog.tick(performance.now(), { hidden, paused: this.debugHold !== null || this.deps.watchPaused?.() === true });
    // A load stuck in one stage (no progress step to cut the screen in) gets the screen after 2 s, not a frozen picture.
    if (this.cutIn && this.watchdog.stageMs >= STUCK_CUT_IN_MS) this.cutIn();
    if (t) this.report(t);
  }

  private report(t: LoadTrouble): void {
    this.troubles.push(t);
    if (this.troubles.length > 10) this.troubles.shift();
    this.deps.onTrouble?.(t);
  }

  /**
   * P4-070: reports an error a story flow caught (a load that threw, or a step outside a load), unless this director already
   * reported that error object. Returns the trouble reported (or null when it was reported before).
   */
  reportError(e: unknown, fallback: { region: string; title: string }): LoadTrouble | null {
    if (typeof e === 'object' && e !== null) {
      if (this.reported.has(e)) return null;
      this.reported.add(e);
    }
    const t = this.watchdog.error(e, fallback);
    this.unwatch();
    this.report(t);
    return t;
  }

  /** P4-070 (debug): the next load stops at `stage` until called again (`fail` set: it throws that message there at once). */
  setDebugStall(stage: string | null, fail: string | null = null): void {
    this.debugStall?.release();
    if (stage === null) {
      this.debugStall = null;
      return;
    }
    let release = (): void => undefined;
    const wait = new Promise<void>((r) => (release = r));
    this.debugStall = { stage, fail, release, wait, hit: false };
  }

  get visible(): boolean {
    return this.deps.view.visible;
  }

  /** P3-042: the screen fades in or is up (a load runs); its fade out over the started game does not count. */
  get covering(): boolean {
    return this.deps.view.covering;
  }

  /**
   * P7-175: the black dip of a story change to the loaded region is up (waiting for its load, or the load runs under it).
   * It stands between the player and the game like the loading screen (`covering`).
   */
  get dipping(): boolean {
    return this.pendingDip || this.dipRun;
  }

  /** P4-097: a load runs now (from `run` to its `work` finishing), screen shown or not (a held frame, a deferred screen). */
  get running(): boolean {
    return this.busy;
  }

  /** The FadeApi the region runtime uses for walks between regions (the plain fade plus `cover`). */
  get fadeApi(): FadeApi {
    return {
      to: (o, ms) => this.deps.fade.to(o, ms),
      ...(this.deps.freeze ? { freeze: this.deps.freeze } : {}),
      cover: {
        run: (info, work) => {
          const t = this.deps.travelInfo(info.region);
          return this.run({ kind: 'travel', region: info.region, title: t.title, chapter: t.chapter }, work);
        },
      },
    };
  }

  /** Whether a load of `region` would show the screen up front. */
  wouldShow(region: string): boolean {
    return this.deps.view.visible || this.estimator.showsUpfront(region);
  }

  /**
   * Puts the screen up before a story flow starts its load (over the title, the results or the chapter card), so the old
   * screen goes straight into the loading screen. Does nothing when the load will be quick (unless `force`: a chapter card
   * always hands over to it). `instant` skips the fade (under a chapter card that is about to leave). P4-071: `story` (a
   * story change of place: always shown) keeps the screen up at least `STORY_MIN_VISIBLE_MS` through the load after it.
   */
  async cover(req: Omit<LoadRequest, 'kind'>, o: { instant?: boolean; force?: boolean; story?: boolean } = {}): Promise<void> {
    if (this.deps.view.visible) {
      if (o.story) this.pendingStory = true;
      return;
    }
    const how = storyCover({ region: req.region, resident: this.deps.residentRegion?.() ?? null, ...(o.story ? { story: true } : {}), ...(o.force ? { force: true } : {}), predictedSlow: this.wouldShow(req.region) });
    if (how === 'none') return;
    if (how === 'dip') {
      // P7-175: the region is already loaded: a black dip covers its reload (no loading screen, no reading hold).
      if (this.pendingDip) return;
      this.pendingDip = true;
      // P7-208: the reload blocks the main thread for 0.3 to 0.5 s, so a black dip showed that long as plain black. The last
      // drawn frame is held instead (like a walk between regions); the black dip only when no frame can be held (or the
      // black must be there at once, under a card that is about to leave).
      this.dipHeld = !o.instant && (await this.deps.freeze?.hold()) === true;
      if (!this.dipHeld) await this.deps.fade.to(1, o.instant || this.deps.reducedMotion() ? 0 : DIP_IN_MS);
      return;
    }
    if (o.story) this.pendingStory = true;
    this.watch(req, 'cover');
    const t0 = performance.now();
    const fade = o.instant || this.deps.reducedMotion() ? 0 : FADE_IN_MS;
    this.deps.view.show({ title: req.title, chapter: req.chapter, tip: this.deps.tips.pick(req.chapter?.n ?? null) }, fade);
    await wait(fade);
    await painted();
    this.pendingFadeIn = o.instant ? 0 : performance.now() - t0;
  }

  /** Runs `work` (a region load that reports progress) behind the right cover. */
  async run<T>(req: LoadRequest, work: (progress: LoadProgress) => Promise<T>): Promise<T> {
    const { view } = this.deps;
    const reduced = this.deps.reducedMotion();
    const estimateMs = this.estimator.estimate(req.region);
    let fadeInMs = this.pendingFadeIn;
    this.pendingFadeIn = 0;
    const story = this.pendingStory;
    this.pendingStory = false;
    const dip = this.pendingDip && !view.visible;
    this.pendingDip = false;
    this.dipRun = dip;
    const dipHeld = dip && this.dipHeld;
    if (this.dipHeld && !dip) void this.deps.freeze?.release(0); // the screen came up first: no held frame to leave behind
    this.dipHeld = false;
    const quiet = req.quiet === true && !this.debugLoudReloads;
    // P5-040: a quiet reload is predicted from a measured warm load only (`showsUpfrontQuiet`).
    const predictedSlow = quiet ? this.estimator.showsUpfrontQuiet(req.region) : this.estimator.showsUpfrontFor(estimateMs);
    // P7-175: under a black dip the screen comes in only if the reload runs long (on the compositor, like a held frame's).
    const upfront = view.visible || (predictedSlow && !dip);
    // P7-175: a dip's reload is under the black like a quiet one: the screen only when it runs truly long.
    const cutInMs = quiet || dip ? QUIET_SHOW_AFTER_MS : SHOW_AFTER_MS;
    let shown = view.visible;
    let late = false;
    let plainFade = false;
    let held = false;
    let deferred = false;
    const info = (): { title: string; chapter: Chapter | null; tip: ReturnType<TipPicker['pick']> } => ({ title: req.title, chapter: req.chapter, tip: this.deps.tips.pick(req.chapter?.n ?? null) });
    this.busy = true;
    const startedAt = performance.now();
    this.watch(req, 'start');
    if (!shown && upfront) {
      const t0 = performance.now();
      const fade = reduced ? 0 : FADE_IN_MS;
      view.show(info(), fade);
      shown = true;
      await wait(fade);
      await painted();
      fadeInMs += performance.now() - t0;
    } else if (!shown && dip) {
      if (!reduced) {
        view.show(info(), FADE_IN_MS, QUIET_SHOW_AFTER_MS);
        deferred = true;
      }
    } else if (!shown && req.kind === 'travel') {
      // P2-182: a quick walk holds the last frame (no plain black); the black fade only when no frame can be held.
      held = (await this.deps.freeze?.hold()) === true;
      if (!held) {
        plainFade = true;
        await this.deps.fade.to(1, reduced ? 0 : 160);
      } else if (!reduced) {
        // P4-071: the screen is set to fade in after HELD_CUT_IN_MS; a load done before then never shows it.
        view.show(info(), FADE_IN_MS, HELD_CUT_IN_MS);
        deferred = true;
      }
    }
    let yieldMs = 0;
    const loadStart = performance.now();
    const stages: Record<string, number> = {};
    let curStage = 'start';
    let stageAt = loadStart;
    const markStage = (next: string): void => {
      const now = performance.now();
      stages[curStage] = Math.round((stages[curStage] ?? 0) + now - stageAt);
      curStage = next;
      stageAt = now;
    };
    this.cutIn = () => {
      this.cutIn = null;
      if (shown) return;
      view.show(info(), 0);
      shown = true;
      late = true;
    };
    const progress: LoadProgress = async (f, stage) => {
      markStage(stage);
      this.watchdog.stage(stage, performance.now());
      const stall = this.debugStall;
      if (stall && !stall.hit && stall.stage === stage) {
        // Debug (P4-070): this load stops here, as a hung import or build would.
        stall.hit = true;
        if (stall.fail !== null) throw new TypeError(stall.fail);
        await stall.wait;
      }
      if (!shown && performance.now() - loadStart - yieldMs >= cutInMs) {
        // Predicted quick but still running: the screen comes up now (a cut; the load is already late).
        view.show(info(), 0);
        shown = true;
        late = true;
      }
      if (!shown) {
        if (deferred) view.progress(f, stage); // the held frame's screen may be fading in on the compositor
        return;
      }
      view.progress(f, stage);
      const y0 = performance.now();
      await painted(60);
      yieldMs += performance.now() - y0;
    };
    let result: T;
    try {
      result = await work(progress);
    } catch (e) {
      if (deferred && !shown) void view.hide(0);
      if (held) void this.deps.freeze?.release(0);
      if (plainFade || (dip && !dipHeld)) void this.deps.fade.to(0, 0);
      if (dipHeld) void this.deps.freeze?.release(0);
      this.dipRun = false;
      // P4-070: never a dead screen: the game hears what failed and where (the stuck panel, or a reload of a stale page).
      this.busy = false;
      this.reportError(e, req);
      throw e;
    } finally {
      this.busy = false;
      this.cutIn = null;
    }
    this.unwatch();
    if (deferred && !shown) {
      // The held frame's screen came in on the compositor (the load ran long): it leaves like any shown screen.
      if (view.visible) {
        shown = true;
        late = true;
      } else void view.hide(0);
    }
    markStage('ready');
    const readyAt = performance.now();
    const loadMs = readyAt - loadStart - yieldMs;
    this.estimator.record(req.region, loadMs);
    let hold = 0;
    let leftAt: number | null = null;
    if (shown) {
      view.progress(1, 'ready');
      const visibleMs = view.shownAt === null ? 0 : readyAt - view.shownAt;
      hold = holdMs({ loadMs, visibleMs, tip: (view.describe()['tip'] as string | null) ?? null, spentMs: fadeInMs + yieldMs, quiet, ...(story ? { minVisibleMs: STORY_MIN_VISIBLE_MS } : {}) });
      if (hold > 0) await wait(hold);
      if (this.debugHold) await this.debugHold.wait;
      leftAt = performance.now();
      void view.hide(reduced ? 0 : FADE_OUT_MS);
    }
    if (plainFade) void this.deps.fade.to(0, reduced ? 0 : 240);
    if (dip && !dipHeld) void this.deps.fade.to(0, reduced ? 0 : DIP_OUT_MS);
    if (dipHeld) void this.deps.freeze?.release(reduced ? 0 : DIP_OUT_MS);
    this.dipRun = false;
    if (held) void this.deps.freeze?.release(reduced ? 0 : 240);
    const rec: LoadRecord = {
      kind: req.kind,
      region: req.region,
      estimateMs: estimateMs === null ? null : Math.round(estimateMs),
      upfront,
      predictedQuick: !predictedSlow,
      late,
      quiet,
      dip,
      shown,
      loadMs: Math.round(loadMs),
      fadeInMs: Math.round(fadeInMs),
      yieldMs: Math.round(yieldMs),
      holdMs: Math.round(hold),
      addedMs: Math.round(fadeInMs + yieldMs + hold),
      tipId: shown ? ((view.describe()['tipId'] as string | null) ?? null) : null,
      stages,
      startedAt: Math.round(startedAt),
      readyAt: Math.round(readyAt),
      leftAt: leftAt === null ? null : Math.round(leftAt),
    };
    this.last = rec;
    this.log.push(rec);
    if (this.log.length > 20) this.log.shift();
    return result;
  }

  /** Takes the screen down without a load (a story flow that put it up and then did not load, e.g. an error). */
  async dismiss(): Promise<void> {
    this.pendingFadeIn = 0;
    this.pendingStory = false;
    if (this.pendingDip) {
      this.pendingDip = false;
      const ms = this.deps.reducedMotion() ? 0 : DIP_OUT_MS;
      if (this.dipHeld) void this.deps.freeze?.release(ms);
      else void this.deps.fade.to(0, ms);
      this.dipHeld = false;
    }
    if (!this.busy) this.unwatch();
    if (!this.busy) await this.deps.view.hide(this.deps.reducedMotion() ? 0 : FADE_OUT_MS);
  }

  /**
   * Debug (negative control, P5-040): checkpoint reloads lose their `quiet` flag, so the screen comes up for them like
   * any load (`reloadloud=1`): m02_caught_flow must fail on it whatever the machine load.
   */
  debugLoudReloads = false;

  /** Debug: `on` keeps the next finished load's screen up (a still for a shot) until called with false. */
  setDebugHold(on: boolean): void {
    if (on && !this.debugHold) {
      let release = (): void => undefined;
      const waitP = new Promise<void>((r) => (release = r));
      this.debugHold = { release, wait: waitP };
    } else if (!on && this.debugHold) {
      this.debugHold.release();
      this.debugHold = null;
    }
  }

  describe(): Record<string, unknown> {
    return { ...this.deps.view.describe(), busy: this.busy, dip: this.dipping, debugHold: this.debugHold !== null, watch: this.watchdog.describe() };
  }
}
