import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PropKit } from './propKit';
import { triangleCount } from './parts';
import { CAN_V0, CAN_VARIANTS, canSlotOf, canVariantAt, LABEL_H, LABEL_W, labelAtlasPixels, labelRects, labelUV, LABEL_ATLAS, shiftCanUV, type LabelRect } from './labelAtlas';
import { PropBatch } from './batch';
import { KITCHEN_PREFABS } from '../regions/ramen_kitchen/props';
import { SHOTENGAI_PREFABS } from '../regions/shotengai/props';

const LABELLED = ['can_drink', 'can_crushed', 'cigarette_box', 'kit_jar_chili', 'kit_jar_sesame', 'kit_jar_pepper', 'kit_menma_jar'];

const kit = (): PropKit => new PropKit().register(KITCHEN_PREFABS).register(SHOTENGAI_PREFABS);

describe('label atlas (P7-241)', () => {
  it('every slot fits the 256 x 320 canvas and no two overlap', () => {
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
    expect(v1).toBeCloseTo(1 - 0.5 / LABEL_H, 5);
    expect(v0).toBeCloseTo(1 - 63.5 / LABEL_H, 5);
  });

  it('the Node fallback is the same layout at 1/8 size', () => {
    const px = labelAtlasPixels();
    expect(px.w).toBe(32);
    expect(px.h).toBe(40);
    expect(px.data.length).toBe(32 * 40 * 4);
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

  it('a can design shift moves a wrap to the slot k further on and leaves lids and jars alone (P7-257)', () => {
    const cans = LABEL_ATLAS.cans;
    for (let from = 0; from < 8; from++) {
      for (let k = 0; k < 8; k++) {
        const [u0, v0, u1, v1] = labelUV(cans[from] as LabelRect);
        const [a0, b0, a1, b1] = labelUV(cans[(from + k) % 8] as LabelRect);
        const p = shiftCanUV(u0, v0, k);
        const q = shiftCanUV(u1, v1, k);
        expect(p[0]).toBeCloseTo(a0, 6);
        expect(p[1]).toBeCloseTo(b0, 6);
        expect(q[0]).toBeCloseTo(a1, 6);
        expect(q[1]).toBeCloseTo(b1, 6);
      }
    }
    for (const r of [LABEL_ATLAS.canTop, LABEL_ATLAS.jars.chili, LABEL_ATLAS.packFront, ...LABEL_ATLAS.stickers, LABEL_ATLAS.extLabel, LABEL_ATLAS.extGauge, LABEL_ATLAS.extSign]) {
      const [u0, v0] = labelUV(r);
      expect(shiftCanUV(u0, v0, 3)).toEqual([u0, v0]);
    }
  });

  it('cans a few cm apart get different designs, and every design shows up along a shelf (P7-257)', () => {
    const seen = new Set<number>();
    let same = 0;
    for (let i = 0; i < 40; i++) {
      const k = canVariantAt(i * 0.08, 1.3);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(CAN_VARIANTS);
      seen.add(k);
      if (i > 0 && k === canVariantAt((i - 1) * 0.08, 1.3)) same++;
    }
    expect(seen.size).toBe(CAN_VARIANTS);
    expect(same).toBeLessThan(8);
    expect(canVariantAt(-3.21, 7.7)).toBe(canVariantAt(-3.21, 7.7));
  });

  it('placed cans vary at the same draw count: merged copies shift their UVs, instanced ones carry aCanVariant (P7-257)', () => {
    const k = kit();
    const designsOf = (g: THREE.BufferGeometry): Set<number> => {
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      const out = new Set<number>();
      for (let i = 0; i < uv.count; i++) if (uv.getY(i) > CAN_V0) out.add(canSlotOf(uv.getX(i), uv.getY(i)));
      return out;
    };
    // Three cans: merged (under the instancing threshold).
    const merged = new PropBatch(k, { cell: 40 });
    for (let i = 0; i < 3; i++) merged.place({ id: 'can_drink', pos: [i * 0.11, 0, 0], tint: 0xd8433a });
    const mr = merged.build();
    const label = mr.group.children.find((c) => c.name.startsWith('merged:label')) as THREE.Mesh;
    expect(designsOf(label.geometry).size).toBeGreaterThan(1);
    const plain = new PropBatch(k, { cell: 40 });
    plain.place({ id: 'can_drink', pos: [0, 0, 0] });
    expect(mr.stats.meshes).toBe(plain.build().stats.meshes);
    // Eight cans: instanced, one draw per surface as before, the print with a per instance shift and no tint.
    const inst = new PropBatch(k, { cell: 40 });
    for (let i = 0; i < 8; i++) inst.place({ id: 'can_drink', pos: [i * 0.11, 0, 0.5], tint: 0xd8433a });
    const ir = inst.build();
    expect(ir.stats.meshes).toBe(k.prefab('can_drink').geos.size);
    const lab = ir.group.children.find((c) => c.name.startsWith('can_drink:label')) as THREE.InstancedMesh;
    const attr = lab.geometry.getAttribute('aCanVariant') as THREE.InstancedBufferAttribute;
    expect(attr.count).toBe(8);
    expect(new Set(Array.from(attr.array)).size).toBeGreaterThan(3);
    expect(lab.material).not.toBe(k.material('label'));
    const metal = ir.group.children.find((c) => c.name.startsWith('can_drink:metal')) as THREE.InstancedMesh;
    const c = new THREE.Color();
    metal.getColorAt(0, c);
    expect(c.r).toBeCloseTo(1, 5);
    // P7-346: instanced batches draw with the surface's instancing twin (never shared with a plain mesh).
    expect(metal.material).toBe(k.instancedMaterial('metal'));
    expect(metal.material).not.toBe(k.material('metal'));
    expect((metal.material as THREE.Material).name).toBe(k.material('metal').name);
    mr.dispose();
    ir.dispose();
    k.dispose();
  });
});
