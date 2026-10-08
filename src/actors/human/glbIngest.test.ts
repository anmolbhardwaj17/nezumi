import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportHumanGlb } from './glbFixture';

/**
 * P2-042: harness/bin/ingest.mjs on rigged models, run for real against scratch copies of the repo layout
 * (NEZUMI_ROOT), so nothing is ever written to public/assets or harness/requests.
 */
const ROOT = path.resolve(__dirname, '..', '..', '..');
const SCRATCH = path.join(ROOT, 'harness', 'reports', 'fixtures', `ingest-test-${process.pid}`);
const ID = 'model_human_officer';

function makeRoot(name: string, maxTriangles = 25000): string {
  const dir = path.join(SCRATCH, name);
  fs.mkdirSync(path.join(dir, 'harness', 'requests'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets_inbox'), { recursive: true });
  const req = { requests: [{ id: ID, kind: 'model', intent: 'test', prompt: 'steps', target: { out: `models/${ID}.glb`, maxTriangles, maxMaterials: 3 }, placeholder: {}, used_by: [], priority: 2, batch: 'test' }] };
  fs.writeFileSync(path.join(dir, 'harness', 'requests', 'assets.json'), JSON.stringify(req));
  return dir;
}

function ingest(dir: string, file: Buffer | Uint8Array, name = `${ID}.glb`): { manifest: Record<string, any>; request: Record<string, any>; out: string; stored: boolean } {
  fs.writeFileSync(path.join(dir, 'assets_inbox', name), file as unknown as string);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'harness', 'bin', 'ingest.mjs'), '--id', ID], { env: { ...process.env, NEZUMI_ROOT: dir }, encoding: 'utf8' });
  const manifestFile = path.join(dir, 'public', 'assets', 'manifest.json');
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};
  const request = JSON.parse(fs.readFileSync(path.join(dir, 'harness', 'requests', 'assets.json'), 'utf8')).requests[0];
  return { manifest, request, out: `${r.stdout}${r.stderr}`, stored: fs.existsSync(path.join(dir, 'public', 'assets', 'models', `${ID}.glb`)) };
}

describe('ingest.mjs validates rigged model files (P2-042)', () => {
  let good: Buffer;
  beforeAll(async () => {
    good = Buffer.from(new Uint8Array(await exportHumanGlb('officer')));
  });
  afterAll(() => fs.rmSync(SCRATCH, { recursive: true, force: true }));

  it('accepts a rigged humanoid .glb, writes public/assets/models/<id>.glb and the manifest entry', () => {
    const r = ingest(makeRoot('good'), good);
    expect(r.stored).toBe(true);
    expect(r.manifest.models[ID]).toMatchObject({ path: `assets/models/${ID}.glb`, kind: 'model' });
    expect(r.manifest.models[ID].triangles).toBeGreaterThan(20000);
    expect(r.manifest.models[ID].triangles).toBeLessThanOrEqual(25000);
    expect(r.manifest.models[ID].materials).toBeLessThanOrEqual(3);
    expect(r.manifest.models[ID].bones).toBeGreaterThanOrEqual(15);
    expect(r.request.redo).toBeUndefined();
  });

  it('rejects a truncated file with a clear message and puts the card back to redo', () => {
    const dir = makeRoot('cut');
    const r = ingest(dir, good.subarray(0, Math.floor(good.length / 2)));
    expect(r.stored).toBe(false);
    expect(r.manifest.models?.[ID]).toBeUndefined();
    expect(r.request.redo.note).toMatch(/cut off/);
    expect(fs.existsSync(path.join(dir, 'assets_inbox', `${ID}.glb`))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'assets_inbox', '_rejected', `${ID}.glb`))).toBe(true);
  });

  it('rejects garbage, a text .gltf and an FBX with a .glb name', () => {
    expect(ingest(makeRoot('junk'), Buffer.from('this is not a model, just some words'.repeat(3))).request.redo.note).toMatch(/not a \.glb/);
    expect(ingest(makeRoot('gltf'), Buffer.from('{"asset":{"version":"2.0"},"scenes":[]}'.padEnd(64, ' '))).request.redo.note).toMatch(/text \.gltf/);
    expect(ingest(makeRoot('fbx'), Buffer.from('Kaydara FBX Binary  \0'.padEnd(64, 'x'))).request.redo.note).toMatch(/FBX/);
  });

  it('rejects a model without a rig and says to rig it with Mixamo', async () => {
    const r = ingest(makeRoot('unrigged'), Buffer.from(new Uint8Array(await exportHumanGlb('officer', { unrigged: true }))));
    expect(r.stored).toBe(false);
    expect(r.request.redo.note).toMatch(/no skeleton/);
    expect(r.request.redo.note).toMatch(/Mixamo/);
  });

  it('rejects a rig whose bones the game cannot read and lists what is missing', async () => {
    const r = ingest(makeRoot('scrambled'), Buffer.from(new Uint8Array(await exportHumanGlb('officer', { scramble: true }))));
    expect(r.stored).toBe(false);
    expect(r.request.redo.note).toMatch(/not a humanoid/);
    expect(r.request.redo.note).toMatch(/left forearm/);
  });

  it('rejects a picture uploaded on a model card', () => {
    const r = ingest(makeRoot('picture'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), `${ID}.png`);
    expect(r.stored).toBe(false);
    expect(r.request.redo.note).toMatch(/\.glb/);
  });

  it('reduces a model over the triangle budget and keeps it rigged', () => {
    const r = ingest(makeRoot('heavy', 12000), good);
    expect(r.stored).toBe(true);
    const e = r.manifest.models[ID];
    expect(e.decimatedFrom).toBeGreaterThan(20000);
    expect(e.triangles).toBeLessThanOrEqual(13000);
    expect(e.triangles).toBeGreaterThan(5000);
    expect(e.warnings.join(' ')).toMatch(/Reduced from/);
    expect(r.out).toMatch(/OK model_human_officer/);
  });

  it('rejects a .glb whose JSON is structurally broken with a plain message instead of crashing (P2-042 verifier)', () => {
    // A valid GLB header and JSON chunk, but meshes is a string and a primitive is null.
    const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, meshes: 'x', nodes: null, scenes: [{ nodes: [0] }] }).padEnd(80, ' '));
    const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length, 8);
    const chunk = Buffer.alloc(8); chunk.writeUInt32LE(json.length, 0); chunk.writeUInt32LE(0x4e4f534a, 4);
    const dir = makeRoot('hostile');
    const r = ingest(dir, Buffer.concat([head, chunk, json] as unknown as Uint8Array[]));
    expect(r.stored).toBe(false);
    expect(r.request.redo?.note).toBeTruthy();
    expect(fs.existsSync(path.join(dir, 'assets_inbox', `${ID}.glb`))).toBe(false);
  });

  it('rejects a file over 60 MB with a plain size message', () => {
    const dir = makeRoot('huge');
    const r = ingest(dir, Buffer.concat([good, Buffer.alloc(61 * 1024 * 1024)] as unknown as Uint8Array[]));
    expect(r.stored).toBe(false);
    expect(r.request.redo?.note).toMatch(/too big/);
  });
});
