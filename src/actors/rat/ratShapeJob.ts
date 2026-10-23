import { buildRatSkeleton } from './skeleton';
import { ratShapeFor, ratShapeKey, type RatShape } from './ratShape';
import type { RatParams } from './params';

/**
 * P4-050: a look's shape built the way `RatModel` builds it (its skeleton from the params, the bone order of the skeleton),
 * with its cache key. The rat shape worker runs this; `ratShapeJob.test.ts` holds it to the model's own build.
 */
export function ratShapeJob(p: RatParams): { key: string; shape: RatShape } {
  const skel = buildRatSkeleton(p);
  const order: string[] = skel.bones.map((b) => b.name);
  const shape = ratShapeFor(p, {
    skel,
    index: (n) => {
      const i = order.indexOf(n);
      if (i < 0) throw new Error(`rat skeleton has no bone ${n}`);
      return i;
    },
  });
  return { key: ratShapeKey(p), shape };
}
