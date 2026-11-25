import { describe, expect, it } from 'vitest';
import {
  HASHED_ASSET_RE,
  assetBuckets,
  formatSizeReport,
  hashFromDigest,
  hashedName,
  headersFile,
  isHashedAsset,
  manifestFiles,
  rewriteManifest,
  type SizeRow,
} from './shipPlan';
import { serviceWorkerSource } from './swSource';
import { weakGpu } from '../render/gpuProbe';

describe('ship plan (P7-197)', () => {
  it('hashes names like Vite does and recognises both', () => {
    expect(hashedName('assets/textures/tex_a.webp', 'AbCd_1-9')).toBe('assets/textures/tex_a-AbCd_1-9.webp');
    expect(hashedName('assets/manifest.json', 'KfMAZudD')).toBe('assets/manifest-KfMAZudD.json');
    expect(() => hashedName('assets/a.webp', 'short')).toThrow();
    expect(isHashedAsset('assets/textures/tex_a-AbCd_1-9.webp')).toBe(true);
    expect(isHashedAsset('assets/index-CBRVFA5l.js')).toBe(true);
    expect(isHashedAsset('assets/den.night-vMTm5SNE.bin')).toBe(true);
    expect(isHashedAsset('assets/noto-sans-jp-japanese-500-normal-D5_20nac.woff2')).toBe(true);
    expect(isHashedAsset('assets/textures/tex_a.webp')).toBe(false);
    expect(isHashedAsset('assets/manifest.json')).toBe(false);
    expect(isHashedAsset('index.html')).toBe(false);
    expect(isHashedAsset('sw.js')).toBe(false);
  });

  it('turns a digest into 8 url safe characters', () => {
    const h = hashFromDigest(new Uint8Array([255, 254, 253, 252, 251, 250, 1, 2]));
    expect(h).toHaveLength(8);
    expect(h).toMatch(/^[A-Za-z0-9_-]{8}$/);
    expect(hashFromDigest(new Uint8Array([0, 0, 0, 0, 0, 1]))).not.toBe(hashFromDigest(new Uint8Array([0, 0, 0, 0, 0, 2])));
  });

  it('lists and rewrites every file the manifest names', () => {
    const m = {
      images: { tex_a: { path: 'assets/textures/tex_a.webp', normal: 'assets/textures/tex_a_n.webp', w: 1024 }, icon_b: { path: 'assets/icons/b.webp', normal: null } },
      audio: { vo_M01_001: { path: 'assets/audio/voice/vo_M01_001.mp3', duration: 2 } },
      models: {},
    };
    expect(manifestFiles(m).sort()).toEqual(['assets/audio/voice/vo_M01_001.mp3', 'assets/icons/b.webp', 'assets/textures/tex_a.webp', 'assets/textures/tex_a_n.webp']);
    const out = rewriteManifest(m, new Map([['assets/textures/tex_a.webp', 'assets/textures/tex_a-AAAAAAAA.webp']]));
    expect(out.images?.['tex_a']).toEqual({ path: 'assets/textures/tex_a-AAAAAAAA.webp', normal: 'assets/textures/tex_a_n.webp', w: 1024 });
    expect(out.images?.['icon_b']?.['normal']).toBeNull();
    expect(m.images.tex_a.path).toBe('assets/textures/tex_a.webp'); // the input is not changed
  });

  it('writes cache rules: a year for hashed files, no-cache for the page and the worker', () => {
    const h = headersFile();
    expect(h).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
    expect(h).toContain('/index.html\n  Cache-Control: no-cache');
    expect(h).toContain('/\n  Cache-Control: no-cache');
    expect(h).toContain('/sw.js\n  Cache-Control: no-cache');
  });

  it('puts each asset in its region, mission, the menu or the core', () => {
    const ctx = { regions: new Set(['den', 'sento']), missionRegions: new Map([['M01', ['den']]]) };
    expect(assetBuckets('vo_M01_003', undefined, ctx)).toEqual(['mission:M01']);
    expect(assetBuckets('tex_tatami', ['den', 'sento'], ctx)).toEqual(['region:den', 'region:sento']);
    expect(assetBuckets('keyart_title', ['title'], ctx)).toEqual(['menu']);
    expect(assetBuckets('sfx_rat_step', ['player'], ctx)).toEqual(['core']);
    expect(assetBuckets('tex_conn', ['conn_den_kitchen'], ctx)).toEqual(['region:connectors']);
    expect(assetBuckets('tex_x', ['M99'], ctx)).toEqual(['core']);
    // P7-372: later chapter cards and the share image are not part of the first load.
    expect(assetBuckets('keyart_chapter1', ['chapter cards', 'loading'], ctx)).toEqual(['menu']);
    expect(assetBuckets('keyart_chapter3', ['chapter cards', 'loading'], ctx)).toEqual(['cards']);
    expect(assetBuckets('keyart_og_share', ['index.html'], ctx)).toEqual(['share']);
  });

  it('prints one row per region and the first load', () => {
    const row = (name: string, images = 1_000_000): SizeRow => ({ name, js: 0, bake: 0, images, audio: 0 });
    const text = formatSizeReport({
      boot: row('boot'),
      menu: row('menu'),
      core: row('core'),
      regions: [row('den', 9_400_000)],
      missions: [row('M01'), row('M12')],
      fontsBytes: 2_400_000,
      totalBytes: 282_300_000,
      totalFiles: 3334,
      firstLoadBytes: 21_000_000,
    });
    expect(text).toMatch(/^den\s+0\.0\s+0\.0\s+9\.4\s+0\.0\s+9\.4$/m);
    expect(text).toMatch(/^missions ch1 /m);
    expect(text).toMatch(/^missions ch2 /m);
    expect(text).toContain('FIRST LOAD');
    expect(text).toContain('21.0 MB');
  });

  it('builds a service worker that caches hashed files and checks the page first', () => {
    const src = serviceWorkerSource('v1_abc', HASHED_ASSET_RE);
    expect(src).toContain('const VERSION = "v1_abc"');
    expect(src).toContain("request.mode === 'navigate'");
    expect(src).toContain('skipWaiting');
    expect(src).toContain('clients.claim');
    expect(() => serviceWorkerSource('bad version!', HASHED_ASSET_RE)).toThrow();
    // The worker's pattern is the build's pattern.
    const re = new RegExp(JSON.parse(/new RegExp\(("(?:[^"\\]|\\.)*")\)/.exec(src)?.[1] ?? '""') as string);
    expect(re.test('assets/index-CBRVFA5l.js')).toBe(true);
    expect(re.test('assets/manifest.json')).toBe(false);
  });
});

describe('GPU probe (P7-197)', () => {
  const info = (renderer: string, maxTextureSize = 16384, webgl2 = true) => ({ renderer, maxTextureSize, webgl2 });
  it('calls software and old parts weak', () => {
    expect(weakGpu(info('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'))).toBe(true);
    expect(weakGpu(info('llvmpipe (LLVM 15.0.7, 256 bits)'))).toBe(true);
    expect(weakGpu(info('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)'))).toBe(true);
    expect(weakGpu(info('Mali-G52 MC2'))).toBe(true);
    expect(weakGpu(info('Adreno (TM) 506'))).toBe(true);
    expect(weakGpu(info('PowerVR Rogue GE8320'))).toBe(true);
    expect(weakGpu(info('anything', 4096))).toBe(true);
    expect(weakGpu(info('anything', 16384, false))).toBe(true);
  });
  it('keeps capable and unknown GPUs on the default', () => {
    expect(weakGpu(info('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'))).toBe(false);
    expect(weakGpu(info('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'))).toBe(false);
    expect(weakGpu(info('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'))).toBe(false);
    expect(weakGpu(info('Adreno (TM) 740'))).toBe(false);
    expect(weakGpu(info('Mali-G710 MC10'))).toBe(false);
    expect(weakGpu(info('WebKit WebGL'))).toBe(false);
    expect(weakGpu(null)).toBe(false);
  });
});
