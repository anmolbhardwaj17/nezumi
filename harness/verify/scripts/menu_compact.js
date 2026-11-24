// P7-295 (Anmol: "the menu ... is too big, and even bigger in phone"): the title, Ginko's briefing card and the pause menu at
// the window size of the scenario. Each must fit with no scrolling, and stay compact: rows 28 px or less tall on a desktop
// (about 60% of the old 40 px rows plus their gap), 36 px or less on a phone, the title logo no wider than 30% of the window (desktop), the panel no wider than 420 px on the
// title and pause. Debug only to get there (the den entry, Ginko's card, the pause press). Shots menu_<page>_<w>x<h>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const ui = () => D.ui('state');
const shell = () => [...document.querySelectorAll('.menu-shell')].find((n) => !n.hidden && getComputedStyle(n).display !== 'none');
const strict = window.__menuCompactReport !== true;

const measure = (name) => {
  const sh = shell();
  if (!sh) return { name, problems: [`${name}: no menu shown`] };
  const out = [];
  const desktop = W() >= 1000 && H() >= 600;
  const list = sh.querySelector('.menu-list');
  const panel = sh.querySelector('.menu-panel').getBoundingClientRect();
  const rows = [...sh.querySelectorAll('.menu-list > .menu-row')].map((r) => r.getBoundingClientRect());
  const rowH = rows.length ? Math.max(...rows.map((r) => r.height)) : 0;
  const logo = sh.querySelector('.title-logo-mark');
  const logoW = logo ? logo.getBoundingClientRect().width : 0;
  const keys = sh.querySelector('.menu-keys');
  const keysH = keys && getComputedStyle(keys).display !== 'none' ? keys.getBoundingClientRect().height : 0;
  const fs = rows.length ? parseFloat(getComputedStyle(sh.querySelector('.menu-list > .menu-row')).fontSize) : 0;
  const m = { name, w: W(), h: H(), rows: rows.length, rowH: Math.round(rowH), font: fs, panelW: Math.round(panel.width), panelH: Math.round(panel.height), logoW: Math.round(logoW), keysH: Math.round(keysH) };
  if (keys && keysH > 0) {
    const kr = keys.getBoundingClientRect();
    const right = Math.max(...[...keys.querySelectorAll('.hint')].map((n) => n.getBoundingClientRect().right));
    if (right > panel.right - 8) out.push(`${name}: the key hints run past the panel (${Math.round(right)} > ${Math.round(panel.right - 8)})`);
    if (desktop && kr.height > 20.5) out.push(`${name}: the key hints take ${Math.round(kr.height)} px (two lines)`);
  }
  // P7-316: the key hint and the row tags (NO SAVE, SOON) at 12 px or more on a desktop.
  const keysPx = keys && keysH > 0 ? parseFloat(getComputedStyle(keys).fontSize) : null;
  const tagPx = [...sh.querySelectorAll('.menu-list > .menu-row .tag')].filter((n) => n.getBoundingClientRect().width > 0).map((n) => parseFloat(getComputedStyle(n).fontSize));
  m.keysPx = keysPx;
  m.tagPx = tagPx.length ? Math.min(...tagPx) : null;
  if (desktop && keysPx !== null && keysPx < 11.95) out.push(`${name}: key hint ${keysPx} px (want 12 or more)`);
  if (desktop && tagPx.length && Math.min(...tagPx) < 11.95) out.push(`${name}: a row tag ${Math.min(...tagPx)} px (want 12 or more)`);
  if (list.scrollHeight > list.clientHeight + 1) out.push(`${name}: the list scrolls (${list.scrollHeight} > ${list.clientHeight})`);
  if (panel.top < -0.5 || panel.bottom > H() + 0.5) out.push(`${name}: the panel leaves the window (${Math.round(panel.top)}..${Math.round(panel.bottom)})`);
  if (desktop && rowH > 28.5) out.push(`${name}: rows ${Math.round(rowH)} px tall (want 28 or less)`);
  if (!desktop && rowH > 36.5) out.push(`${name}: rows ${Math.round(rowH)} px tall on a phone (want 36 or less)`);
  if (desktop && logoW > W() * 0.3 + 0.5) out.push(`${name}: the logo is ${Math.round(logoW)} px wide (over 30% of ${W()})`);
  if (desktop && name !== 'brief' && panel.width > 420.5) out.push(`${name}: the panel is ${Math.round(panel.width)} px wide (want 420 or less)`);
  return { ...m, problems: out };
};

try {
  const all = [];
  await S.until('the title', () => ui().screen === 'title', 30, { paused: true, wallMs: 40000 });
  await S.frames(20);
  all.push(measure('title'));
  await window.__shot(`menu_title_${W()}x${H()}`);

  D.mission('resetSave');
  D.ui('den', { save: { completed: ['M01', 'M02', 'M04'], cardsSeen: ['ch1_start'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.waitSim(0.5);
  D.ui('den', { card: true });
  await S.until("Ginko's card", () => shell() && shell().classList.contains('variant-brief'), 5, { paused: true, wallMs: 8000 });
  await S.frames(20);
  all.push(measure('brief'));
  await window.__shot(`menu_brief_${W()}x${H()}`);
  D.input('ui_cancel', true);
  await S.frames(2);
  D.input('ui_cancel', false);
  await S.until('the card closed', () => !shell(), 5, { paused: true, wallMs: 8000 });

  D.input('pause', true);
  await S.frames(2);
  D.input('pause', false);
  await S.until('the pause menu', () => ui().screen === 'pause', 5, { paused: true, wallMs: 8000 });
  await S.frames(20);
  all.push(measure('pause'));
  await window.__shot(`menu_pause_${W()}x${H()}`);

  for (const m of all) note(JSON.stringify({ ...m, problems: undefined }) + (m.problems.length ? ` PROBLEMS ${m.problems.join('; ')}` : ''));
  const problems = all.flatMap((m) => m.problems);
  if (strict && problems.length) return fail(problems.join('; '));
  return { ok: true, log };
} catch (e) {
  return fail(String((e && e.message) || e));
}
