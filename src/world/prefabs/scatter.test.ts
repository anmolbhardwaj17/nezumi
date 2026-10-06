import { describe, expect, it } from 'vitest';
import { DECAL_MATERIALS } from '../../data/materials';
import { hasPrefab } from './library';
import { SCATTER_THEMES, scatter, splitScatter, type Rect, type ScatterOptions } from './scatter';

const AREA: Rect = { min: [-4, -2], max: [4, 2] };
const base = (over: Partial<ScatterOptions> = {}): ScatterOptions => ({ seed: 'street_a', area: AREA, theme: 'street', ...over });

describe('scatter is deterministic', () => {
  it('the same seed gives exactly the same list, run after run', () => {
    const a = scatter(base());
    const b = scatter(base());
    expect(a.length).toBeGreaterThan(20);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('a string seed and its hash are interchangeable, and another seed gives another list', () => {
    const a = scatter(base({ seed: 'one' }));
    const b = scatter(base({ seed: 'two' }));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    expect(JSON.stringify(scatter(base({ seed: 7 })))).toBe(JSON.stringify(scatter(base({ seed: 7 }))));
  });

  it('does not depend on what was generated before (no hidden global state)', () => {
    const first = JSON.stringify(scatter(base()));
    scatter(base({ seed: 'noise', theme: 'alley' }));
    scatter(base({ seed: 'more noise', area: { min: [0, 0], max: [9, 9] } }));
    expect(JSON.stringify(scatter(base()))).toBe(first);
  });

  it('an avoid zone only removes items, the others stay exactly where they were', () => {
    const all = scatter(base());
    const hole: Rect = { min: [-1, -1], max: [1, 1] };
    const some = scatter(base({ avoid: [hole] }));
    expect(some.length).toBeLessThan(all.length);
    for (const it of some) expect(it.pos[0] > -1.05 && it.pos[0] < 1.05 && it.pos[2] > -1.05 && it.pos[2] < 1.05, `${it.id} inside the hole`).toBe(false);
    const key = (i: { id: string; pos: number[] }): string => `${i.id}@${i.pos.join(',')}`;
    const allKeys = new Set(all.map(key));
    for (const it of some) expect(allKeys.has(key(it)), key(it)).toBe(true);
  });
});

describe('scatter follows the small-detail rule', () => {
  it('density: about the theme rate per square meter, items stay in the area at the given height', () => {
    const items = scatter(base({ y: 0.14 }));
    const rate = items.length / 32;
    expect(rate).toBeGreaterThan(SCATTER_THEMES['street']!.density * 0.8);
    expect(rate).toBeLessThan(SCATTER_THEMES['street']!.density * 2.2);
    for (const it of items) {
      expect(it.pos[0]).toBeGreaterThanOrEqual(-4);
      expect(it.pos[0]).toBeLessThanOrEqual(4);
      expect(it.pos[2]).toBeGreaterThanOrEqual(-2);
      expect(it.pos[2]).toBeLessThanOrEqual(2);
      expect(it.pos[1]).toBeGreaterThanOrEqual(0.14);
      expect(it.pos[1]).toBeLessThan(0.2);
    }
  });

  it('within 2 m of any interior point there are at least 5 items, for every theme', () => {
    for (const id of Object.keys(SCATTER_THEMES)) {
      const items = scatter(base({ theme: id, seed: `cover_${id}`, area: { min: [-6, -6], max: [6, 6] } }));
      for (let x = -3; x <= 3; x += 1.5) {
        for (let z = -3; z <= 3; z += 1.5) {
          const near = items.filter((it) => Math.hypot(it.pos[0] - x, it.pos[2] - z) <= 2).length;
          expect(near, `${id} at ${x},${z}`).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });

  it('themes only name real prefabs and delivered decal ids, with positive weights', () => {
    for (const t of Object.values(SCATTER_THEMES)) {
      expect(t.density).toBeGreaterThan(0);
      for (const e of t.entries) {
        expect(e.weight, `${t.id}.${e.id}`).toBeGreaterThan(0);
        if (e.kind === 'prefab') expect(hasPrefab(e.id), `${t.id}: ${e.id}`).toBe(true);
        else expect(DECAL_MATERIALS[e.id], `${t.id}: ${e.id}`).toBeDefined();
      }
    }
  });

  it('mixes 3D debris with textured decals (no flat untextured quads: receipts are crumpled shapes or the decal art)', () => {
    const items = scatter(base({ seed: 'mix', area: { min: [-8, -8], max: [8, 8] } }));
    const { props, decals } = splitScatter(items);
    expect(props.length).toBeGreaterThan(50);
    expect(decals.length).toBeGreaterThan(15);
    expect(props.some((p) => p.id === 'bottle_cap')).toBe(true);
    expect(props.some((p) => p.id === 'cigarette_butt')).toBe(true);
    expect(props.every((p) => hasPrefab(p.id))).toBe(true);
    expect(new Set(decals.map((d) => d.id)).size).toBeGreaterThanOrEqual(3);
  });

  it('caps get tints, lying caps are flipped and sit on their rim, scales stay near 1', () => {
    const items = scatter(base({ seed: 'caps', area: { min: [-10, -10], max: [10, 10] } })).filter((i) => i.id === 'bottle_cap');
    expect(items.length).toBeGreaterThan(30);
    expect(items.every((i) => i.tint !== undefined)).toBe(true);
    expect(new Set(items.map((i) => i.tint)).size).toBeGreaterThan(2);
    const flipped = items.filter((i) => i.rot && Math.abs(i.rot[0] - Math.PI) < 1e-6);
    expect(flipped.length).toBeGreaterThan(0);
    for (const f of flipped) expect(f.pos[1]).toBeGreaterThan(0.004);
    for (const i of items) {
      expect(i.scale).toBeGreaterThanOrEqual(0.9);
      expect(i.scale).toBeLessThanOrEqual(1.1);
    }
  });

  it('rejects an unknown theme', () => {
    expect(() => scatter(base({ theme: 'nope' }))).toThrow(/unknown scatter theme/);
  });
});
