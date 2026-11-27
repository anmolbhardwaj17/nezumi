#!/usr/bin/env node
// P7-448: what the live JS heap is made of. Loads the built game at a phone or desktop setting, walks the hitch trace's
// route (den > kitchen > arcade > back alley > rooftops > back alley > storm drains > den) by debug travel, and after each
// stop forces a full GC and reads the live heap (CDP Runtime.getHeapUsage). With --snap <stop numbers> (or --snap all) it
// also takes a heap snapshot there and prints the biggest constructors by self size and by count, and the classes whose
// count grew since the first snapshot (what a trip leaves behind). Load insensitive: the live heap does not depend on
// the machine's load, so an A/B of two builds (--dist) is fair on a busy machine.
//
//   node harness/bin/heapsnap.mjs [--profile phone_low] [--stops 8] [--snap 1,8|all] [--dist <dir>] [--no-build] [--top 30]
// Constructor names need an unminified build (npx vite build --minify false --outDir <dir>, then --dist <dir>).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, cliArgs } from './lib.mjs';
import { launch, openPage, waitReady, startServer, npmRun } from './browser.mjs';

const USAGE = 'node harness/bin/heapsnap.mjs [--profile phone_low|desktop_medium] [--stops 8] [--snap 1,8|all] [--dist <dir>] [--no-build] [--top 30] [--settle 6] [--who BufferGeometry,Mesh]';
const args = cliArgs(process.argv.slice(2), ['profile', 'stops', 'snap', 'dist', 'no-build', 'top', 'settle', 'who', 'help'], USAGE);
if (args.help) { console.log(USAGE); process.exit(0); }
const PROFILES = {
  phone_low: { width: 844, height: 390, dpr: 2, touch: true, quality: 'low' },
  desktop_medium: { width: 1280, height: 720, dpr: 1, touch: false, quality: 'medium' },
};
const prof = PROFILES[String(args.profile || 'phone_low')];
if (!prof) { console.error(USAGE); process.exit(2); }
const stops = Number(args.stops) || 8;
const top = Number(args.top) || 30;
const settle = Number(args.settle) || 6;
const snapAt = args.snap === 'all' ? null : new Set(String(args.snap || '').split(',').filter(Boolean).map(Number));
const wantSnap = (i) => (snapAt === null ? true : snapAt.has(i));
const ROUTE = [
  ['kitchen_pipe', 'ramen_kitchen'], ['noren_doorway', 'shotengai'], ['alley_mouth', 'back_alley'], ['roof_ladder', 'rooftops'],
  ['ladder_top', 'back_alley'], ['drain_entrance', 'storm_drains'], ['entrance_grate', 'den'],
];
if (!args['no-build'] && !args.dist) {
  const b = npmRun('build', { timeoutMs: 900000 });
  if (!b.ok) { console.error(b.tail); process.exit(1); }
}
const load = () => Math.round(os.loadavg()[0] * 10) / 10;

/** Summarize a heap snapshot: self size and count per constructor (node name for objects, type for the rest). */
function summarize(json, who = []) {
  const snap = JSON.parse(json);
  const m = snap.snapshot.meta;
  const nf = m.node_fields;
  const N = nf.length;
  const iType = nf.indexOf('type');
  const iName = nf.indexOf('name');
  const iSize = nf.indexOf('self_size');
  const types = m.node_types[0];
  const nodes = snap.nodes;
  const strings = snap.strings;
  const by = new Map();
  let total = 0;
  for (let i = 0; i < nodes.length; i += N) {
    const t = types[nodes[i + iType]];
    const size = nodes[i + iSize];
    total += size;
    const key = t === 'object' || t === 'closure' || t === 'native' ? `${t === 'object' ? '' : `(${t}) `}${strings[nodes[i + iName]]}` : `(${t})`;
    const e = by.get(key);
    if (e) { e.n++; e.b += size; } else by.set(key, { n: 1, b: size });
  }
  return { total, nodes: nodes.length / N, by, retainers: who.length ? retainers(snap, who) : null };
}

