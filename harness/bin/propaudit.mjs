// P7-234 prop audit: shoots every prefab (debug region prop_studio, neutral light) and every set piece listed in
// harness/verify/prop_audit.json in its own region (region('propIsolate'): only the piece's box drawn, grey background),
// each from the follow camera's distance ("game") and from the rat's eye ("rat"), records triangles, draws, shadow draws,
// materials and texture MB, finds where each prefab is placed (regions, missions), and builds labelled gallery sheets.
//
// usage: node harness/bin/propaudit.mjs [--build] [--only studio|insitu] [--ids a,b] [--sheets-only]
//   -> harness/reports/prop_audit.json, tiles in harness/reports/prop_audit/, sheets harness/reports/shots/prop_gallery_*.png
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { launch, openPage, startServer, waitReady, debugCall, npmRun } from './browser.mjs';
import { R } from './lib.mjs';

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const only = opt('only');
const idFilter = opt('ids') ? new Set(String(opt('ids')).split(',')) : null;
const TILE_DIR = R('harness', 'reports', 'prop_audit');
const SHEET_DIR = R('harness', 'reports', 'shots');
const OUT_JSON = R('harness', 'reports', 'prop_audit.json');
const CATALOG = JSON.parse(fs.readFileSync(R('harness', 'verify', 'prop_audit.json'), 'utf8'));
const VIEWS = ['game', 'rat'];
const W = 960, H = 540;

/** Where each prefab id is placed: region source files that name it (quoted), and how many times. */
function placements(ids) {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.ts$/.test(f.name) && !/\.test\.ts$/.test(f.name)) files.push(p); } };
  walk(R('src', 'world', 'regions'));
  walk(R('src', 'missions'));
  const text = files.map((f) => [f, fs.readFileSync(f, 'utf8')]);
  const regionOf = (f) => {
    const rel = path.relative(R('src'), f).split(path.sep);
    if (rel[0] === 'missions') return null;
    if (rel[2] === 'connectors') return 'connectors';
    return rel.length > 3 ? rel[2] : rel[2].replace(/\.ts$/, '');
  };
  const out = {};
  for (const id of ids) {
    const re = new RegExp(`['"\`]${id}['"\`]`, 'g');
    const regions = {};
    for (const [f, t] of text) {
      if (/\/props\.ts$/.test(f) && t.includes(`id: '${id}'`)) continue; // the definition, not a placement
      const n = (t.match(re) || []).length;
      if (!n) continue;
      const r = regionOf(f);
      if (r) regions[r] = (regions[r] || 0) + n;
    }
    out[id] = regions;
  }
  return out;
}

function missionsByRegion() {
  const m = JSON.parse(fs.readFileSync(R('harness', 'data', 'missions.json'), 'utf8'));
  const by = {};
  for (const x of m.missions ?? m) for (const r of x.regions ?? []) (by[r] ??= []).push(x.id);
  return by;
}

const STORY = new Set(['den', 'ramen_kitchen', 'shotengai', 'back_alley', 'pachinko', 'gadoshita', 'koban', 'storm_drains', 'rooftops', 'inari_shrine', 'sento', 'harbor', 'kujo_facility', 'kurosawa_hq', 'connectors']);

async function shoot(page, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const buf = await page.screenshot({ type: 'jpeg', quality: 82 });
  fs.writeFileSync(file, buf);
}

const settle = (page, ms) => page.waitForTimeout(ms);

async function runStudio(page, records) {
  const load = await debugCall(page, 'loadRegion', ['prop_studio', { time: 'night', weather: 'clear' }], 120000);
  if (!load.ok) throw new Error(`prop_studio: ${load.error}`);
  await debugCall(page, 'hud', [false]);
  const list = (await debugCall(page, 'region', ['studioList'])).value ?? [];
  const where = placements(list.map((p) => p.id));
  for (const p of list) {
    if (idFilter && !idFilter.has(p.id)) continue;
    const rec = { kind: 'prefab', id: p.id, label: p.label, family: p.family, source: p.source, usedBy: p.usedBy, placed: where[p.id] ?? {}, tiles: {} };
    for (const view of VIEWS) {
      const r = await debugCall(page, 'region', ['studioShow', { id: p.id, view }]);
      if (!r.ok || !r.value?.ok) { rec.error = r.error ?? r.value?.error; break; }
      rec.size = r.value.size;
      rec.cost = r.value.cost;
      await settle(page, 220);
      const file = path.join(TILE_DIR, `studio_${p.id}_${view}.jpg`);
      await shoot(page, file);
      rec.tiles[view] = file;
    }
    records.push(rec);
    process.stdout.write('.');
  }
  process.stdout.write('\n');
}

