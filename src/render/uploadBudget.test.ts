import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newGeometryBytes } from './uploadBudget';

describe('newGeometryBytes (P2B-103)', () => {
  it('counts attributes, index and instance buffers once across objects that share them', () => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const bytes = Object.values(g.attributes).reduce((n, a) => n + (a.array as Float32Array).byteLength, 0) + (g.index?.array as Uint16Array).byteLength;
    const seen = new Set<unknown>();
    const mat = new THREE.MeshBasicMaterial();
    expect(newGeometryBytes(new THREE.Mesh(g, mat), seen)).toBe(bytes);
    expect(newGeometryBytes(new THREE.Mesh(g, mat), seen)).toBe(0);
    const inst = new THREE.InstancedMesh(g, mat, 10);
    expect(newGeometryBytes(inst, seen)).toBe(10 * 16 * 4);
    expect(newGeometryBytes(new THREE.Object3D(), seen)).toBe(0);
  });
});
