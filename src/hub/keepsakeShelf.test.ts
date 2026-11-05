import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { KEEPSAKES } from '../meta/keepsakes';
import { boundsOf, PartBuilder } from '../world/prefabs/parts';
import { KEEPSAKE_SHELF, keepsakeSlot } from '../world/regions/den/layout';
import { KEEPSAKE_BOX, KEEPSAKE_SHAPES } from './keepsakeShapes';
import { buildKeepsakeShelf } from './keepsakeShelf';

describe('the keepsake shapes (P6-005)', () => {
  it('every keepsake has a shape, and every shape a keepsake', () => {
    expect(Object.keys(KEEPSAKE_SHAPES).sort()).toEqual(KEEPSAKES.map((k) => k.id).sort());
  });
  for (const k of KEEPSAKES) {
    it(`${k.id} stands on its board inside its slot`, () => {
      const b = new PartBuilder();
      KEEPSAKE_SHAPES[k.id]?.(b);
      const box = boundsOf(b.build().values());
      const size = box.getSize(new THREE.Vector3());
      expect(box.min.y, 'through the board').toBeGreaterThan(-0.0012);
      expect(box.max.y, 'too tall').toBeLessThan(KEEPSAKE_BOX.height);
      expect(Math.max(Math.abs(box.min.x), box.max.x), 'too wide').toBeLessThan(KEEPSAKE_BOX.halfWidth);
      expect(Math.max(Math.abs(box.min.z), box.max.z), 'too deep').toBeLessThan(KEEPSAKE_BOX.halfDepth);
      // Big enough to read at rat scale (the rat is 20 cm long).
      expect(Math.max(size.x, size.y)).toBeGreaterThan(0.035);
    });
  }
});

describe('the shelf (P6-005)', () => {
  it('slots zigzag between the tiers and stay on the boards, neighbours on a tier clear of each other', () => {
    const S = KEEPSAKE_SHELF;
    for (let i = 0; i < S.slots; i++) {
      const p = keepsakeSlot(i);
      expect(p.tier).toBe(i % 2 === 0 ? 'front' : 'back');
      expect(p.z).toBeLessThan(S.zNest);
      expect(p.z).toBeGreaterThan(S.zFar);
    }
    expect(Math.abs(keepsakeSlot(0).z - keepsakeSlot(2).z)).toBeGreaterThan(KEEPSAKE_BOX.halfWidth * 2);
    expect(keepsakeSlot(0).z - keepsakeSlot(1).z).toBeCloseTo((S.zNest - S.zFar) / S.slots, 6);
  });
  it('stays out of the nest and clear of the wardrobe, on the west wall', () => {
    const S = KEEPSAKE_SHELF;
    expect(S.back.x0).toBeGreaterThanOrEqual(-3);
    expect(S.zFar).toBeGreaterThan(-0.05);
  });
  it('two meshes and a hidden ring, whatever stands on it; every keepsake within the triangle budget', () => {
    const all = buildKeepsakeShelf(KEEPSAKES.map((k, slot) => ({ id: k.id, slot })));
    const empty = buildKeepsakeShelf([]);
    const d = all.describe();
    expect(d['meshes']).toBe(3);
    expect(all.object.children.filter((c) => c.visible)).toHaveLength(2);
    expect(d['triangles'] as number).toBeLessThan(26000);
    expect(empty.describe()['triangles'] as number).toBeLessThan(d['triangles'] as number);
    all.focus(4);
    expect(all.object.children.filter((c) => c.visible)).toHaveLength(3);
    all.focus(null);
    expect(all.colliders).toHaveLength(1);
    all.dispose();
    empty.dispose();
  });
});
