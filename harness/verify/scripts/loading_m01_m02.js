// P2-112: the M01 to M02 change (results Next) never shows more than 0.2 s of plain black screen. Page-side script.
// Debug only to reach the M01 results (reset the save, start M01, force its objectives, skip the finale); from the results
// screen on, input only (Enter on Next like a player). The screen is recorded (screencast.mjs) from the Enter press until M02
// has control and the loading screen is gone; the longest plain black stretch is measured on the real composited frames and a
// contact sheet of the change is written (loading_m01_m02_seq.png).
// P2-164: then the pipe to the kitchen (through the connector, `pass` style): the hand over frame must compile no shader
// program and take at most 100 ms (the M02 cook and props are built and compiled during the trip); it logs every frame
// over 50 ms, the long main thread tasks and, at each region change, the programs made in that frame and why.
// P2-182: plain black is also measured by drawn frames (frameBlack), and both swaps of the trip must hold the last frame.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const OBJECTIVES = ['m01_move', 'm01_climb', 'm01_squeeze', 'm01_pipe', 'm01_pups'];
const LIMIT_MS = 200;
/** P2-164: the one frame of the hand over from the connector to the kitchen (wall ms, rAF to rAF). */
const HANDOVER_MS = 100;
const uiIdle = S.uiIdle || (async () => {
  const busy = () => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity));
  await S.until('the UI animations to finish', () => busy().length === 0, 1, { paused: true, wallMs: 8000 });
  await S.frames(1);
});
let recording = false;
/**
 * P2-182: plain black measured by drawn frames too (the screencast only sends a frame when it can, and under load it went
 * 170 to 320 ms without one while the page drew normal frames, so one black frame before such a gap counted as a long
 * black). Every animation frame reads what covers the canvas: the black overlay at 0.95 or more with no loading screen up
 * is a black frame; the stretch runs from the first black frame to the first frame that is not black.
 */
