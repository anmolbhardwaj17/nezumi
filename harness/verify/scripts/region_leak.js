// Region streaming leak check (P1-006). Page-side: the body of an async function. Uses window.__nezumi only.
// Loads a cycle of regions many times and asserts that GPU geometries and textures (renderer.info.memory), shader
// programs, Rapier colliders and worlds, ref-counted registry textures and resident regions all return to the baseline.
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
const snap = async () => {
  // Render long enough for the camera to settle: renderer.info only counts geometry that was drawn, so what is in view at the
  // moment of the snapshot changed the count by a few geometries run to run (baseline flaked too).
  await frames(45);
  return D.region('memory');
};
const fmt = (m) => KEYS.map((k) => `${k}=${m[k]}`).join(' ') + ` regions=${m.regions.join('+')}`;

const home = cfg.ids[0];
const cycle = async () => {
  for (const id of cfg.ids) {
    await D.loadRegion(id, cfg.variant);
    await frames(3);
  }
  await D.loadRegion(home, cfg.variant);
  return snap();
};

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
    if (m[k] !== baseline[k]) return { ok: false, reason: `cycle ${c}: ${k} ${baseline[k]} -> ${m[k]} (leak)`, log, baseline, last: m };
  }
  if (m.regions.length !== 1) return { ok: false, reason: `cycle ${c}: resident regions ${m.regions.join(',')}`, log };
}
if (baseline.colliders < 1) return { ok: false, reason: 'home region has no colliders, nothing was checked', log };
if (baseline.registryFileTextures < 1) log.push('note: no file backed texture was resident in the home region');
return { ok: true, log, baseline, last: series[series.length - 1], fileTextures: baseline.registryFileTextures };
