// P5-036 (Anmol 2026-10-29: "in game i cant look around"): mouse look with REAL mouse input, the way a player does it.
// Every look goes through Playwright's page.mouse (window.__realInput, trusted events): a click on the game takes the
// pointer lock, then real mouse moves must turn the camera (yaw) and tilt it (pitch). Never debug.input: it skips the
// pointer lock and the click path, which is exactly what broke (the P4-057 retry card, an invisible full screen child of
// #ui-root, took every click, so the lock was never requested and mouse moves were ignored).
// Each check also proves the middle and the edges of the screen hit the game canvas (no layer over it).
// Phases (window.__mouseLook.phase): 'play' (fresh save: New Game and the intro cutscene, M01, pause and resume by mouse
// and by key, the results (lock let go, a mouse click on Back to den), a cutscene while locked, a mission start), 'continue' (after a reload: the
// title's Continue). Negative control (window.__mouseLook.negative): an invisible full screen layer in #ui-root (the bug's
// shape) must make the check fail; the scenario passes only when it does.
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = window.__realInput;
const cfg = window.__mouseLook || {};
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const r3 = (n) => Math.round(n * 1000) / 1000;
if (typeof R !== 'function') return fail('window.__realInput is missing (browser.mjs exposes it for script steps)');
const W = window.innerWidth;
const H = window.innerHeight;
const CX = Math.round(W / 2);
const CY = Math.round(H / 2);
const results = [];

/** Points over the play area (middle, the four quarter points, near each edge) that must land on the game canvas. */
const PROBES = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.5, 0.08], [0.5, 0.92], [0.06, 0.5], [0.94, 0.5]];
const gameRoot = document.getElementById('game-root');
function covers() {
  const out = [];
  for (const [fx, fy] of PROBES) {
    const el = document.elementFromPoint(Math.round(W * fx), Math.round(H * fy));
    if (!el || !gameRoot.contains(el)) out.push(`${fx},${fy}: ${el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.split(' ').join('.')}` : ''}` : 'nothing'}`);
  }
  return out;
}
const locked = () => document.pointerLockElement === gameRoot;
const cam = () => D.region('cameraInfo');
/** Ready to play: the play screen, no loading screen, fade or cutscene, gameplay input not muted. */
const playable = () => {
  const u = ui();
  return u.screen === 'play' && !u.cutscene.playing && !u.cutscene.inputMuted && u.fade < 0.05 && !(u.loading.phase === 'in' || u.loading.phase === 'up') && !!D.state().player;
};

/**
 * Clicks the middle of the game with the real mouse (unless the pointer is already locked), waits for the lock, then moves
 * the real mouse right and down and reads the camera. Fails on: a layer over the canvas, no lock, no look input reaching
 * the camera rig, or the yaw or pitch not turning. Every move sequence ends back at the middle, so Playwright's mouse
 * position stays at the middle and a click there never adds movement.
 */
