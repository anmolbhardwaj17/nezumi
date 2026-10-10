import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PartBuilder, boundsOf, triangleCount } from '../../prefabs/parts';
import { HARU_NEST_SCALE, NEST, NEST_TOP, buildNest, nestHeight } from './nest';

function built(): Map<string, THREE.BufferGeometry> {
  const b = new PartBuilder();
  buildNest(b);
  return b.build();
}

describe('receipt nest (P2-114)', () => {
  it('rim stays well under a rat back (0.07 m) at Haru scale, and the build never goes above NEST_TOP', () => {
    expect(NEST_TOP * HARU_NEST_SCALE).toBeLessThan(0.06);
    const box = boundsOf(built().values());
    expect(box.max.y).toBeLessThanOrEqual(NEST_TOP + 1e-6);
    expect(box.min.y).toBeGreaterThan(-0.002);
  });

  it('surface is continuous round the seam and zero outside', () => {
    for (const r of [0.05, 0.15, 0.2, 0.26]) expect(nestHeight(r, 0)).toBeCloseTo(nestHeight(r, Math.PI * 2), 9);
    expect(nestHeight(NEST.radius + 0.05, 1)).toBe(0);
    expect(nestHeight(0, 0)).toBeLessThan(0.01);
  });

  it('is smooth shaded: every vertex position has one normal (no facets)', () => {
    const normals = new Map<string, THREE.Vector3>();
    let worst = 0;
    for (const g of built().values()) {
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      for (let i = 0; i < pos.count; i++) {
        const key = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
        const n = new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i));
        const seen = normals.get(key);
        if (seen) worst = Math.max(worst, seen.angleTo(n));
        else normals.set(key, n);
      }
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('fits the den budget: one surface and at most 1300 triangles per nest (six nests)', () => {
    const g = built();
    expect([...g.keys()]).toEqual(['shreds']);
    expect(triangleCount(g.values())).toBeLessThanOrEqual(1300);
  });
});
