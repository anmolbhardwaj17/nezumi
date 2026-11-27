#!/usr/bin/env node
// P7-346: the hitch trace. Anmol: "the game starts to lag after a while, then it smooths, then it starts hanging again".
// Plays the built game for a long session (the memory soak's route, real time, the rat pushed about) at a phone or desktop
// setting and records every frame: the rAF interval, the JS heap, the game's frame trace (CPU parts, three's program,
// texture and geometry counts), long tasks and long animation frames, game events, and the main thread's garbage
// collections (CDP tracing, disabled-by-default-v8.gc). Prints the per 10 s waves and names the cause of each slow frame
// (over 50 ms): gc, program (a shader link), texture (an upload), cpu:<part> (the game's own work), or outside (time not in
// the game's frame: GPU, compositor, a task outside the frame). The machine load is recorded with the trace (another
// project shares the machine: a trace with a 1 min load over 15 should be taken again).
//
//   node harness/bin/hitchtrace.mjs --profile phone_low [--seconds 600] [--throttle 4] [--name before] [--no-build]
//   profiles: phone_low, phone_medium (844x390 touch DPR 2), desktop_medium (1280x720 DPR 1); --dwell <s> per stop.
// Writes harness/reports/hitch/<profile>_<name>.json (summary, waves, slow frames, causes, gc, load) and prints the summary.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, cliArgs } from './lib.mjs';
import { launch, openPage, waitReady, runStep, startServer, npmRun } from './browser.mjs';

const USAGE = 'node harness/bin/hitchtrace.mjs --profile phone_low|phone_medium|desktop_medium [--seconds 600] [--dwell 40] [--throttle 4] [--name before] [--no-build] [--mission M01] [--alloc] [--cpu] [--churn] [--stops n] [--dist <dir>]';
// --alloc: a sampling heap profile over the trace (garbage included): the top allocation sites by bytes. --cpu: a CPU
// profile, the top functions by self time. Both name functions only on an unminified build (npx vite build --minify false).
const args = cliArgs(process.argv.slice(2), ['profile', 'seconds', 'dwell', 'throttle', 'name', 'no-build', 'mission', 'alloc', 'cpu', 'stops', 'churn', 'dist', 'save-baseline', 'help'], USAGE);
if (args.help) { console.log(USAGE); process.exit(0); }
const PROFILES = {
  phone_low: { width: 844, height: 390, dpr: 2, touch: true, quality: 'low' },
  phone_medium: { width: 844, height: 390, dpr: 2, touch: true, quality: 'medium' },
  desktop_medium: { width: 1280, height: 720, dpr: 1, touch: false, quality: 'medium' },
};
const profName = String(args.profile || 'phone_low');
const prof = PROFILES[profName];
if (!prof) { console.error(`unknown profile ${profName}\n${USAGE}`); process.exit(2); }
const seconds = Number(args.seconds) || 600;
const dwell = Number(args.dwell) || 40;
const throttle = Number(args.throttle) || 1;
const name = String(args.name || 'trace');
const outDir = path.join(ROOT, 'harness', 'reports', 'hitch');
fs.mkdirSync(outDir, { recursive: true });

