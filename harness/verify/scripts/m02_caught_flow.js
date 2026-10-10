// M02 caught flow (P2-113, GAME.md "Being caught"). Page-side: the body of an async function. Rules (VERIFY.md autopilot):
// the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events, region('aiState'), the HUD
// facts and the debug.ui state. No respawn, no teleports, no AI edits. The scenario starts M02 at checkpoint 3 (cp_hid: the rat on the floor drain, only the rind left).
//   A  timeScale 1: the rat walks into the cook's cone, sprints at him once he notices, stops short; he goes alert, runs up
//      and the stomp (or grab) lands.
//   B  the caught flow, sampled on EVERY render frame by a requestAnimationFrame probe (debug.ui('state'): screen, menu
//      stacks, the fade overlay's computed opacity, the flow phase; the mission status; the rat): no results page at any
//      point; the fade lasts 0.3 to 0.6 s; back at cp_hid (floor_drain) with progress kept.
//      The number: wall ms from the catch (the `ai:caught` event's performance.now() mark, debug events `w`) to the first
//      render frame in which the rat MOVES at the checkpoint under a move input held from the catch on (the input is muted
//      during the flow, so the first moving frame is the first frame that accepted it). Must be 2000 ms or less. The flow's
//      own mark (`retry.last.controlFrameAt`, the first frame after the unmute) is logged beside it.
//   C  the toast reads 'Caught', away from the rat and the objective panel (shot caught_flow_toast).
//   D  the real bot finishes the mission from the checkpoint (`resumeAt`); the results show Times caught 1 and the catch
//      counts as a detection for the grade (shot M02_end_caught).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const missionState = () => D.mission('state');
const ui = () => D.ui('state');
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const cookCtx = () => {
  const g = guard();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, cook ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos)}` : 'none'}, mission ${missionState().status}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx: cookCtx, ...o });
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r1 = (n) => (typeof n === 'number' ? Math.round(n * 10) / 10 : n);

// The per frame probe (B): one sample per render frame from the start of A to the end of C.
const frames = [];
let sampling = true;
const sample = () => {
  if (!sampling) return;
  try {
    const u = ui();
    const m = missionState();
    const st = D.state();
    frames.push({ w: performance.now(), screen: u.screen, results: u.results !== null, pause: u.pause !== null, loading: u.loading?.visible === true, fade: u.fade, phase: u.retry.phase, status: m.status, region: st.region, pos: st.player ? st.player.pos.slice() : null, toast: u.hud.toast });
  } catch (e) {
    frames.push({ w: performance.now(), error: String(e) });
  }
  requestAnimationFrame(sample);
};

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  D.timeScale(1);
  const m0 = missionState();
  if (m0.id !== 'M02' || m0.status !== 'running' || m0.checkpoint !== 'cp_hid') return fail(`not running M02 at cp_hid: ${m0.id} ${m0.status} ${m0.checkpoint}`);
  const cpSpot = D.region('anchorPos', { name: 'floor_drain' });
  const objective0 = m0.objective?.id;
  const done0 = JSON.stringify(m0.done);
  note(`start: checkpoint ${m0.checkpoint}, objective ${objective0}, done ${done0}, rat ${JSON.stringify(pos().map(r1))}`);
  await until('the cook', () => guard(), 10);
  requestAnimationFrame(sample);

  // ---- A. Into the cook's cone at timeScale 1.
  const e0 = D.events().length;
  let sprint = false;
  const tA = S.clock().t;
  while (S.clock().t - tA < 90) {
    const g = guard();
    if (g.state === 'alert' || missionState().status !== 'running') break;
    if (g.state === 'suspicious' || g.state === 'investigate' || g.sees) sprint = true;
    // Sprint at him once he notices, then walk on to 0.5 m: inside 0.6 m a rat in the open is known even in the dark. A stomp
    // or a grab both end in the catch this scenario times.
    const gap = Math.hypot(g.pos[0] - pos()[0], g.pos[2] - pos()[2]);
    D.input('sprint', sprint && gap > 0.9);
    if (gap > 0.5) move(g.pos[0] - pos()[0], g.pos[2] - pos()[2]);
    else move(0, 0);
    await S.frames(1);
  }
  D.input('sprint', false);
  D.input('move', [0, 0]);
  if (guard().state !== 'alert' && missionState().status === 'running') return fail(`the cook never went alert (${cookCtx()})`);
  note(`alert: ${cookCtx()}`);
  // Stand still until the catch; then hold a move input from the catch on (muted by the flow until control is back).
  const caughtEv = await until('the catch', () => D.events().slice(e0).find((e) => e.type === 'ai:caught'), 60);
  D.input('move', [0, 1]);
  note(`caught: ${JSON.stringify(caughtEv.data)} at wall ${caughtEv.w}`);
  if (typeof caughtEv.w !== 'number') return fail('the caught event has no wall mark');

  // ---- B. The flow: back at the checkpoint, the first moving frame.
  await until('the restart', () => D.events().slice(e0).find((e) => e.type === 'restart'), 20);
  let moved = null;
  let firstFresh = null;
  await until('the rat to move at the checkpoint', () => {
    // The flow's frames (the mission not running), then the reloaded run: the reload puts the rat on floor_drain, so the first
    // frame of the new run that is more than 3 mm from it (flat) is the first frame that took the held move input.
    const out = frames.findIndex((f) => f.w > caughtEv.w && f.status !== 'running');
    if (out < 0) return false;
    const fresh = frames.slice(out).filter((f) => f.status === 'running' && f.region === 'ramen_kitchen' && f.pos);
    firstFresh = fresh[0] ?? null;
    moved = fresh.find((f) => flat(f.pos, cpSpot) > 0.003) ?? null;
    return moved;
  }, 10);
  note(`first frame of the reloaded run: ${firstFresh ? `${flat(firstFresh.pos, cpSpot).toFixed(4)} m from floor_drain at +${(firstFresh.w - caughtEv.w).toFixed(1)} ms` : 'none'}; first moving frame ${flat(moved.pos, cpSpot).toFixed(4)} m at +${(moved.w - caughtEv.w).toFixed(1)} ms`);
  D.input('move', [0, 0]);
  const flowRec = ui().retry.last;
  const toMove = moved.w - caughtEv.w;
  note(`catch to the first moving frame at the checkpoint: ${toMove.toFixed(1)} ms of wall clock (timeScale ${S.clock().scale}); flow: hold to fade ${r1(flowRec.fadeStartAt - flowRec.startAt)} ms, fade ${r1(flowRec.fadeMs)} ms, reload ${r1(flowRec.loadMs)} ms, unmute at ${r1(flowRec.unmutedAt - caughtEv.w)} ms, first control frame at ${r1(flowRec.controlFrameAt - caughtEv.w)} ms, held ${flowRec.heldMs}`);
  const flowFrames = frames.filter((f) => f.w >= caughtEv.w);
  // The fade to black, from the overlay's computed opacity per frame: first frame above 0.001 to the first at 0.98 or more.
  const fIn = flowFrames.findIndex((f) => f.fade > 0.001);
  const fFull = flowFrames.findIndex((f, i) => i >= fIn && f.fade >= 0.98);
  if (fIn < 0 || fFull < 0) return fail(`no fade to black seen in ${flowFrames.length} frames`);
  const fadeMeasured = flowFrames[fFull].w - flowFrames[fIn].w;
  note(`fade to black (overlay opacity per frame): ${fadeMeasured.toFixed(1)} ms (flow record ${r1(flowRec.fadeMs)} ms); ${flowFrames.length} frames sampled since the catch, ${frames.length} in all`);
  const sinceStart = frames.filter((f) => !f.error);
  const resultsFrames = sinceStart.filter((f) => f.results || f.screen === 'results');
  const loadingFrames = flowFrames.filter((f) => f.loading || f.screen === 'loading');
  const errors = frames.filter((f) => f.error);
  if (errors.length) return fail(`probe errors: ${errors[0].error}`);
  if (resultsFrames.length) return fail(`the results page opened on ${resultsFrames.length} frames`);
  if (loadingFrames.length) return fail(`the loading screen showed on ${loadingFrames.length} frames of a checkpoint reload`);
  if (!(fadeMeasured >= 300 && fadeMeasured <= 600)) return fail(`the fade took ${fadeMeasured.toFixed(0)} ms, not 300 to 600`);
  if (!(flowRec.fadeMs >= 300 && flowRec.fadeMs <= 600)) return fail(`the flow's fade took ${flowRec.fadeMs} ms`);
  if (flowRec.heldMs !== 0) return fail(`the timed flow was held for a shot (${flowRec.heldMs} ms)`);
  if (!(toMove <= 2000)) return fail(`control came back ${toMove.toFixed(0)} ms after the catch (limit 2000)`);
  const m1 = missionState();
  const p1 = pos();
  note(`after: rat ${JSON.stringify(p1.map(r1))} (${flat(p1, cpSpot).toFixed(3)} m from floor_drain), checkpoint ${m1.checkpoint}, objective ${m1.objective?.id}, done ${JSON.stringify(m1.done)}, timesCaught ${m1.timesCaught}, detections ${m1.detections}, last fail ${JSON.stringify(m1.lastFail)}`);
  if (flat(p1, cpSpot) > 0.12) return fail(`the rat is not at the checkpoint: ${flat(p1, cpSpot).toFixed(2)} m from floor_drain`);
  if (m1.checkpoint !== 'cp_hid' || m1.objective?.id !== objective0 || JSON.stringify(m1.done) !== done0) return fail(`progress not kept: ${m1.checkpoint} ${m1.objective?.id} ${JSON.stringify(m1.done)}`);
  if (m1.timesCaught !== 1 || m1.lastFail?.text !== 'Caught') return fail(`flow facts: ${JSON.stringify({ timesCaught: m1.timesCaught, lastFail: m1.lastFail })}`);

  // ---- C. The toast: 'Caught', clear of the rat and the objective panel.
  const toastSeen = flowFrames.find((f) => f.toast);
  await S.waitSim(0.25);
  const st = ui();
  const hudItems = D.ui('hudOverlap');
  const toastRect = hudItems.items.find((i) => i.name === 'toast')?.rect;
  const trackerRect = hudItems.items.find((i) => i.name === 'tracker')?.rect;
  const hit = (a, b) => a && b && a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  note(`toast ${JSON.stringify(st.hud.toast)} rect ${JSON.stringify(toastRect)}, tracker ${JSON.stringify(trackerRect)}, rat ${JSON.stringify(hudItems.rat)}, overlap ${JSON.stringify(hudItems.overlap)}`);
  if (st.hud.toast !== 'Caught') return fail(`the toast reads ${JSON.stringify(st.hud.toast)}`);
  if (!toastSeen) return fail('the toast never showed in the probe');
  if (hit(toastRect, trackerRect)) return fail('the toast overlaps the objective panel');
  if (hit(toastRect, hudItems.rat)) return fail('the toast overlaps the rat');
  await S.shot('caught_flow_toast');
  sampling = false;

  // ---- D. The bot finishes the run from the checkpoint; the results count the catch.
  await until('the toast to go', () => !ui().hud.toast, 4);
  const res = await D.autopilot('M02', { timeScale: 2, timeoutMs: 400000, resumeAt: 'the last scrap objective' });
  note(`bot from the checkpoint: ${JSON.stringify({ ok: res.ok, reason: res.reason, detections: res.detections })}`);
  if (!res.ok) return fail(`the bot did not finish from the checkpoint: ${res.reason}`);
  await until('the results screen', () => ui().screen === 'results', 10, { paused: true });
  const r = missionState().results;
  const row = [...document.querySelectorAll('.results-row')].map((e) => e.textContent.trim());
  note(`results: grade ${r.grade}, detections ${r.detections}, timesCaught ${r.timesCaught}, optional ${JSON.stringify(r.optional)}, rows ${JSON.stringify(row)}`);
  if (r.outcome !== 'complete') return fail(`results outcome ${r.outcome}`);
  if (r.timesCaught !== 1) return fail(`Times caught is ${r.timesCaught}`);
  if (!row.some((t) => /^Times caught\s*1$/.test(t))) return fail(`no 'Times caught 1' row: ${JSON.stringify(row)}`);
  if (r.detections < 1 || r.grade === 'S' || r.grade === 'A') return fail(`the catch is not a detection for the grade: ${r.detections} detections, grade ${r.grade}`);
  await S.uiIdle('the results to draw in');
  await window.__shot?.('M02_end_caught');
  return {
    ok: true,
    log,
    caughtFlow: { catchToMoveMs: Math.round(toMove), flowControlFrameMs: Math.round(flowRec.controlFrameAt - caughtEv.w), fadeMeasuredMs: Math.round(fadeMeasured), flow: flowRec, framesSampled: frames.length, resultsFrames: 0, grade: r.grade, timesCaught: r.timesCaught },
  };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  sampling = false;
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