const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);

async function runInsitu(page, records) {
  const byRegion = {};
  for (const e of CATALOG.insitu) {
    if (idFilter && !idFilter.has(e.id)) continue;
    const key = `${e.region}|${e.time ?? 'night'}|${e.weather ?? 'clear'}`;
    (byRegion[key] ??= []).push(e);
  }
  for (const [key, list] of Object.entries(byRegion)) {
    const [region, time, weather] = key.split('|');
    const load = await debugCall(page, 'loadRegion', [region, { time, weather }], 180000);
    if (!load.ok) { for (const e of list) records.push({ kind: 'set', ...e, error: load.error }); continue; }
    await debugCall(page, 'hud', [false]);
    await settle(page, 1500);
    for (const e of list) {
      const rec = { kind: 'set', ...e, tiles: {} };
      const c = [(e.min[0] + e.max[0]) / 2, (e.min[1] + e.max[1]) / 2, (e.min[2] + e.max[2]) / 2];
      const size = [e.max[0] - e.min[0], e.max[1] - e.min[1], e.max[2] - e.min[2]];
      const f = e.face; // unit [dx, dz] from the piece toward the camera
      const fl = Math.hypot(f[0], f[1]);
      const fx = f[0] / fl, fz = f[1] / fl;
      // Half depth of the box along the face direction, so the rat stands clear of the front.
      const halfAlong = Math.abs(fx) * size[0] / 2 + Math.abs(fz) * size[2] / 2;
      const halfAcross = Math.abs(fz) * size[0] / 2 + Math.abs(fx) * size[2] / 2;
      const floorY = e.floor ?? e.min[1] + 0.02;
      // The rat: in front of the piece, a little to its left (seen from the camera), facing it.
      const sx = -fz, sz = fx; // the camera's right
      const ratFeet = e.rat ?? [c[0] + fx * (halfAlong + 0.25) - sx * Math.min(halfAcross * 0.55, 0.6), floorY, c[2] + fz * (halfAlong + 0.25) - sz * Math.min(halfAcross * 0.55, 0.6)];
      const yaw = Math.atan2(-fx, -fz);
      const place = await debugCall(page, 'region', ['cameraPlace', { feet: ratFeet, yaw }]);
      if (!place.ok) rec.note = `${rec.note ? rec.note + '; ' : ''}no rat placed (${place.error})`;
      rec.size = size.map((v) => +v.toFixed(3));
      const isoMin = [Math.min(e.min[0], ratFeet[0] - 0.2), floorY - 0.03, Math.min(e.min[2], ratFeet[2] - 0.2)];
      const isoMax = [Math.max(e.max[0], ratFeet[0] + 0.2), Math.max(e.max[1], floorY + 0.2), Math.max(e.max[2], ratFeet[2] + 0.2)];
      const tan = Math.tan((31 * Math.PI) / 180);
      for (const view of VIEWS) {
        let pos, target;
        if (view === 'game') {
          const fit = Math.max(size[1] / (2 * tan), halfAcross * 2 / (2 * tan * (W / H)));
          const dist = Math.max(0.9, fit * 1.3) + halfAlong;
          const camY = floorY + Math.max(0.35, Math.min(size[1] * 0.65, 1.6));
          pos = [c[0] + fx * dist + sx * dist * 0.35, camY, c[2] + fz * dist + sz * dist * 0.35];
          target = [c[0], floorY + size[1] * 0.45, c[2]];
        } else {
          const dist = halfAlong + Math.max(0.3, Math.min(0.9, size[1] * 0.45));
          pos = [c[0] + fx * dist + sx * dist * 0.4, floorY + 0.07, c[2] + fz * dist + sz * dist * 0.4];
          target = [c[0], floorY + Math.min(size[1] * 0.45, 0.55), c[2]];
        }
        if (view === 'game') {
          // Cost first, with the camera already at the game view: regions hide far small things by camera distance.
          await debugCall(page, 'setCamera', [{ pos, target }]);
          await settle(page, 300);
          // The cost box starts 4 mm over the floor: the floor slab under the piece is not part of it.
          const cost = await debugCall(page, 'region', ['propCost', { min: [e.min[0], Math.max(e.min[1], floorY + 0.004), e.min[2]], max: e.max }]);
          if (!cost.ok || !cost.value?.ok) { rec.error = cost.error ?? cost.value?.error; break; }
          rec.cost = cost.value;
          delete rec.cost.ok;
        }
        const iso = await debugCall(page, 'region', ['propIsolate', { min: isoMin, max: isoMax, neutral: e.neutral === true, from: pos }]);
        if (!iso.ok) { rec.error = iso.error; break; }
        await debugCall(page, 'setCamera', [{ pos, target }]);
        await settle(page, 450);
        const file = path.join(TILE_DIR, `set_${e.id}_${view}.jpg`);
        await shoot(page, file);
        rec.tiles[view] = file;
      }
      await debugCall(page, 'region', ['propIsolate', { off: true }]);
      records.push(rec);
      process.stdout.write('.');
    }
  }
  process.stdout.write('\n');
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Sheets: two props a row (game and rat tiles side by side), six rows a sheet, 1600 px wide. */
async function sheets(records) {
  for (const f of fs.readdirSync(SHEET_DIR).filter((f) => /^prop_gallery_.*\.png$/.test(f))) fs.unlinkSync(path.join(SHEET_DIR, f));
  const cw = 400, ch = 225, perRow = 2, rows = 6;
  const groups = [
    ['set', records.filter((r) => r.kind === 'set' && r.tiles?.game)],
    ['prefab', records.filter((r) => r.kind === 'prefab' && r.tiles?.game)],
  ];
  const written = [];
  for (const [kind, list] of groups) {
    const per = perRow * rows;
    for (let s = 0; s * per < list.length; s++) {
      const part = list.slice(s * per, s * per + per);
      const cells = [];
      for (const [i, r] of part.entries()) {
        const row = Math.floor(i / perRow), col = i % perRow;
        for (const [v, view] of VIEWS.entries()) {
          const f = r.tiles[view];
          if (!f || !fs.existsSync(f)) continue;
          const img = await sharp(f).resize({ width: cw, height: ch, fit: 'cover' }).png().toBuffer();
          cells.push({ input: img, left: (col * 2 + v) * cw, top: row * ch });
        }
        const c = r.cost ?? {};
        const text = `${r.id}  ${c.triangles ?? '?'} tris  ${c.draws ?? '?'} draws  ${c.materials ?? '?'} mats  ${c.textureMB ?? '?'} MB`;
        const label = Buffer.from(`<svg width="${cw * 2}" height="24"><rect width="100%" height="100%" fill="black" fill-opacity="0.62"/><text x="6" y="17" font-family="Menlo, monospace" font-size="14" fill="#f2efe8">${esc(text)}</text><text x="${cw * 2 - 6}" y="17" text-anchor="end" font-family="Menlo, monospace" font-size="12" fill="#c8c2b8">game | rat eye</text></svg>`);
        cells.push({ input: label, left: col * 2 * cw, top: row * ch });
        const line = Buffer.from(`<svg width="2" height="${ch}"><rect width="2" height="${ch}" fill="#000"/></svg>`);
        if (col === 1) cells.push({ input: line, left: col * 2 * cw - 1, top: row * ch });
      }
      const nRows = Math.ceil(part.length / perRow);
      const name = `prop_gallery_${kind}_${String(s + 1).padStart(2, '0')}.png`;
      await sharp({ create: { width: cw * 2 * perRow, height: ch * nRows, channels: 3, background: '#111' } }).composite(cells).png({ compressionLevel: 9, palette: true, quality: 92, effort: 8 }).toFile(path.join(SHEET_DIR, name));
      written.push(name);
    }
  }
  return written;
}

/**
 * The ranked table for harness/reports/prop_audit.md (`--table`): every record with its scores from
 * harness/verify/prop_audit_scores.json (look and exposure, judged by eye from the sheets). Priority is
 * (5 - look) x exposure, plus 1 when the piece is heavy (over 5k triangles, or a prefab with more than 8 surfaces).
 */
function table(records) {
  const scores = JSON.parse(fs.readFileSync(R('harness', 'verify', 'prop_audit_scores.json'), 'utf8')).scores;
  const rows = records.map((r) => {
    const s = scores[r.id] ?? { look: 0, exposure: 0, note: 'not scored', group: '' };
    const c = r.cost ?? {};
    const heavy = (c.triangles ?? 0) > 5000 || (r.kind === 'prefab' && (c.materials ?? 0) > 8);
    return { r, s, c, heavy, pri: (5 - s.look) * s.exposure + (heavy ? 1 : 0) };
  }).sort((a, b) => b.pri - a.pri || a.s.look - b.s.look || (b.c.triangles ?? 0) - (a.c.triangles ?? 0));
  const out = ['| # | prop | kind | look | seen | priority | tris | draws (shadow) | mats | tex MB | where | group | note |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  rows.forEach(({ r, s, c, heavy, pri }, i) => {
    const where = r.kind === 'set' ? r.region : Object.keys(r.placed ?? {}).filter((x) => STORY.has(x)).join(', ') || 'debug only';
    out.push(`| ${i + 1} | ${r.id} | ${r.kind === 'set' ? 'set' : r.source} | ${s.look} | ${s.exposure} | ${pri}${heavy ? ' (heavy)' : ''} | ${c.triangles ?? '?'} | ${c.draws ?? '?'} (${c.shadowDraws ?? '?'}) | ${c.materials ?? '?'} | ${c.textureMB ?? '?'} | ${where}; ${(r.missions ?? []).length} missions | ${s.group || '-'} | ${s.note} |`);
  });
  return out.join('\n');
}

