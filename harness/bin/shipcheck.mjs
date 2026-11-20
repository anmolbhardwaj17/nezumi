#!/usr/bin/env node
// P7-197: smoke test of the ship build (dist-ship/, `npm run build:ship`) served by `vite preview`.
// A counting proxy sits in front of the preview (it adds the dist-ship/_headers cache rules, as Cloudflare Pages would) and
// counts every byte that crosses it. One Chromium profile visits the game three times:
//   1. fresh: the title, New Game, until M01 runs in the den (the first load: menu plus den), no console errors;
//   2. repeat: the same flow again; asset bytes over the network must be 0 (the service worker serves them);
//   3. offline: the title must still come up from the service worker's cache.
// `--sub /play/` serves the game under a subpath (the dashboard's /play/ shape) to show the worker's scope follows it.
// Usage: node harness/bin/shipcheck.mjs [--no-build] [--sub /play/] [--headed] [--max-mb 25]
// Writes harness/reports/shipcheck/report.json and shots; exits 1 on any failed check.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, R, cliArgs } from './lib.mjs';

const args = cliArgs(process.argv.slice(2), ['no-build', 'sub', 'headed', 'max-mb'], 'node harness/bin/shipcheck.mjs [--no-build] [--sub /play/] [--headed] [--max-mb 25]');
const SUB = `/${String(args.sub ?? '')
  .replace(/^\/+|\/+$/g, '')
  .trim()}/`.replace('//', '/');
