import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RatModel, RAT_SHADOW_LOD } from '../actors/rat/ratModel';
import { HumanModel } from '../actors/human/humanModel';
import { CatModel } from '../actors/cat/catModel';
import { actorLodFar, clusterIndex, clusterLevel, farLevelNow, LOD_BAND, partKeys, setActorLodQuality, useDistanceLod, useShadowLod } from './lodIndex';

const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** Calls a mesh's shadow (or render) hooks the way three does for one draw and returns what the draw would use. */
function drawWith(mesh: THREE.Mesh, group: THREE.GeometryGroup | null, pass: 'shadow' | 'main', camera = new THREE.PerspectiveCamera()): { index: THREE.BufferAttribute | null; start: number; count: number } {
  const geo = mesh.geometry;
  const r = null as unknown as THREE.WebGLRenderer;
  const g = group as unknown as THREE.Group;
  const sc = null as unknown as THREE.Scene;
  if (pass === 'shadow') mesh.onBeforeShadow(r, sc, camera, camera, geo, null as unknown as THREE.Material, g);
  else mesh.onBeforeRender(r, null as unknown as THREE.Scene, camera, geo, null as unknown as THREE.Material, g);
  const out = { index: geo.index, start: group?.start ?? 0, count: group?.count ?? (geo.index?.count ?? 0) };
  if (pass === 'shadow') mesh.onAfterShadow(r, sc, camera, camera, geo, null as unknown as THREE.Material, g);
  else mesh.onAfterRender(r, null as unknown as THREE.Scene, camera, geo, null as unknown as THREE.Material, g);
  return out;
}

