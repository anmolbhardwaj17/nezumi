#!/usr/bin/env node
// Processes files Anmol uploaded (assets_inbox/<id>.<ext>) into game-ready files in public/assets/
// and updates public/assets/manifest.json.
//   images: resize to the request's target, force seamless tiling for textures, build normal maps,
//           remove flat backgrounds when transparency is required, encode WebP.
//   audio:  loudness-normalise and convert to MP3 with ffmpeg when available, else copy.
//   models: rigged character .glb (kind model): validated (glTF parses, skinned mesh, humanoid skeleton), reduced to the triangle
//           budget when over it, copied to public/assets/models/<id>.glb. A bad file is rejected with a plain message on the card.
//   roughness (P2B-008): every texture's normal map carries a roughness field in its alpha, made from the delivered albedo
//           (src/assets/roughnessField.ts, per material numbers in src/data/materials.json). The normal map's colour is
//           never re-encoded: the field goes into the file's alpha chunk (webpalpha.mjs). Re-running gives the same bytes.
// Usage: node harness/bin/ingest.mjs [--id <id>] [--reprocess] [--normal-strength <0.3..3>]
//        node harness/bin/ingest.mjs --roughness [--id <id>]   (re)packs the roughness of delivered textures, no inbox needed
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PATHS, readJSON, writeJSON, nowISO, parseArgs, withLock } from './lib.mjs';
import { validateModel, decimateModel } from './glb.mjs';
import { packAlpha } from './webpalpha.mjs';
import { roughnessField, roughnessSpecFor, fieldStats } from '../../src/assets/roughnessField.ts';

const args = parseArgs(process.argv.slice(2));
const IMG = new Set(['png', 'jpg', 'jpeg', 'webp']);
const AUD = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac']);
const rejectedDir = path.join(PATHS.inboxDir, '_rejected');
const LOG = path.join(path.dirname(PATHS.reportLatest), 'ingest.log');
const processedDir = path.join(PATHS.inboxDir, '_processed');
const unmatchedDir = path.join(PATHS.inboxDir, '_unmatched');

function log(msg) { const line = `${nowISO()} ${msg}`; console.log(line); fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.appendFileSync(LOG, line + '\n'); }
function has(bin) { try { execFileSync(bin, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } }

function findRequest(id) {
  const a = readJSON(PATHS.reqAssets, { requests: [] }).requests.find((r) => r.id === id);
  if (a) return { type: 'image', req: a };
  const s = readJSON(PATHS.reqSfx, { requests: [] }).requests.find((r) => r.id === id);
  if (s) return { type: 'sfx', req: s };
  const m = readJSON(PATHS.reqMusic, { requests: [] }).requests.find((r) => r.id === id);
  if (m) return { type: 'music', req: m };
  const v = readJSON(PATHS.reqVoice, { lines: [] }).lines.find((r) => r.id === id);
  if (v) return { type: 'voice', req: v };
  return null;
}

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// Make an RGBA buffer seamless: blend with a half-period shifted copy, first along x then along y.
function makeSeamless(buf, w, h) {
  const out = Buffer.from(buf);
  const pass = (src, axis) => {
    const dst = Buffer.alloc(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const t = axis === 'x' ? Math.min(x, w - 1 - x) / (w / 2) : Math.min(y, h - 1 - y) / (h / 2);
        const m = smooth(0.1, 0.9, t); // 1 = keep original (centre), 0 = shifted copy (borders)
        const sx = axis === 'x' ? (x + (w >> 1)) % w : x;
        const sy = axis === 'y' ? (y + (h >> 1)) % h : y;
        const i = (y * w + x) * 4; const j = (sy * w + sx) * 4;
        for (let c = 0; c < 4; c++) dst[i + c] = Math.round(src[i + c] * m + src[j + c] * (1 - m));
      }
    }
    return dst;
  };
  return pass(pass(out, 'x'), 'y');
}

// Normal maps are baked from the albedo's luminance with a Sobel kernel. The strength was 2.5 until P2-072 (2026-10-08): every
// grain and stain became a deep bump and the den floor read as wet blobs from rat height. New textures bake at 1.2; a request
// may set target.normalStrength (0.3 to 3) for a surface that needs more or less relief, or pass --normal-strength <n> for one
// run. The game scales the baked map again per texture with materials.json normalScale (TECH.md, Assets).
const NORMAL_STRENGTH_DEFAULT = 1.2;

