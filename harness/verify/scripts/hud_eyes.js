// HUD detection eyes (P2-012): one eye per AI within 12 m on an ellipse around the screen centre, fill = detection meter.
// Page-side script. Uses the debug command ui('demoEyes') to put four fake AIs around the rat (one per state, a fifth too far away
// and so without an eye), then shoots the default set and the colorblind set, and checks the facts debug.ui('state') reports.
// Timing (P2-122): waits are game conditions polled once per frame (window.__sim); the eyes ease in with CSS transitions on
// the wall clock, so a shot first waits for those to finish (S.uiIdle), never a fixed sleep.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
try {
  D.ui('setting', { path: 'access.colorblind', value: false }); // a setting from an earlier scenario must not leak in
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  D.ui('demoEyes', { list: [
    { state: 'patrol', meter: 0.12, dx: 4, dz: 2 },
    { state: 'suspicious', meter: 0.45, dx: -3, dz: 2.5 },
    { state: 'investigate', meter: 0.72, dx: 0.5, dz: 6 },
    { state: 'alert', meter: 1, dx: -1.5, dz: -4 },
    { state: 'alert', meter: 1, dx: 14, dz: 0 },
  ] });
  // The HUD reads its facts every few frames: wait for the four eyes, then for their fades to finish.
  await S.until('four eyes', () => ui().hud.eyes.length === 4, 2).catch(() => null);
  await S.uiIdle('the eyes to fade in');
  const byId = (list) => list.slice().sort((a, b) => a.id.localeCompare(b.id));
  const eyes = byId(ui().hud.eyes);
  log.push(JSON.stringify(eyes.map((e) => `${e.id}:${e.kind}:${e.fill}:${e.shape}:${e.color}`)));
  if (eyes.length !== 4) return fail(`expected 4 eyes (the fifth AI is 14 m away), got ${eyes.length}`);
  const kinds = eyes.map((e) => e.kind).join(',');
  if (kinds !== 'noticing,suspicious,investigating,alert') return fail(`eye kinds ${kinds}`);
  if (new Set(eyes.map((e) => e.color)).size !== 3) return fail('the eyes should use three colours (noticing shares the suspicious yellow)');
  if (eyes.some((e) => e.shape !== 'open')) return fail('default mode must not change the shape');
  // No two eyes overlap (at least 50 px apart) and all sit inside the screen.
  for (let i = 0; i < eyes.length; i++) {
    if (eyes[i].x < 30 || eyes[i].x > innerWidth - 30 || eyes[i].y < 30 || eyes[i].y > innerHeight - 30) return fail(`eye ${eyes[i].id} is off screen: ${eyes[i].x},${eyes[i].y}`);
    for (let j = i + 1; j < eyes.length; j++) if (Math.hypot(eyes[i].x - eyes[j].x, eyes[i].y - eyes[j].y) < 50) return fail(`eyes ${eyes[i].id} and ${eyes[j].id} overlap`);
  }
  await window.__shot('hud_eyes_all');
  D.ui('setting', { path: 'access.colorblind', value: true });
  await S.until('the colorblind eyes', () => ui().hud.eyes.some((e) => e.shape === 'burst'), 2).catch(() => null);
  await S.uiIdle('the colorblind eyes to settle');
  const cb = byId(ui().hud.eyes);
  log.push(JSON.stringify(cb.map((e) => `${e.id}:${e.kind}:${e.shape}:${e.color}`)));
  const shapes = cb.map((e) => e.shape).join(',');
  if (shapes !== 'open,half,bar,burst') return fail(`colorblind shapes ${shapes}`);
  if (cb.map((e) => e.color).join(',') !== '#4D9DE0,#4D9DE0,#B9A3E8,#FF9E3D') return fail(`colorblind colours ${cb.map((e) => e.color)}`);
  await window.__shot('hud_eyes_all_colorblind');
  D.ui('setting', { path: 'access.colorblind', value: false });
  D.ui('demoEyes', { list: null });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.ui('setting', { path: 'access.colorblind', value: false });
  D.ui('demoEyes', { list: null });
}
