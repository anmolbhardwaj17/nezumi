// P5-054 catch cam with reduced motion (the scenario emulates prefers-reduced-motion first). Page-side: the body of an
// async function. A staged catch by the CCTV camera (debug.mission('fail', {reason: 'caught', by: 'm11_cctv'}), flow
// check only): no cut and no red tint (the flow record's catchCam.ms is 0, the plain 350 ms hold), the toast still names
// the captor ("The camera saw you").
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const M = () => D.mission('state');
const wall = { paused: true, wallMs: 10000 };
try {
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) return fail('reduced motion is not emulated');
  await S.until('the mission running', () => M().status === 'running' && ui().retry.phase === 'idle', 10, wall);
  const before = JSON.stringify(D.region('catchCam'));
  let tint = false;
  let cut = false;
  const w0 = performance.now();
  D.mission('fail', { reason: 'caught', by: 'm11_cctv' });
  await S.until('the flow to end', () => {
    if (document.querySelector('.catch-tint.on')) tint = true;
    if (D.region('catchCam')?.active) cut = true;
    return ui().retry.phase === 'idle' && M().status === 'running' && ui().retry.last && ui().retry.last.startAt >= w0 - 1;
  }, 10, wall);
  const rec = ui().retry.last;
  const toast = await S.until('the toast', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= w0), 5, wall);
  note(`flow ${JSON.stringify(rec.catchCam)}, hold ${Math.round(rec.fadeStartAt - rec.startAt)} ms, tint seen ${tint}, cut seen ${cut}, catch cam before ${before} after ${JSON.stringify(D.region('catchCam'))}, toast ${JSON.stringify(toast.data.text)}`);
  if (tint || cut) return fail('the catch cam cut or tinted with reduced motion on');
  if (!rec.catchCam || rec.catchCam.ms !== 0 || rec.catchCam.kind !== 'camera') return fail(`flow record ${JSON.stringify(rec.catchCam)}`);
  if (toast.data.text !== 'The camera saw you') return fail(`the toast reads ${JSON.stringify(toast.data.text)}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
