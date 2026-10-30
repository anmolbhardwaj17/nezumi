// Caught flow reasons (P2-113). Page-side: the body of an async function. The debug mission CAPSULE (stealth lab, started at
// cp_crate) fails with reason `capsule_seen` when the cook spots the rat; a knock out restarts a mission too. Both must run
// the same caught flow as a catch: the fade to black, the checkpoint reload, no results page (debug.ui state checked every
// render frame), and a toast with their own text. Staging: the cook's sighting is staged with region('aiAlert') and the kill
// volume with region('killVolume') (flow checks, never the autopilot); the rat walks into the volume with debug.input.
// P2-139: the fade is judged on the overlay's own animation clock (`retry.last.fadeClockMs`, the CSS transition that reached
// black before the reload), never on rAF samples or the fade phase's wall ms, which a loaded page stretches (logged only).
const D = window.__nezumi.debug;
const S = window.__sim;
// P2B-116: a still after a staged catch must never land in the caught flow's wall clock fade to black (P2B-115): every
// such still goes through clearShot, which waits for #fade-overlay to be clear (wall capped, so a held sim is fine).
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const clearShot = async (name, take = S.shot) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return take(name);
};
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const M = () => D.mission('state');
const pos = () => D.state().player.pos;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (n) => Math.round(n * 100) / 100;

const frames = [];
let sampling = true;
const sample = () => {
  if (!sampling) return;
  const u = ui();
  frames.push({ w: performance.now(), screen: u.screen, results: u.results !== null, fade: u.fade, phase: u.retry.phase, status: M().status, toast: u.hud.toast });
  requestAnimationFrame(sample);
};

/** Waits for one fail to run the whole flow; returns what the report needs. */
async function flowFor(label, e0, toastText) {
  const ev = await S.until(`the ${label} retry event`, () => D.events().slice(e0).find((e) => e.type === 'retry'), 10);
  const f0 = frames.length;
  await S.until(`the ${label} restart`, () => D.events().slice(e0).find((e) => e.type === 'restart'), 10);
  await S.until(`the ${label} flow to end`, () => ui().retry.phase === 'idle' && M().status === 'running', 10);
  const seen = frames.slice(Math.max(0, f0 - 120));
  const toasts = [...new Set(seen.map((f) => f.toast).filter(Boolean))];
  const maxFade = Math.max(...seen.map((f) => f.fade));
  const rec = ui().retry.last;
  // P2B-107: the toast is wall clock (1.5 s); a long frame on a loaded page can hide it from the frame samples. The HUD's
  // own `hud:toast` event after this fail (by wall time, so a shifted event log is fine) is what the check reads.
  const toastEv = await S.until(`the ${label} toast (hud:toast)`, () => D.events().find((e) => e.type === 'hud:toast' && e.w >= ev.w), 5);
  const out = { reason: ev.data.reason, text: ev.data.text, toast: toastEv.data.text, toasts, maxFade, fadeClockMs: rec.fadeClockMs, fadeState: rec.fadeState, fadePhaseWallMs: rec.fadeMs, loadMs: rec.loadMs, toControlMs: rec.toControlMs, resultsFrames: frames.filter((f) => f.results || f.screen === 'results').length };
  note(`${label}: ${JSON.stringify(out)}`);
  if (out.resultsFrames) throw new Error(`${label}: the results page opened`);
  if (rec.fadeState !== 'finished' || typeof rec.fadeEndClock !== 'number') throw new Error(`${label}: the overlay did not reach black on its own clock (${rec.fadeState})`);
  if (!(rec.fadeEndClock <= rec.loadStartAt + 1)) throw new Error(`${label}: the reload started at ${rec.loadStartAt} before the overlay was black at ${rec.fadeEndClock}`);
  if (!(rec.fadeClockMs >= 300 && rec.fadeClockMs <= 600)) throw new Error(`${label}: the fade took ${rec.fadeClockMs} ms on the overlay's clock, not 300 to 600`);
  if (ev.data.text !== toastText || toastEv.data.text !== toastText) throw new Error(`${label}: toast ${JSON.stringify(toasts)}, event text ${ev.data.text}, want ${toastText}`);
  return out;
}

