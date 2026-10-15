#!/usr/bin/env node
// P2B-008 roughness check: what the packed roughness patch (normal map alpha plus the wet patch mask) costs on the GPU, on
// one page per preset and view at DPR 2 (1280 x 720 CSS), the pinned perf views of harness/look_proof/poses.json.
//   node harness/bin/roughcheck.mjs [--views den,ramen_kitchen,shotengai_west,back_alley] [--presets medium,high] [--rounds 2] [--no-build]
// The stable GPU cost (perf.gpuCost.ms, P2B-102) is measured with the patch on, off (region('roughness', {on: false}): the
// materials compile as before P2B-008), on again, and so on for --rounds; the delta is mean(on) - mean(off) on the same
// page and frame, so other GPU users and clock changes between pages do not enter it. Also prints draw calls, programs
// and texture MB in each state. Measure with no other harness run going.
import os from 'node:os';
import path from 'node:path';
import { H, parseArgs, readJSON, writeJSON, nowISO, git } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } from './browser.mjs';
import { measureGpuCost } from './gpucost.mjs';

const args = parseArgs(process.argv.slice(2));
const presets = String(args.presets || 'medium,high').split(',');
const rounds = Math.max(1, Number(args.rounds || 2));
const r3 = (v) => Math.round(v * 1000) / 1000;
const poses = readJSON(H('look_proof', 'poses.json'));
const want = String(args.views || 'den,ramen_kitchen,shotengai_west,back_alley').split(',');
const views = poses.perf.views.filter((v) => want.includes(v.id) && !v.hub);

async function main() {
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  const out = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, gl: gl.renderer, loadAtStart: r3(os.loadavg()[0]), rows: [] };
  console.log(`roughcheck: ${gl.renderer}, load ${out.loadAtStart}`);
  try {
    for (const view of views) {
      for (const preset of presets) {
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
        const status = (await call('region', ['roughness', {}])).value;
        const sample = async (label) => {
          await runStep(ctx, { settle: 0.8 });
          const cost = await measureGpuCost((name, a) => debugCall(page, name, a, 60000));
          const r = await runStep(ctx, { perf: 1500 });
          if (!r.ok) throw new Error(r.error);
          const p = ctx.perf;
          const mem = (await call('region', ['memory'])).value;
          return { label, gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: p.drawCalls, programs: mem?.programs ?? null, textureMB: r3(p.textureMB || 0) };
        };
        const rows = [await sample('on')];
        for (let i = 0; i < rounds; i++) {
          await call('region', ['roughness', { on: false }]);
          rows.push(await sample('off'));
          await call('region', ['roughness', { on: true }]);
          rows.push(await sample('on'));
        }
        const mean = (l) => {
          const v = rows.filter((r) => r.label === l && r.gpuCost != null).map((r) => r.gpuCost);
          return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
        };
        const res = { view: view.id, preset, materials: status?.materials ?? null, wet: status?.wet ?? null, on: r3(mean('on')), off: r3(mean('off')), delta: r3(mean('on') - mean('off')), rows, consoleErrors: log.errors.slice(0, 3) };
        out.rows.push(res);
        console.log(`  ${view.id.padEnd(15)} ${preset.padEnd(6)} on ${res.on} ms, off ${res.off} ms: ${res.delta >= 0 ? '+' : ''}${res.delta} ms (${res.materials} patched materials, ${res.wet} wet), tex ${rows[0].textureMB} MB both ways ${rows.every((r) => r.textureMB === rows[0].textureMB)}`);
        await page.close();
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  out.loadAtEnd = r3(os.loadavg()[0]);
  const file = H('look_proof', 'roughcheck.json');
  writeJSON(file, out);
  console.log(`roughcheck: wrote ${path.relative(process.cwd(), file)} (load ${out.loadAtStart} to ${out.loadAtEnd})`);
}

main().catch((e) => {
  console.error(`roughcheck: ${e.message}`);
  process.exit(1);
});
