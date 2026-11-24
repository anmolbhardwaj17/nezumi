// P7-194 (ship: title and loading final pass): the title screen and the merged chapter and mission loading screen at the
// scenario's viewport, measured from element rects, then shot. The save (seeded by the scenario) has progress, so Continue
// is live and focused. Checks:
//   title    the logo (wordmark, tail, seal) keeps clear of the white cat on the roof in keyart_title (CAT_BOX, read off the
//            painting, placed by the image's own object-fit cover and drift transform, both the still and the drifted box);
//            the logo, tagline and menu panel inside the 5% title safe area; New Game and Continue: whole labels (no clip),
//            14 px type or more, contrast 4.5 or more over the panel; the version string (package.json)
//            in the bottom right corner: v<major>.<minor>.<patch>, at least 12 px from each edge, 11 px type or more, clear
//            of the menu column.
//   loading  debug loadingDemo for M22 (Chapter 3, The White Cat, 白猫 over A Crow Wants Shiny Things, the longest
//            Chapter 3 tip): the caption, logo and bar inside the window with 12 px to spare, the caption clear of the logo
//            and the bar, the kicker above the title, no sideways scroll.
// Shots title_ship_<w>x<h> and loading_ship_<w>x<h>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const W = innerWidth;
const H = innerHeight;
const tag = `${W}x${H}`;
/** The white cat on the roof (tail to ears, with a little room), in fractions of keyart_title (2560 x 1707). */
const CAT_BOX = [0.375, 0.065, 0.48, 0.18];
const r1 = (n) => Math.round(n * 10) / 10;
const box = (r) => `${r1(r.left)},${r1(r.top)} ${r1(r.right)},${r1(r.bottom)}`;
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (r, m) => r.left >= m.left - 0.5 && r.top >= m.top - 0.5 && r.right <= m.right + 0.5 && r.bottom <= m.bottom + 0.5;
const inset = (px, py) => ({ left: px, top: py, right: W - px, bottom: H - py });
/** sRGB contrast ratio of two [r, g, b] colours. */
const lum = ([r, g, b]) => {
  const c = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const rgba = (s) => (s.match(/[\d.]+/g) || []).map(Number);
/** A colour with alpha laid over an opaque one. */
const over = (top, under) => {
  const a = top.length > 3 ? top[3] : 1;
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a));
};

