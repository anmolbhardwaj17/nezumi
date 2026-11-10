#!/usr/bin/env node
// P7-182 preset grade sheet: the preset_grade scenario's shots (harness/reports/shots/pg_<view>_<preset>.png) as one
// contact sheet, a row per view of harness/verify/preset_grade.json and a column per preset (Low, Medium, High), each
// labelled, 1600 px wide, JPEG under 2 MB. The same colour and mood in every row; High only sharper and richer in detail.
//   node harness/bin/presetgrade.mjs [--out harness/reports/look/preset_grade_sheet.jpg] [--downloads]
//   --downloads also copies it to ~/Downloads/preset_grade_sheet.jpg (Anmol compares the presets there).
// Run `node harness/bin/verify.mjs --only preset_grade` first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const out = path.resolve(ROOT, opt('--out', 'harness/reports/look/preset_grade_sheet.jpg'));
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'harness', 'verify', 'preset_grade.json'), 'utf8'));
const SHOTS = path.join(ROOT, 'harness', 'reports', 'shots');
const PRESETS = ['low', 'medium', 'high'];
const WIDTH = 1600;
const GAP = 4;
const LABEL_W = 110;
const HEAD_H = 34;
const cellW = Math.floor((WIDTH - LABEL_W - GAP * PRESETS.length) / PRESETS.length);
const cellH = Math.round((cellW * 9) / 16);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const text = (w, h, s, size, anchor = 'middle') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="${anchor === 'middle' ? w / 2 : 8}" y="${h / 2 + size * 0.36}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" font-weight="bold" fill="#e8e4dc" text-anchor="${anchor}">${esc(s)}</text></svg>`);

const missing = [];
const comps = [];
PRESETS.forEach((q, j) => comps.push({ input: text(cellW, HEAD_H, q.toUpperCase(), 20), left: LABEL_W + GAP + j * (cellW + GAP), top: 0 }));
for (const [i, v] of data.views.entries()) {
  const top = HEAD_H + i * (cellH + GAP);
  const words = v.id.split('_');
  const lines = [words.slice(0, 1).join(' '), words.slice(1).join(' ')].filter(Boolean);
  lines.forEach((l, k) => comps.push({ input: text(LABEL_W, 26, l, 15, 'start'), left: 0, top: Math.round(top + cellH / 2 - 26 + k * 24) }));
  for (const [j, q] of PRESETS.entries()) {
    const f = path.join(SHOTS, `pg_${v.id}_${q}.png`);
    if (!fs.existsSync(f)) {
      missing.push(path.relative(ROOT, f));
      continue;
    }
    comps.push({ input: await sharp(f).resize(cellW, cellH, { fit: 'cover' }).toBuffer(), left: LABEL_W + GAP + j * (cellW + GAP), top });
  }
}
if (missing.length) {
  console.log(`presetgrade: missing shots (run verify.mjs --only preset_grade): ${missing.join(', ')}`);
  process.exit(1);
}
const height = HEAD_H + data.views.length * (cellH + GAP);
fs.mkdirSync(path.dirname(out), { recursive: true });
let quality = 86;
for (;;) {
  await sharp({ create: { width: WIDTH, height, channels: 3, background: '#141210' } }).composite(comps).jpeg({ quality }).toFile(out);
  if (fs.statSync(out).size < 2 * 1024 * 1024 || quality <= 60) break;
  quality -= 8;
}
console.log(`presetgrade: ${path.relative(ROOT, out)} (${WIDTH}x${height}, ${Math.round(fs.statSync(out).size / 1024)} KB)`);
if (args.includes('--downloads')) {
  const dl = path.join(os.homedir(), 'Downloads', 'preset_grade_sheet.jpg');
  fs.copyFileSync(out, dl);
  console.log(`presetgrade: copied to ${dl}`);
}
