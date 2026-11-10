// Side by side: each portrait_human_* next to the 3D human (shots p_<variant>_<view>.png from a human_lab script).
// usage: [HS_PREFIX=dev] node harness/bin/humansheet.mjs [kind=char] [out=human_vs_portrait]   (kind: char | bust | face, the human_<kind>_<variant>.png shots of the human_lab scenario;
// a name like p_<variant>_<view>.png from a custom script also works; writes harness/reports/shots/<out>.png and <out>_<variant>.png)
// HS_IDS=kujo_staff,dock_worker picks other variants; HS_SHOT=human_ch5_{id}_{view} names their shots (P6-050).
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const view = process.argv[2] ?? 'char';
const out = process.argv[3] ?? 'human_vs_portrait';
const ids = process.env.HS_IDS ? process.env.HS_IDS.split(',') : ['night_cook', 'officer', 'mori', 'sweeper', 'shopkeeper', 'jogger'];
const H = 720;
const cells = [];
for (const id of ids) {
  const art = await sharp(path.join(root, 'public/assets/portraits', `portrait_human_${id}.webp`)).flatten({ background: '#1a1c24' }).resize({ height: H }).png().toBuffer();
  let shotFile = process.env.HS_SHOT
    ? path.join(root, 'harness/reports/shots', `${process.env.HS_SHOT.replace('{id}', id).replace('{view}', view)}.png`)
    : path.join(root, 'harness/reports/shots', `${process.env.HS_PREFIX ?? 'human'}_${view}_${id}.png`);
  if (!fs.existsSync(shotFile)) shotFile = path.join(root, 'harness/reports/shots', `p_${id}_${view}.png`);
  if (!fs.existsSync(shotFile)) continue;
  const meta = await sharp(shotFile).metadata();
  // Wide scenario shots: crop the centre (the human is centred) to a portrait cell like the art.
  const cropW = Math.min(meta.width, Math.round(meta.height * 0.72));
  const shot = await sharp(shotFile).extract({ left: Math.round((meta.width - cropW) / 2), top: 0, width: cropW, height: meta.height }).resize({ height: H }).png().toBuffer();
  const aw = (await sharp(art).metadata()).width;
  const sw = (await sharp(shot).metadata()).width;
  const pair = await sharp({ create: { width: aw + sw, height: H, channels: 3, background: '#000' } }).composite([{ input: art, left: 0, top: 0 }, { input: shot, left: aw, top: 0 }]).png().toBuffer();
  await sharp(pair).toFile(path.join(root, 'harness/reports/shots', `${out}_${id}.png`));
  cells.push({ pair, w: aw + sw });
}
const cols = Math.min(3, cells.length);
const rowsN = Math.ceil(cells.length / cols);
const cw = Math.max(...cells.map((c) => c.w));
const sheet = await sharp({ create: { width: cw * cols, height: H * rowsN, channels: 3, background: '#000' } })
  .composite(cells.map((c, i) => ({ input: c.pair, left: (i % cols) * cw, top: Math.floor(i / cols) * H })))
  .png()
  .toBuffer();
await sharp(sheet).resize({ width: 1600 }).toFile(path.join(root, 'harness/reports/shots', `${out}.png`));
console.log(`wrote harness/reports/shots/${out}.png and ${out}_<variant>.png`);
