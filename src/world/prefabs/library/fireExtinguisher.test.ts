import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PartBuilder, triangleCount } from '../parts';
import { labelUV, LABEL_ATLAS } from '../labelAtlas';
import { EXT_AXIS_Z, EXT_R, FIRE_EXTINGUISHER_DEF, fireExtinguisher } from './fireExtinguisher';

describe('fire extinguisher (P7-288)', () => {
  it('keeps to 600 to 900 triangles with its bracket and sign, on five shared surfaces and the label print', () => {
    const b = new PartBuilder();
    fireExtinguisher(b, { at: [0, 0, 0], yaw: 0 });
    const geos = b.build();
    const tris = triangleCount(geos.values());
    expect(tris).toBeGreaterThanOrEqual(600);
    expect(tris).toBeLessThanOrEqual(900);
    expect([...geos.keys()].sort()).toEqual(['enamel', 'label', 'metal', 'plastic', 'rubber']);
  });

  it('prints only inside its three atlas slots', () => {
    const b = new PartBuilder();
    fireExtinguisher(b, { at: [0, 0, 0], yaw: 0 });
    const g = b.build().get('label') as THREE.BufferGeometry;
    const rects = [LABEL_ATLAS.extLabel, LABEL_ATLAS.extGauge, LABEL_ATLAS.extSign].map(labelUV);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      expect(rects.some(([u0, v0, u1, v1]) => u >= u0 - 1e-6 && u <= u1 + 1e-6 && v >= v0 - 1e-6 && v <= v1 + 1e-6), `uv ${u} ${v}`).toBe(true);
    }
  });

  it('stands against the wall it is turned to: nothing behind the wall, the body clear of it', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const b = new PartBuilder();
      fireExtinguisher(b, { at: [2, 0, 3], yaw }, { base: 0.45 });
      const box = new THREE.Box3();
      for (const g of b.build().values()) {
        g.computeBoundingBox();
        if (g.boundingBox) box.union(g.boundingBox);
      }
      // The wall's outward normal for this yaw (+z turned by yaw).
      const n = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const corners = [box.min, box.max].flatMap((a) => [box.min, box.max].map((c) => new THREE.Vector3(a.x, 0, c.z)));
      const behind = Math.min(...corners.map((c) => c.clone().sub(new THREE.Vector3(2, 0, 3)).dot(n)));
      expect(behind, `yaw ${yaw}`).toBeGreaterThan(-0.002);
      expect(box.min.y).toBeGreaterThan(0.44);
    }
    expect(EXT_AXIS_Z - EXT_R).toBeGreaterThan(0.015);
  });

  it('as a library prefab its measured size matches its declared size', () => {
    const b = new PartBuilder();
    FIRE_EXTINGUISHER_DEF.build(b);
    const box = new THREE.Box3();
    for (const g of b.build().values()) {
      g.computeBoundingBox();
      if (g.boundingBox) box.union(g.boundingBox);
    }
    const s = box.getSize(new THREE.Vector3());
    const [w, h, d] = FIRE_EXTINGUISHER_DEF.size;
    expect(Math.abs(s.x - w) / w).toBeLessThan(0.08);
    expect(Math.abs(s.y - h) / h).toBeLessThan(0.08);
    expect(Math.abs(s.z - d) / d).toBeLessThan(0.08);
  });
});
