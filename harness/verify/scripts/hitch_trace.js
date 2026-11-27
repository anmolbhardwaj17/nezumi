// P7-346: the hitch trace (Anmol: "the game starts to lag after a while, then it smooths, then it starts hanging again").
// Page side async function body (window.__nezumi only), run by harness/bin/hitchtrace.mjs (the long trace, 10 min) and by
// the scenarios hitch_phone_low / hitch_desktop_medium (gate) and hitch_quick (quick). NOT lockstep: real play at time
// scale 1, frame times on the wall clock.
// The route is memory_soak_phone's (den > kitchen > arcade > back alley > rooftops > back alley > storm drains > den), each
// stop played for `dwell` wall seconds with the rat pushed about (real CDP touches on a touch page, real keys on desktop).
// Per frame: the rAF interval, the JS heap (performance.memory), the game's frame trace (CPU parts, three's program,
// texture and geometry counts, event handler ms), plus long tasks and long animation frames (their top script). Region
// changes are load windows: a frame inside one is a load frame, judged apart.
// Judge (cfg.judge): FAILS when, outside load windows, frames over 50 ms per minute exceed `lim.over50PerMin`, or any frame
// is over `lim.worst` ms (150). Load frames are only listed. Returns the per frame arrays when cfg.keep (hitchtrace.mjs).
// Options: window.__hitch = {seconds, dwell, judge, keep, lim: {over50PerMin, worst}, stops: <route length>, mission}.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = Object.assign({ seconds: 600, dwell: 40, judge: true, keep: false, stops: 0, mission: null, variant: { time: 'night', weather: 'rain' } }, window.__hitch || {});
const lim = Object.assign({ over50PerMin: 6, worst: 150 }, cfg.lim || {});
const log = [];
window.__scriptLog = log;
const fail = (reason, extra) => ({ ok: false, reason, log, ...(extra || {}) });
const R = (op, ...a) => window.__realInput(op, ...a);
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const ui = () => D.ui('state');
const mark = (label) => window.__sim.progress && window.__sim.progress(label);
const touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
const wallNow = () => performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the recorder: typed arrays, no allocation per frame (it must not make the garbage it looks for).
const CAP = Math.ceil((cfg.seconds + 240) * 75);
const fw = new Float64Array(CAP); // rAF time stamp
const fh = new Float32Array(CAP); // heap MB (performance.memory.usedJSHeapSize)
// P7-356: how much of the last drawn frame the full screen covers hid (x1000): a stall under a cover (the held frame of a
// swap, the loading screen, the black fade) is not seen as a stall.
const fc = new Uint16Array(CAP);
let fn = 0;
let rec = true;
const mem = performance.memory;
const tick = (ts) => {
  if (fn < CAP) {
    fw[fn] = ts;
    fh[fn] = mem ? mem.usedJSHeapSize / 1048576 : 0;
    fc[fn] = Math.round((window.__coverLast || 0) * 1000);
    fn++;
  }
  if (rec) requestAnimationFrame(tick);
};
const longTasks = [];
const loafs = [];
const obs = [];
try {
  const o = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push([Math.round(e.startTime), Math.round(e.duration)]); });
  o.observe({ type: 'longtask', buffered: false });
  obs.push(o);
} catch { /* none */ }
try {
  const o = new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      const top = (e.scripts || []).slice().sort((x, y) => y.duration - x.duration)[0];
      loafs.push({ a: Math.round(e.startTime), d: Math.round(e.duration), blk: Math.round(e.blockingDuration || 0), render: e.renderStart ? Math.round(e.startTime + e.duration - e.renderStart) : 0, style: e.styleAndLayoutStart ? Math.round(e.startTime + e.duration - e.styleAndLayoutStart) : 0, top: top ? `${(top.invoker || top.name || '?').slice(0, 50)} ${(top.sourceFunctionName || '').slice(0, 30)}@${top.sourceCharPosition ?? ''} ${Math.round(top.duration)}` : '' });
    }
  });
  o.observe({ type: 'long-animation-frame', buffered: false });
  obs.push(o);
} catch { /* none */ }
// The game's frame trace (P7-305): drained every few seconds (it keeps at most 3000 frames).
const ft = [];
const drainTrace = () => {
  const t = D.region('frameTrace', { on: true }) || [];
  for (const e of t) ft.push(e);
};
const loads = []; // [a, b, label] wall windows of region changes and mission loads
const loadWin = async (label, fnc) => {
  const a = wallNow();
  try { return await fnc(); } finally { loads.push([a, wallNow() + 400, label]); }
};

