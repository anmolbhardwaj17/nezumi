/**
 * Freeze frame for quick region swaps (P2-182). Instead of a dip to plain black, the last drawn game frame is copied into a
 * 2D canvas over the game canvas and held while the next region swaps in under it; once the new region has drawn its first
 * frame, the held picture dissolves into it. The player never sees a black frame on a walk through a pipe.
 *
 * The copy must happen in the same task as the render (the WebGL canvas has no preserved drawing buffer), so `hold()` waits
 * for the next rendered frame (`RenderSystem.afterNextRender`). If no frame is drawn in time (a hidden tab), `hold()` resolves
 * false and the caller falls back to the black fade.
 */

/** The DOM side (a canvas over the game canvas); a fake in unit tests. */
export interface FreezeSurface {
  /** Copies `source` (the game canvas, right after a render) and shows it fully opaque. */
  capture(source: HTMLCanvasElement): void;
  /** Animates the held picture's opacity; resolves when done (on the overlay's own animation clock). */
  fadeTo(opacity: number, ms: number): Promise<void>;
  /** Hides the picture and frees its pixels. */
  clear(): void;
  /** The opacity the player sees now (debug). */
  opacity(): number;
}

export interface FreezeDeps {
  surface: FreezeSurface;
  /** Calls `cb` right after the next frame is rendered (same task), with the game canvas. Returns a cancel function. */
  afterNextRender(cb: (canvas: HTMLCanvasElement) => void): () => void;
  /** A wall clock timer (safety: a page that renders no frame). Returns a cancel function. */
  timer(ms: number, cb: () => void): () => void;
}

export interface FreezeApi {
  /** Holds the next drawn frame on screen. True once it shows; false when no frame came (fall back to the black fade). */
  hold(): Promise<boolean>;
  /** After the next drawn frame (the new region's first), dissolves the held picture over `ms`. Resolves when it is gone. */
  release(ms: number): Promise<void>;
  /** A picture is on screen (held or dissolving). */
  readonly active: boolean;
}

export type FreezeState = 'idle' | 'capturing' | 'held' | 'releasing';

/** How long `hold()` waits for a rendered frame before giving up (wall ms). */
export const HOLD_WAIT_MS = 250;
/** How long `release()` waits for the new region's first frame before dissolving anyway (wall ms). */
export const RELEASE_WAIT_MS = 600;

/** One hold and release, newest last (debug.ui('state').freeze). */
export interface FreezeRun {
  heldAt: number | null;
  firstFrameAt: number | null;
  releasedAt: number | null;
  ms: number;
  /** Wall ms the copy of the drawn frame took (P2-184: logged to rule it in or out of a long swap frame; 0.1 to 0.3 ms). */
  captureMs: number | null;
  result: 'running' | 'released' | 'no frame' | 'replaced';
}

export class FreezeFrame implements FreezeApi {
  private state: FreezeState = 'idle';
  /** Bumped by every hold and release: a stale callback sees a different number and does nothing. */
  private gen = 0;
  readonly runs: FreezeRun[] = [];

  constructor(
    private readonly deps: FreezeDeps,
    private readonly now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  ) {}

  get active(): boolean {
    return this.state === 'held' || this.state === 'releasing';
  }

  get phase(): FreezeState {
    return this.state;
  }

  hold(): Promise<boolean> {
    if (this.state === 'held') return Promise.resolve(true);
    const prev = this.runs.at(-1);
    if (prev && prev.result === 'running') prev.result = 'replaced';
    const gen = ++this.gen;
    this.state = 'capturing';
    const run: FreezeRun = { heldAt: null, firstFrameAt: null, releasedAt: null, ms: 0, captureMs: null, result: 'running' };
    this.runs.push(run);
    if (this.runs.length > 8) this.runs.shift();
    return new Promise<boolean>((resolve) => {
      let settled = false;
      let cancelTimer = (): void => undefined;
      let cancelHook = (): void => undefined;
      const onFrame = (canvas: HTMLCanvasElement): void => {
        if (settled) return;
        settled = true;
        cancelTimer();
        if (gen !== this.gen) return resolve(false);
        const c0 = this.now();
        this.deps.surface.capture(canvas);
        this.state = 'held';
        run.heldAt = this.now();
        run.captureMs = Math.round((run.heldAt - c0) * 10) / 10;
        resolve(true);
      };
      const onTimeout = (): void => {
        if (settled) return;
        settled = true;
        cancelHook();
        if (gen === this.gen) {
          this.state = 'idle';
          run.result = 'no frame';
        }
        resolve(false);
      };
      cancelHook = this.deps.afterNextRender(onFrame);
      if (!settled) cancelTimer = this.deps.timer(HOLD_WAIT_MS, onTimeout);
    });
  }

