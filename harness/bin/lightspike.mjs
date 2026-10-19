#!/usr/bin/env node
// P2B-004 lighting spike: measures the four lighting options on the den at DPR 2 (Medium and High) and shoots each one at
// the same rat height pose. The game side is src/render/lightSpike.ts behind the debug command region('lightSpike'),
// which normal play never loads.
//   node harness/bin/lightspike.mjs [--no-build] [--presets medium,high] [--no-shots] [--max-load 3]
// Writes harness/look_proof/spike/spike.json and harness/look_proof/spike/<option>.png (960 px) and diff_<option>.jpg. GPU numbers are the
// stable metric (perf.gpuCost.ms, harness/bin/gpucost.mjs), never the raw timer p95. Each state is measured on the same
// page against the plain frame measured right before it (`delta`), and the plain frame is measured again at the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import sharp from 'sharp';
import { H, R, parseArgs, writeJSON, nowISO, git } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } from './browser.mjs';
import { measureGpuCost } from './gpucost.mjs';
import { measure } from './lightcheck.mjs';

const args = parseArgs(process.argv.slice(2));
const OUT = H('look_proof', 'spike');
const presets = String(args.presets || 'medium,high').split(',');
const only = args.states ? String(args.states).split(',') : null;
const maxLoad = Number(args['max-load'] ?? 3);
// The pinned den perf view (den_medium_dpr2 / den_high_dpr2) and the look proof's rat height pose at the nest.
const PERF_VIEW = { feet: [-2.3, 0, 0.95], yaw: Math.PI / 2, pitch: 0.45 };
const SHOT_POSE = { feet: [-2.1, 0, 1.01], yaw: 5.0, pitch: 0.44, camYaw: 2.4, arm: 0.52 };
const r2 = (v) => Math.round(v * 100) / 100;

// Option states. `on` runs lightSpike ops, `off` undoes them. AO is half res on Medium and full on High (the default plan).
const STATES = (preset) => [
  { id: 'a_n8ao', label: `(a) N8AO ${preset === 'high' ? 'full' : 'half'} res`, on: [{ op: 'ao', kind: 'n8ao', half: preset !== 'high' }], off: [{ op: 'ao', kind: 'off' }] },
  { id: 'a_n8ao_alt', label: `(a) N8AO ${preset === 'high' ? 'half' : 'full'} res`, on: [{ op: 'ao', kind: 'n8ao', half: preset === 'high' }], off: [{ op: 'ao', kind: 'off' }] },
  { id: 'a_n8ao_lean', label: `(a) N8AO ${preset === 'high' ? 'full' : 'half'} res, lean (no own HDR target or copy, RGBA8 history)`, on: [{ op: 'ao', kind: 'n8ao', half: preset !== 'high', lean: true }], off: [{ op: 'ao', kind: 'off' }] },
  { id: 'a_n8ao_lean_alt', label: `(a) N8AO ${preset === 'high' ? 'half' : 'full'} res, lean`, on: [{ op: 'ao', kind: 'n8ao', half: preset === 'high', lean: true }], off: [{ op: 'ao', kind: 'off' }] },
  { id: 'a_n8ao_lean_low', label: '(a) N8AO half res, lean, quality Low (16 samples, 4 denoise)', on: [{ op: 'ao', kind: 'n8ao', half: true, lean: true, quality: 'Low' }], off: [{ op: 'ao', kind: 'off' }] },
  { id: 'a_n8ao_lean_hq', label: '(a) N8AO half res, lean, quality High (64 samples, 8 denoise)', on: [{ op: 'ao', kind: 'n8ao', half: true, lean: true, quality: 'High' }], off: [{ op: 'ao', kind: 'off' }] },
  { id: 'a_pmndrs', label: `(a) pmndrs SSAOEffect + NormalPass ${preset === 'high' ? 'full' : 'half'} res`, on: [{ op: 'ao', kind: 'pmndrs', half: preset !== 'high' }], off: [{ op: 'ao', kind: 'off' }] },
  { id: 'd_probes', label: '(d) ambient cube probe grid on the rat', on: [{ op: 'probes', rays: 32, spacing: 0.5, spacingY: 0.25 }], off: [{ op: 'unprobes' }] },
  { id: 'b_bake', label: '(b) vertex AO + bounce on the merged statics', on: [{ op: 'bake', rays: 24, aoRadius: 0.3, tess: 0.25 }], off: [{ op: 'unbake' }] },
  { id: 'c_preview', label: '(c) preview: the same bake on statics split to 10 cm (the detail of a 10 cm texel lightmap; a real atlas is estimated)', on: [{ op: 'bake', rays: 24, aoRadius: 0.3, tess: 0.1 }, { op: 'lightmap', texel: 0.025 }, { op: 'lightmap', texel: 0.05 }], off: [{ op: 'unbake' }] },
  { id: 'all', label: 'chosen set: lean N8AO half res + vertex bake + probes', on: [{ op: 'ao', kind: 'n8ao', half: true, lean: true }, { op: 'bake', rays: 24, aoRadius: 0.3, tess: 0.25 }, { op: 'probes', rays: 32, spacing: 0.5, spacingY: 0.25 }], off: [{ op: 'reset' }] },
];

