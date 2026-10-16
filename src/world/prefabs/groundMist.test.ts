import { describe, expect, it } from 'vitest';
import { createGroundMist, mistBanks } from './groundMist';

describe('ground mist (P2B-021)', () => {
  it('spreads seeded banks along the strip, inside its width, the same every build', () => {
    const a = mistBanks(0.5, 39.5, 3.2, 2.6, 7);
    expect(a).toEqual(mistBanks(0.5, 39.5, 3.2, 2.6, 7));
    expect(a.length).toBe(15);
    for (const b of a) {
      expect(Math.abs(b.z)).toBeLessThanOrEqual(3.2);
      expect(b.x).toBeGreaterThan(0);
      expect(b.x).toBeLessThan(40);
      expect(b.h).toBeLessThan(0.85);
      expect(b.w).toBeGreaterThan(2);
    }
  });

  it('is one instanced, transparent draw that never writes depth', () => {
    const m = createGroundMist(mistBanks(0, 10, 2, 2.5, 1));
    expect(m.mesh.geometry.getAttribute('aBank').count).toBe(4);
    const mat = m.mesh.material as { transparent: boolean; depthWrite: boolean };
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    m.dispose();
  });
});
