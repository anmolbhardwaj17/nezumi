import { ratShapeJob } from './ratShapeJob';
import type { ShapeArrays } from './ratShape';
import type { RatParams } from './params';

/**
 * P4-050: builds a rat look's body (the SDF meshing, skinning and relax, 0.1 to 0.5 s) off the main thread. Posted resolved
 * params, it answers `{key, shape}` with the typed arrays transferred (`ratShapeAhead.ts` adopts it into the page's cache).
 */
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<RatParams>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

const buffersOf = (a: ShapeArrays): ArrayBufferLike[] => [a.position, a.normal, a.color, a.skinIndex, a.skinWeight, a.tail, a.index].map((x) => x.buffer);

ctx.onmessage = (e): void => {
  const job = ratShapeJob(e.data);
  ctx.postMessage(job, [...buffersOf(job.shape.fur), ...buffersOf(job.shape.eyes)] as Transferable[]);
};
