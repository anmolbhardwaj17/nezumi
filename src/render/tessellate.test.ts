import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { tessellate } from './tessellate';

/** Triangles of a geometry as world positions. */
function tris(g: THREE.BufferGeometry): THREE.Vector3[][] {
  const p = g.getAttribute('position');
  const idx = g.index;
  const out: THREE.Vector3[][] = [];
  const n = idx ? idx.count : p.count;
  for (let t = 0; t < n; t += 3) out.push([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, idx ? idx.getX(t + k) : t + k)));
  return out;
}
const area = (g: THREE.BufferGeometry): number => tris(g).reduce((s, [a, b, c]) => s + new THREE.Vector3().subVectors(b as THREE.Vector3, a as THREE.Vector3).cross(new THREE.Vector3().subVectors(c as THREE.Vector3, a as THREE.Vector3)).length() / 2, 0);

/** True when some vertex lies strictly inside some triangle edge (a T junction, which can open pinholes). */
function hasTJunction(g: THREE.BufferGeometry): boolean {
  const ts = tris(g);
  const pts = ts.flat();
  for (const t of ts)
    for (let e = 0; e < 3; e++) {
      const a = t[e] as THREE.Vector3;
      const b = t[(e + 1) % 3] as THREE.Vector3;
      const ab = new THREE.Vector3().subVectors(b, a);
      const len = ab.length();
      for (const p of pts) {
        const ap = new THREE.Vector3().subVectors(p, a);
        const s = ap.dot(ab) / (len * len);
        if (s <= 1e-6 || s >= 1 - 1e-6) continue;
        if (ap.clone().addScaledVector(ab, -s).length() < 1e-6) return true;
      }
    }
  return false;
}

describe('tessellate (P2B-004 spike, vertex bake density)', () => {
  it('splits a 1 m quad until every edge is short, keeps the area and opens no T junction', () => {
    const g = new THREE.PlaneGeometry(1, 1);
    const out = tessellate(g, 0.3);
    // (1 / 0.3) squared cells of 2 triangles is about 22; longest edge bisection stays within a few times that.
    expect(tris(out).length).toBeLessThanOrEqual(128);
    for (const [a, b, c] of tris(out)) {
      expect((a as THREE.Vector3).distanceTo(b as THREE.Vector3)).toBeLessThanOrEqual(0.3 + 1e-9);
      expect((b as THREE.Vector3).distanceTo(c as THREE.Vector3)).toBeLessThanOrEqual(0.3 + 1e-9);
      expect((c as THREE.Vector3).distanceTo(a as THREE.Vector3)).toBeLessThanOrEqual(0.3 + 1e-9);
    }
    expect(area(out)).toBeCloseTo(1, 6);
    expect(hasTJunction(out)).toBe(false);
  });

  it('leaves a long thin strip alone (a pipe keeps its own density; the bake density follows area)', () => {
    const g = new THREE.PlaneGeometry(2, 0.02);
    const out = tessellate(g, 0.25);
    expect(tris(out).length).toBe(2);
    expect(area(out)).toBeCloseTo(0.04, 6);
    expect(hasTJunction(out)).toBe(false);
  });

  it('a wide floor next to a thin skirting strip stays crack free', () => {
    // A 1 m floor quad and a 1 m x 2 cm strip sharing its edge: the floor's splits force the strip's shared edge.
    const floor = new THREE.PlaneGeometry(1, 1).toNonIndexed();
    const strip = new THREE.PlaneGeometry(1, 0.02).translate(0, 0.51, 0).toNonIndexed();
    const pos = new Float32Array([...(floor.getAttribute('position').array as Float32Array), ...(strip.getAttribute('position').array as Float32Array)]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const out = tessellate(g, 0.3);
    expect(area(out)).toBeCloseTo(1.02, 5);
    expect(hasTJunction(out)).toBe(false);
  });

  it('interpolates the other attributes (uv) at the new vertices', () => {
    const out = tessellate(new THREE.PlaneGeometry(1, 1), 0.6);
    const p = out.getAttribute('position');
    const uv = out.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(p.getX(i) + 0.5, 9);
      expect(uv.getY(i)).toBeCloseTo(p.getY(i) + 0.5, 9);
    }
  });
});