async function check(label) {
  await S.until(`${label}: playable`, playable, 30, { wallMs: 60000, ctx: () => `screen ${ui().screen}, loading ${ui().loading.phase}, cutscene ${ui().cutscene.playing}, muted ${ui().cutscene.inputMuted}` });
  await S.waitSim(0.3);
  const cov = covers();
  const r = { label, covered: cov, lockedBefore: locked(), clicks: 0 };
  // The click: up to 3 tries (Chrome refuses a lock for a moment after one was released).
  for (let i = 0; i < 3 && !locked(); i++) {
    r.clicks++;
    await R('click', CX, CY);
    try {
      await S.until(`${label}: the pointer lock`, locked, 2, { wallMs: 1500 });
    } catch {
      /* try again */
    }
  }
  r.locked = locked();
  await S.frames(3);
  const c0 = cam();
  // Right 240 px in 12 moves (0.53 rad at the default sensitivity), the frames between them let the rig apply it.
  for (let i = 1; i <= 12; i++) {
    await R('move', CX + i * 20, CY, 1);
    await S.frames(1);
  }
  await S.frames(3);
  const c1 = cam();
  // Down 120 px (0.26 rad of pitch at the default sensitivity).
  for (let i = 1; i <= 6; i++) {
    await R('move', CX + 240, CY + i * 20, 1);
    await S.frames(1);
  }
  await S.frames(3);
  const c2 = cam();
  // Back to the middle (this also turns the camera back; nothing is read after it).
  await R('move', CX, CY, 6);
  await S.frames(2);
  let dYaw = c1.yaw - c0.yaw;
  while (dYaw > Math.PI) dYaw -= 2 * Math.PI;
  while (dYaw < -Math.PI) dYaw += 2 * Math.PI;
  r.dYaw = r3(dYaw);
  r.dPitch = r3(c2.pitch - c1.pitch);
  r.lookInX = r3(c1.lookIn.x - c0.lookIn.x);
  r.lookInY = r3(c2.lookIn.y - c1.lookIn.y);
  const why = [];
  if (cov.length) why.push(`a layer covers the game: ${cov.join('; ')}`);
  if (!r.locked) why.push(`no pointer lock after ${r.clicks} real clicks`);
  if (Math.abs(r.lookInX) < 0.2) why.push(`mouse x did not reach the camera (lookIn.x ${r.lookInX})`);
  if (Math.abs(r.dYaw) < 0.15) why.push(`yaw turned ${r.dYaw} rad (want at least 0.15)`);
  if (Math.abs(r.dPitch) < 0.05) why.push(`pitch moved ${r.dPitch} rad (want at least 0.05)`);
  r.ok = why.length === 0;
  r.why = why;
  results.push(r);
  note(`${label}: ${r.ok ? 'OK' : 'FAIL'} lock ${r.locked} (clicks ${r.clicks}, locked before ${r.lockedBefore}) yaw ${r.dYaw} pitch ${r.dPitch} lookIn ${r.lookInX}/${r.lookInY}${why.length ? ` | ${why.join(' | ')}` : ''}`);
  return r;
}
/** A real key press (trusted, through Playwright). */
const key = async (code) => {
  await R('key', code);
  await S.frames(2);
};
/** Clicks a menu row by its label with the real mouse (moves back to the middle first so later moves stay clean). */
async function clickRow(text) {
  const el = [...document.querySelectorAll('#ui-root *')].find((e) => e.children.length === 0 && e.textContent.trim() === text && e.getBoundingClientRect().width > 0);
  if (!el) throw new Error(`no visible menu row "${text}"`);
  const b = el.getBoundingClientRect();
  await R('click', Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2));
  await R('move', CX, CY, 1);
  await S.frames(2);
}
const caseRow = (r) => ({ label: r.label, ok: r.ok, dYaw: r.dYaw, dPitch: r.dPitch, locked: r.locked, covered: r.covered.length });
// The 'play' phase's cases ride over the reload in sessionStorage, so the last script step reports every case.
const KEEP = 'nezumi_mouse_look_real';
let earlier = { log: [], cases: [] };
try {
  if (cfg.phase === 'continue') earlier = JSON.parse(sessionStorage.getItem(KEEP) || 'null') || earlier;
  sessionStorage.removeItem(KEEP);
} catch {
  /* storage blocked: this phase reports alone */
}
const summary = () => ({ cases: [...earlier.cases, ...results.map(caseRow)] });
const keep = () => {
  try {
    sessionStorage.setItem(KEEP, JSON.stringify({ log, cases: results.map(caseRow) }));
  } catch {
    /* storage blocked */
  }
};

