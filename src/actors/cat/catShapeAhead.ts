import { adoptCatShape, hasCatShape, type CatShape } from './catShape';
import type { CatLook } from './catLook';

const pending = new Map<CatLook, Promise<boolean>>();

/**
 * P4-050: builds `look`'s mesh arrays in a worker (`catShapeWorker.ts`) and puts them in the page's cache, so a cat spawned
 * later builds its model without the 0.3 to 0.6 s of meshing on the main thread (M23: the white cat's appearance froze a
 * frame for half a second). Resolves true once the shape is cached; false without workers (vitest, a failed worker): the
 * spawn then builds it as before. One job per look at a time.
 */
export function catShapeAhead(look: CatLook): Promise<boolean> {
  if (hasCatShape(look)) return Promise.resolve(true);
  const running = pending.get(look);
  if (running) return running;
  if (typeof Worker === 'undefined') return Promise.resolve(false);
  const job = new Promise<boolean>((resolve) => {
    let w: Worker;
    try {
      w = new Worker(new URL('./catShapeWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(false);
      return;
    }
    w.onmessage = (e: MessageEvent<CatShape>): void => {
      w.terminate();
      if (e.data && e.data.look === look) adoptCatShape(e.data);
      resolve(hasCatShape(look));
    };
    w.onerror = (ev): void => {
      ev.preventDefault();
      w.terminate();
      console.warn(`cat shape worker (${look}) failed: ${ev.message}; the cat builds on the main thread`);
      resolve(false);
    };
    w.postMessage(look);
  });
  pending.set(look, job);
  void job.then(() => pending.delete(look));
  return job;
}
