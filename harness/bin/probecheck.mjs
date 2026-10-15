#!/usr/bin/env node
// P2B-007 probe check: what the character light probes do to the drawn rat and the humans, on one page per region with the
// probes pinned on and off on the same held sim step (`region('probes', {on})`), so pose, candle and rain match.
//   node harness/bin/probecheck.mjs [--no-build] [--preset medium] [--parts den,walk,hub,kitchen,street]
// den:     Haru in the lantern pool at the nest, at the foot of Miso's pantry shelf, under the drain grate on Tetsu's mat
//          and on open floor: the drawn rat box's mean luminance and hue (region('ratDrawn') crop), the follow fill, the
//          light gem. Prints lantern / pantry (want 1.6 or more) and the hue gap lantern to grate (want 15 degrees or more).
// walk:    20 consecutive 60 Hz frames of Haru walking south across a probe cell edge out of the lantern pool, on a page
//          with the probes and one without (same lockstep poses): the largest frame to frame change of the rat box
//          luminance, and of the probes' own share of it (on minus off; want 0.03 or less).
// hub:     the den hub with the clan: the probes' CPU ms per frame (all actors) and how many actors were sampled.
// kitchen: Haru under a tube and the night cook under the tubes; street: the officer by the vending glow.
// Writes harness/look_proof/probes/probecheck.json, <part>_<pose>_<on|off>.jpg (960 px) and walk_<on|off>_sheet.jpg (the 20
// walk frames); full size PNGs go to harness/reports/probecheck-<pid> (removed at the end).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { H, parseArgs, nowISO, git } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, debugCall, runStep } from './browser.mjs';
import { measureGpuCost } from './gpucost.mjs';

const args = parseArgs(process.argv.slice(2));
const OUT = H('look_proof', 'probes');
const preset = String(args.preset || 'medium');
const parts = String(args.parts || 'den,walk,hub,kitchen,street').split(',');
// perf (only when asked: --parts perf): the stable GPU cost (perf.gpuCost.ms) at the pinned den perf view, DPR 2, Medium and
// High, with the probe term in and out of the actors' programs on the same page (`region('probes', {shader})`), draw calls,
// and the light gem. Run it with no other harness run going.
const r3 = (v) => Math.round(v * 1000) / 1000;

const L = (d, i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
function hueOf(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx - mn < 1e-6) return 0;
  let h;
  if (mx === r) h = ((g - b) / (mx - mn)) % 6;
  else if (mx === g) h = (b - r) / (mx - mn) + 2;
  else h = (r - g) / (mx - mn) + 4;
  return (h * 60 + 360) % 360;
}
const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

async function boxStats(png, box) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const k = info.width / 1280;
  let s = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const x0 = Math.max(0, Math.floor(box.x0 * k));
  const x1 = Math.min(info.width, Math.ceil(box.x1 * k));
  const y0 = Math.max(0, Math.floor(box.y0 * k));
  const y1 = Math.min(info.height, Math.ceil(box.y1 * k));
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * info.width + x) * 3;
      s += L(data, i);
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n++;
    }
  if (!n) return null;
  return { lum: r3(s / n), rgb: [Math.round(r / n), Math.round(g / n), Math.round(b / n)], hue: Math.round(hueOf(r / n, g / n, b / n)), crop: [x0, y0, x1 - x0, y1 - y0] };
}

