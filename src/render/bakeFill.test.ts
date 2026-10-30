import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { addBakeFill, bakeBudgetOf, bakeFillOf, bakeTessOf, layoutHash } from './bakeData';
import { BAKE_LOOK } from './bake';
import { computeBake, fillValue, regionTraceLights } from './bakeTrace';
import { collectRegionLights } from '../systems/lightSources';

/** A 2 m floor and a wall (bake targets) with a lamp in one corner. */
function scene(): { root: THREE.Group; lamp: THREE.PointLight } {
  const root = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x808080 }));
  floor.userData['bake'] = 'target';
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, -1), new THREE.MeshLambertMaterial({ color: 0x884422 }));
  wall.userData['bake'] = 'target';
  const lamp = new THREE.PointLight(0xffaa66, 2, 3, 1.7);
  lamp.position.set(0.8, 0.6, 0.8);
  root.add(floor, wall, lamp);
  return { root, lamp };
}

const FILL = { color: 0x9fd4d0, intensity: 1.2, distance: 1.8, decay: 1.7 };

describe('bake fills (P2B-104)', () => {
  it('a fill value renders like a real light of the same irradiance (the shader curve inverted)', () => {
    const max = 0.11;
    for (const e of [0.01, 0.2, 1, 3]) {
      const v = fillValue(e, max);
      const rendered = max * BAKE_LOOK.bounceGain * Math.pow(v / max, BAKE_LOOK.bouncePow / 2);
      expect(rendered).toBeCloseTo(e, 6);
    }
    expect(fillValue(0, max)).toBe(0);
  });

  it('is no light: the light gem never sees it, the bake does, and the layout hash follows every number of it', () => {
    const s = scene();
    const base = layoutHash(s.root).hash;
    const marker = addBakeFill(s.root, [-0.5, 0.3, -0.6], FILL);
    expect(bakeFillOf(marker)).toEqual(FILL);
    expect(collectRegionLights(s.root)).toHaveLength(1);
    const lights = regionTraceLights(s.root, [], 1);
    expect(lights.map((l) => !!l.fill)).toEqual([false, true]);
    const withFill = layoutHash(s.root).hash;
    expect(withFill).not.toBe(base);
    marker.userData['bakeFill'] = { ...FILL, intensity: 1.3 };
    expect(layoutHash(s.root).hash).not.toBe(withFill);
  });

  it('lights the baked vertices near it and leaves the bounce scale (bounceMax) to the bounce', async () => {
    const plain = scene();
    const a = await computeBake(plain.root, regionTraceLights(plain.root, [], 1), { region: 'test', time: 'night' });
    const lit = scene();
    addBakeFill(lit.root, [-0.6, 0.3, -0.6], FILL);
    const b = await computeBake(lit.root, regionTraceLights(lit.root, [], 1), { region: 'test', time: 'night' });
    // Only the bounce sets it (the fill moves the adaptive splits, so the sampled vertices differ a little).
    expect(Math.abs(b.header.bounceMax / a.header.bounceMax - 1)).toBeLessThan(0.05);
    expect(b.stats.lights).toBe(2);
    // The mean bounce byte rises (the fill), the AO stays.
    const mean = (x: Uint8Array, c: number): number => {
      let s = 0;
      for (let i = c; i < x.length; i += 4) s += x[i] ?? 0;
      return s / (x.length / 4);
    };
    expect(mean(b.rgba, 1)).toBeGreaterThan(mean(a.rgba, 1) + 5);
    expect(Math.abs(mean(b.rgba, 3) - mean(a.rgba, 3))).toBeLessThan(3);
  });
});

describe('per target bake density (P2B-021)', () => {
  it('a target without bakeTess keeps the hash; a set one changes it and makes fewer splits', async () => {
    const s = scene();
    const base = layoutHash(s.root).hash;
    const floor = s.root.children[0] as THREE.Mesh;
    expect(bakeTessOf(floor)).toBe(0.5);
    floor.userData['bakeTess'] = 1.5;
    expect(bakeTessOf(floor)).toBe(1.5);
    expect(layoutHash(s.root).hash).not.toBe(base);
    const coarse = await computeBake(s.root, regionTraceLights(s.root, [], 1), { region: 'test', time: 'night' });
    const fine = scene();
    const f = await computeBake(fine.root, regionTraceLights(fine.root, [], 1), { region: 'test', time: 'night' });
    expect(coarse.stats.addedTriangles).toBeLessThan(f.stats.addedTriangles);
  });
});

describe('per group bake budget (P5-056)', () => {
  it('a set budget changes the hash; a group adds at most its max (base and rounds), the others refine as before', async () => {
    const s = scene();
    const base = layoutHash(s.root).hash;
    const [floor, wall] = s.root.children as [THREE.Mesh, THREE.Mesh];
    expect(bakeBudgetOf(floor)).toBeNull();
    const free = await computeBake(s.root, regionTraceLights(s.root, [], 1), { region: 'test', time: 'night' });
    floor.name = 'floor';
    wall.name = 'wall';
    floor.userData['bakeBudget'] = { group: 'g', max: 40 };
    expect(bakeBudgetOf(floor)).toEqual({ group: 'g', max: 40 });
    expect(layoutHash(s.root).hash).not.toBe(base);
    const capped = await computeBake(s.root, regionTraceLights(s.root, [], 1), { region: 'test', time: 'night' });
    expect(capped.stats.addedTriangles).toBeLessThan(free.stats.addedTriangles);
    // The capped floor gets fewer vertices; the wall (no group) splits exactly as before.
    const verts = (out: typeof free, i: number): number => out.header.meshes[i]?.verts ?? 0;
    expect(verts(capped, 0)).toBeLessThan(verts(free, 0));
    expect(verts(capped, 1)).toBe(verts(free, 1));
  });
});

describe('bakeSkip (P4-021)', () => {
  it('a light with userData.bakeSkip is left out of the bake, the gem still sees it', () => {
    const root = new THREE.Group();
    const a = new THREE.PointLight(0xffffff, 5, 4, 1.5);
    const b = new THREE.PointLight(0xffffff, 6, 4, 1.5);
    b.position.set(1, 0, 0);
    b.userData['bakeSkip'] = true;
    root.add(a, b);
    expect(regionTraceLights(root, [], 1).length).toBe(1);
    expect(collectRegionLights(root).length).toBe(2);
  });
});
