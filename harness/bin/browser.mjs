// Shared browser plumbing for verify.mjs and shoot.mjs: build, static server, Chromium with the best WebGL available.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { ROOT, R } from './lib.mjs';
import { joinStrips, startRecording } from './screencast.mjs';
import { drawAll } from './seqsheet.mjs';
import { drawCatMatch } from './catmatch.mjs';
import { LOAD_PER_CORE_MAX } from './perfgate.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json',
};

export function pkgScripts() {
  try { return JSON.parse(fs.readFileSync(R('package.json'), 'utf8')).scripts || {}; } catch { return {}; }
}

// Run an npm script if it exists. Returns {ran, ok, ms, tail}.
export function npmRun(script, { timeoutMs = 600000 } = {}) {
  if (!pkgScripts()[script]) return { ran: false, ok: true, ms: 0, tail: `no "${script}" script` };
  const t0 = Date.now();
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', '-s', script], { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, env: { ...process.env, CI: '1', FORCE_COLOR: '0' } });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n');
  // P6-056: a run stopped at its limit never prints its failure reasons: say so, it is not a failing test.
  if (r.error?.code === 'ETIMEDOUT') out.push(`npm run ${script} was stopped at its ${Math.round(timeoutMs / 1000)} s limit (a stalled machine or a hang).`);
  return { ran: true, ok: r.status === 0, ms: Date.now() - t0, tail: out.slice(-40).join('\n') };
}

// Serve public/ first, then dist/. public/ only holds art, audio and manifest.json (stable paths), so a freshly ingested
// asset shows without a rebuild; dist/ still supplies index.html and Vite's hashed JS/CSS, which never exist in public/.
// Everything is sent no-store so neither the manifest nor an image can be stale.
// An overlay directory (P2-042 tests): files in <overlay>/assets/ are served before public/, and its assets/manifest.json is
// MERGED into the real manifest, so a scratch ingested rigged model shows in the game without ever being in public/assets.
let overlayDir = null;
export function setOverlay(dir) { overlayDir = dir ? path.resolve(dir) : null; }

function mergedManifest(overlayDir) {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
  const base = read(R('public', 'assets', 'manifest.json'));
  if (!overlayDir) return base;
  const over = read(path.join(overlayDir, 'assets', 'manifest.json'));
  const out = { ...base };
  for (const k of ['images', 'audio', 'models']) out[k] = { ...(base[k] || {}), ...(over[k] || {}) };
  return out;
}

// startServer({overlay}) gives THAT server its own overlay (verify runs a scenario with an overlay on a server of its own,
// so scenarios with and without one can run side by side); without it the server follows setOverlay().
export function startServer({ port = 0, overlay = null, dist = null } = {}) {
  const own = overlay ? path.resolve(overlay) : null;
  // P7-361: `dist` serves another build (an A/B against a copy of an older dist).
  const roots = [R('public'), dist ? path.resolve(dist) : R('dist')];
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (p.endsWith('/')) p += 'index.html';
    const ov = own || overlayDir;
    if (ov && p === '/assets/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(mergedManifest(ov))); return;
    }
    for (const root of ov ? [ov, ...roots] : roots) {
      const f = path.join(root, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
      if ((f === root || f.startsWith(root + path.sep)) && fs.existsSync(f) && fs.statSync(f).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(f).pipe(res); return;
      }
    }
    res.writeHead(404); res.end('not found');
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)) })));
}

/** P5-113: script steps with a budget of this many ms or more get automatic progress marks (harness/verify/scripts/lib/sim.js autoMark). */
export const AUTO_PROGRESS_MIN_MS = 150000;
const NOISE = [/GL Driver Message/i, /Automatic fallback to software WebGL/i, /GPU stall due to ReadPixels/i, /favicon\.ico/i];

async function probeGL(browser) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return null;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return { renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR) };
    });
  } finally { await page.close(); }
}

