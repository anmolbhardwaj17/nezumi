import { catShape } from './catShape';
import type { CatLook } from './catLook';

/**
 * P4-050: builds a cat's mesh arrays off the main thread (Shiro's SDF body is 0.3 to 0.6 s of meshing). Posted a look, it
 * answers with the `CatShape`, its typed arrays transferred (`catShapeAhead.ts` adopts it into the page's cache).
 */
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<CatLook>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

ctx.onmessage = (e): void => {
  const s = catShape(e.data);
  const buffers = [s.positions, s.normals, s.colors, s.tabby, s.breath, s.eyeLocal, s.surf, s.skinIndex, s.skinWeight, s.indices].map((a) => a.buffer);
  ctx.postMessage(s, buffers);
};
