#!/usr/bin/env node
// Game history gallery for Anmol: copies a few screenshots into ~/Downloads/ratgame, skipping any that look like
// one already saved. Similarity is a 64-bit difference hash (dHash) of a small grey thumbnail, so re-rendered
// regression shots (same scene, slightly different rain) count as repeats, while new scenes or a changed look count as new.
// This is the one place the harness writes outside the repo, by Anmol's request (decisions.md 2026-10-07).
// Usage: node harness/bin/gallery.mjs [--max 6] [--others 1] [--all]   (--all considers every shot, default only the newest 120)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { PATHS } from './lib.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); const v = i >= 0 ? Number(args[i + 1]) : NaN; return Number.isFinite(v) ? v : def; };
const max = opt('--max', 3);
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
// Keep it to a trickle (Anmol: "not a lot"): at most one batch per 2 hours unless --force.
const lastAt = index.saved.length ? Date.parse(index.saved[index.saved.length - 1].at) : 0;
if (!args.includes('--force') && Date.now() - lastAt < 2 * 3600 * 1000) { console.log('gallery: skipped (last batch less than 2 hours ago)'); process.exit(0); }
const known = index.saved.map((s) => BigInt('0x' + s.hash));

const listShots = (keep) => {
  let l = fs.readdirSync(PATHS.shots).filter((f) => f.endsWith('.png') && keep(f))
    .map((f) => ({ f, t: fs.statSync(path.join(PATHS.shots, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  return args.includes('--all') ? l : l.slice(0, 120);
};
let shots = listShots((f) => !SKIP.test(f));
// "Others" (art bench, verifier angles, debug views): Anmol wants a few of these too, so at most one per run.
const others = listShots((f) => SKIP.test(f));
const maxOthers = opt('--others', 1);
// Random order so each run picks a different mix, as asked.
for (let i = shots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [shots[i], shots[j]] = [shots[j], shots[i]]; }

const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}`; // local time
let added = 0;
for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
let addedOthers = 0;
const pool = [...shots.map((x) => ({ ...x, other: false })), ...others.map((x) => ({ ...x, other: true }))];
for (const { f, other } of pool) {
  if (other ? addedOthers >= maxOthers : added >= max) continue;
  if (added >= max && addedOthers >= maxOthers) break;
  const src = path.join(PATHS.shots, f);
  let h; try { h = await dhash(src); } catch { continue; }
  if (known.some((k) => dist(k, h) <= SAME)) continue;
  const name = `${stamp}_${f}`;
  fs.copyFileSync(src, path.join(OUT, name));
  known.push(h);
  index.saved.push({ file: name, from: f, hash: h.toString(16).padStart(16, '0'), at: new Date().toISOString(), other });
  if (other) addedOthers++; else added++;
}
fs.writeFileSync(INDEX, JSON.stringify(index, null, 2));
console.log(`gallery: ${added + addedOthers} new picture${added + addedOthers === 1 ? '' : 's'} (${addedOthers} other) saved to ${OUT} (${index.saved.length} in total)`);
