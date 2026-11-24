#!/usr/bin/env node
// P2B-006 bake check: what the baked light costs on the GPU, on one page per preset at DPR 2 (1280 x 720 CSS), the pinned
// den perf view of den_medium_dpr2 / den_high_dpr2.
//   node harness/bin/bakecheck.mjs [--region den|<id> (its poses.json perf view)] [--time night] [--presets medium,high] [--no-build] [--reps 9] [--max-load 4] [--max-spread 0.04] [--split]
// --split also measures the split geometry with the plain materials (where the cost is: triangles or shader).
// The page is opened with ?bakeab=1 (the build keeps its original geometry), then the stable GPU cost (perf.gpuCost.ms,
// P2B-102, never the raw timer p95; a sample with a disturbed bench is taken again) is measured in --reps interleaved reps on the same page: each rep measures the bake on
// and removed (region('bake', {op: 'remove'}): the original geometry and the plain programs), the order turned every rep
// (on off, off on, ...). P5-087: the cap is judged on the median of the per rep differences on minus off (bakejudge.mjs;
// P5-085 resolved about 0.01 ms this way at load 3 to 6, where one old reading swung 0.1 ms), with their spread (IQR) and
// the 1 minute load printed; a load over --max-load at any sample or a spread over --max-spread is NOISY, not judged.
// Also prints draw calls, triangles, programs, texture MB and the light gem in each state, and the TECH "Lighting standard
// (P2B)" cap (0.2 ms Medium and High). Measure with no other harness run going.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { H, cliArgs, writeJSON, nowISO, git } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } from './browser.mjs';
import { benchCost } from './gpucost.mjs';
import { BAKE_JUDGE_DEFAULTS, judgeBake, judgeText, pairedDiffs, repOrder } from './bakejudge.mjs';

const USAGE = `bakecheck: the baked light's GPU cost on its pinned perf view at DPR 2, per preset (cap 0.2 ms).
  node harness/bin/bakecheck.mjs [--region den|<id>] [--time night] [--presets medium,high] [--reps 9] [--split] [--no-atlas] [--no-build] [--max-load 4] [--max-spread 0.04]
  --region <id>     that region's poses.json perf view (default den)
  --reps N          interleaved on/off reps per preset (default 9, at least 3; --rounds is the old name)
  --split           also measure the split geometry with the plain materials in each rep
  --no-hold         measure the live, moving scene (default: the sim is held on one step for every sample)
  --morning         lay the P6-038 morning over the region first (region('morning', {on: true}))
  --no-atlas        P7-145: every bake target on split geometry (?bakeatlas=0), the atlas A/B; the report gets _noatlas
  --atlas-ab        P7-145: a third state in every rep, the bake with every target on split geometry (as before the atlas),
                    so one run gives the bake cost with the atlas, without it, and their paired difference
  --max-load N      a 1 minute load over N at any sample makes the preset NOISY (default 4)
  --max-spread MS   an IQR of the paired differences over MS makes it NOISY (default 0.04)
  --help            print this and exit
The cap is judged on the median of the per rep differences (on minus off). Exit 1 when a preset is OVER, 2 when none is
OVER but one is NOISY. Builds unless --no-build. Writes harness/look_proof/bake/bakecheck_<region>_<time>.json.`;
// P5-057: --help or an unknown flag prints the usage and exits before anything builds or writes.
const args = cliArgs(process.argv.slice(2), ['region', 'time', 'presets', 'reps', 'rounds', 'split', 'no-build', 'max-load', 'max-spread', 'morning', 'no-hold', 'no-atlas', 'atlas-ab'], USAGE);
const region = String(args.region || 'den');
const time = String(args.time || 'night');
const presets = String(args.presets || 'medium,high').split(',');
const reps = Math.max(BAKE_JUDGE_DEFAULTS.minReps, Number(args.reps ?? args.rounds ?? 9));
const maxLoad = Number(args['max-load'] ?? BAKE_JUDGE_DEFAULTS.maxLoad);
const maxSpread = Number(args['max-spread'] ?? BAKE_JUDGE_DEFAULTS.maxSpread);
const CAP = { medium: 0.2, high: 0.2 };
/** A sample whose bench pairs spread more than this (relative, gpucost.mjs) is measured again (P5-087). */
const BENCH_RETRY = 0.03;
/** Two warm up bench runs in a row within this (relative) mean the GPU clock is steady (P6-038). */
const WARM_AGREE = 0.02;
/**
 * P6-079: a fixed settle of back to back bench runs before the first sample of every preset page, whatever they read. Under a
 * sustained GPU load the M2 holds a boost clock for about 7 s and then drifts to ~20 percent slower over the next ~8 s
 * (bench of 40 frames: 180 ms for 7 s, 211 ms by 12 s). The per sample warm up (two runs within 2 percent) saw the plateau and
 * stopped at 0.9 s, so sample 1 (High) or samples 1 to 3 (Medium) read the boost clock: rooftops day High on 4.38 against
 * 5.2 to 5.3 in every later sample (pair -0.84, rep 0 both runs), Medium off 2.45 against 2.93 after. The same fixed time on
 * every run, never judged by value, so the clock is settled when sampling starts.
 */