async function main() {
  if (flag('table')) {
    console.log(table(JSON.parse(fs.readFileSync(OUT_JSON, 'utf8')).records));
    return;
  }
  let records = [];
  if (!flag('sheets-only')) {
    if (flag('build')) {
      const b = npmRun('build');
      if (!b.ok) { console.log(`build failed:\n${b.tail}`); process.exit(1); }
    }
    if (!fs.existsSync(R('dist', 'index.html'))) { console.log('dist/index.html missing: run with --build'); process.exit(1); }
    const prev = fs.existsSync(OUT_JSON) && (idFilter || only) ? JSON.parse(fs.readFileSync(OUT_JSON, 'utf8')).records ?? [] : [];
    const server = await startServer();
    const { browser, gl } = await launch();
    const { page, log } = await openPage(browser, `${server.url}index.html?debug=1`, { width: W, height: H });
    try {
      const ready = await waitReady(page);
      if (!ready.ok) throw new Error(ready.reason);
      if (only !== 'insitu') await runStudio(page, records);
      if (only !== 'studio') await runInsitu(page, records);
    } finally {
      console.log(`webgl: ${gl.renderer}; console errors: ${log.errors.length}${log.errors.length ? '\n' + log.errors.slice(0, 8).map((e) => '  ' + e.text).join('\n') : ''}`);
      await browser.close();
      await server.close();
    }
    // Keep earlier records for what this run did not shoot.
    const fresh = new Set(records.map((r) => `${r.kind}:${r.id}`));
    records = [...prev.filter((r) => !fresh.has(`${r.kind}:${r.id}`)), ...records];
    const byRegion = missionsByRegion();
    for (const r of records) {
      const regions = r.kind === 'set' ? [r.region] : Object.keys(r.placed ?? {}).filter((x) => STORY.has(x));
      r.regions = regions;
      r.missions = [...new Set(regions.flatMap((x) => byRegion[x] ?? []))].sort();
    }
    fs.writeFileSync(OUT_JSON, JSON.stringify({ at: new Date().toISOString(), records }, null, 1));
    console.log(`wrote ${path.relative(R(), OUT_JSON)} (${records.length} records, ${records.filter((r) => r.error).length} with errors)`);
  } else records = JSON.parse(fs.readFileSync(OUT_JSON, 'utf8')).records;
  const names = await sheets(records);
  console.log(`sheets: ${names.map((n) => 'harness/reports/shots/' + n).join(', ')}`);
}

main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