/** --who: for each named class, the retainer chains (5 hops up, skipping weak and internal edges), grouped and counted. */
function retainers(snap, who) {
  const m = snap.snapshot.meta;
  const nf = m.node_fields;
  const N = nf.length;
  const ef = m.edge_fields;
  const E = ef.length;
  const iType = nf.indexOf('type');
  const iName = nf.indexOf('name');
  const iEc = nf.indexOf('edge_count');
  const eType = ef.indexOf('type');
  const eName = ef.indexOf('name_or_index');
  const eTo = ef.indexOf('to_node');
  const ntypes = m.node_types[0];
  const etypes = m.edge_types[0];
  const { nodes, edges, strings } = snap;
  const count = nodes.length / N;
  // reverse edges: for each node, its first strong retainer edge list (parent node index, edge label)
  const firstEdge = new Uint32Array(count + 1);
  for (let n = 0, e = 0; n < count; n++) { firstEdge[n] = e; e += nodes[n * N + iEc] * E; }
  firstEdge[count] = edges.length;
  const parents = Array.from({ length: count }, () => null);
  for (let n = 0; n < count; n++) {
    for (let e = firstEdge[n]; e < firstEdge[n + 1]; e += E) {
      const t = etypes[edges[e + eType]];
      if (t === 'weak' || t === 'shortcut') continue;
      const to = edges[e + eTo] / N;
      const label = t === 'element' || t === 'hidden' ? `[${edges[e + eName]}]` : String(strings[edges[e + eName]]);
      if (t === 'internal' && /^(map|__proto__|prototype)$/.test(label)) continue;
      (parents[to] ||= []).push([n, label]);
    }
  }
  const baseName = (n) => { const t = ntypes[nodes[n * N + iType]]; const nm = strings[nodes[n * N + iName]]; return t === 'object' || t === 'native' || t === 'closure' ? nm.slice(0, 60) : `(${t})`; };
  // Object3D names: the `name` property's string, so a region root or a prop group says which it is.
  const nameOf = (n) => {
    const b = baseName(n);
    if (!/^(Group|Object3D|Mesh|InstancedMesh|Scene)$/.test(b)) return b;
    for (let e = firstEdge[n]; e < firstEdge[n + 1]; e += E) {
      if (etypes[edges[e + eType]] === 'property' && strings[edges[e + eName]] === 'name') {
        const to = edges[e + eTo] / N;
        const v = strings[nodes[to * N + iName]];
        return v ? `${b}"${v.slice(0, 30)}"` : b;
      }
    }
    return b;
  };
  // Distance from the GC roots (node 0) over strong edges, so each object's path is its shortest retaining path.
  // WeakMap entries: an edge from the key to the value (the value lives while the key does).
  const iId = nf.indexOf('id');
  const byId = new Map();
  for (let n = 0; n < count; n++) byId.set(nodes[n * N + iId], n);
  const extra = new Map();
  for (let n = 0; n < count; n++) {
    for (let e = firstEdge[n]; e < firstEdge[n + 1]; e += E) {
      if (etypes[edges[e + eType]] !== 'internal') continue;
      const lab = String(strings[edges[e + eName]]);
      const mm = /part of key \(.*?@(\d+)\) -> value \(.*?@(\d+)\)/.exec(lab);
      if (!mm) continue;
      const k = byId.get(Number(mm[1]));
      const v = byId.get(Number(mm[2]));
      if (k === undefined || v === undefined) continue;
      (extra.get(k) || extra.set(k, []).get(k)).push(v);
      (parents[v] ||= []).push([k, 'weakmap value']);
    }
  }
  const dist = new Int32Array(count).fill(-1);
  dist[0] = 0;
  let q = [0];
  while (q.length) {
    const next = [];
    for (const n of q) {
      for (let e = firstEdge[n]; e < firstEdge[n + 1]; e += E) {
        const t = etypes[edges[e + eType]];
        if (t === 'weak' || t === 'shortcut') continue;
        // WeakMap entries: the value lives because its key does; follow the key's own path instead.
        if (t === 'internal' && /part of key/.test(String(strings[edges[e + eName]]))) continue;
        const to = edges[e + eTo] / N;
        if (dist[to] < 0) { dist[to] = dist[n] + 1; next.push(to); }
      }
      for (const to of extra.get(n) || []) if (dist[to] < 0) { dist[to] = dist[n] + 1; next.push(to); }
    }
    q = next;
  }
  const out = {};
  for (const cls of who) {
    const groups = new Map();
    let seen = 0;
    for (let n = 0; n < count; n++) {
      if (baseName(n) !== cls) continue;
      seen++;
      const chain = [];
      let cur = n;
      for (let h = 0; h < 40 && dist[cur] > 0; h++) {
        let pick = null;
        for (const pr of parents[cur] || []) if (dist[pr[0]] >= 0 && dist[pr[0]] < dist[cur] && (!pick || dist[pr[0]] < dist[pick[0]])) pick = pr;
        if (!pick) break;
        chain.push(`${pick[1].replace(/^\[\d+\]$/, '[]')}<${nameOf(pick[0]).replace(/@\d+/, '')}`);
        cur = pick[0];
      }
      const key = chain.reverse().slice(/ArrayBufferData/.test(cls) ? 10 : -18, /ArrayBufferData/.test(cls) ? 22 : undefined).join(' > ');
      // Grouped by chain, weighted by self size (KB) when the class is a buffer's data, else by count.
      const w = /ArrayBufferData/.test(cls) ? Math.round(nodes[n * N + nf.indexOf('self_size')] / 1024) : 1;
      groups.set(key, (groups.get(key) || 0) + w);
    }
    out[cls] = { seen, chains: [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15) };
  }
  return out;
}

