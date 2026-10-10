// P2-112: the M01 to M02 change (results Next) never shows more than 0.2 s of plain black screen. Page-side script.
// Debug only to reach the M01 results (reset the save, start M01, force its objectives, skip the finale); from the results
// screen on, input only (Enter on Next like a player). The screen is recorded (screencast.mjs) from the Enter press until M02
// has control and the loading screen is gone; the longest plain black stretch is measured on the real composited frames and a
// contact sheet of the change is written (loading_m01_m02_seq.png).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const OBJECTIVES = ['m01_move', 'm01_climb', 'm01_squeeze', 'm01_pipe', 'm01_pups'];
const LIMIT_MS = 200;
const uiIdle = S.uiIdle || (async () => {
  const busy = () => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity));
  await S.until('the UI animations to finish', () => busy().length === 0, 1, { paused: true, wallMs: 8000 });
  await S.frames(1);
});
let recording = false;
const fail = async (reason) => {
  if (recording) await window.__recStop('loading_m01_m02').catch(() => null);
  return { ok: false, reason, log };
};
try {
  D.mission('resetSave');
  await D.startMission('M01');
  await S.until('M01 running', () => ms().status === 'running', 20);
  await S.waitSim(0.5);
  for (const id of OBJECTIVES) {
    D.mission('complete', { id });
    await S.frames(2);
  }
  await S.until('the finale', () => ms().objective && ms().objective.id === 'm01_end', 10);
  for (let i = 0; i < 60 && ms().status !== 'complete'; i++) {
    D.mission('skipDialogue');
    await S.frames(3);
  }
  if (ms().status !== 'complete') return await fail(`mission status ${ms().status}`);
  await S.until('the results screen', () => ui().screen === 'results', 6, { paused: true });
  await uiIdle();
  const r = ui().results;
  if (!r || r.focus !== 'next') return await fail(`Next is not focused: ${r && r.focus}`);
  await window.__recStart();
  recording = true;
  const w0 = performance.now();
  await S.key('Enter');
  let sawLoading = null;
  await S.until('M02 to have control with the loading screen gone', () => {
    const l = ui().loading;
    if (l && l.visible && !sawLoading) sawLoading = { tip: l.tip, title: l.title };
    return ms().status === 'running' && ms().id === 'M02' && ui().screen === 'play' && !(l && l.visible);
  }, 30, { paused: true, wallMs: 60000 });
  const controlMs = Math.round(performance.now() - w0);
  await S.frames(30); // the fade in finishes on screen
  const rec = await window.__recStop('loading_m01_m02');
  recording = false;
  const load = ui().loadingLast;
  note(`Enter to control ${controlMs} ms; recording ${rec.ms} ms, ${rec.frames} frames, ${rec.blackFrames} black, longest plain black ${rec.longestBlackMs} ms (limit ${LIMIT_MS})`);
  note(`loading screen: ${sawLoading ? `shown, "${sawLoading.title}", tip "${sawLoading.tip}"` : 'not shown'}; last load ${JSON.stringify(load)}`);
  note(`timeline ${rec.timeline.map((f) => `${f.ms}${f.black ? 'B' : ''}`).join(' ')}`);
  if (rec.longestBlackMs > LIMIT_MS) return { ok: false, reason: `plain black for ${rec.longestBlackMs} ms (limit ${LIMIT_MS})`, log };
  if (!sawLoading) return { ok: false, reason: 'no loading screen during the M01 to M02 change', log };
  if (load && load.addedMs > 600) return { ok: false, reason: `the loading screen added ${load.addedMs} ms (limit 600)`, log };

  // M02 then climbs the pipe into the ramen kitchen: the walk between regions (the same travel the link trigger runs).
  await S.waitSim(0.5);
  await window.__recStart();
  recording = true;
  const w1 = performance.now();
  let sawTravel = null;
  const travel = D.region('travel', { via: 'kitchen_pipe' });
  await S.until('the kitchen with the loading screen gone', () => {
    const l = ui().loading;
    if (l && l.visible && !sawTravel) sawTravel = { tip: l.tip, title: l.title };
    return D.state().region === 'ramen_kitchen' && !(l && l.visible);
  }, 30, { paused: true, wallMs: 60000 });
  await travel;
  const travelMs = Math.round(performance.now() - w1);
  await S.frames(30);
  const rec2 = await window.__recStop('loading_m02_pipe');
  recording = false;
  const load2 = ui().loadingLast;
  note(`pipe to kitchen ${travelMs} ms; recording ${rec2.ms} ms, ${rec2.frames} frames, ${rec2.blackFrames} black, longest plain black ${rec2.longestBlackMs} ms`);
  note(`travel cover: ${sawTravel ? `loading screen "${sawTravel.title}", tip "${sawTravel.tip}"` : 'plain fade'}; last load ${JSON.stringify(load2)}`);
  note(`timeline ${rec2.timeline.map((f) => `${f.ms}${f.black ? 'B' : ''}`).join(' ')}`);
  if (rec2.longestBlackMs > LIMIT_MS) return { ok: false, reason: `pipe to kitchen: plain black for ${rec2.longestBlackMs} ms (limit ${LIMIT_MS})`, log };
  if (load2 && load2.addedMs > 600) return { ok: false, reason: `the travel screen added ${load2.addedMs} ms (limit 600)`, log };
  const worst = Math.max(rec.longestBlackMs, rec2.longestBlackMs);
  note(`longest plain black over the M01 to M02 change: ${worst} ms`);
  return { ok: true, log, summary: { longestBlackMs: worst, nextToControlMs: controlMs, pipeMs: travelMs } };
} catch (e) {
  return await fail(String(e && e.message ? e.message : e));
}