const frameBlack = () => {
  const fadeEl = document.getElementById('fade-overlay');
  let on = true;
  let longest = 0;
  let start = null;
  let frames = 0;
  let black = 0;
  const loop = (async () => {
    while (on) {
      await new Promise((r) => requestAnimationFrame(() => r()));
      const t = performance.now();
      const l = ui().loading;
      const isBlack = !!fadeEl && Number(getComputedStyle(fadeEl).opacity) >= 0.95 && !(l && l.visible);
      frames++;
      if (isBlack) {
        black++;
        if (start === null) start = t;
      } else if (start !== null) {
        longest = Math.max(longest, t - start);
        start = null;
      }
    }
  })();
  return async () => {
    on = false;
    await loop;
    if (start !== null) longest = Math.max(longest, performance.now() - start);
    return { frames, black, longestMs: Math.round(longest) };
  };
};
let stopFrames = null;
const fail = async (reason) => {
  if (stopFrames) await stopFrames().catch(() => null);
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
  stopFrames = frameBlack();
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
  const byFrames = await stopFrames();
  stopFrames = null;
  const rec = await window.__recStop('loading_m01_m02');
  recording = false;
  const load = ui().loadingLast;
  note(`Enter to control ${controlMs} ms; recording ${rec.ms} ms, ${rec.frames} frames, ${rec.blackFrames} black, longest plain black ${rec.longestBlackMs} ms (limit ${LIMIT_MS})`);
  note(`by drawn frames: ${byFrames.frames} frames, ${byFrames.black} black, longest plain black ${byFrames.longestMs} ms`);
  note(`loading screen: ${sawLoading ? `shown, "${sawLoading.title}", tip "${sawLoading.tip}"` : 'not shown'}; last load ${JSON.stringify(load)}`);
  note(`timeline ${rec.timeline.map((f) => `${f.ms}${f.black ? 'B' : ''}`).join(' ')}`);
  if (rec.longestBlackMs > LIMIT_MS) return { ok: false, reason: `plain black for ${rec.longestBlackMs} ms (limit ${LIMIT_MS})`, log };
  if (byFrames.longestMs > LIMIT_MS) return { ok: false, reason: `plain black for ${byFrames.longestMs} ms by drawn frames (limit ${LIMIT_MS})`, log };
  if (!sawLoading) return { ok: false, reason: 'no loading screen during the M01 to M02 change', log };
  if (load && load.addedMs > 600) return { ok: false, reason: `the loading screen added ${load.addedMs} ms (limit 600)`, log };

  // M02 then climbs the pipe into the ramen kitchen: the walk between regions (the same travel the link trigger runs).
  await S.waitSim(0.5);
  await window.__recStart();
  recording = true;
  stopFrames = frameBlack();
  const w1 = performance.now();
  let sawTravel = null;
  // P2-164: every frame of the trip (rAF to rAF wall ms) and, in the frame where the region changes, the shader programs
  // made in it, each against its closest older program (the fields that differ say why it is new: light counts, skinning,
  // a side). The hand over to the kitchen must compile nothing (the mission's cook and props are compiled during the trip)
  // and take one frame of at most 100 ms; long main thread tasks are listed to tell a busy main thread from a busy GPU.
  const frames = [];
  const swaps = [];
  let sampling = true;
  const longTasks = [];
  let lto = null;
  try {
    lto = new PerformanceObserver((list) => list.getEntries().forEach((e) => longTasks.push(`${Math.round(e.startTime - w1)}+${Math.round(e.duration)}`)));
    lto.observe({ entryTypes: ['longtask'] });
  } catch {
    lto = null;
  }
  const whyNew = (k, older) => {
    const a = k.split(',');
    let best = null;
    let bestD = 1e9;
    for (const o of older) {
      const b = o.split(',');
      if (b[0].split('|').pop() !== a[0].split('|').pop()) continue;
      let d = Math.abs(a.length - b.length);
      for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) d++;
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return `[${a[0]} ${best ? a.map((v, i) => (v !== best[i] ? `${i}:${best[i]}->${v}` : null)).filter(Boolean).join(' ') : 'no relative'}]`;
  };
  const sampler = (async () => {
    let last = performance.now();
    let prevKeys = new Set(D.region('memory').programKeys);
    let prevRegion = D.state().region;
    while (sampling && frames.length < 3000) {
      await new Promise((r) => requestAnimationFrame(() => r()));
      const t = performance.now();
      const region = D.state().region;
      const keys = D.region('memory').programKeys;
      const f = { t: Math.round(t - w1), dt: Math.round(t - last), region };
      frames.push(f);
      if (region !== prevRegion) {
        const made = keys.filter((k) => !prevKeys.has(k));
        swaps.push({ ...f, from: prevRegion, made: made.map((k) => whyNew(k, prevKeys)), cpu: D.region('renderTimes').cpu.slice(-1)[0] || null });
      }
      prevKeys = new Set(keys);
      prevRegion = region;
      last = t;
    }
  })();
  const travel = D.region('travel', { via: 'kitchen_pipe' });
  await S.until('the kitchen with the loading screen gone', () => {
    const l = ui().loading;
    if (l && l.visible && !sawTravel) sawTravel = { tip: l.tip, title: l.title };
    return D.state().region === 'ramen_kitchen' && !(l && l.visible);
  }, 30, { paused: true, wallMs: 60000 });
  await travel;
  const travelMs = Math.round(performance.now() - w1);
  await S.frames(30);
  sampling = false;
  await sampler;
  lto?.disconnect();
  const byFrames2 = await stopFrames();
  stopFrames = null;
  const rec2 = await window.__recStop('loading_m02_pipe');
  recording = false;
  const load2 = ui().loadingLast;
  const conn = D.region('connector');
  note(`trip ${JSON.stringify(conn.last)}; background compile ${JSON.stringify(conn.prewarm)}; swap stages ${JSON.stringify(D.region('loadProfile'))}`);
  for (const w of swaps) note(`${w.from} to ${w.region} at ${w.t} ms: frame ${w.dt} ms (cpu ${JSON.stringify(w.cpu)}), programs made ${w.made.length} ${w.made.join(' ')}`);
  note(`trip frames ${frames.length}, over 50 ms: ${frames.filter((f) => f.dt > 50).map((f) => `${f.t}+${f.dt} ${f.region}`).join(', ') || 'none'}; long tasks ${longTasks.join(' ') || 'none'}`);
  note(`pipe to kitchen ${travelMs} ms; recording ${rec2.ms} ms, ${rec2.frames} frames, ${rec2.blackFrames} black, longest plain black ${rec2.longestBlackMs} ms`);
  note(`by drawn frames: ${byFrames2.frames} frames, ${byFrames2.black} black, longest plain black ${byFrames2.longestMs} ms`);
  const fr = ui().freeze;
  note(`travel cover: ${sawTravel ? `loading screen "${sawTravel.title}", tip "${sawTravel.tip}"` : 'held frame'}; freeze ${fr ? JSON.stringify(fr.runs.slice(-2).map((r) => ({ result: r.result, heldMs: r.firstFrameAt != null && r.heldAt != null ? Math.round(r.firstFrameAt - r.heldAt) : null, ms: r.ms }))) : 'none'}; last load ${JSON.stringify(load2)}`);
  note(`timeline ${rec2.timeline.map((f) => `${f.ms}${f.black ? 'B' : ''}`).join(' ')}`);
  if (rec2.longestBlackMs > LIMIT_MS) return { ok: false, reason: `pipe to kitchen: plain black for ${rec2.longestBlackMs} ms (limit ${LIMIT_MS})`, log };
  if (byFrames2.longestMs > LIMIT_MS) return { ok: false, reason: `pipe to kitchen: plain black for ${byFrames2.longestMs} ms by drawn frames (limit ${LIMIT_MS})`, log };
  // P2-182: both swaps of the trip (into the connector, out into the kitchen) hold the last frame, never a dip to black.
  const tripRuns = fr ? fr.runs.slice(-2) : [];
  if (tripRuns.length < 2 || tripRuns.some((r) => r.result !== 'released')) return { ok: false, reason: `pipe to kitchen: the swaps did not hold the last frame (${JSON.stringify(tripRuns.map((r) => r.result))})`, log };
  if (load2 && load2.addedMs > 600) return { ok: false, reason: `the travel screen added ${load2.addedMs} ms (limit 600)`, log };
  const hand = swaps.find((w) => w.region === 'ramen_kitchen');
  if (!hand) return { ok: false, reason: 'no frame saw the kitchen take over', log };
  if (hand.made.length > 0) return { ok: false, reason: `the hand over to the kitchen compiled ${hand.made.length} programs: ${hand.made.join(' ')}`, log };
  if (hand.dt > HANDOVER_MS) return { ok: false, reason: `the hand over to the kitchen took a ${hand.dt} ms frame (limit ${HANDOVER_MS})`, log };
  const worst = Math.max(rec.longestBlackMs, rec2.longestBlackMs);
  note(`longest plain black over the M01 to M02 change: ${worst} ms`);
  return { ok: true, log, summary: { longestBlackMs: worst, framesBlackMs: Math.max(byFrames.longestMs, byFrames2.longestMs), nextToControlMs: controlMs, pipeMs: travelMs, pipeBlackMs: rec2.longestBlackMs, handOverFrameMs: hand.dt } };
} catch (e) {
  return await fail(String(e && e.message ? e.message : e));
}