function otherRuns() {
  try {
    return String(execSync('pgrep -fl "verify.mjs|sweep.mjs|lookproof.mjs|worktrees"', { encoding: 'utf8' })).trim().split('\n').filter((l) => l && !l.includes('lightspike') && !l.includes('pgrep'));
  } catch { return []; }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (!args['no-build']) { const b = npmRun('build'); if (!b.ok) throw new Error(`build failed: ${b.tail}`); }
  const server = await startServer();
  const { browser, gl } = await launch();
  console.log(`lightspike: ${gl.renderer}${gl.software ? ' (software GL)' : ''}, presets ${presets.join('/')}, load ${os.loadavg()[0].toFixed(2)}`);
  const result = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, gl: gl.renderer, dpr: 2, viewport: [1280, 720], loadAtStart: r2(os.loadavg()[0]), otherRuns: otherRuns(), metric: 'perf.gpuCost.ms (stable metric, P2B-102); delta = state minus the plain frame measured just before it on the same page', presets: {} };
  try {
    for (const preset of presets) {
      const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${preset}`, { width: 1280, height: 720, dpr: 2 });
      const ready = await waitReady(page);
      if (!ready.ok) throw new Error(ready.reason);
      const call = (name, a, ms = 600000) => debugCall(page, name, a, ms);
      const spike = async (op) => { const r = await call('region', ['lightSpike', op]); if (!r.ok) throw new Error(`lightSpike ${JSON.stringify(op)}: ${r.error}`); return r.value; };
      const staged = await page.evaluate(async () => {
        const D = window.__nezumi.debug;
        await D.loadRegion('den', { time: 'night', weather: 'clear' });
        const t0 = performance.now();
        while (!(D.state().region === 'den' && D.state().player && D.state().player.grounded)) { if (performance.now() - t0 > 20000) return 'den never came'; await D.frames(1); }
        D.hud(false);
        return null;
      });
      if (staged) throw new Error(staged);
      const ctx = { page, shotsDir: path.join(OUT, 'raw'), shots: [], perf: null };
      const place = async (pose) => { const r = await call('region', ['cameraPlace', pose]); if (!r.ok) throw new Error(r.error); await runStep(ctx, { settle: 1.0 }); };
      const sample = async () => {
        await runStep(ctx, { settle: 0.6 });
        const cost = await measureGpuCost((name, a) => debugCall(page, name, a, 60000));
        const r = await runStep(ctx, { perf: 2000 });
        if (!r.ok) throw new Error(r.error);
        const p = ctx.perf;
        const light = await page.evaluate(() => window.__nezumi.debug.state().player.light);
        return { gpuCost: cost.ms ?? null, spread: cost.spread ?? null, costError: cost.error ?? null, drawCalls: p.drawCalls, triangles: p.triangles, textureMB: r2(p.textureMB || 0), renderbufferMB: r2(p.renderbufferMB || 0), gpuMB: r2((p.textureMB || 0) + (p.renderbufferMB || 0)), cpuP50: p.cpuMs ? r2(p.cpuMs.p50) : null, light };
      };
      await place(PERF_VIEW);
      const rows = [];
      if (!args['shots-only']) {
      const base0 = await sample();
      console.log(`  ${preset} base: cost ${base0.gpuCost} ms, ${base0.drawCalls} calls, ${base0.gpuMB} MB, light ${base0.light}`);
      rows.push({ id: 'base', label: 'no new lighting (today)', ...base0 });
      for (const s of STATES(preset)) {
        if (only && !only.includes(s.id)) continue;
        const before = await sample();
        const applied = [];
        const t0 = Date.now();
        for (const op of s.on) applied.push(await spike(op));
        const applyWallMs = Date.now() - t0;
        const m = await sample();
        const row = { id: s.id, label: s.label, ...m, baseCost: before.gpuCost, delta: m.gpuCost != null && before.gpuCost != null ? r2(m.gpuCost - before.gpuCost) : null, deltaMB: r2(m.gpuMB - before.gpuMB), deltaCalls: m.drawCalls - before.drawCalls, lightDelta: m.light != null && before.light != null ? Math.abs(m.light - before.light) : null, applyWallMs, applied };
        if (s.id === 'b_bake' || s.id === 'd_probes') {
          const ex = await spike({ op: 'export' });
          const buf = Buffer.from((s.id === 'b_bake' ? ex.bake : ex.probes) || '', 'base64');
          row.file = { rawBytes: buf.length, gzipBytes: zlib.gzipSync(buf, { level: 9 }).length, brotliBytes: zlib.brotliCompressSync(buf).length };
        }
        if (s.id === 'd_probes') {
          await page.waitForTimeout(500);
          row.probeSample = await spike({ op: 'probeStats' });
        }
        for (const op of s.off) await spike(op);
        rows.push(row);
        console.log(`  ${preset} ${s.id}: cost ${m.gpuCost} (base ${before.gpuCost}, delta ${row.delta}) ms, calls ${m.drawCalls} (+${row.deltaCalls}), MB ${m.gpuMB} (+${row.deltaMB}), light diff ${row.lightDelta}, apply ${applyWallMs} ms`);
      }
      const base1 = await sample();
      rows.push({ id: 'base_end', label: 'no new lighting, measured again at the end', ...base1 });
      console.log(`  ${preset} base at end: cost ${base1.gpuCost} ms`);
      }
      result.presets[preset] = { rows, consoleErrors: log.errors.slice(0, 5) };

      if (preset === 'high' && !args['no-shots']) {
        await place(SHOT_POSE);
        // Hold the sim (debug sim hold) so the rat's idle pose and the candle flicker are the same in every shot.
        await page.evaluate(() => { const D = window.__nezumi.debug; D.region('simHold', { at: D.clock().t + 0.05 }); });
        await page.waitForTimeout(400);
        const rat = (await call('region', ['ratDrawn'])).value;
        const shots = [];
        const lum = async (file) => {
          const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          return { data, w: info.width, h: info.height };
        };
        let base = null;
        const shoot = async (id) => {
          await page.waitForTimeout(900);
          const r = await runStep(ctx, { shot: `spike_${id}` });
          if (!r.ok) throw new Error(r.error);
          const raw = path.join(ctx.shotsDir, `spike_${id}.png`);
          const lc = await measure(raw);
          const out = path.join(OUT, `${id}.png`);
          await sharp(raw).resize({ width: 960 }).png({ palette: true, colours: 256, dither: 0.5 }).toFile(out);
          const img = await lum(raw);
          const L = (d, i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
          // Mean luminance of the frame and of the drawn rat's box (CSS px x 2 at DPR 2).
          let all = 0;
          for (let i = 0; i < img.data.length; i += 3) all += L(img.data, i);
          let ratSum = 0;
          let ratN = 0;
          if (rat) {
            for (let y = Math.max(0, Math.floor(rat.y0 * 2)); y < Math.min(img.h, Math.ceil(rat.y1 * 2)); y++)
              for (let x = Math.max(0, Math.floor(rat.x0 * 2)); x < Math.min(img.w, Math.ceil(rat.x1 * 2)); x++) { ratSum += L(img.data, (y * img.w + x) * 3); ratN++; }
          }
          const row = { id, file: path.relative(R(), out), lightcheck: { mean: lc.mean, dark: lc.dark, verdict: lc.verdict }, meanLum: +(all / (img.data.length / 3)).toFixed(4), ratBoxLum: ratN ? +(ratSum / ratN).toFixed(4) : null, light: await page.evaluate(() => window.__nezumi.debug.state().player.light) };
          if (!base) base = img;
          else {
            // Where the option changed the frame: |shot - base| luminance x 8, 640 px wide.
            const diff = Buffer.alloc(img.w * img.h);
            let sum = 0;
            let changed = 0;
            for (let i = 0, p = 0; i < img.data.length; i += 3, p++) {
              const d = Math.abs(L(img.data, i) - L(base.data, i));
              sum += d;
              if (d > 2 / 255) changed++;
              diff[p] = Math.min(255, Math.round(d * 255 * 8));
            }
            row.diffMean = +(sum / (img.w * img.h)).toFixed(4);
            row.changedShare = +(changed / (img.w * img.h)).toFixed(3);
            row.lumDelta = +(row.meanLum - shots[0].meanLum).toFixed(4);
            if (row.ratBoxLum != null && shots[0].ratBoxLum) row.ratBoxRatio = +(row.ratBoxLum / shots[0].ratBoxLum).toFixed(3);
            const dfile = path.join(OUT, `diff_${id}.jpg`);
            await sharp(diff, { raw: { width: img.w, height: img.h, channels: 1 } }).resize({ width: 640 }).jpeg({ quality: 80 }).toFile(dfile);
            row.diff = path.relative(R(), dfile);
          }
          shots.push(row);
          console.log(`  shot ${id}: lightcheck ${lc.mean} ${lc.verdict}, frame lum ${row.meanLum}${row.lumDelta != null ? ` (${row.lumDelta >= 0 ? '+' : ''}${row.lumDelta})` : ''}, rat box ${row.ratBoxLum}${row.ratBoxRatio ? ` (x${row.ratBoxRatio})` : ''}, changed ${row.changedShare ?? '-'}`);
        };
        await shoot('base');
        for (const s of STATES(preset)) {
          if (/_alt$|_low$|_hq$/.test(s.id) || (only && !only.includes(s.id))) continue;
          for (const op of s.on) await spike(op);
          await shoot(s.id);
          for (const op of s.off) await spike(op);
        }
        await page.evaluate(() => window.__nezumi.debug.region('simHold', { cancel: true, release: true }));
        result.shotPose = SHOT_POSE;
        result.ratBox = rat;
        result.shots = shots;
        fs.rmSync(ctx.shotsDir, { recursive: true, force: true });
      }
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  result.loadAtEnd = r2(os.loadavg()[0]);
  const outName = args['shots-only'] ? 'shots.json' : 'spike.json';
  writeJSON(path.join(OUT, outName), result);
  console.log(`lightspike: wrote ${path.relative(process.cwd(), path.join(OUT, outName))} (load ${result.loadAtStart} at start, ${result.loadAtEnd} at end, other runs ${result.otherRuns.length})`);
  if (maxLoad && result.loadAtStart > maxLoad) console.log(`lightspike: WARNING load at start ${result.loadAtStart} over ${maxLoad}`);
}

main().catch((e) => { console.error(`lightspike: ${e.message}`); process.exit(1); });
