// Health and the knocked out flow (P3-006, GAME.md "Chapter 2 systems" Health). Page-side: the body of an async function.
// The debug mission TEST runs from cp1 (test_room, lane_step). Three hits are staged through the real damage API
// (region('damage') emits `player:damage` on the bus, the same event the gas, heat and bite systems use); the rat is never
// moved or respawned by the script. Checks:
//   1. full health is 3 pips (state().player.health), shown on the HUD only in a fight (region('health', {fight})): shot of 3;
//   2. each hit takes one pip (`player:hurt`), the rat flinches (clip `flinch`), the HUD pips row shows 2 and 1 beside the
//      rat and never on it; a second hit inside the invulnerable window takes nothing; shots of 2 and 1;
//   3. the third hit knocks the rat out (`player:knockout` cause health): the caught flow runs with the toast 'Knocked out'
//      (read from the `hud:toast` event), no results page, and the rat is back at cp1 with full pips within 2 s of the hit
//      (wall clock, the player's budget, like the caught flow); shot of the toast.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const ui = () => D.ui('state');
const M = () => D.mission('state');
const health = () => D.state().player.health;
const pos = () => D.state().player.pos;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const clearShot = async (name) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return S.shot(name);
};

/** One staged hit; returns the hurt event it caused (or null when it was blocked). */
async function hit(label) {
  const e0 = D.events().length;
  const r = D.region('damage', { n: 1, source: 'scenario_bite' });
  const ev = D.events().slice(e0).find((e) => e.type === 'player:hurt') ?? null;
  note(`${label}: ${JSON.stringify(r)} hurt ${ev ? JSON.stringify(ev.data) : 'none'}`);
  return { r, ev, e0 };
}

