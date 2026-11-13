// P7-013: a loading screen shows a tip from src/data/tips.json (with a {hold} token tip so Toggle sneak reads "Press").
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
try {
  const r = D.ui('loadingDemo', { chapter: 1, title: 'Rain on Tin', tipId: 'tip_ch1_02' });
  await S.uiIdle('the loading screen to settle');
  await S.frames(2);
  const l = D.ui('state').loading;
  log.push(`tip ${l.tipId}: "${l.tip}" label "${l.tipLabel}"`);
  if (!l.tipId || !l.tip) return fail('no tip on the loading screen');
  const box = document.querySelector('#loading-screen .loading-tip');
  if (!box || box.hidden) return fail('the tip box is hidden');
  await window.__shot('p7_013_loading_tip');
  D.ui('loadingDemo', { hide: true });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
