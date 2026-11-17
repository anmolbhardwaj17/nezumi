// P7-335: how much of the screen the HUD covers (Anmol, on his phone: the hints, the checkpoint, the dim gem and the rest
// cover the screen and the game is hard to see). Page-side script for the hud_coverage_* scenarios. M01 from its start:
//  - play: the union of every drawn HUD box (D.ui('hudOverlap').items: tracker, gem, chips, prompt, marker, ...; the touch
//    controls are not HUD and are left out) as a share of the window, on the first show of the step and once its hint folded;
//  - caption: the same with a dialogue line in the subtitle box;
//  - toast: the same with a toast and the checkpoint save mark up.
// Every box must sit inside the window, none may cover the rat (hudOverlap.overlap), and on a phone nothing but the
// caption may sit in the middle third of the screen (world parts, the marker and the prompt, point at things and are left
// out). Limits (window.__coverage): {play, caption} as shares (phone 0.12 and 0.20); none set: report only.
// Shots p7_335_<w>x<h>_play, _caption, _toast and _card (a chapter card).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const P = () => D.state().player;
const M = () => D.mission('state');
const lim = window.__coverage || {};
const tag = `${W()}x${H()}`;
const WORLD = /^(prompt|marker|squeak|bossPointer|gustArrow|cover:|eye:|stamina|staminaIcon|health)/;

const boxes = (withSub) => {
  const o = D.ui('hudOverlap');
  const out = (o.items || []).map((i) => ({ name: i.name, r: i.rect }));
  if (withSub) {
    const sb = document.querySelector('.subtitle-box:not([hidden])');
    if (sb) {
      const r = sb.getBoundingClientRect();
      if (r.width > 0) out.push({ name: 'subtitles', r: [r.left, r.top, r.right, r.bottom] });
    }
  }
  return { list: out, overlap: o.overlap || [] };
};
/** Union area of the boxes (a 2 px raster) as a share of the window. */
const coverage = (list) => {
  const c = 2;
  const gw = Math.ceil(W() / c);
  const gh = Math.ceil(H() / c);
  const grid = new Uint8Array(gw * gh);
  for (const b of list) {
    const x0 = Math.max(0, Math.floor(b.r[0] / c));
    const y0 = Math.max(0, Math.floor(b.r[1] / c));
    const x1 = Math.min(gw, Math.ceil(b.r[2] / c));
    const y1 = Math.min(gh, Math.ceil(b.r[3] / c));
    for (let y = y0; y < y1; y++) grid.fill(1, y * gw + x0, y * gw + Math.max(x0, x1));
  }
  let n = 0;
  for (let i = 0; i < grid.length; i++) n += grid[i];
  return n / grid.length;
};
const problems = (list, overlap, phone) => {
  const out = [];
  for (const b of list) {
    const [x0, y0, x1, y1] = b.r;
    if (x0 < -1 || y0 < -1 || x1 > W() + 1 || y1 > H() + 1) out.push(`${b.name} outside the window ${b.r}`);
  }
  if (overlap.length) out.push(`over the rat: ${overlap.map((o) => o.name || o).join(', ')}`);
  if (phone) {
    const mid = [W() / 3, H() / 3, (W() * 2) / 3, (H() * 2) / 3];
    for (const b of list) {
      if (b.name === 'subtitles' || WORLD.test(b.name)) continue;
      if (b.r[0] < mid[2] && b.r[2] > mid[0] && b.r[1] < mid[3] && b.r[3] > mid[1]) out.push(`${b.name} in the middle third ${b.r}`);
    }
  }
  return out;
};
const sizes = () => {
  const px = (sel) => {
    const n = document.querySelector(sel);
    return n && n.getBoundingClientRect().width > 0 ? Math.round(parseFloat(getComputedStyle(n).fontSize) * (n.closest('.hud-tracker, .hud-gem, .hud-toast, .hud-save') ? kOf(n) : 1) * 10) / 10 : null;
  };
  return { objective: px('.hud-objective'), hint: px('.hud-hint'), gem: px('.hud-gem-label'), toast: px('.hud-toast-text'), save: px('.hud-save-text'), sub: px('.subtitle-box:not([hidden]) .sub-text') };
};
/** The scale an element is drawn at (its box over its layout size). */
function kOf(n) {
  const host = n.closest('.hud-tracker, .hud-gem, .hud-toast, .hud-save');
  if (!host || !host.offsetWidth) return 1;
  return host.getBoundingClientRect().width / host.offsetWidth;
}
const phone = W() <= 640 || H() <= 500;
const report = {};
const stage = async (name, withSub, limit) => {
  const { list, overlap } = boxes(withSub);
  const cov = coverage(list);
  report[name] = Math.round(cov * 1000) / 10;
  const pr = problems(list, overlap, phone);
  // No limits set: report only (the problems go in the log).
  if (typeof limit !== 'number' && lim.strict !== true && pr.length) {
    note(`${name} problems: ${pr.join('; ')}`);
    pr.length = 0;
  }
  note(`${name}: ${(cov * 100).toFixed(1)}% of ${tag} (${list.map((b) => `${b.name} ${Math.round(b.r[2] - b.r[0])}x${Math.round(b.r[3] - b.r[1])}`).join(', ')}); type px ${JSON.stringify(sizes())}`);
  if (pr.length) return `${name}: ${pr.join('; ')}`;
  if (typeof limit === 'number' && cov > limit) return `${name}: the HUD covers ${(cov * 100).toFixed(1)}% of the screen (limit ${(limit * 100).toFixed(0)}%)`;
  return null;
};

