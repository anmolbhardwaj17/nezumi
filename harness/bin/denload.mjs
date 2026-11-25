#!/usr/bin/env node
// P7-406: cold den load timing, A/B. Each rep opens a fresh page on the title (debug), waits on it like a player would
// (the title's look ahead and warms run), then times `D.loadRegion('den')` and reads `region('loadProfile')`.
// With two or more dist folders the reps alternate between them (same load window), and the medians are printed per dist.
//
//   node harness/bin/denload.mjs [--dist dist,<other dist>] [--reps 4] [--title 8] [--query a=1&b=2] [--region den]
//     [--profile desktop|phone_low] [--throttle 4]
// Prints each load's wall ms, its loadProfile stages and the machine load; writes harness/reports/denload_<name>.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { ROOT, cliArgs } from './lib.mjs';
import { launch, openPage, waitReady, runStep } from './browser.mjs';

const USAGE = 'node harness/bin/denload.mjs [--dist dist,<dir>] [--reps 4] [--title 8] [--query k=v] [--region den] [--profile desktop|phone_low] [--throttle 1] [--name x]';
const args = cliArgs(process.argv.slice(2), ['dist', 'reps', 'title', 'query', 'region', 'profile', 'throttle', 'name', 'help'], USAGE);
if (args.help) { console.log(USAGE); process.exit(0); }
const dists = String(args.dist || 'dist').split(',').map((d) => path.resolve(ROOT, d));
const reps = Number(args.reps) || 4;
const titleS = args.title !== undefined ? Number(args.title) : 8;
const region = String(args.region || 'den');
const query = args.query ? `&${String(args.query)}` : '';
const PROFILES = {
  desktop: { width: 1280, height: 720, dpr: 1, touch: false, quality: 'medium' },
  phone_low: { width: 844, height: 390, dpr: 2, touch: true, quality: 'low' },
};
const prof = PROFILES[String(args.profile || 'desktop')];
if (!prof) { console.error(USAGE); process.exit(2); }
const throttle = Number(args.throttle) || 1;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ktx2': 'image/ktx2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml' };
function serve(dist) {
  const roots = [path.join(ROOT, 'public'), dist];
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    for (const root of roots) {
      const f = path.join(root, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
      if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(f).pipe(res);
        return;
      }
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((q) => server.close(q)) })));
}
const loadNow = () => Math.round(os.loadavg()[0] * 100) / 100;
const servers = await Promise.all(dists.map(serve));
const { browser } = await launch();
const rows = [];
try {
  for (let r = 0; r < reps; r++) {
    for (let k = 0; k < dists.length; k++) {
      const i = r % 2 === 0 ? k : dists.length - 1 - k; // ABBA order
      const { page, log } = await openPage(browser, `${servers[i].url}index.html?debug=1&verify=1&quality=${prof.quality}${query}`, prof);
      const ready = await waitReady(page, 90000);
      if (!ready.ok) throw new Error(`not ready: ${ready.reason}`);
      if (throttle > 1) await runStep({ page, shotsDir: os.tmpdir(), shots: [], perf: null }, { cpuThrottle: throttle });
      await page.waitForTimeout(titleS * 1000);
      const l0 = loadNow();
      const res = await page.evaluate(async (id) => {
        const D = window.__nezumi.debug;
        const longs = [];
        const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longs.push(Math.round(e.duration)); });
        try { po.observe({ type: 'longtask', buffered: false }); } catch { /* none */ }
        const t0 = performance.now();
        await D.loadRegion(id);
        const ms = performance.now() - t0;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        po.disconnect();
        const p = D.region('loadProfile') || {};
        delete p.after;
        return { ms: Math.round(ms), prof: p, longs: longs.sort((a, b) => b - a).slice(0, 6), warm: window.__nezumi.debug.ui?.('state')?.titleWarm ?? null };
      }, region);
      const row = { dist: path.relative(ROOT, dists[i]) || dists[i], rep: r, ms: res.ms, load: l0, longs: res.longs, prof: res.prof, errors: log.errors.map((e) => e.text).slice(0, 3) };
      rows.push(row);
      const st = Object.entries(res.prof).filter(([kk, v]) => typeof v === 'number' && v >= 5).map(([kk, v]) => `${kk} ${v}`).join(', ');
      console.log(`${row.dist} rep ${r}: ${res.ms} ms (load ${l0}) longs [${res.longs.join(',')}] ${st}${row.errors.length ? ` ERR ${row.errors.join(' | ')}` : ''}`);
      await page.close();
    }
  }
} finally {
  await browser.close().catch(() => {});
  for (const s of servers) await s.close();
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
for (const d of dists) {
  const mine = rows.filter((x) => x.dist === (path.relative(ROOT, d) || d));
  console.log(`median ${path.relative(ROOT, d) || d}: ${med(mine.map((x) => x.ms))} ms over ${mine.length} (loads ${mine.map((x) => x.load).join(', ')})`);
}
const out = path.join(ROOT, 'harness', 'reports', `denload_${args.name || region}.json`);
fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), region, reps, titleS, query, profile: args.profile || 'desktop', throttle, rows }, null, 1));
console.log(`wrote ${path.relative(ROOT, out)}`);
