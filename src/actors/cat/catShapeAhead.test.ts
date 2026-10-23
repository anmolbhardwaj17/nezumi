import { describe, expect, it } from 'vitest';
import { adoptCatShape, catShape, hasCatShape } from './catShape';
import { catShapeAhead } from './catShapeAhead';

/** P4-050: the cat shape cache the worker fills (`catShapeAhead`): adopt never replaces, no worker means a false. */
describe('cat shape ahead (P4-050)', () => {
  it('resolves false without workers and leaves the shape to the spawn', async () => {
    expect(hasCatShape('kit_shiro')).toBe(false);
    expect(await catShapeAhead('kit_shiro')).toBe(false);
    expect(hasCatShape('kit_shiro')).toBe(false);
  });

  it('adopts a shape built elsewhere once, never over one built here', async () => {
    const built = catShape('shiro');
    expect(hasCatShape('shiro')).toBe(true);
    adoptCatShape({ ...built, triangles: -1 });
    expect(catShape('shiro')).toBe(built);
    expect(await catShapeAhead('shiro')).toBe(true);
  });
});