// ---- input: a stick drag (touch) or held keys (desktop) that walk the rat in loops, with a look now and then.
let touchedOnce = false;
const touchOn = async () => {
  await R('touchStart', 9, W() * 0.7, H() * 0.5);
  await S.frames(2);
  await R('touchEnd', 9);
  await S.frames(3);
  touchedOnce = true;
};
const dwell = async (sec, label) => {
  const w0 = wallNow();
  let i = 0;
  let next = 0;
  if (touch) {
    if (!touchedOnce) await touchOn();
    const ox = W() * 0.18;
    const oy = H() * 0.68;
    await R('touchStart', 1, ox, oy);
    while (wallNow() - w0 < sec * 1000) {
      const a = (i++ / 40) * Math.PI * 2;
      await R('touchMove', 1, ox + Math.sin(a) * 40, oy - Math.cos(a) * 40);
      if (i % 25 === 0) {
        await R('touchStart', 2, W() * 0.65, H() * 0.4);
        await R('touchMove', 2, W() * 0.65 + 60, H() * 0.4);
        await R('touchEnd', 2);
      }
      await sleep(50);
      if (wallNow() > next) { mark(`dwell ${label} ${Math.round((wallNow() - w0) / 1000)}/${sec} s`); next = wallNow() + 5000; drainTrace(); }
    }
    await R('touchEnd', 1);
  } else {
    const keys = ['KeyA', 'KeyD'];
    await R('keyDown', 'KeyW');
    while (wallNow() - w0 < sec * 1000) {
      const k = keys[i++ % 2];
      await R('keyDown', k);
      await sleep(700);
      await R('keyUp', k);
      await sleep(500);
      if (i % 6 === 0) { await R('keyDown', 'Space'); await sleep(60); await R('keyUp', 'Space'); }
      if (wallNow() > next) { mark(`dwell ${label} ${Math.round((wallNow() - w0) / 1000)}/${sec} s`); next = wallNow() + 5000; drainTrace(); }
    }
    await R('keyUp', 'KeyW');
  }
  await S.frames(2);
};

const ROUTE = [
  ['kitchen_pipe', 'ramen_kitchen', 'ramen_kitchen'],
  ['noren_doorway', 'shotengai', 'shotengai'],
  ['alley_mouth', 'back_alley', 'back_alley'],
  ['roof_ladder', 'rooftops', 'rooftops'],
  ['ladder_top', 'back_alley', 'back_alley'],
  ['drain_entrance', 'storm_drains', 'storm_drains'],
  ['entrance_grate', 'den', 'den'],
];
const stopsDone = [];
// P7-356: what each trip did (the connector record and its wall clock marks, the last swap's stages, the background
// builds' longest stretches between slices), on the trace clock (ms after start).
const trips = [];
const tripInfo = (label, a) => {
  const c = D.region('connector') || {};
  const t0 = typeof c.marksAt === 'number' ? c.marksAt - start : null;
  const prof = D.region('loadProfile');
  const builds = (D.region('buildLog') || []).filter((b) => b.start >= a - 1000).map((b) => ({ id: b.id, start: Math.round(b.start - start), imported: b.imported != null ? Math.round(b.imported - start) : null, built: b.built != null ? Math.round(b.built - start) : null, gaps: (b.gaps || []).slice(0, 5).map((g) => ({ ms: g.ms, at: String(g.at).slice(0, 90), w: Math.round(g.w - start) })) }));
  return { label, last: c.last || null, marks: t0 == null ? [] : (c.marks || []).map(([k, ms]) => [k, Math.round(t0 + ms)]), prewarm: c.prewarm ? { ms: c.prewarm.ms, longest: c.prewarm.longest, slowUpload: c.prewarm.slowUpload } : null, prof: prof ? Object.fromEntries(Object.entries(prof).filter(([k]) => k !== 'after')) : null, after: prof && prof.after ? { poses: prof.after.poses, steps: prof.after.steps } : null, builds, disposal: c.disposal ?? null };
};
const inPlay = () => ui().screen === 'play' && D.ui('transition').phase === 'play' && !(ui().loading && ui().loading.visible);

