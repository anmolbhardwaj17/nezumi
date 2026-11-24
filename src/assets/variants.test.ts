import { describe, expect, it } from 'vitest';
import { applyVariants, audioPath, decodeThumb, mipsFrom } from './variants';
import { probeAudioFormat } from './audioFormat';
import { downloadPaths, manifestFiles, rewriteManifest } from '../web/shipPlan';

describe('compressed twins (P7-198)', () => {
  const manifest = {
    images: {
      tex_a: { path: 'assets/textures/tex_a.webp', normal: 'assets/textures/tex_a_n.webp', ingestedAt: '2026-10-06T00:00:00Z', kind: 'texture' },
      tex_b: { path: 'assets/textures/tex_b.webp', ingestedAt: '2026-11-01T00:00:00Z', kind: 'texture' },
      icon_c: { path: 'assets/icons/icon_c.webp', kind: 'icon' },
    },
    audio: {
      vo_M01_001: { path: 'assets/audio/voice/vo_M01_001.mp3', type: 'voice', ingestedAt: 'x1' },
      vo_M01_002: { path: 'assets/audio/voice/vo_M01_002.mp3', type: 'voice', ingestedAt: 'x2' },
    },
  };
  const variants = {
    version: 1,
    images: {
      tex_a: { from: '2026-10-06T00:00:00Z', ktx2: 'assets/textures/tex_a.ktx2', normalKtx2: 'assets/textures/tex_a_n.ktx2', thumb: 'AAAA' },
      // made from an older ingest of tex_b: stale, never applied
      tex_b: { from: '2026-10-01T00:00:00Z', ktx2: 'assets/textures/tex_b.ktx2' },
      tex_gone: { from: 'y', ktx2: 'assets/textures/tex_gone.ktx2' },
    },
    audio: { vo_M01_001: { from: 'x1', webm: 'assets/audio/voice/vo_M01_001.webm', m4a: 'assets/audio/voice/vo_M01_001.m4a' } },
  };

  it('lays matching twins over the manifest and skips stale or unknown ones', () => {
    const m = applyVariants(manifest, variants);
    expect(m.images.tex_a).toMatchObject({ ktx2: 'assets/textures/tex_a.ktx2', normalKtx2: 'assets/textures/tex_a_n.ktx2', thumb: 'AAAA', path: 'assets/textures/tex_a.webp' });
    expect(m.images.tex_b).not.toHaveProperty('ktx2');
    expect(m.images).not.toHaveProperty('tex_gone');
    expect(m.audio.vo_M01_001).toMatchObject({ webm: 'assets/audio/voice/vo_M01_001.webm', m4a: 'assets/audio/voice/vo_M01_001.m4a' });
    expect(m.audio.vo_M01_002).not.toHaveProperty('webm');
    // the input is not changed, and no twins file means no change
    expect(manifest.images.tex_a).not.toHaveProperty('ktx2');
    expect(applyVariants(manifest, null)).toBe(manifest);
  });

  it('picks the audio twin per format, else the delivered file', () => {
    const e = { path: 'a.mp3', webm: 'a.webm', m4a: 'a.m4a' };
    expect(audioPath(e, 'webm')).toBe('a.webm');
    expect(audioPath(e, 'm4a')).toBe('a.m4a');
    expect(audioPath(e, null)).toBe('a.mp3');
    expect(audioPath({ path: 'b.mp3' }, 'webm')).toBe('b.mp3');
  });

  it('decodes only a full 8 x 8 RGBA thumbnail', () => {
    const bytes = new Uint8Array(256).map((_, i) => i);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    expect(decodeThumb(btoa(bin))).toEqual(bytes);
    expect(decodeThumb('AAAA')).toBeNull();
    expect(decodeThumb(undefined)).toBeNull();
    expect(decodeThumb('%%%')).toBeNull();
  });

  it('drops the mip levels wider than a scaled texture needs', () => {
    const chain = [1024, 512, 256, 128].map((width) => ({ width }));
    expect(mipsFrom(chain).map((m) => m.width)).toEqual([1024, 512, 256, 128]);
    expect(mipsFrom(chain, 512).map((m) => m.width)).toEqual([512, 256, 128]);
    expect(mipsFrom(chain, 300).map((m) => m.width)).toEqual([256, 128]);
    expect(mipsFrom(chain, 2048).map((m) => m.width)).toEqual([1024, 512, 256, 128]);
    expect(mipsFrom(chain, 16).map((m) => m.width)).toEqual([1024, 512, 256, 128]);
  });

  it('hashes and counts the twins in a ship build', () => {
    const m = applyVariants(manifest, variants);
    const files = manifestFiles(m);
    for (const f of ['assets/textures/tex_a.ktx2', 'assets/textures/tex_a_n.ktx2', 'assets/audio/voice/vo_M01_001.webm', 'assets/audio/voice/vo_M01_001.m4a']) expect(files).toContain(f);
    const r = rewriteManifest(m, new Map([['assets/textures/tex_a.ktx2', 'assets/textures/tex_a-12345678.ktx2']]));
    expect(r.images?.['tex_a']?.['ktx2']).toBe('assets/textures/tex_a-12345678.ktx2');
    // a browser downloads the KTX2 pair or the webm, never both forms
    expect(downloadPaths(m.images.tex_a)).toEqual(['assets/textures/tex_a.ktx2', 'assets/textures/tex_a_n.ktx2']);
    expect(downloadPaths(m.images.tex_b)).toEqual(['assets/textures/tex_b.webp']);
    expect(downloadPaths({ path: 'a.webp', normal: 'a_n.webp', ktx2: 'a.ktx2' })).toEqual(['a.webp', 'a_n.webp']);
    expect(downloadPaths(m.audio.vo_M01_001)).toEqual(['assets/audio/voice/vo_M01_001.webm']);
    expect(downloadPaths(m.audio.vo_M01_002)).toEqual(['assets/audio/voice/vo_M01_002.mp3']);
  });

  it('chooses webm when the probe clip decodes, else m4a where AAC plays, else the delivered file', async () => {
    expect(await probeAudioFormat({ decode: () => Promise.resolve({}), canPlay: () => '' })).toBe('webm');
    expect(await probeAudioFormat({ decode: () => Promise.reject(new Error('no')), canPlay: () => 'probably' })).toBe('m4a');
    expect(await probeAudioFormat({ decode: () => Promise.reject(new Error('no')), canPlay: () => '' })).toBeNull();
    expect(await probeAudioFormat({ canPlay: () => 'maybe' })).toBe('m4a');
    expect(await probeAudioFormat({ decode: () => new Promise(() => undefined), canPlay: () => '' }, 20)).toBeNull();
  });
});