const server = await startServer(args.dist ? { dist: String(args.dist) } : {});
const { browser } = await launch({});
const rows = [];
const snaps = [];
try {
  const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${prof.quality}`, prof);
  const ready = await waitReady(page, 90000);
  if (!ready.ok) throw new Error(ready.reason);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  const live = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const h = await cdp.send('Runtime.getHeapUsage');
    return Math.round((h.usedSize / 1048576) * 10) / 10;
  };
  const snapshot = async () => {
    const chunks = [];
    const on = (m) => chunks.push(m.chunk);
    cdp.on('HeapProfiler.addHeapSnapshotChunk', on);
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false, captureNumericValue: false });
    cdp.off('HeapProfiler.addHeapSnapshotChunk', on);
    return summarize(chunks.join(''), args.who ? String(args.who).split(',') : []);
  };
  const travel = (via, to) => page.evaluate(async ({ via, to }) => {
    const D = window.__nezumi.debug;
    const r = await D.region('travel', { via, to });
    return { to: r && r.to, region: D.state().region };
  }, { via, to });
  const wait = (s) => page.waitForTimeout(s * 1000);
  await page.evaluate(async () => { const D = window.__nezumi.debug; D.timeScale(1); await D.loadRegion('den', { time: 'night', weather: 'rain' }); });
  await wait(settle);
  const record = async (i, label) => {
    const mb = await live();
    const geo = await page.evaluate(() => { try { const m = window.__nezumi.debug.region('memory'); return m ? { geometries: m.geometries ?? m.liveGeometries, textures: m.textures } : null; } catch { return null; } });
    rows.push({ i, label, mb, load: load(), geo });
    console.log(`stop ${i} ${label}: live heap ${mb} MB (load ${load()})${geo ? ` geometries ${JSON.stringify(geo.geometries)?.slice(0, 40)} textures ${JSON.stringify(geo.textures)?.slice(0, 40)}` : ''}`);
    if (wantSnap(i)) { const s = await snapshot(); snaps.push({ i, label, ...s }); console.log(`  snapshot: ${Math.round(s.total / 1048576 * 10) / 10} MB, ${s.nodes} nodes`); }
  };
  await record(1, 'den');
  for (let i = 0; i < stops - 1; i++) {
    const [via, to] = ROUTE[i % ROUTE.length];
    const r = await travel(via, to);
    if (r.region !== to) throw new Error(`travel to ${to} failed: ${JSON.stringify(r)}`);
    await wait(settle);
    await record(i + 2, to);
  }
  if (log.errors.length) console.log(`console errors: ${log.errors.slice(0, 3).map((e) => e.text).join(' | ')}`);
} finally {
  await browser.close().catch(() => {});
  await server.close();
}
const MB = (b) => Math.round((b / 1048576) * 100) / 100;
for (const s of snaps) {
  console.log(`\n== stop ${s.i} ${s.label}: ${MB(s.total)} MB self, ${s.nodes} nodes; top by size:`);
  for (const [k, e] of [...s.by.entries()].sort((a, b) => b[1].b - a[1].b).slice(0, top)) console.log(`  ${String(MB(e.b)).padStart(7)} MB ${String(e.n).padStart(8)}  ${k}`);
  if (s.retainers) for (const [cls, r] of Object.entries(s.retainers)) { console.log(`  retainers of ${cls} (${r.seen}):`); for (const [k, n] of r.chains) console.log(`    ${String(n).padStart(6)}  ${k}`); }
  console.log('  top by count:');
  for (const [k, e] of [...s.by.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, Math.ceil(top / 2))) console.log(`  ${String(e.n).padStart(8)} ${String(MB(e.b)).padStart(7)} MB  ${k}`);
}
if (snaps.length > 1) {
  const a = snaps[0];
  const b = snaps[snaps.length - 1];
  console.log(`\n== grew from stop ${a.i} ${a.label} to stop ${b.i} ${b.label} (count, MB):`);
  const diff = [...b.by.entries()].map(([k, e]) => [k, e.n - (a.by.get(k)?.n || 0), e.b - (a.by.get(k)?.b || 0)]).sort((x, y) => y[2] - x[2]).slice(0, top);
  for (const [k, dn, db] of diff) console.log(`  ${String(dn).padStart(8)} ${String(MB(db)).padStart(7)} MB  ${k}`);
}
const out = path.join(ROOT, 'harness', 'reports', 'hitch', `heapsnap_${String(args.profile || 'phone_low')}.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), rows, snaps: snaps.map((s) => ({ i: s.i, label: s.label, total: s.total, nodes: s.nodes, top: [...s.by.entries()].sort((x, y) => y[1].b - x[1].b).slice(0, 200) })) }));
console.log(`wrote ${path.relative(ROOT, out)}`);