const MAX_MB = Number(args['max-mb'] ?? 25);
const OUT = R('harness', 'reports', 'shipcheck', SUB === '/' ? 'root' : SUB.replace(/\//g, ''));
fs.mkdirSync(OUT, { recursive: true });
const DIST = R('dist-ship');

if (!args['no-build']) {
  const b = spawnSync('npm', ['run', '-s', 'build:ship'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = `${b.stdout}${b.stderr}`;
  fs.writeFileSync(path.join(OUT, 'build.log'), out);
  if (b.status !== 0 || !/built in/.test(out)) {
    console.error(`shipcheck: build:ship failed\n${out.split('\n').slice(-30).join('\n')}`);
    process.exit(1);
  }
  console.log(out.slice(out.indexOf('Download size per region')).split('\n').slice(0, 40).join('\n'));
}
if (!fs.existsSync(path.join(DIST, 'sw.js'))) {
  console.error('shipcheck: dist-ship/sw.js is missing (run npm run build:ship)');
  process.exit(1);
}

// ---- _headers rules (the simple Cloudflare Pages subset we write: exact paths and a trailing splat) -----------------------
const rules = [];
{
  let cur = null;
  for (const line of fs.readFileSync(path.join(DIST, '_headers'), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) rules.push((cur = { pattern: line.trim(), headers: {} }));
    else if (cur) {
      const i = line.indexOf(':');
      cur.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
}
const headersFor = (p) => {
  const h = {};
  for (const r of rules) if (r.pattern === p || (r.pattern.endsWith('/*') && p.startsWith(r.pattern.slice(0, -1)))) Object.assign(h, r.headers);
  return h;
};

// ---- vite preview and the counting proxy ----------------------------------------------------------------------------------
const freePort = () =>
  new Promise((res) => {
    const s = http.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
const previewPort = await freePort();
const preview = spawn(
  process.execPath,
  [R('node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--mode', 'ship', '--port', String(previewPort), '--strictPort', '--host', '127.0.0.1'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
);
let previewLog = '';
preview.stdout.on('data', (d) => (previewLog += d));
preview.stderr.on('data', (d) => (previewLog += d));
const stopAll = [];
stopAll.push(() => preview.kill('SIGTERM'));
const ping = () =>
  new Promise((res) => {
    const r = http.get({ host: '127.0.0.1', port: previewPort, path: '/' }, (x) => {
      x.resume();
      res(x.statusCode === 200);
    });
    r.on('error', () => res(false));
  });
for (let i = 0; i < 100 && !(await ping()); i++) await new Promise((r) => setTimeout(r, 200));
if (!(await ping())) {
  console.error(`shipcheck: vite preview did not start\n${previewLog}`);
  preview.kill('SIGTERM');
  process.exit(1);
}

let log = [];
const proxy = http.createServer((req, res) => {
  const url = req.url ?? '/';
  if (!url.startsWith(SUB)) {
    res.writeHead(404);
    res.end();
    return;
  }
  const upstreamPath = `/${url.slice(SUB.length)}`;
  const entry = { path: upstreamPath.split('?')[0], status: 0, bytes: 0, t: Date.now() };
  log.push(entry);
  const up = http.request({ host: '127.0.0.1', port: previewPort, path: upstreamPath, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${previewPort}` } }, (ur) => {
    entry.status = ur.statusCode ?? 0;
    const h = { ...ur.headers };
    delete h['cache-control'];
    const p = entry.path === '/' ? '/' : entry.path;
    for (const [k, v] of Object.entries(headersFor(p))) h[k.toLowerCase()] = v;
    res.writeHead(ur.statusCode ?? 502, h);
    ur.on('data', (c) => (entry.bytes += c.length));
    ur.pipe(res);
  });
  up.on('error', () => {
    entry.status = 502;
    res.writeHead(502);
    res.end();
  });
  req.pipe(up);
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
stopAll.push(() => proxy.close());
const BASE = `http://127.0.0.1:${proxy.address().port}${SUB}`;

// ---- the browser ---------------------------------------------------------------------------------------------------------
const { chromium } = await import('playwright');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nezumi-shipcheck-'));
const gpu = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--ignore-gpu-blocklist', '--enable-gpu'];
const ctx = await chromium.launchPersistentContext(profile, {
  headless: !args.headed,
  viewport: { width: 1280, height: 720 },
  args: ['--autoplay-policy=no-user-gesture-required', ...gpu],
});
stopAll.push(() => ctx.close());

const errors = [];
const NOISE = [/GL Driver Message/i, /GPU stall due to ReadPixels/i, /favicon\.ico/i];
const watch = (page, visit) => {
  page.on('console', (m) => {
    if (m.type() === 'error' && !NOISE.some((r) => r.test(m.text()))) errors.push({ visit, text: m.text() });
  });
  page.on('pageerror', (e) => errors.push({ visit, text: `pageerror: ${e.message}` }));
};

const sumBytes = (entries) => entries.reduce((s, e) => s + e.bytes, 0);
const isPageFile = (p) => p === '/' || p === '/index.html' || p === '/sw.js';
const kindOf = (p) => {
  const m = /^\/assets\/(textures|decals|icons|keyart|portraits|backdrops|audio)\//.exec(p);
  if (m) return m[1];
  if (/\.(woff2?|ttf)$/.test(p)) return 'fonts';
  if (/\.bin$/.test(p)) return 'bake';
  if (/\.(js|css)$/.test(p)) return 'code';
  return 'other';
};
const byKind = (entries) => {
  const o = {};
  for (const e of entries) o[kindOf(e.path)] = (o[kindOf(e.path)] ?? 0) + e.bytes;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, `${(v / 1e6).toFixed(2)} MB`]));
};
const summary = (name, entries, extra = {}) => {
  const assets = entries.filter((e) => !isPageFile(e.path));
  return {
    visit: name,
    requests: entries.length,
    bytes: sumBytes(entries),
    pageBytes: sumBytes(entries.filter((e) => isPageFile(e.path))),
    assetRequests: assets.length,
    assetBytes: sumBytes(assets),
    biggest: [...assets]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 8)
      .map((e) => `${e.path} ${(e.bytes / 1e6).toFixed(2)} MB`),
    byKind: byKind(assets),
    files: entries.map((e) => [e.path, e.status, e.bytes]),
    ...extra,
  };
};

const titleSel = '[data-menu] li[data-id="new"]';
async function toTitle(page) {
  await page.waitForSelector(titleSel, { state: 'visible', timeout: 120000 });
}
async function newGameToM01(page, shot) {
  await page.click(titleSel);
  // A save from the first visit asks "Start over?" first.
  const yes = page.locator('[data-menu] li[data-id="yes"]');
  if (await yes.isVisible({ timeout: 3000 }).catch(() => false)) await yes.click();
  const t0 = Date.now();
  // M01 runs in the den: its objective is up and no loading screen covers it. A cutscene before it is skipped with Escape.
  for (;;) {
    const st = await page.evaluate(() => {
      const obj = [...document.querySelectorAll('.hud-objective')].find((e) => e.textContent?.trim() && e.getBoundingClientRect().width > 0);
      const ld = document.getElementById('loading-screen');
      const loading = !!ld && getComputedStyle(ld).display !== 'none' && Number(getComputedStyle(ld).opacity) > 0.05;
      const cut = !!document.querySelector('.cutscene') && getComputedStyle(document.querySelector('.cutscene')).display !== 'none';
      return { objective: obj?.textContent?.trim() ?? null, loading, cut };
    });
    if (st.objective && !st.loading) {
      await page.waitForTimeout(4000);
      await page.screenshot({ path: path.join(OUT, shot) });
      return { objective: st.objective, seconds: Math.round((Date.now() - t0) / 1000) };
    }
    if (st.cut) await page.keyboard.press('Escape').catch(() => undefined);
    if (Date.now() - t0 > 240000) throw new Error(`M01 never started (last state ${JSON.stringify(st)})`);
    await page.waitForTimeout(1000);
  }
}

/** A save that finished M01 (normalizeSave fills the rest): the title's Continue opens the den hub. */
const SEED_SAVE = {
  version: 8,
  cheese: 0,
  missions: { M01: { completed: true, plays: 1, bestTimeSec: 300, bestDetections: 0, bestGrade: 'B', cheeseFound: [], optionalDone: [] } },
  lastMission: 'M01',
};
const quiet = async (ms = 4000, capMs = 60000) => {
  const t0 = Date.now();
  let n = log.length;
  let since = Date.now();
  while (Date.now() - t0 < capMs) {
    await new Promise((r) => setTimeout(r, 500));
    if (log.length !== n) {
      n = log.length;
      since = Date.now();
    } else if (Date.now() - since >= ms) return;
  }
};
async function continueToDen(page, shot) {
  const t0 = Date.now();
  await page.click('[data-menu] li[data-id="continue"]');
  // The den hub: the loading screen comes and goes, then the network goes quiet.
  await page.waitForFunction(() => !!document.getElementById('loading-screen') && getComputedStyle(document.getElementById('loading-screen')).display !== 'none', null, { timeout: 30000 }).catch(() => undefined);
  await page.waitForFunction(
    () => {
      const ld = document.getElementById('loading-screen');
      return !ld || getComputedStyle(ld).display === 'none' || Number(getComputedStyle(ld).opacity) < 0.05;
    },
    null,
    { timeout: 180000 },
  );
  await quiet();
  await page.screenshot({ path: path.join(OUT, shot) });
  return { seconds: Math.round((Date.now() - t0) / 1000) };
}

const results = [];
let failed = [];
try {
  // Visit 1: fresh profile with a save that finished M01, so Continue opens the den hub: the first load is the menu plus the den.
  log = [];
  let page = ctx.pages()[0] ?? (await ctx.newPage());
  watch(page, 1);
  await page.addInitScript((save) => {
    try {
      if (!localStorage.getItem('nezumi.save.v1') && !sessionStorage.getItem('shipcheck.seeded')) {
        localStorage.setItem('nezumi.save.v1', save);
        sessionStorage.setItem('shipcheck.seeded', '1');
      }
    } catch {
      /* no storage: the run fails on its own */
    }
  }, JSON.stringify(SEED_SAVE));
  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
  await toTitle(page);
  const titleBytes = sumBytes(log);
  await page.screenshot({ path: path.join(OUT, 'v1_title.png') });
  const den = await continueToDen(page, 'v1_den.png');
  // Let the worker take control and copy the boot files in.
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 30000 }).catch(() => undefined);
  await page.waitForTimeout(6000);
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    const keys = await caches.keys();
    let n = 0;
    for (const k of keys) n += (await (await caches.open(k)).keys()).length;
    return { scope: reg?.scope ?? null, controlled: navigator.serviceWorker?.controller !== null, caches: keys, cachedFiles: n };
  });
  results.push(summary('1 first load: title, Continue, the den hub', log, { titleBytes, den, sw }));

  // Visit 2: New Game from the title (the opening streams its regions), until M01 runs in the den.
  log = [];
  await page.close();
  page = await ctx.newPage();
  watch(page, 2);
  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
  await toTitle(page);
  const m1 = await newGameToM01(page, 'v2_m01.png');
  results.push(summary('2 new game: title, New Game, the opening, M01 in the den', log, { m01: m1 }));

  // Visit 3: the same flow again: no asset bytes may cross the network.
  log = [];
  await page.close();
  page = await ctx.newPage();
  watch(page, 3);
  const fromSw = { sw: 0, other: 0 };
  page.on('response', (r) => (r.fromServiceWorker() ? fromSw.sw++ : fromSw.other++));
  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
  await toTitle(page);
  await page.screenshot({ path: path.join(OUT, 'v3_title.png') });
  const m3 = await newGameToM01(page, 'v3_m01.png');
  results.push(summary('3 repeat: title, New Game, M01 in the den', log, { m01: m3, responses: fromSw }));

  // Visit 4: offline, the title from the cache.
  log = [];
  await page.close();
  await ctx.setOffline(true);
  page = await ctx.newPage();
  watch(page, 4);
  let offline = 'ok';
  try {
    await page.goto(BASE, { waitUntil: 'load', timeout: 60000 });
    await toTitle(page);
    await page.screenshot({ path: path.join(OUT, 'v4_offline_title.png') });
  } catch (e) {
    offline = `failed: ${e.message.split('\n')[0]}`;
  }
  await ctx.setOffline(false);
  results.push(summary('4 offline: title', log, { offline }));

  const [v1, , v3, v4] = results;
  if (errors.length) failed.push(`${errors.length} console error(s): ${errors.slice(0, 3).map((e) => e.text).join(' | ')}`);
  if (v1.bytes / 1e6 > MAX_MB) failed.push(`first load ${(v1.bytes / 1e6).toFixed(1)} MB is over ${MAX_MB} MB`);
  if (v3.assetBytes > 0) failed.push(`repeat visit downloaded ${v3.assetBytes} asset bytes`);
  if (!v1.sw.scope || !v1.sw.scope.endsWith(SUB)) failed.push(`service worker scope ${v1.sw.scope} is not ${SUB}`);
  if (v4.offline !== 'ok') failed.push(`offline title ${v4.offline}`);
} catch (e) {
  failed.push(`run failed: ${e.message.split('\n')[0]}`);
} finally {
  for (const f of stopAll.reverse()) {
    try {
      await f();
    } catch {
      /* already gone */
    }
  }
  fs.rmSync(profile, { recursive: true, force: true });
}

const report = { at: new Date().toISOString(), base: SUB, maxMb: MAX_MB, ok: failed.length === 0, failed, errors, visits: results };
fs.writeFileSync(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 1)}\n`);
for (const v of results) {
  console.log(
    `visit ${v.visit}: ${v.requests} requests, ${(v.bytes / 1e6).toFixed(2)} MB over the network (page ${v.pageBytes} B, assets ${v.assetBytes} B in ${v.assetRequests} requests)` +
      (v.titleBytes !== undefined ? `; title up after ${(v.titleBytes / 1e6).toFixed(2)} MB` : '') +
      (v.den ? `; den hub after ${v.den.seconds} s` : '') +
      (v.m01 ? `; M01 objective "${v.m01.objective}" after ${v.m01.seconds} s` : '') +
      (v.responses ? `; responses from the service worker ${v.responses.sw}, other ${v.responses.other}` : '') +
      (v.sw ? `; worker scope ${v.sw.scope}, ${v.sw.cachedFiles} files cached` : '') +
      (v.offline ? `; offline title ${v.offline}` : ''),
  );
}
console.log(`console errors: ${errors.length}`);
console.log(failed.length ? `SHIPCHECK FAIL\n- ${failed.join('\n- ')}` : 'SHIPCHECK OK');
console.log(`report: ${path.relative(ROOT, path.join(OUT, 'report.json'))}`);
process.exit(failed.length ? 1 : 0);
