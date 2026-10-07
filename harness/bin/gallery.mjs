#!/usr/bin/env node
// Game history gallery for Anmol: copies a few screenshots into ~/Downloads/ratgame, skipping any that look like
// one already saved. Similarity is a 64-bit difference hash (dHash) of a small grey thumbnail, so re-rendered
// regression shots (same scene, slightly different rain) count as repeats, while new scenes or a changed look count as new.
// This is the one place the harness writes outside the repo, by Anmol's request (decisions.md 2026-10-07).
// Usage: node harness/bin/gallery.mjs [--max 6] [--all]   (--all considers every shot, default only the newest 120)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { PATHS } from './lib.mjs';

const args = process.argv.slice(2);
const max = Number(args[args.indexOf('--max') + 1]) || 6;
const OUT = path.join(os.homedir(), 'Downloads', 'ratgame');
const INDEX = path.join(OUT, '.index.json');
const SAME = 10; // Hamming distance at or under this (of 64 bits) counts as the same picture
// Debug, verifier and art-bench test shots are skipped: the gallery is for the game itself (scenes, missions, characters, UI).
const SKIP = /^(qa_|v_|v1|v2|tmp|test_|p0|p8_|camera_|evaltest|own_|mine_|d0_|d1_|b_|a_|q_|r_|s_|art_|fit_|rev_|review_|shot_|perf_|play_|burlap|m_|crop|pair|base|swapped|nav_|region_)/;

async function dhash(file) {
  const { data } = await sharp(file).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let h = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) h = (h << 1n) | (data[y * 9 + x] > data[y * 9 + x + 1] ? 1n : 0n);
  return h;
}
const dist = (a, b) => { let x = a ^ b, n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };

fs.mkdirSync(OUT, { recursive: true });
const index = fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, 'utf8')) : { saved: [] };
const known = index.saved.map((s) => BigInt('0x' + s.hash));

let shots = fs.readdirSync(PATHS.shots).filter((f) => f.endsWith('.png') && !SKIP.test(f))
  .map((f) => ({ f, t: fs.statSync(path.join(PATHS.shots, f)).mtimeMs })).sort((a, b) => b.t - a.t);
if (!args.includes('--all')) shots = shots.slice(0, 120);
// Random order so each run picks a different mix, as asked.
for (let i = shots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [shots[i], shots[j]] = [shots[j], shots[i]]; }

const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}`; // local time
let added = 0;
for (const { f } of shots) {
  if (added >= max) break;
  const src = path.join(PATHS.shots, f);
  let h; try { h = await dhash(src); } catch { continue; }
  if (known.some((k) => dist(k, h) <= SAME)) continue;
  const name = `${stamp}_${f}`;
  fs.copyFileSync(src, path.join(OUT, name));
  known.push(h);
  index.saved.push({ file: name, from: f, hash: h.toString(16).padStart(16, '0'), at: new Date().toISOString() });
  added++;
}
fs.writeFileSync(INDEX, JSON.stringify(index, null, 2));
console.log(`gallery: ${added} new picture${added === 1 ? '' : 's'} saved to ${OUT} (${index.saved.length} in total)`);
