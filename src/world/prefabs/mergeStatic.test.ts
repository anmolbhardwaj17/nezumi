import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mergeStaticMeshes } from './mergeStatic';
import { createPuddleSet } from '../../render/puddle';
import { QUALITY_PRESETS } from '../../render/quality';

function worldBox(o: THREE.Object3D): THREE.Box3 {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o, true);
}

describe('mergeStaticMeshes (P2-119)', () => {
  it('merges meshes that share a material and shadow flags, keeps world positions, leaves the rest', () => {
    const root = new THREE.Group();
    root.position.set(1, 0, 0);
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshBasicMaterial();
    const list: THREE.Mesh[] = [];
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, cast = false, parent: THREE.Object3D = root): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, 0.5, 0);
      m.rotation.y = 0.3;
      m.castShadow = cast;
      parent.add(m);
      list.push(m);
      return m;
    };
    const tilted = new THREE.Group();
    tilted.rotation.x = 0.4;
    root.add(tilted);
    add(new THREE.BoxGeometry(0.2, 0.2, 0.2), a, 0);
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.3, 8), a, 1);
    add(new THREE.SphereGeometry(0.05, 6, 4), a, 2, false, tilted);
    add(new THREE.BoxGeometry(0.2, 0.2, 0.2), a, 3, true); // casts: its own group of one
    add(new THREE.BoxGeometry(0.2, 0.2, 0.2), b, 4);
    add(new THREE.BoxGeometry(0.2, 0.2, 0.2), b, 5);
    const before = worldBox(root);
    let trisBefore = 0;
    for (const m of list) trisBefore += (m.geometry.index?.count ?? 0) / 3;
    const r = mergeStaticMeshes(root, list, 't');
    expect(r.meshes).toHaveLength(2);
    expect(r.removed).toBe(5);
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes).toHaveLength(3); // two merged plus the lone shadow caster
    let trisAfter = 0;
    for (const m of meshes) trisAfter += (m.geometry.index?.count ?? 0) / 3;
    expect(trisAfter).toBe(trisBefore);
    const after = worldBox(root);
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-5);
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-5);
    for (const g of r.geos) g.dispose();
  });
});

describe('createPuddleSet (P2-119)', () => {
  it('lays every spot at its own x and z in one mesh, on the env and the planar path', () => {
    const spots = [
      { x: 1, z: 2, rx: 0.2, rz: 0.1, seed: 1 },
      { x: -1, z: -0.5, rx: 0.1, rz: 0.1, seed: 2 },
    ];
    for (const q of [QUALITY_PRESETS.medium]) {
      const m = createPuddleSet(q, spots, { y: 0.003 });
      const box = worldBox(m);
      expect(box.min.x).toBeLessThan(-1.05);
      expect(box.max.x).toBeGreaterThan(1.15);
      expect(box.min.z).toBeLessThan(-0.55);
      expect(box.max.z).toBeGreaterThan(2.05);
      expect(box.max.z).toBeLessThan(2.2);
      expect(Math.abs(box.max.y - 0.003)).toBeLessThan(1e-6);
      m.geometry.dispose();
    }
  });
});
