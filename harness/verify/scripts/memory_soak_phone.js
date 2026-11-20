// P7-337: phone memory soak (scenario memory_soak_phone: hasTouch + isMobile, a phone on its side, the built game).
// Anmol: do old things get removed so a long session on a phone does not grow heavy and crash the browser? Region unload
// disposes GPU resources and region_travel checks one round trip; this runs a LONG session: LOOPS loops of the same seven
// region changes (den > kitchen > arcade > back alley > rooftops > back alley > storm drains > den; 28 changes), a mission
// started, three checkpoint respawns (the caught flow), a mission restart and an abandon at the end of every loop from the
// second on, about 10 minutes of sim, the rat pushed about by real CDP touches (stick and look) at every stop.
// After every region change (the same settle as region_leak.js): the GPU counts (live geometries, textures, programs,
// renderer.info geometries, colliders, physics worlds, nav meshes, registry textures, GPU texture and renderbuffer MB) and
// the JS heap after a forced GC (window.__heapSample: CDP HeapProfiler.collectGarbage then Runtime.getHeapUsage).
// Loop 1 is the warm up (first compile of each region's shaders). P7-339: its mission part may leave only the cheese wedge's
// session cache (FIRST_MISSION_CACHE). FAILS when, for the same stop, a counted GPU or physics
// resource is higher in a later loop than in loop 2 (the leaking resource and the textures or programs that moved are named),
// when the mission part leaves the plain den heavier than the den before it, or when the heap trend (the mean of the stops
// after GC) grows over HEAP_LIMIT from loop 2 to the last loop. Prints a table per stop and loop.
// (Not captureStacks: its stack table holds every geometry for good and so grows the heap by itself, 130 MB a loop.)
// Page-side async function body, window.__nezumi only. Options: window.__soak = {loops, dwell, heapLimit, mission}.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = Object.assign({ loops: 4, dwell: 22, heapLimit: 0.1, mission: 'M01', variant: { time: 'night', weather: 'rain' }, minSimSec: 600 }, window.__soak || {});
const log = [];
window.__scriptLog = log;
const fail = (reason) => ({ ok: false, reason, log });
const R = (op, ...a) => window.__realInput(op, ...a);
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const frames = (n) => S.frames(n);
const ui = () => D.ui('state');
const GPU_KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds', 'navMeshes', 'registryTextures', 'registryModels', 'modelTextures'];
const REPORT_KEYS = ['geometries', 'textureMB', 'renderbufferMB', 'modelUsers'];
const mark = (label) => window.__sim.progress && window.__sim.progress(label);
/** P7-339: what the first mission of a session may leave for good (the cheese wedge's shared resources, cheeseVisual.ts). */
const FIRST_MISSION_CACHE = { liveGeometries: 2, textures: 1, programs: 2 };
const FIRST_MISSION_TEXTURES = ['cheese_glint 64x64'];

/** The settled memory read (region_leak.js's snap): no texture file loading, scene textures uploaded, then the counts. */
const snap = async () => {
  let m = null;
  for (let tries = 0; tries < 20 && !m; tries++) {
    for (let f = 0; (D.region('memory').textureFilesLoading || 0) > 0; f++) {
      if (f > 0 && f % 120 === 0) mark(`texture files loading`);
      await frames(1);
    }
    await frames(45);
    if ((D.region('memory').textureFilesLoading || 0) === 0) {
      D.region('uploadSceneTextures');
      m = D.region('memory');
    }
  }
  if (!m) {
    D.region('uploadSceneTextures');
    m = D.region('memory');
  }
  try { m.gpuTex = D.region('gpuTextures') || {}; } catch (e) { m.gpuTex = {}; }
  const heap = await window.__heapSample();
  m.heapMB = heap ? heap.usedMB : null;
  m.heapTotalMB = heap ? heap.totalMB : null;
  m.simT = D.clock().t;
  return m;
};