try {
  const m0 = M();
  if (m0.id !== 'CAPSULE' || m0.checkpoint !== 'cp_crate') return fail(`not CAPSULE at cp_crate: ${m0.id} ${m0.checkpoint}`);
  const cp = D.region('anchorPos', { name: 'squeak_spot' });
  requestAnimationFrame(sample);

  // ---- 1. Seen with the capsule.
  let e0 = D.events().length;
  if (!D.region('aiAlert', { id: 'cook' })) return fail('no cook to stage the sighting');
  const capsule = await flowFor('capsule seen', e0, 'The cook saw you with the capsule');
  if (capsule.reason !== 'capsule_seen') return fail(`capsule reason ${capsule.reason}`);
  await S.waitSim(0.2);
  const m1 = M();
  note(`after the capsule fail: rat ${flat(pos(), cp).toFixed(3)} m from squeak_spot, checkpoint ${m1.checkpoint}, objective ${m1.objective?.id}, timesCaught ${m1.timesCaught}, retries ${m1.retries}, toast ${JSON.stringify(ui().hud.toast)}`);
  if (flat(pos(), cp) > 0.1 || m1.checkpoint !== 'cp_crate' || m1.objective?.id !== 'reach_corner') return fail('the capsule fail did not restart at cp_crate with progress kept');
  if (m1.timesCaught !== 1) return fail(`a capsule sighting must count as a catch: timesCaught ${m1.timesCaught}`);
  if (capsule.toast !== 'The cook saw you with the capsule') return fail(`toast after the reload reads ${JSON.stringify(capsule.toast)}`);
  await clearShot('caught_flow_capsule');
  await S.until('the toast to go', () => !ui().hud.toast, 4);

  // ---- 2. Knocked out: walk into a kill volume just ahead.
  const yaw = D.region('cameraYaw');
  const p = pos();
  const c = [p[0] + Math.sin(yaw) * 0.35, p[2] + Math.cos(yaw) * 0.35];
  D.region('killVolume', { min: [c[0] - 0.15, p[1] - 0.5, c[1] - 0.15], max: [c[0] + 0.15, p[1] + 0.5, c[1] + 0.15] });
  e0 = D.events().length;
  D.input('move', [0, 1]);
  const ko = await S.until('the knock out', () => D.events().slice(e0).find((e) => e.type === 'player:knockout'), 5);
  D.input('move', [0, 0]);
  note(`knocked out at ${JSON.stringify(ko.data.pos.map(r2))} (${ko.data.cause})`);
  const knock = await flowFor('knock out', e0, 'Knocked out');
  if (knock.reason !== 'knockout') return fail(`knock out reason ${knock.reason}`);
  await S.waitSim(0.2);
  const m2 = M();
  note(`after the knock out: rat ${flat(pos(), cp).toFixed(3)} m from squeak_spot, checkpoint ${m2.checkpoint}, timesCaught ${m2.timesCaught}, retries ${m2.retries}, knockedOut ${D.state().player.knockedOut}, toast ${JSON.stringify(ui().hud.toast)}`);
  if (flat(pos(), cp) > 0.1 || m2.checkpoint !== 'cp_crate' || D.state().player.knockedOut) return fail('the knock out did not restart at cp_crate');
  if (m2.timesCaught !== 1 || m2.retries !== 2) return fail(`a knock out is a retry, not a catch: timesCaught ${m2.timesCaught}, retries ${m2.retries}`);
  // The free roam knock out message never shows in a mission: the flow names it.
  if (frames.some((f) => f.toast && f.toast.startsWith('Knocked out.')) || D.events().some((e) => e.type === 'hud:toast' && e.data.text.startsWith('Knocked out.'))) return fail('the free roam knock out message showed in a mission');
  await clearShot('caught_flow_knockout');
  sampling = false;
  return { ok: true, log, reasons: { capsule, knockout: knock } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  sampling = false;
  D.input('move', [0, 0]);
}
