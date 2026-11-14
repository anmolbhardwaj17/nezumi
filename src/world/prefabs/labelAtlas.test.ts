import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PropKit } from './propKit';
import { triangleCount } from './parts';
import { LABEL_H, LABEL_W, labelAtlasPixels, labelRects, labelUV, LABEL_ATLAS, type LabelRect } from './labelAtlas';
import { KITCHEN_PREFABS } from '../regions/ramen_kitchen/props';
import { SHOTENGAI_PREFABS } from '../regions/shotengai/props';

const LABELLED = ['can_drink', 'can_crushed', 'cigarette_box', 'kit_jar_chili', 'kit_jar_sesame', 'kit_jar_pepper', 'kit_menma_jar'];

const kit = (): PropKit => new PropKit().register(KITCHEN_PREFABS).register(SHOTENGAI_PREFABS);

describe('label atlas (P7-241)', () => {
  it('every slot fits the 256 x 256 canvas and no two overlap', () => {
    const all = labelRects();
    for (const r of all) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(LABEL_W);
      expect(r.y + r.h).toBeLessThanOrEqual(LABEL_H);
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i] as LabelRect;
        const b = all[j] as LabelRect;
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${i} ${j}`).toBe(true);
      }
    }
  });

  it('UVs are v up (the top canvas row is v 1) and trimmed half a pixel', () => {
    const [u0, v0, u1, v1] = labelUV(LABEL_ATLAS.cans[0] as LabelRect);
    expect(u0).toBeCloseTo(0.5 / 256, 5);
    expect(u1).toBeCloseTo(63.5 / 256, 5);
    expect(v1).toBeCloseTo(1 - 0.5 / 256, 5);
    expect(v0).toBeCloseTo(1 - 63.5 / 256, 5);
  });

  it('the Node fallback is the same layout at 1/8 size', () => {
    const px = labelAtlasPixels();
    expect(px.w).toBe(32);
    expect(px.h).toBe(32);
    expect(px.data.length).toBe(32 * 32 * 4);
  });

  it('the seven packaging props print on the label surface, inside their UV rects, within budget', () => {
    const k = kit();
    const budget: Record<string, number> = { can_drink: 450, can_crushed: 450, cigarette_box: 300, kit_jar_chili: 300, kit_jar_sesame: 300, kit_jar_pepper: 300, kit_menma_jar: 300 };
    for (const id of LABELLED) {
      const p = k.prefab(id);
      const g = p.geos.get('label');
      expect(g, id).toBeDefined();
      const uv = g?.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getX(i)).toBeLessThanOrEqual(1);
        expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getY(i)).toBeLessThanOrEqual(1);
      }
      expect(triangleCount(p.geos.values()), id).toBeLessThanOrEqual(budget[id] ?? 0);
    }
    k.dispose();
  });

  it('two kits share one atlas texture, and it is freed when the last kit goes', () => {
    const a = kit();
    const b = kit();
    const ma = a.material('label') as THREE.MeshStandardMaterial;
    const mb = b.material('label') as THREE.MeshStandardMaterial;
    expect(ma.map).toBeTruthy();
    expect(ma.map).toBe(mb.map);
    const tex = ma.map as THREE.Texture;
    let disposed = 0;
    tex.addEventListener('dispose', () => disposed++);
    a.dispose();
    expect(disposed).toBe(0);
    b.dispose();
    expect(disposed).toBe(1);
    const c = kit();
    expect((c.material('label') as THREE.MeshStandardMaterial).map).not.toBe(tex);
    c.dispose();
  });

  it('the street containers keep to their budgets and surfaces (P7-240)', () => {
    const k = kit();
    const want: Record<string, { tris: number; mats: string[] }> = {
      crate_beer: { tris: 1600, mats: ['plastic', 'glass'] },
      trash_bin: { tris: 900, mats: ['paint', 'rubber'] },
      trash_bag: { tris: 600, mats: ['bag'] },
      sg_recycle_bin: { tris: 900, mats: ['paint', 'enamel', 'steel', 'label', 'dust', 'metal'] },
      sg_crates: { tris: 3200, mats: ['plastic', 'glass'] },
    };
    for (const [id, w] of Object.entries(want)) {
      const p = k.prefab(id);
      expect(triangleCount(p.geos.values()), id).toBeLessThanOrEqual(w.tris);
      for (const m of p.geos.keys()) expect(w.mats, `${id} uses ${m}`).toContain(m);
    }
    k.dispose();
  });
});
