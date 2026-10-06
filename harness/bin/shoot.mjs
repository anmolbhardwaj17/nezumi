#!/usr/bin/env node
// Ad hoc screenshots and play-throughs of the built game. Read the resulting PNGs with the Read tool.
import fs from 'node:fs';
import path from 'node:path';
import { PATHS, ROOT, R, parseArgs } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, debugCall, runStep } from './browser.mjs';

const HELP = `shoot.mjs: screenshots of the built game (serves dist/, falls back to public/ for new assets)

  --build                 run npm run build first (otherwise uses the existing dist/)
  --url "<path?query>"    page to open (default "index.html?debug=1")
  --play                  open /play/ on the dashboard instead (http://localhost:4477/play/)
  --region den [--time night] [--weather rain] [--era past]   __nezumi.debug.loadRegion
  --mission M07 [--checkpoint 1]                              __nezumi.debug.startMission
  --camera den.shrine | "x,y,z;tx,ty,tz"                      __nezumi.debug.setCamera
  --hud off                                                   hide the HUD
  --wait 1500             ms to wait before the first shot (default 1200)
  --input "move:0,1:1500 sneak:1 jump:1:100"   action:value[:holdMs] via __nezumi.debug.input (space-separated)
  --keys "KeyW:1500 Space ShiftLeft:800"       raw keyboard: key[:holdMs] (space-separated)
  --eval "<js expression>"                     run in the page (repeatable by separating with ';;')
  --frames 4 --every 500  take a sequence of shots (animation checks)
  --out name              file name (default shot_<time>) -> harness/reports/shots/<name>.png
  --size 1280x720 | --headed

Prints the screenshot paths, console errors and __nezumi.debug.state().`;

const args = parseArgs(process.argv.slice(2));
if (process.argv.length <= 2 || args.help) { console.log(HELP); process.exit(0); }

async function main() {
  if (args.build) {
    const b = npmRun('build');
    if (!b.ok) { console.log(`build failed:\n${b.tail}`); process.exit(1); }
  }
  if (!args.play && !fs.existsSync(R('dist', 'index.html'))) { console.log('dist/index.html missing: run with --build'); process.exit(1); }
  const [w, h] = String(args.size || '1280x720').split('x').map(Number);
  const server = args.play ? null : await startServer();
  const { browser, gl } = await launch({ headed: !!args.headed });
  const base = args.play ? 'http://localhost:4477/play/' : server.url;
  const url = base + (args.url && args.url !== true ? String(args.url).replace(/^\//, '') : 'index.html?debug=1');
  const { page, log } = await openPage(browser, url, { width: w, height: h });
  const ctx = { page, shotsDir: PATHS.shots, shots: [], perf: null };
  const problems = [];
  const step = async (s) => {
    const r = await runStep(ctx, s);
    if (!r.ok) problems.push(r.error);
    else if (s.eval) console.log(`eval ${s.eval} => ${JSON.stringify(r.value) ?? 'undefined'}`);
    return r;
  };
  try {
    const ready = await waitReady(page);
    if (!ready.ok) problems.push(ready.reason);
    else {
      if (args.region) await step({ call: 'loadRegion', args: [String(args.region), Object.fromEntries(['time', 'weather', 'era'].filter((k) => args[k]).map((k) => [k, String(args[k])]))] });
      if (args.mission) await step({ call: 'startMission', args: [String(args.mission), args.checkpoint ? { checkpoint: Number(args.checkpoint) } : {}], timeout: 90000 });
      if (args.camera) {
        const c = String(args.camera);
        const pose = c.includes(';') ? (() => { const [p, t] = c.split(';').map((v) => v.split(',').map(Number)); return { pos: p, target: t }; })() : c;
        await step({ call: 'setCamera', args: [pose] });
      }
      if (args.hud === 'off') await step({ call: 'hud', args: [false] });
      if (args.eval) for (const e of String(args.eval).split(';;')) await step({ eval: e });
      await page.waitForTimeout(Number(args.wait || 1200));
      if (args.input) for (const tok of String(args.input).split(/\s+/).filter(Boolean)) {
        const [action, value, ms] = tok.split(':');
        const v = value && value.includes(',') ? value.split(',').map(Number) : Number(value ?? 1);
        await step({ input: action, value: v, ms: ms ? Number(ms) : 0 });
      }
      if (args.keys) for (const tok of String(args.keys).split(/\s+/).filter(Boolean)) {
        const [key, ms] = tok.split(':');
        await step(ms ? { hold: key, ms: Number(ms) } : { key });
      }
    }
    const name = args.out && args.out !== true ? String(args.out) : `shot_${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const frames = Number(args.frames || 1);
    for (let i = 0; i < frames; i++) {
      await step({ shot: frames > 1 ? `${name}_${i + 1}` : name });
      if (i < frames - 1) await page.waitForTimeout(Number(args.every || 500));
    }
    const st = await debugCall(page, 'state', [], 5000);
    console.log(`webgl: ${gl.renderer}${gl.software ? ' (software)' : ''}`);
    console.log(`screenshots:\n${ctx.shots.map((s) => '  ' + s).join('\n')}`);
    console.log(`state: ${st.ok ? JSON.stringify(st.value) : st.error}`);
    console.log(`console errors: ${log.errors.length}${log.errors.length ? '\n' + log.errors.slice(0, 10).map((e) => '  ' + e.text).join('\n') : ''}`);
    if (log.failedRequests.length) console.log(`failed requests:\n${[...new Set(log.failedRequests)].slice(0, 10).map((r) => '  ' + r).join('\n')}`);
    if (problems.length) console.log(`problems:\n${problems.map((p) => '  ' + p).join('\n')}`);
  } finally {
    await browser.close();
    await server?.close();
  }
  process.exitCode = problems.length || log.errors.length ? 1 : 0;
}

main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
