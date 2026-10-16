#!/usr/bin/env node
// P2B-025 atmosphere check (drips, steam, lens drops).
//   node harness/bin/atmoscheck.mjs [--views shotengai_west,back_alley,ramen_kitchen] [--rounds 3] [--weather heavy_rain] [--no-build]
// GPU: the stable GPU cost (perf.gpuCost.ms, P2B-102) on one page per row at DPR 2 (1280 x 720 CSS), the pinned perf views
// of harness/look_proof/poses.json on Medium, measured with the atmosphere on, pinned off (region('particles', {on: false}):
// the drips and steam hidden, the lens drops' count 0), on again, and so on for --rounds; the delta is mean(on) - mean(off)
// on the same page and frame. `--weather` overrides each view's weather (heavy_rain: every pane lane, the trickles and the
// lens drops). Also draw calls in each state (at most 5 added a region) and the machine load (`uptime`). Writes
// harness/look_proof/atmoscheck.json.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { H, parseArgs, readJSON, writeJSON, nowISO, git } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const r3 = (v) => Math.round(v * 1000) / 1000;
const CALLS_CAP = 5;
const uptime = () => {
  try {
    return execSync('uptime', { encoding: 'utf8' }).trim();
  } catch {
    return `load ${os.loadavg().map(r3).join(' ')}`;
  }
};

async function gpu() {
  const { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } = await import('./browser.mjs');
  const { measureGpuCost } = await import('./gpucost.mjs');
  const rounds = Math.max(1, Number(args.rounds || 3));
  const poses = readJSON(H('look_proof', 'poses.json'));
  const want = String(args.views || 'shotengai_west,back_alley,ramen_kitchen').split(',');
  const views = poses.perf.views.filter((v) => want.includes(v.id) && !v.hub);
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  const out = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, gl: gl.renderer, uptimeAtStart: uptime(), loadAtStart: r3(os.loadavg()[0]), rows: [] };
  console.log(`atmoscheck: ${gl.renderer}; ${out.uptimeAtStart}`);
  try {
    for (const view of views) {
      const preset = String(args.preset || 'medium');
      const variant = args.weather ? { ...view.variant, weather: String(args.weather) } : view.variant;
      const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${preset}`, { width: 1280, height: 720, dpr: 2 });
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
        { region: view.region, variant },
      );
      if (staged) throw new Error(staged);
      const ctx = { page, shotsDir: H('reports', 'shots'), shots: [], perf: null };
      const placed = await call('region', ['cameraPlace', { feet: view.feet, yaw: view.yaw, pitch: view.pitch }]);
      if (!placed.ok) throw new Error(placed.error);
      const sample = async (label) => {
        await runStep(ctx, { settle: 0.8 });
        const info = (await call('region', ['particles', {}])).value;
        const cost = await measureGpuCost((name, a) => debugCall(page, name, a, 60000));
        const r = await runStep(ctx, { perf: 1500 });
        if (!r.ok) throw new Error(r.error);
        const p = ctx.perf;
        return { label, gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: p.drawCalls, live: info?.live ?? null, textureMB: r3(p.textureMB || 0), load: r3(os.loadavg()[0]) };
      };
      const rows = [await sample('on')];
      for (let i = 0; i < rounds; i++) {
        await call('region', ['particles', { on: false }]);
        rows.push(await sample('off'));
        await call('region', ['particles', { on: true }]);
        rows.push(await sample('on'));
      }
      const mean = (l, k) => {
        const v = rows.filter((r) => r.label === l && r[k] != null).map((r) => r[k]);
        return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
      };
      const res = { view: view.id, preset, variant, on: r3(mean('on', 'gpuCost')), off: r3(mean('off', 'gpuCost')), delta: r3(mean('on', 'gpuCost') - mean('off', 'gpuCost')), callsAdded: r3(mean('on', 'drawCalls') - mean('off', 'drawCalls')), texDeltaMB: r3(mean('on', 'textureMB') - mean('off', 'textureMB')), live: rows[0].live, rows, consoleErrors: log.errors.slice(0, 3) };
      res.ok = res.callsAdded <= CALLS_CAP;
      out.rows.push(res);
      console.log(`  ${view.id.padEnd(15)} ${preset.padEnd(6)} ${variant.weather.padEnd(10)} on ${res.on} ms, off ${res.off} ms: ${res.delta >= 0 ? '+' : ''}${res.delta} ms; live ${JSON.stringify(res.live)}, calls ${rows.map((r) => r.drawCalls).join('/')} (+${res.callsAdded}, cap ${CALLS_CAP}), tex ${rows.map((r) => r.textureMB).join('/')} MB, load ${rows.map((r) => r.load).join('/')}`);
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  out.uptimeAtEnd = uptime();
  out.loadAtEnd = r3(os.loadavg()[0]);
  const file = H('look_proof', `atmoscheck${args.weather ? `_${args.weather}` : ''}.json`);
  writeJSON(file, out);
  console.log(`atmoscheck: wrote ${path.relative(process.cwd(), file)}; ${out.uptimeAtEnd}`);
  const over = out.rows.filter((r) => !r.ok);
  console.log(`ATMOSCHECK GPU: ${over.length ? `OVER: ${over.map((r) => `${r.view} ${r.preset} +${r.callsAdded} calls`).join('; ')}` : 'OK'}`);
  return { ok: over.length === 0 };
}

async function main() {
  const r = await gpu();
  if (!r.ok) process.exit(1);
}

main().catch((e) => {
  console.error(`atmoscheck: ${e.message}`);
  process.exit(1);
});
