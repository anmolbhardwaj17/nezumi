import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Image_IDS, Texture_IDS } from '../assets/ids.generated';
import { DECAL_MATERIALS, TEXTURE_MATERIALS, materialFor, tileMeters, wetSpecFor } from './materials';

describe('materials table (src/data/materials.json)', () => {
  it('has an entry for every texture id, so a new texture cannot ship without a world scale', () => {
    for (const id of Texture_IDS) {
      const m = TEXTURE_MATERIALS[id];
      expect(m, id).toBeDefined();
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
      expect(d, id).toBeDefined();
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
