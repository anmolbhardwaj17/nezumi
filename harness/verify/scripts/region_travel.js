// Region links, preloading and streaming through links (P1-006). Page-side async function body, window.__nezumi only.
// test_room <-> test_course through their link anchors, test_street preload and sweep, and no growth in GPU or physics
// memory after repeated round trips (travel uses the same dispose path as loadRegion).
// P5-042: every load and travel marks progress (S.progress). The run is about 85 region loads and connector trips, each
// paced by the GPU (warm up frames, fenced precompile slices): 85 s alone, 185 to 250 s with six pages, over 360 s in a
// loaded quick run beside a verifier. Nothing stalls; the harness lets a run that keeps making progress go past `timeout`.
const DR = window.__nezumi.debug;
const log = [];
window.__scriptLog = log; // P5-042: a script timeout reports the last lines (browser.mjs)
// P5-042: wall ms per section and the region load stages summed (`loadProfile`), so a slow run shows where the time went.
const lt = { t0: performance.now(), mark: performance.now(), sum: {}, n: 0 };
const section = (label) => {
  const now = performance.now();
  log.push(`[${label}: ${Math.round(now - lt.mark)} ms, ${lt.n} loads so far, total ${Math.round(now - lt.t0)} ms]`);
  lt.mark = now;
};
const countLoad = () => {
  const prof = DR.region('loadProfile') || {};
  for (const [k, v] of Object.entries(prof)) if (typeof v === 'number') lt.sum[k] = Math.round((lt.sum[k] || 0) + v);
  lt.n++;
  window.__sim.progress(`load ${lt.n} ${DR.state().region}`); // P5-042: the harness's stall watch
};
// The debug API with travel and loads counted (everything else passes straight through).
const D = new Proxy(DR, {
  get(o, k) {
    if (k === 'loadRegion') return async (...a) => { const r = await o.loadRegion(...a); countLoad(); return r; };
    if (k === 'region') return (name, args) => {
      const r = o.region(name, args);
      return name === 'travel' && r && typeof r.then === 'function' ? r.then((v) => (countLoad(), v)) : r;
    };
    const v = o[k];
    return typeof v === 'function' ? v.bind(o) : v;
  },
});
const frames = (n) =>
  new Promise((resolve) => {
    let i = 0;
    const f = () => (++i >= n ? resolve() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  });
const fail = (reason) => ({ ok: false, reason, log });
const near = (p, x, z, tol = 0.25) => Math.hypot(p[0] - x, p[2] - z) < tol;
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds', 'navMeshes', 'registryTextures'];
// P7-238: the memory read after a trip, SETTLED. A trip's tail work (the connector region's disposal, a texture file's decode and its
// GPU upload) lands later on a loaded machine (load 20 to 25: `textures 82 -> 83` in two quick runs, alone and on the base
// commit it never moved). A baseline read waits until nothing is loading, one resident region, and two reads 15 frames apart agree.
// A read against a baseline (`base`) waits until every counter is back on it, for at most SETTLE_MS of wall time (progress is
// marked, so the harness's stall watch stays quiet). A real leak never comes back, so it still fails, after the wait.
const SETTLE_MS = 12000;
const settled = (m) => m.regions.length === 1 && !(m.textureFilesLoading > 0);
const mem = async (base = null, capMs = SETTLE_MS) => {
  const t0 = performance.now();
  let prev = null;
  for (;;) {
    await frames(base ? 15 : 4);
    const m = D.region('memory');
    const ok = base ? settled(m) && KEYS.every((k) => m[k] === base[k]) : settled(m) && prev !== null && KEYS.every((k) => m[k] === prev[k]);
    if (ok || performance.now() - t0 > capMs) return m;
    prev = m;
    window.__sim.progress('settling memory');
    if (!base) await frames(11);
  }
};
// The leak negative control (NEZUMI_QUERY=travelNeg=1): dispose turned into a no-op from the first baseline on; the run must FAIL.
const NEG = new URLSearchParams(location.search).get('travelNeg') === '1';
// P3-040: the GPU textures by name (`gpuTextures`) at each baseline, so a texture count that moves names the texture, and a
// second read 30 frames later tells a late upload or free (transient) from a real leak.
const texNow = () => D.region('gpuTextures') || {};
const texDiff = (a, b) => {
  const out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = (b[k] || 0) - (a[k] || 0);
    if (d) out.push(`${d > 0 ? '+' : ''}${d} ${k}`);
  }
  return out.sort();
};
const leak = async (label, k, base, m, baseTex) => {
  const diff = texDiff(baseTex, texNow());
  const later = await (async () => (await frames(30), D.region('memory')))();
  const stale = (D.region('staleTextures') || []).filter((x) => !/PMREM/.test(x));
  // P3-044: every name that was uploaded after its dispose first (the first stacks may all be one texture).
  const ups = D.region('reuploads') || [];
  const re = [`names ${[...new Set(ups.map((r) => r.name))].join(', ') || 'none'}`, ...ups.map((r) => `${r.name} [${r.ctx}] ${r.stack}`)];
  return fail(`${label}: ${k} ${base[k]} -> ${m[k]} (leak; 30 frames later ${later[k]}; textures ${diff.join('; ') || 'same names'}; drawn disposed ${stale.slice(0, 6).join(', ') || 'none'}; uploads after dispose ${ups.length ? re.slice(0, 4).join(' || ') : 'none'}; all ${KEYS.map((x) => `${x}=${m[x]}`).join(' ')})`);
};
D.region('textureWatch', {});

