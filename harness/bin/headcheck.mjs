#!/usr/bin/env node
// P2B-001: checks the built page head in dist/: every tag in dist/index.html (src/web/pageHead.ts checkHead, share
// images absolute), every head file present at its size, the share image 1200x630 and under 1 MB.
// Usage: node harness/bin/headcheck.mjs [--build] [--site https://example.com]   (--site builds with VITE_SITE_URL set
// and checks the share URLs use it). Exits 1 on any problem. The in-browser twin is the verify scenario web_head.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { R, parseArgs } from './lib.mjs';
import { HEAD_FILES, PAGE, PNG_ICONS, checkHead, normalizeSiteUrl } from '../../src/web/pageHead.ts';

const args = parseArgs(process.argv.slice(2));
const site = args.site ? normalizeSiteUrl(String(args.site)) : null;
if (args.site && !site) { console.error(`headcheck: --site ${args.site} is not a usable URL`); process.exit(2); }
if (args.build || site) {
  const env = { ...process.env, FORCE_COLOR: '0', ...(site ? { VITE_SITE_URL: site } : {}) };
  const r = spawnSync('npx', ['vite', 'build'], { cwd: R(), encoding: 'utf8', env });
  if (r.status !== 0) { console.error(`headcheck: build failed\n${(r.stdout || '') + (r.stderr || '')}`); process.exit(1); }
}

const dist = R('dist');
const problems = [];
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
problems.push(...checkHead(html));
if (site && !html.includes(`content="${site}/${PAGE.ogImage.path}"`)) problems.push(`og:image does not use the site URL ${site}`);
for (const f of Object.values(HEAD_FILES)) if (!fs.existsSync(path.join(dist, f))) problems.push(`dist/${f} is missing`);
for (const { file, size } of PNG_ICONS) {
  const p = path.join(dist, file);
  if (!fs.existsSync(p)) continue;
  const m = await sharp(p).metadata();
  if (m.format !== 'png' || m.width !== size || m.height !== size) problems.push(`${file} is ${m.format} ${m.width}x${m.height}, not png ${size}`);
}
const og = path.join(dist, HEAD_FILES.ogImage);
if (fs.existsSync(og)) {
  const m = await sharp(og).metadata();
  const bytes = fs.statSync(og).size;
  if (m.width !== PAGE.ogImage.w || m.height !== PAGE.ogImage.h) problems.push(`share image is ${m.width}x${m.height}`);
  if (bytes >= 1_000_000) problems.push(`share image is ${bytes} bytes (limit 1 MB)`);
  console.log(`share image ${HEAD_FILES.ogImage}: ${m.format} ${m.width}x${m.height}, ${(bytes / 1024).toFixed(0)} KB`);
}
const ogUrl = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
console.log(`og:image ${ogUrl}`);
if (problems.length) {
  console.log(`HEADCHECK FAIL\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`HEADCHECK OK: ${Object.keys(HEAD_FILES).length} head files, every tag present`);
