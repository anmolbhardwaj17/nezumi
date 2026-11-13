import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { propCost, textureBytes } from './propCost';

describe('propCost (P7-234 prop audit)', () => {
  it('counts only the triangles whose centre lies in the box, per mesh and material', () => {
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial();
    // A 1 m box at x 0 (12 triangles) and another at x 5: the audit box takes only the first.
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    b.position.x = 5;
    a.castShadow = true;
    root.add(a, b);
    const c = propCost(root, { min: [-1, -1, -1], max: [1, 1, 1] });
    expect(c.triangles).toBe(12);
    expect(c.draws).toBe(1);
    expect(c.shadowDraws).toBe(1);
    expect(c.materials).toBe(1);
    // A box that cuts a merged mesh in half counts half of a long slab's faces (by centroid).
    const slab = new THREE.Mesh(new THREE.BoxGeometry(4, 0.1, 1, 4, 1, 1), new THREE.MeshBasicMaterial());
    const g = new THREE.Group().add(slab);
    const half = propCost(g, { min: [0, -1, -1], max: [3, 1, 1] }).triangles;
    const all = propCost(g, { min: [-3, -1, -1], max: [3, 1, 1] }).triangles;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(all);
  });

  it('counts the instanced copies inside the box and the textures of the materials', () => {
    const tex = new THREE.DataTexture(new Uint8Array(256 * 128 * 4), 256, 128);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    const mat = new THREE.MeshStandardMaterial({ map: tex });
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), mat, 3);
    [0, 0.5, 4].forEach((x, i) => im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)));
    const root = new THREE.Group().add(im);
    const c = propCost(root, { min: [-1, -1, -1], max: [1, 1, 1] });
    expect(c.triangles).toBe(24);
    expect(c.draws).toBe(1);
    expect(c.textures).toHaveLength(1);
    expect(textureBytes(tex).bytes).toBe(Math.round(256 * 128 * 4 * (4 / 3)));
  });
});
