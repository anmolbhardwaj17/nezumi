#!/usr/bin/env node
// P2B-032 glare check.
//   node harness/bin/glarecheck.mjs [--views den:high,den,shotengai_west,back_alley,sg_dawn_roof:high,alley_lamp] [--rounds 3] [--no-build]
//                                                                    GPU A/B (TECH caps), one page per row
//   node harness/bin/glarecheck.mjs --shots [--dir harness/reports/shots]    mean luminance rise per shot pair
// GPU: the stable GPU cost (perf.gpuCost.ms, P2B-102) at DPR 2 (1280 x 720 CSS), measured with the glare on, pinned off
// (region('glare', {on: false}): the effect's count 0 is a pass through and its occlusion pass is skipped), on again, and
// so on for --rounds; the delta is mean(on) - mean(off) on the same page and frame. Views: the pinned perf views of
// harness/look_proof/poses.json (den on Medium and High: the TECH cap rows; shotengai_west and back_alley on Medium), and
// the worst cases looking into the glare (the alley door lamp on Medium, the dawn roof panes on High: 3 sources, ghosts).
// `id:preset` picks the preset (default medium). Also draw calls (none added) and the machine load (`uptime`). TECH caps:
// 0.1 ms Medium, 0.3 ms High. Writes harness/look_proof/glarecheck.json.
// Shots: every glare_<view>.png with its glare_<view>__off.png (scenarios glare, glare_medium: the same held frame without
// the glare): lightcheck's mean of each and the rise, which must stay at most 0.03 (rubric 11, the brief's cap), and no
// shot may go from ok to WARN or FAIL.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { H, parseArgs, readJSON, writeJSON, nowISO, git } from './lib.mjs';
import { measure } from './lightcheck.mjs';

const args = parseArgs(process.argv.slice(2));
const r3 = (v) => Math.round(v * 1000) / 1000;
const CAPS = { medium: 0.1, high: 0.3 };
const MEAN_CAP = 0.03;
const uptime = () => {
  try {
    return execSync('uptime', { encoding: 'utf8' }).trim();
  } catch {
    return `load ${os.loadavg().map(r3).join(' ')}`;
  }
};

// The glare views (harness/verify/scripts/glare.js): feet, the point faced, the camera pitch.
const aim = (feet, at) => Math.atan2(at[0] - feet[0], at[2] - feet[2]);
const GLARE_VIEWS = {
  alley_lamp: { region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, feet: [7.5, 0, 0.6], yaw: aim([7.5, 0, 0.6], [5.05, 0, -1.08]), pitch: -0.4 },
  sg_night_lamp: { region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [9.0, 0, 1.3], yaw: aim([9.0, 0, 1.3], [15, 0, 0.6]), pitch: -0.6 },
  sg_dawn_roof: { region: 'shotengai', variant: { time: 'dawn', weather: 'clear' }, feet: [5.5, 0, -3.2], yaw: aim([5.5, 0, -3.2], [10, 0, 2.31]), pitch: -0.7 },
};

async function shots() {
  const dir = path.resolve(String(args.dir || H('reports', 'shots')));
  const files = fs.readdirSync(dir).filter((f) => /^glare_.*\.png$/.test(f) && !f.includes('__off'));
  const rows = [];
  for (const f of files.sort()) {
    const off = f.replace(/\.png$/, '__off.png');
    if (!fs.existsSync(path.join(dir, off))) continue;
    const a = await measure(path.join(dir, f));
    const b = await measure(path.join(dir, off));
    const rise = r3(a.mean - b.mean);
    const row = { shot: f, on: a.mean, off: b.mean, rise, verdictOn: a.verdict, verdictOff: b.verdict, ok: rise <= MEAN_CAP && !(a.verdict !== 'ok' && b.verdict === 'ok') };
    rows.push(row);
    console.log(`  ${f.padEnd(40)} on ${a.mean.toFixed(3)} (${a.verdict}) off ${b.mean.toFixed(3)} (${b.verdict}) rise ${rise >= 0 ? '+' : ''}${rise.toFixed(3)} ${row.ok ? 'OK' : 'OVER'}`);
  }
  const bad = rows.filter((r) => !r.ok);
  console.log(`GLARECHECK SHOTS: ${rows.length ? (bad.length ? `OVER ${bad.map((r) => r.shot).join(', ')}` : `OK (${rows.length} pairs, max rise ${Math.max(...rows.map((r) => r.rise)).toFixed(3)}, cap ${MEAN_CAP})`) : 'no glare_ pairs found'}`);
  return { rows, ok: rows.length > 0 && bad.length === 0 };
}

