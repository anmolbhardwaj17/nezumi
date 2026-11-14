/**
 * The web page head (P2B-001): favicon links, theme colour, meta description, Open Graph and Twitter card tags, the web
 * app manifest and the procedural favicon. Pure strings only (no DOM, no Node), so the Vite plugin
 * (`build/webHeadPlugin.mjs`), the unit test and the dist check (`harness/bin/headcheck.mjs`) share one source.
 *
 * The site URL is not known yet (Cloudflare Pages is the plan, README "Deploying"): `VITE_SITE_URL` wins, then Cloudflare
 * Pages' own `CF_PAGES_URL` at build time, then `SITE_URL_FALLBACK`. Share images need absolute URLs, so they are built
 * from it; favicon links stay relative because the game is also served under `/play/` (vite `base: './'`).
 */

export const SITE_URL_FALLBACK = 'https://nezumi.pages.dev';

/** Palette tokens (STYLE_BIBLE "Palette"). */
export const PAGE_COLORS = { ink: '#0B0E14', sodium: '#FF9E3D', bone: '#E8E0D0' } as const;

export const PAGE = {
  title: 'NEZUMI',
  shareTitle: 'NEZUMI: a rat stealth adventure',
  description:
    'A 3D stealth adventure in your browser. You are Haru, a young courier rat who carries secret messages for the yakuza through the rainy night streets of Kurohama.',
  themeColor: PAGE_COLORS.ink,
  ogImageAlt: 'The NEZUMI logo over a rat on a wet street at night, lanterns and neon reflected in the puddles.',
  ogImage: { path: 'og-image.jpg', w: 1200, h: 630 },
} as const;

/** Every file the plugin writes next to index.html (dist root). */
export const HEAD_FILES = {
  svg: 'favicon.svg',
  png32: 'favicon-32.png',
  apple: 'apple-touch-icon.png',
  png192: 'icon-192.png',
  png512: 'icon-512.png',
  manifest: 'site.webmanifest',
  ogImage: PAGE.ogImage.path,
} as const;

/** PNG icons and their pixel sizes. */
export const PNG_ICONS: readonly { file: string; size: number }[] = [
  { file: HEAD_FILES.png32, size: 32 },
  { file: HEAD_FILES.apple, size: 180 },
  { file: HEAD_FILES.png192, size: 192 },
  { file: HEAD_FILES.png512, size: 512 },
];

/** Normalise a site URL: http(s) only, no query or hash, no trailing slash. Returns null when it is not usable. */
export function normalizeSiteUrl(raw: string | undefined | null): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  const withScheme = /^[a-z]+:\/\//i.test(s) ? s : `https://${s}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!u.hostname) return null;
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

/** `VITE_SITE_URL`, then `CF_PAGES_URL` (Cloudflare Pages build), then the fallback. */
export function resolveSiteUrl(env: Readonly<Record<string, string | undefined>>): string {
  return normalizeSiteUrl(env['VITE_SITE_URL']) ?? normalizeSiteUrl(env['CF_PAGES_URL']) ?? SITE_URL_FALLBACK;
}

/** An absolute URL for a file at the site root. */
export const absoluteUrl = (siteUrl: string, file: string): string => `${siteUrl}/${file.replace(/^\.?\//, '')}`;

const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The tags injected into `<head>`, one per line. */
export function headTags(siteUrl: string): string[] {
  const og = absoluteUrl(siteUrl, PAGE.ogImage.path);
  const page = `${siteUrl}/`;
  const meta = (k: 'name' | 'property', key: string, content: string | number): string => `<meta ${k}="${key}" content="${attr(String(content))}" />`;
  return [
    meta('name', 'description', PAGE.description),
    meta('name', 'theme-color', PAGE.themeColor),
    `<link rel="icon" href="./${HEAD_FILES.svg}" type="image/svg+xml" />`,
    `<link rel="icon" href="./${HEAD_FILES.png32}" type="image/png" sizes="32x32" />`,
    `<link rel="apple-touch-icon" href="./${HEAD_FILES.apple}" sizes="180x180" />`,
    `<link rel="manifest" href="./${HEAD_FILES.manifest}" />`,
    // P7-007: a home screen launch on iPhone and iPad opens with no browser bars (the manifest covers Android).
    meta('name', 'mobile-web-app-capable', 'yes'),
    meta('name', 'apple-mobile-web-app-capable', 'yes'),
    meta('name', 'apple-mobile-web-app-status-bar-style', 'black-translucent'),
    meta('name', 'apple-mobile-web-app-title', PAGE.title),
    `<link rel="canonical" href="${attr(page)}" />`,
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', PAGE.title),
    meta('property', 'og:title', PAGE.shareTitle),
    meta('property', 'og:description', PAGE.description),
    meta('property', 'og:url', page),
    meta('property', 'og:image', og),
    meta('property', 'og:image:type', 'image/jpeg'),
    meta('property', 'og:image:width', PAGE.ogImage.w),
    meta('property', 'og:image:height', PAGE.ogImage.h),
    meta('property', 'og:image:alt', PAGE.ogImageAlt),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', PAGE.shareTitle),
    meta('name', 'twitter:description', PAGE.description),
    meta('name', 'twitter:image', og),
    meta('name', 'twitter:image:alt', PAGE.ogImageAlt),
  ];
}

