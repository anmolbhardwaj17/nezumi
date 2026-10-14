// P2B-001: the web page head as a Vite plugin. Injects the favicon, theme colour, description, Open Graph and Twitter tags
// into index.html (src/web/pageHead.ts has the tag list and the checks), and writes the icons, the web app manifest and
// the share image next to it: emitted into dist/ at build, served from memory by the dev server.
// Real art wins when it is ingested (public/assets/manifest.json): icon_favicon for every icon, keyart_og_share for the
// share image. Without it the icons come from the procedural rat head SVG and the share image from the committed
// src/web/og_share_placeholder.jpg (re-render it with node harness/bin/sharecard.mjs).
// P2B-100: keyart_og_share has no text by design; the title (logo plus tagline) is the committed transparent
// src/web/og_share_overlay.png (node harness/bin/sharecard.mjs --overlay), laid over the art here with sharp. Without the
// overlay the build keeps the placeholder, so the share card never goes out without the title.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { loadEnv } from 'vite';
import { HEAD_FILES, PAGE, PAGE_COLORS, PNG_ICONS, faviconSvg, injectHead, resolveSiteUrl, webManifest } from '../src/web/pageHead.ts';

const OG_MAX_BYTES = 1_000_000;
const OG_OVERLAY = ['src', 'web', 'og_share_overlay.png'];
const OG_PLACEHOLDER = ['src', 'web', 'og_share_placeholder.jpg'];

const readManifest = (root) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'public', 'assets', 'manifest.json'), 'utf8'));
  } catch {
    return {};
  }
};

/** The delivered file for an image id, or null when it has not been ingested (or the file is missing). */
const artFile = (root, manifest, id) => {
  const rel = manifest.images?.[id]?.path;
  if (!rel) return null;
  const f = path.join(root, 'public', rel);
  return fs.existsSync(f) ? f : null;
};

/**
 * Where the share image comes from: the delivered keyart_og_share with the title overlay (both must exist), else the
 * committed placeholder (which has the title drawn in).
 */
export function shareImageSource(root, manifest = readManifest(root)) {
  const art = artFile(root, manifest, 'keyart_og_share');
  const overlay = path.join(root, ...OG_OVERLAY);
  if (art && fs.existsSync(overlay)) return { kind: 'art', art, overlay };
  return { kind: 'placeholder', placeholder: path.join(root, ...OG_PLACEHOLDER) };
}

/** The art cropped to 1200x630 (cover) with the transparent title overlay on top, as a JPEG under 1 MB. */
export async function composeShareImage(artPath, overlayPath) {
  const { w, h } = PAGE.ogImage;
  const base = await sharp(artPath).resize(w, h, { fit: 'cover' }).flatten({ background: PAGE_COLORS.ink }).toBuffer();
  const title = await sharp(overlayPath).resize(w, h, { fit: 'fill' }).png().toBuffer();
  const raw = await sharp(base).composite([{ input: title }]).png().toBuffer();
  let q = 86;
  let jpg = await sharp(raw).jpeg({ quality: q, mozjpeg: true }).toBuffer();
  while (jpg.length > OG_MAX_BYTES * 0.9 && q > 50) jpg = await sharp(raw).jpeg({ quality: (q -= 8), mozjpeg: true }).toBuffer();
  return jpg;
}

/** Every head file as { name: Buffer }. */
export async function buildHeadFiles(root) {
  const manifest = readManifest(root);
  const iconArt = artFile(root, manifest, 'icon_favicon');
  const svg = Buffer.from(faviconSvg());
  // Render twice the target size and downsample, so the edges are smooth at 32 px.
  const icon = (size) =>
    iconArt
      ? sharp(iconArt).resize(size, size, { fit: 'contain', background: PAGE_COLORS.sodium })
      : sharp(svg, { density: Math.ceil((72 * size * 2) / 64) }).resize(size, size);
  const files = {};
  for (const { file, size } of PNG_ICONS) {
    // The apple touch icon must be opaque (iOS fills transparency with black).
    let img = icon(size);
    if (file === HEAD_FILES.apple) img = img.flatten({ background: PAGE_COLORS.sodium });
    files[file] = await img.png({ compressionLevel: 9 }).toBuffer();
  }
  files[HEAD_FILES.svg] = iconArt
    ? Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><image width="64" height="64" href="data:image/png;base64,${(
          await sharp(iconArt).resize(128, 128, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
        ).toString('base64')}"/></svg>`,
      )
    : svg;
  files[HEAD_FILES.manifest] = Buffer.from(`${JSON.stringify(webManifest(), null, 2)}\n`);
  const src = shareImageSource(root, manifest);
  if (src.kind === 'art') {
    files[HEAD_FILES.ogImage] = await composeShareImage(src.art, src.overlay);
  } else {
    if (!fs.existsSync(src.placeholder)) throw new Error('src/web/og_share_placeholder.jpg is missing: run node harness/bin/sharecard.mjs');
    files[HEAD_FILES.ogImage] = fs.readFileSync(src.placeholder);
  }
  return files;
}

const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };

export function webHeadPlugin() {
  let root = process.cwd();
  let siteUrl = '';
  let pending = null;
  const files = () => (pending ??= buildHeadFiles(root));
  return {
    name: 'nezumi-web-head',
    configResolved(config) {
      root = config.root;
      siteUrl = resolveSiteUrl({ ...process.env, ...loadEnv(config.mode, config.envDir ?? root, ['VITE_SITE_URL', 'CF_PAGES_URL']) });
    },
    transformIndexHtml: { order: 'pre', handler: (html) => injectHead(html, siteUrl) },
    async generateBundle() {
      for (const [fileName, source] of Object.entries(await files())) this.emitFile({ type: 'asset', fileName, source });
    },
    configureServer(server) {
      const names = new Set(Object.values(HEAD_FILES));
      server.middlewares.use(async (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '');
        if (!names.has(name)) return next();
        try {
          const body = (await files())[name];
          res.setHeader('Content-Type', MIME[path.extname(name)] ?? 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          res.end(body);
        } catch (e) {
          next(e);
        }
      });
    },
  };
}