// Launch Chromium trying hardware GL first, then SwiftShader. Returns {browser, gl}.
// `extraArgs` (P7-346): more Chromium flags (hitchtrace.mjs: --enable-precise-memory-info for a heap read every frame).
export async function launch({ headed = false, extraArgs = [] } = {}) {
  let pw;
  try { pw = await import('playwright'); }
  catch { throw new Error('playwright is not installed. Run: npm install && npx playwright install chromium'); }
  // P2B-011: the AudioContext may run without a gesture in the harness (verify, shoot), so the audio probe's meter is real.
  // A test-harness launch option only: the game still makes no context before a user gesture (audioBus.ts warmOnGesture).
  const audio = ['--autoplay-policy=no-user-gesture-required', ...extraArgs];
  const gpu = [...audio, ...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--ignore-gpu-blocklist', '--enable-gpu'])];
  const soft = [...audio, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  const attempts = [
    { channel: 'chromium', args: gpu }, { args: gpu },
    { channel: 'chromium', args: soft }, { args: soft },
  ];
  let lastErr;
  for (const a of attempts) {
    let browser;
    try {
      browser = await pw.chromium.launch({ headless: !headed, ...a });
      const gl = await probeGL(browser);
      if (gl) return { browser, gl: { ...gl, software: /swiftshader|llvmpipe|software|basic render/i.test(`${gl.renderer} ${gl.vendor}`), launch: a } };
      await browser.close();
    } catch (e) { lastErr = e; try { await browser?.close(); } catch { /* ignore */ } }
  }
  throw new Error(`Could not start Chromium with WebGL2. ${lastErr ? lastErr.message.split('\n')[0] : ''} Try: npx playwright install chromium`);
}

// Open a page and collect console errors / warnings / failed requests.
// `touch` (P7-087): a phone or tablet context (hasTouch + isMobile), so `(pointer: coarse)` matches as on a real device.
export async function openPage(browser, url, { width = 1280, height = 720, dpr = 1, touch = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  const log = { errors: [], warnings: [], failedRequests: [] };
  page.on('console', (msg) => {
    const text = msg.text();
    const loc = msg.location();
    if (NOISE.some((r) => r.test(text) || r.test(loc?.url || ''))) return;
    if (msg.type() === 'error') log.errors.push({ text, url: loc?.url, line: loc?.lineNumber });
    else if (msg.type() === 'warning' && log.warnings.length < 50) log.warnings.push(text);
  });
  // P6-070: a renderer crash is named in the log (a step that was waiting reads "Target crashed" on its own).
  page.on('crash', () => log.errors.push({ text: 'page crashed (renderer process gone, often memory pressure)' }));
  page.on('pageerror', (err) => log.errors.push({ text: `pageerror: ${err.message}`, stack: (err.stack || '').split('\n').slice(0, 4).join(' | ') }));
  page.on('requestfailed', (req) => { if (!NOISE.some((r) => r.test(req.url()))) log.failedRequests.push(`${req.failure()?.errorText || 'failed'} ${req.url()}`); });
  page.on('response', (res) => { if (res.status() >= 400 && !NOISE.some((r) => r.test(res.url()))) log.failedRequests.push(`${res.status()} ${res.url()}`); });
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  return { page, log };
}

export async function waitReady(page, timeoutMs = 45000) {
  try {
    await page.waitForFunction(() => window.__nezumi && window.__nezumi.ready === true, null, { timeout: timeoutMs, polling: 250 });
    return { ok: true };
  } catch {
    const hasApi = await page.evaluate(() => !!window.__nezumi).catch(() => false);
    return { ok: false, reason: hasApi ? '__nezumi exists but ready never became true' : 'window.__nezumi never appeared (is ?debug=1 handled?)' };
  }
}

// Run a debug API call by name with args; resolves to {ok, value|error}.
export async function debugCall(page, name, args = [], timeoutMs = 60000) {
  const call = page.evaluate(async ({ name, args }) => {
    const d = window.__nezumi && window.__nezumi.debug;
    if (!d || typeof d[name] !== 'function') return { ok: false, error: `__nezumi.debug.${name} is not a function` };
    try { const v = await d[name](...args); return { ok: true, value: v === undefined ? null : JSON.parse(JSON.stringify(v)) }; }
    catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
  }, { name, args });
  let handle;
  const timer = new Promise((r) => { handle = setTimeout(() => r({ ok: false, error: `${name} timed out after ${timeoutMs} ms` }), timeoutMs); });
  try { return await Promise.race([call.catch((e) => ({ ok: false, error: String(e.message || e).split('\n')[0] })), timer]); }
  finally { clearTimeout(handle); }
}

// P5-044 attempt 2: the progress probe and the budget wait live in budgetwait.mjs, shared by the script step and budgetedCall.
import { waitWithBudget } from './budgetwait.mjs';
import { waitForPredicate, waitForError } from './waitpredicate.mjs';
import { screenshotWithRetry } from './shotretry.mjs';
export { UNKNOWN, readMark, waitWithBudget } from './budgetwait.mjs';

/**
 * P5-044: a debug call (the autopilot) under a load safe wall clock guard, the same rule as a script budget (P5-042) and the
 * autopilot's own (`src/debug/autopilot/budget.ts`): `budgetMs` whatever happens; past it, on while the page's progress mark
 * (`window[markName]`) is fresh within `stallMs`, up to `slowCap` x the budget. `graceMs` is added to each limit, so the page's
 * own budget (which says where the bot was) normally ends the run first; this guard catches a page that stopped answering.
 * The wait is `waitWithBudget` (budgetwait.mjs): an unanswered probe is unknown, as in a script step.
 */
export async function budgetedCall(page, name, args, { budgetMs, stallMs = 150000, slowCap = 3, graceMs = 15000, markName = '__pilotProgress', probeMs, retryProbeMs, pollMs }) {
  const call = Promise.resolve().then(() => page.evaluate(async ({ name, args }) => {
    const d = window.__nezumi && window.__nezumi.debug;
    if (!d || typeof d[name] !== 'function') return { ok: false, error: `__nezumi.debug.${name} is not a function` };
    try { const v = await d[name](...args); return { ok: true, value: v === undefined ? null : JSON.parse(JSON.stringify(v)) }; }
    catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
  }, { name, args })).catch((e) => ({ ok: false, error: String(e.message || e).split('\n')[0] }));
  const w = await waitWithBudget(page, call, { budgetMs, stallMs, slowCap, graceMs, markName, probeMs, retryProbeMs, pollMs });
  if (!w.done) return { ok: false, error: `${name} timed out after ${w.ms} ms (budget ${budgetMs} ms; ${w.why})`, wallMs: w.ms };
  return { ...w.value, wallMs: w.ms, lastMark: w.lastMark };
}

// Execute one scenario/shoot step. ctx = {page, shotsDir, shots[], perf}
// `wait` is a pause on its own ({wait: 900}) or, next to an action ({viewport: [w, h], wait: 900}, {emulate, wait}), the settle
// time AFTER that action. The action always runs first (P2-085: a wait handled first returned before the viewport branch, so
// the title_keyart shots were never resized).
export async function runStep(ctx, step) {
  const { page } = ctx;
  const { wait, ...action } = step;
  if (!Object.keys(action).some((k) => ACTION_KEYS.has(k))) {
    if (wait) { await page.waitForTimeout(wait); return { ok: true }; }
    return { ok: false, error: `unknown step ${JSON.stringify(step)}` };
  }
  const r = await runAction(ctx, step);
  if (wait && r && r.ok) await page.waitForTimeout(wait);
  return r;
}

// Every key that makes a step an action; anything else (timeout, args, ms, value, data, ...) is a modifier of one.
const ACTION_KEYS = new Set(['call', 'eval', 'waitFor', 'settle', 'key', 'hold', 'input', 'script', 'sequence', 'viewport', 'reload', 'emulate', 'click', 'perf', 'shot', 'sheets', 'catMatch', 'cpuThrottle']);

// One action of a step (no wait handling here: runStep waits after it). Actions that need a settle of their own (viewport,
// emulate) only take their default one when the step gives no explicit wait.
async function runAction(ctx, step) {
  const { page } = ctx;
  if (step.call) return debugCall(page, step.call, step.args || [], step.timeout || 60000);
  if (step.eval) {
    try { const v = await page.evaluate(`(async () => (${step.eval}))()`); return { ok: true, value: v }; }
    catch (e) { return { ok: false, error: e.message.split('\n')[0] }; }
  }
  if (step.waitFor) {
    // P6-070: answered time only (a page too busy to answer is not "false"), and a crash or a throwing predicate is named.
    const w = await waitForPredicate(page, step.waitFor, { timeoutMs: step.timeout || 20000 });
    if (w.ok) return { ok: true };
    const seen = w.kind === 'crashed' ? null : await Promise.race([new Promise((r) => setTimeout(() => r('no answer in 3 s'), 3000)), page.evaluate(() => {
      try {
        const s = window.__nezumi && window.__nezumi.debug && window.__nezumi.debug.state();
        return s ? { scene: s.scene, region: s.region ?? null, mission: s.mission ?? null, grounded: s.player ? s.player.grounded : null } : null;
      } catch (err) { return { stateError: String(err) }; }
    }).catch(() => 'no answer')]);
    return { ok: false, error: waitForError(step.waitFor, w, seen) };
  }
  if (step.settle !== undefined) {
    // `{settle: s}` (P2-122): lets s seconds of SIM pass, polled once per render frame (debug.frames), instead of a wall
    // clock `{wait: ms}`: a loaded page runs less game in the same ms. The wall cap only catches a sim that stopped.
    const sec = Number(step.settle);
    try {
      const why = await page.evaluate(async (sec) => {
        const D = window.__nezumi && window.__nezumi.debug;
        if (!D || typeof D.clock !== 'function') return 'no debug clock';
        const c0 = D.clock();
        const t = c0.t + sec - 1e-9;
        const cap = 15000 + (sec / Math.max(0.25, c0.scale)) * 8000;
        const w0 = performance.now();
        while (D.clock().t < t) {
          if (performance.now() - w0 > cap) return `settle ${sec} s of sim: the sim moved ${(D.clock().t - c0.t).toFixed(2)} s in ${Math.round(cap / 1000)} s of wall time (paused ${D.clock().paused})`;
          await D.frames(1);
        }
        return null;
      }, sec);
      return why ? { ok: false, error: why } : { ok: true };
    } catch (e) { return { ok: false, error: String(e.message || e).split('\n')[0] }; }
  }
  if (step.key) { await page.keyboard.press(step.key); return { ok: true }; }
  if (step.hold) { await page.keyboard.down(step.hold); await page.waitForTimeout(step.ms || 500); await page.keyboard.up(step.hold); return { ok: true }; }
  if (step.input) {
    const r = await debugCall(page, 'input', [step.input, step.value ?? 1]);
    if (step.ms) { await page.waitForTimeout(step.ms); await debugCall(page, 'input', [step.input, 0]); }
    return r;
  }
  if (step.script) {
    // Page-side script (harness/verify/scripts/*.js): the body of an async function that uses window.__nezumi only and
    // returns {ok, reason?, log?}. It may call `await window.__shot(name)` to take a screenshot mid-run.
    try {
      if (!ctx.shotExposed) {
        await page.exposeFunction('__shot', async (name) => { await runStep(ctx, { shot: String(name) }); return true; });
        // Screen recording (P2-112, screencast.mjs): what the page really shows, for black gap checks and frame sequences.
        await page.exposeFunction('__recStart', async () => { ctx.rec = await startRecording(page); return true; });
        await page.exposeFunction('__recStop', async (name, opts) => {
          if (!ctx.rec) return null;
          const r = await ctx.rec.stop(String(name || 'rec'), ctx.shotsDir, opts && typeof opts === 'object' ? opts : {});
          ctx.rec = null;
          if (r.sheet) ctx.shots.push(r.sheet);
          // P4-071: a frame sequence's sheets are shots of the run too (the verifier reads them).
          if (r.sequence) for (const f of r.sequence.sheets) ctx.shots.push(f);
          return r;
        });
        // P7-249: stacks the strip rows of several recordings into one shot ([{file, caption}], name under the shots dir).
        await page.exposeFunction('__joinStrip', async (name, rows) => {
          const f = await joinStrips(Array.isArray(rows) ? rows : [], path.join(ctx.shotsDir, `${String(name).replace(/[^a-zA-Z0-9_.-]/g, '_')}.png`));
          if (f) ctx.shots.push(path.relative(ROOT, f));
          return f ? path.relative(ROOT, f) : null;
        });
        // P4-052: the machine load for wall clock checks that a busy machine stretches (S.controlBack): the perf gate's rule.
        await page.exposeFunction('__hostLoad', () => {
          const avg1 = os.loadavg()[0];
          const cores = os.cpus().length;
          return { avg1: Math.round(avg1 * 100) / 100, cores, perCore: Math.round((avg1 / cores) * 100) / 100, loaded: avg1 / cores > LOAD_PER_CORE_MAX };
        });
        // P5-040: the page's main thread CPU time in ms (CDP Performance metrics, ThreadTime): work the page did, which
        // other pages on the machine do not stretch the way they stretch wall time (the caught flow's reload, RetryFlow.cpu).
        let cdp = null;
        await page.exposeFunction('__pageCpu', async () => {
          try {
            if (!cdp) {
              cdp = await page.context().newCDPSession(page);
              await cdp.send('Performance.enable');
            }
            const m = await cdp.send('Performance.getMetrics');
            const v = m.metrics.find((x) => x.name === 'ThreadTime')?.value;
            return typeof v === 'number' ? Math.round(v * 1e4) / 10 : null;
          } catch {
            return null;
          }
        });
        // P7-337: the JS heap after a forced GC (CDP HeapProfiler.collectGarbage, then Runtime.getHeapUsage), for a memory soak:
        // `await window.__heapSample()` -> {usedMB, totalMB} or null. performance.memory is not enough: it counts garbage.
        let heapCdp = null;
        await page.exposeFunction('__heapSample', async () => {
          try {
            if (!heapCdp) heapCdp = await page.context().newCDPSession(page);
            await heapCdp.send('HeapProfiler.collectGarbage');
            await heapCdp.send('HeapProfiler.collectGarbage');
            const h = await heapCdp.send('Runtime.getHeapUsage');
            return { usedMB: Math.round((h.usedSize / 1048576) * 100) / 100, totalMB: Math.round((h.totalSize / 1048576) * 100) / 100 };
          } catch {
            return null;
          }
        });
        // P7-150: a JS CPU profile (CDP Profiler, 100 us samples) read by frame (cpuprofile.mjs): `await
        // window.__cpuProfile('start')`, then `await window.__cpuProfile('stop', {frames: 3, top: 20})` -> the slowest frames
        // with their top self and inclusive functions (names only on an unminified build), or null.
        let profCdp = null;
        await page.exposeFunction('__cpuProfile', async (op, o) => {
          try {
            if (!profCdp) {
              profCdp = await page.context().newCDPSession(page);
              await profCdp.send('Profiler.enable');
            }
            if (op === 'start') {
              await profCdp.send('Profiler.setSamplingInterval', { interval: 100 });
              await profCdp.send('Profiler.start');
              return true;
            }
            const { profile } = await profCdp.send('Profiler.stop');
            const { profileFrames } = await import('./cpuprofile.mjs');
            return profileFrames(profile, o && typeof o === 'object' ? o : {});
          } catch {
            return null;
          }
        });
        // P7-357: a slow network for the rest of the page's life (CDP Network.emulateNetworkConditions, cache off):
        // `await window.__netThrottle({latencyMs: 400, kbps: 1600})`, `await window.__netThrottle(null)` turns it off. The game's
        // voice clips then arrive late, as on a phone over a tunnel.
        let netCdp = null;
        let voiceRoute = null;
        await page.exposeFunction('__netThrottle', async (o) => {
          try {
            if (voiceRoute) {
              await page.unroute(/\/audio\/voice\//, voiceRoute).catch(() => undefined);
              voiceRoute = null;
            }
            if (o && o.only) {
              // `only`: just the requests that match (the voice clips) are slowed, as one shared link: each waits its latency, then
              // its bytes go through the link one after another. The game's textures and scripts load at full speed, so the clips
              // are not starved by the 40 MB of art behind them (CDP's emulateNetworkConditionsByRule did not match them here).
              const bps = (Number(o.kbps) * 1000) / 8;
              let free = 0;
              voiceRoute = async (route) => {
                const resp = await route.fetch();
                const body = await resp.body();
                const start = Math.max(Date.now() + (Number(o.latencyMs) || 0), free);
                free = start + (body.length / bps) * 1000;
                const wait = free - Date.now();
                if (wait > 0) await new Promise((r) => setTimeout(r, wait));
                await route.fulfill({ response: resp, body }).catch(() => undefined);
              };
              await page.route(/\/audio\/voice\//, voiceRoute);
              return true;
            }
            if (!netCdp) {
              netCdp = await page.context().newCDPSession(page);
              await netCdp.send('Network.enable');
            }
            if (!o) {
              await netCdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
              await netCdp.send('Network.setCacheDisabled', { cacheDisabled: false });
            } else {
              const bps = Math.round((Number(o.kbps) * 1000) / 8);
              await netCdp.send('Network.setCacheDisabled', { cacheDisabled: true });
              await netCdp.send('Network.emulateNetworkConditions', { offline: false, latency: Number(o.latencyMs) || 0, downloadThroughput: bps, uploadThroughput: bps });
            }
            return true;
          } catch (e) {
            return String(e && e.message ? e.message : e);
          }
        });
        // P7-192: test fixture files for the page (`await window.__fixtureRoute(true)`): requests to `/__fixtures/<path>` answer
        // with harness/verify/fixtures/<path>, so a check can feed the game a tiny audio file that never ships in public/.
        const FIX_RE = /\/__fixtures\//;
        let fixRoute = null;
        await page.exposeFunction('__fixtureRoute', async (on) => {
          if (fixRoute) await page.unroute(FIX_RE, fixRoute).catch(() => undefined);
          fixRoute = null;
          if (!on) return false;
          const base = R('harness', 'verify', 'fixtures');
          fixRoute = async (route) => {
            const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/__fixtures/')[1] ?? '');
            const file = path.resolve(base, rel);
            if (!file.startsWith(base + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
            const ext = path.extname(file).toLowerCase();
            const type = { '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.webm': 'audio/webm', '.m4a': 'audio/mp4', '.json': 'application/json' }[ext] ?? 'application/octet-stream';
            return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(file) });
          };
          await page.route(FIX_RE, fixRoute);
          return true;
        });
        ctx.shotExposed = true;
      }
      // P5-036: real (trusted) mouse and keyboard input for page-side scripts, through Playwright's page.mouse and
      // page.keyboard: `await window.__realInput('click', x, y)`, `('move', x, y, steps)`, `('down' | 'up', button)`,
      // `('key', code)`, `('keyDown' | 'keyUp', code)`. Pointer lock and fullscreen only follow trusted input, so a check of
      // mouse look must use this, never debug.input or synthetic DOM events.
      if (!ctx.realExposed) {
        await page.exposeFunction('__realInput', async (op, a, b, c) => {
          if (op === 'click') await page.mouse.click(Number(a), Number(b));
          else if (op === 'move') await page.mouse.move(Number(a), Number(b), { steps: Math.max(1, Number(c) || 1) });
          else if (op === 'down') await page.mouse.down({ button: a || 'left' });
          else if (op === 'up') await page.mouse.up({ button: a || 'left' });
          else if (op === 'key') await page.keyboard.press(String(a));
          else if (op === 'keyDown') await page.keyboard.down(String(a));
          else if (op === 'keyUp') await page.keyboard.up(String(a));
          // P7-007: real (trusted) multi touch through CDP Input.dispatchTouchEvent: `('touchStart' | 'touchMove', id, x, y)`
          // and `('touchEnd', id)`. A start or move sends every finger still down, so two thumbs work at once.
          // P7-007: `('viewport', w, h)` resizes the page mid script (a layout check at several sizes).
          else if (op === 'viewport') await page.setViewportSize({ width: Number(a), height: Number(b) });
          // P7-336: `('pinch', x, y, scale)` a real two finger pinch (CDP Input.synthesizePinchGesture), to check the page never zooms.
          else if (op === 'pinch') {
            if (!ctx.touchCdp) ctx.touchCdp = await page.context().newCDPSession(page);
            await ctx.touchCdp.send('Input.synthesizePinchGesture', { x: Number(a), y: Number(b), scaleFactor: Number(c) || 2, gestureSourceType: 'touch' });
          }
          else if (op === 'touchStart' || op === 'touchMove' || op === 'touchEnd') {
            if (!ctx.touchCdp) ctx.touchCdp = await page.context().newCDPSession(page);
            ctx.touchPts ||= new Map();
            const id = Number(a) || 0;
            // P7-336: one finger lifting while others stay down is a touchEnd that lists only that finger. A touchMove without
            // it (the old way) never lifted it: the page saw no pointerup, so a two thumb check could never lift one.
            const lifted = op === 'touchEnd' ? ctx.touchPts.get(id) : undefined;
            if (op === 'touchEnd') ctx.touchPts.delete(id);
            else ctx.touchPts.set(id, { x: Number(b), y: Number(c), id, radiusX: 6, radiusY: 6, force: 1 });
            const pts = [...ctx.touchPts.values()];
            if (op === 'touchEnd') {
              if (pts.length === 0) await ctx.touchCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
              else if (lifted) await ctx.touchCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [lifted] });
            } else await ctx.touchCdp.send('Input.dispatchTouchEvent', { type: op === 'touchStart' ? 'touchStart' : 'touchMove', touchPoints: pts });
          }
          else throw new Error(`__realInput: unknown op ${op}`);
          return true;
        });
        ctx.realExposed = true;
      }
      // `data`: a JSON file the script reads as window.__scriptData (move_feel reads harness/verify/move_targets.json this way,
      // so a changed target range needs no rebuild). An object of files ({poses: 'a.json', grades: 'b.json'}, P2B-034) gives
      // the script an object with each file parsed under its key.
      if (step.data) {
        const readData = (f) => JSON.parse(fs.readFileSync(path.resolve(ROOT, f), 'utf8'));
        const data = typeof step.data === 'string' ? readData(step.data) : Object.fromEntries(Object.entries(step.data).map(([k, f]) => [k, readData(f)]));
        await page.evaluate((d) => { window.__scriptData = d; }, data);
      }
      // The sim timed helpers (harness/verify/scripts/lib/sim.js, P2-093) as window.__sim, fresh for every script step.
      const lib = fs.readFileSync(path.join(ROOT, 'harness', 'verify', 'scripts', 'lib', 'sim.js'), 'utf8');
      // P5-113: a step with a budget of AUTO_PROGRESS_MIN_MS or more gets the sim helpers' automatic progress marks.
      const autoProgress = (step.timeout || 180000) >= AUTO_PROGRESS_MIN_MS;
      await page.evaluate(`window.__sim = ${lib.replace(/^(\/\/.*\n)+/, '')}; window.__scriptProgress = null; window.__scriptLog = null; window.__scriptAutoProgress = ${autoProgress};`);
      const src = fs.readFileSync(path.resolve(ROOT, step.script), 'utf8');
      // P5-042: `timeout` is the script's budget. A script that marks its progress (`S.progress(label)`, window.__scriptProgress)
      // and is still making it when the budget runs out (a mark within `stallMs`, default 90 s) runs on, up to `slowCap` times
      // the budget (default 3): a fixed number of region loads takes as long as the GPU the machine's other pages share lets
      // it (region_leak 30 s alone, 185 s in a loaded quick run), while a script that stops making progress fails at once.
      const limit = step.timeout || 180000;
      const stallMs = step.stallMs || 90000;
      const run = page.evaluate(`(async () => {\n${src}\n})()`).catch((e) => ({ ok: false, reason: String(e.message || e).split('\n')[0] }));
      // P5-042 attempt 2 and P5-044 attempt 2: a probe the busy page does not answer in time is unknown, not "no marks"
      // (budgetwait.mjs, shared with the autopilot guard).
      const w = await waitWithBudget(page, run, { budgetMs: limit, stallMs, slowCap: step.slowCap || 3, markName: '__scriptProgress' });
      const lastMark = w.lastMark;
      let v = w.done ? w.value : { ok: false, reason: `script timed out after ${w.ms} ms (budget ${limit} ms; ${w.why})` };
      const ran = w.ms;
      if (v && v.ok === true && ran > limit && Array.isArray(v.log)) v.log.push(`[harness] ran ${ran} ms, past its ${limit} ms budget while making progress (last mark ${lastMark ? `${lastMark.n} ${lastMark.label}` : 'none'}): a loaded machine`);
      // P5-042: a timed out script says where it was: the last lines of its log, if it published it as window.__scriptLog.
      if (v && v.ok === false && /^script timed out/.test(String(v.reason))) {
        const trail = await Promise.race([
          page.evaluate(() => (Array.isArray(window.__scriptLog) ? window.__scriptLog.slice(-6).map((x) => String(x).slice(0, 400)) : null)).catch(() => null),
          new Promise((r) => setTimeout(() => r(null), 5000)),
        ]);
        if (trail && trail.length) v = { ...v, reason: `${v.reason}; last log: ${trail.join(' || ')}`, log: trail };
      }
      ctx.scriptResult = v;
      if (!v || v.ok !== true) return { ok: false, error: `script ${step.script}: ${(v && v.reason) || 'returned no ok'}`, value: v };
      return { ok: true, value: v };
    } catch (e) { return { ok: false, error: e.message.split('\n')[0] }; }
  }
  if (step.sequence) return runSequence(ctx, step);
  // `{sheets: true}` (P2-107, seqsheet.mjs): draws the contact sheets (and writes the text files) the last script step
  // returned in `summary.sheets` / `summary.files` into the shots folder.
  if (step.sheets) {
    const sum = ctx.scriptResult && ctx.scriptResult.summary;
    if (!sum || !Array.isArray(sum.sheets)) return { ok: false, error: 'sheets: the last script returned no summary.sheets' };
    try {
      for (const f of await drawAll(sum, ctx.shotsDir)) if (f.endsWith('.png')) ctx.shots.push(path.relative(ROOT, f));
      return { ok: true };
    } catch (e) { return { ok: false, error: `sheets: ${String(e.message || e).split('\n')[0]}` }; }
  }
  // `{catMatch: {looks, prefix, time}}` (P4-054): the cat art match sheets (catmatch.mjs: the art beside the 3D stills the
  // cat_match script just shot) drawn into the shots folder, so a verify run leaves cat_match_<look>.png itself.
  if (step.catMatch) {
    try {
      const cfg = typeof step.catMatch === 'object' ? step.catMatch : {};
      for (const f of await drawCatMatch({ ...cfg, shotsDir: ctx.shotsDir })) ctx.shots.push(path.relative(ROOT, f));
      return { ok: true };
    } catch (e) { return { ok: false, error: `catMatch: ${String(e.message || e).split('\n')[0]}` }; }
  }
  if (step.viewport) { await page.setViewportSize({ width: step.viewport[0], height: step.viewport[1] }); if (!step.wait) await page.waitForTimeout(400); return { ok: true }; }
  if (step.reload) {
    // Reloads the page (localStorage survives) and waits for the game to be ready again. Page-side state is lost.
    try {
      await page.reload({ waitUntil: 'load', timeout: 60000 });
      const r = await waitReady(page);
      if (!r.ok) return { ok: false, error: `reload: ${r.reason}` };
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e.message || e).split('\n')[0] }; }
  }
  // `{cpuThrottle: 4}` (P4-070): Chrome's CPU throttling (DevTools "4x slowdown") for the rest of the page's life, reloads
  // included; `{cpuThrottle: 1}` turns it off. The scenario's script reads it back as window.__cpuThrottle.
  if (step.cpuThrottle !== undefined) {
    try {
      ctx.cdp ??= await page.context().newCDPSession(page);
      const rate = Math.max(1, Number(step.cpuThrottle) || 1);
      await ctx.cdp.send('Emulation.setCPUThrottlingRate', { rate });
      await page.addInitScript((r) => { window.__cpuThrottle = r; }, rate);
      await page.evaluate((r) => { window.__cpuThrottle = r; }, rate);
      return { ok: true };
    } catch (e) { return { ok: false, error: `cpuThrottle: ${String(e.message || e).split('\n')[0]}` }; }
  }
  // `{emulate: {reducedMotion: 'reduce'}}`: page.emulateMedia (reduced motion, color scheme) for accessibility checks.
  if (step.emulate) { await page.emulateMedia(step.emulate); if (!step.wait) await page.waitForTimeout(200); return { ok: true }; }
  if (step.click) { await page.mouse.click(step.click[0], step.click[1]); return { ok: true }; }
  if (step.perf) { const r = await debugCall(page, 'perf', [step.perf], step.perf + 30000); if (r.ok) ctx.perf = r.value; return r; }
  if (step.shot) {
    const name = String(step.shot).replace(/[^a-zA-Z0-9_.-]/g, '_');
    const file = path.join(ctx.shotsDir, `${name}.png`);
    fs.mkdirSync(ctx.shotsDir, { recursive: true });
    // P3-049: a mission run waits for the loading screen and fades to clear first (verify.mjs settleFade), so the checks below
    // and the shot see the playable frame.
    if (ctx.settleShot) await ctx.settleShot(name);
    // Readability rule: the subtitle box must never cover the rat. Checked on every shot taken while a line is up. The camera eases into
    // the subtitle framing (about 0.25 s) and the pages of a parallel run are slow, so a box that has only just appeared gets up to
    // 2 s to settle before it counts: the rule is about the framing, not the frame the line pops up in.
    const covered = () => page.evaluate(() => {
      const d = window.__nezumi && window.__nezumi.debug;
      const box = document.querySelector('.subtitle-box');
      if (!d || !box || box.hidden) return null;
      const r = d.region('ratScreen');
      if (!r || !r.visible) return null;
      const q = box.getBoundingClientRect();
      const m = 2;
      const hit = r.x0 < q.right - m && r.x1 > q.left + m && r.y0 < q.bottom - m && r.y1 > q.top + m;
      return hit ? { rat: [r.x0, r.y0, r.x1, r.y1].map(Math.round), box: [q.left, q.top, q.right, q.bottom].map(Math.round), viewport: [r.w, r.h] } : null;
    });
    try {
      let occ = await covered();
      for (let i = 0; occ && i < 5; i++) {
        // P7-363: a line whose portrait finished decoding while the sim was held shows its box under an unsettled camera (a held
        // sim never moves it): from the second look on, let the sim run a moment, then hold at the next step again.
        // A framing that never clears still fails, held or not.
        if (i >= 1) await page.evaluate(runClearOfSubtitle).catch(() => null);
        await page.waitForTimeout(400);
        occ = await covered();
      }
      if (occ) (ctx.problems ||= []).push(`${name}: subtitle box covers the rat (rat ${occ.rat.join(',')} box ${occ.box.join(',')} viewport ${occ.viewport.join('x')})`);
    } catch { /* no game page (about:blank), nothing to check */ }
    // HUD off the rat (P2-115): no HUD element (stamina gauge, chips, prompt, marker, eyes, toast, panels) may cover the rat's
    // screen box, measured from its skinned body. Checked on every shot; a frame or two of grace for a fade that just started.
    const hudOn = () => page.evaluate(() => {
      const d = window.__nezumi && window.__nezumi.debug;
      if (!d || typeof d.ui !== 'function') return null;
      let r = null;
      try { r = d.ui('hudOverlap'); } catch { return null; }
      if (!r || !r.rat || !r.overlap || r.overlap.length === 0) return null;
      return { rat: r.rat, names: r.overlap, items: r.items.filter((i) => r.overlap.includes(i.name)).map((i) => `${i.name} ${i.rect.join(',')}`) };
    });
    try {
      let over = await hudOn();
      for (let i = 0; over && i < 2; i++) {
        await page.waitForTimeout(150);
        over = await hudOn();
      }
      if (over) (ctx.problems ||= []).push(`${name}: HUD covers the rat (rat ${over.rat.join(',')}: ${over.items.join('; ')})`);
    } catch { /* no game page */ }
    // P4-075: a hide still as played (`<shot>_peekNN`, the autopilot's hideUntil `peekStills`): the threat the hide view frames
    // (Mori, the cook) is whole in frame and under no HUD (objective card, item chip, badges, prompt, toast, subtitle box; the
    // eye that marks him is his own), at least half of him is seen, and the rat's box is on screen. No grace: as played.
    if (/_peek\d+$/.test(name)) {
      try {
        const why = await page.evaluate(peekStillCheck);
        if (why) (ctx.problems ||= []).push(`${name}: ${why}`);
      } catch { /* no game page */ }
    }
    // P4-084: a mission talk still (`<shot>_talk_N`, the solutions' `talkStills`): the talk two-shot is on and Haru and the
    // speaker are whole on screen and under no HUD element (objective card, badges, prompt, toast, subtitle box).
    if (/_talk_\d+$/.test(name)) {
      try {
        const why = await page.evaluate(talkStillCheck);
        if (why) (ctx.problems ||= []).push(`${name}: ${why}`);
      } catch { /* no game page */ }
    }
    // P3-049: settle again right before the shot (the checks above take up to 2 s, a region switch may start meanwhile), and
    // retake it (twice at most) when a cover came up while it was taken.
    if (ctx.settleShot) await ctx.settleShot(name);
    // P6-072: a screenshot timeout under a heavy load is retried while the page answers (shotretry.mjs).
    const retry = { onRetry: (line) => { (ctx.shotRetries ||= []).push(`${name}: ${line}`); console.log(`    ${name}: ${line}`); } };
    await screenshotWithRetry(page, { path: file }, retry);
    for (let i = 0; ctx.shotCovered && i < 2 && (await ctx.shotCovered(name)); i++) {
      await ctx.settleShot?.(name);
      await screenshotWithRetry(page, { path: file }, retry);
    }
    ctx.shots.push(path.relative(ROOT, file));
    // A shot named for its size (`..._1024x768`, `..._2560x1440_dpr2`) must really be that size (P2-085: a viewport step that
    // never ran left four "sized" title shots at 1280x720).
    const sized = shotSizeProblem(name, file);
    if (sized) return { ok: false, error: sized, file };
    return { ok: true, file };
  }
  return { ok: false, error: `unknown step ${JSON.stringify(step)}` };
}

/**
 * P4-075 (runs in the page): what is wrong with a hide still as played, or null. The threat the hide peek frames
 * (`region('peekThreatScreen')`) must be whole on screen, under no HUD element (`ui('hudOverlap').items` and the subtitle box;
 * his own eye marker excepted) and at least half seen; the rat's box on screen.
 */
export function peekStillCheck() {
  const d = window.__nezumi && window.__nezumi.debug;
  if (!d) return null;
  const t = d.region('peekThreatScreen');
  if (!t) return 'the hide view frames no threat';
  const hud = d.ui('hudOverlap') || { items: [] };
  // (The Leave prompt over the rat does not count for a man standing at the rat, within 1 m: PEEK.promptNear.)
  const items = (hud.items || []).filter((i) => !/^eye:/.test(i.name) && !(i.name === 'prompt' && t.near < 1)).map((i) => ({ name: i.name, r: i.rect }));
  const sub = document.querySelector('.subtitle-box');
  if (sub && !sub.hidden) {
    const q = sub.getBoundingClientRect();
    if (q.width > 0 && q.height > 0 && getComputedStyle(sub).display !== 'none') items.push({ name: 'subtitle', r: [q.left, q.top, q.right, q.bottom] });
  }
  const [x0, y0, x1, y1] = t.box;
  const under = items.filter((i) => i.r[0] < x1 && i.r[2] > x0 && i.r[1] < y1 && i.r[3] > y0).map((i) => `${i.name} ${i.r.map(Math.round).join(',')}`);
  const out = [];
  if (!t.inFrame) out.push(`the ${t.kind} is not whole in frame (box ${t.box.join(',')} of ${t.w}x${t.h})`);
  if (under.length) out.push(`the ${t.kind} is under the HUD (box ${t.box.join(',')}: ${under.join('; ')})`);
  if (t.seen * 2 < t.of) out.push(`only ${t.seen} of ${t.of} heights of the ${t.kind} are seen`);
  const r = d.region('ratScreen');
  if (!r || !r.visible || r.x1 < 0 || r.x0 > r.w || r.y1 < 0 || r.y0 > r.h) out.push('the rat is off screen');
  if (!out.length) return null;
  // What the hide view was doing (to read a failure without a rerun).
  const c = d.region('cameraInfo') || {};
  const pk = c.peek || {};
  const r3 = (v) => (typeof v === 'number' ? +v.toFixed(3) : v);
  return `${out.join('; ')} [peek on ${pk.on} view ${pk.view} cuts ${pk.cuts} target ${pk.target ? [pk.target.x, pk.target.y, pk.target.z].map(r3).join(',') : 'none'} plan ${JSON.stringify(pk.plan)} frame ${JSON.stringify(pk.frame)} sub ${!!(sub && !sub.hidden)} cam ${(c.pos || []).map(r3).join(',')} yaw ${r3(c.yaw)}] log: ${(d.region('peekLog') || []).join(' | ')}`;
}

/**
 * P4-084 (runs in the page): what is wrong with a mission talk still, or null. The talk two-shot (`mission('talkShot')`) is on,
 * and Haru's and the framed speaker's screen boxes are whole in the viewport and under no HUD element (`ui('hudOverlap').items`,
 * eye markers excepted, and the subtitle box).
 * Attempt 2: the boxes are the drawn bodies, rump and tail included (`screens.measured` must be `body`: attempt 1's fixed
 * +/-0.11 m box along the pair passed M16 with Haru's rump under the subtitles), and Haru is measured a second, independent
 * way through the live camera: `region('ratDrawn')` (posed fur, tail excluded) plus its tail tip.
 */
export function talkStillCheck() {
  const d = window.__nezumi && window.__nezumi.debug;
  if (!d) return null;
  const t = d.mission('talkShot');
  if (!t || !t.on) return `the talk two-shot is off (${t ? `${t.skipped}; lines ${JSON.stringify(t.lines)}; lookup ${JSON.stringify(t.lookup)}` : 'no talk shot'}; near ${JSON.stringify(d.region('speakersNear', { speakers: ['ginko', 'miso', 'tetsu', 'kobu'] }))})`;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const hud = d.ui('hudOverlap') || { items: [] };
  const items = (hud.items || []).filter((i) => !/^eye:/.test(i.name)).map((i) => ({ name: i.name, r: i.rect }));
  const sub = document.querySelector('.subtitle-box');
  if (sub && !sub.hidden) {
    const q = sub.getBoundingClientRect();
    if (q.width > 0 && q.height > 0 && getComputedStyle(sub).display !== 'none') items.push({ name: 'subtitle', r: [q.left, q.top, q.right, q.bottom] });
  }
  const out = [];
  if (!t.screens || t.screens.measured !== 'body') out.push(`the rats' drawn bodies were not measured (${t.screens ? t.screens.measured : 'no screens'})`);
  const boxes = [['haru', t.screens && t.screens.haru], [t.speaker, t.screens && t.screens.speaker]];
  // Haru through the live camera (CSS px of the canvas; scaled to the window's share like the shot's boxes).
  const dr = d.region('ratDrawn');
  if (dr && dr.visible && dr.w > 0 && dr.h > 0) {
    const tx = dr.tail ? dr.tail[0] : dr.x0;
    const ty = dr.tail ? dr.tail[1] : dr.y0;
    boxes.push(['haru (live camera)', [Math.min(dr.x0, tx) / dr.w, Math.min(dr.y0, ty) / dr.h, Math.max(dr.x1, tx) / dr.w, Math.max(dr.y1, ty) / dr.h]]);
  }
  for (const [who, b] of boxes) {
    if (!b) {
      out.push(`${who} is behind the camera`);
      continue;
    }
    const px = [b[0] * W, b[1] * H, b[2] * W, b[3] * H].map(Math.round);
    if (px[0] < 0 || px[1] < 0 || px[2] > W || px[3] > H) out.push(`${who} is not whole in frame (box ${px.join(',')})`);
    const under = items.filter((i) => i.r[0] < px[2] && i.r[2] > px[0] && i.r[1] < px[3] && i.r[3] > px[1]).map((i) => `${i.name} ${i.r.map(Math.round).join(',')}`);
    if (under.length) out.push(`${who} is under the HUD (box ${px.join(',')}: ${under.join('; ')})`);
  }
  // Other rats near the pair (Kobu, pups): on screen they stay off the subtitle box (M16 attempt 1: Kobu stood in front of
  // the lens under the box), and none is partly behind the lens (right at the camera).
  const subItem = items.find((i) => i.name === 'subtitle');
  ((t.screens && t.screens.others) || []).forEach((b, k) => {
    if (!b) return void out.push(`another rat (${k + 1}) is right at the lens`);
    const px = [b[0] * W, b[1] * H, b[2] * W, b[3] * H].map(Math.round);
    if (px[2] < 0 || px[0] > W || px[3] < 0 || px[1] > H) return;
    const r = subItem && subItem.r;
    if (r && r[0] < px[2] && r[2] > px[0] && r[1] < px[3] && r[3] > px[1]) out.push(`another rat (${k + 1}) is under the subtitle box (box ${px.join(',')}: ${r.map(Math.round).join(',')})`);
  });
  // P4-084 attempt 3: the guard's moves, the followers' hold and the last note, to tell a late walk-in from a bad choice.
  return out.length ? `${out.join('; ')} [talk shot ${JSON.stringify(t.pose)} guards ${t.guards} easing ${t.easing} held ${t.held} note ${t.skipped}]` : null;
}

/** For a shot named `<...>_<w>x<h>` or `<...>_<w>x<h>_dpr<n>`: an error if the PNG is not w*n by h*n pixels, else null. */
export function shotSizeProblem(name, file) {
  const m = /_(\d{3,5})x(\d{3,5})(?:_dpr(\d+(?:\.\d+)?))?$/.exec(name);
  if (!m) return null;
  const dpr = m[3] ? Number(m[3]) : 1;
  const want = [Math.round(Number(m[1]) * dpr), Math.round(Number(m[2]) * dpr)];
  const head = Buffer.alloc(24);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, head, 0, 24, 0); } finally { fs.closeSync(fd); }
  const got = [head.readUInt32BE(16), head.readUInt32BE(20)];
  return got[0] === want[0] && got[1] === want[1] ? null : `${name}.png is ${got.join('x')} px, its name asks for ${want.join('x')}`;
}

