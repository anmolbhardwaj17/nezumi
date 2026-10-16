#!/usr/bin/env node
// P2B-024 light shafts check.
//   node harness/bin/volumecheck.mjs [--views den,shotengai_west] [--rounds 3] [--no-build]   GPU A/B (TECH caps)
//   node harness/bin/volumecheck.mjs --shots [--dir harness/reports/shots]                    mean luminance rise per shot
// GPU: the stable GPU cost (perf.gpuCost.ms, P2B-102) on one page per row at DPR 2 (1280 x 720 CSS), the pinned perf views
// of harness/look_proof/poses.json: den on High (den_high_dpr2's view) and shotengai_west on Medium
// (shotengai_west_medium_dpr2's view), measured with the volumes on, pinned off (region('volumes', {on: false}): the
// effect's count 0 is a pass through and the motes are hidden), on again, and so on for --rounds; the delta is
// mean(on) - mean(off) on the same page and frame. Also draw calls in each state (at most 6 added) and the machine load
// (`uptime`). TECH caps: 0.4 ms Medium, 1.0 ms High. Writes harness/look_proof/volumecheck.json.
// Shots: every vol_<view>.png with its vol_<view>__off.png (scenario volumes, volumes_high: the same held frame without the
// volumes): lightcheck's mean of each and the rise, which must stay at most 0.03 (rubric 11, the brief's cap).
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { H, parseArgs, readJSON, writeJSON, nowISO, git } from './lib.mjs';
import { measure } from './lightcheck.mjs';

const args = parseArgs(process.argv.slice(2));
const r3 = (v) => Math.round(v * 1000) / 1000;
const CAPS = { medium: 0.4, high: 1.0 };
const MEAN_CAP = 0.03;
const CALLS_CAP = 6;
const uptime = () => {
  try {
    return execSync('uptime', { encoding: 'utf8' }).trim();
  } catch {
    return `load ${os.loadavg().map(r3).join(' ')}`;
  }
};

async function shots() {
  const dir = path.resolve(String(args.dir || H('reports', 'shots')));
  const files = fs.readdirSync(dir).filter((f) => /^vol_.*\.png$/.test(f) && !f.includes('__off'));
  const rows = [];
  for (const f of files.sort()) {
    const off = f.replace(/\.png$/, '__off.png');
    if (!fs.existsSync(path.join(dir, off))) continue;
    const a = await measure(path.join(dir, f));
    const b = await measure(path.join(dir, off));
    const rise = r3(a.mean - b.mean);
    const row = { shot: f, on: a.mean, off: b.mean, rise, verdictOn: a.verdict, verdictOff: b.verdict, ok: rise <= MEAN_CAP && !(a.verdict !== 'ok' && b.verdict === 'ok') };
    rows.push(row);
    console.log(`  ${f.padEnd(34)} on ${a.mean.toFixed(3)} (${a.verdict}) off ${b.mean.toFixed(3)} (${b.verdict}) rise ${rise >= 0 ? '+' : ''}${rise.toFixed(3)} ${row.ok ? 'OK' : 'OVER'}`);
  }
  const bad = rows.filter((r) => !r.ok);
  console.log(`VOLUMECHECK SHOTS: ${rows.length ? (bad.length ? `OVER ${bad.map((r) => r.shot).join(', ')}` : `OK (${rows.length} pairs, max rise ${Math.max(...rows.map((r) => r.rise)).toFixed(3)}, cap ${MEAN_CAP})`) : 'no vol_ pairs found'}`);
  return { rows, ok: rows.length > 0 && bad.length === 0 };
}

