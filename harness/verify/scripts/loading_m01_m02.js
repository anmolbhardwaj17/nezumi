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
/**
 * P2-184: per animation frame of the trip, what the page itself did, so a long hand over frame can be told apart: this
 * page's work, or the process or GPU taken by something else. `lag` is the main thread's longest gap between 2 ms timers
 * in the frame (a long one with little CPU work means the process did not run), `cpu` the game's own CPU ms for the frame,
 * `gi` the index of the page's GPU timer query for the frame (a timer query from one animation frame to the next, read
 * back later: `gpuMs(gi)`), `fresh` the draws with a pipeline state never drawn before in the trip (program, blend,
 * framebuffer, colour mask: ANGLE on Metal builds such a pipeline at the draw), `tex` the texture uploads in the frame.
 * The GL wrappers are taken off again by `stop()`.
 */
const frameProbe = () => {
  const gl = document.querySelector('canvas')?.getContext('webgl2') || null;
  const undo = [];
  const st = { prog: null, blend: false, func: '', eq: '', fb: null, mask: '1111', seen: new Set(), fresh: [], tex: 0, lag: 0, last: performance.now(), split: 0, on: true };
  const ids = new WeakMap();
  let nid = 0;
  const idOf = (o) => {
    if (!o) return 0;
    if (!ids.has(o)) ids.set(o, ++nid);
    return ids.get(o);
  };
  const wrap = (name, fn) => {
    const f = gl && gl[name];
    if (typeof f !== 'function') return;
    gl[name] = function (...a) {
      fn(a);
      return f.apply(this, a);
    };
    undo.push(() => delete gl[name]);
  };
  if (gl) {
    wrap('useProgram', (a) => (st.prog = a[0]));
    wrap('enable', (a) => a[0] === gl.BLEND && (st.blend = true));
    wrap('disable', (a) => a[0] === gl.BLEND && (st.blend = false));
    wrap('blendFunc', (a) => (st.func = a.join(',')));
    wrap('blendFuncSeparate', (a) => (st.func = a.join(',')));
    wrap('blendEquation', (a) => (st.eq = a.join(',')));
    wrap('blendEquationSeparate', (a) => (st.eq = a.join(',')));
    wrap('colorMask', (a) => (st.mask = a.map((b) => (b ? 1 : 0)).join('')));
    wrap('bindFramebuffer', (a) => (a[0] === gl.FRAMEBUFFER || a[0] === gl.DRAW_FRAMEBUFFER) && (st.fb = a[1]));
    const onDraw = () => {
      const key = `${idOf(st.prog)}|${st.blend ? `${st.func}/${st.eq}` : '-'}|${idOf(st.fb)}|${st.mask}`;
      if (st.seen.has(key)) return;
      st.seen.add(key);
      st.fresh.push({ prog: st.prog, key });
    };
    for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) wrap(n, onDraw);
    for (const n of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'texImage3D', 'texSubImage3D']) wrap(n, () => st.tex++);
  }
  const ext = gl && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const gpu = { active: null, pending: [], byFrame: new Map(), n: 0 };
  const gpuTick = (more) => {
    if (!ext) return -1;
    if (gpu.active) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      gpu.pending.push({ q: gpu.active, n: gpu.n });
      gpu.active = null;
    }
    while (gpu.pending.length && gl.getQueryParameter(gpu.pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      const p = gpu.pending.shift();
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.byFrame.set(p.n, +(gl.getQueryParameter(p.q, gl.QUERY_RESULT) / 1e6).toFixed(1));
      gl.deleteQuery(p.q);
    }
    gpu.n++;
    if (more && gpu.pending.length < 12) {
      gpu.active = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, gpu.active);
    }
    return gpu.n;
  };
  const lagTick = () => {
    const t = performance.now();
    // A gap that spans a frame tick counts in each frame from its own side of the tick.
    st.lag = Math.max(st.lag, t - Math.max(st.last, st.split));
    st.last = t;
    if (st.on) setTimeout(lagTick, 2);
  };
  setTimeout(lagTick, 2);
  gpuTick(true);
  return {
    /** Call once per animation frame: the numbers of the frame that just ended. */
    tick() {
      const cpuNow = D.region('renderTimes').cpu.slice(-1)[0] || null;
      const now = performance.now();
      const out = { lag: Math.round(Math.max(st.lag, now - Math.max(st.last, st.split))), cpuMs: cpuNow ? cpuNow.ms : null, cpu: cpuNow, fresh: st.fresh.length, freshList: st.fresh, tex: st.tex, gi: gpu.n };
      st.lag = 0;
      st.split = now;
      st.fresh = [];
      st.tex = 0;
      gpuTick(true);
      return out;
    },
    gpuMs: (gi) => (gpu.byFrame.has(gi) ? gpu.byFrame.get(gi) : '?'),
    /** Reads back the queries still in flight (a few frames), then takes the wrappers off. */
    async stop() {
      gpuTick(false);
      for (let i = 0; i < 20 && gpu.pending.length; i++) {
        await new Promise((r) => requestAnimationFrame(() => r()));
        gpuTick(false);
      }
      st.on = false;
      undo.forEach((u) => u());
    },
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
    // P7-190: the end talk is the outro cutscene now: skipped the same way (debug, setup only).
    if (D.ui('state').cutscene?.playing) D.ui('cutscene', { skip: true });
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
  // P7-175 and P7-208: M01 to M02 stays in the den, so the change is a dip over a held last frame (no screen, no plain black).
  if (!sawLoading && !(load && load.dip)) return { ok: false, reason: 'neither a loading screen nor a dip covered the M01 to M02 change', log };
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
  const firstShown = [];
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
  let connPrewarm = null;
  const probe = frameProbe();
  const sampler = (async () => {
    let last = performance.now();
    let prevKeys = new Set(D.region('memory').programKeys);
    let prevRegion = D.state().region;
    while (sampling && frames.length < 3000) {
      await new Promise((r) => requestAnimationFrame(() => r()));
      const t = performance.now();
      const region = D.state().region;
      const keys = D.region('memory').programKeys;
      const p = probe.tick();
      const f = { t: Math.round(t - w1), dt: Math.round(t - last), region, ...p };
      frames.push(f);
      // P7-098: what the first kitchen frames show (the rat's feet and drawn pose, the cook): work run ahead of the first
      // frame must not move them. The frame's sim clock tells runs apart that stepped differently.
      if (region === 'ramen_kitchen' && firstShown.length < 3) {
        const r3 = (v) => (v ? v.map((n) => +n.toFixed(4)) : null);
        const pose = D.region('ratPose', { detail: true });
        const cook = (D.region('aiState') || [])[0] || null;
        firstShown.push({ sim: +S.clock().t.toFixed(4), feet: r3(D.state().player.pos), yaw: +D.state().player.yaw.toFixed(4), hips: pose ? r3(pose.hipsW) : null, snout: pose ? r3(pose.snout) : null, tail: pose && pose.tailTip ? r3(pose.tailTip) : null, cook: cook ? { pos: r3(cook.pos), yaw: +cook.yaw.toFixed(4), state: cook.state } : null });
      }
      if (region !== prevRegion) {
        // P3-038: the connector's own background build stats (its precompile's longest slice), read before the kitchen's
        // build replaces them.
        if (region === 'conn_den_kitchen' && !connPrewarm) connPrewarm = D.region('connector').prewarm || null;
        const made = keys.filter((k) => !prevKeys.has(k));
        swaps.push({ ...f, i: frames.length - 1, from: prevRegion, made: made.map((k) => whyNew(k, prevKeys)), cpu: D.region('renderTimes').cpu.slice(-1)[0] || null });
      }
      prevKeys = new Set(keys);
      prevRegion = region;
      last = t;
    }
    await probe.stop();
  })();
  // P7-098: a build hook (the way P2B-010 and P2B-006 add their loads) must run in the trip's background build.
  D.region('buildHookProbe', { on: true });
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
  // P7-098: the trip's stages on the same wall clock as the frames (ms after the travel call).
  const marks = conn.marks || [];
  note(`trip marks: ${marks.map(([w, at]) => `${Math.round(conn.marksAt + at - w1)} ${w}`).join(', ')}`);
  const hookCalls = D.region('buildHookProbe', { on: false }) || [];
  note(`build hook calls: ${JSON.stringify(hookCalls.map((c) => ({ id: c.id, background: c.background, at: Math.round(c.at - w1) })))}`);
  const markAt = (w) => marks.findIndex(([m]) => m === w);
  if (!hookCalls.some((c) => c.id === 'ramen_kitchen' && c.background) || markAt('ramen_kitchen build hooks') < 0 || markAt('ramen_kitchen build hooks') > markAt('ramen_kitchen precompile')) {
    return await fail(`the build hook did not run in the kitchen's background build before its compile (calls ${JSON.stringify(hookCalls)})`);
  }
  // P2-184: each swap frame and the 3 frames either side: wall ms, the game's CPU ms, the main thread's longest gap, the
  // page's GPU ms, first drawn pipeline states and texture uploads (dt/cpu/gap/gpu/fresh/tex).
  // P3-038: an unnamed program (a ShaderMaterial without a name) is told by the objects that use one of its cache key's
  // start (the player's dust read as "23,24,highp,..." only).
  let owners = null;
  const ownerOf = (q) => {
    owners ??= D.region('memory', { owners: true }).programOwners || {};
    const o = owners[`${q.name}|${(q.cacheKey || '').slice(0, 60)}`];
    return o && o.length ? ` (${o[0].split('@')[0]}${o.length > 1 ? ` +${o.length - 1}` : ''})` : '';
  };
  const progName = (prog) => {
    const q = D.region('programsRaw').find((x) => x.program === prog);
    return q ? `${q.id} ${q.name || `${(q.cacheKey || '').slice(0, 40)}${ownerOf(q)}`}` : '?';
  };
  const frameText = (f) => `${f.dt}/${f.cpuMs ?? '?'}/${f.lag}/${probe.gpuMs(f.gi)}/${f.fresh}/${f.tex}`;
  for (const w of swaps) {
    note(`${w.from} to ${w.region} at ${w.t} ms: frame ${w.dt} ms (cpu ${JSON.stringify(w.cpu)}), programs made ${w.made.length} ${w.made.join(' ')}`);
    const around = frames.slice(Math.max(0, w.i - 3), w.i + 4).map((f, k) => `${k + Math.max(0, w.i - 3) === w.i ? '*' : ''}${frameText(f)}`);
    note(`  frames around it (dt/cpu/gap/gpu/fresh/tex): ${around.join(' ')}; cpu parts of it and the next 2: ${frames.slice(w.i, w.i + 3).map((f) => JSON.stringify(f.cpu)).join(' ')}; first draws in it: ${w.freshList.slice(0, 8).map((d) => `${progName(d.prog)}[${d.key.split('|').slice(1).join('|')}]`).join(' ') || 'none'}`);
  }
  const dts = frames.map((f) => f.dt).sort((a, b) => a - b);
  const pct = (q) => dts[Math.min(dts.length - 1, Math.floor(q * dts.length))];
  note(`trip frame ms: median ${pct(0.5)}, p90 ${pct(0.9)}, max ${dts[dts.length - 1]}; long frames (dt/cpu/gap/gpu/fresh/tex): ${frames.filter((f) => f.dt > 50).map((f) => `${f.t} ${f.region} ${frameText(f)}`).join(', ') || 'none'}`);
  note(`trip frames ${frames.length}, over 50 ms: ${frames.filter((f) => f.dt > 50).map((f) => `${f.t}+${f.dt} ${f.region}`).join(', ') || 'none'}; long tasks ${longTasks.join(' ') || 'none'}`);
  note(`pipe to kitchen ${travelMs} ms; recording ${rec2.ms} ms, ${rec2.frames} frames, ${rec2.blackFrames} black, longest plain black ${rec2.longestBlackMs} ms`);
  note(`by drawn frames: ${byFrames2.frames} frames, ${byFrames2.black} black, longest plain black ${byFrames2.longestMs} ms`);
  const fr = ui().freeze;
  note(`travel cover: ${sawTravel ? `loading screen "${sawTravel.title}", tip "${sawTravel.tip}"` : 'held frame'}; freeze ${fr ? JSON.stringify(fr.runs.slice(-2).map((r) => ({ result: r.result, heldMs: r.firstFrameAt != null && r.heldAt != null ? Math.round(r.firstFrameAt - r.heldAt) : null, ms: r.ms, captureMs: r.captureMs }))) : 'none'}; last load ${JSON.stringify(load2)}`);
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
  // P2-184: what the page itself did in the hand over frame: the game's frame (its CPU ms, a wall span: steps, pose, render
  // and the copy of the held frame) plus the swap (the trip's `swapMs`, the synchronous load that runs right after that
  // render), its GPU ms, pipeline states drawn for the first time and programs made. Measured (load 2 to 4): 3 + 7 ms of
  // work in a 22 to 56 ms frame, nothing compiled or first drawn, 1 to 4 small texture uploads.
  // P7-098: the kitchen's first step runs in a task of its own right after the swap, before the next frame
  // (`stepAheadMs`): it counts in this frame.
  const ahead = conn.last && typeof conn.last.stepAheadMs === 'number' ? conn.last.stepAheadMs : 0;
  const own = hand.cpuMs != null && conn.last && typeof conn.last.swapMs === 'number' ? Math.round((hand.cpuMs + conn.last.swapMs + ahead) * 10) / 10 : null;
  const handGpu = probe.gpuMs(hand.gi);
  note(`hand over frame: ${hand.dt} ms wall; page work ${own ?? '?'} ms (game frame ${hand.cpuMs ?? '?'} ms + swap ${conn.last?.swapMs ?? '?'} ms + first step ${ahead} ms), GPU ${handGpu} ms, main thread gap ${hand.lag} ms, first draws ${hand.fresh}, texture uploads ${hand.tex}`);
  // P7-098: the first kitchen frame after the hand over (its steps: the mission's arrival, the cook's and the physics' first
  // steps) and the main thread's longest gap at the trip's start (the den frames and the first 10 in the connector).
  const after = frames[hand.i + 1] || null;
  const firstMs = after && after.cpuMs != null ? after.cpuMs : null;
  note(`first kitchen frames shown: ${JSON.stringify(firstShown)}`);
  note(`first kitchen frame: page work ${firstMs ?? '?'} ms (${after ? JSON.stringify(after.cpu) : '?'}), GPU ${after ? probe.gpuMs(after.gi) : '?'} ms, first draws ${after ? after.freshList.slice(0, 6).map((d) => `${progName(d.prog)}[${d.key.split('|').slice(1).join('|')}]`).join(' ') || 'none' : '?'}; first steps ${JSON.stringify((D.region('loadProfile') || {}).after || null)}`);
  const into = swaps.find((w) => w.region === 'conn_den_kitchen');
  const startFrames = frames.slice(0, into ? into.i + 11 : frames.length);
  const startGap = startFrames.reduce((m, f) => Math.max(m, f.lag), 0);
  const startWorst = startFrames.reduce((m, f) => (f.dt > m.dt ? f : m), { dt: 0 });
  note(`trip start: ${startFrames.length} frames, longest main thread gap ${startGap} ms, worst frame ${startWorst.dt} ms (${startWorst.t !== undefined ? `${frameText(startWorst)} at ${startWorst.t} ms, cpu ${JSON.stringify(startWorst.cpu)}, first draws ${startWorst.freshList.slice(0, 4).map((d) => `${progName(d.prog)}[${d.key.split('|').slice(1).join('|')}]`).join(' ') || 'none'}` : '-'}); entry swap ${conn.last?.entrySwapMs ?? '?'} ms; trip's longest gap ${frames.reduce((m, f) => Math.max(m, f.lag), 0)} ms`);
  // A frame the trip's own start blocks for 100 ms or more (the connector's 138 ms build in one task, P7-098) fails; under
  // 100 is reported (a loaded machine stretches gaps; flakecheck runs show the spread).
  // P3-038: one exception, with the evidence logged: the gap is the connector precompile's longest slice, in its first use
  // phase (every program already reported linked: `waited` under the 600 frame cap; no program made in it), and one sync
  // call of one program's first use (three reading its uniforms) is most of it. That call only waits for the browser's GPU
  // process to answer; with no link left to wait for, the time went to other pages on that process (a 288 ms call with 3
  // browsers and 6 pages of verify sharing the machine). The page's own blocks (the dust program flip of P3-038: a
  // live draw waiting on a link, 70 to 130 ms) are in a game frame's render and still fail.
  const gapFrame = startFrames.reduce((m, f) => (f.lag > m.lag ? f : m), { lag: -1, cpuMs: null });
  const pl = connPrewarm && connPrewarm.longest ? connPrewarm.longest : null;
  const firstUseMs = connPrewarm && connPrewarm.slowFirstUse ? connPrewarm.slowFirstUse.ms : 0;
  note(`trip start precompile: ${connPrewarm ? `longest slice ${pl ? `${pl.ms} ms (${pl.phase}, ${pl.draws} draws, ${pl.made} made)` : '?'}, slowest first use ${firstUseMs} ms of ${connPrewarm.slowFirstUse ? connPrewarm.slowFirstUse.n : '?'}, frames waited for links ${connPrewarm.waited}` : 'no stats'}`);
  // P7-313: the background builds around the trip (the kitchen's, started by M02 in the den, can still run at the trip's
  // start), on the trip's clock, each with its longest stretches between slices, and where the start's longest gap fell.
  const bl = D.region('buildLog') || [];
  const rel = (w) => (typeof w === 'number' ? Math.round(w - w1) : null);
  note(`trip start's longest gap ${startGap} ms in the frame ending at ${gapFrame.t ?? '?'} ms; background builds: ${bl.map((b) => `${b.id} start ${rel(b.start)} imported ${rel(b.imported)} built ${rel(b.built)} [${b.gaps.slice(0, 5).map((g) => `${rel(g.w)}+${g.ms} ${g.at}`).join('; ')}]`).join(' | ') || 'none'}`);
  note(`trip frames with a main thread gap over 15 ms (end ms+gap, region): ${frames.filter((f) => f.lag > 15).map((f) => `${f.t}+${f.lag} ${f.region === 'conn_den_kitchen' ? 'conn' : f.region}`).join(', ') || 'none'}; start window ends at ${startFrames.length ? startFrames[startFrames.length - 1].t : '?'} ms`);
  const startOutside = startGap >= 100 && !!pl && pl.phase === 'first use' && pl.made === 0 && typeof connPrewarm.waited === 'number' && connPrewarm.waited < 600 && pl.ms >= startGap - 15 && firstUseMs >= 0.8 * startGap && gapFrame.cpuMs !== null && gapFrame.cpuMs <= 50;
  if (startGap >= 100 && !startOutside) return { ok: false, reason: `the trip start blocked the main thread for ${startGap} ms (limit 100)`, log };
  if (startOutside) note(`trip start gap ${startGap} ms is one first use call of a linked program (${firstUseMs} ms): the wait was outside the page`);
  if (hand.dt > HANDOVER_MS) {
    // Over the limit counts against the page unless the logs show the time went elsewhere: the page's own work and its GPU
    // ms each under half the limit, nothing made or first drawn. Then the process or the GPU was taken by something else
    // (a machine at load 40 to 100 gave one 129 ms frame in 15), which is reported in the summary, not hidden.
    const outside = own !== null && own <= HANDOVER_MS / 2 && typeof handGpu === 'number' && handGpu <= HANDOVER_MS / 2 && hand.fresh === 0 && hand.made.length === 0;
    if (!outside) return { ok: false, reason: `the hand over to the kitchen took a ${hand.dt} ms frame (limit ${HANDOVER_MS}; page work ${own ?? '?'} ms, GPU ${handGpu} ms, gap ${hand.lag} ms, first draws ${hand.fresh})`, log };
    note(`hand over frame over ${HANDOVER_MS} ms with the page's own work at ${own} ms and GPU ${handGpu} ms: the rest of the ${hand.dt} ms was outside the page`);
  }
  const worst = Math.max(rec.longestBlackMs, rec2.longestBlackMs);
  note(`longest plain black over the M01 to M02 change: ${worst} ms`);
  return { ok: true, log, summary: { longestBlackMs: worst, framesBlackMs: Math.max(byFrames.longestMs, byFrames2.longestMs), nextToControlMs: controlMs, pipeMs: travelMs, pipeBlackMs: rec2.longestBlackMs, handOverFrameMs: hand.dt, handOverPageMs: own, handOverGpuMs: handGpu, handOverOutside: hand.dt > HANDOVER_MS, swapMs: conn.last?.swapMs ?? null, stepAheadMs: ahead, firstKitchenFrameMs: firstMs, tripStartGapMs: startGap, tripStartWorstMs: startWorst.dt, tripStartOutside: startOutside } };
} catch (e) {
  return await fail(String(e && e.message ? e.message : e));
}