const loadNow = () => Math.round(os.loadavg()[0] * 100) / 100;
if (!args['no-build'] && !args.dist) {
  const b = npmRun('build', { timeoutMs: 900000 });
  if (!b.ok) { console.error(b.tail); process.exit(1); }
}
// P7-361: --dist <dir> traces another build (back to back A/B with a copy of the older dist; implies --no-build).
const server = await startServer(args.dist ? { dist: String(args.dist) } : {});
const { browser, gl } = await launch({ extraArgs: ['--enable-precise-memory-info'] });
const loadSamples = [];
const loadTimer = setInterval(() => loadSamples.push(loadNow()), 10000);
loadSamples.push(loadNow());
let result = null;
const gcEvents = [];
let syncTs = null;
let mainTid = null;
let heapTimer = null;
let allocTop = null;
let allocTotalMB = null;
let cpuTop = null;
let cpuIncl = null;
let cpuBusyMs = null;
const heapSamples = []; // [page ms, used MB]
try {
  const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${prof.quality}`, prof);
  const ready = await waitReady(page, 90000);
  if (!ready.ok) throw new Error(`not ready: ${ready.reason}`);
  const ctx = { page, shotsDir: outDir, shots: [], perf: null };
  if (throttle > 1) {
    const r = await runStep(ctx, { cpuThrottle: throttle });
    if (!r.ok) throw new Error(r.error);
  }
  // GC events of the page (CDP tracing): the V8 GC scopes and the user timing mark that ties the trace clock to the page's.
  const cdp = await page.context().newCDPSession(page);
  const keep = (e) => (e.cat === 'blink.user_timing' && e.name === 'hitch_start') || /^V8\.GC_(SCAVENGER|MARK_COMPACTOR|MINOR_MARK_SWEEPER|MINOR_MS|MC_INCREMENTAL|MC_INCREMENTAL_START|MC_INCREMENTAL_FINALIZE|HEAP_ENSURE_SWEEPING_COMPLETED|TIME_TO_SAFEPOINT)$/.test(e.name);
  cdp.on('Tracing.dataCollected', (m) => { for (const e of m.value) if (keep(e)) gcEvents.push(e); });
  const done = new Promise((r) => cdp.on('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordContinuously', includedCategories: ['disabled-by-default-v8.gc', 'blink.user_timing'] } });
  await page.evaluate((c) => {
    window.__hitch = c;
    // The page's start mark: the script's `start` is the first frame after it; hitchtrace ties the GC clock to this mark.
    let once = false;
    window.__hitchMark = () => { if (!once) { once = true; window.__hitchMarkAt = performance.now(); performance.mark('hitch_start'); } };
  }, { seconds, dwell, judge: false, keep: true, stops: Number(args.stops) || 0, ...(args.mission ? { mission: String(args.mission) } : {}), ...(args.churn ? { churn: true } : {}) });
  // The JS heap (no forced GC) every 250 ms through CDP: the saw tooth of garbage made and collected.
  const heapCdp = await page.context().newCDPSession(page);
  const origin = await page.evaluate(() => performance.timeOrigin);
  heapTimer = setInterval(() => {
    const t = Date.now();
    heapCdp.send('Runtime.getHeapUsage').then((h) => heapSamples.push([t - origin, Math.round((h.usedSize / 1048576) * 10) / 10])).catch(() => {});
  }, 250);
  async function stopProfilers() {
    if (args.alloc) {
      const { profile } = await cdp.send('HeapProfiler.stopSampling');
      const by = new Map();
      let total = 0;
      const walk = (n, stack) => {
        const f = n.callFrame;
        const key = `${f.functionName || '(anon)'} ${String(f.url).split('/').pop()}:${f.lineNumber + 1}`;
        const self = n.selfSize || 0;
        total += self;
        if (self) {
          const e = by.get(key) || { bytes: 0, from: new Map() };
          e.bytes += self;
          const caller = stack.slice(-3).join(' < ');
          e.from.set(caller, (e.from.get(caller) || 0) + self);
          by.set(key, e);
        }
        for (const c of n.children || []) walk(c, [...stack, f.functionName || '(anon)']);
      };
      walk(profile.head, []);
      allocTop = [...by.entries()].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 40).map(([k, e]) => ({ site: k, MB: Math.round((e.bytes / 1048576) * 10) / 10, pct: Math.round((e.bytes / total) * 1000) / 10, from: [...e.from.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => c) }));
      allocTotalMB = Math.round((total / 1048576) * 10) / 10;
    }
    if (args.cpu) {
      const { profile } = await cdp.send('Profiler.stop');
      const self = new Map();
      const dts = profile.timeDeltas || [];
      const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      let tot = 0;
      profile.samples.forEach((id, i) => {
        const n = byId.get(id);
        const f = n.callFrame;
        const key = `${f.functionName || '(anon)'} ${String(f.url).split('/').pop()}:${f.lineNumber + 1}`;
        const d = dts[i] || 0;
        tot += d;
        self.set(key, (self.get(key) || 0) + d);
      });
      cpuTop = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, us]) => ({ fn: k, ms: Math.round(us / 1000), pct: Math.round((us / tot) * 1000) / 10 }));
      // Inclusive time per function (each function once per sample, however deep it recurses).
      const parent = new Map();
      for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
      const incl = new Map();
      let busy = 0;
      profile.samples.forEach((id, i) => {
        const d = dts[i] || 0;
        const seen = new Set();
        const leaf = byId.get(id).callFrame.functionName;
        if (leaf !== '(idle)' && leaf !== '(program)') busy += d;
        for (let q = id; q !== undefined; q = parent.get(q)) {
          const f = byId.get(q).callFrame;
          const key = `${f.functionName || '(anon)'} ${String(f.url).split('/').pop()}:${f.lineNumber + 1}`;
          if (seen.has(key)) continue;
          seen.add(key);
          incl.set(key, (incl.get(key) || 0) + d);
        }
      });
      cpuIncl = [...incl.entries()].filter(([k]) => !/^\((root|program|idle)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 80).map(([k, us]) => ({ fn: k, ms: Math.round(us / 1000), pctBusy: Math.round((us / Math.max(1, busy)) * 1000) / 10 }));
      cpuBusyMs = Math.round(busy / 1000);
    }
  }
  // The profilers run over the played part only (the script calls __hitchProf(true) after its first load, false at the end).
  let profiling = false;
  await page.exposeFunction('__hitchProf', async (on) => {
    if (on && !profiling) {
      profiling = true;
      if (args.alloc) {
        await cdp.send('HeapProfiler.enable');
        await cdp.send('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      }
      if (args.cpu) {
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
        await cdp.send('Profiler.start');
      }
    } else if (!on && profiling) {
      profiling = false;
      await stopProfilers();
    }
    return true;
  });
  console.log(`hitchtrace ${profName} ${seconds} s throttle ${throttle}x, load ${loadNow()} on ${os.cpus().length} cores, GPU ${gl.renderer}`);
  const step = await runStep(ctx, { script: 'harness/verify/scripts/hitch_trace.js', timeout: (seconds + 400) * 1000, stallMs: 240000 });
  result = step.value || ctx.scriptResult;
  if (!step.ok) console.log(`script: ${step.error}`);
  clearInterval(heapTimer);
  if (profiling) await stopProfilers();
  const markAt = await page.evaluate(() => window.__hitchMarkAt ?? null).catch(() => null);
  await cdp.send('Tracing.end');
  await Promise.race([done, new Promise((r) => setTimeout(r, 30000))]);
  const m = gcEvents.find((e) => e.name === 'hitch_start');
  if (m && markAt != null) { syncTs = m.ts / 1000 - markAt; mainTid = m.tid; }
  if (log.errors.length) console.log(`console errors: ${log.errors.slice(0, 3).map((e) => e.text).join(' | ')}`);
} finally {
  clearInterval(loadTimer);
  clearInterval(heapTimer);
  loadSamples.push(loadNow());
  await browser.close().catch(() => {});
  await server.close();
}
if (!result || !result.summary) { console.error(`no trace: ${result && result.reason}`); if (result && result.log) console.error(result.log.slice(-8).join('\n')); process.exit(1); }

// ---- GC on the page's main thread, on the page clock relative to the script's start (ms).
const r1 = (v) => Math.round(v * 10) / 10;
const gc = [];
if (syncTs != null) {
  const pageStart = result.start;
  const evs = gcEvents.filter((e) => e.tid === mainTid && e.name !== 'hitch_start' && (e.ph === 'X' || e.ph === 'B' || e.ph === 'E'));
  // Complete events, and B/E pairs folded into spans; nested scopes are dropped (only top level spans count).
  const spans = [];
  const open = new Map();
  for (const e of evs.sort((a, b) => a.ts - b.ts)) {
    if (e.ph === 'X') spans.push({ a: e.ts, b: e.ts + (e.dur || 0), n: e.name });
    else if (e.ph === 'B') open.set(e.name, e.ts);
    else if (open.has(e.name)) { spans.push({ a: open.get(e.name), b: e.ts, n: e.name }); open.delete(e.name); }
  }
  spans.sort((x, y) => x.a - y.a || y.b - x.b);
  let endTop = -Infinity;
  for (const s of spans) {
    if (s.a < endTop) continue;
    endTop = s.b;
    gc.push({ a: r1(s.a / 1000 - syncTs - pageStart), ms: r1((s.b - s.a) / 1000), n: s.n.replace(/^V8\.GC_/, '') });
  }
}
const gcIn = (a, b) => gc.filter((g) => g.a < b && g.a + g.ms > a).reduce((s, g) => s + Math.min(b, g.a + g.ms) - Math.max(a, g.a), 0);

// ---- causes of the slow play frames (over 50 ms, outside loads).
const fr = result.frames.w;
const causes = {};
const slowAll = [];
for (let i = 1; i < fr.length; i++) {
  const d = fr[i] - fr[i - 1];
  if (d <= 50) continue;
  const a = fr[i - 1];
  const b = fr[i];
  const load = result.loads.some(([x, y]) => (b >= x && b <= y) || (a >= x && a <= y));
  const tr = result.trace.find((e) => e.w > a && e.w <= b + 1);
  const prev = [...result.trace].reverse().find((e) => e.w <= a);
  const g = gcIn(a, b);
  const dProg = tr && prev ? tr.prog - prev.prog : 0;
  const dTex = tr && prev ? tr.tex - prev.tex : 0;
  const cpu = tr ? tr.ms : 0;
  const topPart = tr ? Object.entries(tr.parts).sort((x, y) => y[1] - x[1])[0] : null;
  let cause;
  if (g >= Math.max(15, (d - 16.7) * 0.4)) cause = 'gc';
  else if (dProg > 0) cause = 'program';
  else if (dTex > 0) cause = 'texture';
  else if (cpu >= Math.max(25, (d - 16.7) * 0.5) && topPart) cause = `cpu:${topPart[0]}`;
  else cause = 'outside';
  const cv = result.frames.cov;
  const row = { at: r1(b / 1000), ms: r1(d), load, cov: cv && cv[i - 1] >= 0.98 && cv[i] >= 0.98 ? 1 : 0, cause, cpu: r1(cpu), gc: r1(g), parts: tr ? Object.entries(tr.parts).filter(([, v]) => v > 3).map(([k, v]) => `${k} ${r1(v)}`).join(' ') : '', dProg, dTex, ev: tr && tr.ev ? tr.ev : undefined };
  slowAll.push(row);
  if (!load) causes[cause] = (causes[cause] || 0) + 1;
}
const gcPlay = gc.filter((g) => !result.loads.some(([x, y]) => g.a >= x && g.a <= y));
const gcSum = { count: gc.length, totalMs: r1(gc.reduce((s, g) => s + g.ms, 0)), over10: gc.filter((g) => g.ms > 10).length, over30: gc.filter((g) => g.ms > 30).length, worst: r1(Math.max(0, ...gc.map((g) => g.ms))), byKind: Object.fromEntries([...new Set(gc.map((g) => g.n))].map((n) => [n, { n: gc.filter((g) => g.n === n).length, ms: r1(gc.filter((g) => g.n === n).reduce((s, g) => s + g.ms, 0)), max: r1(Math.max(...gc.filter((g) => g.n === n).map((g) => g.ms))) }])), playOver30: gcPlay.filter((g) => g.ms > 30).length };
// GC ms per 10 s window, beside the waves.
const heapRel = heapSamples.map(([t, mb]) => [t - result.start, mb]);
for (const w of result.windows) {
  const hs = heapRel.filter(([t]) => t >= w.t * 1000 && t < w.t * 1000 + 10000).map(([, mb]) => mb);
  if (hs.length) { w.heapMin = Math.min(...hs); w.heapMax = Math.max(...hs); }
}
// Allocation rate: the sum of the heap's rises between samples, MB per second of the trace.
let rise = 0;
for (let i = 1; i < heapRel.length; i++) rise += Math.max(0, heapRel[i][1] - heapRel[i - 1][1]);
const allocMBs = heapRel.length > 1 ? r1(rise / ((heapRel[heapRel.length - 1][0] - heapRel[0][0]) / 1000)) : null;
for (const w of result.windows) w.gcMs = r1(gc.filter((g) => g.a >= w.t * 1000 && g.a < w.t * 1000 + 10000).reduce((s, g) => s + g.ms, 0));
const load = { start: loadSamples[0], end: loadSamples[loadSamples.length - 1], max: Math.max(...loadSamples), mean: r1(loadSamples.reduce((a, b) => a + b, 0) / loadSamples.length), cores: os.cpus().length };
const report = { profile: profName, setting: prof, seconds, throttle, name, at: new Date().toISOString(), gpu: gl.renderer, load, summary: result.summary, causes, gc: gcSum, allocMBs, allocTotalMB, allocTop, cpuTop, cpuIncl, cpuBusyMs, heap: heapRel, windows: result.windows, slow: slowAll, gcEvents: gc, loads: result.loads, events: result.events, trips: result.trips ?? null, traceAfterTrips: (result.trips || []).map((t) => result.trace.filter((e) => e.w >= t.arrived - 1500 && e.w <= t.arrived + 2500)), loafs: result.loafs, longTasks: result.longTasks, scriptLog: result.log.slice(0, 3), churn: result.churn ?? null, frames: result.frames };
const file = path.join(outDir, `${profName}${throttle > 1 ? `_t${throttle}` : ''}_${name}.json`);
fs.writeFileSync(file, JSON.stringify(report));
const s = result.summary;
console.log(`load avg1 ${load.start} -> ${load.end} (max ${load.max}, mean ${load.mean}) on ${load.cores} cores${load.max > 15 ? '  LOADED: take this trace again' : ''}`);
console.log(`play ${s.playSec} s, ${s.playFrames} frames: p50 ${s.p50} p95 ${s.p95} p99 ${s.p99} ms; over 50 ms ${s.over50} (${s.over50PerMin}/min), over 33 ms ${s.over33PerMin}/min; worst ${s.worst} ms outside loads, ${s.loadWorst} ms in loads (${s.loads} loads)`);
console.log(`gc on the main thread: ${gcSum.count} collections, ${gcSum.totalMs} ms, over 10 ms ${gcSum.over10}, over 30 ms ${gcSum.over30} (in play ${gcSum.playOver30}), worst ${gcSum.worst} ms; ${JSON.stringify(gcSum.byKind)}`);
console.log(`heap rises (garbage made, roughly): ${allocMBs} MB/s`);
console.log(`slow play frames by cause: ${JSON.stringify(causes)}`);
console.log('waves (10 s windows): t  p50  p99  >33  >50  max  gcMs  heap  cpu  L=load');
for (const w of result.windows) console.log(`  ${String(w.t).padStart(4)} ${String(w.p50).padStart(5)} ${String(w.p99).padStart(6)} ${String(w.o33).padStart(4)} ${String(w.o50).padStart(4)} ${String(w.max).padStart(6)} ${String(w.gcMs).padStart(6)}  ${w.heapMin}..${w.heapMax}  ${w.cpu} ${w.load ? 'L' : ''}`);
console.log('worst play frames:');
for (const r of slowAll.filter((x) => !x.load).sort((a, b) => b.ms - a.ms).slice(0, 15)) console.log(`  ${r.at}s ${r.ms} ms ${r.cause} cpu ${r.cpu} gc ${r.gc} [${r.parts}] prog+${r.dProg} tex+${r.dTex}${r.ev ? ` ev ${JSON.stringify(r.ev)}` : ''}`);
if (allocTop) { console.log(`allocation sites (sampled, ${allocTotalMB} MB total incl. garbage):`); for (const a of allocTop.slice(0, 30)) console.log(`  alloc ${String(a.MB).padStart(7)} MB ${String(a.pct).padStart(5)}%  ${a.site}  <- ${a.from[0] || ''}`); }
if (cpuIncl) { console.log(`cpu inclusive (busy ${cpuBusyMs} ms):`); for (const c of cpuIncl.slice(0, 60)) console.log(`  incl ${String(c.ms).padStart(7)} ms ${String(c.pctBusy).padStart(5)}%  ${c.fn}`); }
if (cpuTop) { console.log('cpu self time:'); for (const c of cpuTop.slice(0, 25)) console.log(`  ${String(c.ms).padStart(7)} ms ${String(c.pct).padStart(5)}%  ${c.fn}`); }
if (result.churn) { console.log(`program lookups during play (${result.churn.frames} frames):`); for (const c of result.churn.rows.slice(0, 15)) { console.log(`  ${String(c.calls).padStart(7)}  ${c.material}  ${c.users.join(' | ')}  ${JSON.stringify(c.changed)}`); for (const b of c.bumps ?? []) console.log(`           bump: ${b}`); } }
// P7-356: each trip: its frames (C = under a cover), the GC in it, the connector's marks, the swap's stages, the builds.
if (result.trips && result.trips.length) {
  console.log(`trips: worst uncovered frame anywhere ${s.uncoveredWorst} ms; 10 s after arrivals: over 50 ms ${s.post50}, over 33 ms ${s.post33}, worst ${s.postWorst} ms`);
  for (const t of result.trips) {
    const rows = slowAll.filter((r) => r.at * 1000 >= t.a && r.at * 1000 <= t.arrived + 10000);
    const l = t.last || {};
    console.log(`  trip ${t.label} ${r1(t.a / 1000)}..${r1(t.arrived / 1000)} s: gc ${r1(gcIn(t.a, t.arrived))} ms; entry swap ${l.entrySwapMs ?? '-'} ms, hand over swap ${l.swapMs ?? '-'} ms, step ahead ${l.stepAheadMs ?? '-'}, ready after ${l.readyAfter ?? '-'} s`);
    console.log(`    frames: ${rows.map((r) => `${r.at}s ${r.ms}${r.cov ? 'C' : ''}${r.gc > 5 ? ` gc${r.gc}` : ''}${r.at * 1000 > t.arrived ? ' post' : ''}`).join(', ')}`);
    console.log(`    marks: ${t.marks.map(([k, w]) => `${r1(w / 1000)} ${k}`).join(' | ')}`);
    // P7-448: the last left region's sliced disposal (steps, longest step, total ms) as the trip's record read it.
    if (t.disposal) console.log(`    last left disposal: ${t.disposal.id} ${t.disposal.steps} steps, longest ${t.disposal.longest} ms (${t.disposal.longestAt ?? '?'}), total ${t.disposal.ms} ms`);
    if (t.prof) console.log(`    swap stages: ${Object.entries(t.prof).filter(([, v]) => typeof v !== 'number' || v >= 3).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    if (t.after) console.log(`    first poses: ${(t.after.poses || []).map((p) => JSON.stringify(p)).join(' ')}; first steps: ${(t.after.steps || []).map((p) => JSON.stringify(Object.fromEntries(Object.entries(p).filter(([, v]) => v >= 1)))).join(' ')}`);
    for (const b of t.builds) console.log(`    build ${b.id} ${r1(b.start / 1000)}..${b.built != null ? r1(b.built / 1000) : '?'} s gaps ${b.gaps.map((g) => `${g.ms}@${r1(g.w / 1000)} ${g.at}`).join(' ; ')}`);
  }
}
console.log(`wrote ${path.relative(ROOT, file)}`);

