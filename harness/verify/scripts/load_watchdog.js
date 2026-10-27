// P4-070: a load stage that never ends shows the stuck panel with Retry, never a dead screen. Page-side: the body of an
// async function. Debug only to get there (a fresh save, M01 run to its results with its objectives forced done, the next
// load told to stop at its `region` stage as a hung import would: `ui('loadStall')`). From the results on, input only:
// Enter on Next starts M02's load, which hangs. After 20 s of the stage the panel says what is loading and where it stopped,
// with Retry focused; M01 is already in the save. The script then presses Enter (Retry) as it returns; the page reloads
// and load_watchdog_after.js checks that it picked up M02 from the save.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const rejections = [];
window.addEventListener('unhandledrejection', (e) => rejections.push(String(e.reason && e.reason.message ? e.reason.message : e.reason)));
try {
  D.mission('resetSave');
  D.ui('den', { save: { eventsSeen: ['ch1_intro'], cardsSeen: ['ch1_start'] } });
  await D.startMission('M01');
  await S.until('M01 running', () => ms().status === 'running', 30, { wallMs: 90000 });
  await S.waitSim(0.3);
  for (let i = 0; i < 300 && ms().status !== 'complete'; i++) {
    const o = ms().objective;
    if (o) D.mission('complete', { id: o.id });
    D.mission('skipDialogue');
    if (ui().cutscene && ui().cutscene.playing) D.ui('cutscene', { skip: true });
    await S.frames(2);
  }
  await S.until('the results screen', () => ui().screen === 'results', 8, { paused: true, wallMs: 30000 });
  await S.uiIdle('the results to draw in');
  if (ui().results.focus !== 'next') return fail(`results focus ${ui().results.focus}`);
  const saved = D.mission('save');
  note(`save at the results: M01 ${JSON.stringify(saved.missions.M01)}, cheese ${saved.cheese}`);
  D.ui('loadStall', { stage: 'region' });
  const t0 = performance.now();
  await S.key('Enter');
  await S.until('the M02 load to hang at its region stage', () => {
    const w = D.ui('loadTrouble').watch;
    return ui().loading.visible && w && w.stage === 'region';
  }, 1, { paused: true, wallMs: 30000 });
  note(`the load stopped at stage region ${Math.round(performance.now() - t0)} ms after Enter; screen ${ui().screen}`);
  // 20 s of the stage, then the panel (wall clock: the watchdog counts visible time).
  await S.until('the stuck panel', () => D.ui('loadTrouble').panel, 1, { paused: true, wallMs: 40000 });
  const shownAfter = Math.round(performance.now() - t0);
  const t = D.ui('loadTrouble');
  const p = t.panel;
  note(`panel after ${shownAfter} ms: "${p.head}" / "${p.what}"; retry focused ${p.retryFocused}; troubles ${JSON.stringify(t.troubles)}`);
  if (shownAfter < 19500) return fail(`the panel came after ${shownAfter} ms, before the 20 s limit`);
  if (p.kind !== 'stall' || !/Kitchen After Close/.test(p.what) || !/loading the place/.test(p.what)) return fail(`the panel does not say what is loading and where: ${p.what}`);
  if (!p.retryFocused || !p.retryEnabled) return fail('Retry is not focused and ready');
  if (ui().screen !== 'loading') return fail(`screen ${ui().screen} under the panel`);
  if (D.mission('save').missions.M01?.completed !== true) return fail('M01 is not in the save under the stuck panel');
  await window.__shot('load_watchdog_panel');
  if (rejections.length) return fail(`unhandled rejections: ${JSON.stringify(rejections)}`);
  // The report keeps the last script's log: this one rides to load_watchdog_after.js in sessionStorage.
  sessionStorage.setItem('p4070.lw.log', JSON.stringify(log));
  // Retry with Enter (the confirm key), after this script has returned (the page reloads).
  setTimeout(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  }, 300);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
