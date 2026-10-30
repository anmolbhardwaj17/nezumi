#!/usr/bin/env node
// P2B-009 reflection check: what the wet surface reflections cost on the GPU (the High SSR, the Medium reflection cards), on
// one page per preset and view at DPR 2 (1280 x 720 CSS): the pinned perf views of harness/look_proof/poses.json plus the
// street (test_street, night rain, its `puddle` camera: the street_high_dpr2 view).
//   node harness/bin/reflectcheck.mjs [--views street,shotengai_west,den,ramen_kitchen,back_alley] [--presets medium,high]
//                                     [--rounds 2] [--focus 3] [--max-load <n>] [--wait-load 600] [--no-build]
// The stable GPU cost (perf.gpuCost.ms, P2B-102) is measured with the reflections on, off (region('reflections', {ssr:
// false, cards: false}): the SSR passes and the sentinel skipped, the cards not drawn; no recompile), on again, and so on
// for --rounds; the delta is mean(on) - mean(off) on the same page and frame. `--focus 3` measures the SSR limited to 3 m
// round the camera focus as a third state. Also prints draw calls, the cards drawn, the SSR target MB and texture MB.
// Measure with no other harness run going.
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { H, cliArgs, readJSON, writeJSON, nowISO, git } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } from './browser.mjs';
import { measureGpuCost } from './gpucost.mjs';

const USAGE = `reflectcheck: the wet reflections' GPU cost (High SSR, Medium cards) on pinned perf views at DPR 2.
  node harness/bin/reflectcheck.mjs [--views street,shotengai_west,den,ramen_kitchen,back_alley] [--presets medium,high]
                                    [--rounds 2] [--focus 3] [--max-load <n>] [--wait-load 600] [--no-build]
  --views <ids>   poses.json perf view ids (plus street). The default set writes harness/look_proof/reflectcheck.json;
                  any other set writes harness/look_proof/reflectcheck_<id>_<id>.json, so a region run never clobbers it.
  --help          print this and exit
Builds unless --no-build.`;
// P5-057: --help or an unknown flag prints the usage and exits before anything builds or writes.
const args = cliArgs(process.argv.slice(2), ['views', 'presets', 'rounds', 'focus', 'max-load', 'wait-load', 'no-build'], USAGE);
const presets = String(args.presets || 'medium,high').split(',');
const rounds = Math.max(1, Number(args.rounds || 2));
const focus = Number(args.focus || 0);
const r3 = (v) => Math.round(v * 1000) / 1000;
// The same page on/off A/B is relative, so it holds under moderate load: no load cap by default (the load is recorded next
// to every number; a single high load outlier is noise). --max-load waits for a quieter machine (up to --wait-load s).
const maxLoad = Number(args['max-load'] ?? Infinity);
const waitSec = Number(args['wait-load'] ?? 600);

/** Other harness runs that open browser pages (same rule as lookproof.mjs), not this process. */
function otherHarnessRuns() {
  const r = spawnSync('pgrep', ['-fl', 'harness/bin/(verify|shoot|sweep|flakecheck|lookproof|screencast)\\.mjs'], { encoding: 'utf8' });
  return String(r.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => {
    const [pid, exe] = l.split(/\s+/);
    return Number(pid) !== process.pid && /(^|\/)node$/.test(exe || '');
  });
}

/** Waits (15 s polls, up to --wait-load s) for the 1 minute load under --max-load with no other harness run going. */
async function waitQuiet() {
  const t0 = Date.now();
  while ((os.loadavg()[0] >= maxLoad || otherHarnessRuns().length > 0) && Date.now() - t0 < waitSec * 1000) await new Promise((r) => setTimeout(r, 15000));
  return { load: r3(os.loadavg()[0]), waitedSec: Math.round((Date.now() - t0) / 1000), others: otherHarnessRuns().length };
}
const poses = readJSON(H('look_proof', 'poses.json'));
const DEFAULT_VIEWS = 'street,shotengai_west,den,ramen_kitchen,back_alley';
const want = String(args.views || DEFAULT_VIEWS).split(',').map((v) => v.trim()).filter(Boolean);
/** P5-056: the default set owns the committed reflectcheck.json; any other set writes its own file. */
function reflectOutName(views) {
  return views.join(',') === DEFAULT_VIEWS ? 'reflectcheck.json' : `reflectcheck_${views.map((v) => v.replace(/[^a-zA-Z0-9_-]/g, '_')).join('_')}.json`;
}
const STREET = { id: 'street', region: 'test_street', variant: { time: 'night', weather: 'rain' }, camera: 'puddle' };
const views = [...(want.includes('street') ? [STREET] : []), ...poses.perf.views.filter((v) => want.includes(v.id) && !v.hub)];

