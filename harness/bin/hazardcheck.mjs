#!/usr/bin/env node
// P3-007 hazard volumes GPU check (TECH.md "GPU ms per feature, per preset": Gas, smoke and heat cues).
//   node harness/bin/hazardcheck.mjs [--preset medium] [--rounds 3] [--no-build]
// The stable GPU cost (perf.gpuCost.ms, P2B-102) at DPR 2 (1280 x 720 CSS) on one page per view, nothing else changed:
//   before   stealth_lab (no hazards) from the hazard lab's overview pose
//   outside  stealth_lab_hazard from the same pose (the gas cloud, the smoke column and the heat cues on screen), measured with
//            the hazard drawing on, pinned off (region('hazards', {draw: false})), on again ... for --rounds
//   inside   stealth_lab_hazard with the camera in the gas cloud (its back face draw covers the whole frame), on and off
// The cap is on the same page delta (on minus off); before vs outside is quoted beside it. Also draw calls in each state
// (at most 3 added) and the machine load. Writes harness/look_proof/hazardcheck_<preset>.json.
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { H, parseArgs, writeJSON, nowISO, git } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const r3 = (v) => Math.round(v * 1000) / 1000;
const CAPS = { low: 0.4, medium: 0.4, high: 0.6 };
const CALLS_CAP = 3;
const uptime = () => {
  try {
    return execSync('uptime', { encoding: 'utf8' }).trim();
  } catch {
    return `load ${os.loadavg().map(r3).join(' ')}`;
  }
};
/** The lab's overview from rat height (gas, grill, smoke in frame) and a camera inside the gas cloud. */
const VIEWS = {
  outside: { pos: [-1.0, 0.18, -1.6], target: [-0.9, 0.3, 1.0] },
  inside: { pos: [-1.35, 0.2, -0.1], target: [-2.2, 0.15, 0.3] },
};

async function main() {
  const { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } = await import('./browser.mjs');
  const { measureGpuCost } = await import('./gpucost.mjs');
  const rounds = Math.max(1, Number(args.rounds || 3));
  const preset = String(args.preset || 'medium');
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  const out = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, gl: gl.renderer, preset, uptimeAtStart: uptime(), loadAtStart: r3(os.loadavg()[0]), rows: [] };
  console.log(`hazardcheck: ${gl.renderer}; ${preset}; ${out.uptimeAtStart}`);
  const errors = [];
  try {
    const open = async (region) => {
      const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${preset}`, { width: 1280, height: 720, dpr: 2 });
      const ready = await waitReady(page);
      if (!ready.ok) throw new Error(ready.reason);
      const staged = await page.evaluate(async (region) => {
        const D = window.__nezumi.debug;
        await D.loadRegion(region, { time: 'night', weather: 'clear' });
        const t0 = performance.now();
        while (!(D.state().region === region && D.state().player && D.state().player.grounded)) {
          if (performance.now() - t0 > 20000) return `${region} never came`;
          await D.frames(1);
        }
        D.hud(false);
        D.region('aiCones', { on: false });
        return null;
      }, region);
      if (staged) throw new Error(staged);
      return { page, log };
    };
    const sample = async (page, label, pose) => {
      const ctx = { page, shotsDir: H('reports', 'shots'), shots: [], perf: null };
      const set = await debugCall(page, 'setCamera', [pose]);
      if (!set.ok) throw new Error(set.error);
      await runStep(ctx, { settle: 0.8 });
      const info = (await debugCall(page, 'region', ['hazards', {}])).value;
      const cost = await measureGpuCost((name, a) => debugCall(page, name, a, 60000));
      const r = await runStep(ctx, { perf: 1500 });
      if (!r.ok) throw new Error(r.error);
      const p = ctx.perf;
      return { label, gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: p.drawCalls, view: info?.view ?? null, load: r3(os.loadavg()[0]) };
    };
    const mean = (rows, l, k) => {
      const v = rows.filter((r) => r.label === l && r[k] != null).map((r) => r[k]);
      return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
    };

    // Before: the plain lab, same pose.
    const base = await open('stealth_lab');
    const before = [];
    for (let i = 0; i < rounds; i++) before.push(await sample(base.page, 'before', VIEWS.outside));
    errors.push(...base.log.errors.slice(0, 3));
    await base.page.close();

    const lab = await open('stealth_lab_hazard');
    for (const [name, pose] of Object.entries(VIEWS)) {
      const rows = [await sample(lab.page, 'on', pose)];
      for (let i = 0; i < rounds; i++) {
        await debugCall(lab.page, 'region', ['hazards', { draw: false }]);
        rows.push(await sample(lab.page, 'off', pose));
        await debugCall(lab.page, 'region', ['hazards', { draw: true }]);
        rows.push(await sample(lab.page, 'on', pose));
      }
      const cap = CAPS[preset] ?? CAPS.medium;
      const res = {
        view: name,
        preset,
        on: r3(mean(rows, 'on', 'gpuCost')),
        off: r3(mean(rows, 'off', 'gpuCost')),
        delta: r3(mean(rows, 'on', 'gpuCost') - mean(rows, 'off', 'gpuCost')),
        cap,
        callsAdded: r3(mean(rows, 'on', 'drawCalls') - mean(rows, 'off', 'drawCalls')),
        drawn: rows[0].view,
        ...(name === 'outside' ? { before: r3(mean(before, 'before', 'gpuCost')), beforeCalls: r3(mean(before, 'before', 'drawCalls')) } : {}),
        rows,
      };
      res.ok = res.delta <= cap && res.callsAdded <= CALLS_CAP && !!res.drawn && (res.drawn.front + res.drawn.back) > 0;
      out.rows.push(res);
      console.log(
        `  ${name.padEnd(8)} ${preset}: on ${res.on} ms, off ${res.off} ms: ${res.delta >= 0 ? '+' : ''}${res.delta} ms (cap ${cap}) ${res.delta <= cap ? 'OK' : 'OVER'}` +
          `${res.before !== undefined ? `; stealth_lab before ${res.before} ms (${res.beforeCalls} calls)` : ''}; drew ${JSON.stringify(res.drawn)}, calls ${rows.map((r) => r.drawCalls).join('/')} (+${res.callsAdded}, cap ${CALLS_CAP}), load ${rows.map((r) => r.load).join('/')}`,
      );
    }
    errors.push(...lab.log.errors.slice(0, 3));
    await lab.page.close();
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  out.consoleErrors = errors;
  out.uptimeAtEnd = uptime();
  out.loadAtEnd = r3(os.loadavg()[0]);
  const file = H('look_proof', `hazardcheck_${preset}.json`);
  writeJSON(file, out);
  console.log(`hazardcheck: wrote ${path.relative(process.cwd(), file)}; ${out.uptimeAtEnd}`);
  const over = out.rows.filter((r) => !r.ok);
  console.log(`HAZARDCHECK GPU: ${over.length || errors.length ? `OVER: ${over.map((r) => `${r.view} +${r.delta} ms, +${r.callsAdded} calls`).join('; ')}${errors.length ? ` console errors ${errors.length}` : ''}` : 'OK'}`);
  if (over.length || errors.length) process.exit(1);
}

main().catch((e) => {
  console.error(`hazardcheck: ${e.message}`);
  process.exit(1);
});
