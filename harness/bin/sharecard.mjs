#!/usr/bin/env node
// P2B-001: renders the placeholder link share image (Open Graph, 1200x630) and writes src/web/og_share_placeholder.jpg.
// The NEZUMI logo (src/ui/logo/logoSvg.ts) and the title tagline over the Chapter 1 key art, drawn in Chromium so the seal's
// ネズミ uses the bundled Noto Sans JP. The build (build/webHeadPlugin.mjs) copies the file to dist/og-image.jpg until
// Anmol's keyart_og_share is ingested; then the build uses that art instead and this file is only a fallback.
// Usage: node harness/bin/sharecard.mjs [--out <file.jpg>] [--art <keyart id>]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { R, parseArgs } from './lib.mjs';
import { launch } from './browser.mjs';
import { logoSvg } from '../../src/ui/logo/logoSvg.ts';
import { PAGE } from '../../src/web/pageHead.ts';

const args = parseArgs(process.argv.slice(2));
const out = path.resolve(args.out || R('src', 'web', 'og_share_placeholder.jpg'));
const artId = args.art || 'keyart_chapter1';
const { w: W, h: H } = PAGE.ogImage;
const TAGLINE = 'Small rat. Big clan. Long night.'; // the title screen's tagline (src/ui/title.ts)

const manifest = JSON.parse(fs.readFileSync(R('public', 'assets', 'manifest.json'), 'utf8'));
const art = manifest.images?.[artId];
if (!art) throw new Error(`${artId} is not in public/assets/manifest.json`);
// Pre crop the art with sharp (cover, a little below centre so the rat keeps its feet) and send it as a data URL.
const artJpg = await sharp(R('public', art.path)).resize(W, H, { fit: 'cover', position: 'centre' }).jpeg({ quality: 92 }).toBuffer();
const font = (rel) => fs.readFileSync(R('node_modules', '@fontsource', ...rel.split('/'))).toString('base64');
const jp = font('noto-sans-jp/files/noto-sans-jp-japanese-700-normal.woff2');
const raj = font('rajdhani/files/rajdhani-latin-600-normal.woff2');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'Noto Sans JP'; font-weight: 700; src: url(data:font/woff2;base64,${jp}) format('woff2'); }
@font-face { font-family: 'Rajdhani'; font-weight: 600; src: url(data:font/woff2;base64,${raj}) format('woff2'); }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #0B0E14; }
.art { position: absolute; inset: 0; background: url(data:image/jpeg;base64,${artJpg.toString('base64')}) center / cover no-repeat; }
.shade { position: absolute; inset: 0;
  background: linear-gradient(90deg, rgba(11,14,20,0.82) 0%, rgba(11,14,20,0.62) 34%, rgba(11,14,20,0.08) 62%, rgba(11,14,20,0) 100%),
              radial-gradient(ellipse at 50% 50%, rgba(11,14,20,0) 55%, rgba(11,14,20,0.45) 100%); }
.brand { position: absolute; left: 96px; top: 178px; width: 500px; }
.brand svg { display: block; width: 100%; height: auto; filter: drop-shadow(0 4px 14px rgba(0,0,0,0.55)); }
.tag { margin: 26px 0 0 4px; font: 600 34px/1 'Rajdhani', sans-serif; letter-spacing: 0.06em; color: #E8E0D0;
  text-shadow: 0 2px 10px rgba(0,0,0,0.7); }
</style></head><body><div class="art"></div><div class="shade"></div>
<div class="brand">${logoSvg({ keyline: true, idPrefix: 'og' })}<div class="tag">${TAGLINE}</div></div></body></html>`;

const { browser } = await launch();
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(async () => {
    await document.fonts.load("700 33px 'Noto Sans JP'", 'ネズミ');
    await document.fonts.load("600 34px 'Rajdhani'", 'Small');
    await document.fonts.ready;
  });
  const png = await page.screenshot({ type: 'png' });
  let q = 88;
  let jpg = await sharp(png).jpeg({ quality: q, mozjpeg: true }).toBuffer();
  while (jpg.length > 600_000 && q > 60) jpg = await sharp(png).jpeg({ quality: (q -= 6), mozjpeg: true }).toBuffer();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, jpg);
  const m = await sharp(jpg).metadata();
  console.log(`sharecard: ${path.relative(R(), out)} ${m.width}x${m.height} ${(jpg.length / 1024).toFixed(0)} KB (quality ${q}, art ${artId})`);
} finally {
  await browser.close();
}
