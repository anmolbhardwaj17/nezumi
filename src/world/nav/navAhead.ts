import { navFromData, navTris, type HumanNav, type NavInfo, type NavInput } from './navmesh';
import type { NavWorkerJob } from './navWorker';

/**
 * P7-093: the human navmesh of a region built in the nav worker (`navWorker.ts`), for a connector trip's background build
 * (`RegionRuntime.prebuildNav`): only the input arrays and the import (a fraction of a ms) stay on the main thread.
 * Resolves the navmesh, null when recast made nothing walkable, or `undefined` when there is no worker (vitest) or it
 * failed: the caller then builds it on the page as before (`buildHumanNav`). One worker, kept for the page's life.
 */
let worker: Worker | null = null;
let broken = false;
let nextId = 1;
const waiting = new Map<number, (r: { data: Uint8Array | null; info?: NavInfo; error?: string }) => void>();

function navWorker(): Worker | null {
  if (worker || broken) return worker;
  if (typeof Worker === 'undefined') return null;
  try {
    worker = new Worker(new URL('./navWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    broken = true;
    return null;
  }
  worker.onmessage = (e: MessageEvent<{ id: number; data: Uint8Array | null; info?: NavInfo; error?: string }>): void => {
    const done = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    done?.(e.data);
  };
  worker.onerror = (ev): void => {
    ev.preventDefault();
    console.warn(`nav worker failed: ${ev.message}; navmeshes build on the main thread`);
    broken = true;
    worker?.terminate();
    worker = null;
    for (const done of waiting.values()) done({ data: null, error: 'worker failed' });
    waiting.clear();
  };
  return worker;
}

export function buildHumanNavAhead(input: NavInput): Promise<HumanNav | null | undefined> {
  const w = navWorker();
  if (!w) return Promise.resolve(undefined);
  const tris = navTris(input);
  const job: NavWorkerJob = { id: nextId++, positions: new Float32Array(tris.positions), indices: new Uint32Array(tris.indices), obstacles: input.obstacles.length, floorTriangles: input.floors.indices.length / 3 };
  return new Promise((resolve) => {
    waiting.set(job.id, (r) => {
      if (r.error) resolve(undefined);
      else if (!r.data || !r.info) resolve(null);
      else {
        const t0 = performance.now();
        const nav = navFromData(r.data, r.info);
        nav.info.importMs = Number((performance.now() - t0).toFixed(2));
        resolve(nav);
      }
    });
    w.postMessage(job, [job.positions.buffer, job.indices.buffer]);
  });
}