async function stage(browser, server, region, variant, opts = {}) {
  const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&lockstep=1&quality=${preset}`, { width: 1280, height: 720, dpr: 1 });
  const ready = await waitReady(page);
  if (!ready.ok) throw new Error(ready.reason);
  const err = await page.evaluate(
    async ({ region, variant, hub }) => {
      const D = window.__nezumi.debug;
      if (hub) {
        D.mission('resetSave');
        await D.ui('den', { enter: true });
        const t0 = performance.now();
        while (!(D.ui('den').active && D.ui('state').screen === 'play' && !D.ui('state').loading.visible && D.state().player && D.state().player.grounded)) {
          if (performance.now() - t0 > 60000) return 'the den hub never came';
          await D.frames(1);
        }
      } else {
        await D.loadRegion(region, variant);
        const t0 = performance.now();
        while (!(D.state().region === region && D.state().player && D.state().player.grounded)) {
          if (performance.now() - t0 > 30000) return `${region} never came`;
          await D.frames(1);
        }
      }
      D.hud(false);
      return null;
    },
    { region, variant, hub: !!opts.hub },
  );
  if (err) throw new Error(err);
  const call = async (name, a) => {
    const r = await debugCall(page, name, a, 120000);
    if (!r.ok) throw new Error(`${name} ${JSON.stringify(a).slice(0, 80)}: ${r.error}`);
    return r.value;
  };
  return { page, log, call };
}

/** Holds the sim at a fixed later step with the rat placed (as aocheck does), so the on and off shots share one frame. */
async function placeHold(s, pose, lead = 1.2) {
  const t = await s.page.evaluate(() => window.__nezumi.debug.clock().t);
  const at = Math.ceil(t) + 2;
  await s.page.evaluate(async (at) => {
    const D = window.__nezumi.debug;
    D.region('simHold', { at });
    while (!D.region('simHold').paused) await D.frames(1);
  }, at - lead);
  const ok = await s.call('region', ['cameraPlace', pose]);
  if (!ok) throw new Error(`cameraPlace ${JSON.stringify(pose)} failed`);
  await s.page.evaluate(async (at) => {
    const D = window.__nezumi.debug;
    D.region('simHold', { at, release: true });
    await D.frames(2);
    while (!D.region('simHold').paused) await D.frames(1);
    D.hud(false);
    await D.frames(3);
  }, at);
  return at;
}

const RAW = H('reports', `probecheck-${process.pid}`);

async function shoot(s, name, keep = true) {
  await s.page.evaluate(async () => window.__nezumi.debug.frames(3));
  const png = path.join(RAW, `${name}.png`);
  fs.mkdirSync(path.dirname(png), { recursive: true });
  await s.page.screenshot({ path: png });
  const box = await s.call('region', ['ratDrawn']);
  const st = box ? await boxStats(png, box) : null;
  if (keep) await sharp(png).resize(960).jpeg({ quality: 82 }).toFile(path.join(OUT, `${name}.jpg`));
  return { png, box, ...st };
}

/** A contact sheet of frames (4 across, 320 px each). */
async function sheet(pngs, file) {
  const tiles = await Promise.all(pngs.map((p) => sharp(p).resize(320).toBuffer()));
  const h = (await sharp(tiles[0]).metadata()).height;
  const rows = Math.ceil(tiles.length / 4);
  await sharp({ create: { width: 1280, height: h * rows, channels: 3, background: '#000' } })
    .composite(tiles.map((t, i) => ({ input: t, left: (i % 4) * 320, top: Math.floor(i / 4) * h })))
    .jpeg({ quality: 80 })
    .toFile(file);
}

async function pin(s, on) {
  await s.call('region', ['probes', { on }]);
  await s.page.evaluate(async () => window.__nezumi.debug.frames(3));
}

async function onOff(s, name, restage = null) {
  await pin(s, true);
  if (restage) await restage();
  const probes = await s.call('region', ['probes', {}]);
  const light = await s.page.evaluate(() => window.__nezumi.debug.region('lightResample'));
  const on = await shoot(s, `${name}_on`);
  await pin(s, false);
  if (restage) await restage();
  const lightOff = await s.page.evaluate(() => window.__nezumi.debug.region('lightResample'));
  const fillOff = (await s.call('region', ['probes', {}])).fill;
  const off = await shoot(s, `${name}_off`);
  await pin(s, null);
  return { on: { lum: on.lum, rgb: on.rgb, hue: on.hue }, off: { lum: off.lum, rgb: off.rgb, hue: off.hue }, box: on.box ? [on.box.x0, on.box.y0, on.box.x1, on.box.y1].map(Math.round) : null, state: probes.state, fill: probes.fill, fillOff, player: probes.player, light: { on: light, off: lightOff } };
}

// The lantern pool between Haru's nest and the hanging lantern; the trench at the foot of Miso's pantry, under the shelf run
// (the pantry shades it from the stove); the trench at the drain grate (the culvert's bars at the drain exit, the cold leak
// beyond them); open floor in the middle of the west room.
const DEN_POSES = {
  lantern: { pose: { feet: [-1.95, 0, 0.55], yaw: Math.PI, pitch: 0.3 } },
  grate: { pose: { feet: [1.55, -0.1, 1.75], yaw: 0, pitch: 0.3 } },
  open: { pose: { feet: [-1.2, 0, 0.2], yaw: Math.PI / 2, pitch: 0.3 } },
  // Last: the follow camera is hemmed in down there, so a fixed camera on the bank looks down into the trench (no release).
  pantry: { pose: { feet: [0.55, 0, -1.86], yaw: Math.PI, pitch: 0.3 }, camera: { pos: [1.05, 0.45, -1.1], target: [0.52, 0.03, -1.86] } },
};

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  const result = { measuredAt: nowISO(), commit: git('rev-parse --short HEAD') || null, dirty: !!git('status --porcelain'), gl: gl.renderer, preset, viewport: [1280, 720] };
  console.log(`probecheck: ${gl.renderer}, ${preset}, parts ${parts.join(',')}`);
  try {
    if (parts.includes('den')) {
      const s = await stage(browser, server, 'den', { time: 'night', weather: 'clear' });
      const den = {};
      for (const [id, { pose, camera }] of Object.entries(DEN_POSES)) {
        await placeHold(s, pose);
        if (camera) await s.page.evaluate((c) => window.__nezumi.debug.setCamera(c), camera);
        den[id] = await onOff(s, `den_${id}`);
        const d = den[id];
        console.log(`  den ${id}: rat box lum on ${d.on.lum} off ${d.off.lum}, hue on ${d.on.hue} off ${d.off.hue}; fill ${d.fill?.fillIntensity} ${d.fill?.fillColor} rim ${d.fill?.rimColor} (off ${d.fillOff?.fillIntensity} ${d.fillOff?.fillColor} ${d.fillOff?.rimColor}); gem on ${d.light.on} off ${d.light.off}; probes ${d.state}`);
      }
      await s.page.evaluate(() => window.__nezumi.debug.region('simHold', { cancel: true, release: true }));
      const ratio = r3(den.lantern.on.lum / den.pantry.on.lum);
      const ratioOff = r3(den.lantern.off.lum / den.pantry.off.lum);
      const gap = Math.round(hueGap(den.lantern.on.hue, den.grate.on.hue));
      const gapOff = Math.round(hueGap(den.lantern.off.hue, den.grate.off.hue));
      const gem = Object.values(den).every((d) => d.light.on === d.light.off);
      result.den = { poses: den, lanternOverPantry: ratio, lanternOverPantryOff: ratioOff, hueGapLanternGrate: gap, hueGapOff: gapOff, gemUnchanged: gem, errors: s.log.errors.slice(0, 5) };
      console.log(`  den: lantern / pantry ${ratio} (probes off ${ratioOff}; want >= 1.6): ${ratio >= 1.6 ? 'OK' : 'LOW'}; hue gap lantern to grate ${gap} deg (off ${gapOff}; want >= 15): ${gap >= 15 ? 'OK' : 'LOW'}; light gem unchanged: ${gem}`);
      await s.page.close();
    }
    if (parts.includes('walk')) {
      // The same lockstep walk on two pages, probes on and pinned off: the poses match frame for frame, so the probes' own
      // share of each frame (on minus off) shows any pop apart from what the walk itself changes in the box.
      const walk = async (on) => {
        const s = await stage(browser, server, 'den', { time: 'night', weather: 'clear' });
        await pin(s, on);
        const at = await placeHold(s, { feet: [-1.5, 0, -0.3], yaw: 0, pitch: 0.3 });
        // Walk south across the lantern pool's edge: 0.35 s to get up to speed, then 20 frames one sim step apart.
        await s.page.evaluate(async (at) => {
          const D = window.__nezumi.debug;
          D.input('move', [0, 1]);
          D.region('simHold', { at: at + 0.35, release: true });
          await D.frames(2);
          while (!D.region('simHold').paused) await D.frames(1);
        }, at);
        const frames = [];
        const pngs = [];
        for (let i = 0; i < 20; i++) {
          const t = at + 0.35 + (i + 1) / 60;
          const sh = await shoot(s, `walk_${on ? 'on' : 'off'}_${String(i).padStart(2, '0')}`, false);
          pngs.push(sh.png);
          const pos = await s.page.evaluate(() => window.__nezumi.debug.state().player.pos);
          const pr = await s.call('region', ['probes', {}]);
          frames.push({ i, x: r3(pos[0]), z: r3(pos[2]), lum: sh.lum, hue: sh.hue, fill: pr.fill?.fillIntensity });
          await s.page.evaluate(async (t) => {
            const D = window.__nezumi.debug;
            D.region('simHold', { at: t, release: true });
            await D.frames(1);
            while (!D.region('simHold').paused) await D.frames(1);
          }, t);
        }
        await s.page.evaluate(() => {
          const D = window.__nezumi.debug;
          D.input('move', [0, 0]);
          D.region('simHold', { cancel: true, release: true });
        });
        const errors = s.log.errors.slice(0, 5);
        await s.page.close();
        await sheet(pngs, path.join(OUT, `walk_${on ? 'on' : 'off'}_sheet.jpg`));
        return { frames, errors };
      };
      const on = await walk(true);
      const off = await walk(false);
      const maxStep = (v) => v.reduce((m, x, i) => (i ? Math.max(m, Math.abs(x - v[i - 1])) : m), 0);
      const lOn = on.frames.map((f) => f.lum);
      const lOff = off.frames.map((f) => f.lum);
      const share = lOn.map((v, i) => v - (lOff[i] ?? v));
      const fill = on.frames.map((f) => f.fill);
      result.walk = { on: on.frames, off: off.frames, maxJumpOn: r3(maxStep(lOn)), maxJumpOff: r3(maxStep(lOff)), maxJumpProbeShare: r3(maxStep(share)), maxFillStep: r3(maxStep(fill)), crossesZ: 0.3, errors: [...on.errors, ...off.errors] };
      const w = result.walk;
      console.log(`  walk: z ${on.frames[0].z} to ${on.frames[19].z} (probe cell edge at z 0.3; off page ${off.frames[0].z} to ${off.frames[19].z})`);
      console.log(`    rat box lum on  ${lOn.join(' ')}`);
      console.log(`    rat box lum off ${lOff.join(' ')}`);
      console.log(`    fill ${fill.join(' ')}`);
      console.log(`    largest frame to frame change: on ${w.maxJumpOn}, off ${w.maxJumpOff}, the probes' share (on - off) ${w.maxJumpProbeShare} (want <= 0.03): ${w.maxJumpProbeShare <= 0.03 ? 'OK' : 'POP'}; fill step ${w.maxFillStep}`);
    }
    if (parts.includes('perf')) {
      result.perf = {};
      for (const q of ['medium', 'high']) {
        const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${q}`, { width: 1280, height: 720, dpr: 2 });
        const ready = await waitReady(page);
        if (!ready.ok) throw new Error(ready.reason);
        await page.evaluate(async () => {
          const D = window.__nezumi.debug;
          await D.loadRegion('den', { time: 'night', weather: 'clear' });
          while (!(D.state().region === 'den' && D.state().player && D.state().player.grounded)) await D.frames(1);
          D.region('cameraPlace', { feet: [-2.3, 0, 0.95], yaw: Math.PI / 2, pitch: 0.45 });
          D.hud(false);
        });
        const ctx = { page, shotsDir: path.join(RAW, 'perf'), shots: [], perf: null };
        const call = (name, a) => debugCall(page, name, a, 120000);
        const sample = async () => {
          await runStep(ctx, { settle: 0.6 });
          const cost = await measureGpuCost(call);
          const r = await runStep(ctx, { perf: 1500 });
          if (!r.ok) throw new Error(r.error);
          const light = await page.evaluate(() => window.__nezumi.debug.state().player.light);
          return { gpuCost: cost.ms ?? null, spread: cost.spread ?? null, drawCalls: ctx.perf.drawCalls, triangles: ctx.perf.triangles, light };
        };
        const shader = async (on) => {
          await call('region', ['probes', { shader: on }]);
          await page.evaluate(async () => window.__nezumi.debug.frames(10));
        };
        const on1 = await sample();
        await shader(false);
        const off = await sample();
        await shader(true);
        const on2 = await sample();
        const delta = r3((on1.gpuCost + on2.gpuCost) / 2 - off.gpuCost);
        const cpu = (await call('region', ['probes', { reset: true }])).value.cpu;
        result.perf[q] = { on1, off, on2, deltaMs: delta, cpu, errors: log.errors.slice(0, 5) };
        console.log(`  perf ${q} (den pinned view, DPR 2): GPU cost with the probe term ${on1.gpuCost} / ${on2.gpuCost} ms, without ${off.gpuCost} ms: +${delta} ms (cap 0.05); draw calls ${on1.drawCalls} / ${off.drawCalls}, triangles ${on1.triangles} / ${off.triangles}; light gem ${on1.light} / ${off.light}; probes CPU ${cpu.usMean} us a frame (${cpu.actors} actors)`);
        await page.close();
      }
    }
    if (parts.includes('hub')) {
      const s = await stage(browser, server, 'den', null, { hub: true });
      await s.call('region', ['probes', { reset: true }]);
      await s.page.evaluate(async () => window.__nezumi.debug.frames(240));
      const pr = await s.call('region', ['probes', {}]);
      const sh = await shoot(s, 'hub_spawn');
      result.hub = { cpu: pr.cpu, state: pr.state, lum: sh.lum, errors: s.log.errors.slice(0, 5) };
      console.log(`  hub: ${pr.cpu.actors} actors sampled (${pr.cpu.registered} registered), probes CPU ${pr.cpu.usMean} us a frame mean, ${pr.cpu.usMax} us worst over ${pr.cpu.frames} frames (cap 300 us)`);
      await s.page.close();
    }
    if (parts.includes('kitchen')) {
      const s = await stage(browser, server, 'ramen_kitchen', { time: 'night', weather: 'rain' });
      const k = {};
      await placeHold(s, { feet: [-0.9, 0, 0.05], yaw: Math.PI, pitch: 0.3 });
      k.rat_tube = await onOff(s, 'kitchen_rat_tube');
      await placeHold(s, { feet: [-1.4, 0, -1.15], yaw: Math.PI / 2, pitch: 0.2 });
      k.rat_counter = await onOff(s, 'kitchen_rat_counter');
      await s.page.evaluate(() => window.__nezumi.debug.region('simHold', { cancel: true, release: true }));
      const spawned = await s.call('region', ['aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'cook_spawn', overrides: { fillRate: 0, hearing: 0 } } }]);
      if (!spawned) throw new Error('the cook did not spawn');
      // Under the west tube (x -0.9, z -0.3), seen from the floor by the noren doorway.
      await s.call('region', ['aiStage', { id: 'cook', at: [-0.9, 0, -0.3], yaw: -0.68 }]);
      await s.call('region', ['cameraPlace', { feet: [-1.9, 0, 1.2], yaw: 2.5, pitch: 0.1 }]);
      await s.page.evaluate(async () => window.__nezumi.debug.frames(30));
      await s.page.evaluate(() => window.__nezumi.debug.setCamera({ pos: [-2.15, 0.45, 1.35], target: [-0.9, 0.85, -0.3] }));
      await s.page.evaluate(async () => window.__nezumi.debug.frames(10));
      // His idle turns him back to his own facing: stage him again right before each shot.
      k.cook = await onOff(s, 'kitchen_cook', () => s.call('region', ['aiStage', { id: 'cook', at: [-0.9, 0, -0.3], yaw: -0.68 }]));
      result.kitchen = { ...k, errors: s.log.errors.slice(0, 5) };
      for (const [id, d] of Object.entries(k)) console.log(`  kitchen ${id}: box lum on ${d.on.lum} off ${d.off.lum}, hue ${d.on.hue}/${d.off.hue}; probes ${d.state}`);
      await s.page.close();
    }
    if (parts.includes('street')) {
      const s = await stage(browser, server, 'shotengai', { time: 'night', weather: 'rain' });
      const k = {};
      await placeHold(s, { feet: [5.66, 0, 2.7], yaw: Math.PI, pitch: 0.25 });
      k.rat_vending = await onOff(s, 'street_rat_vending');
      await s.page.evaluate(() => window.__nezumi.debug.region('simHold', { cancel: true, release: true }));
      const spawned = await s.call('region', ['aiSpawn', { spec: { id: 'officer', archetype: 'officer', at: 'vending_row', overrides: { fillRate: 0, hearing: 0 } } }]);
      if (!spawned) throw new Error('the officer did not spawn');
      // Facing the machines, his front in their glow, seen from beside the first machine.
      await s.call('region', ['aiStage', { id: 'officer', at: [5.66, 0, 2.35], yaw: 0 }]);
      await s.call('region', ['cameraPlace', { feet: [5.3, 0, 1.4], yaw: 0, pitch: 0.1 }]);
      await s.page.evaluate(async () => window.__nezumi.debug.frames(30));
      await s.page.evaluate(() => window.__nezumi.debug.setCamera({ pos: [4.75, 0.5, 3.0], target: [5.66, 0.95, 2.35] }));
      await s.page.evaluate(async () => window.__nezumi.debug.frames(10));
      k.officer = await onOff(s, 'street_officer', () => s.call('region', ['aiStage', { id: 'officer', at: [5.66, 0, 2.35], yaw: 0 }]));
      result.street = { ...k, errors: s.log.errors.slice(0, 5) };
      for (const [id, d] of Object.entries(k)) console.log(`  street ${id}: box lum on ${d.on.lum} off ${d.off.lum}, hue ${d.on.hue}/${d.off.hue}; probes ${d.state}`);
      await s.page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
    fs.rmSync(RAW, { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(OUT, 'probecheck.json'), JSON.stringify(result, null, 1));
  console.log(`probecheck: wrote ${path.relative(process.cwd(), path.join(OUT, 'probecheck.json'))}`);
}

main().catch((e) => {
  console.error(`probecheck: ${e.message}`);
  process.exit(1);
});