// ---- the touch input: a stick drag on the left, a look drag on the right, both real CDP touches.
let touching = false;
const touchOn = async () => {
  // The first tap switches the prompts and the overlay to touch.
  await R('touchStart', 9, W() * 0.7, H() * 0.5);
  await frames(2);
  await R('touchEnd', 9);
  await frames(3);
  touching = true;
};
/** Lets `sec` of sim pass with the stick pushed (and the look dragged now and then) through real touches. */
const dwell = async (sec, label) => {
  const t0 = D.clock().t;
  const ox = W() * 0.18;
  const oy = H() * 0.68;
  const r = 40;
  let i = 0;
  await R('touchStart', 1, ox, oy);
  while (D.clock().t - t0 < sec) {
    const a = (i++ / 40) * Math.PI * 2;
    await R('touchMove', 1, ox + Math.sin(a) * r, oy - Math.cos(a) * r);
    if (i % 25 === 0) {
      await R('touchStart', 2, W() * 0.65, H() * 0.4);
      await R('touchMove', 2, W() * 0.65 + 60, H() * 0.4);
      await R('touchEnd', 2);
    }
    await frames(3);
    if (i % 40 === 0) mark(`dwell ${label} ${Math.round(D.clock().t - t0)}/${sec} s`);
  }
  await R('touchEnd', 1);
  await frames(2);
};

