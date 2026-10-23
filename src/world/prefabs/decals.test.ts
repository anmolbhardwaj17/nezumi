import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DecalBatch, WET_DECAL_COVER } from './decals';

describe('DecalBatch tint and opacity (P2-128)', () => {
  it('batches a toned placement apart from the plain ones, with its own colour and opacity', () => {
    const b = new DecalBatch(20);
    b.add({ id: 'decal_rust_streak', pos: [0, 1, 0], yaw: 0, orient: 'wall' });
    b.add({ id: 'decal_rust_streak', pos: [1, 1, 0], yaw: 0, orient: 'wall', tint: 0x6e5444, opacity: 0.5 });
    b.add({ id: 'decal_rust_streak', pos: [2, 1, 0], yaw: 0, orient: 'wall', tint: 0x6e5444, opacity: 0.5 });
    const built = b.build();
    expect(built.meshes).toBe(2);
    const mats = built.group.children.map((m) => (m as THREE.Mesh).material as THREE.MeshStandardMaterial);
    const toned = mats.find((m) => m.opacity === 0.5);
    const plain = mats.find((m) => m.opacity === 1);
    expect(toned).toBeDefined();
    expect(plain).toBeDefined();
    expect((toned as THREE.MeshStandardMaterial).color.getHex()).toBe(0x6e5444);
    built.dispose();
  });
});

describe('wet decals (P4-049)', () => {
  it('a water decal draws as a darker glossy film shaped by its alpha, never its painted colour', () => {
    const b = new DecalBatch(20);
    b.add({ id: 'decal_mop_streaks', pos: [0, 0, 0], yaw: 0 });
    b.add({ id: 'decal_mop_streaks', pos: [3, 0, 0], yaw: 0, tint: 0xffffff, opacity: 0.5 });
    b.add({ id: 'decal_receipt_crumpled', pos: [1, 0, 0], yaw: 0 });
    const built = b.build();
    const mats = built.group.children.map((m) => (m as THREE.Mesh).material as THREE.MeshStandardMaterial);
    const wet = mats.filter((m) => m.name === 'decal_decal_mop_streaks');
    expect(wet.length).toBe(2);
    for (const m of wet) {
      expect(m.blending).toBe(THREE.CustomBlending);
      expect(m.roughness).toBeLessThan(0.2);
      // Its tint is ignored (a painted white would come back) and its opacity scales the cover.
      expect(m.color.getHex()).not.toBe(0xffffff);
    }
    expect(wet.map((m) => m.opacity).sort()).toEqual([WET_DECAL_COVER * 0.5, WET_DECAL_COVER]);
    const plain = mats.find((m) => m.name === 'decal_decal_receipt_crumpled') as THREE.MeshStandardMaterial;
    expect(plain.blending).toBe(THREE.NormalBlending);
    built.dispose();
  });
});