/** The HUD pips row after the HUD has drawn a few frames: shown, its pip count, and never on the rat. */
async function pipsShow(n) {
  await S.until(`the HUD pips to read ${n}`, () => ui().hud.health && ui().hud.health.pips === n, 2);
  const row = document.querySelector('.hud-health');
  if (!row || row.hidden) throw new Error(`no pips row for ${n}`);
  const on = row.querySelectorAll('.hud-pip.on').length;
  const all = row.querySelectorAll('.hud-pip').length;
  const hud = ui().hud;
  note(`HUD pips ${on} of ${all} at ${JSON.stringify(hud.health.at)}, stamina at ${JSON.stringify(hud.staminaAt)}, rat box ${JSON.stringify(hud.ratBox)}, overlap ${JSON.stringify(hud.ratOverlap)}`);
  if (on !== n || all !== health().max) throw new Error(`the row shows ${on} of ${all}, want ${n} of ${health().max}`);
  if (hud.ratOverlap.length) throw new Error(`HUD on the rat: ${hud.ratOverlap.join(', ')}`);
}

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'TEST' || m0.checkpoint !== 'cp1') return fail(`not TEST at cp1: ${m0.id} ${m0.checkpoint}`);
  const cp = D.region('anchorPos', { name: 'lane_step' });
  const h0 = health();
  note(`start: health ${JSON.stringify(h0)}, rat ${flat(pos(), cp).toFixed(3)} m from lane_step`);
  if (!h0 || h0.pips !== 3 || h0.max !== 3) return fail(`full health is not 3 of 3: ${JSON.stringify(h0)}`);
  if (ui().hud.health) return fail('the pips show at full health with no fight');
  // Walk the rat off the checkpoint first (debug.input only), so the return to cp1 means something.
  D.input('move', [0, 1]);
  await S.waitSim(0.7);
  D.input('move', [0, 0]);
  await S.waitSim(0.8);
  const away = flat(pos(), cp);
  note(`walked ${away.toFixed(3)} m off lane_step`);
  if (!(away > 0.3)) return fail(`the rat did not walk off the checkpoint (${away.toFixed(3)} m)`);

  // ---- 1. Full: 3 pips, shown only in a fight.
  D.region('health', { fight: true });
  await pipsShow(3);
  await S.shot('health_pips_3');
  D.region('health', { fight: false });
  await S.until('the pips to hide out of a fight', () => !ui().hud.health, 2);

  // ---- 2. Hits one and two.
  const a = await hit('hit 1');
  if (!a.ev || a.r.pips !== 2 || a.r.lost !== 1 || a.ev.data.source !== 'scenario_bite') return fail('hit 1 did not take one pip');
  const flinch = D.region('ratPose', { detail: true });
  const playing = JSON.stringify(flinch && flinch.clips ? flinch.clips : null);
  note(`clips right after hit 1: ${playing}`);
  if (!playing.includes('flinch')) return fail(`no flinch clip after the hit: ${playing}`);
  const b = await hit('hit 1b (inside the invulnerable window)');
  if (b.ev || b.r.lost !== 0 || b.r.pips !== 2) return fail('a hit inside the invulnerable window took a pip');
  await S.waitSim(0.25);
  await pipsShow(2);
  await S.shot('health_pips_2');
  await S.waitSim(0.9);
  const c = await hit('hit 2');
  if (!c.ev || c.r.pips !== 1) return fail('hit 2 did not take one pip');
  await S.waitSim(0.25);
  await pipsShow(1);
  await S.shot('health_pips_1');
  // The pips sit under the stamina gauge's slot: a short sprint brings the gauge up beside them.
  D.input('sprint', true);
  D.input('move', [0, 1]);
  await S.waitSim(0.6);
  D.input('move', [0, 0]);
  D.input('sprint', false);
  await S.until('the stamina gauge and the pips together', () => ui().hud.staminaArc && ui().hud.health, 2);
  await S.waitSim(0.3);
  await pipsShow(1);
  {
    const a = document.querySelector('.hud-health').getBoundingClientRect();
    const g = document.querySelector('.hud-stamina').getBoundingClientRect();
    const hit = a.left < g.right && g.left < a.right && a.top < g.bottom && g.top < a.bottom;
    note(`pips row ${[a.left, a.top, a.right, a.bottom].map(Math.round)}, stamina gauge ${[g.left, g.top, g.right, g.bottom].map(Math.round)}`);
    if (hit) return fail('the pips row overlaps the stamina gauge');
  }
  await S.shot('health_pips_1_stamina');
  await S.waitSim(0.3);

  // ---- 3. Hit three: knocked out, the caught flow, back at cp1 with full pips.
  D.ui('toastHold', { on: true });
  const d = await hit('hit 3');
  if (!d.ev || d.r.pips !== 0 || !d.ev.data.knockout) return fail('hit 3 did not take the last pip');
  const ko = D.events().slice(d.e0).find((e) => e.type === 'player:knockout');
  if (!ko || ko.data.cause !== 'health') return fail(`no health knock out event: ${JSON.stringify(ko && ko.data)}`);
  const retry = await S.until('the retry event', () => D.events().slice(d.e0).find((e) => e.type === 'retry'), 5);
  const restart = await S.until('the checkpoint restart', () => D.events().slice(d.e0).find((e) => e.type === 'restart'), 10);
  const toast = await S.until('the toast (hud:toast)', () => D.events().slice(d.e0).find((e) => e.type === 'hud:toast'), 5);
  await S.until('the flow to end', () => ui().retry.phase === 'idle' && M().status === 'running', 10);
  const rec = ui().retry.last;
  const toBack = restart.w - d.ev.w;
  note(`knock out ${JSON.stringify(ko.data)}; retry ${JSON.stringify(retry.data)}; toast ${JSON.stringify(toast.data)}; hit to restart ${toBack.toFixed(0)} ms (fade ${rec.fadeClockMs} ms, reload ${rec.loadMs} ms, held ${rec.heldMs} ms)`);
  if (retry.data.reason !== 'knockout') return fail(`retry reason ${retry.data.reason}`);
  if (toast.data.text !== 'Knocked out') return fail(`toast reads ${JSON.stringify(toast.data.text)}`);
  if (D.events().slice(d.e0).some((e) => e.type === 'hud:toast' && e.data.text.startsWith('Knocked out.'))) return fail('the free roam knock out message showed in a mission');
  const h1 = health();
  const m1 = M();
  note(`after: health ${JSON.stringify(h1)}, rat ${flat(pos(), cp).toFixed(3)} m from lane_step, checkpoint ${m1.checkpoint}, timesCaught ${m1.timesCaught}, retries ${m1.retries}, knockedOut ${D.state().player.knockedOut}`);
  if (!(toBack <= 2000)) return fail(`back at the checkpoint ${toBack.toFixed(0)} ms after the hit (limit 2000)`);
  if (flat(pos(), cp) > 0.1 || m1.checkpoint !== 'cp1' || D.state().player.knockedOut) return fail('not back at cp1 after the knock out');
  if (!h1 || h1.pips !== 3 || h1.max !== 3) return fail(`pips not full after the restart: ${JSON.stringify(h1)}`);
  if (m1.timesCaught !== 0) return fail(`a knock out must not count as caught: ${m1.timesCaught}`);
  if (ui().results) return fail('the results page opened');
  await S.until('the toast on screen', () => ui().hud.toast === 'Knocked out', 3);
  // The respawn camera settles behind the rat first (the toast is held up for the still).
  await S.waitSim(1.0);
  await clearShot('health_knockout_toast');
  D.ui('toastHold', { on: false });

  // ---- 4. Onigiri Bite (health_max +1) in the save: the running mission's max is 4 (full stays full); gone, back to 3.
  D.ui('den', { kitchen: { buff: { dish: 'onigiri_bite', grade: 'B' } } });
  await S.until('the Onigiri Bite max', () => health().max === 4, 1);
  const hb = health();
  note(`with Onigiri Bite: ${JSON.stringify(hb)}`);
  D.ui('den', { kitchen: { buff: null } });
  await S.until('the max back to 3', () => health().max === 3, 1);
  if (hb.pips !== 4) return fail(`a full bar did not stay full with the buff: ${JSON.stringify(hb)}`);
  return { ok: true, log, hitToRestartMs: Math.round(toBack) };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.ui('toastHold', { on: false });
  D.region('health', { fight: false });
}
