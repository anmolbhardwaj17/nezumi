import { describe, expect, it } from 'vitest';
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { beginReflectionFrame, capReflections, mayReflect, reflectionTurn } from './puddle';

describe('planar reflection cap', () => {
  it('picks the stalest first, ties in order', () => {
    const at: Record<string, number> = { a: 5, b: -1, c: 3 };
    expect([...reflectionTurn(['a', 'b', 'c'], (t) => at[t]!, 1)]).toEqual(['b']);
    expect([...reflectionTurn(['a', 'b', 'c'], (t) => at[t]!, 2)]).toEqual(['b', 'c']);
    expect([...reflectionTurn(['a', 'b'], () => 0, 1)]).toEqual(['a']);
  });

  it('with a cap of 1, puddles in view take turns and every one keeps updating', () => {
    const [a, b, c] = [{}, {}, {}] as unknown as Reflector[];
    const off = capReflections(1);
    const drawn: string[] = [];
    for (let f = 0; f < 6; f++) {
      beginReflectionFrame();
      const now = [a, b, c].map((r) => (mayReflect(r!) ? 1 : 0));
      expect(now.reduce((x: number, y) => x + y, 0)).toBeLessThanOrEqual(1);
      drawn.push(now.join(''));
    }
    off();
    // Every puddle drew within the first three frames, then again within the next three.
    for (const i of [0, 1, 2]) {
      expect(drawn.slice(0, 3).some((d) => d[i] === '1')).toBe(true);
      expect(drawn.slice(3).some((d) => d[i] === '1')).toBe(true);
    }
  });

  it('without a cap every puddle draws every frame', () => {
    const [a, b] = [{}, {}] as unknown as Reflector[];
    beginReflectionFrame();
    expect(mayReflect(a!) && mayReflect(b!)).toBe(true);
  });
});