/** The cat's box on screen for the image element as drawn (object-fit cover inside its box, any transform included). */
function catOnScreen(img, rect) {
  const cs = getComputedStyle(img);
  const [px, py] = cs.objectPosition.split(' ').map((v) => parseFloat(v) / 100);
  const s = Math.max(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
  const cw = img.naturalWidth * s;
  const ch = img.naturalHeight * s;
  const cl = rect.left + (rect.width - cw) * px;
  const ct = rect.top + (rect.height - ch) * py;
  return { left: cl + CAT_BOX[0] * cw, top: ct + CAT_BOX[1] * ch, right: cl + CAT_BOX[2] * cw, bottom: ct + CAT_BOX[3] * ch };
}

try {
  // ---- The title.
  await S.until('the title', () => ui().screen === 'title' && document.querySelector('.menu-shell.title-screen:not([hidden])'), 2, { paused: true, wallMs: 20000 });
  const shell = document.querySelector('.menu-shell.title-screen');
  const img = shell.querySelector('.menu-art .keyart-img');
  await S.until('the title art', () => img && img.complete && img.naturalWidth > 0, 2, { paused: true, wallMs: 15000 });
  if (typeof img.decode === 'function') await img.decode().catch(() => null);
  await S.uiIdle('the title to settle');
  await S.frames(2);
  if (ui().title.focus !== 'continue') return fail(`title focus ${ui().title.focus}, expected continue (the save has progress)`);
  const out = [];
  const logo = shell.querySelector('.title-logo-mark').getBoundingClientRect();
  const sub = shell.querySelector('.title-sub').getBoundingClientRect();
  const panel = shell.querySelector('.menu-panel').getBoundingClientRect();
  const column = shell.querySelector('.menu-column').getBoundingClientRect();
  // The cat: the image as laid out (no transform) and as drawn now (the slow drift scales it about 7.5% at most).
  const layoutRect = { left: img.offsetLeft, top: img.offsetTop, width: img.offsetWidth, height: img.offsetHeight };
  const drawnRect = img.getBoundingClientRect();
  const cats = [catOnScreen(img, layoutRect), catOnScreen(img, drawnRect)];
  // The drift's far end: 1.075 about the transform origin of the still box (keyart.ts drift), the worst place for the cat.
  const [ox, oy] = getComputedStyle(img).transformOrigin.split(' ').map(parseFloat);
  const k = 1.075;
  const grown = { left: layoutRect.left + ox - ox * k, top: layoutRect.top + oy - oy * k, width: layoutRect.width * k, height: layoutRect.height * k };
  cats.push(catOnScreen(img, grown));
  const catVisible = cats.some((c) => c.bottom > 0 && c.top < H && c.right > 0 && c.left < W);
  note(`${tag} title: logo ${box(logo)}, cat ${cats.map(box).join(' | ')}${catVisible ? '' : ' (off screen: the art is cropped at this aspect)'}`);
  for (const c of cats) if (overlaps(logo, c)) out.push(`the logo overlaps the cat (${box(logo)} vs ${box(c)})`);
  const gap = Math.min(...cats.map((c) => Math.max(c.left - logo.right, logo.left - c.right, c.top - logo.bottom, logo.top - c.bottom)));
  note(`${tag} title: logo to cat clearance ${r1(gap)} px`);
  const safe = inset(W * 0.05, H * 0.05);
  for (const [name, r] of [['logo', logo], ['tagline', sub], ['menu panel', panel]]) if (!inside(r, safe)) out.push(`${name} outside the 5% safe area: ${box(r)} (safe ${box(safe)})`);
  // New Game and Continue read clearly.
  const panelBg = over(rgba(getComputedStyle(shell.querySelector('.menu-panel')).backgroundColor), [11, 14, 20]);
  for (const id of ['new', 'continue']) {
    const row = shell.querySelector(`[data-menu] li[data-id="${id}"]`);
    if (!row) {
      out.push(`no ${id} row`);
      continue;
    }
    const label = row.querySelector('.label') || row;
    const cs = getComputedStyle(label);
    const px = parseFloat(cs.fontSize);
    const rowBg = over(rgba(getComputedStyle(row).backgroundColor), panelBg);
    const col = over(rgba(cs.color), rowBg);
    const cr = contrast(col, rowBg);
    const clipped = label.scrollWidth > label.clientWidth + 1;
    const disabled = row.getAttribute('aria-disabled') === 'true';
    note(`${tag} title: ${id} "${label.textContent.trim()}" ${r1(px)} px, contrast ${r1(cr)}${disabled ? ' (disabled)' : ''}${clipped ? ' CLIPPED' : ''}`);
    if (disabled) out.push(`${id} is disabled (the save has progress)`);
    if (px < 14) out.push(`${id} label ${px} px (14 or more)`);
    if (cr < 4.5) out.push(`${id} label contrast ${r1(cr)} (4.5 or more)`);
    if (clipped) out.push(`${id} label clipped`);
  }
  // The version string.
  const ver = shell.querySelector('.title-version');
  if (!ver) out.push('no version string');
  else {
    const vr = ver.getBoundingClientRect();
    const vs = getComputedStyle(ver);
    const vc = rgba(vs.color);
    note(`${tag} title: version "${ver.textContent}" at ${box(vr)}, ${vs.fontSize}, alpha ${vc[3] ?? 1}`);
    if (!/^v\d+\.\d+\.\d+/.test(ver.textContent || '')) out.push(`version string "${ver.textContent}"`);
    if (!inside(vr, inset(12, 12))) out.push(`version string not 12 px inside the window: ${box(vr)}`);
    if (vr.left < W / 2 || vr.top < H / 2) out.push(`version string not in the bottom right corner: ${box(vr)}`);
    if (parseFloat(vs.fontSize) < 11 || (vc[3] ?? 1) < 0.5 || Number(vs.opacity) < 0.9) out.push(`version string too faint: ${vs.fontSize}, alpha ${vc[3]}`);
    if (overlaps(vr, column)) out.push('the version string overlaps the menu');
  }
  if (document.documentElement.scrollWidth > W) out.push('page scrolls sideways');
  if (out.length) return fail(`${tag} title: ${out.join('; ')}`);
  await window.__shot(`title_ship_${tag}`);

  // ---- The merged chapter and mission loading screen (M22's: the Chapter 3 start).
  const tips = (window.__scriptData?.tips || []).filter((t) => t.chapter === 3);
  const tip = tips.sort((a, b) => b.text.length - a.text.length)[0];
  D.ui('loadingDemo', { mission: 'M22', title: 'A Crow Wants Shiny Things', ...(tip ? { tipId: tip.id } : {}), progress: 0.55 });
  const artImgs = () => [...document.querySelectorAll('#loading-screen .ink-art-slot img')];
  await S.until('the loading screen art', () => ui().loading.visible && artImgs().length > 0 && artImgs().every((i) => i.complete && i.naturalWidth > 0), 2, { paused: true, wallMs: 10000 });
  await Promise.all(artImgs().map((i) => (typeof i.decode === 'function' ? i.decode().catch(() => null) : null)));
  await S.uiIdle('the loading screen to settle');
  await S.frames(2);
  const l = ui().loading;
  note(`${tag} loading: kicker "${l.kicker}" title "${l.title}" tip ${l.tipId} (${(l.tip || '').length} chars), art ${l.image}`);
  if (l.chapter !== 3 || l.chapterName !== 'The White Cat' || !(l.kicker || '').includes('白猫') || l.title !== 'A Crow Wants Shiny Things') return fail(`${tag} loading text ${JSON.stringify(l)}`);
  const q = (sel) => document.querySelector(`#loading-screen ${sel}`).getBoundingClientRect();
  const lr = { caption: q('.loading-caption'), logo: q('.ink-logo'), bar: q('.loading-progress'), kicker: q('.ink-kicker'), title: q('.ink-title'), tip: q('.loading-tip-text') };
  note(`${tag} loading: caption ${box(lr.caption)}, logo ${box(lr.logo)}, bar ${box(lr.bar)}`);
  const lo = [];
  for (const [name, r] of Object.entries(lr)) if (!inside(r, inset(12, 12))) lo.push(`${name} not 12 px inside the window: ${box(r)}`);
  if (overlaps(lr.caption, lr.logo)) lo.push('the caption overlaps the logo');
  if (overlaps(lr.caption, lr.bar)) lo.push('the caption overlaps the bar');
  if (lr.kicker.bottom > lr.title.top + 1) lo.push('the kicker overlaps the title');
  if (document.documentElement.scrollWidth > W) lo.push('page scrolls sideways');
  if (lo.length) return fail(`${tag} loading: ${lo.join('; ')}`);
  await window.__shot(`loading_ship_${tag}`);
  D.ui('loadingDemo', { hide: true });
  await S.until('the loading screen to go', () => !ui().loading.visible, 2, { paused: true, wallMs: 5000 });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
