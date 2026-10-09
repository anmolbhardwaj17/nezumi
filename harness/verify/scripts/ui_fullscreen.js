// Fullscreen (P2-075). Page-side script, run once per phase (window.__fsPhase, set by an eval step before it). The scenario's
// own {key} steps press Escape, P and F as real (trusted) key presses, because a browser only enters fullscreen from a gesture.
//   title  the title screen has the Fullscreen row (off); load the den with an objective and a hint; shot fullscreen_before
//   on     after F in the pause menu: fullscreen is on, the setting and the pause row say so; resume
//   big    the window grew to 1920x1080 (what a fullscreen screen does): canvas, drawing buffer and HUD fill it; shot
//   after  after P, F (exit) and the window back to 1280x720: fullscreen off, setting off, everything fits again; shot
// Timing (P2-122): keys are held for whole render frames (S.key); play waits are sim time or game conditions; after a
// resize the script waits render frames (the canvas resizes on the next frame) and for the menu animations (S.uiIdle).
// The scenario's own key and viewport steps keep wall clock waits: they wait on the browser (fullscreen, window size),
// and the pause menu they open stops the sim, so a sim settle could never end.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const phase = window.__fsPhase;
const key = S.key;
// The canvas (CSS and drawing buffer), the HUD root and every HUD panel fit the window.
const fits = () => {
  const s = ui().fullscreen;
  const [w, h] = s.window;
  const c = document.querySelector('#game-root canvas');
  const dpr = window.devicePixelRatio || 1;
  const out = [];
  if (s.canvas[0] !== w || s.canvas[1] !== h) out.push(`canvas ${s.canvas} vs window ${w}x${h}`);
  if (s.hud[0] !== w || s.hud[1] !== h) out.push(`hud ${s.hud} vs window ${w}x${h}`);
  if (c && Math.abs(c.width / (w * dpr) - c.height / (h * dpr)) > 0.02) out.push(`drawing buffer aspect ${c.width}x${c.height} vs ${w}x${h}`);
  for (const sel of ['.hud-tracker', '.hud-gem', '.hud-prompt']) {
    const e = document.querySelector(sel);
    if (!e || e.hidden || e.offsetParent === null) continue;
    const r = e.getBoundingClientRect();
    if (r.left < 0 || r.top < 0 || r.right > w || r.bottom > h) out.push(`${sel} outside the window: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
  }
  log.push(`${phase}: window ${w}x${h}, canvas ${s.canvas}, buffer ${c ? `${c.width}x${c.height}` : '?'}, hud ${s.hud}, fullscreen ${s.active}`);
  return out;
};
try {
  if (phase === 'title') {
    const t = ui().title;
    if (!t) return fail('no title screen');
    const row = t.items.find((i) => i.id === 'fullscreen');
    if (!row || row.kind !== 'toggle' || row.value !== false) return fail(`title fullscreen row: ${JSON.stringify(row)}`);
    if (!String(t.keyHint).includes('F Fullscreen')) return fail(`title key hint: ${t.keyHint}`);
    log.push(`title rows ${t.items.map((i) => i.id).join(' ')}; hint "${t.keyHint}"`);
    await D.loadRegion('den', { time: 'night', weather: 'rain' });
    await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
    D.ui('demoObjective', { title: 'Nest to hatch', text: 'Reach the hatch before the pups wake', step: 2, total: 4, anchor: 'hatch', hint: 'Hold {sneak} to sneak' });
    await S.waitSim(0.5);
    const bad = fits();
    if (bad.length) return fail(bad.join('; '));
    await S.shot('fullscreen_before');
    return { ok: true, log };
  }
  if (phase === 'on') {
    const s = ui();
    if (!s.fullscreen.active) return fail(`F in the pause menu did not enter fullscreen (refusal ${s.fullscreen.refusal}, screen ${s.screen})`);
    if (s.settings.display.fullscreen !== true) return fail('the setting did not follow fullscreen on');
    const row = s.pause && s.pause.items.find((i) => i.id === 'fullscreen');
    if (!row || row.value !== true) return fail(`pause row: ${JSON.stringify(row)}`);
    await key('Enter'); // Resume (focused)
    if (ui().screen !== 'play') return fail(`expected play after Resume, got ${ui().screen}`);
    log.push('fullscreen on from the pause menu (F), setting on, resumed');
    return { ok: true, log };
  }
  if (phase === 'big') {
    await S.frames(3);
    await S.waitSim(0.3);
    const bad = fits();
    if (bad.length) return fail(bad.join('; '));
    if (!ui().fullscreen.active) return fail('fullscreen dropped');
    await S.shot('fullscreen_on_1920x1080');
    return { ok: true, log };
  }
  if (phase === 'after') {
    const s = ui();
    if (s.fullscreen.active) return fail('F in the pause menu did not leave fullscreen');
    if (s.settings.display.fullscreen !== false) return fail('the setting did not follow fullscreen off');
    if (s.screen === 'pause') await key('Enter');
    await S.uiIdle('the pause menu to close');
    await S.frames(3);
    await S.waitSim(0.3);
    const bad = fits();
    if (bad.length) return fail(bad.join('; '));
    await S.shot('fullscreen_after');
    return { ok: true, log };
  }
  return fail(`unknown phase ${phase}`);
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
