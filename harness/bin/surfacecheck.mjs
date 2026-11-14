#!/usr/bin/env node
// P7-253 surface quality sweep: what the player's eye sees on walls, floors, ceilings, trims, decals and signs, in numbers.
// For every look proof pose (harness/look_proof/poses.json, the hub talk pose skipped) and every hue_all spawn view
// (harness/verify/hue_all.json: harbor, kurosawa, connectors and the variants no pose shows), at the game camera and at
// the rat's eye (a camera 11 cm in front of the head, 3 cm up, past the snout, looking along the body), on Medium: region('surfaceQuality') casts a
// 64 x 36 grid of rays and measures each first hit (src/debug/surfaceMetrics.ts): texels per screen pixel judged at a
// 1080 px buffer (Medium on a Retina Mac: 720 css x 1.5), texel stretch, nearest sampling, missing mips, anisotropy at
// grazing angles, flat colour (no map, no vertex colour), coarse smooth curves, blurry decals.
//
// usage:
//   node harness/bin/surfacecheck.mjs [--build] [--set before] [--views den_m01,kitchen] [--no-eye] [--no-spawns] [--quality medium]
//       -> harness/reports/quality_sweep/<set>.json, shots harness/reports/quality_sweep/<set>/<view>_<pose>[_eye].jpg
//       prints a row per shot (blurry, soft, flat, stretched, shimmer, smeared, faceted, blurry decal: share of the frame)
//       and the ranked findings (severity x screen share, summed over the shots, with how many shots show it).
//   node harness/bin/surfacecheck.mjs --report <set>          prints the table and the ranking of a saved set
//   node harness/bin/surfacecheck.mjs --compare before after  per shot change of each share, and the totals
//   node harness/bin/surfacecheck.mjs --sheet before after --shots a,b,c [--tag x]
//       side by side sheets (before left, after right, 1600 px wide) -> harness/reports/shots/p7_253_sheet_<tag>.png
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { launch, openPage, startServer, waitReady, debugCall, npmRun } from './browser.mjs';
import { R } from './lib.mjs';

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const OUT_DIR = R('harness', 'reports', 'quality_sweep');
const W = 1280, H = 720;
const HEIGHT_PX = 1080;
export const FLAGS = ['blurry', 'soft', 'pixelated', 'shimmer', 'stretched', 'flat', 'smeared', 'faceted', 'blurryDecal'];
// Same weights as src/debug/surfaceMetrics.ts FLAG_WEIGHT.
export const WEIGHT = { blurry: 3, pixelated: 3, blurryDecal: 2.5, stretched: 2, flat: 2, shimmer: 1.5, faceted: 1.5, smeared: 1, soft: 0.5 };
const pct = (x) => (x === undefined || x === null ? '  -' : String(Math.round(x * 100)).padStart(3));

function rowLine(r) {
  const s = r.share || {};
  return `${r.name.padEnd(40)} tpp ${String(r.tppMedian ?? '-').padStart(6)}  ${FLAGS.map((f) => `${f.slice(0, 6)} ${pct(s[f])}`).join(' ')}`;
}

/** Ranked findings over all rows: one line per (group key, flag). */
export function rank(rows) {
  const acc = new Map();
  for (const r of rows)
    for (const g of r.groups || [])
      for (const [f, share] of Object.entries(g.flags || {})) {
        const screen = g.share * share;
        if (screen < 0.01) continue;
        const k = `${f}\u0000${g.key}`;
        let a = acc.get(k);
        if (!a) acc.set(k, (a = { flag: f, key: g.key, label: g.label, texture: g.texture, score: 0, shots: [], tpp: [] }));
        a.score += screen * (WEIGHT[f] ?? 1);
        a.shots.push(r.name);
        if (g.tppMedian !== null && g.tppMedian !== undefined) a.tpp.push(g.tppMedian);
      }
  return [...acc.values()].sort((a, b) => b.score - a.score);
}

function printReport(set) {
  const rows = set.rows;
  console.log(`${rows.length} shots (${set.quality}, judged at ${HEIGHT_PX} px buffer height, max anisotropy ${set.maxAnisotropy})`);
  for (const r of rows) console.log(rowLine(r));
  const tot = Object.fromEntries(FLAGS.map((f) => [f, rows.reduce((a, r) => a + (r.share?.[f] ?? 0), 0) / Math.max(1, rows.length)]));
  console.log(`MEAN${' '.repeat(36)}            ${FLAGS.map((f) => `${f.slice(0, 6)} ${pct(tot[f])}`).join(' ')}`);
  console.log('\nRanked findings (score = severity x share of the frame, summed over shots):');
  for (const a of rank(rows).slice(0, 45)) {
    const tp = a.tpp.length ? (a.tpp.reduce((x, y) => x + y, 0) / a.tpp.length).toFixed(2) : '-';
    console.log(`${a.score.toFixed(3).padStart(6)}  ${a.flag.padEnd(11)} ${String(a.shots.length).padStart(3)} shots  tpp ${tp.padStart(5)}  ${a.key}  [${a.shots.slice(0, 3).join(', ')}${a.shots.length > 3 ? ', ...' : ''}]`);
  }
}