async function gpu() {
  const { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } = await import('./browser.mjs');
  const { measureGpuCost } = await import('./gpucost.mjs');
  const rounds = Math.max(1, Number(args.rounds || 3));
  const poses = readJSON(H('look_proof', 'poses.json'));
  const want = String(args.views || 'den:medium,den:high,shotengai_west,back_alley,alley_lamp,sg_dawn_roof:high').split(',');
  const views = want.map((w) => {
    const [id, preset = 'medium'] = w.split(':');
    const v = GLARE_VIEWS[id] ?? poses.perf.views.find((x) => x.id === id && !x.hub);
    if (!v) throw new Error(`unknown view ${id}`);
    return { id, preset, ...v };
  });
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  const out = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, gl: gl.renderer, uptimeAtStart: uptime(), loadAtStart: r3(os.loadavg()[0]), rows: [] };
  console.log(`glarecheck: ${gl.renderer}; ${out.uptimeAtStart}`);
  try {
    for (const view of views) {
      const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${view.preset}`, { width: 1280, height: 720, dpr: 2 });
      const ready = await waitReady(page);
      if (!ready.ok) throw new Error(ready.reason);
      const call = (name, a, ms = 120000) => debugCall(page, name, a, ms);
      const staged = await page.evaluate(
        async ({ region, variant }) => {
          const D = window.__nezumi.debug;
          await D.loadRegion(region, variant);
          const t0 = performance.now();
          while (!(D.state().region === region && D.state().player && D.state().player.grounded)) {
            if (performance.now() - t0 > 20000) return `${region} never came`;
            await D.frames(1);
          }
          D.hud(false);
          return null;
        },
        { region: view.region, variant: view.variant },
      );
      if (staged) throw new Error(staged);
      const ctx = { page, shotsDir: H('reports', 'shots'), shots: [], perf: null };
      const placed = await call('region', ['cameraPlace', { feet: view.feet, yaw: view.yaw, pitch: view.pitch }]);
      if (!placed.ok) throw new Error(placed.error);
      // One held sim step for every sample (the alley's flood carries the rat and moves the frame between samples).
      await runStep(ctx, { settle: 0.8 });
      // The sim timed helpers (harness/verify/scripts/lib/sim.js) as window.__sim, as a scenario script step gets them.
      const lib = fs.readFileSync(H('verify', 'scripts', 'lib', 'sim.js'), 'utf8');
      await page.evaluate(`window.__sim = ${lib.replace(/^(\/\/.*\n)+/, '')};`);
      const held = await page.evaluate(() => window.__sim.holdNow());
      const sample = async (label) => {
        await page.evaluate(() => window.__sim.frames(10));
        const info = (await call('region', ['glare', {}])).value;
        const cost = await measureGpuCost((name, a) => debugCall(page, name, a, 60000));
        const r = await runStep(ctx, { perf: 1500 });
        if (!r.ok) throw new Error(r.error);
        const p = ctx.perf;
        return { label, gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: p.drawCalls, mode: info?.mode ?? null, active: info?.active ?? 0, drawn: (info?.drawn ?? []).map((d) => d.id), textureMB: r3(p.textureMB || 0), load: r3(os.loadavg()[0]) };
      };
      const rows = [await sample('on')];
      for (let i = 0; i < rounds; i++) {
        await call('region', ['glare', { on: false }]);
        rows.push(await sample('off'));
        await call('region', ['glare', { on: null }]);
        rows.push(await sample('on'));
      }
      if (held) await call('region', ['simHold', { release: true }]);
      const mean = (l, k) => {
        const v = rows.filter((r) => r.label === l && r[k] != null).map((r) => r[k]);
        return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
      };
      const cap = CAPS[view.preset] ?? CAPS.medium;
      const res = { view: view.id, preset: view.preset, mode: rows[0].mode, on: r3(mean('on', 'gpuCost')), off: r3(mean('off', 'gpuCost')), delta: r3(mean('on', 'gpuCost') - mean('off', 'gpuCost')), cap, callsAdded: r3(mean('on', 'drawCalls') - mean('off', 'drawCalls')), texDeltaMB: r3(mean('on', 'textureMB') - mean('off', 'textureMB')), drawn: rows[0].drawn, rows, consoleErrors: log.errors.slice(0, 3) };
      // The occlusion step is one tiny draw (a GLARE_MAX x 1 target) while a source is on screen.
      res.ok = res.delta <= cap && res.callsAdded <= 1;
      out.rows.push(res);
      console.log(`  ${view.id.padEnd(15)} ${view.preset.padEnd(6)} on ${res.on} ms, off ${res.off} ms: ${res.delta >= 0 ? '+' : ''}${res.delta} ms (cap ${cap}) ${res.delta <= cap ? 'OK' : 'OVER'}; ${res.mode}, drew ${res.drawn.join(',') || 'none'}, calls ${rows.map((r) => r.drawCalls).join('/')}, tex ${rows.map((r) => r.textureMB).join('/')} MB, load ${rows.map((r) => r.load).join('/')}`);
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  out.uptimeAtEnd = uptime();
  out.loadAtEnd = r3(os.loadavg()[0]);
  const file = H('look_proof', 'glarecheck.json');
  writeJSON(file, out);
  console.log(`glarecheck: wrote ${path.relative(process.cwd(), file)}; ${out.uptimeAtEnd}`);
  const over = out.rows.filter((r) => !r.ok);
  console.log(`GLARECHECK GPU: ${over.length ? `OVER: ${over.map((r) => `${r.view} ${r.preset} +${r.delta} ms, +${r.callsAdded} calls`).join('; ')}` : 'OK'}`);
  return { ok: over.length === 0 };
}

async function main() {
  const r = args.shots ? await shots() : await gpu();
  if (!r.ok) process.exit(1);
}

main().catch((e) => {
  console.error(`glarecheck: ${e.message}`);
  process.exit(1);
});