async function main() {
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  const out = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, gl: gl.renderer, loadAtStart: r3(os.loadavg()[0]), rows: [] };
  console.log(`reflectcheck: ${gl.renderer}, load ${out.loadAtStart}`);
  try {
    for (const view of views) {
      for (const preset of presets) {
        try {
        const quiet = await waitQuiet();
        if (quiet.waitedSec > 0 || quiet.others > 0) console.log(`  (waited ${quiet.waitedSec} s: load ${quiet.load}, other runs ${quiet.others})`);
        const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${preset}`, { width: 1280, height: 720, dpr: 2 });
        const ready = await waitReady(page);
        if (!ready.ok) throw new Error(ready.reason);
        const call = (name, a, ms = 120000) => debugCall(page, name, a, ms);
        const staged = await page.evaluate(
          async ({ region, variant, camera }) => {
            const D = window.__nezumi.debug;
            await D.loadRegion(region, variant);
            const t0 = performance.now();
            while (!(D.state().region === region && (camera || (D.state().player && D.state().player.grounded)))) {
              if (performance.now() - t0 > 20000) return `${region} never came`;
              await D.frames(1);
            }
            D.hud(false);
            if (camera) D.setCamera(camera);
            return null;
          },
          { region: view.region, variant: view.variant, camera: view.camera || null },
        );
        if (staged) throw new Error(staged);
        const ctx = { page, shotsDir: H('reports', 'shots'), shots: [], perf: null };
        if (!view.camera) {
          const placed = await call('region', ['cameraPlace', { feet: view.feet, yaw: view.yaw, pitch: view.pitch }]);
          if (!placed.ok) throw new Error(placed.error);
        }
        const set = async (on, radius = 0) => (await call('region', ['reflections', { ssr: on ? null : false, cards: on ? null : false, focusRadius: radius }])).value;
        const sample = async (label) => {
          await runStep(ctx, { settle: 0.8 });
          const cost = await measureGpuCost((name, a) => debugCall(page, name, a, 60000));
          // The perf window waits on rAF frames: under heavy load one stalled past runStep's fixed 31.5 s (P2B-009, the
          // alley's High row). Give it 90 s and one retry before the row is given up.
          let r = await debugCall(page, 'perf', [1500], 90000);
          if (!r.ok) r = await debugCall(page, 'perf', [1500], 90000);
          if (!r.ok) throw new Error(`${label}: ${r.error}`);
          const p = r.value;
          const info = (await call('region', ['reflections', {}])).value;
          return { label, load: r3(os.loadavg()[0]), gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: p.drawCalls, triangles: p.triangles, textureMB: r3(p.textureMB || 0), renderbufferMB: r3(p.renderbufferMB || 0), cards: info?.cards ? { cards: info.cards.cards, visible: info.cards.visible, drawCalls: info.cards.drawCalls } : null, ssrActive: info?.ssr?.active ?? false, ssrMB: info?.ssr?.targetMB ?? 0, strength: info?.strength ?? 0 };
        };
        await set(true);
        const rows = [await sample('on')];
        for (let i = 0; i < rounds; i++) {
          await set(false);
          rows.push(await sample('off'));
          await set(true);
          rows.push(await sample('on'));
          if (focus > 0 && preset === 'high') {
            await set(true, focus);
            rows.push(await sample('focus'));
            await set(true, 0);
          }
        }
        const mean = (l) => {
          const v = rows.filter((r) => r.label === l && r.gpuCost != null).map((r) => r.gpuCost);
          return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
        };
        const on = rows[0];
        const off = rows.find((r) => r.label === 'off');
        const res = {
          view: view.id,
          preset,
          on: r3(mean('on')),
          off: r3(mean('off')),
          delta: r3(mean('on') - mean('off')),
          focus: mean('focus') === null ? null : r3(mean('focus') - mean('off')),
          drawCallsOn: on.drawCalls,
          drawCallsOff: off?.drawCalls ?? null,
          cards: on.cards,
          strength: on.strength,
          ssrActive: on.ssrActive,
          ssrMB: on.ssrMB,
          textureMB: on.textureMB,
          loadAtStart: quiet.load,
          rows,
          consoleErrors: log.errors.slice(0, 3),
        };
        out.rows.push(res);
        console.log(
          `  ${view.id.padEnd(15)} ${preset.padEnd(6)} load ${quiet.load}: on ${res.on} ms, off ${res.off} ms: ${res.delta >= 0 ? '+' : ''}${res.delta} ms${res.focus !== null ? ` (3 m focus: +${res.focus})` : ''}; calls ${res.drawCallsOff} -> ${res.drawCallsOn}; ${res.ssrActive ? `ssr on (${res.ssrMB} MB targets)` : 'ssr off'}; cards ${res.cards ? `${res.cards.cards} (${res.cards.visible} lit, ${res.cards.drawCalls} call)` : 'none'}; wet ${res.strength}; tex ${res.textureMB} MB`,
        );
        await page.close();
        } catch (e) {
          // One row that fails (a stalled page) is recorded and the run goes on to the next view.
          out.rows.push({ view: view.id, preset, error: String(e.message || e) });
          console.log(`  ${view.id.padEnd(15)} ${preset.padEnd(6)} FAILED: ${e.message || e}`);
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  out.loadAtEnd = r3(os.loadavg()[0]);
  const file = H('look_proof', reflectOutName(want));
  writeJSON(file, out);
  console.log(`reflectcheck: wrote ${path.relative(process.cwd(), file)} (load ${out.loadAtStart} to ${out.loadAtEnd})`);
}

main().catch((e) => {
  console.error(`reflectcheck: ${e.message}`);
  process.exit(1);
});
