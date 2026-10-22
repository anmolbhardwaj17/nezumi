// P4-044: one sheet of every seated or dozing human (rows) from the back, back three quarter, side and rat height (columns), from
// the seated_<name>_<view>.png shots of harness/verify/scripts/human_seated.js (scenario human_seated).
// usage: node harness/bin/seatsheet.mjs [prefix=seated] [out=seated_sheet] [width=1600]   -> harness/reports/shots/<out>.png
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const dir = path.join(root, 'harness/reports/shots');
const prefix = process.argv[2] ?? 'seated';
const out = process.argv[3] ?? 'seated_sheet';
const width = Number(process.argv[4] ?? 1600);
const VIEWS = ['back', 'back_34', 'side', 'rat_back'];
const names = [...new Set(fs.readdirSync(dir).filter((f) => f.startsWith(`${prefix}_`) && f.endsWith('_back.png') && !f.endsWith('_rat_back.png')).map((f) => f.slice(prefix.length + 1, -'_back.png'.length)))].sort();
if (names.length === 0) {
  console.log(`no ${prefix}_*_back.png shots in ${dir}`);
  process.exit(1);
}
const cw = Math.floor(width / VIEWS.length);
const ch = Math.round((cw * 9) / 16);
const cells = [];
for (const [r, name] of names.entries()) {
  for (const [c, view] of VIEWS.entries()) {
    const f = path.join(dir, `${prefix}_${name}_${view}.png`);
    if (!fs.existsSync(f)) continue;
    const img = await sharp(f).resize({ width: cw, height: ch, fit: 'cover' }).png().toBuffer();
    const label = Buffer.from(`<svg width="${cw}" height="22"><rect width="100%" height="100%" fill="black" fill-opacity="0.55"/><text x="6" y="16" font-family="sans-serif" font-size="14" fill="white">${name} ${view}</text></svg>`);
    cells.push({ input: img, left: c * cw, top: r * ch }, { input: label, left: c * cw, top: r * ch });
  }
}
await sharp({ create: { width: cw * VIEWS.length, height: ch * names.length, channels: 3, background: '#000' } }).composite(cells).png().toFile(path.join(dir, `${out}.png`));
console.log(`wrote harness/reports/shots/${out}.png (${names.length} rows: ${names.join(', ')})`);
