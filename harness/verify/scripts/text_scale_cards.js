// P7-411 + P7-422: the four screens P7-196 left out of Text size (the loading card, a chapter card, a cutscene's subtitle with
// its camera tilt, the results cards) and the results buttons, at the window size of the run. Page-side script for the
// text_scale_cards_* scenarios. Each screen is read at 100 percent, then at 150 percent (window.__textScale), so the script
// can say the text grew. Checks:
//  - loading: every part of the caption card inside the window and the card, the card off the logo and the progress bar,
//    the tip, title and kicker drawn at least 1.35x their 100 percent size;
//  - chapter: the Chapter 1 complete card: kicker, Japanese title, English line and Skip inside the window, apart, the kicker
//    and English line at 1.35x or more;
//  - cutscene: TEST_cut in the den at 150 percent: the subtitle box inside the window, its line at 1.35x, the rat (when in
//    frame) above the box: the cutscene camera's subtitle tilt follows the bigger box;
//  - results: M10 (rank up, chain and dish cards): the panel and every card inside the window and apart, every button row
//    fully inside the panel and the window and 44 px tall or more on a touch or small screen, buttons apart, nothing faded
//    by a scroll cue, the cards' title type at 1.35x. Read at 100 and 150 percent.
//  - P7-430 menus: the title (No save, Soon) and the den pause menu (No mission): every row tag drawn 12 px or more at 100
//    percent, 1.35x at 150, inside its row, the panel and the window, off its label, the label not clipped;
//  - P7-430 cutscene with Subtitle size Large, at 100 percent and at 150 percent (both settings): the rat above the box.
// Shots p7_411_<w>x<h>_<stage>_<pct>, p7_430_<w>x<h>_<menu>_<pct>, p7_430_<w>x<h>_cutscene_<n>_<pct>_large.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const ui = () => D.ui('state');
const tag = `${W()}x${H()}`;
const BIG = window.__textScale || 150;
const GROW = 1.35;
const r4 = (r) => [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v));
const box = (n) => n.getBoundingClientRect();
const shown = (n) => !!n && box(n).width > 0 && box(n).height > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
const inWin = (r, pad = 0.5) => r.left >= -pad && r.top >= -pad && r.right <= W() + pad && r.bottom <= H() + pad;
const inBox = (r, o, pad = 0.5) => r.left >= o.left - pad && r.top >= o.top - pad && r.right <= o.right + pad && r.bottom <= o.bottom + pad;
const hit = (a, b, pad = 0) => a.left + pad < b.right && a.right - pad > b.left && a.top + pad < b.bottom && a.bottom - pad > b.top;
/** The drawn type size: the computed size times every zoom on the way up (CSS zoom does not show in fontSize). */
const drawnPx = (n) => {
  let z = 1;
  for (let p = n; p && p.nodeType === 1; p = p.parentElement) z *= parseFloat(getComputedStyle(p).zoom) || 1;
  return parseFloat(getComputedStyle(n).fontSize) * z;
};
/** The box of an element's text itself (a block may span the card while its words are short). */
const textBox = (n) => {
  const range = document.createRange();
  range.selectNodeContents(n);
  const rs = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  if (!rs.length) return box(n);
  return { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), right: Math.max(...rs.map((r) => r.right)), bottom: Math.max(...rs.map((r) => r.bottom)), width: 1, height: 1 };
};
const setScale = async (pct) => {
  D.ui('setting', { path: 'access.textScale', value: pct });
  await S.frames(3);
  if (document.documentElement.dataset.uiText !== String(pct) && !(pct === 100 && !document.documentElement.dataset.uiText)) throw new Error(`data-ui-text is ${document.documentElement.dataset.uiText}, wanted ${pct}`);
};
const idle = async (what) => {
  if (S.uiIdle) await S.uiIdle(what);
  else await S.frames(10);
};
const grew = (problems, stage, name, small, big, want = GROW) => {
  const k = small > 0 ? big / small : 0;
  note(`${stage}: ${name} ${small.toFixed(1)} -> ${big.toFixed(1)} px (x${k.toFixed(2)})`);
  if (k < want) problems.push(`${stage}: ${name} does not follow Text size (${small.toFixed(1)} -> ${big.toFixed(1)} px)`);
};
// An upright touch phone shows the turn-sideways card over everything; the screens under it are what is checked here.
const hideRotate = () => {
  for (const n of document.querySelectorAll('.rotate-prompt')) n.style.display = 'none';
};