function readSet(name) {
  const f = path.join(OUT_DIR, `${name}.json`);
  if (!fs.existsSync(f)) { console.log(`no set ${f}`); process.exit(1); }
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

async function sheet(a, b, shots, tag) {
  const tw = 800, th = 450, label = 30;
  const tiles = [];
  let y = 0;
  for (const s of shots) {
    for (const [i, setName] of [a, b].entries()) {
      const f = path.join(OUT_DIR, setName, `${s}.jpg`);
      const img = fs.existsSync(f) ? await sharp(f).resize(tw, th).toBuffer() : await sharp({ create: { width: tw, height: th, channels: 3, background: '#333' } }).png().toBuffer();
      tiles.push({ input: img, left: i * tw, top: y + label });
    }
    const svg = `<svg width="${tw * 2}" height="${label}"><rect width="100%" height="100%" fill="#111"/><text x="8" y="21" font-family="Helvetica" font-size="18" fill="#eee">${s}: ${a} (left) / ${b} (right)</text></svg>`;
    tiles.push({ input: Buffer.from(svg), left: 0, top: y });
    y += th + label;
  }
  const out = R('harness', 'reports', 'shots', `p7_253_sheet_${tag}.png`);
  await sharp({ create: { width: tw * 2, height: y, channels: 3, background: '#000' } }).composite(tiles).resize(1600).png({ palette: true, quality: 80 }).toFile(out);
  console.log(`${out} (${(fs.statSync(out).size / 1048576).toFixed(2)} MB)`);
}

async function shootSet() {
  const setName = opt('set') ?? 'before';
  const quality = opt('quality') ?? 'medium';
  const viewFilter = opt('views') ? String(opt('views')).split(',') : null;
  const want = (n) => !viewFilter || viewFilter.some((o) => n === o || n.startsWith(`${o}_`));
  const eye = !flag('no-eye');
  const poses = JSON.parse(fs.readFileSync(R('harness', 'look_proof', 'poses.json'), 'utf8'));
  const hue = JSON.parse(fs.readFileSync(R('harness', 'verify', 'hue_all.json'), 'utf8'));
  if (flag('build')) {
    const b = npmRun('build');
    if (!b.ok) { console.log(`build failed:\n${b.tail}`); process.exit(1); }
  }
  if (!fs.existsSync(R('dist', 'index.html'))) { console.log('dist/index.html missing: run with --build'); process.exit(1); }
  const shotDir = path.join(OUT_DIR, setName);
  fs.mkdirSync(shotDir, { recursive: true });
  const outFile = path.join(OUT_DIR, `${setName}.json`);
  const prev = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : null;
  const rows = [];
  let maxAnisotropy = null;
  const server = await startServer();
  const { browser, gl } = await launch();
  const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&quality=${quality}`, { width: W, height: H });
  const measure = async (name, region, variant, extra = {}) => {
    await debugCall(page, 'hud', [false]);
    await page.waitForTimeout(250);
    const q = await debugCall(page, 'region', ['surfaceQuality', { heightPx: HEIGHT_PX }], 120000);
    if (!q.ok || !q.value) { console.log(`${name}: surfaceQuality failed: ${q.error}`); return; }
    maxAnisotropy = q.value.maxAnisotropy;
    const buf = await page.screenshot({ type: 'jpeg', quality: 80 });
    fs.writeFileSync(path.join(shotDir, `${name}.jpg`), buf);
    const row = { name, region, variant, ...extra, ...q.value };
    rows.push(row);
    console.log(rowLine(row));
  };
  const ratEye = async () => {
    const rp = await debugCall(page, 'region', ['ratPoints']);
    if (!rp.ok || !rp.value) return false;
    const { head, hips } = rp.value;
    let fx = head[0] - hips[0], fz = head[2] - hips[2];
    const l = Math.hypot(fx, fz) || 1;
    fx /= l; fz /= l;
    const pos = [head[0] + fx * 0.11, head[1] + 0.03, head[2] + fz * 0.11];
    const target = [pos[0] + fx * 2, pos[1] - 0.22, pos[2] + fz * 2];
    await debugCall(page, 'setCamera', [{ pos, target }]);
    await page.waitForTimeout(300);
    return true;
  };
  const load = async (region, variant) => {
    const r = await debugCall(page, 'loadRegion', [region, variant], 180000);
    if (!r.ok) { console.log(`load ${region} failed: ${r.error}`); return false; }
    await page.waitForTimeout(1500);
    return true;
  };
  try {
    const ready = await waitReady(page);
    if (!ready.ok) throw new Error(ready.reason);
    for (const v of poses.views.filter((x) => !x.hub)) {
      const ps = v.poses.filter((p) => !p.talk && want(`${v.id}_${p.id}`));
      if (!ps.length) continue;
      if (!(await load(v.region, v.variant))) continue;
      for (const [cmd, args] of v.stage || []) await debugCall(page, 'region', [cmd, args]);
      for (const p of ps) {
        for (const [cmd, args] of p.stage || []) await debugCall(page, 'region', [cmd, args]);
        const args = { feet: p.feet, yaw: p.yaw, pitch: p.pitch };
        if (typeof p.camYaw === 'number') args.camYaw = p.camYaw;
        if (typeof p.arm === 'number') args.arm = p.arm;
        await debugCall(page, 'region', ['cameraPlace', args]);
        await page.waitForTimeout(700);
        if (typeof p.camera === 'string') {
          await debugCall(page, 'setCamera', [p.camera]);
          await page.waitForTimeout(300);
        }
        await measure(`${v.id}_${p.id}`, v.region, v.variant, { cam: 'game' });
        if (eye && typeof p.camera !== 'string' && (await ratEye())) await measure(`${v.id}_${p.id}_eye`, v.region, v.variant, { cam: 'eye' });
      }
    }
    if (!flag('no-spawns'))
      for (const s of hue.spawns.filter((x) => want(x.name))) {
        const variant = { time: s.time, weather: s.weather };
        if (!(await load(s.region, variant))) continue;
        await measure(s.name, s.region, variant, { cam: 'game' });
        if (eye && (await ratEye())) await measure(`${s.name}_eye`, s.region, variant, { cam: 'eye' });
      }
  } finally {
    console.log(`webgl: ${gl.renderer}; console errors: ${log.errors.length}${log.errors.length ? '\n' + log.errors.slice(0, 8).map((e) => '  ' + e.text).join('\n') : ''}`);
    await browser.close();
    await server.close();
  }
  const fresh = new Set(rows.map((r) => r.name));
  const merged = [...(prev?.rows ?? []).filter((r) => !fresh.has(r.name)), ...rows];
  const set = { set: setName, at: new Date().toISOString(), quality, heightPx: HEIGHT_PX, maxAnisotropy, rows: merged };
  fs.writeFileSync(outFile, JSON.stringify(set, null, 1));
  console.log(`\n${outFile}`);
  printReport(set);
}

async function main() {
  if (flag('report')) return printReport(readSet(opt('report')));
  if (flag('compare')) {
    const i = argv.indexOf('--compare');
    const a = readSet(argv[i + 1]), b = readSet(argv[i + 2]);
    const bm = new Map(b.rows.map((r) => [r.name, r]));
    const tot = Object.fromEntries(FLAGS.map((f) => [f, [0, 0]]));
    let n = 0;
    for (const r of a.rows) {
      const s = bm.get(r.name);
      if (!s) continue;
      n++;
      for (const f of FLAGS) { tot[f][0] += r.share?.[f] ?? 0; tot[f][1] += s.share?.[f] ?? 0; }
      const d = FLAGS.filter((f) => Math.abs((s.share?.[f] ?? 0) - (r.share?.[f] ?? 0)) >= 0.02).map((f) => `${f} ${pct(r.share?.[f])} -> ${pct(s.share?.[f])}`);
      if (d.length) console.log(`${r.name.padEnd(40)} ${d.join(', ')}`);
    }
    console.log(`\n${n} shots in both. Mean share of the frame, ${argv[i + 1]} -> ${argv[i + 2]}:`);
    for (const f of FLAGS) console.log(`  ${f.padEnd(12)} ${(100 * tot[f][0] / Math.max(1, n)).toFixed(1).padStart(5)}% -> ${(100 * tot[f][1] / Math.max(1, n)).toFixed(1).padStart(5)}%`);
    return;
  }
  if (flag('sheet')) {
    const i = argv.indexOf('--sheet');
    const shots = String(opt('shots') ?? '').split(',').filter(Boolean);
    if (!shots.length) { console.log('--sheet needs --shots a,b,c'); process.exit(1); }
    return sheet(argv[i + 1], argv[i + 2], shots, opt('tag') ?? 'a');
  }
  return shootSet();
}

main().catch((e) => { console.error(e); process.exit(1); });
