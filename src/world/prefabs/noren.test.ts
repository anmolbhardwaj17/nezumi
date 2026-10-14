import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createNoren, norenPanelGeometry } from './noren';
import { createSteam } from './steam';
import { diningPixels, shojiPixels } from '../regions/shotengai/pixels';

describe('noren cloth and steam (P2-181)', () => {
  it('a panel is a finite folded grid hanging from its top, spread over its share of the picture', () => {
    const g = norenPanelGeometry(0.2, 0.47, 0.25, 0.5, 0.008, 1, 1, 0.11, 0.89);
    const p = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    let minY = Infinity;
    let maxY = -Infinity;
    let maxZ = 0;
    for (let i = 0; i < p.count; i++) {
      for (const v of [p.getX(i), p.getY(i), p.getZ(i)]) expect(Number.isFinite(v)).toBe(true);
      minY = Math.min(minY, p.getY(i));
      maxY = Math.max(maxY, p.getY(i));
      maxZ = Math.max(maxZ, Math.abs(p.getZ(i)));
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(uv.getX(i)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0.11 - 1e-9);
      expect(uv.getY(i)).toBeLessThanOrEqual(0.89 + 1e-9);
    }
    expect(maxY).toBeCloseTo(0, 6);
    expect(minY).toBeCloseTo(-0.47, 6);
    // Folds, but shallow (a cloth, not a ribbed panel).
    expect(maxZ).toBeGreaterThan(0.004);
    expect(maxZ).toBeLessThan(0.02);
    g.dispose();
  });

  it('a noren splits into panels with slits that add up to its width, and sways the hems out', () => {
    const mat = new THREE.MeshStandardMaterial();
    const n = createNoren(0.86, 0.47, mat, { panels: 4, gap: 0.012 });
    expect(n.panels).toHaveLength(4);
    const box = new THREE.Box3().setFromObject(n.group);
    expect(box.max.x - box.min.x).toBeCloseTo(0.86, 2);
    for (let t = 0; t < 10; t += 0.7) {
      n.update(t);
      for (const p of n.panels) expect(p.rotation.x).toBeLessThan(0.03);
    }
    n.dispose();
    mat.dispose();
  });

  it('steam is one instanced draw of soft puffs; the paper pictures are their stated sizes', () => {
    const s = createSteam({ count: 14 });
    expect((s.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(14);
    s.update(3);
    s.dispose();
    expect(shojiPixels(1, true)).toHaveLength(80 * 96 * 4);
    expect(diningPixels(1)).toHaveLength(128 * 224 * 4);
  });
});
