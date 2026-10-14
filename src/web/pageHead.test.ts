import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { buildHeadFiles, shareImageSource } from '../../build/webHeadPlugin.mjs';
import {
  HEAD_FILES,
  PAGE,
  PNG_ICONS,
  SITE_URL_FALLBACK,
  checkHead,
  faviconSvg,
  headTags,
  injectHead,
  normalizeSiteUrl,
  resolveSiteUrl,
  webManifest,
} from './pageHead';

const ROOT = path.resolve(__dirname, '..', '..');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

describe('site URL', () => {
  it('prefers VITE_SITE_URL, then CF_PAGES_URL, then the fallback', () => {
    expect(resolveSiteUrl({})).toBe(SITE_URL_FALLBACK);
    expect(resolveSiteUrl({ CF_PAGES_URL: 'https://abc123.nezumi.pages.dev' })).toBe('https://abc123.nezumi.pages.dev');
    expect(resolveSiteUrl({ VITE_SITE_URL: 'https://nezumi.example/', CF_PAGES_URL: 'https://x.pages.dev' })).toBe('https://nezumi.example');
    expect(resolveSiteUrl({ VITE_SITE_URL: '  ' })).toBe(SITE_URL_FALLBACK);
  });

  it('normalises paths, schemes and junk', () => {
    expect(normalizeSiteUrl('example.com/games/nezumi/')).toBe('https://example.com/games/nezumi');
    expect(normalizeSiteUrl('http://localhost:5173/?x=1#y')).toBe('http://localhost:5173');
    expect(normalizeSiteUrl('ftp://example.com')).toBeNull();
    expect(normalizeSiteUrl('https://')).toBeNull();
    expect(normalizeSiteUrl(undefined)).toBeNull();
  });
});

