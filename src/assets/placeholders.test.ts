import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Builds placeholder pixels for every texture id (about 2 s alone, shared by two tests); the default timeout in vite.config.ts
// tolerates a busy machine (P2-073 verifier, P2-093).
import { makePlaceholderPixels, parseHex, PLACEHOLDER_PATTERNS, type PlaceholderHint } from './placeholders';
import { AssetRegistry } from './registry';
import { PLACEHOLDER_HINTS, Texture_IDS, type TextureId } from './ids.generated';

interface Req {
  id: string;
  kind: string;
  placeholder: PlaceholderHint;
}
// Rigged models (kind model, P2-042) have no placeholder picture: the procedural human is their fallback.
const requests = (JSON.parse(readFileSync('harness/requests/assets.json', 'utf8')) as { requests: Req[] }).requests.filter((r) => r.kind !== 'model');
const textureReqs = requests.filter((r) => r.kind === 'texture');
// Every request's pixels are built once and shared by the tests that read them (P2-093: the file built all 64 twice).
const pixelCache = new Map<string, Uint8ClampedArray>();
const pixelsOf = (r: Req): Uint8ClampedArray => {
  let px = pixelCache.get(r.id);
  if (!px) pixelCache.set(r.id, (px = makePlaceholderPixels(r.id, r.placeholder)));
  return px;
};

describe('placeholders', () => {
  it('builds a placeholder for every texture id in harness/requests/assets.json', () => {
    expect(textureReqs.length).toBeGreaterThan(0);
    for (const r of textureReqs) {
      const px = pixelsOf(r);
      expect(px.length).toBe(128 * 128 * 4);
      expect(px[3]).toBe(255);
    }
  });

  it('ids.generated.ts is in sync with the requests (run npm run assets:sync)', () => {
    expect([...Texture_IDS].sort()).toEqual(textureReqs.map((r) => r.id).sort());
    for (const r of requests) expect(PLACEHOLDER_HINTS[r.id as TextureId]).toEqual(r.placeholder);
  });

  it('is deterministic per id and differs between ids', () => {
    const h: PlaceholderHint = { color: '#3a2a24', pattern: 'bricks', scale: 1 };
    expect(makePlaceholderPixels('a', h)).toEqual(makePlaceholderPixels('a', h));
    expect(makePlaceholderPixels('a', h)).not.toEqual(makePlaceholderPixels('b', h));
  });

  it('handles every pattern, unknown patterns and odd scales without throwing', () => {
    for (const pattern of [...PLACEHOLDER_PATTERNS, 'bogus']) {
      for (const scale of [0.5, 1, 2, 3.7, 0, NaN]) {
        expect(makePlaceholderPixels('t', { color: '#808080', pattern, scale }, 64).length).toBe(64 * 64 * 4);
      }
    }
  });

  it('tiles seamlessly: the wrap seam is no rougher than a typical interior step', () => {
    for (const pattern of PLACEHOLDER_PATTERNS) {
      const size = 128;
      const px = makePlaceholderPixels('seam', { color: '#707070', pattern, scale: 1 }, size);
      const lum = (x: number, y: number): number => px[(y * size + x) * 4 + 1] as number;
      let seam = 0;
      let inner = 0;
      for (let y = 0; y < size; y++) {
        seam += Math.abs(lum(0, y) - lum(size - 1, y));
        inner += Math.abs(lum(size / 2, y) - lum(size / 2 - 1, y));
      }
      // Pattern edges (grout) can land on either, so allow a generous factor; a non-wrapping noise would be far off.
      expect(seam).toBeLessThan(inner * 3 + size * 6);
    }
  });

  it('stays on palette: dark-leaning, desaturated, never magenta', () => {
    for (const r of textureReqs) {
      const px = pixelsOf(r);
      const base = parseHex(r.placeholder.color);
      let sr = 0, sg = 0, sb = 0;
      for (let i = 0; i < px.length; i += 4) { sr += px[i] as number; sg += px[i + 1] as number; sb += px[i + 2] as number; }
      const n = px.length / 4;
      const avg = [sr / n, sg / n, sb / n];
      const baseL = 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2];
      const avgL = 0.299 * avg[0]! + 0.587 * avg[1]! + 0.114 * avg[2]!;
      expect(avgL).toBeLessThan(baseL * 1.1 + 6);
      expect(avgL).toBeGreaterThan(baseL * 0.4);
      expect(Math.abs(avg[0]! - avg[2]!) < 140 || r.placeholder.color === '#b83324').toBe(true);
    }
  });
});

describe('AssetRegistry', () => {
  it('returns a placeholder texture, shares it and ref-counts disposal', () => {
    const reg = new AssetRegistry();
    let disposed = 0;
    const a = reg.getTexture('tex_wood_old');
    a.addEventListener('dispose', () => disposed++);
    const b = reg.getTexture('tex_wood_old');
    expect(b).toBe(a);
    expect(reg.refCount('tex_wood_old')).toBe(2);
    reg.releaseTexture('tex_wood_old');
    expect(disposed).toBe(0);
    reg.releaseTexture('tex_wood_old');
    expect(disposed).toBe(1);
    expect(reg.residentCount).toBe(0);
    reg.releaseTexture('tex_wood_old'); // no-op
    expect(reg.getTexture('tex_wood_old')).not.toBe(a);
    reg.disposeAll();
    expect(reg.residentCount).toBe(0);
  });

  it('every texture id yields a texture', () => {
    const reg = new AssetRegistry();
    for (const id of Texture_IDS) expect(reg.getTexture(id).image).toBeTruthy();
    expect(reg.residentCount).toBe(Texture_IDS.length);
    reg.disposeAll();
  });

  it('looks up audio urls from the manifest and returns null when missing', () => {
    const reg = new AssetRegistry();
    expect(reg.getAudioUrl('sfx_rat_step_tile')).toBeNull();
    reg.setManifest({ audio: { sfx_rat_step_tile: { path: 'assets/audio/sfx/sfx_rat_step_tile.mp3' } } });
    expect(reg.getAudioUrl('sfx_rat_step_tile')).toBe('./assets/audio/sfx/sfx_rat_step_tile.mp3');
    expect(reg.hasFile('tex_wood_old')).toBe(false);
  });
});
