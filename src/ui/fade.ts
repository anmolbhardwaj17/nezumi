import type { FadeApi } from '../world/regionRuntime';

/**
 * One call of `to()`, timed on the overlay's own animation clock (P2-139). The opacity is a CSS transition, which the
 * compositor plays on the document timeline whatever the main thread is doing, so `clockMs` (the transition's duration on
 * that clock) is the fade the player sees; it does not grow when a loaded page drops frames. `startTime` and `endTime` are
 * document timeline ms (the same origin as performance.now()): when the transition really started and when its own clock
 * says it ended.
 */
export interface FadeRun {
  /** Target opacity and the requested duration. */
  target: number;
  ms: number;
  /** performance.now() of the call and of the promise resolving. */
  requestedAt: number;
  settledAt: number | null;
  /** The transition's duration on its own clock (0 when nothing animated). */
  clockMs: number;
  startTime: number | null;
  endTime: number | null;
  /**
   * running: still animating; finished: reached the target on its own clock; cut: another call replaced it first; instant:
   * no transition (0 ms, or already at the target); timeout: the page could not animate and the safety timer ended it.
   */
  state: 'running' | 'finished' | 'cut' | 'instant' | 'timeout';
}

export interface BlackFade extends FadeApi {
  /** The last `to()` call, or null. */
  lastRun(): FadeRun | null;
  /** The last few calls, oldest first (debug.ui('state').fadeRuns). */
  runs(): readonly FadeRun[];
}

/** Extra wall ms past the duration before the safety timer resolves a fade whose transition never reported its end. */
const SAFETY_MS = 1000;

/**
 * Full screen black overlay for region transitions (walking through a pipe, a door gap, a drain) and the caught flow. It
 * never blocks pointer events. `to()` resolves when the overlay's transition ends on its own clock, so the work after a
 * fade to black always runs under the black. If the page cannot animate (hidden tab) the promise still resolves after `ms`.
 */
export function createFade(root: HTMLElement): BlackFade {
  const el = document.createElement('div');
  el.id = 'fade-overlay';
  Object.assign(el.style, { position: 'fixed', inset: '0', background: '#05070b', opacity: '0', pointerEvents: 'none', zIndex: '40' });
  root.appendChild(el);
  const log: FadeRun[] = [];
  return {
    to(opacity, ms) {
      el.style.transition = `opacity ${ms}ms ease-in-out`;
      el.style.opacity = String(opacity);
      const run: FadeRun = { target: opacity, ms, requestedAt: performance.now(), settledAt: null, clockMs: 0, startTime: null, endTime: null, state: 'running' };
      log.push(run);
      if (log.length > 12) log.shift();
      // getAnimations() flushes the style change, so the transition it starts (if any) is in the list now.
      const anim = el
        .getAnimations()
        .filter((a): a is CSSTransition => typeof CSSTransition !== 'undefined' && a instanceof CSSTransition && a.transitionProperty === 'opacity')
        .at(-1);
      return new Promise<void>((resolve) => {
        const settle = (state: FadeRun['state']): void => {
          if (run.settledAt !== null) return;
          if (run.state === 'running') run.state = state;
          run.settledAt = performance.now();
          resolve();
        };
        if (!anim) {
          run.state = 'instant';
          setTimeout(() => settle('instant'), ms);
          return;
        }
        const duration = anim.effect?.getComputedTiming().duration;
        run.clockMs = typeof duration === 'number' ? duration / Math.abs(anim.playbackRate || 1) : ms;
        const stamp = (): void => {
          if (typeof anim.startTime === 'number') {
            run.startTime = anim.startTime;
            run.endTime = anim.startTime + run.clockMs;
          }
        };
        void anim.ready.then(stamp, () => undefined);
        anim.finished.then(
          () => {
            stamp();
            settle('finished');
          },
          () => settle('cut'),
        );
        setTimeout(() => settle('timeout'), document.hidden ? ms : ms + SAFETY_MS);
      });
    },
    lastRun: () => log.at(-1) ?? null,
    runs: () => log,
  };
}
