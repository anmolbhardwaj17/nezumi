// Rat face expression sheets (P2-073): composes the rat_face scenario shots into one image per rat.
// usage: node harness/bin/facesheet.mjs [variant ...]   (default haru tetsu ginko kobu gonzo)
// Reads harness/reports/shots/rat_face_<variant>_<preset>_<view>.png (views face_close, face_three_quarter), crops the
// middle of each shot, labels it and writes harness/reports/shots/rat_face_sheet_<variant>.png: five presets a row, the
// close-up row over the three quarter row. Also composes rat_face_blink.png and rat_face_glance.png from the sequences.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const shots = path.join(root, 'harness/reports/shots');
const PRESETS = ['neutral', 'curious', 'determined', 'suspicious', 'scared', 'surprised', 'angry', 'sad', 'smug', 'sleepy'];
const VIEWS = ['face_close', 'face_three_quarter'];
const CW = 384;
const CH = 288;
const LABEL = 26;

async function cell(file, label) {
  const meta = await sharp(file).metadata();
  // The face sits in the middle of the frame: keep the middle 70% of the width at a 4:3 cut.
  const w = Math.round(meta.width * 0.7);
  const h = Math.min(meta.height, Math.round((w * 3) / 4));
  const img = await sharp(file)
    .extract({ left: Math.round((meta.width - w) / 2), top: Math.round((meta.height - h) / 2), width: w, height: h })
    .resize({ width: CW, height: CH })
    .png()
    .toBuffer();
  const svg = Buffer.from(`<svg width="${CW}" height="${LABEL}"><rect width="100%" height="100%" fill="#101218"/><text x="8" y="19" font-family="Helvetica, Arial" font-size="17" fill="#e8e4dc">${label}</text></svg>`);
  return sharp({ create: { width: CW, height: CH + LABEL, channels: 3, background: '#000' } })
    .composite([{ input: svg, left: 0, top: 0 }, { input: img, left: 0, top: LABEL }])
    .png()
    .toBuffer();
}

async function grid(cells, cols, out) {
  if (!cells.length) return false;
  const rows = Math.ceil(cells.length / cols);
  const H = CH + LABEL;
  const buf = await sharp({ create: { width: CW * cols, height: H * rows, channels: 3, background: '#000' } })
    .composite(cells.map((c, i) => (c ? { input: c, left: (i % cols) * CW, top: Math.floor(i / cols) * H } : null)).filter(Boolean))
    .png()
    .toBuffer();
  await sharp(buf).toFile(path.join(shots, `${out}.png`));
  console.log(`wrote harness/reports/shots/${out}.png`);
  return true;
}

const blank = async () => sharp({ create: { width: CW, height: CH + LABEL, channels: 3, background: '#000' } }).png().toBuffer();
const variants = process.argv.slice(2).length ? process.argv.slice(2) : ['haru', 'tetsu', 'ginko', 'kobu', 'gonzo'];
for (const v of variants) {
  const cells = [];
  for (const half of [PRESETS.slice(0, 5), PRESETS.slice(5)]) {
    for (const view of VIEWS) {
      for (const p of half) {
        const f = path.join(shots, `rat_face_${v}_${p}_${view}.png`);
        cells.push(fs.existsSync(f) ? await cell(f, `${v} ${p} ${view === 'face_close' ? 'close' : '3/4'}`) : await blank());
      }
    }
  }
  await grid(cells, 5, `rat_face_sheet_${v}`);
}

// Sequences: rat_face_blink_<n>, rat_face_double_<n>, rat_face_glance_<dir>_<n>.
async function seq(prefix, label) {
  const out = [];
  for (let n = 1; n <= 12; n++) {
    const f = path.join(shots, `${prefix}_${n}.png`);
    if (fs.existsSync(f)) out.push(await cell(f, `${label} ${n}`));
  }
  return out;
}
const blink = [...(await seq('rat_face_blink', 'blink')), ...(await seq('rat_face_double', 'double'))];
await grid(blink, 6, 'rat_face_blinks');
const glance = [];
for (const d of ['left', 'right', 'up', 'left_far', 'right_far']) glance.push(...(await seq(`rat_face_glance_${d}`, `glance ${d.replace('_', ' ')}`)));
await grid(glance, 4, 'rat_face_glances');
