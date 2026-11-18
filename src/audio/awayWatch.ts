/**
 * P7-352: feeds the browser's page events into `AudioBus.setAway`. Away: the tab hidden, `pagehide` (also a bfcache
 * freeze), and a window blur on a touch device (the phone's app switcher can blur without hiding). Back: visible again,
 * `pageshow`, a window focus. The first tap or key after coming back asks the context to resume again (iOS wants a gesture).
 */
import type { AwaySource } from './awayState';

export interface AwayTarget {
  setAway(on: boolean, source: AwaySource): void;
  /** Ask a context that is not running to resume (called on a gesture while the sound is waiting to come back). */
  nudge(): void;
}

export interface AwayHooks {
  /** Away just began (the first signal). */
  onAway?: () => void;
}

function coarsePointer(): boolean {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/** Installs the listeners; returns the remover. */
export function watchAway(target: AwayTarget & { readonly isAway: boolean }, hooks: AwayHooks = {}): () => void {
  const away = (src: AwaySource): void => {
    const was = target.isAway;
    target.setAway(true, src);
    if (!was) hooks.onAway?.();
  };
  const back = (...srcs: AwaySource[]): void => {
    for (const s of srcs) target.setAway(false, s);
  };
  const visibility = (): void => {
    if (document.visibilityState === 'hidden') away('hidden');
    else back('hidden', 'blur');
  };
  const pagehide = (): void => away('pagehide');
  const pageshow = (): void => back('pagehide', ...(document.visibilityState === 'hidden' ? [] : (['hidden', 'blur'] as AwaySource[])));
  const blur = (): void => {
    if (coarsePointer() && document.visibilityState !== 'hidden') away('blur');
  };
  const focus = (): void => back('blur', ...(document.visibilityState === 'hidden' ? [] : (['hidden'] as AwaySource[])));
  // A tap or key is proof the page has focus and is shown: a blur with no focus event after it (some mobile browsers) ends here.
  const tap = (): void => {
    if (document.visibilityState !== 'hidden') back('blur');
    target.nudge();
  };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', pagehide);
  window.addEventListener('pageshow', pageshow);
  window.addEventListener('blur', blur);
  window.addEventListener('focus', focus);
  window.addEventListener('pointerdown', tap, true);
  window.addEventListener('keydown', tap, true);
  return () => {
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', pagehide);
    window.removeEventListener('pageshow', pageshow);
    window.removeEventListener('blur', blur);
    window.removeEventListener('focus', focus);
    window.removeEventListener('pointerdown', tap, true);
    window.removeEventListener('keydown', tap, true);
  };
}
