// HUD in the den at night (P1-008). Page-side script. Loads the den, shows a demo objective (the den has no story
// mission yet), then sprints so the stamina arc and noise ring are up, and shoots at 1280x720.
// Asserts the HUD facts: tracker text, marker, stamina arc after sprinting, noise ring while moving, light gem.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
try {
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  for (let i = 0; i < 120 && !(D.state().player && D.state().player.grounded); i++) await sleep(50);
  D.ui('demoObjective', { title: 'Nest to hatch', text: 'Reach the hatch before the pups wake', step: 2, total: 4, anchor: 'hatch' });
  await sleep(500);
  let ui = D.ui('state');
  log.push(`tracker ${JSON.stringify(ui.hud.tracker)} marker ${ui.hud.marker} light ${ui.hud.light}`);
  if (ui.screen !== 'play') return fail(`screen should be play, got ${ui.screen}`);
  if (!ui.hud.tracker || !String(ui.hud.tracker.text).includes('hatch')) return fail('objective tracker missing');
  if (!ui.hud.marker) return fail('objective marker missing');
  if (ui.hud.gemHidden) return fail('light gem hidden');
  // Sprint toward the hatch: stamina drains, steps make noise.
  D.input('move', [0, 1]);
  D.input('sprint', true);
  let sawArc = false;
  let sawNoise = false;
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    ui = D.ui('state');
    sawArc = sawArc || ui.hud.staminaArc;
    sawNoise = sawNoise || ui.hud.noiseRing;
    if (sawArc && sawNoise && i > 8) break;
  }
  log.push(`stamina ${ui.hud.stamina} arc ${sawArc} noise ${sawNoise}`);
  await window.__shot('hud_den_night');
  D.input('sprint', false);
  D.input('move', null);
  if (!sawArc) return fail('stamina arc never showed while sprinting');
  if (!sawNoise) return fail('noise ring never showed while moving');
  // The objective marker obeys the setting.
  return { ok: true, log };
} catch (e) {
  D.input('sprint', false);
  D.input('move', null);
  return fail(String(e && e.message ? e.message : e));
}