let start = 0;
const hostLoad = async () => (window.__hostLoad ? window.__hostLoad().catch(() => null) : null);
const load0 = await hostLoad();
try {
  D.timeScale(1);
  await loadWin('den', async () => {
    await D.loadRegion('den', cfg.variant);
    await S.frames(10);
  });
  if (cfg.mission) {
    await loadWin(`mission ${cfg.mission}`, async () => {
      await D.startMission(cfg.mission, { checkpoint: 1 });
      await S.until(`${cfg.mission} in play`, () => inPlay() && D.mission('state').status === 'running', 60, { wallMs: 120000 });
    });
  }
  if (window.__hitchProf) await window.__hitchProf(true);
  // cfg.churn: which materials look their program up again during play (region('programChurn'), P7-346).
  if (cfg.churn) D.region('programChurn', { on: true });
  D.region('frameTrace', { on: true });
  requestAnimationFrame(tick);
  start = wallNow();
  if (window.__hitchMark) window.__hitchMark();
  log.push(`viewport ${W()}x${H()} dpr ${devicePixelRatio} touch ${touch} quality ${new URLSearchParams(location.search).get('quality') || 'default'} throttle ${window.__cpuThrottle || 1} precise heap ${mem ? 'yes' : 'no'}`);
  await dwell(Math.min(cfg.dwell, cfg.seconds), 'den');
  stopsDone.push('den');
  let k = 0;
  while (wallNow() - start < cfg.seconds * 1000 && (!cfg.stops || stopsDone.length < cfg.stops)) {
    if (cfg.mission) {
      await dwell(cfg.dwell, cfg.mission);
      stopsDone.push(cfg.mission);
      continue;
    }
    const [via, to, label] = ROUTE[k++ % ROUTE.length];
    const tripA = wallNow();
    await loadWin(label, async () => {
      const r = await D.region('travel', { via, to });
      if (!r || r.to !== to || D.state().region !== to) throw new Error(`travel ${via} to ${to} failed (got ${JSON.stringify(r)}, in ${D.state().region})`);
      if (ui().screen !== 'play') await S.until('play after the trip', () => ui().screen === 'play', 20, { wallMs: 30000 }).catch(() => null);
      await S.frames(5);
    });
    trips.push({ ...tripInfo(label, tripA), a: Math.round(tripA - start), arrived: Math.round(wallNow() - start) });
    mark(`stop ${stopsDone.length} ${label}`);
    const left = cfg.seconds - (wallNow() - start) / 1000;
    await dwell(Math.max(5, Math.min(cfg.dwell, left)), label);
    stopsDone.push(label);
  }
} catch (e) {
  rec = false;
  return fail(String(e && e.message ? e.message : e));
}
rec = false;
const churn = cfg.churn ? D.region('programChurn', { on: false }) : null;
if (window.__hitchProf) await window.__hitchProf(false);
drainTrace();
D.region('frameTrace', { on: false });
for (const o of obs) try { o.disconnect(); } catch { /* none */ }
const events = (D.events() || []).filter((e) => typeof e.w === 'number' && e.w >= start).map((e) => [e.w, e.type]);