await D.loadRegion('test_room', { time: 'night', weather: 'clear' });
await frames(5);
const links = D.region('links').map((l) => `${l.via}>${l.to}`).sort();
log.push(`links ${links.join(',')}`);
if (links.join() !== 'door_course>test_course,door_street>test_street') return fail(`unexpected links ${links}`);

// Unknown via: nothing happens.
if ((await D.region('travel', { via: 'nope' })) !== null) return fail('travel through an unknown link should return null');
if (D.state().region !== 'test_room') return fail('region changed on a bad link');

// Walk through the course door and back.
const r1 = await D.region('travel', { via: 'door_course' });
log.push(`travel ${JSON.stringify(r1)}`);
if (!r1 || r1.to !== 'test_course' || r1.spawn !== 'door_room') return fail(`bad travel result ${JSON.stringify(r1)}`);
await frames(5);
if (D.state().region !== 'test_course') return fail(`expected test_course, got ${D.state().region}`);
let p = D.state().player;
if (!p || !near(p.pos, -0.5, 0.5)) return fail(`arrival near door_room expected, got ${JSON.stringify(p && p.pos)}`);
const r2 = await D.region('travel', { via: 'door_room' });
if (!r2 || r2.to !== 'test_room' || r2.spawn !== 'door_course') return fail(`bad travel back ${JSON.stringify(r2)}`);
await frames(5);
p = D.state().player;
if (D.state().region !== 'test_room' || !p || !near(p.pos, 0.9, -1.4)) return fail(`return arrival wrong: ${D.state().region} ${JSON.stringify(p && p.pos)}`);

// The player is controllable after arrival: held move input moves the rat.
const y0 = p.pos[0];
D.input('move', [0, 1]);
await window.__sim.waitSim(0.5); // P2-122: half a second of sim with move held, not wall time
D.input('move', [0, 0]);
const p2 = D.state().player;
if (Math.hypot(p2.pos[0] - p.pos[0], p2.pos[2] - p.pos[2]) < 0.05) return fail(`player did not move after arriving (x ${y0})`);

// Preload then sweep.
await D.region('preload', { id: 'test_street' });
let res = D.region('memory').regions.slice().sort();
log.push(`after preload ${res.join('+')}`);
if (res.join() !== 'test_room,test_street') return fail(`preload should make test_street resident: ${res}`);
D.region('needed', { ids: [] });
res = D.region('memory').regions;
if (res.join() !== 'test_room') return fail(`needed [] should sweep the preloaded region: ${res}`);

