import { describe, expect, it } from 'vitest';
import { clearRatShapeCache, hasRatShape, adoptRatShape, ratShapeKey, type RatShape, type ShapeArrays } from './ratShape';
import { ratShapeJob } from './ratShapeJob';
import { RatModel } from './ratModel';
import { rivalParams } from '../dobu/rival';
import { ratShapeAhead } from './ratShapeAhead';

const same = (a: ShapeArrays, b: ShapeArrays): boolean =>
  (['position', 'normal', 'color', 'skinIndex', 'skinWeight', 'tail', 'index'] as const).every((k) => a[k].length === b[k].length && a[k].every((v, i) => v === b[k][i]));

/**
 * P4-050: a rival's body meshed in the rat shape worker must be the very shape `RatModel` builds for the spawned rat (same
 * cache key, same arrays), or the spawn would mesh it again (or draw a different rat).
 */
describe('rat shape job (P4-050)', () => {
  it('builds the shape RatModel builds, under the key the model looks up', () => {
    const p = rivalParams('grunt');
    clearRatShapeCache();
    const off: RatShape = ratShapeJob(p).shape;
    clearRatShapeCache();
    const model = new RatModel(p);
    expect(hasRatShape(p)).toBe(true);
    const own = ratShapeJob(p);
    expect(own.key).toBe(ratShapeKey(model.params));
    expect(same(off.fur, own.shape.fur)).toBe(true);
    expect(same(off.eyes, own.shape.eyes)).toBe(true);
    expect(off.landmarks).toEqual(own.shape.landmarks);
    model.dispose();
  });

  it('adopting never replaces a shape the page built; without workers the ahead build resolves false', async () => {
    const p = rivalParams('thief');
    clearRatShapeCache();
    const first = ratShapeJob(p).shape;
    adoptRatShape(ratShapeKey(p), { ...first, landmarks: { ...first.landmarks, tailExit: -1 } });
    expect(ratShapeJob(p).shape).toBe(first);
    clearRatShapeCache();
    expect(await ratShapeAhead(p)).toBe(false);
    expect(hasRatShape(p)).toBe(false);
  });
});
