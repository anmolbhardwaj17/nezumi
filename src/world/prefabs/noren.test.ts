import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createNoren, norenPanelGeometry } from './noren';
import { windOffset, windStateAt } from '../../render/wind';
import { SteamPool, steamLightAt, steamOrder, vanDerCorput } from './steam';
import { diningPixels, shojiPixels } from '../regions/shotengai/pixels';

describe('noren cloth and steam (P2-181)', () => {
  it('a panel is a finite folded grid hanging from its top, spread over its share of the picture', () => {
    const g = norenPanelGeometry(0.2, 0.47, 0.25, 0.5, 0.008, 1, 1, 0.11, 0.89);
    const p = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    let minY = Infinity;
    let maxY = -Infinity;
    let maxZ = 0;
    for (let i = 0; i < p.count; i++) {
      for (const v of [p.getX(i), p.getY(i), p.getZ(i)]) expect(Number.isFinite(v)).toBe(true);
      minY = Math.min(minY, p.getY(i));
      maxY = Math.max(maxY, p.getY(i));
      maxZ = Math.max(maxZ, Math.abs(p.getZ(i)));
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(uv.getX(i)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0.11 - 1e-9);
      expect(uv.getY(i)).toBeLessThanOrEqual(0.89 + 1e-9);
    }
    expect(maxY).toBeCloseTo(0, 6);
    expect(minY).toBeCloseTo(-0.47, 6);
    // Folds, but shallow (a cloth, not a ribbed panel).
    expect(maxZ).toBeGreaterThan(0.004);
    expect(maxZ).toBeLessThan(0.02);
    g.dispose();
  });

  it('a noren splits into panels with slits that add up to its width, in ONE mesh, each panel hinged on the rod (P2B-027)', () => {
    const mat = new THREE.MeshStandardMaterial();
    const n = createNoren(0.86, 0.47, mat, { panels: 4, gap: 0.012 });
    expect(n.panels).toBe(4);
    expect(n.group.children).toHaveLength(1);
    const box = new THREE.Box3().setFromObject(n.group);
    expect(box.max.x - box.min.x).toBeCloseTo(0.86, 2);
    // Every vertex carries its panel's hinge on the rod line (y 0) and a swing out of the cloth (+z).
    const piv = n.mesh.geometry.getAttribute('aWindPivot');
    const ax = n.mesh.geometry.getAttribute('aWindAxis');
    expect(new Set(Array.from({ length: piv.count }, (_, i) => piv.getX(i).toFixed(4))).size).toBe(4);
    for (let i = 0; i < piv.count; i += 37) {
      expect(piv.getY(i)).toBe(0);
      expect(ax.getZ(i)).toBeGreaterThan(0.5);
    }
    expect(n.pieces).toHaveLength(4);
    // The panels move by different amounts at one moment (each its own phase and stiffness).
    const s = windStateAt(12, 0.3, 7, false);
    const moves = n.pieces.map((p) => Math.hypot(...windOffset(p.hem, p.tag, s)));
    expect(new Set(moves.map((m) => m.toFixed(4))).size).toBe(4);
    n.dispose();
    mat.dispose();
  });

  it('P2B-027: a rod in the cloth mesh never sways', () => {
    const mat = new THREE.MeshStandardMaterial();
    const n = createNoren(0.86, 0.42, mat, { panels: 3, rod: { overhang: 0.05, wall: 0.06, uv: [0.03, 0.5] } });
    expect(n.pieces.filter((p) => p.kind === 'rod').every((p) => Math.hypot(...p.tag.axis) === 0)).toBe(true);
    expect(n.pieces.filter((p) => p.kind === 'noren')).toHaveLength(3);
    n.dispose();
    mat.dispose();
  });

  it('steam is one instanced draw of soft puffs; the paper pictures are their stated sizes', () => {
    const root = new THREE.Group();
    const s = new SteamPool(root, [{ id: 'noren', pos: [0, 1.5, 0], count: 14 }]);
    expect((s.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(14);
    s.update(3, 96, 'night', 'rain', [], 1, 1);
    expect(s.live).toBe(14);
    s.dispose();
    expect(root.children).toHaveLength(0);
    expect(shojiPixels(1, true)).toHaveLength(80 * 96 * 4);
    expect(diningPixels(1)).toHaveLength(128 * 224 * 4);
  });

  it('P2B-025: a capped pool draws a fair share of every emitter, phases spread evenly', () => {
    const order = steamOrder([16, 6, 2]);
    expect(order).toHaveLength(24);
    const first = order.slice(0, 12);
    const share = [0, 1, 2].map((e) => first.filter((o) => o.e === e).length);
    expect(share[0]).toBeGreaterThanOrEqual(7);
    expect(share[1]).toBeGreaterThanOrEqual(2);
    expect(share[2]).toBeGreaterThanOrEqual(1);
    // Any prefix of the puffs of one emitter keeps its phases spread over the whole life.
    const ph = [1, 2, 3, 4].map((i) => vanDerCorput(i)).sort();
    expect(ph).toEqual([0.125, 0.25, 0.5, 0.75]);
  });

  it('P2B-025: steam is lit by the lights near it (three falloff, spot cones), never a flat colour', () => {
    const lamp = { kind: 'point' as const, pos: [0, 2, 0] as [number, number, number], color: [1, 0.6, 0.3] as [number, number, number], intensity: 4, distance: 5, decay: 2 };
    const near = steamLightAt([0, 1, 0], [lamp], [1, 1, 1]);
    const far = steamLightAt([0, -1, 0], [lamp], [1, 1, 1]);
    expect(near[0]).toBeGreaterThan(far[0] * 4);
    expect(near[0]).toBeGreaterThan(near[2]); // warm lamp, warm steam
    // Out of range (past the cutoff) and out of a spot's cone: nothing.
    expect(steamLightAt([0, 8, 0], [lamp], [1, 1, 1])[0]).toBe(0);
    const spot = { ...lamp, kind: 'spot' as const, axis: [0, -1, 0] as [number, number, number], cosOuter: Math.cos(0.4), cosInner: Math.cos(0.3) };
    expect(steamLightAt([0, 1, 0], [spot], [1, 1, 1])[0]).toBeGreaterThan(0.1);
    expect(steamLightAt([1.5, 1.9, 0], [spot], [1, 1, 1])[0]).toBe(0);
  });
});
