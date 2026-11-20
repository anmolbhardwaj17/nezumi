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
