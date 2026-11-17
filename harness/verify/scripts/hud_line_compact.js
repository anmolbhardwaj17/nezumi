// P7-338: the line strip (swing) and the Thread-Line card on a phone or a tablet. Page-side script for hud_line_phone and
// hud_line_tablet. M18 from cp_roof, the rat placed on the spring's throw spot facing the hook, the gadget thrown, the stick
// pumping out: the line strip must be the compact HUD's size (the fight strip's box scaled by --hud-k, 4 rows, type 12 px or
// more once scaled), inside the window, off the rat, under 12% of a phone window. Shots p7_338_line_<w>x<h>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason, summary = {}) => ({ ok: false, reason, log, summary });
const player = () => D.state().player;
const W = window.innerWidth;
const H = window.innerHeight;
const SPOT = [32.15, 4.9, -2.5];
const summary = { w: W, h: H };
try {
  // A real tap first: the touch overlay and the touch layout of the strip (top right, clear of the context button) are on.
  if (window.__realInput) {
    await window.__realInput('touchStart', 9, W * 0.5, H * 0.3);
    await S.waitSim(0.1);
    await window.__realInput('touchEnd', 9);
    await S.waitSim(0.3);
  }
  // The real go moment, as m18_hook_guide: he stands at the west lamp with his head up (else he sees the rat on the walkway).
  const worker = () => (D.region('aiState', { id: 'roof_worker' }) || [])[0] || null;
  await S.until('the worker looking up at his west lamp', () => {
    const w = worker();
    return !!w && w.work?.kind === 'lamp' && Math.abs(w.pos[0] - 28) < 0.4 && w.work.t >= 1.5 && w.work.t < 3.0 && (w.state === 'idle' || w.state === 'patrol');
  }, 120);
  D.region('cameraPlace', { feet: SPOT, yaw: 0, pitch: -0.05 });
  await S.waitSim(0.8);
  D.input('gadget', true);
  await S.until('on the line', () => player().mode === 'swing', 3);
  D.input('gadget', false);
  await S.waitSim(0.4);
  const yaw = D.region('cameraYaw');
  const t0 = S.clock().t;
  while (S.clock().t - t0 < 1.2) {
    D.input('move', [0, Math.cos(yaw) >= 0 ? 1 : -1]);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.6);
  const strip = document.querySelector('.hud-line:not([hidden])');
  if (!strip) return fail('no line strip on the line');
  const r = strip.getBoundingClientRect();
  const k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud-k')) || 1;
  const rows = [...strip.querySelectorAll('.hud-fight-key')].map((e) => ({ text: e.textContent, px: parseFloat(getComputedStyle(e).fontSize) * k }));
  summary.box = [r.left, r.top, r.right, r.bottom].map(Math.round);
  summary.k = k;
  summary.share = +((r.width * r.height) / (W * H)).toFixed(4);
  summary.rows = rows;
  summary.line = D.ui('state').hud.line;
  log.push(`strip ${JSON.stringify(summary.box)} k ${k} share ${summary.share} ${rows.length} rows`);
  if (r.left < 0 || r.top < 0 || r.right > W || r.bottom > H) return fail(`the strip leaves the window: ${summary.box}`, summary);
  if (summary.line?.away) return fail('the strip faded away (it sat on the rat in every spot)', summary);
  if (rows.length !== 4) return fail(`expected 4 rows, got ${rows.length}`, summary);
  if (rows.some((x) => x.px < 12)) return fail(`a row under 12 px: ${JSON.stringify(rows)}`, summary);
  if (W <= 640 || H <= 500) {
    if (r.height > H * 0.4) return fail(`the strip is ${Math.round(r.height)} px tall on a ${H} px phone`, summary);
    if (summary.share > 0.12) return fail(`the strip covers ${(summary.share * 100).toFixed(1)}% of the phone window`, summary);
  }
  summary.touch = D.ui('state').touch?.active ?? null;
  // The context button (Line) and the other touch buttons must stay clear of the strip.
  const btns = [...document.querySelectorAll('.touch-controls button, .touch-controls [class*="touch-btn"], .touch-cluster > *, .touch-pause')].filter((e) => e.offsetParent !== null).map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0);
  const hit = btns.find((b) => b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top);
  summary.buttons = btns.length;
  if (hit) return fail(`the strip covers a touch button at ${[hit.left, hit.top, hit.right, hit.bottom].map(Math.round)} (strip ${summary.box})`, summary);
  const o = D.ui('hudOverlap');
  if ((o.overlap || []).length) return fail(`a HUD box covers the rat: ${JSON.stringify(o.overlap)}`, summary);
  await window.__shot(`p7_338_line_${W}x${H}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e?.message ?? e), summary);
}