// ---- frames: interval i ends at fw[i] (from fw[i-1]).
const N = fn;
const inLoad = (w) => loads.some(([a, b]) => w >= a && w <= b);
const ms = [];
const loadFlag = [];
for (let i = 1; i < N; i++) {
  ms.push(fw[i] - fw[i - 1]);
  loadFlag.push(inLoad(fw[i]) || inLoad(fw[i - 1]) ? 1 : 0);
}
const playMs = ms.filter((_, i) => !loadFlag[i]);
const sorted = [...playMs].sort((a, b) => a - b);
const pct = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0);
const playSec = playMs.reduce((a, b) => a + b, 0) / 1000;
const over50 = playMs.filter((x) => x > 50).length;
const over33 = playMs.filter((x) => x > 33.4).length;
const worst = sorted.length ? sorted[sorted.length - 1] : 0;
const loadWorst = Math.max(0, ...ms.filter((_, i) => loadFlag[i]));
// P7-356: a stall is hidden when the frame shown through it (the last drawn one) and the next were both covered.
const covered = (i) => fc[i - 1] >= 980 && fc[i] >= 980;
let uncoveredWorst = 0;
for (let i = 1; i < N; i++) if (!covered(i)) uncoveredWorst = Math.max(uncoveredWorst, fw[i] - fw[i - 1]);
// The 10 s after each arrival (the trip's travel resolved): frames over 50 and 33 ms and the worst.
let post50 = 0;
let post33 = 0;
let postWorst = 0;
for (const t of trips) {
  const arr = start + t.arrived;
  for (let i = 1; i < N; i++) {
    if (fw[i] <= arr || fw[i] > arr + 10000) continue;
    const d = fw[i] - fw[i - 1];
    if (d > 50) post50++;
    if (d > 33.4) post33++;
    postWorst = Math.max(postWorst, d);
  }
}
const r1 = (v) => Math.round(v * 10) / 10;
const summary = {
  frames: N, playFrames: playMs.length, playSec: r1(playSec), p50: r1(pct(50)), p95: r1(pct(95)), p99: r1(pct(99)),
  over50, over50PerMin: r1(over50 / Math.max(1e-6, playSec / 60)), over33PerMin: r1(over33 / Math.max(1e-6, playSec / 60)), worst: r1(worst), loadWorst: r1(loadWorst),
  loads: loads.length, stops: stopsDone.length, longTasks: longTasks.length,
  uncoveredWorst: r1(uncoveredWorst), post50, post33, postWorst: r1(postWorst),
};
log.push(`frames ${N} (play ${playMs.length}, ${summary.playSec} s): p50 ${summary.p50} p95 ${summary.p95} p99 ${summary.p99} ms; over 50 ms: ${over50} (${summary.over50PerMin}/min), over 33 ms ${summary.over33PerMin}/min; worst ${summary.worst} ms outside loads, ${summary.loadWorst} ms in loads; ${loads.length} loads, ${longTasks.length} long tasks`);

// The play frames over 50 ms with what ran in them (the game's trace entry ending in the interval, events, long frames).
const ftAt = (a, b) => ft.filter((e) => e.w > a && e.w <= b + 1);
const slow = [];
for (let i = 1; i < N && slow.length < 400; i++) {
  const d = fw[i] - fw[i - 1];
  if (d <= 50) continue;
  const a = fw[i - 1];
  const b = fw[i];
  const tr = ftAt(a, b);
  const prev = ft.filter((e) => e.w <= a).slice(-1)[0];
  const e0 = tr[0];
  const parts = e0 ? Object.entries(e0.parts).filter(([, v]) => v > 4).map(([k2, v]) => `${k2} ${r1(v)}`).join(' ') : '';
  const dProg = e0 && prev ? e0.prog - prev.prog : 0;
  const dTex = e0 && prev ? e0.tex - prev.tex : 0;
  const dGeo = e0 && prev ? e0.geo - prev.geo : 0;
  const lf = loafs.find((l) => l.a < b && l.a + l.d > a);
  const ev = events.filter(([w]) => w > a - 1 && w <= b).map(([, t]) => t);
  slow.push({ at: r1((b - start) / 1000), ms: r1(d), load: loadFlag[i - 1] ? 1 : 0, cov: covered(i) ? 1 : 0, cpu: e0 ? r1(e0.ms) : null, parts, dProg, dTex, dGeo, ev: e0 && e0.ev ? e0.ev : undefined, events: ev.length ? [...new Set(ev)].slice(0, 6) : undefined, heap: r1(fh[i]), heapPrev: r1(fh[i - 1]), loaf: lf ? `${lf.d} ms blk ${lf.blk} render ${lf.render} style ${lf.style} ${lf.top}` : undefined });
}
// Per 10 s window: frames, p50, over 33 and 50 ms (the waves), heap max and the drop (a GC), CPU ms mean.
const windows = [];
for (let s0 = start; s0 < (N ? fw[N - 1] : start); s0 += 10000) {
  const idx = [];
  for (let i = 1; i < N; i++) if (fw[i] >= s0 && fw[i] < s0 + 10000) idx.push(i);
  if (!idx.length) continue;
  const d = idx.map((i) => fw[i] - fw[i - 1]).sort((a, b) => a - b);
  const hs = idx.map((i) => fh[i]);
  const cp = ftAt(s0, s0 + 10000).map((e) => e.ms);
  windows.push({ t: Math.round((s0 - start) / 1000), n: idx.length, p50: r1(d[d.length >> 1]), p99: r1(d[Math.floor(d.length * 0.99)]), o33: d.filter((x) => x > 33.4).length, o50: d.filter((x) => x > 50).length, max: r1(d[d.length - 1]), load: idx.some((i) => loadFlag[i - 1]) ? 1 : 0, heapMax: r1(Math.max(...hs)), heapMin: r1(Math.min(...hs)), cpu: cp.length ? r1(cp.reduce((x, y) => x + y, 0) / cp.length) : null });
}
log.push('t(s)  frames  p50  p99  >33  >50  max   heap min..max  cpu  load');
for (const w of windows) log.push(`${String(w.t).padStart(4)} ${String(w.n).padStart(6)} ${String(w.p50).padStart(5)} ${String(w.p99).padStart(5)} ${String(w.o33).padStart(4)} ${String(w.o50).padStart(4)} ${String(w.max).padStart(6)}  ${w.heapMin}..${w.heapMax}  ${w.cpu}  ${w.load ? 'L' : ''}`);
for (const s of slow.filter((x) => !x.load).slice(0, 40)) log.push(`slow ${s.at}s ${s.ms}ms cpu ${s.cpu} [${s.parts}] prog+${s.dProg} tex+${s.dTex} geo${s.dGeo >= 0 ? '+' : ''}${s.dGeo} heap ${s.heapPrev}->${s.heap}${s.ev ? ` ev ${JSON.stringify(s.ev)}` : ''}${s.events ? ` events ${s.events.join(',')}` : ''}${s.loaf ? ` loaf ${s.loaf}` : ''}`);