const WARM_SETTLE_MS = 25000;
/**
 * P6-079: before rep 0 every state is entered PRIME_ROUNDS times and benched for PRIME_STATE_MS, so the one time costs of a
 * state (the plain programs the first remove compiles, buffers first drawn, the driver's own pipeline work) are paid before
 * sampling and not inside the first pairs. A fixed procedure, the same on every run, never decided by a reading.
 */
const PRIME_ROUNDS = 2;
const PRIME_STATE_MS = 4000;
/**
 * P6-079: one sample (9 lo/hi pairs, the median slope) reads 0.03 ms (0.6 percent) apart from the next one in the SAME state
 * on the SAME visit (rooftops day High, off: 5.296 and 5.286, 5.454 and 5.384, 5.384 and 5.486), with each sample's own runs
 * inside 1 percent: the GPU clock moves slower than a run and faster than the gap between samples. A paired difference of two
 * such samples has an IQR of 0.05 against the 0.04 limit, so a visit takes VISIT_SAMPLES samples and counts their mean (sd
 * divided by 1.7). The same on every run, state and preset; nothing is picked by value.
 */
const VISIT_SAMPLES = 3;
/** Lo/hi bench pairs per sample (gpucost default 7 pairs of 8 and 40 frames) and a longer hi run (64 frames, the debug cap): the slope divides the run's timing jitter by hi minus lo, so 56 frames read steadier than 32 (P6-038). */
const BENCH_REPS = 9;
const BENCH_LO = 8;
const BENCH_HI = 64;
/** One stable GPU cost sample (gpucost.mjs measureGpuCost with the raw run times kept for the report): warm hi runs, then interleaved lo/hi pairs. */
async function measureRaw(call) {
  const bench = async (n) => {
    const v = await call('region', ['gpuBench', { n, reps: 1 }]);
    if (!v.ok || !Array.isArray(v.value) || v.value.length !== 1) return null;
    return v.value[0];
  };
  for (let i = 0; i < 3; i++) await bench(BENCH_HI);
  const rawLo = [];
  const rawHi = [];
  for (let i = 0; i < BENCH_REPS; i++) {
    rawLo.push(await bench(BENCH_LO));
    rawHi.push(await bench(BENCH_HI));
  }
  const c = benchCost(rawLo, rawHi, BENCH_LO, BENCH_HI);
  return c ? { ...c, rawLo, rawHi } : { ms: null, spread: null, rawLo, rawHi };
}
/**
 * The pinned view: the den perf view, or (P5-008) for another `--region` its pinned perf view in harness/look_proof/poses.json
 * (perf.views, by id or region), so a region look pass measures its own bake where the camera sees it.
 */
