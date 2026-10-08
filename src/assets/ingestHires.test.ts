import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * P2-080: harness/bin/ingest.mjs upscales key art and backdrops to 2560 wide at WebP quality 94 (lanczos3, gentle unsharp),
 * while textures keep their target size and quality 85. Runs the real script against a scratch copy of the repo layout
 * (NEZUMI_ROOT), so nothing is written to public/assets or harness/requests.
 */
const ROOT = path.resolve(__dirname, '..', '..');
const SCRATCH = path.join(ROOT, 'harness', 'reports', 'fixtures', `ingest-hires-${process.pid}`);

const req = (id: string, kind: string, w: number, h: number, dir: string, extra: Record<string, unknown> = {}) => ({
  id, kind, intent: 'test', prompt: 'p', placeholder: {}, used_by: [], priority: 2, batch: 'test',
  target: { w, h, tileable: false, normalMap: false, alpha: false, out: `${dir}/${id}.webp`, ...extra },
});

/** A 1536x1024 painterly-ish source: smooth gradients plus fine noise, so the encoder has real detail to keep. */
async function sourcePng(w: number, h: number): Promise<Buffer> {
  const px = Buffer.alloc(w * h * 3);
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    const n = rnd() * 40;
    px[i] = Math.min(255, (x / w) * 200 + n);
    px[i + 1] = Math.min(255, (y / h) * 120 + n * 0.5);
    px[i + 2] = Math.min(255, 60 + Math.sin(x / 37) * 40 + n);
  }
  return sharp(px, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

describe('ingest.mjs full screen art quality (P2-080)', () => {
  let manifest: Record<string, any> = {};
  let out = '';
  beforeAll(async () => {
    fs.mkdirSync(path.join(SCRATCH, 'harness', 'requests'), { recursive: true });
    fs.mkdirSync(path.join(SCRATCH, 'assets_inbox'), { recursive: true });
    const requests = [
      req('keyart_test', 'keyart', 1536, 1024, 'keyart'),
      req('backdrop_test', 'backdrop', 1536, 1024, 'backdrops'),
      req('tex_test', 'texture', 256, 256, 'textures', { tileable: true }),
    ];
    fs.writeFileSync(path.join(SCRATCH, 'harness', 'requests', 'assets.json'), JSON.stringify({ requests }));
    const src = await sourcePng(1536, 1024);
    for (const r of requests) fs.writeFileSync(path.join(SCRATCH, 'assets_inbox', `${r.id}.png`), new Uint8Array(src));
    const run = spawnSync(process.execPath, [path.join(ROOT, 'harness', 'bin', 'ingest.mjs')], { env: { ...process.env, NEZUMI_ROOT: SCRATCH }, encoding: 'utf8' });
    out = `${run.stdout}${run.stderr}`;
    manifest = JSON.parse(fs.readFileSync(path.join(SCRATCH, 'public', 'assets', 'manifest.json'), 'utf8'));
  }, 60000);
  afterAll(() => fs.rmSync(SCRATCH, { recursive: true, force: true }));

  it.each(['keyart_test', 'backdrop_test'])('%s is upscaled to 2560 wide at quality 94 and stays under 1.5 MB', async (id) => {
    const e = manifest.images[id];
    expect(e, out).toBeTruthy();
    expect(e.w).toBe(2560);
    expect(e.h).toBe(1707);
    expect(e.quality).toBeGreaterThanOrEqual(90);
    expect(e.upscale).toBe('lanczos3');
    const file = path.join(SCRATCH, 'public', e.path);
    const meta = await sharp(file).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([2560, 1707, 'webp']);
    expect(fs.statSync(file).size).toBeLessThanOrEqual(1.5 * 1024 * 1024);
  });

  it('textures are unchanged: their target size, quality 85', async () => {
    const e = manifest.images.tex_test;
    expect(e, out).toBeTruthy();
    expect([e.w, e.h, e.quality]).toEqual([256, 256, 85]);
    const meta = await sharp(path.join(SCRATCH, 'public', e.path)).metadata();
    expect([meta.width, meta.height]).toEqual([256, 256]);
  });
});
