import { describe, expect, it } from 'vitest';
import { adoptHumanArrays, buildHumanArrays, hasHumanArrays } from './outfits';
import { bareHanded, humanShapeVariant, humanVariant, withCarry } from './params';
import { humanShapeAhead } from './humanShapeAhead';
import { HumanModel } from './humanModel';

describe('human shape ahead (P7-313)', () => {
  it('keys and variants match what HumanModel builds', () => {
    expect(humanShapeVariant('night_cook').key).toBe('night_cook');
    expect(humanShapeVariant('night_cook', { bareHands: true }).key).toBe('night_cook:bare');
    expect(humanShapeVariant('dogcatcher', { carry: 'basket' }).key).toBe('dogcatcher:basket');
    expect(humanShapeVariant('night_cook', { bareHands: true }).variant).toEqual(bareHanded(humanVariant('night_cook')));
    expect(humanShapeVariant('dogcatcher', { carry: 'basket' }).variant).toEqual(withCarry(humanVariant('dogcatcher'), 'basket'));
  });

  it('a model takes adopted arrays (as a worker sends them) instead of building its own', () => {
    const { variant, key } = humanShapeVariant('night_cook');
    const fresh = structuredClone(buildHumanArrays(variant, `${key}#copy`));
    expect(hasHumanArrays(key)).toBe(false);
    adoptHumanArrays(key, fresh);
    expect(buildHumanArrays(variant, key)).toBe(fresh);
    const m = new HumanModel('night_cook', { procedural: true });
    expect(m.mesh.geometry.getAttribute('position').count).toBeGreaterThan(0);
    expect(m.mesh.geometry.getAttribute('position').count).toBe(fresh.position.length / 3 - (fresh.groups.find((g) => g.group === 'fx')?.vCount ?? 0));
    m.dispose();
  });

  it('without workers it resolves false (the model builds on the main thread)', async () => {
    expect(await humanShapeAhead('maintenance_worker')).toBe(typeof Worker !== 'undefined');
  });
});