async function gpu() {
  const { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } = await import('./browser.mjs');
  const { measureGpuCost } = await import('./gpucost.mjs');
  const rounds = Math.max(1, Number(args.rounds || 3));
  const poses = readJSON(H('look_proof', 'poses.json'));
  const want = String(args.views || 'den,shotengai_west').split(',');
  // The perf scenarios the brief names: den on High, shotengai_west on Medium.
  const presetOf = { den: 'high', shotengai_west: 'medium' };
  const views = poses.perf.views.filter((v) => want.includes(v.id) && !v.hub);
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  const out = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, gl: gl.renderer, uptimeAtStart: uptime(), loadAtStart: r3(os.loadavg()[0]), rows: [] };
  console.log(`volumecheck: ${gl.renderer}; ${out.uptimeAtStart}`);
  try {
    for (const view of views) {
      const preset = String(args.preset || presetOf[view.id] || 'medium');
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
        { region: view.region, variant: view.variant },
      );
      if (staged) throw new Error(staged);
      const ctx = { page, shotsDir: H('reports', 'shots'), shots: [], perf: null };
      const placed = await call('region', ['cameraPlace', { feet: view.feet, yaw: view.yaw, pitch: view.pitch }]);
      if (!placed.ok) throw new Error(placed.error);
      const sample = async (label) => {
        await runStep(ctx, { settle: 0.8 });
        const info = (await call('region', ['volumes', {}])).value;
        const cost = await measureGpuCost((name, a) => debugCall(page, name, a, 60000));
        const r = await runStep(ctx, { perf: 1500 });
        if (!r.ok) throw new Error(r.error);
        const p = ctx.perf;
        return { label, gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: p.drawCalls, active: info?.active ?? 0, drawn: info?.drawn ?? [], motes: info?.motes?.drawn ?? 0, textureMB: r3(p.textureMB || 0), load: r3(os.loadavg()[0]) };
      };
      const rows = [await sample('on')];
      for (let i = 0; i < rounds; i++) {
        await call('region', ['volumes', { on: false }]);
        rows.push(await sample('off'));
        await call('region', ['volumes', { on: null }]);
        rows.push(await sample('on'));
      }
      const mean = (l, k) => {
        const v = rows.filter((r) => r.label === l && r[k] != null).map((r) => r[k]);
        return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
      };
      const cap = CAPS[preset] ?? CAPS.medium;
      const res = { view: view.id, preset, on: r3(mean('on', 'gpuCost')), off: r3(mean('off', 'gpuCost')), delta: r3(mean('on', 'gpuCost') - mean('off', 'gpuCost')), cap, callsAdded: r3(mean('on', 'drawCalls') - mean('off', 'drawCalls')), texDeltaMB: r3(mean('on', 'textureMB') - mean('off', 'textureMB')), drawn: rows[0].drawn, motes: rows[0].motes, rows, consoleErrors: log.errors.slice(0, 3) };
      res.ok = res.delta <= cap && res.callsAdded <= CALLS_CAP && rows[0].active > 0;
      out.rows.push(res);
      console.log(`  ${view.id.padEnd(15)} ${preset.padEnd(6)} on ${res.on} ms, off ${res.off} ms: ${res.delta >= 0 ? '+' : ''}${res.delta} ms (cap ${cap}) ${res.delta <= cap ? 'OK' : 'OVER'}; drew ${res.drawn.join(',') || 'none'}, motes ${res.motes}, calls ${rows.map((r) => r.drawCalls).join('/')} (+${res.callsAdded}, cap ${CALLS_CAP}), tex ${rows.map((r) => r.textureMB).join('/')} MB, load ${rows.map((r) => r.load).join('/')}`);
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  out.uptimeAtEnd = uptime();
  out.loadAtEnd = r3(os.loadavg()[0]);
  const file = H('look_proof', 'volumecheck.json');
  writeJSON(file, out);
  console.log(`volumecheck: wrote ${path.relative(process.cwd(), file)}; ${out.uptimeAtEnd}`);
  const over = out.rows.filter((r) => !r.ok);
  console.log(`VOLUMECHECK GPU: ${over.length ? `OVER: ${over.map((r) => `${r.view} ${r.preset} +${r.delta} ms, +${r.callsAdded} calls`).join('; ')}` : 'OK'}`);
  return { ok: over.length === 0 };
}

async function main() {
  const r = args.shots ? await shots() : await gpu();
  if (!r.ok) process.exit(1);
}

main().catch((e) => {
  console.error(`volumecheck: ${e.message}`);
  process.exit(1);
});
