#!/usr/bin/env node
// P7-449: cuts the captured promo frames (promoclip.mjs) into the hover clip and encodes it. Capture only, no game code.
//   node harness/bin/promocompose.mjs <edit.json>
// edit.json: {"fps": 30, "size": [1600, 1000], "out": [[1600, 1000, "nezumi_hover_1600x1000.mp4"], [800, 500, "..."]],
//   "shots": [{"clip", "from", "n", "zoom": [z0, z1], "center": [cx, cy] | [[cx0, cy0], [cx1, cy1]], "fadeOut"?, "dissolveIn"?}],
//   "logo": {"file", "n", "width", "pop", "fadeIn", "fadeOut", "bg"}}
// Each shot takes `n` captured frames from frame `from`, cropped by `zoom` (eased from z0 to z1) around `center` (fractions of
// the frame). The logo card pops in (scale overshoot) on `bg` and fades to black at the end so the loop restarts cleanly.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { H } from './lib.mjs';

const edit = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const [W, Hh] = edit.size;
const frameDir = H('reports', 'promo', 'frames');
const outDir = H('reports', 'promo', 'out_frames');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
let k = 0;
const list = [];
const black = await sharp({ create: { width: W, height: Hh, channels: 3, background: '#000000' } }).raw().toBuffer();