  release(ms: number): Promise<void> {
    if (this.state !== 'held') return Promise.resolve();
    const gen = ++this.gen;
    this.state = 'releasing';
    const run = this.runs.at(-1);
    if (run) run.ms = ms;
    return new Promise<void>((resolve) => {
      let started = false;
      let cancelHook = (): void => undefined;
      let cancelTimer = (): void => undefined;
      const dissolve = (): void => {
        if (started) return;
        started = true;
        cancelHook();
        cancelTimer();
        if (gen !== this.gen) return resolve();
        if (run) run.firstFrameAt = this.now();
        void this.deps.surface.fadeTo(0, ms).then(() => {
          if (gen === this.gen) {
            this.deps.surface.clear();
            this.state = 'idle';
            if (run) {
              run.releasedAt = this.now();
              run.result = 'released';
            }
          }
          resolve();
        });
      };
      cancelTimer = this.deps.timer(RELEASE_WAIT_MS, dissolve);
      if (!started) cancelHook = this.deps.afterNextRender(dissolve);
    });
  }

  describe(): { state: FreezeState; opacity: number; runs: FreezeRun[] } {
    return { state: this.state, opacity: this.deps.surface.opacity(), runs: this.runs.map((r) => ({ ...r })) };
  }
}

/** Extra wall ms past the duration before a dissolve whose transition never reported its end resolves anyway. */
const SAFETY_MS = 1000;

/** The DOM surface: a canvas fixed over the game canvas (under the HUD and the menus, which stay live). */
export function createFreezeSurface(parent: HTMLElement): FreezeSurface {
  const el = document.createElement('canvas');
  el.id = 'freeze-frame';
  Object.assign(el.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', display: 'none', opacity: '0', pointerEvents: 'none' });
  el.width = 0;
  el.height = 0;
  parent.appendChild(el);
  const ctx = el.getContext('2d', { alpha: false });
  return {
    capture(source) {
      el.style.transition = 'none';
      if (el.width !== source.width || el.height !== source.height) {
        el.width = source.width;
        el.height = source.height;
      }
      ctx?.drawImage(source, 0, 0);
      el.style.display = 'block';
      el.style.opacity = '1';
    },
    fadeTo(opacity, ms) {
      if (ms <= 0) {
        el.style.transition = 'none';
        el.style.opacity = String(opacity);
        return Promise.resolve();
      }
      el.style.transition = `opacity ${ms}ms ease-in-out`;
      el.style.opacity = String(opacity);
      const anim = el
        .getAnimations()
        .filter((a): a is CSSTransition => typeof CSSTransition !== 'undefined' && a instanceof CSSTransition && a.transitionProperty === 'opacity')
        .at(-1);
      return new Promise<void>((resolve) => {
        let done = false;
        const end = (): void => {
          if (done) return;
          done = true;
          resolve();
        };
        if (anim) anim.finished.then(end, end);
        else setTimeout(end, ms);
        setTimeout(end, document.hidden ? ms : ms + SAFETY_MS);
      });
    },
    clear() {
      el.style.transition = 'none';
      el.style.opacity = '0';
      el.style.display = 'none';
      el.width = 0;
      el.height = 0;
    },
    opacity: () => (el.style.display === 'none' ? 0 : Number(getComputedStyle(el).opacity)),
  };
}

/** The freeze frame over the game canvas, fed by the render loop. */
export function createFreezeFrame(parent: HTMLElement, afterNextRender: FreezeDeps['afterNextRender']): FreezeFrame {
  return new FreezeFrame({
    surface: createFreezeSurface(parent),
    afterNextRender,
    timer: (ms, cb) => {
      const id = setTimeout(cb, ms);
      return () => clearTimeout(id);
    },
  });
}
