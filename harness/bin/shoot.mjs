#!/usr/bin/env node
// Ad hoc screenshots and play-throughs of the built game. Read the resulting PNGs with the Read tool.
import fs from 'node:fs';
import path from 'node:path';
import { PATHS, ROOT, R, parseArgs } from './lib.mjs';
import { npmRun, startServer, setOverlay, launch, openPage, waitReady, debugCall, runStep } from './browser.mjs';

const HELP = `shoot.mjs: screenshots of the built game (serves dist/, falls back to public/ for new assets)

  --build                 run npm run build first (otherwise uses the existing dist/)
  --url "<path?query>"    page to open (default "index.html?debug=1")
  --play                  open /play/ on the dashboard instead (http://localhost:4477/play/)
  --region den [--time night] [--weather rain] [--era past]   __nezumi.debug.loadRegion
  --mission M07 [--checkpoint 1]                              __nezumi.debug.startMission
  --camera den.shrine | "x,y,z;tx,ty,tz"                      __nezumi.debug.setCamera (applied AFTER --keys, see below)
  --quality low|medium|high   adds &quality=<q> to the page URL
  --hud off                                                   hide the HUD
  --wait 1500             ms to wait before the first shot (default 1200)
  --input "move:0,1:1500 sneak:true jump:1:100"   action:value[:holdMs] via __nezumi.debug.input (space-separated; value is a number, true/false or "x,y")
  --show-input            show the debug input box (bottom right: input, move, look). Hidden in every shot by default (VERIFY.md
                          rubric 12); a bare --input with no value does the same. Adds &input=1 to the page URL.
  --keys "KeyW:1500 Space ShiftLeft:800"       raw keyboard: key[:holdMs] (space-separated)
  Order: --region, --mission, --keys (then waits up to 10 s for state().scene to change if it will, e.g. Enter on the title),
         --camera, --hud, --eval, --wait, --input. So "--keys Enter --camera 'x,y,z;tx,ty,tz'" shoots the test scene from that pose.
  --eval "<js expression>"                     run in the page (repeatable by separating with ';;')
  --script harness/verify/scripts/x.js         run a page-side script file (async function body, returns {ok, reason, log}); it may call await window.__shot(name)
  Art bench (every delivered image in a real scene, see VERIFY.md):
    --region art_bench --eval "window.__nezumi.debug.region('artBench', {id: 'tex_concrete_wet', view: 'wall_rat_night'})"
    (id: any texture, decal, icon, portrait, keyart or backdrop id; view optional, e.g. floor_high_day; {id, look: 'day'}; {id, normal: 0} flattens normal maps)
  --frames 4 --every 500  take a sequence of shots (animation checks)
  --out name              file name (default shot_<time>) -> harness/reports/shots/<name>.png
  --overlay <dir>         serve <dir>/assets first and merge its manifest (a scratch rigged model: node harness/bin/modelfixture.mjs prints the dir)
  --dist <dir>            serve another build instead of dist/ (A/B against a copy of an older dist)
  --size 1280x720 | --headed
  --dpr 2                 device pixel ratio of the page (default 1; 2 is a Retina Mac)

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
  if (args.overlay && args.overlay !== true) setOverlay(path.resolve(String(args.overlay)));
  // P7-361: --dist <dir> shoots another build (an A/B with a copy of an older dist).
  const server = args.play ? null : await startServer(args.dist && args.dist !== true ? { dist: String(args.dist) } : {});
  const { browser, gl } = await launch({ headed: !!args.headed });
  const base = args.play ? 'http://localhost:4477/play/' : server.url;
  let url = base + (args.url && args.url !== true ? String(args.url).replace(/^\//, '') : 'index.html?debug=1');
  if (args.quality && args.quality !== true) url += `${url.includes('?') ? '&' : '?'}quality=${encodeURIComponent(String(args.quality))}`;
  // The debug input box is hidden on automated pages (P2-045); --show-input (or a bare --input) opts in.
  const showInput = !!args['show-input'] || args.input === true;
  if (showInput) url += `${url.includes('?') ? '&' : '?'}input=1`;
  const { page, log } = await openPage(browser, url, { width: w, height: h, dpr: args.dpr && args.dpr !== true ? Number(args.dpr) : 1 });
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
      if (args.keys) {
        const before = await debugCall(page, 'state', [], 5000);
        const sceneBefore = before.ok ? before.value?.scene : null;
        for (const tok of String(args.keys).split(/\s+/).filter(Boolean)) {
          const [key, ms] = tok.split(':');
          await step(ms ? { hold: key, ms: Number(ms) } : { key });
        }
        // A key may switch scene (Enter on the title). Wait for it so the camera pose lands on the new scene.
        // Not an error if the scene never changes (e.g. movement keys); waits up to 10 s from the title, 1 s elsewhere.
        if (sceneBefore != null) {
          try { await page.waitForFunction((b) => window.__nezumi.debug.state().scene !== b, sceneBefore, { timeout: sceneBefore === 'title' ? 10000 : 1000, polling: 100 }); await page.waitForTimeout(600); }
          catch { /* scene unchanged: fine */ }
        }
      }
      if (args.camera) {
        const c = String(args.camera);
        const pose = c.includes(';') ? (() => { const [p, t] = c.split(';').map((v) => v.split(',').map(Number)); return { pos: p, target: t }; })() : c;
        await step({ call: 'setCamera', args: [pose] });
      }
      if (args.hud === 'off') await step({ call: 'hud', args: [false] });
      if (args.script) {
        const r = await step({ script: String(args.script), timeout: Number(args.scriptTimeout || 180000) });
        console.log(`script ${args.script}: ${r.ok ? 'ok' : 'FAIL ' + r.error}${r.value && r.value.log ? '\n' + r.value.log.join('\n') : ''}`);
      }
      if (args.eval) for (const e of String(args.eval).split(';;')) await step({ eval: e });
      await page.waitForTimeout(Number(args.wait || 1200));
      if (args.input && args.input !== true) for (const tok of String(args.input).split(/\s+/).filter(Boolean)) {
        const [action, value, ms] = tok.split(':');
        const v = value === undefined ? 1 : value === 'true' ? true : value === 'false' ? false : value.includes(',') ? value.split(',').map(Number) : Number(value);
        if (typeof v === 'number' && Number.isNaN(v) || Array.isArray(v) && v.some(Number.isNaN)) { problems.push(`bad --input value in "${tok}"`); continue; }
        await step({ input: action, value: v, ms: ms ? Number(ms) : 0 });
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
