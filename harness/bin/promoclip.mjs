#!/usr/bin/env node
// P7-449: frame by frame capture of game footage for the promo / hover thumbnail clip. Capture only, no game code.
// Each clip opens a fresh page (debug=1), turns lockstep on at time scale 1 (every render frame runs exactly one 1/60 s
// step), runs the clip's `setup` (an async function body with D = window.__nezumi.debug), waits for its `ready` expression,
// then grabs `frames` pictures, `every` render frames apart (2 = 30 fps of game time). The picture is the WebGL canvas
// read with toDataURL in the same task as the render (right after `debug.frames(n)` resolves), so the DOM layers (HUD,
// subtitles, letterbox, fades, debug boxes) are never in it, and a loaded machine only makes the capture slower, never
// choppier.
//   node harness/bin/promoclip.mjs <plan.json> [--only a,b] [--size 1920x1080] [--quality high]
// plan.json: {"clips": [{"name", "query"?, "setup", "ready"?, "frames", "every"?, "pre"?}]}
// Output: harness/reports/promo/frames/<name>/NNNN.jpg
import fs from 'node:fs';
import path from 'node:path';
import { H } from './lib.mjs';
import { launch, openPage, startServer, waitReady } from './browser.mjs';

const argv = process.argv.slice(2);
const planFile = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--only' && argv[argv.indexOf(a) - 1] !== '--size' && argv[argv.indexOf(a) - 1] !== '--quality');
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
if (!planFile) {
  console.log('usage: node harness/bin/promoclip.mjs <plan.json> [--only a,b] [--size 1920x1080] [--quality high]');
  process.exit(1);
}
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const only = opt('only', '') ? opt('only', '').split(',') : null;
const [W, Hh] = opt('size', '1920x1080').split('x').map(Number);
const quality = opt('quality', 'high');
const outRoot = H('reports', 'promo', 'frames');

const server = await startServer();
const { browser, gl } = await launch();
console.log(`gl: ${gl.renderer}${gl.software ? ' (software)' : ''}`);
try {
  for (const clip of plan.clips) {
    if (only && !only.includes(clip.name)) continue;
    const t0 = Date.now();
    const dir = path.join(outRoot, clip.name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const url = `${server.url}index.html?debug=1&quality=${quality}${clip.query ? `&${clip.query}` : ''}`;
    const { page, log } = await openPage(browser, url, { width: W, height: Hh });
    const ready = await waitReady(page, 120000);
    if (!ready.ok) { console.log(`${clip.name}: page not ready: ${ready.reason}`); await page.close(); continue; }
    page.setDefaultTimeout(600000);
    const res = await page.evaluate(async (c) => {
      const D = window.__nezumi.debug;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const setup = new Function('D', 'sleep', `return (async () => { ${c.setup} })();`);
      await setup(D, sleep);
      if (c.ready) {
        const isReady = new Function('D', `return (${c.ready});`);
        const until = Date.now() + 240000;
        while (!isReady(D)) {
          if (Date.now() > until) return { ok: false, reason: `ready never true: ${c.ready}`, state: JSON.stringify(D.ui('state').cutscene ?? null).slice(0, 400) };
          await D.frames(1);
        }
      }
      if (c.pre) { const pre = new Function('D', 'sleep', `return (async () => { ${c.pre} })();`); await pre(D, sleep); }
      const canvases = [...document.querySelectorAll('canvas')];
      const cv = canvases.filter((k) => k.width > 0).sort((a, b) => b.width * b.height - a.width * a.height)
        .find((k) => { try { return !!(k.getContext('webgl2') || k.getContext('webgl')); } catch { return false; } });
      if (!cv) return { ok: false, reason: 'no webgl canvas' };
      const out = [];
      const info = [];
      for (let i = 0; i < c.frames; i++) {
        const clk = await D.frames(c.every ?? 2);
        // Same task as the render: the drawing buffer is still there.
        out.push(cv.toDataURL('image/jpeg', 0.95));
        if (c.input) { const step = new Function('D', 'i', c.input); step(D, i); }
        if (i === 0 || i === c.frames - 1) info.push({ i, t: clk.seconds ?? clk.t, cut: JSON.stringify(D.ui('state').cutscene ? { shot: D.ui('state').cutscene.shot, shotT: D.ui('state').cutscene.shotT } : null) });
      }
      const probe = c.probe ? String(new Function('D', `return (${c.probe});`)(D)) : undefined;
      return { ok: true, frames: out, size: [cv.width, cv.height], info, probe };
    }, clip);
    if (!res.ok) { console.log(`${clip.name}: FAILED ${res.reason} ${res.state ?? ''}`); await page.close(); continue; }
    res.frames.forEach((d, i) => fs.writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(d.split(',')[1], 'base64')));
    console.log(`${clip.name}: ${res.frames.length} frames ${res.size.join('x')} in ${Math.round((Date.now() - t0) / 1000)} s; ${JSON.stringify(res.info)}; console errors ${log.errors.length}${res.probe ? `; probe ${res.probe}` : ''}`);
    if (log.errors.length) console.log(`  errors: ${log.errors.slice(0, 3).map((e) => e.text).join(' | ')}`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
