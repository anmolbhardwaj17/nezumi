import { navBuildJob } from './navmesh';
import { initNav } from './recast';

/**
 * P7-093: builds a human navmesh off the main thread (recast's voxel build, 3 to 13 ms in the kitchen alone, 50 ms and
 * more on a loaded machine). Posted `{id, positions, indices, obstacles, floorTriangles}`, it answers `{id, data, info}`
 * (the detour mesh as bytes, transferred) or `{id, data: null}`; `navAhead.ts` imports it on the page (`navFromData`).
 */
export interface NavWorkerJob {
  id: number;
  positions: Float32Array;
  indices: Uint32Array;
  obstacles: number;
  floorTriangles: number;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<NavWorkerJob>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

ctx.onmessage = (e): void => {
  const j = e.data;
  void initNav()
    .then(() => {
      const r = navBuildJob(j.positions, j.indices, j.obstacles, j.floorTriangles);
      if (!r) ctx.postMessage({ id: j.id, data: null });
      else ctx.postMessage({ id: j.id, data: r.data, info: r.info }, [r.data.buffer as ArrayBuffer]);
    })
    .catch((err: unknown) => ctx.postMessage({ id: j.id, data: null, error: String(err) }));
};
