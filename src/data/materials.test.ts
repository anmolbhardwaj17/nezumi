import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Image_IDS, Texture_IDS } from '../assets/ids.generated';
import { SurfaceKit } from '../world/prefabs/geom';
import { roughUniforms } from '../render/roughness';
import { DECAL_MATERIALS, DEFAULT_NORMAL_SCALE, TEXTURE_MATERIALS, materialFor, tileMeters, wetSpecFor } from './materials';

// SurfaceKit asks the registry for textures; in Node every id gets a plain texture and a normal map, as a delivered file would.
vi.mock('../assets/registry', () => ({
  getTexture: () => new THREE.Texture(),
  getNormalTexture: () => new THREE.Texture(),
  hasPackedRoughness: () => true,
  releaseTexture: () => undefined,
}));

describe('materials table (src/data/materials.json)', () => {
  it('has an entry for every texture id, so a new texture cannot ship without a world scale', () => {
    for (const id of Texture_IDS) {
      const m = TEXTURE_MATERIALS[id];
      // A new texture request needs a row here too: `npm run assets:sync` prints a starter entry (harness/bin/assetwiring.mjs).
      expect(m, `${id}: add it under "textures" in src/data/materials.json (tile, roughness, metalness, wet, normalScale, note)`).toBeDefined();
      // Rat scale (STYLE_BIBLE): a repeat covers a few centimeters (burlap, mosaic) up to about 1.5 m (ground) and 2 m (shrine slabs).
      expect(m.tile, `${id} tile`).toBeGreaterThanOrEqual(0.1);
      expect(m.tile, `${id} tile`).toBeLessThanOrEqual(2.0);
      expect(m.roughness).toBeGreaterThan(0);
      expect(m.roughness).toBeLessThanOrEqual(1);
      expect(m.normalScale).toBeGreaterThanOrEqual(0);
      expect(m.normalScale).toBeLessThanOrEqual(1);
    }
  });

  it('has no entries for ids that do not exist', () => {
    for (const id of Object.keys(TEXTURE_MATERIALS)) expect(Texture_IDS as readonly string[], id).toContain(id);
    for (const id of Object.keys(DECAL_MATERIALS)) expect(Image_IDS as readonly string[], id).toContain(id);
  });

  it('has a real size and a surface for every decal id', () => {
    for (const id of Image_IDS.filter((i) => i.startsWith('decal_'))) {
      const d = DECAL_MATERIALS[id];
      expect(d, `${id}: add it under "decals" in src/data/materials.json (size in meters, surface ground or wall, roughness, note)`).toBeDefined();
      expect(d?.size ?? 0).toBeGreaterThan(0.03);
      expect(d?.size ?? 9).toBeLessThanOrEqual(1.5); // a trail of 27 cm human shoe prints needs about 1.2 m
      expect(['ground', 'wall']).toContain(d?.surface);
    }
  });

  it('ground textures are 1 to 1.5 m per tile (P1-005 note: 0.6 m made concrete read as fine grit)', () => {
    expect(tileMeters('tex_concrete_wet')).toBeGreaterThanOrEqual(1);
    expect(tileMeters('tex_concrete_wet')).toBeLessThanOrEqual(1.5);
    expect(tileMeters('tex_asphalt_wet')).toBeGreaterThanOrEqual(1);
  });

  it('wet specs exist only for wettable surfaces and darken them', () => {
    expect(wetSpecFor('tex_asphalt_wet')?.wetRoughness).toBeLessThan(materialFor('tex_asphalt_wet').roughness);
    expect(wetSpecFor('tex_tatami')).toBeNull();
    expect(wetSpecFor('tex_cardboard')?.darken).toBeLessThan(1);
  });
});

describe('regions take scale from the table', () => {
  const files = [
    ...['test_street', 'test_room', 'test_course', 'rat_lab'].map((n) => [n, readFileSync(`src/world/regions/${n}.ts`, 'utf8')] as const),
    ['ramen_kitchen', readFileSync('src/world/regions/ramen_kitchen/index.ts', 'utf8')] as const,
    ['shotengai', readFileSync('src/world/regions/shotengai/index.ts', 'utf8')] as const,
  ];

  it('every region that tiles a texture asks the table for the tile size', () => {
    for (const [name, src] of files) expect(/tileOf\(|tileForMaterial\(/.test(src), name).toBe(true);
  });

  it('textured surfaces do not repeat roughness or metalness numbers that live in the table', () => {
    for (const [name, src] of files) {
      for (const m of src.match(/kit\.surface\(\{[^}]*texture:[^}]*\}/g) ?? []) {
        expect(/roughness|metalness/.test(m), `${name}: ${m}`).toBe(false);
      }
    }
  });
});

describe('normal map strength (P2-072, VERIFY.md rubric 16)', () => {
  it('SurfaceKit applies the table normalScale to every textured surface, or a per material override', () => {
    const kit = new SurfaceKit();
    for (const id of Texture_IDS) {
      const m = kit.surface({ texture: id });
      expect(m.normalMap, id).not.toBeNull();
      expect(m.normalScale.x, id).toBeCloseTo(materialFor(id).normalScale, 6);
      expect(m.normalScale.y, id).toBeCloseTo(materialFor(id).normalScale, 6);
      // P2B-008: every textured surface reads its roughness from the normal map's alpha, around the table's roughness.
      expect(roughUniforms(m)?.roughRef.value, id).toBeCloseTo(Math.max(0.02, materialFor(id).roughness), 6);
    }
    expect(kit.surface({ texture: 'tex_concrete_wet', normalScale: 0.05 }).normalScale.x).toBeCloseTo(0.05, 6);
    kit.dispose();
  });

  it('keeps normal maps subtle: the default is low, no texture goes above 0.5, ground textures stay at 0.3 or under', () => {
    expect(DEFAULT_NORMAL_SCALE).toBeLessThanOrEqual(0.3);
    for (const id of Texture_IDS) expect(materialFor(id).normalScale, id).toBeLessThanOrEqual(0.5);
    for (const id of ['tex_concrete_wet', 'tex_asphalt_wet', 'tex_tile_kitchen_grimy', 'tex_linoleum_konbini', 'tex_concrete_oily', 'tex_vinyl_koban_floor'] as const) {
      expect(materialFor(id).normalScale, id).toBeLessThanOrEqual(0.3);
    }
    // The den floor: faint bumps (Anmol 2026-10-08, purple and teal blotches with strong bumps).
    expect(materialFor('tex_concrete_wet').normalScale).toBeLessThanOrEqual(0.15);
  });

  it('ingest bakes new normal maps at the lower default and lets a request or a run change it', () => {
    const src = readFileSync('harness/bin/ingest.mjs', 'utf8');
    const m = /NORMAL_STRENGTH_DEFAULT = ([0-9.]+)/.exec(src);
    expect(Number(m?.[1])).toBeLessThanOrEqual(1.5);
    expect(src).toContain('target?.normalStrength');
    expect(src).toContain("args['normal-strength']");
  });
});
