import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { DecalBatch } from './decals';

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