function normalMap(buf, w, h, wrap, strength = NORMAL_STRENGTH_DEFAULT) {
  const hgt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) hgt[i] = (0.299 * buf[i * 4] + 0.587 * buf[i * 4 + 1] + 0.114 * buf[i * 4 + 2]) / 255;
  const at = (x, y) => {
    if (wrap) { x = (x + w) % w; y = (y + h) % h; } else { x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y)); }
    return hgt[y * w + x];
  };
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1)) - (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = dx * strength, ny = dy * strength, nz = 1;
    const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
    const i = (y * w + x) * 4;
    out[i] = Math.round((nx * 0.5 + 0.5) * 255); out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255); out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255); out[i + 3] = 255;
  }
  return out;
}

/** Bake strength for a request: --normal-strength, else target.normalStrength, else the default; clamped to 0.3..3. */
function normalStrengthFor(target) {
  const raw = args['normal-strength'] !== undefined ? Number(args['normal-strength']) : target?.normalStrength !== undefined ? Number(target.normalStrength) : NORMAL_STRENGTH_DEFAULT;
  return Number.isFinite(raw) ? Math.min(3, Math.max(0.3, raw)) : NORMAL_STRENGTH_DEFAULT;
}

// If an image that needs transparency came back fully opaque, flood-fill the flat background from the edges.
function removeFlatBackground(buf, w, h) {
  let opaque = true;
  for (let i = 3; i < buf.length; i += 4) if (buf[i] < 250) { opaque = false; break; }
  if (!opaque) return { buf, removed: false };
  const px = (x, y) => { const i = (y * w + x) * 4; return [buf[i], buf[i + 1], buf[i + 2]]; };
  const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const ref = corners[0];
  if (corners.some((c) => dist(c, ref) > 40)) return { buf, removed: false }; // background not flat: leave it
  const tol = 42; const seen = new Uint8Array(w * h); const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, 0, x, h - 1);
  for (let y = 0; y < h; y++) stack.push(0, y, w - 1, y);
  while (stack.length) {
    const y = stack.pop(); const x = stack.pop();
    const k = y * w + x; if (seen[k]) continue; seen[k] = 1;
    if (dist(px(x, y), ref) > tol) continue;
    buf[k * 4 + 3] = 0;
    if (x > 0) stack.push(x - 1, y); if (x < w - 1) stack.push(x + 1, y); if (y > 0) stack.push(x, y - 1); if (y < h - 1) stack.push(x, y + 1);
  }
  // soften the cut edge by one pixel
  const copy = Buffer.from(buf);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const k = (y * w + x) * 4; if (copy[k + 3] === 0) continue;
    if (copy[k + 3 - 4] === 0 || copy[k + 3 + 4] === 0 || copy[k + 3 - w * 4] === 0 || copy[k + 3 + w * 4] === 0) buf[k + 3] = 140;
  }
  return { buf, removed: true };
}

// Full screen art (P2-080, 2026-10-09): key art and backdrops fill the title screen, chapter cards and skies, so a 1536 px
// file is stretched 1.25 to 2.5x on 1080p and Retina screens. They skip the 1024 px work copy (that halved their detail), are
// upscaled once from the original with lanczos3 to HIRES_WIDTH, get a gentle unsharp mask whose brighten and darken limits keep
// edges free of halos, and are encoded at WebP quality 94 (stepping down only if a file would pass HIRES_MAX_BYTES).
// Textures, decals, icons and portraits keep the old path (1024 px work copy, quality 85).
export const HIRES_KINDS = new Set(['keyart', 'backdrop']);
const HIRES_WIDTH = 2560;
const HIRES_QUALITY = [94, 92, 90, 88];
const HIRES_MAX_BYTES = 1.5 * 1024 * 1024;
const TEXTURE_QUALITY = 85;