// P7-361: a fixed baseline of the post arrival fields (kept in harness/verify, never pruned), so later traces compare to the
// same numbers. `--save-baseline` writes it from this trace; every trace prints its numbers beside the baseline's.
const arrivalFields = () => ({
  profile: profName, throttle, name, at: report.at, load,
  summary: { playSec: s.playSec, over50: s.over50, over50PerMin: s.over50PerMin, over33PerMin: s.over33PerMin, worst: s.worst, uncoveredWorst: s.uncoveredWorst, post50: s.post50, post33: s.post33, postWorst: s.postWorst },
  causes,
  trips: (result.trips || []).map((t) => {
    const rows = slowAll.filter((r) => r.at * 1000 >= t.a && r.at * 1000 <= t.arrived + 2000);
    const gaps = t.builds.flatMap((b) => b.gaps.map((g) => g.ms));
    return { label: t.label, warm: t.prof?.warm ?? null, coveredWorst: r1(Math.max(0, ...rows.filter((r) => r.cov).map((r) => r.ms))), uncovered2s: rows.filter((r) => !r.cov && r.at * 1000 > t.arrived - 1000).map((r) => r.ms), buildGapWorst: Math.max(0, ...gaps) };
  }),
});
const baseFile = path.join(ROOT, 'harness', 'verify', 'hitch_baseline', `${profName}${throttle > 1 ? `_t${throttle}` : ''}.json`);
const mine = arrivalFields();
if (args['save-baseline']) {
  fs.mkdirSync(path.dirname(baseFile), { recursive: true });
  fs.writeFileSync(baseFile, `${JSON.stringify(mine, null, 1)}\n`);
  console.log(`baseline saved: ${path.relative(ROOT, baseFile)}`);
} else if (fs.existsSync(baseFile)) {
  const base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
  console.log(`against the baseline ${base.name} (${base.at.slice(0, 10)}, load mean ${base.load?.mean}):`);
  for (const k of Object.keys(mine.summary)) console.log(`  ${k.padEnd(15)} ${String(base.summary[k]).padStart(7)} -> ${mine.summary[k]}`);
  const byLabel = new Map();
  for (const t of base.trips) byLabel.set(t.label, [...(byLabel.get(t.label) || []), t]);
  for (const t of mine.trips) {
    const b = (byLabel.get(t.label) || []).shift();
    console.log(`  trip ${t.label.padEnd(13)} warm ${b?.warm ?? '-'} -> ${t.warm ?? '-'}; covered worst ${b?.coveredWorst ?? '-'} -> ${t.coveredWorst}; build gap ${b?.buildGapWorst ?? '-'} -> ${t.buildGapWorst}; uncovered 2 s [${b?.uncovered2s?.join(',') ?? '-'}] -> [${t.uncovered2s.join(',')}]`);
  }
}
