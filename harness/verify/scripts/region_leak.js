// Region streaming leak check (P1-006). Page-side: the body of an async function. Uses window.__nezumi only.
// Loads a cycle of regions many times and asserts that GPU geometries and textures (renderer.info.memory), shader
// programs, Rapier colliders and worlds, ref-counted registry textures and resident regions all return to the baseline.
// P5-042: each load marks progress (S.progress): a loaded machine stretches the loads (the warm up frame waits on the GPU
// every page shares: 0.29 s a load alone, 1.1 s with six pages) and the harness lets a progressing run go past `timeout`.
// The ids come from window.__regionLeak.ids (set by the scenario with an eval step). P1-007 reruns it with the den by
// changing 'test_room' to 'den' in the scenario; the first id is the "home" the cycle returns to.
const D = window.__nezumi.debug;
const cfg = Object.assign({ ids: ['test_room', 'test_course', 'test_street'], cycles: 10, variant: { time: 'night', weather: 'rain' } }, window.__regionLeak || {});
const frames = (n) =>
  new Promise((resolve) => {
    let i = 0;
    const f = () => (++i >= n ? resolve() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  });
// liveGeometries is the debug registry's created-minus-disposed BufferGeometry count: exact, independent of what was drawn
// (renderer.info.memory.geometries only counts drawn geometry and flipped by 4 to 8). No slack anywhere.
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds', 'navMeshes', 'registryTextures', 'modelUsers', 'registryModels', 'modelTextures'];
const log = [];
window.__scriptLog = log; // P5-042: a script timeout reports the last lines (browser.mjs)
const lt = { load: 0, snap: 0, loads: 0, max: 0, maxId: '', prof: null, sum: {} };
const snap = async () => {
  // Render long enough for the camera to settle: renderer.info only counts geometry that was drawn, so what is in view at the
  // moment of the snapshot changed the count by a few geometries run to run (baseline flaked too).
  // P5-045: settle on the event, not on time: a region load waits at most 3 s for its texture files (`whenLoaded`), so on a
  // loaded machine a file can still be decoding when the frames below run out; its GPU upload then lands in one count and not
  // another (79 -> 77 -> 81). Wait (by frame) until no texture file is loading, render, and count only if none started since.
  const ts = performance.now();
  const filesLoading = () => D.region('memory').textureFilesLoading || 0;
  let m = null;
  for (let tries = 0; tries < 20 && !m; tries++) {
    const at = filesLoading();
    if (at > 0) lt.waitedFiles = (lt.waitedFiles || 0) + 1;
    for (let f = 0; filesLoading() > 0; f++) {
      if (f > 0 && f % 120 === 0) window.__sim.progress(`texture files loading ${filesLoading()}`);
      await frames(1);
    }
    await frames(45);
    // P7-308: count LOADED textures, not drawn ones: renderer.info.memory.textures only counts textures a frame drew, which moved
    // with the camera and the load timing (74 -> 79, 58 -> 66). Upload every texture the scene holds, synchronously before the read.
    if (filesLoading() === 0) {
      lt.uploaded = D.region('uploadSceneTextures');
      m = D.region('memory', { owners: true });
    }
  }
  lt.snap += performance.now() - ts;
  if (!m) {
    lt.uploaded = D.region('uploadSceneTextures');
    m = D.region('memory', { owners: true });
  }
  // P5-045: the textures on the GPU by name, so a moved `textures` count says which ones moved.
  try {
    m.gpuTex = D.region('gpuTextures') || {};
  } catch (e) {
    m.gpuTex = {};
  }
  // Which rat variant is compiled depends on the camera: record how see-through the rat was at the snapshot.
  try {
    const c = D.region('cameraInfo');
    m.ratOpacity = c ? c.ratOpacity : null;
    m.arm = c ? Number(c.length.toFixed(3)) : null;
  } catch (e) {}
  return m;
};
const fmt = (m) => KEYS.map((k) => `${k}=${m[k]}`).join(' ') + ` regions=${m.regions.join('+')} ratOpacity=${m.ratOpacity} arm=${m.arm}` + ` filesLoading=${m.textureFilesLoading} | wall: ${lt.loads} loads ${Math.round(lt.load)} ms (max ${Math.round(lt.max)} ${lt.maxId}), snaps ${Math.round(lt.snap)} ms (waited on texture files ${lt.waitedFiles || 0} times)`;

const home = cfg.ids[0];
const cycle = async () => {
  const list = [...cfg.ids, home];
  for (let i = 0; i < list.length; i++) {
    const id = list[i];
    const t0 = performance.now();
    await D.loadRegion(id, cfg.variant);
    const ms = performance.now() - t0;
    lt.load += ms;
    lt.loads++;
    window.__sim.progress(`load ${lt.loads} ${id}`); // P5-042: the harness's stall watch
    const prof = D.region('loadProfile') || {};
    for (const [k, v] of Object.entries(prof)) if (typeof v === 'number') lt.sum[k] = Math.round((lt.sum[k] || 0) + v);
    if (ms > lt.max) Object.assign(lt, { max: ms, maxId: id, prof });
    if (i < cfg.ids.length) await frames(3); // the cycle's ids, not the closing load home
  }
  return snap();
};

if (cfg.textureNegative) {
  // P7-308 negative control for the texture count: a texture left on the GPU after a cycle must move `textures` (the counts
  // above are loaded textures now, and this proves a real leak still fails). Passes only when it does.
  await cycle();
  const b = await cycle();
  const b2 = await cycle();
  if (b2.textures !== b.textures) return { ok: false, reason: `unstable baseline before the control: textures ${b.textures} -> ${b2.textures}`, log };
  D.region('leakTexture');
  try {
    const m = await cycle();
    log.push(`leaked cycle ${fmt(m)}`);
    if (m.textures === b.textures) return { ok: false, reason: `texture negative control: a leaked texture did not change textures (${b.textures}), the leak check is blind`, log };
    log.push(`texture negative control detected: textures ${b.textures} -> ${m.textures}`);
  } finally {
    D.region('leakTexture', { clear: true });
  }
  return { ok: true, log };
}

if (cfg.negative) {
  // Negative control: with dispose turned into a no-op the check must see a leak. Passes only when it does.
  await cycle();
  const b = await cycle();
  D.region('suppressDispose', { on: true });
  let seen = null;
  try {
    for (let c = 1; c <= 2 && !seen; c++) {
      const m = await cycle();
      log.push(`leaky cycle ${c} ${fmt(m)}`);
      if (m.liveGeometries !== b.liveGeometries) seen = `liveGeometries ${b.liveGeometries} -> ${m.liveGeometries}`;
    }
  } finally {
    D.region('suppressDispose', { on: false });
  }
  if (!seen) return { ok: false, reason: 'negative control: disabled disposal did not change liveGeometries, the leak check is blind', log };
  log.push(`negative control detected: ${seen}`);
  return { ok: true, log };
}

await cycle(); // warm up: shader programs, environment maps and file textures are created once and cached
const baseline = await cycle();
log.push(`baseline ${fmt(baseline)}`);
if (baseline.liveGeometries < 1) return { ok: false, reason: 'geometry registry is off (liveGeometries < 1), the leak check would be blind', log };
if ((cfg.expectModelUsers || 0) > baseline.modelUsers) return { ok: false, reason: `expected ${cfg.expectModelUsers} rigged model user(s) in the home region, got ${baseline.modelUsers}`, log };
if (baseline.regions.length !== 1) return { ok: false, reason: `expected only the home region resident, got ${baseline.regions.join(',')}`, log };

const series = [];
for (let c = 1; c <= cfg.cycles; c++) {
  const m = await cycle();
  series.push(m);
  log.push(`cycle ${c} ${fmt(m)}`);
  for (const k of KEYS) {
    if (m[k] !== baseline[k]) {
      // Programs: say which ones appeared or vanished (a leak never removes anything; a lazily compiled variant does).
      // The leading ids of a custom shader program change each time its source is compiled again, so they are cut before comparing.
      const norm = (x) => x.replace(/^[^|]*\|\d+,\d+,/, 'custom|').slice(0, 90);
      const count = (a) => a.reduce((o, x) => ((o[norm(x)] = (o[norm(x)] || 0) + 1), o), {});
      const b = count(baseline.programKeys || []);
      const n = count(m.programKeys || []);
      const diff = Object.keys({ ...b, ...n }).filter((x) => b[x] !== n[x]).map((x) => `${(b[x] || 0)}->${(n[x] || 0)} ${x}`);
      const bo = baseline.programOwners || {};
      const lo = m.programOwners || {};
      const owners = Object.keys({ ...bo, ...lo }).filter((x) => (bo[x] || []).join() !== (lo[x] || []).join()).map((x) => `${x.slice(0, 40)} base[${(bo[x] || []).join()}] now[${(lo[x] || []).join()}]`);
      const texDiff = (() => {
        const bt = baseline.gpuTex || {};
        const nt = m.gpuTex || {};
        return Object.keys({ ...bt, ...nt }).filter((x) => (bt[x] || 0) !== (nt[x] || 0)).map((x) => `${(bt[x] || 0)}->${(nt[x] || 0)} ${x}`);
      })();
      return { ok: false, reason: `cycle ${c}: ${k} ${baseline[k]} -> ${m[k]} (leak)${k === 'programs' ? ' ' + JSON.stringify(diff) + ' owners ' + JSON.stringify(owners) : ''}${k === 'textures' ? ' ' + JSON.stringify(texDiff) : ''}`, log };
    }
  }
  if (m.regions.length !== 1) return { ok: false, reason: `cycle ${c}: resident regions ${m.regions.join(',')}`, log };
}
if (baseline.colliders < 1) return { ok: false, reason: 'home region has no colliders, nothing was checked', log };
if (baseline.registryFileTextures < 1) log.push('note: no file backed texture was resident in the home region');
log.push(`load stages summed over ${lt.loads} loads (ms): ${JSON.stringify(lt.sum)}`);
log.push(`slowest load profile ${JSON.stringify(lt.prof)}`);
return { ok: true, log, baseline, last: series[series.length - 1], fileTextures: baseline.registryFileTextures };
