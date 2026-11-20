import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COSMETIC_MAKERS, haoriLeaf, type CosmeticId } from './cosmetics';
import { bandanaPrintTexture, FEDORA, HARU_SOCKET_AT } from './cosmeticsCh2';
import { AVIATORS, lensEdge } from './sunglasses';

/**
 * P7-002 / P7-102: the cosmetics matched to their wardrobe icons stay one draw call each and inside a small triangle
 * budget, and keep the marks the icons ask for (gold links, mixed pull tabs, the capsule's red string, the bandana's white
 * print, the scarf's hanging ends, the fedora's size, the aviators' teardrop, Tetsu's leaf print).
 */
const meshesOf = (id: CosmeticId): THREE.Mesh[] => {
  const c = COSMETIC_MAKERS[id]();
  const out: THREE.Mesh[] = [];
  c.object.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
};
const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** Distinct vertex colours (rounded) of a mesh. */
const colours = (g: THREE.BufferGeometry): Set<string> => {
  const c = g.getAttribute('color');
  const out = new Set<string>();
  for (let i = 0; i < c.count; i++) out.add([c.getX(i), c.getY(i), c.getZ(i)].map((x) => Math.round(x * 20)).join(','));
  return out;
};

describe('cosmetics matched to the wardrobe icons (P7-002, P7-102)', () => {
  const BUDGET: Array<[CosmeticId, number]> = [
    ['chain', 5000],
    ['silverChain', 5000],
    ['capsule', 2500],
    ['bandanaRed', 14000],
    ['hachimaki', 11000],
    ['scarfKnit', 12000],
    ['fedora', 8000],
    ['aviatorsGold', 8000],
    ['silentBell', 6000],
    ['haori', 30000],
    ['haoriGinko', 30000],
    // P7-147: the foil tooth's crown (icon_foil_tooth).
    ['foilTooth', 1200],
  ];

  it('each is one mesh (one draw call) inside its triangle budget', () => {
    for (const [id, cap] of BUDGET) {
      const ms = meshesOf(id);
      expect(ms.length, id).toBe(1);
      expect(tris(ms[0]!.geometry), id).toBeLessThan(cap);
    }
  });

  it('the gold chain is gold; Gonzo\'s pull tabs mix aluminium and gold', () => {
    const gold = meshesOf('chain')[0]!.material as THREE.MeshStandardMaterial;
    expect(gold.color.getHex()).toBe(new THREE.Color(0xd9a82a).getHex());
    const tabs = colours(meshesOf('silverChain')[0]!.geometry);
    const list = [...tabs].map((k) => k.split(',').map(Number));
    expect(list.some(([r, , b]) => r! > b! + 3)).toBe(true);
    expect(list.some(([r, , b]) => Math.abs(r! - b!) <= 2)).toBe(true);
  });

  it('the capsule is brass with a red string', () => {
    const list = [...colours(meshesOf('capsule')[0]!.geometry)].map((k) => k.split(',').map(Number));
    // Vertex colours are linear: the red string about (11, 0, 0), brass about (12, 6, 1) in twentieths.
    expect(list.some(([r, g, b]) => r! > 8 && g! < 2 && b! < 2)).toBe(true);
    expect(list.some(([r, g, b]) => r! > 8 && g! > 4 && b! < 3)).toBe(true);
  });

  it('the bandana carries a white print on red', () => {
    const t = bandanaPrintTexture();
    const d = t.image.data as Uint8Array;
    let white = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 1]! > 180) white++;
    const share = white / (d.length / 4);
    expect(share).toBeGreaterThan(0.06);
    expect(share).toBeLessThan(0.4);
    const m = meshesOf('bandanaRed')[0]!;
    expect((m.material as THREE.MeshStandardMaterial).map).toBe(t);
    expect(m.geometry.getAttribute('uv')).toBeTruthy();
  });

  it('the scarf ends hang below the wrap and stay a finger above the floor', () => {
    const g = meshesOf('scarfKnit')[0]!.geometry;
    const pa = g.getAttribute('position');
    let low = Infinity;
    for (let i = 0; i < pa.count; i++) low = Math.min(low, pa.getY(i) + HARU_SOCKET_AT.neck[1]);
    expect(low).toBeGreaterThan(0.004);
    expect(low).toBeLessThan(0.02);
  });

  it('the fedora is the bigger cut, its brim wider than its crown', () => {
    expect(FEDORA.crown.rx).toBeGreaterThan(0.0101);
    expect(FEDORA.brim.rxF / FEDORA.crown.rx).toBeGreaterThan(1.9);
  });

  it('the aviators are teardrops, flatter on top', () => {
    expect(lensEdge(-Math.PI / 4, AVIATORS)).toBeGreaterThan(lensEdge(Math.PI / 2, AVIATORS) * 1.5);
  });

  it('Tetsu\'s haori print covers some, not most, of the cloth', () => {
    let dark = 0;
    let n = 0;
    for (let s = -0.06; s < 0.06; s += 0.001) {
      for (let z = -0.08; z < 0.04; z += 0.001) {
        n++;
        if (haoriLeaf(s, z) > 0.5) dark++;
      }
    }
    expect(dark / n).toBeGreaterThan(0.08);
    expect(dark / n).toBeLessThan(0.4);
  });
});
