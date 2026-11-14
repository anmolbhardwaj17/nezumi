// P7-295: the menus on a phone held sideways (scenario touch_menus_phone: hasTouch + isMobile, 844x390). Page-side script.
// The title, the settings page and the pause menu must fit: every row inside the window and inside the list's visible box
// (no scrolling to reach Continue), rows 32 px or more, the touch tip clear of the rows, and no key hints (arrows, Enter, Esc, F) on a touch
// device, from the very first frame (before any tap). Rows are opened with real taps. Shots touch_menu_<page>_<w>x<h>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const R = (op, ...a) => window.__realInput(op, ...a);
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const tap = async (x, y, id = 9) => {
  await R('touchStart', id, x, y);
  await S.frames(2);
  await R('touchEnd', id);
  await S.frames(2);
};
const shell = () => [...document.querySelectorAll('.menu-shell')].find((n) => !n.hidden && getComputedStyle(n).display !== 'none');
const box = (n) => {
  const r = n.getBoundingClientRect();
  return [r.left, r.top, r.right, r.bottom];
};
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const shown = (n) => n && !n.hidden && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden' && n.getBoundingClientRect().height > 0;

/** Problems with the open menu: rows outside the window or the list's box, the tip or the logo on the rows, key hints. */
const fitProblems = (name) => {
  const sh = shell();
  if (!sh) return [`${name}: no menu shell shown`];
  const out = [];
  const list = sh.querySelector('.menu-list');
  const lb = box(list);
  if (list.scrollHeight > list.clientHeight + 1) out.push(`${name}: the list scrolls (${list.scrollHeight} > ${list.clientHeight})`);
  const rows = [...sh.querySelectorAll('.menu-list > li')];
  for (const r of rows) {
    const b = box(r);
    const id = r.dataset.id;
    if (b[0] < 0 || b[1] < 0 || b[2] > W() + 0.5 || b[3] > H() + 0.5) out.push(`${name}: row ${id} outside the window ${b.map(Math.round)}`);
    if (b[1] < lb[1] - 0.5 || b[3] > lb[3] + 0.5) out.push(`${name}: row ${id} cut by the list ${b.map(Math.round)} list ${lb.map(Math.round)}`);
    if (r.classList.contains('menu-row') && b[3] - b[1] < 32) out.push(`${name}: row ${id} only ${Math.round(b[3] - b[1])} px tall`);
  }
  const extras = [['tip', sh.querySelector('.menu-note-line')], ['keys', sh.querySelector('.menu-keys')], ['brand', sh.querySelector('.title-brand')], ['foot', sh.querySelector('.menu-foot')]];
  for (const [what, n] of extras) {
    if (!shown(n) || !(n.textContent || '').trim() && what !== 'brand') continue;
    const b = box(n);
    if (b[1] < -0.5 || b[3] > H() + 0.5) out.push(`${name}: the ${what} is outside the window ${b.map(Math.round)}`);
    for (const r of rows) if (hit(b, box(r))) out.push(`${name}: the ${what} overlaps row ${r.dataset.id}`);
  }
  const keys = sh.querySelector('.menu-keys');
  if (shown(keys) && (keys.textContent || '').trim()) {
    const t = keys.textContent.trim();
    if (!/^Tap a row/i.test(t)) out.push(`${name}: key hints show on touch: "${t}"`);
  }
  if (sh.querySelector('.menu-keys .glyph[data-device="keyboard"]')) out.push(`${name}: a keyboard glyph in the hint line`);
  return out;
};

const check = async (name) => {
  await S.frames(4);
  const p = fitProblems(name);
  const sh = shell();
  note(`${name}: page ${sh && sh.dataset.page}, device ${D.ui('state').promptDevice}, rows ${sh ? sh.querySelectorAll('.menu-list > li').length : 0}${p.length ? `, problems ${p.join('; ')}` : ''}`);
  await window.__shot(`touch_menu_${name}_${W()}x${H()}`);
  return p;
};
const tapRow = async (id) => {
  const r = shell() && shell().querySelector(`.menu-row[data-id="${id}"]`);
  if (!r) throw new Error(`no row ${id} on ${shell() && shell().dataset.page}`);
  const b = box(r);
  await tap((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
};

try {
  const problems = [];
  await S.until('the title', () => D.ui('state').screen === 'title', 20, { paused: true, wallMs: 30000 });
  // No tap yet: a phone starts on touch prompts.
  if (D.ui('state').promptDevice !== 'touch') return fail(`before any tap the prompt device is ${D.ui('state').promptDevice}, not touch`);
  problems.push(...(await check('title')));
  await tapRow('settings');
  await S.until('the settings page', () => shell() && shell().dataset.page === 'settings', 3, { paused: true, wallMs: 6000 });
  problems.push(...(await check('settings')));
  await tapRow('back');
  await S.until('the title again', () => shell() && shell().dataset.page === 'title', 3, { paused: true, wallMs: 6000 });

  await D.startMission('M01');
  await S.until('play in M01', () => D.ui('state').screen === 'play' && D.state().player && D.state().player.grounded, 40, { wallMs: 90000 });
  await S.waitSim(0.5);
  const T = () => D.ui('state').touch;
  if (!T().visible) return fail('the touch overlay is not up in play on a phone');
  const pr = T().pause;
  await tap((pr[0] + pr[2]) / 2, (pr[1] + pr[3]) / 2);
  await S.until('the pause menu', () => D.ui('state').screen === 'pause', 3, { paused: true, wallMs: 6000 });
  problems.push(...(await check('pause')));
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log };
} catch (e) {
  return fail(String((e && e.message) || e));
}