describe('page head tags', () => {
  it('the injected index.html passes every check, with absolute share URLs', () => {
    const html = injectHead(indexHtml, 'https://nezumi.example/play');
    expect(checkHead(html)).toEqual([]);
    expect(html).toContain('<meta property="og:image" content="https://nezumi.example/play/og-image.jpg" />');
    expect(html).toContain('<meta name="twitter:image" content="https://nezumi.example/play/og-image.jpg" />');
    expect(html).toContain('<meta property="og:url" content="https://nezumi.example/play/" />');
    // Tags land inside <head>, after the title, once.
    expect(html.indexOf('og:image"')).toBeGreaterThan(html.indexOf('</title>'));
    expect(html.indexOf('og:image"')).toBeLessThan(html.indexOf('</head>'));
    expect(html.match(/og:image"/g)).toHaveLength(1);
  });

  it('the check catches a bare page and relative share images', () => {
    const bare = checkHead(indexHtml);
    for (const p of ['missing meta description', 'missing meta og:image', 'twitter:card is not summary_large_image', 'missing SVG favicon link']) {
      expect(bare).toContain(p);
    }
    const relative = injectHead(indexHtml, 'https://a.b').replace(/content="https:\/\/a\.b\/og-image\.jpg"/g, 'content="./og-image.jpg"');
    expect(checkHead(relative)).toContain('og:image is not an absolute URL: ./og-image.jpg');
  });

  it('player facing text is plain: no em or en dashes, description at most 200 characters', () => {
    for (const t of [PAGE.description, PAGE.ogImageAlt, PAGE.shareTitle]) expect(t).not.toMatch(/[–—]/);
    expect(PAGE.description.length).toBeLessThanOrEqual(200);
    expect(headTags('https://a.b').join('\n')).not.toMatch(/[–—]/);
  });

  it('refuses a page without a title rather than skipping the tags', () => {
    expect(() => injectHead('<html><head></head></html>', 'https://a.b')).toThrow(/no <title>/);
  });

  it('the web manifest names only files the plugin writes', () => {
    const files = new Set<string>(Object.values(HEAD_FILES));
    const icons = webManifest()['icons'] as { src: string }[];
    for (const i of icons) expect(files.has(i.src.replace(/^\.\//, ''))).toBe(true);
  });

  it('the placeholder favicon is palette only, square and text free', () => {
    const svg = faviconSvg();
    expect(svg).toMatch(/viewBox="0 0 64 64"/);
    expect(svg).not.toMatch(/<text|<image|gradient|filter/);
    const colours = new Set((svg.match(/#[0-9A-Fa-f]{6}/g) ?? []).map((c) => c.toUpperCase()));
    expect([...colours].sort()).toEqual(['#0B0E14', '#FF9E3D']);
  });
});

describe('head files (the build plugin)', () => {
  it('writes every icon at its size, the manifest and a 1200x630 share image under 1 MB', async () => {
    const files = await buildHeadFiles(ROOT);
    for (const f of Object.values(HEAD_FILES)) expect(files[f], f).toBeDefined();
    for (const { file, size } of PNG_ICONS) {
      const m = await sharp(files[file]!).metadata();
      expect([m.format, m.width, m.height], file).toEqual(['png', size, size]);
    }
    const apple = await sharp(files[HEAD_FILES.apple]!).stats();
    expect(apple.isOpaque).toBe(true);
    const og = files[HEAD_FILES.ogImage]!;
    const m = await sharp(og).metadata();
    expect([m.format, m.width, m.height]).toEqual(['jpeg', PAGE.ogImage.w, PAGE.ogImage.h]);
    expect(og.byteLength).toBeLessThan(1_000_000);
    expect(JSON.parse(new TextDecoder().decode(files[HEAD_FILES.manifest]!)).name).toBe('NEZUMI');
  });
});

describe('share image (P2B-100)', () => {
  const overlay = path.join(ROOT, 'src', 'web', 'og_share_overlay.png');

  it('the title overlay is a 1200x630 PNG, clear at the corners and drawn in the middle', async () => {
    const m = await sharp(overlay).metadata();
    expect([m.format, m.width, m.height, m.hasAlpha]).toEqual(['png', PAGE.ogImage.w, PAGE.ogImage.h, true]);
    const alpha = async (left: number, top: number): Promise<number> =>
      // stats() reads the whole input, so cut the patch to a buffer first.
      (await sharp(await sharp(overlay).extract({ left, top, width: 60, height: 60 }).png().toBuffer()).stats()).channels[3]!.mean;
    expect(await alpha(0, 0)).toBeLessThan(5);
    expect(await alpha(PAGE.ogImage.w - 60, PAGE.ogImage.h - 60)).toBeLessThan(5);
    expect(await alpha(570, 180)).toBeGreaterThan(200); // the wordmark
  });

  it('uses keyart_og_share with the overlay once both exist, else the placeholder', () => {
    const src = shareImageSource(ROOT);
    const art = path.join(ROOT, 'public', 'assets', 'keyart', 'keyart_og_share.webp');
    if (fs.existsSync(art)) expect(src).toEqual({ kind: 'art', art, overlay });
    expect(shareImageSource(ROOT, {}).kind).toBe('placeholder');
    expect(shareImageSource(ROOT, { images: { keyart_og_share: { path: 'assets/keyart/nope.webp' } } }).kind).toBe('placeholder');
  });

  it('the built share image is the art (a corner matches the cropped art) with the title on top', async () => {
    const src = shareImageSource(ROOT);
    if (src.kind !== 'art') return;
    const og = (await buildHeadFiles(ROOT))[HEAD_FILES.ogImage]!;
    const { w, h } = PAGE.ogImage;
    const corner = async (img: sharp.Sharp): Promise<number[]> =>
      (await sharp(await img.extract({ left: 0, top: 0, width: 120, height: 120 }).png().toBuffer()).stats()).channels.slice(0, 3).map((c) => c.mean);
    const a = await corner(sharp(await sharp(src.art).resize(w, h, { fit: 'cover' }).toBuffer()));
    const b = await corner(sharp(Buffer.from(og)));
    for (let i = 0; i < 3; i++) expect(Math.abs(a[i]! - b[i]!)).toBeLessThan(6);
    const placeholder = fs.readFileSync(path.join(ROOT, 'src', 'web', 'og_share_placeholder.jpg')).toString('base64');
    expect(Buffer.from(og).toString('base64')).not.toBe(placeholder);
  });
});
