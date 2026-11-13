// P7-227: the WebGL context is lost in play (WEBGL_lose_context) and given back: the game must come back by itself.
// M01 in play; Escape opens the pause menu and the visuals' clock is held, so the frame before the loss and the frame after
// the restore show the same view: their mean difference says whether everything drawn once (the PMREM environment) came
// back. Then the loss: the "Restoring graphics" note is up, the canvas hidden on the page's ink. After the restore: the
// note says "Graphics restored" and goes, the picture is back (luma near the frame before), Escape gives play back and the
// rat walks. Page-side: the body of an async function.
// Negative control: NEZUMI_QUERY=gfxguard=0 stops the loss event before three cancels it, so the browser never restores the
// context (the old behaviour: black for good). The scenario must FAIL on it.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const r4 = (n) => Math.round(n * 1e4) / 1e4;
const gfx = (a) => D.ui('gfx', a || {});
const wallWait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits on a wall clock condition (the context loss and restore are the browser's, not the sim's). */
async function wallUntil(what, fn, ms) {
  const t0 = performance.now();
  while (!fn()) {
    if (performance.now() - t0 > ms) throw new Error(`timed out (${ms} ms wall) waiting for ${what}; gfx ${JSON.stringify(gfx())}`);
    await wallWait(50);
  }
  return Math.round(performance.now() - t0);
}
/** The next drawn frame, 160 px wide: its pixels and mean luma. */
async function grab() {
  const f = await D.region('frameGrab', { rect: [0, 0, 1, 1], w: 160 });
  if (!f || !f.rgb || !f.rgb.length) throw new Error('frameGrab returned no pixels');
  let l = 0;
  for (let i = 0; i < f.rgb.length; i += 3) l += (0.2126 * f.rgb[i] + 0.7152 * f.rgb[i + 1] + 0.0722 * f.rgb[i + 2]) / 255;
  return { rgb: f.rgb, luma: r4(l / (f.rgb.length / 3)) };
}
const meanDiff = (a, b) => {
  let d = 0;
  for (let i = 0; i < a.rgb.length; i++) d += Math.abs(a.rgb[i] - b.rgb[i]);
  return r4(d / a.rgb.length / 255);
};
try {
  await D.startMission('M01');
  await S.until('M01 playable', () => D.mission('state').status === 'running' && D.ui('state').screen === 'play', 30, { wallMs: 90000 });
  await S.waitSim(1);
  const g0 = gfx();
  note(`guard ${g0.guardOff ? 'OFF (negative control)' : 'on'}, phase ${g0.phase}`);
  await window.__shot('gfx_ctx_before');
  // The same view before and after: pause (the sim stops) and hold the visuals' clock.
  await S.key('Escape');
  await wallUntil('the pause menu', () => D.ui('state').screen === 'pause', 5000);
  D.region('visualClock', { at: 12 });
  await D.frames(3);
  const before = await grab();
  note(`before: luma ${before.luma}`);

  gfx({ lose: true });
  const lostMs = await wallUntil('the context to be lost', () => gfx().lost === true, 5000);
  await wallWait(400);
  const g1 = gfx();
  note(`lost after ${lostMs} ms: phase ${g1.phase}, note ${JSON.stringify(g1.note)}, canvas ${document.querySelector('#game-root > canvas').style.visibility || 'visible'}`);
  await window.__shot('gfx_ctx_lost');
  const noteWhileLost = g1.note;

  try {
    gfx({ restore: true });
  } catch (e) {
    note(`restoreContext threw: ${e && e.message}`);
  }
  let backMs;
  try {
    backMs = await wallUntil('the context to come back', () => gfx().lost === false, 5000);
  } catch (e) {
    await window.__shot('gfx_ctx_after');
    return fail(`the WebGL context never came back: the window stays black (${String(e.message).slice(0, 160)})`);
  }
  await wallUntil('the restore rebake', () => gfx().restores >= 1, 5000);
  await D.frames(3);
  const after = await grab();
  const diff = meanDiff(before, after);
  const g2 = gfx();
  note(`restored after ${backMs} ms: rebake ${g2.lastRestoreMs} ms, note ${JSON.stringify(g2.note)}; after: luma ${after.luma}, mean difference to before ${diff}`);
  await window.__shot('gfx_ctx_restored_paused');
  const noteGoneMs = await wallUntil('the note to go', () => gfx().note === null, 4000);
  note(`note gone ${noteGoneMs} ms later`);
  D.region('visualClock', { at: null });

  // Play again: Escape closes the pause menu, the rat walks.
  await S.key('Escape');
  await wallUntil('play', () => D.ui('state').screen === 'play', 5000);
  const p0 = D.state().player.pos.slice();
  D.input('move', [0, 1]);
  await S.waitSim(1);
  D.input('move', [0, 0]);
  const p1 = D.state().player.pos;
  const walked = r4(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]));
  await S.waitSim(0.3);
  const play = await grab();
  note(`in play: the rat walked ${walked} m, luma ${play.luma}`);
  await window.__shot('gfx_ctx_after');

  const problems = [];
  if (noteWhileLost !== 'Restoring graphics') problems.push(`no "Restoring graphics" note while lost (${JSON.stringify(noteWhileLost)})`);
  if (!(after.luma > 0.05 && after.luma >= before.luma * 0.8)) problems.push(`the picture did not come back: luma ${after.luma} vs ${before.luma} before`);
  if (diff > 0.002) problems.push(`the restored frame differs from the one before by ${diff} (limit 0.002): something drawn once did not come back`);
  if (!(play.luma > 0.05)) problems.push(`black in play after the restore: luma ${play.luma}`);
  if (walked < 0.05) problems.push(`the rat did not walk after the restore (${walked} m)`);
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