// Baseline then ten round trips, half of them with the target preloaded.
await D.loadRegion('test_room', { time: 'night', weather: 'clear' });
for (let i = 0; i < 2; i++) {
  await D.region('travel', { via: 'door_course' });
  await D.region('travel', { via: 'door_room' });
}
const base = await mem();
const baseTex = texNow();
if (base.liveGeometries < 1) return fail('geometry registry is off (liveGeometries < 1), the leak check would be blind');
log.push(`baseline ${KEYS.map((k) => `${k}=${base[k]}`).join(' ')}`);
// The settled read must still catch a real leak: with disposal off the first round trip has to fail (a negative control).
if (NEG) D.region('suppressDispose', { on: true });
for (let i = 1; i <= 10; i++) {
  if (i % 2 === 0) await D.region('preload', { id: 'test_course' });
  const t = await D.region('travel', { via: 'door_course' });
  if (!t) return fail(`round trip ${i}: travel out failed`);
  const b = await D.region('travel', { via: 'door_room' });
  if (!b) return fail(`round trip ${i}: travel back failed`);
  const m = await mem(base);
  for (const k of KEYS) if (m[k] !== base[k]) return leak(`round trip ${i}`, k, base, m, baseTex);
  if (m.regions.length !== 1) return fail(`round trip ${i}: resident regions ${m.regions}`);
}
log.push('10 round trips: memory back to baseline');
section('test_room <> test_course');

// ---- den.kitchen_pipe <-> ramen_kitchen.floor_drain (P2-014, P2-076): both ways THROUGH THE CONNECTOR (the walk through
// a link loads conn_den_kitchen, the next region builds in the background, the hand over; debug `travel` passes straight
// through once the next region is ready). Arriving on the right anchor of the other side, and exact memory after 6 round
// trips (the connector region, its prepared scene and rig, the retired rat model all freed).
await D.loadRegion('den', { time: 'night', weather: 'clear' });
await frames(5);
const dl = D.region('links').map((l) => `${l.via}>${l.to}`);
log.push(`den links ${dl.join(',')}`);
if (!dl.includes('kitchen_pipe>ramen_kitchen')) return fail(`the den has no kitchen_pipe link: ${dl}`);
const regionsSeen = new Set();
const unwatch = setInterval(() => regionsSeen.add(D.state().region), 5);
const up = await D.region('travel', { via: 'kitchen_pipe' });
log.push(`den to kitchen ${JSON.stringify({ ...up, connector: up && up.connector ? { id: up.connector.id, mode: up.connector.mode, style: up.connector.style, swapMs: up.connector.swapMs } : null })}`);
if (!up || up.to !== 'ramen_kitchen' || up.spawn !== 'floor_drain') return fail(`bad travel up ${JSON.stringify(up)}`);
if (!up.connector || up.connector.id !== 'conn_den_kitchen' || up.connector.result !== 'arrived') return fail(`the walk up did not go through the connector: ${JSON.stringify(up.connector)}`);
await frames(5);
clearInterval(unwatch);
if (!regionsSeen.has('conn_den_kitchen')) return fail(`the connector region was never current on the way up: ${[...regionsSeen]}`);
let kp = D.state().player;
const drain = D.region('anchorPos', { name: 'floor_drain' });
if (D.state().region !== 'ramen_kitchen' || !kp || !near(kp.pos, drain[0], drain[2], 0.25)) return fail(`kitchen arrival wrong: ${D.state().region} ${JSON.stringify(kp && kp.pos)} vs ${JSON.stringify(drain)}`);
const down = await D.region('travel', { via: 'floor_drain' });
log.push(`kitchen to den ${JSON.stringify({ ...down, connector: down && down.connector ? { id: down.connector.id, mode: down.connector.mode } : null })}`);
if (!down || down.to !== 'den' || down.spawn !== 'a_pipe_out' || !down.connector) return fail(`bad travel down ${JSON.stringify(down)}`);
await frames(5);
kp = D.state().player;
const out = D.region('anchorPos', { name: 'a_pipe_out' });
if (D.state().region !== 'den' || !kp || !near(kp.pos, out[0], out[2], 0.25)) return fail(`den arrival wrong: ${D.state().region} ${JSON.stringify(kp && kp.pos)} vs ${JSON.stringify(out)}`);
for (let i = 0; i < 2; i++) {
  await D.region('travel', { via: 'kitchen_pipe' });
  await D.region('travel', { via: 'floor_drain' });
}
const kbase = await mem();
const kbaseTex = texNow();
log.push(`kitchen baseline ${KEYS.map((k) => `${k}=${kbase[k]}`).join(' ')} regions ${kbase.regions}`);
for (let i = 1; i <= 6; i++) {
  const a = await D.region('travel', { via: 'kitchen_pipe' });
  if (!a || !a.connector) return fail(`kitchen trip ${i}: travel up failed or skipped the connector ${JSON.stringify(a)}`);
  const b = await D.region('travel', { via: 'floor_drain' });
  if (!b || !b.connector) return fail(`kitchen trip ${i}: travel down failed or skipped the connector ${JSON.stringify(b)}`);
  const m = await mem(kbase);
  for (const k of KEYS) if (m[k] !== kbase[k]) return leak(`kitchen trip ${i}`, k, kbase, m, kbaseTex);
  if (m.regions.length !== 1) return fail(`kitchen trip ${i}: resident regions ${m.regions}`);
}
log.push('6 den <> kitchen round trips through the connector: memory exactly back to baseline');
section('den <> kitchen connector');
{ const c = D.region('connector') || {}; log.push(`last connector trip marks ${JSON.stringify(c.marks || null).slice(0, 900)}`); }