const out = { ok: true, log, summary, windows, slow, start, loads: loads.map(([a, b, l]) => [r1(a - start), r1(b - start), l]), trips, ...(churn ? { churn } : {}) };
if (cfg.keep) {
  out.frames = { w: Array.from(fw.subarray(0, N), (v) => r1(v - start)), heap: Array.from(fh.subarray(0, N), r1), cov: Array.from(fc.subarray(0, N), (v) => v / 1000) };
  out.trace = ft.map((e) => ({ w: r1(e.w - start), ms: r1(e.ms), parts: e.parts, prog: e.prog, tex: e.tex, geo: e.geo, ev: e.ev }));
  out.longTasks = longTasks.map(([a, d]) => [r1(a - start), d]);
  out.loafs = loafs.map((l) => ({ ...l, a: r1(l.a - start) }));
  out.events = events.map(([w, t]) => [r1(w - start), t]);
}
const load1 = await hostLoad();
out.hostLoad = { start: load0, end: load1 };
log.push(`machine load: ${load0 ? load0.avg1 : '?'} at the start, ${load1 ? load1.avg1 : '?'} at the end (${load0 ? load0.cores : '?'} cores)`);
// The perf gate's rule (perfgate.mjs LOAD_PER_CORE_MAX): on a loaded machine a frame time fail is not judged.
const loaded = !!((load0 && load0.loaded) || (load1 && load1.loaded));
if (cfg.judge) {
  const problems = [];
  if (summary.over50PerMin > lim.over50PerMin) problems.push(`${summary.over50PerMin} frames over 50 ms per minute outside loads (limit ${lim.over50PerMin})`);
  if (summary.worst > lim.worst) {
    const w = slow.filter((x) => !x.load).sort((a, b) => b.ms - a.ms)[0];
    problems.push(`a ${summary.worst} ms frame outside loads (limit ${lim.worst})${w ? ` at ${w.at} s: cpu ${w.cpu} [${w.parts}] prog+${w.dProg} tex+${w.dTex}${w.loaf ? ` loaf ${w.loaf}` : ''}` : ''}`);
  }
  if (problems.length && loaded) {
    log.push(`NOT JUDGED (loaded machine): ${problems.join(' || ')}`);
    return { ...out, notJudged: true };
  }
  if (problems.length) return { ...out, ok: false, reason: problems.join(' || ') };
}
return out;
