import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PropKit } from '../../prefabs/propKit';
import { triangleCount } from '../../prefabs/parts';
import { SHOTENGAI_PREFABS, tobaccoLitQuads, vendingLitQuads, vendingVariant } from './props';
import { ATLAS_H, ATLAS_W, atlasUV, isHot, litQuadGeometry, makeVendingAtlas, productU, shelfLipV, VENDING_ATLAS, VENDING_SHELVES, vendingAtlasPixels, type AtlasRect } from './vendingAtlas';

const rects = (): AtlasRect[] => [...VENDING_ATLAS.drinks, ...VENDING_ATLAS.header, VENDING_ATLAS.tobacco, ...VENDING_ATLAS.packs, ...VENDING_ATLAS.price];

describe('vending display atlas (P7-235)', () => {
  it('every slot fits the 512 x 384 canvas and no two overlap', () => {
    const all = rects();
    for (const r of all) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(ATLAS_W);
      expect(r.y + r.h).toBeLessThanOrEqual(ATLAS_H);
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i] as AtlasRect;
        const b = all[j] as AtlasRect;
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }
    }
  });

  it('a product picture keeps the window shape (0.66 x 0.98 m), so bottles are not stretched', () => {
    for (const d of VENDING_ATLAS.drinks) expect(d.w / d.h).toBeCloseTo(0.66 / 0.98, 1);
    expect(VENDING_ATLAS.tobacco.w / VENDING_ATLAS.tobacco.h).toBeCloseTo(0.66 / 0.42, 1);
  });

  it('UVs sit inside their rect with v up (the top canvas row is v 1)', () => {
    const [u0, v0, u1, v1] = atlasUV(VENDING_ATLAS.drinks[0]);
    expect(u0).toBeGreaterThan(0);
    expect(u1).toBeLessThan(0.5);
    expect(v1).toBeLessThan(1);
    expect(v1).toBeGreaterThan(0.99);
    expect(v0).toBeCloseTo(1 - 288 / 384, 2);
  });

  it('the shelves: six products a shelf inside the window, lips from the top shelf down, hot drinks low', () => {
    expect(productU(0)).toBeGreaterThan(0);
    expect(productU(VENDING_SHELVES.per - 1)).toBeLessThan(1);
    for (let r = 1; r < VENDING_SHELVES.n; r++) expect(shelfLipV(r)).toBeLessThan(shelfLipV(r - 1));
    expect(shelfLipV(VENDING_SHELVES.n - 1)).toBeGreaterThan(0);
    expect(isHot(0, 0)).toBe(false);
    expect(isHot(VENDING_SHELVES.n - 1, 0)).toBe(true);
    expect(isHot(VENDING_SHELVES.n - 1, 0)).toBe(isHot(VENDING_SHELVES.n - 1, VENDING_SHELVES.per - 1));
  });

  it('stays within the shotengai west texture headroom (0.8 MB): at most 0.75 MB, no mipmaps', () => {
    expect((ATLAS_W * ATLAS_H * 4) / (1024 * 1024)).toBeLessThanOrEqual(0.75);
  });

  it('builds in Node from the pixel fallback (no canvas), with no mipmaps', () => {
    const px = vendingAtlasPixels();
    expect(px.data.length).toBe(px.w * px.h * 4);
    expect(px.w / px.h).toBe(ATLAS_W / ATLAS_H);
    const t = makeVendingAtlas();
    expect(t.generateMipmaps).toBe(false);
    t.dispose();
  });

  it('lit quads land on the machine front after the placement turn', () => {
    const m = new THREE.Matrix4().makeTranslation(5, 0, 3.5).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
    for (const q of [...vendingLitQuads(0), ...tobaccoLitQuads()]) {
      const g = litQuadGeometry(q, m);
      g.computeBoundingBox();
      const bb = g.boundingBox as THREE.Box3;
      // Turned to face -z: the quad lies in front of the middle (z below 3.5) and is flat in z.
      expect(bb.max.z).toBeLessThan(3.5);
      expect(bb.max.z - bb.min.z).toBeLessThan(1e-4);
      g.dispose();
    }
    expect(tobaccoLitQuads()).toHaveLength(25);
  });

  it('the rebuilt machines stay within the triangle budget (drink 6,000, tobacco 2,500)', () => {
    const kit = new PropKit().register(SHOTENGAI_PREFABS).register([vendingVariant(0, 0x8c302a)]);
    const v = kit.prefab('sg_vending_0');
    const t = kit.prefab('sg_tobacco');
    expect(v.triangles).toBeLessThanOrEqual(6000);
    expect(t.triangles).toBeLessThanOrEqual(2500);
    expect(triangleCount(v.geos.values())).toBe(v.triangles);
  });
});