describe('clustered LOD index (P7-417, P7-391)', () => {
  it('a fine sphere keeps a closed coarse shell on its own vertices, no degenerate triangles', () => {
    const g = new THREE.SphereGeometry(0.05, 64, 48);
    const ci = clusterIndex(g.getAttribute('position').array, g.index!.array, { cell: 0.01, normals: g.getAttribute('normal').array });
    expect(ci.length % 3).toBe(0);
    expect(ci.length / 3).toBeLessThan(tris(g) / 4);
    expect(ci.length / 3).toBeGreaterThan(50);
    const n = g.getAttribute('position').count;
    for (let i = 0; i < ci.length; i += 3) {
      expect(ci[i]! < n && ci[i + 1]! < n && ci[i + 2]! < n).toBe(true);
      expect(ci[i] !== ci[i + 1] && ci[i + 1] !== ci[i + 2] && ci[i] !== ci[i + 2]).toBe(true);
    }
    // The coarse shell's bounds stay within a cell of the sphere's.
    const c = new THREE.BufferGeometry();
    c.setAttribute('position', g.getAttribute('position'));
    c.setIndex(new THREE.BufferAttribute(ci, 1));
    const used = new Set(ci);
    let rMin = Infinity;
    const p = g.getAttribute('position');
    for (const v of used) rMin = Math.min(rMin, Math.hypot(p.getX(v), p.getY(v), p.getZ(v)));
    expect(rMin).toBeGreaterThan(0.05 - 1e-6);
  });

  it('the two faces of a thin sheet never merge into one cluster (normal buckets)', () => {
    // Two 4 cm squares 0.5 mm apart in the middle of one grid layer, facing away from each other, each a 16 x 16 grid.
    const front = new THREE.PlaneGeometry(0.04, 0.04, 16, 16).translate(0, 0, 0.0027);
    const back = new THREE.PlaneGeometry(0.04, 0.04, 16, 16).rotateY(Math.PI).translate(0, 0, 0.0022);
    const pos = new Float32Array([...front.getAttribute('position').array, ...back.getAttribute('position').array]);
    const nor = new Float32Array([...front.getAttribute('normal').array, ...back.getAttribute('normal').array]);
    const nf = front.getAttribute('position').count;
    const idx = new Uint32Array([...front.index!.array, ...Array.from(back.index!.array, (i) => i + nf)]);
    const sides = (ci: Uint32Array): { f: number; b: number; mixed: number } => {
      const o = { f: 0, b: 0, mixed: 0 };
      for (let i = 0; i < ci.length; i += 3) {
        const k = (ci[i]! < nf ? 1 : 0) + (ci[i + 1]! < nf ? 1 : 0) + (ci[i + 2]! < nf ? 1 : 0);
        if (k === 3) o.f++;
        else if (k === 0) o.b++;
        else o.mixed++;
      }
      return o;
    };
    const withN = sides(clusterIndex(pos, idx, { cell: 0.005, normals: nor }));
    expect(withN.f).toBeGreaterThan(20);
    expect(withN.b).toBeGreaterThan(20);
    expect(withN.mixed).toBe(0);
    // Without normals one cluster holds both faces: triangles draw on the other face's vertices (its normals).
    const without = sides(clusterIndex(pos, idx, { cell: 0.005 }));
    expect(without.mixed > 0 || without.f === 0 || without.b === 0).toBe(true);
  });

  it('a level clusters each group on its own and copies kept groups whole', () => {
    const g = new THREE.SphereGeometry(0.05, 48, 32);
    const n = g.index!.count;
    g.clearGroups();
    g.addGroup(0, n / 2, 0);
    g.addGroup(n / 2, n / 2, 1);
    const lv = clusterLevel(g, 0.01, [1])!;
    expect(lv.groups.length).toBe(2);
    expect(lv.groups[1]!.count).toBe(n / 2);
    expect(lv.groups[0]!.count).toBeLessThan(n / 6);
    expect(lv.groups[1]!.start).toBe(lv.groups[0]!.count);
    expect(Array.from(lv.index.array.slice(lv.groups[1]!.start, lv.groups[1]!.start + 6))).toEqual(Array.from(g.index!.array.slice(n / 2, n / 2 + 6)));
  });

  it('the shadow hook swaps the index for the first group, skips the rest and restores both', () => {
    const g = new THREE.SphereGeometry(0.05, 32, 24);
    const n = g.index!.count;
    g.addGroup(0, n - 300, 0);
    g.addGroup(n - 300, 300, 1);
    const mesh = new THREE.Mesh(g, [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]);
    const own = g.index;
    const idx = new THREE.BufferAttribute(clusterIndex(g.getAttribute('position').array, g.index!.array, { cell: 0.01 }), 1);
    useShadowLod(mesh, idx);
    const a = drawWith(mesh, g.groups[0]!, 'shadow');
    expect(a.index).toBe(idx);
    expect([a.start, a.count]).toEqual([0, idx.count]);
    const b = drawWith(mesh, g.groups[1]!, 'shadow');
    expect(b.count).toBeLessThan(0);
    expect(g.index).toBe(own);
    expect([g.groups[0]!.start, g.groups[0]!.count, g.groups[1]!.start, g.groups[1]!.count]).toEqual([0, n - 300, n - 300, 300]);
  });

  it('the far level draws only past its distance and only on Low and Medium', () => {
    const g = new THREE.SphereGeometry(0.05, 32, 24);
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    const lv = clusterLevel(g, 0.01)!;
    useDistanceLod(mesh, lv, () => actorLodFar(5));
    const cam = new THREE.PerspectiveCamera();
    setActorLodQuality('medium');
    cam.position.set(0, 0, 3);
    cam.updateMatrixWorld();
    expect(drawWith(mesh, null, 'main', cam).index).toBe(g.index);
    cam.position.set(0, 0, 8);
    cam.updateMatrixWorld();
    expect(drawWith(mesh, null, 'main', cam).index).toBe(lv.index);
    expect(g.index).not.toBe(lv.index);
    setActorLodQuality('high');
    expect(drawWith(mesh, null, 'main', cam).index).toBe(g.index);
    setActorLodQuality('medium');
  });

  it('the rat casts its fur through a 6 mm clustered index on Low and Medium (4 mm on High), and no eyes', () => {
    const m = new RatModel('haru');
    const g = m.mesh.geometry;
    const fur = g.groups[0]!;
    const sh = drawWith(m.mesh, fur, 'shadow');
    expect(sh.index).not.toBe(g.index);
    expect(sh.count / 3).toBeLessThan(fur.count / 3 / 6);
    expect(sh.count / 3).toBeGreaterThan(3000);
    expect(drawWith(m.mesh, g.groups[1]!, 'shadow').count).toBeLessThan(0);
    expect(m.mesh.frustumCulled).toBe(true);
    expect([RAT_SHADOW_LOD.cell, RAT_SHADOW_LOD.cellLow]).toEqual([0.004, 0.006]);
    // Every rat of one shape shares the index (one GPU buffer).
    const m2 = new RatModel('haru');
    expect(drawWith(m2.mesh, m2.mesh.geometry.groups[0]!, 'shadow').index).toBe(sh.index);
  });

  it('a human casts through a clustered index and is culled by a padded rest sphere', () => {
    const h = new HumanModel('officer');
    const g = h.mesh.geometry;
    const sh = drawWith(h.mesh, g.groups[0] ?? null, 'shadow');
    expect(sh.index).not.toBe(g.index);
    expect(sh.count / 3).toBeLessThan(tris(g) * 0.8);
    expect(h.mesh.frustumCulled).toBe(true);
    expect(h.mesh.boundingSphere!.radius).toBeGreaterThan(1.4);
  });

  it('P7-445: the far level switches with a band, so a camera hovering at the switch distance never flips it', () => {
    const h = LOD_BAND / 2;
    expect(farLevelNow(10 + h * 0.5, 10, false)).toBe(false);
    expect(farLevelNow(10 + h * 1.1, 10, false)).toBe(true);
    expect(farLevelNow(10 - h * 0.5, 10, true)).toBe(true);
    expect(farLevelNow(10 - h * 1.1, 10, true)).toBe(false);
    expect(farLevelNow(50, Infinity, true)).toBe(false);
    // Jitter of a few cm round the switch: one change, not one a frame.
    let far = false;
    let flips = 0;
    for (let i = 0; i < 200; i++) {
      const next = farLevelNow(10 + 0.05 * Math.sin(i * 0.7) + i * 0.002, 10, far);
      if (next !== far) flips++;
      far = next;
    }
    expect(flips).toBeLessThanOrEqual(1);
  });

  it('P7-445: a cat is culled by its padded rest sphere and casts a clustered coat with no eyes', () => {
    const c = new CatModel({ look: 'shiro' });
    const g = c.mesh.geometry;
    expect(c.mesh.frustumCulled).toBe(true);
    g.computeBoundingSphere();
    expect(c.mesh.boundingSphere!.radius).toBeCloseTo(g.boundingSphere!.radius * 2, 5);
    const fur = g.groups[0]!;
    const sh = drawWith(c.mesh, fur, 'shadow');
    expect(sh.index).not.toBe(g.index);
    // Shiro's coat of locks clusters less than a rat's fur: 40k to 28k on Low and Medium, 34k on High.
    expect(sh.count / 3).toBeLessThan(tris(g) * 0.9);
    expect(drawWith(c.mesh, g.groups[1]!, 'shadow').count).toBe(-1);
    // The main pass draws the whole coat.
    expect(drawWith(c.mesh, fur, 'main').index).toBe(g.index);
  });

  it('P7-445: part keys keep a layer 3 mm over another (a cap over the hair) out of the other layer\'s clusters', () => {
    const inner = new THREE.SphereGeometry(0.1, 48, 32);
    const outer = new THREE.SphereGeometry(0.103, 48, 32);
    const n = inner.getAttribute('position').count;
    const pos = new Float32Array(n * 6);
    pos.set(inner.getAttribute('position').array as Float32Array, 0);
    pos.set(outer.getAttribute('position').array as Float32Array, n * 3);
    const nor = new Float32Array(n * 6);
    nor.set(inner.getAttribute('normal').array as Float32Array, 0);
    nor.set(outer.getAttribute('normal').array as Float32Array, n * 3);
    const ii = inner.index!.array;
    const idx = new Uint32Array(ii.length * 2);
    for (let i = 0; i < ii.length; i++) {
      idx[i] = ii[i]!;
      idx[ii.length + i] = ii[i]! + n;
    }
    // Hair brown inside, a navy cap outside.
    const col = new Float32Array(n * 6);
    for (let v = 0; v < n * 2; v++) col.set(v < n ? [0.35, 0.22, 0.12] : [0.05, 0.06, 0.2], v * 3);
    const keys = partKeys(col);
    expect(new Set(keys).size).toBe(2);
    const mixed = (ci: Uint32Array): number => {
      let k = 0;
      for (let i = 0; i < ci.length; i += 3) if (new Set([ci[i]! < n, ci[i + 1]! < n, ci[i + 2]! < n]).size > 1) k++;
      return k;
    };
    expect(mixed(clusterIndex(pos, idx, { cell: 0.02, normals: nor }))).toBeGreaterThan(0);
    expect(mixed(clusterIndex(pos, idx, { cell: 0.02, normals: nor, keys }))).toBe(0);
  });
});