/** Insert the head tags right after `<title>`; throws if the page has no title (the plugin must never silently skip). */
export function injectHead(html: string, siteUrl: string): string {
  const m = /<\/title>/i.exec(html);
  if (!m) throw new Error('index.html has no <title>: cannot place the page head tags');
  const at = m.index + m[0].length;
  const tags = headTags(siteUrl).map((t) => `\n    ${t}`).join('');
  return html.slice(0, at) + tags + html.slice(at);
}

/** The web app manifest (`site.webmanifest`); icon paths are relative to the manifest file. */
export function webManifest(): Record<string, unknown> {
  return {
    name: PAGE.title,
    short_name: PAGE.title,
    description: PAGE.description,
    id: './',
    start_url: './',
    scope: './',
    display: 'fullscreen',
    orientation: 'landscape',
    background_color: PAGE_COLORS.ink,
    theme_color: PAGE.themeColor,
    icons: [
      { src: `./${HEAD_FILES.png192}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `./${HEAD_FILES.png512}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `./${HEAD_FILES.svg}`, sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}

/**
 * The placeholder favicon (until `icon_favicon` is delivered): an ink rat head in profile, facing right, on a sodium
 * orange rounded square. Built to read at 16 px: one big round ear, a long wedge snout, a sodium eye cut out.
 */
export function faviconSvg(): string {
  const { ink, sodium } = PAGE_COLORS;
  // 64 unit grid. Head: back of the skull at the left, crown under the ear, snout tip at the right, chin and throat below.
  const head =
    'M7 46C6 36 13 28 24 27C33 26 41 30 48 34C53 37 57 39 60 41.5' + // crown, brow and the long snout ridge
    'C61.5 43 60 45 57 45C51 45.5 44 47 37 49.5C29 52.5 19 54 13 52C9 51 7 49 7 46Z'; // nose, chin and throat
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" rx="13" fill="${sodium}"/>` +
    `<circle cx="21" cy="22" r="12.5" fill="${ink}"/>` + // ear
    `<path d="${head}" fill="${ink}"/>` +
    `<circle cx="20" cy="21" r="5.5" fill="${sodium}" fill-opacity="0.3"/>` + // inner ear
    `<circle cx="37" cy="35.5" r="3.1" fill="${sodium}"/>` + // eye
    `<path d="M50 44.5L62 48M49 45.5L60 52" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>` + // whiskers
    `</svg>`
  );
}

/** What a built page head must carry; returns the problems (empty when the page is complete). Used by the test and headcheck. */
export function checkHead(html: string): string[] {
  const problems: string[] = [];
  const metaContent = (key: string): string | null => {
    const re = new RegExp(`<meta\\s+(?:name|property)="${key.replace(/[.:]/g, (c) => `\\${c}`)}"\\s+content="([^"]*)"`, 'i');
    return re.exec(html)?.[1] ?? null;
  };
  const need = (key: string): string | null => {
    const v = metaContent(key);
    if (v === null || v === '') problems.push(`missing meta ${key}`);
    return v;
  };
  const isAbs = (v: string | null): boolean => !!v && /^https?:\/\/[^/]+/.test(v);
  for (const k of ['description', 'theme-color', 'og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description']) need(k);
  if (need('og:type') !== null && metaContent('og:type') !== 'website') problems.push('og:type is not website');
  if (metaContent('twitter:card') !== 'summary_large_image') problems.push('twitter:card is not summary_large_image');
  for (const k of ['og:url', 'og:image', 'twitter:image']) {
    const v = need(k);
    if (v !== null && !isAbs(v)) problems.push(`${k} is not an absolute URL: ${v}`);
  }
  if (metaContent('og:image:width') !== String(PAGE.ogImage.w)) problems.push(`og:image:width is not ${PAGE.ogImage.w}`);
  if (metaContent('og:image:height') !== String(PAGE.ogImage.h)) problems.push(`og:image:height is not ${PAGE.ogImage.h}`);
  const desc = metaContent('description') ?? '';
  if (/\u2014|\u2013/.test(desc)) problems.push('description has a dash it should not (em or en dash)');
  const link = (rel: string, extra = ''): boolean => new RegExp(`<link\\s+rel="${rel}"\\s+href="[^"]+"${extra}`, 'i').test(html);
  if (!link('icon', '\\s+type="image/svg\\+xml"')) problems.push('missing SVG favicon link');
  if (!link('icon', '\\s+type="image/png"\\s+sizes="32x32"')) problems.push('missing 32 px PNG favicon link');
  if (!link('apple-touch-icon', '\\s+sizes="180x180"')) problems.push('missing apple-touch-icon link');
  if (!link('manifest')) problems.push('missing web manifest link');
  return problems;
}