async function ingestHiresImage(file, req, sharp) {
  const t = req.target;
  const w = Math.max(t.w, HIRES_WIDTH);
  const h = Math.round((w * t.h) / t.w);
  const base = sharp(file).rotate().removeAlpha()
    .resize(w, h, { fit: 'cover', kernel: 'lanczos3' })
    .sharpen({ sigma: 0.6, m1: 0.3, m2: 0.9, x1: 2, y2: 4, y3: 6 });
  const px = await base.raw().toBuffer({ resolveWithObject: true });
  let out = null; let quality = 0;
  for (const q of HIRES_QUALITY) {
    quality = q;
    out = await sharp(px.data, { raw: px.info }).webp({ quality: q, smartSubsample: true, effort: 6 }).toBuffer();
    if (out.length <= HIRES_MAX_BYTES) break;
  }
  const outAbs = path.join(PATHS.publicAssets, t.out);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, out);
  const entry = { path: `assets/${t.out}`, w, h, normal: null, kind: req.kind, quality, bytes: out.length, upscale: 'lanczos3', ingestedAt: nowISO() };
  return { entry, note: ` ${w}x${h} webp q${quality} ${(out.length / 1048576).toFixed(2)} MB` };
}

async function ingestImage(file, id, req, sharp) {
  if (HIRES_KINDS.has(req.kind) && !req.target.alpha) return ingestHiresImage(file, req, sharp);
  const t = req.target;
  const work = 1024;
  let img = sharp(file).rotate().ensureAlpha();
  const meta = await img.metadata();
  const scale = Math.min(1, work / Math.max(meta.width, meta.height));
  let { data, info } = await img.resize(Math.round(meta.width * scale), Math.round(meta.height * scale)).raw().toBuffer({ resolveWithObject: true });
  let note = '';
  if (t.alpha) { const r = removeFlatBackground(data, info.width, info.height); data = r.buf; if (r.removed) note += ' bg-removed'; }
  const fit = t.tileable || ['keyart', 'backdrop'].includes(req.kind) ? 'cover' : 'contain';
  let res = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .resize(t.w, t.h, { fit, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .raw().toBuffer({ resolveWithObject: true });
  let px = res.data;
  if (t.tileable) { px = makeSeamless(px, t.w, t.h); note += ' seamless'; }
  const outAbs = path.join(PATHS.publicAssets, t.out);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  await sharp(px, { raw: { width: t.w, height: t.h, channels: 4 } }).webp({ quality: TEXTURE_QUALITY, alphaQuality: 90 }).toFile(outAbs);
  let normalRel = null;
  if (t.normalMap) {
    normalRel = t.out.replace(/\.webp$/, '_n.webp');
    const strength = normalStrengthFor(t);
    await sharp(normalMap(px, t.w, t.h, t.tileable, strength), { raw: { width: t.w, height: t.h, channels: 4 } }).webp({ quality: 90 }).toFile(path.join(PATHS.publicAssets, normalRel));
    note += ` normal ${strength}`;
  }
  const entry = { path: `assets/${t.out}`, w: t.w, h: t.h, normal: normalRel ? `assets/${normalRel}` : null, kind: req.kind, quality: TEXTURE_QUALITY, ingestedAt: nowISO() };
  if (normalRel && req.kind === 'texture') note += await packRoughness(id, entry, sharp, t.tileable !== false);
  return { entry, note };
}

// ---- Roughness (P2B-008). The material numbers live with the game code, not the scratch root of a test (NEZUMI_ROOT).
const MATERIALS_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'data', 'materials.json');
let materialsCache = null;
function textureMaterial(id) {
  materialsCache ??= readJSON(MATERIALS_FILE, { textures: {} });
  return materialsCache.textures?.[id];
}

/**
 * Packs the roughness field of texture `id` into the alpha of its normal map. Reads the albedo as delivered (the file in
 * public/assets, so a backfill and a fresh ingest compute the same field), writes the normal map only when its bytes change,
 * and records `normalAlpha` and the field's mean and spread in the manifest entry. Returns a note for the log.
 */
async function packRoughness(id, entry, sharp, tileable = true) {
  if (!entry?.normal) return '';
  const albedo = path.join(PATHS.publicAssets, entry.path.replace(/^assets\//, ''));
  const normal = path.join(PATHS.publicAssets, entry.normal.replace(/^assets\//, ''));
  const { data, info } = await sharp(albedo).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const spec = roughnessSpecFor(textureMaterial(id));
  const field = roughnessField(data, info.width, info.height, spec, tileable);
  const before = fs.readFileSync(normal);
  const after = await packAlpha(before, field, sharp);
  if (Buffer.compare(before, after) !== 0) fs.writeFileSync(normal, after);
  const st = fieldStats(field);
  entry.normalAlpha = 'roughness';
  entry.roughness = { mean: Math.round(st.mean * 1000) / 1000, std: Math.round(st.std * 1000) / 1000, range: spec.range };
  return ` roughness ${entry.roughness.mean} +-${entry.roughness.std}`;
}

/** --roughness: (re)packs every delivered texture (or --id) from the files already in public/assets. */
async function packAllRoughness(only) {
  let sharp;
  try { sharp = (await import('sharp')).default; } catch { log('sharp is not installed: run npm install.'); process.exit(1); }
  const man = readJSON(PATHS.manifest, { images: {}, audio: {} });
  const reqs = readJSON(PATHS.reqAssets, { requests: [] }).requests;
  let n = 0;
  for (const [id, e] of Object.entries(man.images ?? {})) {
    if (e.kind !== 'texture' || !e.normal || (only && id !== only)) continue;
    const tileable = reqs.find((r) => r.id === id)?.target?.tileable !== false;
    const note = await packRoughness(id, e, sharp, tileable);
    console.log(`${id}${note}`);
    n++;
  }
  writeJSON(PATHS.manifest, man);
  console.log(`roughness packed for ${n} texture${n === 1 ? '' : 's'}`);
}

function ingestAudio(file, id, type) {
  const outDir = path.join(PATHS.publicAssets, 'audio', type);
  fs.mkdirSync(outDir, { recursive: true });
  const ext = path.extname(file).slice(1).toLowerCase();
  let out; let note = '';
  if (has('ffmpeg')) {
    out = path.join(outDir, `${id}.mp3`);
    const target = type === 'voice' ? -16 : type === 'sfx' ? -18 : -20;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-af', `loudnorm=I=${target}:TP=-1.5:LRA=11`, '-ar', '44100', '-ac', type === 'music' ? '2' : '1', '-b:a', type === 'music' ? '192k' : '128k', out]);
    note = ` normalised ${target} LUFS`;
  } else {
    out = path.join(outDir, `${id}.${ext}`);
    fs.copyFileSync(file, out); note = ' copied (no ffmpeg)';
  }
  let duration = null;
  if (has('ffprobe')) {
    try { duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', out]).toString().trim()) || null; } catch { /* ignore */ }
  }
  return { entry: { path: `assets/audio/${type}/${path.basename(out)}`, duration, type, ingestedAt: nowISO() }, note };
}

// Rigged model (P2-042). Returns {entry, note} or {reject: 'message'}.
async function ingestModel(file, id, req) {
  const maxTriangles = req.target?.maxTriangles ?? 25000;
  const maxMaterials = req.target?.maxMaterials ?? 3;
  const MAX_MB = 60; // the card asks for about 30 MB; anything far bigger is almost always the wrong export
  const bytes = fs.statSync(file).size;
  if (bytes > MAX_MB * 1024 * 1024) return { reject: `This file is ${Math.round(bytes / 1048576)} MB, too big for the game (keep it under about 30 MB). Re-export with fewer polygons or smaller textures.` };
  let buf = fs.readFileSync(file);
  let v;
  // A .glb with a valid header but broken JSON inside must still end up as a plain message on the card, never a crash.
  try { v = validateModel(buf, { maxTriangles, maxMaterials }); }
  catch (e) { return { reject: `This file is damaged and could not be read (${String(e.message || e).slice(0, 120)}). Export it again as glTF Binary (.glb) with Skinning ticked.` }; }
  if (!v.ok) return { reject: v.errors.join(' ') };
  const warnings = [...v.warnings];
  let triangles = v.stats.triangles;
  let decimatedFrom = null;
  if (triangles > maxTriangles) {
    try {
      const d = await decimateModel(buf, maxTriangles);
      if (d) {
        let again; try { again = validateModel(d.buffer, { maxTriangles, maxMaterials }); } catch { again = { ok: false }; }
        if (again.ok) { buf = d.buffer; decimatedFrom = triangles; triangles = again.stats.triangles; warnings.push(`Reduced from ${decimatedFrom} to ${triangles} triangles.`); }
        else warnings.push('Reducing the triangle count failed, the original is used.');
      }
    } catch (e) { warnings.push(`Reducing the triangle count failed (${e.message}), the original is used.`); }
  }
  const out = path.join(PATHS.publicAssets, req.target?.out || `models/${id}.glb`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  const entry = { path: `assets/${req.target?.out || `models/${id}.glb`}`, triangles, materials: v.stats.materials, bones: v.stats.bones, bytes: buf.length, kind: 'model', ingestedAt: nowISO() };
  if (decimatedFrom) entry.decimatedFrom = decimatedFrom;
  if (warnings.length) entry.warnings = warnings;
  return { entry, note: ` ${triangles} triangles, ${v.stats.materials} materials, ${v.stats.bones} bones${warnings.length ? `; ${warnings.join(' ')}` : ''}` };
}

// A rejected model: the file leaves the inbox and the card asks for a new one with the reason.
function rejectModel(file, id, base, reason) {
  fs.mkdirSync(rejectedDir, { recursive: true });
  fs.renameSync(file, path.join(rejectedDir, base));
  withLock(() => {
    const data = readJSON(PATHS.reqAssets, { requests: [] });
    const r = data.requests.find((x) => x.id === id);
    if (r) { r.redo = { at: nowISO(), note: `This file was not used: ${reason}` }; writeJSON(PATHS.reqAssets, data); }
  });
  log(`REJECTED ${base}: ${reason}`);
}

async function main() {
  if (args.roughness) return packAllRoughness(args.id && args.id !== true ? String(args.id) : null);
  fs.mkdirSync(PATHS.inboxDir, { recursive: true });
  const sources = [];
  const listDir = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => !n.startsWith('.') && fs.statSync(path.join(dir, n)).isFile()).map((n) => path.join(dir, n)) : []);
  sources.push(...listDir(PATHS.inboxDir));
  if (args.reprocess) sources.push(...listDir(processedDir));
  const only = args.id && args.id !== true ? String(args.id) : null;
  const todo = sources.filter((f) => !only || path.basename(f).startsWith(only + '.'));
  if (!todo.length) { console.log('Nothing to ingest.'); return; }

  let sharp = null;
  try { sharp = (await import('sharp')).default; } catch { log('sharp is not installed: run npm install. Images will wait in assets_inbox.'); }
  const man = readJSON(PATHS.manifest, { images: {}, audio: {} });
  man.images ||= {}; man.audio ||= {}; man.models ||= {};

  for (const file of todo) {
    const base = path.basename(file); const ext = path.extname(base).slice(1).toLowerCase(); const id = base.slice(0, base.length - ext.length - 1);
    const hit = findRequest(id);
    if (!hit) { fs.mkdirSync(unmatchedDir, { recursive: true }); fs.renameSync(file, path.join(unmatchedDir, base)); log(`UNMATCHED ${base}: no request with id ${id} (moved to assets_inbox/_unmatched)`); continue; }
    try {
      if (ext === 'glb') {
        if (hit.type !== 'image' || hit.req.kind !== 'model') { log(`SKIP ${base}: ${id} is not a model request`); continue; }
        const r = await ingestModel(file, id, hit.req);
        if (r.reject) { rejectModel(file, id, base, r.reject); continue; }
        man.models[id] = r.entry; log(`OK ${id} -> ${r.entry.path}${r.note}`);
      } else if (IMG.has(ext)) {
        if (hit.type === 'image' && hit.req.kind === 'model') { rejectModel(file, id, base, `${id} needs a rigged 3D model as a .glb file, not a .${ext} picture.`); continue; }
        if (hit.type !== 'image') { log(`SKIP ${base}: ${id} is a ${hit.type} request, not an image`); continue; }
        if (!sharp) continue;
        const { entry, note } = await ingestImage(file, id, hit.req, sharp);
        man.images[id] = entry; log(`OK ${id} -> ${entry.path}${note}`);
      } else if (AUD.has(ext)) {
        if (hit.type === 'image') { log(`SKIP ${base}: ${id} is an image request`); continue; }
        const { entry, note } = ingestAudio(file, id, hit.type);
        man.audio[id] = entry; log(`OK ${id} -> ${entry.path}${note}`);
      } else { log(`SKIP ${base}: unsupported file type .${ext}`); continue; }
      fs.mkdirSync(processedDir, { recursive: true });
      if (path.dirname(file) !== processedDir) fs.renameSync(file, path.join(processedDir, base));
      writeJSON(PATHS.manifest, man);
    } catch (e) { log(`FAIL ${base}: ${e.message}`); }
  }
}

main().catch((e) => { log(`FAIL ingest: ${e.stack || e.message}`); process.exit(1); });
