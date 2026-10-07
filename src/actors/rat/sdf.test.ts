import { describe, expect, it } from 'vitest';
import { ellipsoid, polygonize, roundCone, smin } from './sdf';

describe('sdf', () => {
  it('ellipsoid is zero on its surface, negative inside, positive outside', () => {
    const f = ellipsoid([0, 0, 0], [0.04, 0.02, 0.06]);
    expect(Math.abs(f(0.04, 0, 0))).toBeLessThan(1e-9);
    expect(Math.abs(f(0, 0, -0.06))).toBeLessThan(1e-9);
    expect(f(0, 0, 0)).toBeLessThan(0);
    expect(f(0.1, 0, 0)).toBeGreaterThan(0);
  });

  it('round cone has the end radii on its axis', () => {
    const f = roundCone([0, 0, 0], [0, 0, 0.1], 0.02, 0.005);
    expect(f(0.02, 0, 0)).toBeCloseTo(0, 6);
    expect(f(0, 0, 0.105)).toBeCloseTo(0, 6);
    expect(f(0, 0, 0.05)).toBeLessThan(0);
    expect(f(0.05, 0, 0.05)).toBeGreaterThan(0);
  });

  it('smin blends two shapes and never exceeds the plain minimum', () => {
    expect(smin(0.01, 0.5, 0.02)).toBe(0.01);
    expect(smin(0.01, 0.012, 0.02)).toBeLessThan(0.01);
  });

  it('meshes a sphere: closed, outward winding, normals unit length and radial', () => {
    const r = 0.03;
    const f = ellipsoid([0, 0, 0], [r, r, r]);
    const m = polygonize(f, { min: [-0.04, -0.04, -0.04], max: [0.04, 0.04, 0.04], cell: 0.002 });
    const vc = m.positions.length / 3;
    expect(vc).toBeGreaterThan(500);
    for (let v = 0; v < vc; v++) {
      const x = m.positions[v * 3]!;
      const y = m.positions[v * 3 + 1]!;
      const z = m.positions[v * 3 + 2]!;
      expect(Math.hypot(x, y, z)).toBeCloseTo(r, 3);
      const nl = Math.hypot(m.normals[v * 3]!, m.normals[v * 3 + 1]!, m.normals[v * 3 + 2]!);
      expect(nl).toBeCloseTo(1, 4);
      const dot = (m.normals[v * 3]! * x + m.normals[v * 3 + 1]! * y + m.normals[v * 3 + 2]! * z) / r;
      expect(dot).toBeGreaterThan(0.99);
    }
    // Every triangle faces outward and every edge is shared by exactly two triangles (watertight).
    const edges = new Map<string, number>();
    for (let t = 0; t < m.indices.length; t += 3) {
      const a = m.indices[t]!;
      const b = m.indices[t + 1]!;
      const c = m.indices[t + 2]!;
      const ux = m.positions[b * 3]! - m.positions[a * 3]!;
      const uy = m.positions[b * 3 + 1]! - m.positions[a * 3 + 1]!;
      const uz = m.positions[b * 3 + 2]! - m.positions[a * 3 + 2]!;
      const wx = m.positions[c * 3]! - m.positions[a * 3]!;
      const wy = m.positions[c * 3 + 1]! - m.positions[a * 3 + 1]!;
      const wz = m.positions[c * 3 + 2]! - m.positions[a * 3 + 2]!;
      const nx = uy * wz - uz * wy;
      const ny = uz * wx - ux * wz;
      const nz = ux * wy - uy * wx;
      const cx = m.positions[a * 3]! + m.positions[b * 3]! + m.positions[c * 3]!;
      const cy = m.positions[a * 3 + 1]! + m.positions[b * 3 + 1]! + m.positions[c * 3 + 1]!;
      const cz = m.positions[a * 3 + 2]! + m.positions[b * 3 + 2]! + m.positions[c * 3 + 2]!;
      expect(nx * cx + ny * cy + nz * cz).toBeGreaterThan(0);
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
        const key = p < q ? `${p}_${q}` : `${q}_${p}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    for (const n of edges.values()) expect(n).toBe(2);
  });

  it('leaping along sample lines gives the same mesh as sampling every point (safe 0 means no leaps)', () => {
    const f = (x: number, y: number, z: number): number => smin(ellipsoid([0, 0, 0], [0.03, 0.02, 0.04])(x, y, z), roundCone([0.02, 0, 0], [0.05, 0, 0.03], 0.01, 0.004)(x, y, z), 0.01);
    const o = { min: [-0.05, -0.04, -0.06] as const, max: [0.07, 0.04, 0.06] as const, cell: 0.002 };
    const a = polygonize(f, o);
    const b = polygonize(f, { ...o, safe: 0 });
    expect(a.positions.length).toBe(b.positions.length);
    expect(a.indices.length).toBe(b.indices.length);
  });
});
