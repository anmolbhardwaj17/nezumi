import { describe, expect, it } from 'vitest';
import { buildDampPatches, dampAlpha } from './damp';

describe('den damp patches (P2-128)', () => {
  it('fade to nothing at the quad edge, so no square outline shows', () => {
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      expect(dampAlpha(Math.cos(a), Math.sin(a), 1.3)).toBe(0);
      expect(dampAlpha(Math.sign(Math.cos(a)), Math.sign(Math.sin(a)), 1.3)).toBe(0);
    }
  });

  it('are damp in the middle and stay within 0..1', () => {
    expect(dampAlpha(0, 0, 1.3)).toBeGreaterThan(0.6);
    for (let i = -10; i <= 10; i++) {
      for (let j = -10; j <= 10; j++) {
        const v = dampAlpha(i / 10, j / 10, 1.3);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('build as one instanced draw that only darkens (no colour of its own, no depth write)', () => {
    const d = buildDampPatches([
      { x: 0, z: 0, rx: 0.3, rz: 0.2, yaw: 0 },
      { x: 1, z: 1, rx: 0.2, rz: 0.4, yaw: 1 },
    ]);
    expect(d.mesh.count).toBe(2);
    const m = d.mesh.material as import('three').MeshStandardMaterial;
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.color.r + m.color.g + m.color.b).toBeLessThan(0.1);
    d.dispose();
  });
});
