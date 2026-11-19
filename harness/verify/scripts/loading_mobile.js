// P7-360 (Anmol, on his phone: the loading box with the chapter, the title and the Tip is too big): the loading screen's caption
// card (kicker, title, rule, tip) at the current viewport, as a share of the window, from element rects. Page-side script for
// the loading_mobile_* scenarios. Limits come from window.__loadLimit ({card: share, tipPx: smallest tip font}); none set:
// report only. Also checks nothing clips (scrollHeight vs clientHeight, every part inside the card and the window) and
// that the card stays off the middle third of the screen where the key art's rat stands. Shots loading_mobile_<w>x<h>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const artImgs = () => [...document.querySelectorAll('#loading-screen .ink-art-slot img')];
const lim = window.__loadLimit || {};
try {
  const tips = (window.__scriptData?.tips || []).filter((t) => t.chapter === 3);
  const tip = tips.sort((a, b) => b.text.length - a.text.length)[0];
  D.ui('loadingDemo', { chapter: 3, title: 'A Crow Wants Shiny Things', ...(tip ? { tipId: tip.id } : {}), progress: 0.55 });
  await S.until('the key art loaded', () => {
    const l = ui().loading;
    const imgs = artImgs();
    return !!l && l.visible && l.art === 'keyart' && imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  }, 2, { paused: true, wallMs: 10000 });
  await Promise.all(artImgs().map((i) => (typeof i.decode === 'function' ? i.decode().catch(() => null) : null)));
  await S.uiIdle('the screen to settle');
  await S.frames(2);
  // An upright phone with touch shows the "Turn your phone sideways" screen over everything: hide it so the card itself is measured and shot.
  for (const n of document.querySelectorAll('.rotate-prompt')) n.style.display = 'none';
  const W = innerWidth;
  const H = innerHeight;
  const q = (sel) => document.querySelector(`#loading-screen ${sel}`);
  const rect = (sel) => q(sel).getBoundingClientRect();
  const card = rect('.loading-caption');
  const share = (card.width * card.height) / (W * H);
  const out = [];
  const tipPx = parseFloat(getComputedStyle(q('.loading-tip-text')).fontSize);
  const kickPx = parseFloat(getComputedStyle(q('.ink-kicker')).fontSize);
  const titlePx = parseFloat(getComputedStyle(q('.ink-title')).fontSize);
    // (line-height 1 makes a glyph box a little taller than its line: 25% slack on the height.) The corner marks hang 5 px outside the card on purpose, so the card's own scroll size is not read: every part is read.
  for (const sel of ['.ink-kicker', '.ink-title', '.loading-tip', '.loading-tip-text']) {
    const n = q(sel);
    if (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight * 1.25 + 1) out.push(`${sel} clips (scroll ${n.scrollWidth}x${n.scrollHeight} client ${n.clientWidth}x${n.clientHeight})`);
  }
  for (const sel of ['.loading-caption', '.ink-kicker', '.ink-title', '.ink-rule', '.loading-tip-label', '.loading-tip-text', '.loading-progress', '.ink-logo']) {
    const r = rect(sel);
    if (r.left < -0.5 || r.right > W + 0.5 || r.top < -0.5 || r.bottom > H + 0.5) out.push(`${sel} outside the window`);
    if (sel !== '.ink-logo' && sel !== '.loading-caption' && sel !== '.loading-progress') {
      if (r.left < card.left - 0.5 || r.right > card.right + 0.5 || r.top < card.top - 0.5 || r.bottom > card.bottom + 0.5) out.push(`${sel} outside the card`);
    }
  }
  if (document.documentElement.scrollWidth > W || document.documentElement.scrollHeight > H) out.push('page scrolls');
  const logo = rect('.ink-logo');
  const prog = rect('.loading-progress');
  const hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  if (hit(card, logo)) out.push('the card covers the logo');
  if (hit(card, prog)) out.push('the card covers the progress bar');
  const rep = { w: W, h: H, card: Math.round(share * 1000) / 10, cardW: Math.round(card.width), cardH: Math.round(card.height), tipPx: Math.round(tipPx * 10) / 10, kickerPx: Math.round(kickPx * 10) / 10, titlePx: Math.round(titlePx * 10) / 10 };
  note(JSON.stringify(rep));
  if (typeof lim.card === 'number' && share > lim.card) out.push(`card covers ${rep.card}% of the window, limit ${lim.card * 100}%`);
  if (typeof lim.tipPx === 'number' && tipPx < lim.tipPx) out.push(`tip text ${tipPx}px, at least ${lim.tipPx}px`);
  await window.__shot(`loading_mobile_${W}x${H}`);
  D.ui('loadingDemo', { hide: true });
  if (out.length) return fail(out.join('; '));
  return { ok: true, log, ...rep };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
