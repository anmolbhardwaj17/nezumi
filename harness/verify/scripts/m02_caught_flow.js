// M02 caught flow (P2-113, GAME.md "Being caught"). Page-side: the body of an async function. Rules (VERIFY.md autopilot):
// the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events, region('aiState'), the HUD
// facts and the debug.ui state. No respawn, no teleports, no AI edits. The scenario starts M02 at checkpoint 3 (cp_hid: the rat on the floor drain, only the rind left).
//   A  timeScale 1: the rat walks into the cook's cone, sprints at him once he notices, stops short; he goes alert, runs up
//      and the stomp (or grab) lands.
//   B  the caught flow, sampled on EVERY render frame by a requestAnimationFrame probe (debug.ui('state'): screen, menu
//      stacks, the fade overlay's computed opacity, the flow phase; the mission status; the rat): no results page at any
//      point; back at cp_hid (floor_drain) with progress kept.
//      The fade (P2-139): 0.3 to 0.6 s on the OVERLAY'S OWN ANIMATION CLOCK (the CSS transition's duration, `retry.last.
//      fadeClockMs`, cross-checked against debug.ui('state').fadeRuns), and black on that clock before the reload starts.
//      Never from rAF samples of the computed opacity: a loaded page skips frames, and a 450 ms fade once read as 784 ms.
//      The per frame opacity and the fade phase's wall ms are logged only. Negative control: URL `retryfade=900`
//      (`NEZUMI_QUERY=retryfade=900 node harness/bin/verify.mjs --only m02_caught_flow`) must fail here.
//      The number (real time, wall clock): ms from the catch (the `ai:caught` event's performance.now() mark, debug events
//      `w`) to the first render frame in which the rat MOVES at the checkpoint under a move input held from the catch on
//      (the input is muted during the flow, so the first moving frame is the first frame that accepted it). Limit 2000 ms
//      under any load: this is the player's budget, so it is never widened; it measured 1.12 s alone and at most 1.43 s
//      with four pages (P2-139), and the page's frame pacing during the flow is logged so a miss under load shows as load.
//      The flow's own mark (`retry.last.controlFrameAt`, the first frame after the unmute) is logged beside it.
//      P5-040, load safe: over 2000 ms of wall clock passes only on a contended page (the harness says the machine is loaded,
//      or the page's own frames during the flow ran at a p50 over 25 ms) when the flow's own parts fit the budget: the hold
//      (wall), the fade on its own clock and the page's own main thread CPU time from the fade's start to the first frame
//      with control (`retry.last.loadCpuMs`, CDP ThreadTime through `__pageCpu`; the fade's frames count twice, never
//      less), the rat moving within 4 frames of the control frame and the wall under 4000 ms. Two load runs read 2580 ms with one 1678 ms frame: the region rebuild and its warm up frame
//      waiting on a GPU six pages share (region_leak: the warm up 0.29 s a load alone, 1.1 s with six pages). Negative
//      control `reloadstall=2500` (2.5 s of main thread work in the reload) fails on any machine.
//      The loading screen on the reload: never on a quiet page. On a contended page only as the loading policy allows it for
//      a quiet reload (the load record `quiet`, cut in after 1500 ms of load or predicted at 1500 ms or more). Negative control
//      `reloadloud=1` (the reload loses `quiet`) fails on any machine.
//   C  the toast names the cook and the cause (P5-054: "The cook saw you", "Too loud on tile. The cook heard you"), away
//      from the rat and the objective panel (shot caught_flow_toast).
//   P5-054 catch cam: the flow's hold is the catch cam (550 ms, in the budget above): the camera cut to frame the cook's
//      face and the rat, both inside the frame (|NDC| <= 0.85) on EVERY aimed frame of the hold and the fade (region('catchCam')
//      worstNdc), handed back to the follow camera before the reload.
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
  // P5-040: the reload's CPU reading arrives a moment after the control frame (a round trip to the harness).
  await until('the reload CPU reading', () => ui().retry.last.loadCpuMs != null, 5).catch(() => null);
  const flowRec = ui().retry.last;
  const toMove = moved.w - caughtEv.w;
  note(`catch to the first moving frame at the checkpoint: ${toMove.toFixed(1)} ms of wall clock (timeScale ${S.clock().scale}); flow: hold to fade ${r1(flowRec.fadeStartAt - flowRec.startAt)} ms, fade ${r1(flowRec.fadeMs)} ms, reload ${r1(flowRec.loadMs)} ms, unmute at ${r1(flowRec.unmutedAt - caughtEv.w)} ms, first control frame at ${r1(flowRec.controlFrameAt - caughtEv.w)} ms, held ${flowRec.heldMs}`);
  const flowFrames = frames.filter((f) => f.w >= caughtEv.w);
  // The fade to black on the overlay's own clock: the transition to opacity 1 the flow started in its fade phase.
  const runs = ui().fadeRuns || [];
  const fadeRun = runs.find((r) => r.target === 1 && r.requestedAt >= flowRec.fadeStartAt - 1 && r.requestedAt <= (flowRec.fadeEndAt ?? Infinity));
  // Logged only: the per frame opacity (first frame above 0.001 to the first at 0.98) and the page's frame pacing.
  const fIn = flowFrames.findIndex((f) => f.fade > 0.001);
  const fFull = flowFrames.findIndex((f, i) => fIn >= 0 && i >= fIn && f.fade >= 0.98);
  const sampledFade = fIn >= 0 && fFull >= 0 ? `${(flowFrames[fFull].w - flowFrames[fIn].w).toFixed(0)} ms` : 'not seen';
  const gaps = flowFrames.slice(1).map((f, i) => f.w - flowFrames[i].w).sort((a, b) => a - b);
  const pacing = gaps.length ? `frame ms p50 ${gaps[gaps.length >> 1].toFixed(1)}, max ${gaps[gaps.length - 1].toFixed(1)}` : 'no frames';
  note(`fade to black on the overlay's clock: ${fadeRun ? `${r1(fadeRun.clockMs)} ms, ${fadeRun.state}, timeline ${r1(fadeRun.startTime)} to ${r1(fadeRun.endTime)}` : 'no run'}; flow record ${r1(flowRec.fadeClockMs)} ms (${flowRec.fadeState}); wall: fade phase ${r1(flowRec.fadeMs)} ms, rAF samples ${sampledFade}; ${flowFrames.length} frames since the catch (${pacing}), ${frames.length} in all`);
  const fadeMeasured = fadeRun ? fadeRun.clockMs : NaN;
  const sinceStart = frames.filter((f) => !f.error);
  const resultsFrames = sinceStart.filter((f) => f.results || f.screen === 'results');
  const loadingFrames = flowFrames.filter((f) => f.loading || f.screen === 'loading');
  const errors = frames.filter((f) => f.error);
  if (errors.length) return fail(`probe errors: ${errors[0].error}`);
  if (resultsFrames.length) return fail(`the results page opened on ${resultsFrames.length} frames`);
  // P5-040: the contended page rule (control back and the loading screen).
  const host = typeof window.__hostLoad === 'function' ? await window.__hostLoad().catch(() => null) : null;
  const p50 = gaps.length ? gaps[gaps.length >> 1] : 0;
  const contended = (host && host.loaded === true) || p50 > 25;
  const contendText = `${host ? `host load ${host.avg1} on ${host.cores} cores` : 'host load unknown'}, flow frame p50 ${p50.toFixed(1)} ms: ${contended ? 'contended' : 'quiet'}`;
  const loadRec = (ui().loadingLog || []).filter((r) => r.region === 'ramen_kitchen' && r.readyAt >= flowRec.loadStartAt - 1 && r.readyAt <= flowRec.loadEndAt + 1).pop() || null;
  note(`page: ${contendText}; reload load record ${loadRec ? JSON.stringify({ quiet: loadRec.quiet, upfront: loadRec.upfront, late: loadRec.late, shown: loadRec.shown, estimateMs: loadRec.estimateMs, loadMs: loadRec.loadMs, stages: loadRec.stages }) : 'none'}; reload CPU ${r1(flowRec.loadCpuMs)} ms (clock read wait ${r1(flowRec.cpuWaitMs)} ms)${flowRec.stallMs ? `; debug stall ${flowRec.stallMs} ms` : ''}`);
  if (loadingFrames.length) {
    const QUIET_SHOW_AFTER_MS = 1500; // src/ui/loading/policy.ts
    const policy = loadRec && loadRec.quiet === true && loadRec.shown === true && ((loadRec.late === true && loadRec.loadMs >= QUIET_SHOW_AFTER_MS) || (loadRec.upfront === true && typeof loadRec.estimateMs === 'number' && loadRec.estimateMs >= QUIET_SHOW_AFTER_MS));
    if (!(contended && policy)) return fail(`the loading screen showed on ${loadingFrames.length} frames of a checkpoint reload (${contendText}; load record ${loadRec ? JSON.stringify({ quiet: loadRec.quiet, upfront: loadRec.upfront, late: loadRec.late, estimateMs: loadRec.estimateMs, loadMs: loadRec.loadMs }) : 'none'})`);
    note(`the loading screen showed on ${loadingFrames.length} frames: allowed, the quiet reload ran ${loadRec.loadMs} ms (predicted ${loadRec.estimateMs}) on a contended page, the loading policy's slow reload case`);
  }
  if (!fadeRun) return fail(`no fade to black recorded by the overlay in the flow's fade phase (${runs.length} runs)`);
  if (!(fadeMeasured >= 300 && fadeMeasured <= 600)) return fail(`the fade took ${fadeMeasured.toFixed(0)} ms on the overlay's clock, not 300 to 600`);
  if (Math.abs(flowRec.fadeClockMs - fadeMeasured) > 0.5) return fail(`the flow record says ${flowRec.fadeClockMs} ms, the overlay ${fadeMeasured} ms`);
  if (fadeRun.state !== 'finished' || typeof fadeRun.endTime !== 'number') return fail(`the fade to black did not finish on its own clock (${fadeRun.state})`);
  if (!(fadeRun.endTime <= flowRec.loadStartAt + 1)) return fail(`the reload started at ${r1(flowRec.loadStartAt)} before the overlay was black at ${r1(fadeRun.endTime)}`);
  if (flowRec.heldMs !== 0) return fail(`the timed flow was held for a shot (${flowRec.heldMs} ms)`);
  let controlHow = 'measured';
  if (!(toMove <= 2000)) {
    const over = `control came back ${toMove.toFixed(0)} ms after the catch (limit 2000; reload ${r1(flowRec.loadMs)} ms, ${pacing}; ${contendText})`;
    // The first moving frame within 4 render frames of the control frame (the flow's own mark): the Weighty start from rest
    // covers the 3 mm in 2 or 3 lockstep frames (3 in the reloadstall runs under load).
    const framesToMove = frames.filter((f) => f.w >= flowRec.controlFrameAt - 0.5 && f.w <= moved.w).length;
    const holdWall = flowRec.fadeStartAt - flowRec.startAt - flowRec.heldMs;
    const paced = typeof flowRec.loadCpuMs === 'number' ? holdWall + fadeMeasured + flowRec.loadCpuMs : null;
    const parts = `hold ${r1(holdWall)} ms + fade ${r1(fadeMeasured)} ms on its own clock + reload CPU ${r1(flowRec.loadCpuMs)} ms = ${r1(paced)} ms; moved on frame ${framesToMove} after control`;
    if (!contended) return fail(`${over}: a quiet page`);
    if (paced === null) return fail(`${over}: no CPU reading of the reload to judge it by`);
    if (!(paced <= 2000)) return fail(`${over}: the flow's own work is over budget (${parts})`);
    if (!(framesToMove <= 4)) return fail(`${over}: the rat moved ${framesToMove} frames after control came back (${parts})`);
    if (!(toMove <= 4000)) return fail(`${over}: over twice the budget even on a contended page (${parts})`);
    controlHow = `not judged on wall: contended page; ${parts}`;
  }
  note(`control back: ${controlHow}`);
  // P5-054: the catch cam held the frame on the cook and the rat for the whole hold and fade, then let go before the reload.
  const cc = D.region('catchCam');
  note(`catch cam: ${JSON.stringify(cc)}; flow record ${JSON.stringify(flowRec.catchCam)}`);
  if (!cc || cc.ok !== true || cc.by !== 'cook' || cc.active !== false) return fail(`no catch cam on the cook: ${JSON.stringify(cc)}`);
  if (!flowRec.catchCam || flowRec.catchCam.ms < 500 || flowRec.catchCam.ms > 800) return fail(`the catch cam hold is not 0.5 to 0.8 s: ${JSON.stringify(flowRec.catchCam)}`);
  if (!(cc.aims >= 3) || cc.lost !== 0) return fail(`the catch cam lost its aim (${cc.aims} aimed frames, ${cc.lost} lost)`);
  if (!(cc.worstNdc.rat <= 0.85 && cc.worstNdc.captor <= 0.85)) return fail(`the rat or the cook left the frame during the catch cam: ${JSON.stringify(cc.worstNdc)}`);
  const m1 = missionState();
  const p1 = pos();
  note(`after: rat ${JSON.stringify(p1.map(r1))} (${flat(p1, cpSpot).toFixed(3)} m from floor_drain), checkpoint ${m1.checkpoint}, objective ${m1.objective?.id}, done ${JSON.stringify(m1.done)}, timesCaught ${m1.timesCaught}, detections ${m1.detections}, last fail ${JSON.stringify(m1.lastFail)}`);
  if (flat(p1, cpSpot) > 0.12) return fail(`the rat is not at the checkpoint: ${flat(p1, cpSpot).toFixed(2)} m from floor_drain`);
  if (m1.checkpoint !== 'cp_hid' || m1.objective?.id !== objective0 || JSON.stringify(m1.done) !== done0) return fail(`progress not kept: ${m1.checkpoint} ${m1.objective?.id} ${JSON.stringify(m1.done)}`);
  if (m1.timesCaught !== 1 || !/^(The cook (saw|heard) you|Too loud on [a-z ]+\. The cook heard you)$/.test(m1.lastFail?.text ?? '')) return fail(`flow facts: ${JSON.stringify({ timesCaught: m1.timesCaught, lastFail: m1.lastFail })}`);

  // ---- C. The toast names the cook (P5-054), clear of the rat and the objective panel.
  const toastSeen = flowFrames.find((f) => f.toast);
  await S.waitSim(0.25);
  const st = ui();
  const hudItems = D.ui('hudOverlap');
  const toastRect = hudItems.items.find((i) => i.name === 'toast')?.rect;
  const trackerRect = hudItems.items.find((i) => i.name === 'tracker')?.rect;
  const hit = (a, b) => a && b && a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  note(`toast ${JSON.stringify(st.hud.toast)} rect ${JSON.stringify(toastRect)}, tracker ${JSON.stringify(trackerRect)}, rat ${JSON.stringify(hudItems.rat)}, overlap ${JSON.stringify(hudItems.overlap)}`);
  if (st.hud.toast !== m1.lastFail.text) return fail(`the toast reads ${JSON.stringify(st.hud.toast)}`);
  if (!toastSeen) return fail('the toast never showed in the probe');
  if (hit(toastRect, trackerRect)) return fail('the toast overlaps the objective panel');
  if (hit(toastRect, hudItems.rat)) return fail('the toast overlaps the rat');
  await S.shot('caught_flow_toast');
  sampling = false;

  // ---- D. The bot finishes the run from the checkpoint; the results count the catch.
  await until('the toast to go', () => !ui().hud.toast, 4);
  const res = await D.autopilot('M02', { timeScale: 2, timeoutMs: 400000, resumeAt: 'the last scrap objective' });
  note(`bot from the checkpoint: ${JSON.stringify({ ok: res.ok, reason: res.reason, detections: res.detections })}`);
  if (!res.ok) {
    note(`bot steps: ${(res.steps || []).slice(-25).join(" | ")}`);
    return fail(`the bot did not finish from the checkpoint: ${res.reason}`);
  }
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
    caughtFlow: { catchToMoveMs: Math.round(toMove), controlHow, reloadCpuMs: flowRec.loadCpuMs, flowControlFrameMs: Math.round(flowRec.controlFrameAt - caughtEv.w), fadeClockMs: Math.round(fadeMeasured), fadePhaseWallMs: Math.round(flowRec.fadeMs), sampledFade, pacing, flow: flowRec, framesSampled: frames.length, resultsFrames: 0, grade: r.grade, timesCaught: r.timesCaught },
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
