import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bevelBoxGeometry, chamferBoxGeometry, PartBuilder, type Bevel, type V3 } from './parts';

/** Every triangle faces away from the box centre, and its stored normals agree with its winding. */
function checkOutward(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), f = new THREE.Vector3(), m = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    f.subVectors(b, a).cross(m.subVectors(c, a));
    if (f.lengthSq() < 1e-14) continue;
    const mid = a.clone().add(b).add(c).divideScalar(3);
    expect(f.dot(mid)).toBeGreaterThan(0);
    s.set(0, 0, 0);
    for (let k = 0; k < 3; k++) s.add(new THREE.Vector3().fromBufferAttribute(n, i + k));
    expect(s.dot(f)).toBeGreaterThan(0);
  }
}

describe('PartBuilder.bevelBox (P7-235)', () => {
  const cases: Array<[V3, Bevel]> = [
    [[0.9, 1.7, 0.7], { r: 0.015 }],
    [[0.9, 0.2, 0.7], { axis: 'x', r: [0, 0, 0.04, 0], seg: 4 }],
    [[0.8, 1.5, 0.45], { axis: 'x', r: [0, 0, 0.03, 0.03], seg: 5 }],
    [[0.3, 0.2, 0.1], { axis: 'z', r: 0.02, seg: 3 }],
    [[0.2, 0.2, 0.2], { r: 0.1, seg: 6 }],
  ];

  it('keeps the box size and faces out on every axis', () => {
    for (const [size, bevel] of cases) {
      const g = bevelBoxGeometry(size, bevel);
      g.computeBoundingBox();
      const bb = g.boundingBox as THREE.Box3;
      const got = bb.getSize(new THREE.Vector3());
      expect(got.x).toBeCloseTo(size[0], 5);
      expect(got.y).toBeCloseTo(size[1], 5);
      expect(got.z).toBeCloseTo(size[2], 5);
      expect(bb.getCenter(new THREE.Vector3()).length()).toBeLessThan(1e-6);
      checkOutward(g);
      g.dispose();
    }
  });

  it('cuts the edges it is asked to and leaves the others sharp', () => {
    // Axis x, only the top front edge (corner 2: +z, +y) rounded: the top back corner is still there, the top front is not.
    const g = bevelBoxGeometry([1, 1, 1], { axis: 'x', r: [0, 0, 0.2, 0], seg: 4 });
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    let back = false;
    let front = false;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i) - 0.5) < 1e-6 && Math.abs(p.getZ(i) + 0.5) < 1e-6) back = true;
      if (Math.abs(p.getY(i) - 0.5) < 1e-6 && Math.abs(p.getZ(i) - 0.5) < 1e-6) front = true;
    }
    expect(back).toBe(true);
    expect(front).toBe(false);
    g.dispose();
  });

  it('costs 4 triangles per profile edge (a chamfered box is 32)', () => {
    const g = bevelBoxGeometry([1, 1, 1], { r: 0.05 });
    expect(g.getAttribute('position').count / 3).toBe(32);
    const r = bevelBoxGeometry([1, 1, 1], { r: 0.05, seg: 4 });
    expect(r.getAttribute('position').count / 3).toBe(4 * 20);
    g.dispose();
    r.dispose();
  });

  it('goes through the builder like any part (colour, transform, surface merge)', () => {
    const b = new PartBuilder();
    b.bevelBox('enamel', 0xff0000, [0.4, 0.6, 0.3], { r: 0.02 }, { at: [0, 0.3, 0] });
    b.box('enamel', 0x00ff00, [0.1, 0.1, 0.1], { at: [0, 0.65, 0] });
    const built = b.build();
    const g = built.get('enamel') as THREE.BufferGeometry;
    g.computeBoundingBox();
    expect((g.boundingBox as THREE.Box3).min.y).toBeCloseTo(0, 5);
    expect((g.boundingBox as THREE.Box3).max.y).toBeCloseTo(0.7, 5);
    expect(g.getAttribute('color')).toBeTruthy();
  });
});

describe('chamferBoxGeometry (P7-245)', () => {
  it('chamfers all twelve edges of a brick in 44 outward triangles inside its box', () => {
    const g = chamferBoxGeometry([0.21, 0.065, 0.1], 0.006);
    expect((g.getAttribute('position') as THREE.BufferAttribute).count / 3).toBe(44);
    checkOutward(g);
    g.computeBoundingBox();
    const bb = g.boundingBox as THREE.Box3;
    expect(bb.max.x).toBeCloseTo(0.105, 6);
    expect(bb.min.y).toBeCloseTo(-0.0325, 6);
    expect(bb.max.z).toBeCloseTo(0.05, 6);
  });
});

describe('planarUv (P7-299)', () => {
  it('maps each face of a rounded box by world position, one tile per tileMeters', async () => {
    const { planarUv } = await import('./geom');
    const g = bevelBoxGeometry([1.5, 1.2, 1.4], { axis: 'y', r: 0.16, seg: 4 });
    g.translate(13, 0.8, 0.8);
    planarUv(g, 0.8);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    expect(uv.count).toBe(p.count);
    let side = 0;
    let top = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < p.count; t += 3) {
      a.fromBufferAttribute(p, t);
      b.fromBufferAttribute(p, t + 1);
      c.fromBufferAttribute(p, t + 2);
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      for (let k = t; k < t + 3; k++) {
        expect(Number.isFinite(uv.getX(k)) && Number.isFinite(uv.getY(k))).toBe(true);
        // The flat north face (normal +z) takes (x, y) / tile, the top cap (normal +y) (x, z) / tile.
        if (n.z > 0.99) {
          expect(uv.getX(k)).toBeCloseTo(p.getX(k) / 0.8, 5);
          expect(uv.getY(k)).toBeCloseTo(p.getY(k) / 0.8, 5);
          side++;
        }
        if (n.y > 0.99) {
          expect(uv.getX(k)).toBeCloseTo(p.getX(k) / 0.8, 5);
          expect(uv.getY(k)).toBeCloseTo(p.getZ(k) / 0.8, 5);
          top++;
        }
      }
    }
    expect(side).toBeGreaterThan(0);
    expect(top).toBeGreaterThan(0);
  });
});
