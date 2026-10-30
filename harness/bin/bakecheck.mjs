#!/usr/bin/env node
// P2B-006 bake check: what the baked light costs on the GPU, on one page per preset at DPR 2 (1280 x 720 CSS), the pinned
// den perf view of den_medium_dpr2 / den_high_dpr2.
//   node harness/bin/bakecheck.mjs [--region den|<id> (its poses.json perf view)] [--time night] [--presets medium,high] [--no-build] [--rounds 2] [--max-load 4] [--split]
// --split also measures the split geometry with the plain materials (where the cost is: triangles or shader).
// The page is opened with ?bakeab=1 (the build keeps its original geometry), then the stable GPU cost (perf.gpuCost.ms,
// P2B-102, never the raw timer p95) is measured with the bake on, removed (region('bake', {op: 'remove'}): the original
// geometry and the plain programs), on again, and so on for --rounds; the delta is mean(on) - mean(off) on the same page
// and frame. Also prints draw calls, triangles, programs, texture MB and the light gem in each state, and the TECH
// "Lighting standard (P2B)" cap (0.2 ms Medium and High). Measure with no other harness run going.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { H, cliArgs, writeJSON, nowISO, git } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } from './browser.mjs';
import { measureGpuCost } from './gpucost.mjs';

const USAGE = `bakecheck: the baked light's GPU cost on its pinned perf view at DPR 2, per preset (cap 0.2 ms).
  node harness/bin/bakecheck.mjs [--region den|<id>] [--time night] [--presets medium,high] [--rounds 2] [--split] [--no-build] [--max-load 4]
  --region <id>   that region's poses.json perf view (default den)
  --split         also measure the split geometry with the plain materials
  --help          print this and exit
Builds unless --no-build. Writes harness/look_proof/bake/bakecheck_<region>_<time>.json.`;
// P5-057: --help or an unknown flag prints the usage and exits before anything builds or writes.
const args = cliArgs(process.argv.slice(2), ['region', 'time', 'presets', 'rounds', 'split', 'no-build', 'max-load'], USAGE);
const region = String(args.region || 'den');
const time = String(args.time || 'night');
const presets = String(args.presets || 'medium,high').split(',');
const rounds = Math.max(1, Number(args.rounds || 2));
const maxLoad = Number(args['max-load'] ?? 4);
const CAP = { medium: 0.2, high: 0.2 };
/**
 * The pinned view: the den perf view, or (P5-008) for another `--region` its pinned perf view in harness/look_proof/poses.json
 * (perf.views, by id or region), so a region look pass measures its own bake where the camera sees it.
 */
const DEN_VIEW = { feet: [-2.3, 0, 0.95], yaw: Math.PI / 2, pitch: 0.45 };
function viewFor(r) {
  if (r === 'den') return DEN_VIEW;
  const pj = JSON.parse(fs.readFileSync(H('look_proof', 'poses.json'), 'utf8'));
  const pv = pj.perf.views.find((v) => v.id === r) ?? pj.perf.views.find((v) => v.region === r && !v.hub);
  if (!pv) throw new Error(`no perf view for ${r} in harness/look_proof/poses.json`);
  return { feet: pv.feet, yaw: pv.yaw, pitch: pv.pitch };
}
const VIEW = viewFor(region);
const r3 = (v) => Math.round(v * 1000) / 1000;

function otherRuns() {
  try {
    return String(execSync('pgrep -fl "verify.mjs|sweep.mjs|lookproof.mjs|worktrees"', { encoding: 'utf8' })).trim().split('\n').filter((l) => l && !l.includes('bakecheck') && !l.includes('pgrep'));
  } catch {
    return [];
  }
}

