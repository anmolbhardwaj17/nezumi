import { adoptHumanArrays, hasHumanArrays } from './outfits';
import { humanShapeVariant, type HumanShapeOpts, type HumanVariantId } from './params';
import type { FinishedHuman } from './parts';

const pending = new Map<string, Promise<boolean>>();

/**
 * P7-313: builds a human's mesh arrays in a worker (`humanShapeWorker.ts`) and puts them in the page's cache, so the
 * `HumanModel` built later (a mission's arrival guard in a connector trip's background work) only wraps them in buffers.
 * Resolves true once cached; false without workers (vitest) or when the worker fails: the model then builds them on the
 * main thread as before. One job per shape at a time.
 */
export function humanShapeAhead(id: HumanVariantId, opts: HumanShapeOpts = {}): Promise<boolean> {
  const { key } = humanShapeVariant(id, opts);
  if (hasHumanArrays(key)) return Promise.resolve(true);
  const running = pending.get(key);
  if (running) return running;
  if (typeof Worker === 'undefined') return Promise.resolve(false);
  const job = new Promise<boolean>((resolve) => {
    let w: Worker;
    try {
      w = new Worker(new URL('./humanShapeWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(false);
      return;
    }
    w.onmessage = (e: MessageEvent<{ key: string; arrays: FinishedHuman }>): void => {
      w.terminate();
      if (e.data && e.data.key === key) adoptHumanArrays(key, e.data.arrays);
      resolve(hasHumanArrays(key));
    };
    w.onerror = (ev): void => {
      ev.preventDefault();
      w.terminate();
      console.warn(`human shape worker (${key}) failed: ${ev.message}; the human builds on the main thread`);
      resolve(false);
    };
    w.postMessage({ id, opts });
  });
  pending.set(key, job);
  void job.then(() => pending.delete(key));
  return job;
}
