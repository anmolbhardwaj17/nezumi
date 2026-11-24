#!/usr/bin/env node
// P7-194: cold start and first load times of the verify build (dist/), with the loading bar's update gaps.
// Each run is a fresh page (no cache, a seeded save that finished M01, so the title's Continue opens the den hub):
//   title   navigation start to the first frame with the title's menu rows and its key art drawn (page clock);
//   ready   navigation start to `__nezumi.ready` (the debug API's "title interactive");
//   den     the Enter on Continue to the den hub playable (screen play, no loading screen, the hub active);
//   bar     every animation frame while the loading screen is up: when the bar's drawn width changed. The gaps between
//           changes from the screen's show to the bar's full width (the region load) are the bar's stand stills: a main
//           thread task blocks the frame and the bar with it, so a gap over 300 ms is a stall the player saw.
//   tasks   long tasks (over 50 ms) inside that span, longest first.
// The player looks at the title a moment before pressing (`--look 3000` ms after ready) as in opening_time.
// Usage: node harness/bin/titletime.mjs [--runs 3] [--look 3000] [--size 1280x720] [--query "a=1"] [--json out.json]
// Machine load matters: the load average is printed with every run (judge numbers taken over load 4 as noisy).
import fs from 'node:fs';
import os from 'node:os';
import { cliArgs } from './lib.mjs';
import { launch, startServer, waitReady } from './browser.mjs';

const args = cliArgs(process.argv.slice(2), ['runs', 'look', 'size', 'query', 'json'], 'node harness/bin/titletime.mjs [--runs 3] [--look 3000] [--size 1280x720] [--query "a=1"] [--json out.json]');
const RUNS = Math.max(1, Number(args.runs ?? 3));
const LOOK = Math.max(0, Number(args.look ?? 3000));
const [W, H] = String(args.size ?? '1280x720').split('x').map(Number);
const QUERY = String(args.query ?? '').replace(/^[?&]+/, '');

/** A save that finished M01: the title's Continue opens the den hub (as shipcheck.mjs). */
const SEED_SAVE = {
  version: 8,
  cheese: 0,
  missions: { M01: { completed: true, plays: 1, bestTimeSec: 300, bestDetections: 0, bestGrade: 'B', cheeseFound: [], optionalDone: [] } },
  lastMission: 'M01',
};

/** Page side, from document start: the title's first drawn frame and the loading bar's width every frame. */
function pageProbe() {
  const P = { titleAt: null, bar: [], shows: [], tasks: [] };
  window.__titleTime = P;
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) P.tasks.push({ t: e.startTime, ms: e.duration });
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    /* no long task timing */
  }
  let lastW = null;
  let up = false;
  const tick = () => {
    const now = performance.now();
    if (P.titleAt === null) {
      const row = document.querySelector('[data-menu] li[data-id="new"]');
      const shell = document.querySelector('.title-screen');
      const img = shell ? shell.querySelector('img') : null;
      if (row && row.getBoundingClientRect().width > 0 && shell && !shell.hidden && img && img.complete && img.naturalWidth > 0 && Number(getComputedStyle(shell).opacity) > 0.95) P.titleAt = now;
    }
    const ld = document.getElementById('loading-screen');
    const vis = !!ld && !ld.hidden && Number(getComputedStyle(ld).opacity) > 0.05;
    if (vis && !up) P.shows.push({ t: now });
    up = vis;
    if (vis) {
      const fill = ld.querySelector('.loading-bar-fill');
      const w = fill ? fill.getBoundingClientRect().width : -1;
      if (w !== lastW) {
        P.bar.push({ t: now, w, full: fill ? w >= fill.parentElement.getBoundingClientRect().width - 0.5 : false });
        lastW = w;
      }
    } else lastW = null;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const r0 = (n) => Math.round(n);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
};

