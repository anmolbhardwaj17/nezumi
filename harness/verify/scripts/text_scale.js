// P7-196: the UI text size (Accessibility > Text size) at 150 percent, at the window size of the run. Page-side script for the
// text_scale_* scenarios. Sets the setting (window.__textScale, default 150), then in M01:
//  - hud:     the step tracker with a long goal and a hint, the gem, the status chips (a demo objective);
//  - caption: the same with a long dialogue line in the subtitle box;
//  - toast:   a toast and the checkpoint save mark;
//  - pause, access (Settings > Accessibility), bindings (Settings > Controls > Key bindings, and its Reset row focused).
// Fails on: a HUD panel or the caption outside the window, two HUD panels (or a panel and the caption) overlapping (world parts:
// the marker, the prompt, eyes, are left out; they point at things), the HUD scale not following the setting, a menu panel
// outside the window, a menu row whose text runs out of its row or past the panel, a row that cannot be scrolled to.
// Touch buttons that a HUD panel covers are listed in the log. Shots p7_196_<w>x<h>_<stage>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const P = () => D.state().player;
const M = () => D.mission('state');
const ui = () => D.ui('state');
const key = S.key;
const pct = window.__textScale || 150;
const tag = `${W()}x${H()}`;
const WORLD = /^(prompt|marker|squeak|bossPointer|gustArrow|cover:|eye:|stamina|staminaIcon|health|gas)/;
const r4 = (r) => r.map((v) => Math.round(v));
const rectOf = (n) => {
  const r = n.getBoundingClientRect();
  return [r.left, r.top, r.right, r.bottom];
};
const overlaps = (a, b, pad = 0) => a[0] + pad < b[2] && a[2] - pad > b[0] && a[1] + pad < b[3] && a[3] - pad > b[1];

const panels = (withSub) => {
  const o = D.ui('hudOverlap');
  const out = (o.items || []).filter((i) => !WORLD.test(i.name)).map((i) => ({ name: i.name, r: i.rect }));
  if (withSub) {
    const sb = document.querySelector('.subtitle-box:not([hidden])');
    if (sb && sb.getBoundingClientRect().width > 0) out.push({ name: 'subtitles', r: rectOf(sb) });
  }
  return out;
};
const touchButtons = () => Array.from(document.querySelectorAll('.touch-btn, .touch-stick')).filter((n) => n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden' && Number(getComputedStyle(n).opacity) > 0.05).map((n) => ({ name: n.className.split(' ').slice(0, 2).join('.'), r: rectOf(n) }));

const checkHud = (stage, withSub) => {
  const list = panels(withSub);
  const bad = [];
  for (const b of list) {
    const [x0, y0, x1, y1] = b.r;
    if (x0 < -1 || y0 < -1 || x1 > W() + 1 || y1 > H() + 1) bad.push(`${b.name} outside the window ${r4(b.r)}`);
  }
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      // A chip and its own group, or two chips in one column, never count: the status column is one stack.
      if (list[i].name.startsWith('chip:') && list[j].name.startsWith('chip:')) continue;
      if (overlaps(list[i].r, list[j].r, 1)) bad.push(`${list[i].name} ${r4(list[i].r)} overlaps ${list[j].name} ${r4(list[j].r)}`);
    }
  }
  const touch = [];
  for (const t of touchButtons()) for (const b of list) if (overlaps(t.r, b.r, 1)) touch.push(`${b.name} over ${t.name}`);
  note(`${stage}: ${list.map((b) => `${b.name} ${r4(b.r).join(',')}`).join('; ')}${touch.length ? `; touch: ${touch.join(', ')}` : ''}`);
  // Text inside the tracker: no line runs out of the card.
  const tr = document.querySelector('.hud-tracker');
  if (tr && tr.getBoundingClientRect().width > 0) {
    const tb = rectOf(tr);
    for (const n of tr.querySelectorAll('.hud-objective, .hud-hint, .hud-kicker')) {
      const r = rectOf(n);
      if (r[2] - r[0] > 0 && (r[2] > tb[2] + 1 || r[3] > tb[3] + 1)) bad.push(`tracker text ${n.className} ${r4(r)} runs out of the card ${r4(tb)}`);
    }
  }
  return bad;
};

