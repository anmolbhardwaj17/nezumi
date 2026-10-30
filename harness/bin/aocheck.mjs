#!/usr/bin/env node
// P2B-005 AO check: what the screen space AO costs and does, on one page per preset at DPR 2 (1280 x 720 CSS).
//   node harness/bin/aocheck.mjs [--region <id>] [--presets medium,high] [--no-build] [--no-perf] [--no-shots] [--max-load 4]
// Perf (the pinned den perf view of den_medium_dpr2 / den_high_dpr2): the stable GPU cost (perf.gpuCost.ms, P2B-102,
// never the raw timer p95) with the AO pinned on, off, on again (region('ao', {on})), the cost delta against the TECH
// "Lighting standard (P2B)" cap (Medium 1.2 ms, High 2.0 ms), GPU memory, draw calls and the light gem.
// Shots (the look proof's rat height poses, sim held on one step so pose, candle and rain match): AO on, AO pinned off,
// and a second page with `?ao=off` (no AO built: the stack before P2B-005) held on the same sim step. Prints the frame
// luminance change and drawn rat box ratio (AO on against pinned off on the same page and step), the flicker of two consecutive held frames and the light gem; writes
// harness/look_proof/ao/aocheck.json, <preset>_<pose>_on.jpg and _off.jpg (960 px) and diff_<preset>_<pose>.jpg (|on - off| x 8).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import sharp from 'sharp';
import { H, R, cliArgs, readJSON, writeJSON, nowISO, git } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } from './browser.mjs';
import { measureGpuCost } from './gpucost.mjs';
import { measure } from './lightcheck.mjs';

const USAGE = `aocheck: the AO cost (pinned perf view) and look (on / off shots) at DPR 2, per preset.
  node harness/bin/aocheck.mjs [--region <id>] [--presets medium,high] [--poses <id,id>] [--no-build] [--no-perf] [--no-shots] [--max-load 4]
  --region <id>   that region's poses.json perf view and look proof poses; output in harness/look_proof/ao_<id>/ (default: the den set in harness/look_proof/ao/)
  --help          print this and exit
Builds unless --no-build. Raw frames go to harness/reports/aocheck_raw/ (git ignored); only aocheck.json and the 960 px jpgs land in look_proof.`;
// P5-057: --help or an unknown flag prints the usage and exits before anything builds or writes.
const args = cliArgs(process.argv.slice(2), ['region', 'presets', 'poses', 'no-build', 'no-perf', 'no-shots', 'max-load'], USAGE);
const REGION = args.region ? String(args.region) : null;
const OUT = REGION ? H('look_proof', `ao_${REGION}`) : H('look_proof', 'ao');
// P5-057: the raw full size frames (about 115 MB) live in the git ignored reports folder, never next to the committed jpgs.
const RAW = H('reports', REGION ? `aocheck_raw_${REGION}` : 'aocheck_raw');
const presets = String(args.presets || 'medium,high').split(',');
const maxLoad = Number(args['max-load'] ?? 4);
// TECH "Lighting standard (P2B)": the AO's cap on the stable cost at DPR 2.
// P5-008 `--region <id>`: a region look pass's own check: the perf view is that region's pinned perf view in
// harness/look_proof/poses.json (perf.views, id or region), the shots are its look proof poses (views of that region), and
// the results go to harness/look_proof/ao_<region>/ (the den set in harness/look_proof/ao/ stays as it is).
export const AO_CAP_MS = { medium: 1.2, high: 2.0 };
const DEN_PERF_VIEW = { feet: [-2.3, 0, 0.95], yaw: Math.PI / 2, pitch: 0.45 };
// Look proof poses (harness/look_proof/poses.json): den spawn_nest and ladder, kitchen under_counter and fridge, shotengai noren.
const POSES = [
  { id: 'den_spawn_nest', region: 'den', variant: { time: 'night', weather: 'rain' }, pose: { feet: [-2.1, 0, 1.01], yaw: 5.0, pitch: 0.44, camYaw: 2.4, arm: 0.52 } },
  { id: 'den_ladder', region: 'den', variant: { time: 'night', weather: 'rain' }, pose: { feet: [-2.01, 0, -0.85], yaw: Math.PI, pitch: 0.2 } },
  { id: 'kitchen_under_counter', region: 'ramen_kitchen', variant: { time: 'night', weather: 'rain' }, pose: { feet: [-1.4, 0, -1.15], yaw: 1.5708, pitch: 0.2 } },
  { id: 'kitchen_fridge', region: 'ramen_kitchen', variant: { time: 'night', weather: 'rain' }, pose: { feet: [1.5, 0, -0.78], yaw: 2.2, pitch: 0.16 } },
  { id: 'sg_noren', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, pose: { feet: [6.0, 0, -1.25], yaw: Math.PI, pitch: 0.06 } },
];
const DEN_POSES = POSES;
/** P5-008: the perf view and the look proof poses of `--region` from poses.json, or the den's. */
function regionSetup() {
  if (!REGION) return { perfRegion: 'den', perfVariant: { time: 'night', weather: 'clear' }, perfView: DEN_PERF_VIEW, poses: DEN_POSES };
  const pj = readJSON(H('look_proof', 'poses.json'));
  const pv = pj.perf.views.find((v) => v.id === REGION) ?? pj.perf.views.find((v) => v.region === REGION && !v.hub);
  if (!pv) throw new Error(`no perf view for ${REGION} in harness/look_proof/poses.json`);
  const poses = pj.views.filter((v) => v.region === REGION).flatMap((v) => v.poses.filter((p) => !p.talk).map((p) => ({ id: `${v.id}_${p.id}`, region: REGION, variant: v.variant, pose: { feet: p.feet, yaw: p.yaw, pitch: p.pitch, ...(p.camYaw !== undefined ? { camYaw: p.camYaw } : {}), ...(p.arm !== undefined ? { arm: p.arm } : {}) } })));
  return { perfRegion: REGION, perfVariant: pv.variant, perfView: { feet: pv.feet, yaw: pv.yaw, pitch: pv.pitch }, poses };
}
const SETUP = regionSetup();
const only = args.poses ? String(args.poses).split(',') : null;
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 1e4) / 1e4;

