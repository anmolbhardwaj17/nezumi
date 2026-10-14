// Web page head (P2B-001). Page-side script on the built page: the head carries the favicon links, theme colour,
// description, Open Graph and Twitter tags (share images absolute); every linked file is served with the right type and
// decodes at its size; the share image is 1200x630 and under 1 MB. Then it lays the served favicon out at tab sizes
// (16 and 32 px, plus 180 for the touch icon) beside the share image and takes shot web_head_icons, since a headless
// browser has no tab strip to shoot.
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const meta = (key) => document.head.querySelector(`meta[name="${key}"], meta[property="${key}"]`)?.getAttribute('content') ?? null;
const abs = (v) => typeof v === 'string' && /^https?:\/\/[^/]+/.test(v);

for (const k of ['description', 'theme-color', 'og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description']) {
  if (!meta(k)) return fail(`missing meta ${k}`);
}
if (meta('og:type') !== 'website') return fail(`og:type is ${meta('og:type')}`);
if (meta('twitter:card') !== 'summary_large_image') return fail(`twitter:card is ${meta('twitter:card')}`);
for (const k of ['og:url', 'og:image', 'twitter:image']) if (!abs(meta(k))) return fail(`${k} is not absolute: ${meta(k)}`);
if (meta('og:image:width') !== '1200' || meta('og:image:height') !== '630') return fail('og:image size tags are not 1200x630');
if (/[–—]/.test(meta('description'))) return fail('description has an em or en dash');
log.push(`og:image ${meta('og:image')}`);

const link = (sel) => document.head.querySelector(sel)?.getAttribute('href') ?? null;
const files = [
  { what: 'svg favicon', href: link('link[rel="icon"][type="image/svg+xml"]'), type: /^image\/svg\+xml/, size: null },
  { what: 'png favicon', href: link('link[rel="icon"][type="image/png"]'), type: /^image\/png/, size: 32 },
  { what: 'apple touch icon', href: link('link[rel="apple-touch-icon"]'), type: /^image\/png/, size: 180 },
];
const load = (src) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});
for (const f of files) {
  if (!f.href) return fail(`no link for the ${f.what}`);
  const r = await fetch(f.href, { cache: 'no-store' });
  if (!r.ok) return fail(`${f.what} ${f.href}: HTTP ${r.status}`);
  if (!f.type.test(r.headers.get('content-type') || '')) return fail(`${f.what} ${f.href}: type ${r.headers.get('content-type')}`);
  const img = await load(f.href);
  if (!img) return fail(`${f.what} ${f.href} does not decode`);
  if (f.size && (img.naturalWidth !== f.size || img.naturalHeight !== f.size)) return fail(`${f.what} is ${img.naturalWidth}x${img.naturalHeight}, not ${f.size}`);
  log.push(`${f.what} ${f.href} ok ${img.naturalWidth}x${img.naturalHeight}`);
}

const manHref = link('link[rel="manifest"]');
if (!manHref) return fail('no web manifest link');
const manRes = await fetch(manHref, { cache: 'no-store' });
if (!manRes.ok) return fail(`manifest HTTP ${manRes.status}`);
const man = await manRes.json();
if (!Array.isArray(man.icons) || man.icons.length < 2) return fail('manifest has no icon set');
for (const i of man.icons) {
  const url = new URL(i.src, new URL(manHref, location.href)).href;
  if (!(await load(url))) return fail(`manifest icon ${i.src} does not load`);
}
log.push(`manifest ${man.icons.length} icons ok`);

// The share image is linked absolute (the real site); fetch the same file from this server.
const ogFile = new URL(meta('og:image')).pathname.split('/').pop();
const ogRes = await fetch(`./${ogFile}`, { cache: 'no-store' });
if (!ogRes.ok) return fail(`share image ./${ogFile}: HTTP ${ogRes.status}`);
const ogBytes = (await ogRes.arrayBuffer()).byteLength;
if (ogBytes >= 1_000_000) return fail(`share image is ${ogBytes} bytes (limit 1 MB)`);
const og = await load(`./${ogFile}`);
if (!og || og.naturalWidth !== 1200 || og.naturalHeight !== 630) return fail(`share image is ${og?.naturalWidth}x${og?.naturalHeight}`);
log.push(`share image ${ogFile} 1200x630 ${(ogBytes / 1024).toFixed(0)} KB`);

// The tab sizes, drawn on a sheet over the game (removed after the shot).
const sheet = document.createElement('div');
sheet.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#20242c;display:flex;align-items:center;gap:40px;padding:40px;box-sizing:border-box;';
const tab = (size, scale) => {
  const box = document.createElement('div');
  box.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;color:#E8E0D0;font:14px sans-serif;';
  const img = document.createElement('img');
  img.src = files[0].href;
  img.style.cssText = `width:${size}px;height:${size}px;image-rendering:auto;`;
  const big = document.createElement('img');
  big.src = size <= 32 ? files[1].href : files[2].href;
  big.style.cssText = `width:${size * scale}px;height:${size * scale}px;image-rendering:pixelated;`;
  box.append(img, big, `${size} px`);
  return box;
};
const ogImg = document.createElement('img');
ogImg.src = `./${ogFile}`;
ogImg.style.cssText = 'width:600px;height:315px;';
sheet.append(tab(16, 6), tab(32, 3), tab(180, 1), ogImg);
document.body.append(sheet);
await Promise.all([...sheet.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; }))));
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
await window.__shot('web_head_icons');
sheet.remove();
return { ok: true, log };