/** A menu page: the panel inside the window, every row's text inside its row, the list scrolls when the rows do not fit. */
const checkMenu = (stage) => {
  const bad = [];
  const shell = document.querySelector('.menu-shell:not([hidden])');
  if (!shell) return [`${stage}: no menu open`];
  const panel = shell.querySelector('.menu-panel');
  const pr = rectOf(panel);
  if (pr[0] < -1 || pr[1] < -1 || pr[2] > W() + 1 || pr[3] > H() + 1) bad.push(`${stage}: panel ${r4(pr)} outside the window`);
  const zoom = parseFloat(getComputedStyle(panel).zoom) || 1;
  const list = shell.querySelector('.menu-list');
  const lr = rectOf(list);
  let cut = 0;
  for (const row of shell.querySelectorAll('.menu-row')) {
    const rr = rectOf(row);
    // Rows out of the list's view must be reachable by scrolling (the list scrolls), so only the horizontal fit counts here.
    if (rr[2] > pr[2] + 1 || rr[0] < pr[0] - 1) bad.push(`${stage}: row ${row.dataset.id} ${r4(rr)} runs past the panel ${r4(pr)}`);
    if (row.scrollWidth > row.clientWidth + 6) bad.push(`${stage}: row ${row.dataset.id} text is wider than the row (${row.scrollWidth} > ${row.clientWidth})`);
    for (const t of row.querySelectorAll('.label, .value, .tag, .switch, .keycap, .glyph')) {
      const tr = rectOf(t);
      if (tr[2] - tr[0] > 0 && (tr[2] > rr[2] + 1 || tr[3] > rr[3] + 2 || tr[1] < rr[1] - 2)) bad.push(`${stage}: ${t.className} of ${row.dataset.id} ${r4(tr)} runs out of its row ${r4(rr)}`);
    }
    if (rr[3] > lr[3] + 1 || rr[1] < lr[1] - 1) cut++;
  }
  const scrolls = list.scrollHeight > list.clientHeight + 1;
  if (cut > 0 && !scrolls) bad.push(`${stage}: ${cut} rows out of view and the list does not scroll`);
  const fontPx = parseFloat(getComputedStyle(shell.querySelector('.menu-row') || panel).fontSize) * zoom;
  note(`${stage}: panel ${r4(pr).join(',')} zoom ${zoom}, row type ${fontPx.toFixed(1)} px, rows out of view ${cut} (scrolls ${scrolls})`);
  return bad;
};
const moveTo = async (id) => {
  for (let i = 0; i < 30 && (ui().pause || {}).focus !== id; i++) await key('ArrowDown');
  return (ui().pause || {}).focus === id;
};

