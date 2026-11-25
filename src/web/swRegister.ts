/**
 * P7-197: registers the ship build's service worker (src/web/swSource.ts). Only a ship build (`npm run build:ship`) has
 * `sw.js`; the verify and dev builds never register one. `?nosw` skips it (and drops a registered one) for a clean measure.
 * Never throws and never logs an error: no worker just means the browser's own cache.
 */
export function registerServiceWorker(enabled: boolean, base: string, search: string): void {
  if (!enabled || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !globalThis.isSecureContext) return;
  const sw = navigator.serviceWorker;
  if (new URLSearchParams(search).has('nosw')) {
    void sw
      .getRegistrations()
      .then((rs) => Promise.all(rs.map((r) => r.unregister())))
      .catch(() => undefined);
    return;
  }
  const root = base.endsWith('/') ? base : `${base}/`;
  // Hand the worker every file loaded before it took control (the boot chunks, the manifest), so it keeps them too.
  const handOver = (): void => {
    const urls = performance.getEntriesByType('resource').map((e) => e.name);
    sw.controller?.postMessage({ type: 'nezumi-cache', urls });
    void sw.ready.then((r) => r.active?.postMessage({ type: 'nezumi-cache', urls })).catch(() => undefined);
  };
  try {
    performance.setResourceTimingBufferSize(4000);
  } catch {
    /* older browsers: the default buffer */
  }
  sw.addEventListener('controllerchange', handOver);
  void sw
    .register(`${root}sw.js`, { scope: root, updateViaCache: 'none' })
    .then(() => sw.ready)
    .then(handOver)
    .catch(() => undefined);
}

/** P7-372: wall ms the title shows before the opening prefetch starts (its fade in and first frames are left alone). */
export const OPENING_PREFETCH_DELAY_MS = 2500;
/** Connection types too slow to spend on files the player may never ask for. */
const SLOW_LINKS = new Set(['slow-2g', '2g', '3g']);

/** The browser's Network Information (Chromium only); absent elsewhere. */
export interface LinkInfo {
  saveData?: boolean;
  effectiveType?: string;
}

/** Pure: whether the title may prefetch the opening (not with `?prefetch=0` or `?nosw`, data saver or a slow link). */
export function openingPrefetchAllowed(search: string, link: LinkInfo | undefined): boolean {
  const q = new URLSearchParams(search);
  if (q.get('prefetch') === '0' || q.has('nosw')) return false;
  if (link?.saveData === true) return false;
  return !(link?.effectiveType && SLOW_LINKS.has(link.effectiveType));
}

export interface OpeningPrefetch {
  /** The title is up on a fresh save: after the delay and an idle moment, the worker fetches the opening's files. */
  start(): void;
  /** New Game, Continue or any way off the title: the worker starts no more files (one under way finishes). */
  stop(): void;
}

/**
 * P7-372: the title's opening prefetch. The worker does every fetch on its own thread at low priority (src/web/swSource.ts),
 * so the title's page only posts two messages. A build without a worker (verify, dev) does nothing.
 */
export function createOpeningPrefetch(enabled: boolean, search: string): OpeningPrefetch {
  const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator && globalThis.isSecureContext ? navigator.serviceWorker : null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let idle: number | null = null;
  let posted = false;
  const post = (on: boolean): void => {
    if (!sw) return;
    void sw.ready.then((r) => r.active?.postMessage({ type: 'nezumi-prefetch', on })).catch(() => undefined);
  };
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (idle !== null && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
    idle = null;
  };
  return {
    start() {
      if (!enabled || !sw || timer !== null || idle !== null) return;
      const link = (navigator as Navigator & { connection?: LinkInfo }).connection;
      if (!openingPrefetchAllowed(search, link)) return;
      timer = setTimeout(() => {
        timer = null;
        const go = (): void => {
          idle = null;
          posted = true;
          post(true);
        };
        if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(go, { timeout: 3000 });
        else go();
      }, OPENING_PREFETCH_DELAY_MS);
    },
    stop() {
      clear();
      if (posted) post(false);
      posted = false;
    },
  };
}