// ---- shotengai.ramen_noren <-> ramen_kitchen.noren_doorway (P2-019): through the noren both ways (a plain door, no
// connector), arriving on the other side's anchor, and exact memory after 4 round trips (the arcade is the heaviest region).
await D.loadRegion('shotengai', { time: 'night', weather: 'rain' });
await frames(5);
const sl = D.region('links').map((l) => `${l.via}>${l.to}`);
log.push(`shotengai links ${sl.join(',')}`);
if (!sl.includes('ramen_noren>ramen_kitchen')) return fail(`the arcade has no ramen_noren link: ${sl}`);
const into = await D.region('travel', { via: 'ramen_noren' });
log.push(`arcade to kitchen ${JSON.stringify({ to: into && into.to, spawn: into && into.spawn })}`);
if (!into || into.to !== 'ramen_kitchen' || into.spawn !== 'noren_doorway') return fail(`bad travel into the kitchen ${JSON.stringify(into)}`);
await frames(5);
let sp = D.state().player;
const door = D.region('anchorPos', { name: 'noren_doorway' });
if (D.state().region !== 'ramen_kitchen' || !sp || !near(sp.pos, door[0], door[2], 0.25)) return fail(`kitchen arrival at the noren wrong: ${D.state().region} ${JSON.stringify(sp && sp.pos)} vs ${JSON.stringify(door)}`);
const outOf = await D.region('travel', { via: 'noren_doorway' });
log.push(`kitchen to arcade ${JSON.stringify({ to: outOf && outOf.to, spawn: outOf && outOf.spawn })}`);
if (!outOf || outOf.to !== 'shotengai' || outOf.spawn !== 'ramen_noren') return fail(`bad travel out to the arcade ${JSON.stringify(outOf)}`);
await frames(5);
sp = D.state().player;
const noren = D.region('anchorPos', { name: 'ramen_noren' });
if (D.state().region !== 'shotengai' || !sp || !near(sp.pos, noren[0], noren[2], 0.25)) return fail(`arcade arrival at the noren wrong: ${D.state().region} ${JSON.stringify(sp && sp.pos)} vs ${JSON.stringify(noren)}`);
for (let i = 0; i < 2; i++) {
  await D.region('travel', { via: 'ramen_noren' });
  await D.region('travel', { via: 'noren_doorway' });
}
const sbase = await mem();
const sbaseTex = texNow();
log.push(`arcade baseline ${KEYS.map((k) => `${k}=${sbase[k]}`).join(' ')}`);
for (let i = 1; i <= 4; i++) {
  const a = await D.region('travel', { via: 'ramen_noren' });
  if (!a || a.to !== 'ramen_kitchen') return fail(`noren trip ${i}: travel in failed ${JSON.stringify(a)}`);
  const b = await D.region('travel', { via: 'noren_doorway' });
  if (!b || b.to !== 'shotengai') return fail(`noren trip ${i}: travel out failed ${JSON.stringify(b)}`);
  const m = await mem(sbase);
  for (const k of KEYS) if (m[k] !== sbase[k]) return leak(`noren trip ${i}`, k, sbase, m, sbaseTex);
  if (m.regions.length !== 1) return fail(`noren trip ${i}: resident regions ${m.regions}`);
}
log.push('4 arcade <> kitchen round trips through the noren: memory exactly back to baseline');
section('arcade <> kitchen noren');