const problems = [];
try {
  D.ui('setting', { path: 'access.textScale', value: pct });
  await D.startMission('M01');
  await S.until('Haru on the ground in M01', () => P() && P().grounded && M().status === 'running' && ui().screen === 'play', 40, { wallMs: 90000 });
  await S.until('the step tracker', () => ui().hud && ui().hud.tracker, 6, { wallMs: 20000 });
  D.ui('setting', { path: 'access.hints', value: 'full' });
  D.ui('demoObjective', { title: 'Nest to hatch', text: 'Sneak past the pups to Ginko at the hatch', step: 2, total: 4, anchor: 'hatch', hint: '{hold} {sneak} to sneak past the sleeping pups  ·  {rear} Rear up to look over the edge' });
  await S.waitSim(0.8);
  await S.uiIdle('the HUD to settle');
  const k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud-k'));
  const ds = document.documentElement.dataset.uiText;
  note(`${tag}: data-ui-text ${ds}, --hud-k ${k}, --ui-text-k ${getComputedStyle(document.documentElement).getPropertyValue('--ui-text-k').trim()}`);
  if (ds !== String(pct)) return fail(`data-ui-text is ${ds}, expected ${pct}`);
  problems.push(...checkHud('hud', false));
  await window.__shot(`p7_196_${tag}_hud`);

  D.ui('say', { id: 'M11_bagman' });
  await S.until('the caption', () => {
    const sb = document.querySelector('.subtitle-box:not([hidden]) .sub-text');
    return sb && (sb.textContent || '').length > 20;
  }, 6, { wallMs: 10000 });
  await S.frames(4);
  const sub = document.querySelector('.subtitle-box:not([hidden]) .sub-text');
  note(`caption type ${getComputedStyle(sub).fontSize}: "${(sub.textContent || '').slice(0, 60)}"`);
  problems.push(...checkHud('caption', true));
  await window.__shot(`p7_196_${tag}_caption`);
  D.ui('say', { stop: true });
  await S.frames(4);

  D.ui('toastHold', { on: true });
  D.ui('toastDemo', { text: 'Back to the last checkpoint', sub: 'Step 2 of 4' });
  D.ui('checkpointDemo', { n: 2, total: 4 });
  await S.until('the toast and the save mark', () => {
    const h = ui().hud;
    return h && h.toast && h.save && h.save.opacity >= 1;
  }, 4, { wallMs: 10000 }).catch(() => null);
  await S.frames(3);
  problems.push(...checkHud('toast', false));
  await window.__shot(`p7_196_${tag}_toast`);
  D.ui('toastHold', { on: false });
  D.ui('demoObjective', {});

  // Menus: pause, Settings > Accessibility, Settings > Controls > Key bindings.
  await key('Escape');
  await S.until('the pause menu', () => ui().screen === 'pause' || (ui().pause && ui().pause.page), 2, { paused: true, wallMs: 6000 }).catch(() => null);
  await S.uiIdle('the pause menu to settle');
  problems.push(...checkMenu('pause'));
  await window.__shot(`p7_196_${tag}_pause`);
  if (!(await moveTo('settings'))) return fail('no Settings row in the pause menu', { log });
  await key('Enter');
  if (!(await moveTo('access'))) return fail('no Accessibility row');
  await key('Enter');
  await S.uiIdle('the accessibility page');
  if (!(await moveTo('text_size'))) return fail('no Text size row');
  await S.uiIdle('the accessibility page');
  problems.push(...checkMenu('access'));
  await window.__shot(`p7_196_${tag}_access`);
  if (!(await moveTo('back'))) return fail('Back is not reachable on the Accessibility page');
  await S.uiIdle('the list to settle on Back');
  {
    const lr = rectOf(document.querySelector('.menu-shell:not([hidden]) .menu-list'));
    const br = rectOf(document.querySelector('.menu-shell:not([hidden]) .menu-row[data-id="back"]'));
    if (br[1] < lr[1] - 1 || br[3] > lr[3] + 1) problems.push(`access: Back ${r4(br)} is cut off even when focused (list ${r4(lr)})`);
  }
  await window.__shot(`p7_196_${tag}_access_end`);
  await key('Enter');
  if (!(await moveTo('controls'))) return fail('no Controls row');
  await key('Enter');
  if (!(await moveTo('bindings'))) return fail('no Key bindings row');
  await key('Enter');
  await S.uiIdle('the bindings page');
  problems.push(...checkMenu('bindings'));
  await window.__shot(`p7_196_${tag}_bindings`);
  if (!(await moveTo('bind_reset'))) return fail('Reset to defaults is not reachable');
  await S.uiIdle('the list to settle on Reset');
  {
    const lr = rectOf(document.querySelector('.menu-shell:not([hidden]) .menu-list'));
    const rr = rectOf(document.querySelector('.menu-shell:not([hidden]) .menu-row[data-id="bind_reset"]'));
    if (rr[1] < lr[1] - 1 || rr[3] > lr[3] + 1) problems.push(`bindings: Reset ${r4(rr)} is cut off even when focused (list ${r4(lr)})`);
    const keys = document.querySelector('.menu-shell:not([hidden]) .menu-keys');
    const pr = rectOf(document.querySelector('.menu-shell:not([hidden]) .menu-panel'));
    if (keys) {
      const kr = rectOf(keys);
      if (kr[2] > pr[2] + 1 || kr[3] > pr[3] + 1) problems.push(`bindings: the key hint ${r4(kr)} runs out of the panel ${r4(pr)}`);
    }
  }
  await window.__shot(`p7_196_${tag}_bindings_reset`);
  for (let i = 0; i < 6 && ui().screen !== 'play'; i++) await key('Escape');
  D.ui('setting', { path: 'access.textScale', value: 100 });
  D.ui('setting', { path: 'access.hints', value: 'smart' });
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log };
} catch (e) {
  return fail(String((e && e.message) || e));
}
