// P5-054 catch cam, a cat (M05 from cp_line: the rat on AC4's top, the alley cat asleep on the crates beside it). Page-side:
// the body of an async function. Staging for the flow check only (never the autopilot): the catch is staged with
// debug.mission('fail', {reason: 'caught', by: <cat id>, how: 'pounce'}) (the captor a real pounce names; m05_cat_wakes
// plays the real pounce and times the flow). The flow is held at the end of its hold (ui('retryHold', 'hold')) for the still:
// the camera cut to the cat's head and the rat, the red tint (shot catch_cam_cat). Then the flow runs on: the cat and the
// rat stayed in frame on every aimed frame of the hold and the fade (region('catchCam').worstNdc <= 0.85), the camera went
// back to the follow rig before the reload, and the toast reads "The cat pounced".
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const M = () => D.mission('state');
const wall = { paused: true, wallMs: 10000 };
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M05' || m0.checkpoint !== 'cp_line') return fail(`not M05 at cp_line: ${m0.id} ${m0.checkpoint}`);
  const cat = await S.until('the alley cat', () => (D.region('catState') || [])[0], 5);
  await S.waitSim(0.5);
  D.ui('retryHold', { phase: 'hold' });
  const w0 = performance.now();
  D.mission('fail', { reason: 'caught', by: cat.id, how: 'pounce' });
  await S.until('the catch cam held', () => ui().retry.phase === 'hold' && ui().retry.holdAt === 'hold', 4, wall);
  const cc = D.region('catchCam');
  note(`catch cam on ${cat.id}: ${JSON.stringify(cc)}`);
  if (!cc || cc.ok !== true || cc.active !== true || cc.by !== cat.id || cc.kind !== 'cat') return fail(`no catch cam on the cat: ${JSON.stringify(cc)}`);
  if (!document.querySelector('.catch-tint.on')) return fail('no red tint over the catch cam');
  await S.uiIdle('the catch cam to settle');
  await S.shot('catch_cam_cat');
  D.ui('retryHold', { phase: null });
  await S.until('the flow to end', () => ui().retry.phase === 'idle' && M().status === 'running', 10, wall);
  const end = D.region('catchCam');
  const rec = ui().retry.last;
  note(`after: ${JSON.stringify(end)}; flow ${JSON.stringify(rec.catchCam)}; tint ${document.querySelector('.catch-tint.on') ? 'on' : 'off'}`);
  if (end.active !== false || end.lost !== 0 || !(end.aims >= 3)) return fail(`the catch cam did not hold its aim and let go: ${JSON.stringify(end)}`);
  if (!(end.worstNdc.rat <= 0.85 && end.worstNdc.captor <= 0.85)) return fail(`the cat or the rat left the frame: ${JSON.stringify(end.worstNdc)}`);
  if (document.querySelector('.catch-tint.on')) return fail('the red tint stayed on after the flow');
  if (!rec.catchCam || rec.catchCam.ms < 500 || rec.catchCam.ms > 800) return fail(`catch cam hold ${JSON.stringify(rec.catchCam)}`);
  const toast = await S.until('the toast', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= w0), 5, wall);
  note(`toast ${JSON.stringify(toast.data.text)}`);
  if (toast.data.text !== 'The cat pounced') return fail(`the toast reads ${JSON.stringify(toast.data.text)}`);
  return { ok: true, log, catchCam: end };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.ui('retryHold', { phase: null });
}
