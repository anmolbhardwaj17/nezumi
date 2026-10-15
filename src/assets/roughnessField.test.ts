import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import manifest from '../../public/assets/manifest.json';
import { TEXTURE_MATERIALS } from '../data/materials';
import type { TextureId } from './ids.generated';
import { ROUGHNESS_LEVELS, fieldStats, roughnessField, roughnessSpecFor } from './roughnessField';

vi.setConfig({ testTimeout: 30_000 });

/**
 * P2B-008: ingest.mjs packs a roughness field (made from the albedo) into the alpha of every texture's normal map. The pure
 * field, then the files of the Chapter 1 textures: the packed channel exists, its mean is inside the material's range,
 * floors vary (std over 0.04), and packing again gives the same bytes (re-running ingest is idempotent).
 */
const ROOT = path.resolve(__dirname, '..', '..');

/** Every texture id the Chapter 1 regions (den, ramen_kitchen, shotengai, back_alley, the den kitchen connector) build with. */
export const CHAPTER1_TEXTURES: TextureId[] = [
  'tex_asphalt_wet', 'tex_bamboo_mat', 'tex_burlap_climb', 'tex_cardboard', 'tex_concrete_oily', 'tex_concrete_soot', 'tex_concrete_wet',
  'tex_corrugated_metal', 'tex_drain_slime', 'tex_metal_rust', 'tex_paper_lantern', 'tex_red_lacquer', 'tex_sewer_brick_wet',
  'tex_shutter_painted', 'tex_steel_brushed', 'tex_styrofoam', 'tex_tatami', 'tex_tile_arcade_wet', 'tex_tile_kitchen_grimy', 'tex_wood_old',
];
/** The floors of those regions (den and alley concrete, kitchen and arcade tile, street asphalt, drain slime). */
const FLOORS: TextureId[] = ['tex_concrete_wet', 'tex_tile_kitchen_grimy', 'tex_tile_arcade_wet', 'tex_asphalt_wet', 'tex_drain_slime'];

type Entry = { path: string; normal?: string | null; normalAlpha?: string; kind?: string };
const images = manifest.images as unknown as Record<string, Entry>;

/** A tileable test image: horizontal luminance ramp with a dark grid (grout). */
function grid(w: number): Uint8Array {
  const px = new Uint8Array(w * w * 4);
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const grout = x % 16 === 0 || y % 16 === 0;
      const l = grout ? 30 : 90 + Math.round((140 * Math.sin((x / w) * Math.PI)) ** 2 / 140);
      px.set([l, l, l, 255], (y * w + x) * 4);
    }
  return px;
}

describe('roughnessField (pure)', () => {
  const spec = roughnessSpecFor({ roughness: 0.7, roughnessRange: [0.4, 0.95], roughnessContrast: 1.2, roughnessEdge: 0.3 });

  it('keeps the material roughness as its mean, inside the range, quantised', () => {
    const f = roughnessField(grid(128), 128, 128, spec);
    const st = fieldStats(f);
    expect(Math.abs(st.mean - 0.7)).toBeLessThan(0.02);
    expect(st.std).toBeGreaterThan(0.04);
    const levels = new Set(f);
    expect(levels.size).toBeLessThanOrEqual(ROUGHNESS_LEVELS);
    for (const b of levels) {
      expect(b / 255).toBeGreaterThanOrEqual(0.4 - 0.003);
      expect(b / 255).toBeLessThanOrEqual(0.95 + 0.003);
    }
  });

  it('is deterministic, and invert turns bright texels smooth', () => {
    const img = grid(64);
    const a = roughnessField(img, 64, 64, spec);
    expect(Array.from(roughnessField(img, 64, 64, spec))).toEqual(Array.from(a));
    const inv = roughnessField(img, 64, 64, { ...spec, invert: true, edge: 0 });
    const plain = roughnessField(img, 64, 64, { ...spec, edge: 0 });
    // Texel (8, 8) is bright tile, (0, 8) grout: plain makes the bright texel the rougher one, invert the smoother one.
    expect(plain[8 * 64 + 32]!).toBeGreaterThan(plain[8 * 64]!);
    expect(inv[8 * 64 + 32]!).toBeLessThan(inv[8 * 64]!);
  });

  it('a flat image gives a flat field at the target', () => {
    const flat = new Uint8Array(32 * 32 * 4).fill(128);
    const st = fieldStats(roughnessField(flat, 32, 32, spec));
    expect(st.std).toBeLessThan(0.01);
    expect(Math.abs(st.mean - 0.7)).toBeLessThan(0.04);
  });

  it('defaults a range round the roughness when materials.json has none', () => {
    const d = roughnessSpecFor({ roughness: 0.5 });
    expect(d.range[0]).toBeCloseTo(0.35);
    expect(d.range[1]).toBeCloseTo(0.6);
    expect(d.target).toBe(0.5);
  });
});

describe('packed roughness in the Chapter 1 normal maps (ingest.mjs)', () => {
  it.each(CHAPTER1_TEXTURES)('%s: manifest, packed alpha chunk, mean in range', async (id) => {
    const e = images[id];
    expect(e?.normal, `${id} has no delivered normal map`).toBeTruthy();
    expect(e?.normalAlpha, `${id}: run node harness/bin/ingest.mjs --roughness --id ${id}`).toBe('roughness');
    const file = path.join(ROOT, 'public', e!.normal!);
    const buf = fs.readFileSync(file);
    expect(buf.includes(Buffer.from('ALPH')), `${id}: no alpha chunk`).toBe(true);
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const alpha = new Uint8Array(info.width * info.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]!;
    const st = fieldStats(alpha);
    const spec = roughnessSpecFor(TEXTURE_MATERIALS[id]);
    expect(st.mean).toBeGreaterThanOrEqual(spec.range[0]);
    expect(st.mean).toBeLessThanOrEqual(spec.range[1]);
    if (FLOORS.includes(id)) expect(st.std, `${id} floor roughness is too even`).toBeGreaterThan(0.04);
  });

  it.each(FLOORS)('%s: packing again from the delivered albedo gives the same bytes', async (id) => {
    const { packAlpha } = (await import(pathToFileURL(path.join(ROOT, 'harness', 'bin', 'webpalpha.mjs')).href)) as {
      packAlpha: (webp: Buffer, alpha: Uint8Array, s: typeof sharp) => Promise<Buffer>;
    };
    const e = images[id]!;
    const { data, info } = await sharp(path.join(ROOT, 'public', e.path)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const field = roughnessField(new Uint8Array(data), info.width, info.height, roughnessSpecFor(TEXTURE_MATERIALS[id]));
    const now = fs.readFileSync(path.join(ROOT, 'public', e.normal!));
    const again = await packAlpha(now, field, sharp);
    expect(Buffer.compare(again as unknown as Uint8Array, now as unknown as Uint8Array) === 0, `${id}: the packed field is stale, run node harness/bin/ingest.mjs --roughness --id ${id}`).toBe(true);
  });
});
