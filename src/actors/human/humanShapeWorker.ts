import { buildHumanArrays } from './outfits';
import { humanShapeVariant, type HumanShapeOpts, type HumanVariantId } from './params';
import type { FinishedHuman } from './parts';

/**
 * P7-313: builds a human's mesh arrays off the main thread (the night cook is 25 to 50 ms of lofting and welding, which
 * ran as one task in a connector trip's background work and blocked the main thread 106 to 179 ms on a loaded machine).
 * Posted `{id, opts}`, it answers `{key, arrays}` with the typed arrays transferred (`humanShapeAhead.ts` adopts them).
 */
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ id: HumanVariantId; opts: HumanShapeOpts }>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

ctx.onmessage = (e): void => {
  const { variant, key } = humanShapeVariant(e.data.id, e.data.opts);
  const a: FinishedHuman = buildHumanArrays(variant, key);
  const buffers = [a.position, a.normal, a.color, a.detail, a.rest, a.skinIndex, a.skinWeight, a.index].map((x) => x.buffer);
  ctx.postMessage({ key, arrays: a }, buffers as Transferable[]);
};