// ---- back_alley (P2-022): ramen_kitchen.back_door_gap <-> back_alley.kitchen_back_door (the kitchen's back door),
// den.drain_exit <-> back_alley.drain_entrance (the drain culvert; a plain link until its connector is built) and
// shotengai.alley_mouth <-> back_alley.arcade_back, each both ways onto the other side's anchor, then exact memory after 3
// kitchen <> alley round trips (the alley in heavy rain: the flood, its shader, the flow zone).
const hop = async (via, to, spawn) => {
  const r = await D.region('travel', { via });
  log.push(`${via} -> ${JSON.stringify({ to: r && r.to, spawn: r && r.spawn })}`);
  if (!r || r.to !== to || r.spawn !== spawn) throw new Error(`bad travel via ${via}: ${JSON.stringify(r)} (wanted ${to}.${spawn})`);
  await frames(5);
  const pl = D.state().player;
  const at = D.region('anchorPos', { name: spawn });
  if (D.state().region !== to || !pl || !near(pl.pos, at[0], at[2], 0.25)) throw new Error(`arrival in ${to} at ${spawn} wrong: ${D.state().region} ${JSON.stringify(pl && pl.pos)} vs ${JSON.stringify(at)}`);
};
try {
  await D.loadRegion('ramen_kitchen', { time: 'night', weather: 'heavy_rain' });
  await frames(5);
  await hop('back_door_gap', 'back_alley', 'kitchen_back_door');
  const al = D.region('links').map((l) => `${l.via}>${l.to}`);
  log.push(`back_alley links ${al.join(',')}`);
  for (const want of ['kitchen_back_door>ramen_kitchen', 'drain_entrance>den', 'arcade_back>shotengai']) if (!al.includes(want)) return fail(`the alley has no ${want} link: ${al}`);
  const water = D.region('water');
  log.push(`alley water zones ${water.zones.map((z) => z.id).join(',')}`);
  await hop('kitchen_back_door', 'ramen_kitchen', 'back_door_gap');
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await frames(5);
  await hop('drain_exit', 'back_alley', 'drain_entrance');
  await hop('drain_entrance', 'den', 'drain_exit');
  await D.loadRegion('shotengai', { time: 'night', weather: 'rain' });
  await frames(5);
  // P7-423: the trip in through arcade_back lands on arcade_step (`arriveAt`), clear of the arcade's ajar back door.
  await hop('alley_mouth', 'back_alley', 'arcade_step');
  await hop('arcade_back', 'shotengai', 'alley_mouth');
  await D.loadRegion('ramen_kitchen', { time: 'night', weather: 'heavy_rain' });
  await frames(5);
  for (let i = 0; i < 2; i++) {
    await D.region('travel', { via: 'back_door_gap' });
    await D.region('travel', { via: 'kitchen_back_door' });
  }
  const abase = await mem();
  const abaseTex = texNow();
  log.push(`alley baseline ${KEYS.map((k) => `${k}=${abase[k]}`).join(' ')}`);
  for (let i = 1; i <= 3; i++) {
    const a = await D.region('travel', { via: 'back_door_gap' });
    if (!a || a.to !== 'back_alley') return fail(`alley trip ${i}: travel out failed ${JSON.stringify(a)}`);
    const b = await D.region('travel', { via: 'kitchen_back_door' });
    if (!b || b.to !== 'ramen_kitchen') return fail(`alley trip ${i}: travel back failed ${JSON.stringify(b)}`);
    const m = await mem(abase);
    for (const k of KEYS) if (m[k] !== abase[k]) return leak(`alley trip ${i}`, k, abase, m, abaseTex);
    if (m.regions.length !== 1) return fail(`alley trip ${i}: resident regions ${m.regions}`);
  }
  log.push('3 kitchen <> alley round trips through the back door: memory exactly back to baseline');
  section('back alley');
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
log.push(`region load stages summed over ${lt.n} loads (ms): ${JSON.stringify(lt.sum)}`);
return { ok: true, log, baseline: base };
