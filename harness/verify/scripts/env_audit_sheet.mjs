#!/usr/bin/env node
// P7-273 environment audit contact sheets (node, not a page script). Lays shots out in a grid, about 1600 px wide, with a
// label under each tile, and writes a PNG under 2 MB (palette PNG; quality steps down until it fits).
// Usage: node harness/verify/scripts/env_audit_sheet.mjs --out harness/reports/shots/env_audit_<name>.png --cols 3
//          [--dir <shots dir>] [--title "text"] <file or prefix*> ...
// A name ending in * takes every PNG in --dir starting with that prefix (sorted). Labels are the file names without
// the common prefix and .png.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const out = opt('--out', null);
const cols = Number(opt('--cols', '3'));
const dir = opt('--dir', 'harness/reports/shots');
const title = opt('--title', '');
const strip = opt('--strip', '');
const W = Number(opt('--width', '1600'));
if (!out || !argv.length) { console.log('usage: env_audit_sheet.mjs --out <png> [--cols 3] [--dir d] [--title t] [--strip prefix] <files or prefix*>'); process.exit(1); }

const files = [];
for (const a of argv) {
  if (a.endsWith('*')) {
    const pre = path.basename(a.slice(0, -1));
    const d = path.dirname(a) === '.' ? dir : path.join(dir, path.dirname(a));
    for (const f of fs.readdirSync(d).filter((f) => f.startsWith(pre) && f.endsWith('.png')).sort()) files.push(path.join(d, f));
  } else files.push(fs.existsSync(a) ? a : path.join(dir, a.endsWith('.png') ? a : `${a}.png`));
}
const exist = files.filter((f) => fs.existsSync(f));
if (!exist.length) { console.log('no files'); process.exit(1); }
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const tw = Math.floor(W / cols);
const meta = await sharp(exist[0]).metadata();
const th = Math.round((tw * meta.height) / meta.width);
const LH = 22;
const TH = title ? 30 : 0;
const rows = Math.ceil(exist.length / cols);
const H = TH + rows * (th + LH);
const comps = [];
if (title) comps.push({ input: Buffer.from(`<svg width="${W}" height="${TH}"><rect width="100%" height="100%" fill="#111"/><text x="8" y="21" font-family="Helvetica" font-size="18" fill="#fff">${esc(title)}</text></svg>`), left: 0, top: 0 });
for (let i = 0; i < exist.length; i++) {
  const x = (i % cols) * tw;
  const y = TH + Math.floor(i / cols) * (th + LH);
  comps.push({ input: await sharp(exist[i]).resize(tw, th, { fit: 'fill' }).toBuffer(), left: x, top: y });
  let label = path.basename(exist[i], '.png');
  if (strip && label.startsWith(strip)) label = label.slice(strip.length);
  comps.push({ input: Buffer.from(`<svg width="${tw}" height="${LH}"><rect width="100%" height="100%" fill="#222"/><text x="6" y="16" font-family="Helvetica" font-size="14" fill="#ffd">${esc(`${i + 1}. ${label}`)}</text></svg>`), left: x, top: y + th });
}
const base = sharp({ create: { width: W, height: H, channels: 3, background: '#000' } }).composite(comps);
const raw = await base.png().toBuffer();
let buf = null;
for (const q of [90, 75, 60, 45]) {
  buf = await sharp(raw).png({ palette: true, quality: q, effort: 7 }).toBuffer();
  if (buf.length < 1.9e6) break;
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, buf);
console.log(`${out} ${exist.length} tiles ${W}x${H} ${(buf.length / 1e6).toFixed(2)} MB`);