// ---------- the loading card ----------
const loadingRead = () => {
  const q = (sel) => document.querySelector(`#loading-screen ${sel}`);
  const card = box(q('.loading-caption'));
  const out = [];
  for (const sel of ['.ink-kicker', '.ink-title', '.ink-rule', '.loading-tip-label', '.loading-tip-text']) {
    const n = q(sel);
    if (!shown(n)) continue;
    const r = box(n);
    if (!inWin(r)) out.push(`loading ${sel} ${r4(r)} outside the window`);
    if (!inBox(r, card)) out.push(`loading ${sel} ${r4(r)} outside the card ${r4(card)}`);
    if (n.scrollWidth > n.clientWidth + 1) out.push(`loading ${sel} text wider than its box (${n.scrollWidth} > ${n.clientWidth})`);
  }
  if (!inWin(card)) out.push(`loading card ${r4(card)} outside the window`);
  for (const sel of ['.ink-logo', '.loading-progress']) {
    const n = q(sel);
    if (shown(n) && hit(card, box(n))) out.push(`loading card ${r4(card)} covers ${sel} ${r4(box(n))}`);
    if (shown(n) && !inWin(box(n))) out.push(`loading ${sel} outside the window`);
  }
  return {
    out,
    card,
    px: { tip: drawnPx(q('.loading-tip-text')), title: drawnPx(q('.ink-title')), kicker: drawnPx(q('.ink-kicker')), label: drawnPx(q('.loading-progress-label')) },
  };
};
const loadingStage = async (problems) => {
  const tips = (window.__scriptData?.tips || []).filter((t) => t.chapter === 3);
  const tip = tips.sort((a, b) => b.text.length - a.text.length)[0];
  const reads = {};
  for (const pct of [100, BIG]) {
    await setScale(pct);
    D.ui('loadingDemo', { chapter: 3, title: 'A Crow Wants Shiny Things', ...(tip ? { tipId: tip.id } : {}), progress: 0.55 });
    await S.until('the loading screen', () => ui().loading && ui().loading.visible, 2, { paused: true, wallMs: 10000 });
    await Promise.all([...document.querySelectorAll('#loading-screen img')].map((i) => (i.decode ? i.decode().catch(() => null) : null)));
    hideRotate();
    await idle('the loading card');
    const r = loadingRead();
    note(`loading ${pct}: card ${r4(r.card)} (${Math.round((r.card.width * r.card.height * 1000) / (W() * H())) / 10}% of the window), px ${JSON.stringify(Object.fromEntries(Object.entries(r.px).map(([k, v]) => [k, Math.round(v * 10) / 10])))}`);
    if (pct === BIG) problems.push(...r.out);
    else if (r.out.length) note(`loading 100 (not judged): ${r.out.join('; ')}`);
    reads[pct] = r;
    await window.__shot(`p7_411_${tag}_loading_${pct}`);
    D.ui('loadingDemo', { hide: true });
    await S.frames(3);
  }
  for (const k of ['tip', 'title', 'kicker']) grew(problems, 'loading', k, reads[100].px[k], reads[BIG].px[k]);
};