const DEN_VIEW = { feet: [-2.3, 0, 0.95], yaw: Math.PI / 2, pitch: 0.45, region: 'den', weather: 'clear' };
function viewFor(r, t) {
  if (r === 'den') return DEN_VIEW;
  const pj = JSON.parse(fs.readFileSync(H('look_proof', 'poses.json'), 'utf8'));
  // P6-038: a region with a perf view per time of day is measured on the one for --time (the first view of shotengai is the
  // night rain one, so `--time day` measured a day bake under rain, not the clear morning).
  const inRegion = (v) => v.region === r && !v.hub;
  const pv = pj.perf.views.find((v) => v.id === r) ?? pj.perf.views.find((v) => inRegion(v) && v.variant?.time === t) ?? pj.perf.views.find(inRegion);
  if (!pv) throw new Error(`no perf view for ${r} in harness/look_proof/poses.json`);
  // P5-030: a view id (storm_drains_storm) names its own region and weather.
  return { feet: pv.feet, yaw: pv.yaw, pitch: pv.pitch, region: pv.region, weather: pv.variant?.weather ?? 'clear' };
}
const VIEW = viewFor(region, time);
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
  if (out.loadAtStart > maxLoad) console.log(`bakecheck: load ${out.loadAtStart} over --max-load ${maxLoad} at the start: a sample over it makes the preset NOISY`);
  let over = false;
  let noisy = false;
  try {
    for (const preset of presets) {
      const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&bakeab=1${args['no-atlas'] ? '&bakeatlas=0' : ''}&quality=${preset}`, { width: 1280, height: 720, dpr: 2 });
      const ready = await waitReady(page);
      if (!ready.ok) throw new Error(ready.reason);
      const call = (name, a, ms = 120000) => debugCall(page, name, a, ms);
      const staged = await page.evaluate(
        async ({ region, time, weather, morning }) => {
          const D = window.__nezumi.debug;
          await D.loadRegion(region, { time, weather });
          const t0 = performance.now();
          while (!(D.state().region === region && D.state().player && D.state().player.grounded)) {
            if (performance.now() - t0 > 20000) return `${region} never came`;
            await D.frames(1);
          }
          D.hud(false);
          if (morning) D.region('morning', { on: true });
          const b = D.region('bake');
          return b && b.state === 'applied' && b.ab ? null : `the bake is not applied with originals kept (${b && b.state})`;
        },
        { region: VIEW.region, time, weather: VIEW.weather, morning: !!args.morning },
      );
      if (staged) throw new Error(staged);
      const ctx = { page, shotsDir: H('reports', 'shots'), shots: [], perf: null };
      const placed = await call('region', ['cameraPlace', VIEW]);
      if (!placed.ok) throw new Error(placed.error);
      // P6-038 attempt 3: freeze the sim for the whole measurement (debug sim hold, region('simHold')). With the sim running
      // the scene changed between samples (crows and the morning crews crossing the frustum, gust dust, camera settling): rooftops
      // day drew 136, 65, 153, 44 calls on the same view and the absolute cost swung 4.7 to 6.2 ms, so on and off were
      // different scenes and the paired differences spread by 0.1 to 0.7 ms. The camera settles for 2 s of sim first, then the
      // hold stops the loop on one step: every sample, on and off, draws the same frame. --no-hold measures the live scene.
      if (!args['no-hold']) {
        await runStep(ctx, { settle: 2 });
        const held = await page.evaluate(async () => {
          const D = window.__nezumi.debug;
          D.region('simHold', { at: D.clock().t + 0.05 });
          const t0 = performance.now();
          while (!D.region('simHold').paused) {
            if (performance.now() - t0 > 10000) return false;
            await D.frames(1);
          }
          return true;
        });
        if (!held) throw new Error('the sim did not hold');
      }
      const loads = [];
      // P6-038 attempt 3: the GPU clock. On this machine the same frame read 6.9 ms, then 8.4 ms from one sample to the next
      // (shotengai High, no code change, a 20 percent step; rooftops High flipped between 4.3 and 5.0), because the GPU clock
      // drops while the page idles and while a state swap compiles. A pair whose on and off land on two clocks reads a false
      // 0.5 to 1.4 ms. So before every sample the GPU is kept busy (back to back bench runs, the same load the sample puts on
      // it) for at least 0.8 s and until two runs in a row agree within WARM_AGREE: the sample then starts at a steady clock.
      const warmGpu = async () => {
        const t0 = Date.now();
        let prev = null;
        let steady = 0;
        while (Date.now() - t0 < 12000) {
          const v = await call('region', ['gpuBench', { n: 40, reps: 1 }]);
          const t = v.ok && Array.isArray(v.value) ? v.value[0] : null;
          if (t == null) break;
          steady = prev != null && Math.abs(t - prev) / prev <= WARM_AGREE ? steady + 1 : 0;
          prev = t;
          if (steady >= 2 && Date.now() - t0 >= 800) break;
        }
      };
      // P6-079: settle the GPU clock once, for a fixed time, before the first sample (see WARM_SETTLE_MS).
      {
        const t0 = Date.now();
        while (Date.now() - t0 < WARM_SETTLE_MS) await call('region', ['gpuBench', { n: 40, reps: 1 }]);
      }
      // One sample: the stable GPU cost in the current state; the first sample of a state also takes the frame's numbers.
      const firstOf = {};
      const sample = async (label) => {
        // Held: the sim clock does not move, so a settle is wall time (the render frames still run for the swap to show).
        if (args['no-hold']) await runStep(ctx, { settle: 0.8 });
        else await warmGpu();
        loads.push(r3(os.loadavg()[0]));
        // A measurement whose own bench pairs disagree (spread over BENCH_RETRY, a hitch on the machine) is taken again,
        // up to twice; the steadiest one counts.
        const callBench = (name, a) => debugCall(page, name, a, 60000);
        let cost = await measureRaw(callBench);
        let tries = 1;
        while (tries < 3 && !(cost.spread != null && cost.spread <= BENCH_RETRY)) {
          const again = await measureRaw(callBench);
          tries++;
          if (again.ms != null && (cost.ms == null || (again.spread ?? 9) < (cost.spread ?? 9))) cost = again;
        }
        const row = { label, gpuCost: cost.ms ?? null, spread: cost.spread ?? null, tries, load: loads[loads.length - 1], rawLo: cost.rawLo, rawHi: cost.rawHi };
        if (!firstOf[label]) {
          const r = await runStep(ctx, { perf: 1500 });
          if (!r.ok) throw new Error(r.error);
          const p = ctx.perf;
          const mem = (await call('region', ['memory'])).value;
          const light = await page.evaluate(() => window.__nezumi.debug.region('lightResample'));
          Object.assign(row, { drawCalls: p.drawCalls, triangles: p.triangles, programs: mem?.programs ?? null, textureMB: r3(p.textureMB || 0), light });
          firstOf[label] = row;
        }
        console.log(`  ${preset} ${label}: cost ${row.gpuCost} ms (bench spread ${row.spread}${tries > 1 ? `, ${tries} tries` : ''}), load ${row.load}${row.drawCalls != null ? `, ${row.drawCalls} calls, ${row.triangles} tris, ${row.programs} programs, ${row.textureMB} MB tex, light ${row.light}` : ''}`);
        return row;
      };
      // States and how to enter and leave each; the bake starts applied ('on').
      const enter = {
        on: async () => {},
        geometry_only: async () => call('region', ['bake', { op: 'shader', on: false }]),
        off: async () => {
          if (!(await call('region', ['bake', { op: 'remove' }])).value) throw new Error('remove failed');
        },
        split: async () => {
          if (!(await call('region', ['bake', { op: 'remove' }])).value) throw new Error('remove failed');
          if ((await call('region', ['bake', { op: 'reapply', atlas: false }])).value !== 'applied') throw new Error('reapply (split) failed');
        },
      };
      const leave = {
        on: async () => {},
        geometry_only: async () => call('region', ['bake', { op: 'shader', on: true }]),
        off: async () => {
          if ((await call('region', ['bake', { op: 'reapply' }])).value !== 'applied') throw new Error('reapply failed');
        },
        split: async () => {
          if (!(await call('region', ['bake', { op: 'remove' }])).value) throw new Error('remove failed');
          if ((await call('region', ['bake', { op: 'reapply', atlas: true }])).value !== 'applied') throw new Error('reapply (atlas) failed');
        },
      };
      const states = [...(args.split ? ['on', 'geometry_only', 'off'] : ['on', 'off']), ...(args['atlas-ab'] ? ['split'] : [])];
      // P6-079: prime every state before rep 0 (see PRIME_ROUNDS): the first two visits to the removed state read 0.07 ms
      // (1.4 percent) above every later one, which put two small pairs at the low end of an otherwise tight set.
      for (let round = 0; round < PRIME_ROUNDS; round++) {
        for (const k of states) {
          await enter[k]();
          const t0 = Date.now();
          while (Date.now() - t0 < PRIME_STATE_MS) await call('region', ['gpuBench', { n: 40, reps: 1 }]);
          await leave[k]();
        }
      }
      const rows = [];
      const by = Object.fromEntries(states.map((k) => [k, []]));
      for (let i = 0; i < reps; i++) {
        for (const k of repOrder(states, i)) {
          await enter[k]();
          // P6-079: a visit's value is the mean of VISIT_SAMPLES consecutive samples (see VISIT_SAMPLES).
          const parts = [];
          for (let j = 0; j < VISIT_SAMPLES; j++) parts.push(await sample(k));
          const costs = parts.map((p) => p.gpuCost).filter((v) => v != null);
          const row = { ...parts[0], gpuCost: costs.length === parts.length ? r3(costs.reduce((a, b) => a + b, 0) / costs.length) : null, parts: costs, rawLo: undefined, rawHi: undefined, spread: undefined, tries: undefined };
          row.rep = i;
          rows.push(row);
          by[k][i] = row.gpuCost;
          await leave[k]();
        }
      }
      const judged = judgeBake(pairedDiffs(by.on, by.off), CAP[preset] ?? 0.2, loads, { maxLoad, maxSpread });
      const split = args.split
        ? { shader: judgeBake(pairedDiffs(by.on, by.geometry_only), CAP[preset] ?? 0.2, loads, { maxLoad, maxSpread }), geometry: judgeBake(pairedDiffs(by.geometry_only, by.off), CAP[preset] ?? 0.2, loads, { maxLoad, maxSpread }) }
        : null;
      // P7-145: the same bake with every target split (no atlas): its cost against off, and the atlas's gain paired per rep.
      const atlasAb = args['atlas-ab']
        ? (() => {
            const noAtlas = judgeBake(pairedDiffs(by.split, by.off), CAP[preset] ?? 0.2, loads, { maxLoad, maxSpread });
            const gain = judgeBake(pairedDiffs(by.split, by.on), CAP[preset] ?? 0.2, loads, { maxLoad, maxSpread });
            return { noAtlasMedian: noAtlas.median, noAtlasSpread: noAtlas.spread, noAtlasVerdict: noAtlas.verdict, gainMedian: gain.median, gainSpread: gain.spread };
          })()
        : null;
      const on = firstOf.on;
      const off = firstOf.off;
      const res = {
        rows,
        ...judged,
        delta: judged.median,
        ok: judged.verdict === 'OK',
        noisy: judged.verdict === 'NOISY',
        split: split ? { shaderMedian: split.shader.median, shaderSpread: split.shader.spread, geometryMedian: split.geometry.median, geometrySpread: split.geometry.spread } : null,
        atlasAb: atlasAb,
        sameCalls: on.drawCalls === off.drawCalls,
        programsOn: on.programs,
        programsOff: off.programs,
        sameTextureMB: on.textureMB === off.textureMB,
        addedTriangles: on.triangles - off.triangles,
        consoleErrors: log.errors.slice(0, 3),
      };
      out.presets[preset] = res;
      if (judged.verdict === 'OVER') over = true;
      if (judged.verdict === 'NOISY') noisy = true;
      console.log(`  ${judgeText(preset, judged)}`);
      if (atlasAb) console.log(`  ${preset} atlas A/B: the bake without the atlas (every target split) ${atlasAb.noAtlasMedian} ms (IQR ${atlasAb.noAtlasSpread}, ${atlasAb.noAtlasVerdict}); with it ${judged.median} ms; the atlas saves ${atlasAb.gainMedian} ms (IQR ${atlasAb.gainSpread}), medians of paired differences`);
      if (split) console.log(`  ${preset} split: the shader patch ${split.shader.median} ms (spread ${split.shader.spread}), the split geometry ${split.geometry.median} ms (spread ${split.geometry.spread}), medians of paired differences`);
      // P5-087: since P5-085 the bake patches only the materials a bake target draws with (plain variants stay for the
      // rest), so the program counts on and off differ by design; this is a count, not a check.
      const progs = on.programs === off.programs ? `programs ${on.programs} both` : `programs ${on.programs} on, ${off.programs} off (expected: the bake patches only its targets' materials, so each state compiles its own set)`;
      console.log(`  ${preset}: draw calls ${on.drawCalls === off.drawCalls ? `${on.drawCalls} both` : `${on.drawCalls} on, ${off.drawCalls} off (DIFFER)`}, ${progs}, texture MB ${on.textureMB === off.textureMB ? 'same' : `${on.textureMB} on, ${off.textureMB} off (DIFFER)`}, +${res.addedTriangles} triangles`);
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  out.loadAtEnd = r3(os.loadavg()[0]);
  const file = H('look_proof', 'bake', `bakecheck_${region}_${time}${args['no-atlas'] ? '_noatlas' : ''}.json`);
  out.atlas = !args['no-atlas'];
  writeJSON(file, out);
  console.log(`bakecheck: wrote ${path.relative(process.cwd(), file)} (load ${out.loadAtStart} to ${out.loadAtEnd})`);
  if (over) process.exitCode = 1;
  else if (noisy) process.exitCode = 2;
}

main().catch((e) => {
  console.error(`bakecheck: ${e.message}`);
  process.exit(1);
});
