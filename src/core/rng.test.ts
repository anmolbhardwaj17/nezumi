import { describe, expect, it } from 'vitest';
import { createRng, hashSeed, rngInt, rngPick, rngRange } from './rng';

describe('createRng', () => {
  it('is deterministic for a seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it('differs between seeds', () => {
    expect(createRng(1)()).not.toBe(createRng(2)());
  });
  it('stays in [0, 1)', () => {
    const r = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it('is roughly uniform', () => {
    const r = createRng(99);
    let sum = 0;
    for (let i = 0; i < 5000; i++) sum += r();
    expect(sum / 5000).toBeGreaterThan(0.47);
    expect(sum / 5000).toBeLessThan(0.53);
  });
});

describe('rng helpers', () => {
  it('hashSeed is stable and distinguishes strings', () => {
    expect(hashSeed('ramen_kitchen')).toBe(hashSeed('ramen_kitchen'));
    expect(hashSeed('a')).not.toBe(hashSeed('b'));
  });
  it('rngRange and rngInt respect bounds', () => {
    const r = createRng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const f = rngRange(r, 2, 3);
      expect(f).toBeGreaterThanOrEqual(2);
      expect(f).toBeLessThan(3);
      seen.add(rngInt(r, 1, 4));
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4]);
  });
  it('rngPick picks members and rejects empty lists', () => {
    const r = createRng(3);
    for (let i = 0; i < 50; i++) expect(['a', 'b', 'c']).toContain(rngPick(r, ['a', 'b', 'c']));
    expect(() => rngPick(r, [])).toThrow();
  });
});