// ---------- the chapter card ----------
const chapterStage = async (problems) => {
  const reads = {};
  for (const pct of [100, BIG]) {
    await setScale(pct);
    await S.until('no card', () => !ui().chapterCard.visible, 6, { paused: true, wallMs: 12000 });
    D.ui('chapterCard', { chapter: 1, kind: 'complete' });
    await S.until('the card to hold', () => ui().chapterCard.visible && ui().chapterCard.phase === 'hold', 3, { paused: true, wallMs: 8000 });
    D.ui('chapterCardHold', { on: true });
    await S.until('the key art', () => [...document.querySelectorAll('#chapter-card img')].every((i) => i.complete && i.naturalWidth > 0), 2, { paused: true, wallMs: 10000 });
    hideRotate();
    await idle('the chapter card');
    const parts = {};
    for (const sel of ['.ink-kicker', '.ink-ja', '.ink-en', '.ink-skip', '.ink-logo']) {
      const n = document.querySelector(`#chapter-card ${sel}`);
      if (!shown(n)) continue;
      parts[sel] = sel === '.ink-logo' ? box(n) : textBox(n);
      if (pct === BIG && !inWin(parts[sel])) problems.push(`chapter ${sel} ${r4(parts[sel])} outside the window`);
      if (pct === BIG && n.scrollWidth > n.clientWidth + 1 && sel !== '.ink-logo') problems.push(`chapter ${sel} text wider than its box`);
    }
    const names = Object.keys(parts);
    // The caption's own lines stack in a flex column (their glyph boxes reach past their line boxes, so they are not paired);
    // each line's words must stay off Skip and the logo, and the lines keep their order.
    const lines = ['.ink-kicker', '.ink-ja', '.ink-en'].filter((n) => parts[n]);
    for (const a of lines) for (const b of ['.ink-skip', '.ink-logo']) if (pct === BIG && parts[b] && hit(parts[a], parts[b], 1)) problems.push(`chapter ${a} ${r4(parts[a])} overlaps ${b} ${r4(parts[b])}`);
    if (pct === BIG && parts['.ink-skip'] && parts['.ink-logo'] && hit(parts['.ink-skip'], parts['.ink-logo'], 1)) problems.push('chapter Skip overlaps the logo');
    const lineBoxes = lines.map((n) => box(document.querySelector(`#chapter-card ${n}`)));
    for (let i = 1; i < lineBoxes.length; i++) if (pct === BIG && lineBoxes[i].top < lineBoxes[i - 1].bottom - 1) problems.push(`chapter ${lines[i]} starts over ${lines[i - 1]}`);
    const q = (sel) => document.querySelector(`#chapter-card ${sel}`);
    reads[pct] = { kicker: drawnPx(q('.ink-kicker')), en: drawnPx(q('.ink-en')), ja: drawnPx(q('.ink-ja')), skip: drawnPx(q('.ink-skip')) };
    note(`chapter ${pct}: ${names.map((n) => `${n} ${r4(parts[n]).join(',')}`).join('; ')}`);
    await window.__shot(`p7_411_${tag}_chapter_${pct}`);
    D.ui('chapterCardHold', { on: false });
    document.getElementById('chapter-card').click();
    await S.until('the card gone', () => !ui().chapterCard.visible, 6, { paused: true, wallMs: 12000 });
  }
  for (const k of ['kicker', 'en', 'skip']) grew(problems, 'chapter', k, reads[100][k], reads[BIG][k]);
  note(`chapter: Japanese title ${reads[100].ja.toFixed(1)} -> ${reads[BIG].ja.toFixed(1)} px`);
};

// ---------- P7-430: the menu row tags (title, pause) ----------
const menuShell = () => [...document.querySelectorAll('.menu-shell')].find((n) => !n.hidden && getComputedStyle(n).display !== 'none');
const menuRead = (name, pct) => {
  const out = [];
  const sh = menuShell();
  if (!sh) return { out: [`${name}: no menu shown`], px: 0, tags: 0 };
  const pr = box(sh.querySelector('.menu-panel'));
  if (!inWin(pr)) out.push(`${name} panel ${r4(pr)} outside the window`);
  const ver = document.querySelector('.title-version');
  if (shown(ver) && hit(box(ver), pr, 0.5)) out.push(`${name} panel ${r4(pr)} runs into the version string ${r4(box(ver))}`);
  const rows = [...sh.querySelectorAll('.menu-list > .menu-row')];
  const sizes = [];
  for (const row of rows) {
    const rr = box(row);
    if (!inWin(rr)) out.push(`${name} row ${row.dataset.id} ${r4(rr)} outside the window`);
    if (!inBox(rr, pr, 1)) out.push(`${name} row ${row.dataset.id} ${r4(rr)} outside the panel ${r4(pr)}`);
    const label = row.querySelector('.label');
    if (label && label.scrollWidth > label.clientWidth + 1) out.push(`${name} row ${row.dataset.id}: label clipped (${label.scrollWidth} > ${label.clientWidth})`);
    const t = row.querySelector('.tag');
    if (!shown(t) || !t.textContent.trim()) continue;
    const tr = textBox(t);
    sizes.push(drawnPx(t));
    if (!inBox(tr, rr, 1)) out.push(`${name} row ${row.dataset.id}: tag ${r4(tr)} runs out of its row ${r4(rr)}`);
    if (label && hit(textBox(label), tr, 0.5)) out.push(`${name} row ${row.dataset.id}: tag ${r4(tr)} overlaps the label ${r4(textBox(label))}`);
    if (t.scrollWidth > t.clientWidth + 1) out.push(`${name} row ${row.dataset.id}: tag text clipped`);
  }
  const px = sizes.length ? Math.min(...sizes) : 0;
  if (sizes.length && px < 11.95) out.push(`${name} ${pct}%: a row tag drawn at ${px.toFixed(1)} px (want 12 or more)`);
  note(`${name} ${pct}: panel ${r4(pr)}, ${rows.length} rows, ${sizes.length} tags, smallest tag ${px.toFixed(1)} px, rows ${rows.map((r) => `${r.dataset.id} ${r4(box(r)).join(',')}`).join('; ')}`);
  return { out, px, tags: sizes.length };
};
const menuStage = async (problems, name) => {
  const reads = {};
  for (const pct of [100, BIG]) {
    await setScale(pct);
    hideRotate();
    await S.frames(4);
    await idle(`the ${name} menu`);
    const r = menuRead(name, pct);
    problems.push(...r.out);
    reads[pct] = r;
    await window.__shot(`p7_430_${tag}_${name}_${pct}`);
  }
  if (!reads[100].tags) problems.push(`${name}: no row tag shown (the check needs one)`);
  else grew(problems, name, 'row tag', reads[100].px, reads[BIG].px);
};
const titleStage = async (problems) => {
  await S.until('the title menu', () => ui().screen === 'title' && menuShell(), 30, { paused: true, wallMs: 40000 });
  await S.frames(20);
  await menuStage(problems, 'title');
};
const pauseStage = async (problems) => {
  D.input('pause', true);
  await S.frames(2);
  D.input('pause', false);
  await S.until('the pause menu', () => ui().screen === 'pause', 5, { paused: true, wallMs: 8000 });
  await S.frames(20);
  await menuStage(problems, 'pause');
  await setScale(100);
  D.input('pause', true);
  await S.frames(2);
  D.input('pause', false);
  await S.until('the pause menu closed', () => ui().screen !== 'pause', 5, { paused: true, wallMs: 8000 });
};

