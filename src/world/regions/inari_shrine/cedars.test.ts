import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ATLAS, crownGeometry, forestRingCards, groveAtlasPixels, groveCedars, trunkGeometry, trunkRadius, type GroveLight } from './cedars';
import { edgeBands, edgePebbles, paveEdges, wetPatches } from './groundBlend';
import { FENCE } from './layout';

const light: GroveLight = {
  sky: new THREE.Color(0.1, 0.14, 0.3),
  ground: new THREE.Color(0.01, 0.015, 0.03),
  key: new THREE.Color(0.1, 0.16, 0.3),
  keyDir: new THREE.Vector3(0.5, 0.74, 0.43).normalize(),
  lamps: [{ pos: new THREE.Vector3(6.5, 1, 3.15), color: new THREE.Color(1, 0.5, 0.2), k: 1.5 }],
  haze: new THREE.Color(0.03, 0.04, 0.07),
};

describe('P7-312 the cedar grove', () => {
  const grove = groveCedars();
  it('stands every trunk beyond the fences (nothing in the precinct the rat walks)', () => {
    expect(grove.length).toBeGreaterThan(40);
    const g = trunkGeometry(grove, 0.6, light);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      // The precinct (inside the fences, east of the steps' bank) stays clear of bark below 4 m.
      if (p.getY(i) < 4) expect(x > 3.9 && x < FENCE.xE && z > FENCE.zS && z < FENCE.zN, `bark at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(false);
    }
    g.dispose();
  });
  it('builds round, tapered trunks with a root flare', () => {
    const t = grove[0]!;
    const atFoot = Math.max(...Array.from({ length: 16 }, (_, k) => trunkRadius(t, 0, (k / 16) * Math.PI * 2)));
    expect(atFoot).toBeGreaterThan(t.r * 1.5);
    expect(trunkRadius(t, 1.3, 0)).toBeGreaterThan(t.r * 0.9);
    expect(trunkRadius(t, t.h - 0.5, 0)).toBeLessThan(t.r * 0.3);
  });
  it('lights the vertex colours finite and dark (a night grove, never a flat bright card)', () => {
    const g = trunkGeometry(grove, 0.6, light);
    const c = g.getAttribute('color') as THREE.BufferAttribute;
    let max = 0;
    for (let i = 0; i < c.count * 3; i++) {
      const v = c.array[i] as number;
      expect(Number.isFinite(v)).toBe(true);
      max = Math.max(max, v);
    }
    expect(max).toBeLessThan(1.2);
    g.dispose();
  });
  it('keeps the crowns over their crown foot and within the triangle budget', () => {
    const { near, far } = crownGeometry(grove, light);
    const tris = (near.getAttribute('position').count + far.getAttribute('position').count) / 3;
    expect(tris).toBeGreaterThan(5000);
    expect(tris).toBeLessThan(80000);
    const p = near.getAttribute('position') as THREE.BufferAttribute;
    let minY = Infinity;
    for (let i = 0; i < p.count; i++) minY = Math.min(minY, p.getY(i));
    expect(minY).toBeGreaterThan(2.0);
    const ring = forestRingCards(new THREE.Color(0.1, 0.1, 0.2), new THREE.Color(0, 0, 0));
    expect(ring.getAttribute('position').count / 3).toBeLessThan(1500);
    for (const g of [near, far, ring]) g.dispose();
  });
  it('draws a deterministic atlas with cut out sprays and a solid core patch', () => {
    const a = groveAtlasPixels();
    const b = groveAtlasPixels();
    expect(a.length).toBe(ATLAS.w * ATLAS.h * 4);
    expect(a.every((v, i) => v === b[i])).toBe(true);
    const alphaAt = (x: number, y: number): number => a[(y * ATLAS.w + x) * 4 + 3]!;
    expect(alphaAt(2, 2)).toBe(0);
    expect(alphaAt(ATLAS.solid[0] + 10, ATLAS.solid[1] + 10)).toBe(255);
    let covered = 0;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) if (alphaAt(x, y) > 128) covered++;
    expect(covered / (256 * 256)).toBeGreaterThan(0.12);
    expect(covered / (256 * 256)).toBeLessThan(0.8);
  });
});

describe('P7-312 the ground blend', () => {
  const rects = [{ x0: 3.9, x1: 7.45, z0: 4.3, z1: 5.7, y: 0.015 }];
  it('drops the side that meets the steps and keeps pebbles under 2 cm', () => {
    const edges = paveEdges(rects, (x) => Math.abs(x - 3.9) < 0.02);
    expect(edges.length).toBe(3);
    const g = edgePebbles(edges);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) expect(p.getY(i)).toBeLessThan(0.035);
    g.dispose();
    const band = edgeBands(edges);
    expect((band.getAttribute('color') as THREE.BufferAttribute).itemSize).toBe(4);
    band.dispose();
    const wet = wetPatches([[5, 0.0165, 5, 0.2, 0.5]]);
    expect(wet.index!.count).toBeGreaterThan(0);
    wet.dispose();
  });
});