// Frame sequence (TECH.md "How it is measured"): `{sequence: '<move>', station, frames: 6, every: <sim ms>, start?: <sim ms>,
// poses: ['side', 'three_quarter'], actions: [{at: <sim ms>, input, value} | {at, eval: '<js>'}], timeScale?: 0.25}` puts the rat on the station
// anchor `s_<station>`, sets the fixed pose `<station>_<pose>` (pose `follow`: the game's follow camera), plays the actions at timeScale 0.25 and shoots
// `seq_<move>_<pose>_<n>.png` (n = 1..frames) at sim times start, start + every, ... after the first action. The debug sim
// hold (`region('simHold')`) pauses the loop on the exact step of every action and frame, so the frames do not depend on
// the frame rate of a busy page. Inputs used by the actions are released at the end of each pose. An `eval` action (P2-063)
// runs its expression in the page on its step: a setup such as staging the rat on a swing cord, never a move.
async function runSequence(ctx, step) {
  const { page } = ctx;
  const move = String(step.sequence).replace(/[^a-zA-Z0-9_]/g, '_');
  const station = String(step.station || '');
  const frames = Math.max(1, Number(step.frames ?? 6) | 0);
  const every = Number(step.every ?? 80);
  const first = Number(step.start ?? every);
  const poses = step.poses || ['side', 'three_quarter'];
  const actions = step.actions || [];
  const scale = Number(step.timeScale ?? 0.25);
  const call = (fn, arg) => page.evaluate(fn, arg);
  const hold = () => call(() => window.__nezumi.debug.region('simHold'));
  const holdAt = async (t) => {
    const h = await hold();
    if (h.paused && t <= h.t + 1e-6) return;
    await call((at) => { const d = window.__nezumi.debug; d.region('simHold', { at }); d.region('simHold', { release: true }); }, t);
    await page.waitForFunction((at) => { const h2 = window.__nezumi.debug.region('simHold'); return h2.paused && h2.t >= at - 1e-6; }, t, { timeout: 20000, polling: 16 });
  };
  const release = () => call(() => window.__nezumi.debug.region('simHold', { cancel: true, release: true }));
  const resetInputs = () => call((names) => { const d = window.__nezumi.debug; for (const n of names) d.input(n, n === 'move' || n === 'look' ? [0, 0] : false); }, [...new Set(actions.filter((a) => a.input).map((a) => a.input))]);
  try {
    for (const pose of poses) {
      await resetInputs();
      await release();
      const placed = await call((a) => window.__nezumi.debug.respawn(a), `s_${station}`);
      if (!placed) return { ok: false, error: `sequence ${move}: no anchor s_${station}` };
      // Pose `follow` (P2-059) keeps the game's own follow camera (respawn hands the camera back to it): the third person view.
      if (pose !== 'follow') {
        try { await call((p) => window.__nezumi.debug.setCamera(p), `${station}_${pose}`); }
        catch (e) { return { ok: false, error: `sequence ${move}: ${String(e.message || e).split('\n')[0]}` }; }
      }
      // Let the rat settle (half a second of sim) and the frame render, then play the move slowed down.
      const t = (await hold()).t;
      await holdAt(t + 0.5);
      await call((n) => window.__nezumi.debug.timeScale(n), scale);
      const t0 = (await hold()).t;
      const events = [
        ...actions.map((a) => ({ t: t0 + Number(a.at || 0) / 1000, order: 0, a })),
        ...Array.from({ length: frames }, (_, i) => ({ t: t0 + (first + i * every) / 1000, order: 1, n: i + 1 })),
      ].sort((x, y) => x.t - y.t || x.order - y.order);
      for (const e of events) {
        await holdAt(e.t);
        if (e.a && e.a.eval) await page.evaluate(String(e.a.eval));
        else if (e.a) await call(([n, v]) => window.__nezumi.debug.input(n, v), [e.a.input, e.a.value]);
        else {
          await page.waitForTimeout(60); // two rendered frames of the held state
          const r = await runStep(ctx, { shot: `seq_${move}_${pose}_${e.n}` });
          if (!r.ok) return r;
        }
      }
      await resetInputs();
      await release();
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `sequence ${move}: ${String(e.message || e).split('\n')[0]}` };
  } finally {
    await release().catch(() => {});
    await call(() => window.__nezumi.debug.timeScale(1)).catch(() => {});
  }
}


/**
 * P7-363 (page side): when the sim is held (a script's `S.shot`), runs it for 0.9 s of sim so the camera can ease clear of a
 * subtitle box that came up while it was held, then holds at the next step again. No-op when the sim is not held.
 */
async function runClearOfSubtitle() {
  const d = window.__nezumi && window.__nezumi.debug;
  if (!d) return false;
  const h = d.region('simHold');
  if (!h || !h.paused) return false;
  d.region('simHold', { release: true });
  const t0 = d.clock().t;
  const wall = performance.now();
  while (d.clock().t < t0 + 0.9 && performance.now() - wall < 6000) await new Promise((r) => setTimeout(r, 50));
  const t = d.clock().t;
  d.region('simHold', { at: t });
  d.region('simHold', { release: true });
  const w2 = performance.now();
  while (!(d.region('simHold') || {}).paused && performance.now() - w2 < 3000) await new Promise((r) => setTimeout(r, 25));
  return true;
}