// ---------- a cutscene line and its camera tilt ----------
const setSubSize = async (v) => {
  D.ui('setting', { path: 'access.subtitleSize', value: v });
  await S.frames(3);
  if (document.documentElement.dataset.subSize !== v) throw new Error(`data-sub-size is ${document.documentElement.dataset.subSize}, wanted ${v}`);
};
const denStage = async () => {
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the den rat', () => D.state().player && D.state().player.grounded, 20, { wallMs: 90000 });
  await S.waitSim(0.5);
};
// P7-430: `pct` and `size` (Subtitle size): BIG medium is the P7-411 pass; Large at 100 and at BIG check the second setting.
const cutsceneStage = async (problems, pct = BIG, size = 'medium') => {
  await setScale(pct);
  await setSubSize(size);
  const sizeK = size === 'large' ? 27 / 21 : size === 'small' ? 17 / 21 : 1;
  const want = (pct / 100) * sizeK * 0.9;
  const shotName = (i) => (size === 'medium' ? `p7_411_${tag}_cutscene_${i + 1}_${pct}` : `p7_430_${tag}_cutscene_${i + 1}_${pct}_${size}`);
  const label = size === 'medium' ? 'cutscene' : `cutscene ${pct}% ${size}`;
  const cut = () => ui().cutscene;
  const sub = () => {
    const b = document.querySelector('.subtitle-box');
    return b && !b.hidden ? b.textContent : null;
  };
  if (D.ui('cutscene', { id: 'TEST_cut' }) !== true) throw new Error('ui(cutscene) refused TEST_cut');
  await S.until('the cutscene', () => cut().playing, 5);
  const shotIds = ['TEST_cut_s1', 'TEST_cut_s2'];
  for (let i = 0; i < shotIds.length; i++) {
    const id = shotIds[i];
    await S.until(`shot ${id}`, () => cut().shot === id, 30);
    await S.until(`a line in ${id}`, () => sub() !== null && cut().view.bars >= 0.99, 8);
    await S.waitSim(0.9);
    hideRotate();
    const sb = document.querySelector('.subtitle-box');
    const br = box(sb);
    const text = sb.querySelector('.sub-text');
    const rs = D.region('ratScreen');
    const info = D.region('cameraInfo');
    const tilt = info.cutscene ? info.cutscene.subtitleTilt : null;
    note(`${label} ${id}: subtitle ${r4(br)}, line ${drawnPx(text).toFixed(1)} px, rat ${rs && rs.visible ? [rs.x0, rs.y0, rs.x1, rs.y1].map(Math.round).join(',') : 'off'}, tilt ${tilt}`);
    if (!inWin(br)) problems.push(`${label} ${id}: the subtitle box ${r4(br)} leaves the window`);
    if (text && text.scrollWidth > text.clientWidth + 1) problems.push(`${label} ${id}: the line runs out of the box`);
    if (rs && rs.visible && rs.y1 > br.top - 2 && rs.y0 < br.bottom && rs.x1 > br.left && rs.x0 < br.right) problems.push(`${label} ${id}: the subtitle box covers the rat (rat bottom ${Math.round(rs.y1)}, box top ${Math.round(br.top)}, tilt ${tilt})`);
    for (const t of document.querySelectorAll('.touch-btn, .touch-stick')) {
      if (shown(t) && Number(getComputedStyle(t).opacity) > 0.05 && hit(box(t), br, 1)) problems.push(`${label} ${id}: the subtitle box covers a touch control`);
    }
    const subPx = drawnPx(text);
    // 100 percent line sizes per screen (the P7-338 rules): desktop 21, tablet 16.8 (x0.8, 13 at least), phone 12.6 (x0.6, 12 at least).
    const phone = W() <= 640 || H() <= 500;
    const tablet = !phone && (matchMedia('(pointer: coarse)').matches ? W() < 1600 : W() < 1024);
    const base = phone ? Math.max(12, 21 * 0.6) : tablet ? Math.max(13, 21 * 0.8) : 21;
    grew(problems, `${label} ${id}`, 'line', base, subPx, size === 'medium' && pct === BIG ? GROW : want);
    await window.__shot(shotName(i));
  }
  D.ui('cutscene', { skip: true });
  await S.until('the cutscene to end', () => !cut().playing, 10, { wallMs: 20000 });
  await setSubSize('medium');
};

