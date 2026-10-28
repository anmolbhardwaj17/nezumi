#!/usr/bin/env node
// P4-054: side by side sheets of each 3D cat beside its delivered art (the portrait, and Shiro's M23 key art).
//   node harness/bin/catmatch.mjs [--shoot] [--prefix cat_match] [--time night|day] [--looks shiro,kit_shiro,market]
// --shoot first runs shoot.mjs with harness/verify/scripts/cat_match.js on the built dist (shiro_lab). The sheets go to
// harness/reports/shots/cat_match_<look>.png (about 1600 px wide, under 2 MB): the art on the left, the front three
// quarter, side, face close up and seated stills on the right.
// The cat_match scenario draws the same sheets at the end of its run (browser.mjs step `{catMatch: {...}}`, `drawCatMatch`).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const SHOTS = path.join(ROOT, 'harness/reports/shots');

const ART = {
  shiro: ['portraits/portrait_shiro.webp', 'keyart/keyart_m23_shiro_fox.webp'],
  kit_shiro: ['portraits/portrait_kit_shiro.webp'],
  market: ['portraits/portrait_market_cat.webp'],
};
// The key art's cat, cropped (fractions of the image: left, top, width, height).
const CROP = { 'keyart/keyart_m23_shiro_fox.webp': [0.5, 0.02, 0.22, 0.3] };

const W = 1600;
const H = 900;
const label = (text, w) =>
  Buffer.from(`<svg width="${w}" height="30"><rect width="100%" height="100%" fill="#111"/><text x="8" y="21" font-family="Helvetica, Arial" font-size="17" fill="#eee">${text}</text></svg>`);

/** Draws `<prefix>_<look>.png` for each look from the stills in `shotsDir`; returns the files written. */
export async function drawCatMatch({ looks = ['shiro', 'kit_shiro', 'market'], prefix = 'cat_match', time = 'night', shotsDir = SHOTS } = {}) {
  const written = [];
  for (const look of looks) {
    const arts = ART[look] ?? [];
    const parts = [];
    // Left column: the art (each piece fitted into its share of the column).
    const artW = 520;
    const artH = Math.floor(H / Math.max(1, arts.length));
    let y = 0;
    for (const a of arts) {
      const file = path.join(ROOT, 'public/assets', a);
      if (!fs.existsSync(file)) continue;
      let img = sharp(file);
      const c = CROP[a];
      if (c) {
        const m = await img.metadata();
        img = img.extract({ left: Math.round(c[0] * m.width), top: Math.round(c[1] * m.height), width: Math.round(c[2] * m.width), height: Math.round(c[3] * m.height) });
      }
      const buf = await img.resize({ width: artW, height: artH - 30, fit: 'contain', background: '#000' }).png().toBuffer();
      parts.push({ input: label(`art: ${path.basename(a)}`, artW), left: 0, top: y });
      parts.push({ input: buf, left: 0, top: y + 30 });
      y += artH;
    }
    // Right: 2 x 2 stills.
    const views = ['front34', 'side', 'face', 'sit'];
    const cw = Math.floor((W - artW) / 2);
    const ch = Math.floor(H / 2);
    views.forEach((v, i) => {
      const f = path.join(shotsDir, `${prefix}_${look}_${v}.png`);
      if (!fs.existsSync(f)) return;
      const x = artW + (i % 2) * cw;
      const yy = Math.floor(i / 2) * ch;
      parts.push({ file: f, x, y: yy, v });
    });
    const comps = [];
    for (const p of parts) {
      if (p.file) {
        const buf = await sharp(p.file).resize({ width: cw, height: ch - 30, fit: 'cover' }).png().toBuffer();
        comps.push({ input: label(`3D ${look}: ${p.v} (${time})`, cw), left: p.x, top: p.y });
        comps.push({ input: buf, left: p.x, top: p.y + 30 });
      } else comps.push(p);
    }
    const out = path.join(shotsDir, `${prefix}_${look}.png`);
    await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } }).composite(comps).png({ compressionLevel: 9, palette: true, quality: 95, dither: 0.5 }).toFile(out);
    written.push(out);
  }
  return written;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };
  const prefix = opt('prefix', 'cat_match');
  const time = opt('time', 'night');
  const looks = opt('looks', 'shiro,kit_shiro,market').split(',');
  if (args.includes('--shoot')) {
    const cfg = JSON.stringify({ looks, prefix });
    execFileSync(
      'node',
      ['harness/bin/shoot.mjs', '--region', 'shiro_lab', '--time', time, '--hud', 'off', '--wait', '800', '--eval', `window.__catMatch=${cfg}`, '--script', 'harness/verify/scripts/cat_match.js', '--out', `${prefix}_scratch`],
      { cwd: ROOT, stdio: 'inherit', timeout: 300000 },
    );
  }
  for (const f of await drawCatMatch({ looks, prefix, time })) console.log(`sheet ${path.relative(ROOT, f)}`);
}