async function shotFrame(s, i) {
  const src = path.join(frameDir, s.clip, `${String(s.from + i).padStart(4, '0')}.jpg`);
  const meta = await sharp(src).metadata();
  const u = s.n > 1 ? smooth(i / (s.n - 1)) : 0;
  const z = lerp(s.zoom?.[0] ?? 1, s.zoom?.[1] ?? 1, u);
  const c0 = Array.isArray(s.center?.[0]) ? s.center[0] : (s.center ?? [0.5, 0.5]);
  const c1 = Array.isArray(s.center?.[0]) ? s.center[1] : c0;
  const cx = lerp(c0[0], c1[0], u) * meta.width;
  const cy = lerp(c0[1], c1[1], u) * meta.height;
  const w = Math.round(meta.width / z), h = Math.round(meta.height / z);
  const left = Math.max(0, Math.min(meta.width - w, Math.round(cx - w / 2)));
  const top = Math.max(0, Math.min(meta.height - h, Math.round(cy - h / 2)));
  return sharp(src).extract({ left, top, width: w, height: h }).resize(W, Hh, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
}

function mix(a, b, t) {
  const o = Buffer.alloc(a.length);
  for (let j = 0; j < a.length; j++) o[j] = Math.round(a[j] * (1 - t) + b[j] * t);
  return o;
}

async function write(buf) {
  const f = path.join(outDir, `${String(k).padStart(4, '0')}.png`);
  await sharp(buf, { raw: { width: W, height: Hh, channels: 3 } }).png({ compressionLevel: 3 }).toFile(f);
  k++;
}

// P7-449 v3: `grade` (0..1) pulls each shot's mean colour toward the mean of all shots (per channel gain, so neighbouring
// shots do not jump in a dissolve); a shot's `overlap` (frames) is a true cross dissolve of both moving shots (eased); the
// logo's `overlap` dissolves the last shot into the card; `loopIn` (frames) ends the clip by rising from black onto the first
// frame, so the loop restarts on the very picture the poster shows.
const gains = edit.shots.map(() => [1, 1, 1]);
if (edit.grade) {
  const means = [];
  for (const s of edit.shots) {
    const acc = [0, 0, 0];
    const picks = [0, Math.floor(s.n / 2), s.n - 1];
    for (const i of picks) {
      const st = await sharp(await shotFrame(s, i), { raw: { width: W, height: Hh, channels: 3 } }).stats();
      for (let c = 0; c < 3; c++) acc[c] += st.channels[c].mean / picks.length;
    }
    means.push(acc);
  }
  const target = [0, 1, 2].map((c) => means.reduce((a, m) => a + m[c], 0) / means.length);
  means.forEach((m, i) => { gains[i] = m.map((v, c) => Math.min(1.25, Math.max(0.8, Math.pow(target[c] / Math.max(1, v), edit.grade)))); });
  console.log(`grade: means ${JSON.stringify(means.map((m) => m.map((v) => Math.round(v))))} gains ${JSON.stringify(gains.map((g) => g.map((v) => +v.toFixed(3))))}`);
}
function applyGain(buf, g) {
  if (g[0] === 1 && g[1] === 1 && g[2] === 1) return buf;
  const o = Buffer.alloc(buf.length);
  for (let j = 0; j < buf.length; j += 3) {
    o[j] = Math.min(255, Math.round(buf[j] * g[0]));
    o[j + 1] = Math.min(255, Math.round(buf[j + 1] * g[1]));
    o[j + 2] = Math.min(255, Math.round(buf[j + 2] * g[2]));
  }
  return o;
}

// Logo card.
const L = edit.logo;
const bg = await sharp({ create: { width: W, height: Hh, channels: 3, background: L.bg ?? '#0B0E14' } }).png().toBuffer();
// A soft vignette so the card is not a flat slab.
const vig = Buffer.from(`<svg width="${W}" height="${Hh}"><defs><radialGradient id="g" cx="50%" cy="50%" r="70%"><stop offset="0%" stop-color="#1a2130" stop-opacity="1"/><stop offset="100%" stop-color="#05070b" stop-opacity="1"/></radialGradient></defs><rect width="${W}" height="${Hh}" fill="url(#g)"/></svg>`);
const card = await sharp(bg).composite([{ input: vig }]).png().toBuffer();
const cardRaw = await sharp(card).removeAlpha().raw().toBuffer();
const lm = await sharp(L.file).metadata();
const backOut = (t) => { const c1 = L.overshoot ?? 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
async function logoFrame(i0) {
  // `logoDelay`: the card alone for that many frames (it dissolves in clean), then the logo fades in and pops.
  const d = L.logoDelay ?? 0;
  if (i0 < d) return cardRaw;
  const i = i0 - d;
  const tp = Math.min(1, i / Math.max(1, L.pop));
  const sc = lerp(L.from ?? 0.82, 1, backOut(tp));
  const lw = Math.round(W * L.width * sc);
  const lh = Math.round(lw * lm.height / lm.width);
  const logo = await sharp(L.file).resize(lw, lh, { kernel: 'lanczos3' }).png().toBuffer();
  let buf = await sharp(card).composite([{ input: logo, left: Math.round((W - lw) / 2), top: Math.round((Hh - lh) / 2) }]).removeAlpha().raw().toBuffer();
  // Logo opacity in over `fadeIn` frames (card from black over the same frames); with `logoIn` the card is there and only the logo fades in.
  if (i < (L.fadeIn ?? 0)) {
    const t = (i + 1) / (L.fadeIn + 1);
    buf = mix(mix(black, cardRaw, t), buf, t);
  } else if (i < (L.logoIn ?? 0)) buf = mix(cardRaw, buf, smooth((i + 1) / (L.logoIn + 1)));
  if (i0 >= L.n - L.fadeOut) buf = mix(buf, black, smooth((i0 - (L.n - L.fadeOut) + 1) / (L.fadeOut + 1)));
  return buf;
}

const items = [...edit.shots.map((s, si) => ({ kind: 'shot', s, si, n: s.n, overlap: s.overlap ?? 0 })), { kind: 'logo', n: L.n, overlap: L.overlap ?? 0 }];
let at = 0;
items.forEach((it, i) => { it.start = i === 0 ? 0 : at - it.overlap; at = it.start + it.n; });
const total = at;
const prevTail = new Map();
async function itemFrame(it, i) {
  if (it.kind === 'logo') return logoFrame(i);
  const s = it.s;
  let buf = applyGain(await shotFrame(s, i), gains[it.si]);
  // A short cross dissolve from the previous shot's last frame (v1, v2).
  const pt = prevTail.get(it.si);
  if (s.dissolveIn && pt && i < s.dissolveIn) buf = mix(pt, buf, (i + 1) / (s.dissolveIn + 1));
  if (s.fadeIn && i < s.fadeIn) buf = mix(black, buf, smooth((i + 1) / (s.fadeIn + 1)));
  if (s.fadeOut && i >= s.n - s.fadeOut) buf = mix(buf, black, (i - (s.n - s.fadeOut) + 1) / s.fadeOut);
  if (i === s.n - 1) prevTail.set(it.si + 1, buf);
  return buf;
}
let first = null;
for (let t = 0; t < total; t++) {
  const act = items.filter((it) => t >= it.start && t < it.start + it.n);
  let buf = await itemFrame(act[0], t - act[0].start);
  if (act[1]) {
    const nb = await itemFrame(act[1], t - act[1].start);
    buf = mix(buf, nb, smooth((t - act[1].start + 1) / (act[1].overlap + 1)));
  }
  if (t === 0) first = buf;
  await write(buf);
}
for (let i = 0; i < (edit.loopIn ?? 0); i++) await write(mix(black, first, smooth((i + 1) / edit.loopIn)));
console.log(`frames: ${k} (${(k / edit.fps).toFixed(2)} s); items ${JSON.stringify(items.map((it) => ({ clip: it.s?.clip ?? 'logo', start: it.start, n: it.n, overlap: it.overlap, t: +(it.start / edit.fps).toFixed(2) })))}`);

const promo = H('reports', 'promo');
for (const [ow, oh, name, crf] of edit.out) {
  const file = path.join(promo, name);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(edit.fps), '-i', path.join(outDir, '%04d.png'),
    '-vf', `scale=${ow}:${oh}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', String(crf ?? 20),
    '-profile:v', 'high', '-level', '4.0', '-tune', 'film', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', file]);
  console.log(`${file} ${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
}
if (edit.poster) {
  // (the poster is the first composed frame; out_frames is removed after it, it is about 500 MB of PNG)
  const [pw, ph, name] = edit.poster;
  const f = path.join(promo, name);
  await sharp(path.join(outDir, '0000.png')).resize(pw, ph, { kernel: 'lanczos3' }).jpeg({ quality: 90, mozjpeg: true }).toFile(f);
  console.log(`${f} ${(fs.statSync(f).size / 1e3).toFixed(0)} KB`);
}
if (!process.argv.includes('--keep-frames')) fs.rmSync(outDir, { recursive: true, force: true });
