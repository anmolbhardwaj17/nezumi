import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * P2B-008: a texture with a normal map comes out of ingest.mjs with the roughness field in the normal map's alpha, and
 * `ingest.mjs --roughness` (the backfill) is idempotent and leaves the albedo alone. Runs the real script on a scratch copy
 * of the repo layout (NEZUMI_ROOT), so nothing is written to public/assets.
 */
const ROOT = path.resolve(__dirname, '..', '..');
const SCRATCH = path.join(ROOT, 'harness', 'reports', 'fixtures', `ingest-rough-${process.pid}`);
const run = (...extra: string[]): string => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'harness', 'bin', 'ingest.mjs'), ...extra], { env: { ...process.env, NEZUMI_ROOT: SCRATCH }, encoding: 'utf8' });
  return `${r.stdout}${r.stderr}`;
};
const read = (rel: string): Buffer => fs.readFileSync(path.join(SCRATCH, 'public', 'assets', rel));

describe('ingest.mjs packs roughness into the normal map (P2B-008)', () => {
  let out = '';
  beforeAll(async () => {
    fs.mkdirSync(path.join(SCRATCH, 'harness', 'requests'), { recursive: true });
    fs.mkdirSync(path.join(SCRATCH, 'assets_inbox'), { recursive: true });
    const requests = [{ id: 'tex_rough_test', kind: 'texture', intent: 't', prompt: 'p', placeholder: {}, used_by: [], priority: 2, batch: 'test', target: { w: 128, h: 128, tileable: true, normalMap: true, alpha: false, out: 'textures/tex_rough_test.webp' } }];
    fs.writeFileSync(path.join(SCRATCH, 'harness', 'requests', 'assets.json'), JSON.stringify({ requests }));
    const px = Buffer.alloc(256 * 256 * 3);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) px.fill(x % 32 < 2 || y % 32 < 2 ? 40 : 120 + ((x * 7 + y * 13) % 90), (y * 256 + x) * 3, (y * 256 + x) * 3 + 3);
    await sharp(px, { raw: { width: 256, height: 256, channels: 3 } }).png().toFile(path.join(SCRATCH, 'assets_inbox', 'tex_rough_test.png'));
    out = run();
  }, 60000);
  afterAll(() => fs.rmSync(SCRATCH, { recursive: true, force: true }));

  it('writes the field into the normal map alpha and records it in the manifest', async () => {
    const man = JSON.parse(read('manifest.json').toString('utf8'));
    const e = man.images.tex_rough_test;
    expect(e?.normalAlpha, out).toBe('roughness');
    expect(e.roughness.std).toBeGreaterThan(0.01);
    const { data } = await sharp(read('textures/tex_rough_test_n.webp')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let min = 255;
    for (let i = 3; i < data.length; i += 4) min = Math.min(min, data[i]!);
    expect(min).toBeLessThan(255);
  });

  it('--roughness again: same bytes, albedo untouched, normal colour unchanged', async () => {
    const albedo = read('textures/tex_rough_test.webp');
    const normal = read('textures/tex_rough_test_n.webp');
    const before = await sharp(normal).ensureAlpha().raw().toBuffer();
    const log = run('--roughness');
    expect(log).toContain('roughness packed for 1 texture');
    expect(Buffer.compare(read('textures/tex_rough_test_n.webp') as unknown as Uint8Array, normal as unknown as Uint8Array), log).toBe(0);
    expect(Buffer.compare(read('textures/tex_rough_test.webp') as unknown as Uint8Array, albedo as unknown as Uint8Array)).toBe(0);
    const after = await sharp(read('textures/tex_rough_test_n.webp')).ensureAlpha().raw().toBuffer();
    expect(Buffer.compare(after as unknown as Uint8Array, before as unknown as Uint8Array)).toBe(0);
  });
});
