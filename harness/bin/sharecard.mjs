#!/usr/bin/env node
// The link share image (Open Graph, 1200x630). The NEZUMI logo (src/ui/logo/logoSvg.ts) and the title tagline are drawn in
// Chromium so the seal's ネズミ uses the bundled Noto Sans JP (sharp's SVG renderer cannot load it). Two outputs:
//   default    (P2B-001) the placeholder: logo and tagline over keyart_chapter1, left aligned, a full JPEG
//              (src/web/og_share_placeholder.jpg). The build uses it only when keyart_og_share is missing.
//   --overlay  (P2B-100) the title alone on a transparent 1200x630 PNG (src/web/og_share_overlay.png), centred in the calm
//              middle band that Anmol's keyart_og_share keeps free for it. The build (build/webHeadPlugin.mjs) lays it
//              over the delivered art with sharp, so new art needs no browser and no re-render.
// Usage: node harness/bin/sharecard.mjs [--overlay] [--out <file>] [--art <keyart id>] [--preview <file.jpg>]
//   --preview (with --overlay) also writes the overlay composited over keyart_og_share, as the build does.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { R, parseArgs } from './lib.mjs';
import { launch } from './browser.mjs';
import { logoSvg } from '../../src/ui/logo/logoSvg.ts';
import { PAGE } from '../../src/web/pageHead.ts';

const args = parseArgs(process.argv.slice(2));
const overlay = Boolean(args.overlay);
const out = path.resolve(args.out || R('src', 'web', overlay ? 'og_share_overlay.png' : 'og_share_placeholder.jpg'));
const artId = args.art || 'keyart_chapter1';
const { w: W, h: H } = PAGE.ogImage;
const TAGLINE = 'Small rat. Big clan. Long night.'; // the title screen's tagline (src/ui/title.ts)

const font = (rel) => fs.readFileSync(R('node_modules', '@fontsource', ...rel.split('/'))).toString('base64');
const jp = font('noto-sans-jp/files/noto-sans-jp-japanese-700-normal.woff2');
const raj = font('rajdhani/files/rajdhani-latin-600-normal.woff2');
const fontCss = `@font-face { font-family: 'Noto Sans JP'; font-weight: 700; src: url(data:font/woff2;base64,${jp}) format('woff2'); }
@font-face { font-family: 'Rajdhani'; font-weight: 600; src: url(data:font/woff2;base64,${raj}) format('woff2'); }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; }`;
const tagCss = `font: 600 34px/1 'Rajdhani', sans-serif; letter-spacing: 0.06em; color: #E8E0D0;`;

let html;
if (overlay) {
  // Transparent page: a soft ink pool behind the title (so it reads over the blurred city glow), then the logo and the
  // tagline centred in the middle band (the art prompt keeps the middle 60 percent wide, 50 percent tall calm).
  html = `<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}
html, body { background: transparent; }
.shade { position: absolute; inset: 0;
  background: radial-gradient(ellipse 470px 230px at 50% 44%, rgba(11,14,20,0.62) 0%, rgba(11,14,20,0.42) 55%, rgba(11,14,20,0) 100%); }
.brand { position: absolute; left: 50%; top: 128px; width: 470px; transform: translateX(-50%); }
.brand svg { display: block; width: 100%; height: auto; filter: drop-shadow(0 4px 14px rgba(0,0,0,0.6)); }
.tag { margin: 24px 0 0 0; text-align: center; white-space: nowrap; ${tagCss}
  text-shadow: 0 2px 4px rgba(0,0,0,0.85), 0 2px 14px rgba(0,0,0,0.75); }
</style></head><body><div class="shade"></div>
<div class="brand">${logoSvg({ keyline: true, idPrefix: 'og' })}<div class="tag">${TAGLINE}</div></div></body></html>`;
} else {
  const manifest = JSON.parse(fs.readFileSync(R('public', 'assets', 'manifest.json'), 'utf8'));
  const art = manifest.images?.[artId];
  if (!art) throw new Error(`${artId} is not in public/assets/manifest.json`);
  // Pre crop the art with sharp (cover) and send it as a data URL.
  const artJpg = await sharp(R('public', art.path)).resize(W, H, { fit: 'cover', position: 'centre' }).jpeg({ quality: 92 }).toBuffer();
  html = `<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}
html, body { background: #0B0E14; }
.art { position: absolute; inset: 0; background: url(data:image/jpeg;base64,${artJpg.toString('base64')}) center / cover no-repeat; }
.shade { position: absolute; inset: 0;
  background: linear-gradient(90deg, rgba(11,14,20,0.82) 0%, rgba(11,14,20,0.62) 34%, rgba(11,14,20,0.08) 62%, rgba(11,14,20,0) 100%),
              radial-gradient(ellipse at 50% 50%, rgba(11,14,20,0) 55%, rgba(11,14,20,0.45) 100%); }
.brand { position: absolute; left: 96px; top: 178px; width: 500px; }
.brand svg { display: block; width: 100%; height: auto; filter: drop-shadow(0 4px 14px rgba(0,0,0,0.55)); }
.tag { margin: 26px 0 0 4px; ${tagCss} text-shadow: 0 2px 10px rgba(0,0,0,0.7); }
</style></head><body><div class="art"></div><div class="shade"></div>
<div class="brand">${logoSvg({ keyline: true, idPrefix: 'og' })}<div class="tag">${TAGLINE}</div></div></body></html>`;
}

const { browser } = await launch();
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(async () => {
    await document.fonts.load("700 33px 'Noto Sans JP'", 'ネズミ');
    await document.fonts.load("600 34px 'Rajdhani'", 'Small');
    await document.fonts.ready;
  });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (overlay) {
    const png = await page.screenshot({ type: 'png', omitBackground: true });
    const buf = await sharp(png).png({ compressionLevel: 9, palette: false }).toBuffer();
    fs.writeFileSync(out, buf);
    const m = await sharp(buf).metadata();
    console.log(`sharecard: ${path.relative(R(), out)} ${m.width}x${m.height} ${m.channels} channels ${(buf.length / 1024).toFixed(0)} KB (title overlay)`);
    if (args.preview) {
      const { composeShareImage } = await import('../../build/webHeadPlugin.mjs');
      const manifest = JSON.parse(fs.readFileSync(R('public', 'assets', 'manifest.json'), 'utf8'));
      const art = manifest.images?.keyart_og_share;
      if (!art) throw new Error('keyart_og_share is not ingested: no preview');
      const jpg = await composeShareImage(R('public', art.path), out);
      fs.writeFileSync(path.resolve(String(args.preview)), jpg);
      console.log(`sharecard: preview ${args.preview} ${(jpg.length / 1024).toFixed(0)} KB`);
    }
  } else {
    const png = await page.screenshot({ type: 'png' });
    let q = 88;
    let jpg = await sharp(png).jpeg({ quality: q, mozjpeg: true }).toBuffer();
    while (jpg.length > 600_000 && q > 60) jpg = await sharp(png).jpeg({ quality: (q -= 6), mozjpeg: true }).toBuffer();
    fs.writeFileSync(out, jpg);
    const m = await sharp(jpg).metadata();
    console.log(`sharecard: ${path.relative(R(), out)} ${m.width}x${m.height} ${(jpg.length / 1024).toFixed(0)} KB (quality ${q}, art ${artId})`);
  }
} finally {
  await browser.close();
}
