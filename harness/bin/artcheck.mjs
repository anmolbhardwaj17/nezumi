#!/usr/bin/env node
// Measures delivered images so the art reviewer judges every upload the same way.
// Usage: node harness/bin/artcheck.mjs [--unreviewed | id id ...]
// Prints one line of metrics per image and writes labelled contact sheets to harness/reports/art/
// (alpha images are shown over a checkerboard, icons also at 64 px, textures tiled 2x2 to show seams).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PATHS, ROOT, readJSON, manifest } from './lib.mjs';

const OUT = path.join(ROOT, 'harness', 'reports', 'art');
const args = process.argv.slice(2);
const man = manifest();
const reqs = readJSON(PATHS.reqAssets, { requests: [] }).requests || [];
const byId = Object.fromEntries(reqs.map((r) => [r.id, r]));

let ids = args.filter((a) => !a.startsWith('--'));
if (args.includes('--unreviewed') || !ids.length) {
  ids = reqs.filter((r) => { const m = man.images?.[r.id]; return m && (!r.review?.ingestedAt || Date.parse(r.review.ingestedAt) < Date.parse(m.ingestedAt || 0)); }).map((r) => r.id);
}
ids = ids.filter((id) => man.images?.[id] && byId[id]);
if (!ids.length) { console.log('nothing to check'); process.exit(0); }
fs.mkdirSync(OUT, { recursive: true });

const checker = (s) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><defs><pattern id="c" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#9a9a9a"/><rect width="8" height="8" fill="#6a6a6a"/><rect x="8" y="8" width="8" height="8" fill="#6a6a6a"/></pattern></defs><rect width="${s}" height="${s}" fill="url(#c)"/></svg>`);
const label = (w, text) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="22"><rect width="${w}" height="22" fill="#111"/><text x="6" y="16" font-family="Helvetica, Arial" font-size="13" fill="#eee">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></svg>`);

async function metrics(id) {
  const r = byId[id]; const file = path.join(ROOT, 'public', man.images[id].path);
  const img = sharp(file); const meta = await img.metadata();
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info; const px = w * h;
  let transparent = 0, lum = 0, sat = 0, opaqueN = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 16) { transparent++; continue; }
    const R = data[i] / 255, G = data[i + 1] / 255, B = data[i + 2] / 255;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    lum += 0.2126 * R + 0.7152 * G + 0.0722 * B; sat += mx === 0 ? 0 : (mx - mn) / mx; opaqueN++;
  }
  const at = (x, y) => data[(y * w + x) * 4 + 3];
  const cornersClear = [at(1, 1), at(w - 2, 1), at(1, h - 2), at(w - 2, h - 2)].every((a) => a < 16);
  // Seam score for tileable textures: mean RGB difference between opposite edges (0 = perfect, above ~0.08 shows a seam).
  let seam = null;
  if (r.target?.tileable) {
    let d = 0, n = 0;
    for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) { d += Math.abs(data[(y * w) * 4 + c] - data[(y * w + w - 1) * 4 + c]); n++; }
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { d += Math.abs(data[x * 4 + c] - data[((h - 1) * w + x) * 4 + c]); n++; }
    seam = d / n / 255;
  }
  const orig = fs.readdirSync(path.join(PATHS.inboxDir, '_processed')).find((f) => f.startsWith(id + '.'));
  let origSize = '?';
  if (orig) { const om = await sharp(path.join(PATHS.inboxDir, '_processed', orig)).metadata(); origSize = `${om.width}x${om.height}${om.hasAlpha ? ' alpha' : ''}`; }
  const flags = [];
  if (r.target?.alpha && transparent / px < 0.05) flags.push('NO_TRANSPARENCY');
  if (r.target?.alpha && !cornersClear) flags.push('CORNERS_OPAQUE');
  if (seam !== null && seam > 0.08) flags.push('SEAM');
  if (opaqueN && lum / opaqueN > 0.75) flags.push('VERY_BRIGHT');
  return { id, kind: r.kind, file, out: `${w}x${h}`, origSize, transparentPct: Math.round((transparent / px) * 100), cornersClear, lum: opaqueN ? +(lum / opaqueN).toFixed(2) : 0, sat: opaqueN ? +(sat / opaqueN).toFixed(2) : 0, seam: seam === null ? null : +seam.toFixed(3), flags, hasAlpha: meta.hasAlpha };
}

async function tile(m) {
  const S = 256; const r = byId[m.id];
  let body;
  if (r.target?.tileable) {
    const t = await sharp(m.file).resize(S / 2, S / 2).toBuffer();
    body = await sharp({ create: { width: S, height: S, channels: 3, background: '#000' } }).composite([{ input: t, left: 0, top: 0 }, { input: t, left: S / 2, top: 0 }, { input: t, left: 0, top: S / 2 }, { input: t, left: S / 2, top: S / 2 }]).png().toBuffer();
  } else {
    const big = await sharp(m.file).resize(S, S, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    const layers = [{ input: big, left: 0, top: 0 }];
    if (r.kind === 'icon') { const small = await sharp(m.file).resize(64, 64, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(); layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><rect width="72" height="72" fill="#1a1d24"/></svg>`), left: S - 74, top: S - 74 }, { input: small, left: S - 70, top: S - 70 }); }
    body = await sharp(checker(S)).composite(layers).png().toBuffer();
  }
  return sharp({ create: { width: S, height: S + 22, channels: 3, background: '#111' } }).composite([{ input: label(S, m.id.replace(/^(tex|decal|icon|portrait|keyart|backdrop|ui)_/, '')), left: 0, top: 0 }, { input: body, left: 0, top: 22 }]).png().toBuffer();
}

const all = [];
for (const id of ids) {
  try { const m = await metrics(id); all.push(m); console.log(`${m.id} [${m.kind}] out ${m.out} orig ${m.origSize} transparent ${m.transparentPct}% corners ${m.cornersClear ? 'clear' : 'opaque'} lum ${m.lum} sat ${m.sat}${m.seam !== null ? ' seam ' + m.seam : ''}${m.flags.length ? '  FLAGS: ' + m.flags.join(',') : ''}`); }
  catch (e) { console.log(`${id} ERROR ${e.message}`); }
}
// Sheets of up to 12 (4 x 3) so each one stays readable when viewed.
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
for (let i = 0; i < all.length; i += 12) {
  const group = all.slice(i, i + 12); const tiles = await Promise.all(group.map(tile));
  const cols = Math.min(4, group.length); const rows = Math.ceil(group.length / cols);
  const file = path.join(OUT, `sheet_${stamp}_${i / 12 + 1}.png`);
  await sharp({ create: { width: cols * 256, height: rows * 278, channels: 3, background: '#111' } }).composite(tiles.map((t, k) => ({ input: t, left: (k % cols) * 256, top: Math.floor(k / cols) * 278 }))).png().toFile(file);
  console.log(`sheet: ${path.relative(ROOT, file)}  (${group.map((g) => g.id).join(', ')})`);
}
