import { describe, expect, it } from 'vitest';
import { envSpecWeight } from './floorSheen';

describe('envSpecWeight (P7-333)', () => {
  it('is F0 straight on for a rough dielectric and rises toward grazing', () => {
    const head = envSpecWeight(1, 0.5);
    expect(head).toBeGreaterThan(0.01);
    expect(head).toBeLessThan(0.06);
    expect(envSpecWeight(0.1, 0.5)).toBeGreaterThan(head * 2);
  });
  it('a smooth floor at a grazing view returns far more than a rough one', () => {
    expect(envSpecWeight(0.1, 0.2)).toBeGreaterThan(envSpecWeight(0.1, 0.9) * 2);
  });
});