try {
  await D.startMission('M01');
  await S.until('Haru on the ground in M01', () => P() && P().grounded && M().status === 'running' && D.ui('state').screen === 'play', 40, { wallMs: 90000 });
  await S.until('the step tracker', () => D.ui('state').hud && D.ui('state').hud.tracker, 6, { wallMs: 20000 });
  await S.waitSim(0.8);
  let r = await stage('play_first', false, undefined);
  if (r) return fail(r);
  await window.__shot(`p7_335_${tag}_first`);
  // Normal play: the step's hint has had its time (it folds on a phone).
  await S.waitSim(8);
  r = await stage('play', false, lim.play);
  if (r) return fail(r);
  await window.__shot(`p7_335_${tag}_play`);

  D.ui('say', { id: 'M11_bagman' });
  await S.until('the caption', () => {
    const sb = document.querySelector('.subtitle-box:not([hidden]) .sub-text');
    return sb && (sb.textContent || '').length > 20;
  }, 6, { wallMs: 10000 });
  await S.frames(4);
  r = await stage('caption', true, lim.caption);
  if (r) return fail(r);
  await window.__shot(`p7_335_${tag}_caption`);
  D.ui('say', { stop: true });
  await S.frames(4);

  D.ui('toastHold', { on: true });
  D.ui('toastDemo', { text: 'Back to the last checkpoint', sub: 'Step 2 of 4' });
  D.ui('checkpointDemo', { n: 2, total: 4 });
  await S.until('the toast and the save mark', () => {
    const h = D.ui('state').hud;
    return h && h.toast && h.save && h.save.opacity >= 1;
  }, 4, { wallMs: 10000 }).catch(() => null);
  await S.frames(3);
  r = await stage('toast', false, lim.caption);
  await window.__shot(`p7_335_${tag}_toast`);
  D.ui('toastHold', { on: false });
  if (r) return fail(r);

  D.ui('chapterCardHold', { on: true });
  D.ui('chapterCard', { chapter: 1 });
  await S.until('the chapter card', () => D.ui('state').screen === 'chapterCard', 3, { paused: true, wallMs: 6000 });
  await new Promise((res) => setTimeout(res, 1400));
  const cap = document.querySelector('.chapter-card .chapter-caption');
  if (cap) {
    const c = cap.getBoundingClientRect();
    note(`card caption ${Math.round(c.width)}x${Math.round(c.height)} at ${Math.round(c.left)},${Math.round(c.top)}; ja ${getComputedStyle(cap.querySelector('.ink-ja') || cap).fontSize}, en ${getComputedStyle(cap.querySelector('.ink-en') || cap).fontSize}`);
    if (c.left < 0 || c.right > W() + 1 || c.top < 0 || c.bottom > H() + 1) return fail(`the chapter card caption is outside the window ${[c.left, c.top, c.right, c.bottom].map(Math.round)}`);
  }
  await window.__shot(`p7_335_${tag}_card`);
  D.ui('chapterCardHold', { on: false });
  note(`coverage ${JSON.stringify(report)}`);
  return { ok: true, log, coverage: report };
} catch (e) {
  return fail(String((e && e.message) || e));
}