// ---- the route: [via, to, the region it arrives in, a label for the stop]
const ROUTE = [
  ['kitchen_pipe', 'ramen_kitchen', 'ramen_kitchen'],
  ['noren_doorway', 'shotengai', 'shotengai'],
  ['alley_mouth', 'back_alley', 'back_alley#1'],
  ['roof_ladder', 'rooftops', 'rooftops'],
  ['ladder_top', 'back_alley', 'back_alley#2'],
  ['drain_entrance', 'storm_drains', 'storm_drains'],
  ['entrance_grate', 'den', 'den'],
];
const stops = []; // {loop, label, region, m}
let changes = 0;
const sample = async (loop, label, region) => {
  const m = await snap();
  stops.push({ loop, label, region, m });
  const pl = D.state().player;
  if (!pl) throw new Error(`no player after ${label} (loop ${loop})`);
  return m;
};
const go = async (loop, [via, to, label]) => {
  const r = await D.region('travel', { via, to });
  changes++;
  mark(`change ${changes} ${via}`);
  const want = label.replace(/#\d$/, '');
  if (!r || r.to !== to || D.state().region !== want) throw new Error(`travel ${via} to ${to} failed in loop ${loop} (got ${JSON.stringify(r)}, in ${D.state().region})`);
  if (ui().screen !== 'play') await S.until('play after the trip', () => ui().screen === 'play', 20, { wallMs: 20000 }).catch(() => null);
  await frames(5);
  await sample(loop, label, want);
  await dwell(cfg.dwell, label);
};

const inPlay = () => ui().screen === 'play' && D.ui('transition').phase === 'play' && !(ui().loading && ui().loading.visible) && D.mission('state').status === 'running' && !(ui().retry && ui().retry.active);
const missionPart = async (loop) => {
  await D.startMission(cfg.mission, { checkpoint: 2 });
  await S.until(`${cfg.mission} in play`, inPlay, 60, { wallMs: 90000 });
  await frames(10);
  await sample(loop, 'mission_start', D.state().region);
  await dwell(8, 'mission');
  for (let k = 1; k <= 3; k++) {
    D.mission('fail', { reason: 'caught' }); // the caught flow: the checkpoint respawn, a quiet reload
    await S.until('the retry to begin', () => (ui().retry && ui().retry.active) || !inPlay(), 6, { wallMs: 8000 }).catch(() => null);
    await S.until(`${cfg.mission} back in play after respawn ${k}`, inPlay, 60, { wallMs: 90000 });
    await frames(10);
    await sample(loop, `mission_respawn_${k}`, D.state().region);
    await dwell(4, `respawn ${k}`);
  }
  await D.mission('restart');
  await S.until(`${cfg.mission} back in play after the restart`, inPlay, 60, { wallMs: 90000 });
  await frames(10);
  await sample(loop, 'mission_restart', D.state().region);
  await dwell(6, 'restart');
  D.mission('abandon');
  await frames(10);
  await D.loadRegion('den', cfg.variant);
  changes++;
  await frames(10);
  await sample(loop, 'den_post_mission', 'den');
};

try {
  D.timeScale(4);
  await D.loadRegion('den', cfg.variant);
  changes++;
  await frames(10);
  await touchOn();
  if (!ui().touch || !ui().touch.visible) log.push('note: the touch overlay is not visible (touch prompts not on)');
  const simStart = D.clock().t;
  const heap0 = await window.__heapSample();
  if (!heap0) return fail('window.__heapSample returned nothing (CDP HeapProfiler unavailable)');
  log.push(`viewport ${W()}x${H()} dpr ${devicePixelRatio} touch ${JSON.stringify(ui().touch && { visible: ui().touch.visible })} timeScale ${D.clock().scale} start heap ${heap0.usedMB} MB`);
  await sample(1, 'den_start', 'den');
  await dwell(cfg.dwell, 'den');
  for (let loop = 1; loop <= cfg.loops; loop++) {
    for (const step of ROUTE) await go(loop, step);
    await missionPart(loop); // every loop, so loop 2 (the baseline) already holds what the first mission start leaves behind
    log.push(`loop ${loop} done: ${changes} region changes, ${Math.round(D.clock().t - simStart)} s of sim, heap ${stops[stops.length - 1].m.heapMB} MB`);
  }
  const simSec = D.clock().t - simStart;
  log.push(`total: ${changes} region changes, ${Math.round(simSec)} s of sim, ${stops.length} stops`);
  if (changes < 12) return fail(`only ${changes} region changes (need 12)`);
  if (simSec < cfg.minSimSec) return fail(`only ${Math.round(simSec)} s of sim (need ${cfg.minSimSec})`);
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}

// ---- judge
const problems = [];
const by = (loop, label) => stops.find((s) => s.loop === loop && s.label === label);
const labels = [...new Set(stops.map((s) => s.label))];
const diffNames = (a, b) => {
  const out = [];
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    const d = ((b || {})[k] || 0) - ((a || {})[k] || 0);
    if (d) out.push(`${d > 0 ? '+' : ''}${d} ${k}`);
  }
  return out;
};
const progDiff = (a, b) => {
  const A = new Set(a.programKeys || []);
  return (b.programKeys || []).filter((x) => !A.has(x)).slice(0, 4);
};
const judgeGrowth = (from, to, what) => {
  for (const k of GPU_KEYS) {
    if (to.m[k] > from.m[k]) {
      const extra = k === 'textures' || k === 'registryTextures' ? ` textures ${diffNames(from.m.gpuTex, to.m.gpuTex).slice(0, 8).join('; ') || 'same names'}` : k === 'programs' ? ` new programs ${progDiff(from.m, to.m).join(' | ') || 'none by key'}` : '';
      problems.push(`LEAK ${k}: ${what}: ${from.m[k]} -> ${to.m[k]} (loop ${from.loop} ${from.label} vs loop ${to.loop} ${to.label})${extra}`);
    }
  }
};
// 1. the same stop in a later loop against loop 2 (loop 1 is the warm up: its changes are noted only).
for (const label of labels) {
  const base = by(2, label);
  if (!base) continue;
  for (let loop = 3; loop <= cfg.loops; loop++) {
    const s = by(loop, label);
    if (s) judgeGrowth(base, s, `repeat visit of ${label}`);
  }
}
// 2. the plain den after the mission part against the den before it, in the same loop.
for (let loop = 2; loop <= cfg.loops; loop++) {
  const a = by(loop, 'den');
  const b = by(loop, 'den_post_mission');
  if (a && b) judgeGrowth(a, b, 'den after the mission, restarts and respawns');
}
// 2b. P7-339: the first mission of the session (loop 1) may leave only the hidden cheese wedge's session cache (cheeseVisual.ts:
// the wedge geometry and three's shared Sprite geometry, the `cheese_glint` 64x64 texture, the sprite program and the wedge's
// shadow depth program). Anything more is a leak (the mission cast's Ginko and her bracelet's flat copies were 6 of the old +8).
{
  const a = by(1, 'den');
  const b = by(1, 'den_post_mission');
  if (a && b) {
    for (const k of GPU_KEYS) {
      const allow = FIRST_MISSION_CACHE[k] || 0;
      if (b.m[k] - a.m[k] > allow) problems.push(`LEAK ${k}: the first mission left ${b.m[k] - a.m[k]} (${a.m[k]} -> ${b.m[k]}), only ${allow} is the cheese cache${k === 'textures' ? ` textures ${diffNames(a.m.gpuTex, b.m.gpuTex).slice(0, 8).join('; ')}` : k === 'programs' ? ` new programs ${progDiff(a.m, b.m).join(' | ').slice(0, 300)}` : ''}`);
    }
    // A DISPOSED key is the same texture uploaded again (a label atlas or PMREM a load swaps), not a new one.
    const tex = diffNames(a.m.gpuTex, b.m.gpuTex).filter((l) => l.startsWith('+') && !/DISPOSED|PMREM/.test(l) && !FIRST_MISSION_TEXTURES.some((n) => l.includes(n)));
    if (tex.length) problems.push(`LEAK textures: the first mission left textures that are not the cheese cache: ${tex.slice(0, 6).join('; ')}`);
  }
}
// 3. the heap trend: the mean after GC of the route stops of loop 2 against the last loop.
const route = labels.filter((l) => !/^mission_|post_mission/.test(l));
const meanHeap = (loop) => {
  const v = route.map((l) => by(loop, l)).filter(Boolean).map((s) => s.m.heapMB).filter((x) => typeof x === 'number');
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const h2 = meanHeap(2);
const hN = meanHeap(cfg.loops);
const trend = h2 && hN ? hN / h2 - 1 : null;
// 4. the mission stops (start, three respawns, restart) of the last loop against loop 2's.
const heapMission = [];
for (const l of labels.filter((x) => /^mission_|post_mission/.test(x))) {
  const a = by(2, l);
  const b = by(cfg.loops, l);
  if (a && b) heapMission.push(`${l} ${a.m.heapMB} -> ${b.m.heapMB} MB`);
}
if (trend === null) problems.push('no heap samples to judge');
else if (trend > cfg.heapLimit) problems.push(`HEAP trend: the route mean after GC grew ${(trend * 100).toFixed(1)}% from loop 2 (${h2.toFixed(1)} MB) to loop ${cfg.loops} (${hN.toFixed(1)} MB), limit ${cfg.heapLimit * 100}%`);

// ---- the table
const f = (n, w) => String(n).padStart(w);
log.push('');
log.push('stop                 loop | liveGeo geo  tex prog coll phys nav regTex modelTex | texMB rtMB | heap MB (after GC)');
for (const s of stops) {
  const m = s.m;
  log.push(`${s.label.padEnd(20)} ${f(s.loop, 4)} | ${f(m.liveGeometries, 7)} ${f(m.geometries, 3)} ${f(m.textures, 4)} ${f(m.programs, 4)} ${f(m.colliders, 4)} ${f(m.physicsWorlds, 4)} ${f(m.navMeshes, 3)} ${f(m.registryTextures, 6)} ${f(m.modelTextures, 8)} | ${f(Number(m.textureMB).toFixed(1), 5)} ${f(Number(m.renderbufferMB).toFixed(1), 4)} | ${m.heapMB}`);
}
log.push('');
for (const label of labels) {
  const row = [];
  for (let loop = 1; loop <= cfg.loops; loop++) {
    const s = by(loop, label);
    if (s) row.push(`L${loop} ${s.m.heapMB}`);
  }
  log.push(`heap ${label.padEnd(20)} ${row.join('  ')}`);
}
log.push(`heap trend (route mean, loop 2 -> loop ${cfg.loops}): ${h2 ? h2.toFixed(1) : '?'} -> ${hN ? hN.toFixed(1) : '?'} MB = ${trend === null ? '?' : (trend * 100).toFixed(1) + '%'} (limit ${cfg.heapLimit * 100}%)`);
log.push(`mission stops, heap loop 2 -> loop ${cfg.loops}: ${heapMission.join('; ')}`);
const warm = [];
for (const label of labels) {
  const a = by(1, label);
  const b = by(2, label);
  if (a && b) for (const k of GPU_KEYS) if (b.m[k] !== a.m[k]) warm.push(`${label} ${k} ${a.m[k]}->${b.m[k]}`);
}
{
  const a = by(1, 'den');
  const b = by(1, 'den_post_mission');
  if (a && b) log.push(`first mission in the session leaves (den before -> den after; judged against the cheese cache, 2b): ${GPU_KEYS.filter((k) => a.m[k] !== b.m[k]).map((k) => `${k} ${a.m[k]}->${b.m[k]}`).join('; ') || 'nothing'}; programs ${progDiff(a.m, b.m).join(' | ').slice(0, 300) || 'none'}`);
}
log.push(`warm up (loop 1 -> loop 2) changes, noted not judged: ${warm.join('; ') || 'none'}`);
if (problems.length) return { ok: false, reason: problems.slice(0, 6).join(' || '), log, problems };
return { ok: true, log, heapTrend: trend };