function otherRuns() {
  try {
    return String(execSync('pgrep -fl "verify.mjs|sweep.mjs|lookproof.mjs|worktrees"', { encoding: 'utf8' })).trim().split('\n').filter((l) => l && !l.includes('aocheck') && !l.includes('pgrep'));
  } catch { return []; }
}

const L = (d, i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
async function pixels(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
function frameLum(img) {
  let s = 0;
  for (let i = 0; i < img.data.length; i += 3) s += L(img.data, i);
  return s / (img.data.length / 3);
}
function boxLum(img, box, k) {
  if (!box) return null;
  let s = 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(box.y0 * k)); y < Math.min(img.h, Math.ceil(box.y1 * k)); y++)
    for (let x = Math.max(0, Math.floor(box.x0 * k)); x < Math.min(img.w, Math.ceil(box.x1 * k)); x++) { s += L(img.data, (y * img.w + x) * 3); n++; }
  return n ? s / n : null;
}
/** Mean absolute difference of all channels, 0..255. */
function meanAbs(a, b) {
  let s = 0;
  for (let i = 0; i < a.data.length; i++) s += Math.abs(a.data[i] - b.data[i]);
  return s / a.data.length;
}

async function stagePage(browser, server, preset, query, region, variant) {
  const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&lockstep=1&quality=${preset}${query}`, { width: 1280, height: 720, dpr: 2 });
  const ready = await waitReady(page);
  if (!ready.ok) throw new Error(ready.reason);
  const err = await page.evaluate(async ({ region, variant }) => {
    const D = window.__nezumi.debug;
    await D.loadRegion(region, variant);
    const t0 = performance.now();
    while (!(D.state().region === region && D.state().player && D.state().player.grounded)) { if (performance.now() - t0 > 30000) return `${region} never came`; await D.frames(1); }
    D.hud(false);
    return null;
  }, { region, variant });
  if (err) throw new Error(err);
  return { page, log, ctx: { page, shotsDir: RAW, shots: [], perf: null }, call: (name, a, ms = 120000) => debugCall(page, name, a, ms) };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (!args['no-build']) { const b = npmRun('build'); if (!b.ok) throw new Error(`build failed: ${b.tail}`); }
  const server = await startServer();
  const { browser, gl } = await launch();
  const result = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, dirty: !!git('status --porcelain'), gl: gl.renderer, dpr: 2, viewport: [1280, 720], loadAtStart: r2(os.loadavg()[0]), cores: os.cpus().length, otherRuns: otherRuns(), presets: {} };
  console.log(`aocheck: ${gl.renderer}, presets ${presets.join('/')}, load ${result.loadAtStart} on ${result.cores} cores, other runs ${result.otherRuns.length}`);
  if (result.loadAtStart > maxLoad) console.log(`aocheck: WARNING load ${result.loadAtStart} over ${maxLoad}`);
  try {
    for (const preset of presets) {
      const out = { perf: null, shots: [] };
      result.presets[preset] = out;
      if (!args['no-perf']) {
        const s = await stagePage(browser, server, preset, '', SETUP.perfRegion, SETUP.perfVariant);
        const place = async (pose) => { const r = await s.call('region', ['cameraPlace', pose]); if (!r.ok || !r.value) throw new Error(`cameraPlace: ${r.error}`); await runStep(s.ctx, { settle: 1.0 }); };
        const ao = async (on) => { const r = await s.call('region', ['ao', { on }]); if (!r.ok) throw new Error(r.error); return r.value; };
        const sample = async () => {
          await runStep(s.ctx, { settle: 0.6 });
          const cost = await measureGpuCost((name, a) => debugCall(s.page, name, a, 120000));
          const r = await runStep(s.ctx, { perf: 2000 });
          if (!r.ok) throw new Error(r.error);
          const p = s.ctx.perf;
          const light = await s.page.evaluate(() => window.__nezumi.debug.state().player.light);
          return { gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: p.drawCalls, triangles: p.triangles, textureMB: r2(p.textureMB || 0), renderbufferMB: r2(p.renderbufferMB || 0), gpuMB: r2((p.textureMB || 0) + (p.renderbufferMB || 0)), light };
        };
        await place(SETUP.perfView);
        const info = await ao(true);
        const on1 = await sample();
        await ao(false);
        const off = await sample();
        await ao(true);
        const on2 = await sample();
        await ao(null);
        const onCost = (on1.gpuCost + on2.gpuCost) / 2;
        const delta = r2(onCost - off.gpuCost);
        out.perf = { ao: info, on1, off, on2, deltaMs: delta, capMs: AO_CAP_MS[preset] ?? null, withinCap: AO_CAP_MS[preset] ? delta <= AO_CAP_MS[preset] : null, lightDelta: r4(Math.max(Math.abs(on1.light - off.light), Math.abs(on2.light - off.light))), consoleErrors: s.log.errors.slice(0, 5) };
        console.log(`  ${preset} perf (${SETUP.perfRegion} pinned view): AO ${info.mode} (${info.targetMB} MB targets) cost on ${on1.gpuCost} / ${on2.gpuCost}, off ${off.gpuCost} ms -> AO +${delta} ms (cap ${AO_CAP_MS[preset]} ms: ${out.perf.withinCap ? 'OK' : 'OVER'}); ${on1.drawCalls} calls, ${on1.triangles} tris, ${on1.gpuMB} MB GPU (tex ${on1.textureMB}, rb ${on1.renderbufferMB}); light gem on ${on1.light} off ${off.light}`);
        await s.page.close();
      }
      if (!args['no-shots']) {
        const byRegion = new Map();
        for (const p of SETUP.poses) if (!only || only.includes(p.id)) (byRegion.get(p.region) || byRegion.set(p.region, []).get(p.region)).push(p);
        for (const [region, poses] of byRegion) {
          const A = await stagePage(browser, server, preset, '', region, poses[0].variant);
          const B = await stagePage(browser, server, preset, '&ao=off', region, poses[0].variant);
          for (const P of poses) {
            const shots = {};
            // Both pages place the rat on the same sim step and hold the same later step, so the candle and rain match.
            const placeHold = async (S) => {
              const t = await S.page.evaluate(() => window.__nezumi.debug.clock().t);
              const at = Math.ceil(t) + 2;
              await S.page.evaluate(async (at) => { const D = window.__nezumi.debug; D.region('simHold', { at }); while (!(D.region('simHold').paused)) await D.frames(1); }, at - 1.2);
              const r = await S.call('region', ['cameraPlace', P.pose]);
              if (!r.ok || !r.value) throw new Error(`cameraPlace ${P.id}: ${r.error}`);
              await S.page.evaluate(async (at) => { const D = window.__nezumi.debug; D.region('simHold', { at, release: true }); await D.frames(2); while (!(D.region('simHold').paused)) await D.frames(1); D.hud(false); }, at);
              await S.page.waitForTimeout(300);
              return at;
            };
            const shoot = async (S, name) => {
              const r = await runStep(S.ctx, { shot: `ao_${preset}_${P.id}_${name}` });
              if (!r.ok) throw new Error(r.error);
              return path.join(S.ctx.shotsDir, `ao_${preset}_${P.id}_${name}.png`);
            };
            const tA = await placeHold(A);
            const tB = await placeHold(B);
            const box = (await A.call('region', ['ratDrawn'])).value;
            await A.call('region', ['ao', { on: true }]);
            shots.on = await shoot(A, 'on');
            shots.on_again = await shoot(A, 'on_again');
            const lightOn = await A.page.evaluate(() => window.__nezumi.debug.state().player.light);
            await A.call('region', ['ao', { on: false }]);
            await A.page.waitForTimeout(200);
            shots.off = await shoot(A, 'off');
            const lightOff = await A.page.evaluate(() => window.__nezumi.debug.state().player.light);
            await A.call('region', ['ao', { on: null }]);
            shots.none = await shoot(B, 'none');
            const lightNone = await B.page.evaluate(() => window.__nezumi.debug.state().player.light);
            for (const S of [A, B]) await S.page.evaluate(() => window.__nezumi.debug.region('simHold', { cancel: true, release: true }));
            const img = {};
            for (const [k, f] of Object.entries(shots)) img[k] = await pixels(f);
            const k = img.on.w / 1280;
            const lc = await measure(shots.on);
            const lcNone = await measure(shots.none);
            const row = {
              id: P.id, region, simT: [tA, tB],
              lightcheck: { on: { mean: lc.mean, verdict: lc.verdict }, none: { mean: lcNone.mean, verdict: lcNone.verdict } },
              lum: { on: r4(frameLum(img.on)), off: r4(frameLum(img.off)), none: r4(frameLum(img.none)) },
              ratBox: { on: boxLum(img.on, box, k), off: boxLum(img.off, box, k), none: boxLum(img.none, box, k) },
              flicker: r4(meanAbs(img.on, img.on_again)),
              offVsNone: r4(meanAbs(img.off, img.none)),
              light: { on: lightOn, off: lightOff, none: lightNone },
            };
            // The AO's own effect: the same page and step with the AO pinned off (the ao=off page is a second, independent
            // load, so its candle and rain can differ by a step; it shows the stack without AO is unchanged: offVsNone).
            row.lumDrop = r4(row.lum.off - row.lum.on);
            row.lumDropVsNone = r4(row.lum.none - row.lum.on);
            row.ratRatio = row.ratBox.on && row.ratBox.off ? r4(row.ratBox.on / row.ratBox.off) : null;
            // Where the AO darkened the frame: |on - off| luminance x 8.
            const d = Buffer.alloc(img.on.w * img.on.h);
            for (let i = 0, p = 0; i < img.on.data.length; i += 3, p++) d[p] = Math.min(255, Math.round(Math.abs(L(img.on.data, i) - L(img.off.data, i)) * 255 * 8));
            await sharp(d, { raw: { width: img.on.w, height: img.on.h, channels: 1 } }).resize({ width: 960 }).jpeg({ quality: 80 }).toFile(path.join(OUT, `diff_${preset}_${P.id}.jpg`));
            for (const n of ['on', 'off']) await sharp(shots[n]).resize({ width: 960 }).jpeg({ quality: 82 }).toFile(path.join(OUT, `${preset}_${P.id}_${n}.jpg`));
            out.shots.push(row);
            console.log(`  ${preset} ${P.id}: frame lum off ${row.lum.off} -> on ${row.lum.on} (drop ${row.lumDrop}; vs ao=off page ${row.lumDropVsNone}), rat box x${row.ratRatio}, flicker ${row.flicker}, pinned off vs ao=off ${row.offVsNone}, lightcheck ${lcNone.mean} ${lcNone.verdict} -> ${lc.mean} ${lc.verdict}, light gem off ${row.light.off} on ${row.light.on} (ao=off page ${row.light.none})`);
          }
          out.consoleErrors = [...A.log.errors, ...B.log.errors].slice(0, 5);
          await A.page.close();
          await B.page.close();
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  fs.rmSync(RAW, { recursive: true, force: true });
  result.loadAtEnd = r2(os.loadavg()[0]);
  writeJSON(path.join(OUT, 'aocheck.json'), result);
  console.log(`aocheck: wrote ${path.relative(R(), path.join(OUT, 'aocheck.json'))} (load ${result.loadAtStart} at start, ${result.loadAtEnd} at end)`);
}

main().catch((e) => { console.error(`aocheck: ${e.message}`); process.exit(1); });
