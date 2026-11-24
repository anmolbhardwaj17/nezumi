import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { basisuPath, encodeMedia, ffmpegPath } from './mediaEncode.mjs';

const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(ROOT, 'harness', 'verify', 'fixtures', 'audio');
const has = (b: unknown): boolean => typeof b === 'string' && fs.existsSync(b);

/** P7-198: the build's encoders on fixture files (a voice clip, a music loop and a small texture pair). */
describe.skipIf(!has(ffmpegPath()) || !has(basisuPath()))('media twins (P7-198)', () => {
  it('converts the fixture audio to Opus WebM and AAC m4a, and a texture pair to KTX2', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nezumi-media-'));
    try {
      const pub = path.join(tmp, 'public', 'assets');
      fs.mkdirSync(path.join(pub, 'audio'), { recursive: true });
      fs.mkdirSync(path.join(pub, 'textures'), { recursive: true });
      fs.copyFileSync(path.join(FIX, 'voice_tone.mp3'), path.join(pub, 'audio', 'vo_M01_001.mp3'));
      fs.copyFileSync(path.join(FIX, 'music_loop.ogg'), path.join(pub, 'audio', 'mus_test.ogg'));
      const px = Buffer.alloc(64 * 64 * 4).map((_, i) => (i % 4 === 3 ? 200 : (i * 7) % 255));
      await sharp(px, { raw: { width: 64, height: 64, channels: 4 } }).removeAlpha().webp().toFile(path.join(pub, 'textures', 'tex_t.webp'));
      await sharp(px, { raw: { width: 64, height: 64, channels: 4 } }).webp({ lossless: true }).toFile(path.join(pub, 'textures', 'tex_t_n.webp'));
      const manifest = {
        images: { tex_t: { path: 'assets/textures/tex_t.webp', normal: 'assets/textures/tex_t_n.webp', kind: 'texture', w: 64, h: 64, ingestedAt: 'i1' } },
        audio: {
          vo_M01_001: { path: 'assets/audio/vo_M01_001.mp3', type: 'voice', ingestedAt: 'a1' },
          mus_test: { path: 'assets/audio/mus_test.ogg', type: 'music', ingestedAt: 'a2' },
        },
      };
      const out = path.join(tmp, 'dist');
      const { variants, stats } = await encodeMedia({ root: tmp, outDir: out, manifest });
      expect(stats.failed).toEqual([]);
      for (const id of ['vo_M01_001', 'mus_test']) {
        const v = variants.audio[id];
        expect(v.from).toBe(manifest.audio[id as keyof typeof manifest.audio].ingestedAt);
        const webm = fs.readFileSync(path.join(out, v.webm));
        expect(webm.subarray(0, 4).toString('hex')).toBe('1a45dfa3'); // EBML (WebM)
        expect(webm.includes(Buffer.from('OpusHead'))).toBe(true);
        const m4a = fs.readFileSync(path.join(out, v.m4a));
        expect(m4a.subarray(4, 8).toString('latin1')).toBe('ftyp');
        expect(m4a.includes(Buffer.from('mp4a'))).toBe(true);
      }
      const t = variants.images.tex_t;
      for (const f of [t.ktx2, t.normalKtx2]) expect(fs.readFileSync(path.join(out, f)).subarray(1, 7).toString('latin1')).toBe('KTX 20');
      expect(Buffer.from(t.thumb, 'base64')).toHaveLength(256);
      // The second run comes from the cache: nothing is encoded again.
      const again = await encodeMedia({ root: tmp, outDir: out, manifest });
      expect(again.stats.ktx2Encoded + again.stats.audioEncoded).toBe(0);
      expect(again.variants).toEqual(variants);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