try {
  if (cfg.phase === 'continue') {
    // ---- After a reload: the title's Continue (real Enter) goes back to the den hub; the mouse must look there.
    await S.until('the title', () => ui().screen === 'title', 10, { paused: true, wallMs: 30000 });
    await S.uiIdle('the title to draw in');
    if (ui().title.focus !== 'continue') return fail(`title focus ${ui().title.focus}, expected continue`);
    await key('Enter');
    await check('after Continue (den hub)');
  } else {
    // ---- New Game on a fresh save (real Enter on the title), the Chapter 1 intro cutscene, then M01.
    await S.until('the title', () => ui().screen === 'title', 10, { paused: true, wallMs: 30000 });
    await S.uiIdle('the title to draw in');
    note(`title focus ${ui().title.focus}`);
    if (ui().title.focus !== 'new') {
      const items = ui().title.items.map((i) => i.id);
      if (!items.includes('new')) return fail(`no New Game row on the title: ${items}`);
    }
    await key('Enter');
    await S.until('the intro cutscene', () => ui().cutscene.playing || ms().status === 'running', 30, { paused: true, wallMs: 60000 });
    note(`after New Game: cutscene ${ui().cutscene.playing ? ui().cutscene.id : 'none'}`);
    if (ui().cutscene.playing) {
      // A real move during the cutscene must not turn the camera afterwards (cutscenes mute gameplay input).
      D.ui('cutscene', { skip: true });
    }
    await S.until('M01 running', () => ms().status === 'running', 30, { wallMs: 60000 });
    if (cfg.negative) {
      // The bug's shape: an invisible full screen child of #ui-root (pointer-events auto from `#ui-root > *`).
      const layer = document.createElement('div');
      layer.id = 'negative-control-layer';
      Object.assign(layer.style, { position: 'fixed', inset: '0', opacity: '0', zIndex: '41' });
      document.getElementById('ui-root').appendChild(layer);
      const r = await check('negative control: invisible layer over the game');
      layer.remove();
      if (r.ok) return fail(`the negative control passed: mouse look worked with a layer over the game (${JSON.stringify(r)})`);
      if (r.locked || Math.abs(r.dYaw) >= 0.15) return fail(`the negative control: the layer did not stop the lock or the look (${JSON.stringify(r)})`);
      note('negative control failed as it must');
      return { ok: true, log, summary: summary() };
    }
    await check('after New Game and the intro cutscene (M01 start)');

    // ---- Pause and resume: real Escape opens pause (the lock is let go), a real mouse click on Resume closes it.
    await key('Escape');
    await S.until('the pause menu', () => ui().screen === 'pause', 3, { paused: true, wallMs: 5000 });
    await S.until('the lock let go under the pause menu', () => !locked(), 1, { paused: true, wallMs: 3000 });
    await S.uiIdle('the pause menu to draw in');
    await clickRow('Resume');
    await S.until('back in play after Resume', () => ui().screen === 'play', 3, { wallMs: 5000 });
    await check('after pause and a mouse click on Resume');
    // And again with Escape to resume.
    await key('Escape');
    await S.until('the pause menu again', () => ui().screen === 'pause', 3, { paused: true, wallMs: 5000 });
    await S.uiIdle('the pause menu to draw in');
    await key('Escape');
    await S.until('back in play after Escape', () => ui().screen === 'play', 3, { wallMs: 5000 });
    await check('after pause and Escape to resume');

    // ---- Results: M01 finished (debug staging), the end beat and the results card, then Back to den by a real mouse click.
    for (const id of ['m01_move', 'm01_climb', 'm01_squeeze', 'm01_pipe', 'm01_pups']) {
      D.mission('complete', { id });
      await S.frames(2);
    }
    await S.until('the M01 finale', () => ms().objective && ms().objective.id === 'm01_end', 10);
    for (let i = 0; i < 60 && ms().status !== 'complete'; i++) {
      D.mission('skipDialogue');
      // P7-190: the end talk is the outro cutscene now: skipped the same way (debug, setup only).
      if (D.ui('state').cutscene?.playing) D.ui('cutscene', { skip: true });
      await S.frames(3);
    }
    if (ms().status !== 'complete') return fail(`M01 status ${ms().status}`);
    await S.until('the results screen', () => ui().screen === 'results', 20, { paused: true, wallMs: 30000 });
    await S.uiIdle('the results to draw in');
    // The results card is a menu: the lock is let go (the cursor shows) and a real mouse click on Back to den works.
    await S.until('the lock let go on the results card', () => !locked(), 1, { paused: true, wallMs: 3000 });
    await clickRow('Back to den');
    await S.until('the den hub', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
    await check('after the results and Back to den');

    // ---- A cutscene while the pointer is locked: when it ends the mouse looks again (a click if the lock went).
    if (!locked()) return fail('the lock was lost after the den check');
    if (!D.ui('cutscene', { id: 'TEST_cut' })) return fail('no TEST_cut cutscene');
    await S.until('the cutscene', () => ui().cutscene.playing, 5, { wallMs: 10000 });
    await S.waitSim(0.5);
    D.ui('cutscene', { skip: true });
    await check('after a cutscene in the den hub');

    // ---- A mission start from the hub (debug start of M02, the same path the briefing card's Start takes).
    await D.startMission('M02');
    await S.until('M02 running', () => ms().status === 'running', 30, { wallMs: 60000 });
    for (let i = 0; i < 40 && ui().cutscene.playing; i++) {
      D.ui('cutscene', { skip: true });
      await S.frames(3);
    }
    await check('after the M02 mission start');
  }
  if (cfg.phase !== 'continue' && !cfg.negative) keep();
  log.unshift(...earlier.log);
  const bad = results.filter((r) => !r.ok);
  if (bad.length) return { ok: false, reason: `mouse look failed: ${bad.map((r) => `${r.label}: ${r.why.join(' | ')}`).join(' || ')}`, log, summary: summary() };
  return { ok: true, log, summary: summary() };
} catch (e) {
  const bad = results.filter((r) => !r.ok).map((r) => `${r.label}: ${r.why.join(' | ')}`);
  return { ok: false, reason: `${bad.length ? `mouse look failed: ${bad.join(' || ')}; then ` : ''}${String(e && e.message ? e.message : e)}`, log, summary: summary() };
}
