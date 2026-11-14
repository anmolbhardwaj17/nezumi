import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { PropBatch } from './batch';
import { PropKit } from './propKit';
import { scatter, splitScatter } from './scatter';
import { PREFABS } from './library';

beforeAll(async () => {
  await initRapier();
});

let kit: PropKit | null = null;
afterEach(() => {
  kit?.dispose();
  kit = null;
});
const newKit = (): PropKit => (kit = new PropKit());

describe('PropBatch', () => {
  it('instances repeated props: 200 caps are one draw per surface, not 200', () => {
    const k = newKit();
    const b = new PropBatch(k);
    for (let i = 0; i < 200; i++) b.place({ id: 'bottle_cap', pos: [(i % 20) * 0.1, 0, Math.floor(i / 20) * 0.1], yaw: i, tint: i % 2 ? 0xe2382b : 0x2ee6d6 });
    const r = b.build();
    expect(r.stats.placements).toBe(200);
    expect(r.stats.instancedMeshes).toBe(1);
    expect(r.stats.meshes).toBe(1);
    expect(r.stats.naiveMeshes).toBe(200);
    const mesh = r.group.children[0] as THREE.InstancedMesh;
    expect(mesh.isInstancedMesh).toBe(true);
    expect(mesh.count).toBe(200);
    expect(mesh.instanceColor).toBeTruthy();
    expect(mesh.boundingSphere).toBeTruthy();
    r.dispose();
  });

  it('merges one-offs per surface: every prefab once is a few dozen meshes, far below the naive count', () => {
    const k = newKit();
    const b = new PropBatch(k, { cell: 100 });
    PREFABS.forEach((d, i) => b.place({ id: d.id, pos: [i * 1.5, 0, 0] }));
    const r = b.build();
    expect(r.stats.instancedMeshes).toBe(0);
    expect(r.stats.mergedMeshes).toBeLessThanOrEqual(22);
    expect(r.stats.naiveMeshes).toBeGreaterThan(r.stats.meshes * 2);
    expect(r.group.children.length).toBe(r.stats.meshes);
    r.dispose();
  });

  it('cells keep far props separate so they can cull', () => {
    const k = newKit();
    const near = new PropBatch(k, { cell: 10 }).place({ id: 'crate_wood', pos: [1, 0, 1] }).place({ id: 'crate_wood', pos: [2, 0, 1] });
    expect(near.build().stats.meshes).toBe(1);
    const far = new PropBatch(k, { cell: 10 }).place({ id: 'crate_wood', pos: [1, 0, 1] }).place({ id: 'crate_wood', pos: [32, 0, 1] });
    expect(far.build().stats.meshes).toBe(2);
  });

  it('a merged mesh puts every prop where it was placed (world space bounds)', () => {
    const k = newKit();
    const r = new PropBatch(k).place({ id: 'crate_wood', pos: [3, 0, -2], yaw: Math.PI / 2 }).build();
    const mesh = r.group.children[0] as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox as THREE.Box3;
    expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(3, 1);
    expect(box.getCenter(new THREE.Vector3()).z).toBeCloseTo(-2, 1);
    // yaw 90 degrees swaps the 0.5 x 0.35 footprint.
    expect(box.max.x - box.min.x).toBeCloseTo(0.35, 1);
    expect(box.max.z - box.min.z).toBeCloseTo(0.5, 1);
    r.dispose();
  });

  it('tint multiplies the vertex colours of merged props', () => {
    const k = newKit();
    const plain = new PropBatch(k).place({ id: 'coin', pos: [0, 0, 0] }).build();
    const red = new PropBatch(k).place({ id: 'coin', pos: [0, 0, 0], tint: 0xff0000 }).build();
    const a = (plain.group.children[0] as THREE.Mesh).geometry.getAttribute('color');
    const b = (red.group.children[0] as THREE.Mesh).geometry.getAttribute('color');
    expect(b.getY(0)).toBeLessThan(a.getY(0) * 0.05);
    expect(b.getX(0)).toBeCloseTo(a.getX(0), 4);
    plain.dispose();
    red.dispose();
  });

  it('returns world colliders for the solid props only, tagged', () => {
    const k = newKit();
    const r = new PropBatch(k, { tag: 'dressing' }).place({ id: 'crate_wood', pos: [0, 0, 0] }).place({ id: 'coin', pos: [1, 0, 0] }).build();
    expect(r.colliders.length).toBe(1);
    expect(r.colliders[0]?.tag).toBe('dressing');
    expect(r.stats.colliders).toBe(1);
    r.dispose();
  });

  it('fails early on an unknown prefab id', () => {
    const k = newKit();
    expect(() => new PropBatch(k).place({ id: 'nope', pos: [0, 0, 0] })).toThrow(/unknown prefab/);
  });

  it('a seeded scatter field builds the same batch twice (same meshes, same instance matrices)', () => {
    const k = newKit();
    const make = (): { stats: string; matrices: number[] } => {
      const items = scatter({ seed: 'batch', area: { min: [-4, -3], max: [4, 3] }, theme: 'street' });
      const r = new PropBatch(k).placeAll(splitScatter(items).props).build();
      const first = r.group.children.find((c) => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
      const out = { stats: JSON.stringify(r.stats), matrices: Array.from(first.instanceMatrix.array) };
      r.dispose();
      return out;
    };
    const a = make();
    const b = make();
    expect(a.stats).toBe(b.stats);
    expect(a.matrices).toEqual(b.matrices);
    expect(JSON.parse(a.stats).instancedMeshes).toBeGreaterThan(3);
  });

  it('the scatter field of a 4 x 3 m patch costs under 40 draw calls', () => {
    const k = newKit();
    const items = scatter({ seed: 'budget', area: { min: [-4, -3], max: [4, 3] }, theme: 'street' });
    const r = new PropBatch(k).placeAll(splitScatter(items).props).build();
    expect(r.stats.meshes).toBeLessThan(40);
    r.dispose();
  });

  it('P7-270: a sliced build gives the same meshes and gives frames back between steps', async () => {
    const k = newKit();
    const place = (b: PropBatch): PropBatch => {
      for (let i = 0; i < 40; i++) b.place({ id: i % 3 === 0 ? 'bottle_cap' : i % 3 === 1 ? 'crate_beer' : 'trash_bag', pos: [(i % 8) * 0.7, 0, Math.floor(i / 8) * 0.7], yaw: i });
      return b;
    };
    const a = place(new PropBatch(k, { cell: 2 })).build();
    let slices = 0;
    const b = await place(new PropBatch(k, { cell: 2 })).buildSliced(async () => {
      slices++;
    }, -1);
    expect(slices).toBeGreaterThan(3);
    expect(b.stats).toEqual(a.stats);
    expect(b.group.children.map((c) => c.name)).toEqual(a.group.children.map((c) => c.name));
    a.dispose();
    b.dispose();
  });
});