const { browser, gl } = await launch();
const server = await startServer();
const rows = [];
try {
  for (let i = 0; i < RUNS; i++) {
    const load0 = os.loadavg()[0];
    const ctx = await browser.newContext({ viewport: { width: W, height: H } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && !/GL Driver Message|favicon/i.test(m.text())) errors.push(m.text());
    });
    await page.addInitScript((save) => {
      try {
        localStorage.setItem('nezumi.save.v1', save);
      } catch {
        /* no storage */
      }
    }, JSON.stringify(SEED_SAVE));
    await page.addInitScript(pageProbe);
    await page.goto(`${server.url}index.html?debug=1${QUERY ? `&${QUERY}` : ''}`, { waitUntil: 'load', timeout: 120000 });
    const rd = await waitReady(page, 120000);
    if (!rd.ok) throw new Error(`run ${i + 1}: ${rd.reason}`);
    const readyAt = await page.evaluate(() => performance.now());
    await page.waitForFunction(() => window.__titleTime.titleAt !== null, null, { timeout: 60000 });
    await page.waitForTimeout(LOOK);
    const focus = await page.evaluate(() => window.__nezumi.debug.ui('state').title?.focus ?? null);
    if (focus !== 'continue') throw new Error(`run ${i + 1}: title focus ${focus}, expected continue`);
    const pressAt = await page.evaluate(() => performance.now());
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () => {
        const D = window.__nezumi.debug;
        const s = D.ui('state');
        return D.ui('den').active === true && s.screen === 'play' && !s.loading.visible;
      },
      null,
      { timeout: 180000, polling: 'raf' },
    );
    const playAt = await page.evaluate(() => performance.now());
    // The view's own record (P7-194 builds on; null before).
    const own = await page.evaluate(() => window.__nezumi.debug.ui('state').loading?.bar ?? null);
    const P = await page.evaluate(() => window.__titleTime);
    // The den load's bar: from the screen's show after the press to the first full width sample.
    const show = P.shows.find((s) => s.t >= pressAt - 5);
    // No full frame seen (the screen faded with the bar nearly full): the last change before it went.
    const full = show ? (P.bar.find((b) => b.t >= show.t && b.full) ?? [...P.bar].reverse().find((b) => b.t >= show.t) ?? null) : null;
    const span = show && full ? P.bar.filter((b) => b.t >= show.t && b.t <= full.t) : [];
    const times = show && full ? [show.t, ...span.map((b) => b.t)] : [];
    const gaps = times.slice(1).map((t, k) => t - times[k]);
    const tasks = show && full ? P.tasks.filter((e) => e.t + e.ms > show.t && e.t < full.t).map((e) => r0(e.ms)).sort((a, b) => b - a) : [];
    const row = {
      run: i + 1,
      load: Number(load0.toFixed(1)),
      titleMs: r0(P.titleAt),
      readyMs: r0(readyAt),
      denMs: r0(playAt - pressAt),
      bar: show && full ? { spanMs: r0(full.t - show.t), updates: span.length, maxGapMs: r0(Math.max(0, ...gaps)), over300: gaps.filter((g) => g > 300).map(r0), gaps: gaps.map(r0) } : null,
      tasks: tasks.slice(0, 8),
      own,
      errors,
    };
    rows.push(row);
    console.log(
      `run ${row.run} (load ${row.load}${row.load > 4 ? ' NOISY' : ''}): title ${row.titleMs} ms, ready ${row.readyMs} ms, Continue to den playable ${row.denMs} ms; bar ${row.bar ? `${row.bar.updates} updates over ${row.bar.spanMs} ms, longest gap ${row.bar.maxGapMs} ms, gaps over 300 ms: ${row.bar.over300.join(',') || 'none'}` : 'not seen'}; long tasks in the load ${tasks.slice(0, 8).join(',') || 'none'}${own ? `; the view's record: ${own.updates} updates, longest gap ${own.maxGapMs} ms` : ''}${errors.length ? `; console errors ${errors.length}` : ''}`,
    );
    await ctx.close();
  }
} finally {
  await server.close();
  await browser.close();
}
const sum = {
  gl: gl.renderer,
  runs: rows.length,
  medianTitleMs: median(rows.map((r) => r.titleMs)),
  medianReadyMs: median(rows.map((r) => r.readyMs)),
  medianDenMs: median(rows.map((r) => r.denMs)),
  worstBarGapMs: Math.max(0, ...rows.map((r) => r.bar?.maxGapMs ?? 0)),
  meanLoad: Number((rows.reduce((a, r) => a + r.load, 0) / Math.max(1, rows.length)).toFixed(1)),
};
console.log(`median: title ${sum.medianTitleMs} ms, ready ${sum.medianReadyMs} ms, Continue to den ${sum.medianDenMs} ms; worst bar gap ${sum.worstBarGapMs} ms; mean load ${sum.meanLoad}`);
if (args.json) fs.writeFileSync(String(args.json), JSON.stringify({ sum, rows }, null, 2));
