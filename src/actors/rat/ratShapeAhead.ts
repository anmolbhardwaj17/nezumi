import { adoptRatShape, hasRatShape, ratShapeKey, type RatShape } from './ratShape';
import type { RatParams } from './params';

const pending = new Map<string, Promise<boolean>>();

/**
 * P4-050: builds a rat look's body in a worker (`ratShapeWorker.ts`) and puts it in the page's shape cache, so a rat spawned
 * later (a Dobu-kai ambush) builds its model without the meshing on the main thread. Resolves true once cached; false
 * without workers (vitest) or when the worker fails: the spawn then builds it as before. One job per look at a time.
 */
export function ratShapeAhead(p: RatParams): Promise<boolean> {
  if (hasRatShape(p)) return Promise.resolve(true);
  const key = ratShapeKey(p);
  const running = pending.get(key);
  if (running) return running;
  if (typeof Worker === 'undefined') return Promise.resolve(false);
  const job = new Promise<boolean>((resolve) => {
    let w: Worker;
    try {
      w = new Worker(new URL('./ratShapeWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(false);
      return;
    }
    w.onmessage = (e: MessageEvent<{ key: string; shape: RatShape }>): void => {
      w.terminate();
      if (e.data && e.data.key === key) adoptRatShape(key, e.data.shape);
      resolve(hasRatShape(p));
    };
    w.onerror = (ev): void => {
      ev.preventDefault();
      w.terminate();
      console.warn(`rat shape worker (${p.id}) failed: ${ev.message}; the rat builds on the main thread`);
      resolve(false);
    };
    w.postMessage(p);
  });
  pending.set(key, job);
  void job.then(() => pending.delete(key));
  return job;
}
