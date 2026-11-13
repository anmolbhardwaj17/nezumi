// P7-013: the HUD at the window size of the run (1280x720, 1920x1080, 2560x1440): the tracker with a sneak hint ("Hold" with
// Toggle sneak off, "Press" with it on), glyph sizes, nothing off screen. Page-side script; the scenario sets the viewport.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
try {
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  D.ui('demoObjective', { title: 'Nest to hatch', text: 'Sneak past the pups to Ginko at the hatch', step: 2, total: 4, anchor: 'hatch', hint: '{hold} {sneak} to sneak  ·  {rear} Rear up' });
  await S.waitSim(0.5);
  await S.uiIdle('the HUD to settle');
  const k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud-k')) || 1;
  const tr = document.querySelector('.hud-tracker').getBoundingClientRect();
  const hint = document.querySelector('.hud-hint');
  log.push(`${innerWidth}x${innerHeight}: --hud-k ${k}, tracker ${Math.round(tr.left)},${Math.round(tr.top)} ${Math.round(tr.width)}x${Math.round(tr.height)}, hint "${hint.textContent}"`);
  const want = innerWidth >= 2200 && innerHeight >= 1200 ? 1.5 : innerWidth >= 1600 && innerHeight >= 900 ? 1.25 : 1;
  if (Math.abs(k - want) > 0.01) return fail(`--hud-k ${k}, expected ${want}`);
  // The tracker card grows with the scale: a 1x card is about 62 px tall at this text.
  if (want > 1 && tr.height < 62 * want * 0.9) return fail(`tracker ${Math.round(tr.height)} px tall, not scaled by ${want}`);
  if (tr.right > innerWidth || tr.bottom > innerHeight) return fail('tracker off screen');
  if (!/^Hold /.test(hint.textContent)) return fail(`hint should start "Hold": "${hint.textContent}"`);
  await window.__shot(`p7_013_hud_${innerWidth}`);
  D.ui('setting', { path: 'controls.toggleSneak', value: true });
  await S.frames(8);
  await S.uiIdle('the HUD to redraw');
  const h2 = document.querySelector('.hud-hint').textContent;
  log.push(`Toggle sneak on: hint "${h2}"`);
  if (!/^Press /.test(h2)) return fail(`with Toggle sneak the hint should start "Press": "${h2}"`);
  await window.__shot(`p7_013_hud_toggle_${innerWidth}`);
  D.ui('setting', { path: 'controls.toggleSneak', value: false });
  D.ui('demoObjective', {});
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