// ---------- the results ----------
const resultsRead = (pct) => {
  const out = [];
  const r = D.ui('results');
  const shell = document.querySelector('.menu-shell.variant-results');
  const panelEl = shell.querySelector('.menu-panel');
  const pr = box(panelEl);
  const touch = matchMedia('(pointer: coarse)').matches;
  const small = touch || W() <= 960 || H() <= 600;
  if (!inWin(pr)) out.push(`results panel ${r4(pr)} outside the window`);
  const list = shell.querySelector('.menu-list');
  if (list.classList.contains('more-below') || list.classList.contains('more-above')) out.push(`results buttons faded by the scroll cue (${list.className})`);
  const rows = [...list.querySelectorAll('.menu-row')];
  const rects = rows.map((n) => ({ id: n.dataset.id, r: box(n) }));
  const lr = box(list);
  for (const { id, r: rr } of rects) {
    if (!inWin(rr)) out.push(`results button ${id} ${r4(rr)} outside the window`);
    if (!inBox(rr, pr, 1)) out.push(`results button ${id} ${r4(rr)} outside the panel ${r4(pr)}`);
    if (rr.top < lr.top - 1 || rr.bottom > lr.bottom + 1) out.push(`results button ${id} ${r4(rr)} cut by the list ${r4(lr)}`);
    if (small && rr.height < 43.5) out.push(`results button ${id} ${Math.round(rr.height)} px tall (want 44 or more on this screen)`);
    const label = rows.find((n) => n.dataset.id === id).querySelector('.label');
    if (label && label.scrollWidth > label.clientWidth + 1) out.push(`results button ${id} label clipped (${label.scrollWidth} > ${label.clientWidth})`);
  }
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) if (hit(rects[i].r, rects[j].r, 0.5)) out.push(`results buttons ${rects[i].id} and ${rects[j].id} overlap`);
  const head = shell.querySelector('.menu-head');
  const hr = box(head);
  const headCut = head.scrollHeight > head.clientHeight + 1;
  const cards = [...shell.querySelectorAll('.results-card')].map((n) => ({ n, r: box(n) }));
  const cardsEl = shell.querySelector('.results-cards');
  const cr = cardsEl ? box(cardsEl) : null;
  // Stacked under the panel (an upright narrow window), the cards may run past the window's foot: the shell scrolls to them.
  const fit = r.fit || {};
  const shellScrolls = shell.scrollHeight > shell.clientHeight + 1 && getComputedStyle(shell).overflowY === 'auto';
  for (const c of cards) {
    if (!inWin(c.r) && !(fit.stack && shellScrolls && c.r.left >= -0.5 && c.r.right <= W() + 0.5 && c.r.top >= pr.bottom)) out.push(`results card ${r4(c.r)} outside the window`);
    if (hit(c.r, pr, 0.5)) out.push(`results card ${r4(c.r)} overlaps the panel ${r4(pr)}`);
    if (cr && !inBox(c.r, cr, 1)) out.push(`results card ${r4(c.r)} cut by its column ${r4(cr)}`);
    for (const t of c.n.querySelectorAll('.results-card-title, .results-card-kicker, .results-card-line, .results-card-sub')) {
      if (!shown(t)) continue;
      const tr = box(t);
      if (!inBox(tr, c.r, 1)) out.push(`results card text ${t.className} ${r4(tr)} runs out of its card ${r4(c.r)}`);
    }
  }
  const title = shell.querySelector('.results-card-title');
  const rowText = shell.querySelector('.results-row');
  const btn = rows[0];
  const px = { cardTitle: title ? drawnPx(title) : 0, cardKicker: shell.querySelector('.results-card-kicker') ? drawnPx(shell.querySelector('.results-card-kicker')) : 0, row: rowText ? drawnPx(rowText) : 0, button: btn ? drawnPx(btn) : 0 };
  note(`results ${pct}: panel ${r4(pr)}, head ${r4(hr)} (scrolls ${headCut}), buttons ${rects.map((x) => `${x.id} ${r4(x.r).join(',')}`).join('; ')}, cards ${cards.map((c) => r4(c.r).join(',')).join('; ')}, px ${JSON.stringify(Object.fromEntries(Object.entries(px).map(([k, v]) => [k, Math.round(v * 10) / 10])))}, cards ${JSON.stringify(r.cards.map((c) => c.kind))}, fit ${JSON.stringify(r.fit)}, shell scrolls ${shellScrolls}`);
  return { out, px };
};
const resultsStage = async (problems) => {
  await setScale(100);
  D.mission('resetSave');
  await D.startMission('M10');
  const ms = () => D.mission('state');
  await S.until('M10 running', () => ms().status === 'running', 60, { wallMs: 90000 });
  await S.waitSim(0.3);
  for (let i = 0; i < 400 && ms().status !== 'complete'; i++) {
    const o = ms().objective;
    if (o) D.mission('complete', { id: o.id });
    D.mission('skipDialogue');
    await S.frames(3);
  }
  await S.until('the results', () => ui().screen === 'results', 8, { paused: true, wallMs: 20000 });
  await S.until('the preview', () => D.ui('results').preview.current, 10, { paused: true, wallMs: 20000 });
  const reads = {};
  for (const pct of [100, BIG]) {
    await setScale(pct);
    hideRotate();
    await S.frames(4);
    await idle('the results');
    await new Promise((r) => setTimeout(r, 250));
    const r = resultsRead(pct);
    problems.push(...r.out.map((s) => `${pct}%: ${s}`));
    reads[pct] = r;
    await window.__shot(`p7_411_${tag}_results_${pct}`);
  }
  grew(problems, 'results', 'card title', reads[100].px.cardTitle, reads[BIG].px.cardTitle);
  // The buttons may take the compact type at 150 percent to keep all four on the panel: bigger, not always 1.35x.
  grew(problems, 'results', 'button', reads[100].px.button, reads[BIG].px.button, 1.2);
  await setScale(100);
};

const problems = [];
try {
  await S.until('the title', () => ui().screen === 'title' || ui().screen === 'play', 30, { paused: true, wallMs: 40000 });
  const only = window.__textScaleStages || ['title', 'loading', 'chapter', 'cutscene', 'large', 'pause', 'results'];
  if (only.includes('title')) await titleStage(problems);
  if (only.includes('loading')) await loadingStage(problems);
  if (only.includes('chapter')) await chapterStage(problems);
  const den = ['cutscene', 'large', 'pause'].some((k) => only.includes(k));
  if (den) await denStage();
  if (only.includes('cutscene')) await cutsceneStage(problems);
  if (only.includes('large')) {
    await cutsceneStage(problems, 100, 'large');
    await cutsceneStage(problems, BIG, 'large');
  }
  if (only.includes('pause')) await pauseStage(problems);
  if (only.includes('results')) await resultsStage(problems);
  await setScale(100);
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log };
} catch (e) {
  try {
    D.ui('setting', { path: 'access.textScale', value: 100 });
    D.ui('setting', { path: 'access.subtitleSize', value: 'medium' });
  } catch {
    /* page gone */
  }
  return fail(String((e && e.message) || e));
}