async function main() {
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  const out = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, gl: gl.renderer, region, time, view: VIEW, loadAtStart: r3(os.loadavg()[0]), otherRuns: otherRuns(), presets: {} };
  console.log(`bakecheck: ${region} ${time}, ${gl.renderer}, load ${out.loadAtStart}${out.otherRuns.length ? `, other runs: ${out.otherRuns.length}` : ''}`);
  if (out.loadAtStart > maxLoad) console.log(`bakecheck: WARNING load ${out.loadAtStart} over ${maxLoad}: the numbers are noisy`);
  let over = false;
  try {
    for (const preset of presets) {
      const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&bakeab=1&quality=${preset}`, { width: 1280, height: 720, dpr: 2 });
      const ready = await waitReady(page);
      if (!ready.ok) throw new Error(ready.reason);
      const call = (name, a, ms = 120000) => debugCall(page, name, a, ms);
      const staged = await page.evaluate(
        async ({ region, time }) => {
          const D = window.__nezumi.debug;
          await D.loadRegion(region, { time, weather: 'clear' });
          const t0 = performance.now();
          while (!(D.state().region === region && D.state().player && D.state().player.grounded)) {
            if (performance.now() - t0 > 20000) return `${region} never came`;
            await D.frames(1);
          }
          D.hud(false);
          const b = D.region('bake');
          return b && b.state === 'applied' && b.ab ? null : `the bake is not applied with originals kept (${b && b.state})`;
        },
        { region, time },
      );
      if (staged) throw new Error(staged);
      const ctx = { page, shotsDir: H('reports', 'shots'), shots: [], perf: null };
      const placed = await call('region', ['cameraPlace', VIEW]);
      if (!placed.ok) throw new Error(placed.error);
      const sample = async (label) => {
        await runStep(ctx, { settle: 0.8 });
        const cost = await measureGpuCost((name, a) => debugCall(page, name, a, 60000));
        const r = await runStep(ctx, { perf: 1500 });
        if (!r.ok) throw new Error(r.error);
        const p = ctx.perf;
        const mem = (await call('region', ['memory'])).value;
        const light = await page.evaluate(() => window.__nezumi.debug.region('lightResample'));
        const row = { label, gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: p.drawCalls, triangles: p.triangles, programs: mem?.programs ?? null, textureMB: r3(p.textureMB || 0), light };
        console.log(`  ${preset} ${label}: cost ${row.gpuCost} ms (spread ${row.spread}), ${row.drawCalls} calls, ${row.triangles} tris, ${row.programs} programs, ${row.textureMB} MB tex, light ${row.light}`);
        return row;
      };
      const rows = [await sample('on')];
      if (args.split) {
        // Where the cost is: the material patch off, the split geometry kept (`{op: 'shader'}`).
        await call('region', ['bake', { op: 'shader', on: false }]);
        rows.push(await sample('geometry_only'));
        await call('region', ['bake', { op: 'shader', on: true }]);
        rows.push(await sample('on'));
      }
      for (let i = 0; i < rounds; i++) {
        if (!(await call('region', ['bake', { op: 'remove' }])).value) throw new Error('remove failed');
        rows.push(await sample('off'));
        if ((await call('region', ['bake', { op: 'reapply' }])).value !== 'applied') throw new Error('reapply failed');
        rows.push(await sample('on'));
      }
      const mean = (l) => {
        const v = rows.filter((r) => r.label === l && r.gpuCost != null).map((r) => r.gpuCost);
        return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
      };
      const delta = r3(mean('on') - mean('off'));
      const cap = CAP[preset] ?? 0.2;
      const on = rows.find((r) => r.label === 'on');
      const off = rows.find((r) => r.label === 'off');
      const res = { rows, delta, cap, ok: delta <= cap, sameCalls: on.drawCalls === off.drawCalls, samePrograms: on.programs === off.programs, sameTextureMB: on.textureMB === off.textureMB, addedTriangles: on.triangles - off.triangles, consoleErrors: log.errors.slice(0, 3) };
      out.presets[preset] = res;
      if (!res.ok) over = true;
      console.log(`  ${preset}: bake costs ${delta} ms (cap ${cap}) ${res.ok ? 'OK' : 'OVER'}; calls same ${res.sameCalls}, programs same ${res.samePrograms}, texture MB same ${res.sameTextureMB}, +${res.addedTriangles} triangles`);
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  out.loadAtEnd = r3(os.loadavg()[0]);
  const file = H('look_proof', 'bake', `bakecheck_${region}_${time}.json`);
  writeJSON(file, out);
  console.log(`bakecheck: wrote ${path.relative(process.cwd(), file)} (load ${out.loadAtStart} to ${out.loadAtEnd})`);
  if (over) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`bakecheck: ${e.message}`);
  process.exit(1);
});
